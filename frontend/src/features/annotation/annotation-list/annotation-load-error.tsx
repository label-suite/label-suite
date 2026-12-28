import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";

import { useRetryFocus } from "./use-retry-focus";

/** Props of {@link AnnotationLoadError}. */
export interface AnnotationLoadErrorProps {
  /** Reads again whatever failed. */
  onRetry: () => void;
  /** A retry is under way: Retry shows loading and takes no click. */
  retrying: boolean;
  /** Where the focus goes when the retry works (a focus target of the list). */
  focusTarget: string;
}

/**
 * The task or the list could not be read (annotation-list-shell ui-design
 * §畫面狀態): the table-cell empty state with its title in the error colour and
 * 「重試」. It says nothing of rows, counts or test sets, and the backend's
 * message has no place here.
 */
export function AnnotationLoadError({ onRetry, retrying, focusTarget }: AnnotationLoadErrorProps) {
  const { t } = useTranslation("annotationList");
  const { t: tCommon } = useTranslation("common");
  const focus = useRetryFocus(focusTarget, retrying);

  return (
    <div data-testid="list-load-error">
      <Empty
        size="cell"
        title={<span className="text-error">{t("loadError.title")}</span>}
        description={t("loadError.description")}
        action={
          <Button
            ref={focus.ref}
            type="button"
            variant="outline"
            size="sm"
            loading={retrying}
            onClick={() => {
              focus.ask();
              onRetry();
            }}
          >
            {retrying ? null : <RefreshCw aria-hidden="true" />}
            {tCommon("annotation.retry")}
          </Button>
        }
      />
    </div>
  );
}
