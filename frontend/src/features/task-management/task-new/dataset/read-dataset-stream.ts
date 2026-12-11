/**
 * The Worker's reading loop (task-new-basics design D2): read the file in
 * chunks through `stream()`, report the bytes read, then run the per-file
 * checks on the whole content. Kept apart from the Worker entry so it can be
 * tested without a Worker.
 */
import type { DatasetWorkerMessage } from "./dataset-worker-client";
import { analyzeDatasetBytes, type AppendContext, type DatasetReadOutcome } from "./record-source";

/** The part of a File the loop reads. */
export interface StreamableFile {
  /** The size in bytes, for the progress total. */
  size: number;
  /** The content as a byte stream. */
  stream: () => ReadableStream<Uint8Array>;
}

function concat(chunks: readonly Uint8Array[], length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return bytes;
}

/** Reads `file`, reporting progress and then analyzing, and returns the checked outcome. */
export async function readDatasetStream(
  file: StreamableFile,
  append: AppendContext | null,
  report: (message: DatasetWorkerMessage) => void,
): Promise<DatasetReadOutcome> {
  const reader = file.stream().getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    report({ type: "progress", loaded, total: file.size });
  }
  report({ type: "analyzing" });
  return analyzeDatasetBytes(concat(chunks, loaded), append);
}
