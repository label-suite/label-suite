/**
 * jsdom's Blob (and File) has no `stream()`, which Node's fetch uses to send
 * a multipart body from Node 26 on; without it the send ends in "Premature
 * close". The browser's Blob has it, so the stand-in reads the bytes the
 * same way. Imported for its side effect, only by tests that send multipart
 * requests; applied once.
 */
if (typeof Blob.prototype.stream !== "function") {
  Object.defineProperty(Blob.prototype, "stream", {
    configurable: true,
    writable: true,
    value: function stream(this: Blob): ReadableStream<Uint8Array> {
      const read = this.arrayBuffer();
      return new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(new Uint8Array(await read));
          controller.close();
        },
      });
    },
  });
}

/**
 * The multipart forms handed to `fetch` for `url`, in order. Under jsdom the
 * parts are jsdom Blobs, which Node 26's fetch cannot stream back into the
 * intercepted request's body ("Premature close") though it sends them, so a
 * handler reads the form the page handed to `fetch` instead of the request.
 */
export function sentForms(calls: readonly unknown[][], url: string): FormData[] {
  return calls.flatMap(([input, init]) => {
    const target = input instanceof Request ? input.url : String(input);
    const body: unknown =
      typeof init === "object" && init !== null ? Reflect.get(init, "body") : null;
    return target === url && body instanceof FormData ? [body] : [];
  });
}
