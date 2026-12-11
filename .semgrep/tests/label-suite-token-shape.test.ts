// Test files get only the token-shape rule (label-suite-token-shape.test.yml); the
// strict rule in label-suite.yml excludes them (#1015).

// ok: label-suite-hardcoded-secret-token-shape
const TEST_ID = {
  name: "name",
  email: "email",
  password: "password",
  confirmPassword: "confirm-password",
}; // fb2fdfe4 (#723): data-testid map

// ok: label-suite-hardcoded-secret-token-shape
const body: EmailChangeRequest = { newEmail: "new@example.com", currentPassword: "Secret123" }; // ae6a0081 (#868): request body in a test

// ok: label-suite-hardcoded-secret-token-shape
const NO_PASSWORD_HINT = "設定密碼後才能更換 Google 帳號"; // 47430eb4 (PR #966): UI sentence constant

// ok: label-suite-hardcoded-secret-token-shape
const password = "Secret123";

// ruleid: label-suite-hardcoded-secret-token-shape
const key = "sk-live-4f9a8c7e2b1d";

// ruleid: label-suite-hardcoded-secret-token-shape
const gh = "ghp_16C7e42F292c6912E7710c838347Ae178B4a";

// ruleid: label-suite-hardcoded-secret-token-shape
const aws = "AKIAIOSFODNN7EXAMPLE";

// ruleid: label-suite-hardcoded-secret-token-shape
const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r";
