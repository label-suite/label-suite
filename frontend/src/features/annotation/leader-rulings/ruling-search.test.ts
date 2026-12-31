/**
 * Two orders of what he sent and what was asked about it, with the very words he
 * reads (leader-rulings clarification Q17). All the others are in ruling-orders.test.ts.
 */
import { beforeEach, expect, it, vi } from "vitest";

import { ApiError } from "@/api/api-error";

import { chosen } from "../annotation-workspace/review/arbitration/unsaved-rulings";
import { deliverRuling, type RulingWords } from "./ruling-results";
import { findMissing } from "./ruling-search";
import type { RulingPlatform } from "./send-leader-ruling";
import {
  changeRuling,
  getRuling,
  openUnit,
  pruneUnsavedLeaderRulings,
  readRuling,
  rulingKey,
  rulingsOf,
  tellRuling,
} from "./unsaved-leader-rulings";

const WORKSPACE = rulingsOf({ tabId: "tab", taskId: "task", runType: "official_run" });
const KEY = rulingKey(WORKSPACE, "a");
const SENT = {
  ...{ reviewRevision: "1", startedAt: "", leadTimeMs: 1 },
  items: [{ itemKey: "i", outputType: "t", choice: "annotator" as const, reason: "" }],
};
const refusal = (status: number, code: string) =>
  new ApiError({ kind: "http", message: code, status, code });
const WORDS: RulingWords = {
  ...{ alreadyRuled: "", reviewChanged: "", ownFirst: "", tooLarge: "", incomplete: "" },
  ...{ unsure: "unsure", notKnown: "not known", misfit: () => "", arbiterNow: () => "" },
  unit: ({ sampleId }) => sampleId,
  list: (names) => names.join(", "),
  of: (unit, sentence) => `${unit}: ${sentence}`,
  done: (unit) => `${unit} done`,
  noLonger: (unit) => `${unit} not stored`,
};

beforeEach(() => {
  pruneUnsavedLeaderRulings([]);
});

function openIt(): void {
  openUnit(WORKSPACE, "a");
  readRuling(KEY, "a", {
    ...{ sampleId: "s-0", revision: "1", place: { range: { limit: 20, offset: 0 }, index: 0 } },
    annotator: { name: "王小明", shortCode: null, deletedCode: null },
    readAt: { timestamp: "2026-12-31T08:00:00.000Z", receivedAt: 0 },
  });
}

/** Where he hears of everything. */
function aDesk() {
  const notify = vi.fn();
  const desk = {
    listener: () => notify,
    ports: () => ({
      ...{ words: WORDS, notify, shown: null, isAway: false },
      ...{ drop: () => Promise.resolve(), reread: vi.fn(), onLost: vi.fn() },
    }),
  };
  return { notify, desk };
}

it("read again while what he confirmed is confirmed again: the refusal of that one still tells him", async () => {
  openIt();
  changeRuling(KEY, (now) => chosen(now, 0, "annotator"));
  tellRuling(KEY, { unanswered: [SENT] });
  let refuse: () => void = () => undefined;
  const send = vi.fn(
    () =>
      new Promise<void>((_, reject) => {
        refuse = () => {
          reject(refusal(409, "LEADER_RULING_NOT_OPEN"));
        };
      }),
  );
  const platform: RulingPlatform = {
    send,
    read: () => Promise.reject(refusal(404, "NOT_FOUND")),
    list: () => Promise.resolve(),
  };
  const { notify, desk } = aDesk();
  const look = () =>
    findMissing(
      WORKSPACE,
      [],
      () => Promise.resolve(false),
      () => platform,
      desk,
    );

  const first = look();
  await vi.waitFor(() => {
    expect(send).toHaveBeenCalledTimes(1);
  });
  // On its way, so this reading leaves it to the first one.
  await look();
  expect(getRuling(KEY)).not.toBeNull();
  refuse();
  await vi.waitFor(() => {
    expect(send).toHaveBeenCalledTimes(2);
  });
  refuse();
  await first;

  expect(notify).toHaveBeenCalledExactlyOnceWith({ variant: "warning", message: "s-0 not stored" });
  expect(getRuling(KEY)).toBeNull();
});

it("what he changed is refused because the unit is ruled on, and the one before is not found: the changed one is not stored", async () => {
  openIt();
  changeRuling(KEY, (now) => chosen(now, 0, "reviewer"));
  tellRuling(KEY, { unanswered: [SENT] });
  const items = SENT.items.map((item) => ({ ...item, choice: "reviewer" as const }));
  const send = vi
    .fn<RulingPlatform["send"]>()
    .mockRejectedValueOnce(refusal(409, "ARBITRATION_ALREADY_RULED"))
    .mockRejectedValueOnce(refusal(404, "NOT_FOUND"));
  const platform: RulingPlatform = {
    ...{ send, read: () => Promise.resolve({ revision: "1" }), list: () => Promise.resolve() },
  };
  const { notify, desk } = aDesk();

  await deliverRuling(
    {
      ...{ workspace: WORKSPACE, unitId: "a", body: { ...SENT, items }, platform },
      ...{ unanswered: [SENT], onBlocked: () => undefined },
    },
    desk,
  );

  expect(notify).toHaveBeenCalledExactlyOnceWith({
    ...{ variant: "warning", message: "s-0: not known", description: "s-0 not stored" },
  });
  expect(getRuling(KEY)).toBeNull();
});
