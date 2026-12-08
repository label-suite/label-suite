import { useTranslation } from "react-i18next";

import type { RoleMatrixRoleData } from "@/api/generated/label-suite.schemas";
import { cn } from "@/lib/utils";

import { roleNameKey } from "./matrix-labels";

/** Props of {@link MobileRolePicker}. */
export interface MobileRolePickerProps {
  /** The roles of the chosen layer, in column order. */
  roles: readonly RoleMatrixRoleData[];
  /** The role whose switches are shown. */
  current: RoleMatrixRoleData["key"];
  /** Shows another role's switches. */
  onSelect: (role: RoleMatrixRoleData["key"]) => void;
}

/**
 * The phone's role choice (role-settings ui-design §元件樹 MobileRolePicker;
 * spec 06-02 §不同螢幕寬度的呈現 第 2 條, Q16): a named group of round
 * `<button aria-pressed>`, one per role of the chosen layer. Not chip.md: its
 * selectable chip is a checkbox or radio with a tick, a different structure.
 * The pressed system role takes the primary tint, a pressed task role the
 * task role tint. Focus stays on the button pressed.
 */
export function MobileRolePicker({ roles, current, onSelect }: MobileRolePickerProps) {
  const { t } = useTranslation("admin");

  return (
    <div
      role="group"
      aria-label={t("roleSettings.mobile.roles")}
      className="flex flex-wrap gap-(--space-sm)"
    >
      {roles.map((role) => (
        <button
          key={role.key}
          type="button"
          aria-pressed={role.key === current}
          onClick={() => {
            onSelect(role.key);
          }}
          className={cn(
            "min-h-9 cursor-pointer rounded-full border border-input bg-card px-3.5 text-(length:--text-meta) text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
            "aria-pressed:font-semibold",
            role.layer === "system"
              ? "aria-pressed:border-ring aria-pressed:bg-accent aria-pressed:text-accent-foreground"
              : "aria-pressed:border-task-role aria-pressed:bg-task-role-bg aria-pressed:text-task-role",
          )}
        >
          {t(roleNameKey(role.key))}
        </button>
      ))}
    </div>
  );
}
