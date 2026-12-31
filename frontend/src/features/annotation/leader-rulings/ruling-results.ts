/**
 * What a result does to the unit it is about, to what is open and to what he is
 * told (leader-rulings ui-design §負責人裁定; clarification Q17). A ruling belongs
 * to its unit and not to the component that sent it: he may be at another unit,
 * at another tab of the task, at another page or signed out when the answer
 * comes. So everything here goes by what is there then.
 */
import type { WorkspaceNotice } from "../annotation-workspace/workspace-notice";
import { misfitting } from "../annotation-workspace/review/arbitration/unsaved-rulings";
import type { RulingProblem } from "../annotation-workspace/review/arbitration/disputes";
import type { ReviewArbitrationRequest } from "@/api/generated/label-suite.schemas";

import { openInstead, type UnitRow } from "./ruling-rows";
import {
  findUnit,
  isSameRuling,
  type RulingPlatform,
  type RulingResult,
  type Whereabouts,
} from "./send-leader-ruling";
import {
  discardRuling,
  endRuling,
  getRuling,
  isHeld,
  openUnit,
  openUnitOf,
  owingRulings,
  rulingKey,
  tellRuling,
  type KeptRuling,
} from "./unsaved-leader-rulings";

/** The words that tell a result, in the language of now. */
export interface RulingWords {
  /** What a unit is called. */
  unit: (ruling: Pick<KeptRuling, "sampleId" | "annotator">) => string;
  /** Several units in one sentence. */
  list: (units: readonly string[]) => string;
  /** The sentences that name the unit themselves. */
  done: (unit: string) => string;
  arbiterNow: (unit: string) => string;
  noLonger: (unit: string) => string;
  /** The others, and how one is told of a unit he is not at. */
  alreadyRuled: string;
  reviewChanged: string;
  ownFirst: string;
  tooLarge: string;
  unsure: string;
  incomplete: string;
  misfit: (problem: RulingProblem) => string;
  of: (unit: string, message: string) => string;
}

/** The block as it is drawn; there is none while another tab of the task is shown. */
export interface ShownRulings {
  /** The rows it draws. */
  rows: () => readonly UnitRow[];
  /** Takes the focus to the title of a unit, or of the block for null, once it is drawn. */
  focus: (unitId: string | null) => void;
}

/** What the results need of whatever is there when they come. */
export interface RulingPorts {
  words: RulingWords;
  notify: (notice: WorkspaceNotice) => void;
  /** The block; null while it is not drawn. */
  shown: ShownRulings | null;
  /** He is asked something, or does not look at the page: then nothing moves under him. */
  isAway: boolean;
  /** Takes the unit out of the lists that were read, at once. */
  drop: (unitId: string) => Promise<void>;
  /** Reads both blocks and the task again. */
  reread: () => void;
  /** The task or the role may be gone: the page finds out. */
  onLost: () => void;
}

/** The unit is not his any more: another one is opened only where he still is. */
async function leave(workspace: string, unitId: string, ports: RulingPorts): Promise<void> {
  const { shown, isAway } = ports;
  if (openUnitOf(workspace) === unitId) {
    const rows = shown?.rows() ?? [];
    const next = openInstead(
      rows,
      rows.filter((row) => row.unitId !== unitId),
      unitId,
    );
    // Before the list changes, or its reading would choose.
    if (shown === null) openUnit(workspace, undefined);
    else openUnit(workspace, isAway ? null : (next ?? undefined));
    if (shown !== null && !isAway) shown.focus(next);
  }
  discardRuling(rulingKey(workspace, unitId));
  await ports.drop(unitId);
}

/** What is told of a result; null for one that is told by the page itself. */
function noticeOf(result: RulingResult, unit: string, words: RulingWords): WorkspaceNotice | null {
  switch (result.kind) {
    case "stands":
      return result.isEarlier
        ? { variant: "warning", message: words.done(unit), description: words.noLonger(unit) }
        : { variant: "success", message: words.done(unit) };
    case "notOpen":
      return { variant: "warning", message: words.arbiterNow(unit) };
    case "noLonger":
      return { variant: "warning", message: words.noLonger(unit) };
    case "alreadyRuled":
    case "reviewChanged":
    case "tooLarge":
      return { variant: "error", message: words[result.kind] };
    case "owed":
      return { variant: "error", message: words.ownFirst };
    case "unsure":
      return { variant: "error", message: words.unsure, traceId: result.traceId };
    case "invalid":
      return problemNotice(result.problems, words);
    default:
      return null;
  }
}

/** The sentences that name the unit by themselves. */
const NAMES_IT: readonly RulingResult["kind"][] = ["stands", "notOpen", "noLonger"];

/** What keeps a ruling, where it is not written beside the items. */
function problemNotice(
  problems: readonly RulingProblem[],
  words: RulingWords,
): WorkspaceNotice | null {
  const isOpen = problems.some(({ code }) => code === "ruling_required");
  const [first] = problems;
  if (first === undefined) return null;
  return { variant: "warning", message: isOpen ? words.incomplete : words.misfit(first) };
}

/** Writes what does not fit beside its items. */
export function markProblems(key: string, problems: readonly RulingProblem[]): void {
  const ruling = getRuling(key);
  if (ruling === null) return;
  const misfits = problems.flatMap(({ item, code }) =>
    code === "ruling_required" ? [] : [{ item, code }],
  );
  tellRuling(key, { rulings: misfitting(ruling.rulings, misfits) });
}

/** Whether the unit is not his to rule on after the result. */
function hasLeft(result: RulingResult): boolean {
  if (result.kind === "reviewChanged") return !result.isHis;
  return ["stands", "notOpen", "alreadyRuled", "noLonger"].includes(result.kind);
}

/** Takes what a ruling that does not stand says of the unit he still has. */
function keepWith(key: string, sent: ReviewArbitrationRequest, result: RulingResult): void {
  if (result.kind === "invalid") markProblems(key, result.problems);
  else if (result.kind === "reviewChanged") tellRuling(key, { isChanged: true });
  else if (result.kind === "unsure") {
    const { unanswered = [] } = getRuling(key) ?? {};
    const isKnown = unanswered.some((each) => isSameRuling(each, sent));
    if (!isKnown) tellRuling(key, { unanswered: [...unanswered, sent] });
  }
}

/** Tells a result; of a unit he is not at, with its name. */
function tell(result: RulingResult, ruling: KeptRuling, isHere: boolean, ports: RulingPorts): void {
  const { words, notify } = ports;
  const unit = words.unit(ruling);
  const notice = noticeOf(result, unit, words);
  const isBeside =
    result.kind === "invalid" && result.problems.every(({ code }) => code !== "ruling_required");
  if (notice === null || (isHere && isBeside)) return;
  const isNamed = isHere || NAMES_IT.includes(result.kind);
  notify(isNamed ? notice : { ...notice, message: words.of(unit, notice.message) });
}

/**
 * Does what a result asks for.
 *
 * @param workspace The tab, the task and the stage.
 * @param unitId The unit.
 * @param sent What was sent.
 * @param result What came of it.
 * @param ports What is there now.
 * @param onBlocked What to do with an item that keeps the ruling, where he still is.
 */
export async function settleRuling(
  workspace: string,
  unitId: string,
  sent: ReviewArbitrationRequest,
  result: RulingResult,
  ports: RulingPorts,
  onBlocked: (item: number) => void,
): Promise<void> {
  const key = rulingKey(workspace, unitId);
  const ruling = getRuling(key);
  const { shown, isAway } = ports;
  const isHere = shown !== null && !isAway && openUnitOf(workspace) === unitId;
  endRuling(key);
  // His session is over, or he closed the tab and with it what he had: nothing is told.
  if (result.kind === "ended") return;
  if (ruling === null) {
    if (hasLeft(result)) await ports.drop(unitId);
    return;
  }
  if (hasLeft(result)) await leave(workspace, unitId, ports);
  else keepWith(key, sent, result);
  tell(result, ruling, isHere, ports);
  if (result.kind === "invalid" && isHere) onBlocked(result.problems[0]?.item ?? 0);
  if (result.kind === "lost") ports.onLost();
  if (hasLeft(result) || result.kind === "owed") ports.reread();
}

/** What was found out about one unit. */
interface Found {
  ruling: KeptRuling;
  where: Whereabouts;
}

/** Whether what stands is what he last chose. */
function isLatest({ ruling, where }: Found): boolean {
  if (where.kind !== "stands" || !isHeld(ruling)) return true;
  const { items } = where.ruling;
  return items.every(({ choice, reason }, index) => {
    const made = ruling.rulings.made[index];
    return made?.choice === choice && made.reason === reason;
  });
}

/**
 * Finds out about the units he had something of and that a reading of the list
 * does not have (spec 03-03 §負責人裁定 第 20 條): one may only be on another
 * page. What is known to be lost goes, and he is told, all of it in one notice,
 * because another one would take the place of the first.
 *
 * @param workspace The tab, the task and the stage.
 * @param isElsewhere Whether the list has a unit on the page it was on last; that is asked first,
 *   for a list says nothing of the answers and a unit may be large.
 * @param platformOf The platform, for a unit.
 * @param ports What is there once it is known.
 */
export async function findMissing(
  workspace: string,
  rows: readonly UnitRow[],
  isElsewhere: (ruling: KeptRuling) => Promise<boolean>,
  platformOf: (unitId: string) => Pick<RulingPlatform, "send" | "read">,
  ports: () => RulingPorts,
): Promise<void> {
  const shown = new Set(rows.map(({ unitId }) => unitId));
  const missing = owingRulings(workspace).filter(({ unitId }) => !shown.has(unitId));
  const found: Found[] = [];
  for (const ruling of missing) {
    if (await isElsewhere(ruling)) continue;
    const where = await findUnit(platformOf(ruling.unitId), ruling.unanswered);
    found.push({ ruling, where });
  }
  const gone = found.filter(({ ruling, where }) => {
    // Something else may have told him meanwhile, or he may have closed the tab.
    const isThere = owingRulings(workspace).some(({ unitId }) => unitId === ruling.unitId);
    return isThere && (where.kind === "noLonger" || where.kind === "stands");
  });
  if (gone.length === 0) return;
  for (const { ruling } of gone) discardRuling(rulingKey(workspace, ruling.unitId));
  const { words, notify, reread } = ports();
  const nameOf = ({ ruling }: Found) => words.unit(ruling);
  const stand = gone.filter(({ where }) => where.kind === "stands").map(nameOf);
  const lost = gone
    .filter((each) => (each.where.kind === "noLonger" ? isHeld(each.ruling) : !isLatest(each)))
    .map(nameOf);
  const done = stand.length === 0 ? null : words.done(words.list(stand));
  const notStored = lost.length === 0 ? null : words.noLonger(words.list(lost));
  const message = done ?? notStored;
  if (message !== null) {
    const isBoth = done !== null && notStored !== null;
    const more = isBoth ? { description: notStored } : {};
    notify({ variant: notStored === null ? "success" : "warning", message, ...more });
  }
  if (stand.length > 0) reread();
}
