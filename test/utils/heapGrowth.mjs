// run with --expose-gc: prints how much the heap grew, in bytes, after reading many chunks
import { Tokenizer } from '../../lib/index.mjs';

const stream = new ReadableStream({
  pull(controller) {
    controller.enqueue(new Uint8Array(4));
  }
});
const tokenizer = new Tokenizer(stream);

async function read(count) {
  for (let i = 0; i < count; i++) {
    await tokenizer.readUint32();
  }
  globalThis.gc();
  return process.memoryUsage().heapUsed;
}

const before = await read(1000);
const after = await read(200000);

console.log(after - before);
