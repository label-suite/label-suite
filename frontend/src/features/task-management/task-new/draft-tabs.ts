/**
 * What the open browser tabs tell each other about New Task's saves (design
 * D3). A closed tab runs no code, so a tab asks the others which saves are
 * theirs before it deletes the rest. A browser tab opened as a copy of another
 * starts with a copy of its sessionStorage, the tab id included, so a page
 * that starts with an id asks first whether an open tab holds it; when two
 * such pages ask at the same moment, exactly one of them keeps it.
 */
import type { ChannelPort } from "./draft-persistence";
import { isRecord } from "./draft-saved";

/** What the tabs talk through. */
export interface DraftTabsDeps {
  /** Opens the channel; null when the browser has none. */
  openPort: () => ChannelPort | null;
  /** This tab's id now. */
  tabId: () => string | null;
  /** Waits as long as the other tabs have to answer. */
  waitForAnswers: () => Promise<void>;
}

/** An id this tab is asking about. */
interface Asking {
  id: string;
  /** Tells two tabs asking about the same id apart; the smaller one keeps it. */
  token: string;
  /** Another tab holds the id. */
  lose: () => void;
}

/** A message about one tab id; `token` is the asking tab's, where one asks. */
interface TabMessage {
  type: unknown;
  tabId: string | null;
  token: string | null;
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function readMessage(message: unknown): TabMessage | null {
  return isRecord(message)
    ? { type: message.type, tabId: text(message.tabId), token: text(message.token) }
    : null;
}

/** This tab's side of the talk. */
export class DraftTabs {
  private readonly alive = new Set<string>();
  /** Opened once this tab has a save or asks the others; undefined before. */
  private port: ChannelPort | null | undefined;
  private asking: Asking | null = null;

  constructor(private readonly deps: DraftTabsDeps) {}

  /** Starts answering for this tab's id. */
  open(): ChannelPort | null {
    if (this.port !== undefined) return this.port;
    this.port = this.deps.openPort();
    this.port?.listen((message) => {
      const read = readMessage(message);
      if (read !== null) this.hear(read);
    });
    return this.port;
  }

  /** True when no other open tab holds `id`; at once where there is no channel to ask over. */
  async claim(id: string): Promise<boolean> {
    const port = this.open();
    if (port === null) return true;
    const token = crypto.randomUUID();
    const lost = new Promise<boolean>((resolve) => {
      this.asking = {
        id,
        token,
        lose: () => {
          resolve(false);
        },
      };
    });
    port.postMessage({ type: "claim", tabId: id, token });
    const unanswered = this.deps.waitForAnswers().then(() => true);
    const mine = await Promise.race([lost, unanswered]);
    this.asking = null;
    return mine;
  }

  /** The ids the other open tabs answer with. */
  async others(): Promise<ReadonlySet<string>> {
    this.alive.clear();
    this.open()?.postMessage({ type: "ping" });
    await this.deps.waitForAnswers();
    return new Set(this.alive);
  }

  private hear({ type, tabId, token }: TabMessage): void {
    if (type === "ping") {
      const own = this.deps.tabId();
      if (own !== null) this.port?.postMessage({ type: "here", tabId: own });
    } else if (type === "here" && tabId !== null) {
      this.alive.add(tabId);
    } else if (type === "taken" && token !== null && token === this.asking?.token) {
      this.asking.lose();
    } else if (type === "claim" && tabId !== null && token !== null) {
      this.answerClaim(tabId, token);
    }
  }

  /** Another tab asks about `id`: this one says so when it holds it, or asked first by token. */
  private answerClaim(id: string, token: string): void {
    if (this.asking?.id === id && this.asking.token > token) {
      this.asking.lose();
    } else if (this.asking?.id === id || this.deps.tabId() === id) {
      this.port?.postMessage({ type: "taken", tabId: id, token });
    }
  }
}
