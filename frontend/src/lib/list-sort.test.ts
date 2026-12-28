import { describe, expect, it } from "vitest";

import { readSort, sortValue, writeSort, type ListSort } from "./list-sort";

const COLUMNS = ["name", "updatedAt"];
const DEFAULT: ListSort = { column: "updatedAt", direction: "desc" };

describe("the sort in the address (list-controls §排序值在網址上只有一種寫法)", () => {
  it.each(["owner.asc", "status.desc", "name.up", "name", "", ".asc", "name.asc.asc", null])(
    "無效的排序用預設: %s",
    (raw) => {
      expect(readSort(raw, COLUMNS, DEFAULT)).toEqual(DEFAULT);
    },
  );

  it("預設不寫進網址, and another one is read back as it was", () => {
    const byName: ListSort = { column: "name", direction: "asc" };

    expect(writeSort({ ...DEFAULT }, DEFAULT)).toBeNull();
    expect(writeSort(byName, DEFAULT)).toBe("name.asc");
    expect(readSort("name.asc", COLUMNS, DEFAULT)).toEqual(byName);
    expect(writeSort({ column: "updatedAt", direction: "asc" }, DEFAULT)).toBe("updatedAt.asc");
  });

  it("欄位名稱裡有點: the last dot parts it", () => {
    expect(readSort("stats.done.desc", ["stats.done"], DEFAULT)).toEqual({
      column: "stats.done",
      direction: "desc",
    });
  });

  it("writes a sort in full where there is no default", () => {
    expect(sortValue(DEFAULT)).toBe("updatedAt.desc");
  });
});
