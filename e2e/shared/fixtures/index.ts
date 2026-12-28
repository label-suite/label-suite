/**
 * The shared extension point of every e2e spec (testing-agent-rules T8;
 * system-design D8). Specs import `test` and `expect` from here, never from
 * `@playwright/test` directly, so that per-role `storageState` fixtures and
 * seed helpers can be added in one place later.
 *
 * Nothing here holds data: no answers, no test-set markers (Hard Rule 6).
 */
import { expect, test as base, type APIRequestContext } from "@playwright/test";

/** The custom `use` option playwright.config.ts sets (self-register design D14). */
export interface MailStubOptions {
  /**
   * The mail stub's origin in the default run; empty when no stub runs
   * (E2E_TARGET=compose). Set only by playwright.config.ts.
   */
  mailStubUrl: string;
}

/** One mail as the backend handed it to the mail provider. */
export interface StubMail {
  /** The recipients. */
  to: string[];
  /** The subject line. */
  subject: string;
  /** The plain-text body. */
  text: string;
}

/** Reads the mail the stub received. */
export interface Mailbox {
  /**
   * The mail sent to `email` so far, oldest first. Journeys wait for mail with
   * `expect.poll`, since the backend may hand it over after it has answered.
   */
  messagesTo: (email: string) => Promise<StubMail[]>;
}

/** The fixtures this project adds. */
interface ProjectFixtures {
  /** The mail stub's mailbox; fails the test when no stub runs. */
  mailbox: Mailbox;
  /**
   * Runs by itself: closes the browser contexts a test opened for more people
   * or devices. Playwright closes only the one behind `page`, and the browser
   * lives as long as its worker, so each other one kept its page, about 200 MB,
   * until the last test of the run.
   */
  closesContexts: void;
}

/** True when `value` is a list of strings. */
function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

/** True when `value` has the fields of a StubMail. */
function isStubMail(value: unknown): value is StubMail {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  return (
    "to" in value &&
    isStringList(value.to) &&
    "subject" in value &&
    typeof value.subject === "string" &&
    "text" in value &&
    typeof value.text === "string"
  );
}

/** Builds the mailbox on top of Playwright's request context. */
function mailboxFor(request: APIRequestContext, origin: string): Mailbox {
  return {
    async messagesTo(email) {
      const response = await request.get(`${origin}/messages`, { params: { to: email } });
      expect(response.status(), "the mail stub answers").toBe(200);
      const body: unknown = await response.json();
      if (!Array.isArray(body) || !body.every(isStubMail)) {
        throw new Error("The mail stub returned something other than a list of mail.");
      }
      return body;
    },
  };
}

/** Playwright's `test`, extended with this project's fixtures. */
export const test = base.extend<ProjectFixtures, MailStubOptions>({
  closesContexts: [
    async ({ browser }, use) => {
      await use();
      await Promise.all(browser.contexts().map((context) => context.close()));
    },
    { auto: true },
  ],
  mailStubUrl: ["", { option: true, scope: "worker" }],
  mailbox: async ({ request, mailStubUrl }, use) => {
    if (mailStubUrl === "") {
      throw new Error("No mail stub runs in this mode; mailStubUrl is unset.");
    }
    await use(mailboxFor(request, mailStubUrl));
  },
});

export { expect };
