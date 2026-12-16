/**
 * The gallery sections of the primitives user-management adds (design D11,
 * task 6.1): Sheet from each side, and one working sample each of Content
 * Tabs, List Toolbar, Data Table and Pagination. Kept apart from
 * dev-gallery-page.tsx so that page stays under its size ceiling
 * (eslint.config.js NAMED_EXEMPTIONS).
 */
import { useState } from "react";
import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { ContentTab, ContentTabButton, ContentTabs } from "@/components/ui/content-tabs";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import {
  ListToolbar,
  ListToolbarActions,
  ListToolbarSearch,
  NativeSelect,
} from "@/components/ui/list-toolbar";
import { Pagination, PaginationControls, PaginationInfo } from "@/components/ui/pagination";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  sheetSideValues,
} from "@/components/ui/sheet";

import { GallerySection } from "./gallery-section";
import { BreadcrumbSection } from "./navigation-sections";
import {
  catalogEntries,
  contentTabsSampleValues,
  galleryItem,
  variantCatalog,
} from "./variant-catalog";

const NAMESPACE = "devGallery";

/** The Sheet section: one trigger per declared side, named by the side. */
export function SheetSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection
      id="sheet"
      title={t("sections.sheet")}
      meta={sheetSideValues.join(" · ")}
      className="flex-row flex-wrap gap-(--space-sm)"
    >
      {catalogEntries(variantCatalog.sheet.side).map(([side]) => (
        <div key={side} data-gallery-item={galleryItem("sheet", "side", side)}>
          <Sheet>
            <SheetTrigger asChild>
              <Button type="button" variant="outline">
                {side}
              </Button>
            </SheetTrigger>
            <SheetContent side={side} closeLabel={t("sheet.close")}>
              <SheetHeader>
                <SheetTitle>{t("sheet.title")}</SheetTitle>
                <SheetDescription>{t("sheet.description")}</SheetDescription>
              </SheetHeader>
              <SheetBody className="text-(length:--text-caption)">{t("sheet.body")}</SheetBody>
            </SheetContent>
          </Sheet>
        </div>
      ))}
    </GallerySection>
  );
}

/** The Content Tabs section: a link row and a button group, each of two tabs, the first current. */
export function ContentTabsSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection
      id="content-tabs"
      title={t("sections.content-tabs")}
      meta={t("count.samples", { n: contentTabsSampleValues.length })}
    >
      {catalogEntries(variantCatalog.contentTabs.sample).map(([sample]) => (
        <div key={sample} data-gallery-item={galleryItem("content-tabs", "sample", sample)}>
          {sample === "links" ? <LinkTabsSample /> : <ButtonTabsSample />}
        </div>
      ))}
    </GallerySection>
  );
}

/** Two link tabs, the first current. */
function LinkTabsSample() {
  const { t } = useTranslation(NAMESPACE);
  return (
    <ContentTabs aria-label={t("contentTabs.label")}>
      <ContentTab active href="#content-tabs">
        {t("contentTabs.first")}
      </ContentTab>
      <ContentTab href="#content-tabs">{t("contentTabs.second")}</ContentTab>
    </ContentTabs>
  );
}

/** Two button tabs that switch in place; the first starts current. */
function ButtonTabsSample() {
  const { t } = useTranslation(NAMESPACE);
  const [current, setCurrent] = useState<"first" | "second">("first");
  return (
    <ContentTabs kind="buttons" aria-label={t("contentTabs.buttonLabel")}>
      {(["first", "second"] as const).map((tab) => (
        <ContentTabButton
          key={tab}
          active={tab === current}
          onClick={() => {
            setCurrent(tab);
          }}
        >
          {t(`contentTabs.${tab}`)}
        </ContentTabButton>
      ))}
    </ContentTabs>
  );
}

/** The List Toolbar section: a search box, one select and an action at the end. */
export function ListToolbarSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection
      id="list-toolbar"
      title={t("sections.list-toolbar")}
      meta={t("listToolbar.meta")}
    >
      {catalogEntries(variantCatalog.listToolbar.sample).map(([sample]) => (
        <ListToolbar key={sample} data-gallery-item={galleryItem("list-toolbar", "sample", sample)}>
          <ListToolbarSearch
            aria-label={t("listToolbar.search")}
            placeholder={t("listToolbar.placeholder")}
          />
          <NativeSelect aria-label={t("listToolbar.select")} defaultValue="">
            <option value="">{t("listToolbar.all")}</option>
            <option value="one">{t("listToolbar.option")}</option>
          </NativeSelect>
          <ListToolbarActions>
            <Button type="button">
              <Plus aria-hidden="true" />
              {t("listToolbar.action")}
            </Button>
          </ListToolbarActions>
        </ListToolbar>
      ))}
    </GallerySection>
  );
}

/** The Data Table section: two rows in the scroll region, the second column muted. */
export function DataTableSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection id="data-table" title={t("sections.data-table")} meta={t("dataTable.meta")}>
      {catalogEntries(variantCatalog.dataTable.sample).map(([sample]) => (
        <div
          key={sample}
          data-gallery-item={galleryItem("data-table", "sample", sample)}
          className="overflow-hidden rounded-lg border border-border bg-card"
        >
          <DataTable label={t("dataTable.label")}>
            <DataTableHeader>
              <DataTableRow>
                <DataTableHead>{t("dataTable.name")}</DataTableHead>
                <DataTableHead>{t("dataTable.email")}</DataTableHead>
              </DataTableRow>
            </DataTableHeader>
            <DataTableBody>
              {["a", "b"].map((row) => (
                <DataTableRow key={row}>
                  <DataTableCell className="font-semibold">
                    {t(`dataTable.rows.${row}.name`)}
                  </DataTableCell>
                  <DataTableCell muted>{t(`dataTable.rows.${row}.email`)}</DataTableCell>
                </DataTableRow>
              ))}
            </DataTableBody>
          </DataTable>
        </div>
      ))}
    </GallerySection>
  );
}

/** The Pagination section: a working pager over seven pages with the page-size select. */
export function PaginationSection() {
  const { t } = useTranslation(NAMESPACE);
  const [page, setPage] = useState(1);
  const pageCount = 7;

  return (
    <GallerySection id="pagination" title={t("sections.pagination")} meta={t("pagination.meta")}>
      {catalogEntries(variantCatalog.pagination.sample).map(([sample]) => (
        <div
          key={sample}
          data-gallery-item={galleryItem("pagination", "sample", sample)}
          className="rounded-lg border border-border bg-card"
        >
          <Pagination aria-label={t("pagination.label")}>
            <PaginationInfo>
              <span>{t("pagination.info", { page, pageCount })}</span>
              <NativeSelect aria-label={t("pagination.pageSize")} size="sm" defaultValue="20">
                {[20, 50, 100].map((size) => (
                  <option key={size} value={size}>
                    {t("pagination.option", { size })}
                  </option>
                ))}
              </NativeSelect>
            </PaginationInfo>
            <PaginationControls
              page={page}
              pageCount={pageCount}
              onPageChange={setPage}
              previousLabel={t("pagination.previous")}
              nextLabel={t("pagination.next")}
            />
          </Pagination>
        </div>
      ))}
    </GallerySection>
  );
}

/**
 * The five sections above in page order, after Skeleton · Empty, with
 * Breadcrumb between Sheet and Content Tabs.
 */
export function ListPrimitiveSections() {
  return (
    <>
      <SheetSection />
      <BreadcrumbSection />
      <ContentTabsSection />
      <ListToolbarSection />
      <DataTableSection />
      <PaginationSection />
    </>
  );
}
