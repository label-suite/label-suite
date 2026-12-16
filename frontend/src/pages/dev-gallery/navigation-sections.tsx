/**
 * The gallery sections of the navigation primitives (task-detail-overview
 * design D9): one Breadcrumb trail of a link, the separator `/` and a fixed
 * 36-character current page that truncates on a narrow screen; and Content
 * Tabs as a link row, a button group (role-settings design D13) and a link
 * row with arrow-key navigation. Fixed text only; nothing is fetched. Kept
 * apart from dev-gallery-page.tsx and list-sections.tsx so both stay under
 * their size ceiling.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { ContentTab, ContentTabButton, ContentTabs } from "@/components/ui/content-tabs";

import { GallerySection } from "./gallery-section";
import {
  breadcrumbSampleIdentifier,
  catalogEntries,
  contentTabsSampleValues,
  galleryItem,
  variantCatalog,
} from "./variant-catalog";

const NAMESPACE = "devGallery";

/** The Breadcrumb section: an upper level, the separator and the current page. */
export function BreadcrumbSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection id="breadcrumb" title={t("sections.breadcrumb")} meta={t("breadcrumb.meta")}>
      {catalogEntries(variantCatalog.breadcrumb.sample).map(([sample]) => (
        <div key={sample} data-gallery-item={galleryItem("breadcrumb", "sample", sample)}>
          <Breadcrumb aria-label={t("breadcrumb.label")}>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink href="#breadcrumb">{t("breadcrumb.parent")}</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator>/</BreadcrumbSeparator>
              <BreadcrumbItem>
                <BreadcrumbPage>{breadcrumbSampleIdentifier}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </div>
      ))}
    </GallerySection>
  );
}

/**
 * The Content Tabs section: a link row and a button group, each of two tabs,
 * the first current, then a link row of three that the arrow keys move along.
 */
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
          {sample === "links" ? <LinkTabsSample /> : null}
          {sample === "buttons" ? <ButtonTabsSample /> : null}
          {sample === "arrowKeys" ? <ArrowKeyTabsSample /> : null}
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

const ARROW_TABS = ["first", "second", "third"] as const;

/** Three link tabs with arrow-key navigation; a click or an arrow selects in place. */
function ArrowKeyTabsSample() {
  const { t } = useTranslation(NAMESPACE);
  const [current, setCurrent] = useState<(typeof ARROW_TABS)[number]>("first");
  return (
    <ContentTabs arrowKeys aria-label={t("contentTabs.arrowLabel")}>
      {ARROW_TABS.map((tab) => (
        <ContentTab
          key={tab}
          href="#content-tabs"
          active={tab === current}
          onClick={(event) => {
            event.preventDefault();
            setCurrent(tab);
          }}
        >
          {t(`contentTabs.${tab}`)}
        </ContentTab>
      ))}
    </ContentTabs>
  );
}
