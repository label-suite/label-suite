/**
 * What the two blocks have in common (leader-rulings ui-design §畫面狀態): each
 * is read, fails and is retried by itself, keeps the rows it has while it is read
 * again, and goes back to the last page there is once the list has become
 * shorter.
 */
import { useEffect, useRef } from "react";

import type { PageParamsControl } from "@/lib/use-page-params";

import { failureOf } from "../read-failure";

/** A page either block reads. */
interface Page {
  total: number;
  totalPages: number;
  items: readonly unknown[];
}

/** What a block needs of its read. */
interface BlockRead<Data> {
  data: Data | undefined;
  error: unknown;
  isError: boolean;
  isFetching: boolean;
  isPlaceholderData: boolean;
  refetch: () => Promise<unknown>;
}

/** What a block draws. */
export interface LeaderBlock<Data> {
  /** The page to draw, which may be the one before while another is read; null before the first. */
  page: Data | null;
  /** How much there is, as far as it was ever read: another page can be asked for all the same. */
  size: Pick<Page, "total" | "totalPages"> | null;
  /** It could not be read, now or again. */
  isFailed: boolean;
  /** Another page, or this one once more, is on its way. */
  isBusy: boolean;
  /** Reads this block again, and nothing else. */
  retry: () => void;
}

/** What {@link useLeaderBlock} needs besides the read. */
export interface LeaderBlockOptions {
  /** The block's page in the address. */
  pages: PageParamsControl;
  /** The address must stay as it is for now: a question is asked that a change would take away. */
  isHeld?: boolean;
  /** The task or the role may be gone: the page finds out. */
  onAccessLoss: () => void;
}

/** Folds a block's read, and corrects its page in the address. */
export function useLeaderBlock<Data extends Page>(
  read: BlockRead<Data>,
  { pages, isHeld = false, onAccessLoss }: LeaderBlockOptions,
): LeaderBlock<Data> {
  const { data, error, isError, isFetching, isPlaceholderData, refetch } = read;
  const failure = isError ? failureOf(error) : null;
  const isRefused = failure === "denied" || failure === "notFound";

  const lose = useRef(onAccessLoss);
  lose.current = onAccessLoss;
  useEffect(() => {
    if (isRefused) lose.current();
  }, [isRefused, error]);

  const last = data === undefined || isPlaceholderData ? null : Math.max(1, data.totalPages);
  const isPastEnd = last !== null && pages.params.page > last;
  const { setPage } = pages;
  useEffect(() => {
    if (isPastEnd && !isHeld) setPage(last);
  }, [isPastEnd, isHeld, last, setPage]);

  const size = useRef<Pick<Page, "total" | "totalPages"> | null>(null);
  if (data !== undefined) size.current = data;

  // A page past the last one has no rows and is being corrected; the old rows are gone by then.
  const isCorrected = isPastEnd && data !== undefined && data.total > 0;
  return {
    page: data === undefined || isCorrected ? null : data,
    size: size.current,
    isFailed: failure !== null && failure !== "pending",
    isBusy: isFetching,
    retry: () => {
      void refetch();
    },
  };
}
