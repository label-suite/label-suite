import { cn } from "@/lib/utils";

import { ItemName } from "./item-name";
import { placeOf, type PlacedText, type TextNames, turnNumberOf } from "./relation-triples";
import { TurnPosition } from "./turn-position";

/** Props of {@link TextPlace}. */
export interface TextPlaceProps extends TextNames {
  /** What the text says and where. */
  value: PlacedText;
}

/** Where a text is, after it: the number of a dialogue's turn and the offsets, as far as they are known. */
export function TextPlace({ value, itemNames, turnNumbers }: TextPlaceProps) {
  const { offsets } = placeOf(value, itemNames);
  const number = turnNumberOf(value, turnNumbers);
  if (number === null && offsets === null) return null;
  return (
    <>
      {" "}
      <span className="whitespace-nowrap">
        {number === null ? (
          offsets
        ) : (
          <TurnPosition number={number} offsets={offsets === null ? null : offsets.slice(1, -1)} />
        )}
      </span>
    </>
  );
}

/** Props of {@link TripleEnd}. */
export interface TripleEndProps extends TextNames {
  /** What the element says and where. */
  value: PlacedText;
  /** The middle element: the relation, in its badge. */
  relation?: boolean;
}

/**
 * One element of a triple's row (ui-design §三元組列): its text, whole and
 * wrapping, then the name of the text it is in and its offsets, which never
 * break. An element without a place, a relation the dataset gave as text only,
 * is just its text.
 */
export function TripleEnd({ value, relation = false, ...names }: TripleEndProps) {
  const { name } = placeOf(value, names.itemNames);
  return (
    <span
      data-testid="relation-triple-end"
      className={cn(
        "min-w-0 [overflow-wrap:anywhere]",
        relation
          ? "rounded-full border border-ring/30 bg-accent px-1.75 py-px leading-(--leading-body-zh) font-bold text-accent-foreground"
          : "font-semibold text-foreground",
      )}
    >
      {value.text}
      {name === null ? null : (
        <>
          {" "}
          <ItemName name={name} place={relation ? "relation" : "triple"} />
        </>
      )}
      <TextPlace value={value} {...names} />
    </span>
  );
}
