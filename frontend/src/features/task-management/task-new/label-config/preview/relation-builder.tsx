/**
 * The relation builder shared by relation identification alone and the
 * unified preview (ui-design §八種預覽互動「關係識別」, §整合預覽 第 6 條): the
 * three slots, the step buttons, 「退回」 and 「新增」, and the triple list.
 * The selection comes from the text above, which the caller owns.
 */
import { ArrowRight, Check } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

import {
  placed,
  type ResolveEntity,
  slotLabel,
  type TextSlot,
  type Triple,
} from "./relation-triples";
import { TripleEnd } from "./triple-end";

const SLOTS = ["e1", "rel", "e2"] as const;
type SlotName = (typeof SLOTS)[number];
type Draft = Record<SlotName, TextSlot | null>;
const EMPTY: Draft = { e1: null, rel: null, e2: null };
const SLOT_KEY = { e1: "E1", rel: "Rel", e2: "E2" } as const;

/** The builder's state over a selection the caller owns. */
function useRelationBuilder(
  initial: readonly Triple[],
  selection: TextSlot | null,
  resolve: ResolveEntity,
  refusal: string,
) {
  const { t } = useTranslation("taskNew");
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [triples, setTriples] = useState<Triple[]>([...initial]);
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
        setError({ message: t("labelConfig.preview.selectFirst"), at: selection });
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
      setTriples([...triples, { e1, rel: placed(rel), e2, type: null }]);
      setDraft(EMPTY);
    },
    setType: (index: number, type: string) => {
      setTriples(triples.map((entry, i) => (i === index ? { ...entry, type } : entry)));
    },
    remove: (index: number) => {
      setTriples(triples.filter((_, i) => i !== index));
    },
  };
}

type RelationBuilderState = ReturnType<typeof useRelationBuilder>;

/** Props of {@link TripleRow}. */
interface TripleRowProps {
  /** The triple. */
  triple: Triple;
  /** The current semantic types; none hides the type badge and button (S101). */
  types: readonly string[];
  /** The input texts' names in segment order; null for a single item's. */
  itemNames: readonly (string | null)[];
  /** Chose a type. */
  onType: (type: string) => void;
  /** Delete the triple. */
  onDelete: () => void;
}

/** The 「類型」 menu of a triple: exactly the current semantic types (S102). */
function TypeMenu({ triple, types, onType }: Omit<TripleRowProps, "onDelete" | "itemNames">) {
  const { t } = useTranslation("taskNew");
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="primary-outline" size="2xs">
          {t("labelConfig.preview.typeButton")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="flex w-48 flex-col gap-1 p-(--space-xs)"
        aria-label={t("labelConfig.preview.typeButton")}
      >
        {types.map((type) => (
          <button
            key={type}
            type="button"
            aria-pressed={triple.type === type}
            className="flex cursor-pointer items-center justify-between rounded-(--radius-sm) px-2 py-1 text-left text-(length:--text-caption) text-foreground outline-none hover:bg-accent focus-visible:bg-accent"
            onClick={() => {
              onType(type);
            }}
          >
            {type}
            {triple.type === type ? <Check aria-hidden="true" className="size-3.5" /> : null}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

function TripleRow({ triple, types, itemNames, onType, onDelete }: TripleRowProps) {
  const { t } = useTranslation("taskNew");
  return (
    <li
      data-testid="relation-triple-row"
      data-e1={`${String(triple.e1.start)},${String(triple.e1.end)}`}
      data-e2={`${String(triple.e2.start)},${String(triple.e2.end)}`}
      className="flex flex-wrap items-center gap-(--space-xs) rounded-(--radius-md) border border-border bg-card px-(--space-sm) py-1 text-(length:--text-label)"
    >
      <TripleEnd value={placed(triple.e1)} itemNames={itemNames} />
      <ArrowRight aria-hidden="true" className="size-3 text-muted-foreground" />
      <TripleEnd value={triple.rel} itemNames={itemNames} relation />
      <ArrowRight aria-hidden="true" className="size-3 text-muted-foreground" />
      <TripleEnd value={placed(triple.e2)} itemNames={itemNames} />
      {types.length > 0 && triple.type !== null ? (
        <span className="ml-(--space-xs) rounded-(--radius-sm) border border-success-border bg-success-bg px-1.75 py-px leading-(--leading-body-zh) font-bold text-success">
          {t("labelConfig.preview.typeBadge", { type: triple.type })}
        </span>
      ) : null}
      <span className="ml-auto flex items-center gap-2.5">
        {types.length > 0 ? <TypeMenu triple={triple} types={types} onType={onType} /> : null}
        <Button type="button" variant="error-outline" size="2xs" onClick={onDelete}>
          {t("labelConfig.preview.delete")}
        </Button>
      </span>
    </li>
  );
}

/** Props of {@link RelationSteps}. */
interface RelationStepsProps {
  /** The builder's state. */
  builder: RelationBuilderState;
  /** The input texts' names in segment order; null for a single item's. */
  itemNames: readonly (string | null)[];
}

/** The three slots, the current selection and the step buttons. */
function RelationSteps({ builder, itemNames }: RelationStepsProps) {
  const { t } = useTranslation("taskNew");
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
            {t(`labelConfig.preview.slot${SLOT_KEY[slot]}`, {
              value: label(builder.draft[slot], t("labelConfig.preview.empty")),
            })}
          </span>
        ))}
        <span className="ml-auto min-w-0 [overflow-wrap:anywhere] text-muted-foreground">
          {t("labelConfig.preview.selection", {
            value: label(builder.selection, t("labelConfig.preview.none")),
          })}
        </span>
      </div>
      <div className="flex flex-wrap gap-(--space-sm)">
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
            {t(`labelConfig.preview.step${SLOT_KEY[slot]}`)}
          </Button>
        ))}
        <Button
          type="button"
          variant="primary-solid"
          size="step"
          disabled={builder.filled === null}
          onClick={builder.undo}
        >
          {t("labelConfig.preview.undo")}
        </Button>
        <Button
          type="button"
          variant="primary-solid"
          size="step"
          disabled={builder.next !== null}
          onClick={builder.add}
        >
          {t("labelConfig.preview.add")}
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
  /** The triples to start with: the prefilled ones. */
  initialTriples: readonly Triple[];
  /** The input texts' names in segment order; null for a single item's. */
  itemNames: readonly (string | null)[];
  /** The selection on the text above; null before any drag. */
  selection: TextSlot | null;
  /** How E1 and E2 take the selection; the relation slot takes any text. */
  resolve: ResolveEntity;
  /** The refusal shown when E1 or E2 names no entity. */
  refusal: string;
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
  initialTriples,
  itemNames,
  selection,
  resolve,
  refusal,
}: RelationBuilderProps) {
  const { t } = useTranslation("taskNew");
  const builder = useRelationBuilder(initialTriples, selection, resolve, refusal);
  return (
    <div className="flex flex-col gap-(--space-sm)">
      <div className="flex flex-col gap-1.5">
        <h5 className="text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground">
          {t("labelConfig.preview.relationType")}
        </h5>
        <p className="text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground">
          {t("labelConfig.preview.relationHelp")}
        </p>
      </div>
      <RelationSteps builder={builder} itemNames={itemNames} />
      {builder.error === null ? null : (
        <p role="alert" className="text-(length:--text-label) text-error">
          {builder.error}
        </p>
      )}
      <h5 className="text-(length:--text-caption) leading-(--leading-body-zh) font-bold text-foreground">
        {t("labelConfig.preview.triples", { name })}
      </h5>
      {builder.triples.length === 0 ? (
        <p className="p-(--space-sm) text-(length:--text-meta) leading-(--leading-body-zh) text-muted-foreground">
          {t("labelConfig.preview.noTriples")}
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
