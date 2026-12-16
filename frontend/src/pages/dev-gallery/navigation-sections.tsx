/**
 * The gallery sections of the navigation primitives task-detail-overview adds
 * (design D9): one Breadcrumb trail of a link, the separator `/` and a fixed
 * 36-character current page that truncates on a narrow screen. Fixed text
 * only; nothing is fetched. Kept apart from dev-gallery-page.tsx and
 * list-sections.tsx so both stay under their size ceiling.
 */
import { useTranslation } from "react-i18next";

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";

import { GallerySection } from "./gallery-section";
import {
  breadcrumbSampleIdentifier,
  catalogEntries,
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
