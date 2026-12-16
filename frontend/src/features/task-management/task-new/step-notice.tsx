import { CircleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";

/** Props of {@link StepNotice}. */
export interface StepNoticeProps {
  /** The notice's sentence. */
  children: ReactNode;
}

/**
 * The info notice at the top of steps three and four (ui-design §元件樹
 * StepNotice; the prototype's `.notice-info`): Alert's info variant with the
 * Lucide `CircleAlert`. It is a note read in place, not an alert.
 */
export function StepNotice({ children }: StepNoticeProps) {
  return (
    <Alert variant="info" role="note" className="text-(length:--text-label)">
      <CircleAlert aria-hidden="true" />
      <AlertDescription>{children}</AlertDescription>
    </Alert>
  );
}
