/**
 * The gallery samples of the four primitives task-new-output-settings adds
 * (design D7, task 2.5): Color Dot, Accordion and Tooltip get a section each,
 * and Textarea a sample inside the Input section (input.md's
 * `.input-textarea` is the multi-line form of Input). Fixed text only; nothing
 * is fetched. Kept apart from dev-gallery-page.tsx so that page stays under its
 * size ceiling (eslint.config.js NAMED_EXEMPTIONS).
 */
import { useId } from "react";
import { useTranslation } from "react-i18next";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { ColorDot } from "@/components/ui/color-dot";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipAnchor, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { GallerySection } from "./gallery-section";
import { catalogEntries, galleryItem, type TooltipSample, variantCatalog } from "./variant-catalog";

const NAMESPACE = "devGallery";

/**
 * The sample colour: the first entity colour of the data palette, read as a
 * variable so the dark theme swaps it, the way a feature passes it.
 */
const SAMPLE_COLOUR = "var(--data-entity-1)";

/** The Textarea sample for the Input section: a multi-line field named by its Label. */
export function TextareaSample() {
  const { t } = useTranslation(NAMESPACE);
  const fieldId = useId();

  return (
    <>
      {catalogEntries(variantCatalog.textarea.sample).map(([sample, demo]) => (
        <div
          key={sample}
          data-gallery-item={galleryItem("textarea", "sample", sample)}
          className="flex flex-col gap-(--space-sm) md:col-span-3"
        >
          <Label htmlFor={fieldId}>{t(demo.labelKey ?? sample)}</Label>
          <Textarea id={fieldId} placeholder={t("textarea.placeholder")} />
        </div>
      ))}
    </>
  );
}

/** The Color Dot section: one dot in the sample colour, beside the name it marks. */
export function ColorDotSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection id="color-dot" title={t("sections.color-dot")} meta={t("colorDot.meta")}>
      {catalogEntries(variantCatalog.colorDot.sample).map(([sample]) => (
        <div
          key={sample}
          data-gallery-item={galleryItem("color-dot", "sample", sample)}
          className="flex items-center gap-(--space-sm) text-(length:--text-caption)"
        >
          <ColorDot color={SAMPLE_COLOUR} />
          <span>{t("colorDot.name")}</span>
        </div>
      ))}
    </GallerySection>
  );
}

/** The Accordion section: two panels, both closed, that open independently. */
export function AccordionSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection id="accordion" title={t("sections.accordion")} meta={t("accordion.meta")}>
      {catalogEntries(variantCatalog.accordion.sample).map(([sample]) => (
        <div key={sample} data-gallery-item={galleryItem("accordion", "sample", sample)}>
          <Accordion>
            {(["first", "second"] as const).map((panel) => (
              <AccordionItem key={panel} value={panel}>
                <AccordionTrigger>{t(`accordion.${panel}.title`)}</AccordionTrigger>
                <AccordionContent className="text-(length:--text-caption) text-muted-foreground">
                  {t(`accordion.${panel}.body`)}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      ))}
    </GallerySection>
  );
}

/** The "?" help sample: a field label with the round help button beside it. */
function TooltipHelpSample() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <>
      <span>{t("tooltip.field")}</span>
      <Tooltip>
        <TooltipTrigger aria-label={t("tooltip.trigger")}>?</TooltipTrigger>
        <TooltipContent>{t("tooltip.body")}</TooltipContent>
      </Tooltip>
    </>
  );
}

/**
 * The nav-hint sample: a disabled navigation item wrapped in the unstyled
 * anchor. It describes itself through a visually hidden sentence, and the
 * bubble to its right repeats that sentence hidden from assistive technology.
 */
function TooltipNavHintSample() {
  const { t } = useTranslation(NAMESPACE);
  const hintId = useId();

  return (
    <Tooltip>
      <TooltipAnchor describedByBubble={false}>
        <span
          role="link"
          aria-disabled="true"
          tabIndex={0}
          aria-label={t("tooltip.navItem")}
          aria-describedby={hintId}
          className="cursor-not-allowed rounded-(--radius-md) px-(--space-sm) py-(--space-xs) text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          <span className="opacity-40">{t("tooltip.navItem")}</span>
          <span id={hintId} className="sr-only">
            {t("tooltip.navHint")}
          </span>
        </span>
      </TooltipAnchor>
      <TooltipContent variant="navHint" side="right">
        {t("tooltip.navHint")}
      </TooltipContent>
    </Tooltip>
  );
}

/** Each Tooltip sample, by its catalog value. */
const TOOLTIP_SAMPLES = {
  help: TooltipHelpSample,
  navHint: TooltipNavHintSample,
} satisfies Record<TooltipSample, () => React.JSX.Element>;

/** The Tooltip section: the "?" help sample, then the nav-hint sample. */
export function TooltipSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection id="tooltip" title={t("sections.tooltip")} meta={t("tooltip.meta")}>
      {catalogEntries(variantCatalog.tooltip.sample).map(([sample]) => {
        const Sample = TOOLTIP_SAMPLES[sample];
        return (
          <div
            key={sample}
            data-gallery-item={galleryItem("tooltip", "sample", sample)}
            className="flex items-center gap-(--space-xs) pt-(--space-xl) text-(length:--text-caption) font-medium"
          >
            <Sample />
          </div>
        );
      })}
    </GallerySection>
  );
}
