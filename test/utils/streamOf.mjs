/**
 * A stream which hands out one chunk per pull, without delays
 * @param {Iterable} chunks
 * @returns {ReadableStream}
 */
export function streamOf(chunks) {
  const iterator = chunks[Symbol.iterator]();

  return new ReadableStream({
    pull(controller) {
      const { done, value } = iterator.next();

      if (done) {
        controller.close();
      } else {
        controller.enqueue(value);
      }
    }
  });
}

/**
 * The same, but each chunk arrives later, as from a network
 * @param {Iterable} chunks
 * @returns {ReadableStream}
 */
export function slowStreamOf(chunks) {
  async function* arriving() {
    for (const chunk of chunks) {
      await new Promise(resolve => setTimeout(resolve, 5));
      yield chunk;
    }
  }

  return ReadableStream.from(arriving());
}

export const bytes = (...values) => new Uint8Array(values);
