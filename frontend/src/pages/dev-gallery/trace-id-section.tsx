/**
 * The gallery's 追蹤碼 section (error-trace-id design D10; ui-design §元件樹 ›
 * 元件展示頁): the shared TraceIdLine inside each error presentation that
 * draws it, and a 64-character id that has to wrap. The sentences are the
 * gallery's own sample text and the ids are fixed sample values. As in the
 * Alert section, the samples are notes, not live alerts, so opening the page
 * announces nothing. The toast sample draws its viewport only while its toast
 * is open, so the page keeps one notification region for the Toast section.
 * Kept apart from dev-gallery-page.tsx so that page stays under its size
 * ceiling. No sample takes focus on arrival.
 */
import { CircleAlert, RefreshCw } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { TraceIdLine } from "@/components/trace-id-line";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Toast, ToastProvider, ToastViewport } from "@/components/ui/toast";

import { BlockedSection } from "./blocked-section";
import { GallerySection } from "./gallery-section";
import { RulingSection } from "./ruling-section";
import {
  galleryItem,
  traceIdLongSample,
  traceIdSample,
  traceIdSampleValues,
  type TraceIdSample,
} from "./variant-catalog";

const NAMESPACE = "devGallery";

/** Props of {@link TraceIdSampleItem}. */
interface TraceIdSampleItemProps {
  /** Which presentation to show. */
  sample: TraceIdSample;
}

/** Props of {@link BannerSample}. */
interface BannerSampleProps {
  /** The banner's sample sentence, already translated. */
  sentence: string;
  /** The sample trace id drawn under it. */
  traceId: string;
}

/** The form error banner: the sentence, then the line (ui-design A). */
function BannerSample({ sentence, traceId }: BannerSampleProps) {
  return (
    <Alert variant="error" role="note">
      <CircleAlert aria-hidden="true" />
      <AlertDescription>
        {sentence}
        <TraceIdLine traceId={traceId} />
      </AlertDescription>
    </Alert>
  );
}

/** The block load failure: sentence and line on the left, 重試 on the right (ui-design B). */
function BlockSample() {
  const { t } = useTranslation(NAMESPACE);
  return (
    <Alert variant="error" role="note" className="items-center">
      <CircleAlert aria-hidden="true" />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-(--space-sm)">
        <div className="flex min-w-0 flex-col gap-(--space-xs)">
          <span>{t("traceId.block")}</span>
          <TraceIdLine traceId={traceIdSample} />
        </div>
        <Button type="button" variant="outline" size="sm">
          <RefreshCw aria-hidden="true" />
          {t("traceId.retry")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** The section error message inside a card (ui-design C). */
function FieldSample() {
  const { t } = useTranslation(NAMESPACE);
  return (
    <Card className="px-(--space-lg)">
      <div role="note" className="grid justify-items-start gap-(--space-xs)">
        <p className="text-(length:--text-label) text-error">{t("traceId.field")}</p>
        <TraceIdLine traceId={traceIdSample} />
      </div>
    </Card>
  );
}

/** The error toast: an open button, the toast appearing with the line as its last row (ui-design D). */
function ToastSample() {
  const { t } = useTranslation(NAMESPACE);
  const [key, setKey] = useState<number | null>(null);
  return (
    <ToastProvider>
      <div>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setKey((previous) => (previous ?? 0) + 1);
          }}
        >
          {t("traceId.open")}
        </Button>
      </div>
      {key === null ? null : (
        <Toast
          key={key}
          variant="error"
          message={t("traceId.toastTitle")}
          description={t("traceId.toastDescription")}
          trace={<TraceIdLine traceId={traceIdSample} />}
          onOpenChange={(open) => {
            if (!open) setKey(null);
          }}
        />
      )}
      {key === null ? null : <ToastViewport />}
    </ToastProvider>
  );
}

/** One sample, marked for the completeness test. */
function TraceIdSampleItem({ sample }: TraceIdSampleItemProps) {
  const { t } = useTranslation(NAMESPACE);
  return (
    <div data-gallery-item={galleryItem("trace-id-line", "context", sample)} className="min-w-0">
      {sample === "banner" ? (
        <BannerSample sentence={t("traceId.banner")} traceId={traceIdSample} />
      ) : null}
      {sample === "block" ? <BlockSample /> : null}
      {sample === "field" ? <FieldSample /> : null}
      {sample === "toast" ? <ToastSample /> : null}
      {sample === "longId" ? (
        <BannerSample sentence={t("traceId.longId")} traceId={traceIdLongSample} />
      ) : null}
    </div>
  );
}

/** The 追蹤碼 section; its count comes from the declared samples. */
export function TraceIdSection() {
  const { t } = useTranslation(NAMESPACE);

  return (
    <GallerySection
      id="trace-id"
      title={t("sections.trace-id")}
      meta={t("count.samples", { n: traceIdSampleValues.length })}
    >
      {traceIdSampleValues.map((sample) => (
        <TraceIdSampleItem key={sample} sample={sample} />
      ))}
    </GallerySection>
  );
}

/**
 * The sections for shared components outside components/ui/, in page order:
 * 裁定, 無權限與找不到, then 追蹤碼. One element on the page, so
 * dev-gallery-page.tsx stays within its size ceiling.
 */
export function SharedComponentSections() {
  return (
    <>
      <RulingSection />
      <BlockedSection />
      <TraceIdSection />
    </>
  );
}
