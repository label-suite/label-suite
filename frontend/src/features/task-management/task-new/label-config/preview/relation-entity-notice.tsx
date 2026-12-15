import { Info } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";

/** Props of {@link RelationEntityNotice}. */
export interface RelationEntityNoticeProps {
  /** The relation type's name. */
  name: string;
  /** The name of the type its entities come from, to choose too. */
  source: string;
}

/**
 * The notice above relation identification's text when the preview record's
 * relation column has no triple (ui-design §只選關係識別; clarification Q5,
 * Q7): an info Alert in plain words pointing to choosing entity recognition
 * too in step one, with no button. Both names come from the options
 * (Hard Rule 5). It is a note, not an error, and never blocks 「下一步」.
 */
export function RelationEntityNotice({ name, source }: RelationEntityNoticeProps) {
  const { t } = useTranslation("taskNew");
  return (
    <Alert variant="info" role="note">
      <Info aria-hidden="true" />
      <AlertDescription>{t("labelConfig.preview.entityNotice", { name, source })}</AlertDescription>
    </Alert>
  );
}
