/**
 * The annotation list's reads live until their tab closes (annotation-list-shell
 * ui-design §狀態管理; spec 「關頁籤釋放快取」): what is released and what is held.
 */
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import {
  getGetAnnotationTaskQueryKey,
  getGetReviewItemQueryKey,
  getListAnnotationItemsQueryKey,
  getListAnnotationTasksQueryKey,
  getListReviewUnitsQueryKey,
  getGetReviewSummaryQueryKey,
  getListUnsubmittedItemsQueryKey,
} from "@/api/generated/label-suite";

import { dropAnnotationListReads, releaseAnnotationListCaches } from "./annotation-list-cache";

const A = "5c1a9c34-2f7d-4e0b-8a6d-1b3f5d7e9a01";
const B = "9e8d7c6b-5a49-4382-9170-6f5e4d3c2b1a";
const LIST = "/annotation/annotation-list";

/** A cache holding both reads of task A as an annotator, of B as a reviewer, and the picker. */
function seeded(): QueryClient {
  const client = new QueryClient();
  const dry = { runType: "dry_run" } as const;
  client.setQueryData(
    [...getGetAnnotationTaskQueryKey(A, "annotator", dry), { language: "zh-TW" }],
    1,
  );
  client.setQueryData(
    getListAnnotationItemsQueryKey(A, "annotator", { ...dry, limit: 20, offset: 0 }),
    1,
  );
  client.setQueryData(
    getListAnnotationItemsQueryKey(A, "annotator", { ...dry, limit: 20, offset: 20 }),
    1,
  );
  client.setQueryData(
    [...getGetAnnotationTaskQueryKey(B, "reviewer", dry), { language: "zh-TW" }],
    1,
  );
  client.setQueryData(getListAnnotationTasksQueryKey({ limit: 20, offset: 0 }), 1);
  return client;
}

/** The urls (first key part) still cached, with their parameters. */
function held(client: QueryClient): string[] {
  return client
    .getQueryCache()
    .getAll()
    .map((query) => query.queryKey[0])
    .filter((key): key is string => typeof key === "string")
    .map((key) => key.replace("/api/v1", ""));
}

describe("a reviewer's list", () => {
  /** A list of A, one of its items, and the same of B. */
  function reviewed(): QueryClient {
    const client = new QueryClient();
    const dry = { runType: "dry_run" } as const;
    for (const task of [A, B]) {
      client.setQueryData(getListReviewUnitsQueryKey(task, "reviewer", { ...dry, limit: 20 }), 1);
      client.setQueryData(
        [...getGetReviewItemQueryKey(task, "reviewer", "item-1", dry), { language: "zh-TW" }],
        1,
      );
      client.setQueryData(getGetReviewSummaryQueryKey(task, "reviewer", dry), 1);
      client.setQueryData(
        getListUnsubmittedItemsQueryKey(task, "reviewer", { ...dry, limit: 20 }),
        1,
      );
    }
    // The workspace has its own rules for its own reads.
    client.setQueryData([`/api/v1/tasks/${B}/acting-roles/reviewer/review-workspace-units`], 1);
    return client;
  }

  it("holds the rows and the answers read later for the tab that shows them, and no other", () => {
    const client = reviewed();

    releaseAnnotationListCaches(client, [`${LIST}?task_id=${A}&role=reviewer&run_type=dry_run`]);

    expect(held(client)).toEqual([
      `/tasks/${A}/acting-roles/reviewer/review-units`,
      `/tasks/${A}/acting-roles/reviewer/review-items/item-1`,
      `/tasks/${A}/acting-roles/reviewer/review-summary`,
      `/tasks/${A}/acting-roles/reviewer/unsubmitted-items`,
      `/tasks/${B}/acting-roles/reviewer/review-workspace-units`,
    ]);
  });

  it.each(["official_run", "dry_run"])(
    "lets go of them for another role or stage (%s)",
    (stage) => {
      const client = reviewed();
      const role = stage === "dry_run" ? "annotator" : "reviewer";

      releaseAnnotationListCaches(client, [`${LIST}?task_id=${A}&role=${role}&run_type=${stage}`]);

      expect(held(client)).toEqual([`/tasks/${B}/acting-roles/reviewer/review-workspace-units`]);
    },
  );

  it("forgets the rows of the task whose answer the reader has just submitted", () => {
    const client = reviewed();

    dropAnnotationListReads(client, A);

    expect(held(client).filter((url) => url.includes(A))).toEqual([]);
    expect(held(client).filter((url) => url.includes(B))).toHaveLength(5);
  });
});

describe("releaseAnnotationListCaches", () => {
  it("keeps every page of the task a tab holds and drops the other task's reads", () => {
    const client = seeded();

    releaseAnnotationListCaches(client, [`${LIST}?task_id=${A}&role=annotator&run_type=dry_run`]);

    expect(held(client).filter((url) => url.includes(B))).toEqual([]);
    expect(held(client).filter((url) => url.includes(A))).toHaveLength(3);
    // No tab is on the picker any more.
    expect(held(client)).not.toContain("/annotation-tasks");
  });

  it("holds the pickable tasks while a tab is on the picker, and nothing else", () => {
    const client = seeded();

    releaseAnnotationListCaches(client, [`${LIST}?entry=nav`]);

    expect(held(client)).toEqual(["/annotation-tasks"]);
  });

  it("does not hold a task for another role or stage of the same task", () => {
    const client = seeded();

    releaseAnnotationListCaches(client, [`${LIST}?task_id=${A}&role=reviewer&run_type=dry_run`]);

    expect(held(client).filter((url) => url.includes(A))).toEqual([]);
  });

  it("drops all of it once no annotation list tab is open, and leaves other pages' reads alone", () => {
    const client = seeded();
    client.setQueryData(["/api/v1/tasks", { limit: 20 }], 1);

    releaseAnnotationListCaches(client, ["/task-management/task-list"]);

    expect(held(client)).toEqual(["/tasks"]);
  });
});
