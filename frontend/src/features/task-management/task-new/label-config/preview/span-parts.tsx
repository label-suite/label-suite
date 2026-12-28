import { useTranslation } from "react-i18next";

/** Props of {@link OmittedSource}. */
interface OmittedSourceProps {
  /** Marks the notice for the tests. */
  testId?: string;
}

/**
 * Where the selectable text would be when its value was too large to bring
 * back (M13): the notice only, never a text to mark up or the sample.
 */
export function OmittedSource({ testId }: OmittedSourceProps) {
  const { t } = useTranslation("taskNew");
  return (
    <p
      data-testid={testId}
      data-omitted="true"
      className="rounded-(--radius-md) border border-border bg-card px-4 py-3.5 text-(length:--text-caption) text-muted-foreground"
    >
      {t("labelConfig.preview.omitted")}
    </p>
  );
}
