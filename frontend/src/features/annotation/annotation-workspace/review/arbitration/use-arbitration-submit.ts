/**
 * 「送出仲裁」 (annotation-arbitration ui-design §仲裁版面, §寫入的結果): looks at
 * the choices before they go out, sends the snapshot on the screen, and does
 * what its result asks for. A ruling belongs to its unit, not to the page: he
 * may have gone on to another unit, or to another tab, before the answer comes,
 * and then the result changes its own unit only.
 */
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { TFunction } from "i18next";
import { useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { Misfit } from "@/lib/final-answer";

import type { WorkspaceScope } from "../../annotation-workspace-cache";
import type { WorkspacePage } from "../../submission/use-answer-writes";
import { useLeadTime } from "../../submission/use-lead-time";
import type { WorkspaceNotice } from "../../workspace-notice";
import { rereadWorkspace, settleUnit, showReviewed } from "../review-cache";
import { followStanding, named, type ReviewPorts } from "../review-ports";
import { canRule, type KeptReview } from "../review-snapshot";
import {
  beginReview,
  changeRulings,
  discardReview,
  endReview,
  getReview,
} from "../unsaved-reviews";
import { useReview } from "../use-review";
import { finalAnswerOf } from "./disputes";
import { sendArbitration, type ArbitrationResult, type RulingProblem } from "./send-arbitration";
import { misfitWords } from "./misfit-words";
import { misfitting, rulingOf, unsure } from "./unsaved-rulings";

/** What {@link useArbitrationSubmit} needs. */
export interface ArbitrationSubmitOptions {
  /** The task, the role and the stage. */
  scope: WorkspaceScope;
  /** The key of the unit he is at. */
  key: string;
  /** What is kept is of this opening. */
  isOpen: boolean;
  page: WorkspacePage;
  ports: ReviewPorts;
}

type T = TFunction<"annotationWorkspace">;

/** What keeps the ruling, by the item; what is not chosen is told before what does not fit. */
function problemsOf(review: KeptReview): RulingProblem[] {
  const items = review.unit.arbitration?.items ?? [];
  const open = items.flatMap((_, item): RulingProblem[] =>
    rulingOf(review.rulings, item).choice === null ? [{ item, code: "ruling_required" }] : [],
  );
  return open.length > 0 ? open : [...(finalAnswerOf(review)?.misfits ?? [])];
}

/** The sentence for the first item that does not fit. */
function misfitOf(
  { unit, outputTypes }: KeptReview,
  { item, code }: Misfit,
  t: TFunction<"common">,
): string {
  const type = unit.arbitration?.items[item]?.outputType;
  const output = outputTypes.find(({ key }) => key === type);
  return output === undefined ? "" : misfitWords(code, output, t);
}

/** What is told of a result; null for one the page shows by itself. */
function noticeOf(result: ArbitrationResult, t: T): WorkspaceNotice | null {
  switch (result.kind) {
    case "stands":
      return { variant: "success", message: t("review.arbitration.submitted") };
    case "alreadyRuled":
    case "reviewChanged":
      return { variant: "error", message: t(`review.arbitration.${result.kind}`) };
    case "tooLarge":
      return { variant: "error", message: t("notice.tooLarge") };
    case "unsure":
      return { variant: "error", message: t("notice.unsure"), traceId: result.traceId };
    default:
      return null;
  }
}

/** Whether what he had of the unit is out of date: something else stands now. */
function isOver(result: ArbitrationResult): boolean {
  if (result.kind === "reviewChanged") return result.reading !== null;
  return result.kind === "stands" || result.kind === "alreadyRuled";
}

/** Does what a result asks of the workspace; what is told was told already. */
function follow(result: ArbitrationResult, of: string, unitId: string, ports: ReviewPorts): void {
  if (result.kind === "stands") followStanding(result, unitId, ports);
  else if (isOver(result)) ports.stay(unitId);
  else if (result.kind === "taken") ports.taken(of);
  else if (result.kind === "gone") ports.gone();
  else if (result.kind === "owed") ports.owed();
  else if (result.kind === "denied") ports.denied();
}

/** The same for a unit he has left: it never takes him away from where he is. */
function followElsewhere(result: ArbitrationResult, of: string, ports: ReviewPorts): void {
  if (result.kind === "denied") ports.denied();
  else if (result.kind === "taken" || result.kind === "gone") ports.taken(of);
}

/**
 * Takes a result into what is kept and what was read of the unit, before
 * anything is told: the page that sent it may be gone, and another one may show
 * the unit by now.
 */
async function settle(
  client: QueryClient,
  scope: WorkspaceScope,
  key: string,
  unitId: string,
  result: ArbitrationResult,
): Promise<void> {
  if (result.kind === "stands") {
    // Who rules has not reviewed the unit, so his progress stays where it is.
    await showReviewed(client, scope, { unitId, state: result.state, isFirst: false });
  }
  if (isOver(result)) {
    await settleUnit(client, scope, unitId, "reading" in result ? result.reading : null);
    // It is let go of last: until now it was on its way, so nothing of it could be changed.
    discardReview(key);
  }
  endReview(key);
  if (result.kind === "unsure") changeRulings(key, unsure);
}

/**
 * Sends the ruling on the unit on the page.
 *
 * @returns Called when 「送出仲裁」 is pressed; it is given what to do with the
 *   first item that keeps the ruling from going out.
 */
export function useArbitrationSubmit(
  options: ArbitrationSubmitOptions,
): (onBlocked: (item: number) => void) => void {
  const { scope, key, isOpen } = options;
  const client = useQueryClient();
  const { t } = useTranslation("annotationWorkspace");
  const { t: shared } = useTranslation("common");
  const common = useRef(shared);
  common.current = shared;
  const review = useReview(key);
  useLeadTime(isOpen && review !== null && canRule(review) ? review.clock : null);

  const latest = useRef({ ...options, t });
  latest.current = { ...options, t };
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  return useCallback(
    (onBlocked) => {
      /** Tells what keeps the ruling; of a unit he has left, with its name and nothing more. */
      const tellBlocked = (problems: readonly RulingProblem[], of: KeptReview, isHere: boolean) => {
        const { page, t: words } = latest.current;
        const open = problems.find(({ code }) => code === "ruling_required");
        const misfits = problems.flatMap(({ item, code }) =>
          code === "ruling_required" ? [] : [{ item, code }],
        );
        changeRulings(key, (rulings) => misfitting(rulings, misfits));
        if (open !== undefined) {
          const message = words("review.arbitration.incomplete");
          const notice: WorkspaceNotice = { variant: "warning", message };
          page.notify(isHere ? notice : named(notice, of, words));
        }
        const first = open ?? misfits[0];
        if (isHere && first !== undefined) onBlocked(first.item);
        // On the page the sentence stands under the item itself.
        else if (!isHere && open === undefined && misfits[0] !== undefined) {
          const message = misfitOf(of, misfits[0], common.current);
          page.notify(named({ variant: "warning", message }, of, words));
        }
      };
      const drawn = getReview(key);
      if (drawn === null || !canRule(drawn)) return;
      const problems = problemsOf(drawn);
      if (problems.length > 0) {
        tellBlocked(problems, drawn, true);
        return;
      }
      const sent = beginReview(key);
      if (sent === null) return;
      const { unitId } = sent.unit;
      void sendArbitration(client, scope, sent).then(async (result) => {
        await settle(client, scope, key, unitId, result);
        const { page, ports, t: words, scope: now } = latest.current;
        // The page may be gone, or show another task by now.
        const isOfPage =
          mounted.current && now.taskId === scope.taskId && now.runType === scope.runType;
        const isHere = isOfPage && latest.current.key === key;
        if (result.kind === "invalid") {
          tellBlocked(result.problems, sent, isHere);
          return;
        }
        const notice = noticeOf(result, words);
        if (notice !== null) page.notify(isHere ? notice : named(notice, sent, words));
        if (isHere) follow(result, key, unitId, ports);
        else if (isOfPage) followElsewhere(result, key, ports);
        // Another page may be there instead: its own reads tell it what a refusal is about.
        const isRefused = !isOfPage && ["owed", "denied", "taken", "gone"].includes(result.kind);
        if (isRefused) rereadWorkspace(client, scope, unitId);
        else if (isOver(result) || result.kind === "owed") rereadWorkspace(client, scope);
      });
    },
    [client, scope, key],
  );
}
