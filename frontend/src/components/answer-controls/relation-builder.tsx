/**
 * The relation builder shared by relation identification alone and the
 * unified preview (ui-design §八種預覽互動「關係識別」, §整合預覽 第 6 條): the
 * three slots, the step buttons, 「退回」 and 「新增」, and the triple list.
 * The selection comes from the text above, which the caller owns.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { ControlHeading, type ControlHeadingLevel } from "./control-heading";
import {
  placed,
  type ResolveEntity,
  slotLabel,
  type TextSlot,
  type Triple,
} from "./relation-triples";
import { TripleRow } from "./triple-row";
import { TAKES_SELECTION } from "./finger-selection";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const SLOTS = ["e1", "rel", "e2"] as const;
type SlotName = (typeof SLOTS)[number];
type Draft = Record<SlotName, TextSlot | null>;
const EMPTY: Draft = { e1: null, rel: null, e2: null };
const SLOT_KEY = { e1: "E1", rel: "Rel", e2: "E2" } as const;

/** The builder's draft, over triples and a selection the caller owns. */
function useRelationBuilder(
  triples: readonly Triple[],
  onTriples: (triples: Triple[]) => void,
  selection: TextSlot | null,
  resolve: ResolveEntity,
  refusal: string,
) {
  const { t } = useTranslation("answerControls");
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [error, setError] = useState<{ message: string; at: TextSlot | null } | null>(null);
  const next = SLOTS.find((slot) => draft[slot] === null) ?? null;
  const filled = [...SLOTS].reverse().find((slot) => draft[slot] !== null) ?? null;

  return {
    selection,
    draft,
    triples,
    error: error !== null && error.at === selection ? error.message : null,
    next,
    filled,
    fill: (slot: SlotName) => {
      if (selection === null) {
        setError({ message: t("selectFirst"), at: selection });
        return;
      }
      const value = slot === "rel" ? selection : resolve(selection);
      if (value === null) {
        setError({ message: refusal, at: selection });
        return;
      }
      setError(null);
      setDraft({ ...draft, [slot]: value });
    },
    undo: () => {
      if (filled !== null) setDraft({ ...draft, [filled]: null });
    },
    add: () => {
      const { e1, rel, e2 } = draft;
      if (e1 === null || rel === null || e2 === null) return;
      onTriples([...triples, { e1: placed(e1), rel: placed(rel), e2: placed(e2), type: null }]);
      setDraft(EMPTY);
    },
    setType: (index: number, type: string) => {
      onTriples(triples.map((entry, i) => (i === index ? { ...entry, type } : entry)));
    },
    remove: (index: number) => {
      onTriples(triples.filter((_, i) => i !== index));
    },
  };
}

type RelationBuilderState = ReturnType<typeof useRelationBuilder>;

/** Props of {@link RelationSteps}. */
interface RelationStepsProps {
  /** The builder's state. */
  builder: RelationBuilderState;
  /** The input texts' names in segment order; null for a single item's. */
  itemNames: readonly (string | null)[];
}

/** The three slots, the current selection and the step buttons. */
function RelationSteps({ builder, itemNames }: RelationStepsProps) {
  const { t } = useTranslation("answerControls");
  const label = (slot: TextSlot | null, none: string) =>
    slot === null ? none : slotLabel(slot, itemNames);
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5 text-(length:--text-label)">
        {SLOTS.map((slot) => (
          <span
            key={slot}
            data-current={builder.next === slot ? "true" : undefined}
            className={cn(
              "min-w-0 rounded-full border-[1.5px] px-2 py-0.5 leading-(--leading-body-zh) font-semibold [overflow-wrap:anywhere]",
              builder.draft[slot] === null
                ? "text-muted-foreground"
                : "bg-accent text-accent-foreground",
              builder.next === slot ? "border-ring" : "border-border",
            )}
          >
            {t(`slot${SLOT_KEY[slot]}`, {
              value: label(builder.draft[slot], t("empty")),
            })}
          </span>
        ))}
        <span className="ml-auto min-w-0 [overflow-wrap:anywhere] text-muted-foreground">
          {t("selection", {
            value: label(builder.selection, t("none")),
          })}
        </span>
      </div>
      <div {...TAKES_SELECTION} className="flex flex-wrap gap-(--space-sm)">
        {SLOTS.map((slot) => (
          <Button
            key={slot}
            type="button"
            variant="primary-solid"
            size="step"
            disabled={builder.next !== slot}
            onClick={() => {
              builder.fill(slot);
            }}
          >
            {t(`step${SLOT_KEY[slot]}`)}
          </Button>
        ))}
        <Button
          type="button"
          variant="primary-solid"
          size="step"
          disabled={builder.filled === null}
          onClick={builder.undo}
        >
          {t("undo")}
        </Button>
        <Button
          type="button"
          variant="primary-solid"
          size="step"
          disabled={builder.next !== null}
          onClick={builder.add}
        >
          {t("add")}
        </Button>
      </div>
    </>
  );
}

/** Props of {@link RelationBuilder}. */
export interface RelationBuilderProps {
  /** The type's name, for the triple list's heading. */
  name: string;
  /** The current semantic types. */
  types: readonly string[];
  /** The triples, in the order added. */
  triples: readonly Triple[];
  /** The triples changed: one added, given a type or deleted. */
  onTriples: (triples: Triple[]) => void;
  /** The input texts' names in segment order; null for a single item's. */
  itemNames: readonly (string | null)[];
  /** The selection on the text above; null before any drag. */
  selection: TextSlot | null;
  /** How E1 and E2 take the selection; the relation slot takes any text. */
  resolve: ResolveEntity;
  /** The refusal shown when E1 or E2 names no entity. */
  refusal: string;
  /** The level of its small headings; 5 when absent. */
  headingLevel?: ControlHeadingLevel;
}

/**
 * The relation part of a preview: 「關係類型」 and its help, the slots and
 * steps, the refusal, and 「已建立的三元組」. Fill E1, Relation and E2 in
 * order; 「新增」 needs all three and 「退回」 undoes the last. Without
 * semantic types a triple has no type badge or button (S101); with them its
 * menu lists exactly the current ones (S102).
 */
export function RelationBuilder({
  name,
  types,
  triples,
  onTriples,
  itemNames,
  selection,
  resolve,
  refusal,
  headingLevel = 5,
}: RelationBuilderProps) {
  const { t } = useTranslation("answerControls");
  const builder = useRelationBuilder(triples, onTriples, selection, resolve, refusal);
  return (
    <div className="flex flex-col gap-(--space-sm)">
      <div className="flex flex-col gap-1.5">
        <ControlHeading level={headingLevel}>{t("relationType")}</ControlHeading>
        <p className="text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground">
          {t("relationHelp")}
        </p>
      </div>
      <RelationSteps builder={builder} itemNames={itemNames} />
      {builder.error === null ? null : (
        <p role="alert" className="text-(length:--text-label) text-error">
          {builder.error}
        </p>
      )}
      <ControlHeading level={headingLevel}>{t("triples", { name })}</ControlHeading>
      {builder.triples.length === 0 ? (
        <p className="p-(--space-sm) text-(length:--text-meta) leading-(--leading-body-zh) text-muted-foreground">
          {t("noTriples")}
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {builder.triples.map((triple, index) => (
            <TripleRow
              key={index}
              triple={triple}
              types={types}
              itemNames={itemNames}
              onType={(type) => {
                builder.setType(index, type);
              }}
              onDelete={() => {
                builder.remove(index);
              }}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
