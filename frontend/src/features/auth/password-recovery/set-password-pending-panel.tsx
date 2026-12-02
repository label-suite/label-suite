import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/ui/skeleton";

/** The field placeholders: a label line above an input-height block; the first also has its rule line. */
const FIELDS = [
  { key: "newPassword", hint: true },
  { key: "confirmPassword", hint: false },
] as const;

/**
 * The set-password card's content while the link is being checked
 * (reset-password ui-design §畫面狀態 › 重設頁：連結檢查, UQ-2; clarification
 * D20): a skeleton of the two fields, the rule line and the button, sized like
 * the form that replaces it so the card does not jump (UXC-08). Announced once
 * as 「載入中」; no new copy.
 */
export function SetPasswordPendingPanel() {
  const { t } = useTranslation("auth");
  return (
    <div
      role="status"
      aria-label={t("loading")}
      aria-busy="true"
      className="flex flex-col gap-(--space-md)"
    >
      {FIELDS.map((field) => (
        <div key={field.key} className="flex flex-col gap-(--space-sm)">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-11 w-full rounded-(--radius-md)" />
          {field.hint ? <Skeleton className="h-3 w-56" /> : null}
        </div>
      ))}
      <Skeleton className="mt-(--space-xs) h-11 w-full rounded-(--radius-md)" />
    </div>
  );
}
