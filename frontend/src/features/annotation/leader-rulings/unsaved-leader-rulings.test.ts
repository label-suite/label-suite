/**
 * What is kept of the units outside the page (leader-rulings ui-design §元件樹):
 * by workspace tab, task, stage and unit, and nothing of an answer.
 */
import { beforeEach, describe, expect, it } from "vitest";

import { chosen, reasoned } from "../annotation-workspace/review/arbitration/unsaved-rulings";
import {
  beginRuling,
  changeRuling,
  discardTabRulings,
  endRuling,
  getRuling,
  hasUnsavedLeaderRulings,
  heldRulings,
  openUnit,
  placeRulings,
  pruneUnsavedLeaderRulings,
  readRuling,
  removeRuling,
  restartRuling,
  rulingKey,
  rulingsOf,
  type RulingStart,
} from "./unsaved-leader-rulings";

const range = { limit: 20, offset: 0 };
const place = { tabId: "tab-1", taskId: "task", runType: "official_run" } as const;
const WORKSPACE = rulingsOf(place);
const start = (index: number, revision = "1"): RulingStart => ({
  ...{ sampleId: `s-${String(index)}`, revision },
  annotator: { name: "王小明", shortCode: null, deletedCode: null },
  place: { range, index },
  readAt: { timestamp: "2026-12-31T08:00:00.000Z", receivedAt: 0 },
});
const keyOf = (unitId: string, workspace = WORKSPACE) => rulingKey(workspace, unitId);
const open = (unitId: string, index = 0, workspace = WORKSPACE) => {
  openUnit(workspace, unitId);
  readRuling(keyOf(unitId, workspace), unitId, start(index));
};
const choose = (key: string) => {
  changeRuling(key, (now) => chosen(now, 0, "annotator"));
};

beforeEach(() => {
  pruneUnsavedLeaderRulings([]);
});

describe("還沒確認的裁定", () => {
  it("is of its tab, task and stage alone", () => {
    const others = [
      rulingsOf({ ...place, tabId: "tab-2" }),
      rulingsOf({ ...place, taskId: "other" }),
      rulingsOf({ ...place, runType: "dry_run" }),
    ];
    open("a");
    choose(keyOf("a"));

    for (const other of others) expect(getRuling(keyOf("a", other))).toBeNull();
    expect(hasUnsavedLeaderRulings("tab-1")).toBe(true);
    expect(hasUnsavedLeaderRulings("tab")).toBe(false);
    expect(hasUnsavedLeaderRulings("tab-2")).toBe(false);
  });

  it("a unit he only looked at is forgotten when another one opens", () => {
    open("a");
    open("b", 1);
    choose(keyOf("b"));
    open("c", 2);

    expect(getRuling(keyOf("a"))).toBeNull();
    expect(getRuling(keyOf("b"))).not.toBeNull();
  });

  it("a reason alone is something to lose, blanks are not", () => {
    open("a");
    changeRuling(keyOf("a"), (now) => reasoned(now, 0, "  "));
    expect(hasUnsavedLeaderRulings()).toBe(false);
    changeRuling(keyOf("a"), (now) => reasoned(now, 0, "因為"));
    expect(hasUnsavedLeaderRulings()).toBe(true);
  });

  it("the units are named in the order they stood in when he chose, wherever they are now", () => {
    open("b", 5);
    choose(keyOf("b"));
    open("a", 2);
    choose(keyOf("a"));
    placeRulings(WORKSPACE, [{ unitId: "b" }, { unitId: "a" }], range);

    expect(heldRulings("tab-1").map(({ unitId }) => unitId)).toEqual(["a", "b"]);
    expect(getRuling(keyOf("a"))?.place.index).toBe(1);
  });

  it("another review does not take over what he chose until he loads it", () => {
    open("a");
    choose(keyOf("a"));
    readRuling(keyOf("a"), "a", start(0, "2"));

    expect(getRuling(keyOf("a"))).toMatchObject({ revision: "1", isChanged: true });
    expect(beginRuling(keyOf("a"))).toBeNull();
    restartRuling(keyOf("a"), "a", start(0, "2"));
    expect(getRuling(keyOf("a"))).toMatchObject({ revision: "2", isChanged: false });
    expect(hasUnsavedLeaderRulings()).toBe(false);
  });

  it("on its way nothing changes and it is not sent twice", () => {
    open("a");
    choose(keyOf("a"));
    expect(beginRuling(keyOf("a"))).not.toBeNull();
    expect(beginRuling(keyOf("a"))).toBeNull();
    changeRuling(keyOf("a"), (now) => chosen(now, 0, "neither"));
    endRuling(keyOf("a"));

    expect(getRuling(keyOf("a"))?.rulings.made[0]?.choice).toBe("annotator");
  });

  it("goes with its tab", () => {
    open("a");
    choose(keyOf("a"));
    const other = rulingsOf({ ...place, tabId: "tab-2" });
    open("a", 0, other);
    choose(keyOf("a", other));
    discardTabRulings("tab-1");
    expect(hasUnsavedLeaderRulings("tab-1")).toBe(false);
    pruneUnsavedLeaderRulings(["tab-1"]);
    expect(hasUnsavedLeaderRulings()).toBe(false);
  });
});

describe("拿走一個單位，連同要跟他說的話", () => {
  const sentAs = (choice: "annotator" | "reviewer") => ({
    ...{ reviewRevision: "1", leadTimeMs: 1, startedAt: "2026-12-31T08:00:00.000Z" },
    items: [{ itemKey: "i-1", outputType: "single_label", choice, reason: "" }],
  });
  const NAMED = { sampleId: "s-0", annotator: start(0).annotator };
  const cases = [
    ["what stands is what he has chosen", { kind: "stands", ruling: sentAs("annotator") }, false],
    ["what stands is something else", { kind: "stands", ruling: sentAs("reviewer") }, true],
    ["nothing of his stands", { kind: "notStored" }, true],
    ["he sent it and it may stand", { kind: "notKnown", mayStand: [sentAs("annotator")] }, false],
    ["only something else may stand", { kind: "notKnown", mayStand: [sentAs("reviewer")] }, true],
  ] as const;

  it.each(cases)("%s", (_, outcome, isLost) => {
    open("a");
    choose(keyOf("a"));

    expect(removeRuling(keyOf("a"), outcome)).toEqual({ ...NAMED, isLost });
    expect(getRuling(keyOf("a"))).toBeNull();
  });

  it("a unit he chose nothing of loses nothing", () => {
    open("a");

    expect(removeRuling(keyOf("a"), { kind: "notStored" })?.isLost).toBe(false);
  });

  it("while its ruling is on its way it stays, for the answer to that one tells", () => {
    open("a");
    choose(keyOf("a"));
    beginRuling(keyOf("a"));

    expect(removeRuling(keyOf("a"), { kind: "notStored" })).toBeNull();
    expect(getRuling(keyOf("a"))).not.toBeNull();
    endRuling(keyOf("a"));
  });
});
