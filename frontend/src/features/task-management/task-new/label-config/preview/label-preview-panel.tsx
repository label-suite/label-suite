import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { EvidenceBlock } from "@/components/sample-content/evidence-block";
import { Separator } from "@/components/ui/separator";

import type { PreviewPrefill } from "../draft-preview";
import { orderPreviews } from "../preview-order";
import { evidenceBlocks, type PreviewRecord } from "../preview-text";
import type { ChosenOutputType } from "../step-two-state";
import { EntityRelationPreview } from "./entity-relation-preview";
import { GenericInputBlock } from "./generic-input-block";
import { OutputPreview } from "./output-preview";
import { NO_PREFILL, type OutputPreviewProps, type TypePrefill } from "./output-preview-props";
import { PreviewContentView } from "./preview-content";

/** One type's share of the prefill. */
function typePrefill(prefill: PreviewPrefill | undefined, key: string): TypePrefill {
  if (prefill === undefined) return NO_PREFILL;
  return {
    value: prefill.firstValues.get(key) ?? null,
    rejected: prefill.rejected.get(key) ?? [],
    problems: prefill.problems.get(key) ?? [],
    // Only a prefilled type has a column: another one's value was never going to be shown.
    column: prefill.firstValues.has(key) ? (prefill.sources.get(key) ?? null) : null,
  };
}

/**
 * The type declaring an `entitySource` whose source is chosen too, with that
 * source (design D8): the two make one unified preview. Read from the
 * declarations, never from keys (Hard Rule 5).
 */
function unifiedPair(
  chosen: readonly ChosenOutputType[],
): { entity: ChosenOutputType; relation: ChosenOutputType } | null {
  for (const relation of chosen) {
    const source = relation.declaration.entitySource;
    const entity = chosen.find((type) => type.key === source?.outputType);
    if (source !== null && entity !== undefined) return { entity, relation };
  }
  return null;
}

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
  /**
   * The dataset prefill; each new version starts every preview over, its
   * 無法判定 tick too (S130). Absent: the defaults.
   */
  prefill?: PreviewPrefill;
  /**
   * One line under the title, such as why the preview shows sample text
   * (task-settings-edit ui-design W5); New Task passes none.
   */
  note?: ReactNode;
  /** Words the relation preview's entity-source notice; absent, New Task's. */
  entityNotice?: (name: string, source: string) => string;
}

/** Props of {@link PreviewHeading}. */
interface PreviewHeadingProps {
  /** One line under the title, or none. */
  note: ReactNode;
}

/** 「標記預覽」 and the caller's line under it. */
function PreviewHeading({ note }: PreviewHeadingProps) {
  const { t } = useTranslation("taskNew");
  return (
    <>
      <h3
        id="label-preview-title"
        className="text-(length:--text-meta) leading-(--leading-body-zh) font-semibold text-foreground"
      >
        {t("labelConfig.previewTitle")}
      </h3>
      {note === undefined ? null : (
        <div className="text-(length:--text-meta) text-muted-foreground">{note}</div>
      )}
    </>
  );
}

/**
 * 「標記預覽」 (ui-design §預覽的共通規則), top to bottom: the background
 * reference when a chosen type shows it and there is an Evidence column; the
 * generic 「原始文本」 when no chosen type shows the input itself; then each
 * type's preview in `previewOrder`, separated by rules; no rule follows the
 * background. Everything is read
 * from the declarations (`rendersEvidence`, `rendersInput`), never from keys.
 * Each type's preview keeps its own trial state and reads its settings live,
 * so changing one type's settings redraws only that preview. A type taking
 * its entities from another chosen type joins it in one unified preview, in
 * the source's place.
 */
export function LabelPreviewPanel({
  chosen,
  record,
  inputFieldCount,
  locale,
  itemNames = [],
  prefill,
  note,
  entityNotice,
}: LabelPreviewPanelProps) {
  const { t } = useTranslation("taskNew");
  const evidence = chosen.some((type) => type.declaration.rendersEvidence)
    ? evidenceBlocks(record)
    : [];
  const generic = !chosen.some((type) => type.declaration.rendersInput);
  const pair = unifiedPair(chosen);
  const version = String(prefill?.version ?? 0);
  const ordered = orderPreviews(chosen.map((type) => ({ type, settings: type.declaration }))).map(
    (entry) => entry.type,
  );

  return (
    <section aria-labelledby="label-preview-title" className="flex min-w-0 flex-col gap-1.5">
      <PreviewHeading note={note} />
      <div className="flex min-h-55 flex-col gap-2.5 rounded-(--radius-md) border border-border bg-surface-subtle px-(--space-md) py-3">
        {evidence.length > 0 ? (
          <EvidenceBlock
            title={t("labelConfig.preview.evidence")}
            headingLevel={4}
            testId="generation-evidence-preview"
            blocks={evidence.map(({ column, content }) => ({
              name: column ?? "",
              content: <PreviewContentView content={content} sample="" />,
            }))}
          />
        ) : null}
        {generic ? (
          <>
            <GenericInputBlock
              record={record}
              inputFieldCount={inputFieldCount}
              itemNames={itemNames}
            />
            <Separator />
          </>
        ) : null}
        {ordered
          .filter((type) => type !== pair?.relation)
          .map((type, index) => {
            const props = (of: ChosenOutputType): OutputPreviewProps => ({
              type: of,
              chosen,
              record,
              inputFieldCount,
              itemNames,
              locale,
              prefill: typePrefill(prefill, of.key),
              entityNotice,
            });
            return (
              <Fragment key={type.key}>
                {index > 0 ? <Separator /> : null}
                {type === pair?.entity ? (
                  <EntityRelationPreview
                    key={`${type.key}-${version}`}
                    entity={props(pair.entity)}
                    relation={props(pair.relation)}
                  />
                ) : (
                  <OutputPreview key={`${type.key}-${version}`} {...props(type)} />
                )}
              </Fragment>
            );
          })}
      </div>
    </section>
  );
}
