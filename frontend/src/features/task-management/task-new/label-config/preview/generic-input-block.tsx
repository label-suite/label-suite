import { useTranslation } from "react-i18next";

import type { PreviewBlock } from "../preview-text";
import { PreviewContentView } from "./preview-content";

/** Props of {@link GenericInputBlock}. */
export interface GenericInputBlockProps {
  /** The input blocks (preview-text.ts `inputBlocks`). */
  blocks: readonly PreviewBlock[];
  /** The chosen input type's field count; two titles an item pair's blocks. */
  inputFieldCount: number;
  /** The item-name card's names as typed; a blank one keeps the default title. */
  itemNames?: readonly string[];
}

/** The typed name when it is not blank, else the default title. */
function titleOf(typed: string | undefined, fallback: string | null): string | null {
  return typed !== undefined && typed.trim() !== "" ? typed : fallback;
}

/**
 * The generic 「原始文本」 block (ui-design §預覽的共通規則 第 2 條): shown once,
 * with one text block for one input and two titled blocks for an item pair
 * (the item-name card's names; a blank one falls back to the column's
 * original name, or 句子 A／B before any dataset).
 */
export function GenericInputBlock({
  blocks,
  inputFieldCount,
  itemNames = [],
}: GenericInputBlockProps) {
  const { t } = useTranslation("taskNew");
  const sample = t("labelConfig.preview.sample");
  const pairWithoutData =
    inputFieldCount > 1 && blocks.length === 1 && blocks[0]?.content.kind === "sample";
  const shown: { title: string | null; block: PreviewBlock }[] = pairWithoutData
    ? [
        {
          title: titleOf(itemNames[0], t("labelConfig.preview.pairSample.first")),
          block: { column: null, content: { kind: "sample" } },
        },
        {
          title: titleOf(itemNames[1], t("labelConfig.preview.pairSample.second")),
          block: { column: null, content: { kind: "sample" } },
        },
      ]
    : blocks.map((block, index) => ({
        title: blocks.length > 1 ? titleOf(itemNames[index], block.column) : null,
        block,
      }));

  return (
    <section
      aria-labelledby="preview-input-title"
      data-testid="generation-input-preview"
      className="flex flex-col gap-(--space-sm)"
    >
      <h4
        id="preview-input-title"
        className="text-(length:--text-caption) font-bold text-foreground"
      >
        {t("labelConfig.preview.text")}
      </h4>
      {shown.map(({ title, block }, index) => (
        <div key={index} className="flex flex-col gap-(--space-xs)">
          {title === null ? null : (
            <span className="text-(length:--text-label) font-semibold text-muted-foreground">
              {title}
            </span>
          )}
          <PreviewContentView content={block.content} sample={sample} />
        </div>
      ))}
    </section>
  );
}
