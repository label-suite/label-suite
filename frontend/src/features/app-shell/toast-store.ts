/**
 * The signed-in shell's one notice (workspace-tabs design D11; UXC-07): a
 * single cell holding the current notice. Showing a new one replaces it under
 * a new key, so the page never shows two. The tab layer's notices and any
 * later page inside the shell show notices only through showToast; nothing
 * else places a Toast Provider or Viewport.
 */
import { useSyncExternalStore } from "react";

import type { ToastPlacement, ToastVariant } from "@/components/ui/toast";

/** A notice to show. */
export interface ToastRequest {
  /** Toast variant; it sets the colours and how long it stays. */
  variant: ToastVariant;
  /** The message text, already translated; the title line when a description follows. */
  message: string;
  /** An optional supporting line under the message, already translated. */
  description?: string;
  /**
   * The failed request's trace id, drawn as the toast's last row
   * (error-trace-id design D4); a request without one leaves the key out.
   */
  traceId?: string | null;
  /** Where the notice sits; left out, it takes the shell's default spot. */
  placement?: ToastPlacement;
}

/** The notice on show. */
export interface ToastEntry extends ToastRequest {
  /** A new key per notice, so a new one replaces the old. */
  key: number;
}

let current: ToastEntry | null = null;
let nextKey = 0;
const listeners = new Set<() => void>();

function publish(next: ToastEntry | null): void {
  current = next;
  for (const listener of listeners) listener();
}

/** Shows `request`, replacing the notice on show. */
export function showToast(request: ToastRequest): void {
  nextKey += 1;
  publish({ ...request, key: nextKey });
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

/** The notice on show, re-rendering when it changes. */
export function useToast(): ToastEntry | null {
  return useSyncExternalStore(subscribe, getToastSnapshot);
}
