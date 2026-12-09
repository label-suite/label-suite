import { LoaderCircle } from "lucide-react";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { FieldMessage } from "../field-message";
import type { EmailChangeResend } from "./use-email-change-resend";

/** Props of {@link ResendButton}. */
export interface ResendButtonProps {
  /** The page's resend state and action. */
  resend: EmailChangeResend;
  /** `outline`: the notice's secondary button; `text`: the sent card's text button. */
  look: "outline" | "text";
}

/**
 * 「重新寄送驗證信」 with its cooldown and its sentence (spec account-email-change
 * 「重新寄送驗證信與六十秒冷卻」; ui-design.md §畫面狀態, §響應式與無障礙 倒數).
 * Counting down it is natively disabled and reads 「重新寄送驗證信（{秒數} 秒）」;
 * the number changes every second but sits in no live region, so it is not
 * read out each second. Sending, it shows a spinner with 「載入中」. A refused
 * resend puts its sentence under the button, which is usable again.
 */
export function ResendButton({ resend, look }: ResendButtonProps) {
  const { t } = useTranslation("profile");
  const errorId = useId();
  const counting = resend.seconds > 0;
  const error = resend.error === undefined ? undefined : t(resend.error);

  let label = t("emailChange.resend");
  if (resend.sending) label = t("loading");
  else if (counting) label = t("emailChange.resendCooldown", { seconds: resend.seconds });

  return (
    <div className={cn("flex flex-col gap-1.5", look === "text" ? "items-center" : "items-start")}>
      <Button
        type="button"
        variant={look === "outline" ? "outline" : "ghost"}
        size="sm"
        disabled={counting || resend.sending}
        aria-describedby={error === undefined ? undefined : errorId}
        onClick={resend.run}
        className={cn(
          "max-w-full whitespace-normal",
          look === "text" &&
            "font-medium text-primary disabled:border-transparent disabled:bg-transparent",
        )}
      >
        {resend.sending ? (
          <LoaderCircle aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
        ) : null}
        {label}
      </Button>
      <FieldMessage id={errorId} message={error} traceId={resend.traceId} />
    </div>
  );
}

/** Props of {@link PendingEmailChangeNotice}. */
export interface PendingEmailChangeNoticeProps {
  /** The pending new Email, in full: the caller's own address. */
  email: string;
  /** Whether the deployment can mail; without it there is no resend. */
  canResend: boolean;
  /** The page's resend state and action. */
  resend: EmailChangeResend;
  /** The editing cell is closed: nothing is drawn (spec 01-04-S200). */
  locked?: boolean;
}

/**
 * The pending Email change under the Email row (spec account-email-change
 * 「Email 列顯示待驗證的變更」; ui-design.md §版面與控制項對照 區塊三; approved
 * artifact B). The sentence names the new Email in full through plain
 * interpolation; below it, while the deployment can mail, the resend button.
 * A pending change that expired or was cancelled is not in the profile, so
 * the page draws none of this.
 */
export function PendingEmailChangeNotice({
  email,
  canResend,
  resend,
  locked = false,
}: PendingEmailChangeNoticeProps) {
  const { t } = useTranslation("profile");

  if (locked) return null;

  return (
    <div className="flex flex-col gap-(--space-xs)">
      <p className="text-(length:--text-caption) break-words text-muted-foreground">
        {t("emailChange.pending", { email })}
      </p>
      {canResend ? <ResendButton resend={resend} look="outline" /> : null}
    </div>
  );
}
