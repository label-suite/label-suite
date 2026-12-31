/**
 * Where the results of a project leader's rulings are received (leader-rulings
 * clarification Q17 第 10 點): by the page of the task, whichever tab of it is
 * shown, and not by the block, which is there only with 「標記進度」. When the page
 * is gone, too, he is still told; nothing else is done then.
 */
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { TFunction, i18n } from "i18next";
import { useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { ReviewArbitrationRequest } from "@/api/generated/label-suite.schemas";
import type { ApiRange } from "@/lib/use-page-params";

import type { OutputType } from "../annotation-workspace/answering/answer-blocks";
import { personName } from "../annotation-workspace/exception/exception-rules";
import {
  answerRuled,
  rulingProblems,
  type RulingProblem,
} from "../annotation-workspace/review/arbitration/disputes";
import { misfitWords } from "../annotation-workspace/review/arbitration/misfit-words";
import { rulingOf } from "../annotation-workspace/review/arbitration/unsaved-rulings";
import { shownPages } from "../annotation-workspace/shown-page";
import type { NotifyWorkspace } from "../annotation-workspace/workspace-notice";
import type { LeaderScope } from "./leader-reads";
import type { OpenRuling } from "./ruling-content";
import { dropFromList, rereadBlocks, rereadUnit } from "./ruling-lists";
import {
  deliverRuling,
  markProblems,
  type RulingDesk,
  type RulingPorts,
  type RulingWords,
  type ShownRulings,
} from "./ruling-results";
import type { UnitRow } from "./ruling-rows";
import { findMissing } from "./ruling-search";
import { listPage, platformOf } from "./ruling-platform";
import {
  beginRuling,
  getRuling,
  rulingKey,
  rulingsOf,
  type KeptRuling,
} from "./unsaved-leader-rulings";

/** What the page of a task gives for the results of its rulings. */
export interface RulingResultsOptions {
  /** What the task is of; null while it has no run. */
  scope: LeaderScope | null;
  /** The workspace tab. */
  tabId: string;
  /** Shows a notice of the shell. */
  notify: NotifyWorkspace;
  /** He is asked whether to give up what he has not confirmed. */
  isAsked: boolean;
  /** A ruling changed the task, or the task may be gone: it is read again. */
  onChanged: () => void;
}

/** The page that shows each tab's task and stage, and the block where it is drawn. */
const pages = shownPages<RulingResultsOptions>();
const blocks = shownPages<ShownRulings>();
const { useShown: usePage } = pages;
/** Names the block of a workspace for as long as it is drawn. */
export const { useShown: useShownBlock } = blocks;

/** Makes the page of a task the one that hears of its rulings. */
export function useRulingResults(options: RulingResultsOptions): void {
  const { scope, tabId } = options;
  const latest = useRef(options);
  latest.current = options;
  usePage(scope === null ? "" : rulingsOf({ ...scope, tabId }), latest);
}

type T = TFunction<"annotationWorkspace">;

/** The words of a result, in the language they are asked for in. */
function wordsOf(t: T, shared: TFunction<"common">, sent: SentRuling | null): RulingWords {
  return {
    unit: ({ sampleId: sample, annotator }) =>
      t("review.unit", { sample, annotator: personName(annotator, t) }),
    list: (units) => units.join(t("leader.rulings.separator")),
    done: (unit) => t("leader.rulings.done", { unit }),
    arbiterNow: (unit) => t("leader.rulings.arbiterNow", { unit }),
    noLonger: (unit) => t("leader.rulings.noLonger", { unit }),
    alreadyRuled: t("review.arbitration.alreadyRuled"),
    reviewChanged: t("review.arbitration.reviewChanged"),
    ownFirst: t("leader.rulings.ownFirst"),
    tooLarge: t("notice.tooLarge"),
    unsure: t("notice.unsure"),
    notKnown: t("notice.notKnown"),
    incomplete: t("review.arbitration.incomplete"),
    misfit: ({ item, code }) => {
      const type = sent?.body.items[item]?.outputType;
      const output = sent?.outputTypes.find(({ key }) => key === type);
      if (output === undefined || code === "ruling_required") return "";
      return misfitWords(code, output, shared);
    },
    of: (place, message) => t("review.notice.of", { place, message }),
  };
}

/** What was sent, as far as it is needed to tell what became of it; no answer is in it. */
interface SentRuling {
  body: ReviewArbitrationRequest;
  outputTypes: readonly OutputType[];
}

/** What the writes go by: the units of a tab, a task and a stage. */
interface RulingContext {
  client: QueryClient;
  scope: LeaderScope;
  /** The key of the three. */
  workspace: string;
  i18n: i18n;
}

/**
 * What is there now, also when neither the block nor the page is any more.
 *
 * @param sent What was sent; null when it is about none.
 * @param first Who would have heard it when it began.
 */
function portsAt(
  { client, scope, workspace, i18n }: RulingContext,
  sent: SentRuling | null,
  first: RulingPorts["notify"],
): RulingPorts {
  const page = pages.shownNow(workspace);
  // The language may be another one once the answer comes.
  const t = i18n.getFixedT(i18n.language, "annotationWorkspace");
  const shared = i18n.getFixedT(i18n.language, "common");
  return {
    words: wordsOf(t, shared, sent),
    notify: page?.notify ?? first,
    shown: blocks.shownNow(workspace),
    isAway: page?.isAsked !== false || document.visibilityState !== "visible",
    drop: (unitId) => dropFromList(client, scope, unitId),
    reread: () => {
      rereadBlocks(client, scope);
      page?.onChanged();
    },
    onLost: () => page?.onChanged(),
  };
}

/** Where the words of what begins now go. */
function deskOf(context: RulingContext, sent: SentRuling | null): RulingDesk {
  return {
    listener: () => pages.shownNow(context.workspace)?.notify ?? null,
    ports: (first) => portsAt(context, sent, first),
  };
}

/** Tells what keeps a ruling that was not sent, where he is. */
function tellBlocked(
  key: string,
  problems: readonly RulingProblem[],
  { words, notify }: RulingPorts,
  onBlocked: (item: number) => void,
): void {
  markProblems(key, problems);
  const [first] = problems;
  // What does not fit is written beside the items.
  if (first?.code === "ruling_required")
    notify?.({ variant: "warning", message: words.incomplete });
  if (first !== undefined) onBlocked(first.item);
}

/** Sends what he chose of a unit, unless something keeps it. */
function confirmRuling(
  context: RulingContext,
  unitId: string,
  { arbitration, answers, outputTypes, revision }: OpenRuling,
  onBlocked: (item: number) => void,
): void {
  const { client, scope, workspace } = context;
  const key = rulingKey(workspace, unitId);
  const drawn = getRuling(key);
  if (drawn === null || drawn.isChanged || drawn.revision !== revision) return;
  const { rulings } = drawn;
  const answer = answerRuled({ answers, arbitration, outputTypes, rulings });
  const problems = rulingProblems(arbitration, rulings, answer);
  if (problems.length > 0) {
    tellBlocked(key, problems, portsAt(context, null, null), onBlocked);
    return;
  }
  const ruling = beginRuling(key);
  if (ruling === null) return;
  const body: ReviewArbitrationRequest = {
    reviewRevision: revision,
    ...ruling.clock.read(),
    items: arbitration.items.map(({ outputType, itemKey }, index) => {
      const { choice, reason } = rulingOf(rulings, index);
      return { outputType, itemKey, choice, reason };
    }),
  };
  const platform = platformOf(client, scope, unitId);
  const { unanswered } = ruling;
  void deliverRuling(
    { workspace, unitId, body, unanswered, platform, onBlocked },
    deskOf(context, { body, outputTypes }),
  ).then((result) => {
    if (result.kind === "owed") rereadUnit(client, scope, unitId);
  });
}

/** Finds out about what he had of a unit that a reading of the list does not have. */
function lookForMissing(
  context: RulingContext,
  rows: readonly UnitRow[],
  { limit, offset }: ApiRange,
): void {
  const { client, scope, workspace } = context;
  const lists = new Map<string, Promise<readonly UnitRow[]>>();
  /** Whether the list has it on the page it was on; each page is read once. */
  const isElsewhere = async ({ unitId, place: { range } }: KeptRuling) => {
    if (limit === range.limit && offset === range.offset) return false;
    const at = `${String(range.limit)} ${String(range.offset)}`;
    const read =
      lists.get(at) ??
      listPage(client, scope, range).then(
        ({ data }) => data.items,
        () => [],
      );
    lists.set(at, read);
    return (await read).some((row) => row.unitId === unitId);
  };
  const platform = (unitId: string) => platformOf(client, scope, unitId);
  void findMissing(workspace, rows, isElsewhere, platform, deskOf(context, null));
}

/** What the block does with its units. */
export interface RulingWrites {
  /**
   * 「確認裁定」 was pressed.
   *
   * @param unitId The unit.
   * @param content What it is confirmed from.
   * @param onBlocked What to do with the first item that keeps the ruling.
   */
  confirm: (unitId: string, content: OpenRuling, onBlocked: (item: number) => void) => void;
  /** The list was read. */
  look: (rows: readonly UnitRow[], range: ApiRange) => void;
}

/** The writes of the units of a tab, a task and a stage. */
export function useRulingWrites({ taskId, runType }: LeaderScope, workspace: string): RulingWrites {
  const client = useQueryClient();
  const { i18n } = useTranslation();
  return useMemo(() => {
    const context = { client, scope: { taskId, runType }, workspace, i18n };
    return {
      confirm: (...ruling) => {
        confirmRuling(context, ...ruling);
      },
      look: (...reading) => {
        lookForMissing(context, ...reading);
      },
    };
  }, [client, i18n, workspace, taskId, runType]);
}
