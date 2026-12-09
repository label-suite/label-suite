import { useTranslation } from "react-i18next";

import { Skeleton } from "@/components/ui/skeleton";

/** Props of {@link AuditLogLoading}. */
export interface AuditLogLoadingProps {
  /** How many card-high bars. */
  count: number;
}

/**
 * Card-high bars while an audit drawer reads a page; 載入中 for assistive
 * technology. Shared by the account and the role-settings drawers.
 */
export function AuditLogLoading({ count }: AuditLogLoadingProps) {
  const { t } = useTranslation("admin");
  return (
    <div aria-busy="true" className="flex flex-col gap-3">
      <p role="status" className="sr-only">
        {t("state.loading")}
      </p>
      {Array.from({ length: count }, (_, card) => (
        <Skeleton key={card} className="h-28 w-full rounded-lg" />
      ))}
    </div>
  );
}
