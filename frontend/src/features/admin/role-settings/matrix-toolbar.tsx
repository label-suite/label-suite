import { History, Save, SquarePen } from "lucide-react";
import type { Ref } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

/** Props of {@link MatrixToolbar}. */
export interface MatrixToolbarProps {
  /** The section title's id, for the matrix region's name. */
  titleId: string;
  /** Hide the section description (the two error states). */
  hideDescription: boolean;
  /** View or edit mode. */
  mode: "view" | "edit";
  /** 編輯 can be pressed: the matrix is loaded. */
  canEdit: boolean;
  /** A save is on the way: 儲存 shows it and 取消 is off. */
  saving: boolean;
  /** 儲存 can be pressed (not after a version conflict, S49). */
  canSave: boolean;
  /** Where 取消 is, so focus can come back to it. */
  cancelRef: Ref<HTMLButtonElement>;
  /** Where 操作紀錄 is, so focus can come back to it. */
  historyRef: Ref<HTMLButtonElement>;
  /** Enters edit mode. */
  onEdit: () => void;
  /** Leaves edit mode, asking first when something changed. */
  onCancel: () => void;
  /** Saves the draft. */
  onSave: () => void;
  /** Opens the change history. */
  onHistory: () => void;
}

/**
 * The matrix section's title, description and actions (role-settings ui-design
 * §元件樹 MatrixToolbar, §版面與控制項對照「區塊動作」; spec 06-02 §閱覽模式與編輯模式,
 * Q34): the title and the description on the left, the actions on the right,
 * left to right 編輯, 操作紀錄 in view mode and 操作紀錄, 取消, 儲存 in edit mode.
 * 操作紀錄 is an icon-only square named by `aria-label` and a mouse hint.
 * Below 768px the actions move under the title and fill the row, the history
 * button staying square. 編輯 is natively disabled until the matrix is loaded.
 */
export function MatrixToolbar(props: MatrixToolbarProps) {
  const { t } = useTranslation("admin");
  const history = t("roleSettings.actions.history");
  const historyButton = (
    <Button
      ref={props.historyRef}
      type="button"
      variant="neutral-outline"
      size="xs"
      aria-label={history}
      title={history}
      onClick={props.onHistory}
      className="size-7.5 shrink-0 px-0 has-[>svg]:px-0"
    >
      <History aria-hidden="true" />
    </Button>
  );

  return (
    <div className="flex flex-col gap-(--space-md) md:flex-row md:flex-wrap md:items-start md:justify-between md:gap-(--space-lg)">
      <div className="min-w-0 md:flex-1">
        <h2
          id={props.titleId}
          className="font-(family-name:--font-serif-display) text-(length:--text-h3) font-semibold text-foreground"
        >
          {t("roleSettings.matrix.title")}
        </h2>
        {props.hideDescription ? null : (
          <p className="mt-(--space-xs) text-(length:--text-meta) leading-relaxed text-muted-foreground">
            {t("roleSettings.matrix.description")}
          </p>
        )}
      </div>
      <div className="flex w-full items-center gap-(--space-sm) md:w-auto md:shrink-0">
        {props.mode === "view" ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!props.canEdit}
              onClick={props.onEdit}
              className="max-md:flex-1"
            >
              <SquarePen aria-hidden="true" />
              {t("roleSettings.actions.edit")}
            </Button>
            {historyButton}
          </>
        ) : (
          <>
            {historyButton}
            <Button
              ref={props.cancelRef}
              type="button"
              variant="ghost"
              size="sm"
              disabled={props.saving}
              onClick={props.onCancel}
              className="max-md:flex-1"
            >
              {t("roleSettings.actions.cancel")}
            </Button>
            <Button
              type="button"
              variant="cta"
              size="sm"
              loading={props.saving}
              disabled={!props.canSave}
              onClick={props.onSave}
              className="max-md:flex-1"
            >
              {props.saving ? null : <Save aria-hidden="true" />}
              {t("roleSettings.actions.save")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
