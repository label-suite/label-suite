/**
 * Searching platform members (task-members-settings design D13; ui-design
 * §資料來源「搜尋平台成員」, §畫面狀態「搜尋結果表」; spec task-members 「搜尋平台
 * 成員的畫面」; clarification Q7). Nothing is sent until the keyword, trimmed,
 * has the minimum length and the typing has paused for 300 ms; a role change
 * asks again at once. The last request is cancelled when the keyword or role
 * changes (its signal goes with the generated client). The keyword and role
 * live in this hook only: never in the URL, and the results do not stay in
 * the cache for another screen to read. The role starts on 標記員, the
 * prototype's first option.
 */
import { useEffect, useState } from "react";

import { useGetTaskMemberSearch } from "@/api/generated/label-suite";
import type {
  GetTaskMemberSearchTaskRole,
  TaskMemberSearchItemData,
} from "@/api/generated/label-suite.schemas";

import { lostAccess } from "./use-member-list";

/** How long the typing pauses before a search is sent. */
export const SEARCH_PAUSE_MS = 300;

/** The two roles a member can be added or invited as, in the prototype's order. */
export const ADDABLE_ROLES: readonly GetTaskMemberSearchTaskRole[] = ["annotator", "reviewer"];

/** The longest keyword the API takes. */
export const SEARCH_MAX_LENGTH = 100;

/** What the result table shows. */
export type MemberSearchState =
  | { kind: "hint" }
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "accessLoss" }
  | { kind: "empty" }
  | { kind: "results"; items: readonly TaskMemberSearchItemData[] };

/** The search box, the role and the results. */
export interface MemberSearch {
  /** The keyword as typed. */
  keyword: string;
  /** Changes the keyword. */
  setKeyword: (keyword: string) => void;
  /** The role to add as. */
  role: GetTaskMemberSearchTaskRole;
  /** Changes the role; the search is sent again at once. */
  setRole: (role: GetTaskMemberSearchTaskRole) => void;
  /** What the result table shows. */
  state: MemberSearchState;
  /** Sends the search again, after a failure. */
  retry: () => void;
}

/** How many characters `text` has, counted in code points. */
function lengthOf(text: string): number {
  return Array.from(text).length;
}

/** The search of `taskId`; `minLength` is the overview's `searchMinLength`. */
export function useMemberSearch(taskId: string, minLength: number): MemberSearch {
  const [keyword, setKeyword] = useState("");
  const [role, setRole] = useState<GetTaskMemberSearchTaskRole>("annotator");
  const [settled, setSettled] = useState("");
  const trimmed = keyword.trim();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSettled(trimmed);
    }, SEARCH_PAUSE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [trimmed]);

  const long = lengthOf(trimmed) >= minLength;
  const ready = long && lengthOf(settled) >= minLength;
  const query = useGetTaskMemberSearch(
    encodeURIComponent(taskId),
    { keyword: settled, taskRole: role },
    { query: { enabled: ready, staleTime: 0, gcTime: 0 } },
  );

  let state: MemberSearchState;
  if (!long) state = { kind: "hint" };
  else if (settled !== trimmed || query.isPending || (query.isFetching && query.isError)) {
    state = { kind: "loading" };
  } else if (query.isError) {
    state = lostAccess(query.error) ? { kind: "accessLoss" } : { kind: "failed" };
  } else {
    const items = query.data.data.items;
    state = items.length === 0 ? { kind: "empty" } : { kind: "results", items };
  }

  return {
    keyword,
    setKeyword,
    role,
    setRole,
    state,
    retry: () => {
      void query.refetch();
    },
  };
}
