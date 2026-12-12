import { ArrowRight, Check } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

import type { SpanRange } from "../span-rules";
import type { OutputPreviewProps } from "./output-preview-props";
import { sourceText } from "./preview-source";
import { OmittedSource } from "./span-parts";
import { SpanText } from "./span-text";

/** A piece of the text: what it says and where. */
export interface TextSlot extends SpanRange {
  /** The text. */
  text: string;
}

/** One relation triple. */
export interface Triple {
  /** The first argument. */
  e1: TextSlot;
  /** The relation trigger. */
  rel: TextSlot;
  /** The second argument. */
  e2: TextSlot;
  /** Its semantic type; null when none is chosen. */
  type: string | null;
}

/** Props of {@link RelationPreview}. */
export interface RelationPreviewProps extends OutputPreviewProps {
  /** The existing entities, highlighted read-only; none this time (Q17, #761). */
  entities?: readonly SpanRange[];
  /** Triples to start with, for the component tests (Q17). */
  initialTriples?: readonly Triple[];
}

const SLOTS = ["e1", "rel", "e2"] as const;
type SlotName = (typeof SLOTS)[number];
type Draft = Record<SlotName, TextSlot | null>;
const EMPTY: Draft = { e1: null, rel: null, e2: null };

function tagsOf(props: OutputPreviewProps): string[] {
  const key = props.type.declaration.fields.find((field) => field.kind === "tag_list")?.key;
  const value = key === undefined ? undefined : props.type.settings[key];
  return Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === "string") : [];
}

/** Props of {@link TripleRow}. */
interface TripleRowProps {
  /** The triple. */
  triple: Triple;
  /** The current semantic types; none hides the type badge and button (S101). */
  types: readonly string[];
  /** Chose a type. */
  onType: (type: string) => void;
  /** Delete the triple. */
  onDelete: () => void;
}

function TripleRow({ triple, types, onType, onDelete }: TripleRowProps) {
  const { t } = useTranslation("taskNew");
  return (
    <li
      data-testid="relation-triple-row"
      data-e1={`${String(triple.e1.start)},${String(triple.e1.end)}`}
      data-e2={`${String(triple.e2.start)},${String(triple.e2.end)}`}
      className="flex flex-wrap items-center gap-(--space-xs) rounded-(--radius-md) border border-border bg-card px-(--space-sm) py-1 text-(length:--text-label)"
    >
      <span className="font-semibold text-foreground">{triple.e1.text}</span>
      <ArrowRight aria-hidden="true" className="size-3 text-muted-foreground" />
      <span className="rounded-full bg-accent px-2 py-0.5 font-semibold text-accent-foreground">
        {triple.rel.text}
      </span>
      <ArrowRight aria-hidden="true" className="size-3 text-muted-foreground" />
      <span className="font-semibold text-foreground">{triple.e2.text}</span>
      {types.length > 0 && triple.type !== null ? (
        <span className="rounded-full bg-success-bg px-2 py-0.5 font-semibold text-success">
          {t("labelConfig.preview.typeBadge", { type: triple.type })}
        </span>
      ) : null}
      <span className="ml-auto flex gap-(--space-xs)">
        {types.length > 0 ? (
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="outline" size="xs">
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
        ) : null}
        <Button type="button" variant="error-soft" size="xs" onClick={onDelete}>
          {t("labelConfig.preview.delete")}
        </Button>
      </span>
    </li>
  );
}

/** The relation builder's state: the selection, the three slots and the triples. */
function useRelationBuilder(initial: readonly Triple[], selectFirst: string) {
  const [selection, setSelection] = useState<TextSlot | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [triples, setTriples] = useState<Triple[]>([...initial]);
  const [error, setError] = useState<string | null>(null);
  const next = SLOTS.find((slot) => draft[slot] === null) ?? null;
  const filled = [...SLOTS].reverse().find((slot) => draft[slot] !== null) ?? null;

  return {
    selection,
    draft,
    triples,
    error,
    next,
    filled,
    select: (slot: TextSlot) => {
      setSelection(slot);
      setError(null);
    },
    fill: (slot: SlotName) => {
      if (selection === null) {
        setError(selectFirst);
        return;
      }
      setError(null);
      setDraft({ ...draft, [slot]: selection });
    },
    undo: () => {
      if (filled !== null) setDraft({ ...draft, [filled]: null });
    },
    add: () => {
      const { e1, rel, e2 } = draft;
      if (e1 === null || rel === null || e2 === null) return;
      setTriples([...triples, { e1, rel, e2, type: null }]);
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

type RelationBuilder = ReturnType<typeof useRelationBuilder>;

const SLOT_KEY = { e1: "E1", rel: "Rel", e2: "E2" } as const;

/** The three slots, the current selection and the step buttons. */
function RelationSteps({ builder }: { builder: RelationBuilder }) {
  const { t } = useTranslation("taskNew");
  return (
    <>
      <div className="flex flex-wrap items-center gap-(--space-xs) text-(length:--text-label)">
        {SLOTS.map((slot) => (
          <span
            key={slot}
            data-current={builder.next === slot ? "true" : undefined}
            className={cn(
              "rounded-(--radius-sm) border bg-card px-2 py-0.5",
              builder.next === slot ? "border-ring" : "border-border",
            )}
          >
            {t(`labelConfig.preview.slot${SLOT_KEY[slot]}`, {
              value: builder.draft[slot]?.text ?? t("labelConfig.preview.empty"),
            })}
          </span>
        ))}
        <span className="ml-auto text-muted-foreground">
          {t("labelConfig.preview.selection", {
            value: builder.selection?.text ?? t("labelConfig.preview.none"),
          })}
        </span>
      </div>
      <div className="flex flex-wrap gap-(--space-xs)">
        {SLOTS.map((slot) => (
          <Button
            key={slot}
            type="button"
            size="xs"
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
          variant="outline"
          size="xs"
          disabled={builder.filled === null}
          onClick={builder.undo}
        >
          {t("labelConfig.preview.undo")}
        </Button>
        <Button type="button" size="xs" disabled={builder.next !== null} onClick={builder.add}>
          {t("labelConfig.preview.add")}
        </Button>
      </div>
    </>
  );
}

/**
 * The relation identification preview (ui-design §八種預覽互動「關係識別」):
 * select text, then fill E1, Relation and E2 in order; 「新增」 needs all
 * three and 「退回」 undoes the last. The existing entities come in as props
 * (Q17): with none, the builder is empty and no demo entity is invented.
 * Without semantic types a triple has no type badge or button (S101); with
 * them the 「類型」 menu lists exactly the current ones (S102).
 */
export function RelationPreview({
  entities = [],
  initialTriples = [],
  ...props
}: RelationPreviewProps) {
  const { t } = useTranslation("taskNew");
  const types = tagsOf(props);
  const source = sourceText(props.record, t("labelConfig.preview.sample"));
  const text = source.kind === "text" ? source.text : "";
  const builder = useRelationBuilder(initialTriples, t("labelConfig.preview.selectFirst"));

  return (
    <div className="flex flex-col gap-(--space-sm)">
      {source.kind === "omitted" ? (
        <OmittedSource />
      ) : (
        <SpanText
          text={text}
          marks={entities.map((entity) => ({ ...entity, color: "var(--ring)" }))}
          highlight={builder.selection === null ? null : { ...builder.selection, tone: "pending" }}
          onSelect={(range) => {
            builder.select({ ...range, text: text.slice(range.start, range.end) });
          }}
        />
      )}
      <Separator />
      <h5 className="text-(length:--text-label) font-semibold text-muted-foreground">
        {t("labelConfig.preview.relationType")}
      </h5>
      <p className="text-(length:--text-meta) text-muted-foreground">
        {t("labelConfig.preview.relationHelp")}
      </p>
      <RelationSteps builder={builder} />
      {builder.error === null ? null : (
        <p role="alert" className="text-(length:--text-label) text-error">
          {builder.error}
        </p>
      )}
      <h5 className="text-(length:--text-label) font-semibold text-muted-foreground">
        {t("labelConfig.preview.triples", { name: props.type.name })}
      </h5>
      {builder.triples.length === 0 ? (
        <p className="text-(length:--text-label) text-muted-foreground">
          {t("labelConfig.preview.noTriples")}
        </p>
      ) : (
        <ul className="flex flex-col gap-(--space-xs)">
          {builder.triples.map((triple, index) => (
            <TripleRow
              key={index}
              triple={triple}
              types={types}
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
