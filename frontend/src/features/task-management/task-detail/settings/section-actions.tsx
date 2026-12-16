import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";

import type { EditAccess } from "./edit-access";
import { SETTINGS_CANCEL_ID, SETTINGS_SAVE_ID, editButtonId } from "./settings-focus";
import type { SettingsSection } from "./use-settings-section";

/** Props of {@link SectionActions}. */
export interface SectionActionsProps {
  /** The section whose title row this is. */
  section: SettingsSection;
  /** Its 「編輯」 entry. */
  access: EditAccess;
  /** True while the section is in edit. */
  editing: boolean;
  /** True while a save is out. */
  saving: boolean;
  /** False while 「儲存」 cannot be pressed, as after a stale save. */
  canSave: boolean;
  /** 「編輯」 was pressed while available. */
  onEdit: () => void;
  /** 「取消」 was pressed. */
  onCancel: () => void;
  /** 「儲存」 was pressed. */
  onSave: () => void;
}

const REASON = "text-(length:--text-meta) text-muted-foreground";

/**
 * The title row's right side (ui-design §元件樹 SectionActions, §「編輯」入口,
 * §儲存的狀態; W6–W8). In view: 「編輯」 as a text button named after its
 * section; disabled with `aria-disabled` and its reason on its left; or absent
 * with only the reason. In edit: 「取消」 and then 「儲存」, which shows
 * 「儲存中…」 and takes no press while a save is out. Hiding a button never
 * stands in for the backend's refusal.
 */
export function SectionActions({
  section,
  access,
  editing,
  saving,
  canSave,
  onEdit,
  onCancel,
  onSave,
}: SectionActionsProps) {
  const { t } = useTranslation("taskDetail");
  const reasonId = useId();
  const name = t(`settings.sections.${section}`);

  if (editing) {
    return (
      <>
        <Button
          id={SETTINGS_CANCEL_ID}
          type="button"
          variant="outline"
          size="sm"
          aria-disabled={saving ? true : undefined}
          onClick={onCancel}
        >
          {t("settings.cancel")}
        </Button>
        <Button
          id={SETTINGS_SAVE_ID}
          type="button"
          variant="cta"
          size="sm"
          loading={saving}
          aria-disabled={canSave ? undefined : true}
          onClick={onSave}
        >
          {saving ? t("settings.saving") : t("settings.save")}
        </Button>
      </>
    );
  }
  if (access.kind === "hidden") {
    return <p className={REASON}>{t(`settings.readOnly.${access.reason}`)}</p>;
  }
  const disabled = access.kind === "disabled";
  return (
    <>
      {disabled ? (
        <p id={reasonId} className={REASON}>
          {t(`settings.readOnly.${access.reason}`)}
        </p>
      ) : null}
      <Button
        id={editButtonId(section)}
        type="button"
        variant="ghost"
        size="sm"
        className="text-primary"
        aria-label={t("settings.editLabel", { section: name })}
        aria-disabled={disabled ? true : undefined}
        aria-describedby={disabled ? reasonId : undefined}
        onClick={onEdit}
      >
        {t("settings.edit")}
      </Button>
    </>
  );
}
