/**
 * The dataset Web Worker entry (task-new-basics design D2). It reads one file
 * per Worker: progress while reading, `analyzing` while parsing, then the
 * outcome, which carries the parsed records but never the file's text. The
 * main thread creates it with
 * `new Worker(new URL("./dataset-worker.ts", import.meta.url), { type: "module" })`
 * and terminates it after the outcome.
 */
import type { DatasetWorkerMessage } from "./dataset-worker-client";
import { readDatasetStream } from "./read-dataset-stream";
import { isPlainObject, type AppendContext } from "./record-source";

function post(message: DatasetWorkerMessage): void {
  globalThis.postMessage(message);
}

function appendContext(value: unknown): AppendContext | null {
  if (!isPlainObject(value)) return null;
  const { sourcePath, columns } = value;
  if (!Array.isArray(sourcePath) || !Array.isArray(columns)) return null;
  const path = sourcePath.filter(
    (step): step is string | number => typeof step === "string" || typeof step === "number",
  );
  const names = columns.filter((column): column is string => typeof column === "string");
  return { sourcePath: path, columns: names };
}

globalThis.addEventListener("message", (event: MessageEvent<unknown>) => {
  const request = event.data;
  if (!isPlainObject(request) || !(request.file instanceof File)) {
    throw new Error("dataset worker: expected a file");
  }
  readDatasetStream(request.file, appendContext(request.append), post)
    .then((outcome) => {
      post({ type: "result", outcome });
    })
    .catch(() => {
      // An unhandled rejection does not reach the Worker's `error` event in
      // every browser, so a failed read says so; the client reports any
      // message it does not know as unreadable.
      globalThis.postMessage({ type: "failed" });
    });
});
