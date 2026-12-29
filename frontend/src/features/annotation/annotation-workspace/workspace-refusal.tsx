import { Trans, useTranslation } from "react-i18next";

import { BlockedIdentifier, BlockedScreen } from "@/components/blocked-screen";
import { DASHBOARD_HREF } from "@/lib/route-paths";

/** Props of {@link WorkspaceRefusal}. */
export interface WorkspaceRefusalProps {
  /** Which of the two. */
  kind: "notFound" | "denied";
  /** The task's code as the address has it. */
  taskId: string;
  /** The page was open before: the focus goes to the title. */
  focus: boolean;
}

/** The task cannot be shown: one block with one way back, in place of everything under the breadcrumb. */
export function WorkspaceRefusal({ kind, taskId, focus }: WorkspaceRefusalProps) {
  const { t } = useTranslation("annotationWorkspace");
  const { t: tCommon } = useTranslation("common");
  const denied = kind === "denied";
  return (
    <BlockedScreen
      kind={kind}
      headingLevel={2}
      focusOnMount={focus}
      title={denied ? t("denied.title") : tCommon("annotation.notFound.title")}
      description={
        denied ? (
          t("denied.description")
        ) : (
          <Trans
            t={tCommon}
            i18nKey="annotation.notFound.description"
            components={{ identifier: <BlockedIdentifier value={taskId} /> }}
          />
        )
      }
      backTo={DASHBOARD_HREF}
      backLabel={denied ? t("denied.back") : tCommon("annotation.notFound.back")}
    />
  );
}
