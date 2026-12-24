import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { ListView } from "@/lib/annotation-address";

import type { ListArea } from "./annotation-list-area";
import { usePaginationWords } from "./use-pagination-words";

/** What was told last: about which conditions and page, and in which words. */
interface Told {
  /** The status and the search. */
  conditions: string;
  /** The page and the page size. */
  place: string;
  /** What is told: how many were found, the page's words, that there are none, or nothing. */
  kind: "found" | "page" | "empty" | "nothing";
  /** Counts what was told, so that the same words are told again. */
  turn: number;
}

/** Props of {@link ListStatus}. */
export interface ListStatusProps {
  /** What the list shows; null while there is no list. */
  area: ListArea | null;
  /** The view the address asks for. */
  view: ListView;
}

/** Numbers as brand.md writes them, the same in both languages. */
const COUNT = new Intl.NumberFormat("en-US");

/**
 * Tells a screen reader what a change of the conditions led to
 * (annotator-list-view ui-design §響應式與 a11y 朗讀): how many were found or
 * that there are none, and after a change of the page the page's words. It
 * speaks once per change, when the answer is there: saying 「載入中」 at every
 * pause would interrupt the typing. The first answer of a list with rows needs
 * no word. The region is always there, so its text is new when it is set.
 */
export function ListStatus({ area, view }: ListStatusProps) {
  const { t } = useTranslation("annotationList");
  const { formatInfo } = usePaginationWords();
  const [told, setTold] = useState<Told | null>(null);

  const conditions = JSON.stringify([view.status, view.q]);
  const place = JSON.stringify([view.page, view.limit]);
  const answered = area?.kind === "empty" || (area?.kind === "rows" && !area.busy);
  if (answered && (told?.conditions !== conditions || told.place !== place)) {
    const change = told === null ? "nothing" : told.conditions === conditions ? "page" : "found";
    setTold({
      conditions,
      place,
      kind: area.kind === "empty" ? "empty" : change,
      turn: (told?.turn ?? 0) + 1,
    });
  }

  const words = (): string => {
    if (!answered || told === null || told.kind === "nothing") return "";
    if (area.kind === "empty") return area.filtered ? t("empty.filtered") : t("empty.none");
    if (told.kind === "empty") return "";
    if (told.kind === "page") {
      return formatInfo({ total: area.total, page: area.page, pageCount: area.totalPages });
    }
    return t(area.total === 1 ? "found.one" : "found.many", { n: COUNT.format(area.total) });
  };

  return (
    <div role="status" className="sr-only">
      <span key={told?.turn}>{words()}</span>
    </div>
  );
}
