// annotate.mjs — stage 「標記送出」: three annotators answer the same ten items as the design says,
// and nobody is given a standard answer or another annotator's work (#1489).
//
// Each annotator is checked right after her own work, and the first one once more after the other
// two have finished: only then is there somebody else's work she could have been given.
import {
  annotationLink,
  heading,
  infoCard,
  listAddress,
  listRows,
  picker,
} from "../../../e2e/shared/annotation-list-page.ts";
import {
  SAVED_AT,
  answerBlock,
  crumb,
  openToAnswer,
  progressText,
  saveButton,
  saveState as savedNote,
  submitButton,
  workspaceAddress,
} from "../../../e2e/shared/annotation-workspace-page.ts";
import { assignmentTable, cellsOf, openMembers } from "../../../e2e/shared/task-members.ts";
import { expectedOutcome } from "../agreement.mjs";
import { ITEMS, SAMPLES_PER_ROUND, TASK_NAME, reasonMark, reasonOf } from "../demo-data.mjs";
import { PEOPLE, personOf } from "../people.mjs";
import {
  expect,
  expectRefused,
  findMarks,
  marksHiddenFrom,
  must,
  noAnswersCheck,
  pageText,
  signInCheck,
  taskDetailRefusedCheck,
} from "./common.mjs";

const ANNOTATORS = PEOPLE.filter(({ answers }) => answers !== undefined);
const LABEL_BLOCK = "單一標籤";
const REASON_BLOCK = "自由文字";

const acting = (state, role) => `/api/v1/tasks/${state.taskId}/acting-roles/${role}`;
const labelButton = (page, name) =>
  answerBlock(page, LABEL_BLOCK).getByRole("button", { name, exact: true });
const reasonField = (page) => answerBlock(page, REASON_BLOCK).getByRole("textbox");

/** Her own items as the workspace lists them. */
async function ownItems(session, state) {
  const answer = await session.api(
    "GET",
    `${acting(state, "annotator")}/annotation-workspace-items?limit=100&runType=dry_run`,
  );
  must(answer.status === 200, `讀不到自己的標記清單（${String(answer.status)}）。`);
  return answer.data.items;
}

/** The item of the design whose message the workspace shows, or undefined while it loads. */
async function shownItem(page) {
  const block = answerBlock(page, REASON_BLOCK);
  if ((await block.count()) === 0) return undefined;
  const text = await block.innerText();
  return ITEMS.find((item) => text.includes(item.text));
}

/** Answers what is on the screen as the design says for `key`, once it is not item `previous`. */
async function answerAs(page, key, previous) {
  let item;
  await expect
    .poll(
      async () => {
        item = await shownItem(page);
        return item !== undefined && item.no !== previous;
      },
      { message: "畫面換到下一則示範留言" },
    )
    .toBe(true);
  const label = labelButton(page, item.answers[key]);
  // A label that is already chosen, as in a draft, is taken back by another click.
  if ((await label.getAttribute("aria-pressed")) !== "true") await label.click();
  await expect(label).toHaveAttribute("aria-pressed", "true");
  await reasonField(page).fill(reasonOf(key, item.no));
  return item;
}

const openListCheck = {
  id: "open-list",
  title: "從側欄進標記清單，挑到這個任務，看到自己的 10 筆",
  clause: "規格 04-01 04-01-S01、04-01-S11、04-01-S36",
  how: ["以標記員登入", "點側欄的「標記作業」", "挑這個任務"],
  expected: "清單有 10 筆，任務名稱正確",
  needed: true,
  async run(session) {
    const { page } = session;
    await annotationLink(page).click();
    await expect(heading(page)).toBeVisible();
    await expect(picker(page)).toBeVisible();
    await picker(page).getByText(TASK_NAME).first().click();
    await expect(infoCard(page)).toContainText(TASK_NAME);
    await expect(listRows(page)).toHaveCount(SAMPLES_PER_ROUND);
    return `從側欄進到清單，任務資訊卡是這個任務，共 ${String(SAMPLES_PER_ROUND)} 筆。`;
  },
};

const emptyRefusedCheck = {
  id: "empty-answer-refused",
  title: "還沒作答就送出會被擋下",
  clause: "規格 04-02 04-02-S160",
  how: ["打開還沒作答的一筆", "直接按「送出標記」"],
  expected: "留在這一筆，顯示「請完成所有標記項目後再送出」，沒有任何一筆變成已送出",
  forbidden: true,
  async run(session, { state }) {
    const { page } = session;
    const [first] = await ownItems(session, state);
    await openToAnswer(page, workspaceAddress({ taskId: state.taskId }, first.datasetItemId));
    await submitButton(page).click();
    await expect(page.getByText("請完成所有標記項目後再送出").first()).toBeVisible();
    await expect(progressText(page)).toHaveText(`0 / ${String(SAMPLES_PER_ROUND)} 已送出`);
    const after = await ownItems(session, state);
    must(
      after.every(({ status }) => status !== "submitted"),
      "有一筆變成已送出。",
    );
    return "看到「請完成所有標記項目後再送出」，仍然是 0 筆已送出。";
  },
};

/** One item saved as a draft, then the page loaded again. */
function draftCheck(key) {
  return {
    id: "draft-survives-reload",
    title: "存草稿後重新整理，選的標籤與理由都還在",
    clause: "規格 04-02 04-02-S163、04-02-S164",
    how: ["打開第一筆，選標籤並填理由", "按「儲存草稿」", "重新整理"],
    expected: "標籤與理由都還在，仍然是 0 筆已送出",
    async run({ page }) {
      const item = await answerAs(page, key);
      await saveButton(page).click();
      await expect(savedNote(page)).toHaveText(SAVED_AT);
      await page.reload();
      await expect(labelButton(page, item.answers[key])).toHaveAttribute("aria-pressed", "true");
      await expect(reasonField(page)).toHaveValue(reasonOf(key, item.no));
      await expect(progressText(page)).toHaveText(`0 / ${String(SAMPLES_PER_ROUND)} 已送出`);
      return "重新整理後標籤與理由都還在，仍然是 0 筆已送出。";
    },
  };
}

/** All ten answered and submitted, in the order the workspace goes on in. */
function submitAllCheck(key) {
  return {
    id: "submit-all",
    title: "照設計好的答案把 10 筆逐一標完送出",
    clause: "規格 04-02 04-02-S170、04-02-S171",
    how: ["從第一筆開始，每一筆選標籤、填理由，按「送出標記」", "做到最後一筆"],
    expected: "每送出一筆就到下一筆，進度加一；最後一筆送出後回到標記清單，10 筆都是已送出",
    needed: true,
    async run(session, { state, saveState }) {
      const { page } = session;
      const items = await ownItems(session, state);
      must(items.length === SAMPLES_PER_ROUND, `清單有 ${String(items.length)} 筆。`);
      await openToAnswer(page, workspaceAddress({ taskId: state.taskId }, items[0].datasetItemId));
      const done = [];
      for (let place = 1; place <= items.length; place += 1) {
        await expect(crumb(page, 2)).toHaveText(`樣本 ${String(place)} / ${String(items.length)}`);
        const item = await answerAs(page, key, done.at(-1));
        done.push(item.no);
        await submitButton(page).click();
        if (place < items.length) {
          await expect(progressText(page)).toHaveText(
            `${String(place)} / ${String(items.length)} 已送出`,
          );
        }
      }
      await expect(heading(page)).toBeVisible();
      await expect(listRows(page).locator("[data-status=submitted]")).toHaveCount(items.length);
      must(new Set(done).size === items.length, "同一筆出現了兩次。");
      state.drawn ??= [...done].sort((a, b) => a - b);
      saveState();
      const same = [...done].sort((a, b) => a - b).join() === state.drawn.join();
      must(same, "這位標記員拿到的 10 筆和其他人不同，最少標記者數是 3 時應該相同。");
      return `10 筆都送出，清單上全部是「已送出」。抽到的是第 ${state.drawn.join("、")} 筆。`;
    },
  };
}

/** Every stored answer is the designed one, read back item by item. */
function storedCheck(key) {
  return {
    id: "stored-as-given",
    title: "平台存下的答案和送出的一樣",
    clause: "規格 04-02 §儲存與送出",
    how: ["送出之後，用同一個帳號逐筆讀回自己的答案"],
    expected: "10 筆的標籤與理由都和設計的一樣，狀態是已送出",
    async run(session, { state }) {
      const wrong = [];
      for (const { datasetItemId } of await ownItems(session, state)) {
        const answer = await session.api(
          "GET",
          `${acting(state, "annotator")}/annotation-workspace-items/${datasetItemId}?runType=dry_run`,
        );
        const item = ITEMS.find(({ text }) => answer.body.includes(text));
        must(item !== undefined, "讀回的一筆不在示範資料裡。");
        const { status, outputs } = answer.data.answer;
        const label = outputs.find(({ outputType }) => outputType === "single_label")?.value;
        const reason = outputs.find(({ outputType }) => outputType === "free_text")?.value;
        const right =
          status === "submitted" &&
          label?.paths?.[0]?.join() === item.answers[key] &&
          reason?.text === reasonOf(key, item.no);
        if (!right) wrong.push(item.no);
      }
      must(wrong.length === 0, `第 ${wrong.join("、")} 筆和送出的不同。`);
      return "10 筆讀回來都和送出的一樣。";
    },
  };
}

/** Nothing of the standard answers, their columns or the other annotators reached her. */
function isolationCheck(key, answers) {
  return {
    id: "isolation",
    title: "看不到標準答案，也看不到其他標記員的答案",
    clause: "規格 04-01 04-01-S35、04-01-S106；規格 04-02 04-02-S147",
    how: [
      "走完標記員的步驟，再打開標記清單與每一筆",
      "在收到的每一個 API 回應與畫面裡，找標準答案的記號、受保護的欄位名稱、其他標記員的理由、姓名與電子郵件",
    ],
    expected: "一個都沒有；自己的理由找得到（證明有在看對的東西）",
    forbidden: true,
    security: "標準答案與標記員之間的隔離",
    async run(session, { state }) {
      const { page } = session;
      const texts = [];
      for (const { datasetItemId } of await ownItems(session, state)) {
        await openToAnswer(page, workspaceAddress({ taskId: state.taskId }, datasetItemId));
        await expect(answerBlock(page, REASON_BLOCK)).toBeVisible();
        texts.push(await pageText(page));
      }
      await page.goto(listAddress({ taskId: state.taskId }));
      await expect(listRows(page)).toHaveCount(SAMPLES_PER_ROUND);
      texts.push(await pageText(page));
      const received = await session.answers();
      const all = texts.join("\n");
      must(
        received.some(({ body }) => body.includes(reasonMark(answers))) &&
          all.includes(reasonMark(answers)),
        "連自己的理由都沒找到，這項檢查沒有看到該看的東西。",
      );
      const found = findMarks(marksHiddenFrom(key), received, all);
      must(found.length === 0, `找到不該給的內容：${found.join("；")}`);
      return `看了 ${String(texts.length)} 個畫面與 ${String(received.length)} 個 API 回應，只有自己的內容。`;
    },
  };
}

/** What an annotator must not be able to do beyond her own items. */
const annotatorRefusedCheck = {
  id: "other-roles-refused",
  title: "標記員不能以審核員身分讀資料，也讀不到成員與資料來源",
  clause: "PRD §權限矩陣（標記員）",
  how: [
    "以標記員登入",
    "不經過頁面，以審核員身分讀標記清單",
    "不經過頁面，讀任務成員與資料集的來源紀錄",
  ],
  expected: "三個都被拒絕",
  forbidden: true,
  security: "標記員的授權",
  async run(session, { state }) {
    const base = `/api/v1/tasks/${state.taskId}`;
    await expectRefused(
      session,
      "GET",
      `${acting(state, "reviewer")}/annotation-items?runType=dry_run&limit=20`,
    );
    await expectRefused(session, "GET", `${base}/task-member-overview`);
    await expectRefused(session, "GET", `${base}/task-dataset-lineage`);
    return "三個都被拒絕。";
  },
};

function annotatorChecks({ key, answers }) {
  return [
    signInCheck(),
    openListCheck,
    emptyRefusedCheck,
    draftCheck(answers),
    submitAllCheck(answers),
    storedCheck(answers),
    isolationCheck(key, answers),
    annotatorRefusedCheck,
    taskDetailRefusedCheck(),
  ];
}

/** Everybody has submitted: the first annotator looks once more. */
const againChecks = [
  signInCheck(),
  isolationCheck(personOf("annotator-a").key, personOf("annotator-a").answers),
];

const reviewerChecks = [
  signInCheck(),
  {
    id: "cannot-annotate",
    title: "審核員不能以標記員身分標記",
    clause: "PRD §權限矩陣（04 產出標記：審核員沒有）",
    how: ["以審核員登入", "用網址打開標記員的標記清單", "不經過頁面讀取標記員的工作區"],
    expected: "看不到任何一筆可以標記的資料；直接呼叫也被拒絕",
    forbidden: true,
    security: "產出標記的授權",
    async run(session, { state }) {
      await session.page.goto(listAddress({ taskId: state.taskId }));
      const refused = await expectRefused(
        session,
        "GET",
        `${acting(state, "annotator")}/annotation-workspace-items?runType=dry_run&limit=20`,
      );
      await expect(session.page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(session.page.getByRole("link", { name: "快速繼續" })).toHaveCount(0);
      return `沒有「快速繼續」；${refused}。`;
    },
  },
  noAnswersCheck("審核員"),
];

const leaderChecks = [
  signInCheck(),
  {
    id: "reviews-handed-out",
    title: "30 份標記都變成待審，全部排給沒有兼仲裁的那位審核員",
    clause: "規格 03-03 03-03-S185、03-03-S186；規格 04-02 §審核指派",
    how: ["以專案負責人登入", "打開「成員管理」，看「審核指派」"],
    expected: "審核員已指派 30、待審 30、已完成 0；仲裁者那一列有「仲裁」標籤，都是 0",
    async run({ page }, { state }) {
      await openMembers(page, { id: state.taskId, name: TASK_NAME });
      const row = (name) => assignmentTable(page).locator("tbody tr").filter({ hasText: name });
      const total = String(ANNOTATORS.length * SAMPLES_PER_ROUND);
      await assignmentTable(page).scrollIntoViewIfNeeded();
      const shown = {};
      for (const key of ["reviewer", "arbiter"]) {
        await expect(row(personOf(key).name)).toHaveCount(1);
        shown[key] = (await cellsOf(row(personOf(key).name)).allInnerTexts()).slice(1, 4);
      }
      must(
        shown.reviewer.join() === `${total},${total},0`,
        `審核員是「${shown.reviewer.join(" / ")}」，預期「${total} / ${total} / 0」。`,
      );
      must(
        shown.arbiter.join() === "0,0,0",
        `仲裁者是「${shown.arbiter.join(" / ")}」，預期「0 / 0 / 0」。`,
      );
      await expect(row(personOf("arbiter").name)).toContainText("仲裁");
      return `審核員 ${shown.reviewer.join(" / ")}，仲裁者 ${shown.arbiter.join(" / ")}（已指派／待審／已完成）。`;
    },
  },
  {
    id: "round-still-running",
    title: "標記都送出但還沒審核，回合仍在進行，不能開始正式標記",
    clause: "規格 03-03 §概覽（試標完成條件）",
    how: ["打開任務詳情的概覽，看回合表與「下一步」"],
    expected: "R1 仍是「進行中」、沒有 IAA；「新增試標回合 R2」不可用",
    forbidden: true,
    async run({ page }, { state }) {
      await page.goto(`/task-management/task-detail?task_id=${state.taskId}`);
      const cells = page.getByTestId("trial-round-row").locator("td");
      await expect(cells.nth(5)).toHaveText("進行中");
      await expect(cells.nth(3)).toHaveText("—");
      const next = page.getByTestId("next-step-card");
      await expect(next.getByRole("button", { name: "新增試標回合 R2" })).toBeDisabled();
      const official = next.getByRole("button", { name: "開始正式標記" });
      if ((await official.count()) > 0) await expect(official).toBeDisabled();
      return "R1 是「進行中」，IAA 是「—」，不能推進。";
    },
  },
  {
    id: "expected-outcome",
    title: "算出這 10 筆預期的 IAA 與仲裁筆數，留給下一版核對",
    clause: "規格 05-02 §八種輸出類型各自的主指標與門檻（單一標籤）",
    how: ["用 QA 自己的算法（和產品程式分開寫），以實際抽到的 10 筆計算"],
    expected: "算得出結果並存進這次的紀錄；這一版還不和平台核對",
    async run(_session, { state, saveState }) {
      must(state.drawn?.length === SAMPLES_PER_ROUND, "還不知道這一回合抽到哪 10 筆。");
      state.expected = expectedOutcome(ITEMS.filter(({ no }) => state.drawn.includes(no)));
      saveState();
      const { alphaShown, verdict, disputes, disputedItems } = state.expected;
      return `預期 IAA ${alphaShown}（門檻 0.80，${verdict}）；審核員照設計判斷時，${String(disputes)} 份標記要進仲裁，分布在 ${String(disputedItems.length)} 筆。平台的數字要等審核做完才有，這一版不核對。`;
    },
  },
  noAnswersCheck("專案負責人"),
];

export const annotate = {
  key: "annotate",
  name: "標記送出",
  snapshot: "標記送出後",
  parts: [
    ...ANNOTATORS.map((person) => ({
      role: person.key,
      after: [`accounts/${person.key}`, "trial/leader"],
      once: true,
      checks: annotatorChecks(person),
    })),
    {
      role: "annotator-a",
      id: "annotator-a-again",
      after: ANNOTATORS.map(({ key }) => `annotate/${key}`),
      checks: againChecks,
    },
    { role: "reviewer", after: ["accounts/reviewer", "trial/leader"], checks: reviewerChecks },
    {
      role: "leader",
      after: ANNOTATORS.map(({ key }) => `annotate/${key}`),
      checks: leaderChecks,
    },
  ],
};
