/**
 * The gallery sections of the two overlay primitives workspace-tabs adds
 * (design D11, task 1.2): Popover, one button that opens a sample popover, and
 * Toast, one trigger per declared variant that shows a real toast. Kept apart
 * from dev-gallery-page.tsx so that page stays under its size ceiling
 * (eslint.config.js NAMED_EXEMPTIONS).
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Toast,
  ToastProvider,
  ToastViewport,
  toastVariantValues,
  type ToastVariant,
} from "@/components/ui/toast";

import { GallerySection } from "./gallery-section";
import { catalogEntries, galleryItem, variantCatalog } from "./variant-catalog";

const NAMESPACE = "devGallery";

/** The Popover section: one button that opens a sample popover anchored beside it. */
export function PopoverSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection id="popover" title={t("sections.popover")} meta={t("popover.meta")}>
      {catalogEntries(variantCatalog.popover.sample).map(([sample]) => (
        <div key={sample} data-gallery-item={galleryItem("popover", "sample", sample)}>
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="outline">
                {t("popover.open")}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" aria-labelledby={`popover-${sample}-title`}>
              <p id={`popover-${sample}-title`} className="font-semibold">
                {t("popover.title")}
              </p>
              <p className="text-(length:--text-caption) text-muted-foreground">
                {t("popover.body")}
              </p>
            </PopoverContent>
          </Popover>
        </div>
      ))}
    </GallerySection>
  );
}

/** The toast on show: its variant, and a fresh key so it replaces the previous one. */
interface ShownToast {
  /** Which variant was triggered. */
  variant: ToastVariant;
  /** Grows with every trigger; a new key makes Radix treat it as a new toast. */
  key: number;
}

/**
 * The Toast section: each declared variant once, as a trigger named by its
 * value. The section is its own one-toast host, the same shape as the shell's
 * host (design D11): it keeps only the toast on show, and a new trigger
 * replaces it.
 */
export function ToastSection() {
  const { t } = useTranslation(NAMESPACE);
  const [shown, setShown] = useState<ShownToast | null>(null);
  const demos = variantCatalog.toast.variant;

  return (
    <GallerySection
      id="toast"
      title={t("sections.toast")}
      meta={t("count.variants", { n: toastVariantValues.length })}
      className="flex-row flex-wrap gap-(--space-sm)"
    >
      <ToastProvider>
        {catalogEntries(demos).map(([variant]) => (
          <Button
            key={variant}
            type="button"
            variant="outline"
            data-gallery-item={galleryItem("toast", "variant", variant)}
            onClick={() => {
              setShown((previous) => ({ variant, key: (previous?.key ?? 0) + 1 }));
            }}
          >
            {variant}
          </Button>
        ))}
        {shown === null ? null : (
          <Toast
            key={shown.key}
            variant={shown.variant}
            message={t("toast.sample", {
              variant: shown.variant,
              message: t(demos[shown.variant].sampleKey),
            })}
            description={t("toast.description")}
            onOpenChange={(open) => {
              if (!open) setShown(null);
            }}
          />
        )}
        <ToastViewport />
      </ToastProvider>
    </GallerySection>
  );
}
