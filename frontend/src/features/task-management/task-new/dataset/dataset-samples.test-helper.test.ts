/**
 * The sample builder's own checks (task-new-basics design D3, tasks 3.1): the
 * three byte-level samples carry exactly the bytes their names promise.
 */
import { describe, expect, it } from "vitest";

import { caseNames, datasetSample, datasetSamples, toFile } from "./dataset-samples.test-helper";

function strictDecode(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

describe("dataset samples", () => {
  it("fails strict UTF-8 decoding for the Big5 sample", () => {
    expect(() => strictDecode(datasetSample("big5").bytes)).toThrow(TypeError);
  });

  it("starts the BOM sample with the UTF-8 byte order mark", () => {
    expect(Array.from(datasetSample("bom").bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
  });

  it("decodes the replacement-character sample strictly, and it holds U+FFFD", () => {
    expect(strictDecode(datasetSample("replacementChar").bytes)).toContain("�");
  });

  it("builds every case once, in caseNames order, as a File of its bytes", () => {
    const samples = datasetSamples();

    expect(samples.map((sample) => sample.name)).toEqual([...caseNames]);
    const sample = datasetSample("array", "a.json");
    const file = toFile(sample);
    expect(file.name).toBe("a.json");
    expect(file.size).toBe(sample.bytes.byteLength);
  });
});
