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
  marking: ReturnType<typeof useEntityMarks>;
  /** The level of its small headings; 5 when absent. */
  headingLevel?: ControlHeadingLevel;
}

/** 「實體類型」 with its chips and 「已標記實體」, the same for entities alone and with relations. */
export function EntityParts({ items, labels, entities, marking, headingLevel }: EntityPartsProps) {
  const { t } = useTranslation("answerControls");
  const texts = textsAt(items, entities);
  return (
    <>
      <TypeChips
        headingLevel={headingLevel}
        title={t("entityTypes")}
        labels={labels}
        pressed={(name) => marking.active === name}
        onPress={marking.onType}
      />
      <MarkedSpanList
        headingLevel={headingLevel}
        title={t("entityList")}
        spans={entities.map((entity, index) => ({
          ...entity,
          text: texts[index] ?? "",
          itemName: nameOf(items, entity.segment),
          color: colorFor(labels, entity.label),
        }))}
        onDelete={marking.onDelete}
      />
    </>
  );
}
