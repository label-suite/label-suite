import { useTranslation } from "react-i18next";

import { Empty } from "@/components/ui/empty";

/**
 * 「這個任務沒有待你處理的審核」 with its explanation (spec 04-01 §沒有可處理的審核
 * 單位 第 82 條, word for word). The words live once in `common`; the list and
 * the annotation workspace's final card (04-02) both draw this, and it does not
 * change with the role or with what is left. It has no button.
 */
export function NoActionableReview() {
  const { t } = useTranslation("common");

  return (
    <div data-testid="list-no-actionable-notice">
      <Empty
        size="page"
        title={
          <span className="text-(length:--text-body) font-bold">
            {t("noActionableReview.title")}
          </span>
        }
        description={t("noActionableReview.description")}
      />
    </div>
  );
}
