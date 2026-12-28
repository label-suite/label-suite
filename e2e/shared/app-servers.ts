/**
 * The three processes a self-started deployment runs, described once: the mail
 * stub, the backend and the Vite dev server. playwright.config.ts starts them
 * for the e2e journeys and scripts/qa/ for the QA environment (#1489), so the
 * two cannot drift apart. Every address is the caller's: this file holds no
 * host, no port and no default.
 *
 * The backend's whole environment is given here and the root `.env` is never
 * read. Background work runs in the backend process, so there is no worker;
 * `redisUrl` has to be an address nothing listens on, because the backend
 * otherwise falls back to this machine's real Redis.
 */
import { BACKEND_DIR, E2E_DIR } from "./run-paths.ts";

/** Where the deployment is and what it may use. */
export interface AppServerOptions {
  /** The frontend's address, which is also the only origin the backend allows. */
  baseUrl: URL;
  /** The backend's address. */
  apiUrl: URL;
  /** The mail stub's address, which stands in for the mail provider. */
  mailStubUrl: URL;
  /** An address nothing listens on. */
  redisUrl: string;
  /** The backend's SQLite file; its secrets are written beside it. */
  sqlitePath: string;
  /** Where uploads go; the backend's own default when left out. */
  uploadRoot?: string;
  /** Whether trial-round IAA uses the stand-in instead of the real measures. */
  iaaStandIn: boolean;
  /** Counts as a configured credential and is valid nowhere. */
  placeholder: string;
  /** The Google sign-in entrance is shown, with placeholder credentials. */
  googleSignIn: boolean;
}

/** One process to start, and the address that answers once it is ready. */
export interface AppServer {
  /** What it is called in logs. */
  name: "mail-stub" | "backend" | "frontend";
  /** The directory it runs in. */
  cwd: string;
  /** The shell command. */
  command: string;
  /** Answers with a success once the process is ready. */
  url: string;
  /** What it needs on top of the caller's environment. */
  env: Record<string, string>;
}

/** Returns the URL's port, or the scheme's default port when none is given. */
export function portOf(url: URL): string {
  if (url.port !== "") {
    return url.port;
  }
  return url.protocol === "https:" ? "443" : "80";
}

/** The three processes, in the order they are started. */
export function appServers(options: AppServerOptions): AppServer[] {
  const { baseUrl, apiUrl, mailStubUrl, placeholder } = options;
  return [
    {
      name: "mail-stub",
      cwd: E2E_DIR,
      command: `node shared/mail-stub/server.ts --host ${mailStubUrl.hostname} --port ${portOf(mailStubUrl)}`,
      url: `${mailStubUrl.origin}/health`,
      env: {},
    },
    {
      name: "backend",
      cwd: BACKEND_DIR,
      command: `uv run alembic upgrade head && uv run uvicorn app.main:create_app --factory --host ${apiUrl.hostname} --port ${portOf(apiUrl)}`,
      url: `${apiUrl.origin}/api/v1/health`,
      env: {
        CORS_ALLOWED_ORIGINS: baseUrl.origin,
        SQLITE_PATH: options.sqlitePath,
        ...(options.uploadRoot === undefined ? {} : { UPLOAD_STORAGE_ROOT: options.uploadRoot }),
        CELERY_TASK_ALWAYS_EAGER: "true",
        IAA_STAND_IN_ENABLED: String(options.iaaStandIn),
        REDIS_URL: options.redisUrl,
        RESEND_API_KEY: placeholder,
        MAIL_FROM: "Label Suite <no-reply@example.com>",
        RESEND_API_BASE_URL: mailStubUrl.origin,
        PUBLIC_BASE_URL: baseUrl.origin,
        ...(options.googleSignIn
          ? {
              GOOGLE_CLIENT_ID: placeholder,
              GOOGLE_CLIENT_SECRET: placeholder,
              GOOGLE_REDIRECT_URI: `${baseUrl.origin}/account/google/callback`,
            }
          : {}),
      },
    },
    {
      name: "frontend",
      cwd: E2E_DIR,
      command: `pnpm --filter frontend dev --host ${baseUrl.hostname} --port ${portOf(baseUrl)}`,
      url: baseUrl.origin,
      env: { VITE_API_BASE_URL: apiUrl.origin },
    },
  ];
}
