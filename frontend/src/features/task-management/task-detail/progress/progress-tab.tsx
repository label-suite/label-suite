import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { ProgressEmpty, type ProgressEmptyProps } from "./progress-empty";

/** Props of {@link ProgressTab}. */
export interface ProgressTabProps extends ProgressEmptyProps {
  /** The task is a draft: there is no run whose work could be shown. */
  isDraft: boolean;
  /** What the project leader rules on; it draws nothing while there is no reason for it. */
  rulings: ReactNode;
  /** The pool of final exceptions, always the last of the two. */
  exceptions: ReactNode;
}

/**
 * 「標記進度」 as far as it is done (leader-rulings ui-design §到 #1258 為止): the
 * project leader's two blocks of the run of now, under a line that says that the
 * progress of each member comes later. #1258 adds that and takes the line out.
 */
export function ProgressTab({ isDraft, rulings, exceptions, ...overview }: ProgressTabProps) {
  const { t } = useTranslation("taskDetail");
  if (isDraft) return <ProgressEmpty {...overview} />;
  return (
    <div className="flex min-w-0 flex-col gap-(--space-md)">
      <p className="text-(length:--text-meta) text-muted-foreground">{t("progress.comesLater")}</p>
      {rulings}
      {exceptions}
    </div>
  );
}
