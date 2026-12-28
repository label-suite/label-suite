/**
 * A Web Worker stand-in for the screen tests (task-new-basics design D2):
 * jsdom has no Worker. A stand-in waits for the test: it reports progress,
 * fails, or finishes by reading the file's bytes and running the same per-file
 * checks the real Worker runs. `finishAll` finishes every file in turn.
 */
import type {
  DatasetWorkerFactory,
  DatasetWorkerPort,
  DatasetWorkerRequest,
} from "./dataset-worker-client";
import {
  PREVIEW_PAGE_CHARACTERS,
  analyzeDatasetBytes,
  previewDatasetPage,
} from "./analyze-dataset";
import { scanPrefillBytes } from "./prefill-scan";
import { decodeDatasetText } from "./record-source";
import { checkSplitText } from "./split-check";

/** One stand-in the test can drive. */
export interface WorkerHandle {
  /** The request it was sent. */
  request: DatasetWorkerRequest | null;
  /** True once terminated. */
  terminated: boolean;
  /** True once it has answered. */
  finished: boolean;
  /** Reports bytes read. */
  progress: (loaded: number, total: number) => void;
  /** Reads the file and answers with the real checks' outcome. */
  finish: () => Promise<void>;
  /** Fails as a crashed Worker would. */
  fail: () => void;
}

/** The stand-ins created so far and the factory that creates them. */
export interface WorkerStandIns {
  /** Every stand-in, in creation order. */
  workers: WorkerHandle[];
  /** Pass to `resetTaskNewDraft({ createWorker })`. */
  createWorker: DatasetWorkerFactory;
}

/** Creates stand-ins that wait for the test; `pageSize` sets the preview's page size. */
export function workerStandIns(pageSize = PREVIEW_PAGE_CHARACTERS): WorkerStandIns {
  const workers: WorkerHandle[] = [];
  const createWorker = (): DatasetWorkerPort => {
    let send: (data: unknown) => void = () => undefined;
    // Every message carries the request's id, as the real Worker's do.
    const deliver = (data: Record<string, unknown>): void => {
      send({ ...data, requestId: handle.request?.requestId });
    };
    let failure: () => void = () => undefined;
    const handle: WorkerHandle = {
      request: null,
      terminated: false,
      finished: false,
      progress: (loaded, total) => {
        deliver({ type: "progress", loaded, total });
      },
      finish: async () => {
        const request = handle.request;
        if (request === null || handle.finished) return;
        handle.finished = true;
        const bytes = new Uint8Array(await request.file.arrayBuffer());
        deliver({ type: "progress", loaded: bytes.length, total: bytes.length });
        deliver({ type: "analyzing" });
        if (request.kind === "preview") {
          const decoded = decodeDatasetText(bytes);
          deliver({
            type: "preview",
            page: decoded.ok
              ? previewDatasetPage(
                  decoded.text,
                  request.sourcePath,
                  request.page,
                  pageSize,
                  request.column,
                )
              : null,
          });
          return;
        }
        if (request.kind === "prefill") {
          deliver({ type: "prefill", summary: scanPrefillBytes(bytes, request) });
          return;
        }
        if (request.kind === "splitCheck") {
          const { sourcePath: source, column } = request;
          const decoded = decodeDatasetText(bytes);
          deliver({
            type: "splitCheck",
            result: decoded.ok ? checkSplitText(decoded.text, { source, column }) : null,
          });
          return;
        }
        const { append, sourcePath, limits } = request;
        deliver({
          type: "result",
          outcome: analyzeDatasetBytes(bytes, { append, sourcePath, limits }),
        });
      },
      fail: () => {
        failure();
      },
    };
    workers.push(handle);
    return {
      listen: ({ message, failure: onFailure }) => {
        send = message;
        failure = onFailure;
      },
      terminate: () => {
        handle.terminated = true;
      },
      postMessage: (request) => {
        handle.request = request;
      },
    };
  };
  return { workers, createWorker };
}

/**
 * Finishes the file being read, then the next one the reader starts, until
 * none is left. Wrap it in `act` when a component renders the store.
 */
export async function finishAll(standIns: WorkerStandIns): Promise<void> {
  for (;;) {
    const next = standIns.workers.find((worker) => !worker.finished && !worker.terminated);
    if (next === undefined) return;
    await next.finish();
  }
}
