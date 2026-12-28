import { Fragment } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { ControlHeading, type ControlHeadingLevel } from "./control-heading";
import { cssVar } from "./css-vars";
import { ItemName } from "./item-name";
import { RowsEnd } from "./rows-end";
import { TurnPosition } from "./turn-position";
import { REMOVES, ROWS, useDeleteFocus } from "./use-delete-focus";
import { type RowPlace, useRowSteps } from "./use-row-steps";

/** One listed mark. */
export interface MarkedSpan {
  /** The type's name; empty for one without a type, which has no badge. */
  label: string;
  /** The marked text. */
  text: string;
  /** Where it starts; absent when its place is not known. */
  start?: number;
  /** One past its last character; absent with `start`. */
  end?: number;
  /** The type's colour to paint. */
  color: string;
  /** The name of the item pair's text it is in; null (or absent) for a single item. */
  itemName?: string | null;
  /** The number of the dialogue's turn it is in; null (or absent) for no dialogue, or when it is not known. */
  turn?: string | null;
}

/** Props of {@link MarkedSpanList}. */
export interface MarkedSpanListProps {
  /** The list's heading. */
  title: string;
  /** The marks, in the order added; the list is not drawn without any. */
  spans: readonly MarkedSpan[];
  /** Delete the mark at `index`; absent, none can be deleted. */
  onDelete?: (index: number) => void;
  /** Moves the focus to the next row once a mark is deleted. */
  keepsFocus?: boolean;
  /** The level of its small headings; 5 when absent. */
  headingLevel?: ControlHeadingLevel;
}

/**
 * `(start, end)`, after the text's name when it is one of an item pair's, and
 * with the number of a dialogue's turn. What is not known is not written.
 */
function Position({ span }: { span: MarkedSpan }) {
  const name = span.itemName ?? null;
  const place = span.start === undefined ? null : `${String(span.start)}, ${String(span.end)}`;
  if (span.turn != null)
    return (
      <span
        data-testid="span-position"
        className="shrink-0 font-mono text-(length:--text-label) whitespace-nowrap text-muted-foreground"
      >
        <TurnPosition number={span.turn} offsets={place === null ? null : ` ${place}`} />
      </span>
    );
  if (place === null) return null;
  const offsets = (
    <span
      className={cn(
        "font-mono text-(length:--text-label) text-muted-foreground",
        name !== null && "shrink-0 whitespace-nowrap",
      )}
    >{`(${place})`}</span>
  );
  if (name === null) return offsets;
  return (
    <span className="col-span-full row-start-2 flex min-w-0 items-center gap-(--space-xs) @sm:shrink-0">
      <ItemName name={name} place="list" />
      {offsets}
    </span>
  );
}

/** Props of {@link SpanRow}. */
interface SpanRowProps {
  /** The mark. */
  span: MarkedSpan;
  /** Some row names its text, so all are laid out for it. */
  named: boolean;
  /** Its place in the whole list, where not every row is drawn. */
  place: RowPlace | undefined;
  /** 「刪除」, handed over, was pressed; absent, there is none. */
  onDelete?: (button: HTMLElement) => void;
}

/** One mark: its type, its text, where it is, and 「刪除」. */
function SpanRow({ span, named, place, onDelete }: SpanRowProps) {
  const { t } = useTranslation("answerControls");
  return (
    <li
      {...place}
      className={cn(
        named
          ? "grid grid-cols-[fit-content(40%)_minmax(0,1fr)_auto] items-center gap-x-(--space-sm) @sm:flex"
          : "flex items-center gap-(--space-sm)",
        "rounded-(--radius-md) bg-surface-subtle px-2.5 py-1 text-(length:--text-caption) leading-(--leading-body-zh)",
      )}
    >
      {span.label === "" ? null : (
        <span
          style={cssVar("--badge-color", span.color)}
          className={cn(
            "min-w-0 rounded-(--radius-sm) bg-(--badge-color) px-1.5 py-px text-(length:--text-label) font-bold wrap-anywhere text-primary-foreground",
            named ? "@sm:max-w-2/5" : "max-w-2/5",
          )}
        >
          {span.label}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate text-foreground">{span.text}</span>
      <Position span={span} />
      {onDelete === undefined ? null : (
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
      )}
    </li>
  );
}

/**
 * The marked list under a span preview (ui-design §八種預覽互動): each row is
 * the type badge in its colour, the text, `(start, end)` in the monospace font
 * and 「刪除」, on a subtle fill without a border, a long type name wrapping in
 * two fifths of the row so that the text keeps its place; at most 160px high, scrolling
 * beyond. Drawn only when there is a mark. An item pair's row also names the
 * text before the position; where the list itself is narrower than 384px, the
 * name and position take a second line.
 */
export function MarkedSpanList({
  title,
  spans,
  onDelete,
  keepsFocus = false,
  headingLevel = 5,
}: MarkedSpanListProps) {
  const steps = useRowSteps(spans.length);
  const leave = useDeleteFocus(spans.length);
  if (spans.length === 0) return null;
  const named = spans.some((span) => (span.itemName ?? null) !== null);
  return (
    <div className="flex flex-col gap-1.5">
      <ControlHeading level={headingLevel}>{title}</ControlHeading>
      <ul
        {...ROWS}
        className={cn(
          "flex max-h-40 flex-col gap-(--space-xs) overflow-y-auto",
          named && "@container",
        )}
      >
        {steps.rows.map((index) => {
          const span = spans[index];
          if (span === undefined) return null;
          return (
            <Fragment key={`${String(index)}-${String(span.start)}-${String(span.end)}`}>
              <SpanRow
                span={span}
                named={named}
                place={steps.placeOf(index)}
                onDelete={
                  onDelete === undefined
                    ? undefined
                    : (button) => {
                        if (keepsFocus) leave(button);
                        onDelete(index);
                      }
                }
              />
              {steps.endAfter === index ? <RowsEnd ref={steps.end} /> : null}
            </Fragment>
          );
        })}
      </ul>
    </div>
  );
}
