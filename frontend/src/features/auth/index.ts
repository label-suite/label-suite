/**
 * The auth feature's public boundary (frontend-agent-rules F1): pages and the
 * app use only what is exported here.
 */
export { AuthLayout } from "./auth-layout";
export { ForgotPasswordView } from "./password-recovery/forgot-password-view";
export { GoogleCallbackHandler } from "./google-callback-handler";
export { LoginView } from "./login/login-view";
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
export { RegisterView } from "./registration/register-view";
export { ResetPasswordView } from "./password-recovery/reset-password-view";
export {
  PageBackdrop,
  PublicOnlyRoute,
  RequireAuthRoute,
  RequireSystemAdminRoute,
  RootRedirect,
} from "./route-guards";
export {
  useCachedSessionState,
  useSessionState,
  watchSession,
  type SessionState,
} from "./session-query";
export {
  acceptTaskInvitation,
  dropTaskInvitation,
  keepTaskInvitation,
  keptTaskInvitation,
  type TaskInvitationAnswer,
} from "./task-invitation";
export { useForgetSession, useSignOut, type SignOut } from "./use-sign-out";
export { VerifyEmailChangeView } from "./email-verification/verify-email-change-view";
export { VerifyEmailView } from "./email-verification/verify-email-view";
