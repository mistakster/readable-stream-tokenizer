# readable-stream-tokenizer

## Description

This module provides a `Tokenizer` class that facilitates the reading of binary data from a ReadableStream.
It allows for reading various types of data such as Uint32 and Uint8Array from the stream asynchronously.

## Usage

```bash
npm install @mistakster/readable-stream-tokenizer
```

To use this module, first, import it into your project:

```javascript
import { Tokenizer } from '@mistakster/readable-stream-tokenizer';
```

Then, you can create an instance of the `Tokenizer` class by passing a ReadableStream as a parameter:

```javascript
const tokenizer = new Tokenizer(stream);
```

The stream is locked to the tokenizer. Its chunks must be `ArrayBuffer`, or views of one such as
`Uint8Array`; a view is read as its bytes.

The tokenizer collects as many bytes as you ask for in memory. When the length comes from
the other side, as with `readUint8Array(await readUint32())`, set a limit:

```javascript
const tokenizer = new Tokenizer(stream, { maxLength: 1024 * 1024 });
```

`maxLength` is a number of bytes, zero or more; other values throw a `RangeError`. It applies to
`readUint8Array()` only. A large read may need several times its length in memory for a while.

## Methods

### `readUint32()`

Reads a big-endian Uint32 value from the stream and returns a Promise resolving to the read Uint32 value.

### `readUint8Array(length)`

Reads a Uint8Array of specified length from the stream and returns a Promise resolving to the read Uint8Array.

* `length`: The number of bytes to read, a non-negative integer. Other values, and values over
  `maxLength`, are rejected with a `RangeError`.

The returned array is a copy, which you own. Calls may overlap: they are answered in the order
they were made.

### `cancel(reason)`

Cancels the stream and drops the unread bytes. A pending read rejects with a `FinishedStreamError`.

### `releaseLock()`

Releases the stream, so something else can read it, and returns the bytes which the tokenizer
had taken from the stream but not read yet. It throws a `TypeError` while a read is pending.
After a chunk has been lost to an error, the stream goes on from the chunk after it.

## Example

```javascript
import { Tokenizer } from '@mistakster/readable-stream-tokenizer';

async function readUrl(url, abortController) {
  const res = await fetch(url, {
    signal: abortController.signal
  });

  const tokenizer = new Tokenizer(res.body);

  try {
    const uint32Value = await tokenizer.readUint32();
    console.log("Read Uint32 value:", uint32Value);

    const uint8Array = await tokenizer.readUint8Array(10);
    console.log("Read Uint8Array:", uint8Array);
  } catch (error) {
    console.error("Error occurred:", error);
  } finally {
    // closes the connection, if there is more data than we have read. Not awaited: for a
    // cloned response it settles only when the other copy is cancelled too
    tokenizer.cancel().catch(() => {});
  }
}
```

## Error Handling

An error of the stream rejects the read which needs more data.
If the stream is finished before the expected data is read, a `FinishedStreamError` is thrown,
and the bytes received so far can still be read.
A chunk of a wrong type, or one which cannot be stored, rejects the read, and every later read
which needs more data rejects with the same error.

## Note

This is an ES module built on the web streams API. It is made for modern browsers, and also runs in
Node.js 18 or later: load it with `import`. Node.js 20.19+ and 22.12+ can load it with `require()` too.

## History

### 2.0.0

- *[breaking]* Only the package itself can be imported, not the files inside it
- *[breaking]* A wrong `length` is rejected, and so is a chunk which is not an `ArrayBuffer` or a view of one
- *[breaking]* TypeScript: the stream has to be typed with such chunks, not `ReadableStream<unknown>`
- Fixed the package not being found when imported by name
- Fixed a crash when the stream failed before the first read, and a memory leak
- Fixed wrong data from overlapping calls
- Large reads made of many small chunks are fast
- Added `cancel()`, `releaseLock()` and the `maxLength` option

## License

MIT
