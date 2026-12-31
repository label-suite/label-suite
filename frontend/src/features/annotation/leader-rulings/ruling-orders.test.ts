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
import { findMissing, settleRuling, type RulingPorts, type RulingWords } from "./ruling-results";
import { sendLeaderRuling, type RulingPlatform } from "./send-leader-ruling";
import {
  beginRuling,
  changeRuling,
  discardTabRulings,
  getRuling,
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
}

/** What a notice claims: every sentence is one of these. */
type Claim = "done" | "notStored" | "unsure";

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

const EVENTS = [
  ...["type", "other", "press", "reach", "answer", "lose"],
  ...["ruled elsewhere", "arbiter", "review", "list", "leave", "back", "ask", "reload"],
] as const;
type Event = (typeof EVENTS)[number];

/** Lets everything go on that waits for nothing but its turn. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 24; turn += 1) await Promise.resolve();
}

class Run {
  private stored = new Map<Unit, Stored>(
    UNITS.map((unit) => [unit, { revision: 1, ruled: null, isWithArbiter: false }]),
  );
  private flights: Flight[] = [];
  private rows: UnitRow[] = [];
  private before: RowsRead | null = null;
  private isDrawn = true;
  private isAsked = false;
  private counter = 0;
  /** What he wrote last, by the unit. */
  private mine = new Map<Unit, string>();
  /** The units he knows to be ruled on by him. */
  private done = new Set<Unit>();
  private told: { unit: Unit; claim: Claim; isTogether: boolean }[] = [];
  /** Where the focus was taken to by a result. */
  private taken: { from: string | null | undefined; to: string | null }[] = [];

  async start(): Promise<void> {
    await this.list();
  }

  private isHis = (unit: Unit) => {
    const { ruled, isWithArbiter } = this.at(unit);
    return ruled === null && !isWithArbiter;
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
  private store(unit: Unit, body: ReviewArbitrationRequest): void {
    const now = this.at(unit);
    const text = body.items[0]?.reason ?? "";
    if (now.ruled === text) return;
    if (now.ruled !== null) throw refusal("ARBITRATION_ALREADY_RULED");
    if (body.reviewRevision !== String(now.revision)) throw refusal("ARBITRATION_REVIEW_CHANGED");
    if (now.isWithArbiter) throw refusal("LEADER_RULING_NOT_OPEN");
    now.ruled = text;
  }
  private platform(unit: Unit, first: { isFlight: boolean }): RulingPlatform {
    return {
      send: (body) => {
        // What is asked about an earlier one is answered at once; his own press travels.
        if (!first.isFlight)
          return this.now(() => {
            this.store(unit, body);
          });
        first.isFlight = false;
        return new Promise<void>((resolve, reject: (error: Error) => void) => {
          const flight: Flight = {
            ...{ body, unit, answer: null },
            reach: () => {
              try {
                this.store(unit, body);
                flight.answer = resolve;
              } catch (caught: unknown) {
                const error = caught instanceof Error ? caught : new Error("unknown");
                flight.answer = () => {
                  reject(error);
                };
              }
            },
            lose: () => {
              reject(lostAnswer());
            },
          };
          this.flights.push(flight);
        });
      },
      read: () =>
        this.now(() => {
          if (!this.isHis(unit)) throw refusal("NOT_FOUND", 404);
          return { revision: String(this.at(unit).revision) };
        }),
      list: () => this.now(() => undefined),
    };
  }
  private now<Answer>(give: () => Answer): Promise<Answer> {
    return new Promise((resolve) => {
      resolve(give());
    });
  }

  private ports = (): RulingPorts => ({
    words: WORDS,
    notify: (notice) => {
      this.hear(notice);
    },
    shown: this.isDrawn
      ? {
          rows: () => this.rows,
          focus: (to) => {
            this.taken.push({ from: this.focused, to });
          },
        }
      : null,
    isAway: this.isAsked,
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

  private hear({ message, description }: WorkspaceNotice): void {
    const sentences = [message, description].filter((each) => each !== undefined);
    for (const sentence of sentences) {
      const [claim, name] = sentence.split(":");
      // At the unit itself its name is left out.
      const units = name === undefined ? [this.settling] : UNITS.filter((u) => name.includes(u));
      for (const unit of units) {
        if (unit === null) throw new Error("a notice about no unit");
        if (claim === "done" || claim === "notStored" || claim === "unsure")
          this.hold(unit, claim, sentences.length > 1);
      }
    }
  }
  private settling: Unit | null = null;
  /** What is claimed is true, of the input it is about. */
  private hold(unit: Unit, claim: Claim, isTogether: boolean): void {
    const { ruled } = this.at(unit);
    const last = this.mine.get(unit);
    const isHisOwn = ruled !== null && ruled !== "others";
    if (claim === "done" && !isHisOwn) throw new Error("「done」 is false");
    if (claim === "done" && !isTogether && last !== undefined && last !== ruled)
      throw new Error("what he wrote since is lost without a word");
    if (claim === "notStored" && last !== undefined && last === ruled)
      throw new Error("「not stored」 is false");
    if (claim === "notStored" && isHisOwn && !isTogether)
      throw new Error("what he had sent stands, and he is not told");
    this.told.push({ unit, claim, isTogether });
    if (claim === "done") this.done.add(unit);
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
  private async list(): Promise<void> {
    this.rows = UNITS.filter(this.isHis).map((unitId) => ({ unitId, isBlocked: false }));
    this.draw();
    await findMissing(
      WORKSPACE,
      this.rows,
      () => Promise.resolve(false),
      (unitId) => this.platform(unitId as Unit, { isFlight: false }),
      this.ports,
    );
    // Once the list was read, it is known of each unit whether it is still his.
    for (const unit of UNITS) {
      if (this.isHis(unit) || this.flights.some((flight) => flight.unit === unit)) continue;
      if (getRuling(this.key(unit)) !== null && openUnitOf(WORKSPACE) !== unit)
        throw new Error("it is not his any more, and he is not told");
      const { ruled } = this.at(unit);
      if (ruled !== null && ruled !== "others" && !this.done.has(unit))
        throw new Error("his ruling stands, and he never hears of it");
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
    void sendLeaderRuling(platform, body, sent.unanswered)
      .then(async (result) => {
        this.settling = unit;
        this.focused = openUnitOf(WORKSPACE);
        const count = this.taken.length;
        await settleRuling(WORKSPACE, unit, body, result, this.ports(), () => undefined);
        this.settling = null;
        const isAt = this.focused === unit && this.isDrawn && !this.isAsked;
        if (this.taken.length > count && !isAt) throw new Error("he was taken away");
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
  private async reread(): Promise<boolean> {
    if (this.isDrawn) await this.list();
    return this.isDrawn;
  }
  private leavePage(): boolean {
    if (!this.isDrawn || this.isAsked) return false;
    this.isDrawn = false;
    this.before = null;
    return true;
  }
  private async comeBack(): Promise<boolean> {
    if (this.isDrawn) return false;
    this.isDrawn = true;
    await this.list();
    return true;
  }

  private readonly acts: Record<Event, () => boolean | Promise<boolean>> = {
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
    arbiter: () =>
      this.change("a", (stored) => {
        stored.isWithArbiter = true;
      }),
    review: () =>
      this.change("a", (stored) => {
        stored.revision += 1;
      }),
    list: () => this.reread(),
    leave: () => this.leavePage(),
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
    const done = await this.acts[event]();
    await settle();
    if (this.failure !== null) throw new Error(this.failure);
    if (done) this.check();
    return done;
  }

  /** Ends the run: nothing of it may still be on its way in the next one. */
  async finish(): Promise<void> {
    discardTabRulings("tab");
    for (const flight of this.flights.splice(0)) flight.lose();
    await settle();
  }

  /** What he wrote last is there, or stands and he knows it, or he knows that it is not stored. */
  private check(): void {
    for (const [unit, text] of this.mine) {
      const made = getRuling(this.key(unit))?.rulings.made[0];
      if (made?.reason === text) continue;
      const claim = this.at(unit).ruled === text ? "done" : "notStored";
      const isTold = this.told.some((each) => each.unit === unit && each.claim === claim);
      if (!isTold) throw new Error(`「${text}」 of ${unit} went without 「${claim}」`);
      this.mine.delete(unit);
    }
  }
}

afterEach(() => {
  pruneUnsavedLeaderRulings([]);
});

/** Tries every order of `depth` more events after `first`. */
async function tryAll(first: readonly Event[], depth: number): Promise<number> {
  let count = 0;
  const go = async (path: readonly Event[]): Promise<void> => {
    if (path.length === first.length + depth) return;
    for (const event of EVENTS) {
      const run = new Run();
      await run.start();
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
    ["with a ruling on its way and another unit open", ["type", "press", "other", "type"], 5],
  ])(
    "%s: nothing goes without a word, and no word is false",
    async (_name, first, depth) => {
      expect(await tryAll(first, depth)).toBeGreaterThan(500);
    },
    120_000,
  );
});
