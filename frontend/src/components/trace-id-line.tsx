/**
 * The trace id line drawn under a generic error (error-trace-id design D2,
 * D6; ui-design §元件樹 › 共用元件 `TraceIdLine`). The form error banner, the
 * block load failure, the section error message and the error toast all use
 * this one component, so its wording and copy behaviour are defined once.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/** How long 「已複製」 stays on the button and in the status region (spec 07-01 Q26). */
const COPIED_MS = 2000;

/** The placeholder of `common:traceId.label` the id is drawn in place of. */
const TRACE_ID_PLACEHOLDER = "{{traceId}}";

/** Props of {@link TraceIdLine}. */
export interface TraceIdLineProps {
  /**
   * The failed request's trace id, already checked by the caller (`traceIdOf`
   * or `isTraceId`); `null` or an empty string draws nothing.
   */
  traceId: string | null;
}

/** One successful copy: which id it was for, and a fresh token per press. */
interface CopiedState {
  /** The id written to the clipboard. */
  traceId: string;
  /** A new object per press, so a second press restarts the timer. */
  press: number;
}

/**
 * Splits the translated label around the id, so the id sits in its own
 * element and a selection can take exactly the id (spec 07-01 S77).
 */
function useLabelParts(): readonly [string, string] {
  const { t } = useTranslation("common");
  const template = t("traceId.label", { skipInterpolation: true });
  const at = template.indexOf(TRACE_ID_PLACEHOLDER);
  if (at === -1) {
    return [template, ""];
  }
  return [template.slice(0, at), template.slice(at + TRACE_ID_PLACEHOLDER.length)];
}

/**
 * The browser's clipboard, or undefined where there is none. lib.dom types it
 * as always present, but an insecure origin has no clipboard at all; taking
 * the navigator as a partial lets the missing case be checked without a cast.
 */
function clipboardOf(navigator: Partial<Pick<Navigator, "clipboard">>): Clipboard | undefined {
  return navigator.clipboard;
}

/** Selects exactly the contents of `element`, for the user to copy by hand. */
function selectContents(element: HTMLElement | null): void {
  const selection = window.getSelection();
  if (element === null || selection === null) {
    return;
  }
  const range = document.createRange();
  range.selectNodeContents(element);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** Props of {@link CopyLabel} and {@link CopiedAnnouncement}. */
interface CopiedProps {
  /** A copy of the id on screen succeeded within the last 2000 ms. */
  copied: boolean;
}

/**
 * The button's visible 「複製」 or 「已複製」, hidden from assistive technology
 * (the button keeps its fixed name). Both labels also sit invisibly in the
 * same grid cell as pseudo-elements, so the button is as wide as the longer
 * of the two (Copy and Copied) and keeps its width when the label changes.
 */
function CopyLabel({ copied }: CopiedProps) {
  const { t } = useTranslation("common");
  return (
    <span
      aria-hidden="true"
      data-copy-label={t("traceId.copy")}
      data-copied-label={t("traceId.copied")}
      className="grid justify-items-center before:invisible before:[grid-area:1/1] before:content-[attr(data-copy-label)] after:invisible after:[grid-area:1/1] after:content-[attr(data-copied-label)]"
    >
      <span className="[grid-area:1/1]">{copied ? t("traceId.copied") : t("traceId.copy")}</span>
    </span>
  );
}

/**
 * The polite status region that says 「已複製」 once. It is portalled to the
 * document body, outside the alert banner or toast the line sits in, so a
 * copy never makes them read the error again (spec 07-01-S82).
 */
function CopiedAnnouncement({ copied }: CopiedProps) {
  const { t } = useTranslation("common");
  return createPortal(
    <span data-slot="trace-id-status" role="status" aria-live="polite" className="sr-only">
      {copied ? t("traceId.copied") : ""}
    </span>,
    document.body,
  );
}

/**
 * 「追蹤碼：{traceId}」 in the secondary text colour, a 「複製」 button whose
 * accessible name is fixed to 「複製追蹤碼」, and a visually hidden polite
 * status region. A successful copy shows and announces 「已複製」 for 2000 ms;
 * a refused or missing clipboard selects the id instead and says nothing.
 * Focus stays on the button either way, and the line never takes focus when
 * it appears.
 *
 * The line sits inside live containers (an alert banner, a toast), so the one
 * announcement is kept out of them: the status region is portalled to the
 * document body, and the button's visible 「複製／已複製」 is aria-hidden, so a
 * copy never changes the container's accessible text and the error is not
 * read again (spec 07-01-S82). Only the latest press for the current id is
 * acted on; a write that settles after a newer press or a new id is ignored.
 */
export function TraceIdLine({ traceId }: TraceIdLineProps) {
  const { t } = useTranslation("common");
  const [prefix, suffix] = useLabelParts();
  const valueRef = useRef<HTMLSpanElement>(null);
  const mountedRef = useRef(false);
  const pressRef = useRef(0);
  // The id on screen, for writes that settle after it changed.
  const currentIdRef = useRef(traceId);
  const [copied, setCopied] = useState<CopiedState | null>(null);
  const showingCopied = copied !== null && copied.traceId === traceId;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    currentIdRef.current = traceId;
  }, [traceId]);

  // The timer belongs to the id it was started for: a new id or an unmount clears it.
  useEffect(() => {
    if (!showingCopied) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setCopied(null);
    }, COPIED_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [copied, showingCopied]);

  if (traceId === null || traceId === "") {
    return null;
  }

  const copy = () => {
    pressRef.current += 1;
    const press = pressRef.current;
    // Only this press, for the id still on screen, may change the line.
    const isLatest = () =>
      mountedRef.current && pressRef.current === press && currentIdRef.current === traceId;
    const selectFallback = () => {
      if (isLatest()) selectContents(valueRef.current);
    };
    const clipboard = clipboardOf(window.navigator);
    if (clipboard === undefined) {
      selectFallback();
      return;
    }
    clipboard.writeText(traceId).then(() => {
      if (isLatest()) setCopied({ traceId, press });
    }, selectFallback);
  };

  return (
    <div
      data-slot="trace-id-line"
      className="flex w-full min-w-0 items-start gap-(--space-sm) text-(length:--text-label) text-muted-foreground"
    >
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {prefix}
        <span ref={valueRef} data-slot="trace-id-value">
          {traceId}
        </span>
        {suffix}
      </span>
      <Button
        type="button"
        variant="neutral-outline"
        size="xs"
        aria-label={t("traceId.copyLabel")}
        onClick={copy}
        className="flex-none"
      >
        <CopyLabel copied={showingCopied} />
      </Button>
      <CopiedAnnouncement copied={showingCopied} />
    </div>
  );
}
