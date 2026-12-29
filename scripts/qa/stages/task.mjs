// task.mjs — the leader's three stages before anybody annotates: creating the task with its
// dataset, building the team, and starting the first trial round (#1489).
import {
  action,
  applyConfig,
  classification,
  classificationFile,
  completeClassification,
  fileRows,
  kindOf,
  nameField,
  openNew,
  roleOf,
  upload,
} from "../../../e2e/shared/task-new-page.ts";
import {
  FALLBACK_TITLE,
  NOT_FOUND_TITLE,
  detailHref,
  detailTab,
  header,
  nextStep,
  openDetail,
  tabNames,
  title,
} from "../../../e2e/shared/task-detail-page.ts";
import {
  cellsOf,
  memberRow,
  membersHref,
  openMembers,
  search,
  searchEntry,
  searchRow,
  searchRows,
} from "../../../e2e/shared/task-members.ts";
import {
  cardButton,
  editButton,
  openSettings,
  rowsOf,
  sectionCard,
  startEdit,
} from "../../../e2e/shared/task-settings.ts";
import {
  DATASET_FILE,
  GUIDELINE,
  ITEMS,
  LABEL_CONFIG,
  REVIEWER_GUIDELINE,
  REVIEW_BASIS,
  SAMPLES_PER_ROUND,
  TASK_NAME,
  datasetRecords,
} from "../demo-data.mjs";
import { PEOPLE, personOf } from "../people.mjs";
import {
  expect,
  expectRefused,
  must,
  noAnswersCheck,
  signInCheck,
  taskDetailRefusedCheck,
  toast,
} from "./common.mjs";

const ANNOTATORS = PEOPLE.filter(({ answers }) => answers !== undefined);
const REVIEWERS = [personOf("reviewer"), personOf("arbiter")];
const START_TRIAL = "新增試標回合 R1";

const taskOf = (state) => ({ id: state.taskId, name: TASK_NAME });
const publicationPath = (state) => `/api/v1/tasks/${state.taskId}/task-publications`;
const FIRST_TRIAL = { kind: "dry_run", cycleNo: null, latestRoundNo: null, revisionNotes: null };

const stepHeading = (page, name) => page.getByRole("heading", { level: 2, name, exact: true });

/** The task as its overview answers this person. */
async function readOverview(session, state) {
  const answer = await session.api("GET", `/api/v1/tasks/${state.taskId}/task-overview`);
  must(answer.status === 200, `讀不到任務概覽（${String(answer.status)}）。`);
  return answer.data;
}

const createChecks = [
  signInCheck(),
  {
    id: "step-one",
    title: "新增任務第一步：上傳 30 筆示範資料，選輸出類型與欄位用途",
    clause: "規格 03-02 03-02-S05、03-02-S19",
    how: [
      "打開「新增任務」，填任務名稱",
      `上傳示範資料檔 ${DATASET_FILE}`,
      "選「分類 › 單一標籤」、「生成 › 自由文字」與「單一項目」",
      "把 message 欄的用途設成輸入",
    ],
    expected: "檔案讀完，「下一步」可以按",
    needed: true,
    // The preview shows the leader the file he has just chosen himself.
    showsOwnFile: true,
    async run({ page }) {
      await openNew(page);
      await nameField(page).fill(TASK_NAME);
      await upload(page, {
        name: DATASET_FILE,
        mimeType: "application/json",
        buffer: Buffer.from(JSON.stringify(datasetRecords(), null, 2)),
      });
      await expect(fileRows(page)).toHaveCount(1);
      await page.getByRole("checkbox", { name: "分類" }).click();
      await page.getByRole("radio", { name: "單一標籤" }).click();
      await page.getByRole("checkbox", { name: "生成" }).click();
      await page.getByRole("checkbox", { name: "自由文字" }).click();
      await page.getByRole("radio", { name: "單一項目" }).click();
      await roleOf(page, "message").selectOption("input");
      await expect(action(page, "下一步")).toBeEnabled();
      return "檔案讀完，欄位用途設好，「下一步」可以按。";
    },
  },
  {
    id: "classify-columns",
    title: "欄位分類：標準答案、資料切分與說明欄都標成受保護",
    clause: "規格 03-02 §逐欄選分類",
    how: [
      "在「欄位分類」把 gold_label 選成「受保護：標準答案」",
      "gold_note 選成「受保護：個資或其他」、source_split 選成「受保護：資料切分」",
      "填個資審查，按「下一步」",
    ],
    expected: "進到「標記設定檔」",
    needed: true,
    async run({ page }) {
      await action(page, "下一步").click();
      await expect(stepHeading(page, "欄位分類")).toBeVisible();
      await classificationFile(page, DATASET_FILE).click();
      await kindOf(page, "gold_label").selectOption({ label: "受保護：標準答案" });
      await kindOf(page, "gold_note").selectOption({ label: "受保護：個資或其他" });
      await kindOf(page, "source_split").selectOption({ label: "受保護：資料切分" });
      await classification(page).getByRole("textbox", { name: "審查依據" }).fill(REVIEW_BASIS);
      await completeClassification(page);
      const review = classification(page).getByRole("radio", { checked: true });
      if ((await review.count()) === 0) {
        await classification(page).getByRole("radio").first().check();
      }
      await action(page, "下一步").click();
      await expect(stepHeading(page, "標記設定檔")).toBeVisible();
      return "三個欄位標成受保護，審查填好，進到「標記設定檔」。";
    },
  },
  {
    id: "label-settings",
    title: "上傳標記設定：四個標籤的單一標籤，加一段理由",
    clause: "規格 03-02 03-02-S78",
    how: ["上傳設定檔並按「儲存」", "按「下一步」"],
    expected: "設定套用，進到「啟動設定」",
    needed: true,
    async run({ page }) {
      await applyConfig(page, LABEL_CONFIG);
      await action(page, "下一步").click();
      await expect(stepHeading(page, "啟動設定")).toBeVisible();
      return "設定套用，進到「啟動設定」。";
    },
  },
  {
    id: "create-task",
    title: `每回合抽 ${String(SAMPLES_PER_ROUND)} 筆，填說明後建立任務`,
    clause: "規格 03-02 §建立任務",
    how: [
      `「每回合抽樣筆數」填 ${String(SAMPLES_PER_ROUND)}，按「下一步」`,
      "填給標記員與審核員的說明，按「建立任務」",
    ],
    expected: "進到任務詳情，總筆數是 30 筆，還是草稿",
    needed: true,
    async run(session, { state, saveState }) {
      const { page } = session;
      await page
        .getByRole("spinbutton", { name: "每回合抽樣筆數" })
        .fill(String(SAMPLES_PER_ROUND));
      await action(page, "下一步").click();
      await expect(stepHeading(page, "標記說明")).toBeVisible();
      const texts = page.getByRole("textbox", { name: "標記說明內容" });
      await texts.first().fill(GUIDELINE);
      await page
        .getByRole("region", { name: "提供給審核員" })
        .getByRole("textbox")
        .fill(REVIEWER_GUIDELINE);
      await action(page, "建立任務").click();
      await expect(page).toHaveURL(/\/task-management\/task-detail\?task_id=[0-9a-f-]{36}$/);
      state.taskId = new URL(page.url()).searchParams.get("task_id");
      saveState();
      await expect(title(page)).toHaveText(TASK_NAME);
      await expect(page.getByTestId("overview-split-summary")).toHaveText(
        `總筆數 ${String(ITEMS.length)} 筆`,
      );
      await expect(header(page).getByText("草稿", { exact: true })).toBeVisible();
      return `任務建立成功，概覽顯示總筆數 ${String(ITEMS.length)} 筆，階段是草稿。`;
    },
  },
  {
    id: "no-trial-without-people",
    title: "還沒有標記員與審核員時不能開始試標",
    clause: "規格 03-03 §概覽（下一步的條件）",
    how: [`看概覽的「${START_TRIAL}」能不能按`, "不經過頁面直接發布試標"],
    expected: "按鈕不可用；直接呼叫也失敗，任務仍是草稿",
    forbidden: true,
    async run(session, { state }) {
      const { page } = session;
      await expect(nextStep(page).getByRole("button", { name: START_TRIAL })).toBeDisabled();
      const refused = await expectRefused(
        session,
        "POST",
        publicationPath(state),
        FIRST_TRIAL,
        [400, 409],
      );
      const { status } = await readOverview(session, state);
      must(status === "draft", `任務變成了 ${String(status)}。`);
      return `按鈕不可用；${refused}；任務仍是草稿。`;
    },
  },
  noAnswersCheck("專案負責人"),
];

const outsiderChecks = [
  signInCheck(),
  {
    id: "task-not-found",
    title: "不是任務成員的系統管理員看不到這個任務",
    clause: "規格 03-03 03-03-S06",
    how: ["以管理員登入", "直接打開這個任務的任務詳情網址", "不經過頁面直接讀取任務設定"],
    expected: "顯示找不到任務，看不出這個任務存在；直接讀取也拿不到",
    forbidden: true,
    security: "任務詳情的授權",
    async run(session, { state }) {
      await session.page.goto(detailHref(state.taskId));
      await expect(
        session.page.getByRole("heading", { level: 2, name: NOT_FOUND_TITLE }),
      ).toBeVisible();
      await expect(title(session.page)).toHaveText(FALLBACK_TITLE);
      const refused = await expectRefused(
        session,
        "GET",
        `/api/v1/tasks/${state.taskId}/task-settings-detail`,
        undefined,
        [404],
      );
      return `看到「${NOT_FOUND_TITLE}」，沒有任務名稱；${refused}。`;
    },
  },
  noAnswersCheck("管理員"),
];

/** Adds `person` with `role` through 「搜尋平台成員」. */
async function addMember(page, person, role) {
  await search(page, person.name, role);
  await expect(searchRow(page, person.name)).toHaveCount(1);
  await searchEntry(page)
    .getByRole("button", { name: `以${role}加入${person.name}`, exact: true })
    .click();
  const row = memberRow(page, person.name, role);
  await expect(row).toHaveCount(1);
  await expect(cellsOf(row).nth(4)).toHaveText("啟用");
}

const memberChecks = [
  signInCheck(),
  {
    id: "add-annotators",
    title: "加入三位標記員",
    clause: "規格 03-03 03-03-S165",
    how: ["打開任務詳情的「成員管理」", "用姓名搜尋每一位，以標記員加入"],
    expected: "成員清單出現三位標記員，狀態是「啟用」",
    needed: true,
    async run({ page }, { state }) {
      await openMembers(page, taskOf(state));
      for (const person of ANNOTATORS) await addMember(page, person, "標記員");
      return "三位標記員都在清單上，狀態是「啟用」。";
    },
  },
  {
    id: "add-reviewers",
    title: "加入兩位審核員",
    clause: "規格 03-03 03-03-S165",
    how: ["在「成員管理」把任務角色選成審核員", "搜尋並加入兩位"],
    expected: "成員清單出現兩位審核員，狀態是「啟用」",
    needed: true,
    async run({ page }) {
      for (const person of REVIEWERS) await addMember(page, person, "審核員");
      return "兩位審核員都在清單上，狀態是「啟用」。";
    },
  },
  {
    id: "same-role-once",
    title: "同一個人不能以同一個角色加入兩次",
    clause: "規格 03-03 03-03-S164",
    how: ["把任務角色選成標記員", "再搜尋已經是標記員的人"],
    expected: "候選結果裡沒有他",
    forbidden: true,
    async run({ page }) {
      const [first] = ANNOTATORS;
      await search(page, first.name, "標記員");
      await expect(searchRow(page, first.name)).toHaveCount(0);
      await expect(searchRows(page)).toHaveCount(1);
      return "候選結果裡沒有已經加入的人。";
    },
  },
  {
    id: "three-annotators-each",
    title: "最少標記者數設成 3，每一筆由三位標記員各標一次",
    clause: "規格 03-03 §抽樣設定",
    how: ["打開「設定 › 抽樣設定」，按「編輯」", "「最少標記者數」填 3，按「儲存」"],
    expected: "儲存成功，檢視狀態顯示 3",
    needed: true,
    async run({ page }, { state }) {
      await openSettings(page, taskOf(state), "抽樣設定");
      await startEdit(page, "抽樣設定");
      await page.getByRole("textbox", { name: "最少標記者數" }).fill(String(ANNOTATORS.length));
      await cardButton(page, "儲存").click();
      await expect(toast(page).filter({ hasText: "抽樣設定已更新" })).toHaveCount(1);
      const rows = await rowsOf(sectionCard(page));
      const shown = rows.find(({ label }) => label === "最少標記者數")?.value ?? "";
      must(shown.includes(String(ANNOTATORS.length)), `檢視狀態顯示「${shown}」。`);
      return `儲存成功，「最少標記者數」顯示「${shown}」。`;
    },
  },
  {
    id: "review-roster",
    title: "勾選兩位審核員，其中一位當仲裁者",
    clause: "規格 03-03 03-03-S137",
    how: [
      "打開「設定 › 審核設定」，按「編輯」",
      "勾兩位審核員，把其中一位也勾成仲裁者",
      "按「儲存」",
    ],
    expected: "顯示「已勾選 2 人」與「仲裁者 1 人」",
    needed: true,
    async run({ page }, { state }) {
      await openSettings(page, taskOf(state), "審核設定");
      await startEdit(page, "審核設定");
      const list = (legend) => sectionCard(page).getByRole("group", { name: legend, exact: true });
      for (const { name } of REVIEWERS) {
        await list("審核員").getByRole("checkbox", { name }).check();
      }
      await list("仲裁者")
        .getByRole("checkbox", { name: personOf("arbiter").name })
        .check();
      await cardButton(page, "儲存").click();
      await expect(toast(page).filter({ hasText: "審核設定已更新" })).toHaveCount(1);
      const shown = await rowsOf(sectionCard(page));
      const text = shown.map(({ label, value }) => `${label}：${value}`).join("、");
      must(text === "審核員：已勾選 2 人、仲裁者：仲裁者 1 人", `檢視狀態是「${text}」。`);
      return `檢視狀態是「${text}」。`;
    },
  },
  noAnswersCheck("專案負責人"),
];

/** What a reviewer may see, and may not do, before there is anything to review. */
const reviewerLooksChecks = [
  signInCheck(),
  {
    id: "read-only-detail",
    title: "審核員看得到任務詳情，但沒有成員管理，設定也不能編輯",
    clause: "規格 03-03 03-03-S02、03-03-S03",
    how: ["以審核員登入，打開任務詳情", "用網址直接打開成員管理", "打開設定分頁"],
    expected: "分頁列沒有「成員管理」；用網址開會回到概覽；設定的「編輯」不可用",
    forbidden: true,
    security: "任務成員與設定的授權",
    async run(session, { state }) {
      const { page } = session;
      await openDetail(page, state.taskId, TASK_NAME);
      const names = await tabNames(page);
      must(!names.includes("成員管理"), `分頁列是「${names.join("、")}」。`);
      await page.goto(membersHref(state.taskId));
      await expect(detailTab(page, "概覽")).toHaveAttribute("aria-selected", "true");
      await openSettings(page, taskOf(state), "抽樣設定");
      const edit = editButton(page, "抽樣設定");
      const blocked =
        (await edit.count()) === 0 ||
        (await edit.isDisabled()) ||
        (await edit.getAttribute("aria-disabled")) === "true";
      must(blocked, "審核員按得到「編輯」。");
      const refused = await expectRefused(
        session,
        "GET",
        `/api/v1/tasks/${state.taskId}/task-member-overview`,
        undefined,
        [403],
      );
      return `分頁列沒有成員管理，用網址開回到概覽，設定不能編輯；${refused}。`;
    },
  },
  {
    id: "reviewer-cannot-publish",
    title: "審核員不能開始試標",
    clause: "規格 03-03 03-03-S04",
    how: ["以審核員登入，不經過頁面直接發布試標"],
    expected: "被拒絕，任務的階段沒有變",
    forbidden: true,
    security: "推進任務的授權",
    async run(session, { state }) {
      const before = await readOverview(session, state);
      const refused = await expectRefused(
        session,
        "POST",
        publicationPath(state),
        FIRST_TRIAL,
        [403],
      );
      const { status } = await readOverview(session, state);
      must(status === before.status, `任務變成了 ${String(status)}。`);
      return `${refused}，任務的階段沒有變。`;
    },
  },
  noAnswersCheck("審核員"),
];

const trialChecks = [
  signInCheck(),
  {
    id: "start-trial",
    title: "在概覽按「新增試標回合 R1」開始試標",
    clause: "規格 03-03 03-03-S189、03-03-S207",
    how: ["以專案負責人登入，打開任務詳情", `按「${START_TRIAL}」`],
    expected: "變成「試標階段 · 第 1 回合」；回合表有 R1，10 筆，標記者 3，進行中",
    needed: true,
    async run({ page }, { state }) {
      await openDetail(page, state.taskId, TASK_NAME);
      await nextStep(page).getByRole("button", { name: START_TRIAL }).click();
      await expect(toast(page).filter({ hasText: "已建立試標回合" })).toHaveCount(1);
      await expect(header(page).getByText("試標階段 · 第 1 回合", { exact: true })).toBeVisible();
      const row = page.getByTestId("trial-round-row");
      await expect(row).toHaveCount(1);
      const cells = await row.locator("td").allTextContents();
      const wanted = [
        "R1",
        String(SAMPLES_PER_ROUND),
        String(ANNOTATORS.length),
        "—",
        "—",
        "進行中",
      ];
      must(
        wanted.every((text, index) => cells[index] === text),
        `回合表是「${cells.join(" / ")}」，預期「${wanted.join(" / ")}」。`,
      );
      return `階段變成試標第 1 回合；回合表是「${wanted.join(" / ")}」。`;
    },
  },
  {
    id: "no-second-round-yet",
    title: "第一回合還沒完成，不能開第二回合",
    clause: "規格 03-03 §概覽（下一步的條件）",
    how: ["看「新增試標回合 R2」能不能按"],
    expected: "不可用",
    forbidden: true,
    async run({ page }) {
      await expect(nextStep(page).getByRole("button", { name: "新增試標回合 R2" })).toBeDisabled();
      return "「新增試標回合 R2」不可用。";
    },
  },
  {
    id: "settings-locked",
    title: "開始試標之後，抽樣設定不能再改",
    clause: "規格 03-03 §調整任務設定",
    how: ["打開「設定 › 抽樣設定」", "看「編輯」能不能按", "不經過頁面直接儲存"],
    expected: "「編輯」不可用；直接呼叫也被拒絕",
    forbidden: true,
    async run(session, { state }) {
      const { page } = session;
      await openSettings(page, taskOf(state), "抽樣設定");
      const edit = editButton(page, "抽樣設定");
      const blocked =
        (await edit.isDisabled()) || (await edit.getAttribute("aria-disabled")) === "true";
      must(blocked, "「編輯」按得下去。");
      const detail = await session.api("GET", `/api/v1/tasks/${state.taskId}/task-settings-detail`);
      const refused = await expectRefused(
        session,
        "PUT",
        `/api/v1/tasks/${state.taskId}/task-sampling`,
        {
          revision: detail.data.revision,
          samplingValue: 5,
          minAnnotators: 1,
          isolationEnabled: true,
          agreementThresholds: [],
        },
        [409],
      );
      return `「編輯」不可用；${refused}。`;
    },
  },
  noAnswersCheck("專案負責人"),
];

export const task = {
  key: "task",
  name: "建立任務與匯入資料",
  snapshot: "任務建好後",
  parts: [
    { role: "leader", after: ["accounts/leader"], once: true, checks: createChecks },
    { role: "admin", after: ["accounts/admin", "task/leader"], checks: outsiderChecks },
  ],
};

export const members = {
  key: "members",
  name: "加入成員",
  snapshot: "試標前",
  parts: [
    { role: "leader", after: ["task/leader"], once: true, checks: memberChecks },
    {
      role: "reviewer",
      after: ["accounts/reviewer", "members/leader"],
      checks: reviewerLooksChecks,
    },
    {
      role: "annotator-a",
      after: ["accounts/annotator-a", "members/leader"],
      checks: [signInCheck(), taskDetailRefusedCheck(), noAnswersCheck("標記員")],
    },
  ],
};

export const trial = {
  key: "trial",
  name: "開始試標",
  snapshot: "試標開始後",
  parts: [{ role: "leader", after: ["members/leader"], once: true, checks: trialChecks }],
};
