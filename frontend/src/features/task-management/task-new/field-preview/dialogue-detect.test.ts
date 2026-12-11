/**
 * Proposing dialogue fields for an Input column (spec task-creation
 * 「對話串欄位」; spec 03-02 §對話串欄位 第 1–11 條).
 */
import { shapeRow } from "../dataset/record-views";
import { describe, expect, it } from "vitest";

import { datasetSample, type CaseName } from "../dataset/dataset-samples.test-helper";
import { isMissingValue } from "../dataset/field-profile";
import {
  decodeDatasetText,
  extractRecords,
  parseDatasetText,
  type DatasetRecord,
} from "../dataset/record-source";
import type { FieldRole } from "../field-role";
import {
  EMPTY_DIALOGUE,
  declineDialogue,
  detectDialogue,
  reconcileDialogue,
  replyCandidates,
  restartDialogue,
  type DialogueDetection,
} from "./dialogue-detect";

function records(name: CaseName): DatasetRecord[] {
  const decoded = decodeDatasetText(datasetSample(name).bytes);
  if (!decoded.ok) throw new Error(`${name} does not decode`);
  const parsed = parseDatasetText(decoded.text);
  if (!parsed.ok) throw new Error(`${name} does not parse`);
  return extractRecords(parsed.root, []) ?? [];
}

const TURNS_INPUT = new Map<string, FieldRole>([["turns", "input"]]);

function detect(name: CaseName, inputFieldCount: number | null = 1): DialogueDetection {
  const found = detectDialogue(
    records(name).map(shapeRow),
    ["id", "turns"],
    TURNS_INPUT,
    inputFieldCount,
  );
  if (found === null) throw new Error(`${name} proposes no dialogue`);
  return found;
}

describe("detectDialogue", () => {
  it("[03-02-S44] proposes turns and prefills text, speaker and turn id", () => {
    const state = reconcileDialogue(EMPTY_DIALOGUE, detect("dialogue"));

    expect(state.column).toBe("turns");
    expect(state.declined).toBe(false);
    expect(state.mapping).toEqual({
      text: "text",
      speaker: "speaker",
      turnId: "turn_id",
      replyTo: null,
    });
  });

  it("[03-02-S45] proposes nothing for a string Input", () => {
    const rows = records("twoRecords");

    expect(
      detectDialogue(rows.map(shapeRow), ["id", "text"], new Map([["text", "input"]]), 1),
    ).toBeNull();
  });

  it("only looks at Input columns", () => {
    expect(
      detectDialogue(records("dialogue").map(shapeRow), ["id", "turns"], new Map(), 1),
    ).toBeNull();
  });

  it("[03-02-S46] lists reply_to as a reply candidate but never prefills it", () => {
    const detection = detect("dialogue");
    const state = reconcileDialogue(EMPTY_DIALOGUE, detection);

    expect(replyCandidates(detection, state.mapping)).toContain("reply_to");
    expect(replyCandidates(detection, state.mapping)).not.toContain("text");
    expect(state.mapping.replyTo).toBeNull();
  });

  it("[03-02-S48] has no reply candidate when no sub-field qualifies", () => {
    const detection = detect("dialogueNoReply");
    const state = reconcileDialogue(EMPTY_DIALOGUE, detection);

    expect(replyCandidates(detection, state.mapping)).toEqual([]);
    expect(state.mapping.text).toBe("text");
  });

  it("[03-02-S50] clears only the reply field when it stops being valid", () => {
    const detection = detect("dialogue");
    const confirmed = {
      ...reconcileDialogue(EMPTY_DIALOGUE, detection),
      mapping: { text: "text", speaker: "speaker", turnId: "turn_id", replyTo: "reply_to" },
    };
    const withoutReply: DialogueDetection = {
      ...detection,
      replyKeys: detection.replyKeys.filter((key) => key !== "reply_to"),
    };

    expect(reconcileDialogue(confirmed, withoutReply).mapping).toEqual({
      text: "text",
      speaker: "speaker",
      turnId: "turn_id",
      replyTo: null,
    });
  });

  it("項目對不提議對話串: no proposal when the input type takes two fields, whatever its key", () => {
    expect(
      detectDialogue(records("dialogue").map(shapeRow), ["id", "turns"], TURNS_INPUT, 2),
    ).toBeNull();
  });

  it("回覆對象留空就是根發言: a null reply_to keeps the mapping and is not a missing value", () => {
    const detection = detect("dialogue");
    const confirmed = {
      ...reconcileDialogue(EMPTY_DIALOGUE, detection),
      mapping: { text: "text", speaker: "speaker", turnId: "turn_id", replyTo: "reply_to" },
    };

    expect(reconcileDialogue(confirmed, detection)).toEqual(confirmed);
    const turns = records("dialogue")[0]?.turns;
    expect(Array.isArray(turns) && isMissingValue(turns)).toBe(false);
  });

  it("re-detects and prefills again when the mapping becomes invalid", () => {
    const detection = detect("dialogue");
    const broken = {
      ...reconcileDialogue(EMPTY_DIALOGUE, detection),
      mapping: { text: "gone", speaker: null, turnId: null, replyTo: null },
    };

    expect(reconcileDialogue(broken, detection).mapping.text).toBe("text");
  });
});

describe("declining the proposal", () => {
  it("keeps it declined and unfilled when the data changes", () => {
    const declined = declineDialogue(reconcileDialogue(EMPTY_DIALOGUE, detect("dialogue")));
    const other = detect("dialogueNoReply");

    const next = reconcileDialogue(
      { ...declined, column: null, mapping: EMPTY_DIALOGUE.mapping },
      other,
    );

    expect(next.declined).toBe(true);
    expect(next.mapping).toEqual(EMPTY_DIALOGUE.mapping);
  });

  it("keeps the shown values when declined, and ticking again prefills afresh", () => {
    const detection = detect("dialogue");
    const declined = declineDialogue(reconcileDialogue(EMPTY_DIALOGUE, detection));

    expect(declined.mapping.text).toBe("text");
    const restarted = restartDialogue(declined, detection);
    expect(restarted.declined).toBe(false);
    expect(restarted.mapping.speaker).toBe("speaker");
  });
});
