/**
 * The three workspace-tab keys (workspace-tabs design D8; spec 07-02 §快捷鍵):
 * Alt+1…8 switches to that position, Alt+W closes the active tab, Alt+Shift+T
 * reopens the most recently closed one. They are read from the physical key
 * (`event.code`), so macOS Option producing a symbol still works; only from
 * 768px, never while focus is in an editable field, and an event is
 * prevented only when it was handled.
 */
import { useEffect } from "react";

import type { ShellViewport } from "@/components/app-shell/types";

import { isEditable } from "../shortcut-registry";

/** What a key press asks for. */
export type TabShortcut =
  { type: "switch"; position: number } | { type: "close" } | { type: "reopen" };

/** The handlers the shell gives. */
export interface TabShortcutHandlers {
  /** Switches to the tab at `position` (1-based); a position with no tab does nothing. */
  switchTo: (position: number) => void;
  /** Closes the active tab by the closing rules. */
  closeActive: () => void;
  /** Reopens the most recently closed tab. */
  reopen: () => void;
}

const DIGIT = /^Digit([1-8])$/;

/** The tab shortcut a key press asks for, or null. */
export function readTabShortcut(event: KeyboardEvent): TabShortcut | null {
  if (!event.altKey || event.ctrlKey || event.metaKey) return null;
  const digit = DIGIT.exec(event.code);
  if (digit?.[1] !== undefined && !event.shiftKey) {
    return { type: "switch", position: Number(digit[1]) };
  }
  if (event.code === "KeyW" && !event.shiftKey) return { type: "close" };
  if (event.code === "KeyT" && event.shiftKey) return { type: "reopen" };
  return null;
}

/** Registers the tab keys on the document while the layout is desktop. */
export function useTabShortcuts(viewport: ShellViewport, handlers: TabShortcutHandlers): void {
  const { switchTo, closeActive, reopen } = handlers;
  useEffect(() => {
    if (viewport !== "desktop") return;
    const onKeyDown = (event: KeyboardEvent) => {
      const shortcut = readTabShortcut(event);
      if (shortcut === null || isEditable(event.target)) return;
      event.preventDefault();
      if (shortcut.type === "switch") switchTo(shortcut.position);
      else if (shortcut.type === "close") closeActive();
      else reopen();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [viewport, switchTo, closeActive, reopen]);
}
