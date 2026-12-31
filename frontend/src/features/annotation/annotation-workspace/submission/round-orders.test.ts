/**
 * Every order in which things can happen around the answer of an item, instead of
 * the orders somebody thought of (#1483): he types, saves and submits, the task
 * goes back to draft and is published again, another browser saves, readings and
 * answers come late, in another order or not at all, and he goes away and comes
 * back. The rules (`round-rules`), the store of what is not saved and the chain of
 * the next items are the real ones; the platform and the page around them are the
 * smallest that can stand for them. The tests of the real page prove the wiring.
 *
 * One order is left out: a write whose answer was lost and that is stored only after
 * the platform was asked for it and did not have it. To know of it, the store would
 * have to keep every write that was ever lost, and the model with it.
 */
import { afterEach, describe, expect, it } from "vitest";

import type { OutputAnswer } from "../answering/use-item-answer";
import { momentNow, withSubmitted, type FrameAnswer } from "../workspace-rules";
import { takeOff, type Flight } from "./late-next";
import {
  hasLater,
  isStored,
  planOf,
  takeReading,
  wayOn,
  type Carried,
  type Loss,
} from "./round-rules";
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
  /** A review was sent, so nothing of it can be changed. */
  isLocked: boolean;
}
/** An item as it was read or written into what is read. */
interface Reading extends Slot {
  round: number;
}
/** What a notice claims of an input: every sentence is one of these, or claims nothing of it. */
type Claim = "stored" | "notStored" | "notKnown";

/** A frame, with what the count in it is made of. */
interface Frame {
  answered: FrameAnswer;
  counted: ReadonlySet<Item>;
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
  isFirst: boolean;
  /** When it was sent. */
  sentAt: number;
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
  "a lost one is stored",
  "frame asked",
  "frame arrives",
  "review",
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
  /** It was read while a write of it was on its way. */
  private isPutAside = false;
  private requests: Request[] = [];
  private closed = new Set<string>();
  /** What he typed and that is neither stored nor said to be gone, by its key. */
  private mine = new Map<string, string>();
  /** The rounds of an item that are over as the item itself said, or the refusal of its slot. */
  private over = new Set<string>();
  private known = new Set<string>();
  /** What was stored and whose answer said so. */
  private acknowledged = new Set<string>();
  /** What was claimed, and of which item: of what he sent, or of what he changed since. */
  private told: { item: Item; claim: Claim }[] = [];
  /** Everything he typed. */
  private typed = new Set<string>();
  /** What he typed, sent and never got an answer for, by its key. */
  private unsettled = new Map<string, string>();
  private count = 0;
  /** Lost before the platform had them; they can still get there. */
  private strays: Request[] = [];
  private frame: Frame;
  private frameArriving: Frame | null = null;

  constructor() {
    pruneUnsavedAnswers([]);
    this.ask("A");
    this.arrive();
    this.frame = this.readFrame();
  }

  /** The frame as the platform gives it now. */
  private readFrame(): Frame {
    const counted = new Set(ITEMS.filter((item) => this.slot(item).status === "submitted"));
    const data = {
      ...{ taskName: "", outputTypes: [], itemNames: [], itemCount: ITEMS.length },
      ...{ submittedCount: counted.size, guidelineText: "", guidelineId: null, guidelineFiles: [] },
      ...{ guidelineConfirmationRequired: false, currentItem: null },
      ...{ cycleNo: this.round, roundNo: 1 },
    };
    return { answered: { serial: 0, asked: "", askedAt: momentNow(), frame: data }, counted };
  }

  private slot(item: Item, round = this.round): Slot {
    return (
      this.slots.get(keyOf(item, round)) ?? {
        status: "pending",
        version: 0,
        text: `${String(round)}:`,
        isLocked: false,
      }
    );
  }
  private put(item: Item, round: number, status: StoredStatus, text: string): void {
    const { version, isLocked } = this.slot(item, round);
    this.slots.set(keyOf(item, round), { status, version: version + 1, text, isLocked });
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
    this.isPutAside = this.requests.some(({ item }) => item === this.at);
    const key = keyOf(this.at, reading.round);
    const loss = takeReading({
      key,
      isConfirmed,
      isGivenUp: reading.isLocked,
      start: {
        ...{
          status: reading.status,
          revision: `${String(reading.round)}.${String(reading.version)}`,
        },
        ...{ settings: "labels", outputs: NO_CONTROLS, content: contentOf(reading.text) },
        ...{ position: 1, clock: CLOCK },
      },
    });
    if (isConfirmed) {
      for (let round = 1; round < reading.round; round += 1) this.over.add(keyOf(this.at, round));
      if (reading.isLocked) this.over.add(key);
    }
    if (loss !== null) this.tellLoss(loss);
  }
  private tellLoss(loss: Loss): void {
    this.claim(this.at, ...(loss === "both" ? (["notKnown", "notStored"] as const) : [loss]));
    if (loss === "notKnown") return;
    for (const [key, text] of this.mine) {
      const place = `${key} ${text}`;
      // Of two that go at once, the one without an answer is meant by the other sentence.
      const isOther = loss === "both" && this.unsettled.get(key) === text;
      const isGone = textOf(key) !== text && !this.acknowledged.has(place) && !isOther;
      this.hold(!isGone || !this.stored.has(place), "「not stored」 is false");
    }
  }
  private claim(item: Item, ...claims: readonly Claim[]): void {
    for (const claim of claims) this.told.push({ item, claim });
  }
  private isClaimed(key: string, claim: Claim): boolean {
    const round = Number(key.slice(key.lastIndexOf("\u0000") + 1));
    return this.told.some((each) => each.claim === claim && keyOf(each.item, round) === key);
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
    if (text === null || kept === null || this.closed.has(key) || reading.isLocked) return false;
    if (action === "draft" && reading.status === "submitted") return false;
    if (!beginWrite(key, action)) return false;
    const earlier = kept.sent;
    const sent = earlier === null ? rememberSent(key) : null;
    this.requests.push({
      ...{ item: this.at, round: reading.round, action, text, sent, earlier },
      ...{ revision: Number(kept.revision.split(".")[1]), opening: this.opening },
      ...{ flight: takeOff(String(reading.round)), result: null, isKept: false },
      ...{
        isFirst: action === "submission" && reading.status !== "submitted",
        sentAt: momentNow(),
      },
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
    this.unsettled.delete(key);
    request.earlier = null;
    request.sent = rememberSent(key, contentOf(text));
    request.sentAt = momentNow();
    if (isHis && slot.status === "submitted") request.isFirst = false;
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
  /** One nobody waits for gets there, as long as the platform was not asked for it yet. */
  private reachLate(): boolean {
    const request = this.strays.find(
      ({ item, round, sent }) => sent !== null && getAnswer(keyOf(item, round))?.sent === sent,
    );
    if (request === undefined) return false;
    this.strays = this.strays.filter((other) => other !== request);
    this.judge(request, false);
    return true;
  }
  private judge(request: Request, isRefused: boolean): WriteResult {
    const { item, round, action, text, revision } = request;
    const isOver = round !== this.round;
    if (isRefused) return { kind: isOver ? "closed" : "tooLarge" };
    if (isOver) return { kind: "taken" };
    const slot = this.slot(item);
    if (slot.isLocked) return { kind: "locked", lock: "in_review" };
    if (slot.status === "submitted" && action === "draft") return { kind: "alreadySubmitted" };
    if (revision !== slot.version) return { kind: "conflict" };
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
      // What he never changed, or knows to be stored, is nothing he could lose.
      else if (this.isTyped(key, text)) this.unsettled.set(key, text);
      return;
    }
    const version = request.revision + 1;
    answerSaved(key, sent, `${String(round)}.${String(version)}`);
    this.acknowledged.add(`${key} ${text}`);
    if (carried === "same") {
      const status = result.kind === "saved" ? "saved" : "submitted";
      this.cache.set(item, { round, status, version, text, isLocked: false });
      if (request.isFirst) this.raise(request);
      if (this.at === item) this.draw(this.confirmed);
    } else if (carried === "unknown" && this.cache.has(item)) this.ask(item);
  }

  /** Counts a first submission at once, and looks at what came of it. */
  private raise({ item, round, sentAt }: Request): void {
    const { answered, counted } = this.frame;
    this.frame = {
      answered: withSubmitted(answered, `${String(round)}/1`, sentAt),
      counted: new Set([...counted, item]),
    };
    if (answered.frame.cycleNo !== round) return;
    const { submittedCount } = this.frame.answered.frame;
    const isOlder = answered.askedAt < sentAt;
    if (isOlder) this.hold(submittedCount === counted.size + 1, "he is not counted");
  }

  /** An answer comes, or none: what the applying does with it, by the rules (`apply-result`). */
  private answer(request: Request | undefined, hasFrame: boolean, isLost = false): boolean {
    const result: WriteResult | null = isLost
      ? { kind: "unsure", traceId: null }
      : (request?.result ?? null);
    if (request === undefined || result === null) return false;
    if (isLost && request.result === null) this.strays.push(request);
    this.apply(request, result, hasFrame);
    // What was read while the write kept it from being taken is taken now.
    const isFree = !this.requests.some(({ item }) => item === this.at);
    if (isFree && this.isPutAside && this.confirmed) this.draw(true);
    // The frame is read again after every success; what was on its way before is given up.
    if (isStored(result)) {
      this.frameArriving = null;
      if (hasFrame) this.frame = this.readFrame();
    }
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
    const hasLost = (plan.isOver || isTaken) && this.drop(key, isTaken, plan.words);
    if (result.kind === "closed") this.closed.add(key);
    this.tellResult(request, result, plan.words, hasLost);
    if (isTaken && isHere) this.startOver();
    if (carried === "same") this.showSubmitted(request, result);
    if (result.kind === "submitted")
      this.lead(request, result.next, { isHere, hasStayed, hasFrame });
  }
  /** 「Not stored」 is said of all of it, the other words only of what he sent (`dropAnswer`). */
  private drop(key: string, isTaken: boolean, words: "own" | Loss): boolean {
    const saysNotStored = words === "notStored" || (isTaken && words === "own");
    const hasLost = !saysNotStored && hasLater(key);
    discardAnswer(key);
    return hasLost;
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
  /** A refusal that says that the item is submitted, or in review: that is shown, and read again. */
  private showSubmitted({ item, round }: Request, { kind }: WriteResult): void {
    if (kind !== "locked" && kind !== "alreadySubmitted") return;
    const isLocked = kind === "locked";
    const key = keyOf(item, round);
    if (isLocked) {
      this.over.add(key);
      discardAnswer(key);
    }
    const reading = this.cache.get(item);
    if (reading === undefined) return;
    this.cache.set(item, { ...reading, status: "submitted", isLocked });
    if (this.at === item) this.draw(this.confirmed);
    this.ask(item);
  }
  private startOver(): void {
    this.cache.delete(this.at);
    this.confirmed = false;
    this.ask(this.at);
  }
  /** What a notice claims has to be so. */
  private tellResult(
    request: Request,
    result: WriteResult,
    words: "own" | Loss,
    hasLost: boolean,
  ): void {
    const { item, round, text, isKept } = request;
    const key = keyOf(item, round);
    if (hasLost) this.claim(item, "notStored");
    if (words === "notKnown") {
      this.claim(item, "notKnown");
      return;
    }
    if (words === "own" && result.kind === "unsure") {
      // 「你填的內容還在」
      this.hold(getAnswer(key) !== null, "his input is not there any more");
      this.claim(item, "notKnown");
      return;
    }
    if (words === "own" && isStored(result)) {
      this.claim(item, "stored");
      this.hold(isKept, "「stored」 is false");
      return;
    }
    // Everything else says that it is not stored, and of a submitted item that this is why.
    this.claim(item, "notStored");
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
    if (done) this.check();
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
      "a lost one is stored": () => this.reachLate(),
      "frame asked": () => {
        this.frameArriving = this.readFrame();
        return true;
      },
      "frame arrives": () => {
        if (this.frameArriving === null) return false;
        this.frame = this.frameArriving;
        this.frameArriving = null;
        return true;
      },
      review: () => {
        const slot = this.slot(this.at);
        if (slot.status !== "submitted" || slot.isLocked) return false;
        this.slots.set(keyOf(this.at, this.round), { ...slot, isLocked: true });
        return true;
      },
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
    if (getAnswer(key) === null || this.closed.has(key) || reading.isLocked) return false;
    this.count += 1;
    const text = `${String(reading.round)}:${String(this.count)}`;
    changeAnswer(key, { outputs: NO_CONTROLS, content: contentOf(text), position: 1 });
    this.mine.set(key, text);
    this.typed.add(`${key} ${text}`);
    return true;
  }

  private hold(isTrue: boolean, what: string): void {
    if (!isTrue) throw new Error(what);
  }
  /**
   * What he typed last is there; or it is stored and he knows it; or its round is
   * over and he is told so of this very input: that it is not stored, and only when
   * it was sent and never answered that nobody knows.
   */
  private checkInputs(): void {
    for (const [key, text] of this.mine) {
      if (textOf(key) === text) continue;
      this.mine.delete(key);
      if (this.acknowledged.has(`${key} ${text}`) || this.isDrawn(key, text)) continue;
      this.hold(this.over.has(key), "his input went without a reason");
      const isUnknown = this.unsettled.get(key) === text;
      this.hold(
        this.isClaimed(key, isUnknown ? "notKnown" : "notStored"),
        `it is not said of this input that it is ${isUnknown ? "not known" : "not stored"}`,
      );
    }
    // What he sent before that and never got an answer for is another input.
    for (const [key, text] of this.unsettled) {
      if (getAnswer(key)?.sent != null) continue;
      this.unsettled.delete(key);
      if (this.isDrawn(key, text)) continue;
      this.hold(
        this.isClaimed(key, "notKnown"),
        "it is not said of what he sent that nobody knows",
      );
    }
  }
  /** He typed it, and does not know it to be stored. */
  private isTyped(key: string, text: string): boolean {
    const place = `${key} ${text}`;
    return this.typed.has(place) && !this.acknowledged.has(place);
  }
  /** The page shows that this very input is what is stored. */
  private isDrawn(key: string, text: string): boolean {
    const reading = this.cache.get(this.at);
    return reading?.text === text && keyOf(this.at, reading.round) === key;
  }
  private check(): void {
    this.checkInputs();
    // Nothing of a round is in what is read of another.
    for (const { round, text } of this.cache.values())
      this.hold(text.startsWith(`${String(round)}:`), "an answer stands in another round");
    // The count is never more than what is submitted in the round it is of.
    const { cycleNo, submittedCount } = this.frame.answered.frame;
    const isSubmitted = (item: Item) => this.slot(item, cycleNo ?? 0).status === "submitted";
    this.hold(submittedCount <= ITEMS.filter(isSubmitted).length, "more is counted than there is");
    // A lock is there for as long as its own request.
    for (const item of ITEMS)
      for (let round = 1; round <= this.round; round += 1) {
        const key = keyOf(item, round);
        const isOnItsWay = this.requests.some((each) => each.item === item && each.round === round);
        this.hold((writeUnderWay(key) !== null) === isOnItsWay, "a lock without its request");
        this.hold(!this.closed.has(key) || round < this.round, "a running round is closed");
      }
    // What he sees can be answered, and what is locked is what is stored.
    const reading = this.cache.get(this.at);
    if (reading === undefined || !this.confirmed || this.arriving.has(this.at)) return;
    const key = keyOf(this.at, reading.round);
    this.hold(getAnswer(key) !== null, "the controls take nothing");
    const isShown = !isUnsaved(key) || writeUnderWay(key) !== null;
    this.hold(!reading.isLocked || isShown, "a locked item shows what is not stored");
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
      4,
    ],
    [
      "with a submission stored, changed since, and the task published again",
      ["type", "submit", "type", "reach", "publish"],
      4,
    ],
    [
      "with a submission that was lost before the platform had it",
      ["type", "submit", "lose first"],
      4,
    ],
    [
      "back at an item that is submitted, which a review can lock",
      ["type", "submit", "reach", "answer first", "other item", "item arrives"],
      4,
    ],
    [
      "at an item of the new round beside a frame of the old one",
      ["publish", "away and back", "item arrives", "submit"],
      4,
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
