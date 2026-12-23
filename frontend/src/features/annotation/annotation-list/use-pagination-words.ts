import { useTranslation } from "react-i18next";

import type { ListPaginationProps } from "@/components/list-pagination";

/** The page bar's words, from the annotation list's language file. */
export function usePaginationWords(): Pick<
  ListPaginationProps,
  "labels" | "formatInfo" | "formatPageSizeOption"
> {
  const { t } = useTranslation("annotationList");
  return {
    labels: {
      navigation: t("pagination.label"),
      previous: t("pagination.previous"),
      next: t("pagination.next"),
      pageSize: t("pagination.pageSize"),
    },
    formatInfo: ({ total, page, pageCount }) =>
      t("pagination.info", { total, page, pages: pageCount }),
    formatPageSizeOption: (size) => t("pagination.pageSizeOption", { size }),
  };
}
