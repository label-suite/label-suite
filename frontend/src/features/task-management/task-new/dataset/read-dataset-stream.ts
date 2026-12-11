/**
 * The Worker's reading loop (task-new-basics design D2): read the file in
 * chunks through `stream()`, report the bytes read (at most once per whole
 * percent), and decode each chunk as
 * it arrives with one strict streaming `TextDecoder` (BOM dropped). No chunk
 * is kept and the bytes are never copied into one buffer, so a file is held
 * once, as text. Kept apart from the Worker entry so it can be tested without
 * a Worker.
 */

/** The part of a File the loop reads. */
export interface StreamableFile {
  /** The size in bytes, for the progress total. */
  size: number;
  /** The content as a byte stream. */
  stream: () => ReadableStream<Uint8Array>;
}

/** Reads and decodes `file`; `{ ok: false }` when it is not valid UTF-8. */
export async function readDatasetText(
  file: StreamableFile,
  progress: (loaded: number, total: number) => void,
): Promise<{ ok: true; text: string } | { ok: false }> {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const reader = file.stream().getReader();
  let text = "";
  let loaded = 0;
  let reported = -1;
  // A read error is thrown on; only a decoding error means "not UTF-8".
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const piece = decodeOrNull(decoder, value);
    if (piece === null) {
      await reader.cancel();
      return { ok: false };
    }
    text += piece;
    loaded += value.length;
    // One report per whole percent: thousands of chunks would otherwise queue
    // thousands of messages on the page's main thread.
    const percent = file.size > 0 ? Math.floor((loaded / file.size) * 100) : 100;
    if (percent > reported) {
      reported = percent;
      progress(loaded, file.size);
    }
  }
  const rest = decodeOrNull(decoder);
  if (rest === null) return { ok: false };
  text += rest;
  return { ok: true, text: text.startsWith("\uFEFF") ? text.slice(1) : text };
}

/** Decodes the next chunk (or flushes with none); null when the bytes are not UTF-8. */
function decodeOrNull(decoder: TextDecoder, chunk?: Uint8Array): string | null {
  try {
    return chunk === undefined ? decoder.decode() : decoder.decode(chunk, { stream: true });
  } catch {
    return null;
  }
}
