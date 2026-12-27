export interface TokenizerOptions {
  /** The longest read to allow */
  maxLength?: number;
}

export class Tokenizer {
  constructor(stream: ReadableStream<ArrayBufferView | ArrayBuffer>, options?: TokenizerOptions);

  /** The next four bytes, as a big-endian unsigned integer */
  readUint32(): Promise<number>;

  readUint8Array(length: number): Promise<Uint8Array>;

  /** Cancels the source and drops the unread bytes */
  cancel(reason?: unknown): Promise<void>;

  /** Releases the stream and returns the bytes taken from it but not read yet */
  releaseLock(): Uint8Array;
}
