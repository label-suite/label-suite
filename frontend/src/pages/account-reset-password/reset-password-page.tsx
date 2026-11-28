import { ResetPasswordView } from "@/features/auth";

/**
 * /account/reset-password (spec 01-03 §設定新密碼, §連結無法使用; reset-password
 * ui-design §頁面與路由): the page behind both the reset link and the
 * invitee's set-password link. Only signed-out visitors reach it: the router
 * wraps it in PublicOnlyRoute, so a signed-in visitor's link is never read.
 */
export function ResetPasswordPage() {
  return <ResetPasswordView />;
}
