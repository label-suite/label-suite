import { CircleAlert } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";

/** Props of {@link StepOneBlockerBanner}. */
export interface StepOneBlockerBannerProps {
  /** The first condition of the current step not met, as a sentence; null for none. */
  message: string | null;
}

/**
 * The banner under the header (ui-design §頁首說明與欄位下方的說明; Q22, Q18):
 * only the first condition not met, in the error style; step one's data
 * conditions, and in the startup settings the sample count's sentence (#762
 * clarification Q3). The region is always there and `aria-live="polite"`, so
 * a new sentence is read out once; the sentence itself is a note, not an
 * assertive alert.
 */
export function StepOneBlockerBanner({ message }: StepOneBlockerBannerProps) {
  return (
    <div aria-live="polite" data-testid="step-one-banner">
      {message === null ? null : (
        <Alert variant="error" role="note">
          <CircleAlert aria-hidden="true" />
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
