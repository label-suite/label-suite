# Proposal

## Why

規格 04-01、04-02 與 03-03 的後續子卡（#768 推進試標與正式標記、#770 標記進度與結果匯出、#773／#775–#781 標記清單與工作區）都要讀寫同一份「標記作業資料」：指派名額、標記員的作答紀錄、所屬的發布週期與執行，以及一次背景評分工作。這份資料目前一張表都沒有，依 `AGENTS.md` Size gate 的 _Shared infrastructure first_，在第一個需要它的功能單之前獨立落地；維護者 2026-12-16 裁定把本單提前到只等 #762、並擋住 #768（issue #772 §依賴；`docs/product/roadmap.mdx` §排序依據 第 4、6、7 條、§決策紀錄 2026-12-16）。

同時，#766（task-members-settings）留下兩個空的交接接縫，要有作業資料才接得上（`openspec/changes/archive/2026-12-17-task-members-settings/` clarification Q1、design D8、D20）：

- 成員失效的交接清單目前是空的：停用或移除標記員時，系統呼叫了交接點，卻沒有任何作業被保留或退回。規格 03-03-S180 整條（moved）、S179 與 S181 的資料面（partial）因此移交本單驗收
- 作業數字來源目前一律回 0：停用與移除確認視窗寫「{{count}} 筆還沒送出的作業會改為未指派」的那一句，在真實資料下永遠不會出現

本單本身不對應任何規格頁的 `## 驗收標準` 列（Size gate 計數為 0），只接手上述三條移交的 Scenario。

## What Changes

- **九張表、一個可回滾的 migration**：接在 `5fc62f3609c4` 之後新增一個 Alembic revision，只有 `CREATE TABLE` 與 `CREATE INDEX`，不改任何既有表；downgrade 依反向順序刪除。九張是發布與執行組五張（發布週期、試標回合、抽樣快照、執行、執行項目）、指派名額、背景評分工作（`submission`）、標記紀錄與歷程事件（字典 §六、§七；system-design §資料模型異動）。在 SQLite 與 PostgreSQL 上都要升、降、再升通過
  - 指向資料集組的兩欄（發布週期的資料集版本、執行項目的資料項目）`NOT NULL` 但先不帶 FK，由資料集組（05-03，#737）的 migration 補上（clarification Q3）
  - 一個指派名額至多一份「沒有放棄」的標記紀錄，由部分唯一索引保證；同一任務至多一個未關閉的發布週期；每個約束與索引都明確命名，三個 JSON 欄用 `jsonb`（Lite 為 JSON 文字）且 `None` 存成 SQL `NULL`（system-design §約束命名、§JSON 欄位）
- **標記紀錄的三個寫入狀態**：草稿、已提交、已放棄；「待標記」是推導值。已放棄的紀錄保留原作者
- **成員失效交接：標記員那一側**：在成員失效的交接清單登錄 `AnnotatorWorkRelease`。停用或移除一列標記員成員資格時，在同一個交易裡：未關閉週期內他還沒提交的草稿轉為已放棄；還沒有已提交紀錄的名額退回未指派；已提交的名額與紀錄不變。交接失敗時整個停用或移除不生效。重新啟用不呼叫交接、不取回任何作業。審核員與專案負責人那一列不受影響（審核員那一側由 #780 接上）
- **真實的作業數字來源**：以 `RecordedWorkload` 取代一律回 0 的來源。只有「未送出的標記作業數」讀真實資料，所以確認視窗（`getTaskMembershipImpact`）的 `openAnnotations` 從此是真實值；審核負荷與三個池子（未指派審核、待仲裁爭議、待處置例外）仍是 0，交給 #780、#781（clarification Q6）
- **標記員讀自己那一份作答的唯一出口 `current_record`**：服務層函式，只回「目前受派者本人、沒有放棄」的那一份；接手的人與被停用的前任都讀不到前任的紀錄（03-03-S180、Hard Rule 6）。審核員與專案負責人的讀取由 #780、#770 各自的函式做，都不得把已放棄的紀錄回給接手的人。本單沒有讀作答的端點，端點由 #777 定
- **規劃階段已改的常駐文件**（本分支前幾個 commit，隨本 change 一起審）：
  - `docs/diagrams/architecture/data-table-dictionary.mdx`：九張表的欄位與限制說明、「已放棄時間」照 03-03 第 13 條改成停用、移除或重新指派都寫（需求矛盾 M3）、張數統一為 48 張 407 欄（M4）、背景評分工作的寫入者照 ADR-003 D14（M5）
  - `docs/diagrams/architecture/database-schema.er.json`：同上各欄與表的說明
  - `docs/diagrams/architecture/backend-modules.mdx`：新增 §標記作業資料，改寫 §03-03 成員管理 的交接點與數字來源、§預定模組與資料表歸屬、§已知限制
  - 「已落地」標記（21 張 → 30 張）在 migration 實作時由 `dba` 加上
- **結清 #766 移交的三條驗收**（clarification Q10）：03-03-S179、S180、S181 的資料面在服務層與整合測試直接寫入作業資料驗完，測試貼 `[03-03-S179]`、`[03-03-S180]`、`[03-03-S181]`；S179、S181 的畫面面已由 #766 驗過。`scenario-ledger.json` 這三個 ID 的 `partial` 與 `moved` 項目這次結清，同一個 ID 出現在兩個以上的測試位置時補 `owner`
- 沒有新端點，也不改既有端點的路徑、operationId、請求、回應欄位、錯誤碼或授權；`backend/openapi.json` 預期零差異。沒有 UI 變更。**沒有 BREAKING 變更**

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `task-members`：修改「停用與移除在同一個動作裡交給作業與審核的後續處理」。現行條文寫「目前沒有任何後續處理」「在作業與審核資料存在之前一律是 0」；改為標記員那一側有實際後果（已提交保留、未提交退回未指派、草稿同一動作轉已放棄、接手的人讀不到前任、重新啟用不取回），確認視窗的未送出標記作業數讀真實資料。審核負荷與審核那一側的交接仍是 0 與「移交 #780」
- `database-migration`：新增「標記作業資料的九張表在兩種資料庫上可升可降」一條，比照既有「任務組的三張表在兩種資料庫上可升可降」的寫法，含限制（一個名額至多一份沒有放棄的紀錄、至多一個未關閉週期）與每欄說明

既有 capability 中 `worker-database`（評分工作之後由 worker 推進，本單只落結構）與 `permission-authorization`（「失效的成員身分被拒絕」沿用）不改。

## Impact

- **後端**：`backend/app/modules/task/` 新增九個 model 檔、`work_states.py`、`service/annotation_work.py`、`repository/annotation_work.py`；修改 `service/member_lapse.py`、`service/workload.py`；`backend/alembic/versions/` 新增一個 revision。不新增 `app/core/` 元件，沒有新的跨模組 import
- **測試**：約束名稱都有、不重複且不超過 63 字元的 metadata 檢查、兩種資料庫的 migration 升降、每欄說明（`tests/support/db_comments.py` 的 `LANDED_TABLES`）、CHECK 字面與 migration 一致的檢查、交接處理器與數字來源的服務層與整合測試、`current_record` 的負向測試
- **API**：`getTaskMembershipImpact`、`updateTaskMembershipStatus`、`deleteTaskMembership` 形狀不變、行為有變（見 What Changes）；交接失敗回既有的 `500 INTERNAL_ERROR`。`error-codes.mdx`、`endpoint-authorization.mdx` 不變
- **前端**：不改；確認視窗已依 `openAnnotations > 0` 顯示句子（ui-design §附註）
- **模組與並行**：發布與執行、標記、審核三組都歸 `task` 模組，本單與 #768、#770、#773、#775–#781 改同一個模組資料夾，依 `AGENTS.md` Dispatch 不能並行
- **後續 change 的約定**：#777、#779 的存草稿與提交要先鎖同一個名額列（SD-2）；週期關閉時未提交作業的處理與 `task.current_run_cycle_id` 由 #768 決定（SD-1、SD-3）；排除紀錄（#770）落地後作業數加「沒有排除紀錄」的條件；歷程事件的 session 參照檢查由第一個寫歷程的 change 接上（SD-5）

## Non-goals

- 04-01 標記清單、04-02 標記工作區的任何畫面與行為：作答、儲存、提交、審核、仲裁、例外池、操作紀錄的寫入流程（#773、#775–#781）
- 審核組的表（審核草稿、已提交審核、修訂快照、逐輸出決策、仲裁票、例外收尾）、審核員那一側的交接與審核負荷的真實數字（#780、#781）
- 排除紀錄、未指派作業的重新指派與排除、標記進度、標記結果與匯出（#770）
- 發布試標回合與正式標記、試標完成條件的判定與狀態轉換（#768）
- IAA 的計算、試標 IAA 結果表與背景評分工作的執行（#784）；資料集組的表、匯入與定版（#737）
- 任何 `docs/specs/`、`design/` 的修改

## 引用的需求來源

- `docs/specs/00-prd.mdx` §權限矩陣「依任務角色」的「04 標記清單與標記工作區（產出標記）」「（審核與仲裁）」「03 任務詳情」三列與表下條列；§跨模組流程「任務從建立到匯出」交接 1、2、4、5；§共用狀態機「等待 IAA 確認」
- 規格 03-03 §成員管理 › 移除與停用的後果 表與第 1–8 條；§標記進度 › 未指派的標記作業 第 1–14 條；§推進試標與正式標記 › 試標回合與修訂紀錄 第 17、19 條；§資料欄位「標記作業狀態」「回合編號」「試標輪」；§驗收標準 03-03-S179、S180、S181
- 規格 04-02 §身分、定址與授權 › 提交紀錄怎麼定址 第 1–8 條、› 審核單位怎麼定址 第 1–9 條、› 正式上線之後的授權 第 7 條、› 跨回合、凍結與併發 第 1、10 條；§資料欄位與資料規劃入口
- 規格 04-01 §資料欄位與資料規劃入口；§已確認決議 Q2
- ADR-003 D10、D14；`docs/development/architecture.mdx` §非同步任務、§測試集答案不外露
- `docs/diagrams/architecture/data-table-dictionary.mdx` §六、§七；`backend-modules.mdx` §預定模組與資料表歸屬
- issue #772 本文（使用情境、驗收條件、依賴、從 #766 移交的驗收）；#766 歸檔的 clarification Q1、design D8、D20
- 本 change 的 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`

## 決議與待決問題

本 proposal 已沒有待決問題。clarification（2026-12-18，維護者 2026-12-16 授權依建議決議）確認 system-design 的三個工作假設，What Changes 與 Capabilities 照此寫：

- **A1 確認**（Q1、Q2）：`submission` 照字典是一次背景評分工作；五維定址與「已放棄」由指派名額加標記紀錄，加上執行、回合與成員資格承載。標記員紀錄的審核員維不存佔位值，「一式 N 份不互相覆寫」由部分唯一索引保證
- **A2 確認**（Q3、Q4）：本單落九張表；指向資料集組的兩欄 `NOT NULL`、不設 FK，FK 由 #737 的 migration 補上。排除紀錄（#770）、審核組六張（#780、#781）、IAA 結果（#784）留給各自的 issue。#737 要不要排到 #768 之前是 #768 的依賴問題，不在本單決定
- **A3 確認**（Q6、Q7、Q10）：作業數只算標記員那一側；已提交的名額保留受派者；03-03-S179–S181 由本單以服務層與整合測試驗完並結清 ledger

其餘待決的結論：

- Q5 審核單位指派給哪位審核員要不要存：交給 #780
- Q8 已作廢的前任草稿誰可以讀：本單不提供讀取路徑，交給 #770、#781
- Q9 背景評分工作的觸發成員：本單只落表，欄位照字典必填，語意留在字典 §待決 第 4 列，交給 #781、#784
- P1 04-01 資料規劃入口不列 `submission`：確認不改 04-01，以「對帳後不需改規格」結清 issue 第 1 點
- 規格 03-03 §業務流程 缺「成員停用或移除 → 作業退回未指派 → 重新指派或排除」：要改 `docs/specs/`，不在本 change，寫進 PR 的「待維護者確認」

**system-design 技術待決**：SD-1 至 SD-5 已在 system-design 指定接手的 change（#768、#777、#779、#1115），不在本單處理；SD-6 不需處理。
