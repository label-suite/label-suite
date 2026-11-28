import { RegisterView } from "@/features/auth";

/**
 * /account/register (spec 01-02; self-register ui-design §頁面與路由). Only
 * signed-out visitors reach it: the router wraps it in PublicOnlyRoute.
 */
export function RegisterPage() {
  return <RegisterView />;
}
