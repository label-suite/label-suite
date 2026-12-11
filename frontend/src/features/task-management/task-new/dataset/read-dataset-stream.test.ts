/**
 * The Worker's reading loop (task-new-basics design D2): bytes arrive in
 * chunks with progress and are decoded as they come, strict UTF-8 with the
 * BOM dropped, without keeping the chunks or a second copy of the bytes.
 */
import { describe, expect, it } from "vitest";

import { datasetSample } from "./dataset-samples.test-helper";
import { readDatasetText } from "./read-dataset-stream";

function chunked(bytes: Uint8Array, size: number) {
  const chunks: Uint8Array[] = [];
  for (let start = 0; start < bytes.length; start += size) {
    chunks.push(bytes.slice(start, start + size));
  }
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

describe("readDatasetText", () => {
  it("reports the bytes read once per whole percent and returns the whole text", async () => {
    const bytes = datasetSample("array").bytes;
    const loaded: number[] = [];

    const read = await readDatasetText(chunked(bytes, 1), (n, total) => {
      loaded.push(n);
      expect(total).toBe(bytes.length);
    });

    // One byte per chunk, yet at most one report per percent: a big file's
    // thousands of chunks must not flood the page with messages.
    const percents = loaded.map((n) => Math.floor((n / bytes.length) * 100));
    expect(new Set(percents).size).toBe(percents.length);
    expect(loaded.length).toBeLessThanOrEqual(101);
    expect(loaded.at(-1)).toBe(bytes.length);
    expect(read.ok && JSON.parse(read.text)).toHaveLength(5);
  });

  it("drops the BOM and keeps characters split across chunks", async () => {
    const read = await readDatasetText(chunked(datasetSample("bom").bytes, 1), () => {});

    expect(read.ok && read.text.startsWith("[")).toBe(true);
    expect(read.ok && read.text).toContain("甲");
  });

  it("keeps a replacement character that is really in the file", async () => {
    const read = await readDatasetText(
      chunked(datasetSample("replacementChar").bytes, 3),
      () => {},
    );

    expect(read.ok && read.text).toContain("�");
  });

  it("fails on bytes that are not UTF-8", async () => {
    const read = await readDatasetText(chunked(datasetSample("big5").bytes, 8), () => {});

    expect(read).toEqual({ ok: false });
  });
});
