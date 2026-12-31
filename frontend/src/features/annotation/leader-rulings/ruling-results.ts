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
  sendLeaderRuling,
  isSameRuling,
  type RulingPlatform,
  type RulingResult,
} from "./send-leader-ruling";
import {
  endRuling,
  getRuling,
  openUnit,
  openUnitOf,
  removeRuling,
  rulingKey,
  tellRuling,
  type KeptRuling,
  type Outcome,
  type Removed,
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
export type Notify = (notice: WorkspaceNotice) => void;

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

/** What a result means for what he chose, once the unit is not his any more; null while it is. */
function outcomeOf(
  result: RulingResult,
  sent: readonly ReviewArbitrationRequest[],
): Outcome | null {
  switch (result.kind) {
    case "stands":
      return result;
    case "notKnown":
      return { kind: "notKnown", sent };
    case "notOpen":
    case "alreadyRuled":
    case "noLonger":
      return { kind: "notStored" };
    case "reviewChanged":
      return result.isHis ? null : { kind: "notStored" };
    default:
      return null;
  }
}

/**
 * The unit is not his any more: another one is opened, but only where he still is.
 *
 * @returns What he has to be told of; null when nothing of it was left.
 */
export function leave(
  workspace: string,
  unitId: string,
  outcome: Outcome,
  { shown, isAway }: RulingPorts,
): Removed | null {
  const removed = removeRuling(rulingKey(workspace, unitId), outcome);
  if (removed !== null && openUnitOf(workspace) === unitId) {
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
  return removed;
}

/** What is told of a result; null for one that is told by the page itself. */
function noticeOf(
  result: RulingResult,
  unit: string,
  words: RulingWords,
  isLost: boolean,
): WorkspaceNotice | null {
  const lost = isLost ? { description: words.noLonger(unit) } : {};
  switch (result.kind) {
    case "stands":
      return { variant: isLost ? "warning" : "success", message: words.done(unit), ...lost };
    case "notOpen":
      return { variant: "warning", message: words.arbiterNow(unit) };
    case "noLonger":
      return { variant: "warning", message: words.noLonger(unit) };
    case "notKnown":
      return { variant: "warning", message: words.of(unit, words.notKnown), ...lost };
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
function tell(
  result: RulingResult,
  of: Pick<Removed, "sampleId" | "annotator"> & Partial<Pick<Removed, "isLost">>,
  isHere: boolean,
  { words, notify }: RulingPorts,
): void {
  const unit = words.unit(of);
  const notice = noticeOf(result, unit, words, of.isLost ?? false);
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
  else keepWith(key, sent, result);
  if (result.kind === "stands" || result.kind === "alreadyRuled")
    tellRuling(key, { isRuled: true });
}

/**
 * Applies a result to what is kept and tells him, all in one turn: nothing can
 * come between what goes and the words for it.
 *
 * @returns Whether the unit is gone from his list.
 */
function applyResult(
  { workspace, unitId, body, unanswered, onBlocked }: Delivery,
  result: RulingResult,
  ports: RulingPorts,
): boolean {
  const key = rulingKey(workspace, unitId);
  const { shown, isAway, notify } = ports;
  const isHere = shown !== null && !isAway && openUnitOf(workspace) === unitId;
  const outcome = outcomeOf(result, [...unanswered, body]);
  endRuling(key);
  const ruling = getRuling(key);
  // He closed the tab, and with it what he had, or his session is over: nothing is told.
  if (ruling === null || result.kind === "ended") return outcome !== null;
  if (notify === null) {
    keepUntold(key, body, result);
    return false;
  }
  if (outcome === null) keepWith(key, body, result);
  const removed = outcome === null ? null : leave(workspace, unitId, outcome, ports);
  tell(result, removed ?? ruling, isHere, ports);
  if (result.kind === "invalid" && isHere) onBlocked(result.problems[0]?.item ?? 0);
  return outcome !== null;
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
  const ports = desk.ports(first);
  const isGone = applyResult(delivery, result, ports);
  if (isGone) await ports.drop(delivery.unitId);
  if (result.kind === "lost") ports.onLost();
  if (isGone || result.kind === "owed") ports.reread();
  return result;
}
