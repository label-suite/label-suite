import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { useGetRoleMatrix } from "@/api/generated/label-suite";

import type { Notify } from "../notice";
import { useAccessLoss } from "../use-access-loss";
import { isRoleSettingsRead } from "./role-matrix-reads";

/** Props of {@link RoleSettingsView}. */
export interface RoleSettingsViewProps {
  /** The page header and the admin tabs, drawn under the page's banners. */
  header: ReactNode;
  /** Shows a toast in the shell. */
  notify: Notify;
  /** Asks the session again; resolves true when the person is still a system administrator. */
  recheck: () => Promise<boolean>;
}

/**
 * The role settings page below the shell (role-settings ui-design §元件樹
 * RoleSettingsView): the page's banners, then the header the page hands in,
 * then the matrix section. The page passes in what belongs to other features:
 * the toast and the session recheck.
 */
export function RoleSettingsView({ header, recheck }: RoleSettingsViewProps) {
  const { t } = useTranslation("admin");
  const titleId = useId();
  const access = useAccessLoss({ clears: isRoleSettingsRead, recheck });
  useGetRoleMatrix({ query: { enabled: !access.lost } });

  return (
    <>
      {header}
      <section aria-labelledby={titleId} className="flex flex-col gap-(--space-lg)">
        <div>
          <h2
            id={titleId}
            className="font-(family-name:--font-serif-display) text-(length:--text-h3) font-semibold text-foreground"
          >
            {t("roleSettings.matrix.title")}
          </h2>
          <p className="mt-(--space-xs) text-(length:--text-meta) text-muted-foreground">
            {t("roleSettings.matrix.description")}
          </p>
        </div>
      </section>
    </>
  );
}
