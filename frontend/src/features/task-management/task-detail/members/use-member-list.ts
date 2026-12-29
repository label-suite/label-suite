/**
 * Reading member management (task-members-settings design D13; ui-design
 * §資料來源「目前成員清單」「審核指派」, §畫面狀態; spec task-members 「成員管理的
 * 載入中、載入失敗與沒有未儲存變更」): one `getTaskMemberOverview` call gives
 * the page of the member list, review assignment and whether invitations can
 * be sent. A change of page or order keeps the last rows until the new ones answer. A
 * lost permission (`403 PERMISSION_DENIED`, `404 NOT_FOUND`) is the page's;
 * any other failure is this tab's own, a `401` with a good sign-in too: the
 * page would read everything again, over and over. Once the total is known, a page past
 * the last one is replaced away (S71).
 */
import { keepPreviousData } from "@tanstack/react-query";
import { useEffect } from "react";

import { classifyRejection } from "@/api/api-error";
import { useGetTaskMemberOverview } from "@/api/generated/label-suite";
import {
  GetTaskMemberOverviewSort,
  type GetTaskMemberOverviewParams,
  type TaskMemberOverviewData,
} from "@/api/generated/label-suite.schemas";
import { writeSort } from "@/lib/list-sort";

import { DEFAULT_SORT, type MemberListParams } from "./use-member-list-params";

/** What member management draws from its read. */
export type MemberListStatus = "loading" | "failed" | "accessLoss" | "ready";

/** The read, folded. */
export interface MemberListRead {
  /** What to draw. */
  status: MemberListStatus;
  /** The overview; null before the first answer. */
  overview: TaskMemberOverviewData | null;
  /** True while another page or order is on its way, the last rows still shown. */
  paging: boolean;
  /** True while any read is on its way, also one behind rows from the cache. */
  reading: boolean;
}

/** True when `error` means the caller can no longer see the task or this tab. */
export function lostAccess(error: unknown): boolean {
  return classifyRejection(error) !== "other";
}

/** The API's parameters: the page, and the order when it is not the default. */
function apiParams({ range, sort }: MemberListParams): GetTaskMemberOverviewParams {
  const order = writeSort(sort, DEFAULT_SORT);
  const sent = Object.values(GetTaskMemberOverviewSort).find((each) => each === order);
  return { ...range, ...(sent === undefined ? {} : { sort: sent }) };
}

/** Reads the member overview of `taskId` for the page and the order in `pages`. */
export function useMemberList(taskId: string, pages: MemberListParams): MemberListRead {
  const query = useGetTaskMemberOverview(encodeURIComponent(taskId), apiParams(pages), {
    query: { placeholderData: keepPreviousData },
  });
  const overview = query.data?.data ?? null;
  const total = query.isPlaceholderData ? null : (overview?.members.total ?? null);
  const { fitTotal } = pages;

  useEffect(() => {
    if (total !== null) fitTotal(total);
  }, [total, fitTotal]);

  let status: MemberListStatus = overview === null ? "loading" : "ready";
  if (query.error !== null) status = lostAccess(query.error) ? "accessLoss" : "failed";
  return { status, overview, paging: query.isPlaceholderData, reading: query.isFetching };
}
