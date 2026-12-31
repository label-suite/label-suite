/**
 * What a project leader has chosen of each unit and has not confirmed, kept
 * outside the component tree (spec 03-03 §負責人裁定 第 16 條; leader-rulings
 * ui-design §元件樹). It is in memory only, by workspace tab, task, stage and
 * unit: it is never in the address, the browser's storage or the console, and
 * nothing of it is sent before he confirms. The answers themselves are not kept
 * here: they are read again whenever the unit is opened.
 */
import type {
  ExceptionPersonData,
  ReviewArbitrationRequest,
} from "@/api/generated/label-suite.schemas";
import type { AnnotationRunType } from "@/lib/annotation-address";
import type { ApiRange } from "@/lib/use-page-params";

import {
  NO_RULINGS,
  hasRulings,
  type Rulings,
} from "../annotation-workspace/review/arbitration/unsaved-rulings";
import {
  leadClock,
  type LeadClock,
  type ReadAt,
} from "../annotation-workspace/submission/use-lead-time";

/** Where a unit stood in the list. */
export interface UnitPlace {
  /** The page it was on. */
  range: ApiRange;
  /** Which row of that page, from 0. */
  index: number;
}

/** A unit as it is opened. */
export interface RulingStart {
  sampleId: string;
  annotator: ExceptionPersonData;
  place: UnitPlace;
  /** Which review of it he reads. */
  revision: string;
  readAt: ReadAt;
}

/** Everything of one unit. */
export interface KeptRuling extends Omit<RulingStart, "readAt"> {
  unitId: string;
  rulings: Rulings;
  /** The place it had when he first chose something, by which he is asked about it. */
  order: number;
  /** How long he has looked at it. */
  clock: LeadClock;
  /** The reviewer has changed his review: he has to read that before he can confirm. */
  isChanged: boolean;
  /** What was sent and never got an answer, in order: one of them may stand by now. */
  unanswered: readonly ReviewArbitrationRequest[];
  /** The platform has said that the unit is ruled on, and not whether with one of those. */
  isRuled: boolean;
}

/** Whose unit it is: the four together. */
export interface RulingPlace {
  /** The workspace tab. */
  tabId: string;
  taskId: string;
  runType: AnnotationRunType;
  unitId: string;
}

const SEPARATOR = "\u0000";
let kept: ReadonlyMap<string, KeptRuling> = new Map();
/**
 * The open unit of each tab, task and stage; null when he closed it. Without an
 * entry the first one he can open is opened.
 */
let opened: ReadonlyMap<string, string | null> = new Map();
/** The units whose ruling is on its way, of every page: one may have been mounted anew. */
const sending = new Set<string>();
const listeners = new Set<() => void>();

function emit(next: ReadonlyMap<string, KeptRuling>): void {
  kept = next;
  for (const listener of listeners) listener();
}

/** The tab, the task and the stage, which have one open unit. */
export function rulingsOf({ tabId, taskId, runType }: Omit<RulingPlace, "unitId">): string {
  return [tabId, taskId, runType].join(SEPARATOR);
}

/** The key of a unit of {@link rulingsOf}. */
export function rulingKey(workspace: string, unitId: string): string {
  return `${workspace}${SEPARATOR}${unitId}`;
}

const isWithin = (key: string, start: string) => key.startsWith(`${start}${SEPARATOR}`);

/** What is kept of a unit; null when it was not opened, or nothing of it is left. */
export function getRuling(key: string): KeptRuling | null {
  return kept.get(key) ?? null;
}

/** The open unit; null when he closed it, and undefined before one was opened. */
export function openUnitOf(workspace: string): string | null | undefined {
  return opened.get(workspace);
}

/** Whether he would lose anything of it. */
export const isHeld = ({ rulings }: KeptRuling): boolean => hasRulings(rulings);

/** Whether something is to be found out or told about it once it leaves the list. */
const isOwing = (ruling: KeptRuling): boolean => isHeld(ruling) || ruling.unanswered.length > 0;

/** Opens a unit, closes the open one with null, or leaves it to the list with undefined. */
export function openUnit(workspace: string, unitId: string | null | undefined): void {
  if (opened.get(workspace) === unitId && opened.has(workspace) === (unitId !== undefined)) return;
  const next = new Map(opened);
  if (unitId === undefined) next.delete(workspace);
  else next.set(workspace, unitId);
  opened = next;
  // What was opened and never chosen anything of is as good as never opened.
  const others = [...kept].filter(
    ([key, each]) => !isWithin(key, workspace) || each.unitId === unitId || isOwing(each),
  );
  emit(others.length === kept.size ? new Map(kept) : new Map(others));
}

/**
 * Takes a reading of the open unit. What he chose stays with the review he chose
 * it from: when that is another one by now, he is told so and nothing is taken
 * over by itself.
 */
export function readRuling(key: string, unitId: string, start: RulingStart): void {
  const before = getRuling(key);
  const { readAt, ...rest } = start;
  const isKept = before !== null && (isOwing(before) || sending.has(key));
  if (isKept) {
    const isChanged = before.revision !== start.revision;
    if (before.isChanged !== isChanged) emit(new Map(kept).set(key, { ...before, isChanged }));
    return;
  }
  const fresh = { rulings: NO_RULINGS, order: 0, isChanged: false, unanswered: [], isRuled: false };
  emit(new Map(kept).set(key, { ...rest, ...fresh, unitId, clock: leadClock(readAt) }));
}

/**
 * 「重新載入」: he begins again with the review of now. What he had sent of the one
 * before cannot stand any more, so nothing of it is left to be found out.
 */
export function restartRuling(key: string, unitId: string, start: RulingStart): void {
  if (sending.has(key)) return;
  forget((other) => other === key);
  readRuling(key, unitId, start);
}

/** Changes what is kept of a unit; while its ruling is on its way, nothing does. */
function change(key: string, by: (ruling: KeptRuling) => Partial<KeptRuling>): void {
  const ruling = getRuling(key);
  if (ruling !== null && !sending.has(key))
    emit(new Map(kept).set(key, { ...ruling, ...by(ruling) }));
}

/** He chose something, or wrote why. */
export function changeRuling(key: string, by: (rulings: Rulings) => Rulings): void {
  change(key, (ruling) => {
    if (ruling.isChanged) return {};
    const { range, index } = ruling.place;
    const order = isHeld(ruling) ? ruling.order : range.offset + index;
    return { rulings: by(ruling.rulings), order };
  });
}

/** What became of a ruling that does not stand, for the unit he still has. */
export function tellRuling(
  key: string,
  found: Partial<Pick<KeptRuling, "rulings" | "isChanged" | "unanswered" | "isRuled">>,
): void {
  change(key, () => found);
}

/** Where the units are now, as far as a reading of the list has them. */
export function placeRulings(
  workspace: string,
  rows: readonly { unitId: string }[],
  range: ApiRange,
): void {
  let next: Map<string, KeptRuling> | null = null;
  for (const [index, { unitId }] of rows.entries()) {
    const key = rulingKey(workspace, unitId);
    const ruling = getRuling(key);
    if (ruling === null) continue;
    const { place } = ruling;
    const isSame = place.index === index && place.range.offset === range.offset;
    if (isSame && place.range.limit === range.limit) continue;
    next ??= new Map(kept);
    next.set(key, { ...ruling, place: { range, index } });
  }
  if (next !== null) emit(next);
}

/**
 * The ruling goes out now: until {@link endRuling} nothing of it can be changed,
 * and it is not sent a second time.
 *
 * @returns What to send; null when there is nothing, or it is on its way.
 */
export function beginRuling(key: string): KeptRuling | null {
  const ruling = getRuling(key);
  if (ruling === null || ruling.isChanged || sending.has(key)) return null;
  sending.add(key);
  emit(new Map(kept));
  return ruling;
}

/** What became of it is known; what is left can be changed and sent again. */
export function endRuling(key: string): void {
  if (sending.delete(key)) emit(new Map(kept));
}

/** Whether the ruling on a unit is on its way. */
export function isSendingRuling(key: string): boolean {
  return sending.has(key);
}

/** Forgets every unit `gone` says yes to. */
function forget(gone: (key: string) => boolean): void {
  const left = [...kept].filter(([key]) => !gone(key));
  if (left.length !== kept.size) emit(new Map(left));
}

/** What is known of a unit that goes: which ruling of his stands, if one does. */
export type Outcome =
  | { kind: "stands"; ruling: ReviewArbitrationRequest }
  /** Nothing he chose or sent stands. */
  | { kind: "notStored" }
  /** One of these may stand; nobody can find out. Any other that was sent was refused. */
  | { kind: "notKnown"; mayStand: readonly ReviewArbitrationRequest[] };

/** What went with a unit. */
export interface Removed extends Pick<KeptRuling, "sampleId" | "annotator"> {
  /** Something he chose is lost: it is not what stands or may stand. He has to be told. */
  isLost: boolean;
}

/** Whether what he has chosen of a unit is what a ruling says. */
export function isChosen(
  { rulings }: Pick<KeptRuling, "rulings">,
  { items }: ReviewArbitrationRequest,
): boolean {
  return items.every(({ choice, reason }, index) => {
    const made = rulings.made[index];
    return made?.choice === choice && made.reason === reason;
  });
}

/**
 * Takes a unit away that is not his to rule on any more. Nothing else may take
 * something he chose without his asking for it: what is lost is worked out here,
 * from what is there at this very moment and from what stands, and whoever takes
 * it gets that back to tell him.
 *
 * @returns Null when there is nothing to take, or its ruling is on its way: then the answer to
 *   that one tells what becomes of it.
 */
export function removeRuling(key: string, outcome: Outcome): Removed | null {
  const ruling = getRuling(key);
  if (ruling === null || sending.has(key)) return null;
  const held =
    outcome.kind === "stands"
      ? [outcome.ruling]
      : outcome.kind === "notKnown"
        ? outcome.mayStand
        : [];
  const isLost = isHeld(ruling) && !held.some((each) => isChosen(ruling, each));
  forget((other) => other === key);
  const { sampleId, annotator } = ruling;
  return { sampleId, annotator, isLost };
}

/** Forgets every unit and every open one of a workspace tab. */
export function discardTabRulings(tabId: string): void {
  opened = new Map([...opened].filter(([workspace]) => !isWithin(workspace, tabId)));
  forget((key) => isWithin(key, tabId));
}

/** Forgets every unit whose workspace tab is not in `liveTabIds`; all of them when it is empty. */
export function pruneUnsavedLeaderRulings(liveTabIds: readonly string[]): void {
  const isGone = (key: string) => !liveTabIds.some((tabId) => isWithin(key, tabId));
  opened = new Map([...opened].filter(([workspace]) => !isGone(workspace)));
  forget(isGone);
}

/** The units of a tab, or of a part of it, that hold something, in the order of the block. */
export function heldRulings(start: string): KeptRuling[] {
  return [...kept]
    .filter(([key, each]) => isWithin(key, start) && isHeld(each))
    .map(([, each]) => each)
    .sort((a, b) => a.order - b.order);
}

/** The units of a tab, task and stage about which there is something to find out or to tell. */
export function owingRulings(workspace: string): KeptRuling[] {
  return [...kept].flatMap(([key, each]) =>
    isWithin(key, workspace) && isOwing(each) && !sending.has(key) ? [each] : [],
  );
}

/** Whether a tab, or without `tabId` any of them, holds something he has not confirmed. */
export function hasUnsavedLeaderRulings(tabId?: string): boolean {
  return [...kept].some(
    ([key, each]) => (tabId === undefined || isWithin(key, tabId)) && isHeld(each),
  );
}

/** Everything that is kept, as one value that changes with it. */
export function rulingsSnapshot(): ReadonlyMap<string, KeptRuling> {
  return kept;
}

/** Calls `listener` on every change; returns the unsubscribe. */
export function subscribeUnsavedLeaderRulings(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
