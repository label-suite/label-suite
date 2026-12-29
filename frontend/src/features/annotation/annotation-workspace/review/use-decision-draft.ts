/**
 * Saves a reviewer's decisions while his page is there, and does what a refused
 * save asks for (annotation-review-unit api-contract §updateReviewDraft, §錯誤).
 * The correction is never sent, and the marks and the revision are always those
 * of the snapshot on the screen.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";

import { isApiError } from "@/api/api-error";
import { updateReviewDraft } from "@/api/generated/label-suite";

import { NEVER_GIVEN_UP, guardedRead } from "../../guarded-read";
import { failureOf } from "../../read-failure";
import type { WorkspaceScope } from "../annotation-workspace-cache";
import { DraftSaver, endDraftRequest, type SendDraft } from "./draft-saver";
import type { DraftOutcomes } from "./review-model";
import { OWN_ITEM_PENDING } from "./review-screen";
import type { SentDraft } from "./review-snapshot";
import {
  draftConflicts,
  draftDropped,
  draftFailed,
  draftRefused,
  draftSaved,
  getReview,
  isSendingReview,
} from "./unsaved-reviews";

/** What a save that was not taken says. */
type Refusal = "owed" | "denied" | "gone" | "taken" | "conflict" | "refused" | "failed" | "ended";

const REFUSALS: Readonly<Record<string, Refusal>> = {
  [OWN_ITEM_PENDING]: "owed",
  REVIEW_UNIT_NOT_REVIEWABLE: "taken",
  REVIEW_DRAFT_CONFLICT: "conflict",
  // The next request has another token.
  CSRF_FAILED: "failed",
};

/** Tells what a failed save says; one without a certain answer is `failed`. */
function refusalOf(error: unknown): Refusal {
  const failure = failureOf(error);
  if (failure === "pending") return "ended";
  if (failure === "denied") return "denied";
  if (failure === "notFound") return "gone";
  if (!isApiError(error) || error.kind !== "http") return "failed";
  const known = REFUSALS[error.code ?? ""];
  if (known !== undefined) return known;
  // A `401` that comes this far is of a session that is good after all.
  const isCertain = error.status !== null && error.status !== 401 && error.status < 500;
  return isCertain ? "refused" : "failed";
}

/** What {@link useDecisionDraft} needs. */
export interface DecisionDraftOptions {
  /** The task, the role and the stage. */
  scope: WorkspaceScope;
  /** The workspace tab. */
  tabId: string;
  /** The key of the unit he is at. */
  key: string;
  /** What a refused save does with the workspace. */
  outcomes: DraftOutcomes;
}

/** Puts what became of a save that was not taken into the store. */
function settle(key: string, sent: SentDraft, refusal: Refusal): void {
  switch (refusal) {
    case "failed":
      draftFailed(key, sent);
      break;
    case "refused":
      draftRefused(key, sent);
      break;
    case "conflict":
      draftConflicts(key, sent);
      break;
    default:
      draftDropped(key, sent);
  }
}

/**
 * Saves by itself while the page is there.
 *
 * @returns `flush` saves a reason that is being written at once.
 */
export function useDecisionDraft({ scope, tabId, key, outcomes }: DecisionDraftOptions): {
  flush: () => void;
} {
  const client = useQueryClient();
  const { taskId, runType } = scope;
  const saver = useRef<DraftSaver | null>(null);
  /** Null once the page is gone: then the next one finds out by its own reads. */
  const page = useRef<{ key: string; outcomes: DraftOutcomes } | null>(null);
  useEffect(() => {
    page.current = { key, outcomes };
    return () => {
      page.current = null;
    };
  }, [key, outcomes]);

  const send = useCallback<SendDraft>(
    async (of, unitId, sent) => {
      let refusal: Refusal | null = null;
      let revision = "";
      try {
        const body = { revision: sent.revision, decisions: [...sent.decisions] };
        const { data } = await guardedRead(client, NEVER_GIVEN_UP, (signal) =>
          updateReviewDraft(taskId, "reviewer", unitId, body, { runType }, undefined, signal),
        );
        revision = data.revision;
      } catch (error: unknown) {
        refusal = refusalOf(error);
      }
      endDraftRequest(of);
      if (refusal === null) {
        draftSaved(of, sent, revision);
        return;
      }
      // Once the review went out, its own answer says what becomes of the unit.
      const isMoot = isSendingReview(of) || getReview(of)?.sent !== sent;
      settle(of, sent, refusal);
      const now = page.current;
      if (now === null || (isMoot && (refusal === "taken" || refusal === "gone"))) return;
      if (refusal === "owed") now.outcomes.owed();
      else if (refusal === "denied") now.outcomes.denied();
      else if (refusal === "taken") now.outcomes.taken(of);
      // Of a unit he has left there is nothing to show, so it is only let go of.
      else if (refusal === "gone") {
        if (now.key === of) now.outcomes.gone();
        else now.outcomes.taken(of);
      }
    },
    [client, taskId, runType],
  );

  useEffect(() => {
    const own = new DraftSaver({ tabId, taskId, runType }, send);
    saver.current = own;
    return () => {
      own.stop();
      saver.current = null;
    };
  }, [tabId, taskId, runType, send]);

  // He went on to another unit: the reason he wrote last is saved now.
  useEffect(
    () => () => {
      saver.current?.flush();
    },
    [key],
  );
  return useMemo(
    () => ({
      flush: () => {
        saver.current?.flush();
      },
    }),
    [],
  );
}
