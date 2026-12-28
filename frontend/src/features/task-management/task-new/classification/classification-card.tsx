import { useTranslation } from "react-i18next";

import type { TaskCreationLimits } from "@/api/generated/label-suite.schemas";

import { DatasetClassification } from "../../dataset-classification/dataset-classification";
import { StepCard, type StepCardProps } from "../basic-info-card";
import { DatasetField } from "../dataset/dataset-field";
import { previewContent, type TaskNewDraft } from "../draft-transitions";
import type { RestoreNotices } from "../restore-notice-store";
import {
  closeDatasetPreview,
  loadMoreDatasetPreview,
  openDatasetPreview,
} from "../task-new-draft-store";
import { changeClassification } from "./classification-store";
import type { DraftClassification } from "./use-draft-classification";

/** Props of {@link ClassificationCard}. */
export interface ClassificationCardProps {
  /** The card title's `h2`, focused when the step is entered. */
  titleRef?: StepCardProps["titleRef"];
  /** The page's content. */
  draft: TaskNewDraft;
  /** Its files to classify and what is still missing. */
  classification: DraftClassification;
  /** The options' limits: the review's basis and its document. */
  limits: TaskCreationLimits;
  /** What a reload could not bring back. */
  restore: RestoreNotices;
}

/**
 * New Task's second step 「欄位分類」 (spec 03-02 §分類欄位; ui-design §元件樹
 * ClassificationCard). When a reload could not bring the dataset back, the
 * upload area is on this step too, and the files chosen there start over.
 */
export function ClassificationCard({
  titleRef,
  draft,
  classification,
  limits,
  restore,
}: ClassificationCardProps) {
  const { t } = useTranslation("taskNew");
  const { files, roles, check } = classification;
  const shown = draft.preview?.column == null ? null : draft.preview;
  return (
    <StepCard title={t("cards.classification")} titleRef={titleRef}>
      {restore.dataset ? <DatasetField /> : null}
      {files.length === 0 ? null : (
        <DatasetClassification
          files={files}
          state={draft.classification}
          check={check}
          roles={roles}
          place="wizard"
          basisMaxLength={limits.reviewBasisMaxLength}
          evidenceMaxBytes={limits.guidelineAttachmentMaxBytes}
          evidenceLost={restore.evidence}
          content={previewContent(shown)}
          onChange={changeClassification}
          onOpenContent={openDatasetPreview}
          onLoadMoreContent={loadMoreDatasetPreview}
          onCloseContent={closeDatasetPreview}
        />
      )}
    </StepCard>
  );
}
