import { useTranslation } from "react-i18next";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { PagedJson } from "./paged-json";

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
        <PagedJson pages={pages} loading={loading} more={more} onLoadMore={onLoadMore} />
      </DialogContent>
    </Dialog>
  );
}
