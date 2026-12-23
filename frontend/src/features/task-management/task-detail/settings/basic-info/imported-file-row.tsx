import { File as FileIcon, X } from "lucide-react";
import { useTranslation } from "react-i18next";

import type { TaskDatasetFileData } from "@/api/generated/label-suite.schemas";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import {
  FILE_LINE,
  FULL_NAME_WHEN_STACKED,
  formatBytes,
} from "../../../task-new/dataset/file-line";

/** Props of {@link ImportedFileRow}. */
export interface ImportedFileRowProps {
  /** The file as the platform names it. */
  file: Pick<TaskDatasetFileData, "name" | "byteSize">;
  /** Removes it from the edit; null without the right to import, which hides the button. */
  onRemove: (() => void) | null;
}

/**
 * One imported file (ui-design §任務詳情的資料集; W5, W6): its name, its size and
 * 「已匯入」 on a neutral ground, so it is told apart from a file added now. It
 * has no preview: its content is not read back from the platform (spec 03-03
 * §基本資料 第 7 條).
 */
export function ImportedFileRow({ file, onRemove }: ImportedFileRowProps) {
  const { t } = useTranslation("taskDetail");
  const { t: tn } = useTranslation("taskNew");
  const removeLabel = tn("guidelines.remove", { name: file.name });
  return (
    <div
      data-testid="imported-file-row"
      className="flex items-center gap-(--space-sm) rounded-md border border-border bg-surface-subtle px-(--space-md) py-(--space-sm)"
    >
      <FileIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <div className={cn("flex min-w-0 flex-1", FILE_LINE)}>
        <span
          title={file.name}
          className={cn(
            "min-w-0 text-(length:--text-caption) font-medium text-foreground",
            FULL_NAME_WHEN_STACKED,
          )}
        >
          {file.name}
        </span>
        <span className="shrink-0 text-(length:--text-label) text-muted-foreground">
          {formatBytes(file.byteSize)}
          <span className="ml-(--space-sm)">{t("settings.basic.dataset.imported")}</span>
        </span>
      </div>
      {onRemove === null ? null : (
        <Button
          type="button"
          variant="ghost-error"
          size="sm"
          className="shrink-0"
          data-remove-file
          aria-label={removeLabel}
          title={removeLabel}
          onClick={onRemove}
        >
          <X aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}
