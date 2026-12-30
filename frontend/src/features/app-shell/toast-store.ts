/**
 * The signed-in shell's one notice (workspace-tabs design D11; UXC-07): a
 * single cell holding the current notice. Showing a new one replaces it under
 * a new key, so the page never shows two. The tab layer's notices and any
 * later page inside the shell show notices only through showToast; nothing
 * else places a Toast Provider or Viewport.
 */
import { useLayoutEffect, useSyncExternalStore } from "react";

import type { ToastNotice, ToastPlacement } from "@/components/ui/toast";

/** A notice to show. */
export type ToastRequest = ToastNotice;

/** The notice on show. */
export interface ToastEntry extends ToastRequest {
  /** A new key per notice, so a new one replaces the old. */
  key: number;
}

let current: ToastEntry | null = null;
/** Where the page on the screen wants every notice; null for a page that does not mind. */
let pagePlacement: ToastPlacement | null = null;
let nextKey = 0;
const listeners = new Set<() => void>();

function publish(next: ToastEntry | null): void {
  current = next;
  for (const listener of listeners) listener();
}

/**
 * Shows `request`, replacing the notice on show.
 *
 * @returns Closes this notice, and does nothing once another one is on show.
 */
export function showToast(request: ToastRequest): () => void {
  nextKey += 1;
  const key = nextKey;
  publish({ ...request, key });
  return () => {
    if (current?.key === key) publish(null);
  };
}

/** Removes the notice on show. */
export function dismissToast(): void {
  if (current !== null) publish(null);
}

/** The notice on show, or null. */
export function getToastSnapshot(): ToastEntry | null {
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getPagePlacement(): ToastPlacement | null {
  return pagePlacement;
}

/** The place the page on the screen wants, re-rendering when it changes. */
export function useNoticePlacement(): ToastPlacement | null {
  return useSyncExternalStore(subscribe, getPagePlacement);
}

/**
 * Puts every notice in one place while the calling page is on the screen, the
 * shell's own among them: a page with buttons where they usually stand asks
 * for it (04-02 §中欄下方：操作列 第 8 條).
 */
export function useNoticesAt(placement: ToastPlacement): void {
  useLayoutEffect(() => {
    pagePlacement = placement;
    publish(current);
    return () => {
      pagePlacement = null;
      publish(current);
    };
  }, [placement]);
}

/** The notice on show, re-rendering when it changes. */
export function useToast(): ToastEntry | null {
  return useSyncExternalStore(subscribe, getToastSnapshot);
}
