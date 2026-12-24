/**
 * The tab fixtures' data (workspace-tabs design D9): a few sample tasks held
 * in memory, and the controls of the catalog page that take a task's access
 * away, delete it, restore it, hide its name, restore it in the background
 * after some seconds, or hold every read until it is let go. The controls change only this memory store; they never
 * invalidate or refetch a query, so a page on screen keeps what it shows
 * until it is opened again. The data is sample text only; it holds no answer.
 */
import { useQuery } from "@tanstack/react-query";

/** One sample task. */
export interface FixtureTask {
  /** The task id in the fixture URLs. */
  id: string;
  /** The task's one name, the same in every interface language. */
  name: string;
}

/** What a fixture page reads about a task. */
export type FixtureRead =
  | {
      kind: "visible";
      /** The task. */
      task: FixtureTask;
      /** The page cannot find the task's name. */
      nameUnavailable: boolean;
    }
  | { kind: "denied" }
  | { kind: "notFound" };

/** The sample tasks: three ordinary names and a 120-character one. */
export const FIXTURE_TASKS: readonly FixtureTask[] = [
  { id: "T-1001", name: "新聞情緒標記" },
  { id: "T-1002", name: "客服意圖分類" },
  { id: "T-1003", name: `超長名稱任務${"示意文字".repeat(27)}完整名稱結尾` },
  { id: "T-1004", name: "法律文件審閱" },
];

/** A task's switchable state. */
interface FixtureState {
  /** Visible, access taken away, or deleted. */
  access: "visible" | "denied" | "notFound";
  /** The page cannot find the name. */
  nameUnavailable: boolean;
}

const states = new Map<string, FixtureState>();

function stateOf(id: string): FixtureState {
  return states.get(id) ?? { access: "visible", nameUnavailable: false };
}

/** The reads being held, and the way to let them go; null while reads run freely. */
let held: { released: Promise<void>; release: () => void } | null = null;

/** Holds every read from now on until {@link releaseFixtureReads}. */
export function holdFixtureReads(): void {
  if (held !== null) return;
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  held = { released, release };
}

/** Lets the held reads go; each answers with the state of that moment. */
export function releaseFixtureReads(): void {
  held?.release();
  held = null;
}

/** Puts every task back to visible with its name, and lets the held reads go. */
export function resetFixtureTasks(): void {
  states.clear();
  releaseFixtureReads();
}

/** What a fixture page reads about task `id` right now. */
export function readFixtureTask(id: string): FixtureRead {
  const task = FIXTURE_TASKS.find((each) => each.id === id);
  const state = stateOf(id);
  if (task === undefined || state.access === "notFound") return { kind: "notFound" };
  if (state.access === "denied") return { kind: "denied" };
  return { kind: "visible", task, nameUnavailable: state.nameUnavailable };
}

/** Takes the user's access to task `id` away. */
export function revokeFixtureTask(id: string): void {
  states.set(id, { ...stateOf(id), access: "denied" });
}

/** Deletes task `id`. */
export function removeFixtureTask(id: string): void {
  states.set(id, { ...stateOf(id), access: "notFound" });
}

/** Restores task `id`: visible, with its name. */
export function restoreFixtureTask(id: string): void {
  states.delete(id);
}

/** Makes the page unable to find task `id`'s name. */
export function hideFixtureName(id: string): void {
  states.set(id, { ...stateOf(id), nameUnavailable: true });
}

/** Restores task `id` after `seconds`, in memory only: no query is touched. */
export function restoreFixtureTaskLater(id: string, seconds: number): void {
  window.setTimeout(
    () => {
      restoreFixtureTask(id);
    },
    Math.max(0, seconds) * 1000,
  );
}

/** The query key of task `id`'s fixture read. */
export function fixtureTaskQueryKey(id: string): readonly [string, string] {
  return ["devTabFixtures", id];
}

/** Tasks read once already; only the first read waits, so loading shows once. */
const loadedOnce = new Set<string>();

/** The first read of a task waits a little, so the page's loading state is visible. */
const FIRST_READ_DELAY_MS = 300;

async function fetchFixtureTask(id: string): Promise<FixtureRead> {
  if (!loadedOnce.has(id)) {
    loadedOnce.add(id);
    await new Promise((resolve) => {
      window.setTimeout(resolve, FIRST_READ_DELAY_MS);
    });
  }
  if (held !== null) await held.released;
  return readFixtureTask(id);
}

/**
 * Reads task `id` through TanStack Query, sending no request: checked again
 * every time a page mounts (staleTime 0) while the last answer shows first,
 * never on window focus, never retried.
 */
export function useFixtureTask(id: string) {
  return useQuery({
    queryKey: fixtureTaskQueryKey(id),
    queryFn: () => fetchFixtureTask(id),
    staleTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
}
