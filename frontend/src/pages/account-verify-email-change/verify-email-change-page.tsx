import { VerifyEmailChangeView } from "@/features/auth";

/**
 * /account/verify-email-change (spec 01-04 §換 Email 第 8、9 條; email-change
 * ui-design §頁面與路由). Signed-out and signed-in visitors alike reach it: the
 * router puts it outside every guard, because the link itself is the
 * credential.
 */
export function VerifyEmailChangePage() {
  return <VerifyEmailChangeView />;
}
