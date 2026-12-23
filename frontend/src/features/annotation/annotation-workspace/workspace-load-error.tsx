import { RefreshCw } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";

/** Props of {@link WorkspaceLoadError}. */
export interface WorkspaceLoadErrorProps {
  /** Which part could not be read. */
  title: string;
  /** What to do next; nothing for a part of the page. */
  description?: ReactNode;
  /** Reads that part again. */
  onRetry: () => void;
  /** A retry is under way: the button is busy and takes no click. */
  retrying: boolean;
  /** The 「重試」 button, for the caller that places the focus. */
  retryRef?: Ref<HTMLButtonElement>;
}

/**
 * A part of the workspace, or all of it, could not be read
 * (annotation-workspace-open ui-design §畫面狀態). It says which part and
 * nothing of the sample, its place or a count; the server's message has no
 * place here either.
 */
export function WorkspaceLoadError({
  title,
  description = null,
  onRetry,
  retrying,
  retryRef,
}: WorkspaceLoadErrorProps) {
  const { t } = useTranslation("common");
  return (
    <Empty
      data-testid="ws-load-error"
      size="cell"
      title={
        <span role="alert" className="text-error">
          {title}
        </span>
      }
      description={description}
      action={
        <Button
          ref={retryRef}
          type="button"
          variant="outline"
          size="sm"
          loading={retrying}
          onClick={onRetry}
        >
          {retrying ? null : <RefreshCw aria-hidden="true" />}
          {t("annotation.retry")}
        </Button>
      }
    />
  );
}
