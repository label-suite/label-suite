/**
 * The gallery's samples of the shared list controls (list-controls design D7):
 * the List Filter and Sortable Table Head sections, and the two toolbars that
 * hold them. Each works on fixed text; nothing is asked of the backend, and the
 * rows of the table do not move.
 */
import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { DateRangeFilter, type DateRange } from "@/components/list-controls/date-range-filter";
import { ListSorting, type SortColumn } from "@/components/list-controls/list-sorting";
import type { FilterOption } from "@/components/list-controls/option-panel";
import { PeopleFilter } from "@/components/list-controls/people-filter";
import { SingleFilter } from "@/components/list-controls/single-filter";
import { SortMenu } from "@/components/list-controls/sort-menu";
import { SortableHead } from "@/components/list-controls/sortable-head";
import { Button } from "@/components/ui/button";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import { ListToolbar, ListToolbarClear, ListToolbarSearch } from "@/components/ui/list-toolbar";
import type { ListSort } from "@/lib/list-sort";

import { GallerySection } from "./gallery-section";
import {
  catalogEntries,
  galleryItem,
  variantCatalog,
  type ListFilterSample,
  type ListToolbarSample,
} from "./variant-catalog";

const NAMESPACE = "devGallery";

const PEOPLE: readonly FilterOption[] = [
  { value: "a", label: "丁語彤" },
  { value: "b", label: "林佳蓉" },
  { value: "c", label: "王柏翰" },
];

/** What the calendar takes for today, so the sample looks the same every day. */
const TODAY = "2026-12-20";

const ROWS = [
  { key: "a", status: "draft", updated: "2026-12-20" },
  { key: "b", status: "trial", updated: "2026-12-16" },
  { key: "c", status: "iaa", updated: "2026-12-07" },
] as const;

/** The three statuses of the samples. */
function statusOptions(t: TFunction<typeof NAMESPACE>): FilterOption[] {
  return ["draft", "trial", "iaa"].map((value) => ({
    value,
    label: t(`listControls.statuses.${value}`),
  }));
}

/** The two columns of the samples that can be sorted. */
function sortColumns(t: TFunction<typeof NAMESPACE>): SortColumn[] {
  return [
    { key: "name", label: t("listControls.taskName"), kind: "name" },
    { key: "updatedAt", label: t("listControls.updated"), kind: "date" },
  ];
}

/** Props of {@link StatusSample}. */
interface StatusSampleProps {
  /** What is chosen at first. */
  initial: string | null;
  /** No option is known. */
  empty?: boolean;
}

/** A filter of one choice. */
function StatusSample({ initial, empty = false }: StatusSampleProps) {
  const { t } = useTranslation(NAMESPACE);
  const [value, setValue] = useState(initial);
  return (
    <SingleFilter
      label={t("listControls.status")}
      options={empty ? [] : statusOptions(t)}
      value={value}
      onChange={setValue}
    />
  );
}

/** A filter of several people, two of the three chosen. */
function PeopleSample() {
  const { t } = useTranslation(NAMESPACE);
  const [value, setValue] = useState<readonly string[]>(["a", "b"]);
  return (
    <PeopleFilter
      label={t("listControls.annotator")}
      options={PEOPLE}
      value={value}
      onChange={setValue}
    />
  );
}

/** A filter of a range of days. */
function DateRangeSample() {
  const { t } = useTranslation(NAMESPACE);
  const [value, setValue] = useState<DateRange>({ from: "2026-12-07", to: "2026-12-16" });
  return (
    <DateRangeFilter
      label={t("listControls.date")}
      value={value}
      onChange={setValue}
      today={TODAY}
    />
  );
}

const FILTERS: Record<ListFilterSample, React.ReactNode> = {
  unset: <StatusSample initial={null} />,
  set: <StatusSample initial="trial" />,
  missing: <StatusSample initial="archived" />,
  disabled: <StatusSample initial={null} empty />,
  people: <PeopleSample />,
  dateRange: <DateRangeSample />,
};

/** The List Filter section: every kind and state of the filter button, each under its name. */
export function ListFilterSection() {
  const { t } = useTranslation(NAMESPACE);
  const samples = catalogEntries(variantCatalog.listFilter.sample);
  return (
    <GallerySection
      id="list-filter"
      title={t("sections.list-filter")}
      meta={t("count.samples", { n: samples.length })}
      className="flex-row flex-wrap"
    >
      {samples.map(([sample]) => (
        <div
          key={sample}
          data-gallery-item={galleryItem("list-filter", "sample", sample)}
          className="flex max-w-full flex-col items-start gap-(--space-xs)"
        >
          <span className="text-(length:--text-label) text-muted-foreground">{sample}</span>
          {FILTERS[sample]}
        </div>
      ))}
    </GallerySection>
  );
}

/** The Sortable Table Head section: a table sorted by its date, whose rows stay where they are. */
export function SortHeadSection() {
  const { t } = useTranslation(NAMESPACE);
  const [sort, setSort] = useState<ListSort>({ column: "updatedAt", direction: "desc" });
  return (
    <GallerySection
      id="sort-head"
      title={t("sections.sort-head")}
      meta={t("listControls.sortMeta")}
    >
      {catalogEntries(variantCatalog.sortHead.sample).map(([sample]) => (
        <div
          key={sample}
          data-gallery-item={galleryItem("sort-head", "sample", sample)}
          className="overflow-hidden rounded-lg border border-border bg-card"
        >
          <ListSorting columns={sortColumns(t)} sort={sort} onSort={setSort}>
            <DataTable label={t("listControls.table")} sortable>
              <DataTableHeader>
                <DataTableRow>
                  <SortableHead column="name" />
                  <DataTableHead>{t("listControls.status")}</DataTableHead>
                  <SortableHead column="updatedAt" />
                </DataTableRow>
              </DataTableHeader>
              <DataTableBody>
                {ROWS.map((row) => (
                  <DataTableRow key={row.key}>
                    <DataTableCell className="font-semibold">
                      {t(`listControls.rows.${row.key}`)}
                    </DataTableCell>
                    <DataTableCell>{t(`listControls.statuses.${row.status}`)}</DataTableCell>
                    <DataTableCell muted>{row.updated}</DataTableCell>
                  </DataTableRow>
                ))}
              </DataTableBody>
            </DataTable>
          </ListSorting>
        </div>
      ))}
    </GallerySection>
  );
}

/** Props of {@link FilterToolbarSample}. */
export interface FilterToolbarSampleProps {
  /** Which of the two toolbars. */
  sample: Exclude<ListToolbarSample, "filters">;
}

/** The toolbar of the filter buttons, or the row with nothing but the phone's sort button. */
export function FilterToolbarSample({ sample }: FilterToolbarSampleProps) {
  const { t } = useTranslation(NAMESPACE);
  const [status, setStatus] = useState<string | null>("trial");
  const [sort, setSort] = useState<ListSort>({ column: "updatedAt", direction: "desc" });
  const search = useRef<HTMLInputElement>(null);
  return (
    <div data-gallery-item={galleryItem("list-toolbar", "sample", sample)}>
      <ListSorting columns={sortColumns(t)} sort={sort} onSort={setSort}>
        {sample === "sortOnly" ? (
          <>
            <p className="mb-(--space-xs) text-(length:--text-label) text-muted-foreground">
              {t("listControls.phoneOnly")}
            </p>
            <ListToolbar layout="sort-only">
              <SortMenu />
            </ListToolbar>
          </>
        ) : (
          <ListToolbar layout="filters">
            <SingleFilter
              label={t("listControls.status")}
              options={statusOptions(t)}
              value={status}
              onChange={setStatus}
            />
            <SortMenu />
            {status === null ? null : (
              <ListToolbarClear
                onClick={() => {
                  setStatus(null);
                  search.current?.focus();
                }}
              >
                {t("listControls.clear")}
              </ListToolbarClear>
            )}
            <ListToolbarSearch
              ref={search}
              aria-label={t("listControls.search")}
              placeholder={t("listControls.placeholder")}
            />
            <Button type="button" variant="cta">
              <Plus aria-hidden="true" />
              {t("listControls.action")}
            </Button>
          </ListToolbar>
        )}
      </ListSorting>
    </div>
  );
}
