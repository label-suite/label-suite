import { useTranslation } from "react-i18next";

import { Empty } from "@/components/ui/empty";

/**
 * 「先送出自己的標記，才能審核這一筆」 (spec 04-01 §自己還沒送出標記的那幾筆; 04-02-S386):
 * why a reviewer who opened a unit is on the list again. It is one sentence
 * without a title or a button, and stands where the list says that there is
 * nothing. The left column of the workspace says the same words in its rows.
 */
export function OwnAnnotationFirst() {
  const { t } = useTranslation("common");

  return (
    <div data-testid="list-own-annotation-first">
      <Empty size="page" description={t("annotation.ownAnnotationFirst")} />
    </div>
  );
}
