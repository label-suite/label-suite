import { useTranslation } from "react-i18next";

import type { TaskReviewSummaryData } from "@/api/generated/label-suite.schemas";

import { SettingsRow, SettingsRows } from "../basic-info/basic-info-view";

/** Props of {@link ReviewSettingsView}. */
export interface ReviewSettingsViewProps {
  /** The stored roster's counts. */
  review: TaskReviewSummaryData;
}

/**
 * The review settings' view (ui-design §元件樹 ReviewSettingsView; spec
 * task-settings 「審核設定的檢視只有兩列」): only 「審核員」 and 「仲裁者」, each a
 * count or its empty wording; none of the four former review fields.
 */
export function ReviewSettingsView({ review }: ReviewSettingsViewProps) {
  const { t } = useTranslation("taskDetail");
  return (
    <SettingsRows>
      <SettingsRow label={t("settings.review.rows.reviewers")}>
        {review.reviewerCount === 0
          ? t("settings.review.noReviewers")
          : t("settings.review.reviewerCount", { count: review.reviewerCount })}
      </SettingsRow>
      <SettingsRow label={t("settings.review.rows.arbiters")}>
        {review.arbiterCount === 0
          ? t("settings.review.noArbiters")
          : t("settings.review.arbiterCount", { count: review.arbiterCount })}
      </SettingsRow>
    </SettingsRows>
  );
}
