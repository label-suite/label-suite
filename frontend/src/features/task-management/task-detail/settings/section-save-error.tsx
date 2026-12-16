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
  const { t } = useTranslation("taskDetail");
  if (outcome === null) return null;
  return (
    <p role="alert" className="text-(length:--text-label) text-error">
      {t(`settings.saveResult.${outcome}`)}
    </p>
  );
}
