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
  sendLeaderRuling,
  isSameRuling,
  type RulingPlatform,
  type RulingResult,
  type Whereabouts,
} from "./send-leader-ruling";
import {
  beginRuling,
  discardRuling,
  endRuling,
  getRuling,
  isHeld,
  isSendingRuling,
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
  notKnown: string;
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

/** Tells him something. */
type Notify = (notice: WorkspaceNotice) => void;

/** What the results need of whatever is there when they come. */
export interface RulingPorts {
  words: RulingWords;
  /**
   * Tells him; null when nobody would hear it. Then nothing of what he chose may be
   * cleared: it stays until somebody does.
   */
  notify: Notify | null;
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

/**
 * Where the words of a result go. Who hears them is settled when something begins,
 * and not when it ends: by then he may be at another page, which has no idea of
 * the rulings.
 */
export interface RulingDesk {
  /** Who would hear something now; null when nobody would. */
  listener: () => Notify | null;
  /**
   * What is there now.
   *
   * @param first Who would have heard it when it began; he hears it when nobody else does.
   */
  ports: (first: Notify | null) => RulingPorts;
}

/** The unit is not his any more: another one is opened only where he still is. */
function leave(workspace: string, unitId: string, ports: RulingPorts): void {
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
    case "notKnown":
      return {
        ...{ variant: "warning", message: words.of(unit, words.notKnown) },
        ...(result.isEarlier ? { description: words.noLonger(unit) } : {}),
      };
    case "alreadyRuled":
    case "reviewChanged":
    case "tooLarge":
      return { variant: "error", message: words[result.kind] };
    case "owed":
      return { variant: "error", message: words.ownFirst };
    case "unsure":
    case "unchecked":
      return { variant: "error", message: words.unsure, traceId: result.traceId };
    case "invalid":
      return problemNotice(result.problems, words);
    default:
      return null;
  }
}

/** The sentences that name the unit by themselves. */
const NAMES_IT: readonly RulingResult["kind"][] = ["stands", "notOpen", "noLonger", "notKnown"];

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
  return ["stands", "notOpen", "alreadyRuled", "noLonger", "notKnown"].includes(result.kind);
}

/** Takes what a ruling that does not stand says of the unit he still has. */
function keepWith(key: string, sent: ReviewArbitrationRequest, result: RulingResult): void {
  if (result.kind === "invalid") markProblems(key, result.problems);
  else if (result.kind === "reviewChanged") tellRuling(key, { isChanged: true });
  else if (result.kind === "unchecked") tellRuling(key, { isRuled: true });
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
  if (notify === null || notice === null || (isHere && isBeside)) return;
  const isNamed = isHere || NAMES_IT.includes(result.kind);
  notify(isNamed ? notice : { ...notice, message: words.of(unit, notice.message) });
}

/**
 * Nobody would hear what became of a ruling: everything he had stays, with what it
 * takes to find out again, once the list is read where he sees it.
 */
function keepUntold(key: string, sent: ReviewArbitrationRequest, result: RulingResult): void {
  if (result.kind === "stands" || result.kind === "notKnown")
    keepWith(key, sent, { kind: "unsure", traceId: null });
  else if (!hasLeft(result)) keepWith(key, sent, result);
  if (result.kind === "stands" || result.kind === "alreadyRuled")
    tellRuling(key, { isRuled: true });
}

/** Brings what was read up to a result. */
async function refresh(unitId: string, result: RulingResult, ports: RulingPorts): Promise<void> {
  if (hasLeft(result)) await ports.drop(unitId);
  if (result.kind === "lost") ports.onLost();
  if (hasLeft(result) || result.kind === "owed") ports.reread();
}

/** Does what a result asks for; see {@link deliverRuling}. */
async function settleRuling(
  { workspace, unitId, body, onBlocked }: Delivery,
  result: RulingResult,
  ports: RulingPorts,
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
  if (ports.notify === null) {
    keepUntold(key, body, result);
    return;
  }
  if (hasLeft(result)) leave(workspace, unitId, ports);
  else keepWith(key, body, result);
  // In the same turn as it goes, so nothing can come between.
  tell(result, ruling, isHere, ports);
  if (result.kind === "invalid" && isHere) onBlocked(result.problems[0]?.item ?? 0);
  await refresh(unitId, result, ports);
}

/** One ruling on its way. */
export interface Delivery {
  /** The tab, the task and the stage. */
  workspace: string;
  unitId: string;
  /** What is sent. */
  body: ReviewArbitrationRequest;
  /** What was sent before and never got an answer. */
  unanswered: readonly ReviewArbitrationRequest[];
  platform: RulingPlatform;
  /** What to do with an item that keeps the ruling, where he still is. */
  onBlocked: (item: number) => void;
}

/**
 * Sends a ruling and does what its result asks for, wherever he is by then.
 *
 * @returns What came of it.
 */
export async function deliverRuling(delivery: Delivery, desk: RulingDesk): Promise<RulingResult> {
  const first = desk.listener();
  const { platform, body, unanswered } = delivery;
  const result = await sendLeaderRuling(platform, body, unanswered);
  await settleRuling(delivery, result, desk.ports(first));
  return result;
}

/** What was found out about one unit. */
interface Found {
  /** What was kept of it when it was asked about. */
  ruling: KeptRuling;
  where: Whereabouts;
}

/** Whether what he has chosen is what was sent. */
function isChosen({ rulings }: KeptRuling, { items }: ReviewArbitrationRequest): boolean {
  return items.every(({ choice, reason }, index) => {
    const made = rulings.made[index];
    return made?.choice === choice && made.reason === reason;
  });
}

/** Whether something he chose is lost with the unit, and is not what stands or may stand. */
function isLost({ ruling, where }: Found): boolean {
  if (!isHeld(ruling)) return false;
  if (where.kind === "stands") return !isChosen(ruling, where.ruling);
  if (where.kind === "notKnown") return !ruling.unanswered.some((each) => isChosen(ruling, each));
  return true;
}

/** The rows of the newest reading of each list: what was asked before it may be out of date. */
const newest = new Map<string, ReadonlySet<string>>();

/** Asks about one unit; what he confirmed is confirmed again only while he cannot change it. */
async function findOut(
  key: string,
  { unanswered, isRuled }: KeptRuling,
  platform: RulingPlatform,
): Promise<Whereabouts> {
  const again = { isSent: false };
  const where = await findUnit(platform, {
    ...{ unanswered, isRuled },
    confirmAgain: () => {
      const now = getRuling(key);
      const last = now?.unanswered.at(-1);
      // He may have changed his mind since it was sent, or while it was asked about.
      if (now === null || last === undefined || !isChosen(now, last)) return null;
      again.isSent = beginRuling(key) !== null;
      return again.isSent ? last : null;
    },
  });
  if (again.isSent) endRuling(key);
  return where;
}

/** All of it in one notice, for another one would take its place: what stands, what nobody knows, what is lost. */
function tellFound(gone: readonly Found[], words: RulingWords, notify: Notify): void {
  const named = (is: (found: Found) => boolean) => {
    const units = gone.filter(is).map(({ ruling }) => words.unit(ruling));
    return units.length === 0 ? null : words.list(units);
  };
  const stands = named(({ where }) => where.kind === "stands");
  const unknown = named(({ where }) => where.kind === "notKnown");
  const lost = named(isLost);
  const sentences = [
    stands === null ? [] : words.done(stands),
    unknown === null ? [] : words.of(unknown, words.notKnown),
    lost === null ? [] : words.noLonger(lost),
  ].flat();
  const [message, ...more] = sentences;
  if (message === undefined) return;
  notify({
    variant: unknown === null && lost === null ? "success" : "warning",
    message,
    ...(more.length === 0 ? {} : { description: more.join("\n") }),
  });
}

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
  const first = desk.listener();
  const shown = new Set(rows.map(({ unitId }) => unitId));
  newest.set(workspace, shown);
  const keyOf = (unitId: string) => rulingKey(workspace, unitId);
  const missing = owingRulings(workspace).filter(({ unitId }) => !shown.has(unitId));
  const found: Found[] = [];
  for (const ruling of missing) {
    const key = keyOf(ruling.unitId);
    if (await isElsewhere(ruling)) continue;
    // It may have been sent, or have become his again, while the others were asked about.
    if (isSendingRuling(key) || getRuling(key) === null) continue;
    found.push({ ruling, where: await findOut(key, ruling, platformOf(ruling.unitId)) });
  }
  const gone = found.filter(({ ruling: { unitId, rulings }, where }) => {
    const now = getRuling(keyOf(unitId));
    // Something else may have told him meanwhile, or he may have closed the tab.
    if (now === null || isSendingRuling(keyOf(unitId))) return false;
    if (where.kind === "stands") return true;
    // The list has it again, and with it what he chose since: the answer was about before that.
    const isBack = newest.get(workspace)?.has(unitId) === true || now.rulings !== rulings;
    return !isBack && (where.kind === "noLonger" || where.kind === "notKnown");
  });
  const now = desk.ports(first);
  if (gone.length === 0 || now.notify === null) return;
  for (const { ruling } of gone) discardRuling(keyOf(ruling.unitId));
  tellFound(gone, now.words, now.notify);
  if (gone.some(({ where }) => where.kind === "stands")) now.reread();
}
