# UI Design

change `leader-rulings`（issue #1259）的畫面設計：任務詳情「標記進度」分頁裡的**負責人裁定**與**最終例外池**，和審核員、例外處置那兩側接上負責人裁定的字。

依據：

- 規格 03-03 §負責人裁定、§最終例外池、§標記進度 第 1、21 條；規格 04-02 §仲裁版面、§定稿結果卡 第 9 條、§例外處置畫面的外殼
- `system-analysis.md`、`api-contract.md`
- #1350、#1517 的 `ui-design.md`；**沒有寫到的都照它們**
- 原型 `task-management/task-detail` 的標記進度面板，#1513 之後
- #1258 的 `ui-design.md`（分頁上其他的部分，本單不做）

## Prototype 對照

| 畫面           | 視圖                                                                                 | 規格 03-03           |
| :------------- | :----------------------------------------------------------------------------------- | :------------------- |
| 負責人裁定     | `task-management/task-detail#tab-annotation-progress` 的 `leaderAdjudicationSection` | §負責人裁定          |
| 最終例外池     | 同上的 `final-exception-pool`                                                        | §最終例外池          |
| 關閉頁籤的視窗 | 同上的 `rulingCloseModal`                                                            | §負責人裁定 第 16 條 |

重現方式都接在 `task-management/task-detail.html?` 後面，以 `design/` 為根目錄開。共同參數是 `task_id=T010&task_role=project_leader&tab=annotation-progress`：

| 看什麼             | 參數                                                                         | 再做什麼                                                        |
| :----------------- | :--------------------------------------------------------------------------- | :-------------------------------------------------------------- |
| 裁定，正式標記     | `sim_leader_units=1&status=official_run_in_progress`                         | 無；選中的樣子按第一項的「兩者皆非」                            |
| 裁定，試標那一行   | `sim_leader_units=1&status=dry_run_in_progress`                              | 無                                                              |
| 裁定，自己還沒送出 | `sim_leader_units=1&status=official_run_in_progress&sim_own_pending=med-001` | 無                                                              |
| 例外池有一項       | 同「裁定，正式標記」                                                         | 第一個單位按「兩者皆非」與「確認裁定」                          |
| 例外池清空         | 同「裁定，正式標記」                                                         | 無                                                              |
| 關閉頁籤的視窗     | 同「裁定，正式標記」                                                         | 選一項，關閉工作頁籤；和既有的 `UnsavedDialog` 同一個元件，不量 |

原型每個單位都攤開，量的是第一個單位的第一項。

## 頁面與路由

| 路由                                                     | 頁面             | 對應的規格 | 需要的角色 |
| :------------------------------------------------------- | :--------------- | :--------- | :--------- |
| `/task-management/task-detail?…&tab=annotation-progress` | `TaskDetailPage` | §標記進度  | 專案負責人 |

- 參數：`ap_ruling_page`、`ap_ruling_limit`、`ap_pool_page`、`ap_pool_limit`；規則同這一頁既有的分頁參數，預設不寫
- 錨點 `#final-exception-pool`（`exceptionPoolHref` 已經這樣寫）：讀到內容之後捲過去，整理網址時要留著錨點（`setSearch` 會把它丟掉），焦點到那一塊的標題。只有審核員角色的人用它直連：回概覽，通知 `審核員無權限檢視最終例外池，已導回概覽。`（英文 `Reviewers cannot access the final exception pool. Redirected to overview.`，原型的字）

### 到 #1258 為止

| 誰                 | 分頁                                                                                                                                              |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| 專案負責人         | 最上面一行 `每位成員的進度之後開放，這裡先處理裁定與例外。`，接著兩塊；草稿時只有 `發布之後，這裡會列出要裁定與處置的項目。`。這兩句由 #1258 拿掉 |
| 只有審核員角色的人 | 照舊「這個分頁尚未開放，其他分頁可以照常使用。」                                                                                                  |

概覽的「前往標記進度」只給**爭議中**與**例外待處置**；另外三種等 #1258（Q6）。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

由 `tasks.md` 1.4 先改成規劃。

| 節                    | 異動 | 摘要                                         |
| :-------------------- | :--- | :------------------------------------------- |
| §路由，任務詳情列     | 修改 | 標記進度對專案負責人打開、四個參數、錨點     |
| §已知限制，任務詳情列 | 修改 | 改成剩下的缺口：進度本身、標記結果、審核歷程 |

## 元件樹

`TD` 是 `frontend/src/features/task-management/task-detail/`，`LR` 是 `frontend/src/features/annotation/leader-rulings/`，`AW` 是 `frontend/src/features/annotation/annotation-workspace/`，`UI` 是 `frontend/src/components/ui/`，`RL` 是 `frontend/src/components/ruling/`。

```text
TaskDetailPage                     改 frontend/src/pages/task-management-task-detail/task-detail-page.tsx：把兩張卡組進分頁
└─ TaskDetailView                  改 TD/task-detail-view.tsx：收 `rulings`、`exceptions` 兩個位置
   └─ ProgressTab                  設計系統無；新建，放 TD/progress/progress-tab.tsx（#1258 接著加它的部分）
      ├─ ProgressEmpty             empty-state.md：沿用 UI/empty.tsx；新建，放 TD/progress/progress-empty.tsx
      ├─ LeaderRulingCard          card.md：沿用 UI/card.tsx；新建，放 LR/leader-ruling-card.tsx
      │  ├─ RulingUnit             設計系統無；新建，放 LR/ruling-unit.tsx
      │  │  ├─ QuestionCard        沿用 AW/question-card.tsx（Q4）
      │  │  ├─ RulingItem          沿用 RL/ruling-item.tsx；兩邊的字沿用 AW/review/arbitration/side-words.tsx
      │  │  ├─ HiddenItems         設計系統無；新建，放 LR/hidden-items.tsx
      │  │  ├─ LeavingRelations    沿用 RL/leaving-relations.tsx
      │  │  └─ 「確認裁定」        button.md：沿用 UI/button.tsx（`.mini-btn` → `neutral-outline`、`xs`）
      │  ├─ ReasonAudienceNote     沿用 RL/reason-audience-note.tsx
      │  └─ 分頁列                 pagination.md：沿用 frontend/src/components/list-pagination.tsx
      └─ FinalExceptionCard        card.md：沿用 UI/card.tsx；新建，放 LR/final-exception-card.tsx
         ├─ 表格                   data-table.md：沿用 UI/data-table.tsx
         └─ 分頁列                 沿用 frontend/src/components/list-pagination.tsx
關閉頁籤的視窗                     沿用 AW/submission/unsaved-dialog.tsx；兩種都有時用 `SettingsLeaveDialog`（TD/settings/settings-leave-dialog.tsx）加一個可以不給的說明，換成 L10 的字；改 frontend/src/pages/task-management-task-detail/use-task-detail-unsaved.ts
審核員那一側                       改 RL/ruled-rows.tsx、AW/review/final-card.tsx、conflict-chain.tsx、review-status-track.tsx；路線由 `route` 與 `ruledAs` 一起決定
例外處置                           改 AW/exception/dispute-sides.tsx（#1517）：定案來源的兩種字
```

功能之間不互相匯入：`LR/` 由標記功能的 `index.ts` 匯出，頁面把它放進任務詳情的位置。姓名用 #1517 的 `personName`（`AW/exception/exception-rules.ts`），理由欄用 `RL/ruling-reason.tsx`，視窗用 `UnsavedDialog` 的 `words`；都已經在，不另寫。

| 不是元件的檔案                                                                     | 做什麼                                                                                                                                                                        |
| :--------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LR/unsaved-leader-rulings.ts`                                                     | 頁籤、任務、單位一份：選的、理由、看到第幾次審核；做法照 `AW/exception/unsaved-exceptions.ts`（`begin`、`end`、`prune`），`frontend/src/app/account-change.ts` 換帳號時一起清 |
| `LR/use-leader-rulings.ts`、`use-leader-ruling-submit.ts`、`send-leader-ruling.ts` | 清單、一個單位、確認、結果；晚到的結果交給現在的頁面，做法照 `AW/exception/use-exception-submit.ts`                                                                           |
| `TD/visible-tabs.ts`                                                               | 分頁開不開改成看角色；`isTabOpen` 多收角色                                                                                                                                    |

## 資料來源

| 區塊       | operationId           | 快取鍵／失效時機                                           |
| :--------- | :-------------------- | :--------------------------------------------------------- |
| 裁定的清單 | `listLeaderRulings`   | 任務加階段加頁；確認、任何一種 `409`、回到分頁時重讀       |
| 一個單位   | `getLeaderRuling`     | 打開才讀，收起就放掉（`gcTime: 0`）；確認與 `409` 之後重讀 |
| 確認裁定   | `updateLeaderRuling`  | 成立後兩塊與概覽一起重讀                                   |
| 例外池     | `listFinalExceptions` | 同裁定的清單                                               |

**瀏覽器裡同時最多一個單位的內容**：打開另一個就放掉前一個；換頁全部放掉；正在送出的那一個也一樣，沒有例外：送出中他可以打開別的，頁面只留那一個選的與理由。送出失敗而他再打開時，題目與答案重讀。選的、理由與看到第幾次審核另外存（`unsaved-leader-rulings.ts`），不跟著放掉，再打開時照樣選著。

階段照任務現在的狀態：試標中與等待 IAA 確認是試標，正式標記中與已完成是正式標記；草稿沒有。

## 負責人裁定

- 標題 `負責人裁定 · {n} 項待裁定`（`Leader adjudication · {n} awaiting a ruling`），下面依任務一句說明，試標再一行「誰看得到理由」
- **什麼時候在**：沒有能用的仲裁者時一直在，0 項也在；有能用的仲裁者時，有開放的單位才在
- **一次打開一個單位**：剛進來時打開第一個開得了的，確認之後打開下一個。其他各一列，是展開的按鈕：`{樣本} · {標記員}`、`{n} 項待裁定`，選過的再加 `已選 {m} 項`
- 打開的單位依序是：標題 `{樣本} · {標記員}`、`審核員：{name}`（`Reviewer: {name}`；標記員已在標題，不再寫）、題目卡、每一個爭議項、會不列入的關係、「確認裁定」。定案來源只在和區塊最上面那一句說的不同時才寫；開放的原因整個任務相同，所以平常不出現
- 題目的框：桌機最高 5.5 行、手機 9.5 行，露出半行看得出還有；超過在框裡捲，框可以用鍵盤捲
- 每一項照 `RL/ruling-item.tsx`：是哪一項、審核員理由、理由欄、三個選項（兩邊的答案寫在選項上）
- 自己還沒送出的單位也打得開：每一種輸出類型一行 `{type} · {n} 項，送出後顯示`，「確認裁定」停用，旁邊是 L8；不自動打開它
- 還沒選完按「確認裁定」：`warning`「請完成所有爭議項目的裁定」，焦點到第一個沒選的；合不起來：寫在那幾項旁邊
- 打開時先是骨架；讀不到只有那一塊有「重試」，重試期間按鈕寫載入中，成功之後那一句就不見；任何讀不到都不讓別的列或分頁按不動
- 確認之後那一個離開。**只有他還停在原處時**（打開的仍是那一個、沒有視窗開著、分頁看得到）才打開下一個、焦點到它的標題，沒有了就到區塊標題
- 清單比頁碼短了（別人也在裁、名冊變了）：到還有的最後一頁，打開的那一個不見了就打開它原本位置之後第一個開得了的；換頁與重讀期間按鈕不連著跳
- **晚到的結果只動它自己的單位**：那一列離開、項數與通知更新；不收起他後來打開的，不搶焦點。「放棄未儲存的變更？」開著時視窗留著，裡面列出的單位跟著更新；都沒有要問的了就自己收起、頁籤不關。一次詢問恰好結束一次
- 分頁列寫 `共 {n} 個審核單位`；每頁筆數的選項寫 `{n} / 頁`（`{n} / page`），兩塊都是，因為數的不是「筆」。用 `list-pagination.tsx` 既有的 `formatPageSizeOption` 給字，元件不改；別頁的「20 筆/頁」不變

| 結果               | 畫面                                                                                                                 | 通知                                                    |
| :----------------- | :------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------ |
| 成立               | 單位離開；有兩者皆非時例外池多幾列                                                                                   | `success`，L6                                           |
| 有能裁的仲裁者了   | 單位離開，選的丟掉                                                                                                   | `error`，L5                                             |
| 已經有人裁定       | 同上                                                                                                                 | `error`，既有的「這個單位已經有人裁定，這次沒有送出。」 |
| 審核改過，仍爭議中 | 留在原地，選的與理由都在；「確認裁定」停用，旁邊是「內容有變動，重新載入後再確認。」與「重新載入」（#1517 看過的字） | `error`，既有的「審核員剛才改了審核……」                 |
| 審核改過，已定稿   | 單位離開，選的丟掉                                                                                                   | 同上                                                    |
| 自己還沒送出同一筆 | 換成「送出後顯示」，選的留著                                                                                         | 那一句                                                  |
| 沒有收到回應       | 都留著，可以再按                                                                                                     | 既有的那一句                                            |

按「重新載入」才讀新的審核、從頭選。收起再打開而讀到的是新的審核時也一樣：先寫那一句與按鈕，選的留到他按下為止，不自己換掉。

## 最終例外池

- 標題 `最終例外池 · {n} 項待處置`（`Final exception pool · {n} pending`）；0 項時只剩標題與 `最終例外池已清空`，沒有表格
- 欄位：樣本 ID、標記員、審核員、爭議輸出類型、定案來源與理由、落入例外池時間、操作；「進入處置」是連結，單行
- 定案來源與理由寫 `{來源} · {理由}`，沒寫的是 `未填寫理由`
- 分頁列只在超過一頁時出現，寫 `共 {n} 項`
- 手機：「進入處置」在第一欄的樣本 ID 下面，最後一欄不出現；人名在表裡不斷行；樣本 ID 不在連字號斷行（`white-space: nowrap`，超長時才在任意處斷）

## 別處接上的字

| 哪裡               | 字                                                                                                                                                  |
| :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| 定稿卡、只能看的卡 | 規格 04-02 §定稿結果卡 第 9 條的四種依據                                                                                                            |
| 責任鏈             | `負責人裁定 A`、`負責人裁定 B`（規格 04-02 §定稿結果卡 第 4 條；英文 `Leader adjudication A`、`Leader adjudication B`）；展開的角色是「專案負責人」 |
| 流程抽屜           | 狀態軌的那一條線 `負責人裁定後`（`After leader ruling`），下面是 L7                                                                                 |
| 例外處置           | `負責人裁定（……） · 兩者皆非理由：{reason}`，規格 04-02 §例外處置畫面的外殼 第 7 條                                                                 |

## 畫面狀態

| 狀態       | 呈現                                                                                                                                                   |
| :--------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading    | 兩張卡各自的骨架，一則「載入中」；換頁時舊的留到新的回來                                                                                               |
| error      | 各自的卡片裡「重試」，用標記功能自己的 `WorkspaceLoadError`（`AW/workspace-load-error.tsx`，有重試中的樣子），另一張照常；整頁讀不到仍是任務詳情既有的 |
| empty      | 裁定：標題寫 0 項與說明，沒有單位；例外池：「最終例外池已清空」；草稿：L2                                                                              |
| 無權限     | 只有審核員角色：見上；讀到一半失去權限：這一頁既有的無權限畫面                                                                                         |
| 欄位被遮蔽 | 自己還沒送出的單位與列：「送出後顯示」，按鈕停用，旁邊那一句（Q2）                                                                                     |

## 要畫給維護者看的

兩塊本身在 #1513 的原型看過。沒看過的：

| #   | 畫面                                           | 中文                                                                                                             | 英文                                                                                                                                                               |
| :-- | :--------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1  | 到 #1258 為止的「標記進度」（Q9）              | `每位成員的進度之後開放，這裡先處理裁定與例外。`                                                                 | `Progress per member comes later. For now, handle rulings and exceptions here.`                                                                                    |
| L2  | 草稿時的「標記進度」（Q10）                    | `發布之後，這裡會列出要裁定與處置的項目。`                                                                       | `After publishing, items to rule on and handle are listed here.`                                                                                                   |
| L3  | 一次打開一個單位，最上面有題目（Q4、Q7、Q8）   | `原始文本`；`{n} 項待裁定`；`已選 {m} 項`                                                                        | 既有的字；`{n} awaiting a ruling`；`{m} chosen`                                                                                                                    |
| L4  | 兩塊各自的分頁列（Q3、Q11）                    | `共 {n} 個審核單位`；`共 {n} 項`                                                                                 | `{n} review units`；`{n} items`                                                                                                                                    |
| L5  | 確認時已經有能裁的仲裁者（Q12）                | `現在有仲裁者可以裁定「{unit}」，這次沒有存入。`                                                                 | `An arbiter can rule on {unit} now, so nothing was saved.`                                                                                                         |
| L6  | 裁定成功（Q13）                                | `已完成裁定：{unit}`                                                                                             | `Ruling recorded: {unit}`                                                                                                                                          |
| L7  | 流程抽屜：由負責人裁定而定稿（Q5、Q14）        | `負責人裁定後`；`此單位經由「修正或無法裁決」進入爭議，專案負責人裁定後定稿。`                                   | `After leader ruling`；`This unit entered a dispute through “Modified or cannot adjudicate” and was finalized after the project leader ruled on it.`               |
| L8  | 自己還沒送出（Q2、Q15）                        | `{type} · {n} 項，送出後顯示`；`先送出自己的標記，才能裁定這一筆`                                                | `{type} · {n} items, shown after you submit`（一項時 `1 item`）；`Submit your own annotation before ruling on this item`                                           |
| L9  | 手機：三個選項折行；「進入處置」在樣本 ID 下面 | 既有的字                                                                                                         | 既有的字                                                                                                                                                           |
| L10 | 關頁籤時設定與裁定只問一次（Q16）              | `放棄未儲存的變更？`；`設定有尚未儲存的變更；另有 {n} 個審核單位的裁定還沒確認：{units}。關閉後這些內容就沒了。` | `Discard unsaved changes?`；`Settings have unsaved changes. Review units with unconfirmed rulings: {n} ({units}). All of this will be lost if you close this tab.` |

## 版面與控制項對照

原型數值 2026-12-31 以 `node scripts/compare-prototype-impl.mjs openspec/changes/leader-rulings/style-map.json --prototype-only` 量到；沒有寫的字色是 `--color-ink`、字重 400、沒有底色與框。原型沒有畫的（收起的一列、題目的框、幾項待裁定、已選幾項、分頁列、草稿的樣子、手機的「進入處置」）照維護者看過的圖。

| 區塊         | 斷點 | 看得出對錯的預期                                                 | 原型數值                                                                                                                                                                                                  | 例外               |
| :----------- | :--- | :--------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------- |
| 兩張卡       | 全部 | 裁定在上、例外池在下，間距和成員管理的卡片相同                   | 12px 圓角、`--space-lg`、`--color-white` 底、1px `--color-border` 框；標題是襯線字、16px、700                                                                                                             | 無                 |
| 說明         | 全部 | 標題、說明、誰看得到理由依序；後者整塊只有一次                   | `--text-label`、`--color-text-soft`                                                                                                                                                                       | E1                 |
| 一個單位     | 桌機 | 單位之間一條線；三個選項同一排；選中的是成功色                   | 上方 1px `--color-border`、內距 `--space-md` 0；標題 14px、600；人名 `--text-label`、`--color-text-soft`                                                                                                  | E1                 |
| 一個單位     | 手機 | 三個選項折行；沒有水平捲動                                       | 同上                                                                                                                                                                                                      | E1                 |
| 一個爭議項   | 全部 | 依序是哪一項、審核員理由、理由欄、三個選項                       | 內距 10px 0；是哪一項 13px、600；理由 `--text-label`、`--color-text-soft`；理由欄 `--radius-md`、14px、8px 10px、1px `--color-border-control` 框；選項與「確認裁定」`.mini-btn` → `neutral-outline`、`xs` | E1、E2、E3、E5、E6 |
| 自己還沒送出 | 全部 | 按鈕停用，原因在旁邊                                             | 原因 `--text-label`、`--color-ink-muted`                                                                                                                                                                  | E4                 |
| 例外池的表   | 桌機 | 人名與「進入處置」都在一行裡                                     | 外框 `--radius-md`、1px `--color-border`；欄頭 11px、600、`--color-ink-muted`；一格 13px、12px 14px；「進入處置」是 `.mini-btn`                                                                           | 無                 |
| 例外池的表   | 手機 | 在自己的框裡橫向捲動；「進入處置」在第一欄、不捲就按得到、不換行 | 照 L9                                                                                                                                                                                                     | 無                 |
| 已清空       | 全部 | 卡片與標題還在，沒有表格                                         | `--radius-md`、13px、14px 內距、`--color-surface` 底、1px 虛線 `--color-border` 框、`--color-text-soft`                                                                                                   | E1                 |
| 題目的框     | 全部 | 桌機 5.5 行、手機 9.5 行；短的不留白                             | 照 L3、L9                                                                                                                                                                                                 | 無                 |

### selector 對照

- 對照檔：`style-map.json`，7 個畫面（1470 六個、375 一個）
- 網址裡的代號執行前換成自己造的任務：`OPEN_TASK` 正式標記、沒有仲裁者，第一個單位的第一項有審核員的理由；`TRIAL_TASK` 是試標；`OWED_TASK` 自己還沒送出第一個單位那一筆；`POOL_TASK` 例外池有一項
- 沿用原型的 `fep-resolve-link` 與 `RL/ruling-item.tsx` 既有的 `ws-arbitration-*`；原型沒有名稱、由這裡新定的：`leader-ruling-card`、`-subtitle`、`-open`、`-reviewer`、`-confirm`、`-own-first`，`final-exception-card`、`-subtitle`、`-empty`

### 已核可例外

都是審核員、仲裁與例外處置的畫面已經核可的同一種差異，或維護者看過的圖。前端畫出來之後（`tasks.md` 9.2）再逐項比一次。

| 編號 | 區塊                                                                     | 與原型的差異                                                                                                                     | 依據                                                                                                                                     |
| :--- | :----------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| E1   | 裁定的說明、審核員的姓名、審核員理由、誰看得到理由、例外池的說明、已清空 | 深色主題的字色：前端 `rgb(156 163 175)`（`--color-ink-muted`），原型 `rgb(161 161 170)`（`--color-text-soft`，已棄用）；淺色同值 | F6 取值通則                                                                                                                              |
| E2   | 是哪一項                                                                 | 字級 12px（`--text-label`），原型 13px                                                                                           | L3；`RL/ruling-item.tsx`（#1350）                                                                                                        |
| E3   | 理由欄                                                                   | 共用的 `UI/textarea.tsx`：12px 內距，原型 8px 10px                                                                               | [維護者 2026-12-29 的裁定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-8187488583)，和仲裁、例外處置同一個輸入框 |
| E4   | 確認裁定（停用）                                                         | 共用按鈕停用時用自己的底色與字色，原型是原本的底色與字色再變淡                                                                   | [維護者 2026-12-22 的裁定](https://github.com/label-suite/label-suite/issues/1164#issuecomment-7940685949)第 4 題                        |
| E5   | 選項（選了）                                                             | `success-soft`（成功色的淺底、框與字），原型是主色底白字                                                                         | L1、L3                                                                                                                                   |
| E6   | 一個爭議項                                                               | 第一項的上方也有 1px 的線                                                                                                        | L1、L3                                                                                                                                   |

選項與按鈕的高不同（前端至少 30px，原型 24px），腳本不量，依據同 E4。

### 待維護者確認

沒有。L1 到 L10 維護者看過才開工。

## 元件與 design token

只用既有的語意名稱，沒有新的 token。

## 響應式與 a11y

- 收起的一列是 `aria-expanded` 的按鈕，名稱含樣本、標記員、幾項與已選幾項；打開的單位是有名稱的一組，名稱是 `{樣本} · {標記員}`；裡面每一項也是一組
- 選項用 `aria-pressed`；理由欄連到「誰看得到理由」那一行
- 停用的「確認裁定」「進入處置」可以聚焦，聽得到原因
- 「進入處置」的名稱含樣本與標記員，不只是同樣的四個字

## 待決問題

Q3、Q4、Q5 要維護者看圖（L3 到 L7）；L1 請他確認中間這一段。
