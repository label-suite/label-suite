/**
 * What the reader is told and where he is taken while he moves on
 * (annotation-workspace-open ui-design §換一筆, §響應式與 a11y): a new question
 * is shown from its beginning and its place is read out once; the focus stays
 * where it was, goes to what a retry brought, or to the page's title when the
 * element that had it is gone.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

import {
  dropListFocus,
  peekListFocus,
  useRequestListFocus,
  useRestoreListFocus,
} from "@/lib/list-focus";

/** One part of an open workspace, as far as the focus and the status line go by it. */
interface PartState {
  kind: string;
  /** A retry of it is under way. */
  retrying?: boolean;
  /** Its own read has answered; what stands in for it is not read out. */
  confirmed?: boolean;
}

/** What is drawn, as far as it matters here; both roles' screens are of this shape. */
export type AttentionScreen =
  | { kind: "leave" | "loading" | "notFound" | "denied" }
  | { kind: "failed"; retrying: boolean }
  | {
      kind: "open";
      /** What tells one question from another. */
      sample: string;
      question: PartState;
      queue: PartState;
    };

/** Names the workspace among the pages that ask for the focus. */
const FOCUS_KEY = "annotation-workspace";

/** The current row of the left column: an annotator's is a link, a reviewer's a button. */
const CURRENT_ROW = "nav a[aria-current], nav button[aria-current]";

/** The parts that have a 「重試」. */
export type RetryTarget = "page" | "question" | "queue";

const TARGETS: readonly string[] = ["page", "question", "queue"] satisfies RetryTarget[];

function isTarget(target: string | null): target is RetryTarget {
  return target !== null && TARGETS.includes(target);
}

/** The state of the part a target stands for: what a retry of it brings, or why it has not. */
function partOf(screen: AttentionScreen, target: RetryTarget): string {
  if (screen.kind === "failed") return screen.retrying ? "retrying" : "failed";
  if (screen.kind !== "open") return screen.kind;
  if (target === "page") return "ready";
  const part = screen[target];
  if (part.kind === "failed") return part.retrying === true ? "retrying" : "failed";
  return part.kind === "rows" ? "ready" : part.kind;
}

/**
 * Shows a new question from its beginning, and gives the words to read out.
 *
 * @param screen What the page draws.
 * @param place 「樣本 3 / 10」; null while the place is not known.
 * @returns The words for the status line; empty until the reader has moved.
 */
export function useArrival(screen: AttentionScreen, place: string | null): string {
  const question = screen.kind === "open" ? screen.question : null;
  const sample = screen.kind === "open" ? screen.sample : null;
  const shown = question?.kind === "ready" ? sample : null;
  const read = question?.kind === "ready" && question.confirmed === true ? sample : null;

  // The item the page opened with is neither scrolled to nor read out.
  const last = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (shown === null || shown === last.current) return;
    const moved = last.current !== null;
    last.current = shown;
    if (moved) window.scrollTo(0, 0);
  }, [shown]);

  const heard = useRef<string | null>(null);
  const [words, setWords] = useState("");
  useEffect(() => {
    if (read === null || place === null || read === heard.current) return;
    const moved = heard.current !== null;
    heard.current = read;
    if (moved) setWords(place);
  }, [read, place]);
  return words;
}

/** The elements the focus may be sent to. */
export interface FocusTargets {
  /** The workspace's outermost element. */
  root: RefObject<HTMLElement | null>;
  /** The page's title. */
  title: RefObject<HTMLElement | null>;
  /** The question's title. */
  question: RefObject<HTMLElement | null>;
}

/**
 * Asks the workspace to take the focus to its title once it is open. That is for a
 * link which leads into it: opened in any other way, it leaves the focus where it is.
 *
 * @returns Called with the exact address when the link is followed on this page.
 */
export function useAskForTitle(): (to: string) => void {
  const request = useRequestListFocus(FOCUS_KEY);
  return useCallback(
    (to: string) => {
      request("page" satisfies RetryTarget, { to });
    },
    [request],
  );
}

/**
 * Sends the focus to what a retry brought, and to the page's title when the
 * element that had it is gone.
 *
 * @param screen What the page draws.
 * @param targets The elements.
 * @returns Called when 「重試」 of a part is pressed.
 */
export function useWorkspaceFocus(
  screen: AttentionScreen,
  { root, title, question }: FocusTargets,
): (target: RetryTarget) => void {
  const request = useRequestListFocus(FOCUS_KEY);
  const ask = useCallback(
    (target: RetryTarget) => {
      request(target, { stay: true });
    },
    [request],
  );

  const waiting = peekListFocus(FOCUS_KEY);
  const state = isTarget(waiting) ? partOf(screen, waiting) : null;
  // The retry failed again: the focus is still on its button, and nothing is awaited any more.
  const before = useRef(state);
  useEffect(() => {
    if (before.current === "retrying" && state === "failed") dropListFocus(FOCUS_KEY);
    before.current = state;
  }, [state]);
  const find = useCallback(
    (target: string): HTMLElement | null => {
      if (target === "page") return title.current;
      if (target === "question") return question.current;
      return root.current?.querySelector<HTMLElement>(CURRENT_ROW) ?? null;
    },
    [root, title, question],
  );
  useRestoreListFocus({
    key: FOCUS_KEY,
    accepts: isTarget,
    find,
    ready: state === "ready",
  });

  const open = screen.kind === "open";
  const had = useRef<Element | null>(null);
  useEffect(() => {
    const element = root.current;
    const note = (event: FocusEvent) => {
      had.current = event.target instanceof Element ? event.target : null;
    };
    element?.addEventListener("focusin", note);
    return () => {
      element?.removeEventListener("focusin", note);
    };
  }, [root]);
  useEffect(() => {
    if (!open || had.current === null || had.current.isConnected) return;
    if (document.activeElement !== document.body || peekListFocus(FOCUS_KEY) !== null) return;
    had.current = null;
    title.current?.focus();
  });

  return ask;
}

/**
 * Takes the focus to the question a submission led to, once it is there: the
 * button he pressed is at the end of the page, and the new one is read from
 * its beginning.
 *
 * @param screen What the page draws.
 * @param ledTo The item the last submission led to; null for none.
 * @param ask Sends the focus to a part once it is there.
 */
export function useLedOn(
  screen: AttentionScreen,
  ledTo: string | null,
  ask: (target: RetryTarget) => void,
): void {
  const arrived = ledTo !== null && screen.kind === "open" && screen.sample === ledTo;
  useEffect(() => {
    if (arrived) ask("question");
  }, [arrived, ledTo, ask]);
}

/** Whether the page showed the task, or tried to, before it turned into a refusal. */
export function useWasOpen(kind: AttentionScreen["kind"]): boolean {
  const seen = useRef(false);
  if (kind === "open" || kind === "failed") seen.current = true;
  return seen.current;
}
