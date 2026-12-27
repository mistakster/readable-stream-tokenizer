export interface TokenizerOptions {
  /** The longest read to allow */
  maxLength?: number;
}

/** An array which owns its memory, so it can go to `Blob` and the like */
type Bytes = ReturnType<Uint8Array['slice']>;

// without this, every declaration in the file would be exported
export {};

export class Tokenizer {
  /** The chunks of the stream are read as bytes, whatever the type of the view */
  constructor(stream: ReadableStream<ArrayBufferView | ArrayBuffer>, options?: TokenizerOptions);

  /** The next four bytes, as a big-endian unsigned integer */
  readUint32(): Promise<number>;

  readUint8Array(length: number): Promise<Bytes>;

  /** Cancels the source and drops the unread bytes */
  cancel(reason?: unknown): Promise<void>;

  /** Releases the stream and returns the bytes taken from it but not read yet */
  releaseLock(): Bytes;
}
