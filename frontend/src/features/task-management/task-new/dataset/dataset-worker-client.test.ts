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
      outcome: { status: "accepted", dataset: { root: [{ a: 1 }], candidates: [] } },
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
    expect(workers[0]?.requests[0]?.file.name).toBe("a.json");
    expect(workers[0]?.requests[0]?.append).toEqual({ sourcePath: ["train"], columns: ["id"] });

    workers[0]?.accept();

    expect(events.accepted).toHaveBeenCalledWith("a", { root: [{ a: 1 }], candidates: [] });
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
      ["a", "unreadable"],
      ["b", "unreadable"],
    ]);
    expect(workers.every((worker) => worker.terminated)).toBe(true);
  });

  it("passes on what the Worker blocked", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));

    workers[0]?.send({ type: "result", outcome: { status: "blocked", reason: "encoding" } });

    expect(events.blocked).toHaveBeenCalledWith("a", "encoding");
  });

  it("reports progress in increasing whole percents, then analyzing", () => {
    const { reader, workers, events } = setup();
    reader.enqueue("a", file("a.json"));

    for (const loaded of [100, 100, 450, 300, 1000]) {
      workers[0]?.send({ type: "progress", loaded, total: 1000 });
    }
    workers[0]?.send({ type: "analyzing" });

    expect(events.progress.mock.calls.map(([, percent]) => percent)).toEqual([10, 45, 100]);
    expect(events.analyzing).toHaveBeenCalledWith("a");
  });

  it("terminates everything on cancelAll", () => {
    const { reader, workers } = setup();
    reader.enqueue("a", file("a.json"));
    reader.enqueue("b", file("b.json"));

    reader.cancelAll();

    expect(workers[0]?.terminated).toBe(true);
    expect(workers).toHaveLength(1);
  });
});
