import { useTranslation } from "react-i18next";

/** Props of {@link ReasonAudienceNote}. */
export interface ReasonAudienceNoteProps {
  /** Its id, by which the fields of the reasons are described. */
  id: string;
}

/**
 * Who will read the reasons of a dry run (spec 04-02 Q124). It stands once on a
 * card, before the first item, and not under each field.
 */
export function ReasonAudienceNote({ id }: ReasonAudienceNoteProps) {
  const { t } = useTranslation("common");
  return (
    <p
      id={id}
      data-testid="ws-arbitration-reason-visible"
      className="mb-2.5 text-(length:--text-label) leading-(--leading-body-zh) text-muted-foreground"
    >
      {t("ruling.reasonVisible")}
    </p>
  );
}
