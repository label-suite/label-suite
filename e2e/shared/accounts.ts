/**
 * Accounts for the sign-in journeys beyond the Seeder admin (login-auth-guard
 * acceptance). Each journey creates its own account with a random Email, so
 * journeys stay independent when Playwright runs them in parallel.
 *
 * The rows are written by shared/account_db.py into this run's SQLite file,
 * through the backend's ORM and real argon2id hashing. Nothing here issues a
 * sign-in cookie: every journey still signs in through the real page or
 * endpoint, so the authorisation path under test is the real one. The only
 * link values it writes are one-time password links, for the set-password
 * page's journeys (reset-password design D14).
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";

import type { BrowserContext } from "@playwright/test";

import { BACKEND_DIR, E2E_DIR, SQLITE_PATH } from "./run-paths.ts";

/** The helper script, run with the backend's interpreter. */
const HELPER = path.join(E2E_DIR, "shared", "account_db.py");

/**
 * The helper's environment: this run's SQLite file, the backend on the import
 * path, and no DATABASE_URL, so an inherited server database is never touched.
 */
const HELPER_ENV: NodeJS.ProcessEnv = Object.fromEntries(
  Object.entries({ ...process.env, SQLITE_PATH, PYTHONPATH: BACKEND_DIR }).filter(
    ([name]) => name !== "DATABASE_URL",
  ),
);

/** An account a journey created, with the sign-in secret it was given. */
export interface TestAccount {
  /** The account's id, as the user-management API names it. */
  id: string;
  /** The Email as stored and as typed on the sign-in page. */
  email: string;
  /** The display name. */
  name: string;
  /** The random sign-in secret, or an empty string when it has none. */
  passphrase: string;
}

/** Runs one helper command, feeding `input` on standard input. */
function runHelper(args: string[], input = ""): unknown {
  const output = execFileSync("uv", ["run", "python", HELPER, ...args], {
    cwd: BACKEND_DIR,
    env: HELPER_ENV,
    input,
    encoding: "utf8",
  });
  const lines = output.trim().split("\n");
  return JSON.parse(lines[lines.length - 1] ?? "null");
}

/** Options for a new account. */
export interface NewAccount {
  /** The display name; defaults to 王小明. */
  name?: string;
  /** The system role; defaults to user. */
  role?: "user" | "super_admin";
  /** What the random Email starts with; the mail stub refuses `mail-fail-`. */
  emailPrefix?: string;
}

/** Who a new account will be: a random Email and sign-in secret, not stored yet. */
export function newPerson(options: NewAccount = {}): Omit<TestAccount, "id"> {
  const tag = randomBytes(6).toString("hex");
  return {
    email: `${options.emailPrefix ?? "member-"}${tag}@example.com`,
    name: options.name ?? "王小明",
    passphrase: `Aa1${randomBytes(12).toString("base64url")}`,
  };
}

/**
 * Creates an active account with a local password and a random Email.
 *
 * @param options The name, the role and how the Email starts.
 * @returns The account, with its random sign-in secret.
 */
export function createAccount(options: NewAccount = {}): TestAccount {
  const { email, name, passphrase } = newPerson(options);
  const answer = runHelper(
    ["add", "--email", email, "--name", name, "--role", options.role ?? "user"],
    `${passphrase}\n`,
  );
  if (typeof answer !== "object" || answer === null || !("id" in answer)) {
    throw new Error("account_db.py answered something other than the new account's id.");
  }
  return { id: String(answer.id), email, name, passphrase };
}

/** One account as the database holds it, read back by id. */
export interface StoredAccount {
  /** The Email as stored. */
  email: string;
  /** The display name. */
  name: string;
  /** The system role. */
  role: "user" | "super_admin";
  /** Whether the account is active. */
  active: boolean;
  /** Whether it has a local password. */
  hasLocalPassword: boolean;
}

/** Reads one account back from this run's database. */
export function showAccount(id: string): StoredAccount {
  return runHelper(["show", "--id", id]) as StoredAccount;
}

/**
 * Changes an account's system role in the database, leaving its sessions
 * valid: the next session query reads the new role (spec 07-01 §邊界情況).
 */
export function setRole(email: string, role: "user" | "super_admin"): void {
  runHelper(["set", "--email", email, "--role", role]);
}

/** Deactivates (false) or reactivates (true) an account. */
export function setActive(email: string, active: boolean): void {
  runHelper(["set", "--email", email, "--active", active ? "true" : "false"]);
}

/** Leaves an account the way deleting it does, for a journey about what becomes of its roles. */
export function markDeleted(email: string): void {
  runHelper(["set", "--email", email, "--deleted"]);
}

/**
 * Moves every session of the account into the past.
 *
 * @param email The account.
 * @param startedDaysAgo Days since the sessions started.
 * @param seenDaysAgo Days since they were last refreshed.
 */
export function ageSessions(email: string, startedDaysAgo: number, seenDaysAgo: number): void {
  runHelper([
    "age",
    "--email",
    email,
    "--started-days-ago",
    String(startedDaysAgo),
    "--seen-days-ago",
    String(seenDaysAgo),
  ]);
}

/** Revokes every session of the account that is still active, as the platform does for a security event. */
export function revokeSessions(email: string): void {
  runHelper(["set", "--email", email, "--revoke-sessions"]);
}

/** The cookie that lasts as long as the sign-in itself. */
const ACCESS_COOKIE = "__Host-ls_at";

/**
 * Lets the browser live through the time until its sign-in is over, and one
 * minute more. Every cookie comes that much closer to the end the platform gave
 * it; those that pass it are gone, as the browser would have dropped them.
 * Which cookie is left is for the platform's answers to decide, not for this.
 *
 * It moves the browser's side only; `ageSessions` moves the platform's.
 *
 * @param context The signed-in browser context.
 */
export async function outliveSignIn(context: BrowserContext): Promise<void> {
  const cookies = await context.cookies();
  const access = cookies.find(({ name }) => name === ACCESS_COOKIE);
  if (access === undefined) throw new Error("The browser holds no sign-in to outlive.");
  const now = Date.now() / 1000;
  const passed = access.expires - now + 60;
  await context.clearCookies();
  // Everything but the end goes back as it was read; -1 stands for a cookie without one.
  const left = cookies
    .map((cookie) =>
      cookie.expires === -1 ? cookie : { ...cookie, expires: cookie.expires - passed },
    )
    .filter(({ expires }) => expires === -1 || expires > now);
  await context.addCookies(left);
}

/** One session row as the helper reports it. */
export interface SessionRow {
  /** When it started (ISO 8601). */
  startedAt: string;
  /** When it ended, or null while it is active. */
  revokedAt: string | null;
  /** When it was signed out of, or null. */
  loggedOutAt: string | null;
}

/** Lists the account's sessions, oldest first. */
export function sessionsOf(email: string): SessionRow[] {
  return runHelper(["sessions", "--email", email]) as SessionRow[];
}

/** What kind of one-time password link the helper writes (reset-password design D14). */
export type LinkPurpose = "reset" | "invite";

/** An account the helper created together with one one-time password link. */
export interface LinkHolder {
  /** The account's Email, as stored and as typed on the sign-in page. */
  email: string;
  /**
   * The link as the set-password page receives it: the path and the fragment
   * only, opened relative to baseURL. Like the mail's link it carries no
   * purpose (clarification D24).
   */
  linkPath: string;
}

/** The set-password page; the only place this file names it. */
const LINK_PAGE_PATH = "/account/reset-password";

/** Reads the helper's `{ email, token }` answer into a LinkHolder. */
function linkHolderFrom(answer: unknown): LinkHolder {
  if (
    typeof answer !== "object" ||
    answer === null ||
    !("email" in answer) ||
    typeof answer.email !== "string" ||
    !("token" in answer) ||
    typeof answer.token !== "string"
  ) {
    throw new Error("account_db.py answered something other than an Email and a link value.");
  }
  const fragment = new URLSearchParams({ token: answer.token });
  return { email: answer.email, linkPath: `${LINK_PAGE_PATH}#${fragment.toString()}` };
}

/**
 * Creates an invitee: an active account with no local password and one usable
 * invite link, 24 hours long. No sign-in cookie is issued.
 */
export function createInvitee(): LinkHolder {
  const tag = randomBytes(6).toString("hex");
  return linkHolderFrom(
    runHelper(["invite", "--email", `invitee-${tag}@example.com`, "--name", "受邀旅程"]),
  );
}

/**
 * Creates a new active account with one link of `purpose` that has already
 * expired. The row is inserted expired; no existing row is changed.
 */
export function createExpiredLink(purpose: LinkPurpose): LinkHolder {
  const tag = randomBytes(6).toString("hex");
  return linkHolderFrom(
    runHelper([
      "expire-link",
      "--email",
      `expired-${purpose}-${tag}@example.com`,
      "--name",
      "過期連結旅程",
      "--purpose",
      purpose,
    ]),
  );
}
