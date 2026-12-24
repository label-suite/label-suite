import { useTranslation } from "react-i18next";

import { colorFor } from "./answer-settings";
import type { ControlHeadingLevel } from "./control-heading";
import { MarkedSpanList } from "./marked-span-list";
import { nameOf, type SourceItem, textsAt } from "./source-text";
import type { LabelledSpan } from "./span-rules";
import { TypeChips } from "./type-chips";
import type { useEntityMarks } from "./use-entity-marks";

/** Props of {@link EntityParts}. */
export interface EntityPartsProps {
  /** The texts marked, in segment order. */
  items: readonly SourceItem[];
  /** The entity types with their stored colours. */
  labels: readonly { name: string; color: string | null }[];
  /** The entities, in the order added. */
  entities: readonly LabelledSpan[];
  /** The marking they belong to. */
  marking: Pick<ReturnType<typeof useEntityMarks>, "active" | "onType">;
  /** The entity at `index` was deleted. */
  onDelete: (index: number) => void;
  /** Keeps the focus near a deleted row. */
  keepsFocus: boolean;
  /** What is said under the list, such as what was deleted with an entity. */
  note?: string | null;
  /** The level of its small headings; 5 when absent. */
  headingLevel?: ControlHeadingLevel;
  /** Only the list, with nothing to mark or delete. */
  readOnly?: boolean;
}

/** 「實體類型」 with its chips and 「已標記實體」, the same for entities alone and with relations. */
export function EntityParts(props: EntityPartsProps) {
  const {
    items,
    labels,
    entities,
    marking,
    onDelete,
    keepsFocus,
    note = null,
    headingLevel,
    readOnly = false,
  } = props;
  const { t } = useTranslation("answerControls");
  const texts = textsAt(items, entities);
  return (
    <>
      {readOnly ? null : (
        <TypeChips
          headingLevel={headingLevel}
          title={t("entityTypes")}
          labels={labels}
          pressed={(name) => marking.active === name}
          onPress={marking.onType}
        />
      )}
      <MarkedSpanList
        headingLevel={headingLevel}
        title={t("entityList")}
        spans={entities.map((entity, index) => ({
          ...entity,
          text: texts[index] ?? "",
          itemName: nameOf(items, entity.segment),
          color: colorFor(labels, entity.label),
        }))}
        onDelete={readOnly ? undefined : onDelete}
        keepsFocus={keepsFocus}
      />
      {note === null || readOnly ? null : (
        <p className="text-(length:--text-label) text-muted-foreground">{note}</p>
      )}
    </>
  );
}
