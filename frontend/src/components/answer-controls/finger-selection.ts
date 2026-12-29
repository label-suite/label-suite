/**
 * Selecting with a finger (design D9; 04-02 §序列標註 第 17 條). There is no
 * release to wait for: the browser selects a word on a long press and the
 * finger then drags its handles, which tells the page nothing but that the
 * selection changed. So a selection counts once no finger is down and it has
 * rested for 0.8 seconds. It stays afterwards, for the handles to adjust.
 */
import { sameRange, type SpanRange } from "./span-rules";
import { textLength } from "./text-positions";

/** How long a finger's selection must rest, in milliseconds. */
const SETTLE_MS = 800;

/** The attribute of what takes the selection at the press: type chips and step buttons. */
export const TAKES_SELECTION = { "data-takes-selection": "" } as const;
/** The attribute around a control's texts and what works on their selection. */
export const SPAN_CONTROL = { "data-span-control": "" } as const;
/** The attribute of a selectable text. */
export const SPAN_TEXT = { "data-span-text": "" } as const;

/** What is selected: a range of one text, one that leaves its text, or nothing here. */
export type Selected = SpanRange | "crossing" | null;

/** The position in characters of a DOM point inside `container`. */
export function offsetIn(container: HTMLElement, node: Node, offset: number): number {
  const before = document.createRange();
  before.selectNodeContents(container);
  before.setEnd(node, offset);
  return textLength(before.toString());
}

/** The browser's selection as a range of one of the texts under `root`. */
function selectedIn(root: HTMLElement): Selected {
  const selection = window.getSelection();
  if (selection === null || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  if (!range.intersectsNode(root)) return null;
  for (const text of root.querySelectorAll<HTMLElement>("[data-span-text]")) {
    if (!text.contains(range.startContainer) || !text.contains(range.endContainer)) continue;
    const start = offsetIn(text, range.startContainer, range.startOffset);
    const end = offsetIn(text, range.endContainer, range.endOffset);
    const { segment } = text.dataset;
    return end > start
      ? { segment: segment === undefined ? null : Number(segment), start, end }
      : null;
  }
  return "crossing";
}

/** Whether both are the same range of the same text. */
function sameSelection(a: Selected, b: Selected): boolean {
  if (a === null || b === null || a === "crossing" || b === "crossing") return false;
  return sameRange(a, b);
}

/** Whether `next` is `last` with one end moved; when both moved it cannot be told, so it is not. */
function adjusts(last: SpanRange | null, next: SpanRange): boolean {
  if (last === null || last.segment !== next.segment) return false;
  return last.start === next.start || last.end === next.end;
}

/** What a finger's selection tells the control. */
export interface FingerHandlers {
  /** A selection counts; `again` when it is the last one adjusted. */
  onSettle: (range: SpanRange, again: boolean) => void;
  /** A selection by finger is there, or has ended. */
  onLive: (live: boolean) => void;
  /** A selection that leaves its text rests; it is dropped after that. Absent, nothing is said. */
  onCross?: () => void;
  /** What is selected, where the texts are more than {@link selectedIn} can go through each time. */
  read?: (root: HTMLElement) => Selected;
}

/** The finger selections in the texts under one element, from the browser's events. */
export class FingerSelection {
  private readonly listeners = new AbortController();
  private timer: number | undefined;
  /** The last press was a finger's; a mouse and a pen are not waited for. */
  private byFinger = false;
  private down = false;
  private live = false;
  /** A selection began since the last one that counted. */
  private fresh = true;
  private last: SpanRange | null = null;
  /** The mouse press a browser makes up once a touch is over came last, not a finger. */
  private madeUp = false;
  /** What was selected when such a press last began a selection, and `fresh` before it. */
  private began: { from: Selected; fresh: boolean } | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly handlers: FingerHandlers,
  ) {
    this.on("pointerdown", this.pressed);
    this.on("mousedown", () => {
      this.madeUp = this.byFinger;
    });
    this.on("touchstart", () => {
      this.down = true;
      this.stop();
    });
    this.on("touchend", this.lifted);
    this.on("touchcancel", this.lifted);
    this.on("selectstart", () => {
      this.began = this.madeUp && !this.down ? { from: this.selected(), fresh: this.fresh } : null;
      this.fresh = true;
    });
    this.on("selectionchange", this.changed);
    this.on("keydown", (event) => {
      if (event.key === "Escape") this.drop();
    });
    const { signal } = this.listeners;
    // After the pressed control has used it: a press outside the texts ends the selection.
    document.addEventListener("click", this.clicked, { signal });
    // The mouse events a browser makes up for a tap are no drag.
    root.addEventListener(
      "mouseup",
      (event) => {
        if (this.byFinger) event.stopPropagation();
      },
      { capture: true, signal },
    );
  }

  /** Stops counting and listening. */
  close(): void {
    this.stop();
    this.listeners.abort();
  }

  private on<Name extends keyof DocumentEventMap>(
    name: Name,
    handle: (event: DocumentEventMap[Name]) => void,
  ): void {
    document.addEventListener(name, handle, { capture: true, signal: this.listeners.signal });
  }

  private selected(): Selected {
    return (this.handlers.read ?? selectedIn)(this.root);
  }

  private stop(): void {
    window.clearTimeout(this.timer);
  }

  private end(): void {
    this.stop();
    if (!this.live) return;
    this.live = false;
    this.last = null;
    this.handlers.onLive(false);
  }

  private drop(): void {
    if (!this.live) return;
    window.getSelection()?.removeAllRanges();
    this.end();
  }

  private settle(): void {
    this.stop();
    const next = this.selected();
    if (next === null) return;
    if (next === "crossing") {
      this.handlers.onCross?.();
      this.drop();
      return;
    }
    const { last } = this;
    const again = !this.fresh && adjusts(last, next);
    if (again && last?.start === next.start && last.end === next.end) return;
    this.fresh = false;
    this.last = next;
    this.handlers.onSettle(next, again);
  }

  private rest(): void {
    this.stop();
    if (!this.live || this.down) return;
    this.timer = window.setTimeout(() => {
      this.settle();
    }, SETTLE_MS);
  }

  /** True for what takes the selection in the same control, a type chip or a step button. */
  private takes(target: EventTarget | null): boolean {
    if (!(target instanceof Element) || target.closest("[data-takes-selection]") === null)
      return false;
    return target.closest("[data-span-control]") === this.root.closest("[data-span-control]");
  }

  private readonly pressed = (event: PointerEvent) => {
    this.madeUp = false;
    this.byFinger = event.pointerType === "touch";
    if (!this.byFinger) this.end();
    // Before the browser drops the selection for the press.
    else if (this.live && this.takes(event.target)) this.settle();
  };

  private readonly lifted = (event: TouchEvent) => {
    this.down = event.touches.length > 0;
    this.rest();
  };

  private readonly changed = () => {
    const { began } = this;
    this.began = null;
    if (!this.byFinger) return;
    const now = this.selected();
    if (now === null) {
      this.end();
      return;
    }
    // The made-up press is said to begin a selection, and it is still the same one.
    if (began !== null && sameSelection(began.from, now)) this.fresh = began.fresh;
    if (!this.live) this.handlers.onLive(true);
    this.live = true;
    this.rest();
  };

  private readonly clicked = ({ target }: MouseEvent) => {
    if (this.byFinger && !(target instanceof Node && this.root.contains(target))) this.drop();
  };
}
