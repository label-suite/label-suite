/**
 * The dataset Web Worker entry (task-new-basics design D2). One Worker reads
 * one file for one job: progress while reading, `analyzing` while parsing,
 * then a compact `FileSummary` (or one page of the preview record), every
 * message carrying the request's id. The parsed file never
 * leaves the Worker, which the page terminates after the answer. The main
 * thread creates it with
 * `new Worker(new URL("./dataset-worker.ts", import.meta.url), { type: "module" })`.
 */
import { analyzeDatasetText, previewDatasetPage } from "./analyze-dataset";
import { readDatasetText } from "./read-dataset-stream";
import { isPlainObject, type AppendContext, type SourcePath } from "./record-source";
import type { DatasetWorkerMessage } from "./worker-messages";

function post(message: DatasetWorkerMessage): void {
  globalThis.postMessage(message);
}

function pathOf(value: unknown): SourcePath | null {
  if (!Array.isArray(value)) return null;
  return value.filter(
    (step): step is string | number => typeof step === "string" || typeof step === "number",
  );
}

function appendContext(value: unknown): AppendContext | null {
  if (!isPlainObject(value)) return null;
  const sourcePath = pathOf(value.sourcePath);
  const { columns } = value;
  if (sourcePath === null || !Array.isArray(columns)) return null;
  const names = columns.filter((column): column is string => typeof column === "string");
  return { sourcePath, columns: names };
}

async function run(
  request: Readonly<Record<string, unknown>>,
  file: File,
  requestId: number,
): Promise<void> {
  const read = await readDatasetText(file, (loaded, total) => {
    post({ type: "progress", requestId, loaded, total });
  });
  post({ type: "analyzing", requestId });
  const sourcePath = pathOf(request.sourcePath);
  if (request.kind === "preview") {
    const page = typeof request.page === "number" ? request.page : 0;
    post({
      type: "preview",
      requestId,
      page: read.ok ? previewDatasetPage(read.text, sourcePath, page) : null,
    });
    return;
  }
  post({
    type: "result",
    requestId,
    outcome: read.ok
      ? analyzeDatasetText(read.text, { append: appendContext(request.append), sourcePath })
      : { status: "blocked", reason: "encoding" },
  });
}

globalThis.addEventListener("message", (event: MessageEvent<unknown>) => {
  const request = event.data;
  if (
    !isPlainObject(request) ||
    !(request.file instanceof File) ||
    typeof request.requestId !== "number"
  ) {
    throw new Error("dataset worker: expected a file and a request id");
  }
  const { requestId } = request;
  run(request, request.file, requestId).catch(() => {
    // An unhandled rejection does not reach the Worker's `error` event in
    // every browser, so a failed read says so; the client reports any
    // message it does not know as unreadable.
    globalThis.postMessage({ type: "failed", requestId });
  });
});
