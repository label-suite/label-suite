// session.mjs — one person's browser in the QA environment (#1489).
//
// Every person gets a browser context of her own and signs in on the real sign-in page. The
// browser cannot leave this machine (the guard of scripts/sample-tasks/), and what the QA pages
// ask for must go to the QA environment's own addresses, never to the development servers.
// Every API answer the person receives is kept in memory, so a check can look for a value she
// must not be given, whether or not a page shows it.
import { signIn } from "../../e2e/shared/fixtures/roles.ts";
import { loadChromium } from "../sample-tasks/seed.mjs";
import { guardedLaunchOptions, startRefusingProxy } from "../sample-tasks/local-guard.mjs";
import { passphraseOf } from "./people.mjs";

const CSRF_COOKIE = "__Host-ls_csrf";
const DESKTOP = { width: 1440, height: 900 };

/** Only the host of a refused target: the rest of an address can carry what must not be written. */
function hostOf(target) {
  const { origin, protocol } = new URL(
    /^[a-z]+:/i.test(target) && target.includes("//") ? target : `https://${target}`,
  );
  return origin === "null" ? protocol : origin;
}

/** One person's open browser. */
export class RoleSession {
  constructor({ settings, person, browser, proxy, context, page, refused }) {
    Object.assign(this, { settings, person, page });
    this.browser = browser;
    this.proxy = proxy;
    this.context = context;
    this.refused = refused;
    /** @type {{ method: string, path: string, status: number, body: string }[]} */
    this.received = [];
    /** @type {Promise<void>[]} */
    this.pending = [];
    this.foreign = new Set();
    this.watch();
  }

  /** Records what every page of the context asks for and is answered. */
  watch() {
    const own = new Set([this.settings.baseUrl.origin, this.settings.apiUrl.origin]);
    this.context.on("request", (request) => {
      const url = new URL(request.url());
      if (url.protocol.startsWith("http") && !own.has(url.origin)) this.foreign.add(url.origin);
    });
    this.context.on("response", (response) => {
      const url = new URL(response.url());
      if (url.origin !== this.settings.apiUrl.origin) return;
      const entry = {
        method: response.request().method(),
        path: `${url.pathname}${url.search}`,
        status: response.status(),
        body: "",
      };
      this.received.push(entry);
      this.pending.push(
        response.text().then(
          (body) => {
            entry.body = body;
          },
          // A redirect or an answer to a page that is already gone has no body to read.
          () => {},
        ),
      );
    });
  }

  /**
   * How this browser left the QA environment, in words; empty when it did not. A request the guard
   * refused counts too: it did no harm, but a page of the platform tried it.
   */
  breaches() {
    const found = new Set();
    for (const target of this.refused) found.add(`想連到這台電腦以外的 ${hostOf(target)}，被擋下`);
    for (const origin of this.foreign) found.add(`連到 QA 環境以外的 ${origin}`);
    for (const page of this.context.pages()) {
      const url = new URL(page.url());
      const inside = url.protocol === "about:" || url.origin === this.settings.baseUrl.origin;
      if (!inside) found.add(`最後停在 QA 環境以外的 ${hostOf(page.url())}`);
    }
    return [...found];
  }

  /** Signs in on the sign-in page with the stored password. */
  async signIn() {
    await signIn(this.page, {
      email: this.person.email,
      passphrase: passphraseOf(this.settings, this.person.key),
    });
  }

  /** Every API answer so far, once all the bodies are read. */
  async answers() {
    await Promise.all(this.pending);
    return this.received;
  }

  /**
   * Calls the API with this person's session, from inside her page but past its controls. The call
   * leaves from the browser, so it carries the cookies and the origin a page's own call would.
   *
   * @returns {Promise<{ status: number, code: string | null, body: string, data: any }>}
   */
  async api(method, path, data) {
    if (new URL(this.page.url()).origin !== this.settings.baseUrl.origin) {
      throw new Error("直接呼叫 API 之前，要先在平台的頁面上。");
    }
    const cookies = await this.context.cookies(this.settings.apiUrl.origin);
    const token = cookies.find((cookie) => cookie.name === CSRF_COOKIE)?.value;
    const answer = await this.page.evaluate(
      async ({ url, options }) => {
        const response = await fetch(url, { ...options, credentials: "include" });
        return { status: response.status, body: await response.text() };
      },
      {
        url: new URL(path, this.settings.apiUrl).href,
        options: {
          method,
          headers: {
            ...(token === undefined ? {} : { "X-CSRF-Token": token }),
            ...(method === "POST" ? { "Idempotency-Key": crypto.randomUUID() } : {}),
            ...(data === undefined ? {} : { "Content-Type": "application/json" }),
          },
          ...(data === undefined ? {} : { body: JSON.stringify(data) }),
        },
      },
    );
    let envelope = null;
    try {
      envelope = JSON.parse(answer.body);
    } catch {
      // Not every answer is an envelope.
    }
    return { ...answer, code: envelope?.code ?? null, data: envelope?.data ?? null };
  }

  /** The mail the stub received for this person, oldest first. */
  async mails() {
    const url = new URL("/messages", this.settings.mailStubUrl);
    url.searchParams.set("to", this.person.email);
    return (await fetch(url)).json();
  }

  async close() {
    await this.browser.close();
    await this.proxy.close();
  }
}

/** Opens a browser for `person`; she is not signed in yet. */
export async function openSession(settings, person, { headed = false } = {}) {
  const refused = [];
  const proxy = await startRefusingProxy(refused);
  let browser;
  try {
    const chromium = await loadChromium();
    browser = await chromium.launch({ headless: !headed, ...guardedLaunchOptions(proxy.url) });
    const context = await browser.newContext({
      baseURL: settings.baseUrl.origin,
      locale: "zh-TW",
      timezoneId: "Asia/Taipei",
      viewport: DESKTOP,
      serviceWorkers: "block",
    });
    context.setDefaultTimeout(15_000);
    context.setDefaultNavigationTimeout(30_000);
    const page = await context.newPage();
    return new RoleSession({ settings, person, browser, proxy, context, page, refused });
  } catch (error) {
    await browser?.close();
    await proxy.close();
    throw error;
  }
}
