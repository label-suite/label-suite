/**
 * Which tasks each workspace tab has shown since this page load
 * (task-detail-overview design D4; clarification Q6). A task counts as
 * already open in a tab once its detail was drawn there; a reload clears this
 * module's memory, so a reload counts as opening the task directly. Kept in
 * memory only: never stored, never sent.
 */

const shown = new Set<string>();

function keyOf(tabId: string, taskId: string): string {
  return JSON.stringify([tabId, taskId]);
}

/** Records that tab `tabId` drew task `taskId`. */
export function markShown(tabId: string, taskId: string): void {
  shown.add(keyOf(tabId, taskId));
}

/** True when tab `tabId` drew task `taskId` since this page load. */
export function hasShown(tabId: string, taskId: string): boolean {
  return shown.has(keyOf(tabId, taskId));
}

/** Forgets everything; for tests, which share one module between cases. */
export function forgetShownTasks(): void {
  shown.clear();
}
