# Proposal

## Why

Epic #1014 結束時，對 PR #1045（#1017，帳號寫入入口）做的架構審查回報了三條 Medium 發現（#1049），三條都會讓已定案的保證被慢慢侵蝕：core 的 worker session 工廠的寫法，是為了配合帳號列鎖的確切型別檢查而定的，形成一條 `import-linter` 看不到、方向與 ADR-003 D3／B1 相反的語意依賴；帳號寫入入口的 `ast` 架構檢查放在 unit 測試裡（違反 T1、T3），而且帳號表的範圍有兩份手抄清單，會漂移（違反 R4）；整合測試以 `cast` 加 `__getattr__` 假冒不可繼承的 `SessionService`，介面變了型別檢查也抓不到（違反 T4、T6）。維護者 2026-12-13 裁定三條在同一張 PR 處理，不拆單。

## What Changes

三條發現都不改變任何使用者看得到的行為、端點、錯誤碼、資料表或畫面（見 `ui-design.md`「本次無 UI 變更」、`api-contract.md`「本次無 API 變更」）。system-analysis 的八個待決問題都已在 `clarification.md` Q1–Q8 決議（候選見 `system-design.md` §待決問題的候選設計），下面依決議寫。

- **發現一：依賴方向扳回「帳號依賴 core」**（已決議：clarification Q1，採 A）
  - core 擁有「這是 core 交出的哪一種 session」的判斷式，並對外宣告 core 的 session 契約：request session 與 worker session 的型別恰為兩個資料庫 session 基底類別。
  - 帳號列鎖改呼叫 core 的判斷式；判斷仍是確切型別，代理物件與 session 子類別照樣被拒，錯誤訊息 `account_lock_untrusted_session` 不變。
  - worker session 工廠的說明改成 core 自己的契約，不再提帳號模組。不採「在 session 上放可信標記」，也不採「登記可信類別」（#1017 已以可冒用接縫為由否決）。
  - 決議 12（執行時保證）與決議 13（反射只靠審查）不變弱。
- **發現二之一：架構檢查移到專用的 lint 入口**（已決議：clarification Q2 採甲、Q3 採 (b)）
  - 帳號寫入入口的三個架構檢查測試檔整組移到 `backend/tests/lint/`，以 pytest 的 `lint` 標記區分。
  - lint 檢查改在 `backend-sqlite` job 以獨立步驟跑一次，兩個資料庫 job 的測試不再各收集一次。
  - `scripts/check.mjs` 與 CI 指令逐字同步；本機 pre-commit 的路由不變。
  - 檢查器本體留在 `backend/tests/support/`；對真實 `app/`、`tests/` 仍是零違規，四份反例與每一個繞過樣本仍各自失敗（R8），違規訊息不變。
  - 帳號寫入入口的反例樣本目錄 `backend/tests/unit/fixtures/account_write_gate/` 跟著搬到 `backend/tests/lint/fixtures/account_write_gate/`，因為測試以自己所在的目錄找它。
  - 其他同類的 unit `ast` 掃描（例如 `test_password_parameters_boundary.py`）不搬（Q3）。
- **發現二之二：帳號寫入範圍只有一份來源**（已決議：clarification Q4、Q5 採甲）
  - 在測試支援新增一份來源，提供兩個視圖：帳號擁有的七個 model（G2 欄名由它推導），以及寫入順序檢查另外要看的兩張表（刪除申請、稽核事件）。
  - G2 與寫入順序檢查都改從這份來源取用；兩邊的範圍都不擴大也不收窄，斷言不放寬。
  - 另外兩份「遷移建立了哪些表」的同名清單語意不同，不納入收斂。
- **發現三：測試替身改為實作消費端介面**（已決議：clarification Q6、Q7 採甲，Q8 採丙）
  - 帳號模組的 service 層新增兩個介面：撤銷登入狀態，以及「Google 登入：開始登入狀態加撤銷」。
  - 會收到失敗替身的六個 service，加上使用者管理，建構子改收這兩個介面；其餘三個 service 仍收完整的 `SessionService`。
  - `SessionService` 的類別定義不動，以結構相容實作兩個介面。依賴注入仍交出真的 `SessionService`。
  - 失敗替身改為明示繼承介面，刪掉 `__getattr__`、`Any` 與五個測試檔的 `cast`。
  - 嚴格型別檢查的範圍從 `backend/app` 擴到 `backend/app` 加 `backend/tests/support`，並修掉那裡既有的 6 個型別錯誤（只改標註與窄化，不改斷言）。
  - 為了不讓「改收介面」打開一條替換協作者的接縫，G6 新增一項：`backend/app/` 裡任何類別範圍都不得以任何形式繫結撤銷登入狀態的方法（`def`、賦值、匯入等，依 Python 的範圍判定），類別外也不得以屬性賦值或字面名稱設定、刪除這兩個名字，只豁免 `app/modules/account/service/session.py` 模組頂層的 `SessionService`，以及同一檔模組頂層自己的基底直接列出 `typing.Protocol` 的類別；並補 R8 樣本。
- **隨程式同步的規則與常駐文件**（範圍同 design D9）：
  - `backend-agent-rules.mdx`：B2 的型別檢查範圍、B6／B7 的 `-m` 字串、B16「檢查方式」與反例的樣本路徑。
  - `testing-agent-rules.mdx`：T1 位置表、T3「檢查方式」（`backend/tests/lint/` 已建置）、T4、T5 的 `-m` 字串、T9 表第 1、3、4 列。
  - `agent-hook-contract.mdx` §H3 的 mypy 範圍；`architecture.mdx` §部署與維運「本機與 CI」的 `-m` 字串；`workflow/local-development.mdx` §跑測試的本機重現指令。
  - `openspec/config.yaml` apply guidance 的 mypy 與資料庫測試指令。
  - `docs/diagrams/architecture/backend-modules.mdx` 的 §後端基礎建設、§account §帳號寫入入口（含檢查與反例樣本的路徑）、§account §分層與類別，以及決策紀錄。
- **無 BREAKING**：API、`openapi.json`、錯誤碼、資料表與 migration、前端、依賴套件都不變。帳號 service 建構子的參數型別改變只影響後端內部，依賴工廠與 router 不變。

## Capabilities

### New Capabilities

無。三條發現的行為都已有既有 capability 擁有，沿用既有路徑，不另造近似名稱。

### Modified Capabilities

依 clarification Q1–Q8 的決議，修改下列三個既有 capability：

- `backend-code-boundaries`
  - Requirement「已鎖帳號只由入口在前提成立後簽發」的 Scenario「列鎖拒絕不是確切資料庫 session 型別的 session」改寫 AND 子句：判準改由 core 提供（Q1）。
  - Requirement「繞過帳號寫入入口時檢查失敗」：入口檢查在後端架構 lint 執行（Q2、Q3）；Scenario「傳替換協作者的參數或事後改入口時檢查失敗」加上「在 `app/` 另寫撤銷登入狀態的方法」，並新增豁免的 Scenario（Q8）。
  - 新增 Requirement「帳號寫入範圍只有一份來源」（Q4、Q5）與「撤銷登入狀態的協作者以介面宣告，測試替身明示實作」（Q6、Q7）。
- `worker-database`
  - 新增 Requirement「共用層宣告它交出的 session 型別，並提供唯一的判準」（Q1）。
- `ci-quality-gates`
  - Requirement「後端 lint、格式與型別檢查在 CI 執行」的型別檢查範圍加上 `backend/tests/support`（Q6）。
  - Requirement「後端測試在兩種資料庫各跑一輪」的測試選取改為排除 `lint` 標記（Q2）。
  - 新增 Requirement「後端架構 lint 在 CI 以獨立步驟執行一次」（Q2）。
  - Requirement「覆蓋率的量測範圍」不受影響，不出 delta（design D8）。
  - `pytest-xdist` change 也改這個 capability，由主 session 先歸檔；它的兩條 Requirement 進主規格後，本 change 補 MODIFIED delta 才歸檔（design Migration Plan 第 3 點、tasks 8.1）。

`test-boundary-checks` 不修改：失敗替身是組合物件，不是 `monkeypatch`、mock 或依賴覆寫，不在那份檢查的規則範圍內。

## Impact

- 共用層程式：`backend/app/core/db.py`（新增 session 判斷式）、`backend/app/core/worker_db.py`（說明改寫，行為不變）。依 `AGENTS.md` Dispatch，本單不與其他產品程式單並行。
- 帳號模組程式：
  - 列鎖：`backend/app/modules/account/repository/account_lock.py`。
  - 介面定義：`backend/app/modules/account/service/session.py`。
  - 建構子型別要改的七個 service：`email_change_verification.py`、`google_change.py`、`google_link.py`、`password_link.py`、`password_change.py`、`user_admin.py`、`google.py`。
- 測試：
  - 搬移：`backend/tests/unit/test_account_write_gate{,_bypasses,_seam_checks}.py` 與反例樣本目錄 `backend/tests/unit/fixtures/account_write_gate/` 移到 `backend/tests/lint/`，新增該目錄的 `conftest.py`；撤銷方法的 G6 樣本為守 B11 的 400 行上限，從 `_seam_checks` 拆到同目錄新增的 `test_account_write_gate_revocation_checks.py`。
  - 新增：`backend/tests/support/account_scope.py`；測試 `backend/tests/unit/test_account_scope.py`、`backend/tests/integration/test_request_session.py`、`backend/tests/integration/account/test_session_collaborators.py`；`backend/tests/unit/test_db.py` 加 `is_core_session` 的測試。
  - 改寫：`backend/tests/support/account_write_gate_parse.py`、`account_write_gate_seams.py`（G6）、`write_order.py`、`sessions.py`；五個使用失敗替身的整合測試檔；`backend/tests/integration/test_worker_session.py`；`tests/support` 內修型別錯誤的三個檔。
- CI 與工具：`.github/workflows/ci.yml`（新增 lint 步驟、兩個資料庫 job 的 `-m`、「Check types」範圍）、`scripts/check.mjs`、`scripts/check-changed.sh`（mypy 過濾納入 `backend/tests/support/`，路由文字不變）、`backend/pyproject.toml`（登記 `lint` 標記）、`openspec/config.yaml` apply guidance；腳本測試 `scripts/tests/ci-workflow.test.mjs`、`scripts/tests/check.test.mjs`、`scripts/tests/check-changed-tests.sh`。
- 文件：`docs/development/rules/backend-agent-rules.mdx` B2、B6、B7、B16；`docs/development/rules/testing-agent-rules.mdx` T1、T3、T4、T5、T9；`docs/development/rules/agent-hook-contract.mdx` §H3；`docs/development/architecture.mdx` §部署與維運；`docs/development/workflow/local-development.mdx` §跑測試；`docs/diagrams/architecture/backend-modules.mdx`。`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`、資料字典與 ER 都不改。
- 不影響：API 與 `openapi.json`、前端、資料庫與 migration、依賴套件、`docs/specs/`、PRD、`design/`。
- 風險：
  - lint 測試移出兩個資料庫 job 後，覆蓋率不得下降（T10）；下降就停下回報，不調基準。
  - 修 `tests/support` 既有型別錯誤時不得改斷言。
  - Hard Rule 5（任務設定驅動）與 Hard Rule 6（測試集答案不外露）不適用：本單只動帳號模組與共用層的程式結構，不碰任務類型或標準答案。

## 引用來源

- issue #1049 §工作項 三條、§附註；2026-12-13 維護者裁定留言（三條同一張 PR、不拆單）。
- issue #1017 與 PR #1045 的維護者決議 12（執行時保證）、決議 13（反射的信任邊界）；`openspec/changes/archive/2026-12-11-account-write-gate/design.md` D12 及其三份後續。
- ADR-003 D3、D12、D13；`docs/development/rules/backend-agent-rules.mdx` B1、B15、B16；`docs/development/rules/testing-agent-rules.mdx` T1、T3、T4、T6、T9、T10；`docs/development/rules/agent-rules.mdx` R2、R4、R8。
- 主規格：
  - `openspec/specs/backend-code-boundaries/spec.md`：Requirement「改帳號的寫入只經帳號寫入入口」「已鎖帳號只由入口在前提成立後簽發」「繞過帳號寫入入口時檢查失敗」。
  - `openspec/specs/worker-database/spec.md`。
  - `openspec/specs/ci-quality-gates/spec.md`：Requirement「後端 lint、格式與型別檢查在 CI 執行」「後端測試在兩種資料庫各跑一輪」。
- 無 `docs/specs/` 業務規格可追溯（技術 change，依 spec-migration D4）。行為維持不變的相關業務流程：規格 01-03、01-04、01-05、06-01 §業務流程（見 `system-analysis.md` §業務流程）。
- 決議：`clarification.md` Q1–Q8（對應 `system-analysis.md` §待決問題 1–8、需求矛盾 1–5；候選見 `system-design.md` §待決問題的候選設計）。
