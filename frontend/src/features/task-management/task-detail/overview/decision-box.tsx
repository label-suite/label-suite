import { useTranslation } from "react-i18next";

/** Props of {@link DecisionBox}. */
export interface DecisionBoxProps {
  /** The sentence's `taskDetail` key. */
  titleKey: string;
  /** The description's `taskDetail` key. */
  descriptionKey: string;
}

/**
 * The decision box (ui-design §元件樹 DecisionBox; the prototype's
 * `.exec-stage-banner`): one sentence and one line on where the task stands,
 * on the primary soft background with the primary border.
 */
export function DecisionBox({ titleKey, descriptionKey }: DecisionBoxProps) {
  const { t } = useTranslation("taskDetail");

  return (
    <div
      data-testid="overview-decision"
      className="flex flex-col gap-(--space-xs) rounded-lg border border-primary-border bg-accent p-(--space-md)"
    >
      <strong className="text-(length:--text-h3) leading-(--leading-tight) text-foreground">
        {t(titleKey)}
      </strong>
      <p className="text-(length:--text-meta) text-muted-foreground">{t(descriptionKey)}</p>
    </div>
  );
}
