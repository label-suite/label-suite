/**
 * Which page shows a workspace now. The result of a write goes to that page and
 * not to the one that asked: the reader may have left the tab and come back
 * before the answer, and only the page that is there can lead him on.
 */
import { useEffect, type RefObject } from "react";

/** The pages of one kind of workspace, each by its tab, task and stage. */
export interface ShownPages<Page> {
  /** Names the page as the one that shows `workspace`, for as long as it is mounted. */
  useShown: (workspace: string, page: RefObject<Page>) => void;
  /** What the page that shows `workspace` gives by now; null when none does. */
  shownNow: (workspace: string) => Page | null;
  /** Names the time `workspace` has been shown without a break; null while it is not. */
  visitOf: (workspace: string) => number | null;
}

/** Makes the register of one kind of workspace; it holds only what is mounted. */
export function shownPages<Page>(): ShownPages<Page> {
  const pages = new Map<string, { page: RefObject<Page>; visit: number }>();
  let visits = 0;
  return {
    useShown: (workspace, page) => {
      useEffect(() => {
        visits += 1;
        pages.set(workspace, { page, visit: visits });
        return () => {
          if (pages.get(workspace)?.page === page) pages.delete(workspace);
        };
      }, [workspace, page]);
    },
    shownNow: (workspace) => pages.get(workspace)?.page.current ?? null,
    visitOf: (workspace) => pages.get(workspace)?.visit ?? null,
  };
}
