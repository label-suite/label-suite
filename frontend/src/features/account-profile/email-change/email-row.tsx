import { useId, type Ref } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { ReadOnlyField } from "../read-only-field";

/** Props of {@link EmailRow}. */
export interface EmailRowProps {
  /** The Email as the backend masked it, e.g. `ms.***@gmail.com`. */
  maskedEmail: string;
  /** Whether the deployment can mail a verification link (`emailChangeAvailable`). */
  available: boolean;
  /** Asks the page for the 「變更電子郵件」 input state. */
  onOpen: () => void;
  /** The 「變更」 button, so the page can return focus to it. */
  buttonRef?: Ref<HTMLButtonElement>;
  /** The editing cell is closed: only the masked value as text, no button and no hint. */
  locked?: boolean;
}

/**
 * The Email row (spec account-profile 「個人資料只回本人可見且遮蔽過的欄位」; spec
 * account-email-change 「點「變更」進入輸入新 Email 的狀態」「沒有設定寄信服務時
 * 不開放自行換 Email」; ui-design.md §版面與控制項對照 區塊三). The masked string
 * the backend sent sits read-only on the left, never cut here, with the text
 * button 「變更」 on the same row. Without a mail service 「變更」 is
 * `aria-disabled`, so it stays in the Tab order, a click does nothing, and the
 * hint under the row describes it.
 */
export function EmailRow({
  maskedEmail,
  available,
  onOpen,
  buttonRef,
  locked = false,
}: EmailRowProps) {
  const { t } = useTranslation("profile");
  const hintId = useId();

  if (locked) return <ReadOnlyField label={t("info.emailMaskedLabel")} value={maskedEmail} />;

  return (
    <div className="flex flex-col gap-1.5">
      <span aria-hidden="true" className="text-(length:--text-label) font-medium text-foreground">
        {t("info.email")}
      </span>
      <div
        role="group"
        aria-label={t("info.email")}
        className="flex min-w-0 items-center gap-(--space-xs) rounded-(--radius-md) border border-border bg-surface-subtle pr-(--space-xs)"
      >
        <Input
          readOnly
          value={maskedEmail}
          aria-label={t("info.emailMaskedLabel")}
          className="flex-1 border-0 bg-transparent text-muted-foreground focus-visible:ring-inset"
        />
        <Button
          ref={buttonRef}
          type="button"
          variant="ghost"
          size="sm"
          aria-label={t("emailChange.openLabel")}
          aria-disabled={available ? undefined : true}
          aria-describedby={available ? undefined : hintId}
          onClick={onOpen}
          className="rounded-(--radius-sm) font-semibold text-primary aria-disabled:border-transparent aria-disabled:bg-transparent aria-disabled:text-muted-foreground"
        >
          {t("info.emailChange")}
        </Button>
      </div>
      {available ? null : (
        <p
          id={hintId}
          data-testid="email-no-mail-hint"
          className="text-(length:--text-label) text-muted-foreground"
        >
          {t("emailChange.noMailHint")}
        </p>
      )}
    </div>
  );
}
