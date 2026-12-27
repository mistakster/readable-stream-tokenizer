import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { Tokenizer, FinishedStreamError } from '../lib/index.mjs';
import { bytes, slowStreamOf, streamOf } from './utils/streamOf.mjs';

const tokenizerOf = (...chunks) => new Tokenizer(streamOf(chunks));

describe('package', () => {
  it('should be loadable by its name', () => {
    const loaded = createRequire(import.meta.url)('@mistakster/readable-stream-tokenizer');

    expect(typeof loaded.Tokenizer).toBe('function');
    expect(typeof loaded.FinishedStreamError).toBe('function');
  });
});

describe('stream errors and resources', () => {
  it('should reject a read when the stream failed before it', async () => {
    let controller;
    const tokenizer = new Tokenizer(new ReadableStream({
      start(c) {
        controller = c;
      }
    }));

    controller.error(new Error('early'));
    await new Promise(resolve => setTimeout(resolve, 20));

    await expect(tokenizer.readUint32()).rejects.toThrow('early');
    await expect(tokenizer.readUint32()).rejects.toThrow('early');
  });

  it('should not keep memory for the chunks already read', () => {
    const script = fileURLToPath(new URL('./utils/heapGrowth.mjs', import.meta.url));
    const growth = Number(execFileSync(process.execPath, ['--expose-gc', script]));

    expect(growth).toBeLessThan(10e6);
  }, 30000);

  it('should take linear time for a read made of many chunks', async () => {
    const chunk = bytes(1);
    const tokenizer = new Tokenizer(streamOf(Array(200000).fill(chunk)));
    const started = performance.now();

    await expect(tokenizer.readUint8Array(200000)).resolves.toHaveLength(200000);
    expect(performance.now() - started).toBeLessThan(3000);
  }, 60000);
});

describe('overlapping calls', () => {
  const slowTokenizerOf = (...chunks) => new Tokenizer(slowStreamOf(chunks));

  it('should answer them in the order of the calls', async () => {
    const tokenizer = slowTokenizerOf(bytes(1, 2, 3, 4), bytes(5, 6, 7, 8), bytes(9, 10, 11, 12));

    await expect(Promise.all([tokenizer.readUint8Array(6), tokenizer.readUint8Array(2)]))
      .resolves.toEqual([bytes(1, 2, 3, 4, 5, 6), bytes(7, 8)]);
  });

  it('should not mix their data', async () => {
    const tokenizer = slowTokenizerOf(bytes(1, 2, 3, 4, 5, 6), bytes(7, 8, 9, 10, 11, 12));

    await tokenizer.readUint8Array(1);
    await expect(Promise.all([tokenizer.readUint8Array(7), tokenizer.readUint8Array(4)]))
      .resolves.toEqual([bytes(2, 3, 4, 5, 6, 7, 8), bytes(9, 10, 11, 12)]);
  });

  it('should go on after a failed read', async () => {
    const tokenizer = slowTokenizerOf(bytes(1, 2));
    const first = tokenizer.readUint32();
    const second = tokenizer.readUint8Array(2);

    await expect(first).rejects.toThrow(FinishedStreamError);
    await expect(second).resolves.toEqual(bytes(1, 2));
  });
});

describe('returned data', () => {
  it('should be a copy which the caller owns', async () => {
    const tokenizer = tokenizerOf(bytes(1, 2, 3, 4, 5, 6, 7, 8));
    const value = await tokenizer.readUint8Array(4);

    expect(value.buffer.byteLength).toBe(4);
    structuredClone(value.buffer, { transfer: [value.buffer] });
    await expect(tokenizer.readUint8Array(4)).resolves.toEqual(bytes(5, 6, 7, 8));
  });

  it('should not change when the source reuses its chunk', async () => {
    const chunk = bytes(0, 0);
    let round = 0;
    const tokenizer = new Tokenizer(new ReadableStream({
      pull(controller) {
        chunk.fill(++round);
        controller.enqueue(chunk);
      }
    }, { highWaterMark: 0 }));

    await expect(tokenizer.readUint8Array(6)).resolves.toEqual(bytes(1, 1, 2, 2, 3, 3));
  });
});

describe('length', () => {
  it.each([-1, 1.5, NaN, Infinity, undefined, '2'])('should reject %s and keep the data', async length => {
    const tokenizer = tokenizerOf(bytes(1, 2, 3, 4));

    await expect(tokenizer.readUint8Array(length)).rejects.toThrow(RangeError);
    await expect(tokenizer.readUint8Array(4)).resolves.toEqual(bytes(1, 2, 3, 4));
  });

  it('should reject a length over maxLength', async () => {
    const tokenizer = new Tokenizer(streamOf([bytes(1, 2, 3, 4)]), { maxLength: 3 });

    await expect(tokenizer.readUint8Array(4)).rejects.toThrow(RangeError);
    await expect(tokenizer.readUint32()).resolves.toBe(16909060);
  });
});

describe('chunks', () => {
  it('should accept ArrayBuffer', async () => {
    const tokenizer = tokenizerOf(bytes(1, 2, 3, 4).buffer);

    await expect(tokenizer.readUint32()).resolves.toBe(16909060);
  });

  it.each([
    ['DataView', new DataView(new ArrayBuffer(4))],
    ['Uint16Array', new Uint16Array([258, 772])],
    ['string', 'abcd']
  ])('should reject %s, and not skip over it later', async (_, chunk) => {
    const tokenizer = tokenizerOf(chunk, bytes(1, 2, 3, 4));

    await expect(tokenizer.readUint32()).rejects.toThrow(TypeError);
    await expect(tokenizer.readUint32()).rejects.toThrow(TypeError);
  });
});

describe('cancel and releaseLock', () => {
  it('should cancel the source and end a pending read', async () => {
    let reason;
    const tokenizer = new Tokenizer(new ReadableStream({
      cancel(value) {
        reason = value;
      }
    }));
    const pending = expect(tokenizer.readUint32()).rejects.toThrow(FinishedStreamError);

    await tokenizer.cancel('enough');
    await pending;
    expect(reason).toBe('enough');
  });

  it('should give back the stream and the unread bytes', async () => {
    const stream = streamOf([bytes(1, 2, 3), bytes(4)]);
    const tokenizer = new Tokenizer(stream);

    await tokenizer.readUint8Array(1);

    expect(tokenizer.releaseLock()).toEqual(bytes(2, 3));
    await expect(stream.getReader().read()).resolves.toEqual({ done: false, value: bytes(4) });
    await expect(tokenizer.readUint8Array(1)).rejects.toThrow(TypeError);
  });

  it('should not release the stream while a read is pending', async () => {
    const tokenizer = new Tokenizer(new ReadableStream());
    const pending = tokenizer.readUint32().catch(error => error);

    expect(() => tokenizer.releaseLock()).toThrow(TypeError);
    await tokenizer.cancel();
    await expect(pending).resolves.toBeInstanceOf(FinishedStreamError);
  });
});
