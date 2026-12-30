/**
 * The annotation module's one address rule (annotation-list-shell ui-design
 * §網址參數, §進工作區與回來; spec annotation-navigation): the list's URL, the
 * link into the workspace and the link back are all built here, so the way
 * back equals the way out.
 */
import { describe, expect, it } from "vitest";

import {
  ANNOTATION_WORKSPACE_PATH,
  ANNOTATOR_STATUSES,
  REVIEW_STATES,
  annotatorStatusFilter,
  exceptionHref,
  exceptionPoolHref,
  listHref,
  listHrefFromWorkspace,
  listHrefWithNotice,
  readExceptionAddress,
  readListAddress,
  readTaskAddress,
  readWorkspaceRole,
  replaceException,
  replaceSample,
  replaceUnit,
  reviewEntryHref,
  reviewStateFilter,
  tidyListSearch,
  tidyWorkspaceSearch,
  workspaceHref,
  writeListSearch,
  type ListAddress,
  type TaskAddress,
} from "./annotation-address";
import { ANNOTATION_LIST_PATH } from "./route-paths";

const TASK = "11111111-1111-4111-8111-111111111111";
const ITEM = "22222222-2222-4222-8222-222222222222";

/** The address a list at `query` holds. */
function read(query: string): ListAddress {
  return readListAddress(new URLSearchParams(query));
}

/** A complete task address with the given overrides. */
function address(overrides: Partial<TaskAddress> = {}): TaskAddress {
  const base = readTaskAddress(new URLSearchParams(`task_id=${TASK}`));
  if (base === null) throw new Error("the fixture names a task");
  return { ...base, ...overrides };
}

/** The query of an href. */
function queryOf(href: string): URLSearchParams {
  return new URL(href, "http://localhost").searchParams;
}

describe("readListAddress, one row of 網址參數 each", () => {
  it("task_id: names the task, or none", () => {
    expect(read(`task_id=${TASK}`).taskId).toBe(TASK);
    expect(read("").taskId).toBeNull();
    expect(read("task_id=").taskId).toBeNull();
  });

  it("role: annotator or reviewer, and the annotator for anything else", () => {
    expect(read(`task_id=${TASK}&role=reviewer`).role).toBe("reviewer");
    expect(read(`task_id=${TASK}&role=annotator`).role).toBe("annotator");
    expect(read(`task_id=${TASK}&role=owner`).role).toBe("annotator");
    expect(read(`task_id=${TASK}`).role).toBe("annotator");
  });

  it("run_type: dry_run or official_run, and the dry run for anything else", () => {
    expect(read(`task_id=${TASK}&run_type=official_run`).runType).toBe("official_run");
    expect(read(`task_id=${TASK}&run_type=final`).runType).toBe("dry_run");
    expect(read(`task_id=${TASK}`).runType).toBe("dry_run");
  });

  it("annotator_id and reviewer_id: kept as they are, not judged, none when empty", () => {
    const view = read(`task_id=${TASK}&annotator_id=someone-else&reviewer_id=`);
    expect(view.annotatorId).toBe("someone-else");
    expect(view.reviewerId).toBeNull();
  });

  it("entry: nav counts only without a task", () => {
    expect(read("entry=nav").entry).toBe(true);
    expect(read("entry=other").entry).toBe(false);
    expect(read(`task_id=${TASK}&entry=nav`).entry).toBe(false);
  });

  it("status: the annotator's three values are kept and others dropped", () => {
    for (const status of ["submitted", "saved", "pending"]) {
      expect(read(`task_id=${TASK}&status=${status}`).view.status).toBe(status);
    }
    expect(read(`task_id=${TASK}&status=disputed`).view.status).toBeNull();
  });

  it("q: trimmed, none when only blanks", () => {
    expect(read(`task_id=${TASK}&q=%20%20客服%20`).view.q).toBe("客服");
    expect(read(`task_id=${TASK}&q=%20%20`).view.q).toBe("");
  });

  it("q: longer than 200 characters after the blanks are taken off counts as none", () => {
    const at = (q: string) => read(`task_id=${TASK}&q=${encodeURIComponent(q)}`).view.q;
    expect(at("字".repeat(200))).toBe("字".repeat(200));
    expect(at(` ${"字".repeat(200)} `)).toBe("字".repeat(200));
    expect(at("字".repeat(201))).toBe("");
    // A character outside the first plane is one character, as the platform counts it.
    expect(at("😀".repeat(200))).toBe("😀".repeat(200));
    expect(at("😀".repeat(201))).toBe("");
  });

  it("limit and page: 20, 50 or 100 and 1-based, defaults for anything else", () => {
    expect(read(`task_id=${TASK}&limit=50&page=3`).view).toMatchObject({ limit: 50, page: 3 });
    expect(read(`task_id=${TASK}&limit=7&page=0`).view).toMatchObject({ limit: 20, page: 1 });
    expect(read(`task_id=${TASK}`).view).toMatchObject({ limit: 20, page: 1 });
  });

  it("notice: only no_actionable_review is known", () => {
    expect(read(`task_id=${TASK}&notice=no_actionable_review`).notice).toBe("no_actionable_review");
    expect(read(`task_id=${TASK}&notice=other`).notice).toBeNull();
  });
});

describe("tidyListSearch", () => {
  it("writes role and run_type in full once there is a task", () => {
    expect(tidyListSearch(new URLSearchParams(`task_id=${TASK}`)).toString()).toBe(
      `task_id=${TASK}&role=annotator&run_type=dry_run`,
    );
    expect(
      tidyListSearch(new URLSearchParams(`task_id=${TASK}&role=owner&run_type=final`)).toString(),
    ).toBe(`task_id=${TASK}&role=annotator&run_type=dry_run`);
  });

  it("takes entry off when there is a task and keeps nav when there is none", () => {
    expect(tidyListSearch(new URLSearchParams(`entry=nav&task_id=${TASK}`)).has("entry")).toBe(
      false,
    );
    expect(tidyListSearch(new URLSearchParams("entry=nav")).toString()).toBe("entry=nav");
    expect(tidyListSearch(new URLSearchParams("entry=x")).toString()).toBe("");
  });

  it("takes the notice off when the role is not the reviewer or there is no task", () => {
    const annotator = tidyListSearch(
      new URLSearchParams(`task_id=${TASK}&notice=no_actionable_review`),
    );
    expect(annotator.has("notice")).toBe(false);
    expect(
      tidyListSearch(new URLSearchParams("entry=nav&notice=no_actionable_review")).has("notice"),
    ).toBe(false);
  });

  it("takes the notice off when the view changes, and keeps it for a plain tidy", () => {
    const search = new URLSearchParams(
      `task_id=${TASK}&role=reviewer&run_type=dry_run&notice=no_actionable_review`,
    );
    expect(tidyListSearch(search).get("notice")).toBe("no_actionable_review");
    expect(writeListSearch(search, { page: 2 }).has("notice")).toBe(false);
    expect(writeListSearch(search, { limit: 50 }).has("notice")).toBe(false);
  });

  it("takes an unknown status from an annotator and an unknown notice from anyone", () => {
    const search = tidyListSearch(
      new URLSearchParams(`task_id=${TASK}&status=disputed&notice=other`),
    );
    expect(search.has("status")).toBe(false);
    expect(search.has("notice")).toBe(false);
  });

  it("leaves a review state and the notice in the reviewer's URL", () => {
    const search = tidyListSearch(
      new URLSearchParams(
        `task_id=${TASK}&role=reviewer&status=disputed&notice=no_actionable_review`,
      ),
    );
    expect(search.get("status")).toBe("disputed");
    expect(search.get("notice")).toBe("no_actionable_review");
  });

  it.each([
    ["reviewer", "submitted"],
    ["reviewer", "saved"],
    ["reviewer", "DISPUTED"],
    ["annotator", "disputed"],
    ["annotator", "finalized"],
  ])("takes a status off that is not the %s's: %s", (role, status) => {
    const search = tidyListSearch(
      new URLSearchParams(`task_id=${TASK}&role=${role}&status=${status}&limit=50`),
    );
    expect(search.toString()).toBe(`task_id=${TASK}&role=${role}&limit=50&run_type=dry_run`);
  });

  it("trims q, drops an empty q, and leaves out defaults and invalid page values", () => {
    const search = tidyListSearch(new URLSearchParams(`task_id=${TASK}&q=%20a%20&limit=20&page=1`));
    expect(search.get("q")).toBe("a");
    expect(search.has("limit")).toBe(false);
    expect(search.has("page")).toBe(false);
    expect(tidyListSearch(new URLSearchParams(`task_id=${TASK}&q=%20&page=x`)).toString()).toBe(
      `task_id=${TASK}&role=annotator&run_type=dry_run`,
    );
  });

  it("leaves a parameter it does not know where it is, and the tidy form is stable", () => {
    const once = tidyListSearch(new URLSearchParams(`extra=1&task_id=${TASK}&task_type=x`));
    expect(once.toString()).toBe(
      `extra=1&task_id=${TASK}&task_type=x&role=annotator&run_type=dry_run`,
    );
    expect(tidyListSearch(once).toString()).toBe(once.toString());
  });
});

describe("writeListSearch", () => {
  it("writes the status and the search with the page, and drops a q that is too long", () => {
    const search = new URLSearchParams(
      `task_id=${TASK}&role=annotator&run_type=dry_run&q=${"a".repeat(201)}&limit=50&page=3`,
    );
    const base = `task_id=${TASK}&role=annotator&run_type=dry_run`;
    expect(tidyListSearch(search).toString()).toBe(`${base}&limit=50&page=3`);
    expect(writeListSearch(search, { status: "saved", q: "x", page: 1 }).toString()).toBe(
      `${base}&limit=50&status=saved&q=x`,
    );
    const both = writeListSearch(search, { status: "saved", q: "x" });
    expect(writeListSearch(both, { status: null, q: "", page: 1 }).toString()).toBe(
      `${base}&limit=50`,
    );
  });
});

describe("the annotator's statuses", () => {
  it("lists the three in the order the filter shows them", () => {
    expect(ANNOTATOR_STATUSES).toEqual(["submitted", "saved", "pending"]);
  });
});

describe("annotatorStatusFilter", () => {
  it("sends the annotator's status and never the reviewer's", () => {
    expect(annotatorStatusFilter(read(`task_id=${TASK}&status=pending`))).toBe("pending");
    expect(
      annotatorStatusFilter(read(`task_id=${TASK}&status=pending&role=reviewer`)),
    ).toBeUndefined();
    expect(annotatorStatusFilter(read(`task_id=${TASK}`))).toBeUndefined();
  });
});

describe("the reviewer's states", () => {
  it("lists the three in the order the filter shows them, and sends only the reviewer's", () => {
    expect(REVIEW_STATES).toEqual(["pending", "disputed", "finalized"]);
    for (const state of REVIEW_STATES) {
      expect(reviewStateFilter(read(`task_id=${TASK}&role=reviewer&status=${state}`))).toBe(state);
    }
    expect(
      reviewStateFilter(read(`task_id=${TASK}&role=annotator&status=pending`)),
    ).toBeUndefined();
    expect(reviewStateFilter(read(`task_id=${TASK}&role=reviewer&status=saved`))).toBeUndefined();
    expect(reviewStateFilter(read(`task_id=${TASK}&role=reviewer`))).toBeUndefined();
  });
});

describe("listHref", () => {
  it("builds the list's URL in a fixed order and leaves defaults and empty values out", () => {
    expect(listHref(address())).toBe(
      `${ANNOTATION_LIST_PATH}?task_id=${TASK}&role=annotator&run_type=dry_run`,
    );
    const full = listHref(
      address({
        role: "reviewer",
        runType: "official_run",
        annotatorId: "a-1",
        reviewerId: "r-1",
        view: { status: "disputed", q: "客服", limit: 50, page: 2 },
      }),
    );
    expect([...queryOf(full).keys()]).toEqual([
      "task_id",
      "role",
      "run_type",
      "annotator_id",
      "reviewer_id",
      "status",
      "q",
      "limit",
      "page",
    ]);
  });

  it("is the tidy form of what it reads", () => {
    const href = listHref(address({ view: { status: "pending", q: "x", limit: 100, page: 4 } }));
    const query = queryOf(href);
    expect(tidyListSearch(query).toString()).toBe(query.toString());
    expect(readListAddress(query)).toMatchObject({
      taskId: TASK,
      view: { status: "pending", q: "x", limit: 100, page: 4 },
    });
  });
});

describe("workspaceHref", () => {
  it("檢視狀態帶進工作區: the four values, the task, role and stage, only the item differs", () => {
    const view = { status: "pending", q: "客服", limit: 50 as const, page: 2 };
    const first = queryOf(workspaceHref(address({ view }), ITEM));
    const second = queryOf(
      workspaceHref(address({ view }), "33333333-3333-4333-8333-333333333333"),
    );

    for (const query of [first, second]) {
      expect(query.get("status")).toBe("pending");
      expect(query.get("q")).toBe("客服");
      expect(query.get("limit")).toBe("50");
      expect(query.get("page")).toBe("2");
      expect(query.get("task_id")).toBe(TASK);
      expect(query.get("role")).toBe("annotator");
      expect(query.get("run_type")).toBe("dry_run");
    }
    expect(first.get("sample_id")).toBe(ITEM);
    expect(second.get("sample_id")).not.toBe(first.get("sample_id"));
  });

  it("goes to the workspace and leaves defaults out", () => {
    const href = workspaceHref(address(), ITEM);
    expect(href.startsWith(`${ANNOTATION_WORKSPACE_PATH}?`)).toBe(true);
    expect([...queryOf(href).keys()]).toEqual(["task_id", "sample_id", "role", "run_type"]);
  });

  it("carries the identities when they have a value, and the reviewer's status as it is", () => {
    const query = queryOf(
      workspaceHref(
        address({
          role: "reviewer",
          annotatorId: "a-1",
          reviewerId: "r-1",
          view: { status: "disputed", q: "", limit: 20, page: 1 },
        }),
        ITEM,
      ),
    );
    expect(query.get("annotator_id")).toBe("a-1");
    expect(query.get("reviewer_id")).toBe("r-1");
    expect(query.get("status")).toBe("disputed");
  });

  it("never carries notice, task_type, or any value but the platform item id", () => {
    const href = workspaceHref(address({ notice: "no_actionable_review" }), ITEM);
    const query = queryOf(href);
    expect(query.has("notice")).toBe(false);
    expect(query.has("task_type")).toBe(false);
    expect(query.getAll("sample_id")).toEqual([ITEM]);
    expect(href).not.toContain("sampleId");
  });
});

describe("listHrefFromWorkspace", () => {
  it("麵包屑第二層回帶上下文: the task, role and stage stay, the item goes", () => {
    const back = queryOf(
      listHrefFromWorkspace(
        queryOf(workspaceHref(address({ role: "reviewer", runType: "official_run" }), ITEM)),
      ),
    );
    expect(back.get("task_id")).toBe(TASK);
    expect(back.get("role")).toBe("reviewer");
    expect(back.get("run_type")).toBe("official_run");
    expect(back.has("sample_id")).toBe(false);
  });

  it("goes back to the list's path", () => {
    expect(
      listHrefFromWorkspace(queryOf(workspaceHref(address(), ITEM))).startsWith(
        `${ANNOTATION_LIST_PATH}?`,
      ),
    ).toBe(true);
  });

  it("三條返回路徑都還原: one rule, so the three routes give one result", () => {
    const view = { status: "saved", q: "客服", limit: 100 as const, page: 3 };
    const workspace = queryOf(workspaceHref(address({ view }), ITEM));
    const sidebar = listHrefFromWorkspace(workspace);
    const redirect = listHrefFromWorkspace(new URLSearchParams(workspace.toString()));
    const breadcrumb = listHrefFromWorkspace(workspace);

    expect(redirect).toBe(sidebar);
    expect(breadcrumb).toBe(sidebar);
    const back = queryOf(sidebar);
    expect([back.get("status"), back.get("q"), back.get("limit"), back.get("page")]).toEqual([
      "saved",
      "客服",
      "100",
      "3",
    ]);
  });

  it("返回路徑也轉發身分: both identities stay", () => {
    const back = queryOf(
      listHrefFromWorkspace(
        queryOf(workspaceHref(address({ annotatorId: "a-1", reviewerId: "r-1" }), ITEM)),
      ),
    );
    expect(back.get("annotator_id")).toBe("a-1");
    expect(back.get("reviewer_id")).toBe("r-1");
  });

  it("does not bring the item's `sample_id` or a notice back", () => {
    const back = queryOf(
      listHrefFromWorkspace(
        new URLSearchParams(
          `task_id=${TASK}&sample_id=${ITEM}&role=annotator&run_type=dry_run&notice=no_actionable_review`,
        ),
      ),
    );
    expect(back.has("sample_id")).toBe(false);
    expect(back.has("notice")).toBe(false);
  });
});

describe("tidyWorkspaceSearch", () => {
  it("writes the role and the stage in full and leaves everything else, in its place", () => {
    const tidy = (query: string) => tidyWorkspaceSearch(new URLSearchParams(query)).toString();

    expect(tidy(`tag=b&task_id=${TASK}&sample_id=${ITEM}&run_type=x&tag=a&status=odd`)).toBe(
      `tag=b&task_id=${TASK}&sample_id=${ITEM}&run_type=dry_run&tag=a&status=odd&role=annotator`,
    );
    const full = `task_id=${TASK}&sample_id=${ITEM}&role=reviewer&run_type=official_run&from=mail`;
    expect(tidy(full)).toBe(full);
  });
});

describe("replaceSample", () => {
  const NEXT = "33333333-3333-4333-8333-333333333333";

  /** The query after moving on to {@link NEXT}. */
  function moved(query: string): string {
    return replaceSample(new URLSearchParams(query), NEXT).toString();
  }

  it("[04-02-S28] 其餘參數不被丟掉: from and two tags of the same name keep their values and order", () => {
    expect(
      moved(
        `from=mail&task_id=${TASK}&tag=b&sample_id=${ITEM}&role=annotator&tag=a&run_type=dry_run`,
      ),
    ).toBe(
      `from=mail&task_id=${TASK}&tag=b&sample_id=${NEXT}&role=annotator&tag=a&run_type=dry_run`,
    );
  });

  it("翻筆不新增身分參數: an identity that is not there is not added, one that is there stays", () => {
    const bare = `task_id=${TASK}&sample_id=${ITEM}&role=annotator&run_type=dry_run`;

    expect(moved(bare)).not.toMatch(/annotator_id|reviewer_id/);
    expect(moved(`${bare}&annotator_id=u1`)).toBe(`${bare.replace(ITEM, NEXT)}&annotator_id=u1`);
  });

  it("changes the item alone: four view states and values this page does not know are untouched", () => {
    const query = `task_id=${TASK}&sample_id=${ITEM}&status=saved&q=a+b&limit=50&page=2&role=x`;

    expect(moved(query)).toBe(query.replace(ITEM, NEXT));
  });

  it("leaves one item when the address named two, adds it when it named none, and changes no input", () => {
    const search = new URLSearchParams(`task_id=${TASK}&sample_id=${ITEM}&sample_id=x&tag=a`);

    expect(replaceSample(search, NEXT).toString()).toBe(`task_id=${TASK}&sample_id=${NEXT}&tag=a`);
    expect(search.getAll("sample_id")).toEqual([ITEM, "x"]);
    expect(moved(`task_id=${TASK}`)).toBe(`task_id=${TASK}&sample_id=${NEXT}`);
  });
});

describe("listHrefFromWorkspace after moving through the items", () => {
  const NEXT = "33333333-3333-4333-8333-333333333333";

  /** The way back after moving on from `query`. */
  function back(query: string): URLSearchParams {
    return queryOf(listHrefFromWorkspace(replaceSample(new URLSearchParams(query), NEXT)));
  }

  it("[04-02-S20] 返回網址帶回身分: the annotator identity he came with", () => {
    expect(back(`task_id=${TASK}&sample_id=${ITEM}&annotator_id=u1`).get("annotator_id")).toBe(
      "u1",
    );
  });

  it("[04-02-S21] 沒帶身分就不補: no identity in, none out", () => {
    const search = back(`task_id=${TASK}&sample_id=${ITEM}`);

    expect(search.has("annotator_id")).toBe(false);
    expect(search.has("reviewer_id")).toBe(false);
  });

  it("[04-02-S22] 身分與檢視狀態併存: both identities and the four view states", () => {
    expect(
      Object.fromEntries(
        back(
          `task_id=${TASK}&sample_id=${ITEM}&annotator_id=u1&reviewer_id=u2&status=saved&q=abc&limit=50&page=2`,
        ),
      ),
    ).toEqual({
      task_id: TASK,
      role: "annotator",
      run_type: "dry_run",
      annotator_id: "u1",
      reviewer_id: "u2",
      status: "saved",
      q: "abc",
      limit: "50",
      page: "2",
    });
  });

  it("[04-02-S24] 翻筆不新增身分參數: several moves later there is still none", () => {
    let search = new URLSearchParams(`task_id=${TASK}&sample_id=${ITEM}`);
    for (const id of ["a", "b", "c"]) search = replaceSample(search, id);

    expect(search.toString()).toBe(`task_id=${TASK}&sample_id=c`);
    expect(listHrefFromWorkspace(search)).not.toContain("annotator_id");
  });

  it("takes neither the item nor a notice back", () => {
    const search = back(
      `task_id=${TASK}&sample_id=${ITEM}&role=reviewer&notice=no_actionable_review`,
    );

    expect(search.has("sample_id")).toBe(false);
    expect(search.has("notice")).toBe(false);
  });
});

describe("the list and the workspace round-trip", () => {
  const roles = ["annotator", "reviewer"] as const;
  const runTypes = ["dry_run", "official_run"] as const;
  const views = [
    { status: null, q: "", limit: 20 as const, page: 1 },
    { status: "pending", q: "", limit: 20 as const, page: 1 },
    { status: null, q: "客服 & 退款", limit: 50 as const, page: 1 },
    { status: "saved", q: "客服", limit: 100 as const, page: 7 },
    { status: null, q: "", limit: 50 as const, page: 2 },
  ];
  const identities = [
    { annotatorId: null, reviewerId: null },
    { annotatorId: "a-1", reviewerId: null },
    { annotatorId: "a-1", reviewerId: "r-1" },
  ];

  const combinations = roles.flatMap((role) =>
    runTypes.flatMap((runType) =>
      views.flatMap((view) =>
        identities.map((identity) => ({
          role,
          runType,
          // 「已儲存」 is an annotator's state only.
          view:
            role === "reviewer" && view.status === "saved" ? { ...view, status: "disputed" } : view,
          ...identity,
        })),
      ),
    ),
  );

  it.each(combinations.map((combination) => [JSON.stringify(combination), combination] as const))(
    "gives back the same URL after going to the workspace and returning: %s",
    (_name, combination) => {
      const here = address(combination);
      const out = workspaceHref(here, ITEM);
      expect(listHrefFromWorkspace(queryOf(out))).toBe(listHref(here));
    },
  );

  it.each(combinations.map((combination) => [JSON.stringify(combination), combination] as const))(
    "builds no notice into the list or the workspace: %s",
    (_name, combination) => {
      const here = address({ ...combination, notice: "no_actionable_review" });
      expect(queryOf(listHref(here)).has("notice")).toBe(false);
      expect(queryOf(workspaceHref(here, ITEM)).has("notice")).toBe(false);
    },
  );

  it("builds no notice when the task, role, stage, page or page size changes", () => {
    const base = address({ notice: "no_actionable_review" });
    const changes: TaskAddress[] = [
      { ...base, taskId: "33333333-3333-4333-8333-333333333333" },
      { ...base, role: "reviewer" },
      { ...base, runType: "official_run" },
      { ...base, view: { ...base.view, page: 3 } },
      { ...base, view: { ...base.view, limit: 100, page: 1 } },
    ];
    for (const change of changes) {
      expect(queryOf(listHref(change)).has("notice")).toBe(false);
    }
  });
});

describe("說明記在網址上而且只給審核員", () => {
  const FIRST = "own_annotation_first";
  const at = (role: string) =>
    new URLSearchParams(
      `task_id=${TASK}&sample_id=${ITEM}&role=${role}&run_type=dry_run&annotator_id=a-1&page=2`,
    );

  it("goes back to the list with why, and everything else as it was", () => {
    const back = queryOf(listHrefWithNotice(at("reviewer"), FIRST));

    expect(back.get("notice")).toBe(FIRST);
    expect(back.get("page")).toBe("2");
    expect(back.has("sample_id")).toBe(false);
    expect(readListAddress(back).notice).toBe(FIRST);
    expect(tidyListSearch(back).get("notice")).toBe(FIRST);
  });

  it("an annotator's address and one without a task never have it", () => {
    expect(queryOf(listHrefWithNotice(at("annotator"), FIRST)).has("notice")).toBe(false);
    expect(queryOf(listHrefWithNotice(new URLSearchParams(), FIRST)).has("notice")).toBe(false);
    const annotator = new URLSearchParams(`task_id=${TASK}&role=annotator&notice=${FIRST}`);
    expect(tidyListSearch(annotator).has("notice")).toBe(false);
  });

  it("goes with every change of the view", () => {
    const back = queryOf(listHrefWithNotice(at("reviewer"), FIRST));

    expect(writeListSearch(back, { page: 1 }).has("notice")).toBe(false);
  });
});

describe("換審核單位時兩個值一起換", () => {
  it("changes the item and the annotator, and nothing else", () => {
    const search = new URLSearchParams(
      `task_id=${TASK}&sample_id=${ITEM}&role=reviewer&annotator_id=a-1&reviewer_id=r-1&page=2&from=mail`,
    );
    const next = replaceUnit(search, "item-2", "a-2");

    expect(next.toString()).toBe(
      `task_id=${TASK}&sample_id=item-2&role=reviewer&annotator_id=a-2&reviewer_id=r-1&page=2&from=mail`,
    );
    expect(search.get("annotator_id")).toBe("a-1");
  });
});

describe("快速審核的去處", () => {
  const NEXT = { datasetItemId: ITEM, annotatorId: "a-7" };
  const listed = (query = "") =>
    address({ role: "reviewer", runType: "official_run", ...viewOf(query) });
  const viewOf = (query: string): Partial<TaskAddress> => ({ view: read(query).view });

  it("快速審核帶出五項, with the four view states and no notice", () => {
    const from = {
      ...listed("role=reviewer&status=finalized&q=湯頭&limit=50&page=3"),
      annotatorId: "a-1",
      reviewerId: "somebody else",
      notice: "no_actionable_review",
    } as const;

    const href = reviewEntryHref(from, {
      reviewerId: "r-1",
      actionable: { hasBlocked: true, next: NEXT },
    });

    expect(href.split("?")[0]).toBe(ANNOTATION_WORKSPACE_PATH);
    expect(Object.fromEntries(queryOf(href))).toEqual({
      task_id: TASK,
      sample_id: ITEM,
      role: "reviewer",
      run_type: "official_run",
      annotator_id: "a-7",
      reviewer_id: "r-1",
      status: "finalized",
      q: "湯頭",
      limit: "50",
      page: "3",
    });
  });

  it.each([
    [false, "no_actionable_review"],
    [true, "own_annotation_first"],
  ])("沒有可處理就導回清單 (blocked: %s), without an item", (hasBlocked, notice) => {
    const from = { ...listed("role=reviewer&status=pending"), annotatorId: "a-1" };

    const href = reviewEntryHref(from, {
      reviewerId: "r-1",
      actionable: { hasBlocked, next: null },
    });

    expect(href.split("?")[0]).toBe(ANNOTATION_LIST_PATH);
    const query = queryOf(href);
    expect(query.get("notice")).toBe(notice);
    expect(query.has("sample_id")).toBe(false);
    expect(query.get("status")).toBe("pending");
    // The identities of the address stay as they were: nothing was opened.
    expect(query.get("annotator_id")).toBe("a-1");
    expect(query.has("reviewer_id")).toBe(false);
    // It is the list's tidy form already, so the page does not write it again.
    expect(tidyListSearch(query).toString()).toBe(query.toString());
  });
});

describe("例外處置的網址", () => {
  const EXCEPTION = "33333333-3333-4333-8333-333333333333";
  const query = `task_id=${TASK}&role=project_leader&run_type=official_run&exception_id=${EXCEPTION}`;
  const of = (text: string) => new URLSearchParams(text);

  it("names the task, the stage and the exception, and reads what it wrote", () => {
    const named = { taskId: TASK, runType: "official_run", exceptionId: EXCEPTION } as const;

    expect(exceptionHref(named)).toBe(`${ANNOTATION_WORKSPACE_PATH}?${query}`);
    expect(readExceptionAddress(of(query))).toEqual(named);
    expect(exceptionHref({ ...named, exceptionId: null })).toBe(
      `${ANNOTATION_WORKSPACE_PATH}?${query.split("&exception_id")[0] ?? ""}`,
    );
  });

  it("without a task it names nothing; without an exception or a stage it names the first of the dry run", () => {
    expect(readExceptionAddress(of("role=project_leader"))).toBeNull();
    expect(readExceptionAddress(of(`task_id=${TASK}&run_type=odd&exception_id=`))).toEqual({
      ...{ taskId: TASK, runType: "dry_run", exceptionId: null },
    });
  });

  it("another exception takes its place and nothing else changes", () => {
    const before = of(`${query}&from=mail`);

    expect(replaceException(before, "next").toString()).toBe(
      `${query.replace(EXCEPTION, "next")}&from=mail`,
    );
    expect(before.get("exception_id")).toBe(EXCEPTION);
  });

  it("the workspace knows three roles, and tidies none of them away", () => {
    expect(readWorkspaceRole(of("role=project_leader"))).toBe("project_leader");
    expect(readWorkspaceRole(of("role=reviewer"))).toBe("reviewer");
    expect(readWorkspaceRole(of("role=owner"))).toBe("annotator");
    expect(tidyWorkspaceSearch(of(query)).toString()).toBe(query);
  });

  it("the list still knows two, so no list is ever a project leader's", () => {
    expect(read(query).role).toBe("annotator");
    expect(tidyListSearch(of(query)).get("role")).toBe("annotator");
  });

  it("goes back to where the task lists its exceptions", () => {
    expect(exceptionPoolHref(TASK)).toBe(
      `/task-management/task-detail?task_id=${TASK}&tab=annotation-progress#final-exception-pool`,
    );
  });
});
