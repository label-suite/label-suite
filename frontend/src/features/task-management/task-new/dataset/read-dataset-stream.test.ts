/**
 * The Worker's reading loop (task-new-basics design D2): bytes arrive in
 * chunks with progress, then the per-file checks run on the whole file.
 */
import { describe, expect, it } from "vitest";

import { datasetSample } from "./dataset-samples.test-helper";
import type { DatasetWorkerMessage } from "./dataset-worker-client";
import { readDatasetStream } from "./read-dataset-stream";

function chunked(bytes: Uint8Array, size: number) {
  const chunks: Uint8Array[] = [];
  for (let start = 0; start < bytes.length; start += size)
    chunks.push(bytes.slice(start, start + size));
  return {
    size: bytes.length,
    stream: () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        },
      }),
  };
}

describe("readDatasetStream", () => {
  it("reports progress per chunk, then analyzing, and returns the checked outcome", async () => {
    const bytes = datasetSample("array").bytes;
    const messages: DatasetWorkerMessage[] = [];

    const outcome = await readDatasetStream(chunked(bytes, 64), null, (message) => {
      messages.push(message);
    });

    const progress = messages.filter((message) => message.type === "progress");
    expect(progress.length).toBe(Math.ceil(bytes.length / 64));
    expect(progress.at(-1)).toEqual({
      type: "progress",
      loaded: bytes.length,
      total: bytes.length,
    });
    expect(messages.at(-1)).toEqual({ type: "analyzing" });
    expect(outcome.status === "accepted" && outcome.dataset.candidates[0]?.count).toBe(5);
  });

  it("keeps a multi-byte character split across chunks intact", async () => {
    const outcome = await readDatasetStream(chunked(datasetSample("bom").bytes, 1), null, () => {});

    expect(outcome.status).toBe("accepted");
  });

  it("blocks a file that is not UTF-8", async () => {
    const outcome = await readDatasetStream(
      chunked(datasetSample("big5").bytes, 8),
      null,
      () => {},
    );

    expect(outcome).toEqual({ status: "blocked", reason: "encoding" });
  });
});
