import { useTranslation } from "react-i18next";

import type { TaskReviewRosterEligibleData } from "@/api/generated/label-suite.schemas";
import { FieldError } from "@/components/field-error";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";

import { REVIEW_FIELD_IDS, reviewerLabel } from "./review-form";
import { RosterChecklist } from "./roster-checklist";
import {
  arbiterChoices,
  toggleArbiter,
  toggleReviewer,
  type ReviewListError,
  type ReviewValues,
} from "./roster-rules";

/** What the editor reports on each change. */
export interface ReviewEditorChange {
  /** The roster as edited. */
  draft: ReviewValues;
  /** The reviewer whose arbiter tick went with their reviewer tick; null for none. */
  dropped: string | null;
}

/** Props of {@link ReviewSettingsEditor}. */
export interface ReviewSettingsEditorProps {
  /** Every active reviewer of the task, in the roster read's order. */
  eligible: readonly TaskReviewRosterEligibleData[];
  /** The roster as edited. */
  draft: ReviewValues;
  /** The message under the reviewer list. */
  listError: ReviewListError | null;
  /** The reviewer just unticked as an arbiter with their reviewer tick. */
  dropped: string | null;
  /** While the save is out. */
  saving: boolean;
  /** Switches to member management, through the leave guard; absent when not offered. */
  onOpenMembers?: () => void;
  /** Called on every tick; a change drops the list's message. */
  onChange: (change: ReviewEditorChange) => void;
}

const NOTE = "text-(length:--text-meta) text-muted-foreground";

/**
 * The review settings' editor (ui-design §元件樹 ReviewSettingsEditor; spec
 * task-settings 「審核設定的編輯」「審核設定的編輯在畫面上擋下並說明空狀態與失效
 * 的人選」): the reviewer ticks, their message, a divider, the arbiter ticks
 * drawn only from the reviewers ticked, the line announcing an arbiter tick
 * dropped with its reviewer, and the standing arbiter note. Without an active
 * reviewer the list is the empty sentence and 「前往成員管理」. No number field,
 * single choice or switch.
 */
export function ReviewSettingsEditor({
  eligible,
  draft,
  listError,
  dropped,
  saving,
  onOpenMembers,
  onChange,
}: ReviewSettingsEditorProps) {
  const { t } = useTranslation("taskDetail");
  const order = eligible.map((entry) => entry.membershipId);
  const label = (entry: TaskReviewRosterEligibleData) =>
    reviewerLabel(entry, (code) => t("members.list.deletedUser", { code }));
  const choices = (entries: readonly TaskReviewRosterEligibleData[]) =>
    entries.map((entry) => ({ id: entry.membershipId, label: label(entry) }));
  const droppedEntry = eligible.find((entry) => entry.membershipId === dropped);

  return (
    <div className="flex flex-col gap-(--space-md)">
      <RosterChecklist
        id={REVIEW_FIELD_IDS.reviewers}
        legend={t("settings.review.rows.reviewers")}
        choices={choices(eligible)}
        checked={draft.reviewers}
        describedBy={listError === null ? undefined : REVIEW_FIELD_IDS.error}
        disabled={saving}
        empty={
          <div className="flex flex-col items-start gap-(--space-sm)">
            <p className={NOTE}>{t("settings.review.noEligible")}</p>
            {onOpenMembers === undefined ? null : (
              <Button type="button" variant="outline" size="sm" onClick={onOpenMembers}>
                {t("settings.review.goToMembers")}
              </Button>
            )}
          </div>
        }
        onToggle={(id, on) => {
          const next = toggleReviewer(draft, id, on, order);
          onChange({ draft: next.values, dropped: next.droppedArbiter ? id : null });
        }}
      />
      <FieldError
        id={REVIEW_FIELD_IDS.error}
        testId="review-settings-error"
        show={listError !== null}
      >
        {listError === null ? "" : t(`settings.review.${listError}`)}
      </FieldError>
      <Separator />
      <RosterChecklist
        id={REVIEW_FIELD_IDS.arbiters}
        legend={t("settings.review.rows.arbiters")}
        choices={choices(arbiterChoices(eligible, draft))}
        checked={draft.arbiters}
        disabled={saving}
        empty={<p className={NOTE}>{t("settings.review.arbiterEmpty")}</p>}
        onToggle={(id, on) => {
          onChange({ draft: toggleArbiter(draft, id, on, order), dropped: null });
        }}
      />
      <p
        id={REVIEW_FIELD_IDS.dropped}
        role="status"
        data-testid="arbiter-auto-removed-note"
        className={NOTE}
      >
        {droppedEntry === undefined
          ? null
          : t("settings.review.arbiterDropped", { name: label(droppedEntry) })}
      </p>
      <p className={NOTE}>{t("settings.review.arbiterNote")}</p>
    </div>
  );
}
