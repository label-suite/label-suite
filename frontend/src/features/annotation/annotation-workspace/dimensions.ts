/**
 * The workspace's fixed sizes (annotation-workspace-open ui-design §排法,
 * §元件與 design token), taken from the prototype. They are not spacing tokens
 * and tokens.css has none for them, so they live here in one place, as the
 * shell's own do (components/app-shell/dimensions.ts). Written as whole
 * Tailwind classes so the build finds them.
 */

/** The number of a row: a 22px circle that grows sideways with its digits. */
export const POSITION_MARK = "h-5.5 min-w-5.5 px-1";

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
