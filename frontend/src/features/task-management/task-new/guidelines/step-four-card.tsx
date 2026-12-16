import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { TaskCreationLimits } from "@/api/generated/label-suite.schemas";
import type { ToastNotice } from "@/components/ui/toast";

import { StepCard, type StepCardProps } from "../basic-info-card";
import { StepNotice } from "../step-notice";
import { ToggleRow } from "../toggle-row";
import { admitAttachments, type RejectedAttachment } from "./attachment-rules";
import { GuidelineRoleSection } from "./guideline-role-section";
import {
  addGuidelineFiles,
  removeGuidelineFile,
  setForceDisplay,
  setGuidelineText,
  type GuidelineGroupKey,
  type GuidelinesState,
} from "./task-new-guidelines-store";

/** Props of {@link StepFourCard}. */
export interface StepFourCardProps {
  /** The card title's `h2`, focused when step four is entered. */
  titleRef?: StepCardProps["titleRef"];
  /** Step four's content. */
  guidelines: GuidelinesState;
  /** The creation options' limits: text length, attachment size and count. */
  limits: TaskCreationLimits;
  /** While a creation is being sent: every control is locked. */
  locked: boolean;
  /** Raises the notice for files kept out. */
  notify: (notice: ToastNotice) => void;
  /** The groups whose attachments a reload could not bring back. */
  lost?: { annotator: boolean; reviewer: boolean };
}

const BYTES_PER_MB = 1_048_576;
const GROUPS: readonly GuidelineGroupKey[] = ["annotator", "reviewer"];

/**
 * Step four 「標記說明」 (ui-design §第四步「標記說明」; spec 03-02 §標記說明):
 * the optional-step notice, the annotators' and the reviewers' groups top to
 * bottom, and force display last, off at first (S197). Chosen files are
 * checked one by one: the good ones join in order; one error notice that
 * stays until closed names each file kept out, one line each (E5, Q8).
 */
export function StepFourCard({
  titleRef,
  guidelines,
  limits,
  locked,
  notify,
  lost = { annotator: false, reviewer: false },
}: StepFourCardProps) {
  const { t } = useTranslation("taskNew");
  const forceId = useId();
  const max = {
    size: Math.round(limits.guidelineAttachmentMaxBytes / BYTES_PER_MB),
    count: limits.guidelineAttachmentsMaxCount,
    format: 0,
  };
  const lineOf = ({ name, reason }: RejectedAttachment) =>
    t(`guidelines.rejected.${reason}`, { name, max: max[reason] });

  const addFiles = (group: GuidelineGroupKey, files: File[]) => {
    const existing = guidelines[group].files.map((entry) => entry.file);
    const { accepted, rejected } = admitAttachments(existing, files, {
      maxBytes: limits.guidelineAttachmentMaxBytes,
      maxCount: limits.guidelineAttachmentsMaxCount,
    });
    addGuidelineFiles(group, accepted);
    const [first, ...rest] = rejected.map(lineOf);
    if (first === undefined) return;
    notify({
      variant: "error",
      placement: "bottom-end",
      message: first,
      ...(rest.length === 0 ? {} : { description: rest.join("\n") }),
    });
  };

  return (
    <StepCard title={t("cards.guidelines")} titleRef={titleRef}>
      <StepNotice>{t("guidelines.notice")}</StepNotice>
      <div className="flex flex-col gap-(--space-md)">
        {GROUPS.map((group) => (
          <GuidelineRoleSection
            key={group}
            group={group}
            value={guidelines[group]}
            maxLength={limits.guidelineTextMaxLength}
            locked={locked}
            attachmentsLost={lost[group]}
            onTextChange={(text) => {
              setGuidelineText(group, text);
            }}
            onFiles={(files) => {
              addFiles(group, files);
            }}
            onRemove={(id) => {
              removeGuidelineFile(group, id);
            }}
          />
        ))}
      </div>
      <ToggleRow
        id={forceId}
        title={t("guidelines.forceDisplay")}
        description={t("guidelines.forceDisplayDescription")}
        checked={guidelines.forceDisplay}
        disabled={locked}
        onCheckedChange={setForceDisplay}
      />
    </StepCard>
  );
}
