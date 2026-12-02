/**
 * The auth feature's public boundary (frontend-agent-rules F1): pages and the
 * app use only what is exported here.
 */
export { AuthLayout } from "./auth-layout";
export { ForgotPasswordView } from "./forgot-password-view";
export { GoogleCallbackHandler } from "./google-callback-handler";
export { LoginView } from "./login-view";
export {
  GOOGLE_CALLBACK_PATH,
  LANDING_PATH,
  LOGIN_PATH,
  REGISTER_PATH,
  RESET_PASSWORD_PATH,
  RESET_REQUEST_PATH,
  VERIFY_EMAIL_CHANGE_PATH,
  VERIFY_EMAIL_PATH,
} from "./paths";
export { RegisterView } from "./register-view";
export { ResetPasswordView } from "./reset-password-view";
export { PublicOnlyRoute, RequireAuthRoute, RootRedirect } from "./route-guards";
export { useCachedSessionState, useSessionState, type SessionState } from "./session-query";
export { useSignOut, type SignOut } from "./use-sign-out";
export { VerifyEmailChangeView } from "./verify-email-change-view";
export { VerifyEmailView } from "./verify-email-view";
