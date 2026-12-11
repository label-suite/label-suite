/**
 * Reads dataset files in Web Workers, one job at a time in the order asked
 * (task-new-basics design D2; ui-design §Web Worker 的讀取狀態; clarification
 * Q14). Each job gets its own Worker, terminated as soon as it answers or is
 * cancelled, so cancelling frees its memory at once.
 *
 * A job is one of: the first `read` of a file (checked against the dataset's
 * current source and columns when it is appended), a `summarize` of a file
 * already read under another record source, or a `preview` of its first
 * record. Every job reads the file again from its `File`: the page keeps only
 * the Worker's compact summaries, never a parsed file.
 *
 * The extension and the size are checked here, on the main thread, before a
 * first read's Worker exists: an oversized file is never read. Everything a
 * Worker sends is validated (worker-messages.ts); anything unexpected, an
 * `error` or a `messageerror`, is reported as unreadable. A cancelled job
 * reports nothing.
 *
 * The Worker is created from a module URL so Vite emits it as a same-origin
 * file: the CSP has no `worker-src` and falls back to `script-src`, so no blob
 * or data URL may be used.
 */
import type { FileSummary } from "./analyze-dataset";
import type { AppendContext, DatasetBlockReason, SourcePath } from "./record-source";
import {
  readWorkerMessage,
  type DatasetWorkerMessage,
  type DatasetWorkerRequest,
} from "./worker-messages";

export type { DatasetWorkerMessage, DatasetWorkerRequest } from "./worker-messages";

/** What one job asks of a file. */
export type DatasetJob =
  | { kind: "read" }
  | { kind: "summarize"; sourcePath: SourcePath }
  | { kind: "preview"; sourcePath: SourcePath | null };

/** The part of a Worker the reader uses; tests pass a stand-in. */
export interface DatasetWorkerPort {
  /** Sends the request. */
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

/** What the reader reports, per file id and job. */
export interface DatasetReaderEvents {
  /** The share of bytes read, as a whole percent; only ever increases within a job. */
  progress: (fileId: string, percent: number, job: DatasetJob) => void;
  /** Reading is done and the content is being parsed. */
  analyzing: (fileId: string, job: DatasetJob) => void;
  /** The file passed every check; its summary under the asked source. */
  accepted: (fileId: string, summary: FileSummary, job: DatasetJob) => void;
  /** The Worker blocked the file, or it could not be read. */
  blocked: (fileId: string, reason: DatasetReadFailure, job: DatasetJob) => void;
  /** The single-file preview's text; null when the file could not be shown. */
  preview: (fileId: string, text: string | null) => void;
}

/** How a reader is set up. */
export interface DatasetReaderOptions {
  /** Creates a Worker; the browser one unless a test passes a stand-in. */
  createWorker?: DatasetWorkerFactory;
  /** The creation options' `limits.datasetFileMaxBytes`. */
  maxBytes: () => number;
  /** The append context when a first read starts; null for the dataset's first file. */
  appendContext: () => AppendContext | null;
  /** Where results go. */
  events: DatasetReaderEvents;
}

/** The reader. */
export interface DatasetReader {
  /**
   * Queues a job. A first read checks the extension and size first and
   * returns the reason when the file is blocked right away; otherwise null.
   */
  enqueue: (fileId: string, file: File, job?: DatasetJob) => "format" | "size" | null;
  /** Stops and drops every job of the file; reports nothing. */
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

function percentOf(loaded: number, total: number): number {
  if (total <= 0) return 100;
  return Math.min(100, Math.floor((loaded / total) * 100));
}

interface QueuedJob {
  id: string;
  file: File;
  job: DatasetJob;
}

interface ActiveJob extends QueuedJob {
  worker: DatasetWorkerPort;
  percent: number;
}

function requestFor(queued: QueuedJob, append: () => AppendContext | null): DatasetWorkerRequest {
  const { file, job } = queued;
  if (job.kind === "preview") return { kind: "preview", file, sourcePath: job.sourcePath };
  if (job.kind === "summarize") {
    return { kind: "summarize", file, append: null, sourcePath: job.sourcePath };
  }
  return { kind: "summarize", file, append: append(), sourcePath: null };
}

/**
 * Passes one validated message on as its event; true when it ends the job.
 * Progress only ever increases within a job.
 */
function deliver(
  current: ActiveJob,
  message: DatasetWorkerMessage,
  events: DatasetReaderEvents,
): boolean {
  switch (message.type) {
    case "progress": {
      const percent = percentOf(message.loaded, message.total);
      if (percent > current.percent) {
        current.percent = percent;
        events.progress(current.id, percent, current.job);
      }
      return false;
    }
    case "analyzing":
      events.analyzing(current.id, current.job);
      return false;
    case "preview":
      events.preview(current.id, message.text);
      return true;
    case "result":
      if (message.outcome.status === "accepted") {
        events.accepted(current.id, message.outcome.summary, current.job);
      } else {
        events.blocked(current.id, message.outcome.reason, current.job);
      }
      return true;
  }
}

/** Creates a reader with its own queue. */
export function createDatasetReader(options: DatasetReaderOptions): DatasetReader {
  const createWorker = options.createWorker ?? createBrowserDatasetWorker;
  const { events } = options;
  const queue: QueuedJob[] = [];
  let active: ActiveJob | null = null;

  const finish = (current: ActiveJob): void => {
    current.worker.terminate();
    if (active === current) active = null;
    pump();
  };

  const fail = (current: ActiveJob): void => {
    if (current.job.kind === "preview") events.preview(current.id, null);
    else events.blocked(current.id, "unreadable", current.job);
    finish(current);
  };

  const handle = (current: ActiveJob, data: unknown): void => {
    if (active !== current) return;
    const message = readWorkerMessage(data);
    if (message === null) fail(current);
    else if (deliver(current, message, events)) finish(current);
  };

  function pump(): void {
    if (active !== null) return;
    const next = queue.shift();
    if (next === undefined) return;
    const current: ActiveJob = { ...next, worker: createWorker(), percent: 0 };
    active = current;
    current.worker.listen({
      message: (data) => {
        handle(current, data);
      },
      failure: () => {
        if (active === current) fail(current);
      },
    });
    current.worker.postMessage(requestFor(current, options.appendContext));
  }

  return {
    enqueue: (fileId, file, job = { kind: "read" }) => {
      if (job.kind === "read") {
        const blocked = precheckDatasetFile(file, options.maxBytes());
        if (blocked !== null) return blocked;
      }
      queue.push({ id: fileId, file, job });
      pump();
      return null;
    },
    cancel: (fileId) => {
      for (let index = queue.length - 1; index >= 0; index -= 1) {
        if (queue[index]?.id === fileId) queue.splice(index, 1);
      }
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
