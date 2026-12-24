import { useTranslation } from "react-i18next";

import { SegmentBlock } from "@/components/sample-content/segment-block";
import { cn } from "@/lib/utils";

import { PreviewContentView } from "./preview-content";
import { previewItems, type PreviewItemsInput } from "./preview-source";

/** Props of {@link GenericInputBlock}: what the input texts are read from. */
export type GenericInputBlockProps = PreviewItemsInput;

/**
 * The generic 「原始文本」 block (ui-design §預覽的共通規則 第 2 條): shown once,
 * with one text block for one input and two titled blocks for an item pair
 * (the item-name card's names; a blank one falls back to the column's
 * original name, or 句子 A／B before any dataset).
 */
export function GenericInputBlock(props: GenericInputBlockProps) {
  const { t } = useTranslation("taskNew");
  const { t: tc } = useTranslation("answerControls");
  return (
    <section
      aria-labelledby="preview-input-title"
      data-testid="generation-input-preview"
      className={cn(
        "flex flex-col",
        // The names of an item pair's texts are part of the block, so they sit closer.
        props.inputFieldCount > 1 ? "gap-(--space-sm)" : "gap-(--space-md)",
      )}
    >
      <h4
        id="preview-input-title"
        className="text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground"
      >
        {tc("text")}
      </h4>
      {previewItems(props, t).map(({ segment, name, content }) => (
        <SegmentBlock key={segment ?? 0} name={name}>
          <PreviewContentView content={content} sample={t("labelConfig.preview.sample")} />
        </SegmentBlock>
      ))}
    </section>
  );
}
