import { useTranslation } from "react-i18next";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

import { PagedJson, type PagedJsonProps } from "../task-new/dataset/paged-json";

/** Props of {@link ColumnContentDialog}. */
export interface ColumnContentDialogProps extends PagedJsonProps {
  /** The column shown; null while closed. */
  column: string | null;
  /** Its file's name, for a file that could not be read again. */
  fileName: string;
  /** Closes it. */
  onClose: () => void;
  /** Where focus goes back to when it closes. */
  returnFocus: () => HTMLElement | null;
}

/**
 * 「看內容」 (ui-design N3; spec 03-02 §逐欄選分類 第 10 條): the whole value a
 * column has in the file's first record, read-only and a page at a time, like
 * the single-file preview. Closing gives the focus back to the button.
 */
export function ColumnContentDialog({
  column,
  fileName,
  onClose,
  returnFocus,
  ...content
}: ColumnContentDialogProps) {
  const { t } = useTranslation("taskNew");
  const unreadable = content.pages.length === 0 && !content.loading;
  return (
    <Dialog
      open={column !== null}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        closeLabel={t("dataset.previewDialog.close")}
        size="xl"
        className="flex max-h-[88vh] flex-col"
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus()?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">
            {t("classification.contentDialog.title", { column })}
          </DialogTitle>
        </DialogHeader>
        {unreadable ? (
          <p role="alert" className="text-(length:--text-caption) text-error">
            {t("dataset.blocked.unreadable", { name: fileName })}
          </p>
        ) : (
          <PagedJson {...content} />
        )}
      </DialogContent>
    </Dialog>
  );
}
