import { CircleAlert, TriangleAlert, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { TraceIdLine } from "@/components/trace-id-line";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import type { MatrixRetry, RoleMatrixState } from "./use-role-matrix";

/** Props of {@link RoleSettingsBanners}. */
export interface RoleSettingsBannersProps {
  /** The matrix's state; its two error states each draw their banner. */
  state: RoleMatrixState;
  /** Editing with a cell that differs from the saved one: the unsaved banner. */
  unsaved: boolean;
  /** The last save met a newer version: the conflict banner and its 重新載入. */
  conflict: MatrixRetry | null;
}

/**
 * The banners above the page header (role-settings ui-design §元件樹
 * RoleSettingsBanners, §畫面狀態 error; prototype `#dirtyBanner`,
 * `#conflictBanner`, `#loadErrorBanner`, `#storedInvalidBanner`). The unsaved
 * banner has no button and announces itself (06-02 §未儲存變更的提示 第 5 條;
 * `Unsaved Changes`, clarification Q18). The conflict banner's words and
 * 重新載入 are the page's own; its notice is the `409` message, sent by the
 * save. The two error banners never share words (06-02
 * §卡控機制): 「無法載入角色權限設定」 with the trace id when the read failed, and
 * the `409` response's own `message` as the title when the saved matrix is
 * invalid (design D11; that sentence is never in a locale file). Each is
 * `role="alert"`; 重試 shows it is reading and cannot be pressed twice.
 */
export function RoleSettingsBanners({ state, unsaved, conflict }: RoleSettingsBannersProps) {
  const { t } = useTranslation("admin");

  return (
    <>
      {unsaved ? (
        <PageBanner
          icon={TriangleAlert}
          variant="warning"
          title={t("roleSettings.banners.unsaved")}
        />
      ) : null}
      {conflict === null ? null : (
        <PageBanner
          icon={CircleAlert}
          title={t("roleSettings.banners.conflictTitle")}
          description={t("roleSettings.banners.conflictDescription")}
          action={
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={conflict.retrying}
              onClick={conflict.retry}
            >
              {t("roleSettings.banners.reload")}
            </Button>
          }
        />
      )}
      <MatrixErrorBanner state={state} />
    </>
  );
}

/** Props of {@link MatrixErrorBanner}. */
interface MatrixErrorBannerProps {
  /** The matrix's state. */
  state: RoleMatrixState;
}

/** The banner of the matrix's two error states, or nothing. */
function MatrixErrorBanner({ state }: MatrixErrorBannerProps) {
  const { t } = useTranslation("admin");

  if (state.status === "loadError") {
    return (
      <PageBanner
        icon={CircleAlert}
        title={t("roleSettings.banners.loadErrorTitle")}
        description={t("roleSettings.banners.loadErrorDescription")}
        trace={<TraceIdLine traceId={state.traceId} />}
        action={<RetryButton {...state} />}
      />
    );
  }
  if (state.status === "storedInvalid") {
    return (
      <PageBanner
        icon={TriangleAlert}
        title={state.message}
        description={t("roleSettings.banners.storedInvalidDescription")}
        action={<RetryButton {...state} />}
      />
    );
  }
  return null;
}

/** 重試: busy and inert while its read is on the way. */
function RetryButton({ retry, retrying }: MatrixRetry) {
  const { t } = useTranslation("admin");
  return (
    <Button type="button" variant="outline" size="sm" loading={retrying} onClick={retry}>
      {t("roleSettings.banners.retry")}
    </Button>
  );
}

/** Props of {@link PageBanner}. */
interface PageBannerProps {
  /** The Lucide icon at the start. */
  icon: LucideIcon;
  /** The bold first line. */
  title: string;
  /** The line under the title. */
  description?: string;
  /** The trace id line, when the banner carries one. */
  trace?: ReactNode;
  /** The button at the end of the row. */
  action?: ReactNode;
  /** Warning for unsaved changes, error otherwise. */
  variant?: "warning" | "error";
}

/** One banner: icon, title and description on the left, the action at the end of the row. */
function PageBanner({
  icon: Icon,
  title,
  description,
  trace,
  action,
  variant = "error",
}: PageBannerProps) {
  return (
    <Alert variant={variant} className="items-center rounded-lg px-(--space-lg) py-(--space-md)">
      <Icon aria-hidden="true" />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-(--space-sm)">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="font-semibold">{title}</p>
          {description === undefined ? null : (
            <p className="text-(length:--text-meta)">{description}</p>
          )}
          {trace}
        </div>
        {action}
      </AlertDescription>
    </Alert>
  );
}
