import { useTranslation } from "react-i18next";

import { colorFor } from "./answer-settings";
import { MarkedSpanList } from "./marked-span-list";
import { nameOf, type SourceItem, textAt } from "./source-text";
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
  marking: ReturnType<typeof useEntityMarks>;
}

/** 「實體類型」 with its chips and 「已標記實體」, the same for entities alone and with relations. */
export function EntityParts({ items, labels, entities, marking }: EntityPartsProps) {
  const { t } = useTranslation("answerControls");
  return (
    <>
      <TypeChips
        title={t("entityTypes")}
        labels={labels}
        pressed={(name) => marking.active === name}
        onPress={marking.onType}
      />
      <MarkedSpanList
        title={t("entityList")}
        spans={entities.map((entity) => ({
          ...entity,
          text: textAt(items, entity),
          itemName: nameOf(items, entity.segment),
          color: colorFor(labels, entity.label),
        }))}
        onDelete={marking.onDelete}
      />
    </>
  );
}
