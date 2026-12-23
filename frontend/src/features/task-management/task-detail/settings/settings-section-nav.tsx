import { useEffect, useState, useSyncExternalStore, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import {
  SETTINGS_CARD_ID,
  flushSettingsFocus,
  sectionNavId,
  takeSectionAnnouncement,
} from "./settings-focus";
import { SETTINGS_SECTIONS, type SettingsSection } from "./use-settings-section";

/** Narrower than this, the navigation sits above the card in one row (brand.md). */
const NARROW_QUERY = "(max-width: 767px)";

function narrowQuery(): MediaQueryList | null {
  return typeof window.matchMedia === "function" ? window.matchMedia(NARROW_QUERY) : null;
}

function subscribe(onChange: () => void): () => void {
  const query = narrowQuery();
  query?.addEventListener("change", onChange);
  return () => {
    query?.removeEventListener("change", onChange);
  };
}

/** True below 768px; without matchMedia, the desktop layout. */
function useNarrow(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => narrowQuery()?.matches === true,
    () => false,
  );
}

/** The section an arrow, Home or End moves to; null for any other key. */
function target(key: string, current: SettingsSection, narrow: boolean): SettingsSection | null {
  const index = SETTINGS_SECTIONS.indexOf(current);
  const last = SETTINGS_SECTIONS.length - 1;
  const [back, forward] = narrow ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
  const moves: Readonly<Record<string, number>> = {
    [back]: index === 0 ? last : index - 1,
    [forward]: index === last ? 0 : index + 1,
    Home: 0,
    End: last,
  };
  const next = moves[key];
  return next === undefined ? null : (SETTINGS_SECTIONS[next] ?? null);
}

/** Props of {@link SettingsSectionNav}. */
export interface SettingsSectionNavProps {
  /** The section shown. */
  current: SettingsSection;
  /** A section was chosen by click, arrow, Home or End. */
  onSelect: (section: SettingsSection) => void;
}

const ITEM =
  "shrink-0 cursor-pointer rounded-md px-(--space-md) py-(--space-sm) text-center text-(length:--text-caption) whitespace-nowrap text-muted-foreground transition-colors duration-(--dur-fast) outline-none hover:bg-tab-hover focus-visible:ring-[3px] focus-visible:ring-ring/50 motion-reduce:transition-none aria-selected:bg-accent aria-selected:font-semibold aria-selected:text-accent-foreground";

/**
 * The settings tab's section navigation (ui-design §元件樹 SettingsSectionNav;
 * spec 03-03 §設定分頁 第 1–5、9 條): a vertical tab list beside the card, one
 * row above it below 768px, with roving tabindex. Arrows (up and down, or
 * left and right in the row), Home and End move and switch at once, and focus
 * stays on the navigation. A queued switch is announced here once its section
 * is shown, in a visually hidden status; a section that changed another way
 * is not.
 */
export function SettingsSectionNav({ current, onSelect }: SettingsSectionNavProps) {
  const { t } = useTranslation("taskDetail");
  const narrow = useNarrow();
  const [announced, setAnnounced] = useState<SettingsSection | null>(null);

  useEffect(() => {
    const section = takeSectionAnnouncement();
    if (section !== null) setAnnounced(section);
    flushSettingsFocus();
  }, [current]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = target(event.key, current, narrow);
    if (next === null) return;
    event.preventDefault();
    if (next !== current) onSelect(next);
  };

  return (
    <>
      <div
        role="tablist"
        aria-label={t("settings.navLabel")}
        aria-orientation={narrow ? "horizontal" : "vertical"}
        onKeyDown={onKeyDown}
        className="flex min-w-0 flex-row gap-(--space-xs) overflow-x-auto md:flex-col md:overflow-visible"
      >
        {SETTINGS_SECTIONS.map((section) => {
          const selected = section === current;
          return (
            <button
              key={section}
              type="button"
              role="tab"
              id={sectionNavId(section)}
              aria-selected={selected}
              aria-controls={SETTINGS_CARD_ID}
              tabIndex={selected ? 0 : -1}
              className={ITEM}
              ref={(element) => {
                if (selected) element?.scrollIntoView({ block: "nearest", inline: "nearest" });
              }}
              onClick={() => {
                if (!selected) onSelect(section);
              }}
            >
              {t(`settings.sections.${section}`)}
            </button>
          );
        })}
      </div>
      <p role="status" className="sr-only">
        {announced === current
          ? t("settings.switched", { section: t(`settings.sections.${announced}`) })
          : ""}
      </p>
    </>
  );
}
