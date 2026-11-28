import { ForgotPasswordView } from "@/features/auth";

/**
 * /account/forgot-password (spec 01-03 §申請重設密碼; reset-password ui-design
 * §頁面與路由). Only signed-out visitors reach it: the router wraps it in
 * PublicOnlyRoute.
 */
export function ForgotPasswordPage() {
  return <ForgotPasswordView />;
}
