import { useTranslation } from "react-i18next";

/** Props of {@link SingleAnnotatorNote}. */
export interface SingleAnnotatorNoteProps {
  /** The id a field's aria-describedby points at; none where no field is described. */
  id?: string;
}

/**
 * Says that one annotator alone gives no agreement (spec 03-03 §抽樣設定 第 23
 * 條; design D5): under the minimum annotators, in the look of the small-sample
 * advice. Whether it shows is up to the caller; it is plain text, and only the
 * editor puts it in a live region.
 */
export function SingleAnnotatorNote({ id }: SingleAnnotatorNoteProps) {
  const { t } = useTranslation("taskDetail");
  return (
    <span
      id={id}
      data-testid="single-annotator-note"
      className="mt-(--space-xs) block text-(length:--text-label) wrap-anywhere text-muted-foreground"
    >
      {t("settings.sampling.singleAnnotatorNote")}
    </span>
  );
}
