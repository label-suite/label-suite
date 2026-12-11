import { CircleAlert } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";

/** Props of {@link StepOneBlockerBanner}. */
export interface StepOneBlockerBannerProps {
  /** The first data condition not met, as a sentence; null for none. */
  message: string | null;
}

/**
 * The banner under the header (ui-design §頁首說明與欄位下方的說明; Q22, Q18):
 * only the first data condition not met, in the error style. The region is
 * always there and `aria-live="polite"`, so a new sentence is read out once;
 * the sentence itself is a note, not an assertive alert.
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
