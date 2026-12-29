/**
 * 「快速審核」 (reviewer-list-summary design D9; ui-design §快速審核): what a
 * reviewer goes on with is worked out when he presses, never before, for somebody
 * else may have reviewed it meanwhile. The answer is used once and not kept.
 */
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";

import { traceIdOf } from "@/api/api-error";
import { getGetAnnotationTaskQueryKey, getNextReviewUnit } from "@/api/generated/label-suite";
import type { ReviewQuickEntryData } from "@/api/generated/label-suite.schemas";
import { listHref, reviewEntryHref, type TaskAddress } from "@/lib/annotation-address";
import { useRequestListFocus } from "@/lib/list-focus";

import type { NotifyClosable } from "../../annotation-workspace/workspace-notice";
import { guardedRead } from "../../guarded-read";
import { failureOf } from "../../read-failure";
import { LIST_FOCUS_KEY } from "../list-focus-key";
import { QUICK_REVIEW_TARGET } from "../pagination-focus";

/** The only role this read is for. */
const ROLE = "reviewer";

/** What {@link useQuickReview} works with. */
export interface QuickReviewOptions {
  /** What the address says now; the unit is opened with its view. */
  address: TaskAddress;
  /** Shows a notice. */
  notify: NotifyClosable;
  /** The button, which keeps the focus when he stays on the list. */
  button: RefObject<HTMLButtonElement | null>;
}

/** 「快速審核」, as its button draws it. */
export interface QuickReview {
  /** A press is being answered. */
  isBusy: boolean;
  /** Finds the next unit and goes there, or says why there is none. */
  press: () => void;
}

/** Reads the task again, and tells whether it may still be read. */
async function isStillReadable(client: QueryClient, address: TaskAddress): Promise<boolean> {
  const { taskId, runType } = address;
  const queryKey = getGetAnnotationTaskQueryKey(taskId, ROLE, { runType });
  await client.invalidateQueries({ queryKey });
  const reads = client.getQueryCache().findAll({ queryKey, type: "active" });
  return reads.every(({ state }) => state.status !== "error");
}

/**
 * Answers a press of 「快速審核」. An answer that comes after he went to another
 * task, stage or page, or after the sign-in ended, changes nothing.
 */
export function useQuickReview(options: QuickReviewOptions): QuickReview {
  const { taskId, runType } = options.address;
  const client = useQueryClient();
  const navigate = useNavigate();
  const { t } = useTranslation("common");
  const request = useRequestListFocus(LIST_FOCUS_KEY);
  // What is true when the answer comes, not when it was asked for.
  const latest = useRef({ ...options, t });
  latest.current = { ...options, t };

  /** Closes the notice of the press that failed last. */
  const closeNotice = useRef<() => void>(undefined);
  /** The unit to open, once the list he leaves no longer says that there is none. */
  const [opening, setOpening] = useState<string | null>(null);
  const hasNotice = options.address.notice !== null;
  useEffect(() => {
    if (opening === null || hasNotice) return;
    setOpening(null);
    void navigate(opening);
  }, [opening, hasNotice, navigate]);

  const running = useRef<AbortController | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  useEffect(
    () => () => {
      running.current?.abort();
      running.current = null;
      setIsBusy(false);
      setOpening(null);
    },
    [taskId, runType],
  );

  const follow = (entry: ReviewQuickEntryData) => {
    const { address, button } = latest.current;
    const to = reviewEntryHref(address, entry);
    closeNotice.current?.();
    if (entry.actionable.next !== null) {
      // What the list said last is not true any more, and he may come back to it.
      if (address.notice !== null) void navigate(listHref(address), { replace: true });
      setOpening(to);
      return;
    }
    const { activeElement: active } = document;
    if (active === null || active === document.body || active === button.current) {
      // Once the page shows the address this leads to, the focus comes back to this button.
      request(QUICK_REVIEW_TARGET, { to });
    }
    void navigate(to, { replace: true });
  };

  const fail = async (error: unknown, signal: AbortSignal) => {
    const failure = failureOf(error);
    if (failure === "pending") return;
    // A refusal is the page's to say; what the page cannot confirm is a failure like any other.
    const isRefusal = failure !== "failed";
    if (isRefusal && !(await isStillReadable(client, latest.current.address))) return;
    if (signal.aborted) return;
    const message = latest.current.t("reviewSummary.nextUnitFailed");
    closeNotice.current = latest.current.notify({
      variant: "error",
      message,
      traceId: traceIdOf(error),
    });
  };

  const answer = async (press: AbortController) => {
    const { signal } = press;
    try {
      const { data } = await guardedRead(client, signal, (guarded) =>
        getNextReviewUnit(taskId, ROLE, { runType }, undefined, guarded),
      );
      if (!signal.aborted) follow(data);
    } catch (error: unknown) {
      if (!signal.aborted) await fail(error, signal);
    }
    if (running.current !== press) return;
    running.current = null;
    setIsBusy(false);
  };

  return {
    isBusy: isBusy || opening !== null,
    press: () => {
      // A second press before the first is answered is the same press.
      if (running.current !== null || opening !== null) return;
      const press = new AbortController();
      running.current = press;
      setIsBusy(true);
      void answer(press);
    },
  };
}
