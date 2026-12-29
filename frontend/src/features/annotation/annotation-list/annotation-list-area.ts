import type { AnnotationItemData, ReviewListUnitData } from "@/api/generated/label-suite.schemas";

/** The rows of a page: an annotator's items or a reviewer's units, never both. */
export type ListRows =
  | {
      /** The annotator's rows. */
      items: AnnotationItemData[];
      units?: undefined;
    }
  | {
      /** The reviewer's rows. */
      units: ReviewListUnitData[];
      items?: undefined;
    };

/** What the list card shows (annotation-list-shell ui-design §畫面狀態). */
export type ListArea =
  | {
      /** The first read, or a read after the task changed: the header and five bars. */
      kind: "skeleton";
    }
  | {
      /** The list could not be read. */
      kind: "error";
      /** Reads again whatever failed. */
      retry: () => void;
      /** A retry is under way. */
      retrying: boolean;
    }
  | {
      /** Nothing to show. */
      kind: "empty";
      /** A condition is applied and there are rows without it, so this is "no match". */
      filtered: boolean;
    }
  | ({
      /** Rows to show. */
      kind: "rows";
      /** Every match across all pages. */
      total: number;
      /** How many pages the matches fill; at least 1. */
      totalPages: number;
      /** The page these rows belong to, 1-based. */
      page: number;
      /** A newer read is on the way; the rows are the previous answer. */
      busy: boolean;
    } & ListRows);
