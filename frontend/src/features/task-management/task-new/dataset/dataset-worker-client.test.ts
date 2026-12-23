/**
 * The dataset reader on the main thread (task-new-basics design D2; ui-design
 * §Web Worker 的讀取狀態; clarification Q14). jsdom has no Worker, so the
 * Worker factory is replaced by a stand-in the test drives by hand; the real
 * Worker is covered by e2e.
 */
import { describe, expect, it, vi } from "vitest";

import {
  createDatasetReader,
  type DatasetReaderEvents,
  type DatasetWorkerPort,
  type DatasetWorkerRequest,
} from "./dataset-worker-client";

const MAX_BYTES = 1000;

/** A compact result, as a Worker sends it. */
const SUMMARY = { candidates: [], sourcePath: null, source: null };

const READ_LIMITS = { maxColumns: 1_000, maxRecordBytes: 1_048_576 };

/** A Worker stand-in: records what it was sent and lets the test answer. */
class FakeWorker implements DatasetWorkerPort {
  requests: DatasetWorkerRequest[] = [];
  terminated = false;
  private handlers: { message: (data: unknown) => void; failure: () => void } | null = null;

  postMessage(message: DatasetWorkerRequest): void {
    this.requests.push(message);
  }

  terminate(): void {
    this.terminated = true;
  }

  listen(handlers: { message: (data: unknown) => void; failure: () => void }): void {
    this.handlers = handlers;
  }

  /** Answers with the request's id, unless the message names one itself. */
  send(data: Record<string, unknown>): void {
    this.handlers?.message({ requestId: this.requests.at(-1)?.requestId, ...data });
  }

  fail(): void {
    this.handlers?.failure();
  }

  accept(): void {
    this.send({
      type: "result",
      outcome: { status: "accepted", summary: SUMMARY },
    });
  }
}

function file(name: string, size = 10): File {
  return new File([new Uint8Array(size)], name);
}

function setup() {
  const workers: FakeWorker[] = [];
  const events = {
    progress: vi.fn<DatasetReaderEvents["progress"]>(),
    analyzing: vi.fn<DatasetReaderEvents["analyzing"]>(),
    accepted: vi.fn<DatasetReaderEvents["accepted"]>(),
    blocked: vi.fn<DatasetReaderEvents["blocked"]>(),
    preview: vi.fn<DatasetReaderEvents["preview"]>(),
    prefill: vi.fn<NonNullable<DatasetReaderEvents["prefill"]>>(),
    splitCheck: vi.fn<NonNullable<DatasetReaderEvents["splitCheck"]>>(),
  };
  const reader = createDatasetReader({
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    maxBytes: () => MAX_BYTES,
    readLimits: () => READ_LIMITS,
    appendContext: () => ({ sourcePath: ["train"], columns: ["id"] }),
    events,
  });
  return { reader, workers, events };
}

describe("createDatasetReader", () => {
  it("reads files one at a time, the second only after the first finishes", () => {
    const { reader, workers, events } = setup();

    expect(reader.enqueue("a", file("a.json"))).toEqual({ jobId: 1 });
    expect(reader.enqueue("b", file("b.json"))).toEqual({ jobId: 2 });
    expect(workers).toHaveLength(1);
    const [first] = workers[0]?.requests ?? [];
    expect(first?.file.name).toBe("a.json");
    expect({ ...first, file: null }).toEqual({
      kind: "summarize",
      requestId: 1,
      file: null,
      append: { sourcePath: ["train"], columns: ["id"] },
      sourcePath: null,
      limits: READ_LIMITS,
    });

    workers[0]?.accept();

    expect(events.accepted).toHaveBeenCalledWith("a", SUMMARY, { kind: "read", id: 1 });
    expect(workers[0]?.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    expect(workers[1]?.requests[0]?.file.name).toBe("b.json");
  });

  it("blocks a file over the limit or not .json without creating a Worker", () => {
    const { reader, workers } = setup();

    expect(reader.enqueue("big", file("big.json", MAX_BYTES + 1))).toEqual({ blocked: "size" });
    expect(reader.enqueue("txt", file("notes.txt"))).toEqual({ blocked: "format" });
    expect(reader.enqueue("upper", file("DATA.JSON"))).toEqual({ jobId: 1 });
    expect(workers).toHaveLength(1);
  });

  it("checks the extension before the size", () => {
    const { reader } = setup();

    expect(reader.enqueue("big", file("big.txt", MAX_BYTES + 1))).toEqual({ blocked: "format" });
  });

  it("cancels the file being read without a message, and the next one goes on", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));
    reader.enqueue("b", file("b.json"));

    reader.cancel("a");

    expect(workers[0]?.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    workers[1]?.accept();
    expect(events.accepted).toHaveBeenCalledTimes(1);
    expect(events.accepted.mock.calls[0]?.[0]).toBe("b");
    expect(events.blocked).not.toHaveBeenCalled();
  });

  it("drops a queued file on cancel without ever starting it", () => {
    const { reader, workers } = setup();
    reader.enqueue("a", file("a.json"));
    reader.enqueue("b", file("b.json"));

    reader.cancel("b");
    workers[0]?.accept();

    expect(workers).toHaveLength(1);
  });

  it("reports a Worker error, a bad message or a message error as unreadable", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));
    reader.enqueue("b", file("b.json"));

    workers[0]?.fail();
    workers[1]?.send({ type: "nonsense" });

    expect(events.blocked.mock.calls).toEqual([
      ["a", "unreadable", { kind: "read", id: 1 }],
      ["b", "unreadable", { kind: "read", id: 2 }],
    ]);
    expect(workers.every((worker) => worker.terminated)).toBe(true);
  });

  it("passes on what the Worker blocked", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));

    workers[0]?.send({ type: "result", outcome: { status: "blocked", reason: "encoding" } });

    expect(events.blocked).toHaveBeenCalledWith("a", "encoding", { kind: "read", id: 1 });
  });

  it("passes on which record the Worker found too large, and sends it the limits", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));
    expect(workers[0]?.requests[0]).toMatchObject({ kind: "summarize", limits: READ_LIMITS });

    workers[0]?.send({
      type: "result",
      outcome: { status: "blocked", reason: "recordSize", n: 7 },
    });

    expect(events.blocked).toHaveBeenCalledWith("a", "recordSize", { kind: "read", id: 1 }, 7);
  });

  it("reports progress in increasing whole percents, then analyzing", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));

    for (const loaded of [100, 100, 450, 300, 1000]) {
      workers[0]?.send({ type: "progress", loaded, total: 1000 });
    }
    workers[0]?.send({ type: "analyzing" });

    expect(events.progress.mock.calls.map(([, percent]) => percent)).toEqual([10, 45, 100]);
    expect(events.analyzing).toHaveBeenCalledWith("a", { kind: "read", id: 1 });
  });

  it("terminates everything on cancelAll", () => {
    const { reader, workers } = setup();
    reader.enqueue("a", file("a.json"));
    reader.enqueue("b", file("b.json"));

    reader.cancelAll();

    expect(workers[0]?.terminated).toBe(true);
    expect(workers).toHaveLength(1);
  });

  it("summarizes a file again under another source, with no append check and no size check", () => {
    const { reader, workers, events } = setup();

    expect(
      reader.enqueue("a", file("a.json", MAX_BYTES + 1), {
        kind: "summarize",
        sourcePath: ["test"],
      }),
    ).toEqual({ jobId: 1 });

    const [request] = workers[0]?.requests ?? [];
    expect({ ...request, file: null }).toEqual({
      kind: "summarize",
      requestId: 1,
      file: null,
      append: null,
      sourcePath: ["test"],
      limits: READ_LIMITS,
    });
    workers[0]?.accept();
    expect(events.accepted).toHaveBeenCalledWith("a", SUMMARY, {
      kind: "summarize",
      sourcePath: ["test"],
      id: 1,
    });
  });

  it("asks for a preview page and reports it, or null when the Worker fails", () => {
    const { reader, workers, events } = setup();

    reader.enqueue("a", file("a.json"), { kind: "preview", sourcePath: null, page: 2 });
    expect(workers[0]?.requests[0]).toEqual(
      expect.objectContaining({ kind: "preview", requestId: 1, sourcePath: null, page: 2 }),
    );
    workers[0]?.send({ type: "preview", page: { text: "{}", index: 2, count: 3 } });
    reader.enqueue("b", file("b.json"), { kind: "preview", sourcePath: null, page: 0 });
    workers[1]?.fail();

    expect(events.preview.mock.calls).toEqual([
      [
        "a",
        { text: "{}", index: 2, count: 3 },
        { kind: "preview", sourcePath: null, page: 2, id: 1 },
      ],
      ["b", null, { kind: "preview", sourcePath: null, page: 0, id: 2 }],
    ]);
    expect(events.blocked).not.toHaveBeenCalled();
  });

  it("cancels one job: the running one's Worker stops, a queued one never starts, nothing is reported", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"), { kind: "preview", sourcePath: null, page: 0 });
    reader.enqueue("a", file("a.json"), { kind: "preview", sourcePath: null, page: 1 });
    reader.enqueue("b", file("b.json"));

    reader.cancelJob(2);
    reader.cancelJob(1);

    expect(workers[0]?.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    expect(workers[1]?.requests[0]?.file.name).toBe("b.json");
    expect(events.preview).not.toHaveBeenCalled();
  });

  it("takes only the ending its job allows: a result for a read, a page for a preview", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));
    reader.enqueue("b", file("b.json"), { kind: "preview", sourcePath: null, page: 0 });

    workers[0]?.send({ type: "preview", page: { text: "{}", index: 0, count: 1 } });
    workers[1]?.send({ type: "result", outcome: { status: "accepted", summary: SUMMARY } });

    expect(events.blocked).toHaveBeenCalledWith("a", "unreadable", { kind: "read", id: 1 });
    expect(events.accepted).not.toHaveBeenCalled();
    expect(events.preview.mock.calls).toEqual([
      ["b", null, { kind: "preview", sourcePath: null, page: 0, id: 2 }],
    ]);
  });

  it("refuses a message carrying another job's request id", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));

    workers[0]?.send({
      type: "result",
      requestId: 7,
      outcome: { status: "accepted", summary: SUMMARY },
    });

    expect(events.accepted).not.toHaveBeenCalled();
    expect(events.blocked).toHaveBeenCalledWith("a", "unreadable", { kind: "read", id: 1 });
  });

  it("refuses a result that carries anything but the compact summary", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));

    // The summary itself is valid; the parsed records riding along are not.
    workers[0]?.send({
      type: "result",
      outcome: { status: "accepted", summary: { ...SUMMARY, records: [{ id: 1 }] } },
    });

    expect(events.accepted).not.toHaveBeenCalled();
    expect(events.blocked).toHaveBeenCalledWith("a", "unreadable", { kind: "read", id: 1 });
  });
});

describe("createDatasetReader: the prefill job", () => {
  const LIMITS = {
    maxDepth: 8,
    maxNodes: 500,
    maxTextLength: 100,
    distinctValuesMax: 500,
    errorsMax: 100,
  };
  const JOB = {
    kind: "prefill" as const,
    sourcePath: ["train"],
    outputColumns: ["relations"],
    limits: LIMITS,
  };
  const SUMMARY_OUT = { recordCount: 0, columns: [], firstRecord: null };

  it("不是輸出的欄位不會成為預填或實體來源: the request lists only the output columns", () => {
    const { reader, workers } = setup();

    reader.enqueue("a", file("a.json"), JOB);

    const request = workers[0]?.requests[0];
    expect(request).toMatchObject({
      kind: "prefill",
      requestId: 1,
      sourcePath: ["train"],
      outputColumns: ["relations"],
      limits: LIMITS,
    });
    expect(Object.keys(request ?? {}).sort()).toEqual(
      ["file", "kind", "limits", "outputColumns", "requestId", "sourcePath"].sort(),
    );
  });

  it("passes the validated summary on and ends the job", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"), JOB);

    workers[0]?.send({ type: "prefill", summary: SUMMARY_OUT });

    expect(events.prefill).toHaveBeenCalledWith("a", SUMMARY_OUT, { ...JOB, id: 1 });
    expect(workers[0]?.terminated).toBe(true);
  });

  it("reports a failure, a bad summary or a step-one result as a null summary", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"), JOB);
    reader.enqueue("b", file("b.json"), JOB);
    reader.enqueue("c", file("c.json"), JOB);

    workers[0]?.fail();
    workers[1]?.send({ type: "prefill", summary: { recordCount: 0 } });
    workers[2]?.send({ type: "result", outcome: { status: "accepted", summary: SUMMARY } });

    expect(events.prefill.mock.calls.map(([id, summary]) => [id, summary])).toEqual([
      ["a", null],
      ["b", null],
      ["c", null],
    ]);
    expect(events.blocked).not.toHaveBeenCalled();
  });

  it("refuses a prefill answer to a step-one job", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));

    workers[0]?.send({ type: "prefill", summary: SUMMARY_OUT });

    expect(events.prefill).not.toHaveBeenCalled();
    expect(events.blocked).toHaveBeenCalledWith("a", "unreadable", { kind: "read", id: 1 });
  });

  it("does not check the size of a file it reads again", () => {
    const { reader, workers } = setup();

    expect(reader.enqueue("a", file("a.json", MAX_BYTES + 1), JOB)).toEqual({ jobId: 1 });
    expect(workers).toHaveLength(1);
  });
});

describe("the check of a data split column", () => {
  const JOB = { kind: "splitCheck", sourcePath: ["train"], column: "split" } as const;

  it("asks a Worker of its own and passes its answer on with the job", () => {
    const { reader, workers, events } = setup();

    expect(reader.enqueue("a", file("a.json"), JOB)).toEqual({ jobId: 1 });
    expect({ ...workers[0]?.requests[0], file: null }).toEqual({
      ...JOB,
      requestId: 1,
      file: null,
    });
    workers[0]?.send({ type: "progress", loaded: 5, total: 10 });
    workers[0]?.send({ type: "splitCheck", result: { invalid: 2, hasTest: true } });

    expect(events.splitCheck).toHaveBeenCalledWith(
      "a",
      { invalid: 2, hasTest: true },
      { ...JOB, id: 1 },
    );
    expect(workers[0]?.terminated).toBe(true);
  });

  it("says null, not blocked, when the Worker fails or answers something else", () => {
    const { reader, workers, events } = setup();

    reader.enqueue("a", file("a.json"), JOB);
    workers[0]?.fail();
    reader.enqueue("a", file("a.json"), JOB);
    workers[1]?.accept();
    reader.enqueue("b", file("b.json"));
    workers[2]?.send({ type: "splitCheck", result: { invalid: 0, hasTest: false } });

    expect(events.splitCheck.mock.calls.map(([id, result]) => [id, result])).toEqual([
      ["a", null],
      ["a", null],
    ]);
    expect(events.blocked.mock.calls.map(([id]) => id)).toEqual(["b"]);
  });

  it("reports nothing once it is cancelled", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"), JOB);

    reader.cancel("a");
    workers[0]?.send({ type: "splitCheck", result: { invalid: 0, hasTest: false } });

    expect(events.splitCheck).not.toHaveBeenCalled();
    expect(workers[0]?.terminated).toBe(true);
  });
});

describe("the preview of one column", () => {
  it("names the column in the request and in the answer's job", () => {
    const { reader, workers, events } = setup();
    const job = { kind: "preview", sourcePath: ["train"], page: 0, column: "turns" } as const;

    reader.enqueue("a", file("a.json"), job);
    workers[0]?.send({ type: "preview", page: { text: "[]", index: 0, count: 1 } });

    expect(workers[0]?.requests[0]).toMatchObject({ kind: "preview", column: "turns" });
    expect(events.preview).toHaveBeenCalledWith(
      "a",
      { text: "[]", index: 0, count: 1 },
      { ...job, id: 1 },
    );
  });
});
