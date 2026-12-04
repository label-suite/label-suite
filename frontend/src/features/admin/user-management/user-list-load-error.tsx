import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** Props of {@link UserListLoadError}. */
export interface UserListLoadErrorProps {
  /** Reads the list again. */
  onRetry: () => void;
}

/**
 * The account list could not be read (user-management ui-design §畫面狀態
 * error, §元件樹 UserListLoadError): the error banner where the table goes,
 * with the existing sentence ST-02 and 「重試」 (clarification UI-9).
 */
export function UserListLoadError({ onRetry }: UserListLoadErrorProps) {
  const { t } = useTranslation("admin");

  return (
    <Alert variant="error" className="items-center">
      <CircleAlert aria-hidden="true" />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-(--space-sm)">
        <span>{t("state.unavailable")}</span>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {t("state.retry")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
