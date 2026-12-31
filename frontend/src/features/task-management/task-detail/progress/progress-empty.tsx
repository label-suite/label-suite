import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";

import { opensElsewhere } from "../visible-tabs";

/** Props of {@link ProgressEmpty}. */
export interface ProgressEmptyProps {
  /** The address of the overview. */
  overviewHref: string;
  /** Goes there without loading the page again. */
  onOverview: () => void;
}

/** 「標記進度」 of a draft: what will be here, and the way back (leader-rulings Q10). */
export function ProgressEmpty({ overviewHref, onOverview }: ProgressEmptyProps) {
  const { t } = useTranslation("taskDetail");
  return (
    <Empty
      icon={null}
      title={t("progress.draft")}
      action={
        <Button asChild variant="outline">
          <a
            href={overviewHref}
            onClick={(event) => {
              if (opensElsewhere(event)) return;
              event.preventDefault();
              onOverview();
            }}
          >
            {t("progress.toOverview")}
          </a>
        </Button>
      }
    />
  );
}
