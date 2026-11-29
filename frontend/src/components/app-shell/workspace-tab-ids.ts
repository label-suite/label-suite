/**
 * DOM ids of the workspace-tab elements the shell moves focus to after an
 * operation (workspace-tabs design D6): the layout applies the focus target in
 * useLayoutEffect by these ids, so the view needs no imperative handle.
 */

/** The tab element of tab `id`. */
export function workspaceTabDomId(id: string): string {
  return `workspace-tab-${id}`;
}

/** The tab panel around the page. */
export const WORKSPACE_TAB_PANEL_ID = "workspace-tab-panel";

/** The empty state's title (tabIndex -1, outside the Tab order). */
export const WORKSPACE_TABS_EMPTY_TITLE_ID = "workspace-tabs-empty-title";

/** The overview trigger (on the tab bar from 768px, in the brand bar below it). */
export const WORKSPACE_TAB_OVERVIEW_TRIGGER_ID = "workspace-tab-overview-trigger";
