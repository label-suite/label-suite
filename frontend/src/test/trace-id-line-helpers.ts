/**
 * Test helpers for the trace id line inside the error containers
 * (error-trace-id design D6; spec 07-01-S82): a clipboard stub, the text a
 * screen reader gets from a subtree, and the nearest live region around an
 * element. Only tests import this file.
 */
import { vi } from "vitest";

const originalClipboard = Object.getOwnPropertyDescriptor(window.navigator, "clipboard");

/** Replaces `navigator.clipboard` with one whose writes succeed; returns the write spy. */
export function stubClipboardWrite() {
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(window.navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  return writeText;
}

/** Puts back the clipboard `navigator` had before any stub. */
export function restoreClipboard(): void {
  if (originalClipboard === undefined) {
    Reflect.deleteProperty(window.navigator, "clipboard");
  } else {
    Object.defineProperty(window.navigator, "clipboard", originalClipboard);
  }
}

/** The text of `element` that is in the accessibility tree: aria-hidden subtrees are skipped. */
export function accessibleText(element: Element): string {
  if (element.getAttribute("aria-hidden") === "true") {
    return "";
  }
  return Array.from(element.childNodes, (node) => {
    if (node instanceof Element) return accessibleText(node);
    return node.nodeType === Node.TEXT_NODE ? (node.textContent ?? "") : "";
  }).join("");
}

/** A live region role or attribute that would announce a change inside it. */
const LIVE_REGION = '[role="alert"], [role="status"], [role="log"], [aria-live]';

/** The nearest live region strictly around `element`, or null when there is none. */
export function liveRegionAround(element: Element): Element | null {
  return element.parentElement?.closest(LIVE_REGION) ?? null;
}
