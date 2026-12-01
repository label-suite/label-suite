import { useTranslation } from "react-i18next";

import { Input } from "@/components/ui/input";

/** Props of {@link EmailRow}. */
export interface EmailRowProps {
  /** The Email as the backend masked it, e.g. `ms.***@gmail.com`. */
  maskedEmail: string;
}

/**
 * The read-only Email row (spec account-profile 「個人資料只回本人可見且遮蔽過的
 * 欄位」; ui-design.md §畫面狀態 Email 遮蔽). It shows only the string the
 * backend masked, never cuts one itself, and offers no change: assistive
 * technology reads 「電子郵件（已遮蔽）」 and the string.
 */
export function EmailRow({ maskedEmail }: EmailRowProps) {
  const { t } = useTranslation("profile");

  return (
    <div className="flex flex-col gap-1.5">
      <span aria-hidden="true" className="text-(length:--text-label) font-medium text-foreground">
        {t("info.email")}
      </span>
      <Input
        readOnly
        value={maskedEmail}
        aria-label={t("info.emailMaskedLabel")}
        className="bg-surface-subtle"
      />
    </div>
  );
}
