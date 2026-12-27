// a buffer above this size is let go once it is empty
const MAX_IDLE_CAPACITY = 64 * 1024;

/**
 * Bytes waiting to be read. Keeps its own copy of everything, so the source
 * can reuse its chunks, and the caller owns what it gets
 */
export class ByteQueue {
  constructor() {
    this.clear();
  }

  get length() {
    return this._end - this._start;
  }

  clear() {
    this._buffer = new Uint8Array(0);
    this._start = 0;
    this._end = 0;
  }

  /**
   * @param {Uint8Array} chunk
   */
  push(chunk) {
    if (this._end + chunk.byteLength > this._buffer.byteLength) {
      this._makeRoom(chunk.byteLength);
    }

    this._buffer.set(chunk, this._end);
    this._end += chunk.byteLength;
  }

  /**
   * @param {number} length not more than is waiting
   * @returns {Uint8Array}
   */
  take(length) {
    const value = this._buffer.slice(this._start, this._start + length);
    this._start += length;

    if (this.length === 0) {
      this._start = 0;
      this._end = 0;

      if (this._buffer.byteLength > MAX_IDLE_CAPACITY) {
        this.clear();
      }
    }

    return value;
  }

  // moves the data to the start, or to a larger buffer. The buffer at least doubles,
  // and stays no more than half full after moving, so each byte is copied a few times only
  _makeRoom(extra) {
    const needed = this.length + extra;
    const waiting = this._buffer.subarray(this._start, this._end);

    if (needed <= this._buffer.byteLength / 2) {
      this._buffer.copyWithin(0, this._start, this._end);
    } else {
      const buffer = new Uint8Array(Math.max(needed, this._buffer.byteLength * 2));
      buffer.set(waiting);
      this._buffer = buffer;
    }

    this._end -= this._start;
    this._start = 0;
  }
}
