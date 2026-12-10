/**
 * The task list's caches live until their tab closes (ui-design §讀取設定與快取):
 * a list read no open task list tab still holds is dropped, and the catalog
 * and New Task's permission go with the last task list tab.
 */
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import {
  getGetTaskListAccessQueryKey,
  getGetTaskOutputTypeCatalogQueryKey,
  getListTasksQueryKey,
} from "@/api/generated/label-suite";

import { releaseTaskListCaches } from "./task-list-cache";

const LIST = "/task-management/task-list";

function seeded(): QueryClient {
  const client = new QueryClient();
  for (const language of ["zh-TW", "en"]) {
    client.setQueryData(
      [...getListTasksQueryKey({ status: "draft", limit: 20, offset: 0 }), { language }],
      { rows: "draft" },
    );
  }
  client.setQueryData(
    [...getListTasksQueryKey({ status: "completed", limit: 20, offset: 0 }), { language: "zh-TW" }],
    { rows: "completed" },
  );
  client.setQueryData([...getGetTaskOutputTypeCatalogQueryKey(), { language: "zh-TW" }], {});
  client.setQueryData([...getGetTaskListAccessQueryKey(), { owner: "u1" }], {});
  return client;
}

function listParams(client: QueryClient): unknown[] {
  return client
    .getQueryCache()
    .findAll({ queryKey: getListTasksQueryKey() })
    .map((query) => query.queryKey[1]);
}

describe("releaseTaskListCaches", () => {
  it("keeps a list read an open tab still holds, also behind a parameter the list ignores, and drops the rest", () => {
    const client = seeded();

    releaseTaskListCaches(client, [`${LIST}?status=draft&scope=all`, "/dashboard/dashboard"]);

    expect(listParams(client)).toEqual([
      { status: "draft", limit: 20, offset: 0 },
      { status: "draft", limit: 20, offset: 0 },
    ]);
    expect(
      client.getQueryData([...getGetTaskOutputTypeCatalogQueryKey(), { language: "zh-TW" }]),
    ).toBeDefined();
    expect(client.getQueryData([...getGetTaskListAccessQueryKey(), { owner: "u1" }])).toBeDefined();
  });

  it("drops every list read, the catalog and New Task's permission once no task list tab is open", () => {
    const client = seeded();

    releaseTaskListCaches(client, ["/dashboard/dashboard"]);

    expect(listParams(client)).toEqual([]);
    expect(
      client.getQueryCache().findAll({ queryKey: getGetTaskOutputTypeCatalogQueryKey() }),
    ).toEqual([]);
    expect(client.getQueryCache().findAll({ queryKey: getGetTaskListAccessQueryKey() })).toEqual(
      [],
    );
  });
});
