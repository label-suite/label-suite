/** The step replay of #1259: a project leader rules on what no arbiter can, and settles what is left. */
import type { Page } from "@playwright/test";

import { sendCorrected } from "../../shared/annotation-arbitration.ts";
import { OUTPUTS, questions } from "../../shared/annotation-answering.ts";
import {
  actionButton,
  actionButtons,
  confirmButton,
  exceptionCard,
  queueRows,
} from "../../shared/annotation-exception.ts";
import { DESKTOP, signedInPerson } from "../../shared/annotation-list-page.ts";
import {
  finalCard,
  reviewTask,
  unitAddress,
  unitAt,
  type ReviewedTask,
} from "../../shared/annotation-review.ts";
import { answersTo } from "../../shared/annotation-submission.ts";
import { expect } from "../../shared/fixtures/index.ts";
import { signIn } from "../../shared/fixtures/roles.ts";
import {
  confirmRuling,
  expectOpened,
  openedUnit,
  openRulings,
  poolCard,
  poolRows,
  progressAddress,
  resolveLink,
  rulingCard,
  rulingChoice,
  rulingItems,
  unitLine,
} from "../../shared/leader-rulings.ts";
import { member, toast } from "../../shared/task-list-page.ts";
import { openMembers, rowButton } from "../../shared/task-members.ts";
import { setTaskMember } from "../../shared/tasks.ts";
import { closeMessages, replay, type Recorder, type ReplayPage, type Stage } from "../recorder.ts";

const ABOUT: ReplayPage = {
  issue: 1259,
  pr: 1545,
  name: "負責人裁定步驟回放",
  heading: "專案負責人裁定沒有人能仲裁的爭議",
  lead: "審核員改了標記員的答案，兩邊就有爭議。任務沒有仲裁者可以裁定時，由專案負責人決定用誰的答案；兩邊都不對的，留在最終例外池，再由他逐項處理。",
  limits: ["「標記進度」分頁現在只有裁定與例外這兩塊，每位成員的進度由 #1258 補上。"],
  notRecorded: [
    "自己也要標記同一筆、還沒送出時，看不到別人的答案",
    "審核員在他選的時候改了審核",
    "很多筆時的分頁",
    "只用鍵盤操作",
    "英文介面和深色模式",
  ],
  notRecordedNote: "這些由自動測試檢查，驗收時也看過。",
  tryIt: [
    "要準備一個試標中的任務，沒有指定仲裁者，而且審核員已經改過標記員的答案。",
    "以專案負責人登入，按側欄的「任務管理」，打開那個任務，再按「標記進度」。",
    "選好每一項之後按「確認裁定」；選過「兩者皆非」的，在下面的最終例外池按「進入處置」。",
  ],
};

const OUTPUTS_USED = [OUTPUTS.singleLabel, OUTPUTS.freeText];
/** Made-up news. */
const NEWS = [
  "海灣電子公布第三季營收，比去年同期成長兩成",
  "青禾食品在台中開設新廠，預計明年投產",
  "遠山物流更換執行長，新任者下月上任",
  "晨光紡織與兩所大學合作研究回收布料",
  "北岸能源調整電價方案，十月起適用",
];
const LABEL = { single_label: { paths: [["positive"]] } };
const BOTH = { ...LABEL, free_text: { text: "公司營運有新的進展" } };
const WHY = { reason: "語氣偏正面" };
const [LEADER, REVIEWER] = ["專案負責人", "審核員"];
const PHONE = { width: 390, height: 844 };

type Choice = Parameters<typeof rulingChoice>[2];
/** Presses one of the three choices of an item, from 0. */
const choose = (page: Page, item: number, choice: Choice) => ({
  click: rulingChoice(page, item, choice),
  until: () => expect(rulingChoice(page, item, choice)).toHaveAttribute("aria-pressed", "true"),
});
/** Presses 「確認裁定」 and waits for what comes of it. */
const confirm = (page: Page, until: () => Promise<unknown>) => ({
  click: confirmRuling(page),
  until,
});
const poolTitle = (page: Page) => poolCard(page).getByRole("heading", { level: 2 });

/** A task whose first annotator has answered everything, led by whoever signs in on the page. */
async function reviewed(
  { browser, page }: Stage,
  name: string,
  items: number,
  arbiter = false,
): Promise<ReviewedTask & { leader: ReturnType<typeof member> }> {
  await page.setViewportSize(DESKTOP);
  const leader = member("王負責");
  await signIn(page, leader);
  const made = await reviewTask(browser, page, {
    ...{ name, outputs: OUTPUTS_USED, items, submitting: 1 },
    records: questions(items + 1, (index) => ({ message: NEWS[index]! })),
    answers: () => answersTo(OUTPUTS_USED, "公司公布近期消息"),
    team: {
      ...{ arbiter, names: ["林小晴", "周宜蓁"] },
      reviewerNames: ["陳怡", "李雅婷"],
    },
  });
  return { ...made, leader };
}

async function ruling(r: Recorder, stage: Stage): Promise<void> {
  const { page } = stage;
  const { task, units, page: reviewer } = await reviewed(stage, "產業新聞標記", 3);
  const [first, second, third] = [1, 2, 3].map((n) => unitAt(units, n));
  await sendCorrected(reviewer, task.id, first!.unitId, BOTH, WHY);
  await sendCorrected(reviewer, task.id, second!.unitId, LABEL, WHY);
  await sendCorrected(reviewer, task.id, third!.unitId, LABEL, WHY);

  r.scene("找到要裁定的爭議", "任務沒有仲裁者，所以爭議列在專案負責人的「標記進度」。");
  await page.goto(progressAddress(task.id).replace("&tab=annotation-progress", ""));
  const tab = page.getByRole("tab", { name: "標記進度" });
  await expect(tab).toBeVisible();
  const title = rulingCard(page).getByRole("heading", { level: 2 });
  const note = rulingCard(page).getByTestId("leader-ruling-subtitle");
  await r.step(
    page,
    LEADER,
    "打開任務，按「標記進度」",
    "標題寫「負責人裁定 · 4 項待裁定」，下面說明為什麼由他裁定",
    [title, note],
    [
      {
        click: tab,
        until: async () => {
          await expectOpened(page, first!.unitId);
          await expect(title).toHaveText("負責人裁定 · 4 項待裁定");
          await expect(note).toContainText("本任務未指定仲裁者");
        },
      },
    ],
  );
  const text = openedUnit(page).getByTestId("ws-question-card");
  await expect(text).toContainText(new RegExp(NEWS.join("|")));
  await expect(openedUnit(page)).toContainText("審核員：陳怡");
  await r.step(page, LEADER, "看第一筆，它已經打開", "看得到原文，也看得到是誰標記、誰審核", [
    text,
  ]);
  await expect(rulingItems(page).first()).toContainText("審核員理由：語氣偏正面");
  await r.step(page, LEADER, "看第一項", "標記員和審核員的答案並排，上面有審核員的理由", [
    rulingItems(page).first(),
  ]);

  r.scene("還沒選完就確認", "一筆裡的每一項都要決定，才能存入。");
  await r.step(
    page,
    LEADER,
    "什麼都沒選，直接按「確認裁定」",
    "提示「請完成所有爭議項目的裁定」，沒有存入",
    [toast(page)],
    [confirm(page, () => expect(toast(page)).toContainText("請完成所有爭議項目的裁定"))],
  );

  r.scene("逐項決定並寫下理由", "一項用審核員的答案，一項用標記員的答案。");
  await closeMessages(page);
  await r.step(
    page,
    LEADER,
    "第一項選審核員的答案",
    "按鈕呈選取狀態",
    [rulingChoice(page, 0, "reviewer")],
    [choose(page, 0, "reviewer")],
  );
  const reason = rulingItems(page).first().getByRole("textbox");
  await r.step(
    page,
    LEADER,
    "寫下理由",
    "理由寫進欄位裡。這一欄可以不填",
    [reason],
    [{ type: reason, text: "語氣確實偏正面" }],
  );
  await r.step(
    page,
    LEADER,
    "第二項選標記員的答案",
    "按鈕呈選取狀態",
    [rulingChoice(page, 1, "annotator")],
    [choose(page, 1, "annotator")],
  );
  await r.step(
    page,
    LEADER,
    "按「確認裁定」",
    "提示「已完成裁定」，這一筆離開，下一筆自動打開",
    [toast(page), unitLine(page, second!.unitId)],
    [
      confirm(page, async () => {
        await expect(toast(page)).toContainText("已完成裁定");
        await expect(unitLine(page, first!.unitId)).toHaveCount(0);
        await expectOpened(page, second!.unitId);
      }),
    ],
  );

  r.scene("兩份答案都不對", "選「兩者皆非」，這一項會到最終例外池，再由他決定結果。");
  await closeMessages(page);
  await r.step(
    page,
    LEADER,
    "選「兩者皆非」",
    "按鈕呈選取狀態",
    [rulingChoice(page, 0, "neither")],
    [choose(page, 0, "neither")],
  );
  await r.step(
    page,
    LEADER,
    "按「確認裁定」",
    "下面的最終例外池多一項，寫著由負責人裁定",
    [poolTitle(page), poolRows(page)],
    [
      confirm(page, async () => {
        await expect(poolTitle(page)).toHaveText("最終例外池 · 1 項待處置");
        await expect(poolRows(page)).toContainText("負責人裁定（無指定仲裁者）");
      }),
    ],
  );
  await closeMessages(page);
  await r.step(
    page,
    LEADER,
    "按那一列的「進入處置」",
    "打開處置畫面，試標時有三種處理方式可以選",
    [actionButton(page, "annotator"), actionButton(page, "exclude")],
    [
      {
        click: resolveLink(page),
        until: async () => {
          await expect(exceptionCard(page)).toContainText("負責人裁定（無指定仲裁者）");
          await expect(actionButtons(page)).toHaveCount(3);
          await expect(actionButton(page, "annotator")).toBeEnabled();
          await expect(queueRows(page)).toHaveCount(1);
        },
      },
    ],
  );
  await r.step(
    page,
    LEADER,
    "選「採用標記員答案」",
    "下面寫出定稿會用的答案",
    [page.getByTestId("ws-exception-pool-summary")],
    [
      {
        click: actionButton(page, "annotator"),
        until: () =>
          expect(page.getByTestId("ws-exception-pool-summary")).toContainText(
            "已選擇：採用標記員答案",
          ),
      },
    ],
  );
  const empty = poolCard(page).getByText("最終例外池已清空");
  await r.step(
    page,
    LEADER,
    "按「確認處置」",
    "自動回到「標記進度」，最終例外池寫著已清空",
    [poolTitle(page), empty],
    [
      {
        click: confirmButton(page),
        until: async () => {
          await expect(empty).toBeVisible();
          await expectOpened(page, third!.unitId);
          await expect(poolTitle(page)).toBeInViewport({ ratio: 1 });
        },
      },
    ],
  );

  r.scene("審核員看到的", "看得出是專案負責人裁定的，但看不到理由，也不能替他裁定。");
  await reviewer.setViewportSize(DESKTOP);
  await reviewer.goto(unitAddress(task.id, first!));
  const basis = finalCard(reviewer).getByText(/負責人裁定採用審核員答案/);
  await expect(basis.first()).toBeVisible();
  await expect(finalCard(reviewer)).not.toContainText("語氣確實偏正面");
  await r.step(
    reviewer,
    REVIEWER,
    "打開第一筆",
    "已經定稿；定稿依據寫著負責人裁定，沒有他寫的理由",
    [basis.first()],
  );
  const way = reviewer.getByRole("dialog");
  await r.step(
    reviewer,
    REVIEWER,
    "按「流程與目前狀態」",
    "路線上寫「負責人裁定後」，下面用一句話說明",
    [way.getByTestId("ws-flow-route")],
    [
      {
        click: reviewer.getByTestId("ws-flow-trigger"),
        until: async () => {
          await expect(way).toContainText("負責人裁定後");
          await expect(way.getByTestId("ws-flow-route")).toContainText("專案負責人裁定後定稿");
        },
      },
    ],
  );
  await reviewer.goto(progressAddress(task.id));
  const closed = reviewer.getByText("這個分頁尚未開放，其他分頁可以照常使用。");
  await expect(closed).toBeVisible();
  await expect(rulingCard(reviewer)).toHaveCount(0);
  await expect(poolCard(reviewer)).toHaveCount(0);
  await r.step(
    reviewer,
    REVIEWER,
    "打開同一個任務的「標記進度」",
    "只說這個分頁還沒開放，沒有裁定和例外這兩塊",
    [closed],
  );
}

async function refusedAndLeft(r: Recorder, stage: Stage): Promise<void> {
  const { page, browser } = stage;
  const {
    task,
    team,
    units,
    leader,
    page: reviewer,
  } = await reviewed(stage, "產業新聞試標", 2, true);
  const [first, second] = [unitAt(units, 1), unitAt(units, 2)];
  const arbiter = team.arbiter!;
  setTaskMember(task.id, arbiter, { role: "reviewer", status: "disabled" });
  await sendCorrected(reviewer, task.id, first.unitId, LABEL, WHY);
  await sendCorrected(reviewer, task.id, second.unitId, LABEL, WHY);
  await openRulings(page, task.id, first.unitId);

  r.scene("還沒確認就要離開", "選好的內容還沒存入，關閉頁籤之前會先問。");
  await r.step(
    page,
    LEADER,
    "選審核員的答案，先不確認",
    "按鈕呈選取狀態",
    [rulingChoice(page, 0, "reviewer")],
    [choose(page, 0, "reviewer")],
  );
  const question = page.getByRole("alertdialog");
  await r.step(
    page,
    LEADER,
    "關閉上面的工作頁籤",
    "先問要不要放棄，並列出還沒確認的是哪一筆",
    [question],
    [
      {
        click: page.getByRole("button", { name: /^關閉 .*產業新聞試標/ }),
        until: async () => {
          await expect(question).toContainText("放棄還沒存下來的審核內容？");
          await expect(question).toContainText("林小晴");
        },
      },
    ],
  );
  await r.step(
    page,
    LEADER,
    "按「取消」",
    "頁籤還在，剛才選的也還在",
    [rulingChoice(page, 0, "reviewer")],
    [
      {
        click: question.getByRole("button", { name: "取消" }),
        until: async () => {
          await expect(question).toHaveCount(0);
          await expect(rulingChoice(page, 0, "reviewer")).toHaveAttribute("aria-pressed", "true");
        },
      },
    ],
  );

  r.scene("這時有仲裁者可以裁定了", "他選的時候沒有人能仲裁，按下之前剛好有了，這次就不存入。");
  const { page: members } = await signedInPerson(browser, leader);
  await openMembers(members, task);
  await rowButton(members, "啟用", arbiter.name, "審核員").click();
  await expect(rowButton(members, "停用", arbiter.name, "審核員")).toBeVisible();
  await r.step(
    page,
    LEADER,
    "仲裁者李雅婷剛被重新啟用，他才按「確認裁定」",
    "提示現在有仲裁者可以裁定，這次沒有存入；裁定那一塊不見了",
    [toast(page)],
    [
      confirm(page, async () => {
        await expect(toast(page)).toContainText("現在有仲裁者可以裁定");
        await expect(toast(page)).toContainText("這次沒有存入");
        await expect(rulingCard(page)).toHaveCount(0);
      }),
    ],
  );

  r.scene("手機上裁定", "窄螢幕也能完成同樣的事。");
  await rowButton(members, "停用", arbiter.name, "審核員").click();
  const yes = members.getByRole("alertdialog").getByRole("button", { name: /停用/ });
  await yes
    .or(rowButton(members, "啟用", arbiter.name, "審核員"))
    .first()
    .waitFor();
  if (await yes.isVisible()) await yes.click();
  await expect(rowButton(members, "啟用", arbiter.name, "審核員")).toBeVisible();
  await page.setViewportSize(PHONE);
  await page.goto("about:blank");
  await openRulings(page, task.id, first.unitId);
  await closeMessages(page);
  await r.step(page, LEADER, "用手機寬度打開「標記進度」", "內容排成一欄，沒有左右捲動", [
    openedUnit(page).getByTestId("ws-question-card"),
  ]);
  await r.step(
    page,
    LEADER,
    "選「兩者皆非」",
    "三個按鈕都看得到完整的字",
    (["annotator", "reviewer", "neither"] as const).map((each) => rulingChoice(page, 0, each)),
    [choose(page, 0, "neither")],
  );
  await r.step(
    page,
    LEADER,
    "按「確認裁定」，再往下看最終例外池",
    "「進入處置」在編號下面，不必左右捲就按得到",
    [resolveLink(page)],
    [
      confirm(page, async () => {
        await expect(poolRows(page)).toHaveCount(1);
        await expectOpened(page, second.unitId);
        await closeMessages(page);
      }),
    ],
  );
}

replay(ABOUT, ruling, refusedAndLeft);
