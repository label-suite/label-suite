/**
 * The settings tab's own URL parameter, `section` (task-settings-edit design
 * D13; ui-design §網址狀態; spec 03-03 §網址與畫面狀態同步 第 5、6 條):
 *
 * - one of five slugs; `basic` is the default and is never written;
 * - a value outside them is dropped by replacing the history entry;
 * - switching sections replaces the entry too, so only switching tabs leaves
 *   history behind.
 *
 * Every other parameter stays as it is and in place. The URL holds only the
 * coordinate: nothing typed into a section ever reaches it.
 */
import { useCallback, useEffect } from "react";
import { useSearchParams } from "react-router";

/** The five sections, in the navigation's fixed order (spec 03-03 §設定分頁 第 1 條). */
export const SETTINGS_SECTIONS = ["basic", "labeling", "guideline", "sampling", "review"] as const;

/** One of the five sections. */
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

const SECTION = "section";
const DEFAULT_SECTION: SettingsSection = "basic";

/** The section a parameter value names, or null for anything else. */
export function readSection(value: string | null): SettingsSection | null {
  return SETTINGS_SECTIONS.find((section) => section === value) ?? null;
}

/** What the settings tab reads from and writes to the URL. */
export interface SettingsSectionParam {
  /** The section to show. */
  section: SettingsSection;
  /** Switches to `section` by replacing the history entry. */
  selectSection: (section: SettingsSection) => void;
}

/** The query `search` with `section` selected; the default drops the parameter. */
export function withSection(search: URLSearchParams, section: SettingsSection): URLSearchParams {
  const next = new URLSearchParams(search);
  if (section === DEFAULT_SECTION) next.delete(SECTION);
  else next.set(SECTION, section);
  return next;
}

/** Reads and tidies `section`, and switches sections. */
export function useSettingsSection(): SettingsSectionParam {
  const [search, setSearch] = useSearchParams();
  const raw = search.get(SECTION);
  const section = readSection(raw) ?? DEFAULT_SECTION;
  const untidy = raw !== null && (readSection(raw) === null || raw === DEFAULT_SECTION);

  useEffect(() => {
    if (untidy) setSearch(withSection(search, DEFAULT_SECTION), { replace: true });
  }, [untidy, search, setSearch]);

  const selectSection = useCallback(
    (next: SettingsSection) => {
      setSearch(withSection(search, next), { replace: true });
    },
    [search, setSearch],
  );

  return { section, selectSection };
}
