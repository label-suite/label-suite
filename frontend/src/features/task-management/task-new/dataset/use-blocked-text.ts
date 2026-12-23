import { useTranslation } from "react-i18next";

import type { DatasetBlock } from "./dataset-limits";

/** The reasons whose sentence does not name the file, so it is prefixed (clarification Q15). */
const PREFIXED = new Set<DatasetBlock["reason"]>([
  "format",
  "size",
  "notJson",
  "files",
  "totalSize",
  "records",
  "columnLimit",
  "recordSize",
]);

/**
 * Returns the function that says why a file was kept out (spec 03-02 §上傳資料集
 * 第 12 條), with its name and the numbers in the interface language.
 */
export function useBlockedText(): (fileName: string, block: DatasetBlock) => string {
  const { t, i18n } = useTranslation("taskNew");
  const format = new Intl.NumberFormat(i18n.language);
  const number = (value: number | undefined) =>
    value === undefined ? undefined : format.format(value);
  return (name, { reason, n, max }) => {
    const message = t(`dataset.blocked.${reason}`, { name, n: number(n), max: number(max) });
    return PREFIXED.has(reason) ? t("dataset.blocked.prefixed", { name, message }) : message;
  };
}
