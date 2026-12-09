import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";

import { getGetCurrentSessionQueryKey } from "@/api/generated/label-suite";
import { AdminTabs, RoleSettingsHeader, RoleSettingsView, type Notify } from "@/features/admin";
import { showToast, useShellViewport } from "@/features/app-shell";
import { useSessionState, type SessionState } from "@/features/auth";

/**
 * /admin/role-settings (spec 06-02; role-settings ui-design §頁面與路由,
 * §元件樹): a composition layer inside the signed-in shell and the
 * system-admin guard. It takes the session from features/auth and the toast
 * and the viewport from features/app-shell, and hands them to features/admin. The browser
 * title is 「角色設定」.
 *
 * When a read or a save is refused, the view asks {@link useRecheckAdmin}
 * whether the person is still a system administrator (role-settings design
 * D16): if not, the guard has already moved the page to the dashboard; if so,
 * the view draws the denied screen in place of the matrix section.
 */
export function RoleSettingsPage() {
  const { t } = useTranslation("admin");
  const session = useSessionState();
  const recheck = useRecheckAdmin();
  const viewport = useShellViewport();
  const documentTitle = t("documentTitle", { ns: "common", page: t("roleSettings.title") });

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  // The guard above only renders this page for a signed-in system admin.
  if (session.data?.kind !== "signedIn") return null;

  return (
    <div className="mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-(--space-lg) px-(--space-md) pt-(--space-md) pb-(--space-xl) md:p-(--space-lg)">
      <RoleSettingsView
        header={
          <>
            <RoleSettingsHeader />
            <AdminTabs current="roleSettings" />
          </>
        }
        notify={notifyBottomEnd}
        recheck={recheck}
        sheetSide={viewport === "desktop" ? "right" : "bottom"}
        layout={viewport === "desktop" ? "table" : "segments"}
      />
    </div>
  );
}

/**
 * This page's notices sit in the bottom-right corner (06-02 §儲存成功與失敗的回饋
 * 第 3 條, Q11); every other page keeps the shell's default spot.
 */
const notifyBottomEnd: Notify = (notice) => {
  showToast({ ...notice, placement: "bottom-end" });
};

/**
 * Asks the backend for the session again and answers whether it still belongs
 * to a system administrator. The guard reads the same cache entry, so a
 * demoted or signed-out person is taken away by the guard at the same time.
 */
function useRecheckAdmin(): () => Promise<boolean> {
  const client = useQueryClient();
  return useCallback(async () => {
    const queryKey = getGetCurrentSessionQueryKey();
    await client.invalidateQueries({ queryKey, exact: true });
    const state = client.getQueryData<SessionState>(queryKey);
    return state?.kind === "signedIn" && state.user.role === "super_admin";
  }, [client]);
}
