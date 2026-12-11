# Design

## Context

動機見 `proposal.md` §Why。技術面的全貌已寫在 `system-design.md`，本文件只記決策、取捨與遷移，不重抄：入口的介面見 system-design §入口的介面，25 條路徑各自的前提、遷移與失敗時的錯誤見 §25 條路徑的遷移，鎖的先後見 §鎖的順序，CI 檢查的四條規則見 §CI 檢查，三個端點的語意異動見 `api-contract.md` §端點總覽。

影響做法的現況與限制：

- 帳號模組有七處各自的鎖與三個條件式 `UPDATE` 代替鎖的寫入（system-design §元件清單 之後的「新增共用元件前搜過什麼」）。`app/core/` 沒有列鎖元件，而 `app.core` 不得 import `app.modules`（契約 `Core does not depend on modules`）。
- 兩種資料庫的鎖語意不同：PostgreSQL 是 `READ COMMITTED` 加列鎖，SQLite 是整個資料庫的寫鎖、driver busy timeout 5 秒（system-design §交易邊界與 session）。
- 測試在 CI 以 `pytest -n auto` 跑，PostgreSQL 輪每個行程有自己的資料庫（system-design §並發測試）。
- `backend/pyproject.toml` 現在只有一條 `ignore_imports`，`backend/tests/unit/test_contract_exemptions.py` 斷言「恰為一條」。

## Goals / Non-Goals

**Goals:**

- 改既有帳號與它擁有的資料只有一條路：`AccountWriteGate.enter`（同步版 `SyncAccountWriteGate.enter`）。寫入方法在型別上收不到入口以外來的帳號。
- 繞過入口的程式在合併前由 CI 擋下。四份修正前的原始檔證明檢查真的會失敗。
- 既有路徑對使用者的回應不變，只有 `api-contract.md` 列的三個端點例外。

**Non-Goals:**

- 不改 `backend/app/core/`，不新增資料表、欄位、索引或 migration。
- 不改兩處持鎖時做外部步驟的既有設計：#10 在鎖內以 Redis 計次，#23 在鎖內刪儲存物件。原因見 system-design §技術待決問題 第 1 題。
- 不碰 06-02 角色設定的樂觀鎖與 #723（clarification Q7），不補規格書缺的業務流程（Q9）。
- 前端程式不改，理由見下面 D9。

## Decisions

### D1. 入口放在 `account` 模組，不放 `app/core/`

依據：system-design §元件清單、§跨模組取用。

入口要讀 `users` 的 model，也要知道哪些表屬於帳號；放進 `app/core/` 會違反 `Core does not depend on modules`。其他模組要改帳號時，照 ADR-003 D12 呼叫 `account` service 的公開函式，入口不對外匯出。這次沒有這種呼叫，所以不新增跨模組的 `ignore_imports`。

**替代方案**：放進 `app/core/db.py`，以泛型的「鎖某表某列」提供。不採用：core 不知道帳號的前提（啟用、未刪除、憑證），重查只能留在各 service，等於回到現況。

### D2. 入口固定三步，前提由動作宣告

依據：system-design §入口的介面；clarification Q2、Q3、Q4、Q5、Q10。

- 入口固定做三步：鎖列、在鎖內以 `populate_existing` 重讀、確認存在。其餘前提由每個動作以 `AccountRequirement` 宣告。比對的順序固定為 `missing` → `deleted` → `inactive` → `credentials_changed` → `email_changed`，所以呼叫端的錯誤對應是穩定的。
- 「憑證未變」一次比三者：版本、密碼雜湊、Google 連結（Q3）。只有 #1–#3、#8、#9、#13、#14 宣告這一項（Q4）。#12、#16 只宣告「可登入」（Q10）。
- `AccountGateRefused` 不繼承 `AppError`。路徑漏接時會變成 `500`，不會悄悄變成某個錯誤碼。各 service 在原本的 `except BaseException` 裡 rollback，再把 `failure` 換成自己原本的錯誤（Q5），對照見 system-design §25 條路徑的遷移 的「失敗時」欄。

**替代方案**：入口寫死一組重查。不採用，因為它會擋掉 06-01 既有的「編輯停用中的帳號」「刪除已停用的帳號」（Q2 的理由）。

### D3. `LockedAccount` 是寫入方法的第一個參數，並以 `ensure_held` 確認仍在同一筆交易

依據：system-design §元件清單、§入口的介面「`LockedAccount` 的生命週期」、§技術待決問題 第 2 題。

- 帳號擁有資料的 repository 寫入方法都改成收 `account: LockedAccount`，`mypy --strict` 會擋下傳 `uuid.UUID` 的呼叫，這是第二道防線。
- 方法開頭呼叫 `ensure_held(account, session)`，以取得時的 `SessionTransaction` 物件身分判斷：是不是同一個 session、同一筆仍開著的交易。
- 實作時在兩種資料庫各測 commit、rollback、巢狀 savepoint 之後的行為，而且只用公開 API（B15）。行不通時，退回用 session 的 `after_commit`／`after_rollback` 事件把憑據標成失效。退回不改 specs，也不改 task 拆分。
- 有重試迴圈的路徑（#7、#9、#15）每一輪都重新 `enter`。

**替代方案**：寫入方法照舊收 `user_id`，由審查確認前面有鎖。不採用：這就是 #868、#942 反覆出現的原因（proposal §Why）。

### D4. 鎖的先後固定三步，#16 改成先鎖帳號

依據：system-design §鎖的順序、§四個缺口的修法 #16。

鎖的先後是：管理員集合（只有 #20 降級與 #21）→ 目標帳號 → 帳號擁有的列。#16 原本先條件式用掉連結、再寫帳號，和 #21「先帳號、再作廢連結」相反，是唯一的反序。改成 `enter` 之後再 `use_if_usable(account, …)`，`credential_version` 以鎖內讀到的值加一。這樣在 PostgreSQL 上不會死結，也不會蓋掉交錯的 Google 連結所加的那一。

### D5. 外部步驟一律在 `enter` 之前

依據：system-design §交易外的步驟；backend-agent-rules B4。

密碼雜湊、Google 往返、上傳發佈、先寄後寫的寄信，都在進入口之前做完，帳號鎖只包住寫入那一段。#10、#23 是既有的兩個例外，不在這次改（Non-Goals）。

### D6. CI 檢查分兩道：import-linter 契約與 `ast` 架構測試

依據：system-design §CI 檢查 §工具的選擇、§import 契約、§架構測試的規則；agent-rules R8。

- import-linter 只看得到 import 圖，用來擋「入口以外的程式 import `repository/account_lock.py`」。
- `ast` 架構測試擋 G1–G4。帳號欄位名在測試執行時取自 model 的 metadata，寫入方法由簽章判定，所以不必手抄清單，也不會漂移。
- Semgrep 不用：跨檔案要先知道寫入方法與欄位，規則得手抄一份。
- 違規訊息一律以 `enter the account write gate first: AccountWriteGate.enter (app/modules/account/service/account_gate.py)` 結尾。

G1 的例外清單，每一項的理由如下（clarification Q6；新增一項時要寫理由，審查時看）：

| 例外                                                                               | 理由                                                                   |
| :--------------------------------------------------------------------------------- | :--------------------------------------------------------------------- |
| `UserRepository.add`                                                               | 新建帳號，還沒有可鎖的列（Q1）                                         |
| `AccountSessionRepository.log_out`、`end_without_logout`                           | 自己登出這一台、註冊時結束這台裝置上舊帳號的那一段，不改帳號本身（Q1） |
| `RegistrationRequestRepository`、`PasswordResetRequestRepository` 全部             | 以 Email 為鍵，不屬任何帳號                                            |
| `RetentionRepository` 全部、`purge_statements.py` 組出的語句                       | 保留與清除屬部署層，不在使用者請求的競態裡（Q6）                       |
| `AvatarOrphanSweepRepository` 的 `start_cycle`、`advance_cursor`、`complete_cycle` | 掃描的游標與週期，不屬帳號                                             |
| `AccountRowLock`、`SyncAccountRowLock`                                             | 入口本身的鎖                                                           |

### D7. 新契約的 `ignore_imports` 讓豁免從一條變兩條

依據：system-design §import 契約；`backend-code-boundaries` 的 Requirement「檢查豁免必須帶理由與來源，過期即失敗」。

system-design 的契約以 `ignore_imports` 放行 `service.account_gate -> repository.account_lock`，但現行主規格寫的是「目前恰有一條豁免」，`test_contract_exemptions.py` 也是這樣斷言。所以 specs delta 把這條 Requirement 改成「恰有兩條，每條契約各一條」，`test_real_configuration_has_only_the_operation_log_exemption_and_passes` 跟著改。放行項上面的註解要寫理由，並帶 `#1017`。契約集合從十三條變十四條，新契約也要有常駐的違規樣本。

**替代方案**：把 `account_gate` 移出 `source_modules`，避開 `ignore_imports`。不採用：source 寫的是 `app.modules.account.service` 整個套件，要排除單一子模組，只能逐一列出其他 service 子模組。這樣日後新增的 service 會漏進檢查範圍之外，比一條帶理由的豁免更容易出錯。

### D8. 反例存成 `.py.txt`

依據：system-design §反例：修正前的程式。

四份修正前的原始檔放在 `backend/tests/unit/fixtures/account_write_gate/`，副檔名用 `.py.txt`，檔頭註解寫來源 commit。pytest 只收 `test_*.py`；ruff、mypy、Semgrep 都依副檔名判定 Python，所以不會收到這四份。CI 是淺層 clone，拿不到歷史，因此存成檔案，而不是在測試裡跑 `git show`。

### D9. 點換 Email 連結拿掉 `409`；前端的處理不刪

依據：system-design §點換 Email 連結拿掉的 409；`api-contract.md` §createEmailChangeVerification；clarification Q10 與「交給後續產出」tasks 第 3 點。

- 後端刪掉 `AccountUpdateConflictError` 的分支，以及 router `responses` 的 `409`。`openapi.json` 只少一處。
- **前端 `use-verify-email-change-controller.ts` 不改。**`outcomeForError` 沒有針對 `409` 的分支：只有 `422` 與 `400 ACCOUNT_LINK_UNUSABLE` 判成「連結無法使用」，其餘狀態一律判成「可重試」。`409` 只是落在這個預設，刪掉它沒有程式可刪。
- `verify-email-change-view.test.tsx` 的 `409` 案例證明「非預期的狀態碼也給重試」，保留下來，當作預設分支的回歸測試。
- 那段 docstring 舉了 `409 ACCOUNT_UPDATE_CONFLICT` 當例子。後端不再回 `409` 之後，這個例子就過時了；它只是註解，不影響行為，本 change 不動 `frontend/`。

### D10. 並發測試：先改既有的暫停點，再加新測試

依據：system-design §並發測試、§技術待決問題 第 3 題；backend-agent-rules B7；clarification「交給後續產出」tasks。

- 既有約十個並發測試以 repository 子類別，在被刪除的方法上暫停。改成注入的 `AccountRowLock` 子類別，在鎖之前暫停，斷言的業務結果不改。這件事獨立成一組 task，讓審查可以逐檔比對斷言沒有被放寬。
- 新測試照 system-design §並發測試 的表，兩種資料庫都跑。只在 PostgreSQL 上有意義的兩條連線測試沿用 `requires_postgres`，PostgreSQL 輪不得出現 skipped。

### D11. 文件校正的分工

依據：`openspec/config.yaml` `rules.tasks`「依實作校正常駐文件……由寫那段程式的實作角色在自己的 task 內完成，不另拆成 [@technical-writer] 的 task」；clarification Q8、Q11。

- `backend-modules.mdx` 與 `error-codes.mdx` 是常駐文件，由寫那段程式的 `backend-developer` 依實作校正。校正內容是：把「帳號寫入入口（規劃中）」的「規劃中」拿掉、校正 §account 仍描述舊鎖法的地方，以及兩列規劃決策紀錄。
- clarification「交給後續產出」與 system-design §常駐文件異動 寫的是由 `technical-writer` 校正，和 `rules.tasks` 衝突，這裡依 `rules.tasks`。
- B16 與 A07 屬規則文件，不是常駐文件，由 `technical-writer` 撰寫。

## Risks / Trade-offs

- [改動面廣，約 25 條路徑、15 個以上的 service] → 依「入口與鎖 → 各路徑遷移（分組）→ 檢查 → 測試」的順序分組提交，每組都要能 build、兩種資料庫測試都通過。架構測試對真實程式斷言零違規，等於替遷移做完整性檢查。
- [改寫既有測試的暫停點時放寬了斷言] → 獨立成一組 task（D10）。只改暫停點，不改 `assert`，審查時以 diff 確認。
- [`ensure_held` 以交易物件身分判斷，在 SQLite 或 savepoint 下不可靠] → D3 的兩種資料庫驗證；行不通時退回事件標記。
- [G3 解析不出接收者時寧可錯殺，誤報擋住合法寫法] → 樣本測試涵蓋正例。誤報時寫法要改成檢查看得懂的形式，或依理由加進例外清單，不放寬規則。
- [SQLite 的「鎖」是整個資料庫的寫鎖，鎖等待改成在入口發生] → 忙碌錯誤照舊由各路徑以 `is_write_conflict` 轉成原本的 `409`。#12 本來就不轉碼，仍是 `500`（`api-contract.md` §createEmailChangeVerification 錯誤 `500`）。
- [#10、#23 仍在鎖內做外部步驟] → 已知風險，不在本次改（Non-Goals）。

## Migration Plan

- **資料庫**：沒有 schema 變更，也沒有 migration。鎖沿用對 `users.updated_at` 的自我指派 `UPDATE`，兩種資料庫上的行為與現在相同。
- **API**：`pnpm api:sync` 重新匯出 `backend/openapi.json`。diff 只能是 `paths./api/v1/email-change-verifications.post.responses` 刪掉 `"409"`；`docs/diagrams/architecture/api.openapi.json` 同步同一處。`frontend/src/api/generated/label-suite.ts` 預期不變，有變時以生成結果為準，並在 PR 說明。
- **部署**：一般程式部署，沒有開關，不需要分批上線。新舊程式不會同時寫同一個帳號（單一後端版本）。
- **回滾**：revert 整個 PR 即可。沒有資料或 schema 要還原；`openapi.json` 的 `409` 隨 revert 回來。

## Open Questions

- `ensure_held` 用交易物件身分，還是退回 session 事件（D3）：由 backend-developer 實作時在兩種資料庫驗證後決定。兩種做法對外行為相同，不改 specs，也不改 task 拆分。
