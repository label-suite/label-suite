/**
 * Every order in which things can happen around the answer of an item, instead of
 * the orders somebody thought of (#1483): he types, saves and submits, the task
 * goes back to draft and is published again, another browser saves, readings and
 * answers come late, in another order or not at all, and he goes away and comes
 * back. The rules (`round-rules`), the store of what is not saved and the chain of
 * the next items are the real ones; the platform and the page around them are the
 * smallest that can stand for them. The tests of the real page prove the wiring.
 */
import { afterEach, describe, expect, it } from "vitest";

import type { OutputAnswer } from "../answering/use-item-answer";
import { takeOff, type Flight } from "./late-next";
import { isStored, planOf, takeReading, wayOn, type Carried, type Loss } from "./round-rules";
import type { WriteResult } from "./send-answer";
import type { StoredOutput, StoredStatus } from "./stored-answer";
import {
  answerKey,
  answerRefused,
  answerSaved,
  beginWrite,
  changeAnswer,
  discardAnswer,
  endWrite,
  getAnswer,
  isUnsaved,
  pruneUnsavedAnswers,
  rememberSent,
  writeUnderWay,
  type AnswerWrite,
  type SentAnswer,
} from "./unsaved-answers";
import { leadClock } from "./use-lead-time";

const ITEMS = ["A", "B", "C"] as const;
type Item = (typeof ITEMS)[number];

/** What the platform has of an item in a round. */
interface Slot {
  status: StoredStatus;
  version: number;
  text: string;
}
/** An item as it was read or written into what is read. */
interface Reading extends Slot {
  round: number;
}
/** A write from its press to its answer. */
interface Request {
  item: Item;
  round: number;
  action: AnswerWrite;
  text: string;
  revision: number;
  opening: number;
  sent: SentAnswer | null;
  /** What was sent before and never got an answer: the platform is asked for that first. */
  earlier: SentAnswer | null;
  flight: Flight;
  /** What the platform made of it; null until it got there. */
  result: WriteResult | null;
  isKept: boolean;
}

/**
 * What can happen. 「first」 and 「last」 pick one of the writes that are under way.
 */
const EVENTS = [
  "type",
  "save",
  "submit",
  "reach",
  "refuse",
  "answer first",
  "answer last",
  "answer, no frame",
  "lose first",
  "publish",
  "other browser",
  "item arrives",
  "away and back",
  "other item",
] as const;
type Event = (typeof EVENTS)[number];

const keyOf = (item: string, round: number) =>
  answerKey({
    ...{ tabId: "tab", taskId: "task", runType: "dry_run", itemId: item },
    round: String(round),
  });
const contentOf = (text: string): StoredOutput[] => [
  { outputType: "text", value: { text }, bypassed: false, bypassReason: "" },
];
const NO_CONTROLS: readonly OutputAnswer[] = [];
const CLOCK = leadClock({ timestamp: "2026-12-31T00:00:00.000Z", receivedAt: 0 });
const textOf = (key: string) => {
  const value = getAnswer(key)?.content[0]?.value;
  return value != null && "text" in value ? value.text : null;
};

/** One run: the platform, the page, and what has to hold after every event. */
class Run {
  private round = 1;
  private slots = new Map<string, Slot>();
  /** Everything the platform ever stored, by its key. */
  private stored = new Set<string>();
  private at: Item = "A";
  private opening = 0;
  private cache = new Map<Item, Reading>();
  /** What a reading that is under way will say. */
  private arriving = new Map<Item, Reading>();
  private confirmed = false;
  private requests: Request[] = [];
  private closed = new Set<string>();
  /** What he typed and that is neither stored nor said to be gone, by its key. */
  private mine = new Map<string, string>();
  /** The rounds of an item that are over as the item itself said, or the refusal of its slot. */
  private over = new Set<string>();
  private known = new Set<string>();
  /** What was stored and whose answer said so. */
  private acknowledged = new Set<string>();
  private told: string[] = [];
  private count = 0;

  constructor() {
    pruneUnsavedAnswers([]);
    this.ask("A");
    this.arrive();
  }

  private slot(item: Item, round = this.round): Slot {
    return (
      this.slots.get(keyOf(item, round)) ?? {
        status: "pending",
        version: 0,
        text: `${String(round)}:`,
      }
    );
  }
  private put(item: Item, round: number, status: StoredStatus, text: string): void {
    const { version } = this.slot(item, round);
    this.slots.set(keyOf(item, round), { status, version: version + 1, text });
    this.stored.add(`${keyOf(item, round)} ${text}`);
  }
  private ask(item: Item): void {
    this.arriving.set(item, { ...this.slot(item), round: this.round });
  }

  /** The item on the page is drawn from what is read of it. */
  private draw(isConfirmed: boolean): void {
    const reading = this.cache.get(this.at);
    if (reading === undefined) return;
    if (isConfirmed) this.confirmed = true;
    const key = keyOf(this.at, reading.round);
    const loss = takeReading({
      key,
      isConfirmed,
      isGivenUp: false,
      start: {
        ...{
          status: reading.status,
          revision: `${String(reading.round)}.${String(reading.version)}`,
        },
        ...{ settings: "labels", outputs: NO_CONTROLS, content: contentOf(reading.text) },
        ...{ position: 1, clock: CLOCK },
      },
    });
    if (isConfirmed)
      for (let round = 1; round < reading.round; round += 1) this.over.add(keyOf(this.at, round));
    if (loss !== null) this.tellLoss(loss);
  }
  private tellLoss(loss: Loss): void {
    this.told.push(loss);
    if (loss === "notKnown") return;
    for (const [key, text] of this.mine) {
      const place = `${key} ${text}`;
      const isGone = textOf(key) !== text && !this.acknowledged.has(place);
      this.hold(!isGone || !this.stored.has(place), "「not stored」 is false");
    }
  }
  private arrive(): void {
    const reading = this.arriving.get(this.at);
    if (reading === undefined) return;
    this.arriving.delete(this.at);
    this.cache.set(this.at, reading);
    this.draw(true);
  }
  private open(item: Item): void {
    this.at = item;
    this.opening += 1;
    this.confirmed = false;
    this.draw(false);
    this.ask(item);
  }

  private press(action: AnswerWrite): boolean {
    const reading = this.cache.get(this.at);
    if (reading === undefined) return false;
    const key = keyOf(this.at, reading.round);
    const text = textOf(key);
    const kept = getAnswer(key);
    if (text === null || kept === null || this.closed.has(key)) return false;
    if (action === "draft" && reading.status === "submitted") return false;
    if (!beginWrite(key, action)) return false;
    const earlier = kept.sent;
    const sent = earlier === null ? rememberSent(key) : null;
    this.requests.push({
      ...{ item: this.at, round: reading.round, action, text, sent, earlier },
      ...{ revision: Number(kept.revision.split(".")[1]), opening: this.opening },
      ...{ flight: takeOff(String(reading.round)), result: null, isKept: false },
    });
    return true;
  }

  /**
   * Asks what became of the write before; it goes on from what is stored.
   *
   * @returns False when the item is of another round by now, so that nothing is sent.
   */
  private look(request: Request): boolean {
    const { item, round, text, earlier } = request;
    if (earlier === null) return true;
    if (round !== this.round) {
      request.result = { kind: "taken", isUnknown: true };
      return false;
    }
    const key = keyOf(item, round);
    const slot = this.slot(item);
    const isHis = JSON.stringify(earlier.content) === JSON.stringify(contentOf(slot.text));
    if (isHis) {
      // The page shows it as stored from now on.
      answerSaved(key, earlier, `${String(round)}.${String(slot.version)}`);
      this.acknowledged.add(`${key} ${slot.text}`);
    } else answerRefused(key, earlier);
    request.earlier = null;
    request.sent = rememberSent(key, contentOf(text));
    request.revision = Number(getAnswer(key)?.revision.split(".")[1]);
    return true;
  }

  /** The platform gets a write: it judges it by what is there now. */
  private reach(isRefused: boolean): boolean {
    const request = this.requests.find(({ result }) => result === null);
    if (request === undefined) return false;
    if (this.look(request)) request.result = this.judge(request, isRefused);
    return true;
  }
  private judge(request: Request, isRefused: boolean): WriteResult {
    const { item, round, action, text, revision } = request;
    const isOver = round !== this.round;
    if (isRefused) return { kind: isOver ? "closed" : "tooLarge" };
    if (isOver) return { kind: "taken" };
    if (revision !== this.slot(item).version) return { kind: "conflict" };
    this.put(item, round, action === "draft" ? "saved" : "submitted", text);
    request.isKept = true;
    if (action === "draft") return { kind: "saved" };
    const from = ITEMS.indexOf(item);
    const next = [...ITEMS.slice(from + 1), ...ITEMS.slice(0, from)].find(
      (other) => this.slot(other).status !== "submitted",
    );
    return { kind: "submitted", next: next ?? null };
  }

  private carried({ item, round }: Request): Carried {
    const reading = this.cache.get(item);
    if (reading === undefined || this.arriving.has(item)) return "unknown";
    return reading.round === round ? "same" : "other";
  }

  /** What the sending does with an answer (`send-answer`). */
  private settle(request: Request, result: WriteResult, carried: Carried): void {
    const { item, round, sent, text } = request;
    const key = keyOf(item, round);
    if (sent === null) return;
    if (!isStored(result)) {
      if (result.kind !== "unsure") answerRefused(key, sent);
      return;
    }
    const version = request.revision + 1;
    answerSaved(key, sent, `${String(round)}.${String(version)}`);
    this.acknowledged.add(`${key} ${text}`);
    if (carried === "same") {
      const status = result.kind === "saved" ? "saved" : "submitted";
      this.cache.set(item, { round, status, version, text });
      if (this.at === item) this.draw(this.confirmed);
    } else if (carried === "unknown" && this.cache.has(item)) this.ask(item);
  }

  /** An answer comes, or none: what the applying does with it, by the rules (`apply-result`). */
  private answer(request: Request | undefined, hasFrame: boolean, isLost = false): boolean {
    const result: WriteResult | null = isLost
      ? { kind: "unsure", traceId: null }
      : (request?.result ?? null);
    if (request === undefined || result === null) return false;
    this.apply(request, result, hasFrame);
    request.flight.end();
    return true;
  }
  private apply(request: Request, result: WriteResult, hasFrame: boolean): void {
    const { item, round, flight } = request;
    const key = keyOf(item, round);
    this.requests = this.requests.filter((other) => other !== request);
    const carried = this.carried(request);
    this.settle(request, result, carried);
    endWrite(key);
    if (result.kind === "submitted") flight.landed(item, result.next);

    const isHere = this.at === item && writeUnderWay(key) === null;
    const hasStayed = isHere && request.opening === this.opening && carried === "same";
    const plan = planOf(result, carried, isHere);
    const isTaken = result.kind === "taken" && !plan.isOver && hasFrame;
    // A refused slot is over; that a round is over is known from the item alone, not from the rule.
    if (isTaken) this.over.add(key);
    if (plan.isOver || isTaken) discardAnswer(key);
    if (result.kind === "closed") this.closed.add(key);
    this.tellResult(request, result, plan.words);
    if (isTaken && isHere) this.startOver();
    if (result.kind === "submitted")
      this.lead(request, result.next, { isHere, hasStayed, hasFrame });
  }
  /** Who has stayed needs no frame; the others need one, and it may not be there. */
  private lead(
    request: Request,
    next: string | null,
    { isHere, hasStayed, hasFrame }: Record<"isHere" | "hasStayed" | "hasFrame", boolean>,
  ): void {
    const { item, round, flight } = request;
    const fresh = hasFrame ? String(this.round) : null;
    const shown = hasStayed ? String(round) : fresh;
    if (isHere)
      this.go(wayOn(flight.nextNow(item, next), String(round), shown), request, hasStayed);
    this.known.add(keyOf(item, round));
  }
  private startOver(): void {
    this.cache.delete(this.at);
    this.confirmed = false;
    this.ask(this.at);
  }
  /** What a notice claims has to be so. */
  private tellResult(request: Request, result: WriteResult, words: "own" | Loss): void {
    const { item, round, text, isKept } = request;
    const key = keyOf(item, round);
    this.told.push(words === "own" ? result.kind : words);
    if (words === "notKnown") return;
    if (words === "own" && result.kind === "unsure") {
      // 「你填的內容還在」
      this.hold(getAnswer(key) !== null, "his input is not there any more");
      return;
    }
    if (words === "own" && isStored(result)) {
      this.hold(isKept, "「stored」 is false");
      return;
    }
    const place = `${key} ${text}`;
    const isStoredUnsaid = this.stored.has(place) && !this.acknowledged.has(place);
    this.hold(!isKept && !isStoredUnsaid, "「not stored」 is false");
  }
  private go(way: ReturnType<typeof wayOn>, { item, round }: Request, hasStayed: boolean): void {
    if (way === null) return;
    if (!hasStayed) this.hold(round === this.round, "led on by an answer of a round that is over");
    if (way === "list") {
      const left = ITEMS.filter((each) => this.slot(each, round).status !== "submitted");
      this.hold(left.length === 0, "sent to the list with something left");
      return;
    }
    const to = way.to as Item;
    this.hold(to !== item && !this.known.has(keyOf(to, round)), "led to an item that is submitted");
    this.open(to);
  }

  /** Something happens; false when it cannot now. */
  happen(event: Event): boolean {
    this.told = [];
    const done = this.step(event);
    if (done) this.check(event);
    return done;
  }
  private step(event: Event): boolean {
    const answered = this.requests.filter(({ result }) => result !== null);
    const steps: Record<Event, () => boolean> = {
      type: () => this.type(),
      save: () => this.press("draft"),
      submit: () => this.press("submission"),
      reach: () => this.reach(false),
      refuse: () => this.reach(true),
      "answer first": () => this.answer(answered[0], true),
      "answer last": () => answered.length > 1 && this.answer(answered.at(-1), true),
      "answer, no frame": () => this.answer(answered[0], false),
      "lose first": () => this.answer(this.requests[0], true, true),
      publish: () => {
        if (this.round === 3) return false;
        this.round += 1;
        return true;
      },
      "other browser": () => {
        if (this.slot(this.at).status !== "pending") return false;
        const text = `${String(this.round)}:another`;
        this.put(this.at, this.round, "saved", text);
        // It is none of his, so nothing that is said of his input is about it.
        this.acknowledged.add(`${keyOf(this.at, this.round)} ${text}`);
        return true;
      },
      "item arrives": () => {
        if (!this.arriving.has(this.at)) return false;
        this.arrive();
        return true;
      },
      "away and back": () => {
        this.open(this.at);
        return true;
      },
      "other item": () => {
        this.open(this.at === "A" ? "B" : "A");
        return true;
      },
    };
    return steps[event]();
  }
  private type(): boolean {
    const reading = this.cache.get(this.at);
    if (reading === undefined) return false;
    const key = keyOf(this.at, reading.round);
    if (getAnswer(key) === null || this.closed.has(key)) return false;
    this.count += 1;
    const text = `${String(reading.round)}:${String(this.count)}`;
    changeAnswer(key, { outputs: NO_CONTROLS, content: contentOf(text), position: 1 });
    this.mine.set(key, text);
    return true;
  }

  private hold(isTrue: boolean, what: string): void {
    if (!isTrue) throw new Error(what);
  }
  private check(event: Event): void {
    // What he typed is there, or it is stored in its round, or he was told that its round is over.
    for (const [key, text] of this.mine) {
      if (textOf(key) === text) continue;
      const isInPlace = this.stored.has(`${key} ${text}`);
      this.hold(isInPlace || this.over.has(key), "his input went without a reason");
      this.hold(
        isInPlace || this.told.length > 0 || event === "type",
        "his input went without a word",
      );
      this.mine.delete(key);
    }
    // Nothing of a round is in what is read of another.
    for (const { round, text } of this.cache.values())
      this.hold(text.startsWith(`${String(round)}:`), "an answer stands in another round");
    // A lock is there for as long as its own request.
    for (const item of ITEMS)
      for (let round = 1; round <= this.round; round += 1) {
        const key = keyOf(item, round);
        const isOnItsWay = this.requests.some((each) => each.item === item && each.round === round);
        this.hold((writeUnderWay(key) !== null) === isOnItsWay, "a lock without its request");
        this.hold(!this.closed.has(key) || round < this.round, "a running round is closed");
      }
    // What he sees can be answered.
    const reading = this.cache.get(this.at);
    if (reading !== undefined && this.confirmed && !this.arriving.has(this.at))
      this.hold(getAnswer(keyOf(this.at, reading.round)) !== null, "the controls take nothing");
  }

  /** Ends what is under way, for the next run. */
  end(): void {
    for (const { item, round, flight } of this.requests) {
      endWrite(keyOf(item, round));
      flight.end();
    }
    this.requests = [];
  }
  isUnsavedHere(): boolean {
    const reading = this.cache.get(this.at);
    return reading !== undefined && isUnsaved(keyOf(this.at, reading.round));
  }
}

/** Runs the events; returns the run, or null when the last one cannot happen there. */
function replay(events: readonly Event[]): Run | null {
  const run = new Run();
  try {
    for (const event of events) if (!run.happen(event)) return null;
    return run;
  } catch (error: unknown) {
    throw new Error(`${(error as Error).message}, after: ${events.join(" → ")}`, { cause: error });
  } finally {
    run.end();
  }
}

/** Runs every order of `length` more events after `first`, and counts them. */
function runAll(first: readonly Event[], length: number): number {
  let count = 0;
  const extend = (events: readonly Event[], left: number) => {
    for (const event of EVENTS) {
      const order = [...events, event];
      if (replay(order) === null) continue;
      count += 1;
      if (left > 1) extend(order, left - 1);
    }
  };
  extend(first, length);
  return count;
}

describe("whatever the order", () => {
  afterEach(() => {
    pruneUnsavedAnswers([]);
  });

  it.each([
    ["from the start", [], 5],
    ["with a submission on its way", ["type", "submit"], 5],
    [
      "with a draft stored whose answer is late, and the task published again",
      ["type", "save", "reach", "publish"],
      5,
    ],
    [
      "with a submission stored whose answer is late, seen in the new round",
      ["type", "submit", "reach", "publish", "away and back", "item arrives"],
      5,
    ],
    [
      "with two submissions on their way",
      ["submit", "other item", "item arrives", "submit", "reach", "reach"],
      4,
    ],
  ] as const)(
    "%s: nothing of his goes unsaid, no round touches another, and no word is false",
    (_name, first, length) => {
      const count = runAll(first, length);
      expect(count).toBeGreaterThan(1000);
    },
    60_000,
  );

  it("is no proof of nothing: what he typed is unsaved, and stored once its answer is there", () => {
    expect(replay(["type"])?.isUnsavedHere()).toBe(true);
    expect(replay(["type", "save", "reach", "answer first"])?.isUnsavedHere()).toBe(false);
  });
});
