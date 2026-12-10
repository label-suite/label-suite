import { CircleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";

import { traceIdOf } from "@/api/api-error";
import { TraceIdLine } from "@/components/trace-id-line";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** Props of {@link AuditLogReadFailed}. */
export interface AuditLogReadFailedProps {
  /** The failed read's error, for its trace id. */
  error: unknown;
  /** Reads again; each drawer decides what that means for its query. */
  onRetry: () => void;
}

/**
 * A failed audit read: the admin area's sentence, the trace id and 重試.
 * Shared by the account and the role-settings drawers.
 */
export function AuditLogReadFailed({ error, onRetry }: AuditLogReadFailedProps) {
  const { t } = useTranslation("admin");
  return (
    <Alert variant="error" className="items-center">
      <CircleAlert aria-hidden="true" />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-(--space-sm)">
        <div className="flex min-w-0 flex-col gap-(--space-xs)">
          <span>{t("state.unavailable")}</span>
          <TraceIdLine traceId={traceIdOf(error)} />
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {t("state.retry")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
