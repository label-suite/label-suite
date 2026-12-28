/**
 * What the reviewer's workspace does by itself when a read says something
 * (annotation-review-unit api-contract §錯誤, §一個單位在畫面上是一份快照). Each
 * effect stands for one thing that can happen: the frame leads to another unit,
 * a unit is opened or read again, a read is refused, the left column does not
 * agree. Every kind of reading again is allowed once until it went well, so
 * nothing is read in a circle.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { ReviewWorkspaceUnitContentData } from "@/api/generated/label-suite.schemas";

import {
  dropWorkspace,
  frameKey,
  unitKey,
  type WorkspaceScope,
} from "../annotation-workspace-cache";
import { answerItem } from "../answering/answer-blocks";
import { countText } from "../numbers";
import type { QueueEdge } from "../workspace-model";
import type { NotifyWorkspace } from "../workspace-notice";
import { pageOf } from "../workspace-rules";
import { isFinal, wasRefused } from "../workspace-screen";
import type { DraftOutcomes } from "./review-model";
import type {
  ReviewFrameAnswer,
  ReviewFrameRead,
  UnitPageRead,
  UnitRead,
  WantedUnit,
} from "./review-reads";
import {
  addressOf,
  agreesWithFrame,
  isSameUnit,
  type UnitPlace,
  type UnitStanding,
} from "./review-rules";
import { loadedUnitPages } from "./review-screen";
import type { OpeningNotes } from "./review-snapshot";
import {
  discardReview,
  discardTabReviews,
  getReview,
  isOpenReview,
  leaveReview,
  openReview,
  placeReview,
  refreshReview,
} from "./unsaved-reviews";
import type { ChangeReviewStage, ReviewClosure, ReviewStage } from "./use-review-stage";

/** The three reads. */
export interface ReviewReads {
  frame: ReviewFrameRead;
  unit: UnitRead;
  pages: readonly UnitPageRead[];
}

/** What happened, and what to do it with. */
export interface ReviewEvents {
  /** The task, the role and the stage. */
  scope: WorkspaceScope;
  /** The interface language. */
  language: string;
  /** The workspace tab; what he holds is kept for it. */
  tabId: string;
  /** Shows a notice. */
  notify: NotifyWorkspace;
  /** What is remembered. */
  stage: ReviewStage;
  change: ChangeReviewStage;
  reads: ReviewReads;
  /** Why nothing may be shown any more. */
  closed: ReviewClosure | null;
  /** What the address names. */
  wanted: WantedUnit;
  /** Where he is; null while it is not known. */
  place: UnitPlace | null;
  /** The key of what is kept of the unit he is at. */
  key: string;
  /** What the task's settings hold, as one string. */
  settings: string;
  /** What is kept is of this opening and of these settings. */
  isOpen: boolean;
  /** Where the unit stands in the left column. */
  standing: UnitStanding;
  /** Reads the page at an end of the left column. */
  reach: (edge: QueueEdge) => void;
  /** Puts another unit in the address. */
  go: (place: UnitPlace) => void;
}

/** Nothing of the task may be shown any more: everything of it goes, also what he had not saved. */
function useClosing({ scope, stage, change, tabId, closed }: ReviewEvents) {
  const client = useQueryClient();
  const close = useCallback(
    (why: ReviewClosure) => {
      change(() => ({ closed: why }));
      dropWorkspace(client, scope);
      discardTabReviews(tabId);
    },
    [change, client, scope, tabId],
  );
  const isNew = closed !== null && stage.closed === null;
  useEffect(() => {
    if (isNew) close(closed);
  }, [isNew, closed, close]);
  return close;
}

/** The frame leads to another unit than the address names, or has to be asked about this address. */
function useFrameEvents(events: ReviewEvents): void {
  const { reads, wanted, place, stage, change, closed, go } = events;
  const { frame } = reads;
  const answer = closed === null && isFinal(frame) ? frame.data : undefined;
  const isAsked = answer !== undefined && isSameUnit(answer.asked, wanted);
  const leadsOn =
    isAsked && place?.annotator != null && !isSameUnit(addressOf(place), wanted) ? place : null;
  const latest = useRef({ go, frame });
  latest.current = { go, frame };
  const target = leadsOn === null ? null : JSON.stringify(addressOf(leadsOn));
  const to = useRef(leadsOn);
  to.current = leadsOn;
  useEffect(() => {
    if (target !== null && to.current !== null) latest.current.go(to.current);
  }, [target]);

  const isUnknown = answer !== undefined && !isAsked && place === null;
  useEffect(() => {
    if (!isUnknown) {
      stage.may.frame = true;
      return;
    }
    if (!stage.may.frame) return;
    stage.may.frame = false;
    void latest.current.frame.refetch();
  }, [isUnknown, stage.may, wanted]);

  // The page of the left column his place is on; every answer may have moved it.
  const serial = answer?.serial ?? null;
  const page = place === null ? null : pageOf(place.position ?? 1);
  const pageNow = useRef(page);
  pageNow.current = page;
  const isPlaced = page !== null;
  useEffect(() => {
    const shown = pageNow.current;
    if (serial === null || !isPlaced || shown === null) return;
    change(({ range }) =>
      range !== null && range.first <= shown && shown <= range.last
        ? {}
        : { range: { first: shown, last: shown } },
    );
  }, [serial, isPlaced, change]);
}

/** Tells once what of the saved decisions did not come back. */
function useOpeningNotice(notify: NotifyWorkspace) {
  const { t } = useTranslation("annotationWorkspace");
  return ({ outdated, isLost }: OpeningNotes) => {
    const changed = t("review.notice.outdated", { n: countText(outdated) });
    if (isLost) {
      const message = t("review.notice.lost");
      notify({
        variant: "warning",
        message,
        ...(outdated > 0 ? { description: changed } : {}),
      });
    } else if (outdated > 0) notify({ variant: "info", message: changed });
  };
}

/** Opens the unit once it was read for this opening; a later reading only says its branch. */
function useUnitEvents(events: ReviewEvents) {
  const { reads, place, key, settings, closed } = events;
  const client = useQueryClient();
  const { taskId, role, runType } = events.scope;
  const { unit, frame } = reads;
  const tell = useOpeningNotice(events.notify);
  const open = (data: ReviewWorkspaceUnitContentData) => {
    const { data: answer } = frame;
    if (answer === undefined || place === null) return;
    const { outputTypes, itemNames } = answer.frame;
    const { sampleId, annotator, position } = place;
    const item = answerItem(data.fields, itemNames);
    const title = { sampleId, annotator };
    tell(openReview(key, { unit: data, settings, outputTypes, item, title, position }));
  };
  const latest = useRef({ open, unit });
  latest.current = { open, unit };
  const hasOutputs = (frame.data?.frame.outputTypes.length ?? 0) > 0;
  const data = closed === null && isFinal(unit) && hasOutputs ? unit.data : undefined;
  useEffect(() => {
    if (data === undefined) return;
    if (!isOpenReview(key)) latest.current.open(data);
    else if (getReview(key)?.settings === settings) refreshReview(key, data);
    else {
      // The task has other settings now, so the controls of the former ones do not fit.
      leaveReview(key);
      latest.current.open(data);
    }
  }, [data, key, settings]);

  const unitId = place?.unitId ?? null;
  const left = useRef<{ key: string; unitId: string } | null>(null);
  useEffect(() => {
    const before = left.current;
    if (before !== null && before.key !== key) {
      leaveReview(before.key);
      client.removeQueries({ queryKey: unitKey({ taskId, role, runType }, before.unitId) });
    }
    left.current = unitId === null ? null : { key, unitId };
  }, [key, unitId, client, taskId, role, runType]);

  const position = place?.position ?? null;
  const { isOpen } = events;
  useEffect(() => {
    if (isOpen) placeReview(key, position);
  }, [isOpen, key, position]);
  return latest;
}

/** A `404` of the unit: the frame is read again, once, and says whether there is another or it is there after all. */
function useRefusedUnit(events: ReviewEvents): void {
  const { reads, stage, change, closed, place, scope, language } = events;
  const client = useQueryClient();
  const { unit, frame } = reads;
  const { key } = events;
  const latest = useRef({ unit, frame, unitId: place?.unitId ?? null, key });
  latest.current = { unit, frame, unitId: place?.unitId ?? null, key };
  const error = closed === null && wasRefused(unit) ? unit.error : null;
  const isRead = isFinal(unit);
  useEffect(() => {
    if (isRead) stage.may.unit = true;
  }, [isRead, stage.may]);
  useEffect(() => {
    if (error === null) return;
    const { unitId, key: refused } = latest.current;
    if (!stage.may.unit) {
      change(() => ({ failedUnit: unitId }));
      return;
    }
    stage.may.unit = false;
    void latest.current.frame.refetch().then(() => {
      const answer = client.getQueryData<ReviewFrameAnswer>(frameKey(scope, language));
      if (answer?.frame.current?.unitId === unitId) return latest.current.unit.refetch();
      // It is not in the run any more, so neither is what he held of it.
      discardReview(refused);
    });
  }, [error, stage.may, change, client, scope, language]);
}

/** The left column: compared with the frame when both are final, and read again, once, when they do not agree. */
function useQueueEvents(events: ReviewEvents): void {
  const { reads, stage, change, closed, standing, reach } = events;
  const { frame, pages } = reads;
  const isSettled =
    closed === null &&
    isFinal(frame) &&
    pages.length > 0 &&
    pages.every((page) => isFinal(page) || wasRefused(page));
  const isAgreed =
    isSettled &&
    frame.data !== undefined &&
    !pages.some((page) => page.isError) &&
    agreesWithFrame(frame.data.frame, loadedUnitPages(pages));
  const version = isSettled
    ? [frame.data?.serial, ...pages.map((page) => (page.isError ? "-" : page.dataUpdatedAt))].join()
    : null;
  const latest = useRef(reads);
  latest.current = reads;
  useEffect(() => {
    if (version === null) return;
    if (isAgreed) {
      stage.may.queue = true;
      return;
    }
    if (!stage.may.queue) {
      change(() => ({ failedQueue: true }));
      return;
    }
    stage.may.queue = false;
    void latest.current.frame
      .refetch()
      .then(() => Promise.all(latest.current.pages.map((page) => page.refetch())));
  }, [version, isAgreed, stage.may, change]);

  const { before, after } = standing.near;
  useEffect(() => {
    if (before) reach("before");
    if (after) reach("after");
  }, [before, after, reach]);
}

/**
 * Runs every event of the workspace.
 *
 * @returns What a refused save does with it; the same object while nothing changes.
 */
export function useReviewEvents(events: ReviewEvents): DraftOutcomes {
  const close = useClosing(events);
  useFrameEvents(events);
  const opening = useUnitEvents(events);
  useRefusedUnit(events);
  useQueueEvents(events);

  const client = useQueryClient();
  const latest = useRef(events);
  latest.current = events;
  return useMemo<DraftOutcomes>(
    () => ({
      owed: () => {
        close("owed");
      },
      denied: () => {
        close("denied");
      },
      gone: () => void latest.current.reads.unit.refetch(),
      taken: (key) => {
        const { reads, key: here } = latest.current;
        // The left column may not have it any more either.
        void reads.frame.refetch();
        for (const page of reads.pages) void page.refetch();
        if (key !== here) {
          discardReview(key);
          return;
        }
        void reads.unit.refetch().then(() => {
          const { scope, place } = latest.current;
          const queryKey = unitKey(scope, place?.unitId ?? "");
          const now = client.getQueryState<ReviewWorkspaceUnitContentData>(queryKey);
          const isHere = latest.current.key === key && now?.status === "success";
          const data = isHere ? now.data : undefined;
          // Another branch takes everything of it away, here or as soon as it was read.
          if (data !== undefined && refreshReview(key, data)) return;
          if (data !== undefined && getReview(key)?.unit.branch !== "reviewable") return;
          // It is his again already; what he held of it before that is gone all the same.
          discardReview(key);
          if (data !== undefined) opening.current.open(data);
        });
      },
    }),
    [close, opening, client],
  );
}
