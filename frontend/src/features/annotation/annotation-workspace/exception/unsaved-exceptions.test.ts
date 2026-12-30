/**
 * What a project leader has not confirmed (final-exceptions 7.6; spec 04-02
 * §例外處置畫面的外殼 第 8 條, §決策草稿 第 10、11 條): one of each exception, by tab,
 * task and stage, and every way it goes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerItem } from "../answering/answer-blocks";
import { ENTITY } from "../answering/answering-fixtures.test-helper";
import type { ExceptionItemContentData } from "@/api/generated/label-suite.schemas";
import {
  exceptionBackend,
  exceptionIdOf,
  exceptionUnit,
  left,
} from "./exception-fixtures.test-helper";
import { readFrom } from "./exception-harness.test-helper";
import {
  beginException,
  changeCustom,
  chooseAction,
  discardException,
  discardTabExceptions,
  endException,
  exceptionKeyOf,
  getException,
  hasUnsavedExceptions,
  isOpenException,
  leaveException,
  openException,
  pruneUnsavedExceptions,
  subscribeUnsavedExceptions,
  tellOf,
  unsavedExceptions,
  updateException,
  writeReason,
  type ExceptionPlace,
} from "./unsaved-exceptions";

const [FIRST, SECOND] = [exceptionIdOf(1, 1), exceptionIdOf(1, 2)];
const HERE: ExceptionPlace = {
  ...{ tabId: "tab-1", taskId: "task-1", runType: "official_run", exceptionId: FIRST },
};
const key = (more: Partial<ExceptionPlace> = {}) => exceptionKeyOf({ ...HERE, ...more });
const contents = new Map<string, ExceptionItemContentData>();

function openAt(at: string, exceptionId = FIRST, more: Partial<ExceptionItemContentData> = {}) {
  const content = contents.get(exceptionId);
  if (content === undefined) throw new Error("no such exception");
  openException(at, {
    ...{ content: { ...content, ...more }, settings: "s", outputTypes: [ENTITY] },
    readAt: { timestamp: "2026-12-30T08:00:00.000Z", receivedAt: 0 },
    item: answerItem(content.item, []),
  });
}
const names = (tabId = "tab-1") => unsavedExceptions(tabId).map(({ exceptionId }) => exceptionId);

beforeEach(async () => {
  const backend = exceptionBackend([
    exceptionUnit({ n: 1, disputes: [left("心房"), left("淤滯")] }),
  ]);
  for (const id of [FIRST, SECOND]) contents.set(id, await readFrom(backend, id));
});
afterEach(() => {
  for (const at of [key(), key({ exceptionId: SECOND })]) endException(at);
  pruneUnsavedExceptions([]);
});

describe("什麼算沒確認的", () => {
  it.each([
    [
      "a decision",
      () => {
        chooseAction(key(), "exclude");
      },
    ],
    [
      "a reason",
      () => {
        writeReason(key(), "理由");
      },
    ],
    [
      "an answer he began",
      () => {
        chooseAction(key(), "custom");
      },
    ],
  ])("%s", (_what, begin) => {
    openAt(key());
    expect(hasUnsavedExceptions("tab-1")).toBe(false);
    begin();

    expect(hasUnsavedExceptions("tab-1")).toBe(true);
    expect(hasUnsavedExceptions()).toBe(true);
    expect(hasUnsavedExceptions("tab-2")).toBe(false);
  });

  it("blanks are no reason, and one he only looked at is forgotten once he opens another", () => {
    openAt(key());
    writeReason(key(), "  ");
    expect(hasUnsavedExceptions("tab-1")).toBe(false);
    openAt(key({ exceptionId: SECOND }), SECOND);

    expect(getException(key())).toBeNull();
  });

  it("they are listed in the column's order with what each is called", () => {
    openAt(key({ exceptionId: SECOND }), SECOND);
    chooseAction(key({ exceptionId: SECOND }), "reviewer");
    openAt(key());
    chooseAction(key(), "reviewer");

    expect(unsavedExceptions("tab-1")).toEqual([
      expect.objectContaining({ exceptionId: FIRST, position: 1, sampleId: "s-1" }),
      expect.objectContaining({ exceptionId: SECOND, position: 2, outputType: ENTITY.key }),
    ]);
  });
});

describe("換走再回來", () => {
  it("what he chose, wrote and filled in is there, and what is known of it is the newest", () => {
    openAt(key());
    chooseAction(key(), "custom");
    writeReason(key(), "理由");
    leaveException(key());
    expect(isOpenException(key())).toBe(false);
    openAt(key(), FIRST, { resolutionRevision: 3 });

    expect(getException(key())).toMatchObject({
      ...{ action: "custom", reason: "理由", content: { resolutionRevision: 3 } },
    });
    expect(getException(key())?.custom).not.toBeNull();
  });

  it("an answer of his own that is not offered any more is no decision; the reason stays", () => {
    openAt(key());
    chooseAction(key(), "custom");
    writeReason(key(), "理由");
    openAt(key(), FIRST, { customAnswer: { isOffered: false, refusedBecause: "excluded" } });

    expect(getException(key())).toMatchObject({ action: null, reason: "理由" });
  });

  it("after somebody was first he decides again, with what he wrote still there", () => {
    openAt(key());
    chooseAction(key(), "annotator");
    writeReason(key(), "理由");
    tellOf(key(), { isChanged: true });
    openAt(key());

    expect(getException(key())).toMatchObject({
      ...{ action: null, reason: "理由", isChanged: false },
    });
  });

  it("another tab, task and stage each have their own", () => {
    openAt(key());
    chooseAction(key(), "annotator");
    for (const more of [
      { tabId: "tab-2" },
      { taskId: "task-2" },
      { runType: "dry_run" as const },
    ]) {
      openAt(key(more));
      expect(getException(key(more))?.action).toBeNull();
    }

    expect(getException(key())?.action).toBe("annotator");
  });
});

describe("什麼時候不見", () => {
  beforeEach(() => {
    openAt(key());
    chooseAction(key(), "annotator");
  });

  it("the tab is closed, or the task may not be shown there any more", () => {
    openAt(key({ tabId: "tab-2" }));
    chooseAction(key({ tabId: "tab-2" }), "annotator");
    pruneUnsavedExceptions(["tab-2"]);
    expect(names()).toEqual([]);
    expect(names("tab-2")).toEqual([FIRST]);
    discardTabExceptions("tab-2");
    expect(hasUnsavedExceptions()).toBe(false);
  });

  it("登出與換帳號: all of it goes, and who asks hears of it", () => {
    const heard = vi.fn();
    const stop = subscribeUnsavedExceptions(heard);
    pruneUnsavedExceptions([]);
    stop();

    expect(heard).toHaveBeenCalled();
    expect(getException(key())).toBeNull();
    expect(isOpenException(key())).toBe(false);
  });

  it("somebody else has settled it: that one goes and the others stay", () => {
    openAt(key({ exceptionId: SECOND }), SECOND);
    chooseAction(key({ exceptionId: SECOND }), "exclude");
    discardException(key());

    expect(names()).toEqual([SECOND]);
  });

  it("an answer that comes after he has signed out brings nothing back", () => {
    const sent = beginException(key());
    pruneUnsavedExceptions([]);
    endException(key());
    if (sent !== null) updateException(key(), sent);
    tellOf(key(), { isChanged: true });
    chooseAction(key(), "exclude");

    expect(getException(key())).toBeNull();
    expect(hasUnsavedExceptions()).toBe(false);
  });
});

it("while it is on its way nothing of it changes, and it is not sent twice", () => {
  openAt(key());
  expect(beginException(key())).toBeNull();
  chooseAction(key(), "custom");
  const sent = beginException(key());
  expect(sent).not.toBeNull();
  expect(beginException(key())).toBeNull();
  chooseAction(key(), "exclude");
  writeReason(key(), "理由");
  changeCustom(key(), (outputs) => outputs.map((each) => ({ ...each, bypassed: true })));
  expect(getException(key())).toBe(sent);
  endException(key());
  writeReason(key(), "理由");

  expect(getException(key())?.reason).toBe("理由");
});
