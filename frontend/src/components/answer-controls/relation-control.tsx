import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Separator } from "@/components/ui/separator";

import type { Announce } from "./announcement";
import type { ControlHeadingLevel } from "./control-heading";
import type { DialogueWords } from "./dialogue-sources";
import { shortened } from "./overlap-refusal";
import { RelationBuilder } from "./relation-builder";
import { entityAt, type TextSlot, type Triple } from "./relation-triples";
import { type SourceItem, textAt, turnNumbersOf } from "./source-text";
import { SpanSources } from "./span-sources";
import { SPAN_CONTROL } from "./finger-selection";

/** Props of {@link RelationControl}. */
export interface RelationControlProps {
  /** The type's name, for the triple list's heading. */
  name: string;
  /** The texts to select in, in segment order. */
  items: readonly SourceItem[];
  /** The existing entities, read-only; an argument must be one of them. */
  entities: readonly TextSlot[];
  /** The semantic types. */
  types: readonly string[];
  /** The triples, in the order added. */
  triples: readonly Triple[];
  /** The triples changed: one added, given a type or deleted. */
  onTriples: (triples: Triple[]) => void;
  /** What the page says above the text, such as that there are no entities. */
  notice?: ReactNode;
  /** What stands in the place of a text that could not be brought back. */
  omitted?: ReactNode;
  /** What the page says under the text, such as the pre-annotations left out. */
  notes?: ReactNode;
  /** The level of its small headings; 5 when absent. */
  headingLevel?: ControlHeadingLevel;
  /** Draws the rule above the relation part; a page that allows no lines leaves it out. */
  ruled?: boolean;
  /** A finger's selection counts once it rests for 0.8 seconds; else only a released drag counts. */
  touchSettle?: boolean;
  /** Makes each text a tab stop the keyboard selects in, and says how; absent, only a drag selects. */
  keyboardSelect?: string;
  /** Said when a triple is in the list already, which then stays as it is; absent, it is added. */
  duplicateMessage?: string;
  /** Hears what was selected, marked and deleted, and keeps the focus near a deleted row. */
  onAnnounce?: Announce;
  /** Only to be looked at: it can be read and selected, and nothing can be changed. */
  readOnly?: boolean;
  /** The texts are the turns of a dialogue, and what the page says in it. */
  dialogue?: DialogueWords;
}

/**
 * Relations over entities that already exist (ui-design §只選關係識別): they are
 * highlighted read-only, with no type chips, entity list or entity controls
 * (S94) and no inner title (S174). An argument must be one of them (S95).
 */
export function RelationControl({
  name,
  items,
  entities,
  types,
  triples,
  onTriples,
  notice,
  omitted,
  notes,
  headingLevel,
  ruled = true,
  touchSettle,
  keyboardSelect,
  duplicateMessage,
  onAnnounce,
  readOnly,
  dialogue,
}: RelationControlProps) {
  const { t } = useTranslation("answerControls");
  const [selection, setSelection] = useState<TextSlot | null>(null);
  return (
    <div {...SPAN_CONTROL} className="flex flex-col gap-3">
      {notice}
      <SpanSources
        touchSettle={touchSettle}
        keyboardSelect={keyboardSelect}
        items={items}
        marks={entities.map((entity) => ({ ...entity, color: "var(--ring)" }))}
        highlight={selection === null ? null : { ...selection, tone: "pending" }}
        onSelect={(range) => {
          const text = textAt(items, range);
          setSelection({ ...range, text });
          onAnnounce?.({ kind: "selected", text: shortened(text) });
        }}
        omitted={omitted}
        readOnly={readOnly}
        dialogue={dialogue}
        saysSelection
      />
      {notes}
      {ruled ? <Separator /> : null}
      <RelationBuilder
        name={name}
        types={types}
        triples={triples}
        onTriples={onTriples}
        itemNames={items.map((item) => item.name)}
        turnNumbers={turnNumbersOf(items)}
        selection={selection}
        resolve={(selected) => entityAt(entities, selected)}
        refusal={t("notEntity")}
        duplicateMessage={duplicateMessage}
        onAnnounce={onAnnounce}
        headingLevel={headingLevel}
        readOnly={readOnly}
      />
    </div>
  );
}
