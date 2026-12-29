/**
 * What to make of a save whose result did not arrive (ui-design §儲存與建立 第 7
 * 條; spec task-dataset-replacement 「沒收到結果時先重新讀取」), row by row.
 */
import { describe, expect, it } from "vitest";

import { datasetData, settingsData } from "../settings-fixtures.test-helper";
import {
  decideLostSave,
  sameBasics,
  sourcesMatch,
  type LostSave,
  type Reread,
} from "./save-outcome";

const SAME: Reread = { kind: "read", revisionChanged: false, matches: false };
const OTHERS: Reread = { kind: "read", revisionChanged: true, matches: false };
const OURS: Reread = { kind: "read", revisionChanged: true, matches: true };
const ANSWERED: LostSave = { answered: true, unansweredBefore: false };
const UNANSWERED: LostSave = { answered: false, unansweredBefore: false };

describe("decideLostSave", () => {
  it.each<[string, LostSave, Reread, string]>([
    ["已換好", UNANSWERED, OURS, "saved"],
    ["已換好 although the platform answered with an error", ANSWERED, OURS, "saved"],
    ["revision 沒變，平台回了錯誤: nothing took effect", ANSWERED, SAME, "failed"],
    ["revision 沒變，沒有平台的回應: it may still be working", UNANSWERED, SAME, "unknown"],
    [
      "an answered error after an unanswered save of the same edit: that one may still be working",
      { answered: true, unansweredBefore: true },
      SAME,
      "unknown",
    ],
    ["別人先存", UNANSWERED, OTHERS, "conflict"],
    ["任務已離開草稿", UNANSWERED, { kind: "notDraft" }, "notDraft"],
    ["失去任務權限", UNANSWERED, { kind: "accessLoss" }, "accessLoss"],
    ["只有資料集讀不到", ANSWERED, { kind: "datasetDenied", canView: false }, "datasetDenied"],
    ["重讀本身連不上", ANSWERED, { kind: "unreadable" }, "unreadable"],
  ])("%s", (_, save, reread, decision) => {
    expect(decideLostSave(save, reread)).toBe(decision);
  });
});

describe("sourcesMatch", () => {
  const sent = {
    versionNo: 1,
    files: [
      { name: "complaints.json", size: 482_133 },
      { name: "b.json", size: 20 },
    ],
  };
  const stored = datasetData({
    versionNo: 2,
    sources: [
      { ordinal: 1, name: "complaints.json", byteSize: 482_133, itemCount: 1198 },
      { ordinal: 2, name: "b.json", byteSize: 20, itemCount: 2 },
    ],
  });

  it("is ours when the version is the next one and the files are the ones sent, in order", () => {
    expect(sourcesMatch(sent, stored)).toBe(true);
    expect(sourcesMatch({ versionNo: null, files: sent.files }, { ...stored, versionNo: 1 })).toBe(
      true,
    );
  });

  it.each([
    ["another version", { ...stored, versionNo: 3 }],
    ["another order", { ...stored, sources: [...stored.sources].reverse() }],
    ["another size", { ...stored, sources: stored.sources.map((s) => ({ ...s, byteSize: 1 })) }],
    ["fewer files", { ...stored, sources: stored.sources.slice(0, 1) }],
    ["no dataset", null],
  ])("is not ours with %s", (_, content) => {
    expect(sourcesMatch(sent, content)).toBe(false);
  });
});

describe("sameBasics", () => {
  const detail = settingsData();
  const sent = {
    name: detail.name,
    categories: ["generation", "classification"],
    inputType: "single_item",
    outputTypes: detail.outputTypes,
    fieldRoles: { id: "unused", message: "input", channel: "evidence", intent: "output" } as const,
    listTitle: null,
    threadFields: null,
  };

  it("compares what was sent with what is stored, an unused column and the categories' order aside", () => {
    expect(sameBasics(sent, detail)).toBe(true);
  });

  it.each([
    ["the name", { name: "別的" }],
    ["a role", { fieldRoles: { message: "input" } as const }],
    ["the list title", { listTitle: "id" }],
    ["the output types", { outputTypes: ["single_label"] }],
  ])("tells %s apart", (_, change) => {
    expect(sameBasics({ ...sent, ...change }, detail)).toBe(false);
  });
});
