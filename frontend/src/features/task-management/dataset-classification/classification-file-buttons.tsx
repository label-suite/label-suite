import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

import type { FileCheck } from "./classification-problems";

/** Props of {@link ClassificationFileButtons}. */
export interface ClassificationFileButtonsProps {
  /** Every file's result, in file order. */
  files: readonly FileCheck[];
  /** The file shown below. */
  selectedId: string;
  /** Shows another file. */
  onSelect: (fileId: string) => void;
}

/**
 * One button per file (ui-design §第二步與任務詳情共用 第 3 條): its name, and
 * whether its columns are classified and its review done, in the error colour
 * as long as anything is missing. Side by side, wrapping; one under another
 * on a phone.
 */
export function ClassificationFileButtons({
  files,
  selectedId,
  onSelect,
}: ClassificationFileButtonsProps) {
  const { t, i18n } = useTranslation("taskNew");
  const number = new Intl.NumberFormat(i18n.language);

  const columnsText = ({ conflict, classified, counts }: FileCheck): string => {
    if (conflict) return t("classification.status.conflict");
    const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
    const count = classified ? total : counts.unclassified;
    return t(
      classified ? "classification.status.classified" : "classification.status.unclassified",
      {
        count,
        n: number.format(count),
      },
    );
  };

  return (
    <div
      role="group"
      aria-label={t("dataset.label")}
      className="flex flex-col gap-(--space-sm) md:flex-row md:flex-wrap"
    >
      {files.map((file) => (
        <button
          key={file.id}
          type="button"
          aria-pressed={file.id === selectedId}
          data-testid="classification-file"
          data-complete={file.complete ? "true" : "false"}
          onClick={() => {
            onSelect(file.id);
          }}
          className={cn(
            "flex max-w-full min-w-0 cursor-pointer flex-col gap-0.5 rounded-md border px-(--space-md) py-(--space-sm) text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
            file.id === selectedId ? "border-ring bg-accent" : "border-border bg-card",
          )}
        >
          <span
            title={file.name}
            className="max-w-full truncate text-(length:--text-meta) font-semibold text-foreground"
          >
            {file.name}
          </span>{" "}
          <span
            className={cn(
              "text-(length:--text-label)",
              file.complete ? "text-success" : "text-error",
            )}
          >
            {t("classification.status.joined", {
              classification: columnsText(file),
              review: t(
                file.reviewed
                  ? "classification.status.reviewed"
                  : "classification.status.notReviewed",
              ),
            })}
          </span>
        </button>
      ))}
    </div>
  );
}
