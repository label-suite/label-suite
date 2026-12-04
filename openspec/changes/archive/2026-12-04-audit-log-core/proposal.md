# Proposal

## Why

06-01 的六種帳號異動、06-02 的矩陣儲存、03-03 的狀態與資料隔離變更，都要求「真的有變更時留下恰好一筆紀錄，紀錄寫不進去業務異動就不成立」，而 ADR-003 D13 與 ADR-008 D6 已決定這份紀錄由平台共用層提供、只新增不修改。目前後端沒有任何稽核紀錄的資料表與寫入方式，#728、#768 都被它擋住（blocked-by #757），所以依 AGENTS.md §Size gate「Shared infrastructure first」先把它獨立做成共用基礎建設（Issue #757，Epic #714）。

## What Changes

- 新增平台共用的稽核紀錄 `audit_events`：記一件由人或系統發起、真的改變了某個業務對象的事，含操作者與操作當下的系統角色（任務角色不進這一欄，由呼叫端放進登錄過的 `details` 欄位，clarification Q4）、動作、對象種類與識別、所屬任務（可空）、只收登錄欄位的前後差異摘要（Email、姓名等個資照原值存，並在登錄上標為個資，clarification Q1）、請求識別與發生時間（system-design §元件清單、§資料模型異動）
- 新增任何業務模組都能直接呼叫的共用寫入方式，保證四件事：與業務異動在同一個交易完成、一次呼叫至多一筆、`change` 類動作的值沒有真的變就不寫、摘要只收登錄列出的欄位（system-design §寫入規則；B4、06-01-S53、06-02-S48／S57／S60、03-03-S196、S260）
- 新增動作的設定登錄：動作名與對象種類（各 1～64 字元，對應資料表的 `varchar(64)`）、變更或事件、任務範圍、欄位清單與每欄的個資標記、長度上限、列舉值；新增一種動作只加一筆登錄，不改寫入程式；欄位名含答案或登入憑證字樣時，登錄在載入時就失敗。**本 change 的登錄是空的**，第一批動作由 #728、#729、#768 各自登錄（system-design T13、T14；Hard Rule 5、6、8）
- 系統自動發起的變更以「沒有操作者、角色為系統」寫入，worker 的同步資料庫連線也能寫（system-design §Scenario「系統自動發起的變更以系統身分記錄」；ADR-008 D6）
- 寫入函式拒絕的情況（未登錄的動作、欄位不在登錄、值不合、摘要過大）一律是伺服器故障，經既有中介層回通用的 `500 INTERNAL_ERROR`，不新增錯誤碼（system-design §給使用者的介面說明、api-contract）
- 新增 Alembic migration 建 `audit_events`，並在 **SQLite 與 PostgreSQL 都以資料庫觸發器拒絕修改與刪除**（PostgreSQL 另拒 `TRUNCATE`），繞過應用直接寫入也一樣；操作者與角色的一致性以 CHECK 約束擋下（system-design §Scenario「寫入後的紀錄無法修改或刪除」、T3；ADR-008 D6、S9）
- 沒有 HTTP API、錯誤碼、端點授權或畫面變更（api-contract、ui-design）；沒有 **BREAKING**：只新增一張表，既有表與資料不受影響

## Capabilities

### New Capabilities

- `audit-log`：平台共用稽核紀錄的可測行為——同一交易寫入、寫不進去時業務異動一併失敗、值沒變不寫、未登錄的動作與欄位被拒、摘要不含答案與登入憑證、系統身分的紀錄、請求識別與 UTC 發生時間、寫入後不可修改或刪除

### Modified Capabilities

- `database-migration`：新增「建立 `audit_events` 與只新增保護」的遷移 requirement（兩種資料庫上欄位、約束名稱、索引與觸發器一致；降回前一版只刪這張表與觸發器）；資料模型完整載入的已落地底線加入 `audit_events`

不變：`user-management`（既有兩條稽核 requirement 由 #728 落地，本 change 只提供基礎）、`role-permission-matrix`（稽核條文由 #729 補）、`request-correlation`（只沿用）、`backend-code-boundaries`（全部程式在 `app/core`，不新增契約）。

## Impact

- 後端程式：新增 `backend/app/core/audit.py`、`backend/app/core/audit_registry.py`；修改 `backend/alembic/env.py` 與 `backend/tests/support/db_comments.py` 讓 `audit_events` 進入資料模型；新增一支 Alembic revision；單元測試與 SQLite、PostgreSQL 兩層的整合測試（system-design §元件清單、§B7 兩層都要有的測試）
- 資料庫：新表 `audit_events`（`actor_user_id` 以 RESTRICT 參照 `users`；`task_id` 本次只有欄位與索引，FK 由建任務表的 change 加，system-design T6）；`down` 會連同所有稽核列一起刪除，只用於開發與測試，正式環境不得降回越過這個 revision
- API 與前端：無（`backend/openapi.json` 不變，前端不需重新產生 client）
- 依賴：不新增套件
- 常駐文件（規劃階段已先改，apply 時由實作角色依實作校正）：
  - `docs/diagrams/architecture/backend-modules.mdx`：§預定模組與資料表歸屬、§後端基礎建設 › 目錄、`core/` 各模組、新增「稽核紀錄」一節、新增業務模組的檢查清單、§決策紀錄（`[@backend-developer]`）
  - `docs/diagrams/architecture/data-table-dictionary.mdx` §三 `audit_events` 與 `database-schema.er.json`：`payload_summary` 的個資描述與 `actor_role` 的定義已在規劃階段依 clarification Q1、Q4 改寫；apply 時只標「已落地」與 Alembic revision、核對與實作一致，`pnpm check:er` 通過（`[@dba]`）
- 決策文件（clarification Q1、Q4）：`docs/development/adr/008-deployment-and-operations.mdx` D6、`docs/development/architecture.mdx` §稽核與可追溯、`.claude/agents/dba.md` 已在規劃階段改為「個資欄位在登錄上標記、存原值、過了保留期去識別化」與「`actor_role` 是操作當下的系統角色」；apply 不再改寫，只在最後的驗證 task 核對它們與實作一致
  - `error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`：不動
- 不在範圍：過了保留期去識別化個資的每日工作（clarification Q2，由 #934 承接）、共用的讀取方式（T9，各呼叫端在自己的 repository 查）、第一批動作的登錄（T13）、06-01／06-02／03-03 的呼叫端行為與畫面（#728、#729、#768）、使用者刪除請求與帳號匿名化（ADR-008 D7）、AI 輔助的關聯欄（T8）
- 安全與 Hard Rule：Hard Rule 5 由設定登錄滿足（新增動作不改寫入程式）；Hard Rule 6、8 由登錄的欄位允許清單、禁止欄位名、長度與列舉限制與摘要大小上限在寫入端守門，但「值的內容是不是答案」仍要靠每一筆登錄的審查（system-design §權限檢查點）；本 change 不擴大任何角色的權限
- 對下游的影響：呼叫端要自己在交易內鎖列或比對版本，「恰好一筆」才在並發下成立；使用者可能輸入的超長值要由呼叫端先擋成 `422`

## 引用的需求來源

- Issue #757 §使用情境、§驗收條件；Epic #714
- `docs/specs/00-prd.mdx` §權限矩陣「06 使用者管理」「06 角色設定」兩列與矩陣下方第 3 條、§模組依賴 第 1、2 列、§共用狀態機、§範圍外「AI 輔助標記建議」
- `docs/specs/glossary.mdx` `term.audit-log`
- 規格 06-01 §規格 › 異動紀錄、§卡控機制 第 9、10、11、16、17 條、§驗收標準 06-01-S47、S49、S51～S58、S59
- 規格 06-02 §規格 › 稽核事件與保存期限 第 1～6 條、§讀回的矩陣不合法時 第 5 條、§卡控機制（稽核相關 4 條）、§驗收標準 06-02-S09、S48、S57～S60、§已確認決議 Q7
- 規格 03-03 §任務的五個狀態與轉換 第 14、15 條、§資料隔離 第 7、9、10、12 條、§抽樣設定 第 16 條、§驗收標準 03-03-S195、S196、S259、S260
- 規格 01-05 §登入狀態紀錄的保留與到期清理、§已確認決議 Q17（只作類比，不在本 change 範圍）
- ADR-003 D4、D12、D13、D14；ADR-008 D6、D7
- `docs/development/architecture.mdx` §稽核與可追溯
- `docs/development/rules/backend-agent-rules.mdx` B4、B5、B6、B7、B8、B9、B13；`docs/development/rules/security-agent-rules.mdx` S1、S3、S9
- `docs/diagrams/architecture/data-table-dictionary.mdx` §三 `audit_events`；`docs/diagrams/architecture/data-field-inventory.mdx` §五 待決 D3
- AGENTS.md §Project Board and Dispatch › Size gate「Shared infrastructure first」；Hard Rule 5、6、8
- 已歸檔 change：`2026-11-30-daily-scheduler/system-analysis.md` §範圍、`2026-11-27-authz-steps-3-4/clarification.md` P11

## 待決問題

system-analysis 待決 1～13 與 system-design 技術待決 T1～T14 已由 clarification.md 處理：Q1～Q4（2026-12-04 維護者裁定）與技術預設；SA 10 交 #768。本 proposal 沒有剩下的待決問題。
