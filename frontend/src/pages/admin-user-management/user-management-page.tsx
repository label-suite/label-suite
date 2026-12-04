import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { AdminTabs, UserManagementHeader, UserManagementView } from "@/features/admin";
import { showToast, useShellViewport } from "@/features/app-shell";
import { useForgetSession, useSessionState } from "@/features/auth";

/**
 * /admin/user-management (spec 06-01; user-management ui-design §頁面與路由,
 * §元件樹): a composition layer inside the signed-in shell and the
 * system-admin guard. It takes the signed-in account and forgetting the
 * session from features/auth and the toast and the viewport from
 * features/app-shell, and hands them to features/admin. The browser title is
 * 「使用者管理」.
 */
export function UserManagementPage() {
  const { t } = useTranslation("admin");
  const session = useSessionState();
  const forgetSession = useForgetSession();
  const viewport = useShellViewport();
  const documentTitle = t("documentTitle", { ns: "common", page: t("title") });

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  // The guard above only renders this page for a signed-in system admin.
  if (session.data?.kind !== "signedIn") return null;

  return (
    <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-(--space-lg) px-(--space-md) pt-(--space-md) pb-(--space-xl) md:p-(--space-lg)">
      <UserManagementHeader />
      <AdminTabs current="userManagement" />
      <UserManagementView
        notify={showToast}
        currentUserId={session.data.user.id}
        onSignedOut={forgetSession}
        sheetSide={viewport === "desktop" ? "right" : "bottom"}
      />
    </div>
  );
}
