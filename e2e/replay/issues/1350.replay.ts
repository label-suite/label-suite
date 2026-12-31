/** The step replay of #1350: arbiters rule on what an annotator and a reviewer disagree about. */
import type { Page } from "@playwright/test";

import { OUTPUTS, questions } from "../../shared/annotation-answering.ts";
import {
  arbitrationCard,
  choiceOf,
  disputes,
  openDispute,
  results,
  rulingButton,
  sendCorrected,
} from "../../shared/annotation-arbitration.ts";
import { disputedTask, type DisputedTask } from "../../shared/annotation-exception.ts";
import { DESKTOP, signedInPerson } from "../../shared/annotation-list-page.ts";
import { actionOf, cellOf, openReviewList, rowOf } from "../../shared/annotation-review-list.ts";
import {
  finalCard,
  ownReviewCard,
  readUnits,
  unitAddress,
  unitAt,
  unitRow,
} from "../../shared/annotation-review.ts";
import { answersTo } from "../../shared/annotation-submission.ts";
import { workspaceAddress } from "../../shared/annotation-workspace-page.ts";
import { expect } from "../../shared/fixtures/index.ts";
import { signIn } from "../../shared/fixtures/roles.ts";
import { member, toast } from "../../shared/task-list-page.ts";
import { closeMessages, replay, type Recorder, type ReplayPage, type Stage } from "../recorder.ts";

const ABOUT: ReplayPage = {
  issue: 1350,
  pr: 1528,
  name: "爭議仲裁步驟回放",
  heading: "仲裁者裁定有爭議的答案",
  lead: "審核員改了標記員的答案，兩邊就有爭議。仲裁者逐項決定用誰的答案；兩邊都不對的，留給專案負責人。",
  limits: [
    "選「兩者皆非」的項目，由專案負責人在另一個畫面處理，做在 #1517。",
    "這裡還看不到操作紀錄，由 #1351 補上。",
  ],
  notRecorded: [
    "實體和關係的仲裁",
    "兩位仲裁者同時裁定同一筆",
    "只用鍵盤操作",
    "英文介面和深色模式",
  ],
  notRecordedNote: "這些由自動測試檢查。",
  tryIt: [
    "要準備一個有仲裁者的任務，而且審核員已經改過標記員的答案。",
    "以仲裁者登入，按側欄的「審核作業」，打開那個任務。",
    "狀態是「爭議中」的資料，按右邊的「仲裁」。",
  ],
};

const OUTPUTS_USED = [OUTPUTS.singleLabel, OUTPUTS.freeText];
/** Made-up news. */
const NEWS = [
  "海灣電子公布第三季營收，比去年同期持平",
  "青禾食品在台中開設新廠，預計明年投產",
  "遠山物流更換執行長，新任者下月上任",
  "晨光紡織與兩所大學合作研究回收布料",
  "北岸能源調整電價方案，十月起適用",
];
const LABEL = { single_label: { paths: [["positive"]] } };
const BOTH = { ...LABEL, free_text: { text: "公司營運有新的進展" } };
const WHY = { reason: "語氣偏正面" };
const [ARBITER, REVIEWER, ANNOTATOR] = ["仲裁者", "審核員", "標記員"];

type Choice = Parameters<typeof choiceOf>[2];
/** Presses one of the three choices of an item, from 0. */
const choose = (page: Page, item: number, choice: Choice) => ({
  click: choiceOf(page, item, choice),
  until: () => expect(choiceOf(page, item, choice)).toHaveAttribute("aria-pressed", "true"),
});
/** Presses 「送出仲裁」 and waits for what comes of it. */
const send = (page: Page, until: () => Promise<unknown>) => ({ click: rulingButton(page), until });

/** A task with an arbiter, whose annotator has answered everything. */
async function disputed({ browser, page }: Stage, name: string, items: number) {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("仲裁回放負責人"));
  return disputedTask(browser, page, {
    ...{ name, runType: "dry_run", outputs: OUTPUTS_USED, items },
    records: questions(items + 1, (index) => ({ message: NEWS[index]! })),
    answers: () => answersTo(OUTPUTS_USED, "公司公布近期消息"),
  });
}

async function ruling(r: Recorder, stage: Stage): Promise<void> {
  const made: DisputedTask = await disputed(stage, "產業新聞標記", 3);
  const { arbiter: page, reviewer, task, units } = made;
  const [first, second, third] = [1, 2, 3].map((n) => unitAt(units, n));
  await sendCorrected(reviewer, task.id, first!.unitId, BOTH, WHY);
  await sendCorrected(reviewer, task.id, second!.unitId, LABEL, WHY);
  await sendCorrected(reviewer, task.id, third!.unitId, LABEL, WHY);

  r.scene("找到有爭議的資料", "審核員改了答案的資料，會出現在仲裁者的清單裡。");
  const his = await readUnits(page, task.id);
  await openReviewList(page, task.id);
  const row = rowOf(page, his, first!.unitId);
  await expect(row).toContainText("爭議中");
  await expect(actionOf(row)).toContainText("仲裁");
  await r.step(
    page,
    ARBITER,
    "打開任務的審核清單",
    "三筆資料的審核狀態都是「爭議中」",
    his.map(({ unitId }) => cellOf(rowOf(page, his, unitId), "state")),
  );
  await r.step(
    page,
    ARBITER,
    "按第一筆右邊的「仲裁」",
    "中間出現「爭議仲裁」，有兩項要決定",
    [arbitrationCard(page).getByText("爭議仲裁")],
    [{ click: actionOf(row), until: () => expect(disputes(page)).toHaveCount(2) }],
  );
  await r.step(
    page,
    ARBITER,
    "看第一項的兩份答案",
    "標記員和審核員的答案都列出來，下面有三個選擇",
    [disputes(page).first()],
  );

  r.scene("還沒選完就送出", "每一項都要決定，才能送出。");
  await r.step(
    page,
    ARBITER,
    "什麼都沒選，直接按「送出仲裁」",
    "上方提示「請完成所有爭議項目的裁定」，沒有送出",
    [toast(page)],
    [send(page, () => expect(toast(page)).toContainText("請完成所有爭議項目的裁定"))],
  );

  r.scene("逐項決定並定稿", "一項用審核員的答案，一項用標記員的答案。");
  await closeMessages(page);
  await r.step(
    page,
    ARBITER,
    "第一項選審核員的答案",
    "按鈕呈選取狀態",
    [choiceOf(page, 0, "reviewer")],
    [choose(page, 0, "reviewer")],
  );
  const reason = disputes(page).first().getByRole("textbox");
  await r.step(
    page,
    ARBITER,
    "寫下理由",
    "理由寫進欄位裡。這一欄可以不填",
    [reason],
    [{ type: reason, text: "語氣確實偏正面" }],
  );
  await r.step(
    page,
    ARBITER,
    "第二項選標記員的答案",
    "按鈕呈選取狀態",
    [choiceOf(page, 1, "annotator")],
    [choose(page, 1, "annotator")],
  );
  const final = finalCard(page).getByTestId("ws-finalized-result");
  await r.step(
    page,
    ARBITER,
    "按「送出仲裁」",
    "這筆資料定稿了：標籤是審核員的 positive，摘要是標記員寫的",
    [final],
    [
      send(page, async () => {
        await expect(final).toContainText("positive");
        await expect(final).toContainText("公司公布近期消息");
      }),
    ],
  );

  r.scene("兩份答案都不對", "選「兩者皆非」，這一項會留給專案負責人。");
  await closeMessages(page);
  const current = (unitId: string) => () =>
    expect(unitRow(page, unitId)).toHaveAttribute("aria-current", "true");
  await r.step(
    page,
    ARBITER,
    "從左欄打開第二筆",
    "這一筆只有標籤有爭議，所以只有一項",
    [disputes(page).first()],
    [
      {
        click: unitRow(page, second!.unitId),
        until: async () => {
          await current(second!.unitId)();
          await expect(disputes(page)).toHaveCount(1);
        },
      },
    ],
  );
  await r.step(
    page,
    ARBITER,
    "選「兩者皆非」",
    "按鈕呈選取狀態",
    [choiceOf(page, 0, "neither")],
    [choose(page, 0, "neither")],
  );
  await r.step(
    page,
    ARBITER,
    "按「送出仲裁」，自動換到第三筆",
    "左欄標示的是第三筆，第二筆還是「爭議中」",
    [unitRow(page, second!.unitId), unitRow(page, third!.unitId)],
    [
      send(page, async () => {
        await current(third!.unitId)();
        await expect(unitRow(page, second!.unitId)).toContainText("爭議中");
      }),
    ],
  );
  await closeMessages(page);
  const waiting = page.getByText("還有 1 項等專案負責人處置");
  await r.step(
    page,
    ARBITER,
    "回頭打開第二筆",
    "寫著「還有 1 項等專案負責人處置」，不能再改",
    [waiting],
    [{ click: unitRow(page, second!.unitId), until: () => expect(waiting).toBeVisible() }],
  );

  r.scene("審核員和標記員看到的", "裁定之後，審核員不能再改；標記員不會知道有過爭議。");
  await reviewer.setViewportSize(DESKTOP);
  await reviewer.goto(unitAddress(task.id, second!));
  const frozen = ownReviewCard(reviewer).getByTestId("ws-review-frozen-by-vote");
  await expect(frozen).toContainText("無法再修改你的審核");
  await expect(results(reviewer)).toHaveCount(1);
  await expect(ownReviewCard(reviewer).getByRole("button")).toHaveCount(0);
  await r.step(reviewer, REVIEWER, "打開第二筆", "寫著已經有仲裁票，無法再修改，也沒有修改的按鈕", [
    frozen,
  ]);
  const { page: hers } = await signedInPerson(stage.browser, made.team.annotators[0]!);
  await hers.setViewportSize(DESKTOP);
  await hers.goto(workspaceAddress({ taskId: task.id }, second!.sample.datasetItemId));
  const locked = hers.getByTestId("ws-lock-notice");
  await expect(locked).toBeVisible();
  await expect(hers.getByTestId("ws-content-scroll")).not.toContainText(/爭議|仲裁|裁定/);
  await r.step(hers, ANNOTATOR, "打開同一筆", "只說明不能再改，沒有提到爭議或仲裁", [locked]);
}

async function changedMeanwhile(r: Recorder, stage: Stage): Promise<void> {
  const { arbiter: page, reviewer, task, units } = await disputed(stage, "產業新聞試標", 2);
  const [first, second] = [unitAt(units, 1), unitAt(units, 2)];
  await sendCorrected(reviewer, task.id, first.unitId, BOTH, WHY);
  await sendCorrected(reviewer, task.id, second.unitId, LABEL, WHY);

  r.scene("審核員剛好改了審核", "仲裁者看到的已經是舊的內容，這時送出會被擋下。");
  await openDispute(page, task.id, first);
  await r.step(
    page,
    ARBITER,
    "兩項都選好，先不送出",
    "兩項都有一個按鈕呈選取狀態",
    [disputes(page).nth(0), disputes(page).nth(1)],
    [choose(page, 0, "reviewer"), choose(page, 1, "neither")],
  );
  await sendCorrected(reviewer, task.id, first.unitId, LABEL, WHY);
  await r.step(
    page,
    ARBITER,
    "審核員這時改了審核，仲裁者才按「送出仲裁」",
    "上方提示這次沒有送出，請重新載入；剛才選的還在",
    [toast(page)],
    [
      send(page, async () => {
        await expect(toast(page)).toContainText("這次沒有送出");
        await expect(choiceOf(page, 0, "reviewer")).toHaveAttribute("aria-pressed", "true");
      }),
    ],
  );
  await openDispute(page, task.id, first);
  await expect(disputes(page)).toHaveCount(1);
  await r.step(page, ARBITER, "重新載入", "換成審核員新的審核，只剩一項有爭議，選擇要重來", [
    disputes(page).first(),
  ]);

  r.scene("手機上仲裁", "窄螢幕也能完成同樣的事。");
  await page.setViewportSize({ width: 390, height: 844 });
  await openDispute(page, task.id, second);
  await r.step(page, ARBITER, "用手機寬度打開第二筆", "內容排成一欄，沒有左右捲動", []);
  await r.step(
    page,
    ARBITER,
    "選標記員的答案",
    "三個按鈕都看得到完整的字",
    (["annotator", "reviewer", "neither"] as const).map((each) => choiceOf(page, 0, each)),
    [choose(page, 0, "annotator")],
  );
  const card = finalCard(page).getByTestId("ws-finalized-result");
  await r.step(
    page,
    ARBITER,
    "按「送出仲裁」",
    "這筆資料定稿了，標籤是標記員的 neutral",
    [card],
    [send(page, () => expect(card).toContainText("neutral"))],
  );
}

replay(ABOUT, ruling, changedMeanwhile);
