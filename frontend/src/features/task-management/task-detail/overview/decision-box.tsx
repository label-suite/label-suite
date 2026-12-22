import { useTranslation } from "react-i18next";

import { DECISION_TITLE_ID, type OverviewText } from "./overview-model";

/** Props of {@link DecisionBox}. */
export interface DecisionBoxProps {
  /** The sentence. */
  title: OverviewText;
  /** The description. */
  description: OverviewText;
}

/**
 * The decision box (ui-design §元件樹 DecisionBox; the prototype's
 * `.exec-stage-banner`): one sentence and one line on where the task stands,
 * on the primary soft background with the primary border. It is announced when
 * its words change. The sentence has an
 * id, because it is also why a button is disabled while the IAA is not done.
 */
export function DecisionBox({ title, description }: DecisionBoxProps) {
  const { t } = useTranslation("taskDetail");

  return (
    <div
      data-testid="overview-decision"
      aria-live="polite"
      className="flex flex-col gap-(--space-xs) rounded-lg border border-primary-border bg-accent p-(--space-md)"
    >
      <strong
        id={DECISION_TITLE_ID}
        className="text-(length:--text-h3) leading-(--leading-tight) text-foreground"
      >
        {t(title.key, { ...title.values })}
      </strong>
      <p className="text-(length:--text-meta) text-muted-foreground">
        {t(description.key, { ...description.values })}
      </p>
    </div>
  );
}
