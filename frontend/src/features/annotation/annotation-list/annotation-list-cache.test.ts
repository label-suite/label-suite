/**
 * The annotation list's reads live until their tab closes (annotation-list-shell
 * ui-design §狀態管理; spec 「關頁籤釋放快取」): what is released and what is held.
 */
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import {
  getGetAnnotationTaskQueryKey,
  getListAnnotationItemsQueryKey,
  getListAnnotationTasksQueryKey,
} from "@/api/generated/label-suite";

import { releaseAnnotationListCaches } from "./annotation-list-cache";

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
