/**
 * The gallery's 裁定 section (annotation-arbitration tasks 7.1): what a ruling
 * is made with, from `components/ruling/`, with fixed sample text. An item can
 * be chosen on; the sentence for choices that do not fit is an alert, so it only
 * comes with a press and opening the page announces nothing.
 */
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { LeavingRelations } from "@/components/ruling/leaving-relations";
import { ReasonAudienceNote } from "@/components/ruling/reason-audience-note";
import { RuledRows } from "@/components/ruling/ruled-rows";
import { RulingItem } from "@/components/ruling/ruling-item";
import type { RulingChoice } from "@/lib/final-answer";

import { GallerySection } from "./gallery-section";
import { galleryItem, rulingSampleValues, type RulingSample } from "./variant-catalog";

const NAMESPACE = "devGallery";

/** One item; where `misfits`, a choice of the reviewer's side does not fit. */
function ItemSample({ misfits }: { misfits: boolean }) {
  const { t } = useTranslation([NAMESPACE, "common"]);
  const [choice, setChoice] = useState<RulingChoice | null>(null);
  const [reason, setReason] = useState("");
  return (
    <RulingItem
      index={0}
      name={t("ruling.entity")}
      annotator={t("ruling.mark")}
      reviewer={t("ruling.absent", { ns: "common" })}
      reviewerReason={misfits ? "" : t("ruling.reason")}
      conflict={misfits && choice === "reviewer" ? t("ruling.overlapping") : null}
      choice={choice}
      reason={reason}
      onChoose={setChoice}
      onReason={setReason}
    />
  );
}

/** What each sample shows. */
function useSamples(): Record<RulingSample, ReactNode> {
  const { t } = useTranslation([NAMESPACE, "common"]);
  return {
    open: <ItemSample misfits={false} />,
    misfit: <ItemSample misfits />,
    audience: <ReasonAudienceNote id="gallery-ruling-audience" />,
    leaving: (
      <LeavingRelations
        relations={[t("ruling.triple")]}
        undecidableWith={[{ relation: t("ruling.relation"), entity: t("ruling.entities") }]}
      />
    ),
    ruled: (
      <RuledRows
        rows={[
          { name: t("ruling.entity"), value: t("ruling.mark"), basis: "arbitration_annotator" },
          { name: t("ruling.relation"), value: null, basis: null },
          { name: t("ruling.entity"), value: t("ruling.mark"), basis: "exception_custom" },
          { name: t("ruling.entity"), value: t("ruling.excluded", { ns: "common" }), basis: null },
        ]}
      />
    ),
  };
}

/** The 裁定 section; its count comes from the declared samples. */
export function RulingSection() {
  const { t } = useTranslation(NAMESPACE);
  const samples = useSamples();
  return (
    <GallerySection
      id="ruling"
      title={t("sections.ruling")}
      meta={t("count.samples", { n: rulingSampleValues.length })}
    >
      {rulingSampleValues.map((sample) => (
        <div key={sample} data-gallery-item={galleryItem("ruling", "sample", sample)}>
          {samples[sample]}
        </div>
      ))}
    </GallerySection>
  );
}
