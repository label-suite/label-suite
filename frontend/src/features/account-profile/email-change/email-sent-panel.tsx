import { Mail } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useFocusOnMount } from "@/lib/use-focus-on-mount";

import { ResendButton } from "./pending-email-change-notice";
import type { EmailChangeResend } from "./use-email-change-resend";

/** Props of {@link EmailSentPanel}. */
export interface EmailSentPanelProps {
  /** The pending new Email, in full, as the backend answered it. */
  email: string;
  /** Whether the deployment can mail; without it there is no resend. */
  canResend: boolean;
  /** The page's resend state and action. */
  resend: EmailChangeResend;
  /** 「返回個人設定」. */
  onBack: () => void;
}

/**
 * The 「驗證信已寄送」 card (prototype `.sent-card`; ui-design.md §版面與控制項
 * 對照 區塊五; spec 01-04 §換 Email 第 3 條): the round Mail icon, the title,
 * 「已寄送驗證信至」 over the new Email in bold, the hint, then 「返回個人設定」
 * over the resend text button. Only the icon, title and sentences form a
 * polite status, announced once; the buttons sit outside it, so the resend
 * countdown is never read out each second. The title takes focus on arrival. Not the auth feature's State Panel: that
 * one lives in another feature and links rather than acts (G-03).
 */
export function EmailSentPanel({ email, canResend, resend, onBack }: EmailSentPanelProps) {
  const { t } = useTranslation("profile");
  const titleRef = useFocusOnMount<HTMLHeadingElement>(true);

  return (
    <Card className="items-center gap-0 rounded-(--radius-lg) px-(--space-md) py-(--space-xl) text-center md:px-(--space-lg) md:py-10">
      <div role="status" className="flex flex-col items-center">
        <span
          aria-hidden="true"
          className="mb-5 flex size-16 items-center justify-center rounded-full border border-success-border bg-success-bg text-success"
        >
          <Mail aria-hidden="true" className="size-7" />
        </span>
        <h2
          ref={titleRef}
          tabIndex={-1}
          className="mb-(--space-sm) font-heading text-(length:--text-h2) leading-(--leading-body-zh) font-bold text-foreground outline-none"
        >
          {t("emailChange.sent.title")}
        </h2>
        <p className="text-(length:--text-caption) text-muted-foreground">
          {t("emailChange.sent.descPre")}
        </p>
        <p className="text-(length:--text-caption) break-all">
          <strong className="font-semibold text-foreground">{email}</strong>
        </p>
        <p className="mt-1 mb-7 text-(length:--text-label) text-muted-foreground">
          {t("emailChange.sent.hint")}
        </p>
      </div>
      <div className="flex flex-col items-center gap-(--space-sm)">
        <Button type="button" variant="outline" onClick={onBack} className="font-semibold">
          {t("emailChange.back")}
        </Button>
        {canResend ? <ResendButton resend={resend} look="text" /> : null}
      </div>
    </Card>
  );
}
