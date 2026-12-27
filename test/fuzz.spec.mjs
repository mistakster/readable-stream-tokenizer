import { describe, it, expect } from 'vitest';
import { Tokenizer } from '../lib/index.mjs';
import { streamOf } from './utils/streamOf.mjs';

// the seed makes a failure repeatable
function random(seed) {
  return limit => (seed = (seed * 48271) % 2147483647) % limit;
}

function chunksOf(data, rnd) {
  const size = [4, 16, 200][rnd(3)];
  const chunks = [];

  for (let start = 0; start < data.length;) {
    const end = Math.min(data.length, start + rnd(size));
    const part = data.slice(start, end);

    // as it is, as an ArrayBuffer, or as a view in the middle of a larger buffer
    const kind = rnd(3);
    chunks.push(kind === 0 ? part : kind === 1 ? part.buffer : new Uint8Array([0, ...part, 0]).subarray(1, -1));
    start = end;
  }

  return chunks;
}

describe('random chunks and overlapping reads', () => {
  it('should return the bytes of the stream in order', async () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rnd = random(seed);
      const data = Uint8Array.from({ length: 1000 }, () => rnd(256));
      const tokenizer = new Tokenizer(streamOf(chunksOf(data, rnd)));
      let offset = 0;

      while (offset < data.length) {
        const reads = [];
        const expected = [];

        for (let i = rnd(4) + 1; i > 0 && offset < data.length; i--) {
          if (rnd(4) === 0 && data.length - offset >= 4) {
            reads.push(tokenizer.readUint32());
            expected.push(new DataView(data.buffer).getUint32(offset));
            offset += 4;
          } else {
            const length = Math.min(data.length - offset, rnd([8, 64, 300][rnd(3)]));
            reads.push(tokenizer.readUint8Array(length));
            expected.push(data.slice(offset, offset + length));
            offset += length;
          }
        }

        expect(await Promise.all(reads), `seed ${seed}`).toEqual(expected);
      }
    }
  }, 60000);
});
