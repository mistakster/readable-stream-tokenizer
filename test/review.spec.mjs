import { runInNewContext } from 'node:vm';
import { describe, it, expect } from 'vitest';
import { Tokenizer, FinishedStreamError } from '../lib/index.mjs';
import { ByteQueue } from '../lib/ByteQueue.mjs';
import { bytes, streamOf } from './utils/streamOf.mjs';

describe('cancel', () => {
  const settle = () => new Promise(resolve => setTimeout(resolve, 10));

  function manual() {
    let controller;
    const stream = new ReadableStream({
      start(c) {
        controller = c;
      }
    });

    return { tokenizer: new Tokenizer(stream), controller };
  }

  it('should end a pending read whose next chunk has already arrived', async () => {
    const { tokenizer, controller } = manual();
    const read = expect(tokenizer.readUint8Array(6)).rejects.toThrow(FinishedStreamError);

    controller.enqueue(bytes(1, 2, 3));
    await settle();
    controller.enqueue(bytes(4, 5, 6, 7, 8, 9));
    await tokenizer.cancel();
    await read;
    await expect(tokenizer.readUint8Array(1)).rejects.toThrow(FinishedStreamError);
  });

  it('should drop the unread bytes', async () => {
    const tokenizer = new Tokenizer(streamOf([bytes(1, 2, 3)]));

    await tokenizer.readUint8Array(1);
    await tokenizer.cancel();
    await expect(tokenizer.readUint8Array(2)).rejects.toThrow(FinishedStreamError);
  });
});

describe('a chunk which cannot be stored', () => {
  it('should not be skipped over', async () => {
    const detached = bytes(1, 2, 3, 4);
    structuredClone(detached.buffer, { transfer: [detached.buffer] });
    const tokenizer = new Tokenizer(streamOf([detached, bytes(5, 6, 7, 8)]));

    await expect(tokenizer.readUint32()).rejects.toThrow(TypeError);
    await expect(tokenizer.readUint32()).rejects.toThrow(TypeError);
  });
});

describe('maxLength', () => {
  it.each([NaN, -1, 'abc', '10', {}, null])('should not accept %s, and leave the stream free', maxLength => {
    const stream = streamOf([]);

    expect(() => new Tokenizer(stream, { maxLength })).toThrow(RangeError);
    expect(stream.locked).toBe(false);
  });

  it.each([0, 4, Infinity, undefined])('should accept %s', maxLength => {
    expect(() => new Tokenizer(streamOf([]), { maxLength })).not.toThrow();
  });

  it('should allow a read of exactly that length', async () => {
    const tokenizer = new Tokenizer(streamOf([bytes(1, 2, 3, 4)]), { maxLength: 4 });

    await expect(tokenizer.readUint8Array(4)).resolves.toEqual(bytes(1, 2, 3, 4));
  });
});

describe('chunks from another realm', () => {
  it.each(['new Uint8Array([1, 2, 3, 4])', 'new Uint8Array([1, 2, 3, 4]).buffer'])('should accept %s', async code => {
    const tokenizer = new Tokenizer(streamOf([runInNewContext(code)]));

    await expect(tokenizer.readUint32()).resolves.toBe(16909060);
  });
});

describe('ByteQueue', () => {
  it('should grow in a few steps, not on every chunk', () => {
    const queue = new ByteQueue();
    const buffers = new Set();

    for (let i = 0; i < 100000; i++) {
      queue.push(bytes(1));
      buffers.add(queue._buffer);
    }

    expect(buffers.size).toBeLessThan(25);
  });

  it('should let a large buffer go once it is empty', () => {
    const queue = new ByteQueue();

    queue.push(new Uint8Array(100000));
    queue.take(100000);

    expect(queue._buffer.byteLength).toBe(0);
  });
});

describe('any ArrayBuffer view', () => {
  it.each([
    ['Int8Array', new Int8Array([1, 2, 3, 4])],
    ['Uint8ClampedArray', new Uint8ClampedArray([1, 2, 3, 4])],
    ['DataView', new DataView(bytes(0, 1, 2, 3, 4, 0).buffer, 1, 4)],
    ['Uint16Array', new Uint16Array(bytes(0, 0, 1, 2, 3, 4).buffer, 2, 2)]
  ])('should be read as its bytes: %s', async (_, chunk) => {
    const tokenizer = new Tokenizer(streamOf([chunk]));

    await expect(tokenizer.readUint8Array(4)).resolves.toEqual(bytes(1, 2, 3, 4));
  });
});

describe('after a failed read', () => {
  it('should still give back the stream and the unread bytes', async () => {
    const tokenizer = new Tokenizer(streamOf([bytes(1, 2, 3)]));

    await expect(tokenizer.readUint32()).rejects.toThrow(FinishedStreamError);
    expect(tokenizer.releaseLock()).toEqual(bytes(1, 2, 3));
  });

  it('should report the stream as finished once it is cancelled', async () => {
    const tokenizer = new Tokenizer(streamOf(['abcd', bytes(1, 2, 3, 4)]));

    await expect(tokenizer.readUint32()).rejects.toThrow(TypeError);
    await tokenizer.cancel();
    await expect(tokenizer.readUint32()).rejects.toThrow(FinishedStreamError);
  });
});

describe('a length which cannot be printed', () => {
  it('should be rejected with a RangeError', async () => {
    const tokenizer = new Tokenizer(streamOf([]));

    await expect(tokenizer.readUint8Array(Symbol('four'))).rejects.toThrow(RangeError);
    expect(() => new Tokenizer(streamOf([]), { maxLength: Symbol('four') })).toThrow(RangeError);
  });
});

// needs resizable buffers, which Node.js has had since version 20
describe.skipIf(!ArrayBuffer.prototype.resize)('a view which no longer fits its buffer', () => {
  it.each([Uint8Array, Int8Array, Uint16Array, DataView])('should not be skipped over: %o', async View => {
    const buffer = new ArrayBuffer(8, { maxByteLength: 8 });
    const chunk = new View(buffer, 2, View === Uint16Array ? 2 : 4);
    buffer.resize(4);
    const tokenizer = new Tokenizer(streamOf([chunk, bytes(5, 6, 7, 8)]));

    await expect(tokenizer.readUint32()).rejects.toThrow(TypeError);
    await expect(tokenizer.readUint32()).rejects.toThrow(TypeError);
  });

  it('should still accept empty chunks', async () => {
    const tokenizer = new Tokenizer(streamOf([bytes(), new DataView(new ArrayBuffer(0)), bytes(1, 2, 3, 4)]));

    await expect(tokenizer.readUint32()).resolves.toBe(16909060);
  });
});
