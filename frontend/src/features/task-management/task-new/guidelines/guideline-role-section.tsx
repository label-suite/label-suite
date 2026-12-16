import { useCallback, useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { FieldError } from "@/components/field-error";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { GuidelineDropZone } from "./guideline-drop-zone";
import { GuidelineFileList } from "./guideline-file-list";
import type { GuidelineGroup, GuidelineGroupKey } from "./task-new-guidelines-store";
import { useGuidelineTextMessage } from "./use-guideline-text-message";

/** Props of {@link GuidelineRoleSection}. */
export interface GuidelineRoleSectionProps {
  /** Which group: its title, field name and placeholder follow. */
  group: GuidelineGroupKey;
  /** The group's text and attachments. */
  value: GuidelineGroup;
  /** `limits.guidelineTextMaxLength`. */
  maxLength: number;
  /** While a creation is being sent: the text is read-only, the upload area off. */
  locked: boolean;
  /** Called with the text as typed; nothing is cut. */
  onTextChange: (text: string) => void;
  /** Called with the files chosen or dropped, before they are checked. */
  onFiles: (files: File[]) => void;
  /** Called with the row to remove. */
  onRemove: (id: string) => void;
}

/**
 * One guideline group (ui-design §第四步「標記說明」 第 3 條; the prototype's
 * `.guideline-role-section`): the group title, the six-row guideline field
 * with its over-the-limit sentence right below (Q12, M4), 「上傳檔案」, the
 * upload area and the attachment list. A region named by its title.
 */
export function GuidelineRoleSection({
  group,
  value,
  maxLength,
  locked,
  onTextChange,
  onFiles,
  onRemove,
}: GuidelineRoleSectionProps) {
  const { t } = useTranslation("taskNew");
  const titleId = useId();
  const fieldId = useId();
  const errorId = useId();
  const uploadLabelId = useId();
  const zone = useRef<HTMLButtonElement>(null);
  const message = useGuidelineTextMessage()(value.text, maxLength);
  const focusUpload = useCallback(() => {
    zone.current?.focus();
  }, []);
  const title = t(`guidelines.${group}.title`);

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-(--space-md) rounded-lg border border-border bg-surface-subtle p-(--space-md)"
    >
      <h3 id={titleId} className="text-(length:--text-body) font-bold text-foreground">
        {title}
      </h3>
      <div className="flex flex-col gap-(--space-xs)">
        <Label htmlFor={fieldId} className="text-(length:--text-label) text-foreground">
          {t(`guidelines.${group}.text`)}
        </Label>
        <Textarea
          id={fieldId}
          rows={6}
          value={value.text}
          readOnly={locked}
          placeholder={t(`guidelines.${group}.placeholder`)}
          aria-invalid={message === null ? undefined : true}
          aria-describedby={message === null ? undefined : errorId}
          onChange={(event) => {
            onTextChange(event.target.value);
          }}
        />
        <FieldError id={errorId} testId="guideline-text-error" show={message !== null}>
          {message ?? ""}
        </FieldError>
      </div>
      <div className="flex flex-col gap-(--space-xs)">
        <span id={uploadLabelId} className="text-(length:--text-label) font-medium text-foreground">
          {t("guidelines.upload")}
        </span>
        <GuidelineDropZone
          groupTitle={title}
          onFiles={onFiles}
          disabled={locked}
          buttonRef={zone}
        />
        <GuidelineFileList
          files={value.files}
          onRemove={onRemove}
          focusUpload={focusUpload}
          disabled={locked}
        />
      </div>
    </section>
  );
}
