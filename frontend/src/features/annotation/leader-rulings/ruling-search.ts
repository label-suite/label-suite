/**
 * Finding out about units he had something of and that are not in his list any
 * more (spec 03-03 §負責人裁定 第 20 條; clarification Q17, Q18). Each unit is asked
 * about and dealt with by itself, by what is there when its answer comes. Nothing
 * is ever sent from here: a ruling goes out only when he presses 「確認裁定」.
 */
import { failureOf } from "../read-failure";
import type { UnitRow } from "./ruling-rows";
import { leave, type Notify, type RulingDesk, type RulingWords } from "./ruling-results";
import type { RulingPlatform } from "./send-leader-ruling";
import { getRuling, owingRulings, rulingKey, type KeptRuling } from "./unsaved-leader-rulings";

/** The rows of the newest reading of each list: an answer to an older one may be out of date. */
const newest = new Map<string, ReadonlySet<string>>();

/** One reading of the list, and what it takes to find out about the units it does not have. */
interface Search {
  /** The tab, the task and the stage. */
  workspace: string;
  /** The units it has. */
  reading: ReadonlySet<string>;
  isElsewhere: (ruling: KeptRuling) => Promise<boolean>;
  platformOf: (unitId: string) => Pick<RulingPlatform, "read">;
  desk: RulingDesk;
  /** Who hears of it when nobody else does. */
  first: Notify | null;
  /** What he was told since the reading, for the next notice takes the place of the last. */
  told: Record<"notKnown" | "lost", string[]>;
}

/** Tells everything that was found since the reading: what nobody knows, and what is lost. */
function tellFound({ told }: Search, words: RulingWords, notify: Notify): void {
  const { notKnown, lost } = told;
  const sentences = [
    notKnown.length === 0 ? [] : words.of(words.list(notKnown), words.notKnown),
    lost.length === 0 ? [] : words.noLonger(words.list(lost)),
  ].flat();
  const [message, ...more] = sentences;
  if (message === undefined) return;
  notify({
    variant: "warning",
    message,
    ...(more.length === 0 ? {} : { description: more.join("\n") }),
  });
}

/**
 * The unit is not his any more: what goes is what he has of it now, and of what he
 * sent, only what was neither answered nor refused by now may stand.
 */
function applyGone(search: Search, unitId: string): void {
  const { workspace, desk, first, told } = search;
  const ports = desk.ports(first);
  const { words, notify } = ports;
  const mayStand = getRuling(rulingKey(workspace, unitId))?.unanswered ?? [];
  if (notify === null) return;
  const isKnown = mayStand.length === 0;
  const outcome = isKnown
    ? { kind: "notStored" as const }
    : { kind: "notKnown" as const, mayStand };
  const removed = leave(workspace, unitId, outcome, ports);
  if (removed === null) return;
  const name = words.unit(removed);
  if (!isKnown) told.notKnown.push(name);
  if (removed.isLost) told.lost.push(name);
  tellFound(search, words, notify);
}

/** Finds out about one unit, by itself: no other one holds it back, and it holds back none. */
async function pursue(search: Search, unitId: string): Promise<void> {
  const { workspace, reading, isElsewhere, platformOf } = search;
  const ruling = getRuling(rulingKey(workspace, unitId));
  if (ruling === null || (await isElsewhere(ruling))) return;
  try {
    await platformOf(unitId).read();
  } catch (error: unknown) {
    // Whatever else keeps it from being read says nothing: it is asked again. The same
    // once the list was read again: then only what that reading finds counts.
    if (failureOf(error) === "notFound" && newest.get(workspace) === reading)
      applyGone(search, unitId);
  }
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
  platformOf: (unitId: string) => Pick<RulingPlatform, "read">,
  desk: RulingDesk,
): Promise<void> {
  const told = { notKnown: [], lost: [] };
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
