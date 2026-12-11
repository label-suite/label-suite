import { useId } from "react";
import { useTranslation } from "react-i18next";

import type { ListTitleLine } from "./list-title";

/** Props of {@link ListTitlePreview}. */
export interface ListTitlePreviewProps {
  /** The first three titles. */
  lines: readonly ListTitleLine[];
}

/**
 * 「標記清單預覽」 below the table (spec 03-02 §清單標題 第 5 條, Q1): the
 * first three items' titles, one per line, updated at once.
 */
export function ListTitlePreview({ lines }: ListTitlePreviewProps) {
  const { t } = useTranslation("taskNew");
  const titleId = useId();

  return (
    <div
      data-testid="list-title-preview"
      className="flex flex-col gap-(--space-xs) rounded-md border border-border bg-surface-subtle p-(--space-md)"
    >
      <p id={titleId} className="text-(length:--text-label) font-semibold text-muted-foreground">
        {t("fieldPreview.listTitle.preview")}
      </p>
      <ol aria-labelledby={titleId} className="flex flex-col gap-(--space-xs)">
        {lines.map((line, index) => (
          // The three lines have no identity beyond their position.
          <li
            key={index}
            data-testid="list-title-preview-item"
            className="truncate text-(length:--text-caption)"
          >
            {line.kind === "text"
              ? line.text
              : line.kind === "blank"
                ? t("fieldPreview.listTitle.blank")
                : String(line.row)}
          </li>
        ))}
      </ol>
    </div>
  );
}
