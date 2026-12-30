/**
 * Who sees which task in the annotation list, and what the page says when a
 * task cannot be seen (annotation-list-shell 9.3; spec 04-01 §頁首資訊, §路由上下
 * 文與回退, §空的與找不到, §測試集). The people are the task's real members; a role
 * removed meanwhile is written into the database with `setTaskMember`, since no
 * member-management step exists for it here. Waits are web-first assertions or
 * expect.poll; there is no fixed sleep.
 */
import type { Page, Response } from "@playwright/test";

import { expect, test } from "../shared/fixtures/index.ts";
import { signIn } from "../shared/fixtures/roles.ts";
import {
  DATASET_MARKS,
  DESKTOP,
  EMPTY_PICKER_TITLE,
  ENTRY_QUERY,
  LIST_PATH,
  NOT_FOUND_TITLE,
  NOT_SELECTED_TITLE,
  heading,
  infoCard,
  isTestRecord,
  listAddress,
  listRows,
  listTable,
  openAnnotationList,
  picker,
  publishedTask,
  readItems,
  searchBox,
  signedInPerson,
  trail,
} from "../shared/annotation-list-page.ts";
import { doWork } from "../shared/annotation-work.ts";
import { member, mainNav } from "../shared/task-list-page.ts";
import { createTask, setTaskMember } from "../shared/tasks.ts";

import { urlIs } from "../shared/workspace-tabs.ts";

/** A mark in the other annotator's answer. */
const OTHER_MARK = "OTHERMARK-7f3a";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("標記清單權限負責人"));
});

test("[04-01-S05] 按鈕文字跟著角色: a reviewer's quick entry reads 快速審核", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  const person = await signedInPerson(browser, team.reviewer);

  await openAnnotationList(person.page, listAddress({ taskId: task.id, role: "reviewer" }));

  await expect(infoCard(person.page).getByRole("button", { name: "快速審核" })).toBeEnabled();
  await expect(infoCard(person.page).getByRole("link", { name: "快速繼續" })).toHaveCount(0);
});

test("[04-01-S13] 沒有可挑的任務時顯示空狀態: the roles are gone by the time the picker loads, and the page says so without leaving", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  setTaskMember(task.id, team.annotators[0]!, { role: "annotator", status: "removed" });

  await person.page.goto(`${LIST_PATH}${ENTRY_QUERY}`);

  await expect(person.page.getByText(EMPTY_PICKER_TITLE)).toBeVisible();
  await expect(person.page.getByRole("link", { name: "回儀表板" })).toBeVisible();
  await expect(person.page.getByText("未指定任務，請回到儀表板重新選擇任務。")).toHaveCount(0);
  await expect(person.page).toHaveURL(urlIs(`${LIST_PATH}${ENTRY_QUERY}`));
});

test("[04-01-S14] 任務查不到顯示代碼: the task code is in the words, with one way back", async ({
  browser,
  page,
}) => {
  const { team } = await publishedTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  const missing = "00000000-0000-4000-8000-000000000000";

  await openAnnotationList(person.page, listAddress({ taskId: missing }));

  await expect(person.page.getByRole("heading", { name: NOT_FOUND_TITLE })).toBeVisible();
  await expect(person.page.getByText(missing)).toBeVisible();
  await expect(person.page.getByRole("link", { name: "回儀表板" })).toBeVisible();
  await expect(person.page.getByRole("button", { name: "重試" })).toHaveCount(0);
});

test("[04-01-S16] 麵包屑第一層依角色: a reviewer reads 審核作業", async ({ browser, page }) => {
  const { team, task } = await publishedTask(page);
  const person = await signedInPerson(browser, team.reviewer);

  await openAnnotationList(person.page, listAddress({ taskId: task.id, role: "reviewer" }));

  await expect(trail(person.page).getByRole("link", { name: "審核作業" })).toBeVisible();
});

test("[04-01-S49] 頁首導引跟著角色: a reviewer reads the sentence about reviewing", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  const person = await signedInPerson(browser, team.reviewer);

  await openAnnotationList(person.page, listAddress({ taskId: task.id, role: "reviewer" }));

  await expect(person.page.getByText("請先選擇要審查的資料筆次，再進入審核作業頁。")).toBeVisible();
});

test("[04-01-S17] 麵包屑第一層連儀表板: the first level goes to the dashboard, not to a list without a task", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  const person = await signedInPerson(browser, team.annotators[0]!);
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));

  await trail(person.page).getByRole("link", { name: "標記作業" }).click();

  await expect(person.page).toHaveURL(urlIs("/dashboard/dashboard"));
});

test("[04-01-S59] 身分缺值當成登入者本人: another annotator's identity in the address still shows the signed-in person's own rows", async ({
  browser,
  page,
}) => {
  // Three annotators and two slots an item: nobody holds every item, so two shares differ.
  const { team, task } = await publishedTask(page, 10, {}, { annotators: 3 });
  const [mine, other] = [team.annotators[0]!, team.annotators[1]!];
  const person = await signedInPerson(browser, mine);
  const second = await signedInPerson(browser, other);
  const own = await readItems(person.page, { taskId: task.id });
  const theirs = await readItems(second.page, { taskId: task.id });
  const shown = own.items.map((item) => item.sampleId);
  expect(theirs.items.map((item) => item.sampleId)).not.toEqual(shown);

  await openAnnotationList(
    person.page,
    listAddress({ taskId: task.id, more: `&annotator_id=${other.id}` }),
  );

  await expect(listTable(person.page).locator("tbody tr td:first-child")).toHaveText(shown);
});

test("[04-01-S209] 從沒發布過的草稿顯示找不到: the same screen as a task that does not exist", async ({
  browser,
}) => {
  const account = member("草稿標記員");
  const draft = createTask({
    creator: member("草稿建立者"),
    name: "從沒發布過的草稿",
    members: [{ account, role: "annotator" }],
  });
  const person = await signedInPerson(browser, account);

  await openAnnotationList(person.page, listAddress({ taskId: draft.id }));

  await expect(person.page.getByRole("heading", { name: NOT_FOUND_TITLE })).toBeVisible();
  await expect(person.page.getByText(draft.name)).toHaveCount(0);
});

test("[04-01-S210] 挑任務時不列從沒發布過的草稿: only the published task is listed", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  const account = team.annotators[0]!;
  const draft = createTask({
    creator: member("草稿建立者二"),
    name: "不會被列出的草稿",
    members: [{ account, role: "annotator" }],
  });
  const person = await signedInPerson(browser, account);

  await person.page.goto(`${LIST_PATH}${ENTRY_QUERY}`);

  await expect(picker(person.page).getByRole("heading", { name: task.name })).toBeVisible();
  await expect(person.page.getByText(draft.name)).toHaveCount(0);
});

test("[04-01-S215] 沒有那個角色就顯示找不到: a reviewer without a role in the address, and an annotator who asks for the reviewer's view, both see not found", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  const reviewer = await signedInPerson(browser, team.reviewer);
  const annotator = await signedInPerson(browser, team.annotators[0]!);

  await reviewer.page.goto(`${LIST_PATH}?task_id=${task.id}`);
  await expect(reviewer.page.getByRole("heading", { name: NOT_FOUND_TITLE })).toBeVisible();
  await annotator.page.goto(listAddress({ taskId: task.id, role: "reviewer" }));
  await expect(annotator.page.getByRole("heading", { name: NOT_FOUND_TITLE })).toBeVisible();
  await expect(reviewer.page.getByText(task.name)).toHaveCount(0);
});

test("找不到不自己換回去: after the role is lost the page says not found, stays so when it is given back, and shows the list again only after leaving and coming back", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page);
  const account = team.annotators[0]!;
  const person = await signedInPerson(browser, account);
  await openAnnotationList(person.page, listAddress({ taskId: task.id }));
  await expect(infoCard(person.page)).toBeVisible();

  setTaskMember(task.id, account, { role: "annotator", status: "removed" });
  await mainNav(person.page).getByRole("link", { name: "儀表板" }).click();
  await person.page.getByRole("tab", { name: "標記清單" }).click();
  await expect(person.page.getByRole("heading", { name: NOT_FOUND_TITLE })).toBeVisible();

  setTaskMember(task.id, account, { role: "annotator", status: "active" });
  await person.page.bringToFront();
  await expect(person.page.getByRole("heading", { name: NOT_FOUND_TITLE })).toBeVisible();
  await mainNav(person.page).getByRole("link", { name: "儀表板" }).click();
  await person.page.getByRole("tab", { name: "標記清單" }).click();
  await expect(infoCard(person.page).getByRole("heading", { name: task.name })).toBeVisible();
});

test("別人的姓名與受保護、答案欄位不在回應、畫面、網址與瀏覽器儲存: a dataset with marks in a public, a protected and an answer column, and another annotator's own work", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, 10, {}, {}, [], true);
  const [mine, other] = [team.annotators[0]!, team.annotators[1]!];
  // The other annotator's work: some submitted, some saved, each with a mark in the answer.
  const others = await signedInPerson(browser, other);
  await doWork(others.page, { taskId: task.id }, 4, { mark: OTHER_MARK });
  await doWork(others.page, { taskId: task.id }, 1, { mark: OTHER_MARK, status: "draft" });
  const { submittedAt } = (await readItems(others.page, { taskId: task.id })).items[0]!;
  const person = await signedInPerson(browser, mine);
  const bodies: string[] = [];
  person.page.on("response", async (response) => {
    if (new URL(response.url()).pathname.includes("/annotation-")) {
      bodies.push(`${response.url()}\n${await response.text()}`);
    }
  });

  await openAnnotationList(person.page, listAddress({ taskId: task.id }));
  await expect(listTable(person.page).locator("tbody tr")).toHaveCount(10);

  // Mine are all still pending: the other person's state is not mine.
  await expect(listTable(person.page).getByText("待處理", { exact: true })).toHaveCount(10);
  await expect(listTable(person.page).getByText("已送出")).toHaveCount(0);
  const forbidden = [
    DATASET_MARKS.protected,
    DATASET_MARKS.answer,
    DATASET_MARKS.split,
    DATASET_MARKS.testItem,
    OTHER_MARK,
    submittedAt!,
    other.name,
    other.id,
    team.reviewer.name,
  ];
  const shown = await person.page.locator("body").innerText();
  const stored = await person.page.evaluate(() =>
    JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }]),
  );
  expect(bodies.length).toBeGreaterThanOrEqual(2);
  for (const mark of forbidden) {
    for (const [where, text] of [
      ["the screen", shown],
      ["the address", person.page.url()],
      ["the browser storage", stored],
      ["a response", bodies.join("\n")],
    ] as const) {
      expect(text, `${mark} in ${where}`).not.toContain(mark);
    }
  }
  // Of the public columns the input alone is there, once in each row, as its summary.
  expect(shown.split(DATASET_MARKS.public)).toHaveLength(10 + 1);
  await expect(person.page.getByTestId("summary-text")).toHaveText(
    Array(10).fill(new RegExp(`^${DATASET_MARKS.public}`)),
  );
  for (const text of [person.page.url(), stored]) expect(text).not.toContain(DATASET_MARKS.public);
  await expect(heading(person.page)).toBeVisible();
  await expect(person.page.getByText(NOT_SELECTED_TITLE)).toHaveCount(0);
});

/** The words of a split, in the platform's languages. */
const SPLIT_WORDS = /\b(?:train|validation|test)\b|訓練|驗證|測試/i;
/** A name that would tell the part an item is in. */
const SPLIT_NAME = /split|fold|partition|subset|(?:^|_|is)test/i;

/** Every way a JSON value tells a split: a key with such a name, or a value that is one of its words. */
function splitHints(value: unknown, path = ""): string[] {
  if (typeof value === "string") return SPLIT_WORDS.test(value) ? [`${path}=${value}`] : [];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, each]) => [
    ...(SPLIT_NAME.test(key) ? [`${path}.${key}`] : []),
    ...splitHints(each, `${path}.${key}`),
  ]);
}

/** Every key in a value with its place, once and in order; `[]` stands for any place of a list. */
function keysOf(value: unknown, path = ""): string[] {
  if (typeof value !== "object" || value === null) return [];
  const own = Array.isArray(value)
    ? value.flatMap((each) => keysOf(each, `${path}[]`))
    : Object.entries(value).flatMap(([key, each]) => [
        `${path}.${key}`,
        ...keysOf(each, `${path}.${key}`),
      ]);
  return [...new Set(own)].sort();
}

/** The keys of an answer whose `data` has `keys`. */
function answerKeys(...keys: string[]): string[] {
  const envelope = [".code", ".data", ".message", ".success", ".timestamp", ".traceId"];
  return [...envelope, ...keys.map((key) => `.data.${key}`)].sort();
}

const PAGE_KEYS = ["hasMore", "items", "limit", "nextOffset", "offset", "total", "totalPages"];
const ROW_KEYS = [
  "datasetItemId",
  "lastAction",
  "lastActivityAt",
  "sampleId",
  "status",
  "submittedAt",
  "summary",
];
const CARD_KEYS = [
  "actingRole",
  "cycleNo",
  "itemCount",
  "outputTypes",
  "outputTypes[].group",
  "outputTypes[].key",
  "outputTypes[].name",
  "resumeDatasetItemId",
  "roundNo",
  "runType",
  "taskId",
  "taskName",
  "workStats",
  "workStats.allSubmitted",
  "workStats.averageMinutesPerItem",
  "workStats.completionRate",
  "workStats.submittedToday",
];

/**
 * All that the page may get, by the end of the address: a key that is not here is a leak or a
 * change of the contract, and somebody has to look at it.
 */
const ANSWER_KEYS: Readonly<Record<string, readonly string[]>> = {
  "annotation-items": answerKeys(...PAGE_KEYS, ...ROW_KEYS.map((key) => `items[].${key}`)),
  "annotation-task": answerKeys(...CARD_KEYS),
  "current-session": answerKeys(
    "user",
    ...["avatarUrl", "email", "id", "name", "role"].map((key) => `user.${key}`),
  ),
  "task-role-summary": answerKeys("heldRoles"),
};

/** The names of every header an answer may have. */
const HEADER_NAMES: readonly string[] = [
  "access-control-allow-credentials",
  "access-control-allow-origin",
  "access-control-expose-headers",
  "cache-control",
  "content-language",
  "content-length",
  "content-type",
  "date",
  "server",
  "vary",
  "x-correlation-id",
];

/** One answer of the platform, whole. */
interface Answer {
  /** Its address. */
  url: string;
  /** Its headers. */
  headers: Record<string, string>;
  /** Its body. */
  body: string;
}

/** Keeps every answer `page` gets from the platform; the returned function waits for them all. */
function keepAnswers(page: Page): () => Promise<Answer[]> {
  const answers: Promise<Answer>[] = [];
  const read = async (response: Response): Promise<Answer> => ({
    url: response.url(),
    headers: await response.allHeaders(),
    body: await response.text(),
  });
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith("/api/v1/") && response.request().method() !== "OPTIONS") {
      answers.push(read(response));
    }
  });
  return () => Promise.all(answers);
}

/** How many items are hers; the dataset has a hundred, every second one in the test part. */
const OWN = 30;
/** The parameters that name where she is; with the task, the page's own words. */
const PLACE = { role: "annotator", run_type: "dry_run" };
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const TABS = ".session.labelsuite.workspaceTabs";
/** All that is kept in the browser: the shell's open tabs. The page itself keeps nothing. */
const STORED_KEYS: readonly string[] = [
  ".cookies",
  ".local",
  ".session",
  TABS,
  ...["activeId", "ownerId", "recentlyClosed", "tabs", "version"].map((key) => `${TABS}.${key}`),
  ...[
    "display",
    "display.iconNavKey",
    "display.identity",
    "display.kind",
    "display.reportsUnsaved",
    "display.title",
    "display.title.pageNameKey",
    "id",
    "lastActiveAt",
    "scrollY",
    "taskId",
    "taskName",
    "unsaved",
    "url",
  ].map((key) => `${TABS}.tabs[].${key}`),
].sort();

/** The whole addresses of some links. */
function hrefsOf(links: Element[]): string[] {
  return links.map((link) => (link as HTMLAnchorElement).href);
}

test("測試集看不出來: neither the split nor a mark of a test item is on the page, in an answer, a header, the address or the storage, and searching for them finds what a word that does not exist finds", async ({
  browser,
  page,
}) => {
  const { team, task } = await publishedTask(page, OWN, {}, {}, [], true);
  const mine = team.annotators[0]!;
  const person = await signedInPerson(browser, mine);
  // The dashboard she signed in to is left first: an answer still on its way would lose its body.
  await person.page.goto("about:blank");
  const answers = keepAnswers(person.page);
  const address = listAddress({ taskId: task.id, more: "&limit=50" });
  await openAnnotationList(person.page, address);
  await expect(listRows(person.page)).toHaveCount(OWN);
  const summaries = await person.page.getByTestId("summary-text").allInnerTexts();
  const inTest = summaries.map((text) => isTestRecord(Number(/^PUBMARK-(\d+)/.exec(text)?.[1])));
  // Hers are neither all items nor all in the test part, so a count tells which one it counts.
  const testItems = inTest.filter(Boolean).length;
  expect(testItems).toBeGreaterThan(0);
  expect(testItems).toBeLessThan(OWN);

  const region = person.page.getByRole("region", { name: "標記清單", exact: true });
  const drawn = (await region.evaluate((each) => each.outerHTML)).replace(
    / data-testid="[^"]*"/g,
    "",
  );
  expect(drawn).not.toMatch(SPLIT_WORDS);
  expect(drawn).not.toMatch(/split|is[-_]?test|data-test/i);

  /** What a search for `word` answers and shows, without what changes with every request. */
  const search = async (word: string) => {
    const asked = person.page.waitForResponse(
      (response) => new URL(response.url()).searchParams.get("search") === word,
    );
    await searchBox(person.page).fill(word);
    const response = await asked;
    await expect(person.page.locator("[data-slot=empty]")).toBeVisible();
    // What says that it is still being read is inside the region.
    await expect(region.locator('[aria-busy="true"]')).toHaveCount(0);
    const { timestamp, traceId, ...body } = (await response.json()) as Record<string, unknown>;
    expect([typeof timestamp, typeof traceId]).toEqual(["string", "string"]);
    const { date, "x-correlation-id": request, ...headers } = await response.allHeaders();
    expect([typeof date, typeof request]).toEqual(["string", "string"]);
    const table = await person.page.locator("[data-slot=card]").last().innerText();
    return { status: response.status(), body, headers, table };
  };
  const nothing = await search("這個詞不存在");
  const { split, testItem, protected: closed } = DATASET_MARKS;
  const words = [split, testItem, closed, "test", "測試", "train", "is_test", "test_set", "split"];
  for (const word of words) {
    expect(await search(word), word).toEqual(nothing);
    const here = Object.fromEntries(new URL(person.page.url()).searchParams);
    expect(here).toEqual({ ...PLACE, task_id: task.id, limit: "50", q: word });
  }
  await searchBox(person.page).fill("");
  await expect(listRows(person.page)).toHaveCount(OWN);
  await expect(person.page).toHaveURL(urlIs(address));
  for (const link of await region.locator("a").evaluateAll(hrefsOf)) {
    const { sample_id: item, ...rest } = Object.fromEntries(new URL(link).searchParams);
    expect(item).toMatch(UUID);
    expect(rest).toEqual({ ...PLACE, task_id: task.id, limit: "50" });
  }
  const got = await answers();
  expect(got.filter(({ url }) => url.includes("/annotation-items")).length).toBeGreaterThan(7);
  for (const { url, headers, body } of got) {
    const { pathname, searchParams } = new URL(url);
    const kind = pathname.split("/").at(-1) ?? "";
    const keys = keysOf(JSON.parse(body));
    const searched = kind === "annotation-items" && searchParams.has("search");
    expect(keys, pathname).toEqual(
      searched ? answerKeys(...PAGE_KEYS) : (ANSWER_KEYS[kind] ?? "an answer nobody listed"),
    );
    expect(HEADER_NAMES, `headers of ${pathname}`).toEqual(
      expect.arrayContaining(Object.keys(headers)),
    );
    // Her own name holds one of the words: 測試標記員.
    const own = JSON.parse(body.replaceAll(mine.name, "")) as unknown;
    expect(splitHints(own), pathname).toEqual([]);
    expect(splitHints(headers), `headers of ${pathname}`).toEqual([]);
  }
  const read = got
    .filter(({ url }) => url.includes("/annotation-items") && !url.includes("search="))
    .map(({ body }) => (JSON.parse(body) as { data: { items: Record<string, unknown>[] } }).data);
  for (const { items, ...counts } of read) {
    expect(counts).toEqual({
      total: OWN,
      limit: 50,
      offset: 0,
      totalPages: 1,
      hasMore: false,
      nextOffset: null,
    });
    // Nobody has worked on them, so nothing but the id, the place and the text differs.
    expect(items).toEqual(
      items.map((_, index) => ({
        datasetItemId: expect.stringMatching(UUID) as unknown,
        sampleId: String(index + 1),
        summary: expect.stringMatching(/^PUBMARK-(\d+) 第 \1 句範例文字$/) as unknown,
        status: "pending",
        submittedAt: null,
        lastAction: null,
        lastActivityAt: null,
      })),
    );
  }
  const card = got.find(({ url }) => url.includes("/annotation-task?"));
  expect(JSON.parse(card?.body ?? "{}")).toMatchObject({
    data: {
      itemCount: OWN,
      cycleNo: 1,
      roundNo: 1,
      workStats: {
        allSubmitted: false,
        averageMinutesPerItem: null,
        completionRate: 0,
        submittedToday: 0,
      },
    },
  });

  const stored = await person.page.evaluate(() => ({
    local: { ...window.localStorage },
    session: Object.fromEntries(
      Object.entries({ ...window.sessionStorage }).map(([key, value]) => [
        key,
        JSON.parse(String(value)) as unknown,
      ]),
    ),
    cookies: document.cookie.split("; ").map((each) => each.split("=")[0]),
  }));
  expect(keysOf(stored)).toEqual(STORED_KEYS);
  expect(stored.cookies).toEqual(["__Host-ls_csrf"]);
  expect(stored.session).toMatchObject({
    "labelsuite.workspaceTabs": {
      recentlyClosed: [],
      tabs: [{ url: "/dashboard/dashboard" }, { url: address, taskName: null }],
    },
  });
  expect(splitHints(stored)).toEqual([]);
  const places = {
    "the page": await person.page.content(),
    "the address": person.page.url(),
    "the browser storage": await person.page.evaluate(() =>
      JSON.stringify([{ ...window.localStorage }, { ...window.sessionStorage }, document.cookie]),
    ),
    "an answer": got.map(({ body }) => body).join("\n"),
    "a header": JSON.stringify(got.map(({ headers }) => headers)),
  };
  for (const mark of [split, testItem, closed]) {
    for (const [where, text] of Object.entries(places)) {
      expect(text, `${mark} in ${where}`).not.toContain(mark);
    }
  }
});
