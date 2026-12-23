import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { Empty } from "@/components/ui/empty";

/** Props of {@link AnnotationListEmpty}. */
export interface AnnotationListEmptyProps {
  /** A status is applied and the annotator has items: "no match", with a way to clear it. */
  filtered: boolean;
  /** Clears the status and the search and goes back to the first page. */
  onClear: () => void;
}

/**
 * The two empty views of the list (spec 04-01 §空的與找不到 第 4、5 條): 「目前尚無資料。」
 * when there is nothing at all, 「找不到符合條件的資料。」 with 「清除篩選」 when a
 * filter hides what exists. Never both, and a reviewer sees the first only.
 */
export function AnnotationListEmpty({ filtered, onClear }: AnnotationListEmptyProps) {
  const { t } = useTranslation("annotationList");

  return (
    <Empty
      size="page"
      description={filtered ? t("empty.filtered") : t("empty.none")}
      action={
        filtered ? (
          <Button type="button" variant="neutral-outline" size="sm" onClick={onClear}>
            {t("empty.clear")}
          </Button>
        ) : undefined
      }
    />
  );
}
