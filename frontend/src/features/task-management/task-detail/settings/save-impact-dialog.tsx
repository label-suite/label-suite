import { useRef } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableRow,
} from "@/components/ui/data-table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { impactRows, type ImpactDialog } from "./impact-plan";
import { SETTINGS_SAVE_ID, flushSettingsFocus, requestSettingsFocus } from "./settings-focus";

/** Props of {@link SaveImpactDialog}. */
export interface SaveImpactDialogProps {
  /** The dialog to ask with; null keeps it closed. */
  dialog: ImpactDialog | null;
  /** 「取消」 or Esc: back to the editor, focus on 「儲存」. */
  onCancel: () => void;
  /** 「儲存並重設」 or 「儲存」: go on with the save. */
  onConfirm: () => void;
}

const CELL = "px-(--space-sm) py-(--space-sm) text-(length:--text-meta) whitespace-normal";
const HEAD =
  "px-(--space-sm) py-(--space-sm) text-(length:--text-label) normal-case tracking-normal";

/**
 * The impact question before a basics save that changed the task type
 * (ui-design §影響確認; approved screen 4; W11): with resets, 「儲存會重設抽樣
 * 設定」, its sentence, the table of only the values reset and 「儲存並重設」;
 * without, 「儲存會改變標記預覽」, its sentence and 「儲存」. Focus starts on
 * 「取消」, which returns it to the card's 「儲存」.
 */
export function SaveImpactDialog({ dialog, onCancel, onConfirm }: SaveImpactDialogProps) {
  const { t, i18n } = useTranslation("taskDetail");
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmed = useRef(false);
  const reset = dialog?.kind === "reset" ? dialog : null;
  const copy = reset === null ? "settings.impact.noReset" : "settings.impact";

  return (
    <Dialog
      open={dialog !== null}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent
        role="alertdialog"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          confirmed.current = false;
          cancelRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!confirmed.current) requestSettingsFocus(SETTINGS_SAVE_ID);
          flushSettingsFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t(`${copy}.title`)}</DialogTitle>
          <DialogDescription>{t(`${copy}.description`)}</DialogDescription>
        </DialogHeader>
        {reset === null ? null : (
          <DataTable label={t(`${copy}.title`)} className="min-w-0 table-fixed whitespace-normal">
            <DataTableHeader>
              <DataTableRow>
                <DataTableHead className={HEAD}>{t("settings.impact.setting")}</DataTableHead>
                <DataTableHead className={HEAD}>{t("settings.impact.current")}</DataTableHead>
                <DataTableHead className={HEAD}>{t("settings.impact.after")}</DataTableHead>
              </DataTableRow>
            </DataTableHeader>
            <DataTableBody>
              {impactRows(reset.resets, (key, options) => t(key, options ?? {}), i18n.language).map(
                (row) => (
                  <DataTableRow key={row.setting}>
                    <DataTableCell className={CELL}>{row.setting}</DataTableCell>
                    <DataTableCell className={CELL}>{row.current}</DataTableCell>
                    <DataTableCell className={CELL}>{row.after}</DataTableCell>
                  </DataTableRow>
                ),
              )}
            </DataTableBody>
          </DataTable>
        )}
        <DialogFooter>
          <Button ref={cancelRef} type="button" variant="outline" onClick={onCancel}>
            {t("settings.impact.cancel")}
          </Button>
          <Button
            type="button"
            variant="cta"
            onClick={() => {
              confirmed.current = true;
              onConfirm();
            }}
          >
            {t(`${copy}.confirm`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
