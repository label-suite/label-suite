/**
 * Records the step replay of an issue (#1549): what is done on the real screens,
 * as one picture before each click, one for every letter typed and one of what
 * comes of it. cli.mjs runs it and page.mjs makes the page, so a file under
 * issues/ holds only its scenes and the words around them. AGENTS.md "Step
 * replay" says when one is made and what it has to show; issues/1350.replay.ts
 * is the example to start from.
 *
 * - Everything recorded is made up, and the helpers of shared/ prepare it: no
 *   test set answer, no real person, no password (Hard Rule 6).
 * - What a step says is there is asserted before it is recorded, so a screen
 *   that has changed fails the recording instead of contradicting its words.
 * - Each letter typed is one picture: keep what is typed to a short sentence.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Browser, Locator, Page } from "@playwright/test";

import { expect, test, type Mailbox } from "../shared/fixtures/index.ts";
import { RECORDING_DIR } from "../shared/run-paths.ts";

/** A place on the screen, in CSS pixels. */
interface Point {
  x: number;
  y: number;
}

/** One picture. `at` is where the pointer clicks before the next one; `typed` ones follow at typing speed. */
interface Frame {
  shot: string;
  at?: Point;
  typed?: true;
}

/** One step: who does what, what to look for, and the pictures of it. */
interface Step {
  who: string;
  say: string;
  check: string;
  w: number;
  h: number;
  box: (Point & { width: number; height: number }) | null;
  frames: Frame[];
}

/** Steps that belong together. */
interface Scene {
  title: string;
  about: string;
  steps: Step[];
}

/**
 * The words around the scenes, in plain Traditional Chinese for somebody who
 * does not read code. In every text `#123` becomes a link to that issue, and what
 * stands between two backticks is shown as an address or a value to copy.
 */
export interface ReplayPage {
  issue: number;
  pr: number;
  /** The name of the browser tab, a few words. */
  name: string;
  heading: string;
  /** What this is for, in a sentence or two. */
  lead: string;
  /** What does not work yet; the section is left out when there is nothing. */
  limits: readonly string[];
  /** What the issue delivers and this page does not show. */
  notRecorded: readonly string[];
  /** Who or what looks after those. */
  notRecordedNote?: string;
  /** How to get there by hand, one paragraph each. */
  tryIt: readonly string[];
}

/** What is done in a step: a click and what to wait for, or words put in one letter at a time. */
export type Act =
  | { click: Locator; until: () => Promise<unknown> }
  | { type: Locator; text: string; /** Instead of what is there. */ replace?: boolean };

/** Closes the messages that are shown, so that the next picture is of its own step. */
export async function closeMessages(page: Page): Promise<void> {
  for (const close of await page.locator("[data-slot='toast'] button").all())
    await close.click({ timeout: 1_500 }).catch(() => undefined);
}

/** Waits until fonts are there and what moves has come to rest, for two seconds at most. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    await frame();
    await frame();
    const moving = document
      .getAnimations()
      .filter((each) => Number.isFinite(each.effect?.getComputedTiming().endTime))
      .map((each) => each.finished.catch(() => undefined));
    await Promise.race([Promise.all(moving), new Promise((done) => setTimeout(done, 2_000))]);
    await frame();
  });
}

/** Scrolls only when the target is not well in view: under the header, or behind the action row. */
async function bring(target: Locator): Promise<void> {
  await target.evaluate((element) => {
    const { top, bottom } = element.getBoundingClientRect();
    if (top < 60 || bottom > innerHeight - 170) element.scrollIntoView({ block: "center" });
  });
}

/** The rectangle around all of `look`, which has to be on the screen. */
async function around(page: Page, look: readonly Locator[], say: string): Promise<Step["box"]> {
  if (look.length === 0) return null;
  const boxes = await Promise.all(look.map(async (each) => (await each.boundingBox())!));
  const [x, y] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
  const right = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  const { width, height } = page.viewportSize()!;
  if (right <= 0 || bottom <= 0 || x >= width || y >= height)
    throw new Error(`what to look at is not on the screen: ${say}`);
  return { x, y, width: right - x, height: bottom - y };
}

/** Records the scenes of one part. */
export class Recorder {
  readonly scenes: Scene[] = [];
  private count = 0;
  private readonly part: string;

  constructor(part: string) {
    this.part = part;
  }

  /** Begins a scene; the steps that follow belong to it. */
  scene(title: string, about: string): void {
    this.scenes.push({ title, about, steps: [] });
  }

  private async shoot(page: Page): Promise<string> {
    const shot = `${this.part}${String(++this.count).padStart(3, "0")}`;
    // The protocol gives WebP, which is a tenth of the PNG `page.screenshot` gives.
    const session = await page.context().newCDPSession(page);
    const { data } = await session.send("Page.captureScreenshot", { format: "webp", quality: 82 });
    await session.detach();
    writeFileSync(path.join(RECORDING_DIR, `${shot}.webp`), Buffer.from(data, "base64"));
    return shot;
  }

  private async perform(page: Page, act: Act): Promise<Frame[]> {
    const on = "click" in act ? act.click : act.type;
    await bring(on);
    await settle(page);
    const shot = await this.shoot(page);
    const box = (await on.boundingBox())!;
    const at = {
      x: Math.round(box.x + Math.min(box.width / 2, 120)),
      y: Math.round(box.y + Math.min(box.height / 2, 24)),
    };
    const frames: Frame[] = [{ shot, at }];
    await on.click({ position: { x: at.x - box.x, y: at.y - box.y } });
    if ("click" in act) {
      await act.until();
      return frames;
    }
    if (act.replace) await page.keyboard.press("ControlOrMeta+A");
    await settle(page);
    frames.push({ shot: await this.shoot(page), typed: true });
    for (const letter of act.text) {
      await page.keyboard.insertText(letter);
      frames.push({ shot: await this.shoot(page), typed: true });
    }
    return frames;
  }

  /**
   * Records one step.
   *
   * @param who The role that does it, as the screens call it.
   * @param say What is done.
   * @param check What is to be seen afterwards.
   * @param look Where to look: marked on the last picture, and has to be there.
   * @param acts What is really clicked and typed; none for a step that only looks.
   */
  async step(
    page: Page,
    who: string,
    say: string,
    check: string,
    look: readonly Locator[],
    acts: readonly Act[] = [],
  ): Promise<void> {
    const scene = this.scenes.at(-1);
    if (scene === undefined) throw new Error(`a step before the first scene: ${say}`);
    const frames: Frame[] = [];
    for (const act of acts) frames.push(...(await this.perform(page, act)));
    for (const each of look) await expect(each, say).toBeVisible();
    if (look[0] !== undefined) await bring(look[0]);
    // The page that plays this draws the pointer, so none is left hovering here.
    if (acts.length > 0) await page.mouse.move(2, 2);
    await settle(page);
    frames.push({ shot: await this.shoot(page) });
    const { width: w, height: h } = page.viewportSize()!;
    scene.steps.push({ who, say, check, w, h, box: await around(page, look, say), frames });
  }
}

/** What a part gets: a signed-out page of its own, and what the journeys have. */
export interface Stage {
  browser: Browser;
  page: Page;
  mailbox: Mailbox;
}

/**
 * Declares the replay of an issue. Parts are recorded side by side, each with
 * people and tasks of its own, and played one after the other.
 */
export function replay(
  about: ReplayPage,
  ...parts: ((recorder: Recorder, stage: Stage) => Promise<void>)[]
): void {
  for (const [index, record] of parts.entries()) {
    const part = String.fromCharCode(97 + index);
    test(`part ${part}`, async ({ browser, page, mailbox }) => {
      mkdirSync(RECORDING_DIR, { recursive: true });
      const recorder = new Recorder(part);
      await record(recorder, { browser, page, mailbox });
      const recorded = { about, index, parts: parts.length, scenes: recorder.scenes };
      writeFileSync(path.join(RECORDING_DIR, `part-${part}.json`), JSON.stringify(recorded));
    });
  }
}
