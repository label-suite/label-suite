import { useTranslation } from "react-i18next";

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
  /** The record's indented JSON; null while it is read or when it cannot be shown. */
  text: string | null;
  /** The record is being read by a Worker. */
  loading: boolean;
  /** True while open. */
  open: boolean;
  /** Closes it. */
  onClose: () => void;
  /** Where focus goes back when it closes. */
  returnFocus: HTMLElement | null;
}

/**
 * The single-file preview (ui-design §單檔預覽視窗; spec S14): nearly full
 * screen, the first record's raw JSON (read again by a Worker when the
 * file's summary has no record to show, with a skeleton meanwhile), monospaced with two-space indent and
 * long strings wrapped, scrolling inside. Read-only; the close button, Esc
 * and a click outside close it and give focus back to what opened it.
 */
export function DatasetPreviewDialog({
  text,
  loading,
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
        className="flex max-h-[88vh] w-[min(1280px,92vw)] max-w-none flex-col sm:max-w-none"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("dataset.previewDialog.title")}</DialogTitle>
          <DialogDescription>{t("dataset.previewDialog.subtitle")}</DialogDescription>
        </DialogHeader>
        {loading ? (
          <Skeleton data-testid="dataset-preview-loading" className="h-40 w-full" />
        ) : (
          <pre
            data-testid="dataset-preview-json"
            className="min-h-0 flex-1 overflow-y-auto rounded-md border border-border bg-surface-subtle p-(--space-md) font-mono text-(length:--text-label) break-words whitespace-pre-wrap"
          >
            {text}
          </pre>
        )}
      </DialogContent>
    </Dialog>
  );
}
