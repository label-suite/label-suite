/**
 * The mail stub of the default e2e run (self-register design D14; spec
 * e2e-testing 「e2e 自起的部署有設定寄信服務與 Google 登入」). The backend's
 * RESEND_API_BASE_URL points here, so no journey reaches the real mail
 * provider; journeys read the mail back to follow the verification link.
 *
 * Node standard library only. Mail is kept in memory for the life of the
 * process, which Playwright starts and stops with the run.
 *
 * - `POST /emails`: stores the JSON body, answers 200 with a message id. A mail
 *   with a recipient whose address starts with {@link FAILING_PREFIX} is refused
 *   with 500 and not kept, so a journey can see the provider fail
 *   (task-members-settings tasks 6.5).
 * - `GET /messages?to=<email>`: the bodies sent to that address, oldest first.
 * - `GET /health`: 200, for Playwright's readiness check.
 *
 * Run as `node shared/mail-stub/server.ts --host <host> --port <port>`; the
 * address is decided only in playwright.config.ts.
 */
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { parseArgs } from "node:util";

/** The largest body accepted, far above any mail the backend composes. */
const MAX_BODY_BYTES = 1_000_000;

/** Recipients whose address starts with this make the stub refuse the mail. */
export const FAILING_PREFIX = "mail-fail-";

/** Writes a JSON answer. */
function answer(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

/** Reads the whole request body as text, or null when it is too large. */
async function readBody(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      return null;
    }
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** The recipients of a stored mail body: `to` as a string or a list of strings. */
function recipientsOf(mail: unknown): string[] {
  if (typeof mail !== "object" || mail === null || !("to" in mail)) {
    return [];
  }
  const to: unknown = mail.to;
  if (typeof to === "string") {
    return [to];
  }
  return Array.isArray(to) ? to.filter((item): item is string => typeof item === "string") : [];
}

/**
 * Creates the stub server, not yet listening.
 *
 * @returns A Node HTTP server holding its own in-memory mailbox.
 */
export function createMailStub(): Server {
  const mailbox: unknown[] = [];
  return createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://stub.invalid");
    if (request.method === "GET" && url.pathname === "/health") {
      answer(response, 200, { status: "ok" });
      return;
    }
    if (request.method === "GET" && url.pathname === "/messages") {
      const to = (url.searchParams.get("to") ?? "").toLowerCase();
      answer(
        response,
        200,
        mailbox.filter((mail) => recipientsOf(mail).some((item) => item.toLowerCase() === to)),
      );
      return;
    }
    if (request.method === "POST" && url.pathname === "/emails") {
      void readBody(request).then((text) => {
        if (text === null) {
          answer(response, 413, { name: "payload_too_large" });
          return;
        }
        let mail: unknown;
        try {
          mail = JSON.parse(text);
        } catch {
          answer(response, 400, { name: "invalid_json" });
          return;
        }
        if (recipientsOf(mail).some((item) => item.toLowerCase().startsWith(FAILING_PREFIX))) {
          answer(response, 500, { name: "internal_server_error" });
          return;
        }
        mailbox.push(mail);
        answer(response, 200, { id: randomUUID() });
      });
      return;
    }
    answer(response, 404, { name: "not_found" });
  });
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { host: { type: "string" }, port: { type: "string" } },
  });
  const port = Number.parseInt(values.port ?? "", 10);
  if (values.host === undefined || !Number.isInteger(port)) {
    throw new Error("Usage: node shared/mail-stub/server.ts --host <host> --port <port>");
  }
  const server = createMailStub();
  server.listen(port, values.host);
  process.on("SIGTERM", () => server.close());
}
