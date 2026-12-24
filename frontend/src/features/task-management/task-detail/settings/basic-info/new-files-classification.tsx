import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import type { TaskCreationLimits } from "@/api/generated/label-suite.schemas";
import { FieldError } from "@/components/field-error";
import { Separator } from "@/components/ui/separator";

import type { ClassificationCheck } from "../../../dataset-classification/classification-problems";
import type { ClassificationFile } from "../../../dataset-classification/classification-files";
import {
  DatasetClassification,
  type RevealedFile,
} from "../../../dataset-classification/dataset-classification";
import { useClassificationText } from "../../../dataset-classification/use-classification-text";
import { currentRoles } from "../../../task-new/dataset-draft";
import { previewContent } from "../../../task-new/draft-transitions";
import { StepOneBlockerBanner } from "../../../task-new/step-one-blocker-banner";
import type { BasicInfoValues } from "../settings-edit-store";
import { BASIC_FIELD_IDS, datasetDraftOf, focusBasicField } from "./basic-info-form";
import type { BasicDatasetActions } from "./use-basic-dataset";

/** Props of {@link NewFilesClassification}. */
export interface NewFilesClassificationProps {
  /** The values as edited. */
  values: BasicInfoValues;
  /** The new files, and what is still missing in them. */
  classification: { files: readonly ClassificationFile[]; check: ClassificationCheck };
  /** The options' limits: the review's basis and its document. */
  limits: TaskCreationLimits;
  /** What the controls do. */
  actions: BasicDatasetActions;
  /** The file 「儲存」 stopped at. */
  reveal: RevealedFile | null;
  /** What the platform refused of a classification or a review. */
  errors: readonly string[];
}

/**
 * 「欄位分類」 in the basics (ui-design §任務詳情的資料集; W9): only the files added
 * in this edit are classified and reviewed. Its first problem is said on top,
 * as New Task's banner does; nothing says how the imported files were done.
 */
export function NewFilesClassification({
  values,
  classification,
  limits,
  actions,
  reveal,
  errors,
}: NewFilesClassificationProps) {
  const { t } = useTranslation("taskNew");
  const titleId = useId();
  const errorId = useId();
  const { files, check } = classification;
  const banner = useClassificationText("basics").banner(check);
  const { data } = values;

  // After the file is shown; one asked for before this block was drawn is old.
  const asked = useRef(reveal?.n);
  useEffect(() => {
    if (reveal === null || asked.current === reveal.n) return;
    asked.current = reveal.n;
    focusBasicField("classification");
  }, [reveal]);

  return (
    <section
      id={BASIC_FIELD_IDS.classification}
      aria-labelledby={titleId}
      className="flex min-w-0 flex-col gap-(--space-md)"
    >
      <Separator />
      <div className="flex flex-col gap-(--space-sm)">
        <h3 id={titleId} className="text-(length:--text-caption) font-semibold text-foreground">
          {t("cards.classification")}
        </h3>
        <StepOneBlockerBanner message={banner} />
        {errors.map((line, index) => (
          <FieldError
            key={line}
            id={`${errorId}-${String(index)}`}
            testId="classification-error"
            show
          >
            {line}
          </FieldError>
        ))}
      </div>
      <DatasetClassification
        files={files}
        state={data.classification}
        check={check}
        roles={currentRoles(datasetDraftOf(values)).roles}
        place="basics"
        basisMaxLength={limits.reviewBasisMaxLength}
        evidenceMaxBytes={limits.guidelineAttachmentMaxBytes}
        content={previewContent(data.preview?.column == null ? null : data.preview)}
        reveal={reveal}
        onChange={actions.classify}
        onOpenContent={actions.openPreview}
        onLoadMoreContent={actions.loadMorePreview}
        onCloseContent={actions.closePreview}
      />
    </section>
  );
}
