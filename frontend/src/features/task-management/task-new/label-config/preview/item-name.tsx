import { cn } from "@/lib/utils";

/**
 * How wide a name may be beside a position: at most 96px, except on the marked
 * list's own second line, where it takes what is left (ui-design E14).
 */
const PLACES = {
  list: "min-w-0 text-muted-foreground @sm:max-w-24",
  triple: "inline-block max-w-24 align-bottom font-normal text-muted-foreground",
  relation: "inline-block max-w-24 align-bottom font-normal",
} as const;

/** Props of {@link ItemName}. */
export interface ItemNameProps {
  /** The text's name, the same as its small title. */
  name: string;
  /** Where it is written: a marked list row, a triple's argument, or its relation badge. */
  place: keyof typeof PLACES;
}

/**
 * An item pair's name before a position (ui-design §已標記清單的列, §三元組列):
 * cut with 「…」 where it has no room, whole in the DOM; the small title above
 * the text shows it in full.
 */
export function ItemName({ name, place }: ItemNameProps) {
  return <span className={cn("truncate text-(length:--text-label)", PLACES[place])}>{name}</span>;
}
