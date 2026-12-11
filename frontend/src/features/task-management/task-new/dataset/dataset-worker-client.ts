/**
 * Reads dataset files in Web Workers, one file at a time in the order chosen
 * (task-new-basics design D2; ui-design §Web Worker 的讀取狀態; clarification
 * Q14). Each file gets its own Worker, terminated as soon as it answers or is
 * cancelled, so cancelling frees its memory at once.
 *
 * The extension and the size are checked here, on the main thread, before a
 * Worker exists: an oversized file is never read. Everything the Worker sends
 * is validated; anything unexpected, an `error` or a `messageerror`, is
 * reported as unreadable. A cancelled file reports nothing.
 *
 * The Worker is created from a module URL so Vite emits it as a same-origin
 * file: the CSP has no `worker-src` and falls back to `script-src`, so no blob
 * or data URL may be used.
 */
import {
  isPlainObject,
  type AcceptedDataset,
  type AppendContext,
  type DatasetBlockReason,
  type DatasetReadOutcome,
  type RecordSourceCandidate,
} from "./record-source";

/** What the main thread sends a Worker. */
export interface DatasetWorkerRequest {
  /** The file to read. */
  file: File;
  /** The current source and columns for an appended file; null for the first file. */
  append: AppendContext | null;
}

/** What a Worker sends back. */
export type DatasetWorkerMessage =
  | { type: "progress"; loaded: number; total: number }
  | { type: "analyzing" }
  | { type: "result"; outcome: DatasetReadOutcome };

/** The part of a Worker the reader uses; tests pass a stand-in. */
export interface DatasetWorkerPort {
  /** Sends the read request. */
  postMessage: (message: DatasetWorkerRequest) => void;
  /** Stops the Worker and frees its memory. */
  terminate: () => void;
  /** Registers the message and failure (`error`, `messageerror`) handlers. */
  listen: (handlers: { message: (data: unknown) => void; failure: () => void }) => void;
}

/** Creates one Worker. */
export type DatasetWorkerFactory = () => DatasetWorkerPort;

/** A file the reader kept out, or could not read. */
export type DatasetReadFailure = DatasetBlockReason | "unreadable";

/** What the reader reports, per file id. */
export interface DatasetReaderEvents {
  /** The share of bytes read, as a whole percent; only ever increases. */
  progress: (fileId: string, percent: number) => void;
  /** Reading is done and the content is being parsed. */
  analyzing: (fileId: string) => void;
  /** The file passed every check. */
  accepted: (fileId: string, dataset: AcceptedDataset) => void;
  /** The Worker blocked the file, or it could not be read. */
  blocked: (fileId: string, reason: DatasetReadFailure) => void;
}

/** How a reader is set up. */
export interface DatasetReaderOptions {
  /** Creates a Worker; the browser one unless a test passes a stand-in. */
  createWorker?: DatasetWorkerFactory;
  /** The creation options' `limits.datasetFileMaxBytes`. */
  maxBytes: () => number;
  /** The append context at the moment a file starts; null for the first file. */
  appendContext: () => AppendContext | null;
  /** Where results go. */
  events: DatasetReaderEvents;
}

/** The reader. */
export interface DatasetReader {
  /**
   * Checks the extension and size and queues the file; returns the reason
   * when it is blocked right away, null when it is queued.
   */
  enqueue: (fileId: string, file: File) => "format" | "size" | null;
  /** Stops reading or drops the queued file; reports nothing. */
  cancel: (fileId: string) => void;
  /** Stops and drops everything. */
  cancelAll: () => void;
}

/** The browser Worker, created the one way the build supports. */
export function createBrowserDatasetWorker(): DatasetWorkerPort {
  const worker = new Worker(new URL("./dataset-worker.ts", import.meta.url), { type: "module" });
  return {
    postMessage: (message) => {
      worker.postMessage(message);
    },
    terminate: () => {
      worker.terminate();
    },
    listen: ({ message, failure }) => {
      worker.addEventListener("message", (event: MessageEvent<unknown>) => {
        message(event.data);
      });
      worker.addEventListener("error", failure);
      worker.addEventListener("messageerror", failure);
    },
  };
}

/** The extension and size checks, in that order (system-design §前端檢查的順序與規則 1). */
export function precheckDatasetFile(
  file: { name: string; size: number },
  maxBytes: number,
): "format" | "size" | null {
  if (!file.name.toLowerCase().endsWith(".json")) return "format";
  return file.size > maxBytes ? "size" : null;
}

const BLOCK_REASONS: readonly DatasetBlockReason[] = [
  "format",
  "size",
  "encoding",
  "notJson",
  "columns",
];

function isCandidate(value: unknown): value is RecordSourceCandidate {
  return (
    isPlainObject(value) &&
    Array.isArray(value.path) &&
    value.path.every((step) => typeof step === "string" || typeof step === "number") &&
    typeof value.count === "number" &&
    typeof value.score === "number"
  );
}

function readOutcome(value: unknown): DatasetReadOutcome | null {
  if (!isPlainObject(value)) return null;
  if (value.status === "blocked") {
    const reason = BLOCK_REASONS.find((known) => known === value.reason);
    return reason === undefined ? null : { status: "blocked", reason };
  }
  const dataset = value.dataset;
  if (value.status !== "accepted" || !isPlainObject(dataset)) return null;
  const { candidates } = dataset;
  if (!Array.isArray(candidates) || !candidates.every(isCandidate)) return null;
  return { status: "accepted", dataset: { root: dataset.root, candidates } };
}

/** Validates a Worker message; null for anything unexpected. */
export function readWorkerMessage(data: unknown): DatasetWorkerMessage | null {
  if (!isPlainObject(data)) return null;
  if (data.type === "analyzing") return { type: "analyzing" };
  if (data.type === "progress") {
    const { loaded, total } = data;
    return typeof loaded === "number" && typeof total === "number"
      ? { type: "progress", loaded, total }
      : null;
  }
  if (data.type !== "result") return null;
  const outcome = readOutcome(data.outcome);
  return outcome === null ? null : { type: "result", outcome };
}

function percentOf(loaded: number, total: number): number {
  if (total <= 0) return 100;
  return Math.min(100, Math.floor((loaded / total) * 100));
}

interface QueuedFile {
  id: string;
  file: File;
}

interface ActiveFile {
  id: string;
  worker: DatasetWorkerPort;
  percent: number;
}

/** Creates a reader with its own queue. */
export function createDatasetReader(options: DatasetReaderOptions): DatasetReader {
  const createWorker = options.createWorker ?? createBrowserDatasetWorker;
  const { events } = options;
  const queue: QueuedFile[] = [];
  let active: ActiveFile | null = null;

  const finish = (current: ActiveFile): void => {
    current.worker.terminate();
    if (active === current) active = null;
    pump();
  };

  const handle = (current: ActiveFile, data: unknown): void => {
    if (active !== current) return;
    const message = readWorkerMessage(data);
    if (message === null) {
      events.blocked(current.id, "unreadable");
      finish(current);
    } else if (message.type === "progress") {
      const percent = percentOf(message.loaded, message.total);
      if (percent > current.percent) {
        current.percent = percent;
        events.progress(current.id, percent);
      }
    } else if (message.type === "analyzing") {
      events.analyzing(current.id);
    } else {
      if (message.outcome.status === "accepted")
        events.accepted(current.id, message.outcome.dataset);
      else events.blocked(current.id, message.outcome.reason);
      finish(current);
    }
  };

  function pump(): void {
    if (active !== null) return;
    const next = queue.shift();
    if (next === undefined) return;
    const current: ActiveFile = { id: next.id, worker: createWorker(), percent: 0 };
    active = current;
    current.worker.listen({
      message: (data) => {
        handle(current, data);
      },
      failure: () => {
        if (active !== current) return;
        events.blocked(current.id, "unreadable");
        finish(current);
      },
    });
    current.worker.postMessage({ file: next.file, append: options.appendContext() });
  }

  return {
    enqueue: (fileId, file) => {
      const blocked = precheckDatasetFile(file, options.maxBytes());
      if (blocked !== null) return blocked;
      queue.push({ id: fileId, file });
      pump();
      return null;
    },
    cancel: (fileId) => {
      const index = queue.findIndex((queued) => queued.id === fileId);
      if (index !== -1) queue.splice(index, 1);
      if (active?.id === fileId) finish(active);
    },
    cancelAll: () => {
      queue.length = 0;
      if (active !== null) {
        active.worker.terminate();
        active = null;
      }
    },
  };
}
