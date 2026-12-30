# UI Design

change `final-exceptions`（issue #1517）的畫面設計：專案負責人的例外處置，與審核員那一側接上例外的結果。

依據：

- 規格 04-02 §最終例外池是最後一道出口、§例外處置畫面的外殼、§入口麵包屑的第三層、§定稿結果卡；規格 03-03 §最終例外池 第 12 條
- `system-analysis.md`、`api-contract.md`
- #1350 的 `ui-design.md` 與程式。**沒有寫到的都照它**
- 原型 `annotation/annotation-workspace` 的 `role=project_leader`，#1513 已改好並合併

只寫「§」的是規格 04-02。

## Prototype 對照

| 畫面             | 視圖                                                                  | 規格 04-02          |
| :--------------- | :-------------------------------------------------------------------- | :------------------ |
| 例外處置         | `annotation/annotation-workspace#state-exception-pool`                | §例外處置畫面的外殼 |
| 定稿卡、流程抽屜 | `annotation/annotation-workspace#role-reviewer`、`#modal-review-flow` | §定稿結果卡         |

重現方式都接在 `annotation/annotation-workspace.html?` 後面，以 `design/` 為根目錄開。`T010` 的共同參數是 `task_id=T010&sample_id=med-001&annotator_id=113450022`；沒有寫角色的是 `role=project_leader&run_type=official_run`：

| 看什麼                 | 參數                                                                                                | 再做什麼                                               |
| :--------------------- | :-------------------------------------------------------------------------------------------------- | :----------------------------------------------------- |
| 左欄、例外卡、四種處置 | `T010`，`sim_state=exceptions_many`                                                                 | 選其中一種處置；左欄不是開著的列用 `sample_id=med-002` |
| 已有一項排除           | `T010`，`sim_state=exception_excluded`                                                              | 無                                                     |
| 合不起來               | `task_id=T007&sample_id=entity-recognition-001&annotator_id=113450022&sim_state=exception_conflict` | 選「採用標記員答案」，按「確認處置」                   |
| 有變動（兩種）         | `T010`，`sim_state` 是 `exception_changed` 或 `entities_changed`                                    | 選一種處置，按「確認處置」                             |
| 只有關係的任務         | `task_id=T008&sample_id=rel-001&annotator_id=113450022&sim_state=exception_relation`                | 選「自訂答案」                                         |
| 試標那一行             | `T010`，`run_type=dry_run&sim_state=exceptions_many`                                                | 無                                                     |
| 定稿卡排除的那一列     | `T010`，`role=reviewer&reviewer_id=reviewer_chen&sim_state=finalized_excluded`                      | 無；自訂的依據換成 `sim_state=finalized_custom`        |

原型把同一個單位的項都排在一張卡，量的是第一項。

## 頁面與路由

| 路由                                                   | 頁面                                                   | 對應的規格          | 需要的角色 |
| :----------------------------------------------------- | :----------------------------------------------------- | :------------------ | :--------- |
| `/annotation/annotation-workspace?role=project_leader` | `AnnotationWorkspacePage`，第三種 `ExceptionWorkspace` | §例外處置畫面的外殼 | 專案負責人 |

- 參數：`task_id`、`role=project_leader`、`run_type`、`exception_id`。`exception_id` 是識別碼；缺了、不認得時開第一個開得了的，網址跟著換，不留瀏覽紀錄
- 頁籤是第三種（規格 07-02），小標籤「例外處置」；同一個任務和標記、審核的頁籤並存
- 回去的地方：任務詳情 `?task_id=…&tab=annotation-progress#final-exception-pool`。那個分頁由 #1258、那一塊由 #1259 做；做好之前落在它現在的樣子
- **沒有任何頁面連到這裡**，到 #1259 為止

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

由 `tasks.md` 1.4 先改成規劃。

| 節                                         | 異動 | 摘要                                              |
| :----------------------------------------- | :--- | :------------------------------------------------ |
| §路由，標記工作區                          | 修改 | `role=project_leader`、`exception_id`、第三種頁籤 |
| §頁面與功能元件，`AnnotationWorkspacePage` | 修改 | `ExceptionWorkspace` 與它的元件                   |

## 元件樹

`AW` 是 `frontend/src/features/annotation/annotation-workspace/`，`EX` 是 `AW/exception/`，`RV` 是 `AW/review/`，`UI` 是 `frontend/src/components/ui/`，`RL` 是 `frontend/src/components/ruling/`。

```text
ExceptionWorkspace               新建，放 frontend/src/pages/annotation-annotation-workspace/exception-workspace.tsx
└─ ExceptionView                 新建，放 EX/exception-view.tsx
   ├─ WorkspaceBreadcrumb        breadcrumb.md：改 AW/workspace-breadcrumb.tsx，第三種字與連結
   ├─ ExceptionColumn            設計系統無；新建，放 EX/exception-column.tsx；外殼沿用 AW/list-column.tsx，分組的樣子沿用 RV/unit-group.tsx
   ├─ SampleNavigation           沿用 AW/sample-navigation.tsx：上一項、下一項
   ├─ QuestionCard               沿用 AW/question-card.tsx
   ├─ ExceptionCard              card.md：沿用 UI/card.tsx；新建，放 EX/exception-card.tsx
   │  ├─ DisputeSides            設計系統無；新建，放 EX/dispute-sides.tsx；字沿用 RV/arbitration/side-words.tsx
   │  ├─ 四種處置                button.md：沿用 UI/button.tsx（`.mini-btn` → `neutral-outline`、`xs`；選中 → `success-soft`；排除 `.mini-btn-danger` → `error-soft`）
   │  ├─ CustomAnswer            新建，放 EX/custom-answer.tsx；作答沿用 AW/answering/output-controls.tsx
   │  ├─ RulingReason            input.md：沿用 RL/ruling-reason.tsx；下面是 RL/reason-audience-note.tsx
   │  ├─ LeavingRelations        沿用 RL/leaving-relations.tsx
   │  ├─ ExceptionSummary        設計系統無；新建，放 EX/exception-summary.tsx
   │  └─ 「確認處置」            button.md：沿用 UI/button.tsx（`neutral-outline`、`xs`）
   └─ GuidelineColumn            沿用 AW/guideline-column.tsx、guideline-drawer.tsx（Q2）
RuledCard、RuledRows             改 RV/arbitration/ruling-results.tsx、RL/ruled-rows.tsx：排除與自訂的列
FinalCard、ConflictChain         改 RV/final-card.tsx、conflict-chain.tsx：排除的項、例外的段
```

`RL/ruling-reason.tsx` 的提示字現在寫死「裁定理由（選填）」，改成由呼叫的人給。

| 不是元件的檔案                                     | 做什麼                                                                   |
| :------------------------------------------------- | :----------------------------------------------------------------------- |
| `frontend/src/lib/final-answer.ts`                 | 加排除一項與換掉整個輸出類型；沒有這兩種時結果不變                       |
| `frontend/src/lib/annotation-address.ts`           | 加例外處置的網址；`AnnotationRole` 不加值，標記清單仍只認兩種            |
| `EX/use-exceptions.ts`、`exception-reads.ts`       | 外框、清單、一項；換項、重讀                                             |
| `EX/unsaved-exceptions.ts`                         | 頁籤、任務、階段、哪一項一份：選的、理由、填到一半的自訂答案、看到第幾次 |
| `EX/send-resolution.ts`、`use-exception-submit.ts` | 確認、結果、去哪裡                                                       |

## 資料來源

| 區塊               | operationId                    | 快取鍵／失效時機                   |
| :----------------- | :----------------------------- | :--------------------------------- |
| 麵包屑、進度、設定 | `getExceptionWorkspace`        | 任務加階段；確認之後重讀           |
| 左欄               | `listExceptionItems`           | 同上                               |
| 題目與例外卡       | `getExceptionItem`             | 每次打開重讀；確認、`409` 之後重讀 |
| 確認處置           | `updateExceptionResolution`    | —                                  |
| 說明檔案           | `getReviewGuidelineFile`（Q2） | 同審核員                           |
| 只能看的卡、定稿卡 | `getReviewWorkspaceUnit`       | 不變                               |

## 例外處置

### 左欄

標題「最終例外池」、「待處置例外 {total} 項」。依資料分組，表頭是樣本編號、`{n} 項例外` 與摘要（取不到就沒有那一行）。每一項是一顆按鈕：標記員姓名、輸出類型的名稱、是哪一項、「待處置」。是哪一項和卡上的標題同一個寫法（`BODY「心房」(30, 32)`，評分只寫維度）；整個輸出類型一項的沒有。按鈕的名稱依這個順序唸出全部。沒有標記進度的狀態。

自己還沒送出這一筆的：那一組照列、照數，按鈕停用但可以聚焦，不寫是哪一項，下方寫 `先送出自己的標記，才能處置這一筆`；上一項、下一項跳過它；`Alt + ←`、`Alt + →` 按的是同樣的兩顆。

手機沒有左欄、沒有抽屜，也不多一條固定列：只有導覽列的「上一項」「下一項」，和審核員相同。`SampleNavigation` 的這兩個字由呼叫的人給，不給時是「上一筆」「下一筆」。

### 中間

題目的文字只出現一次，和審核員修正時相同（`questionParts`）：用現在畫面上的作答控制項去問，自訂的那一個自己帶著文字時，題目卡不放文字；沒有展開自訂時照放。

**四顆處置不跳**：題目卡離開或回來、作答控制項展開或收起，都在同一次畫面更新裡補回來（新建 `EX/use-steady-choices.ts`）：更新前記下四顆處置離視窗頂端多遠，更新後、畫出來之前捲動同樣的差。捲不動的那一段（題目卡離開而頁面本來就在最上面，或收起後頁面變短）在那一頭留空，換到別的項時才拿掉；不用動畫，焦點留在按下的那一顆。

題目在上，下面**一張卡、一項**（原型把同一個單位的都排在一起，見 [§要畫給維護者看的](#要畫給維護者看的) V4）。由上而下：

1. 「例外池收尾」與說明
2. 是哪一項；這個單位還有兩項以上時，下面是 `這個審核單位還有 {n} 項待處置（含這一項）。`，只剩這一項時沒有；`標記員：{a} · 審核員：{b}`；A、B 兩行；審核員的理由（通過但改過答案的沒有這一行）；`仲裁者：{arbiter} · 兩者皆非理由：{reason}`
3. 四顆處置。試標沒有「自訂答案」；同一類型有一項排除時也沒有，原處寫原因
4. 自訂答案（選了才展開）、理由欄與試標的那一行
5. 會一起不列入的關係（自訂的關係改標在自己的那一列，不寫這一行；全部不列入時另寫一句，見 V12）、彙整、「確認處置」

- 選了哪一顆用按下的狀態與成功色；排除用錯誤色的框。沒選時「確認處置」停用；理由空白不影響
- 彙整：`尚未選擇最終處置` → `已選擇：{action}，定稿值：{value}`；自訂答案還沒填好時沒有定稿值；排除沒有定稿值。定稿值是真正會存下的：會不列入的關係不在裡面，跟著實體時是「無法判定」，一筆都不剩時是「（無）」。自訂答案另列會一併收尾與會被取代的
- **自訂答案**：那一種輸出類型的作答控制項，空白。換到別的處置就收起，填的還在
- **關係的自訂答案**：用只有關係的那一個控制項，實體是平台給的（`connectableEntities`）、只能看；只有關係的「無法判定」。任務也有實體時列出它們；只有關係的任務和標記員的畫面相同，只在文字上標出、沒有實體清單
- 一個可以連的都沒有：還有實體沒定案時是 V7，其他是標記員的那一句
- 沒有自動儲存、儲存草稿、送出標記與送出審核；`Ctrl/Cmd + S` 只攔下。`Ctrl/Cmd + Enter` 沒有作用：確認不能復原，只有按鈕

### 寫入的結果

| 結果                           | 畫面                                                                         | 通知                                          |
| :----------------------------- | :--------------------------------------------------------------------------- | :-------------------------------------------- |
| 成立，還有開得了的             | 換到下一項，焦點到那一項的標題                                               | `success`「已完成處置」                       |
| 成立，沒有了                   | 回任務詳情的最終例外池                                                       | 同上                                          |
| 成立，剩下的都是自己還沒送出的 | 同上                                                                         | 同上，再加 `先送出自己的標記，才能處置這一筆` |
| 已經有變動                     | 留在原地，選的與寫的都在；「確認處置」停用，旁邊是 V8 的那一句與「重新載入」 | `error`，S357 (1) 的那一句                    |
| 用到的實體變了                 | 自動換成現在的關係與實體，選的、拉的與理由都在                               | `error`，S357 (2) 的那一句                    |
| 合不起來                       | 那一句寫在四顆處置下面                                                       | —                                             |
| 自訂答案不合法                 | 錯在哪裡照作答控制項現有的寫法                                               | `warning`                                     |
| 自己還沒送出同一筆             | 回任務詳情並說明                                                             | `先送出自己的標記，才能處置這一筆`            |
| 開到已經處置過的               | 換到另一項                                                                   | `info`，V5                                    |
| 一項都沒有                     | 回任務詳情的最終例外池                                                       | `info`，V6；#1259 之後不通知，由那一塊寫      |
| 沒有收到回應                   | 都留著，可以再按                                                             | 既有的那一句                                  |

「重新載入」之後那一項還在就保留理由、處置重新選；已經處置過就照 V5。

## 審核員那一側

- 只能看的卡：項數扣掉收尾過的；排除的寫「排除於資料集」，自訂的寫整份答案，依據是「例外池採用……」
- 定稿卡：最終結果裡被排除的項寫 `排除於資料集`；依據三種；責任鏈接「例外收尾（{處置}）」，展開有「專案負責人」、姓名與時間；抽屜標例外那一條路
- 左欄、清單與橫幅不變

## 畫面狀態

| 狀態       | 呈現                                                                                                                                                                                                                 |
| :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading    | 同審核員的工作區：左欄與中間各自的骨架                                                                                                                                                                               |
| error      | 外框讀不到是整頁、一項讀不到只有中間，都有「重試」，同審核員。左欄讀不到，或清單變短後找不到目前這一項的位置時，左欄寫「清單載入失敗」；手機沒有左欄，同一句與「重試」接在「上一項」「下一項」下面，捲動時留在畫面上 |
| empty      | 不停在空畫面，見 V6                                                                                                                                                                                                  |
| 無權限     | 不是專案負責人：「找不到這個任務」；平台關掉那一格：無權限畫面。都同審核員的工作區                                                                                                                                   |
| 欄位被遮蔽 | 審核員「無法裁決」之前改過的不在回應裡，B 只寫「無法裁決」                                                                                                                                                           |

## 字面

規格與原型都有的照規格，不重抄（§例外處置畫面的外殼 第 7、8 條；§最終例外池 第 11 條）。原型有、規格沒有的照原型：左欄的 `{n} 項例外`（`{n} exceptions`）、`待處置`（`Awaiting disposition`）與三句讀螢幕的字。新的字見下一節。

## 要畫給維護者看的

| #   | 畫面                                                        | 為什麼要看                                                                                                          | 中文                                                                                                  | 英文                                                                                                                                     |
| :-- | :---------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| V1  | 用到的實體在別的視窗變動（#1350 N4）                        | Q128 是主 session 裁定的                                                                                            | `用到的實體在你開啟之後有變動，這次沒有存入。清單已經更新，請看過再確認一次。`                        | `The entities used here changed after you opened this, so nothing was saved. The list is up to date now; check it and confirm again.`    |
| V2  | 三個人都寫姓名，同名加短碼（N5）                            | 03-03 Q134 同上                                                                                                     | `標記員：王小明 · 審核員：陳怡`；`仲裁者：李雅婷 · 兩者皆非理由：兩邊的範圍都不對`                    | `Annotator: 王小明 · Reviewer: 陳怡`；`Arbiter: 李雅婷 · Rejected because: 兩邊的範圍都不對`                                             |
| V3  | 右欄有「說明與檔案」（N6，Q2）                              | 規格沒有寫；原型有                                                                                                  | 既有的字                                                                                              | 既有的字                                                                                                                                 |
| V4  | 一次只有一項                                                | 規格這樣寫，原型把同一個單位的都排在一起                                                                            | 既有的字                                                                                              | 既有的字                                                                                                                                 |
| V5  | 開到已經處置過的那一項（Q3、Q10）                           | 新的字；一般訊息（藍色）                                                                                            | `這一項已經處置過了，換到另一項。`                                                                    | `This exception was already handled. Here is another one.`                                                                               |
| V6  | 進來時例外池是空的，或最後一項被別人處置掉（Q3、Q11）       | 新的行為：回任務詳情；一般訊息（藍色）。那一塊與它的空表格都由 #1259 做，在那之前不畫；之後改由那一塊寫，只出現一次 | `最終例外池已清空`                                                                                    | `Final exception pool is empty`                                                                                                          |
| V7  | 關係的自訂答案，沒有定案的實體可用（Q6）                    | 新的字；現有的那一句是給標記員的                                                                                    | `還沒有定案的實體可以連。請先處置實體辨識的項目，或勾選「無法判定 (Bypass)」。`                       | `There are no settled entities to connect yet. Handle the entity items first, or tick “Unable to determine (Bypass)”.`                   |
| V8  | 已經有變動之後的「重新載入」（Q12）                         | 規格的句子要他重新載入，原型沒有按鈕                                                                                | `重新載入`；旁邊 `內容有變動，重新載入後再確認。`                                                     | `Reload`；`Something changed. Reload before you confirm.`                                                                                |
| V9  | 左欄裡自己還沒送出的那幾項（Q13）                           | 給專案負責人自己的一句                                                                                              | `先送出自己的標記，才能處置這一筆`                                                                    | `Submit your own annotation before handling this item`                                                                                   |
| V10 | 手機：只有「上一項」「下一項」，四顆處置一行一顆（Q8、Q14） | 原型沒有畫                                                                                                          | `上一項`、`下一項`                                                                                    | `Previous exception`、`Next exception`                                                                                                   |
| V11 | 只有關係的任務，自訂答案（A11）                             | 原型沒有畫                                                                                                          | 既有的字：資料集的實體標在文字上，三元組是空的                                                        | 既有的字                                                                                                                                 |
| V12 | 自訂的關係會不列入（Q9）                                    | 新的呈現；第二句是新的字                                                                                            | 那一列 `用到的實體不在最終答案裡，一起不列入`；全部時 `關係識別的最終答案會是空的。`，定稿值 `（無）` | `left out because an entity it uses is not in the final answer`；`The final answer for Relation Identification will be empty.`，`(none)` |
| V13 | 左欄與卡上看得出是哪一項、還有幾項（Q7）                    | 新的呈現與新的字                                                                                                    | `BODY「心房」(30, 32)`；`這個審核單位還有 2 項待處置（含這一項）。`                                   | 同左；`2 exceptions left in this review unit, including this one.`                                                                       |

V7 的「實體辨識」換成那個任務設定的名稱。其他沒有新的畫面：定稿卡與只能看的卡在 #1350 看過的樣子上多幾列字，原型已經有。

## 版面與控制項對照

原型數值 2026-12-30 以 `node scripts/compare-prototype-impl.mjs openspec/changes/final-exceptions/style-map.json --prototype-only` 量到；沒有寫的字色是 `--color-ink`、字重 400、沒有底色與框。原型沒有畫的（「還有幾項」、是哪一項的那一行、「重新載入」、手機的排法）照維護者看過的圖。

| 區塊       | 斷點 | 看得出對錯的預期                                                                                                 | 原型數值                                                                                                                                                                                                                                                                                         | 例外   |
| :--------- | :--- | :--------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 三欄       | 桌機 | 左欄、中間、右欄的寬度和審核員的工作區相同                                                                       | 不量                                                                                                                                                                                                                                                                                             | 無     |
| 左欄       | 桌機 | 一組一個表頭；「待處置」有文字，不只顏色；同一位標記員同一種輸出類型的幾列分得出來。手機沒有左欄，也沒有多一條列 | 標題 `--text-label`、700、次要色；一列 `--radius-md`、10px 12px，開著的 `--color-primary-soft-bg` 底與 20% 主色的框；序號全圓角、700；標記員與輸出類型 600；「待處置」600、`--color-warning`                                                                                                     | E1、E2 |
| 例外卡     | 桌機 | 四顆處置同一排，放不下就折行                                                                                     | 卡片 `--radius-lg`、`--space-lg`、`--color-white` 底、1px `--color-border` 框；標題 `--text-caption`、600；一項上方 1px `--color-border`、內距 10px 0；是哪一項 `--text-label`、600；兩邊的值 `--text-label`；說明、當事人與仲裁者 `--text-label`、`--color-text-soft`                           | E1     |
| 例外卡     | 手機 | 一行一顆；「確認處置」不蓋住內容，沒有水平捲動                                                                   | 同上                                                                                                                                                                                                                                                                                             | E1     |
| 還有幾項   | 全部 | 在說明下面、那一項的分隔線上面                                                                                   | 圖：`--radius-md`、`--text-meta`、8px 12px、`--color-info-bg` 底、1px `--color-info-border` 框、`--color-ink` 字                                                                                                                                                                                 | 無     |
| 四種處置   | 全部 | 選中的是成功色，換選時前一顆回到中性；排除是錯誤色，選中時底色不變而多一圈 1px 的框                              | 沒選 `.mini-btn` → `neutral-outline`、`xs`：`--radius-md`、`--text-label`、600、0 10px、`--color-white` 底、1px `--color-border` 框；選中 → `success-soft`；排除 `.mini-btn-danger` → `error-soft`：`--color-error-bg` 底、`--color-error-border` 框、`--color-error` 字，選了與沒選的這幾樣相同 | 無     |
| 自訂答案   | 全部 | 在四顆處置與理由欄之間；收起時沒有留白                                                                           | 外框沒有內距、底色與框                                                                                                                                                                                                                                                                           | 無     |
| 處置理由   | 全部 | 和裁定理由是同一種輸入框，佔滿那一項的寬                                                                         | `--radius-md`、16px、12px 16px、`--color-surface` 底、1px `--color-border-control` 框                                                                                                                                                                                                            | E3     |
| 彙整、確認 | 全部 | 彙整在「確認處置」正上方，一種資訊一行                                                                           | 彙整 `--text-label`、`--color-text-soft`；「確認處置」和沒選的處置相同，停用時變淡                                                                                                                                                                                                               | E1、E4 |
| 說明的幾行 | 全部 | 不提供自訂答案的原因與合不起來的那一句都在四顆處置下面；試標那一行在理由欄下面                                   | 都是 `--text-label`；原因 `--color-text-soft`、合不起來 `--color-error`、試標 `--color-ink-muted`                                                                                                                                                                                                | E1     |
| 定稿卡     | 全部 | 排除的項在「最終結果」裡，和其他結果同一種樣子，各自一列                                                         | 一列、依據與歷程 `--text-label`；依據上方 `--space-sm`；歷程 `--radius-sm`                                                                                                                                                                                                                       | 無     |

### selector 對照

- 對照檔：`style-map.json`，17 個畫面（8 種狀態，1470 與 390 各一；左欄不是開著的列只有 1470）
- 網址裡的代號執行前換成自己造的那一筆：`OPEN_*` 是正式標記、同一個單位三項待處置，左欄另有不是開著的列；`EXCLUDED_*` 同一種輸出類型已有一項排除；`CLASH_*` 採用標記員答案會和已定案的重疊；`TRIAL_*` 是試標；`SETTLED_*` 是有一項排除而定稿的單位，以審核員登入
- 前端沿用原型的 `data-testid`：`ws-exception-pool` 開頭的，與左欄的 `ws-exception-queue-item`、`-output`、`-status`、`ws-exception-sample-group-id`、`-count`、`-snippet`。合不起來與試標那一行是共用的 `ws-ruling-conflict`、`ws-arbitration-reason-visible`
- 原型沒有名稱、由這裡新定的兩個：`ws-exception-pool-note`、`ws-exception-pool-item-name`

### 已核可例外

都是審核員與仲裁的畫面已經核可的同一種差異，這裡沒有新的一種。

| 編號 | 區塊                                                                                                                                                                                                                                                                                               | 與原型的差異                                                                                                                                               | 依據                                                                                                                                          |
| :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| E1   | 左欄的標題、分組的摘要、進度、例外卡的說明、兩位當事人、仲裁者與理由、彙整（沒選）、進度（手機）、例外卡的說明（手機）、兩位當事人（手機）、仲裁者與理由（手機）、彙整（沒選）（手機）、左欄的序號（其他）、彙整（已選）、彙整（已選）（手機）、不提供自訂答案的原因、不提供自訂答案的原因（手機） | 深色主題的字色：前端 `rgb(156 163 175)`（`--color-ink-muted`），原型 `rgb(161 161 170)`（`--color-text-soft`，已棄用）；淺色同值                           | F6 取值通則                                                                                                                                   |
| E2   | 分組的摘要、左欄的序號（開著的）、左欄的標記員、左欄的序號（其他）                                                                                                                                                                                                                                 | 字級 12px（`--text-label`），原型 11px                                                                                                                     | F6 取值通則                                                                                                                                   |
| E3   | 處置理由、處置理由（手機）                                                                                                                                                                                                                                                                         | 共用的 `UI/textarea.tsx`：14px、12px 內距、`--color-white` 底；原型 16px、12px 16px、頁面的底色                                                            | [維護者 2026-12-29 的裁定](https://github.com/label-suite/label-suite/issues/1258#issuecomment-8187488583)第 4 點：輸入框用產品全站共用的樣子 |
| E4   | 確認處置（停用）、確認處置（停用）（手機）                                                                                                                                                                                                                                                         | 共用按鈕停用時用自己的底色與字色：底 `rgb(248 250 252)`、深色 `rgb(31 31 40)`，字 `rgb(94 107 127)`、深色 `rgb(156 163 175)`；原型是原本的底色與字色再變淡 | [維護者 2026-12-22 的裁定](https://github.com/label-suite/label-suite/issues/1164#issuecomment-7940685949)第 4 題：共用按鈕接受現狀           |

處置與「確認處置」的高不同（前端至少 30px，原型 24px），腳本不量：[維護者 2026-12-22 的裁定](https://github.com/label-suite/label-suite/issues/1164#issuecomment-7940685949)第 4 題，共用按鈕接受現狀；給他看的圖已經是 30px。

### 待維護者確認

沒有。V1 到 V13 維護者 2026-12-30 看過並同意。

## 元件與 design token

只用既有的語意名稱，和 #1350 相同；沒有新的 token。

## 響應式與 a11y

- 四顆處置是一組，名稱是那一項的標題；用 `aria-pressed`
- 彙整與會不列入的關係是 `status`；合不起來與有變動是 `alert`，並和處置相連
- 左欄每一項的名稱說得出標記員、輸出類型與狀態；停用的聽得到原因
- 換項之後焦點到那一項的標題；確認後也是

## 給後面的單

| 單    | 拿到什麼                                                                       |
| :---- | :----------------------------------------------------------------------------- |
| #1259 | 例外處置的網址函式；`RL/ruling-reason.tsx` 的提示字可以自己給；S268 的兩種寫法 |
| #1351 | 右欄的第二個頁籤，專案負責人也有位置                                           |

## 待決問題

Q2、Q3、Q6 要維護者看圖（V3、V5、V6、V7），Q7 到 Q16 的字與畫面也在圖上；V4 請他確認照規格。
