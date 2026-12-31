/**
 * Finding out about units he had something of and that are not in his list any
 * more (spec 03-03 §負責人裁定 第 20 條; clarification Q17, Q18). Each unit is asked
 * about and dealt with by itself, by what is there when its answer comes.
 */
import type { ReviewArbitrationRequest } from "@/api/generated/label-suite.schemas";

import type { UnitRow } from "./ruling-rows";
import { leave, type Notify, type RulingDesk, type RulingWords } from "./ruling-results";
import { findUnit, type RulingPlatform, type Whereabouts } from "./send-leader-ruling";
import {
  beginRuling,
  endRuling,
  getRuling,
  isChosen,
  isSendingRuling,
  owingRulings,
  rulingKey,
  tellRuling,
  type KeptRuling,
  type Outcome,
} from "./unsaved-leader-rulings";

/** The rows of the newest reading of each list: an answer to an older one may be out of date. */
const newest = new Map<string, ReadonlySet<string>>();

/** One reading of the list, and what it takes to find out about the units it does not have. */
interface Search {
  /** The tab, the task and the stage. */
  workspace: string;
  /** The units it has. */
  reading: ReadonlySet<string>;
  isElsewhere: (ruling: KeptRuling) => Promise<boolean>;
  platformOf: (unitId: string) => RulingPlatform;
  desk: RulingDesk;
  /** Who hears of it when nobody else does. */
  first: Notify | null;
  /** What he was told since the reading, for the next notice takes the place of the last. */
  told: Record<"stands" | "notKnown" | "lost", string[]>;
}

/** Tells everything that was found since the reading: what stands, what nobody knows, what is lost. */
function tellFound({ told }: Search, words: RulingWords, notify: Notify): void {
  const { stands, notKnown, lost } = told;
  const sentences = [
    stands.length === 0 ? [] : words.done(words.list(stands)),
    notKnown.length === 0 ? [] : words.of(words.list(notKnown), words.notKnown),
    lost.length === 0 ? [] : words.noLonger(words.list(lost)),
  ].flat();
  const [message, ...more] = sentences;
  if (message === undefined) return;
  notify({
    variant: notKnown.length + lost.length === 0 ? "success" : "warning",
    message,
    ...(more.length === 0 ? {} : { description: more.join("\n") }),
  });
}

/** Of the rulings that were asked about, only those that were not refused stay unanswered. */
function keepLeft(
  key: string,
  asked: readonly ReviewArbitrationRequest[],
  where: Whereabouts,
): void {
  const now = getRuling(key);
  if (now === null || (where.kind !== "notKnown" && where.kind !== "unknown")) return;
  const { mayStand } = where;
  if (mayStand === undefined) return;
  tellRuling(key, {
    unanswered: now.unanswered.filter((each) => !asked.includes(each) || mayStand.includes(each)),
    ...(where.kind === "unknown" ? { isRuled: true } : {}),
  });
}

/** Asks about one unit once. What he confirmed is confirmed again only while it is locked. */
async function askOnce(key: string, ruling: KeptRuling, platform: RulingPlatform) {
  const { unanswered, isRuled } = ruling;
  const lock = { isOn: false };
  const where = await findUnit(platform, {
    ...{ unanswered, isRuled },
    confirmAgain: () => {
      const now = getRuling(key);
      const last = now?.unanswered.at(-1);
      // He may have changed his mind since it was sent, or while it was asked about.
      if (now === null || last === undefined || !isChosen(now, last)) return null;
      lock.isOn = beginRuling(key) !== null;
      return lock.isOn ? last : null;
    },
  });
  /**
   * Ends the lock; what was found is applied in the same turn.
   *
   * @returns Whether there was one: a reading in the meantime has left the unit out then.
   */
  const unlock = (): boolean => {
    if (lock.isOn) endRuling(key);
    keepLeft(key, unanswered, where);
    return lock.isOn;
  };
  return { where, unlock };
}

/** What an answer means for what he chose, by what is kept now; null when it means nothing yet. */
function foundOutcome(key: string, where: Whereabouts): Outcome | null {
  if (where.kind === "stands") return where;
  if (where.kind === "noLonger") return { kind: "notStored" };
  return where.kind === "notKnown"
    ? { kind: "notKnown", mayStand: getRuling(key)?.unanswered ?? [] }
    : null;
}

/** Applies what was found about one unit and tells him, in one turn. */
function applyFound(search: Search, unitId: string, outcome: Outcome): void {
  const { workspace, desk, first, told } = search;
  const ports = desk.ports(first);
  const { words, notify } = ports;
  if (notify === null) {
    if (outcome.kind === "stands") tellRuling(rulingKey(workspace, unitId), { isRuled: true });
    return;
  }
  const removed = leave(workspace, unitId, outcome, ports);
  if (removed === null) return;
  const name = words.unit(removed);
  if (outcome.kind !== "notStored") told[outcome.kind].push(name);
  if (removed.isLost) told.lost.push(name);
  tellFound(search, words, notify);
  if (outcome.kind === "stands") void ports.drop(unitId).then(ports.reread);
}

/** Finds out about one unit, by itself: no other one holds it back, and it holds back none. */
async function pursue(search: Search, unitId: string): Promise<void> {
  const { workspace, isElsewhere, platformOf } = search;
  const key = rulingKey(workspace, unitId);
  /** What is kept of it now; null when it is on its way, or nothing is left of it. */
  const current = () => (isSendingRuling(key) ? null : getRuling(key));
  const before = current();
  if (before === null || (await isElsewhere(before))) return;
  const now = current();
  if (now === null) return;
  const { where, unlock } = await askOnce(key, now, platformOf(unitId));
  // From here on in one turn: what is kept now decides, and nothing comes between.
  const wasLocked = unlock();
  const outcome = foundOutcome(key, where);
  // That a ruling stands is so for good. That the unit is not his was so when it was
  // asked: once the list was read again, only what that reading finds counts.
  const latest = newest.get(workspace);
  if (outcome === null) return;
  if (latest === search.reading || outcome.kind === "stands") applyFound(search, unitId, outcome);
  else if (wasLocked && latest !== undefined && !latest.has(unitId))
    await pursue({ ...search, reading: latest }, unitId);
}

/** How many units are asked about at once: each answer may be large. */
const AT_ONCE = 3;

/**
 * Finds out about the units he had something of and that a reading of the list
 * does not have (spec 03-03 §負責人裁定 第 20 條): one may only be on another
 * page. What is known to be gone goes, and he is told; while nobody would hear it,
 * nothing goes, and it is asked again with the next reading.
 *
 * @param workspace The tab, the task and the stage.
 * @param rows What the list has.
 * @param isElsewhere Whether the list has a unit on the page it was on last; that is asked first,
 *   for a list says nothing of the answers and a unit may be large.
 * @param platformOf The platform, for a unit.
 * @param desk Who hears of it, and what is there once it is known.
 */
export async function findMissing(
  workspace: string,
  rows: readonly UnitRow[],
  isElsewhere: (ruling: KeptRuling) => Promise<boolean>,
  platformOf: (unitId: string) => RulingPlatform,
  desk: RulingDesk,
): Promise<void> {
  const told = { stands: [], notKnown: [], lost: [] };
  const reading = new Set(rows.map(({ unitId }) => unitId));
  newest.set(workspace, reading);
  const first = desk.listener();
  const search = { workspace, reading, isElsewhere, platformOf, desk, first, told };
  const waiting = owingRulings(workspace).flatMap(({ unitId }) =>
    reading.has(unitId) ? [] : [unitId],
  );
  const next = async (): Promise<void> => {
    for (let unitId = waiting.shift(); unitId !== undefined; unitId = waiting.shift())
      await pursue(search, unitId);
  };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
}
