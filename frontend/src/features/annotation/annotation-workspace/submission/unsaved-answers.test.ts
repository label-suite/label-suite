/**
 * The answers nobody saved yet, kept outside the page (annotation-submission
 * design D4, D5; ui-design §還沒存的內容).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OutputAnswer } from "../answering/use-item-answer";
import type { StoredOutput } from "./stored-answer";
import {
  answerKey,
  answerRefused,
  answerSaved,
  beginWrite,
  changeAnswer,
  discardAnswer,
  discardTabAnswers,
  endWrite,
  getAnswer,
  hasUnsavedAnswers,
  isUnsaved,
  keptAnswer,
  pruneUnsavedAnswers,
  refreshAnswer,
  rememberSent,
  startAnswer,
  subscribeUnsavedAnswers,
  unsavedAnswers,
  writeUnderWay,
  type AnswerPlace,
  type AnswerRead,
  type AnswerStart,
} from "./unsaved-answers";
import { leadClock } from "./use-lead-time";

const PLACE: AnswerPlace = {
  tabId: "tab-a",
  taskId: "task-1",
  runType: "dry_run",
  itemId: "item-1",
};
const KEY = answerKey(PLACE);
const OTHER = answerKey({ ...PLACE, itemId: "item-2" });

/** What the platform says of an item nobody saved. */
const READ: AnswerRead = {
  status: "pending",
  revision: "r0",
  settings: "labels",
  round: "1/1",
};

/** The one control's value, as it is sent. */
function content(text: string): StoredOutput[] {
  return [
    {
      outputType: "a-text",
      value: text === "" ? null : { text },
      bypassed: false,
      bypassReason: "",
    },
  ];
}

/** The same, as the control holds it. */
function outputs(text: string): OutputAnswer[] {
  const value = { kind: "text", text } as const;
  return [
    {
      key: "a-text",
      value,
      bypassed: false,
      bypassReason: "",
      prefilled: true,
      withheld: false,
      cleared: 0,
      refusedScores: [],
      start: { value, refusedScores: [], skipped: [], mismatched: 0 },
    },
  ];
}

/** An item opened with `text`, which is what is stored, or its prefill. */
function start(text: string, more: Partial<AnswerStart> = {}): AnswerStart {
  return {
    ...READ,
    outputs: outputs(text),
    content: content(text),
    position: 1,
    clock: leadClock({ timestamp: "2026-12-23T03:00:00.000Z", receivedAt: performance.now() }),
    ...more,
  };
}

function type(key: string, text: string, position: number | null = 1): void {
  changeAnswer(key, { outputs: outputs(text), content: content(text), position });
}

/** What he sends now; the test ends when there is nothing to send. */
function send(key: string) {
  const sent = rememberSent(key);
  if (sent === null) throw new Error("nothing is open");
  return sent;
}

/** What a reopened item starts from: the kept text, or the reason why there is none. */
function reopened(key: string, read: AnswerRead = READ): unknown {
  const found = keptAnswer(key, read);
  return found.kind === "kept" ? found.answer.outputs : found.kind;
}

beforeEach(() => {
  pruneUnsavedAnswers([]);
});

afterEach(() => {
  pruneUnsavedAnswers([]);
});

describe("what counts as not saved", () => {
  it("keeps every change, and gives it back when the item is opened again", () => {
    startAnswer(KEY, start("prefilled"));
    expect(isUnsaved(KEY)).toBe(false);
    expect(reopened(KEY)).toBe("none");

    type(KEY, "h");
    type(KEY, "hi");

    expect(isUnsaved(KEY)).toBe(true);
    expect(reopened(KEY)).toEqual(outputs("hi"));
  });

  it("does not count a change that was taken back", () => {
    startAnswer(KEY, start("stored"));
    type(KEY, "stored!");
    type(KEY, "stored");

    expect(isUnsaved(KEY)).toBe(false);
    expect(hasUnsavedAnswers("tab-a")).toBe(false);
    expect(reopened(KEY)).toBe("none");
  });

  it("counts an emptied answer as a change", () => {
    startAnswer(KEY, start("stored"));
    type(KEY, "");

    expect(reopened(KEY)).toEqual(outputs(""));
  });

  it("never starts over what was changed, whatever is read later", () => {
    startAnswer(KEY, start("read ahead"));
    type(KEY, "mine");

    startAnswer(KEY, start("read now", { revision: "r5", status: "saved" }));

    expect(getAnswer(KEY)).toMatchObject({ content: content("mine"), revision: "r0" });
  });

  it("takes a later reading while nothing was changed", () => {
    startAnswer(KEY, start("read ahead"));
    startAnswer(KEY, start("read now", { revision: "r5", status: "saved" }));
    expect(getAnswer(KEY)).toMatchObject({ content: content("read now"), revision: "r5" });

    type(KEY, "read ahead");
    expect(isUnsaved(KEY)).toBe(true);
  });

  it("does not bring a cleared item back with a change that comes late", () => {
    startAnswer(KEY, start("stored"));
    discardAnswer(KEY);
    type(KEY, "late");

    expect(getAnswer(KEY)).toBeNull();
  });
});

describe("where it belongs", () => {
  it.each([
    ["tab", { tabId: "tab-b" }],
    ["task", { taskId: "task-2" }],
    ["stage", { runType: "official_run" }],
    ["item", { itemId: "item-2" }],
  ] as const)("keeps another %s apart", (_, other) => {
    startAnswer(KEY, start("stored"));
    type(KEY, "mine");

    expect(reopened(answerKey({ ...PLACE, ...other }))).toBe("none");
  });

  it("clears one and leaves the others", () => {
    for (const key of [KEY, OTHER]) {
      startAnswer(key, start("stored"));
      type(key, "mine");
    }
    discardAnswer(KEY);

    expect(isUnsaved(KEY)).toBe(false);
    expect(reopened(OTHER)).toEqual(outputs("mine"));
    expect(hasUnsavedAnswers("tab-a")).toBe(true);
  });

  it("clears a tab when it is closed, or when it may not show the task any more", () => {
    const elsewhere = answerKey({ ...PLACE, tabId: "tab-b" });
    for (const key of [KEY, OTHER, elsewhere]) {
      startAnswer(key, start("stored"));
      type(key, "mine");
    }
    discardTabAnswers("tab-a");
    expect([KEY, OTHER, elsewhere].map(isUnsaved)).toEqual([false, false, true]);

    pruneUnsavedAnswers(["tab-c"]);
    expect(hasUnsavedAnswers()).toBe(false);
  });

  it("lists a tab's own by their place in the list, not by when they were changed", () => {
    const third = answerKey({ ...PLACE, itemId: "item-3" });
    startAnswer(KEY, start("stored"));
    type(KEY, "mine", 12);
    startAnswer(OTHER, start("stored"));
    type(OTHER, "mine", 3);
    startAnswer(third, start("stored"));
    type(third, "stored", 5);

    const listed = [
      { itemId: "item-2", position: 3 },
      { itemId: "item-1", position: 12 },
    ];
    expect(unsavedAnswers("tab-a")).toEqual(listed);

    type(third, "mine", null);
    expect(unsavedAnswers("tab-a")).toEqual([...listed, { itemId: "item-3", position: null }]);
    expect(unsavedAnswers("tab-b")).toEqual([]);
  });

  it("writes nothing into the browser's storage", () => {
    const write = vi.spyOn(Storage.prototype, "setItem");
    startAnswer(KEY, start("stored"));
    type(KEY, "CANARY-typed");
    rememberSent(KEY);

    expect(write).not.toHaveBeenCalled();
    write.mockRestore();
  });

  it("tells who listens of every change until they stop", () => {
    const heard = vi.fn();
    const stop = subscribeUnsavedAnswers(heard);
    startAnswer(KEY, start("stored"));
    type(KEY, "mine");
    expect(heard).toHaveBeenCalledTimes(2);

    stop();
    discardAnswer(KEY);
    expect(heard).toHaveBeenCalledTimes(2);
  });
});

describe("認得出是上一輪的內容", () => {
  it("does not give back what belongs to the round before: nothing is stored and the revision is another", () => {
    startAnswer(KEY, start("prefilled"));
    type(KEY, "mine");

    expect(reopened(KEY, { ...READ, revision: "r-next-round" })).toBe("outdated");
  });

  it("gives it back in the same round when another tab saved, with the revision it was read with", () => {
    startAnswer(KEY, start("prefilled"));
    type(KEY, "mine");

    const found = keptAnswer(KEY, { ...READ, status: "saved", revision: "r1" });

    expect(found).toMatchObject({ kind: "kept", answer: { revision: "r0" } });
  });

  it("does not give it back when the settings hold something else", () => {
    startAnswer(KEY, start("prefilled"));
    type(KEY, "mine");

    expect(reopened(KEY, { ...READ, status: "saved", settings: "other labels" })).toBe("outdated");
  });

  it("has nothing to say when nothing was changed", () => {
    startAnswer(KEY, start("prefilled"));

    expect(reopened(KEY, { ...READ, revision: "r-next-round" })).toBe("none");
  });
});

describe("what was sent", () => {
  it("clears the item when what was sent is still what is there", () => {
    startAnswer(KEY, start("stored"));
    type(KEY, "mine");
    answerSaved(KEY, send(KEY), "r1");

    expect(isUnsaved(KEY)).toBe(false);
    expect(getAnswer(KEY)).toMatchObject({ revision: "r1", sent: null });
  });

  it("keeps what was changed after it was sent, now to be compared with what was saved", () => {
    startAnswer(KEY, start("stored"));
    type(KEY, "mine");
    const sent = send(KEY);
    type(KEY, "mine and more");
    answerSaved(KEY, sent, "r1");
    expect(reopened(KEY, { ...READ, status: "saved", revision: "r1" })).toEqual(
      outputs("mine and more"),
    );

    type(KEY, "mine");
    expect(isUnsaved(KEY)).toBe(false);
  });

  it("remembers what was sent without an answer, also after another item, until the result is known", () => {
    startAnswer(KEY, start("stored"));
    type(KEY, "mine");
    const sent = send(KEY);
    startAnswer(OTHER, start("stored"));
    type(OTHER, "other");

    expect(getAnswer(KEY)?.sent).toBe(sent);
    expect(sent.content).toEqual(content("mine"));

    answerRefused(KEY, sent);
    expect(getAnswer(KEY)).toMatchObject({ sent: null, revision: "r0" });
    expect(reopened(KEY)).toEqual(outputs("mine"));
  });

  it("remembers it for an unchanged item, too, and still when the item is opened again", () => {
    startAnswer(KEY, start("prefilled"));
    const sent = send(KEY);
    startAnswer(OTHER, start("stored"));

    expect(isUnsaved(KEY)).toBe(false);
    expect(reopened(KEY)).toBe("none");
    startAnswer(KEY, start("prefilled"));
    expect(getAnswer(KEY)?.sent).toBe(sent);
  });

  it("counts a change that was taken back while nobody knows what is stored", () => {
    startAnswer(KEY, start("stored"));
    type(KEY, "mine");
    const sent = send(KEY);
    type(KEY, "stored");
    expect(isUnsaved(KEY)).toBe(true);

    answerRefused(KEY, sent);
    expect(isUnsaved(KEY)).toBe(false);
  });

  it("does not carry what was sent into another round", () => {
    startAnswer(KEY, start("prefilled"));
    send(KEY);
    startAnswer(KEY, start("prefilled", { revision: "r-next-round" }));

    expect(getAnswer(KEY)?.sent).toBeNull();
  });

  it("lets a late result change nothing that was cleared or sent since", () => {
    startAnswer(KEY, start("stored"));
    type(KEY, "of the round before");
    const late = send(KEY);
    discardAnswer(KEY);
    answerSaved(KEY, late, "r9");
    expect(getAnswer(KEY)).toBeNull();

    startAnswer(KEY, start("stored"));
    type(KEY, "mine");
    const now = send(KEY);
    answerSaved(KEY, late, "r9");
    answerRefused(KEY, late);

    expect(getAnswer(KEY)).toMatchObject({ revision: "r0", content: content("mine") });
    expect(getAnswer(KEY)?.sent).toBe(now);
  });

  it("has nothing to send for an item that is not open", () => {
    expect(rememberSent(KEY)).toBeNull();
  });
});

describe("a write under way", () => {
  it("is refused a second time until it is over, and is each item's own", () => {
    expect(beginWrite(KEY, "draft")).toBe(true);
    expect(beginWrite(KEY, "submission")).toBe(false);
    expect(beginWrite(OTHER, "submission")).toBe(true);
    expect([writeUnderWay(KEY), writeUnderWay(OTHER)]).toEqual(["draft", "submission"]);
    endWrite(KEY);

    expect([writeUnderWay(KEY), writeUnderWay(OTHER)]).toEqual([null, "submission"]);
    expect(beginWrite(KEY, "submission")).toBe(true);
    endWrite(KEY);
    endWrite(OTHER);
  });
});

describe("a later reading of the item on the page", () => {
  const read = (text: string, revision: string) => start(text, { revision, status: "saved" });

  it("keeps the controls as they are when it says the same, and goes on from its revision", () => {
    startAnswer(KEY, start("stored"));
    const before = getAnswer(KEY);
    refreshAnswer(KEY, read("stored", "r5"));

    expect(getAnswer(KEY)?.outputs).toBe(before?.outputs);
    expect(getAnswer(KEY)).toMatchObject({ revision: "r5", clock: before?.clock });
  });

  it("takes another one's place only while nothing was changed", () => {
    startAnswer(KEY, start("stored"));
    refreshAnswer(KEY, read("newer", "r5"));
    expect(getAnswer(KEY)?.content).toEqual(content("newer"));
    type(KEY, "mine");
    refreshAnswer(KEY, read("newest", "r6"));

    expect(getAnswer(KEY)).toMatchObject({ content: content("mine"), revision: "r5" });
  });
});
