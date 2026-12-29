/**
 * Reads dataset files in Web Workers, one job at a time in the order asked
 * (task-new-basics design D2; ui-design §Web Worker 的讀取狀態; clarification
 * Q14). Each job gets its own Worker, terminated as soon as it answers or is
 * cancelled, so cancelling frees its memory at once.
 *
 * A job is one of: the first `read` of a file (checked against the dataset's
 * current source and columns when it is appended), a `summarize` of a file
 * already read under another record source, or one `preview` page of its
 * first record (or of one column of it), a `prefill` summary of its output
 * columns for the label settings (#761 api-contract §帶入的資料不經 API), or a
 * `splitCheck` of the column chosen as the data split. Every job reads the file again from its `File`: the page
 * keeps only the Worker's compact summaries, never a parsed file.
 *
 * Every job gets an id, sent to its Worker as the request id; a message that
 * does not carry it is refused, and `cancelJob` stops one job (terminating its
 * Worker, or dropping it from the queue) so a stale answer never arrives.
 *
 * The extension, the name and the size are checked here, on the main thread, before a
 * first read's Worker exists: an oversized file is never read. Everything a
 * Worker sends is validated (worker-messages.ts); anything unexpected, an
 * `error` or a `messageerror`, is reported as unreadable. A cancelled job
 * reports nothing.
 *
 * The Worker is created from a module URL so Vite emits it as a same-origin
 * file: the CSP has no `worker-src` and falls back to `script-src`, so no blob
 * or data URL may be used.
 */
import type { FileSummary, PreviewPage, ReadLimits } from "./analyze-dataset";
import { isAcceptedName } from "./dataset-limits";
import type { PrefillFileSummary, PrefillLimits } from "./prefill-scan";
import type { AppendContext, DatasetBlockReason, SourcePath } from "./record-source";
import type { SplitCheckResult } from "./split-check";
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
  | {
      kind: "preview";
      sourcePath: SourcePath | null;
      page: number;
      /** Shows only this column of the current source's first record. */
      column?: string;
    }
  | {
      kind: "splitCheck";
      sourcePath: SourcePath;
      /** The column chosen as the data split; the Worker reads nothing else. */
      column: string;
    }
  | {
      kind: "prefill";
      sourcePath: SourcePath;
      /** The output columns' names; the Worker reads nothing else (Hard Rule 6). */
      outputColumns: readonly string[];
      limits: PrefillLimits;
    };

/** A job as the reader runs it: with its id. */
export type TrackedJob = DatasetJob & {
  /** The job's id, unique within the reader. */
  readonly id: number;
};

/** What is checked before a Worker reads a file. */
export type PrecheckReason = "format" | "name" | "size";

/** What `enqueue` did: blocked a first read at once, or queued the job. */
export type EnqueueResult = { blocked: PrecheckReason } | { jobId: number };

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
  progress: (fileId: string, percent: number, job: TrackedJob) => void;
  /** Reading is done and the content is being parsed. */
  analyzing: (fileId: string, job: TrackedJob) => void;
  /** The file passed every check; its summary under the asked source. */
  accepted: (fileId: string, summary: FileSummary, job: TrackedJob) => void;
  /** The Worker blocked the file, or it could not be read; `n` is the record at fault. */
  blocked: (fileId: string, reason: DatasetReadFailure, job: TrackedJob, n?: number) => void;
  /** One page of the single-file preview; null when the file could not be shown. */
  preview: (fileId: string, page: PreviewPage | null, job: TrackedJob) => void;
  /** A prefill job's summary; null when the file could not be read again. */
  prefill?: (fileId: string, summary: PrefillFileSummary | null, job: TrackedJob) => void;
  /** What a data split column holds; null when the file could not be read again. */
  splitCheck?: (fileId: string, result: SplitCheckResult | null, job: TrackedJob) => void;
}

/** How a reader is set up. */
export interface DatasetReaderOptions {
  /** Creates a Worker; the browser one unless a test passes a stand-in. */
  createWorker?: DatasetWorkerFactory;
  /** The creation options' `limits.datasetFileMaxBytes`. */
  maxBytes: () => number;
  /** The limits on what a file holds, from the same options. */
  readLimits: () => ReadLimits;
  /** The append context when a first read starts; null for the dataset's first file. */
  appendContext: () => AppendContext | null;
  /** Where results go. */
  events: DatasetReaderEvents;
}

/** The reader. */
export interface DatasetReader {
  /**
   * Queues a job. A first read checks the extension and size first and is
   * blocked right away when they fail; otherwise the job's id is returned.
   */
  enqueue: (fileId: string, file: File, job?: DatasetJob) => EnqueueResult;
  /** Stops and drops every job of the file; reports nothing. */
  cancel: (fileId: string) => void;
  /** Stops and drops one job; reports nothing. */
  cancelJob: (jobId: number) => void;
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

/** The extension, name and size checks, in that order (system-design §前端檢查的順序與規則 1). */
export function precheckDatasetFile(
  file: { name: string; size: number },
  maxBytes: number,
): PrecheckReason | null {
  if (!file.name.toLowerCase().endsWith(".json")) return "format";
  if (!isAcceptedName(file.name)) return "name";
  return file.size > maxBytes ? "size" : null;
}

function percentOf(loaded: number, total: number): number {
  if (total <= 0) return 100;
  return Math.min(100, Math.floor((loaded / total) * 100));
}

interface QueuedJob {
  id: string;
  file: File;
  job: TrackedJob;
}

interface ActiveJob extends QueuedJob {
  worker: DatasetWorkerPort;
  percent: number;
}

function requestFor(
  queued: QueuedJob,
  { appendContext, readLimits }: Pick<DatasetReaderOptions, "appendContext" | "readLimits">,
): DatasetWorkerRequest {
  const { file, job } = queued;
  const requestId = job.id;
  if (job.kind === "preview") {
    const { sourcePath, page, column } = job;
    const request = { kind: "preview", requestId, file, sourcePath, page } as const;
    return column === undefined ? request : { ...request, column };
  }
  if (job.kind === "splitCheck") {
    const { sourcePath, column } = job;
    return { kind: "splitCheck", requestId, file, sourcePath, column };
  }
  if (job.kind === "prefill") {
    return {
      kind: "prefill",
      requestId,
      file,
      sourcePath: job.sourcePath,
      outputColumns: [...job.outputColumns],
      limits: job.limits,
    };
  }
  const append = job.kind === "read" ? appendContext() : null;
  const sourcePath = job.kind === "read" ? null : job.sourcePath;
  return { kind: "summarize", requestId, file, append, sourcePath, limits: readLimits() };
}

/** How each job ends: a preview with a page, a prefill and a split check with their own answer. */
const ANSWER_OF = {
  read: "result",
  summarize: "result",
  preview: "preview",
  prefill: "prefill",
  splitCheck: "splitCheck",
} as const satisfies Record<DatasetJob["kind"], DatasetWorkerMessage["type"]>;

function allowed(job: TrackedJob, message: DatasetWorkerMessage): boolean {
  if (message.type === "progress" || message.type === "analyzing") return true;
  return message.type === ANSWER_OF[job.kind];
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
      events.preview(current.id, message.page, current.job);
      return true;
    case "prefill":
      events.prefill?.(current.id, message.summary, current.job);
      return true;
    case "splitCheck":
      events.splitCheck?.(current.id, message.result, current.job);
      return true;
    case "result":
      if (message.outcome.status === "accepted") {
        events.accepted(current.id, message.outcome.summary, current.job);
      } else {
        const { outcome } = message;
        const at = outcome.reason === "recordSize" ? [outcome.n] : [];
        events.blocked(current.id, outcome.reason, current.job, ...at);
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
  let lastId = 0;

  const finish = (current: ActiveJob): void => {
    current.worker.terminate();
    if (active === current) active = null;
    pump();
  };

  const fail = (current: ActiveJob): void => {
    if (current.job.kind === "preview") events.preview(current.id, null, current.job);
    else if (current.job.kind === "prefill") events.prefill?.(current.id, null, current.job);
    else if (current.job.kind === "splitCheck") events.splitCheck?.(current.id, null, current.job);
    else events.blocked(current.id, "unreadable", current.job);
    finish(current);
  };

  const handle = (current: ActiveJob, data: unknown): void => {
    if (active !== current) return;
    const message = readWorkerMessage(data);
    if (
      message === null ||
      message.requestId !== current.job.id ||
      !allowed(current.job, message)
    ) {
      fail(current);
    } else if (deliver(current, message, events)) finish(current);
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
    current.worker.postMessage(requestFor(current, options));
  }

  return {
    enqueue: (fileId, file, job = { kind: "read" }) => {
      if (job.kind === "read") {
        const blocked = precheckDatasetFile(file, options.maxBytes());
        if (blocked !== null) return { blocked };
      }
      lastId += 1;
      const jobId = lastId;
      queue.push({ id: fileId, file, job: { ...job, id: jobId } });
      pump();
      return { jobId };
    },
    cancel: (fileId) => {
      for (let index = queue.length - 1; index >= 0; index -= 1) {
        if (queue[index]?.id === fileId) queue.splice(index, 1);
      }
      if (active?.id === fileId) finish(active);
    },
    cancelJob: (jobId) => {
      const index = queue.findIndex((queued) => queued.job.id === jobId);
      if (index >= 0) queue.splice(index, 1);
      if (active?.job.id === jobId) finish(active);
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
