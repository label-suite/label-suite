import { useEffect } from "react";
import { Trans, useTranslation } from "react-i18next";

import { BlockedIdentifier, BlockedScreen } from "@/components/blocked-screen";
import { reportBlocked } from "@/features/app-shell";
import { DASHBOARD_HREF } from "@/lib/route-paths";

/** Props of {@link FixtureBlocked}. */
export interface FixtureBlockedProps {
  /** Access taken away, or the task deleted. */
  kind: "denied" | "notFound";
  /** The task id from the URL, shown in the description. */
  taskId: string;
}

/**
 * The fixture's blocked screen (spec 07-03; workspace-tabs design D4): the
 * shared BlockedScreen with the fixture's own text, way back and identifier,
 * and a report to the tab layer so the user can close the tab without a
 * confirmation. The page reports `false` once it draws its content again.
 */
export function FixtureBlocked({ kind, taskId }: FixtureBlockedProps) {
  const { t } = useTranslation("devTabFixtures");

  useEffect(() => {
    reportBlocked(true);
  }, []);

  return (
    <div className="p-(--space-lg) md:p-(--space-2xl)">
      <BlockedScreen
        kind={kind}
        title={t(kind === "denied" ? "blocked.deniedTitle" : "blocked.notFoundTitle")}
        description={
          <Trans
            t={t}
            i18nKey={
              kind === "denied" ? "blocked.deniedDescription" : "blocked.notFoundDescription"
            }
            components={{ identifier: <BlockedIdentifier value={taskId} /> }}
          />
        }
        backTo={DASHBOARD_HREF}
        backLabel={t("blocked.back")}
      />
    </div>
  );
}
