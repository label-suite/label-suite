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

  send(data: unknown): void {
    this.handlers?.message(data);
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
  };
  const reader = createDatasetReader({
    createWorker: () => {
      const worker = new FakeWorker();
      workers.push(worker);
      return worker;
    },
    maxBytes: () => MAX_BYTES,
    appendContext: () => ({ sourcePath: ["train"], columns: ["id"] }),
    events,
  });
  return { reader, workers, events };
}

describe("createDatasetReader", () => {
  it("reads files one at a time, the second only after the first finishes", () => {
    const { reader, workers, events } = setup();

    expect(reader.enqueue("a", file("a.json"))).toBeNull();
    expect(reader.enqueue("b", file("b.json"))).toBeNull();
    expect(workers).toHaveLength(1);
    const [first] = workers[0]?.requests ?? [];
    expect(first?.file.name).toBe("a.json");
    expect({ ...first, file: null }).toEqual({
      kind: "summarize",
      file: null,
      append: { sourcePath: ["train"], columns: ["id"] },
      sourcePath: null,
    });

    workers[0]?.accept();

    expect(events.accepted).toHaveBeenCalledWith("a", SUMMARY, { kind: "read" });
    expect(workers[0]?.terminated).toBe(true);
    expect(workers).toHaveLength(2);
    expect(workers[1]?.requests[0]?.file.name).toBe("b.json");
  });

  it("blocks a file over the limit or not .json without creating a Worker", () => {
    const { reader, workers } = setup();

    expect(reader.enqueue("big", file("big.json", MAX_BYTES + 1))).toBe("size");
    expect(reader.enqueue("txt", file("notes.txt"))).toBe("format");
    expect(reader.enqueue("upper", file("DATA.JSON"))).toBeNull();
    expect(workers).toHaveLength(1);
  });

  it("checks the extension before the size", () => {
    const { reader } = setup();

    expect(reader.enqueue("big", file("big.txt", MAX_BYTES + 1))).toBe("format");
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
      ["a", "unreadable", { kind: "read" }],
      ["b", "unreadable", { kind: "read" }],
    ]);
    expect(workers.every((worker) => worker.terminated)).toBe(true);
  });

  it("passes on what the Worker blocked", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));

    workers[0]?.send({ type: "result", outcome: { status: "blocked", reason: "encoding" } });

    expect(events.blocked).toHaveBeenCalledWith("a", "encoding", { kind: "read" });
  });

  it("reports progress in increasing whole percents, then analyzing", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));

    for (const loaded of [100, 100, 450, 300, 1000]) {
      workers[0]?.send({ type: "progress", loaded, total: 1000 });
    }
    workers[0]?.send({ type: "analyzing" });

    expect(events.progress.mock.calls.map(([, percent]) => percent)).toEqual([10, 45, 100]);
    expect(events.analyzing).toHaveBeenCalledWith("a", { kind: "read" });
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
    ).toBeNull();

    const [request] = workers[0]?.requests ?? [];
    expect({ ...request, file: null }).toEqual({
      kind: "summarize",
      file: null,
      append: null,
      sourcePath: ["test"],
    });
    workers[0]?.accept();
    expect(events.accepted).toHaveBeenCalledWith("a", SUMMARY, {
      kind: "summarize",
      sourcePath: ["test"],
    });
  });

  it("asks for a preview and reports its text, or null when the Worker fails", () => {
    const { reader, workers, events } = setup();

    reader.enqueue("a", file("a.json"), { kind: "preview", sourcePath: null });
    workers[0]?.send({ type: "preview", text: "{}" });
    reader.enqueue("b", file("b.json"), { kind: "preview", sourcePath: null });
    workers[1]?.fail();

    expect(events.preview.mock.calls).toEqual([
      ["a", "{}"],
      ["b", null],
    ]);
    expect(events.blocked).not.toHaveBeenCalled();
  });

  it("refuses a result that carries anything but the compact summary", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));

    workers[0]?.send({
      type: "result",
      outcome: { status: "accepted", summary: { ...SUMMARY, source: { root: [] } } },
    });

    expect(events.blocked).toHaveBeenCalledWith("a", "unreadable", { kind: "read" });
  });
});
