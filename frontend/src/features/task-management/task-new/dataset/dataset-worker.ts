/**
 * The dataset Web Worker entry (task-new-basics design D2). One Worker reads
 * one file for one job: progress while reading, `analyzing` while parsing,
 * then a compact `FileSummary` (or one page of the preview record or column, a
 * prefill summary of the output columns only, or what a data split column
 * holds), every
 * message carrying the request's id. The parsed file never
 * leaves the Worker, which the page terminates after the answer. The main
 * thread creates it with
 * `new Worker(new URL("./dataset-worker.ts", import.meta.url), { type: "module" })`.
 */
import { analyzeDatasetText, previewDatasetPage, type ReadLimits } from "./analyze-dataset";
import { scanPrefillText, type PrefillLimits, type PrefillScanRequest } from "./prefill-scan";
import { readDatasetText } from "./read-dataset-stream";
import { checkSplitText } from "./split-check";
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

const LIMIT_KEYS = [
  "maxDepth",
  "maxNodes",
  "maxTextLength",
  "distinctValuesMax",
  "errorsMax",
] as const;

function limitsOf(value: unknown): PrefillLimits | null {
  if (!isPlainObject(value)) return null;
  const limits: Record<string, number> = {};
  for (const key of LIMIT_KEYS) {
    const limit = value[key];
    if (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 0) return null;
    limits[key] = limit;
  }
  return {
    maxDepth: limits.maxDepth ?? 0,
    maxNodes: limits.maxNodes ?? 0,
    maxTextLength: limits.maxTextLength ?? 0,
    distinctValuesMax: limits.distinctValuesMax ?? 0,
    errorsMax: limits.errorsMax ?? 0,
  };
}

/** The summary job's limits; null when they are not shaped as the page sends them. */
function readLimitsOf(value: unknown): ReadLimits | null {
  if (!isPlainObject(value)) return null;
  const { maxColumns, maxRecordBytes } = value;
  return typeof maxColumns === "number" && typeof maxRecordBytes === "number"
    ? { maxColumns, maxRecordBytes }
    : null;
}

/** The prefill job's request; null when it is not shaped as the page sends it. */
function prefillRequest(request: Readonly<Record<string, unknown>>): PrefillScanRequest | null {
  const sourcePath = pathOf(request.sourcePath);
  const limits = limitsOf(request.limits);
  const { outputColumns } = request;
  if (sourcePath === null || limits === null || !Array.isArray(outputColumns)) return null;
  const columns = outputColumns.filter((column): column is string => typeof column === "string");
  return { sourcePath, outputColumns: columns, limits };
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
  if (request.kind === "prefill") {
    // Only the output columns are read (Hard Rule 6); the parsed file stays here.
    const scan = prefillRequest(request);
    post({
      type: "prefill",
      requestId,
      summary: read.ok && scan !== null ? scanPrefillText(read.text, scan) : null,
    });
    return;
  }
  const column = typeof request.column === "string" ? request.column : undefined;
  if (request.kind === "splitCheck") {
    post({
      type: "splitCheck",
      requestId,
      result:
        read.ok && sourcePath !== null && column !== undefined
          ? checkSplitText(read.text, { source: sourcePath, column })
          : null,
    });
    return;
  }
  if (request.kind === "preview") {
    const page = typeof request.page === "number" ? request.page : 0;
    post({
      type: "preview",
      requestId,
      page: read.ok ? previewDatasetPage(read.text, sourcePath, page, undefined, column) : null,
    });
    return;
  }
  post({
    type: "result",
    requestId,
    outcome: read.ok
      ? analyzeDatasetText(read.text, {
          append: appendContext(request.append),
          sourcePath,
          limits: readLimitsOf(request.limits),
        })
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
