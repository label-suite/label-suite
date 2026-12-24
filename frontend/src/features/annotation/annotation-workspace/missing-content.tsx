import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";

/** Props of {@link MissingContent}. */
export interface MissingContentProps {
  /** The fields of the pair that have no content, in order. */
  fields: readonly string[];
  /** Whether the first one is read out; a second place that says it again is not. */
  announced?: boolean;
}

/** Stands where a pair's texts would be when one of them has no content (S75). */
export function MissingContent({ fields, announced = true }: MissingContentProps) {
  const { t } = useTranslation("annotationWorkspace");
  return fields.map((field, index) => (
    <Alert
      key={field}
      variant="error"
      role={announced && index === 0 ? "alert" : undefined}
      data-testid="ws-missing-content"
    >
      <CircleAlert aria-hidden="true" />
      <AlertDescription>{t("question.missingContent", { field })}</AlertDescription>
    </Alert>
  ));
}
