import { useId } from "react";
import { useTranslation } from "react-i18next";

/** Props of {@link TrialRoundTable}. */
export interface TrialRoundTableProps {
  /** The sentence shown while there is no round row. */
  emptyKey: string;
}

/**
 * The trial round history (ui-design §元件樹 TrialRoundTable; spec 03-03
 * §概覽 第 23–30 條): its title and description, then the rounds. Round data
 * has no source yet, so it draws the sentence for no rows and never a table
 * of placeholder rows; the rows arrive with the round data.
 */
export function TrialRoundTable({ emptyKey }: TrialRoundTableProps) {
  const { t } = useTranslation("taskDetail");
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-(--space-sm)">
      <div>
        <h3 id={headingId} className="text-(length:--text-caption) font-bold text-foreground">
          {t("overview.rounds.title")}
        </h3>
        <p className="text-(length:--text-meta) text-muted-foreground">
          {t("overview.rounds.description")}
        </p>
      </div>
      <p className="text-(length:--text-meta) text-muted-foreground">{t(emptyKey)}</p>
    </section>
  );
}
