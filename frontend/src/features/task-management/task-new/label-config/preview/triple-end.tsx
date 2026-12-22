import { cn } from "@/lib/utils";

import { ItemName } from "./item-name";
import { placeOf, type PlacedText } from "./relation-triples";

/** Props of {@link TripleEnd}. */
export interface TripleEndProps {
  /** What the element says and where. */
  value: PlacedText;
  /** The input texts' names in segment order; null for a single item's. */
  itemNames: readonly (string | null)[];
  /** The middle element: the relation, in its badge. */
  relation?: boolean;
}

/**
 * One element of a triple's row (ui-design §三元組列): its text, whole and
 * wrapping, then the name of the text it is in and its offsets, which never
 * break. An element without a place, a relation the dataset gave as text only,
 * is just its text.
 */
export function TripleEnd({ value, itemNames, relation = false }: TripleEndProps) {
  const { name, offsets } = placeOf(value, itemNames);
  return (
    <span
      data-testid="relation-triple-end"
      className={cn(
        "min-w-0 font-semibold [overflow-wrap:anywhere]",
        relation ? "rounded-full bg-accent px-2 py-0.5 text-accent-foreground" : "text-foreground",
      )}
    >
      {value.text}
      {name === null ? null : (
        <>
          {" "}
          <ItemName name={name} place={relation ? "relation" : "triple"} />
        </>
      )}
      {offsets === null ? null : (
        <>
          {" "}
          <span className="whitespace-nowrap">{offsets}</span>
        </>
      )}
    </span>
  );
}
