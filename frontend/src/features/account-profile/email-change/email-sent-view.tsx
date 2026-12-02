import { BackToProfileLink } from "./back-to-profile-link";
import { EmailSentPanel } from "./email-sent-panel";
import type { EmailChangeController } from "./use-email-change";

/** Props of {@link EmailSentView}. */
export interface EmailSentViewProps {
  /** Whether the deployment can mail; without it there is no resend. */
  canResend: boolean;
  /** The page's Email change. */
  emailChange: EmailChangeController;
}

/**
 * The 「驗證信已寄送」 state (prototype `#emailSentState`; ui-design.md §元件樹
 * EmailSentView): it replaces the profile sections inside the same route,
 * with the quiet way back above the sent card.
 */
export function EmailSentView({ canResend, emailChange }: EmailSentViewProps) {
  return (
    <div className="flex flex-col gap-(--space-md)">
      <BackToProfileLink onBack={emailChange.back} />
      <EmailSentPanel
        email={emailChange.sentEmail}
        canResend={canResend}
        resend={emailChange.resend}
        onBack={emailChange.back}
      />
    </div>
  );
}
