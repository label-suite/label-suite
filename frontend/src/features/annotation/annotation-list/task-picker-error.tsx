import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";

import { FIRST_LINK_TARGET } from "./pagination-focus";
import { useRetryFocus } from "./use-retry-focus";

/** Props of {@link TaskPickerError}. */
export interface TaskPickerErrorProps {
  /** Reads the pickable tasks again. */
  retry: () => void;
  /** A retry is under way. */
  retrying: boolean;
}

/**
 * The pickable tasks could not be read: the title, the sentence and 「重試」. When the retry
 * works the focus goes to the first link; when it fails again it stays on 「重試」.
 */
export function TaskPickerError({ retry, retrying }: TaskPickerErrorProps) {
  const { t } = useTranslation("annotationList");
  const focus = useRetryFocus(FIRST_LINK_TARGET, retrying);

  return (
    <Empty
      title={<span className="text-error">{t("picker.loadError.title")}</span>}
      description={t("picker.loadError.description")}
      action={
        <Button
          ref={focus.ref}
          type="button"
          variant="outline"
          size="sm"
          loading={retrying}
          onClick={() => {
            focus.ask();
            retry();
          }}
        >
          {retrying ? null : <RefreshCw aria-hidden="true" />}
          {t("picker.loadError.retry")}
        </Button>
      }
    />
  );
}
