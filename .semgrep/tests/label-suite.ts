// ruleid: label-suite-hardcoded-secret
const apiKey = "sk-live-abc123";

// ruleid: label-suite-hardcoded-secret
let authToken = "abc";

// ruleid: label-suite-hardcoded-secret
const config = { password: "hunter2" };

// ok: label-suite-hardcoded-secret
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL;

// ok: label-suite-hardcoded-secret
const token = process.env.TOKEN ?? "";

// ok: label-suite-hardcoded-secret
const password = "";

// ok: label-suite-hardcoded-secret
const appName = "label-suite";

// Structural false positives that forced agents to contort code (#1015). Each
// snippet is the pre-fix text from the commit named beside it.

// ok: label-suite-hardcoded-secret
const showLabel = t(isPassword ? "register.hidePassword" : "register.hideConfirmPassword"); // fb2fdfe4 (#723): i18n ternary

// ok: label-suite-hardcoded-secret
export type CurrentPasswordError = "password.wrongCurrent" | "reauth.limited"; // 544b71fd (#867): type name and string union

// ok: label-suite-hardcoded-secret
const row = expect.objectContaining({ email, passwordSetupPending: false, status: "active" }); // 9e592958 (#728): next key's value read as this key's

// Real hardcoded secrets that must keep being caught.

// ruleid: label-suite-hardcoded-secret
const client = new ApiClient({ baseUrl, apiKey: "sk-live-4f9a8c7e2b1d" });

// ruleid: label-suite-hardcoded-secret
export const DB_PASSWORD = "Pr0d-hunter2!";

// ruleid: label-suite-hardcoded-secret
const headers = { "x-api-token": "ghp_16C7e42F292c6912E7710c838347Ae178B4a" };

// ruleid: label-suite-hardcoded-secret
const jwtSecret: string = "change-me-super-secret";

// ruleid: label-suite-hardcoded-secret
const dbPassword: string = "change-me";

// ruleid: label-suite-hardcoded-secret
this.apiToken = "sk-live-4f9a8c7e2b1d";

// ruleid: label-suite-hardcoded-secret
settings.auth.password = "hunter2";

// ruleid: label-suite-hardcoded-secret
const cfg = { auth: { clientSecret: "abc123" } };

// ruleid: label-suite-hardcoded-secret
const dotted = { "auth.token": "real-secret-123" };

// ruleid: label-suite-hardcoded-secret
const slashed = { a: 1, "auth/token": "real-secret-123" };

// ruleid: label-suite-hardcoded-secret
const spaced = {
  "auth token": "real-secret-123",
};

// ok: label-suite-hardcoded-secret
const label = t(isPassword ? "register.hidePassword" : "register.hideConfirmPassword");

// ruleid: label-suite-hardcoded-secret
const apiToken: Record<string, string> = "real-secret";

// ruleid: label-suite-hardcoded-secret
const authSecret: Map<string, Array<number>> = "real-secret";

// ruleid: label-suite-hardcoded-secret
const password: string | undefined = "real-secret";

// ruleid: label-suite-hardcoded-secret
const apiToken: A<B<C<D<E<F<G<string>>>>>>> = "real-secret";
