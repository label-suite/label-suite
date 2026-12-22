import { Fragment, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

/** Props of {@link DatasetPreviewDialog}. */
export interface DatasetPreviewDialogProps {
  /** The pages of the record's indented JSON shown so far. */
  pages: readonly string[];
  /** A page is being read by a Worker. */
  loading: boolean;
  /** Pages are left to load. */
  more: boolean;
  /** Asks for the next page. */
  onLoadMore: () => void;
  /** True while open. */
  open: boolean;
  /** Closes it. */
  onClose: () => void;
  /** Where focus goes back when it closes. */
  returnFocus: HTMLElement | null;
}

/**
 * The single-file preview (ui-design §單檔預覽視窗; spec S14): nearly full
 * screen, the first record's raw JSON, monospaced with two-space indent and
 * long strings wrapped, scrolling inside. The JSON arrives a page at a time
 * from a Worker (a skeleton until the first): scrolling near the end loads
 * the next page, and 「載入更多」 does the same from the keyboard, so every
 * character can be reached. Read-only; the close button, Esc and a click
 * outside close it and give focus back to what opened it. The description
 * names its line height beside its size, because `cn` drops the shared one
 * when a size follows it.
 */
export function DatasetPreviewDialog({
  pages,
  loading,
  more,
  onLoadMore,
  open,
  onClose,
  returnFocus,
}: DatasetPreviewDialogProps) {
  const { t } = useTranslation("taskNew");
  const scroller = useRef<HTMLPreElement | null>(null);
  const end = useRef<HTMLSpanElement | null>(null);
  const waiting = pages.length === 0 && loading;

  // The next page loads as the end of the text scrolls into view.
  useEffect(() => {
    const target = end.current;
    if (!more || loading || target === null || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoadMore();
      },
      { root: scroller.current, rootMargin: "0px 0px 50% 0px" },
    );
    observer.observe(target);
    return () => {
      observer.disconnect();
    };
  }, [more, loading, onLoadMore, pages.length]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        closeLabel={t("dataset.previewDialog.close")}
        size="xl"
        className="flex max-h-[88vh] flex-col"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("dataset.previewDialog.title")}</DialogTitle>
          <DialogDescription className="text-(length:--text-label) leading-(--leading-body-zh)">
            {t("dataset.previewDialog.subtitle")}
          </DialogDescription>
        </DialogHeader>
        {waiting ? (
          <Skeleton data-testid="dataset-preview-loading" className="h-40 w-full" />
        ) : (
          <pre
            ref={scroller}
            data-testid="dataset-preview-json"
            className="min-h-0 flex-1 overflow-y-auto rounded-md border border-border bg-surface-subtle p-(--space-md) font-mono text-(length:--text-label) break-words whitespace-pre-wrap"
          >
            {pages.map((page, index) => (
              // Pages only ever append, so the index is a stable key.
              <Fragment key={index}>{page}</Fragment>
            ))}
            <span ref={end} aria-hidden="true" />
          </pre>
        )}
        {more && !waiting ? (
          <div className="flex justify-center">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              onClick={onLoadMore}
            >
              {t("dataset.previewDialog.loadMore")}
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
