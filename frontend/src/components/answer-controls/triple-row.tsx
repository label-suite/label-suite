import { ArrowRight, Check } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

import type { PlacedText, TextNames, Triple } from "./relation-triples";
import { TripleEnd } from "./triple-end";
import { REMOVES } from "./use-delete-focus";
import type { RowPlace } from "./use-row-steps";

/** Props of {@link TripleRow}. */
export interface TripleRowProps extends TextNames {
  /** The triple. */
  triple: Triple;
  /** The current semantic types; none hides the type badge and button (S101). */
  types: readonly string[];
  /** Chose a type. */
  onType: (type: string) => void;
  /** Delete the triple; given its button. */
  onDelete: (button: HTMLElement) => void;
  /** Its place in the whole list, where not every row is drawn. */
  place: RowPlace | undefined;
  /** What is wrong with the type just chosen; null for nothing. */
  error: string | null;
  /** What the page says of the triple, such as that it will be left out. */
  note?: string | null;
  /** Without 「類型」 and 「刪除」. */
  readOnly?: boolean;
}

/** The 「類型」 menu of a triple: exactly the current semantic types (S102). */
function TypeMenu({ triple, types, onType }: Pick<TripleRowProps, "triple" | "types" | "onType">) {
  const { t } = useTranslation("answerControls");
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="primary-outline" size="2xs">
          {t("typeButton")}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="flex w-48 flex-col gap-1 p-(--space-xs)"
        aria-label={t("typeButton")}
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
            <span className="min-w-0 wrap-anywhere">{type}</span>
            {triple.type === type ? (
              <Check aria-hidden="true" className="size-3.5 shrink-0" />
            ) : null}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** An end's place for the tests, `start,end`; absent without one. */
function offsetsOf({ position }: PlacedText): string | undefined {
  return position === null ? undefined : `${String(position.start)},${String(position.end)}`;
}

/** One triple of the list: its three elements, its type, 「類型」 and 「刪除」. */
export function TripleRow({
  triple,
  types,
  itemNames,
  turnNumbers,
  onType,
  onDelete,
  place,
  error,
  note = null,
  readOnly = false,
}: TripleRowProps) {
  const { t } = useTranslation("answerControls");
  return (
    <li
      {...place}
      data-testid="relation-triple-row"
      data-e1={offsetsOf(triple.e1)}
      data-e2={offsetsOf(triple.e2)}
      className="flex flex-wrap items-center gap-(--space-xs) rounded-(--radius-md) border border-border bg-card px-(--space-sm) py-1 text-(length:--text-label)"
    >
      <TripleEnd value={triple.e1} itemNames={itemNames} turnNumbers={turnNumbers} />
      <ArrowRight aria-hidden="true" className="size-3 text-muted-foreground" />
      <TripleEnd value={triple.rel} itemNames={itemNames} turnNumbers={turnNumbers} relation />
      <ArrowRight aria-hidden="true" className="size-3 text-muted-foreground" />
      <TripleEnd value={triple.e2} itemNames={itemNames} turnNumbers={turnNumbers} />
      {types.length > 0 && triple.type !== null ? (
        <span className="ml-(--space-xs) min-w-0 rounded-(--radius-sm) border border-success-border bg-success-bg px-1.75 py-px leading-(--leading-body-zh) font-bold wrap-anywhere text-success">
          {t("typeBadge", { type: triple.type })}
        </span>
      ) : null}
      {readOnly ? null : (
        <span className="ml-auto flex items-center gap-2.5">
          {types.length > 0 ? <TypeMenu triple={triple} types={types} onType={onType} /> : null}
          <Button
            type="button"
            variant="error-outline"
            size="2xs"
            {...REMOVES}
            onClick={(event) => {
              onDelete(event.currentTarget);
            }}
          >
            {t("delete")}
          </Button>
        </span>
      )}
      {note === null ? null : <p className="basis-full text-warning">{note}</p>}
      {error === null || readOnly ? null : (
        <p role="alert" className="basis-full text-error">
          {error}
        </p>
      )}
    </li>
  );
}
