/**
 * The workspace's four keys (spec 04-02 §鍵盤快捷鍵; annotation-workspace-open
 * ui-design §換一筆): Alt with ← or → is a press of 「上一筆」 or 「下一筆」, and
 * Ctrl or Cmd with S or Enter is kept for saving and submitting (#1317).
 *
 * The browser's own action is always stopped first: going back a page or its
 * save window would take the reader away from the item. Whether the button may
 * be pressed is the button's business. The shell's own keys (tab-shortcuts)
 * leave typing alone; these work in a field too, as the spec asks.
 */
import { useEffect, type RefObject } from "react";

/** What a key press asks for. */
type SampleShortcut = "previous" | "next" | "keep";

/** Something open on top of the page takes the keys for itself. */
const OVERLAY = ["dialog", "alertdialog", "menu", "listbox"]
  .map((role) => `[role="${role}"]:not([data-state="closed"])`)
  .join();

/** The key code of a press an input method takes. */
const COMPOSING_KEY_CODE = 229;

/**
 * Whether an input method is composing: the press is its own, so neither the
 * browser nor the page may take it. Safari ends the composition before it
 * sends the last press, which only the old key code still tells.
 */
function isComposing(event: KeyboardEvent): boolean {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- Safari gives no other sign of it
  return event.isComposing || event.keyCode === COMPOSING_KEY_CODE;
}

/** The workspace's key a press is, or null. */
function readShortcut(event: KeyboardEvent): SampleShortcut | null {
  const command = event.ctrlKey || event.metaKey;
  if (event.shiftKey || event.altKey === command) return null;
  if (event.altKey) {
    if (event.key === "ArrowLeft") return "previous";
    return event.key === "ArrowRight" ? "next" : null;
  }
  return event.code === "KeyS" || event.key === "Enter" ? "keep" : null;
}

/**
 * Registers the keys while the page is mounted, also while it is loading and
 * after a read has failed.
 *
 * @param previous The 「上一筆」 button.
 * @param next The 「下一筆」 button.
 */
export function useSampleShortcuts(
  previous: RefObject<HTMLButtonElement | null>,
  next: RefObject<HTMLButtonElement | null>,
): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isComposing(event)) return;
      const shortcut = readShortcut(event);
      if (shortcut === null) return;
      event.preventDefault();
      // Held down it would read item after item: one press is one item.
      if (shortcut === "keep" || event.repeat) return;
      if (document.querySelector(OVERLAY) !== null) return;
      (shortcut === "previous" ? previous : next).current?.click();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
    };
  }, [previous, next]);
}
