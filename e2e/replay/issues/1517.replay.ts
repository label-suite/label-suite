/** The step replay of #1517: the project leader settles what an arbiter has left. */
import type { Page } from "@playwright/test";

import { createAccount } from "../../shared/accounts.ts";
import { OUTPUTS, questions } from "../../shared/annotation-answering.ts";
import * as X from "../../shared/annotation-exception.ts";
import { DESKTOP, signedInPerson } from "../../shared/annotation-list-page.ts";
import { finalCard, unitAddress, unitAt, unitRows } from "../../shared/annotation-review.ts";
import { addSecondLeader, answersTo } from "../../shared/annotation-submission.ts";
import { expect } from "../../shared/fixtures/index.ts";
import { signIn } from "../../shared/fixtures/roles.ts";
import { member } from "../../shared/task-list-page.ts";
import { apiOrigin, useOrigin } from "../../shared/task-settings.ts";
import { closeMessages, replay, type Recorder, type ReplayPage, type Stage } from "../recorder.ts";

const ABOUT: ReplayPage = {
  issue: 1517,
  pr: 1534,
  name: "例外處置步驟回放",
  heading: "專案負責人處理最終例外",
  lead: "仲裁員判定標記員和審核員的答案都不對時，這一項會留給專案負責人。負責人在這個畫面逐項決定最後怎麼定稿。",
  limits: [
    "畫面上還沒有連結通到這裡，只能用網址進入。入口由 #1259 補上。",
    "全部處置完會回到「標記進度」分頁，那個分頁還沒開放。",
  ],
  notRecorded: ["實體和關係的自訂答案", "只用鍵盤操作", "英文介面和深色模式"],
  notRecordedNote: "這些由自動測試檢查。",
  tryIt: [
    "啟動系統後，以專案負責人登入，把任務代碼填進網址：",
    "`/annotation/annotation-workspace?task_id=任務代碼&role=project_leader&run_type=official_run`",
    "試標任務把最後一段換成 `dry_run`。",
  ],
};

const { singleLabel, freeText } = OUTPUTS;
const LABEL = { single_label: { paths: [["positive"]] } };
const TEXT = { free_text: { text: "公司營運有新的進展" } };
const WHY = { review: "語氣偏正面", ruling: "兩份答案都不夠準確，請負責人決定" };
/** Made-up news, each with the summary the leader writes for it. */
const NEWS = [
  ["海灣電子公布第三季營收，比去年同期持平", "海灣電子第三季營收與去年持平"],
  ["青禾食品在台中開設新廠，預計明年投產", "青禾食品台中新廠明年投產"],
  ["遠山物流更換執行長，新任者下月上任", "遠山物流新執行長下月上任"],
  ["晨光紡織與兩所大學合作研究回收布料", "晨光紡織與大學研究回收布料"],
  ["北岸能源調整電價方案，十月起適用", "北岸能源電價方案十月調整"],
] as const;
const records = (n: number) => questions(n, (i) => ({ message: NEWS[i]![0] }));
const L = "專案負責人";
const choose = (page: Page, action: Parameters<typeof X.actionButton>[1]) => ({
  click: X.actionButton(page, action),
  until: () => expect(X.actionButton(page, action)).toHaveAttribute("aria-pressed", "true"),
});
const poolTitle = (page: Page) => page.getByText("最終例外池", { exact: true }).locator("..");
const toast = (page: Page) => page.locator("[data-slot='toast']").first();

async function settling(r: Recorder, { browser, page }: Stage): Promise<void> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("例外旅程負責人"));
  const made = await X.disputedTask(browser, page, {
    name: "產業新聞標記",
    runType: "official_run",
    outputs: [singleLabel, freeText],
    items: 3,
    records: records(5),
    answers: () => answersTo([singleLabel, freeText], "公司公布近期消息"),
  });
  const [u1, u2, u3] = [1, 2, 3].map((n) => unitAt(made.units, n));
  await X.leaveExceptions(made, u1!, { ...LABEL, ...TEXT }, undefined, WHY);
  await X.leaveExceptions(made, u2!, LABEL, undefined, WHY);
  await X.leaveExceptions(made, u3!, LABEL, undefined, WHY);
  const left = await X.readExceptions(page, made);
  expect(left).toHaveLength(4);

  r.scene("打開待處置的例外", "仲裁員判「兩者皆非」的項目，會留給專案負責人決定。");
  await page.goto(X.exceptionAddress(made));
  await X.expectException(page, left[0]!);
  await r.step(page, L, "打開例外處置畫面，自動停在第一項", "上方顯示「待處置例外 4 項」", [
    page.getByTestId("ws-progress-text"),
  ]);
  await r.step(
    page,
    L,
    "左欄是「最終例外池」，列出所有還沒處置的項目",
    "共 4 項，目前這一項有標示",
    [X.queueRows(page).first()],
  );
  await r.step(
    page,
    L,
    "還沒選處置方式時，不能確認",
    "「確認處置」是灰的，上方寫「尚未選擇最終處置」",
    [X.summary(page), X.confirmButton(page)],
  );

  r.scene("採用標記員的答案", "四種決定的第一種。");
  await closeMessages(page);
  await r.step(
    page,
    L,
    "選「採用標記員答案」",
    "按鈕呈選取狀態",
    [X.actionButton(page, "annotator")],
    [choose(page, "annotator")],
  );
  await r.step(page, L, "確認前先看這次會定稿成什麼", "寫出定稿值 neutral", [X.summary(page)]);
  await r.step(
    page,
    L,
    "按「確認處置」，自動換到下一項",
    "出現「已完成處置」，左欄剩 3 項",
    [poolTitle(page)],
    [{ click: X.confirmButton(page), until: () => X.expectException(page, left[1]!) }],
  );

  r.scene("自己寫一個答案", "兩份答案都不合適時，負責人可以自己寫。只有正式標記有這個選項。");
  await closeMessages(page);
  await r.step(
    page,
    L,
    "選「自訂答案」，下方出現輸入欄",
    "輸入欄是空的，不會先帶入別人的答案",
    [X.customAnswer(page)],
    [choose(page, "custom")],
  );
  const shown = await page.getByTestId("ws-content-scroll").innerText();
  const summary = NEWS.find(([text]) => shown.includes(text))![1];
  const answer = X.customAnswer(page).getByRole("textbox");
  await r.step(
    page,
    L,
    "填入自己的答案",
    "右下角的字數跟著增加",
    [answer],
    [{ type: answer, text: summary }],
  );
  const reason = X.dispositionReason(page);
  await r.step(
    page,
    L,
    "寫處置理由",
    "理由寫進欄位裡。這一欄可以不填",
    [reason],
    [{ type: reason, text: "兩份摘要都沒寫出公司名稱" }],
  );
  await r.step(page, L, "核對會定稿的內容", "和剛才輸入的一樣", [X.summary(page)]);
  await r.step(
    page,
    L,
    "按「確認處置」，換到下一筆資料",
    "左欄剩 2 項",
    [poolTitle(page)],
    [{ click: X.confirmButton(page), until: () => X.expectException(page, left[2]!) }],
  );

  r.scene("採用審核員的答案", "做法和採用標記員一樣。");
  await closeMessages(page);
  await r.step(
    page,
    L,
    "選「採用審核員答案」",
    "定稿值換成審核員的 positive",
    [X.actionButton(page, "reviewer"), X.summary(page)],
    [choose(page, "reviewer")],
  );
  await r.step(
    page,
    L,
    "按「確認處置」，換到最後一項",
    "左欄剩 1 項",
    [poolTitle(page)],
    [{ click: X.confirmButton(page), until: () => X.expectException(page, left[3]!) }],
  );

  r.scene("排除，並處理完最後一項", "這一項不適合放進資料集時使用。");
  await closeMessages(page);
  await r.step(
    page,
    L,
    "選「排除於資料集」",
    "下方改寫「已選擇：排除於資料集」",
    [X.actionButton(page, "exclude"), X.summary(page)],
    [choose(page, "exclude")],
  );
  await r.step(
    page,
    L,
    "全部處置完，自動回到任務的標記進度",
    "停在「標記進度」分頁。分頁內容還沒做，寫著「這個分頁尚未開放」",
    [page.getByText("這個分頁尚未開放")],
    [
      {
        click: X.confirmButton(page),
        until: async () => {
          await X.expectAtPool(page, made.task.id);
          await page.waitForLoadState("networkidle");
        },
      },
    ],
  );

  r.scene("審核員看到的結果", "審核員看得到定稿結果，看不到負責人寫的處置理由。");
  const { reviewer, task, runType } = made;
  await reviewer.setViewportSize(DESKTOP);
  await reviewer.goto(unitAddress(task.id, u1!, "", runType));
  const result = finalCard(reviewer).getByTestId("ws-finalized-result");
  await expect(result).toContainText(summary);
  await expect(reviewer.locator("body")).not.toContainText("沒寫出公司名稱");
  await r.step(
    reviewer,
    "審核員",
    "打開第一筆資料",
    "看到採用的答案和負責人寫的摘要，沒有處置理由",
    [result],
  );
  await r.step(
    reviewer,
    "審核員",
    "打開被排除的那一筆",
    "單一標籤寫著「排除於資料集」",
    [result],
    [
      {
        click: unitRows(reviewer).filter({ hasText: "測試標記員" }).nth(2),
        until: () => expect(result).toContainText("排除於資料集"),
      },
    ],
  );
}

async function refusals(r: Recorder, { browser, page }: Stage): Promise<void> {
  await page.setViewportSize(DESKTOP);
  await signIn(page, member("例外旅程負責人"));
  r.scene("兩位負責人同時處置", "另一位先確認時，後送出的不會蓋掉前面的。這一段用試標任務。");
  const trial = await X.disputedTask(browser, page, {
    name: "產業新聞試標",
    runType: "dry_run",
    outputs: [singleLabel],
    items: 2,
    records: records(3),
  });
  for (const u of trial.units) await X.leaveExceptions(trial, u, LABEL, undefined, WHY);
  const [t1, t2] = await X.readExceptions(page, trial);
  await X.openException(page, trial, t1!);
  await expect(X.actionButtons(page)).toHaveCount(3);
  await r.step(page, L, "打開試標任務的例外", "試標只有三種決定，沒有「自訂答案」", [
    X.actionButton(page, "annotator"),
    X.actionButton(page, "exclude"),
  ]);
  await closeMessages(page);
  await r.step(
    page,
    L,
    "選「採用標記員答案」，先不確認",
    "可以按「確認處置」了",
    [X.summary(page), X.confirmButton(page)],
    [choose(page, "annotator")],
  );
  const account = createAccount({ name: "另一位負責人" });
  addSecondLeader(trial.task.id, account);
  const { page: other } = await signedInPerson(browser, account);
  useOrigin(other, await apiOrigin(page));
  await X.resolve(other, trial, t1!, "reviewer");
  const reload = page.getByTestId("ws-exception-pool-reload");
  await r.step(
    page,
    L,
    "另一位負責人先處置了同一項，這時才按確認",
    "上方提示這次沒有存入，下方出現「重新載入」",
    [X.confirmButton(page), reload.locator("..")],
    [{ click: X.confirmButton(page), until: () => expect(reload).toBeVisible() }],
  );
  await closeMessages(page);
  await r.step(
    page,
    L,
    "按「重新載入」",
    "提示「這一項已經處置過了，換到另一項。」",
    [toast(page)],
    [{ click: reload, until: () => X.expectException(page, t2!) }],
  );

  r.scene("其他角色進不來", "拿到同一個網址也打不開。");
  await trial.reviewer.setViewportSize(DESKTOP);
  await trial.reviewer.goto(X.exceptionAddress(trial));
  const none = trial.reviewer.getByText("找不到這個任務");
  await expect(none).toBeVisible();
  await r.step(trial.reviewer, "審核員", "用負責人的網址打開例外處置", "顯示「找不到這個任務」", [
    none,
  ]);

  r.scene("手機上處置", "窄螢幕也能完成同樣的事。");
  await page.setViewportSize({ width: 390, height: 844 });
  await X.openException(page, trial, t2!);
  await r.step(page, L, "用手機寬度打開", "內容排成一欄，沒有左右捲動", []);
  await closeMessages(page);
  await r.step(
    page,
    L,
    "選「採用審核員答案」",
    "按鈕和文字都沒有被切掉",
    [X.actionButton(page, "reviewer")],
    [choose(page, "reviewer")],
  );
  await r.step(page, L, "往下看摘要", "定稿值是 positive", [X.summary(page)]);
  await r.step(
    page,
    L,
    "按「確認處置」",
    "出現「已完成處置」，換到下一項",
    [toast(page)],
    [
      {
        click: X.confirmButton(page),
        until: async () => {
          await expect.poll(() => X.exceptionInAddress(page)).not.toBe(t2!.exceptionId);
          await expect(X.exceptionName(page)).toBeVisible();
        },
      },
    ],
  );
}

replay(ABOUT, settling, refusals);
