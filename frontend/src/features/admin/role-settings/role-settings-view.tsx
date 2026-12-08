import { useId, useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { BlockedScreen } from "@/components/blocked-screen";
import type { SheetSide } from "@/components/ui/sheet";
import { DASHBOARD_HREF } from "@/lib/route-paths";

import type { Notify } from "../notice";
import { valuesOf } from "./matrix-cells";
import { MatrixSkeleton } from "./matrix-skeleton";
import { MatrixToolbar } from "./matrix-toolbar";
import { PermissionMatrixTable } from "./permission-matrix-table";
import { RoleSettingsBanners } from "./role-settings-banners";
import { useRoleMatrix, type RoleMatrixState } from "./use-role-matrix";

/** Props of {@link RoleSettingsView}. */
export interface RoleSettingsViewProps {
  /** The page header and the admin tabs, drawn under the page's banners. */
  header: ReactNode;
  /** Shows a toast in the shell. */
  notify: Notify;
  /** Asks the session again; resolves true when the person is still a system administrator. */
  recheck: () => Promise<boolean>;
  /** Which edge the change history panel comes from: right from 768px, bottom below. */
  sheetSide: SheetSide;
  /** The table from 768px, the phone segments below. */
  layout: "table" | "segments";
}

const NO_INVALID: ReadonlySet<string> = new Set();

/**
 * The role settings page below the shell (role-settings ui-design §元件樹
 * RoleSettingsView, §畫面狀態): the page's banners, then the header the page
 * hands in, then the matrix section. Refused for lack of access while still a
 * system administrator, the whole section becomes the shared denied screen
 * and the banners go (clarification Q22, design D16); the header and the tabs
 * stay. The page passes in what belongs to other features: the toast, the
 * session recheck and the viewport.
 */
export function RoleSettingsView({ header, notify, recheck }: RoleSettingsViewProps) {
  const { state } = useRoleMatrix({ notify, recheck });

  return (
    <>
      <RoleSettingsBanners state={state} />
      {header}
      {state.status === "denied" ? <DeniedScreen /> : <MatrixSection state={state} />}
    </>
  );
}

/** The denied screen in place of the matrix section, with the page's own words (Q22). */
function DeniedScreen() {
  const { t } = useTranslation("admin");
  return (
    <BlockedScreen
      kind="denied"
      title={t("roleSettings.denied.title")}
      description={t("roleSettings.denied.description")}
      backTo={DASHBOARD_HREF}
      backLabel={t("roleSettings.denied.back")}
      headingLevel={2}
    />
  );
}

/** Props of {@link MatrixSection}. */
interface MatrixSectionProps {
  /** The matrix's state, never denied here. */
  state: RoleMatrixState;
}

/** The title, the actions and the matrix in its loading, error or loaded state. */
function MatrixSection({ state }: MatrixSectionProps) {
  const titleId = useId();
  const failed = state.status === "loadError" || state.status === "storedInvalid";
  const matrix = state.status === "ready" ? state.matrix : null;
  const values = useMemo(() => (matrix === null ? null : valuesOf(matrix)), [matrix]);

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-(--space-lg)">
      <MatrixToolbar
        titleId={titleId}
        hideDescription={failed}
        canEdit={matrix !== null}
        onEdit={() => undefined}
      />
      {state.status === "loading" ? <MatrixSkeleton /> : null}
      {matrix !== null && values !== null ? (
        <PermissionMatrixTable
          matrix={matrix}
          values={values}
          editable={false}
          invalid={NO_INVALID}
          onChange={() => undefined}
        />
      ) : null}
    </section>
  );
}
