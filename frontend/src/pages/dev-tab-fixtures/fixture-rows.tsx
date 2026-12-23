import { useTranslation } from "react-i18next";

/** Sixty sample rows, so a fixture is long enough to scroll. */
export function FixtureRows() {
  const { t } = useTranslation("devTabFixtures");
  return (
    <ol className="flex flex-col gap-(--space-sm)">
      {Array.from({ length: 60 }, (_, index) => (
        <li key={index}>{t("view.row", { n: String(index + 1) })}</li>
      ))}
    </ol>
  );
}
