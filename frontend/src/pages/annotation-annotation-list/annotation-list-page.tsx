import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { AnnotationListView } from "@/features/annotation";

const FRAME =
  "mx-auto flex w-full max-w-7xl min-w-0 flex-col gap-(--space-lg) px-(--space-md) pt-(--space-md) pb-(--space-xl) md:p-(--space-lg)";

/**
 * /annotation/annotation-list (spec 04-01; annotation-list-shell ui-design
 * §頁面與路由): a composition layer inside the signed-in shell. The browser
 * title is 「Label Suite — 標記清單」 in every state and never carries a task
 * name (spec 07-02 §頁籤的標題).
 */
export function AnnotationListPage() {
  const { t } = useTranslation("annotationList");
  const documentTitle = t("documentTitle", { ns: "common", page: t("title") });

  useEffect(() => {
    document.title = documentTitle;
  }, [documentTitle]);

  return (
    <div className={FRAME} data-testid="annotation-list-shell">
      <AnnotationListView />
    </div>
  );
}
