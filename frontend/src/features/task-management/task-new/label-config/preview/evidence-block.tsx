import { useTranslation } from "react-i18next";

import type { PreviewBlock } from "../preview-text";
import { PreviewContentView } from "./preview-content";

/** Props of {@link EvidenceBlock}. */
export interface EvidenceBlockProps {
  /** One block per Evidence column; the caller draws nothing when there are none. */
  blocks: readonly PreviewBlock[];
}

/**
 * 「背景參考 (Evidence)」 at the top of the preview (ui-design §預覽的共通規則
 * 第 1 條): each Evidence column's first value under its column name.
 */
export function EvidenceBlock({ blocks }: EvidenceBlockProps) {
  const { t } = useTranslation("taskNew");
  return (
    <section
      aria-labelledby="preview-evidence-title"
      data-testid="generation-evidence-preview"
      className="flex flex-col gap-(--space-sm)"
    >
      <h4
        id="preview-evidence-title"
        className="text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground"
      >
        {t("labelConfig.preview.evidence")}
      </h4>
      {blocks.map((block, index) => (
        <div key={block.column ?? index} className="flex flex-col gap-(--space-xs)">
          <span className="text-(length:--text-label) font-semibold text-muted-foreground">
            {block.column}
          </span>
          <PreviewContentView content={block.content} sample="" />
        </div>
      ))}
    </section>
  );
}
