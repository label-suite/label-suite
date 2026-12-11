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

- 不改 `backend/app/core/`，不新增資料表、欄位、索引或 migration。唯一例外是 `app/core/worker_db.py`，見「D12 的後續之二」的 worker session。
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
- **決議 12 更正**：`LockedAccount` 改由入口簽發，`ensure_held` 先驗型別與 seal，再驗 session 與交易，見 D12。下面兩點描述的 session 與交易判斷不變。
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
- `ast` 架構測試擋 G1–G5（G5 見 D12）。帳號欄位名在測試執行時取自 model 的 metadata，寫入方法由簽章判定，所以不必手抄清單，也不會漂移。資料庫寫入語句依 import 綁定判斷，不比對名稱文字，所以 `self._client.delete(key)`、`self._storage.delete(...)` 不會誤報；`self._session.add_all` 也算寫入；G1 另要求方法本體以那個已鎖帳號呼叫 `ensure_held`（sd §架構測試的規則）。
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

**決議 12 更正**：G3 對安全性已是多餘、只為讓三份反例在單元測試就失敗而保留；G4 的建構處由 `repository/account_lock.py` 改成 `service/account_gate.py`；G5 範圍擴大並改以完整路徑豁免、不提早 return，見 D12。

### D7. 新契約的 `ignore_imports` 讓豁免從一條變兩條

依據：system-design §import 契約；`backend-code-boundaries` 的 Requirement「檢查豁免必須帶理由與來源，過期即失敗」。

- 契約的來源照 sd §import 契約：`app.modules.account.router`、`service`、`repository`、`repository.*`、`tasks`。要多列 `repository.*`，是因為 import-linter 對互相包含的來源與禁止模組整對跳過；只列 `repository` 時，`repository/users.py` 直接 import 鎖不會被抓到。違規樣本因此有三個：某個 service、另一個 repository 檔、`repository/__init__.py` 各自 import 鎖；後兩個守住「有人把 `.*` 拿掉」。
- 契約以 `ignore_imports` 放行 `service.account_gate -> repository.account_lock`，放行項上面的註解寫理由並帶 `#1017`。這是模組內的放行；independence 契約的跨模組放行仍只有 `operation_log -> account.service` 一條，B12 那一句不改。
- `backend/tests/unit/test_contract_exemptions.py::test_real_configuration_has_only_the_operation_log_exemption_and_passes` 讀的是**真實的** `backend/pyproject.toml`（`PYPROJECT`），斷言有 `ignore_imports` 的契約恰為 independence 一條。加上新契約後它一定失敗，所以要改成「恰為兩條契約、每條一條豁免，兩條的註解各含 `#729`／`D12` 與 `#1017`」。檔裡其他 `len(problems) == 1` 的斷言讀的是暫存的樣本設定檔，不受影響。主規格「目前恰有一條豁免」也描述真實設定，所以 specs delta 修改這條 Requirement。sd §import 契約 寫的「照舊檢查」只涵蓋註解與多行寫法那幾個測試，不含這一個。
- 樣本樹 `backend/tests/unit/import_tree.py` 的 `build_tree` 目前把 account 寫成單檔的 `service.py`、`repository.py`，也沒有 `tasks.py`。新契約的來源有 `repository.*` 與 `tasks`，`ignore_imports` 又要求那條邊存在，所以樣本樹要把 account 的 `service/`、`repository/` 改成套件，並加上 `repository/account_lock.py`、會 import 它的 `service/account_gate.py` 與 `tasks.py`。不加的話，每個用樣本樹的測試都會因為模組不存在或「放行項沒有對應的 import」失敗。
- 契約集合從十三條變十四條。

**替代方案**：把 `account_gate` 移出 `source_modules`，避開 `ignore_imports`。不採用：source 寫的是 `app.modules.account.service` 整個套件，要排除單一子模組，只能逐一列出其他 service 子模組。這樣日後新增的 service 會漏進檢查範圍之外，比一條帶理由的豁免更容易出錯。

### D8. 反例存成 `.py.txt`

依據：system-design §反例：修正前的程式。

四份修正前的原始檔放在 `backend/tests/unit/fixtures/account_write_gate/`，副檔名用 `.py.txt`，檔頭註解寫來源 commit。pytest 只收 `test_*.py`；ruff、mypy、Semgrep 都依副檔名判定 Python，所以不會收到這四份。CI 是淺層 clone，拿不到歷史，因此存成檔案，而不是在測試裡跑 `git show`。

### D9. 點換 Email 連結拿掉 `409`；前端的處理不刪

依據：system-design §點換 Email 連結拿掉的 409；`api-contract.md` §createEmailChangeVerification；clarification Q10 與「交給後續產出」tasks 第 3 點。

- 後端刪掉 `AccountUpdateConflictError` 的分支，以及 router `responses` 的 `409`。`openapi.json` 只少一處。
- **前端 `use-verify-email-change-controller.ts` 不改。**`outcomeForError` 沒有針對 `409` 的分支：只有 `422` 與 `400 ACCOUNT_LINK_UNUSABLE` 判成「連結無法使用」，其餘狀態一律判成「可重試」。`409` 只是落在這個預設，刪掉它沒有程式可刪。
- `verify-email-change-view.test.tsx` 的 `409` 案例證明「非預期的狀態碼也給重試」，保留下來，當作預設分支的回歸測試。
- 那段 docstring 舉了 `409 ACCOUNT_UPDATE_CONFLICT` 當例子。後端不再回 `409` 之後，這個例子就過時了；它只是註解，不影響行為，本 change 不動 `frontend/`。這一點以 Low 等級寫進 PR 說明的 Notes，留給之後碰到那個檔的 change 順手改，不排前端 task。

### D10. 並發測試：先改既有的暫停點，再加新測試

依據：system-design §並發測試、§技術待決問題 第 3 題；backend-agent-rules B7；clarification「交給後續產出」tasks。

- 既有約十個並發測試以 repository 子類別，在被刪除的方法上暫停。改成注入的 `AccountRowLock` 子類別，在鎖之前暫停，斷言的業務結果不改。
- 寫入方法改簽章後，有些 `assert` 行本身就是呼叫那個方法（例如 `assert await repository.clear_personal_data_of(b.id) == 0`），不可能一字不動。允許的機械改動只有兩種：引數從帳號識別碼換成 `LockedAccount`（記錄下來的期望引數換成 `.id` 等於原識別碼的 `LockedAccount`，或改比 `.id`，不得用 `ANY`），以及接收者換掉（例如 repository 子類別換成 `AccountRowLock` 子類別，或過渡期的 `_by_user_id` 方法名）。期望值與比較運算子一律不變。tasks 逐檔列出這些行。
- 第 2 組的路徑遷移和它們的既有測試改動放在同一個 task，讓每個 task 結束時 mypy 與測試都是綠的。第 2 組另外只有一個 task 新增測試（每條路徑先鎖帳號、重查失敗的錯誤對應），放在組首當紅燈。四個缺口的新測試放在第 3 組，照 TDD 寫。
- 過渡版本：寫入方法改簽章時，若還有尚未遷移的呼叫者（在第 2 組後面的 task，或在第 3 組的 #7、#10、#11、#12、#16），第 2 組第一個實作 task 先把舊方法改名成 `<name>_by_user_id`，所有現有呼叫者與測試跟著改名，再以原名加上收 `LockedAccount` 的新版本。之後每個遷移 task 把自己的呼叫者換到新版本，舊版本沒人用時就刪除。覆寫被改名方法的測試替身在過渡期兩個名字都覆寫，舊名的覆寫隨舊方法一起刪（tasks 共同約定「過渡期的測試替身」）。只有第 3 組路徑在用的方法（`replace_for_user`、`rotate_if_cooled`、`restore`、`take_if_usable`、`PasswordTokenRepository.use_if_usable`）在第 2 組不動，到第 3 組才改。3.6 與 4.2 以 `grep _by_user_id` 為 0 與零違規檢查，確認沒有殘留。
- 新測試照 system-design §並發測試 的表，兩種資料庫都跑。只在 PostgreSQL 上有意義的兩條連線測試沿用 `requires_postgres`，PostgreSQL 輪不得出現 skipped。

### D11. 文件校正的分工

依據：`openspec/config.yaml` `rules.tasks`「依實作校正常駐文件……由寫那段程式的實作角色在自己的 task 內完成，不另拆成 [@technical-writer] 的 task」；clarification Q8、Q11。

- `backend-modules.mdx` 與 `error-codes.mdx` 是常駐文件，由寫那段程式的 `backend-developer` 依實作校正。校正內容是：把「帳號寫入入口（規劃中）」的「規劃中」拿掉、校正 §account 仍描述舊鎖法的地方，以及兩列規劃決策紀錄。
- clarification「交給後續產出」與 system-design §常駐文件異動 寫的是由 `technical-writer` 校正，和 `rules.tasks` 衝突，這裡依 `rules.tasks`。
- B16 與 A07 屬規則文件，不是常駐文件，由 `technical-writer` 撰寫。

### D12. 已鎖帳號只由入口簽發（決議 12）

依據：issue #1017 決議 12；system-design §已鎖帳號只由入口簽發（決議 12）、§架構測試的規則 G3–G5。sd 寫過的元件職責、執行時保證的三點與 `ast` 各規則的新定位不在這裡重寫。

- **決策**：「只能經入口取得已鎖帳號」從靜態檢查改成執行時保證。
  - 列鎖只交回 `User`。
  - `LockedAccount` 要出示 `claim_minting_seal()` 只登記一次的 seal 才建得起來；`account_gate.py` 在載入時登記，並在前提全部通過後才簽發。
  - `ensure_held` 先驗型別與 seal（失敗丟 `ForgedAccountLockError`，`500`），再驗 session 與交易。
  - 入口建構時檢查注入的鎖綁在同一個 session（**已被「D12 的後續」取代**：入口不再收 `lock=`）。
- **為什麼**：Codex 找到的三種繞過（參數不在第一位逃出 G3、helper 回傳型別把列鎖的值洗白、以檔名豁免提早 return）都是靜態檢查的形狀問題，補規則只會再找到下一個。執行時保證讓「不經入口就拿不到合法的已鎖帳號」不再依賴檢查器看懂每一種寫法。
- **靜態檢查的新角色**：
  - G1、G2 仍是主力，因為執行時保證只在寫入方法呼叫 `ensure_held` 時成立。
  - G3 保留給反例。
  - G4 改指 `service/account_gate.py`。
  - G5 守 seal，以完整路徑豁免、不提早 return，並以一個同檔名不同路徑的樣本守住。
- **替代方案**：
  - 繼續修補 `ast` 規則：不採用，理由見上。
  - 把 `LockedAccount` 建構子改成檢查呼叫堆疊：不採用，依賴 CPython 的堆疊細節，也違反 B15。
- **仍靠審查的**：以 `exec`／`eval`／`getattr` 動態取名取出 seal，以及完全不經 repository 的原生 SQL（sd 同節「仍要靠靜態檢查與審查的」）。
- **測試注入**（已被「D12 的後續」取代，改成 `pause=`）：照舊以 `AccountWriteGate(session, lock=…)` 注入列鎖子類別。子類別改回傳 `User`；`tests/support/locked.py` 改經入口取得已鎖帳號。

### D12 的後續：測試只能讓真的列鎖暫停，不能換掉它

依據：system-design §測試只能讓真的列鎖暫停，不能換掉它（決議 12 的後續）；Codex 第三輪審查的 High。屬決議 12 的範圍，不需要新的維護者決議。

- **問題**：只要入口收 `lock=`，同一個 session 的假鎖就能不發 `UPDATE`、交回合成的 `User`，照樣拿到帶 seal 的 `LockedAccount`。檢查 `lock.session is session` 擋不住；G5 以名稱比對也擋不住別名寫法（例如 `Gate = AccountWriteGate; Gate(db, lock=fake)`）。
- **決策**：
  - 入口刪除 `lock=`，一律自己建真的列鎖。測試改用 `pause=` 在 `before_admins`、`before_target`、`target_locked` 三個固定位置暫停或觀察，回傳值一律忽略。
  - 重讀永遠在最後一個暫停點之後。列鎖在 `UPDATE` 時記下交易，重讀後確認交易仍開著，否則丟 `account_lock_released_during_pause`。
  - `pause` 不是安全邊界：它換不掉 SQL 與重讀結果，所以不必再用靜態檢查禁止。
- **D12 的更正**：
  - D12 寫的「入口建構時檢查注入的鎖綁在同一個 session」與「測試注入照舊以 `lock=` 注入列鎖子類別」，都已被本節取代。
  - G5 收斂成只守 seal；指名列鎖類別保留為輔助項。
- **單元測試**（**已被下面「D12 的後續之二」取代**：`GateDouble`／`StandIn` 刪除，五個檔移到整合測試，`check_requirement` 回到私有）：沒有資料庫的單元測試改成整個換掉入口：用 `GateDouble` 搭配公開的純函式 `check_requirement`，交回不帶 seal 的 `StandIn`。正式 repository 收到 `StandIn` 時，第一個敘述 `ensure_held` 就會拒絕，所以不需要測試專用的簽發後門。
- **既有替身**：一律照 sd 的對照表改到對應的暫停點，每個交錯插入的位置不變，斷言不放寬（D10 的機械改動規則照樣適用）。
- **替代方案**：保留 `lock=`，改用型別白名單或 `type(lock) is AccountRowLock` 檢查。不採用：子類別與替身仍可能從別的路徑混進來，而且測試需要的只是暫停，不是替換。

### D12 的後續之二：service 自己建入口，不收外來的入口

依據：system-design §service 自己建入口，不收外來的入口（決議 12 的後續）與其中的參數盤點表；Codex 第四輪審查的 High。屬決議 12 的範圍，不需要新的維護者決議。

- **問題**：18 個 service 收 `gate=`。一個包住真入口的物件可以用較弱的前提呼叫真入口，照樣拿到帶 seal 的 `LockedAccount`。毛病出在組合，不在繼承，所以只禁止子類別不夠，接縫本身要拿掉。
- **決策**：
  - 18 個 service 刪掉 `gate`，改收 `pause`，並在 `__init__` 一律自己建 `AccountWriteGate(db, pause=pause)`（同步版亦同）。
  - 四個類別（兩個入口、兩個列鎖）以 `__init_subclass__` 丟 `TypeError`，並設 `__slots__`。
  - 列鎖只認確切的 `AsyncSession`／`Session`，否則丟 `account_lock_untrusted_session`。
  - 新增靜態規則 G6，以關鍵字與屬性名稱判斷：`app/` 裡不得傳 `gate=`、`lock=`、`pause=`、`hasher=`（`ReauthLimitService` 例外）或寫入用 repository 的參數名；帳號 service 的建構呼叫不得用 `**` 展開；`__init__` 以外不得指派 `._gate`、`._lock`；不得對四個類別指派屬性。
  - `check_requirement` 回到私有。
- **執行時保證的範圍**：service 原始碼裡寫在 `enter` 那一行的前提，就是被檢查的前提。那一行寫得對不對，仍靠審查與各路徑的測試。讀取用的 repository 替身只能改入口的「輸入」，改不了「檢查」（sd 參數盤點表），列為靜態保證，由 G6 擋正式程式傳入。
- **單元測試**：五個沒有資料庫的單元測試檔移到整合測試，改用真的 session（sd 的選項 (a)）。
  - 不採用 (b) 假 session：它和「列鎖只認確切型別」衝突。
  - 不採用 (c) 測試專用的簽發路徑：等於開一個新的接縫。
  - 唯一有意改的斷言：記錄下來的呼叫順序中，`"lock"` 改由 `pause` 在 `before_target` 記錄，`"get_by_id"` 拿掉，因為重讀已在列鎖裡，不再是替身的呼叫。
- **worker 的 session**（sd §worker 的 session 與其餘測試的搬遷）：
  - 同步的 `sessionmaker` 產生的是動態子類別，會被確切型別的檢查拒絕，每日頭像工作因此全部失敗。
  - 採 (a)：`app/core/worker_db.py` 的 `WorkerDatabase.session()` 改成直接建 `Session(engine, expire_on_commit=False)`。這是共用層的改動，介面說明已由 sd 補上；`test_worker_session.py` 加斷言 `type(session) is Session` 守住。
  - 不採 (b)「登記這個工廠的動態類別為可信」，因為會多一個可以被冒用的接縫；不採 (c)「放寬成 `isinstance`」，因為子類別可以覆寫 `execute`。
  - 型別檢查放在列鎖的建構子。
- **其餘測試的搬遷**：
  - `test_registration_service.py` 整檔移到整合測試，對呼叫紀錄的斷言改成檢查帳號與登入狀態的資料列。這是有意的斷言改動。
  - `test_google_flow_clock.py` 拆開，要建 service 的兩個測試移到整合測試。
  - 密碼重設路由的時序測試移到真的 app 上，只在第三方邊界觀察，斷言不變。
- **替代方案**：保留 `gate=`，改用型別白名單（`type(gate) is AccountWriteGate`）。不採用：包裝物件只要在別處持有真入口就能繞過，而且測試要的其實只是暫停。

### D12 的後續之三：帳號 service 不可繼承，入口綁定一次

依據：system-design §service 自己建入口，不收外來的入口（決議 12 的後續）中「帳號 service 也不可繼承，`_gate` 綁定後不能換」，以及「目前繼承這 18 個 service 的類別」表；Codex 第五輪審查的 High。屬決議 12 的範圍，不需要新的維護者決議。

- **問題**：G6 允許任何 `__init__` 指派 `self._gate`。子類別可以先 `super().__init__()`，再把入口換成用較弱前提呼叫真入口的包裝物件；繼承下來的寫入方法照樣拿到帶 seal 的 `LockedAccount`。
- **決策**：
  - `account_gate.py` 新增類別裝飾器 `@sealed_service`，同時標 `typing.final`，套在 18 個 service 上。它做兩件事：`__init_subclass__` 丟 `TypeError("account_service_is_final")`；`_gate` 有值之後再指派，丟 `AttributeError("account_gate_already_bound")`。
  - 兩個入口的 `_lock` 同樣只能綁定一次。
  - G6 收窄：只有 18 個 service 與兩個入口自己類別本體的 `__init__` 可以指派，以 `ClassDef` 名稱加完整路徑判斷。另外擋兩件事：以 `setattr`／`object.__setattr__` 帶字面 `"_gate"`、`"_lock"`；在 `app/` 或 `tests/` 繼承 18 個 service。
  - 新增一個發現式的執行時測試：自己找出所有指派 `self._gate` 的類別，和名單比對，並逐一驗證不能繼承、不能重新綁定。這樣日後新增的 service 漏了裝飾器時，測試會失敗。
- **仍靠審查**：改 `vars(service)` 或 `__dict__`，和 `exec`／`eval` 同類，列進 B16「檢查放過的寫法」。
- **測試替身**：照 sd 的表改寫，斷言不變：
  - 三個 router 單元測試的子類別，改成不繼承的普通類別，再 `cast` 成 service 型別。
  - `FailingSessions`／`RevocationFails` 改成組合的 `tests/support/sessions.py::FailingRevocation`。
  - `PausingSessions` 改成回傳真 `SessionService(pause=…)` 的函式。
- **替代方案**：
  - 只靠 G6 擋子類別：不採用，執行時沒有保證。
  - 用 metaclass：不採用，和 `__slots__`、`typing.final` 疊在一起反而更複雜；裝飾器已足夠，而且只有一個定義處。

## Risks / Trade-offs

- [seal 被入口以外的程式先登記] → `account_gate.py` 載入就失敗，應用程式與每個 import 入口的測試都起不來，不會靜默；G5 擋在入口以外呼叫 `claim_minting_seal`。
- [`account_gate.py` 被 `importlib.reload`] → 第二次登記失敗；不支援重載，sd 已寫明。

- [改動面廣，約 25 條路徑、15 個以上的 service] → 依「入口本體 → 行為不變的遷移 → 四個缺口與 409 → CI 檢查 → 文件」的順序分組提交；每組都要能 build、兩種資料庫測試都通過，組內每個 task 結束時 mypy 也是綠的（過渡版本見 D10）。架構測試對真實程式斷言零違規，等於替遷移做完整性檢查。
- [改寫既有測試的暫停點時放寬了斷言] → 只允許 D10 定義的兩種機械改動（引數換成 `LockedAccount`、接收者換掉），期望值與比較運算子不變，tasks 逐檔列出會碰到的 `assert` 行，審查時以 diff 確認。唯一有意刪除的斷言（Q10 的 `409` 測試）單獨一次提交。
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
