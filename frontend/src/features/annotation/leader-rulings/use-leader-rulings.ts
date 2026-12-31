/**
 * The units that wait for a project leader's ruling, page by page, and which one
 * of them is open (leader-rulings ui-design §負責人裁定). One is open at a time;
 * the one that is, and what he chose of any, are kept outside the page, so both
 * are there when he comes back.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";

import type {
  LeaderRulingListData,
  LeaderRulingPageData,
} from "@/api/generated/label-suite.schemas";
import { usePageParams, type PageParamsControl } from "@/lib/use-page-params";

import { useRulingsRead, type LeaderScope } from "./leader-reads";
import { openAfterReading, type RowsRead } from "./ruling-rows";
import {
  openUnit,
  openUnitOf,
  placeRulings,
  rulingsOf,
  subscribeUnsavedLeaderRulings,
} from "./unsaved-leader-rulings";
import { useLeaderBlock, type LeaderBlock } from "./use-leader-block";
import { useRulingWrites, useShownBlock, type RulingWrites } from "./use-ruling-results";

const PAGES = { prefix: "ap_ruling_" } as const;

/** What the card and its results need of the page they are on. */
export interface LeaderRulingsOptions {
  scope: LeaderScope;
  /** The workspace tab; what he chose is kept for it. */
  tabId: string;
  /** The address must stay as it is for now. */
  isHeld: boolean;
  /** The task or the role may be gone: the page finds out. */
  onAccessLoss: () => void;
  /** It was read, or could not be: what is below it stays where it is from now on. */
  onRead?: () => void;
}

/** What the card draws. */
export interface LeaderRulingsModel extends LeaderBlock<LeaderRulingPageData> {
  /** The key of the tab, the task and the stage. */
  workspace: string;
  pages: PageParamsControl;
  rows: readonly LeaderRulingListData[];
  /** The unit that is open; null when none is. */
  openId: string | null;
  /** He pressed the title of a unit: it opens, or closes when it is the open one. */
  toggle: (unitId: string) => void;
  confirm: RulingWrites["confirm"];
  /** When the list was read last. */
  listReadAt: number;
  /** Reads the list again: it has a unit that is not to be had any more. */
  reread: () => void;
}

const NO_ROWS: readonly LeaderRulingListData[] = [];

/**
 * Reads the list and keeps one unit open that is in it.
 *
 * @param options What the block is of.
 * @param card The block, in which a result may move the focus.
 */
export function useLeaderRulings(
  options: LeaderRulingsOptions,
  card: RefObject<HTMLElement | null>,
): LeaderRulingsModel {
  const { scope, tabId, isHeld, onAccessLoss, onRead } = options;
  const { taskId, runType } = scope;
  const { i18n } = useTranslation();
  const pages = usePageParams(PAGES);
  const read = useRulingsRead(scope, i18n.language, pages.range);
  const block = useLeaderBlock(read, { pages, isHeld, onAccessLoss });
  const workspace = rulingsOf({ tabId, taskId, runType });
  const openId = useSyncExternalStore(subscribeUnsavedLeaderRulings, () => openUnitOf(workspace));
  const rows = block.page?.items ?? NO_ROWS;

  // Rows of this very page, from the platform and not from the one before.
  const isOwn = block.page !== null && !read.isPlaceholderData;
  const { limit, offset } = pages.range;
  const before = useRef<RowsRead | null>(null);
  useEffect(() => {
    if (!isOwn) return;
    placeRulings(workspace, rows, { limit, offset });
    const now = { offset, limit, rows };
    openUnit(workspace, openAfterReading(openUnitOf(workspace), before.current, now));
    before.current = now;
  }, [isOwn, rows, limit, offset, workspace]);

  const { confirm, look } = useRulingWrites(scope, workspace);
  // Every reading counts, also one that is the same as the one before.
  const readAt = isOwn && !read.isFetching && !read.isError ? read.dataUpdatedAt : null;
  useEffect(() => {
    if (readAt !== null) look(rows, { limit, offset });
  }, [readAt, look, rows, limit, offset]);

  const drawn = useRef(rows);
  drawn.current = rows;
  const wish = useRef<string | null | undefined>(undefined);
  const shown = useRef(
    useMemo(
      () => ({
        rows: () => drawn.current,
        focus: (unitId: string | null) => {
          wish.current = unitId;
        },
      }),
      [],
    ),
  );
  useShownBlock(workspace, shown);
  // What a result opens is there only once it was drawn.
  useEffect(() => {
    if (wish.current === undefined) return;
    const target =
      wish.current === null
        ? card.current?.querySelector<HTMLElement>("h2")
        : card.current?.querySelector<HTMLElement>(
            `[data-ruling-unit="${CSS.escape(wish.current)}"][aria-expanded=true]`,
          );
    if (target == null) return;
    wish.current = undefined;
    target.focus();
  });

  const isRead = block.page !== null || block.isFailed;
  useEffect(() => {
    if (isRead) onRead?.();
  }, [isRead, onRead]);

  const toggle = useCallback(
    (unitId: string) => {
      openUnit(workspace, openUnitOf(workspace) === unitId ? null : unitId);
    },
    [workspace],
  );
  const reread = block.retry;
  const listReadAt = read.dataUpdatedAt;
  const model = { workspace, pages, rows, openId: openId ?? null, listReadAt };
  return { ...block, ...model, toggle, confirm, reread };
}
