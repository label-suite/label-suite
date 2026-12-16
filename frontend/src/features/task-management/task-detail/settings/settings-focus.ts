/**
 * Focus and announcements that outlive the page's remount (ui-design
 * §響應式與 a11y; spec 03-03 §設定分頁 第 4、15、16 條). The workspace shell
 * remounts the page on every address change, so a section switch loses the
 * focus a click or an arrow gave and the live region that would announce it.
 * The switch asks here first; whatever is drawn next takes the request once.
 */
import type { SettingsSection } from "./use-settings-section";

/** The id of the card's 「取消」, where 「繼續編輯」 puts focus back. */
export const SETTINGS_CANCEL_ID = "settings-section-cancel";

/** The id of the card's 「儲存」, where cancelling the impact question puts focus back. */
export const SETTINGS_SAVE_ID = "settings-section-save";

/** The id of the one section card. */
export const SETTINGS_CARD_ID = "settings-section-card";

/** The id of a section's navigation item, which names the card while selected. */
export function sectionNavId(section: SettingsSection): string {
  return `settings-nav-${section}`;
}

/** The id of a section's 「編輯」. */
export function editButtonId(section: SettingsSection): string {
  return `settings-edit-${section}`;
}

let pendingFocus: string | null = null;
let pendingAnnouncement: SettingsSection | null = null;

/**
 * Asks for focus on the element with `id` the next time the tab is drawn; the
 * request is taken by the next {@link flushSettingsFocus} that finds it.
 */
export function requestSettingsFocus(id: string): void {
  pendingFocus = id;
}

/** Moves focus to the requested element if it is drawn now; the request is used once. */
export function flushSettingsFocus(): void {
  if (pendingFocus === null) return;
  const element = document.getElementById(pendingFocus);
  if (element === null) return;
  pendingFocus = null;
  element.focus();
}

/** Queues 「已切換到〈區塊〉」 for the navigation drawn next. */
export function queueSectionAnnouncement(section: SettingsSection): void {
  pendingAnnouncement = section;
}

/** The queued announcement, taken once. */
export function takeSectionAnnouncement(): SettingsSection | null {
  const section = pendingAnnouncement;
  pendingAnnouncement = null;
  return section;
}
