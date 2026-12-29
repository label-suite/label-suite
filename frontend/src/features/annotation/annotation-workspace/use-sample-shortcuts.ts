/**
 * The workspace's four keys (spec 04-02 §鍵盤快捷鍵; annotation-workspace-open
 * ui-design §換一筆): Alt with ← or → is a press of 「上一筆」 or 「下一筆」, and
 * Ctrl or Cmd with S or Enter is one of 「儲存草稿」 or 「送出標記」.
 *
 * The browser's own action is always stopped first: going back a page or its
 * save window would take the reader away from the item. Whether the button may
 * be pressed is the button's business; who registers the keys may say why not. The shell's own keys (tab-shortcuts)
 * leave typing alone; these work in a field too, as the spec asks.
 */
import { useEffect, useRef, type RefObject } from "react";

/** What a key press asks for. */
export type SampleShortcut = "previous" | "next" | "save" | "submit";

/** Something open on top of the page takes the keys for itself. */
export const OVERLAY = ["dialog", "alertdialog", "menu", "listbox"]
  .map((role) => `[role="${role}"]:not([data-state="closed"])`)
  .join();

/** The key code of a press an input method takes. */
const COMPOSING_KEY_CODE = 229;

/**
 * Whether an input method is composing: the press is its own, so neither the
 * browser nor the page may take it. Safari ends the composition before it
 * sends the last press, which only the old key code still tells.
 */
export function isComposing(event: KeyboardEvent): boolean {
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
  if (event.code === "KeyS") return "save";
  return event.key === "Enter" ? "submit" : null;
}

/**
 * Registers the keys while the page is mounted, also while it is loading and
 * after a read has failed.
 *
 * @param buttons The button each key presses; one that is not on the page does nothing.
 * @param onOff Told of a key whose button is on the page and off; nothing is said without it.
 */
export function useSampleShortcuts(
  buttons: Readonly<Record<SampleShortcut, RefObject<HTMLButtonElement | null>>>,
  onOff?: (shortcut: SampleShortcut) => void,
): void {
  const latest = useRef(onOff);
  latest.current = onOff;
  const { previous, next, save, submit } = buttons;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isComposing(event)) return;
      const shortcut = readShortcut(event);
      if (shortcut === null) return;
      event.preventDefault();
      // Held down it would read item after item: one press is one item.
      if (event.repeat) return;
      if (document.querySelector(OVERLAY) !== null) return;
      const button = { previous, next, save, submit }[shortcut].current;
      if (button?.getAttribute("aria-disabled") === "true") latest.current?.(shortcut);
      else button?.click();
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
    };
  }, [previous, next, save, submit]);
}
