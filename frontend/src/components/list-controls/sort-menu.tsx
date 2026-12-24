import { ArrowUpDown } from "lucide-react";
import { useTranslation } from "react-i18next";

import { isSameSort, sortValue, type ListSort } from "@/lib/list-sort";

import { FilterPanel } from "./filter-panel";
import { OptionPanel } from "./option-panel";
import { useSorting, type SortColumn } from "./sorting-context";
import { directionKey, firstDirection } from "./words";

/** Both directions of every column, each starting with the one its head gives first. */
function choicesOf(columns: readonly SortColumn[]): { column: SortColumn; sort: ListSort }[] {
  return columns.flatMap((column) => {
    const first = firstDirection(column.kind);
    return ([first, first === "asc" ? "desc" : "asc"] as const).map((direction) => ({
      column,
      sort: { column: column.key, direction },
    }));
  });
}

/**
 * The sort button of a phone, in place of the table head it would have to
 * scroll to (spec 03-01 §表頭排序 7); not there from 768px. It stands inside a
 * ListSorting.
 */
export function SortMenu() {
  const { t } = useTranslation("listControls");
  const { columns, sort, choose } = useSorting();
  const choices = choicesOf(columns).map(({ column, sort: choice }) => ({
    sort: choice,
    value: sortValue(choice),
    label: t("named", {
      label: column.label,
      value: t(directionKey(column.kind, choice.direction)),
    }),
  }));
  const current = choices.find((choice) => isSameSort(choice.sort, sort))?.label ?? t("sort");
  return (
    <FilterPanel
      role="listbox"
      label={t("sort")}
      wrapperClassName="md:hidden"
      trigger={{
        text: current,
        name: t("sortNamed", { sort: current }),
        icon: ArrowUpDown,
        slot: "sort-menu-trigger",
      }}
    >
      {(close) => (
        <OptionPanel
          options={choices}
          isChosen={(value) => value === sortValue(sort)}
          onPick={(value) => {
            close();
            const picked = choices.find((choice) => choice.value === value);
            if (picked !== undefined) choose(picked.sort);
          }}
        />
      )}
    </FilterPanel>
  );
}
