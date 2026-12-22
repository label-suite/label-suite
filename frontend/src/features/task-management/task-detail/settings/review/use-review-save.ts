/**
 * The review settings' reads and 「儲存」 (task-members-settings design D6, D14;
 * ui-design §資料來源「審核員名冊（編輯用）」「儲存審核設定」, §三個區塊的儲存狀態,
 * U9). The roster is read when 「編輯」 is pressed. The screen checks the
 * roster first; a save answers into the settings like every section and also
 * invalidates the member overview and the roster, so review assignment
 * follows (S187). `TASK_SETTINGS_CONFLICT` keeps the edit with U9's sentence
 * instead of the general stale line, reading the roster and the settings
 * again and keeping only the reviewers still eligible.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  getGetTaskMemberOverviewQueryKey,
  getGetTaskOverviewQueryKey,
  getGetTaskReviewRosterQueryKey,
  getGetTaskReviewRosterQueryOptions,
  getGetTaskSettingsDetailQueryKey,
  useGetTaskReviewRoster,
  useUpdateTaskReviewRoster,
} from "@/api/generated/label-suite";
import type { TaskReviewRosterData } from "@/api/generated/label-suite.schemas";

import { useSettingsContext } from "../settings-context";
import { discardSettingsEdit, updateSettingsEdit, type SettingsEdit } from "../settings-edit-store";
import { useSectionSave } from "../use-section-save";
import { classifySaveError, useSettingsWriter } from "../use-task-settings";
import {
  REVIEW_FIELD_IDS,
  eligibleOrder,
  reviewErrorFromServer,
  reviewPayload,
  reviewValuesOf,
} from "./review-form";
import { checkRoster, keepEligible, type ReviewValues } from "./roster-rules";

/** The review edit as the store holds it. */
type ReviewEdit = Extract<SettingsEdit, { section: "review" }>;

/** The roster read while editing. */
export interface ReviewRosterRead {
  /** The roster, once read; null before or after a failure. */
  roster: TaskReviewRosterData | null;
  /** True once a read made since the edit began has answered. */
  fresh: boolean;
  /** True when the read failed without losing permission. */
  failed: boolean;
  /** True when the read found the permission gone. */
  accessLoss: boolean;
  /** Reads again. */
  retry: () => void;
}

/** Reads the review roster of `taskId` while `editing`. */
export function useReviewRoster(taskId: string, editing: boolean): ReviewRosterRead {
  const query = useGetTaskReviewRoster(encodeURIComponent(taskId), {
    query: { enabled: editing },
  });
  const lost = query.error !== null && classifySaveError(query.error).kind === "accessLoss";
  return {
    roster: query.data?.data ?? null,
    fresh: query.isFetchedAfterMount && !query.isFetching && query.data !== undefined,
    failed: query.error !== null && !lost,
    accessLoss: lost,
    retry: () => {
      void query.refetch();
    },
  };
}

/** Changes the review edit under `key`; another section's edit is left alone. */
function updateReview(key: string, change: (edit: ReviewEdit) => SettingsEdit): void {
  updateSettingsEdit(key, (edit) => (edit.section === "review" ? change(edit) : edit));
}

/** Puts focus on the first reviewer box, or the list when it has none. */
function focusReviewers(): void {
  const list = document.getElementById(REVIEW_FIELD_IDS.reviewers);
  const target = list?.querySelector("input") ?? list;
  target?.focus();
}

/** The edit a save starts from. */
export interface ReviewSaveSource {
  /** The roster read's `revision`. */
  revision: string;
  /** The roster as edited; null until it was read. */
  draft: ReviewValues | null;
}

/** The save's state and action. */
export interface ReviewSave {
  /** True while the save is out. */
  saving: boolean;
  /** 「儲存」. */
  save: (source: ReviewSaveSource) => void;
}

/** The review settings' save. */
export function useReviewSave(): ReviewSave {
  const { task, editKey, onAccessLoss } = useSettingsContext();
  const queryClient = useQueryClient();
  const write = useSettingsWriter(task.id);
  const apply = useSectionSave("review");
  const { mutateAsync } = useUpdateTaskReviewRoster();
  const [saving, setSaving] = useState(false);
  const pathId = encodeURIComponent(task.id);

  const refreshAfterConflict = async () => {
    try {
      const answer = await queryClient.query({
        ...getGetTaskReviewRosterQueryOptions(pathId),
        staleTime: 0,
      });
      void queryClient.invalidateQueries({
        queryKey: getGetTaskSettingsDetailQueryKey(pathId),
        exact: true,
      });
      // Someone changed the reviewers, whom the overview's conditions count.
      void queryClient.invalidateQueries({
        queryKey: getGetTaskOverviewQueryKey(pathId),
        exact: true,
      });
      const roster = answer.data;
      updateReview(editKey, (edit) => ({
        ...edit,
        revision: roster.revision,
        base: reviewValuesOf(roster),
        draft: keepEligible(edit.draft ?? reviewValuesOf(roster), eligibleOrder(roster)),
        listError: "rosterChanged",
        dropped: null,
      }));
    } catch (error) {
      if (classifySaveError(error).kind === "accessLoss") {
        discardSettingsEdit(editKey);
        onAccessLoss();
        return;
      }
      updateReview(editKey, (edit) => ({ ...edit, outcome: "failed" }));
    }
  };

  const send = async (revision: string, draft: ReviewValues) => {
    setSaving(true);
    const result = await write((taskId) =>
      mutateAsync({ taskId, data: reviewPayload(draft, revision) }),
    );
    if (!result.ok && result.failure.kind === "conflict") {
      await refreshAfterConflict();
      setSaving(false);
      return;
    }
    setSaving(false);
    if (result.ok) {
      void queryClient.invalidateQueries({ queryKey: getGetTaskMemberOverviewQueryKey(pathId) });
      void queryClient.invalidateQueries({ queryKey: getGetTaskReviewRosterQueryKey(pathId) });
    }
    const left = apply(result);
    if (left.kind !== "invalid") return;
    const listError = reviewErrorFromServer(left.errors);
    updateReview(editKey, (edit) =>
      listError === null ? { ...edit, outcome: "failed" } : { ...edit, listError },
    );
    if (listError !== null) focusReviewers();
  };

  const save = ({ revision, draft }: ReviewSaveSource) => {
    if (draft === null) return;
    const listError = checkRoster(draft);
    if (listError !== null) {
      updateReview(editKey, (edit) => ({ ...edit, listError }));
      focusReviewers();
      return;
    }
    updateReview(editKey, (edit) => ({ ...edit, listError: null, outcome: null }));
    void send(revision, draft);
  };

  return { saving, save };
}
