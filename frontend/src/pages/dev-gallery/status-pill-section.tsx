import { useTranslation } from "react-i18next";

import { StatusPill, statusPillToneValues } from "@/components/ui/status-pill";

import { GallerySection } from "./gallery-section";
import { catalogEntries, galleryItem, variantCatalog } from "./variant-catalog";

/** The Status Pill section (annotator-list-view ui-design §元件樹): every tone, each with its name. */
export function StatusPillSection() {
  const { t } = useTranslation("devGallery");

  return (
    <GallerySection
      id="status-pill"
      title={t("sections.status-pill")}
      meta={t("count.tones", { n: statusPillToneValues.length })}
      className="flex-row flex-wrap gap-(--space-sm)"
    >
      {catalogEntries(variantCatalog.statusPill.tone).map(([tone]) => (
        <StatusPill
          key={tone}
          tone={tone}
          data-gallery-item={galleryItem("status-pill", "tone", tone)}
        >
          {tone}
        </StatusPill>
      ))}
    </GallerySection>
  );
}
