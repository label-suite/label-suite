# System Design

本 change 把「改一個既有帳號，或改這個帳號擁有的資料」的每一條寫入路徑，收斂到同一個「先鎖住帳號、在鎖內重讀、確認仍符合這個動作的前提，才寫入」的入口，並讓繞過入口的程式在 CI 失敗（issue #1017）。範圍與前提照 issue #1017 的兩則「維護者決議（2026-12-11，問答）」共十一點，以下以「決議 N」引用：

- 決議 1：入口管既有帳號本身與它擁有的資料（登入狀態、一次性連結、待驗證 Email 變更、通知設定、頭像回收）；不管新建帳號（註冊、邀請、Seeder）與登出。
- 決議 2：入口固定做「鎖住、重讀、確認存在」，其餘前提由每個動作宣告；本人類要求啟用且未刪除，管理員類只要求未刪除，刪除把已刪除當已完成；改憑證的動作另要求憑證未變；「至少留一位啟用中的系統管理員」留在 06-01 那兩條路自己檢查。
- 決議 3：「憑證未變」比對憑證版本、密碼、Google 連結三者。
- 決議 4：只有登入與改憑證的動作要求憑證未變。
- 決議 5：重查失敗時使用者看到的結果維持各規格現在的寫法，入口只回報哪個前提不成立。
- 決議 6：CI 檢查涵蓋所有申請路徑與頭像回收、孤兒掃描；保留與清除、Seeder 部署腳本不納入。
- 決議 7：06-02 角色設定（PR #992）與 #723 不納入。
- 決議 8：`security-agent-rules` §OWASP 對照 的 A07 列在本 change 改正。
- 決議 9：規格書缺的業務流程另用 spec-writing 補，不在本 change。
- 決議 10：#12 點換 Email 連結與 #16 用連結設定密碼只宣告「可登入」，不比對讀到的憑證；一次性連結即憑證，已在鎖內檢查。`account-email-change` 的「驗證時帳號剛被改過」`409` 分支在先鎖再讀下不會發生，拿掉，由 planner 在 delta 改寫該情境；`docs/specs/` 規格頁不動。
- 決議 11：「改帳號的寫入先經入口」寫成 `docs/development/rules/backend-agent-rules.mdx` 新增的 B16（附 CI 檢查方式），同時依決議 8 改正 `security-agent-rules.mdx` 的 A07 列。
- 決議 12：「只能經入口取得已鎖帳號」改成執行時保證：帳號列鎖只交出一般的 `User`；`LockedAccount` 只能由入口在重查前提通過後以私有憑據建構，`ensure_held` 一併驗證憑據；繞過入口就拿不到合法的已鎖帳號、執行時直接失敗；`ast` 檢查保留作為輔助（見 [§已鎖帳號只由入口簽發](#已鎖帳號只由入口簽發決議-12)）。

不新增端點、request／response 欄位、錯誤碼或資料表；使用者可觀察的差異見 [§四個缺口的修法](#四個缺口的修法) 的 #7、#10，以及 #12 點換 Email 連結不再宣告 `409`（決議 10，見 [§點換 Email 連結拿掉的 409](#點換-email-連結拿掉的-409)）。路徑編號沿用 `system-analysis.md` §寫入路徑盤點 的 #1–#25。

## 元件清單

| 元件                                                                                                                                                                                                                    | 層         | 新增／修改／刪除                         | 職責                                                                                                                                                                                                                                                                                                                                                                                                                              |
| :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- | :--------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AccountWriteGate`（`service/account_gate.py`）                                                                                                                                                                         | Service    | 新增                                     | async 入口。`enter(user_id, requirement, *, with_active_admins=False) -> LockedAccount`：經 `AccountRowLock` 鎖列並重讀，依 `AccountRequirement` 逐項比對，不成立丟 `AccountGateRefused`。不 commit、不 rollback                                                                                                                                                                                                                  |
| `SyncAccountWriteGate`（同檔）                                                                                                                                                                                          | Service    | 新增                                     | 同步版，給每日頭像回收與孤兒掃描的 sync session（#23）。`enter(user_id, requirement) -> LockedAccount`                                                                                                                                                                                                                                                                                                                            |
| `AccountRequirement`、`GateFailure`、`AccountGateRefused`（同檔）                                                                                                                                                       | Service    | 新增                                     | 前提的宣告值物件、五種失敗原因（`missing`、`deleted`、`inactive`、`credentials_changed`、`email_changed`）、帶 `failure` 的例外。`AccountGateRefused` 不繼承 `AppError`，漏接時是 `500`，不會變成某個錯誤碼                                                                                                                                                                                                                       |
| `may_sign_in(user)`（同檔）                                                                                                                                                                                             | Service    | 搬移                                     | 由 `service/session.py` 搬來（`session.py` 要 import 入口，留在原處會循環 import）；`session.py`、`password_link.py` 等改從這裡取                                                                                                                                                                                                                                                                                                 |
| `AccountRowLock`、`SyncAccountRowLock`（`repository/account_lock.py`）                                                                                                                                                  | Repository | 新增                                     | 唯一發出帳號鎖的地方：`acquire(user_id)` 以 `UPDATE users SET updated_at = updated_at WHERE id = :id` 鎖列、`populate_existing` 重讀；`acquire_with_active_admins(user_id)` 先鎖全部啟用中的系統管理員再鎖目標。回重讀後的一般 `User` 或 `None`（帳號不存在），**不交出 `LockedAccount`**（決議 12）；唯讀屬性 `session`。不由 `repository/__init__.py` 匯出                                                                      |
| `LockedAccount`、`Credentials`、`ensure_held`、`StaleAccountLockError`、`ForgedAccountLockError`、`claim_minting_seal`（`repository/locked_account.py`）                                                                | Repository | 新增（`Credentials` 由 `users.py` 搬來） | `LockedAccount` 帶 `id`、重讀後的 `user`、取得它的 session 與當時的 `SessionTransaction`，建構時要出示只登記一次的 seal（決議 12）；`ensure_held(account, session)` 先驗型別與 seal（不符丟 `ForgedAccountLockError`），再確認同一個 session、同一筆仍開著的交易（否則丟 `StaleAccountLockError`），兩者都是 `RuntimeError` 子類                                                                                                  |
| 帳號擁有資料的 repository 寫入方法                                                                                                                                                                                      | Repository | 修改簽章                                 | 第一個參數改成 `account: LockedAccount`，方法開頭呼叫 `ensure_held`，以 `account.id` 取代原本的 `user_id`；逐一列在 [§分層與類別](#分層與類別)                                                                                                                                                                                                                                                                                    |
| `UserRepository` 的 `users` 寫入                                                                                                                                                                                        | Repository | 新增、刪除                               | 新增 `set_profile`、`set_avatar`、`set_password`、`link_google`、`change_google`、`set_google_email`、`change_email`：都改 `account.user` 的屬性再 flush，`credential_version` 以鎖內讀到的值加一。刪除 `lock`、`lock_if_credentials_unchanged`、`_lock_where`、`set_password_if_unchanged`、`link_google_if_unchanged`、`change_email_if_unchanged` 與 `_may_sign_in()`                                                          |
| `ManagedUserRepository`                                                                                                                                                                                                 | Repository | 修改、刪除                               | `set_name`、`set_role`、`deactivate_if_active`、`activate_if_inactive`、`anonymize_if_deactivated` 改收 `LockedAccount`（條件式 `UPDATE` 的狀態條件保留，它們是動作自己的前提）；`lock_active_admins` 搬進 `AccountRowLock`                                                                                                                                                                                                       |
| `AvatarReclaimRepository`（sync）                                                                                                                                                                                       | Repository | 修改、刪除                               | 刪除 `lock_user_and_get_avatar` 與 `LockedAvatar`；`delete` 改收 `LockedAccount`                                                                                                                                                                                                                                                                                                                                                  |
| `AvatarOrphanSweepRepository`                                                                                                                                                                                           | Repository | 修改                                     | `insert_candidate_if_absent` 改收 `LockedAccount`；游標與週期的方法不變（不屬帳號）                                                                                                                                                                                                                                                                                                                                               |
| `AccountSessionRepository`、`RefreshTokenRepository`                                                                                                                                                                    | Repository | 修改                                     | `add`、`touch`、`revoke`、`revoke_all_for_user`、`clear_source_info_for_user`、`revoke_all_except`、`consume_if_unused`、`reissue_if_below` 改收 `LockedAccount`；新增不經入口的 `log_out(session_id, at)` 與 `end_without_logout(session_id, at)`（登出、註冊時結束這台裝置上舊帳號的那一段，決議 1）                                                                                                                            |
| `PasswordTokenRepository`、`EmailChangeRequestRepository`、`NotificationPreferenceRepository`、`UserDeletionRequestRepository`、`AccountChangeRepository.clear_personal_data_of`、`AsyncAvatarReclaimRepository.upsert` | Repository | 修改                                     | 寫入方法改收 `LockedAccount`；讀取方法不變                                                                                                                                                                                                                                                                                                                                                                                        |
| `SessionService`                                                                                                                                                                                                        | Service    | 修改                                     | 刪除 `lock_for_sign_in`、`_lock_for_refresh`；`start`、`revoke_all`、`revoke_others`、`erase_source_info` 改收 `LockedAccount`；`refresh` 改經入口；`logout` 改用 `log_out`，`end_on_this_device` 改用 `end_without_logout`                                                                                                                                                                                                       |
| 其餘 15 個帳號 service                                                                                                                                                                                                  | Service    | 修改                                     | 照 [§25 條路徑的遷移](#25-條路徑的遷移) 改用入口；刪除 `ProfileService._locked_account`、`PasswordResetService._locked`、`UserInvitationService._recheck` 的鎖、`UserAdminService._lock_target`、`UserDeletionService._lock_target`。入口一律在 `__init__` 自己建，不收 `gate`；建構子只多收給測試的 `pause`（testing-agent-rules T6，見 [§service 自己建入口，不收外來的入口](#service-自己建入口不收外來的入口決議-12-的後續)） |
| `create_email_change_verification`（`router/auth.py`）                                                                                                                                                                  | Router     | 修改                                     | `responses` 拿掉 `409: _ERROR`，只宣告 `400`（決議 10）；`EmailChangeVerificationService.verify` 的 docstring 刪掉 `AccountUpdateConflictError`                                                                                                                                                                                                                                                                                   |
| import 契約 `Only the account write gate locks account rows`                                                                                                                                                            | 檢查       | 新增                                     | `backend/pyproject.toml` 的 forbidden 契約，見 [§CI 檢查](#ci-檢查)                                                                                                                                                                                                                                                                                                                                                               |
| `backend/tests/unit/test_account_write_gate.py` 與 `backend/tests/support/account_write_gate_check.py`                                                                                                                  | 檢查       | 新增                                     | 以 `ast` 解析的架構測試，見 [§CI 檢查](#ci-檢查)                                                                                                                                                                                                                                                                                                                                                                                  |

沿用的 `app/core/` 既有元件（依 `backend-modules.mdx` §`core/` 各模組）：`app.core.db.is_write_conflict`（寫入衝突的辨識，入口不攔、呼叫端照舊使用）、`app.core.db.get_db` 與 worker 的 sync session、`app.core.audit.AuditRecorder`（稽核在入口之後、同一筆交易寫）、`app.core.auth.Principal` 與 `AuthenticationRequiredError`、`app.core.clock.utc_now`、`app.core.errors.NotFoundError`。

**新增共用元件前搜過什麼**（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：在 `backend/app/` 搜 `lock`、`FOR UPDATE`、`updated_at=User.updated_at`、`_lock_target`、`lock_for_sign_in`、`may_sign_in`、`Credentials`。結果是帳號模組內有七處各自的鎖（issue #1017 §現況 列的六個加上 `ManagedUserRepository.lock_active_admins`）與三個以條件式 `UPDATE` 代替鎖的寫入，`app/core/` 沒有任何列鎖或「鎖後重讀」的元件（`core/audit.py` 只寫明呼叫端要自己鎖列或比對版本）。入口建在帳號模組內，不放 `app/core/`：它要讀 `users` 的 model、知道哪些表屬於帳號，而 `app.core` 不得 import `app.modules`（契約 `Core does not depend on modules`）；跨模組取用照 [ADR-003 的 D12](../../../docs/development/adr/003-backend-architecture.mdx#d12-跨模組呼叫只走-service-對-service-的公開函式) 經 `account` service 的公開函式，入口本身不對外匯出。

## 入口的介面

```python
class AccountRequirement:  # frozen dataclass
    state: Literal["may_sign_in", "not_deleted", "exists"]
    credentials: Credentials | None = None   # 決議 3：版本、密碼雜湊、Google 連結三者都比
    email: str | None = None                 # 仍是讀到的那個 Email

class AccountWriteGate:
    async def enter(
        self, user_id: uuid.UUID, requirement: AccountRequirement, *, with_active_admins: bool = False
    ) -> LockedAccount: ...

class SyncAccountWriteGate:
    def enter(self, user_id: uuid.UUID, requirement: AccountRequirement) -> LockedAccount: ...
```

- **固定的三步**（決議 2）：鎖列 → 在鎖內以 `populate_existing` 重讀 → 確認存在。PostgreSQL 在 `READ COMMITTED` 下，鎖到列之後的下一個語句讀得到所有已 commit 的值；SQLite 拿到寫鎖之後沒有別的寫入者，重讀即最新。
- **宣告的前提**依序比對，第一個不成立就丟 `AccountGateRefused(failure)`：`missing`（鎖不到列）→ `deleted`（`anonymized_at` 不為空，`state` 是 `may_sign_in` 或 `not_deleted` 時）→ `inactive`（`state` 是 `may_sign_in` 時）→ `credentials_changed` → `email_changed`。順序固定，讓「已刪除又憑證已變」的帳號一律回報 `deleted`，呼叫端的錯誤對應才穩定。
- **入口只回報、不決定結果**（決議 5）：它不 rollback、不轉成 HTTP 錯誤；呼叫的 service 已在既有的 `except BaseException` 裡 rollback，再把 `failure` 換成它原本的錯誤（[§25 條路徑的遷移](#25-條路徑的遷移) 最後一欄）。
- **寫入衝突**：鎖列遇到 SQLite 忙碌或 PostgreSQL 序列化失敗時，driver 錯誤原樣往上丟，呼叫端照舊以 `is_write_conflict` 換成自己的錯誤，入口不吞也不重試。
- **`LockedAccount` 的生命週期**：只在取得它的那一個 session、那一筆交易內有效。每個寫入方法開頭以 `ensure_held` 檢查；commit 或 rollback 之後再用，丟 `StaleAccountLockError`（程式錯誤，`500`）。有重試迴圈的路徑（#7、#9、#15）每一輪都重新 `enter`。它不跨 request、不跨 thread、不放進 Celery 任務參數；`to_thread` 裡的上傳步驟不碰它。
- **`users` 欄位的寫法**：service 不改 `account.user` 的屬性，只呼叫 repository 的寫入方法；repository 改 `account.user` 的屬性再 flush，所以同一筆交易之後讀 `account.user.credential_version`（例如 Google 自動連結後 `SessionService.start` 簽 access token）拿到的是新值。
- **一筆交易只鎖一個帳號**，唯一的例外是 `with_active_admins=True` 先鎖的管理員集合（決議 2 的「至少留一位」仍由 `UserAdminService` 自己數）。

### 已鎖帳號只由入口簽發（決議 12）

`LockedAccount` 是寫入帳號資料的唯一憑據，所以「繞過入口就寫不進去」等於「入口以外拿不到合法的 `LockedAccount`」。這件事改在執行時保證，`ast` 檢查退為輔助。

**誰做什麼**

| 元件                                                                                                                 | 做什麼                                                                                                                                                                                                                                                                                                                                                                                                                     | 不做什麼                          |
| :------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------- |
| `AccountRowLock.acquire`、`acquire_with_active_admins`、`SyncAccountRowLock.acquire`（`repository/account_lock.py`） | 鎖列、以 `populate_existing` 重讀，回重讀後的一般 `User`；鎖不到回 `None`。另以唯讀屬性 `session` 交出建構時的 session                                                                                                                                                                                                                                                                                                     | 不 import、不建構 `LockedAccount` |
| `locked_account.py` 的簽章（seal）                                                                                   | 模組層的 `_seal: object \| None`，初值 `None`。`claim_minting_seal() -> object` 第一次呼叫時建立一個新的 `object()`、記下並回傳；之後再呼叫一律丟 `RuntimeError("locked_account_seal_already_claimed")`                                                                                                                                                                                                                    | 不提供讀回 seal 的函式            |
| `LockedAccount`                                                                                                      | 一般類別（不是 dataclass），`__slots__ = ("_seal", "user", "session", "transaction")`；`__init__(self, seal, *, user, session, transaction)` 在 `seal is not` 已登記的 seal（含尚未有人登記）時丟 `ForgedAccountLockError`（`RuntimeError` 子類，`500`）；`id` 是 `user.id` 的唯讀屬性；`__setattr__` 在建構完成後一律丟 `AttributeError`。不是 dataclass，`dataclasses.replace` 與 `copy.replace` 無從換掉 `user` 或 `id` | —                                 |
| `account_gate.py`                                                                                                    | 模組載入時 `_SEAL = claim_minting_seal()`，全專案唯一一處呼叫。`enter` 先以 `self._lock.acquire(...)` 拿到 `User`，確認 `user.id == user_id`（不符丟 `RuntimeError`），依序比對前提，**全部成立之後**才以 `innermost_transaction(self._session)` 記下目前的交易、`LockedAccount(_SEAL, user=…, session=self._session, transaction=…)` 簽發。前提不成立時什麼都不簽發                                                       | —                                 |
| `AccountWriteGate.__init__(session, *, pause=None)`、`SyncAccountWriteGate.__init__`                                 | 一律自己建 `AccountRowLock(session, pause=pause)`／`SyncAccountRowLock`，不收外來的鎖；`pause` 只能在三個固定位置暫停或觀察，見 [§測試只能讓真的列鎖暫停，不能換掉它](#測試只能讓真的列鎖暫停不能換掉它決議-12-的後續)                                                                                                                                                                                                     | 不接受 `lock=`                    |
| `ensure_held(account, session)`                                                                                      | 依序確認：`type(account) is LockedAccount`；`account._seal` 就是已登記的 seal；`account.session is session`；取得時的交易仍是目前交易鏈上、還開著的一筆。前兩項不成立丟 `ForgedAccountLockError`，後兩項丟 `StaleAccountLockError`                                                                                                                                                                                         | —                                 |

seal 只登記一次，所以哪一段程式先呼叫 `claim_minting_seal`，就只有它能簽發；入口以外的程式先搶走時，`account_gate.py` 載入就失敗，應用程式與每一個 import 入口的測試都起不來，不會靜默地讓別人簽發。`account_gate.py` 不可 `importlib.reload`：第二次載入也會因為 seal 已登記而失敗。

**執行時保證的**

1. 每個以 `ensure_held` 開頭的寫入方法，收到下列任一種都在第一個 SQL 語句之前失敗：`uuid.UUID`、一般 `User`、列鎖交回的值、`LockedAccount` 以外的型別（含子類別與鴨子型別）、不帶 seal 或帶錯 seal 而建不起來的物件、另一個 session 或已結束交易的 `LockedAccount`。
2. 合法的 `LockedAccount` 只會在入口裡、這筆交易鎖到列並重讀之後、宣告的前提全部成立時產生；前提不成立時沒有任何 `LockedAccount` 存在，呼叫端只拿到 `AccountGateRefused`。
3. 搭配既有的 `ensure_owned` 與擁有者條件，持有 A 的 `LockedAccount` 寫不到 B 擁有的列。
4. 每個 service 的入口是它自己在 `__init__` 建的真入口；18 個 service、入口與列鎖都不可繼承，service 的 `_gate` 與入口的 `_lock` 綁定後不能再指派，入口的實例方法不可替換，列鎖只認確切的 `AsyncSession`／`Session`；所以 service 原始碼裡寫在 `enter` 那一行的 `state`，就是在鎖內重讀的那一列上被檢查的條件。

**仍要靠靜態檢查與審查的**（Python 沒有真正的私有）

- 寫入方法真的以 `ensure_held` 開頭、沒有不收 `LockedAccount` 就寫的方法：G1。
- service、router、`tasks.py` 不自己改欄位或下 SQL：G2。
- 刻意取出 seal：讀 `account_gate._SEAL`、讀任何物件的 `._seal`、在 `account_gate.py` 以外呼叫 `claim_minting_seal`；以 `object.__new__(LockedAccount)`、`object.__setattr__` 繞過 `__init__` 與 `__setattr__`。這些都要寫出明確的名稱，由 G5 擋下（換掉列鎖的路已經不存在：入口不收 `lock=`，`pause` 換不掉 SQL 與重讀結果），`exec`／`eval`／`getattr` 動態取名仍是放過的寫法，靠審查。
- 原生 SQL（`text("UPDATE users …")`）完全不經 repository 的寫入方法，執行時保證管不到，靠審查（B16 已列為檢查放過的寫法）。
- 交給入口的**輸入**（要鎖哪個帳號、`credentials` 與 `email` 的比對值）來自 service 自己的讀取；讀取用的 repository 只由測試替換，正式程式不傳由 G6 擋。`enter` 那一行宣告的前提對不對，靠審查與各路徑的測試。
- 在類別上改入口或列鎖的方法、事後改 `service._gate`：G6。

**`ast` 檢查各規則的新定位**

| 規則 | 決議 12 之後                                                                                                                                                                                                                                      | 三個 Codex 繞過的處理                                                                                                                                                                                                                                                                                                                  |
| :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1   | 仍是主力：執行時保證只在寫入方法呼叫 `ensure_held` 時成立。要求不變：寫入方法收 `LockedAccount` 參數（不限第一個位置）且 docstring 之後的第一個敘述是 `ensure_held(<那個參數>, self._session)`                                                    | 「`LockedAccount` 參數不在第一位騙過 G1、逃出 G3 的名單」：G1 已要求對那個參數呼叫 `ensure_held`，執行時照樣擋；不再修 G3 的名單                                                                                                                                                                                                       |
| G2   | 仍是主力，不變                                                                                                                                                                                                                                    | —                                                                                                                                                                                                                                                                                                                                      |
| G3   | 對安全性**多餘**：傳進寫入方法的不是入口簽發的值，執行時就失敗（也過不了 `mypy --strict`）。保留它，只為了讓三份修正前的反例在 CI 的單元測試就失敗、訊息指向入口，不必真的跑舊程式                                                                | 「helper 標成回傳 `LockedAccount` 就被信任、把列鎖的值洗白」：列鎖不再交出 `LockedAccount`，helper 拿到的是 `User`，要變成 `LockedAccount` 只能持有 seal；不修                                                                                                                                                                         |
| G4   | 輔助：建構處改成只准 `service/account_gate.py`（`repository/account_lock.py` 不再建構）。少了 seal 的建構在執行時就失敗，G4 只是讓這種錯誤在 CI 更早出現                                                                                          | —                                                                                                                                                                                                                                                                                                                                      |
| G5   | 仍是主力，但只守 seal：`_SEAL`、`._seal`、`claim_minting_seal`、`object.__new__(LockedAccount)`、對 `LockedAccount` 實例的 `object.__setattr__`；`lock=` 已從入口刪除，不必再擋或解析別名；指名 `AccountRowLock`、`SyncAccountRowLock` 保留為輔助 | 「以檔名豁免並提早 return」：改成以完整路徑 `app/modules/account/service/account_gate.py` 豁免，且只豁免「`claim_minting_seal`、`_SEAL`」，不提早 return；入口檔裡的 `._seal` 讀取與 G1–G4 照常檢查。另加一個同名但不同路徑的樣本斷言不被豁免。第三輪審查的「`Gate = AccountWriteGate; Gate(db, lock=fake)`」因 `lock=` 刪除而不再成立 |

**測試注入**：測試經 service 的 `pause=` 在真的列鎖的固定位置暫停，見下一節；簽發仍由入口做。測試要直接呼叫 repository 寫入方法時，`tests/support/locked.py` 的 `locked(db, user)` 改成經 `AccountWriteGate(db).enter(user.id, AccountRequirement(state="exists"))` 取得，不再自己呼叫列鎖。新增的執行時測試（兩種資料庫）：手建 `LockedAccount` 丟 `ForgedAccountLockError`；列鎖交回的 `User`、`uuid.UUID`、`LockedAccount` 子類別的實例交給一個寫入方法時丟 `ForgedAccountLockError` 且沒有任何 SQL 送出；第二次 `claim_minting_seal` 丟 `RuntimeError`；對入口傳 `lock=` 丟 `TypeError`；暫停點在 `target_locked` commit 或 rollback 時丟 `RuntimeError("account_lock_released_during_pause")` 且不簽發；前提不成立時入口沒有簽發任何 `LockedAccount`。

### 測試只能讓真的列鎖暫停，不能換掉它（決議 12 的後續）

入口不再接受注入的列鎖。只要能換掉 `acquire`，同一個 session 的假鎖就能不發 `UPDATE`、交回一個合成或過期的 `User`，照樣拿到帶 seal 的 `LockedAccount`；檢查 `lock.session is session` 擋不住，G5 以名稱比對也擋不住 `Gate = AccountWriteGate; Gate(db, lock=fake)` 這種別名。所以改成：入口一律自己建真的列鎖，測試只能在列鎖的固定位置插入暫停或觀察，SQL 由真的列鎖照常發出。

**介面**

```python
LockPoint = Literal["before_admins", "before_target", "target_locked"]
AsyncLockPause = Callable[[LockPoint, uuid.UUID], Awaitable[None]]
SyncLockPause = Callable[[LockPoint, uuid.UUID], None]

class AccountWriteGate:
    def __init__(self, session: AsyncSession, *, pause: AsyncLockPause | None = None) -> None:
        self._lock = AccountRowLock(session, pause=pause)   # 一律是這一個類別，不收外來的鎖

class SyncAccountWriteGate:
    def __init__(self, session: Session, *, pause: SyncLockPause | None = None) -> None:
        self._lock = SyncAccountRowLock(session, pause=pause)
```

- `lock=` 參數刪除；`_own_lock` 與 `RuntimeError("account_lock_other_session")` 一併刪除。傳 `lock=` 在 `mypy --strict` 與執行時（`TypeError`）都失敗，不必再靠 G5 認名稱或別名。
- 列鎖的 `acquire` 與 `acquire_with_active_admins` 在三個固定位置 `await pause(point, user_id)`（同步版直接呼叫），回傳值一律忽略：

  | 位置            | 何時                                               | 只在哪條路徑              |
  | :-------------- | :------------------------------------------------- | :------------------------ |
  | `before_admins` | 鎖管理員集合的 `UPDATE` 之前                       | `with_active_admins=True` |
  | `before_target` | 鎖目標帳號的 `UPDATE` 之前；有管理員集合時在它之後 | 每一條                    |
  | `target_locked` | 目標帳號的 `UPDATE` 之後、重讀之前，列鎖已持有     | 每一條                    |

- **重讀永遠在最後一個暫停點之後**，重讀與簽發之間不執行任何外來程式碼。暫停點拿不到 `User` 物件，也沒有回傳值可以替換它；交給入口的 `User` 一定是真的 `UPDATE` 鎖住之後、以 `populate_existing` 從資料庫讀回來的那一列。
- **暫停期間不能結束交易**：列鎖在發出目標 `UPDATE` 時記下最內層的交易，重讀之後以與 `ensure_held` 相同的交易鏈比對確認它仍開著；暫停點在中途 commit 或 rollback（鎖已放掉）時丟 `RuntimeError("account_lock_released_during_pause")`，不簽發。
- 暫停點丟出的例外原樣往上傳，入口不吞；呼叫端照舊 rollback。
- `pause` 不是安全邊界：正式程式傳了它，最多只能延後鎖、在鎖之前或持鎖時用同一個 session 做別的事，換不掉列鎖的 SQL 與重讀結果，也結束不了鎖而不被發現。所以不必再以靜態檢查禁止 `pause=`；正式程式不傳它靠審查即可。

**既有測試替身怎麼改**（行為對照：原本覆寫 `acquire` 時在 `super().acquire` 之前做的事 = `before_target`，之後做的事 = `target_locked`）

| 替身                                                     | 所在                                                                                                                                                                                                                                                                         | 改成                                                                                                                                                       | 保住的交錯                                                                                                                                                                                                         |
| :------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PausingLock`（第一次鎖之前跑一次 `before_lock`）        | `test_profile_write_after_deletion.py`、`test_self_service_after_deletion.py`、`test_email_change_verification_interleaving.py`、`test_email_change_resend_after_deactivation.py`、`test_notification_preferences_after_deactivation.py`、`test_password_link_lock_order.py` | 共用輔助 `tests/support/locked.py` 的 `pause_once(point, action)`：在第一次到達 `before_target`（有管理員集合的路徑則是 `before_admins`）時跑一次 `action` | 授權之後、鎖之前另一條連線停用、刪除或改憑證並 commit                                                                                                                                                              |
| `HoldingLock`（鎖住後持有到放行）                        | `test_password_link_lock_order.py`                                                                                                                                                                                                                                           | `target_locked` 時 `holding.set()` 再 `await release.wait()`                                                                                               | 停用持有 `users` 列時，設定密碼的交易等在它的 `UPDATE`                                                                                                                                                             |
| `HoldingAdmins`（鎖完管理員、鎖目標之前交出控制）        | `test_user_account_status_concurrency.py`                                                                                                                                                                                                                                    | `before_target`                                                                                                                                            | 管理員集合已鎖、目標未鎖時另一個停用進來等待；`before_target` 在管理員路徑一定在集合 `UPDATE` 之後，非管理員路徑則是第一個點，與原本覆寫 `acquire`（被 `acquire_with_active_admins` 與一般路徑共用）的觸發時機相同 |
| `HoldingTarget`（鎖住目標後交出控制）                    | `test_user_delete_concurrency.py`                                                                                                                                                                                                                                            | `target_locked`                                                                                                                                            | 兩個刪除同時進行，第二個等在目標列                                                                                                                                                                                 |
| `RecordingLock`（記一筆 `lock users`）                   | `test_email_change_lock_order.py`                                                                                                                                                                                                                                            | `before_target` 時把 `"lock users"` 加進 `calls`                                                                                                           | 語句順序 `users` 先於待驗證的 Email 變更                                                                                                                                                                           |
| `_Holding`（同步，鎖住後持有）                           | `test_avatar_orphan_sweep_concurrency.py`                                                                                                                                                                                                                                    | 同步 `target_locked`                                                                                                                                       | 掃描持有帳號列時，個人資料儲存等它                                                                                                                                                                                 |
| `_Reaching`（同步，鎖之前發信號）                        | 同上                                                                                                                                                                                                                                                                         | 同步 `before_target`                                                                                                                                       | 掃描即將鎖帳號時另一邊動作                                                                                                                                                                                         |
| `_Interfering`（同步，鎖第二個帳號之前讓另一條連線動作） | `test_avatar_orphan_sweep_resume.py`                                                                                                                                                                                                                                         | 同步 `before_target`，`user_id == owner` 時才呼叫 `act(db)`；`db` 由工廠閉包帶入，不再從 `self.session` 取                                                 | 移動游標或搶寫鎖之後，這個物件不被略過                                                                                                                                                                             |

`tests/support/avatar_sweeps.py` 的 `LockFactory = Callable[[Session], SyncAccountRowLock]` 改成 `PauseFactory = Callable[[Session], SyncLockPause]`，`sweep(..., pause=...)` 把 `pause(db)` 交給 `AvatarReclaimService`／`AvatarOrphanSweepService`，由它們自己建入口。每一種交錯原本插在哪裡，改後仍插在同一個位置之前或之後，所以斷言不必放寬；`target_locked` 在重讀之前而不是之後，對這些測試沒有差別，因為持鎖期間 `users` 那一列不會被別人改，重讀早一點或晚一點讀到的都一樣。

**G5 的新範圍**

`lock=` 不存在之後，G5 不再擋 `lock=` 也不必解析別名。它只剩 seal 相關的部分：只有 `app/modules/account/service/account_gate.py` 能呼叫 `claim_minting_seal` 或指名 `_SEAL`，任何檔都不得讀 `._seal`、`object.__new__(LockedAccount)`、在 `LockedAccount` 類別本體以外 `object.__setattr__`；指名 `AccountRowLock`／`SyncAccountRowLock` 這一項保留為輔助（拿到列鎖也只得到 `User`，執行時已無法簽發），與 import 契約重疊。

### service 自己建入口，不收外來的入口（決議 12 的後續）

18 個帳號 service 原本收 `gate=`。正式程式可以傳一個 `AccountWriteGate` 子類別，或任何包住真入口的物件，在 `enter()` 裡改用較弱的前提（例如 `exists`）呼叫真的入口；真的入口照樣簽發帶 seal 的 `LockedAccount`，repository 照樣寫入。這樣 service 原始碼裡寫的前提就不是實際被檢查的那一個。問題出在「組合」而不是繼承：包裝物件不需要繼承誰，所以只禁止子類別不夠，接縫本身要拿掉。

**改法**

- 18 個 service（`ProfileService`、`NotificationPreferenceService`、`EmailChangeService`、`EmailChangeVerificationService`、`GoogleLoginService`、`GoogleLinkService`、`GoogleAccountChangeService`、`PasswordLoginService`、`PasswordChangeService`、`PasswordResetService`、`PasswordLinkService`、`RegistrationService`、`SessionService`、`UserAdminService`、`UserDeletionService`、`UserInvitationService`，同步的 `AvatarReclaimService`、`AvatarOrphanSweepService`）刪掉 `gate` 參數，改收 `pause: AsyncLockPause | None = None`（同步版 `SyncLockPause`），在 `__init__` 一律 `self._gate = AccountWriteGate(db, pause=pause)`。正式程式沒有任何一處傳 `gate=` 或 `pause=`，依賴工廠與 `tasks.py` 不必改。
- **前提只能寫在呼叫 `enter` 的那一行**：每個 `self._gate.enter(...)` 的 `requirement` 是同一個 service 檔裡寫出的 `AccountRequirement(...)`。執行時的保證因此是「service 原始碼裡寫在 `enter` 那一行的前提，就是被檢查的前提」；那一行寫得對不對，仍靠審查與各路徑的測試。
- **入口與列鎖不可繼承、不可改**：`AccountWriteGate`、`SyncAccountWriteGate`、`AccountRowLock`、`SyncAccountRowLock` 定義 `__init_subclass__` 一律丟 `TypeError`，並設 `__slots__`，實例上不能以 `gate.enter = …` 換掉方法。在類別上改屬性（`AccountWriteGate.enter = …`、`setattr(AccountWriteGate, …)`）由 G6 擋。
- **帳號 service 也不可繼承，`_gate` 綁定後不能換**：只禁止入口被繼承還不夠。一個 service 的子類別可以先 `super().__init__()`，再把 `self._gate` 換成包住真入口、以 `exists` 呼叫它的物件；繼承下來的寫入方法照樣拿到帶 seal 的 `LockedAccount`，卻沒有經過原本宣告的檢查。所以：
  - 18 個 service 都套上 `account_gate.py` 的類別裝飾器 `@sealed_service`（同時標 `typing.final`，讓 `mypy --strict` 也擋子類別）。它做兩件事：設 `__init_subclass__`，任何子類別在定義時就丟 `TypeError("account_service_is_final")`；設 `__setattr__`，`_gate` 一旦有值，再指派就丟 `AttributeError("account_gate_already_bound")`。類別不可繼承，這個 `__setattr__` 也就不會被子類別蓋掉。
  - 兩個入口以同一種 `__setattr__` 守住 `_lock`：建構時指派一次，之後再指派就丟 `AttributeError`。
  - 執行時仍放過的只剩刻意繞過 `__setattr__` 的寫法：`object.__setattr__(service, "_gate", …)`、改 `vars(service)` 或 `__dict__`。這些由 G6 擋（第一種），或列入檢查放過的寫法靠審查（後兩種，與 `exec`／`eval` 同類）。
  - 新增的執行時測試會自己找出要檢查的類別：在 `app/modules/account/service/` 底下，凡是 `__init__` 指派 `self._gate` 的類別都要能被找到，並逐一斷言三件事：定義子類別丟 `TypeError`；建好之後再指派 `_gate` 丟 `AttributeError`；它在 18 個 service 的名單上。名單與實際找到的類別不一致時，測試失敗。兩個入口另外斷言 `_lock` 不能再指派。
- **列鎖只認真的 session**：`AccountRowLock` 要求 `type(session) is AsyncSession`，`SyncAccountRowLock` 要求 `type(session) is Session`，不是就丟 `RuntimeError("account_lock_untrusted_session")`。否則一個包住真 session、只在鎖的 `UPDATE` 上說謊的代理物件，就能讓入口簽發，而 repository 經同一個代理寫進真的資料庫。`get_db` 與測試的 `async_sessionmaker` 產生的就是 `AsyncSession` 本身；同步的 `sessionmaker` 會產生動態子類別，所以 `app/core/worker_db.py` 改成直接建 `Session`（見下方「worker 的 session 與其餘測試的搬遷」第 1 點）。檢查放在列鎖的建構子，入口一建好就失敗。信任的底線因此是 SQLAlchemy 本身與 `account_gate.py`、`account_lock.py`、`locked_account.py` 三個檔。

**逐一盤點會替換協作者的建構子參數**

「削弱前提」指讓 `LockedAccount` 在宣告的前提不成立時仍被簽發，或讓 service 寫的前提不是被檢查的那一個；「削弱擁有者保證」指持有 A 的 `LockedAccount` 卻寫到 B 的列。

| 參數                                                                                                                                                                                              | 出現在                                    | 正式程式怎麼給                                                                                         | 換掉後能不能削弱前提或擁有者保證                                                                                                                                                                                                                                                                                                                                                                                         | 處置                                                                                                                                                                                           |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------- | :----------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gate`                                                                                                                                                                                            | 18 個 service                             | 不給（各自 `or AccountWriteGate(db)`）                                                                 | **能**：包裝物件以較弱的前提呼叫真入口；子類別在 `__init__` 換掉 `self._gate` 也是同一個效果                                                                                                                                                                                                                                                                                                                             | 刪除，改成 `pause`；18 個 service 以 `@sealed_service` 禁止繼承、`_gate` 綁定後不能再指派                                                                                                      |
| `lock`（入口）                                                                                                                                                                                    | 兩個入口                                  | —                                                                                                      | 已刪除（前一輪）                                                                                                                                                                                                                                                                                                                                                                                                         | —                                                                                                                                                                                              |
| `pause`                                                                                                                                                                                           | 入口、列鎖，以及改後的 18 個 service      | 不給                                                                                                   | 不能：拿不到 `User`、換不掉鎖的 SQL 與重讀，暫停中結束交易會被發現                                                                                                                                                                                                                                                                                                                                                       | 保留，只給測試                                                                                                                                                                                 |
| `db`／`session`                                                                                                                                                                                   | 所有 service、入口、列鎖                  | `get_db`（`async_sessionmaker` 產生 `AsyncSession` 本身）、`worker_session`（改成直接 `Session(...)`） | 代理物件可以假造鎖                                                                                                                                                                                                                                                                                                                                                                                                       | 列鎖在建構時要求確切的 `AsyncSession`／`Session` 型別；`app/core/worker_db.py` 改成直接建 `Session`，見下方第 1 點；`LockedAccount` 綁在這個 session，別的 session 上的寫入被 `ensure_held` 擋 |
| 寫入用的 repository（`users`、`managed`、`tokens`、`email_changes`、`requests`、`preferences`、`avatar_reclaims`、`deletion_requests`、`changes`、`refresh_tokens`、兩個每日工作的 `repository`） | 16 個 service                             | 不給（各自 `or XRepository(db)`）                                                                      | 寫入：不能。替身要寫進資料庫只能呼叫真的寫入方法，那些方法以 `ensure_held` 開頭、帶擁有者條件與 `ensure_owned`；替身自己下 SQL 違反 G1／G2，而且拿不到 seal 也簽不出 `LockedAccount`。讀取：替身可以回假的讀取結果，影響交給入口的**輸入**（要鎖哪個帳號、比對用的 `credentials` 與 `email`），例如回「目前的憑證」讓 `credentials_changed` 永遠不成立。但 `state`（啟用、未刪除）一定在鎖內重讀的那一列上判斷，不受影響 | 保留給測試（T6）；正式程式不傳由 G6 擋。讀取替身能改的是「輸入」，不是「檢查」，列為靜態保證                                                                                                   |
| `sessions`（`SessionService`）                                                                                                                                                                    | 10 個 service                             | 依賴工廠以 `get_session_service` 給真的                                                                | 不能：它收到的是呼叫端已簽發的 `LockedAccount`，只能寫這個帳號的登入狀態；它自己的 `refresh` 以自己的入口與前提簽發。換成別的實作最多少做撤銷，屬業務正確性，由各路徑的測試抓                                                                                                                                                                                                                                            | 保留                                                                                                                                                                                           |
| `flow`（`GoogleOidcFlow`）                                                                                                                                                                        | 三個 Google service                       | 依賴工廠給真的                                                                                         | 前提：不能。它決定的是「這個 Google 身分是誰」，屬認證；換掉能偽造身分，但不是入口的保證                                                                                                                                                                                                                                                                                                                                 | 保留；正式程式只由依賴工廠給                                                                                                                                                                   |
| `authorizer`                                                                                                                                                                                      | `EmailChangeVerificationService`          | `get_authorizer`                                                                                       | 前提：不能。它判斷編輯格，在入口之後、以鎖內讀到的角色判斷；換掉會略過權限格，屬授權第 3 步，不是入口的保證                                                                                                                                                                                                                                                                                                              | 保留                                                                                                                                                                                           |
| `reauth`、`limit`、`lockout`                                                                                                                                                                      | 改密碼、換 Email、Google 連結與更換、登入 | 依賴工廠給真的                                                                                         | 不能：它們是嘗試次數與計數，在入口之前                                                                                                                                                                                                                                                                                                                                                                                   | 保留                                                                                                                                                                                           |
| `hasher`                                                                                                                                                                                          | 登入、改密碼、用連結設密碼、註冊、Seeder  | 不給（預設 `PasswordHasher()`）                                                                        | 前提：不能。登入時它驗密碼，換掉能讓錯的密碼通過，屬認證；`credentials` 比對的是讀到與鎖內的雜湊值，與 hasher 無關                                                                                                                                                                                                                                                                                                       | 保留給測試；正式程式不傳由 G6 擋                                                                                                                                                               |
| `clock`、`timer`、`policy`、`code_source`、`events`、`registry`、`composer`、`mail`、`unsent_link`、`storage`、`listing`、`mail_configured`、`email_change_available`、`codec`、`csrf_key`        | 各 service 與每日工作                     | 依賴工廠、`tasks.py` 或預設值                                                                          | 不能：時間、上限、寄信、儲存與設定值都不經過入口，也不產生 `LockedAccount`                                                                                                                                                                                                                                                                                                                                               | 保留                                                                                                                                                                                           |
| `reclaim_avatar_objects(db, root, *, clock, timer, sweep_policy)`                                                                                                                                 | `tasks.py`                                | 每日工作給                                                                                             | 不能：只傳時間與政策，兩個 service 自己建入口                                                                                                                                                                                                                                                                                                                                                                            | 不變                                                                                                                                                                                           |

G6 是新的靜態輔助，只看關鍵字名稱，所以被呼叫的類別取了別名也照樣擋：在 `app/` 裡，任何呼叫傳 `gate=`、`lock=`、`pause=`、`hasher=`（`ReauthLimitService` 例外）或上表寫入用 repository 的參數名，都算違規；帳號 service 的建構呼叫裡出現 `**` 展開也算違規；只有 18 個 service 與兩個入口自己類別本體裡的 `__init__` 可以指派 `self._gate`／`self._lock`（以 `ClassDef` 的名稱與所在的完整路徑判斷，不是「任何 `__init__`」），其他地方指派 `._gate`、`._lock`，或以 `setattr`／`object.__setattr__` 帶字面的 `"_gate"`、`"_lock"`，都算違規；以及對四個不可繼承類別指派屬性或 `setattr`；以及在 `app/` 或 `tests/` 定義繼承 18 個 service 之一的類別（執行時本來就會丟 `TypeError`，靜態檢查讓錯誤在 CI 更早出現）。

**目前繼承這 18 個 service 的類別**（以 `ast` 掃過 `app/` 與 `tests/`；正式程式一個都沒有）

| 子類別             | 所在                                                                                                                                                                               | 繼承的 service               | 用途                                                                                            | 改法                                                                                                                                                                                                                                                                                                                    |
| :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------- | :---------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RefusingLinks`    | `tests/unit/account/test_google_link_router.py:39`                                                                                                                                 | `GoogleLinkService`          | router 單元測試，以 `dependency_overrides` 換上一個 `complete` 直接丟錯的 service（單元層允許） | 改成不繼承的普通類別，只實作 `complete`；交給 `dependency_overrides` 時以 `cast(GoogleLinkService, …)` 標型別。它本來就沒有呼叫 `super().__init__()`，也不碰入口，行為不變                                                                                                                                              |
| `RefusingChanges`  | `tests/unit/account/test_google_change_router.py:40`                                                                                                                               | `GoogleAccountChangeService` | 同上，換更換 Google 的 `complete`                                                               | 同上，以 `cast(GoogleAccountChangeService, …)`                                                                                                                                                                                                                                                                          |
| `NotifyingChanges` | `tests/unit/account/test_google_change_router.py:122`                                                                                                                              | `GoogleAccountChangeService` | 同上，`complete` 回固定的通知、`notify` 記錄呼叫                                                | 同上，實作 `complete` 與 `notify` 兩個方法                                                                                                                                                                                                                                                                              |
| `FailingSessions`  | `tests/integration/account/test_password_link_service.py:54`、`test_google_change_failures.py:388`、`test_password_change_atomicity.py:53`、`test_email_change_cancellation.py:73` | `SessionService`             | 交給被測 service 的 `sessions=`，讓 `revoke_all` 在其他寫入之後失敗，驗證整筆交易 rollback      | 改成組合：`tests/support/sessions.py` 新增 `FailingRevocation`，建構時收一個真的 `SessionService`，`revoke_all` 丟指定的錯，其餘屬性以 `__getattr__` 轉給真的那一個；以 `cast(SessionService, …)` 交給 `sessions=`。`sessions` 參數的盤點結論不變：它只拿到呼叫端已簽發的 `LockedAccount`，換掉不能削弱前提或擁有者保證 |
| `RevocationFails`  | `tests/integration/account/test_email_change_atomicity.py:39`                                                                                                                      | `SessionService`             | 同上，`revoke_all` 丟 `RuntimeError`                                                            | 同上，用 `FailingRevocation(real, RuntimeError("revoke_all failed"))`                                                                                                                                                                                                                                                   |
| `PausingSessions`  | `tests/integration/account/test_self_service_after_deletion.py:235`                                                                                                                | `SessionService`             | 只是建構方便：以 `pause=_pausing(pause)` 建真的 `SessionService`                                | 改成函式 `_pausing_sessions(db, pause) -> SessionService`，回 `SessionService(db, codec=…, csrf_key=…, pause=_pausing(pause))`                                                                                                                                                                                          |

斷言都不改：失敗注入的位置（`revoke_all`）與時機相同，router 單元測試換上的物件行為相同。

**沒有資料庫的單元測試**：選 (a)，移到整合測試用真的 session

`gate=` 拿掉之後，service 一定以真的入口鎖它收到的 session；列鎖又只認確切的 `AsyncSession`／`Session`，所以假 session 簽不出 `LockedAccount`，也不再有 `GateDouble` 能塞進去。三個選項比較：

- (a) 移到整合測試，用真的 SQLite 與 PostgreSQL session（既有 fixture，schema 由 Alembic 建），repository 照樣可以換成記錄呼叫的替身，只有入口與列鎖是真的。不新增任何正式程式的接縫。
- (b) 經 `test_locked_account.py` 的假 session 讓真入口簽發：與「列鎖只認確切的 session 型別」衝突；為了它放寬型別檢查，就把代理 session 的漏洞開回來。不採用。
- (c) 測試專用的簽發路徑（例如只在測試設定下開放的工廠）：任何只靠設定或旗標開關的後門，正式程式都可能打開，等於新的接縫。不採用。

採 (a)。受影響的檔案與改法：

| 檔案                                                     | 改法                                                                                                                                                                                                                                                                                               |
| :------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/account/test_password_reset_service.py`      | 移到 `tests/integration/account/`，假 session 換成真的 session；呼叫順序裡的 `"lock"` 由 `pause` 在 `before_target` 記錄，`"get_by_id"` 拿掉（重讀在列鎖裡，不再是替身的呼叫）                                                                                                                     |
| `tests/unit/account/test_password_reset_router.py`       | 移到 `tests/integration/account/test_password_reset_request_after_response.py`，不用 `dependency_overrides`，改在外部邊界觀察時序，見下方第 3 點                                                                                                                                                   |
| `tests/unit/account/test_password_link_service.py`       | 同上                                                                                                                                                                                                                                                                                               |
| `tests/unit/account/test_avatar_reclaim_service.py`      | 移到整合測試，用 worker 的 sync session；`SyncGateDouble` 拿掉                                                                                                                                                                                                                                     |
| `tests/unit/account/test_avatar_orphan_sweep_service.py` | 同上                                                                                                                                                                                                                                                                                               |
| `tests/unit/account/test_locked_account.py`              | 不需要簽發的部分留在單元測試（手建 `LockedAccount` 丟 `ForgedAccountLockError`、`ensure_held` 先驗偽造再驗過期、建構後不能改屬性、四個類別不可繼承）；需要真簽發的部分（過期判斷）移到 `test_account_write_gate_runtime.py`；「正式 repository 拒絕 `StandIn`」那一案刪除，因為 `StandIn` 不再存在 |
| `tests/support/locked.py`                                | 刪除 `GateDouble`、`SyncGateDouble`、`StandIn`；保留 `locked(db, user)`（經真入口）與 `pause_once`                                                                                                                                                                                                 |
| `tests/unit/account/test_registration_service.py`        | 整檔移到 `tests/integration/account/test_registration_service.py`，見下方第 2 點                                                                                                                                                                                                                   |
| `tests/unit/account/test_google_flow_clock.py`           | 拆開：兩個只測 `GoogleOidcFlow` 的留下，兩個要建 `GoogleLoginService` 的移到 `tests/integration/account/test_google_login_clock.py`，見下方第 2 點                                                                                                                                                 |

`account_gate.check_requirement` 不再需要公開給測試，回到模組內的私有函式。

**worker 的 session 與其餘測試的搬遷**（決議 12 的後續）

1. **worker 的 session 改成直接建 `Session`**（採 (a)）。SQLAlchemy 2.1 的同步 `sessionmaker(...)` 會產生一個動態子類別，`type(sessionmaker(engine)()) is Session` 不成立（已在本機驗證；`async_sessionmaker` 產生的就是 `AsyncSession` 本身），所以 `app/core/worker_db.py` 目前交出的每一個 session 都會被 `SyncAccountRowLock` 拒絕，每日頭像回收與孤兒掃描全部失敗。
   - 改法：`WorkerDatabase` 不再保存 `sessionmaker`，只保存這個行程的 engine；`session()` 每次以 `Session(self._engine, expire_on_commit=False)` 建立。engine 的建立、跨行程丟棄與 `dispose` 不變，`session()` 的 rollback 與 close 行為不變。
   - 不採 (b)「列鎖也接受這個 sessionmaker 產生的類別」：要把某個工廠的動態類別登記成可信，等於多一個可以被別的工廠冒用的接縫。不採 (c)「放寬成 `isinstance(session, Session)`」：子類別可以覆寫 `execute`，代理 session 的漏洞就回來了。
   - 守住這個改動：`tests/integration/test_worker_session.py` 加一條斷言 `type(session) is Session`，之後有人改回 `sessionmaker` 時在這裡就失敗，不必等到每日工作的測試。
   - 其他建立同步 session 的地方都不受影響：

   | 位置                                                                                                                                                                                                                                                                                                                                | 怎麼建                                           | 受不受影響                                             |
   | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------- | :----------------------------------------------------- |
   | `app/core/worker_db.py`                                                                                                                                                                                                                                                                                                             | `sessionmaker(...)`                              | **受影響**，改成直接 `Session(...)`（上面）            |
   | `app/worker.py`、`app/modules/account/tasks.py` 的每日工作                                                                                                                                                                                                                                                                          | 經 `worker_session` → `WorkerDatabase.session()` | 隨上一列修好，不用改                                   |
   | `app/scripts/create_seeder.py`、`app/core/db.py` 的 `create_sessionmaker`                                                                                                                                                                                                                                                           | `async_sessionmaker`                             | 不受影響：產生的就是 `AsyncSession`；Seeder 也不經入口 |
   | `tests/support/worker_db.py`、`tests/support/avatar_sweeps.py` 與以 worker 跑每日工作的整合測試（`test_avatar_reclaim.py`、`test_avatar_orphan_sweep_*.py`、`test_account_retention*.py`、`test_audit_retention*.py`、`test_user_delete_avatar.py`、`test_profile_avatar_transactions.py`、`admin/test_role_matrix_changes.py` 等） | 經 `WorkerDatabase.session()`                    | 隨第一列修好，不用改                                   |
   | 整合測試裡直接 `Session(engine)` 的地方（`test_account_write_gate.py`、`test_account_write_gate_runtime.py`、`test_account_write_gate_seams.py`、`test_avatar_reclaim_service.py`、`test_avatar_orphan_sweep_service.py`）                                                                                                          | `Session(...)`                                   | 不受影響：就是 `Session` 本身                          |
   | 單元測試裡未綁定的 `Session()`（`test_audit_recorder.py`、`test_audit_registry.py`、`test_audit_summary_view.py`、`account/test_google_audit.py`）                                                                                                                                                                                  | `Session()`                                      | 不受影響：不經入口                                     |
   | 測試裡的 `async_sessionmaker(...)` 與 `app.state.sessionmaker()`                                                                                                                                                                                                                                                                    | `async_sessionmaker`                             | 不受影響：產生的就是 `AsyncSession`                    |

   型別檢查放在 `AccountRowLock.__init__`／`SyncAccountRowLock.__init__`，入口一建好就失敗，不必等到第一次 `enter`。

2. **另外兩個在假 session 上建 service 的單元測試也搬到整合測試**（照 T1 與上面的 (a)）。入口在 service 的 `__init__` 建、列鎖在建構時就驗 session 型別，假 session 或 `None` 連 service 都建不起來。
   - `tests/unit/account/test_registration_service.py`（15 個測試函式，展開參數後 24 個案例）整檔移到 `tests/integration/account/test_registration_service.py`（整合層沒有同名檔，不撞名）。`db` 換成真的 session（`account_db`）。只走送出那一段的案例不經入口，`requests`、`mail` 仍可用記錄呼叫的替身。走點驗證連結那一段的案例要用真的 `UserRepository`（預設值）：入口要鎖剛插入的那一列，替身的 `add` 不會真的插入，`enter` 會回 `missing`。這些案例原本以替身呼叫紀錄斷言的 `users.add` 與重讀，改成斷言資料庫裡的帳號列與登入狀態列；要記錄「鎖」的時間點就用 `pause` 在 `before_target` 記，保證的範圍不變。
   - `tests/unit/account/test_google_flow_clock.py` 拆開。前兩個只測 `GoogleOidcFlow` 本身（`test_a_flow_issued_at_t_is_readable_one_second_before_it_expires`、`test_a_flow_is_invalid_at_and_after_its_expiry`），留在單元測試。後兩個要以 `GoogleLoginService(None, None, flow)` 建 service（`test_begin_signs_an_expiry_from_the_injected_clock`、`test_complete_rejects_an_expired_flow_before_calling_google`），移到新檔 `tests/integration/account/test_google_login_clock.py`，`db` 用真的 session、`sessions` 用真的 `SessionService`。兩個都在碰到入口之前就結束，斷言不變。整合層已有 `test_google_flow_edges.py`，新檔名不與它重複。

3. **`test_password_reset_router.py`：只在外部邊界觀察時序，斷言一條不改。**單元測試裡這個檔以 `app.dependency_overrides` 換上 `PasswordResetService` 的子類別，記錄 `deliver` 的呼叫。現在它不能留在單元測試（service 要建真入口），也不能帶著 `dependency_overrides` 搬到整合測試（T4 禁止替換本專案的 service）。改成移到 `tests/integration/account/test_password_reset_request_after_response.py`，整條路徑都是真的：以 `create_app` 組的 app、真的 router、真的 `get_password_reset_service`、真的 service 與入口、真的資料庫、真的 `MailService`。四個事件從下面四個地方取得，都不替換本專案的任何程式：

   | 事件                                 | 從哪裡取                                                                                                                                                                                               | 為什麼合乎 T4／T6                                                                                                           |
   | :----------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------- |
   | `"commit"`                           | 在測試資料庫 engine 的 `sync_engine` 掛 SQLAlchemy 的 `commit` 事件，送出請求之前清空紀錄                                                                                                              | 只掛監聽，不替換任何物件；SQLAlchemy 是第三方                                                                               |
   | `"response_sent"`                    | 沿用原本包在 ASGI `send` 外面、記下最後一段回應 body 送出的包裝                                                                                                                                        | 包的是測試的傳輸層，app 本身是 `create_app` 的那一個，沒有另建應用程式                                                      |
   | `"deliver"`，以及 `delivered` 的內容 | 以 `monkeypatch` 包住 `starlette.background.BackgroundTask.__call__`：執行前若 `task.func` 是綁定在 `PasswordResetService` 上的 `deliver`，記下 `"deliver"` 與 `task.args[0]`，再呼叫原本的 `__call__` | Starlette 是第三方套件，T6 允許在外部邊界放替身（與 `PublishSpy` 包 `kombu.Producer.publish` 同一種做法）；只包住、不改行為 |
   | `"enqueue"`                          | 以 `PublishSpy` 同一種方式包 `kombu.Producer.publish`，被呼叫時記下 `"enqueue"`                                                                                                                        | 已有的外部邊界替身                                                                                                          |

   原本的斷言照舊成立：有帳號時 `["commit", "response_sent", "deliver", "enqueue"]`，取出的 `PendingResetMail` 收件者是那個 Email；沒有帳號時 `["commit", "response_sent", "deliver"]` 且 `delivered == [None]`；body 不合規則時只有 `["response_sent"]`；回應是空的外層、沒有 cookie、沒有 `Location`。Starlette 的背景工作在最後一段 body 送出之後才跑，所以 `"deliver"` 排在 `"response_sent"` 之後是在觀察 production 的行為，不是測試排出來的。有帳號的案例先以 `add_user` 在資料庫建好那個帳號，讓入口鎖得到真的列；寄信要用有設定寄信服務的 app fixture（`mail_settings`）。不需要 `nosemgrep`。

**並發與交錯測試**經 service 傳 `pause`：`ProfileService(db, …, pause=pause_once("before_target", action))`、`UserAdminService(db, sessions=…, mail_configured=False, pause=…)`，同步的掃描以 `AvatarOrphanSweepService(db, listing=…, pause=pause(db))`。[§測試只能讓真的列鎖暫停，不能換掉它](#測試只能讓真的列鎖暫停不能換掉它決議-12-的後續) 的替身對照表不變，只是交給 service 而不是交給入口。延續登入狀態（`SessionService.refresh`）的暫停點經 `SessionService(db, …, pause=…)`。

## 25 條路徑的遷移

「前提」欄的 `S` 是 `may_sign_in`、`N` 是 `not_deleted`、`E` 是 `exists`，`+C` 是另比 `credentials`、`+@` 是另比 `email`。「失敗時」沿用各路徑現在回給使用者的錯誤（決議 5）。

| #   | 路徑                      | 前提        | 遷移                                                                                                                                                                                                                    | 失敗時                                                                                                                            | 刪掉的舊鎖法                                                      |
| :-- | :------------------------ | :---------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- |
| 1   | Email 與密碼登入          | `S+C`       | 驗密碼（交易外的雜湊比對）後 `enter(user.id, S, credentials=Credentials.of(user))`，再 `SessionService.start(account, …)`                                                                                               | rollback，`401 ACCOUNT_INVALID_CREDENTIALS`                                                                                       | `lock_for_sign_in`                                                |
| 2   | Google 登入（已連結）     | `S+C`       | Google 往返後 `enter`；鎖內再比 `account.user.google_subject == identity.subject`（`credentials` 已含連結，這一句只是讓錯誤更早）                                                                                       | `401 ACCOUNT_GOOGLE_REJECTED`                                                                                                     | 同上                                                              |
| 3   | Google 登入時自動連結     | `S+C+@`     | `enter(found.id, S, credentials=…, email=normalized)`；`credentials` 裡的 `google_subject is None` 就是「仍未連結」；之後 `link_google`、`delete_for_user(account)`、`revoke_all(account)`、`start(account)`            | `401 ACCOUNT_GOOGLE_REJECTED`                                                                                                     | 同上                                                              |
| 4   | 延續登入狀態              | `S`         | 讀 token 與登入狀態（不寫）→ `enter(user.id, S)` → 重讀登入狀態 → 原本的判定順序                                                                                                                                        | `401 ACCOUNT_SESSION_INVALID`                                                                                                     | `_lock_for_refresh`                                               |
| 5   | 自己登出這一台            | —           | **不經入口**（決議 1）：`log_out(session_id, at)` 條件式結束這一段                                                                                                                                                      | —                                                                                                                                 | —                                                                 |
| 6   | 改個人資料與頭像          | `S`         | 上傳發佈在交易外做完 → `enter(user_id, S)` → `set_profile`／`set_avatar` → 舊頭像 `upsert(account, …)`                                                                                                                  | `401 AUTH_REQUIRED`，丟掉上傳批次                                                                                                 | `_locked_account`                                                 |
| 7   | 存通知設定                | `S`         | **缺口**：每一輪先 `enter(user_id, S)` 再 `replace_for_user(account, rows)`                                                                                                                                             | `401 AUTH_REQUIRED`                                                                                                               | （原本沒鎖）                                                      |
| 8   | 改密碼、補設密碼          | `S+C`       | 讀、驗現有密碼、雜湊新密碼都在交易外 → `enter(user_id, S, credentials=讀到的)` → `set_password(account, new_hash, bump=False)` → 作廢連結、取消 Email 變更、`revoke_others(account, …)`                                 | `409 ACCOUNT_UPDATE_CONFLICT`                                                                                                     | `set_password_if_unchanged`                                       |
| 9   | 送出新 Email              | `S+C`       | 驗現有密碼、計次、查重複在交易外 → 每一輪 `enter(user_id, S, credentials=讀到的)` → `replace(account, row)`                                                                                                             | `409 ACCOUNT_UPDATE_CONFLICT`                                                                                                     | `lock_if_credentials_unchanged`                                   |
| 10  | 重新寄送驗證信            | `S`         | **缺口**：讀待驗證變更與帳號（不寫）→ `enter(user_id, S)` → `rotate_if_cooled(account, …)` → 計次 → commit                                                                                                              | `401 AUTH_REQUIRED`                                                                                                               | （原本沒鎖）                                                      |
| 11  | 寄不出驗證信時還原        | `E`         | **缺口**：還原的那筆交易先 `enter(user_id, E)` 再 `restore(account, …)`                                                                                                                                                 | 帳號不存在時不還原，照舊丟原本的寄送錯誤                                                                                          | （原本沒鎖）                                                      |
| 12  | 點換 Email 驗證連結       | `S`         | 讀連結列（不寫）→ `enter(row.user_id, S)` → `take_if_usable(account, …)` → 讀權限格、查新 Email 重複 → `change_email(account, new)` → 作廢連結、`revoke_all(account)`；`AccountUpdateConflictError` 分支刪除（決議 10） | `400 ACCOUNT_LINK_UNUSABLE`                                                                                                       | `lock` + `change_email_if_unchanged`                              |
| 13  | 連結 Google 帳號          | `S+C`       | Google 往返在交易外 → `enter(user_id, S, credentials=讀到的)` → `link_google(account, …)`                                                                                                                               | `409 ACCOUNT_UPDATE_CONFLICT`                                                                                                     | `link_google_if_unchanged`                                        |
| 14  | 更換 Google 帳號          | `S+C`       | Google 往返在交易外 → `enter(user_id, S, credentials=讀到的)` → `change_google(account, …)`                                                                                                                             | `409 ACCOUNT_UPDATE_CONFLICT`                                                                                                     | `lock_for_sign_in`                                                |
| 15  | 申請重設密碼              | `S+@`       | 依 Email 的申請紀錄先寫（不屬帳號）→ 每一輪 `enter(account_id, S, email=normalized)` → 作廢、新增連結                                                                                                                   | 不產生連結，回應不變                                                                                                              | `_locked`                                                         |
| 16  | 用連結設定密碼            | `S`         | **缺口**：讀連結與帳號（不寫）→ `enter(link.user_id, S)` → `use_if_usable(account, link.id, now)` → `set_password(account, hash, bump=True)` → 作廢其餘連結、取消 Email 變更、`revoke_all(account)`                     | `400 ACCOUNT_LINK_UNUSABLE`                                                                                                       | （原本沒鎖、先鎖連結）                                            |
| 17  | 用驗證連結完成註冊        | — ／ `E`    | 建立帳號不經入口（決議 1）；`flush` 後對剛插入的列 `enter(new.id, E)` 再 `start(account, …)`；結束這台裝置上舊帳號那一段用 `end_without_logout`                                                                         | 不會發生；發生即程式錯誤                                                                                                          | —                                                                 |
| 18  | 新增帳號                  | — ／ `E`    | 先寄後寫照舊；`flush` 後 `enter(new.id, E)` 再 `PasswordTokenRepository.add(account, …)`                                                                                                                                | 同上                                                                                                                              | —                                                                 |
| 19  | 重發設定密碼信            | `N+@`       | 先寄後寫照舊 → `enter(user_id, N, email=email)` → 鎖內再判 `_may_resend` → 作廢、新增連結                                                                                                                               | `missing` → `404 NOT_FOUND`；`deleted` → `409 ACCOUNT_USER_DELETED`；`email_changed` 或不再等待 → `409 ACCOUNT_SETUP_NOT_PENDING` | `_recheck` 的鎖                                                   |
| 20  | 編輯姓名、Email、系統角色 | `N`         | `enter(user_id, N, with_active_admins=(role == "user"))` → 原本的比較與寫入改成收 `account` 的方法                                                                                                                      | `404 NOT_FOUND`、`409 ACCOUNT_USER_DELETED`                                                                                       | `_lock_target`、`lock_active_admins`、`change_email_if_unchanged` |
| 21  | 停用、啟用                | `N`         | `enter(user_id, N, with_active_admins=True)` → 原本的判斷與條件式改狀態                                                                                                                                                 | 同上                                                                                                                              | 同上                                                              |
| 22  | 刪除帳號                  | `E`         | `enter(user_id, E)` → `account.user.anonymized_at` 不為空就 rollback 並回成功（06-01 Q20）→ 原本的匿名化與連帶寫入改收 `account`                                                                                        | `404 NOT_FOUND`                                                                                                                   | `_lock_target`                                                    |
| 23  | 每日頭像回收、孤兒掃描    | `E`（同步） | `SyncAccountWriteGate.enter(user_id, E)` → 讀 `account.user.avatar_url` → `delete(account, …)`／`insert_candidate_if_absent(account, …)`                                                                                | 回收：留到下次（記為失敗）；掃描：記為未知擁有者                                                                                  | `lock_user_and_get_avatar`                                        |
| 24  | 保留與清除                | —           | **不經入口**（決議 6），不改                                                                                                                                                                                            | —                                                                                                                                 | —                                                                 |
| 25  | 建立 Seeder 管理員        | —           | **不經入口**（決議 1、6），不改                                                                                                                                                                                         | —                                                                                                                                 | —                                                                 |

決議 4 的「憑證未變」落在 #1–#3、#8、#9、#13、#14：這七條在鎖之前讀過憑證、或要求使用者證明過憑證（密碼、Google 往返），所以把讀到的 `Credentials` 交給入口比。#12 與 #16 也改憑證，但它們的證明是一次性連結，入口之後才以 `take_if_usable`／`use_if_usable` 在鎖內確認連結仍有效（停用、刪除、管理員改 Email、改密碼與另一次設定都會作廢連結或取消變更），鎖內讀到的就是目前的憑證，不另比讀到的值（決議 10）。另一做法「把讀到的 `Credentials` 交給入口比」不採用：#16 只有 `400` 一種錯誤，比失敗時會對一條其實還能用的連結顯示「連結無法使用」。

### 點換 Email 連結拿掉的 409

現在的 `EmailChangeVerificationService._change` 先 `lock(user_id)` 再 `get_by_id`，之後以 `change_email_if_unchanged` 比對剛在鎖內讀到的 Email 與 `credential_version`；鎖持有到 commit，比對不可能落空，`AccountUpdateConflictError` 只有測試以 repository 子類別硬塞才觸發。遷移後 `change_email(account, new)` 直接寫鎖內的 `account.user`，這個分支連同 router 宣告的 `409` 一起刪除（決議 10）。寫入衝突（SQLite 等寫鎖超過 busy timeout）在這條路徑本來就沒有以 `is_write_conflict` 轉碼，仍是 `500 INTERNAL_ERROR`，本 change 不改。`account-email-change` 的 Scenario「驗證時帳號剛被改過」由 planner 在 delta 改寫成「另一筆改動先 commit 時，驗證等它結束後依結果回 `400` 或完成」；同 capability 的 Requirement「落地頁檢查連結沒有回應時可以重試」列出的 `409 ACCOUNT_UPDATE_CONFLICT` 也一併由 delta 拿掉（前端把它與 `5xx` 同樣處理成可重試，保留處理不會出錯，是否刪程式由 tasks 決定）。

## 四個缺口的修法

| #   | 現況的缺口                                                                                                            | 修法                                                                                                                   | 可觀察的差異                                                                                                                                                                                               |
| :-- | :-------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 7   | 不鎖、不重查，停用或刪除與儲存同時發生時，開關仍寫進停用或已刪除的帳號                                                | 每一輪 `enter(user_id, S)` 之後才 `replace_for_user`；PostgreSQL 主鍵衝突重做一次的迴圈維持，第二輪重新 `enter`        | 授權之後、寫入之前帳號被停用或刪除時，回 `401 AUTH_REQUIRED`、什麼都不寫（原本回 `200` 並寫入）。這是 01-05 §卡控機制「帳號已停用 → 拒絕任何操作」與 `ProfileService` 已有的結果，不是新錯誤碼             |
| 10  | 不鎖帳號，靠「待驗證變更那一筆已不在」間接擋                                                                          | 讀完之後 `enter(user_id, S)`，再條件式輪替；冷卻與「那一筆仍在」的條件保留在 `rotate_if_cooled`                        | 帳號在讀與寫之間被停用、刪除時，原本因變更已被取消而回 `404 ACCOUNT_EMAIL_CHANGE_NOT_FOUND` 或 `429 ACCOUNT_EMAIL_CHANGE_COOLDOWN`，改成回 `401 AUTH_REQUIRED`（與讀取時就停用的結果相同）；不寄信、不計次 |
| 11  | 不鎖帳號，只靠「那一筆仍是自己寫的」                                                                                  | 還原的交易先 `enter(user_id, E)`，條件式還原保留                                                                       | 無：帳號存在時結果相同；帳號被刪時那一筆已被刪除，條件式還原本來就沒動到                                                                                                                                   |
| 16  | 先條件式用掉連結（鎖連結）再寫帳號，帳號用取用前讀到的值，`credential_version` 以讀到的值加一；鎖的先後與其他路徑相反 | 讀連結（不寫）→ `enter(link.user_id, S)` → `use_if_usable(account, …)` → 寫入；`credential_version` 以鎖內讀到的值加一 | 與連結 Google 帳號交錯時，不再把對方加的一覆蓋掉（版本變成讀到的值加二，Google 連結保留）；與停用交錯時在 PostgreSQL 不再可能互相等待成死結。回應與錯誤碼不變                                              |

## 鎖的順序

一筆交易內，鎖的先後固定如下；入口以外的程式拿不到第 1、2 步的鎖（[§CI 檢查](#ci-檢查)）：

1. 只有 #20 降級與 #21：全部啟用中、未刪除的系統管理員列（`with_active_admins=True`）。
2. 目標帳號的 `users` 列（入口）。
3. 這個帳號擁有的列：登入狀態與 refresh token、一次性連結、待驗證的 Email 變更、通知設定、頭像回收候選、刪除請求紀錄、以這個帳號為對象的稽核紀錄。

不屬於任何帳號、以 Email 為鍵的列（#15 的重設申請紀錄、#17 的註冊申請）可以在第 2 步之前寫；它們不是帳號鎖，也不被持有帳號鎖的交易等待。

為什麼不會循環等待：所有經入口的交易都先搶同一個 `users` 列，搶到的才碰第 3 步，後到的停在第 2 步、手上沒有第 3 步的任何列。不經入口的寫入（#5 登出只結束一段登入狀態、#24 保留與清除、#17 結束舊帳號這一台）都不碰 `users` 列，所以它們只會讓持有帳號鎖的交易等，不會反過來等持有帳號鎖的交易。第 1 步只有 #20、#21 兩條會做，而它們都在第 1 步之後才做第 2 步；單一帳號的交易不搶第 1 步，所以兩者也不會形成循環。#16 原本先鎖連結再寫帳號，和 #21 停用「先帳號、再作廢連結」相反，是唯一一處違反這個順序的路徑，本 change 改正。

## 交易外的步驟

外部步驟一律在 `enter` 之前做完，入口只包住寫入那一段，不讓網路或 CPU 密集的步驟持有帳號鎖（[B4](../../../docs/development/rules/backend-agent-rules.mdx#b4-交易的擁有層)）：

| #      | 在 `enter` 之前做完的步驟                                   |
| :----- | :---------------------------------------------------------- |
| 1      | 登入失敗鎖定（Redis）計數、密碼雜湊比對                     |
| 2、3   | Google 往返（`GoogleOidcFlow.identify`）                    |
| 6      | 上傳的暫存與發佈（`to_thread`）                             |
| 8      | 現有密碼的嘗試次數與驗證、新密碼雜湊                        |
| 9      | 現有密碼驗證、換 Email 計次（Redis）、新 Email 是否已被占用 |
| 13、14 | Google 往返                                                 |
| 16     | 新密碼雜湊                                                  |
| 18、19 | 先寄後寫的寄信（B4 例外）                                   |

兩處在鎖內做外部步驟，是既有設計、本 change 不改，記在 [§技術待決問題](#技術待決問題) 第 1 題：#10 輪替之後才計次（Redis，只計成功的寄送），#23 回收在鎖內刪儲存物件。

## 分層與類別

這次新增或修改的類別；`User` 等 model 只列這次用到的屬性，表間關聯以 `docs/diagrams/architecture/database-schema.er.json` 為準。沒畫的帳號 service（`ProfileService`、`NotificationPreferenceService`、`EmailChangeService`、`EmailChangeVerificationService`、`GoogleLoginService`、`GoogleLinkService`、`GoogleAccountChangeService`、`PasswordLoginService`、`PasswordChangeService`、`PasswordResetService`、`UserInvitationService`、`UserDeletionService`、`AvatarOrphanSweepService`）與 `UserAdminService`、`PasswordLinkService`、`AvatarReclaimService` 同一種接法：建構子收 `gate`，寫入前 `enter`，再把 `LockedAccount` 傳給寫入方法。

```mermaid
classDiagram
  direction LR
  class UsersRouter {
    <<core 沿用 require_permission>>
    +update_user(...)
    +update_account_status(...)
  }
  class AuthRouter {
    +create_password_link_redemption(...)
  }
  class UserAdminService {
    -_gate AccountWriteGate
    +update(principal Principal, user_id UUID, name str, email str, role SystemRole) UpdatedUserData
    +set_status(principal Principal, user_id UUID, *, active bool) UpdatedUserData
  }
  class PasswordLinkService {
    -_gate AccountWriteGate
    +check(raw_token str, now datetime) PasswordLinkCheckData
    +redeem(raw_token str, password str, now datetime) PasswordLinkRedemptionData
  }
  class SessionService {
    -_gate AccountWriteGate
    +start(account LockedAccount, source SourceInfo, now datetime) IssuedSession
    +refresh(raw_refresh str, now datetime) IssuedSession
    +logout(raw_refresh str optional, now datetime) None
    +revoke_all(account LockedAccount, now datetime) int
    +revoke_others(account LockedAccount, keep_session_id UUID, now datetime) int
    +erase_source_info(account LockedAccount) int
  }
  class AvatarReclaimService {
    -_gate SyncAccountWriteGate
    +run(deadline float optional) AvatarReclaimOutcome
  }
  class AccountWriteGate {
    -_lock AccountRowLock
    +enter(user_id UUID, requirement AccountRequirement, *, with_active_admins bool) LockedAccount
  }
  class SyncAccountWriteGate {
    -_lock SyncAccountRowLock
    +enter(user_id UUID, requirement AccountRequirement) LockedAccount
  }
  class AccountRequirement {
    +state Literal
    +credentials Credentials optional
    +email str optional
  }
  class AccountGateRefused {
    +failure GateFailure
  }
  class AccountRowLock {
    +session AsyncSession
    +acquire(user_id UUID) User optional
    +acquire_with_active_admins(user_id UUID) User optional
  }
  class SyncAccountRowLock {
    +session Session
    +acquire(user_id UUID) User optional
  }
  class LockedAccount {
    +id UUID
    +user User
  }
  class Credentials {
    +credential_version int
    +hashed_password str optional
    +google_subject str optional
  }
  class UserRepository {
    +set_profile(account LockedAccount, name str, contact_info str) None
    +set_avatar(account LockedAccount, reference str optional) None
    +set_password(account LockedAccount, new_hash str, *, bump bool) None
    +link_google(account LockedAccount, subject str, google_email str optional) None
    +change_google(account LockedAccount, subject str, google_email str optional) None
    +set_google_email(account LockedAccount, google_email str optional) None
    +change_email(account LockedAccount, new_email str) None
  }
  class ManagedUserRepository {
    +set_name(account LockedAccount, name str) bool
    +set_role(account LockedAccount, role str) bool
    +deactivate_if_active(account LockedAccount) bool
    +activate_if_inactive(account LockedAccount) bool
    +anonymize_if_deactivated(account LockedAccount, values AnonymizedValues) bool
    +count_active_admins(*, excluding UUID) int
  }
  class PasswordTokenRepository {
    +get_with_user(token_hash str) tuple optional
    +use_if_usable(account LockedAccount, token_id UUID, now datetime) bool
    +invalidate_open_for_user(account LockedAccount, now datetime) int
    +add(account LockedAccount, row AccountPasswordToken) None
  }
  class AccountSessionRepository {
    +revoke(account LockedAccount, session_id UUID, at datetime, *, logged_out bool) bool
    +revoke_all_for_user(account LockedAccount, at datetime) int
    +log_out(session_id UUID, at datetime) bool
    +end_without_logout(session_id UUID, at datetime) bool
  }
  class AvatarReclaimRepository {
    +due_batch(started datetime, size int, cursor AvatarReclaimCursor optional) list
    +delete(account LockedAccount, object_key str) int
  }
  class User {
    <<Model>>
    +id UUID
    +is_active bool
    +anonymized_at datetime optional
    +credential_version int
    +hashed_password str optional
    +google_subject str optional
    +email str
    +avatar_url str optional
    +updated_at datetime
  }
  UsersRouter --> UserAdminService
  AuthRouter --> PasswordLinkService
  UserAdminService --> AccountWriteGate : enter(N, with_active_admins)
  UserAdminService --> ManagedUserRepository
  UserAdminService --> UserRepository : change_email
  UserAdminService --> SessionService : revoke_all
  PasswordLinkService --> AccountWriteGate : enter(S)
  PasswordLinkService --> PasswordTokenRepository
  PasswordLinkService --> UserRepository : set_password
  PasswordLinkService --> SessionService : revoke_all
  SessionService --> AccountWriteGate : enter(S)（refresh）
  SessionService --> AccountSessionRepository
  AvatarReclaimService --> SyncAccountWriteGate : enter(E)
  AvatarReclaimService --> AvatarReclaimRepository
  AccountWriteGate --> AccountRowLock
  SyncAccountWriteGate --> SyncAccountRowLock
  AccountWriteGate ..> AccountRequirement
  AccountWriteGate ..> AccountGateRefused : 前提不成立
  AccountRequirement --> Credentials
  AccountWriteGate ..> LockedAccount : 前提通過後以 seal 簽發（唯一的建構處）
  SyncAccountWriteGate ..> LockedAccount : 同上
  LockedAccount --> User
  AccountRowLock ..> User : UPDATE users SET updated_at = updated_at
```

Router 不變：它們只呼叫 service，入口與 `LockedAccount` 都在 service 以下（契約 `Routers do not use the data layer` 照舊成立）。

## 關鍵情境

以下標題是建議給 planner 寫進 specs 的 Scenario 名稱；本 change 是技術收斂，規格書沒有對應的驗收列，planner 寫 specs 時照這些名稱命名，或回頭把這裡改成相同的名稱。每張都畫到 Router 回傳回應為止。

### Scenario: 改帳號的寫入先鎖住帳號並在鎖內重查

以 #6 改個人資料為例；其餘經入口的路徑只差在宣告的前提與失敗時回的錯誤。

```mermaid
sequenceDiagram
  participant C as Client
  participant A as 認證依賴（core）
  participant R as ProfileRouter
  participant S as ProfileService
  participant G as AccountWriteGate
  participant L as AccountRowLock
  participant U as UserRepository
  participant DB
  C->>A: PATCH /api/v1/current-profile（cookie、CSRF）
  alt 沒有可通行的登入狀態
    A-->>C: 401 AUTH_REQUIRED
  else 編輯格關閉
    A-->>C: 403 PERMISSION_DENIED
  end
  A->>R: Principal
  alt body 不合規則
    R-->>C: 422 VALIDATION_FAILED
  end
  R->>S: update(user_id, name, contact_info, now)
  Note over S: 有頭像時，上傳的暫存與發佈在這裡先做完（交易外）
  S->>G: enter(user_id, AccountRequirement(state="may_sign_in"))
  G->>L: acquire(user_id)
  L->>DB: UPDATE users SET updated_at = updated_at WHERE id = :id
  L->>DB: SELECT users（populate_existing）
  L-->>G: User 或 None
  Note over G: 前提全部成立後才以 seal 簽發 LockedAccount
  alt 帳號不存在、已刪除或已停用
    G-->>S: AccountGateRefused(missing／deleted／inactive)
    S->>DB: ROLLBACK（丟掉上傳批次）
    S-->>R: AuthenticationRequiredError
    R-->>C: 401 AUTH_REQUIRED
  else 前提成立
    G-->>S: LockedAccount
    S->>U: set_profile(account, name, contact_info)
    U->>U: ensure_held(account, session)
    U->>DB: UPDATE users（account.user 的屬性，flush）
    S->>DB: COMMIT
    S-->>R: ProfileData
    R-->>C: 200（envelope）
  end
```

### Scenario: 停用與儲存通知設定同時發生時不寫入停用的帳號

```mermaid
sequenceDiagram
  participant C as Client
  participant A as 認證依賴（core）
  participant R as ProfileRouter
  participant S as NotificationPreferenceService
  participant G as AccountWriteGate
  participant P as NotificationPreferenceRepository
  participant DB
  participant X as 系統管理員的停用（另一筆交易）
  C->>A: PUT /api/v1/notification-preferences
  A->>R: Principal（授權時帳號仍啟用）
  R->>S: replace(user_id, items)
  X->>DB: 鎖住同一個 users 列，is_active = false，COMMIT
  S->>G: enter(user_id, may_sign_in)
  G->>DB: UPDATE users SET updated_at = updated_at WHERE id（等 X 釋放後才拿到）
  G->>DB: 重讀：is_active = false
  G-->>S: AccountGateRefused(inactive)
  S->>DB: ROLLBACK（沒有任何 account_notification_preference 被寫）
  S-->>R: AuthenticationRequiredError
  R-->>C: 401 AUTH_REQUIRED
  opt 帳號仍啟用（沒有 X）
    S->>P: replace_for_user(account, rows)
    alt PostgreSQL 主鍵與另一筆儲存衝突
      S->>DB: ROLLBACK，下一輪重新 enter 再寫一次
    end
    S->>DB: COMMIT
    R-->>C: 200（envelope）
  end
```

### Scenario: 重新寄送驗證信時帳號剛被停用

```mermaid
sequenceDiagram
  participant C as Client
  participant A as 認證依賴（core）
  participant R as ProfileRouter
  participant S as EmailChangeService
  participant G as AccountWriteGate
  participant Q as EmailChangeRequestRepository
  participant DB
  participant M as app.mail
  C->>A: POST /api/v1/email-change-resends
  A->>R: Principal
  R->>S: resend(principal, now)
  S->>Q: get_for_user(user_id)（只讀）
  alt 沒有待驗證的變更或已過期
    S-->>R: EmailChangeNotFoundError
    R-->>C: 404 ACCOUNT_EMAIL_CHANGE_NOT_FOUND
  else 冷卻未滿
    S-->>R: EmailChangeCooldownError
    R-->>C: 429 ACCOUNT_EMAIL_CHANGE_COOLDOWN
  end
  S->>G: enter(user_id, may_sign_in)
  alt 讀取之後帳號被停用或刪除
    G-->>S: AccountGateRefused(inactive／deleted)
    S->>DB: ROLLBACK（不輪替、不計次、不寄）
    S-->>R: AuthenticationRequiredError
    R-->>C: 401 AUTH_REQUIRED
  else 帳號仍可用
    G-->>S: LockedAccount
    S->>Q: rotate_if_cooled(account, 讀到的權杖, …)
    alt 那一筆已不是讀到的（另一筆送出或重寄先寫）
      S->>DB: ROLLBACK
      S-->>R: EmailChangeCooldownError
      R-->>C: 429 ACCOUNT_EMAIL_CHANGE_COOLDOWN
    end
    S->>S: 計次（Redis，只計輪替成功的）
    S->>DB: COMMIT
    S->>M: enqueue（commit 之後）
    R-->>C: 201（envelope）
  end
```

### Scenario: 寄不出驗證信時的還原也先鎖住帳號

```mermaid
sequenceDiagram
  participant R as ProfileRouter
  participant S as EmailChangeService
  participant M as app.mail
  participant G as AccountWriteGate
  participant Q as EmailChangeRequestRepository
  participant DB
  Note over S: 送出新 Email 或重寄的寫入已 commit
  S->>M: enqueue(message)
  M-->>S: MailQueueUnavailableError 或 NOT_CONFIGURED
  S->>G: enter(user_id, exists)（新的一筆交易）
  alt 帳號不存在
    G-->>S: AccountGateRefused(missing)
    S->>DB: ROLLBACK（沒有可還原的）
  else 帳號存在
    G-->>S: LockedAccount
    S->>Q: restore(account, 這次寫的權杖, 之前的那一筆)
    Note over Q: 只動權杖仍是這次寫的那一列；帳號已刪除時那一列早已不在，什麼都不動
    S->>DB: COMMIT
  end
  S-->>R: EmailChangeQueueUnavailableError 或 EmailChangeUnavailableError
  Note over R: 回原本的 503 ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE 或 409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE，與現在相同
```

### Scenario: 用連結設定密碼時先鎖帳號再用掉連結

```mermaid
sequenceDiagram
  participant C as Client
  participant R as AuthRouter
  participant S as PasswordLinkService
  participant G as AccountWriteGate
  participant T as PasswordTokenRepository
  participant U as UserRepository
  participant SS as SessionService
  participant DB
  C->>R: POST /api/v1/password-link-redemptions（不需登入）
  alt body 不合規則
    R-->>C: 422 VALIDATION_FAILED
  end
  R->>S: redeem(raw_token, password, now)
  S->>S: 雜湊新密碼（交易外）
  S->>T: get_with_user(hash(raw_token))（只讀）
  alt 查不到連結
    S-->>R: LinkUnusableError
    R-->>C: 400 ACCOUNT_LINK_UNUSABLE
  end
  S->>G: enter(link.user_id, may_sign_in)
  G->>DB: 先鎖 users 列，再重讀
  alt 帳號已停用或已刪除
    G-->>S: AccountGateRefused
    S->>DB: ROLLBACK
    S-->>R: LinkUnusableError
    R-->>C: 400 ACCOUNT_LINK_UNUSABLE
  end
  S->>T: use_if_usable(account, link.id, now)（鎖住連結列，在 users 之後）
  alt 連結已用、已作廢或過期
    S->>DB: ROLLBACK
    S-->>R: LinkUnusableError
    R-->>C: 400 ACCOUNT_LINK_UNUSABLE
  end
  S->>U: set_password(account, hash, bump=True)
  Note over U: credential_version 以鎖內讀到的值加一；先前已 commit 的 Google 連結所加的一不會被蓋掉
  S->>T: invalidate_open_for_user(account, now)
  S->>DB: 取消待驗證的 Email 變更
  S->>SS: revoke_all(account, now)
  S->>DB: COMMIT
  S-->>R: PasswordLinkRedemptionData
  R-->>C: 200（envelope）
```

### Scenario: 停用帳號與用連結設定密碼同時進行時不會互相等待成死結

PostgreSQL 的兩條連線；SQLite 上兩者本來就以整個資料庫的寫鎖排隊。

```mermaid
sequenceDiagram
  participant R1 as UsersRouter
  participant A1 as UserAdminService（停用）
  participant G as AccountWriteGate
  participant DB as PostgreSQL
  participant S2 as PasswordLinkService（設定密碼）
  participant R2 as AuthRouter
  R1->>A1: set_status(principal, user_id, active=False)
  A1->>G: enter(user_id, not_deleted, with_active_admins=True)
  G->>DB: 鎖管理員集合，再鎖 users 列
  R2->>S2: redeem(raw_token, password, now)
  S2->>G: enter(user_id, may_sign_in)
  G->>DB: UPDATE users …（等停用的交易）
  A1->>DB: is_active = false、credential_version + 1、撤銷登入狀態、作廢連結（鎖連結列）
  A1->>DB: COMMIT
  R1-->>R1: 200（envelope）
  DB-->>G: 拿到 users 列鎖，重讀：is_active = false
  G-->>S2: AccountGateRefused(inactive)
  S2->>DB: ROLLBACK
  S2-->>R2: LinkUnusableError
  R2-->>R2: 400 ACCOUNT_LINK_UNUSABLE
  Note over A1,S2: 兩者都先搶 users 列，設定密碼的交易在拿到它之前沒有持有連結列，所以沒有循環等待
```

### Scenario: 登入時帳號的憑證剛被改過

```mermaid
sequenceDiagram
  participant C as Client
  participant R as AuthRouter
  participant S as PasswordLoginService
  participant G as AccountWriteGate
  participant SS as SessionService
  participant DB
  C->>R: POST /api/v1/sessions
  R->>S: login(email, password, source, now)
  S->>S: 登入失敗鎖定計數（Redis）、依 Email 讀帳號、比對密碼雜湊（交易外的 CPU 步驟）
  alt 查無帳號、密碼不符或帳號不能登入
    S-->>R: InvalidCredentialsError
    R-->>C: 401 ACCOUNT_INVALID_CREDENTIALS
  end
  S->>G: enter(user.id, may_sign_in, credentials=Credentials.of(user))
  alt 比對之後密碼、憑證版本或 Google 連結被改，或帳號被停用、刪除
    G-->>S: AccountGateRefused(credentials_changed／inactive／deleted)
    S->>DB: ROLLBACK
    S-->>R: InvalidCredentialsError
    R-->>C: 401 ACCOUNT_INVALID_CREDENTIALS
  else 憑證仍是驗過的那一組
    G-->>S: LockedAccount
    S->>SS: start(account, source, now)
    S->>DB: COMMIT
    R-->>C: 201（envelope 與三個 cookie）
  end
```

### Scenario: 每日頭像回收經同步入口鎖住帳號

不經 HTTP；參與者到每日工作回傳結果為止。

```mermaid
sequenceDiagram
  participant W as 每日工作（worker）
  participant S as AvatarReclaimService
  participant G as SyncAccountWriteGate
  participant Q as AvatarReclaimRepository
  participant ST as UploadStorage
  participant DB
  W->>S: run(deadline)
  S->>Q: due_batch(...)
  loop 每個到期的候選
    S->>G: enter(candidate.user_id, exists)
    alt 帳號不存在
      G-->>S: AccountGateRefused(missing)
      S->>DB: ROLLBACK，記為失敗，留到下次
    else 帳號存在（已刪除的帳號一樣處理）
      G-->>S: LockedAccount
      alt account.user.avatar_url 仍引用這個物件
        S->>Q: delete(account, object_key)
      else 已不再引用
        S->>ST: delete(scope, object_key)
        S->>Q: delete(account, object_key)
      end
      S->>DB: COMMIT
    end
  end
  S-->>W: AvatarReclaimOutcome
```

## CI 檢查

### 工具的選擇

| 候選                    | 看得到什麼                                                                                                                   | 結論                                                                                                                                   |
| :---------------------- | :--------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------- |
| import-linter           | 只看模組之間的 import 圖（[B12](../../../docs/development/rules/backend-agent-rules.mdx#b12-單一入口) 已寫明看不到方法呼叫） | 用來擋「入口以外的程式 import 鎖」這一件                                                                                               |
| Semgrep                 | 單一檔案內的語法樣式；跨檔案要先知道哪些方法是寫入方法、哪些欄位屬於帳號                                                     | 不用：寫入方法與欄位清單會變，規則要手抄一份，會漂移                                                                                   |
| 以 `ast` 解析的架構測試 | 整個 `app/modules/account/` 的語法樹，可以在測試執行時從 model 的 metadata 取欄位名、從 repository 的簽章取寫入方法          | 用來擋其餘四件。符合 [agent-rules R8](../../../docs/development/rules/agent-rules.mdx#r8-自寫檢查器解析語法)：解析語法、不比對原始文字 |

`mypy --strict app`（CI 的 `backend-sqlite` job 已執行）在寫入方法改收 `LockedAccount` 之後，也會擋下把 `uuid.UUID` 傳進寫入方法的呼叫；它是第二道防線，不是本 change 宣稱的檢查。

### import 契約

```toml
# Only the account write gate locks account rows (issue #1017). The row lock is the
# first step of every write to an account; any other importer would skip the re-check.
[[tool.importlinter.contracts]]
name = "Only the account write gate locks account rows"
type = "forbidden"
source_modules = [
    "app.modules.account.router",
    "app.modules.account.service",
    "app.modules.account.repository",
    "app.modules.account.repository.*",
    "app.modules.account.tasks",
]
forbidden_modules = ["app.modules.account.repository.account_lock"]
ignore_imports = [
    # The gate is the one place that takes the account row lock (issue #1017).
    "app.modules.account.service.account_gate -> app.modules.account.repository.account_lock",
]
```

- 來源要同時列 `app.modules.account.repository` 與 `app.modules.account.repository.*`。import-linter 2.x 的 forbidden 契約預設把來源與禁止模組都當成套件（`as_packages = true`），來源與禁止模組互相包含時那一對直接跳過（`_modules_overlap`，以 `--verbose` 才看得到 `Skipping overlapping modules`）：只列 `app.modules.account.repository` 時它包含 `account_lock`，整個 repository 套件對它的直接 import 都不檢查，`repository/users.py` 直接 import 鎖只在剛好有別的來源經它間接到達時才會被抓到。加上 `.*` 之後每個 repository 子模組各自是一個來源，只有 `account_lock` 對自己那一對被跳過；套件本身（`repository/__init__.py`）仍由第一項涵蓋，它若 import 鎖，router 與 service 經它到達鎖的鏈會讓契約失敗。
- `app.modules.account.service`、`router`、`tasks` 與 `app.modules.account.repository.account_lock` 互不包含，不會被跳過，所以不需要 `.*`（service 底下全是單檔，套件來源已涵蓋每個子模組）。
- 已在 import-linter 2.17 以暫存副本實測：`repository/users.py`、`repository/__init__.py`、`service/profile.py` 直接 import `account_lock` 時契約都 BROKEN；service 經 `account_gate` 間接到達鎖時 KEPT（被放行的只有 `account_gate -> account_lock` 那一條邊）。
- 其他模組本來就被 `Modules do not import each other` 擋在帳號模組之外，不必列進來源。
- 這條契約帶一條**模組內**的 `ignore_imports`（入口 → 鎖），不是跨模組的放行；加上 independence 契約既有的 `operation_log -> account.service`，`backend/pyproject.toml` 的 `ignore_imports` 共兩條。`backend/tests/unit/test_contract_exemptions.py` 照舊檢查兩條都有理由與來源的註解與多行寫法、契約不得關閉過期警示；B12「`Modules do not import each other` 目前恰有一條放行」說的是跨模組放行，仍是一條，不必改。
- `repository/__init__.py` 不匯出 `AccountRowLock`；`LockedAccount` 放在另一個檔 `locked_account.py`，所以各層要用這個型別時 import 它，不會碰到鎖；import 契約只管「誰能鎖列」，誰能簽發 `LockedAccount` 由執行時的 seal 保證（決議 12）。
- `backend/tests/unit/test_layer_boundaries.py` 的預期契約名稱集合加這一條，並加違規樣本「另一個 repository 檔 import `account_lock`」（例如暫存的 `repository/users.py` 加一行 import），斷言契約 BROKEN；再加一個「`repository/__init__.py` import `account_lock`」的樣本。兩個樣本守住上面的重疊陷阱，將來有人把 `.*` 拿掉時測試失敗。

### 架構測試的規則

`backend/tests/unit/test_account_write_gate.py`（unit，不需資料庫，兩個資料庫 job 都跑）呼叫 `backend/tests/support/account_write_gate_check.py` 的 `check(paths) -> list[Violation]`，掃 `app/modules/account/` 底下的 `repository/`、`service/`、`router/` 與 `tasks.py`。每個 `Violation` 帶規則代號、檔案、行號與一句說明，訊息一律以「enter the account write gate first: AccountWriteGate.enter (app/modules/account/service/account_gate.py)」結尾。

| 代號 | 擋什麼                                                                             | 怎麼判斷                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| :--- | :--------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G1   | repository 裡寫入帳號資料的方法沒有 `LockedAccount` 參數，或沒有呼叫 `ensure_held` | 「寫入」依 import 綁定判斷，不比對名稱文字：先讀該檔的 `import`，只有綁定到 `sqlalchemy.update`、`sqlalchemy.delete`、`sqlalchemy.insert`、`sqlalchemy.dialects.*.insert`，以及綁定到 `repository/avatar_reclaims.py` 的 `dialect_insert`、`candidate_insert` 的名稱被呼叫時才算（`self._client.delete(key)`、`self._storage.delete(...)` 這類同名方法不算）；另外是 `self._session` 的 `add`、`add_all`、`delete`、`merge`，以及改某個參數的屬性。方法有這類寫入時，參數裡要有一個型別標成 `LockedAccount`，而且方法本體要以那個參數呼叫 `ensure_held`；例外清單（下表）以「類別.方法」列出，每項帶理由                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| G2   | service、router、`tasks.py` 直接改帳號資料                                         | 屬性指派（`=`、`+=`、`a.x, a.y = …`、`setattr(obj, "x", …)`）的屬性名是帳號資料表的欄位；欄位名在測試執行時取自 `users`、`account_session`、`account_refresh_token`、`account_password_token`、`account_email_change_request`、`account_notification_preference`、`account_avatar_reclaim_candidate` 的 metadata，不手抄。這幾層也不得呼叫 SQLAlchemy 的 `update`、`delete`、`insert`，同樣依 import 綁定判斷（`RedisLoginFailureStore` 的 `self._client.delete(key)` 與 `UploadStorage.delete` 不算）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| G3   | 呼叫寫入方法時傳的不是入口交回的帳號（決議 12 之後只是輔助，見上節）               | 「寫入方法」是所有第一個參數標成 `LockedAccount` 的方法（repository 與 service 都算，含 `SessionService.start`）；呼叫端以建構子的參數型別與 `self._x = … or Cls(db)` 解析接收者的類別，第一個引數必須是本函式裡由 `AccountWriteGate.enter`／`SyncAccountWriteGate.enter` 或回傳型別標成 `LockedAccount` 的方法賦值的名稱，或型別標成 `LockedAccount` 的參數。解析不出接收者、方法名又是某個寫入方法時，判為違規（寧可錯殺）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| G4   | `LockedAccount` 在別處被建構                                                       | `LockedAccount(` 只准出現在 `service/account_gate.py`（決議 12 之後列鎖不再建構）；執行時少了 seal 本來就建不起來，這條只讓錯誤在 CI 更早出現                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| G5   | 入口以外取用 seal                                                                  | 只有 `app/modules/account/service/account_gate.py`（完整路徑，不以檔名比對）可以呼叫 `claim_minting_seal` 或指名 `_SEAL`；任何檔（含入口）都不得讀 `._seal`、`object.__new__(LockedAccount)`、在 `LockedAccount` 類別本體以外 `object.__setattr__`。輔助項：只有入口與 `repository/account_lock.py` 可以指名 `AccountRowLock`、`SyncAccountRowLock`。豁免只針對各自那一項，不提早 return。入口不收 `lock=`，見 [§測試只能讓真的列鎖暫停，不能換掉它](#測試只能讓真的列鎖暫停不能換掉它決議-12-的後續)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| G6   | 正式程式替換協作者或改寫入口                                                       | 在 `app/` 裡：任何呼叫傳 `gate=`、`lock=`、`pause=`、`hasher=`（`ReauthLimitService` 例外）或寫入用 repository 的參數名（`users`、`managed`、`tokens`、`email_changes`、`requests`、`preferences`、`avatar_reclaims`、`deletion_requests`、`changes`、`refresh_tokens`、`repository`）；帳號 service 建構呼叫裡的 `**` 展開；`self._gate`／`self._lock` 只准在 18 個 service 與兩個入口**自己類別本體**的 `__init__` 指派（以 `ClassDef` 名稱加完整路徑認定，子類別或其他類別的 `__init__` 不算），其他任何地方指派 `._gate`、`._lock`，或 `setattr`／`object.__setattr__` 帶字面的 `"_gate"`、`"_lock"`；對 `AccountWriteGate`、`SyncAccountWriteGate`、`AccountRowLock`、`SyncAccountRowLock` 指派屬性或 `setattr`；在 `app/` 或 `tests/` 定義繼承 18 個 service 之一的類別。違規樣本新增「service 的子類別在 `__init__` 先 `super().__init__()` 再把 `self._gate` 換成包裝物件」，斷言 G6 報出這一行（同一個樣本在執行時也會在類別定義時丟 `TypeError`）。只看關鍵字、屬性名與 `ClassDef`，被呼叫的類別取了別名也擋得到。見 [§service 自己建入口，不收外來的入口](#service-自己建入口不收外來的入口決議-12-的後續) |

例外清單（G1；新增一項要寫理由，審查時看）：

| 方法                                                                               | 理由                                                         |
| :--------------------------------------------------------------------------------- | :----------------------------------------------------------- |
| `UserRepository.add`                                                               | 新建帳號（決議 1）                                           |
| `AccountSessionRepository.log_out`、`AccountSessionRepository.end_without_logout`  | 自己登出這一台、註冊時結束這台裝置上舊帳號的那一段（決議 1） |
| `RegistrationRequestRepository` 全部、`PasswordResetRequestRepository` 全部        | 以 Email 為鍵，不屬任何帳號                                  |
| `RetentionRepository` 全部、`purge_statements.py` 組出的語句                       | 保留與清除（決議 6）                                         |
| `AvatarOrphanSweepRepository` 的 `start_cycle`、`advance_cursor`、`complete_cycle` | 掃描的游標與週期，不屬帳號                                   |
| `AccountRowLock`、`SyncAccountRowLock`                                             | 入口本身的鎖                                                 |

檢查器開頭照 R8 列出它放過的寫法：以 `exec`／`eval` 或 `__dict__` 改屬性、經 `getattr` 取得方法再呼叫、在帳號模組以外寫帳號資料（由 `Modules do not import each other` 擋）、`backend/alembic/` 與 `backend/app/scripts/` 不在掃描範圍。

### 反例：修正前的程式

`backend/tests/unit/fixtures/account_write_gate/` 放四份修正前的原始檔（副檔名 `.py.txt`，pytest、ruff、mypy 都不會收），檔頭註解寫來源 commit；CI 的淺層 clone 拿不到歷史，所以存成檔案，不在測試裡跑 `git show`：

| 反例檔                                     | 取自                                                                                                     | 預期違規                                                                               |
| :----------------------------------------- | :------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| `pre_942_profile.py.txt`                   | `1417ded8^:backend/app/modules/account/service/profile.py`（#942：刪除後個資寫回）                       | G2：`user.name, user.contact_info = name, contact_info`、`user.avatar_url = reference` |
| `pre_942_sign_in.py.txt`                   | `b1b5d066^:backend/app/modules/account/service/login.py`（#942：登入沒鎖帳號）                           | G3：`self._sessions.start(user, source, now)` 的 `user` 來自 `get_by_email`            |
| `pre_868_email_change_submit.py.txt`       | `1826e0c2^:backend/app/modules/account/service/email_change.py`（#868：寫入交易內沒重驗憑證）            | G3：`self._requests.replace(row)`                                                      |
| `pre_868_email_change_verification.py.txt` | `675e1673^:backend/app/modules/account/service/email_change_verification.py`（#868：用連結時沒先鎖帳號） | G3：`self._requests.take_if_usable(user_id, …)`                                        |

測試對每份反例斷言：至少一筆違規、違規的規則代號與行號如表、訊息含 `AccountWriteGate.enter`。另外對真實的 `app/modules/account/` 斷言零違規，並逐條規則各給一個「被繞過的寫法」樣本（別名 `acct = user_id` 再傳入、`setattr` 改屬性、service 直接 `update(User)`、以 `from sqlalchemy import delete as remove` 改名之後呼叫、新 repository 方法忘了參數、有參數卻沒呼叫 `ensure_held`、以 `self._session.add_all` 寫入、`LockedAccount(...)` 自己建），另給兩個不該報的樣本（`self._client.delete(key)`、`self._storage.delete(...)`），R8 要求的測試案例由這些樣本承擔。

## 並發測試

兩種資料庫都跑（[B7](../../../docs/development/rules/backend-agent-rules.mdx#b7-雙資料庫的測試要求)）。CI 的 `backend-sqlite` 與 `backend-postgres` 已以 `pytest -n auto` 平行執行，PostgreSQL 輪每個行程用自己的 `<基底>_gw<n>` 資料庫；本 change 的測試照既有並發測試的寫法就不受影響：

- 一律從 `tests.conftest` 取 `TEST_DATABASE_URL`（已換成這個行程的資料庫），不自己讀環境變數、不寫死資料庫名稱；第二條連線以同一個 URL 建自己的 engine，測試結束前 `dispose`。
- SQLite 用 `tmp_path` 下的檔案資料庫（兩條連線才看得到同一個資料庫），不用記憶體資料庫。
- 不用 `scope="module"` 共享資料列；每個測試自己建帳號，不依賴執行順序。
- 只在 PostgreSQL 上有意義的兩條連線測試沿用 `requires_postgres` 的標記方式，PostgreSQL 輪不得出現跳過。

| 測試檔（建議）                                               | 資料庫     | 驗什麼                                                                                                                                                                                                      |
| :----------------------------------------------------------- | :--------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/integration/account/test_account_write_gate.py`       | 兩種       | 五種 `failure` 各一（`credentials_changed` 分別改版本、密碼、Google 連結）；`with_active_admins` 先鎖集合再鎖目標；`LockedAccount` 在 commit 後再用丟 `StaleAccountLockError`；同步版對已刪除的帳號照樣交回 |
| `tests/integration/account/test_account_write_gate_order.py` | 兩種       | 以 engine 的 `before_cursor_execute` 記錄語句，對每條經入口的路徑斷言：交易裡第一個寫到帳號資料表的語句是入口的 `UPDATE users SET updated_at`（#20、#21 前面多一個管理員集合；#15 前面允許重設申請紀錄）    |
| `test_notification_preferences_after_deactivation.py`        | 兩種       | #7：以 `pause` 在 `before_target` 暫停，另一條連線停用（與刪除）並 commit，儲存回 `401 AUTH_REQUIRED`、沒有任何開關列被寫                                                                                   |
| `test_email_change_resend_after_deactivation.py`             | 兩種       | #10：同上的暫停點；回 `401`、權杖未輪替、沒有計次、沒有信排進佇列                                                                                                                                           |
| `test_email_change_restore_gate.py`                          | 兩種       | #11：排信失敗時還原先經入口；帳號在寄信與還原之間被刪除時不還原、不報其他錯                                                                                                                                 |
| `test_password_link_lock_order.py`                           | 兩種       | #16：語句順序是 `users` 先於 `account_password_token`；在讀連結與入口之間 commit 一次連結 Google 帳號，結果 `credential_version` 是原值加二、Google 連結保留                                                |
| 同檔的 PostgreSQL 兩條連線測試                               | PostgreSQL | #16 與 #21 停用同時進行：停用先持有 `users` 列，設定密碼等它 commit 後回 `400 ACCOUNT_LINK_UNUSABLE`；沒有 `DeadlockDetectedError`，兩邊都在逾時內結束                                                      |

既有的並發與失敗測試（`test_sign_in_after_deletion.py`、`test_profile_write_after_deletion.py`、`test_password_reset_after_deletion.py`、`test_self_service_after_deletion.py`、`test_email_change_credential_recheck.py`、`test_email_change_lock_order.py`、`test_google_change_concurrency.py`、`test_user_account_status_concurrency.py`、`test_user_delete_concurrency.py`、`test_avatar_orphan_sweep_concurrency.py` 等）多數以 repository 子類別在 `lock`、`lock_if_credentials_unchanged` 或條件式寫入前後暫停；這些方法刪除後，暫停點改成注入的 `AccountRowLock` 子類別，斷言的業務結果不變。

## 權限檢查點

本 change 不改任何授權：

- 授權四段（[security-agent-rules S3](../../../docs/development/rules/security-agent-rules.mdx#s3-授權的四段順序)）照舊在 router 的依賴完成（`require_permission`、`get_current_principal`，都在 `app/core/`）；入口在授權之後、寫入之前再確認一次帳號狀態，補的是「授權完成到寫入之間」的空檔，不取代授權第 1 步。
- 入口不讀系統角色或權限矩陣；#12 點換 Email 連結時讀權杖所屬帳號的 `account.profile.edit` 那一格，照舊由 `Authorizer.allows_system_role` 在入口之後、以鎖內讀到的 `account.user.role` 判斷。
- 沒有任何角色多拿到或少拿到一格，不超出 PRD §權限矩陣 的「01 帳號 R/E (o)」與「06 使用者管理 R/C/E/D」。
- 沒有回應欄位的增減，沒有遮蔽的異動。
- 測試集答案：入口只碰帳號與它擁有的資料，不 import 任何任務、資料集或標準答案的程式；不影響 Hard Rule 6。也不新增任何任務類型的判斷（Hard Rule 5）。

## 交易邊界與 session

- 交易仍由各 service 擁有（B4）；入口在呼叫端開著的交易內鎖列，不 commit、不 rollback。
- API 用 request 的 `AsyncSession`（`get_db`），每日頭像工作用 worker 的 sync `Session`；兩者分開，`AccountWriteGate` 與 `SyncAccountWriteGate` 各自只收一種，`LockedAccount` 記住取得它的 session，拿到另一種 session 的寫入方法一律丟 `StaleAccountLockError`。
- 鎖持有到交易結束：commit、rollback，或 request 結束時 `get_db` 的 rollback。拒絕時呼叫端立即 rollback，不在持鎖時做外部步驟（[§交易外的步驟](#交易外的步驟) 列了兩處既有例外）。
- SQLite（不開 WAL、driver busy timeout 5 秒）上的「鎖」是整個資料庫的寫鎖；已讀過資料的延遲交易要升級成寫入時可能立即得到忙碌錯誤，這是現況，由 `is_write_conflict` 換成各路徑原本的 `409`。入口不改這個行為。

## 跨模組取用

- 入口與 `LockedAccount` 只在 `account` 模組內使用，不由 `service/__init__.py` 匯出；`admin`、`task` 等模組要改帳號時，照 [ADR-003 的 D12](../../../docs/development/adr/003-backend-architecture.mdx#d12-跨模組呼叫只走-service-對-service-的公開函式) 呼叫 `account` service 的公開函式，由那個函式在裡面經入口。這次沒有這種呼叫，**不加跨模組的 `ignore_imports`**（independence 契約維持只有 `operation_log -> account.service` 一條）；新契約 `Only the account write gate locks account rows` 另帶一條模組內的 `ignore_imports`（`account_gate -> account_lock`），所以 `backend/pyproject.toml` 的 `ignore_imports` 共兩條，見 [§import 契約](#import-契約)。
- 06-01 的編輯、停用、刪除、新增與重發本來就在 `account` 模組（`service/user_admin.py`、`user_deletion.py`、`user_invitation.py`），直接使用入口，不碰任何跨模組契約。`admin` 模組現有的唯一跨模組呼叫 `operation_log -> account.service`（`actor_names`）只讀，不受影響。
- 稽核照 [ADR-003 的 D13](../../../docs/development/adr/003-backend-architecture.mdx#d13-稽核紀錄的-model-與寫入函式放在-core) 走 `app/core/audit.py`，在入口之後、同一筆交易寫；權限檢查照 ADR-004 D6 走 `app/core/` 的依賴。
- 表與能力的歸屬和 `backend-modules.mdx` §預定模組與資料表歸屬 一致：入口涵蓋的七張表都歸 `account`；`audit_events` 歸 `core`，只有刪除時的「清除以這個帳號為對象的個資」經 `AccountChangeRepository.clear_personal_data_of(account)`，在入口之後做。

## 給使用者的介面說明

入口本身在 `app/modules/account/`，介面寫在 [§入口的介面](#入口的介面)。動到 `backend/app/core/` 的只有 `worker_db.py` 的 `WorkerDatabase.session()`（見 [§service 自己建入口，不收外來的入口](#service-自己建入口不收外來的入口決議-12-的後續) 的「worker 的 session」）：

| 欄位                       | 說明                                                                                                                                                                                                                                                                                  |
| :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 例外的分類                 | 不變。建 `Session` 不會丟例外；第一次呼叫建 engine 時的設定或連線錯誤照舊原樣往上丟，屬伺服器故障。呼叫端在 `with` 區塊裡丟出的 `Exception` 照舊被 rollback 後原樣重丟，不另分類；它是使用者可修正的拒絕還是伺服器故障，由丟它的那一層決定                                            |
| 同步或 async               | 同步，阻塞呼叫它的 worker 執行緒，與現在相同                                                                                                                                                                                                                                          |
| 失敗後誰重試、誰清理       | 不變。`session()` 在任何例外時 rollback，最後一律 close；重試由每日工作自己決定（現行做法是留到下一次執行）                                                                                                                                                                           |
| 生命週期與可跨越的執行邊界 | engine 仍是每個行程一個，換行程時丟棄重建；`Session` 每次呼叫 `session()` 新建一個，只在那個 `with` 區塊、那個執行緒內使用，不跨執行緒、不放進 Celery 任務參數。差別只有一個：交出的是 `Session` 類別本身，不是 `sessionmaker` 產生的動態子類別，所以 `type(session) is Session` 成立 |
| 下一個已知呼叫者           | `SyncAccountRowLock` 在建構時檢查 `type(session) is Session`；每日頭像回收與孤兒掃描經 `worker_session` 拿到它，再交給 `AvatarReclaimService`／`AvatarOrphanSweepService` 自己建的 `SyncAccountWriteGate`                                                                             |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                          | 異動                   | 摘要                                                                                                                                                        |
| :------------------------------------------ | :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §account 新增「帳號寫入入口（規劃中）」小節 | 新增                   | 入口的三步與宣告的前提、`LockedAccount` 與 `ensure_held`、鎖的順序、交易外的步驟、寫入衝突的處理、各路徑的前提與錯誤對照表、兩道 CI 檢查與一張 classDiagram |
| §後端基礎建設 的 `worker_db.py` 說明        | 修改                   | `WorkerDatabase` 只保存 engine，`session()` 每次直接建 `Session(engine, expire_on_commit=False)`，不再建 `sessionmaker`                                     |
| §決策紀錄                                   | 新增一列（2026-12-11） | 加帳號寫入入口（規劃，待實作後依程式校正），取代各流程各自的鎖法                                                                                            |

§account 的分層表、classDiagram 與主要情境（`lock_for_sign_in`、`lock_if_credentials_unchanged`、`lock_user_and_get_avatar`、`lock_active_admins` 等）仍描述現況，實作合併時由 `technical-writer` 依程式校正並把小節標題的「規劃中」拿掉。`error-codes.mdx` 與 `endpoint-authorization.mdx` 的異動寫在 api-contract（`error-codes.mdx` 改 `AUTH_REQUIRED` 與 `ACCOUNT_UPDATE_CONFLICT` 兩列；`endpoint-authorization.mdx` 不改）。

規則文件（不屬 `docs/diagrams/architecture/` 的常駐文件，由實作階段改，列進 tasks，決議 11）：`docs/development/rules/backend-agent-rules.mdx` 新增 B16「帳號寫入先經入口」（適用路徑、禁止、正例、例外清單的理由、檢查方式指向 [§CI 檢查](#ci-檢查) 的兩道檢查；B12 的單一入口清單只管對外整合與橫切能力，不放進去）；`docs/development/rules/security-agent-rules.mdx` §OWASP 對照 的 A07 列依決議 8 改正。

## 資料模型異動

本次無資料模型異動（沒有新表、欄位、索引或 migration；鎖沿用 `users.updated_at` 指派給自己的 `UPDATE`，兩種資料庫的行為與現在相同）。

## 既有 capability 要改寫的條文

給 planner 寫 specs delta 時參考，條文以 `openspec/specs/` 現有的為準：

| capability                                                                                                               | 要改或要加的                                                                                                                                                                 |
| :----------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend-code-boundaries`                                                                                                | 加「改帳號的寫入只經入口」與「繞過入口時檢查失敗」的 Requirement，含四份反例的 Scenario；契約數量與名稱集合加一條                                                            |
| `notification-preferences`                                                                                               | 加 #7「儲存時帳號剛被停用或刪除」回 `401` 不寫的 Scenario                                                                                                                    |
| `account-email-change`                                                                                                   | 加 #10、#11 的 Scenario；改寫「驗證時帳號剛被改過」、拿掉「落地頁檢查連結沒有回應時可以重試」裡的 `409`（決議 10，[§點換 Email 連結拿掉的 409](#點換-email-連結拿掉的-409)） |
| `password-reset`                                                                                                         | 加 #16「先鎖帳號再用掉連結」與「與連結 Google 帳號交錯時不覆蓋憑證版本」的 Scenario                                                                                          |
| `login-session`、`account-login`、`account-profile`、`account-password-change`、`google-account-link`、`user-management` | 既有行為不變；條文裡提到舊鎖法名稱的（如果有）改成入口                                                                                                                       |

## 技術待決問題

| #   | 問題                                                                                                                                                                                                                                             | 建議                                                                                                                                                                                                                                                                   | 誰決定                   |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------- |
| 1   | 兩處既有的「持鎖時做外部步驟」：#10 輪替之後在交易內以 Redis 計次（只計成功的寄送，換 Email 的 design 17）；#23 回收在鎖內刪儲存物件（讓並行的個人資料儲存不會在刪除前後看到不一致的引用）                                                       | 維持現況、不在本 change 改：兩者的持鎖時間受 Redis 與本機檔案系統的逾時限制，改順序會改變計次或回收的語意。記為已知風險                                                                                                                                                | sd（本文件），不需維護者 |
| 2   | `LockedAccount` 以 `SessionTransaction` 的物件身分判斷是否仍是同一筆交易；`AsyncSession` 要經 `sync_session.get_transaction()` 取得                                                                                                              | 實作時以兩種資料庫各測 commit、rollback、巢狀 savepoint 之後的行為；只用公開 API（[B15](../../../docs/development/rules/backend-agent-rules.mdx#b15-不依賴第三方套件的私有-api)），行不通時退回在 session 的 `after_commit`／`after_rollback` 事件把持有的憑據標成失效 | backend-developer        |
| 3   | 既有約十個並發測試以 repository 子類別在被刪除的方法上暫停，要改成以入口的 `pause` 在真的列鎖的固定位置暫停（對照表見 [§測試只能讓真的列鎖暫停，不能換掉它](#測試只能讓真的列鎖暫停不能換掉它決議-12-的後續)）；這是本 change 測試面最大的工作量 | tasks 把「改既有測試的暫停點」與「新增測試」分開列，方便審查確認斷言沒有被放寬                                                                                                                                                                                         | planner                  |
