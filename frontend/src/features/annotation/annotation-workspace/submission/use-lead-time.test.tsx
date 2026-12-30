/**
 * How long an item was looked at (spec 04-02 §耗時; annotation-submission
 * system-design §時間). Every clock is a fake one.
 */
import { act, render } from "@testing-library/react";
import { StrictMode, useEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import type { StoredOutput } from "./stored-answer";
import {
  answerKey,
  answerSaved,
  changeAnswer,
  getAnswer,
  keptAnswer,
  pruneUnsavedAnswers,
  rememberSent,
  startAnswer,
  type AnswerRead,
} from "./unsaved-answers";
import { leadClock, useLeadTime, type LeadClock } from "./use-lead-time";

const MINUTE = 60_000;
/** The platform's time when the test begins; the computer's own is an hour ahead. */
const PLATFORM = "2026-12-23T03:00:00.000Z";
const COMPUTER = Date.parse(PLATFORM) + 60 * MINUTE;

const CONSOLE = ["log", "info", "debug", "warn", "error"] as const;
let printed: MockInstance[] = [];
/** How far the steady clock ran on while nothing on the page did. */
let jumped = 0;
let focused = true;
let shown: DocumentVisibilityState = "visible";

beforeEach(() => {
  vi.useFakeTimers({ now: COMPUTER });
  focused = true;
  shown = "visible";
  jumped = 0;
  const steady = performance.now.bind(performance);
  vi.spyOn(performance, "now").mockImplementation(() => steady() + jumped);
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => shown);
  printed = CONSOLE.map((name) => vi.spyOn(console, name).mockImplementation(() => undefined));
});

afterEach(() => {
  for (const each of printed) expect(each).not.toHaveBeenCalled();
  pruneUnsavedAnswers([]);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function pass(milliseconds: number): void {
  act(() => {
    vi.advanceTimersByTime(milliseconds);
  });
}

function focus(on: boolean): void {
  focused = on;
  act(() => {
    window.dispatchEvent(new Event(on ? "focus" : "blur"));
  });
}

function show(on: boolean): void {
  shown = on ? "visible" : "hidden";
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

/** A clock for an item read now. */
function readNow(): LeadClock {
  return leadClock({
    timestamp: new Date(Date.now() - 60 * MINUTE).toISOString(),
    receivedAt: performance.now(),
  });
}

/** Stands for the page, which shows an item and nothing of its time. */
function Shown({ clock }: { clock: LeadClock | null }) {
  useLeadTime(clock);
  return <p>an item</p>;
}

describe("the time an item is looked at", () => {
  const READ: AnswerRead = { status: "pending", revision: "r0", settings: "labels" };
  const keyOf = (itemId: string) =>
    answerKey({ tabId: "tab-a", taskId: "task-1", runType: "dry_run", itemId, round: "1/1" });
  const content = (text: string): StoredOutput[] => [
    { outputType: "a-text", value: { text }, bypassed: false, bypassReason: "" },
  ];

  /** Opens an item the way the page does: with what was kept, or from the start. */
  function Item({ itemId, read }: { itemId: string; read: AnswerRead }) {
    const [clock] = useState(() => {
      const found = keptAnswer(keyOf(itemId), read);
      return found.kind === "kept" ? found.answer.clock : readNow();
    });
    useEffect(() => {
      startAnswer(keyOf(itemId), {
        ...read,
        outputs: [],
        content: content("stored"),
        position: 1,
        clock,
      });
    }, [itemId, read, clock]);
    useLeadTime(clock);
    return <p>an item</p>;
  }

  it.each([
    { name: "not saved", saved: false, startedAt: PLATFORM, leadTimeMs: 3 * MINUTE },
    {
      name: "saved as a draft",
      saved: true,
      startedAt: "2026-12-23T03:07:00.000Z",
      leadTimeMs: MINUTE,
    },
  ])(
    "[04-02-S405] does not count the time another item is looked at ($name)",
    ({ saved, startedAt, leadTimeMs }) => {
      const first = keyOf("first");
      const { rerender, container } = render(<Item key="1" itemId="first" read={READ} />);
      pass(2 * MINUTE);
      changeAnswer(first, { outputs: [], content: content("mine"), position: 1 });
      if (saved) {
        const sent = rememberSent(first);
        if (sent !== null) answerSaved(first, sent, "r1");
      }

      rerender(<Item key="2" itemId="second" read={READ} />);
      pass(5 * MINUTE);
      const now: AnswerRead = saved ? { ...READ, status: "saved", revision: "r1" } : READ;
      rerender(<Item key="3" itemId="first" read={now} />);
      pass(MINUTE);

      expect(getAnswer(first)?.clock.read()).toEqual({ startedAt, leadTimeMs });
      expect(container).toHaveTextContent(/^an item$/);
    },
  );

  it("goes on in the same opening after a draft was saved, as long as he stays", () => {
    render(<Item itemId="first" read={READ} />);
    pass(MINUTE);
    changeAnswer(keyOf("first"), { outputs: [], content: content("mine"), position: 1 });
    const sent = rememberSent(keyOf("first"));
    if (sent !== null) answerSaved(keyOf("first"), sent, "r1");
    pass(MINUTE);

    expect(getAnswer(keyOf("first"))?.clock.read()).toEqual({
      startedAt: PLATFORM,
      leadTimeMs: 2 * MINUTE,
    });
  });
});

describe("when the clock runs", () => {
  it("stops while the browser tab is in the background, and goes on after it", () => {
    const clock = readNow();
    render(<Shown clock={clock} />);
    pass(1000);
    show(false);
    pass(5000);
    expect(clock.read().leadTimeMs).toBe(1000);

    show(true);
    pass(1000);
    expect(clock.read().leadTimeMs).toBe(2000);
  });

  it("stops while the window has no focus, though it can be seen", () => {
    const clock = readNow();
    render(<Shown clock={clock} />);
    pass(1000);
    focus(false);
    pass(5000);
    show(true);
    pass(5000);
    focus(true);
    pass(1000);

    expect(clock.read().leadTimeMs).toBe(2000);
  });

  it("needs both: the focus alone does not start it in the background", () => {
    const clock = readNow();
    render(<Shown clock={clock} />);
    show(false);
    focus(false);
    focus(true);
    pass(5000);

    expect(clock.read().leadTimeMs).toBe(0);
  });

  it("starts when the item is first seen, not when it was opened behind another window", () => {
    focused = false;
    const clock = readNow();
    render(<Shown clock={clock} />);
    pass(MINUTE);
    focus(true);
    pass(1000);

    expect(clock.read()).toEqual({ startedAt: "2026-12-23T03:01:00.000Z", leadTimeMs: 1000 });
  });

  it("does not run without an item, nor after the page has gone", () => {
    const clock = readNow();
    const { rerender, unmount } = render(<Shown clock={null} />);
    pass(MINUTE);
    rerender(<Shown clock={clock} />);
    pass(1000);
    unmount();
    focus(true);
    show(true);
    pass(MINUTE);

    expect(clock.read().leadTimeMs).toBe(1000);
  });

  it("loses nothing when it is told again that the page is looked at", () => {
    const clock = readNow();
    render(<Shown clock={clock} />);
    pass(1000);
    focus(true);
    show(true);
    pass(1000);

    expect(clock.read().leadTimeMs).toBe(2000);
  });

  it("counts once when the page's effects run twice", () => {
    const clock = readNow();
    render(
      <StrictMode>
        <Shown clock={clock} />
      </StrictMode>,
    );
    pass(1000);

    expect(clock.read().leadTimeMs).toBe(1000);
  });
});

describe("看預覽的時間算作答", () => {
  /** Puts the focus into the frame of a PDF: the page hears a blur, but the person is still here. */
  function intoFrame(): void {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    vi.spyOn(document, "activeElement", "get").mockReturnValue(frame);
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });
  }

  /** Goes to another window, or comes back, out of the frame: the page hears nothing. */
  function silently(on: boolean): void {
    focused = on;
  }

  afterEach(() => {
    document.querySelector("iframe")?.remove();
  });

  it("goes on while the focus is in the PDF", () => {
    const clock = readNow();
    render(<Shown clock={clock} />);
    pass(10_000);
    intoFrame();
    pass(20_000);

    expect(clock.read().leadTimeMs).toBe(30_000);
  });

  it("stops within a second when he leaves from inside the PDF, and goes on when he is back in it", () => {
    const clock = readNow();
    render(<Shown clock={clock} />);
    pass(10_000);
    intoFrame();
    pass(20_000);

    silently(false);
    pass(MINUTE);
    expect(clock.read().leadTimeMs).toBe(31_000);
    silently(true);
    pass(5000);

    expect(clock.read().leadTimeMs).toBe(35_000);
  });

  it("does not ask on while another browser tab is shown", () => {
    const clock = readNow();
    render(<Shown clock={clock} />);
    intoFrame();
    pass(1000);
    silently(false);
    show(false);
    expect(vi.getTimerCount()).toBe(0);
    pass(MINUTE);

    silently(true);
    show(true);
    pass(1000);
    expect(clock.read().leadTimeMs).toBe(2000);
  });

  it("stops asking once the page has gone", () => {
    const { unmount } = render(<Shown clock={readNow()} />);
    intoFrame();
    silently(false);
    pass(2000);
    expect(vi.getTimerCount()).toBe(1);
    unmount();

    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("when the computer sleeps", () => {
  it.each([
    ["an hour of sleep", 60 * MINUTE, 0],
    ["a gap just over 5 seconds", 4001, 0],
    ["a gap of 5 seconds", 4000, 4000],
    ["a heartbeat 3 seconds late, on a slow machine", 3000, 3000],
  ])("counts %s as it should", (_, gap, counted) => {
    const clock = readNow();
    render(<Shown clock={clock} />);
    pass(10_000);
    jumped += gap;
    pass(10_000);

    // The second with the gap in it goes with it: the last heartbeat counts as the pause.
    const second = counted === 0 ? -1000 : 0;
    expect(clock.read().leadTimeMs).toBe(20_000 + counted + second);
  });

  it("does not count the sleep when the page is left right after it", () => {
    const clock = readNow();
    render(<Shown clock={clock} />);
    pass(10_000);
    jumped += 60 * MINUTE;
    focus(false);

    expect(clock.read().leadTimeMs).toBe(10_000);
  });

  it("does not count the sleep when he submits right after it", () => {
    const clock = readNow();
    render(<Shown clock={clock} />);
    pass(10_000);
    jumped += 60 * MINUTE;

    expect(clock.read().leadTimeMs).toBe(10_000);
  });

  it("has a heartbeat only while it runs", () => {
    const { unmount } = render(<Shown clock={readNow()} />);
    expect(vi.getTimerCount()).toBe(1);
    show(true);
    expect(vi.getTimerCount()).toBe(1);
    focus(false);
    expect(vi.getTimerCount()).toBe(0);
    focus(true);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("what is sent", () => {
  it("says the same start every time, in the platform's time", () => {
    const clock = leadClock({ timestamp: PLATFORM, receivedAt: performance.now() });
    pass(10 * MINUTE);
    render(<Shown clock={clock} />);
    const startedAt = "2026-12-23T03:10:00.000Z";
    expect(clock.read().startedAt).toBe(startedAt);

    pass(MINUTE);
    expect(clock.read()).toEqual({ startedAt, leadTimeMs: MINUTE });
  });

  it("says the right start when somebody sets the computer's clock before the item is seen", () => {
    focused = false;
    const clock = readNow();
    render(<Shown clock={clock} />);
    pass(MINUTE);
    vi.setSystemTime(COMPUTER - 24 * 60 * MINUTE);
    focus(true);

    expect(clock.read().startedAt).toBe("2026-12-23T03:01:00.000Z");
  });

  it("does not follow the computer's clock when somebody sets it", () => {
    const clock = readNow();
    render(<Shown clock={clock} />);
    pass(1000);
    vi.setSystemTime(COMPUTER + 60 * MINUTE);
    pass(1000);

    expect(clock.read().leadTimeMs).toBe(2000);
  });

  it("is a whole number of milliseconds", () => {
    const clock = readNow();
    const now = vi.spyOn(performance, "now");
    now.mockReturnValue(10.2);
    clock.run();
    now.mockReturnValue(13.9);

    expect(clock.read().leadTimeMs).toBe(4);
  });

  it("is unknown when it never ran", () => {
    expect(readNow().read()).toEqual({ startedAt: PLATFORM, leadTimeMs: null });
  });

  it.each([
    ["went back", 5],
    ["is broken", Number.NaN],
  ])("stays unknown for this opening once the clock %s", (_, broken) => {
    const clock = readNow();
    const now = vi.spyOn(performance, "now");
    now.mockReturnValue(1000);
    clock.run();
    now.mockReturnValue(broken);
    clock.pause();
    now.mockReturnValue(2000);
    clock.run();
    now.mockReturnValue(3000);

    expect(clock.read().leadTimeMs).toBeNull();
  });

  it("still says a start when the platform's time cannot be read: an answer is never held back", () => {
    const clock = leadClock({ timestamp: "?", receivedAt: performance.now() });

    expect(clock.read().startedAt).toBe(new Date(COMPUTER).toISOString());
  });
});
