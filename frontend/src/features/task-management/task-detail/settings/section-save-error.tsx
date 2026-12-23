import { useTranslation } from "react-i18next";

import type { SaveOutcome } from "./settings-edit-store";

/** Props of {@link SectionSaveError}. */
export interface SectionSaveErrorProps {
  /** The last save's outcome; null draws nothing. */
  outcome: SaveOutcome | null;
}

/**
 * The save's line at the bottom of the card's content (ui-design §元件樹
 * SectionSaveError; prototype `.inline-error`): `FieldError`'s size and colour
 * with `role="alert"`, worded from the locale by the outcome alone, never the
 * backend's message (spec frontend-i18n).
 */
export function SectionSaveError({ outcome }: SectionSaveErrorProps) {
  const { t } = useTranslation(["taskDetail", "taskNew"]);
  // Not known yet is no failure: the basics say it beside the buttons (N18, N36).
  if (outcome === null || outcome === "unknown" || outcome === "unreadable") return null;
  return (
    <p role="alert" className="text-(length:--text-label) text-error">
      {outcome === "filesChanged"
        ? t("dataset.platform.filesChanged", { ns: "taskNew" })
        : t(`settings.saveResult.${outcome}`)}
    </p>
  );
}
