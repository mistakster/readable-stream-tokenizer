// a check without dependencies, for the Node.js versions which the test runner does not support
import { strictEqual } from 'node:assert';
import { createRequire } from 'node:module';
import { Tokenizer, FinishedStreamError } from '@mistakster/readable-stream-tokenizer';

const stream = new ReadableStream({
  start(controller) {
    controller.enqueue(new Uint8Array([0, 0]));
    controller.enqueue(new Uint8Array([0, 3, 1, 2, 3]));
    controller.close();
  }
});
const tokenizer = new Tokenizer(stream);

strictEqual(await tokenizer.readUint32(), 3);
strictEqual((await tokenizer.readUint8Array(3)).join(), '1,2,3');
await tokenizer.readUint32().then(
  () => strictEqual(true, false),
  error => strictEqual(error instanceof FinishedStreamError, true)
);

const [major, minor] = process.versions.node.split('.').map(Number);

if (major > 22 || (major === 22 && minor >= 12) || (major === 20 && minor >= 19)) {
  strictEqual(typeof createRequire(import.meta.url)('@mistakster/readable-stream-tokenizer').Tokenizer, 'function');
}

console.log(`Node.js ${process.versions.node}: ok`);
