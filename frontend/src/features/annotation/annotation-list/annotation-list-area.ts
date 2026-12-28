import type { AnnotationItemData } from "@/api/generated/label-suite.schemas";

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
      /** A status is applied and the annotator has items, so this is "no match". */
      filtered: boolean;
    }
  | {
      /** Rows to show. */
      kind: "rows";
      /** This page's rows. */
      items: AnnotationItemData[];
      /** Every match across all pages. */
      total: number;
      /** How many pages the matches fill; at least 1. */
      totalPages: number;
      /** The page these rows belong to, 1-based. */
      page: number;
      /** A newer read is on the way; the rows are the previous answer. */
      busy: boolean;
    };
