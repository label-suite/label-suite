import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useId, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { readThemeChoice, setThemeChoice, subscribeTheme, type ThemeChoice } from "@/lib/theme";
import { cn } from "@/lib/utils";

import { ProfileSectionCard } from "./profile-section-card";

/** The three choices in the prototype's order, with their icon and profile locale key. */
const CHOICES: readonly { value: ThemeChoice; icon: LucideIcon; labelKey: string }[] = [
  { value: "system", icon: Monitor, labelKey: "appearance.system" },
  { value: "light", icon: Sun, labelKey: "appearance.light" },
  { value: "dark", icon: Moon, labelKey: "appearance.dark" },
];

/**
 * The preferences section (spec account-profile 「偏好設定選外觀模式」;
 * ui-design.md §元件樹 AppearanceSection, §資料來源 外觀模式): a group named
 * 「外觀」 of three pressed-state buttons. It reads and writes lib/theme, the
 * one owner of the appearance preference that the sidebar's switch also uses,
 * so either control moves the other; nothing is sent to the server. A browser
 * that never chose shows 「跟隨系統」 as selected.
 */
export function AppearanceSection() {
  const { t } = useTranslation("profile");
  const labelId = useId();
  const current = useSyncExternalStore(subscribeTheme, readThemeChoice, () => "system" as const);

  return (
    <ProfileSectionCard
      id="preferences-section"
      title={t("appearance.title")}
      description={t("appearance.desc")}
    >
      <div className="flex flex-wrap items-center justify-between gap-(--space-md)">
        <span id={labelId} className="text-(length:--text-caption) font-medium text-foreground">
          {t("appearance.label")}
        </span>
        <div
          role="group"
          aria-labelledby={labelId}
          className="inline-flex gap-1 rounded-(--radius-md) border border-border bg-surface-subtle p-1"
        >
          {CHOICES.map(({ value, icon: Icon, labelKey }) => {
            const pressed = current === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={pressed}
                aria-label={t(labelKey)}
                title={t(labelKey)}
                onClick={() => {
                  setThemeChoice(value);
                }}
                className={cn(
                  "flex size-10 cursor-pointer items-center justify-center rounded-(--radius-sm) text-muted-foreground outline-none transition-colors duration-(--dur-fast) hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none",
                  pressed && "bg-card text-primary shadow-card",
                )}
              >
                <Icon aria-hidden="true" className="size-4" />
              </button>
            );
          })}
        </div>
      </div>
    </ProfileSectionCard>
  );
}
