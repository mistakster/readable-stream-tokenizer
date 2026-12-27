import { ByteQueue } from './ByteQueue.mjs';
import { FinishedStreamError } from './FinishedStreamError.mjs';

const typeOf = value => Object.prototype.toString.call(value).slice(8, -1);

// the bytes of a chunk, as TextDecoder or Blob would see them
function toBytes(chunk) {
  if (ArrayBuffer.isView(chunk)) {
    // a typed array which no longer fits its buffer looks empty. keys() throws for it,
    // as reading a DataView does. Without this, its bytes would be skipped over
    if (chunk.byteLength === 0 && typeOf(chunk) !== 'DataView') {
      Uint8Array.prototype.keys.call(chunk);
    }

    return new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }

  if (typeOf(chunk) === 'ArrayBuffer') {
    return new Uint8Array(chunk);
  }

  throw new TypeError(`Chunks must be ArrayBuffer or a view of one, got ${typeOf(chunk)}`);
}

export class Tokenizer {
  /**
   * @param {ReadableStream} stream
   * @param {Object} [options]
   * @param {number} [options.maxLength] the longest read to allow
   */
  constructor(stream, { maxLength = Number.MAX_SAFE_INTEGER } = {}) {
    // a limit which compares with nothing, like NaN, would allow any length
    if (typeof maxLength !== 'number' || !(maxLength >= 0)) {
      throw new RangeError('maxLength must be a number of bytes, zero or more');
    }

    this._reader = stream.getReader();
    this._maxLength = maxLength;
    this._bytes = new ByteQueue();
    // calls are served one after another, in the order they were made
    this._last = Promise.resolve();
    this._pending = 0;
    this._badChunk = null;
    this._cancelled = false;
  }

  /**
   * @returns {Promise<number>} the next four bytes, as a big-endian unsigned integer
   */
  async readUint32() {
    const value = this._takeNow(4) ?? await this._enqueue(4);
    return new DataView(value.buffer).getUint32(0);
  }

  /**
   * @param {number} length
   * @returns {Promise<Uint8Array>}
   */
  async readUint8Array(length) {
    if (!Number.isSafeInteger(length) || length < 0 || length > this._maxLength) {
      throw new RangeError(typeof length === 'number' ? `Cannot read ${length} bytes` : 'The length must be a number');
    }

    return this._takeNow(length) ?? this._enqueue(length);
  }

  /**
   * Gives up on the stream: cancels the source and drops the unread bytes
   * @param {*} [reason]
   * @returns {Promise<void>}
   */
  cancel(reason) {
    this._cancelled = true;
    // nothing is left to protect from a lost chunk
    this._badChunk = null;
    this._bytes.clear();
    return this._reader.cancel(reason);
  }

  /**
   * Lets the stream be read by somebody else. The tokenizer cannot be used afterwards
   * @returns {Uint8Array} the bytes taken from the stream but not read yet
   */
  releaseLock() {
    if (this._pending > 0) {
      throw new TypeError('Cannot release the stream while a read is pending');
    }

    const rest = this._bytes.take(this._bytes.length);
    this._reader.releaseLock();
    return rest;
  }

  // without waiting, when the bytes are here and no earlier call is still waiting
  _takeNow(length) {
    return this._pending === 0 && this._bytes.length >= length ? this._bytes.take(length) : null;
  }

  _enqueue(length) {
    this._pending += 1;

    const result = this._last.then(() => this._read(length));
    const settled = () => {
      this._pending -= 1;
    };
    // a failed read must not stop the ones after it
    this._last = result.then(settled, settled);

    return result;
  }

  async _read(length) {
    while (this._bytes.length < length) {
      // a chunk has been lost, so the data after it would be read from a wrong place
      if (this._badChunk) {
        throw this._badChunk;
      }

      const { done, value } = await this._reader.read();

      // a chunk may arrive just before cancel(), which has dropped the bytes in front of it
      if (done || this._cancelled) {
        throw new FinishedStreamError('ReadableStream has been finished');
      }

      try {
        const chunk = toBytes(value);

        // the whole read is in this chunk: copy it out once, and keep the rest
        if (this._bytes.length === 0 && chunk.byteLength >= length) {
          const result = new Uint8Array(chunk.subarray(0, length));
          this._bytes.push(chunk.subarray(length));
          return result;
        }

        this._bytes.push(chunk);
      } catch (error) {
        this._badChunk = error;
      }
    }

    return this._bytes.take(length);
  }
}
