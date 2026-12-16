import { useEffect, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Card } from "@/components/ui/card";

import { SETTINGS_CARD_ID, flushSettingsFocus, sectionNavId } from "./settings-focus";
import type { SettingsSection } from "./use-settings-section";

/** Props of {@link SettingsSectionCard}. */
export interface SettingsSectionCardProps {
  /** The section shown. */
  section: SettingsSection;
  /** The title row's right side: 「編輯」 and its reason, or 「取消」「儲存」. */
  actions: ReactNode;
  /** The section's view or editor. */
  children: ReactNode;
  /** The save's line at the card's foot; null for none. */
  foot?: ReactNode;
}

/**
 * One section's card (ui-design §元件樹 SettingsSectionCard; spec 03-03
 * §設定分頁 第 10 條): the tabpanel of its navigation item, the section name
 * as an h2 on the left of the title row and the actions on the right; the
 * same look in view and edit, without a shadow, badge or coloured box. A
 * focus request made before it was drawn is taken after each draw.
 */
export function SettingsSectionCard({
  section,
  actions,
  children,
  foot = null,
}: SettingsSectionCardProps) {
  const { t } = useTranslation("taskDetail");
  // A focus asked for before this draw (編輯 after a cancel or a save) is taken here.
  useEffect(() => {
    flushSettingsFocus();
  });
  return (
    <Card
      role="tabpanel"
      id={SETTINGS_CARD_ID}
      aria-labelledby={sectionNavId(section)}
      className="min-w-0 gap-(--space-md) p-(--space-lg) shadow-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-x-(--space-md) gap-y-(--space-sm)">
        <h2 className="text-(length:--text-body) font-bold text-foreground">
          {t(`settings.sections.${section}`)}
        </h2>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-(--space-sm)">
          {actions}
        </div>
      </div>
      {children}
      {foot}
    </Card>
  );
}
