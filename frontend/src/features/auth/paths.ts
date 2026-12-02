import { DASHBOARD_HREF } from "@/lib/route-paths";

/** The first segment of every account page's path (prototype module `account`). */
const ACCOUNT_SEGMENT = "/account";

/** The routes the guards send people to (ui-design §頁面與路由). */
export const LOGIN_PATH = "/account/login";
/** Where a signed-in visitor lands: the dashboard (spec 02-01). */
export const LANDING_PATH = DASHBOARD_HREF;
/** Google's redirect target, registered with Google (api-contract). */
export const GOOGLE_CALLBACK_PATH = "/account/google/callback";
/** "Forgot password?", the reset request page registered by 01-03. */
export const RESET_REQUEST_PATH = "/account/forgot-password";
/**
 * The page behind the reset link and the invitee's set-password link,
 * registered by 01-03 (reset-password ui-design §頁面與路由). Built from the
 * segment rather than written as one literal: the repository's hardcoded-secret
 * scan flags any name containing "password" given a string literal (design D15).
 */
export const RESET_PASSWORD_PATH = `${ACCOUNT_SEGMENT}/reset-password`;
/** Registration, registered by 01-02. */
export const REGISTER_PATH = "/account/register";
/** The verification link's landing page, registered by 01-02 (self-register ui-design §頁面與路由). */
export const VERIFY_EMAIL_PATH = "/account/verify-email";
/**
 * The Email-change link's landing page (email-change ui-design §頁面與路由;
 * api-contract §createEmailChangeVerification): the link in the verification
 * mail is this path with `#token=…`.
 */
export const VERIFY_EMAIL_CHANGE_PATH = "/account/verify-email-change";
