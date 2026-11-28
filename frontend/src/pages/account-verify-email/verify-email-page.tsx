import { VerifyEmailView } from "@/features/auth";

/**
 * /account/verify-email (spec 01-02 §註冊成功; self-register ui-design
 * §頁面與路由). Signed-out and signed-in visitors alike reach it: the router
 * puts it outside every guard (spec 01-02 Q15).
 */
export function VerifyEmailPage() {
  return <VerifyEmailView />;
}
