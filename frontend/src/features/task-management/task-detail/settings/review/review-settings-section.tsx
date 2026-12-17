import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { editAccess } from "../edit-access";
import { SectionActions } from "../section-actions";
import { SectionSaveError } from "../section-save-error";
import { useSettingsContext } from "../settings-context";
import { discardSettingsEdit, updateSettingsEdit, type SettingsEdit } from "../settings-edit-store";
import { SettingsSectionCard } from "../settings-section-card";
import { useSectionEditor } from "../use-section-editor";
import { reviewValuesOf } from "./review-form";
import { ReviewSettingsEditor } from "./review-settings-editor";
import { ReviewSettingsView } from "./review-settings-view";
import { useReviewRoster, useReviewSave, type ReviewRosterRead } from "./use-review-save";

/** Props of {@link ReviewRosterLoadError}. */
interface ReviewRosterLoadErrorProps {
  /** Reads the roster again. */
  onRetry: () => void;
}

/**
 * The roster read failed while editing review settings (ui-design §文案
 * `settings.review.loadFailed`): one line in the editor and 「重試」; the edit
 * cannot be saved until the roster is read.
 */
function ReviewRosterLoadError({ onRetry }: ReviewRosterLoadErrorProps) {
  const { t } = useTranslation("taskDetail");
  return (
    <div className="flex flex-wrap items-center gap-(--space-sm)">
      <p role="alert" className="text-(length:--text-meta) text-error">
        {t("settings.review.loadFailed")}
      </p>
      <Button type="button" variant="neutral-outline" size="xs" onClick={onRetry}>
        {t("settings.review.retry")}
      </Button>
    </div>
  );
}

/** Props of {@link ReviewEditArea}. */
interface ReviewEditAreaProps {
  /** The review edit. */
  edit: Extract<SettingsEdit, { section: "review" }>;
  /** The roster read. */
  read: ReviewRosterRead;
  /** While the save is out. */
  saving: boolean;
  /** Switches to member management; absent when not offered. */
  onOpenMembers?: () => void;
}

/** The card's body in edit: the roster's skeleton, its load error, or the editor. */
function ReviewEditArea({ edit, read, saving, onOpenMembers }: ReviewEditAreaProps) {
  const { editKey } = useSettingsContext();
  if (edit.draft === null || read.roster === null) {
    if (read.failed) return <ReviewRosterLoadError onRetry={read.retry} />;
    return (
      <div aria-busy="true" className="flex flex-col gap-(--space-sm)">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-64" />
        <Skeleton className="h-4 w-48" />
      </div>
    );
  }
  return (
    <ReviewSettingsEditor
      eligible={read.roster.eligibleReviewers}
      draft={edit.draft}
      listError={edit.listError}
      dropped={edit.dropped}
      saving={saving}
      onOpenMembers={onOpenMembers}
      onChange={({ draft, dropped }) => {
        updateSettingsEdit(editKey, (current) =>
          current.section === "review" ? { ...current, draft, dropped, listError: null } : current,
        );
      }}
    />
  );
}

/**
 * The review settings section (ui-design §元件樹 ReviewSettingsSection; spec
 * task-settings 「審核設定的檢視只有兩列」「審核設定的編輯」): its card with the
 * title row's entry (`viewer.canManageMembers`), the two-row view, or the
 * editor. 「編輯」 reads the roster; until it answers the editor is a
 * skeleton and 「儲存」 takes no press, a failed read says so with a retry, and
 * a read that lost the permission hands over to the page.
 */
export function ReviewSettingsSection() {
  const { task, detail, editKey, guardLeave, onAccessLoss, openMembers } = useSettingsContext();
  const editor = useSectionEditor(editKey, "review");
  const review = useReviewSave();
  const edit = editor.edit?.section === "review" ? editor.edit : null;
  const read = useReviewRoster(task.id, edit !== null);
  const waiting = edit !== null && edit.draft === null;
  const { roster, fresh, accessLoss } = read;

  useEffect(() => {
    if (!waiting || !fresh || roster === null) return;
    const values = reviewValuesOf(roster);
    updateSettingsEdit(editKey, (current) =>
      current.section === "review" && current.draft === null
        ? { ...current, revision: roster.revision, base: values, draft: values }
        : current,
    );
  }, [waiting, fresh, roster, editKey]);

  useEffect(() => {
    if (!accessLoss || edit === null) return;
    discardSettingsEdit(editKey);
    onAccessLoss();
  }, [accessLoss, edit, editKey, onAccessLoss]);

  const start = () => {
    editor.start({
      section: "review",
      revision: detail.revision,
      base: null,
      draft: null,
      listError: null,
      dropped: null,
      outcome: null,
    });
  };

  return (
    <SettingsSectionCard
      section="review"
      actions={
        <SectionActions
          section="review"
          access={editAccess(task.viewer, task.status, "review")}
          editing={edit !== null}
          saving={review.saving}
          canSave={edit !== null && edit.draft !== null && edit.outcome !== "conflict"}
          onEdit={start}
          onCancel={() => {
            editor.cancel(guardLeave);
          }}
          onSave={() => {
            if (edit !== null) review.save(edit);
          }}
        />
      }
      foot={<SectionSaveError outcome={edit?.outcome ?? null} />}
    >
      {edit === null ? (
        <ReviewSettingsView review={detail.review} />
      ) : (
        <ReviewEditArea
          edit={edit}
          read={read}
          saving={review.saving}
          onOpenMembers={task.viewer.roles.includes("project_leader") ? openMembers : undefined}
        />
      )}
    </SettingsSectionCard>
  );
}
