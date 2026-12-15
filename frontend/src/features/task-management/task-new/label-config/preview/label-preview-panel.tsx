import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import { Separator } from "@/components/ui/separator";

import { orderPreviews } from "../preview-order";
import { evidenceBlocks, inputBlocks, type PreviewRecord } from "../preview-text";
import type { ChosenOutputType } from "../step-two-state";
import { EvidenceBlock } from "./evidence-block";
import { GenericInputBlock } from "./generic-input-block";
import { OutputPreview } from "./output-preview";

/** Props of {@link LabelPreviewPanel}. */
export interface LabelPreviewPanelProps {
  /** The chosen output types, in tick order. */
  chosen: readonly ChosenOutputType[];
  /** The dataset's first record; null before any dataset. */
  record: PreviewRecord | null;
  /** The chosen input type's field count. */
  inputFieldCount: number;
  /** The interface language. */
  locale: string;
  /** The item-name card's names as typed, for the pair's small titles. */
  itemNames?: readonly string[];
  /** Grows with each finished prefill; every preview, its 無法判定 tick too, starts over (S130). */
  prefillVersion?: number;
}

/**
 * 「標記預覽」 (ui-design §預覽的共通規則), top to bottom: the background
 * reference when a chosen type shows it and there is an Evidence column; the
 * generic 「原始文本」 when no chosen type shows the input itself; then each
 * type's preview in `previewOrder`, separated by rules. Everything is read
 * from the declarations (`rendersEvidence`, `rendersInput`), never from keys.
 * Each type's preview keeps its own trial state and reads its settings live,
 * so changing one type's settings redraws only that preview.
 */
export function LabelPreviewPanel({
  chosen,
  record,
  inputFieldCount,
  locale,
  itemNames = [],
  prefillVersion = 0,
}: LabelPreviewPanelProps) {
  const { t } = useTranslation("taskNew");
  const evidence = chosen.some((type) => type.declaration.rendersEvidence)
    ? evidenceBlocks(record)
    : [];
  const generic = !chosen.some((type) => type.declaration.rendersInput);
  const ordered = orderPreviews(chosen.map((type) => ({ type, settings: type.declaration }))).map(
    (entry) => entry.type,
  );

  return (
    <section
      aria-labelledby="label-preview-title"
      className="flex min-w-0 flex-col gap-(--space-md)"
    >
      <h3
        id="label-preview-title"
        className="text-(length:--text-caption) font-semibold text-foreground"
      >
        {t("labelConfig.previewTitle")}
      </h3>
      <div className="flex min-h-55 flex-col gap-(--space-md) rounded-(--radius-md) border border-border bg-surface-subtle p-(--space-md)">
        {evidence.length > 0 ? (
          <>
            <EvidenceBlock blocks={evidence} />
            <Separator />
          </>
        ) : null}
        {generic ? (
          <>
            <GenericInputBlock
              blocks={inputBlocks(record)}
              inputFieldCount={inputFieldCount}
              itemNames={itemNames}
            />
            <Separator />
          </>
        ) : null}
        {ordered.map((type, index) => (
          <Fragment key={type.key}>
            {index > 0 ? <Separator /> : null}
            <OutputPreview
              key={`${type.key}-${String(prefillVersion)}`}
              type={type}
              chosen={chosen}
              record={record}
              locale={locale}
            />
          </Fragment>
        ))}
      </div>
    </section>
  );
}
