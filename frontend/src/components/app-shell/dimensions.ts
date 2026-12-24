/**
 * The shell's fixed sizes, taken from the prototype (pages/shared/sidebar.css;
 * dashboard.layout.css for the phone bars). They are not spacing tokens and
 * tokens.css has none for them (design-gaps G-24), so they live here in one
 * place (sidebar-nav design D14) instead of scattered over the components.
 * Written as whole Tailwind classes so the build finds them.
 */

/** The desktop sidebar's width: 240px open, 88px collapsed. */
export const SIDEBAR_WIDTH = { expanded: "w-60", collapsed: "w-22" } as const;

/** The desktop sidebar's side padding: space-md open, the prototype's 10px collapsed. */
export const SIDEBAR_PADDING = { expanded: "px-(--space-md)", collapsed: "px-2.5" } as const;

/** The phone brand bar at the top: 64px (`--navbar-mobile-top-height`). */
export const MOBILE_TOP_BAR_HEIGHT = "h-16";

/** The phone main navigation at the bottom: 84px (`--navbar-mobile-height`). */
export const MOBILE_NAV_HEIGHT = "h-21";

/** Room the phone content leaves for the two fixed bars, so nothing is covered. */
export const MOBILE_CONTENT_INSET = "pt-16 pb-21";

/** The height of the desktop tool buttons (prototype `.sidebar-utility-btn`, 42px). */
export const TOOL_BUTTON_HEIGHT = "h-10.5";

/** The overview menu from 768px: 320px wide (workspace-tabs clarification D10). */
export const OVERVIEW_MENU_WIDTH = "w-80";

/** The overview menu below 768px: the screen's width less its margins, never wider. */
export const OVERVIEW_MENU_WIDTH_MOBILE =
  "w-[calc(100vw-var(--space-lg))] max-w-[calc(100vw-var(--space-lg))]";

/**
 * Where the notice sits: the bottom centre of the main content area, so its
 * horizontal centre moves by half the sidebar's width; on a phone it sits
 * above the 84px bottom navigation (workspace-tabs ui-design UQ-5).
 */
export const NOTICE_POSITION = {
  expanded: "bottom-(--space-lg) left-[calc(50%+120px)]",
  collapsed: "bottom-(--space-lg) left-[calc(50%+44px)]",
  mobile: "bottom-25 left-1/2",
} as const;

/**
 * Where a `bottom-end` notice sits, for the one page whose spec asks for the
 * bottom-right corner (06-02 role settings, Q11; prototype
 * admin/role-settings.html `.toast-container`): space-lg from the right and
 * bottom edges, at most 384px wide. Below 768px it keeps the same width rule
 * (space-lg from both sides on a 390px phone) and stays above the 84px bottom
 * navigation like the default notice.
 */
export const NOTICE_POSITION_BOTTOM_END = {
  desktop:
    "bottom-(--space-lg) right-(--space-lg) left-auto translate-x-0 w-[min(384px,calc(100vw-2*var(--space-lg)))]",
  mobile:
    "bottom-25 right-(--space-lg) left-auto translate-x-0 w-[min(384px,calc(100vw-2*var(--space-lg)))]",
} as const;

/**
 * Where a `top-center` notice sits: at the top of the screen in its middle, in
 * every layout (prototype annotation/annotation-workspace.html
 * `.toast-container`). The annotation workspace asks for it, because at the
 * bottom an error, which stays, would cover the buttons that save
 * (annotation-submission ui-design D7).
 */
export const NOTICE_POSITION_TOP_CENTER = "top-(--space-lg) bottom-auto left-1/2";
