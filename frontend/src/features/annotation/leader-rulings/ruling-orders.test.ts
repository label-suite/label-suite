/**
 * Every order in which a ruling, its answer, other people and he himself may
 * meet (leader-rulings clarification Q17; tasks §共同規則). The platform is a
 * small model that knows what is stored; the rules, the store and the sending
 * are the real ones. Whatever the order: nothing he chose goes without a word
 * about that very input, no word is false, and nobody is taken away from where
 * he is.
 */
import { afterEach, describe, expect, it } from "vitest";

import { ApiError } from "@/api/api-error";
import type { ReviewArbitrationRequest } from "@/api/generated/label-suite.schemas";

import { reasoned, chosen } from "../annotation-workspace/review/arbitration/unsaved-rulings";
import type { WorkspaceNotice } from "../annotation-workspace/workspace-notice";
import { openAfterReading, type RowsRead, type UnitRow } from "./ruling-rows";
import {
  deliverRuling,
  type RulingDesk,
  type RulingPorts,
  type RulingWords,
} from "./ruling-results";
import { findMissing } from "./ruling-search";
import type { RulingPlatform } from "./send-leader-ruling";
import {
  beginRuling,
  changeRuling,
  discardTabRulings,
  getRuling,
  hasUnsavedLeaderRulings,
  isSendingRuling,
  openUnit,
  openUnitOf,
  pruneUnsavedLeaderRulings,
  readRuling,
  restartRuling,
  rulingKey,
  rulingsOf,
} from "./unsaved-leader-rulings";

const WORKSPACE = rulingsOf({ tabId: "tab", taskId: "task", runType: "official_run" });
const UNITS = ["a", "b"] as const;
type Unit = (typeof UNITS)[number];
const RANGE = { limit: 20, offset: 0 };

const refusal = (code: string, status = 409) =>
  new ApiError({ kind: "http", message: code, status, code });
const lostAnswer = () => new ApiError({ kind: "network", message: "lost" });

/** What the platform knows of a unit. */
interface Stored {
  revision: number;
  /** What stands, by the reason he wrote; "others" for somebody else's; null while it is open. */
  ruled: string | null;
  isWithArbiter: boolean;
  /** The platform does not have it any more: whatever is asked about it is not found. */
  isGone: boolean;
}

/** What a notice claims: every sentence is one of these. */
type Claim = "done" | "notStored" | "unsure" | "notKnown";

const WORDS: RulingWords = {
  unit: ({ sampleId }) => sampleId,
  list: (units) => units.join(""),
  done: (unit) => `done:${unit}`,
  arbiterNow: (unit) => `notStored:${unit}`,
  noLonger: (unit) => `notStored:${unit}`,
  alreadyRuled: "notStored",
  reviewChanged: "notStored",
  ownFirst: "own",
  tooLarge: "large",
  unsure: "unsure",
  notKnown: "notKnown",
  incomplete: "incomplete",
  misfit: () => "misfit",
  of: (unit, message) => `${message}:${unit}`,
};

/** A ruling on its way: it reaches the platform, and its answer may be lost. */
interface Flight {
  body: ReviewArbitrationRequest;
  unit: Unit;
  answer: (() => void) | null;
  reach: () => void;
  lose: () => void;
}

/** Something that is asked by itself: it is answered as it was then, sooner or later or never. */
interface Question {
  answer: () => void;
  fail: () => void;
}

const EVENTS = [
  ...["type", "other", "press", "reach", "answer", "lose"],
  ...["ruled elsewhere", "arbiter", "arbiter gone", "removed", "review", "list"],
  ...[
    "leave",
    "leave page",
    "back",
    "ask",
    "reload",
    "found out",
    "last found out",
    "not found out",
  ],
] as const;
type Event = (typeof EVENTS)[number];

/** Lets everything go on that waits for nothing but its turn. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 24; turn += 1) await Promise.resolve();
}

class Run {
  private stored = new Map<Unit, Stored>(
    UNITS.map((unit) => [unit, { revision: 1, ruled: null, isWithArbiter: false, isGone: false }]),
  );
  private flights: Flight[] = [];
  private questions: Question[] = [];
  /** A question that failed: what it was about is not known yet. */
  private failures = 0;
  /** What was sent of each unit and never answered. */
  private lost = new Map<Unit, Set<string>>();
  private rows: UnitRow[] = [];
  private before: RowsRead | null = null;
  private isDrawn = true;
  /** The page of the task; without it there is no block either. */
  private isPageThere = true;
  private isAsked = false;
  private counter = 0;
  /** What he wrote last, by the unit. */
  private mine = new Map<Unit, string>();
  /** The units he knows to be ruled on by him, or that nobody could find out about. */
  private done = new Set<Unit>();
  private told: { unit: Unit; claim: Claim; isTogether: boolean }[] = [];
  /** Where the focus was taken to by a result. */
  private taken: { from: string | null | undefined; to: string | null }[] = [];

  /** @param isNoted Whether it is noted, when something begins, who would hear of it. */
  constructor(private readonly isNoted: boolean) {}

  start(): void {
    this.list();
  }

  private isHis = (unit: Unit) => {
    const { ruled, isWithArbiter, isGone } = this.at(unit);
    return ruled === null && !isWithArbiter && !isGone;
  };
  private at(unit: Unit): Stored {
    const found = this.stored.get(unit);
    if (found === undefined) throw new Error("no unit");
    return found;
  }
  private key = (unit: string) => rulingKey(WORKSPACE, unit);
  private open(): Unit | null {
    const open = openUnitOf(WORKSPACE);
    return UNITS.find((unit) => unit === open) ?? null;
  }

  /** What the platform does with a ruling: his very own is answered again. */
  private store(unit: Unit, body: ReviewArbitrationRequest, isPressed: boolean): void {
    const now = this.at(unit);
    const text = body.items[0]?.reason ?? "";
    if (now.isGone) throw refusal("NOT_FOUND", 404);
    if (now.ruled === text) return;
    if (now.ruled !== null) throw refusal("ARBITRATION_ALREADY_RULED");
    if (body.reviewRevision !== String(now.revision)) throw refusal("ARBITRATION_REVIEW_CHANGED");
    if (now.isWithArbiter) throw refusal("LEADER_RULING_NOT_OPEN");
    if (!isPressed) throw this.break("something was stored that he did not press for");
    now.ruled = text;
  }
  /** Ends the run with what went wrong, wherever that was found. */
  private break(what: string): Error {
    this.failure ??= what;
    return new Error(what);
  }
  private platform(unit: Unit, first: { isFlight: boolean }): RulingPlatform {
    return {
      send: (body) => {
        // What is asked about an earlier one is answered at once; his own press travels.
        if (!first.isFlight)
          return this.ask(() => {
            this.store(unit, body, false);
          }).catch((error: unknown) => {
            this.refuse(unit, body, error);
            throw error;
          });
        first.isFlight = false;
        return new Promise<void>((resolve, reject: (error: Error) => void) => {
          const flight: Flight = {
            ...{ body, unit, answer: null },
            reach: () => {
              try {
                this.store(unit, body, true);
                flight.answer = () => {
                  // An answer nobody could be told of is none.
                  if (!this.isNoted && !this.isPageThere) this.leaveOpen(unit, body);
                  resolve();
                };
              } catch (caught: unknown) {
                const error = caught instanceof Error ? caught : new Error("unknown");
                flight.answer = () => {
                  this.refuse(unit, body, error);
                  reject(error);
                };
              }
            },
            lose: () => {
              this.leaveOpen(unit, body);
              reject(lostAnswer());
            },
          };
          this.flights.push(flight);
        });
      },
      read: () =>
        this.ask(() => {
          if (!this.isHis(unit)) throw refusal("NOT_FOUND", 404);
          return { revision: String(this.at(unit).revision) };
        }),
      list: () => this.ask(() => undefined),
    };
  }
  private leaveOpen(unit: Unit, { items }: ReviewArbitrationRequest): void {
    const texts = this.lost.get(unit) ?? new Set();
    this.lost.set(unit, texts.add(items[0]?.reason ?? ""));
  }
  /** Refused because the unit is ruled on, it is certain that this one does not stand. */
  private refuse(unit: Unit, body: ReviewArbitrationRequest, error: unknown): void {
    if (!(error instanceof Error) || error.message !== "ARBITRATION_ALREADY_RULED") return;
    this.lost.get(unit)?.delete(body.items[0]?.reason ?? "");
  }
  /** The platform decides at once; when he hears of it is another matter. */
  private ask<Answer>(give: () => Answer): Promise<Answer> {
    return new Promise((resolve, reject: (error: Error) => void) => {
      let answer: () => void;
      try {
        const given = give();
        answer = () => {
          resolve(given);
        };
      } catch (caught: unknown) {
        const error = caught instanceof Error ? caught : new Error("unknown");
        answer = () => {
          reject(error);
        };
      }
      const fail = () => {
        this.failures += 1;
        reject(lostAnswer());
      };
      this.questions.push({ answer, fail });
    });
  }

  /** Only the page of the task hears of the rulings; what it once gave tells him anywhere. */
  private listener = (): RulingPorts["notify"] =>
    this.isPageThere
      ? (notice) => {
          this.hear(notice);
        }
      : null;
  private desk: RulingDesk = {
    listener: () => (this.isNoted ? this.listener() : null),
    ports: (first) => this.ports(first),
  };
  private ports = (first: RulingPorts["notify"]): RulingPorts => ({
    words: WORDS,
    notify: this.listener() ?? first,
    shown: this.isDrawn
      ? {
          rows: () => this.rows,
          focus: (to) => {
            this.taken.push({ from: this.focused, to });
          },
        }
      : null,
    isAway: this.isAsked || !this.isPageThere,
    drop: (unitId) => {
      this.rows = this.rows.filter((row) => row.unitId !== unitId);
      this.draw();
      return Promise.resolve();
    },
    reread: () => undefined,
    onLost: () => undefined,
  });
  /** Where he was when a result came. */
  private focused: string | null | undefined;
  /** How often he had been taken somewhere by then. */
  private moves = 0;

  private hear({ message, description }: WorkspaceNotice): void {
    const sentences = [message, description].filter((each) => each !== undefined);
    for (const sentence of sentences) {
      const [claim, name] = sentence.split(":");
      // At the unit itself its name is left out.
      const units = name === undefined ? [this.settling] : UNITS.filter((u) => name.includes(u));
      for (const unit of units) {
        if (unit === null) throw new Error("a notice about no unit");
        if (claim === "done" || claim === "notStored" || claim === "unsure" || claim === "notKnown")
          this.hold(unit, claim, sentences.length > 1);
      }
    }
  }
  private settling: Unit | null = null;
  /** Why a claim about a unit is false; null when it is true of the input it is about. */
  private lieIn(unit: Unit, claim: Claim, isTogether: boolean): string | null {
    const { ruled } = this.at(unit);
    const last = this.mine.get(unit);
    const isHisOwn = ruled !== null && ruled !== "others";
    if (claim === "notKnown") return this.hasOpen(unit) ? null : "「not known」 is false";
    if (claim === "done") {
      if (!isHisOwn) return "「done」 is false";
      const isLater = last !== undefined && last !== ruled;
      return isLater && !isTogether ? "what he wrote since is lost without a word" : null;
    }
    if (claim !== "notStored") return null;
    if (last !== undefined && last === ruled) return "「not stored」 is false";
    return isHisOwn && !isTogether ? "what he had sent stands, and he is not told" : null;
  }
  /** Something he sent was neither answered nor refused. */
  private hasOpen = (unit: Unit): boolean => (this.lost.get(unit)?.size ?? 0) > 0;
  private hold(unit: Unit, claim: Claim, isTogether: boolean): void {
    const lie = this.lieIn(unit, claim, isTogether);
    if (lie !== null) throw new Error(lie);
    this.told.push({ unit, claim, isTogether });
    if (claim === "done" || claim === "notKnown") this.done.add(unit);
  }

  /** Draws the rows as the block does. */
  private draw(): void {
    if (!this.isDrawn) return;
    const now = { ...RANGE, rows: this.rows };
    openUnit(WORKSPACE, openAfterReading(openUnitOf(WORKSPACE), this.before, now));
    this.before = now;
    this.read();
  }
  /** The open unit is read. */
  private read(): void {
    const unit = this.open();
    if (unit === null || !this.isHis(unit)) return;
    readRuling(this.key(unit), unit, this.startOf(unit));
  }
  private startOf = (unit: Unit) => ({
    sampleId: unit,
    annotator: { name: unit, shortCode: null, deletedCode: null },
    place: { range: RANGE, index: UNITS.indexOf(unit) },
    revision: String(this.at(unit).revision),
    readAt: { timestamp: "2026-12-31T08:00:00.000Z", receivedAt: 0 },
  });
  private list(): void {
    this.rows = UNITS.filter(this.isHis).map((unitId) => ({ unitId, isBlocked: false }));
    this.draw();
    const { failures } = this;
    // Of one that is on its way its own answer tells, or the next reading.
    const busy = new Set(UNITS.filter((unit) => isSendingRuling(this.key(unit))));
    const { rows } = this;
    findMissing(
      WORKSPACE,
      rows,
      () => Promise.resolve(false),
      (unitId) => this.platform(unitId as Unit, { isFlight: false }),
      this.desk,
    ).then(
      () => {
        // While nobody hears, it has to wait until he is back.
        const isHeard = this.isNoted || this.isPageThere;
        if (isHeard && this.failures === failures && this.rows === rows) this.expectKnown(busy);
      },
      (error: unknown) => {
        this.break(error instanceof Error ? error.message : "unknown");
      },
    );
  }
  /** Once all of it was asked about, it is known of each unit whether it is still his. */
  private expectKnown(busy: ReadonlySet<Unit>): void {
    for (const unit of UNITS) {
      const isListed = this.rows.some(({ unitId }) => unitId === unit);
      if (isListed || this.isHis(unit) || busy.has(unit) || isSendingRuling(this.key(unit)))
        continue;
      if (getRuling(this.key(unit)) !== null)
        this.break("it is not his any more, and he is not told");
      const { ruled } = this.at(unit);
      if (ruled !== null && ruled !== "others" && !this.done.has(unit))
        this.break("his ruling stands, and he never hears of it");
    }
  }

  private press(): boolean {
    const unit = this.open();
    if (unit === null || !this.isDrawn || this.isAsked) return false;
    const [made] = getRuling(this.key(unit))?.rulings.made ?? [];
    if (made == null || made.choice === null) return false;
    const sent = beginRuling(this.key(unit));
    if (sent === null) return false;
    const { choice, reason } = made;
    const body: ReviewArbitrationRequest = {
      ...{ reviewRevision: sent.revision, startedAt: "", leadTimeMs: 1 },
      items: [{ outputType: "t", itemKey: "k", choice, reason }],
    };
    const platform = this.platform(unit, { isFlight: true });
    // Where he is, and at which unit, as the result comes.
    const desk: RulingDesk = {
      ...this.desk,
      ports: (first) => {
        this.settling = unit;
        this.focused = openUnitOf(WORKSPACE);
        this.moves = this.taken.length;
        return this.ports(first);
      },
    };
    const { unanswered } = sent;
    void deliverRuling(
      {
        workspace: WORKSPACE,
        unitId: unit,
        body,
        unanswered,
        platform,
        onBlocked: () => undefined,
      },
      desk,
    )
      .then(() => {
        this.settling = null;
        const isAt = this.focused === unit && this.isDrawn && !this.isAsked;
        if (this.taken.length > this.moves && !isAt) throw new Error("he was taken away");
      })
      .catch((error: unknown) => {
        this.failure = error instanceof Error ? error.message : "unknown";
      });
    return true;
  }
  private failure: string | null = null;

  private type(): boolean {
    const unit = this.open();
    if (unit === null || !this.isDrawn || this.isAsked) return false;
    this.counter += 1;
    const text = `t${String(this.counter)}`;
    const before = getRuling(this.key(unit))?.rulings;
    changeRuling(this.key(unit), (now) => reasoned(chosen(now, 0, "annotator"), 0, text));
    if (getRuling(this.key(unit))?.rulings === before) return false;
    this.mine.set(unit, text);
    return true;
  }
  private change(unit: Unit, by: (stored: Stored) => void): boolean {
    if (!this.isHis(unit)) return false;
    by(this.at(unit));
    return true;
  }
  private deliver(isLost: boolean): boolean {
    const at = this.flights.findIndex(({ answer }) => isLost || answer !== null);
    const [flight] = at < 0 ? [] : this.flights.splice(at, 1);
    if (flight === undefined) return false;
    if (isLost) flight.lose();
    else flight.answer?.();
    return true;
  }
  private reload(): boolean {
    const unit = this.open();
    if (unit === null || !this.isDrawn || getRuling(this.key(unit))?.isChanged !== true)
      return false;
    if (!this.isHis(unit)) return false;
    restartRuling(this.key(unit), unit, this.startOf(unit));
    // He gave it up himself.
    this.mine.delete(unit);
    return true;
  }

  private toOther(): boolean {
    const other = this.rows.find(({ unitId }) => unitId !== this.open());
    if (other === undefined || !this.isDrawn || this.isAsked) return false;
    openUnit(WORKSPACE, other.unitId);
    this.read();
    return true;
  }
  private reach(): boolean {
    const flight = this.flights.find(({ answer }) => answer === null);
    flight?.reach();
    return flight !== undefined;
  }
  private reread(): boolean {
    if (this.isDrawn) this.list();
    return this.isDrawn;
  }
  private hearAnswer(which: "first" | "last" | "lost"): boolean {
    const question = which === "last" ? this.questions.pop() : this.questions.shift();
    if (which === "lost") question?.fail();
    else question?.answer();
    return question !== undefined;
  }
  private withArbiter(isThere: boolean): boolean {
    const now = [...this.stored.values()].filter(({ isWithArbiter }) => isWithArbiter !== isThere);
    for (const stored of now) stored.isWithArbiter = isThere;
    return now.length > 0;
  }
  private leaveBlock(): boolean {
    if (!this.isDrawn || this.isAsked) return false;
    this.isDrawn = false;
    this.before = null;
    return true;
  }
  private comeBack(): boolean {
    if (this.isDrawn) return false;
    this.isDrawn = true;
    this.isPageThere = true;
    this.list();
    return true;
  }

  private readonly acts: Record<Event, () => boolean> = {
    type: () => this.type(),
    other: () => this.toOther(),
    press: () => this.press(),
    reach: () => this.reach(),
    answer: () => this.deliver(false),
    lose: () => this.deliver(true),
    "ruled elsewhere": () =>
      this.change("a", (stored) => {
        stored.ruled = "others";
      }),
    // One who may rule on everything, for a while.
    arbiter: () => this.withArbiter(true),
    "arbiter gone": () => this.withArbiter(false),
    "found out": () => this.hearAnswer("first"),
    "last found out": () => this.questions.length > 1 && this.hearAnswer("last"),
    "not found out": () => this.hearAnswer("lost"),
    removed: () => {
      const { isGone } = this.at("a");
      this.at("a").isGone = true;
      return !isGone;
    },
    review: () =>
      this.change("a", (stored) => {
        stored.revision += 1;
      }),
    list: () => this.reread(),
    leave: () => this.leaveBlock(),
    "leave page": () => {
      if (!this.isPageThere || this.isAsked) return false;
      this.leaveBlock();
      this.isPageThere = false;
      return true;
    },
    back: () => this.comeBack(),
    ask: () => {
      this.isAsked = !this.isAsked;
      return true;
    },
    reload: () => this.reload(),
  };
  /** @returns Whether the event could happen. */
  async step(event: Event): Promise<boolean> {
    // Only what is said as it goes is said of what goes.
    this.told = [];
    const done = this.acts[event]();
    await settle();
    if (this.failure !== null) throw new Error(this.failure);
    if (done) this.check();
    return done;
  }

  /** Ends the run: nothing of it may still be on its way in the next one. */
  async finish(): Promise<void> {
    discardTabRulings("tab");
    // What is asked because of an answer has to end, too.
    while (this.flights.length + this.questions.length > 0) {
      for (const flight of this.flights.splice(0)) flight.lose();
      for (const question of this.questions.splice(0)) question.fail();
      await settle();
    }
  }

  /**
   * What he wrote last is there, and asked about before the page goes; or it stands
   * and he knows it, or he knows that it is not stored. Only of what he had sent and
   * never got an answer for may he hear that nobody knows.
   */
  private check(): void {
    for (const [unit, text] of this.mine) {
      const made = getRuling(this.key(unit))?.rulings.made[0];
      if (made?.reason === text) {
        if (!hasUnsavedLeaderRulings()) throw new Error("nobody would ask before a reload");
        continue;
      }
      const isListed = this.rows.some(({ unitId }) => unitId === unit);
      if (isListed && this.isHis(unit)) throw new Error("it is his, and what he chose is gone");
      const isTold = (claim: Claim) =>
        this.told.some((each) => each.unit === unit && each.claim === claim);
      const claim = this.at(unit).ruled === text ? "done" : "notStored";
      const isUnknown = this.lost.get(unit)?.has(text) === true && isTold("notKnown");
      if (!isTold(claim) && !isUnknown)
        throw new Error(`「${text}」 of ${unit} went without 「${claim}」`);
      this.mine.delete(unit);
    }
  }
}

afterEach(() => {
  pruneUnsavedLeaderRulings([]);
});

/** Tries every order of `depth` more events after `first`. */
async function tryAll(first: readonly Event[], depth: number, isNoted = true): Promise<number> {
  let count = 0;
  const go = async (path: readonly Event[]): Promise<void> => {
    if (path.length === first.length + depth) return;
    for (const event of EVENTS) {
      const run = new Run(isNoted);
      run.start();
      const next = [...path, event];
      let isPossible = true;
      try {
        for (const each of next) isPossible = await run.step(each);
      } catch (error: unknown) {
        throw new Error(`${String(error)}, after: ${next.join(" → ")}`, { cause: error });
      }
      await run.finish();
      if (!isPossible) continue;
      count += 1;
      await go(next);
    }
  };
  await go(first);
  return count;
}

describe("whatever the order", () => {
  it.each<[string, Event[], number]>([
    ["from the start", [], 5],
    ["with something chosen", ["type"], 5],
    ["with a ruling on its way", ["type", "press"], 5],
    ["with a ruling stored whose answer is late", ["type", "press", "reach"], 5],
    ["with a ruling stored whose answer is lost", ["type", "press", "reach", "lose"], 5],
    ["with a ruling lost before it was stored", ["type", "press", "lose"], 5],
    ["the same, and something else chosen since", ["type", "press", "reach", "lose", "type"], 5],
    [
      "with something else chosen since, while an arbiter may rule on it for a moment",
      ["type", "press", "lose", "type", "arbiter", "list"],
      5,
    ],
    [
      "with two units asked about at once, one of them sent before and his again",
      [
        ...(["type", "press", "lose", "other", "type", "other", "arbiter", "list"] as const),
        ...(["arbiter gone", "list"] as const),
      ],
      4,
    ],
    [
      "with a question about a unit that is his again by now",
      ["type", "arbiter", "list", "arbiter gone"],
      5,
    ],
    [
      "with something else refused, because what he had sent stands",
      ["type", "press", "reach", "lose", "type", "press", "reach"],
      5,
    ],
    [
      "with something else sent while the one before is looked up",
      [
        ...(["type", "press", "lose", "arbiter", "list", "arbiter gone", "list"] as const),
        ...(["type", "press"] as const),
      ],
      5,
    ],
    ["with a ruling on its way and another unit open", ["type", "press", "other", "type"], 4],
  ])(
    "%s: nothing goes without a word, and no word is false",
    async (_name, first, depth) => {
      expect(await tryAll(first, depth)).toBeGreaterThan(500);
    },
    120_000,
  );

  it("and when nobody was noted to hear of it, nothing goes until somebody is there", async () => {
    expect(await tryAll(["type", "press"], 5, false)).toBeGreaterThan(500);
  }, 120_000);
});
