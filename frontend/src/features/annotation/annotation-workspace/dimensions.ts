/**
 * The workspace's fixed sizes (annotation-workspace-open ui-design §排法,
 * §元件與 design token), taken from the prototype. They are not spacing tokens
 * and tokens.css has none for them, so they live here in one place, as the
 * shell's own do (components/app-shell/dimensions.ts). Written as whole
 * Tailwind classes so the build finds them.
 */

/** The number of a row: a 22px circle, which only a number of three digits or more makes wider. */
export const POSITION_MARK = { round: "size-5.5", wide: "h-5.5 min-w-5.5 px-1" } as const;

/** 「上一筆」 and 「下一筆」: 36px high, 12px at the sides (approved exception E4). */
export const NAVIGATION_BUTTON = "h-9 gap-1.5 px-3 has-[>svg]:px-3";

/** The round button that hides the guidelines: 32px. */
export const GUIDE_TOGGLE = "size-8 rounded-full p-0 has-[>svg]:px-0";

/** The phone drawer's handle: 52px. */
export const DRAWER_HANDLE = "h-13";

/**
 * The phone drawer: on the shell's 84px bottom navigation and at most half the
 * screen high, so 「下一筆」 is never covered. Closed, only the handle shows.
 */
export const DRAWER_BOX = "bottom-21 max-h-[50dvh]";

/** Where the closed drawer slides to: its own height less the handle's. */
export const DRAWER_CLOSED = "translate-y-[calc(100%-52px)]";

/**
 * The columns: the list, the question and the guidelines side by side from
 * 992px of the workspace's own width; under that the list and the guidelines
 * share the left one. On a phone there is only the question.
 */
export const WORKSPACE_COLUMNS =
  "grid grid-cols-1 md:grid-cols-[256px_minmax(0,1fr)_316px] md:@max-[991px]/workspace:grid-cols-[256px_minmax(0,1fr)] md:@max-[639px]/workspace:grid-cols-[200px_minmax(0,1fr)]";

/** With the guidelines hidden the question takes their place, too. */
export const WORKSPACE_COLUMNS_WITHOUT_GUIDE =
  "grid grid-cols-1 md:grid-cols-[256px_minmax(0,1fr)] md:@max-[639px]/workspace:grid-cols-[200px_minmax(0,1fr)]";

/** The left column: it stays while the page scrolls, down to the bottom of the screen. */
export const LIST_PLACE =
  "sticky top-(--ws-head) row-start-1 h-[calc(100dvh-var(--ws-head))] self-start max-md:hidden md:col-start-1";

/** Narrow, with the guidelines under it: the upper half. */
export const LIST_HALF = "@max-[991px]/workspace:h-[calc((100dvh-var(--ws-head))/2)]";

/** The right column; narrow, the lower half of the left one. */
export const GUIDE_PLACE =
  "sticky top-(--ws-head) row-start-1 h-[calc(100dvh-var(--ws-head))] self-start border-l border-border max-md:hidden md:col-start-3 md:@max-[991px]/workspace:col-start-1 md:@max-[991px]/workspace:top-[calc(var(--ws-head)+(100dvh-var(--ws-head))/2)] md:@max-[991px]/workspace:mt-[calc((100dvh-var(--ws-head))/2)] md:@max-[991px]/workspace:h-[calc((100dvh-var(--ws-head))/2)] md:@max-[991px]/workspace:border-t md:@max-[991px]/workspace:border-r md:@max-[991px]/workspace:border-l-0";

/**
 * The line with 「上一筆」 and 「下一筆」 stays under the breadcrumb: its ground
 * covers the whole width and the question passes under it. It takes up the
 * column's padding, and all but 8px of that goes under the breadcrumb.
 */
export const NAVIGATION_PLACE =
  "sticky top-[calc(var(--ws-head)-var(--space-md))] z-(--z-raised) -mx-(--space-lg) -mt-(--space-lg) -mb-(--space-sm) px-(--space-lg) pt-(--space-lg) pb-(--space-sm) md:@max-[639px]/workspace:top-[calc(var(--ws-head)-var(--space-sm))] md:@max-[639px]/workspace:-mx-(--space-md) md:@max-[639px]/workspace:-mt-(--space-md) md:@max-[639px]/workspace:px-(--space-md) md:@max-[639px]/workspace:pt-(--space-md)";

/**
 * The column with the question: 24px at every side, on a phone too; only the
 * narrowest desktop layout has 16px.
 */
export const CONTENT_PLACE =
  "row-start-1 flex min-w-0 flex-col gap-(--space-md) p-(--space-lg) md:col-start-2 md:@max-[639px]/workspace:p-(--space-md)";

/** Room under the question for the phone's drawer: its handle, or half the screen while it is open. */
export const DRAWER_ROOM = {
  closed: "max-md:pb-[calc(52px+var(--space-lg))]",
  open: "max-md:pb-[calc(50dvh+var(--space-lg))]",
} as const;

/**
 * The row that saves and submits stays at the bottom of the screen and takes
 * up the column's padding; on a phone it is above the closed drawer's handle
 * and the bottom navigation, and under the drawer when that is open.
 */
export const ACTION_PLACE =
  "sticky bottom-0 z-(--z-raised) -mx-(--space-lg) mt-auto -mb-(--space-lg) max-md:bottom-[calc(84px+52px)] md:@max-[639px]/workspace:-mx-(--space-md) md:@max-[639px]/workspace:-mb-(--space-md) md:@max-[639px]/workspace:px-(--space-md)";

/** The box that holds instructions in a window: it scrolls, and the window around it does not. */
export const GUIDELINE_BOX =
  "min-w-0 overflow-auto rounded-(--radius-md) border border-border bg-background p-(--space-md) text-(length:--text-meta) leading-[1.7] [overflow-wrap:anywhere] text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** A button in the banner of a review unit: as small and as round as the badges beside it. */
export const BANNER_BUTTON =
  "h-auto gap-1 rounded-full px-2.5 py-0.5 text-(length:--text-label) font-semibold";
