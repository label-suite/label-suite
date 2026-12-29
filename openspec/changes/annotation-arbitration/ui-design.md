# UI Design

change `annotation-arbitration`（issue #1350）的畫面設計：仲裁版面、裁定之後只能看的樣子、定稿卡的後三段，以及最終例外處置畫面（標「乙」）。

依據：

- 規格 04-02 §仲裁版面、§最終例外池是最後一道出口、§例外處置畫面的外殼、§審核單位脈絡橫幅、§兩種情況下整張審核卡換成別的東西；規格 04-01 §每列的動作、§沒有可處理的審核單位。以 2026-12-29 的 `main`（含 #1514）對過
- 維護者 2026-12-29 看過的[爭議與仲裁的畫面](https://claude.ai/artifact/JyqHUsiVH4ErjYuf6ZNkN6)與同日「都照建議」的六處（#1350 的留言）
- `system-analysis.md`、`api-contract.md`
- #1229 的 `ui-design.md` 與程式。**沒有寫到的都照它們**

原型已由 #1513 改好並合併（2026-12-29），含六處與關係的那幾句。

**範圍**（2026-12-29，`clarification.md` Q2）：本單只做仲裁（甲）。標「乙」的是最終例外池，**留在這裡給 [#1517](https://github.com/label-suite/label-suite/issues/1517) 帶走**，本單不做；`specs/`、`design.md`、`tasks.md` 只寫甲。

只寫「§」的是規格 04-02。

## Prototype 對照

| 畫面                   | 視圖                                                                  | 規格 04-02           |
| :--------------------- | :-------------------------------------------------------------------- | :------------------- |
| 仲裁版面、擋下、只能看 | `annotation/annotation-workspace#state-arbitration`                   | §仲裁版面            |
| 例外處置（乙）         | `annotation/annotation-workspace#state-exception-pool`                | §例外處置畫面的外殼  |
| 定稿卡、橫幅、流程抽屜 | `annotation/annotation-workspace#role-reviewer`、`#modal-review-flow` | §定稿結果卡          |
| 權限說明               | `admin/role-settings`                                                 | 規格 06-02 §權限鍵   |
| 仲裁者清單的說明       | `task-management/task-detail` 的設定分頁                              | 規格 03-03 §審核設定 |

重現用的網址參數由 `tasks.md` 1.7 寫。

## 頁面與路由

| 路由                                                         | 頁面                      | 對應的規格            | 需要的角色 |
| :----------------------------------------------------------- | :------------------------ | :-------------------- | :--------- |
| `/annotation/annotation-workspace?role=reviewer`（不變）     | `AnnotationWorkspacePage` | §仲裁版面             | 審核員     |
| `/annotation/annotation-workspace?role=project_leader`（乙） | 同一頁，另一個版面        | §例外處置畫面的外殼   | 專案負責人 |
| `/admin/role-settings`、任務詳情的設定分頁                   | 不變                      | 06-02-S86、03-03-S144 | 不變       |

乙的網址是 `task_id`、`role=project_leader`、`run_type`、`exception_id`。`exception_id` 是識別碼，不含內容；缺了就開清單第一個開得了的。頁籤是自己的一種（規格 07-02 §開啟頁籤與去重），小標籤「例外處置」已有。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

由 `tasks.md` 1.4 先寫進去並標為規劃。

| 節                                         | 異動 | 摘要                                                |
| :----------------------------------------- | :--- | :-------------------------------------------------- |
| §路由，標記工作區                          | 修改 | `role=project_leader` 與 `exception_id`；頁籤第三種 |
| §頁面與功能元件，`AnnotationWorkspacePage` | 修改 | 仲裁、只能看、例外處置                              |

## 元件樹

`AW` 是 `frontend/src/features/annotation/annotation-workspace/`，`RV` 是 `AW/review/`，`UI` 是 `frontend/src/components/ui/`，`RL` 是 `frontend/src/components/ruling/`。

```text
ReviewUnit                       改 RV/review-unit.tsx
├─ UnitContext                   改 RV/unit-context.tsx：狀態多一句
├─ ReviewStatusTrack             review-status-track.md：沿用 RV/review-status-track.tsx；仲裁、例外兩條路已經畫好
├─ ArbitrationCard               card.md：沿用 UI/card.tsx；新建，放 RV/arbitration/arbitration-card.tsx
│  ├─ ReasonAudienceNote         設計系統無；新建，放 RL/reason-audience-note.tsx（試標那一行，一張卡一次）
│  ├─ ResultRows                 沿用 RV/result-rows.tsx 的 `AnswerRows`（標記員答案的摘要）
│  ├─ RulingItem × n             設計系統無；新建，放 RL/ruling-item.tsx
│  │  ├─ 三個選項                button.md：沿用 UI/button.tsx（原型 `.mini-btn` → `neutral-outline`、`xs`；選中 `.mini-btn-active-approve` → `success-soft`）
│  │  └─ 理由                    input.md：沿用 UI/textarea.tsx；新建，放 RL/ruling-reason.tsx（500 字的提示同審核理由）
│  └─ LeavingRelations           設計系統無；新建，放 RL/leaving-relations.tsx（哪些關係會一起不列入）
├─ RuledCard                     card.md：沿用 UI/card.tsx；新建，放 RV/arbitration/ruled-card.tsx（只能看）
│  └─ RuledRows                  沿用 RV/result-rows.tsx；新建，放 RL/ruled-rows.tsx（逐項的結果）
├─ SubmittedReviewCard           改 RV/submitted-review-card.tsx：有票時換成說明，下面放 RuledRows
├─ FinalCard                     改 RV/final-card.tsx：最終結果改讀平台的，加「定稿依據」
│  └─ ConflictChain × n          改 RV/conflict-chain.tsx：仲裁、例外的段；一起不列入的關係各一列
└─ ActionRow                     沿用 AW/submission/action-row.tsx；「送出仲裁」（原型 `.btn-cta` → `cta`、`md`）

ExceptionView（乙）              新建，放 AW/exception/exception-view.tsx
├─ WorkspaceBreadcrumb           breadcrumb.md：改 AW/workspace-breadcrumb.tsx，第三種字
├─ ExceptionColumn               設計系統無；新建，放 AW/exception/exception-column.tsx，外殼沿用 AW/list-column.tsx
├─ QuestionCard                  沿用 AW/question-card.tsx
└─ ExceptionCard                 card.md：沿用 UI/card.tsx；新建，放 AW/exception/exception-card.tsx
   ├─ 四種處置                   button.md：沿用 UI/button.tsx；排除是 `.mini-btn-danger` → `error-soft`、`xs`
   ├─ CustomAnswer               新建，放 AW/exception/custom-answer.tsx；作答控制項沿用 frontend/src/components/answer-controls/
   ├─ RulingReason、LeavingRelations   沿用 RL/
   ├─ ExceptionSummary           新建，放 AW/exception/exception-summary.tsx
   └─ 「確認處置」               button.md：沿用 UI/button.tsx（`neutral-outline`、`xs`）
```

`RL/` 放 `components/`：同樣的裁定列 #1259 在任務詳情也要用，兩個 feature（F5）。答案的文字由呼叫的人傳進去，`RL/` 不讀工作區的東西。

| 不是元件的檔案                                                                        | 做什麼                                                                                                                     |
| :------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/lib/final-answer.ts`                                                    | 新建，純函式：合不合得起來、哪些關係會不列入、最後的答案。和平台跑同一份 `backend/tests/contracts/final_answer_cases.json` |
| `RV/arbitration/send-arbitration.ts`、`use-arbitration-submit.ts`                     | 新建，照 `send-review.ts`、`use-review-submit.ts`                                                                          |
| `RV/arbitration/unsaved-rulings.ts`                                                   | 新建。頁籤、任務、階段、單位一份；記住開啟時的 `reviewRevision`                                                            |
| `AW/exception/unsaved-exceptions.ts`、`send-resolution.ts`、`use-exceptions.ts`（乙） | 新建                                                                                                                       |
| `RV/unsaved-reviews.ts` 的關閉視窗                                                    | 多收裁定與例外；列名稱的規則同一份                                                                                         |

## 資料來源

| 區塊                       | operationId                 | 快取鍵／失效時機                                         |
| :------------------------- | :-------------------------- | :------------------------------------------------------- |
| 仲裁卡、只能看的卡、定稿卡 | `getReviewWorkspaceUnit`    | 同 #1228；送出或被拒絕之後重讀這一個                     |
| 送出仲裁                   | `updateReviewArbitration`   | 成立後：左欄那一列的狀態立刻改，外框、左欄與清單背景重讀 |
| 例外的外框（乙）           | `getExceptionWorkspace`     | 確認之後重讀                                             |
| 例外的左欄（乙）           | `listExceptionItems`        | 同上                                                     |
| 一項例外（乙）             | `getExceptionItem`          | 每次打開重讀；`EXCEPTION_ENTITIES_CHANGED` 時重讀        |
| 確認處置（乙）             | `updateExceptionResolution` | —                                                        |

## 仲裁版面

由上而下：標題與說明、試標那一行、標記員答案的摘要（唯讀）、逐項的爭議、會一起不列入的關係。操作列只有「送出仲裁」。

- 每一項：類型與那一項的名稱、審核員的理由（通過但改過答案的沒有這一行）、理由欄、三個選項。選項的值照 `AnswerText`，長的折行
- 沒有標那一項的那一側寫「不標這一項」
- **按得下去才擋**：沒選完用 `warning` 通知，焦點到第一個沒選的；合不起來在那幾項下面各寫一句，焦點到第一項。改了選擇，那幾句就消失
- 會一起不列入的關係在送出鈕上方，隨選擇立刻變；沒有就不出現。它是 `status`，不是警告，不擋送出
- 快捷鍵：`Ctrl/Cmd + Enter` 等於「送出仲裁」；`A`、`B` 沒有作用
- 沒送出的選擇與理由換單位留著；審核改過之後，留著的在重新載入時丟掉

### 寫入的結果

| 結果               | 畫面                                     | 通知                    |
| :----------------- | :--------------------------------------- | :---------------------- |
| 成立，定稿         | 停在原單位，換成定稿卡，焦點到標題       | `success`「仲裁已送出」 |
| 成立，有兩者皆非   | 換到下一個可處理的；沒有就回清單並說明   | 同上                    |
| 別人已經裁定       | 換成定稿卡或只能看的卡                   | `error`，S474 的那一句  |
| 審核剛改過         | 留在原單位，選的還在；已定稿就換成定稿卡 | `error`，S475 的那一句  |
| 不再有資格         | 重讀，照新的分支畫                       | —                       |
| 自己還沒送出同一筆 | 回清單並說明                             | —                       |
| 衝突但沒有變       | 自動再送一次                             | —                       |
| 沒有收到回應       | 內容留著，可以再按                       | #1229 的那一句          |

## 裁定之後

- **只能看的卡**：上方一句「這個單位已經裁定，還有 {n} 項等專案負責人處置。」，下面逐項：定案值加依據，或「兩者皆非，等專案負責人處置」。有資格的人與裁定過的人看到它
- **原審核員**：自己送出的那一張，按鈕換成「這個單位已有仲裁票，無法再修改你的審核。」，下面是同樣的逐項
- **別的審核員**：沿用「未指派給你」的說明，下面是同樣的逐項（N1，見[§之後才給維護者看的](#之後才給維護者看的)）
- **標記過它的仲裁者**：標題不變，說明換成「你標記過這個單位，不能仲裁。」
- **橫幅**：還有例外項時寫「爭議中 · 未定稿，待專案負責人處置」，顏色不變。左欄與清單的字不變

## 定稿卡

- 現在的卡只在 `route` 是 `direct` 或 `revised` 時寫最終結果（#1229）；改成 `finalCard.results`，`arbitration` 也寫，不認得的路線仍然不寫。排除的寫「排除於資料集」，全部不見的寫「（無）」
- 有 `basis` 才有「定稿依據」，出現過的各一次
- 責任鏈接上「仲裁 A」「仲裁 B」「仲裁 兩者皆非」「例外收尾（{處置}）」；展開仍是角色、姓名與時間，沒有理由
- 一起不列入的關係各一列；連帶「無法判定」只有一列
- 流程抽屜與狀態軌：`arbitration`、`exception` 兩條路 #1228 已經畫好

## 例外處置

（乙）

- **左欄**：標題「最終例外池」與「待處置例外 {total} 項」；依資料分組，表頭是識別碼、項數與摘要；每一項一顆按鈕，寫標記員、輸出類型與「待處置」。自己還沒送出同一筆的，按鈕停用並寫「先送出自己的標記，才能審核這一筆」
- **中間**：題目，下面是一張卡：是哪一項、兩位當事人、兩邊的值、審核員的理由、裁定者與理由、四種處置、自訂答案、理由、會一起不列入的關係、彙整、「確認處置」
- **先選再確認**。沒選時「確認處置」停用；理由是空的不影響。換處置不清掉理由
- **自訂答案**只在正式標記出現，展開是空白的。關係：實體只能看，不能刪、改、加，只有關係自己的「無法判定」
- 已經有一項排除時沒有「自訂答案」，原處寫原因
- 確認之後換到下一項；沒有了就回任務詳情的最終例外池
- 沒有自動儲存的狀態、儲存草稿、送出標記與送出審核；上一項、下一項走的是例外項
- 右欄是「說明與檔案」，和審核員相同，沒有先讀說明的門檻；「操作紀錄」由 #1351 加（見 N6）

## 畫面狀態

| 狀態       | 呈現                                                                         |
| :--------- | :--------------------------------------------------------------------------- |
| loading    | 仲裁：同 #1228 的單位。例外：左欄與中間各自的骨架，形狀同審核員的工作區      |
| error      | 讀不到同 #1228。送不出去見[§寫入的結果](#寫入的結果)                         |
| empty      | 例外池是空的：不停在空畫面，回任務詳情的最終例外池                           |
| 無權限     | 不是專案負責人用網址進來：同既有的無權限畫面。審核員沒有資格：落在自己的分支 |
| 欄位被遮蔽 | 別人的理由不在回應裡，畫面不寫；不能說是哪一項的，只寫輸出類型               |

## 字面

規格逐字寫定的（§仲裁版面 第 17、19 到 22 條，§例外處置畫面的外殼 第 7、8 條，§跨回合 第 5 條，§審核單位脈絡橫幅 第 3 條，§兩種情況 第 7 條）照規格，不重抄。原型有而規格沒有的：

| 位置           | 中文                                | 英文                                              |
| :------------- | :---------------------------------- | :------------------------------------------------ |
| 摘要的標題     | 標記內容（唯讀）                    | Annotation (read-only)                            |
| 按鈕           | 送出仲裁                            | Submit arbitration                                |
| 送出成功       | 仲裁已送出                          | Arbitration submitted                             |
| 責任鏈         | 仲裁 {choice}；例外收尾（{action}） | Arbitrated {choice}；Exception settled ({action}) |
| 左欄標題（乙） | 最終例外池                          | Final exception pool                              |

改既有的字：`admin.json` 的「裁定爭議」說明（S86）、`taskDetail.json` 的仲裁者清單說明（03-03-S144），中英文各一。

## 版面與控制項對照

預期照維護者看過的畫面。**數值與 `style-map.json` 由 `tasks.md` 1.7 量**：原型已合併，在前端開工之前量好，前端照它做，9.4 再比一次。

| 區塊           | 斷點 | 看得出對錯的預期                                                                                   |
| :------------- | :--- | :------------------------------------------------------------------------------------------------- |
| 仲裁卡         | 桌機 | 三個選項在同一排，放不下就折行，不撐寬卡片；理由欄在選項上面；選中的那一顆是成功色，另外兩顆是中性 |
| 仲裁卡         | 手機 | 選項一行一顆也看得完整；「送出仲裁」留在下方固定的操作列                                           |
| 合不起來       | 全部 | 錯誤色的一句在那一項的選項下面；沒有整張卡的紅框                                                   |
| 只能看的卡     | 全部 | 上方是資訊色的框；逐項之間有分隔線；沒有任何按鈕                                                   |
| 橫幅           | 全部 | 錯誤色，字比原本長，手機折行不被切掉                                                               |
| 例外處置（乙） | 桌機 | 三欄；「排除於資料集」是錯誤色的樣式，其他三顆中性；彙整在確認鈕上方                               |
| 例外處置（乙） | 手機 | 左欄收進抽屜，同審核員                                                                             |

### 已核可例外

還沒有：量過之後才知道有哪些差異，依據照規則逐筆寫。

### 待維護者確認

見下一節。

## 之後才給維護者看的

維護者 2026-12-29 看過的八組畫面與六處更正不再列。下面是之後主 session 依授權裁定、或本單補上，而沒有畫給他看過的。N1 到 N3 是本單的，維護者 2026-12-29 看過並同意（`clarification.md`）。N4 到 N6 是 #1517 的，還沒看過：

| #        | 內容                                                                                       | 來自                                                         | 建議           |
| :------- | :----------------------------------------------------------------------------------------- | :----------------------------------------------------------- | :------------- |
| N1       | 不是當事人、也沒有資格的審核員打開裁定過的單位：說明下面放逐項的結果                       | §仲裁版面 第 12 條要求每個檢視者看得到定案；條文沒有寫放哪裡 | 照上面         |
| N2       | 送出前列出會一起不列入的關係，放在送出鈕上方                                               | Q127                                                         | 照上面         |
| N3       | 定稿卡：關係「用到的實體不在最終答案裡，一起不列入」、連帶「無法判定」各一列，與「（無）」 | Q127、Q129                                                   | 照規格的字     |
| N4（乙） | 用到的實體在別的視窗變動：清單更新、再確認一次                                             | Q128                                                         | 照規格的字     |
| N5（乙） | 例外處置與最終例外池寫姓名，不寫帳號                                                       | 03-03 Q134                                                   | 照規格         |
| N6（乙） | 例外處置的右欄有「說明與檔案」                                                             | 原型共用工作區的右欄；規格沒有特別寫                         | 照原型，只能看 |

## 元件與 design token

只用既有的語意名稱：選中 `--color-success*`、錯誤 `--color-error*`、上方的說明框 `--color-info*`、分隔線 `--color-border`。沒有新的 token。

## 響應式與 a11y

- 三個選項是一組，用 `aria-pressed`；每一組的名稱是那一項的標題
- 合不起來的那幾句是 `alert`，並和選項以 `aria-describedby` 相連；會不列入的關係是 `status`
- 只能看的卡：焦點到標題，沒有可以按的東西
- 處置改變時，彙整是 `status`
- 顏色都有文字：選中有按下的狀態、排除有名稱

## 給後面的單

| 單    | 拿到什麼                                                          |
| :---- | :---------------------------------------------------------------- |
| #1259 | `RL/` 全部、`final-answer.ts`；審核員那一側有兩個人的姓名時的寫法 |
| #1351 | 右欄的第二個頁籤，審核員與專案負責人都有位置                      |

## 待決問題

沒有。N4 到 N6 由 #1517 給維護者看。
