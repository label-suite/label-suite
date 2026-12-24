import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { useTranslation } from "react-i18next";

import { DataTableHead } from "@/components/ui/data-table";
import { cn } from "@/lib/utils";

import { useSorting } from "./sorting-context";
import { directionKey, firstDirection } from "./words";

/** Props of {@link SortableHead}. */
export interface SortableHeadProps {
  /** The key of its column, one of the ListSorting around. */
  column: string;
}

/**
 * The head of a column that can be sorted (spec 03-01 §表頭排序): a button
 * that sorts by the column first, and turns the direction when it is sorted by
 * it already.
 */
export function SortableHead({ column: key }: SortableHeadProps) {
  const { t } = useTranslation("listControls");
  const { columns, sort, choose } = useSorting();
  const column = columns.find((each) => each.key === key);
  if (column === undefined) throw new Error(`ListSorting has no column "${key}".`);

  const direction = sort.column === key ? sort.direction : undefined;
  const Icon = direction === undefined ? ChevronsUpDown : direction === "asc" ? ArrowUp : ArrowDown;
  const said = { asc: "ascending", desc: "descending" } as const;
  return (
    <DataTableHead aria-sort={direction && said[direction]}>
      <button
        type="button"
        title={t(direction === undefined ? "clickToSort" : directionKey(column.kind, direction))}
        onClick={(event) => {
          // Safari gives a button pressed with the mouse no focus; the next key belongs here.
          event.currentTarget.focus({ preventScroll: true });
          const turned = direction === "asc" ? "desc" : "asc";
          choose({
            column: key,
            direction: direction === undefined ? firstDirection(column.kind) : turned,
          });
        }}
        className={cn(
          "-ml-2 inline-flex cursor-pointer items-center gap-1.25 rounded-(--radius-sm) px-2 py-1.5 font-semibold whitespace-nowrap outline-none hover:bg-muted focus-visible:relative focus-visible:z-(--z-raised) focus-visible:ring-[3px] focus-visible:ring-ring/45",
          direction === undefined ? "hover:text-foreground" : "text-primary",
        )}
      >
        {column.label}
        <Icon
          aria-hidden="true"
          className={cn("size-3.5 shrink-0", direction === undefined && "opacity-75")}
        />
      </button>
    </DataTableHead>
  );
}
