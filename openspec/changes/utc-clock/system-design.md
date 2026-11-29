# System Design

本 change 是後端內部重構：在 `app/core` 新增單一 UTC 時鐘入口，取代 `system-analysis.md` 盤點的 8 處各自寫法。**行為不變**：沒有 schema 變更、沒有 migration、沒有 API 契約變動（`openapi.json` 預期逐字不變，故本階段不產出 `api-contract.md`）。追溯依據是 issue #809、`agent-rules.mdx` R4／R1、`backend-agent-rules.mdx` B12，沒有 `docs/specs/` 規格可追溯。

## 設計決定

### D1 入口形式：一個純函式 `utc_now()` 加一個型別別名 `Clock`（回應 SA 2.1）

`backend/app/core/clock.py`（新檔，純 Python，只 import `datetime`）：

- `def utc_now() -> datetime`：回傳 `datetime.now(UTC)`，timezone-aware。零參數。
- `Clock = Callable[[], datetime]`：型別別名，給「需要在測試控制時間」的類別當建構子參數型別。

**不採用**類別式 `Clock` 物件、Protocol、全域可替換的 singleton，也不靠 monkeypatch 模組屬性作為主要測試手段：

- R4 不過度抽象：只有一個實作、沒有第二個實作的需求，函式加別名已足夠；`AccountPrincipalLoader` 已證明 `Callable[[], datetime]` 的注入在這個 repo 行得通（`tests/unit/test_principal_loader.py:44`）。
- 可測性來自**注入**（建構子參數預設 `utc_now`），不是來自替換全域。全域替換會讓平行測試互相影響，也讓「哪個類別吃哪個時間」看不出來。
- model 的 `default=`／`onupdate=` 必須是**零參數**可呼叫物件：SQLAlchemy 會檢查可呼叫物件的參數，帶參數的會被當成傳入 execution context。`utc_now` 零參數，直接可用；不得改用 `lambda` 包裝、`functools.partial` 或帶預設參數的函式。

沒有注入點的呼叫端（model `default=`、`envelope.py`、`auth.py`、router）直接呼叫 `utc_now()`；是否替它們加注入點屬 Q3（見待決問題），本次不加。

### D2 `GoogleLoginService` 取得時鐘的方式（回應 SA 2.2）

建構子新增 **keyword-only** 參數 `clock: Clock = utc_now`，存為 `self._clock`：

- `begin()`：`exp = int(self._clock().timestamp()) + OIDC_FLOW_MAX_AGE`。
- `_read_flow()`：`expired = int(data["exp"]) <= int(self._clock().timestamp())`。
- `complete(..., now: datetime)` **簽章不變**：`now` 仍由 router 傳入，只用於寫入資料庫的時間（`_account_for` 的 `revoke_all`、`sessions.start`），與 `AccountService` 等其他 service 的慣例一致。
- `get_google_login_service` **不變**：不傳 `clock`，吃預設 `utc_now`；測試直接 `GoogleLoginService(db, sessions, settings, flow_key, clock=fake)` 建構，或以 `dependency_overrides` 換掉工廠。

為什麼不改成讓 `begin()` 與 `_read_flow()` 吃 router 傳入的 `now`：`begin()` 目前沒有 `now` 參數，改了會動 router 與 service 的公開簽章（雖不影響 API）；而「流程過期」是 service 內部的判斷，不是 router 該決定的時間。為什麼不讓 `complete` 也改用 `self._clock()`：會把一次請求內的「資料庫時間」與「流程判斷時間」留在兩個來源，且動到 8 個 service 共用的 `now` 參數慣例，超出本次範圍。代價：`complete()` 內部「流程過期用 `self._clock()`、DB 時間用 `now`」仍是兩次取時間，相差為請求處理的毫秒級，且行為與現況（`time.time()` 與 router 的 `_now()` 本來就是兩次取）完全相同；這個事實寫在 `GoogleLoginService` 的 docstring。

### D3 保持整數秒比較（回應 SA 2.3）

簽發與判定都以 `int(clock().timestamp())` 轉成**整數秒（捨去小數）**後比較，規則仍是 `exp <= now_s` 為過期。`int(datetime.timestamp())` 與原本的 `int(time.time())` 同樣是向零捨去，對 2038 年以後與 1970 年以後的現實時間範圍結果一致，所以邊界逐秒相同：

| 現在（整數秒）與到期時刻 `exp`                               | 結果   |
| :----------------------------------------------------------- | :----- |
| `now_s < exp`                                                | 未過期 |
| `now_s == exp`（剛好到期那一秒，含小數 `exp.000`–`exp.999`） | 過期   |
| `now_s > exp`                                                | 過期   |

不採小數秒：小數秒會讓 `exp.0`–`exp.999` 之間「到期那一秒」的後半段變成未過期，行為與現況有差；cookie 的 `max_age`（整數秒）與 `exp` 同一個 `OIDC_FLOW_MAX_AGE`，整數秒才與之對齊。

### D4 依賴方向與 import-linter（SA 跨模組依賴）

- `app.core.clock` 只 import 標準庫，不 import 任何 `app.modules.*`，符合 `Core does not depend on modules`。
- `app.modules.*.models`、`router`、`service` 依賴 `app.core.clock`：方向是 modules → core，既有契約全部允許。`Data layer does not import HTTP` 只禁 `fastapi`、`starlette`，`clock.py` 不引入，不受影響。
- `Modules do not import each other`：`admin.models` 與 `account.models` 都改 import `app.core.clock`，**不**互相 import，不需要任何 `ignore_imports`。這也是為什麼入口不能放在 `account` 再讓 `admin` 引用。
- B12 單一入口：`clock.py` 是 `app/core/` 內的檔案，不是需要登記 `ENTRY_TOP_LEVEL_PACKAGES` 的第三方套件入口（它沒有包第三方 SDK），**不新增 import-linter 契約**。是否為「禁止直接呼叫 `datetime.now`／`time.time`」加機械檢查是 Q6；import-linter 只擋 import 不擋呼叫，擋不了 `datetime.now(...)`（B12「尚未檢查」第 3 項同一個限制），建議標「由 code-reviewer 審查」，不宣稱被強制。
- 建議的新規則 B13 的適用範圍是 `backend/app/**`，排除 `alembic/` 與 `tests/`（Q5）。

## 分層與類別

職責分層仍是 Router → Service → Repository／Model；下圖只畫這次新增或修改的類別與它們對時鐘的依賴。Model 只畫屬性，表與表的關聯以 ER 為準。

```mermaid
classDiagram
  class clock {
    <<module app.core.clock>>
    +Clock = Callable[[], datetime]
    +utc_now() datetime
  }

  class AccountRouter {
    <<app.modules.account.router>>
    +create_session(...)
    +create_google_session(...)
    +delete_current_session(...)
    +create_registration(...)
    +create_password_reset_request(...)
  }
  class GoogleLoginService {
    <<app.modules.account.service.google>>
    -_clock Clock
    +__init__(db, sessions, settings, flow_key, *, clock Clock = utc_now)
    +begin() GoogleAuthorization
    +complete(code str, state str, flow_cookie str | None, source SourceInfo, now datetime) IssuedSession
    -_read_flow(flow_cookie str | None, state str) _Flow
  }
  class AccountPrincipalLoader {
    <<app.modules.account.service.session>>
    -_clock Clock
    +__init__(*, policy SessionPolicy | None, clock Clock | None)
    +load(claims AccessClaims, db AsyncSession) Principal
  }
  class get_current_principal {
    <<app.core.auth>>
    +get_current_principal(request, db) Principal
  }
  class envelope {
    <<app.core.envelope>>
    +success(...) ApiResponse
    +error_response(...) ErrorResponse
  }
  class AccountModels {
    <<app.modules.account.models>>
    User.created_at default=utc_now
    User.updated_at default=utc_now onupdate=utc_now
    AccountSession / link rows default=utc_now
  }
  class AdminModels {
    <<app.modules.admin.models>>
    permission matrix rows default=utc_now onupdate=utc_now
  }

  AccountRouter ..> clock : utc_now() 取代 _now()
  AccountRouter --> GoogleLoginService : complete(now)
  GoogleLoginService ..> clock : 預設 clock、begin 與 _read_flow
  AccountPrincipalLoader ..> clock : 預設 clock
  get_current_principal ..> clock : codec.decode(now=utc_now())
  envelope ..> clock : timestamp
  AccountModels ..> clock : default / onupdate
  AdminModels ..> clock : default / onupdate
```

異動清單：

| 位置                                                           | 異動                                                                                          |
| :------------------------------------------------------------- | :-------------------------------------------------------------------------------------------- |
| `app/core/clock.py`                                            | **新增** `utc_now`、`Clock`                                                                   |
| `app/modules/account/models.py`、`app/modules/admin/models.py` | 刪除各自的 `_utc_now`，`default=`／`onupdate=` 改指向 `utc_now`；欄位型別、註解、約束一字不動 |
| `app/modules/account/router.py`                                | 刪除 `_now`，9 處改呼叫 `utc_now()`                                                           |
| `app/core/envelope.py`、`app/core/auth.py`                     | 3 處 `datetime.now(UTC)` 改 `utc_now()`                                                       |
| `app/modules/account/service/session.py`                       | `AccountPrincipalLoader` 預設值由 `lambda: datetime.now(UTC)` 改 `utc_now`；參數仍可注入      |
| `app/modules/account/service/google.py`                        | 建構子加 `clock`；`begin`、`_read_flow` 用 `self._clock()`；移除 `import time`                |
| `app/core/middleware.py`（`perf_counter`）                     | **不動**，是單調計時而非現在時間（Q1 建議）                                                   |

## 關鍵情境

規格尚未產生（本 change 的 `specs/**/spec.md` 見 Q4），下列 Scenario 名稱是建議名稱，planner 寫 spec 時應採用相同名稱。

### Scenario: Google 登入流程在到期前完成

```mermaid
sequenceDiagram
  participant Client
  participant Router
  participant Service as GoogleLoginService
  participant Clock as clock（注入）
  participant OIDC as GoogleOidcClient
  Client->>Router: GET callback（code, state, flow cookie）
  Router->>Service: complete(code, state, flow_cookie, source, now)
  Service->>Service: verify_payload(flow_key, cookie)
  Service->>Clock: _clock()
  Clock-->>Service: now（例 exp - 1 秒）
  Note over Service: int(exp) <= int(now.timestamp()) 為 false
  Service->>OIDC: exchange(code, verifier, nonce)
  OIDC-->>Service: GoogleIdentity
  Service-->>Router: IssuedSession
  Router-->>Client: 201
```

### Scenario: Google 登入流程剛好到期即視為過期

```mermaid
sequenceDiagram
  participant Client
  participant Router
  participant Service as GoogleLoginService
  participant Clock as clock（注入）
  Client->>Router: GET callback（code, state, flow cookie）
  Router->>Service: complete(code, state, flow_cookie, source, now)
  Service->>Service: verify_payload 通過，讀出 exp
  Service->>Clock: _clock()
  Clock-->>Service: now（整數秒等於 exp；含 exp.000 與 exp.999）
  Note over Service: int(exp) <= int(now.timestamp()) 為 true
  Service-->>Router: raise GoogleFlowInvalidError
  Note over Router: 不呼叫 Google；與簽章不符、state 不一致、格式錯誤同一個錯誤，不洩漏原因
  Router-->>Client: 錯誤 envelope（既有的流程無效錯誤碼，不變）
```

### Scenario: Google 登入流程過期

```mermaid
sequenceDiagram
  participant Client
  participant Router
  participant Service as GoogleLoginService
  participant Clock as clock（注入）
  Client->>Router: GET callback（code, state, flow cookie）
  Router->>Service: complete(code, state, flow_cookie, source, now)
  Service->>Service: verify_payload 通過，讀出 exp
  Service->>Clock: _clock()
  Clock-->>Service: now（exp + 1 秒以上）
  Note over Service: int(exp) <= int(now.timestamp()) 為 true
  Service-->>Router: raise GoogleFlowInvalidError
  Router-->>Client: 錯誤 envelope（同上）
```

另一個保護性驗證（不另畫圖）：`begin()` 簽出的 `exp` 等於 `int(clock().timestamp()) + OIDC_FLOW_MAX_AGE`，測試以固定時鐘簽發後，再用比它晚 `OIDC_FLOW_MAX_AGE - 1`、`OIDC_FLOW_MAX_AGE`、`OIDC_FLOW_MAX_AGE + 1` 秒的時鐘驗證，分別為未過期、過期、過期，一次覆蓋 `begin` 與 `_read_flow` 的接線。測試放在 `tests/unit/`，用假的 `AsyncSession` 與假的 `GoogleOidcClient`（`_client()` 以測試替身換掉），不需資料庫。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                | 異動     | 摘要                                                                                                                          |
| :-------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------- |
| §後端基礎建設 §`core/` 各模組     | 新增一列 | `clock.py`：唯一的「現在的 UTC 時間」入口，其他地方不得直接呼叫 `datetime.now`／`time.time`；主要介面 `utc_now`、`Clock`      |
| §account 的分層表與 Class Diagram | 修改     | `GoogleLoginService` 多一個 `clock` 建構子參數；`AccountPrincipalLoader` 預設時鐘改為 `utc_now`；Router 說明不再有私有 `_now` |
| §新增業務模組的檢查清單           | 新增一項 | 取得現在時間一律經 `app.core.clock`，需判斷時間的 service 以 `clock: Clock = utc_now` 注入                                    |

（本檔只列異動摘要；實際編輯由寫入常駐文件的角色在實作階段與 `backend-agent-rules.mdx`、agent 定義同步，本階段 system-design 不重抄其內容。）

## 資料模型異動

本次無資料模型異動。

`default=`／`onupdate=` 是 Python 端的可呼叫物件，不進 DDL；欄位型別（`UtcDateTime`）、約束、索引、`comment` 都不變。`alembic revision --autogenerate` 預期輸出為空，這點列入驗證（見下）。SQLite 與 PostgreSQL 的差異：兩者都由 Python 端寫入 timezone-aware UTC 值，路徑與現況相同，差異（SQLite 讀回無時區由 `UtcDateTime` 補回）不受影響。

## 權限檢查點

不適用：沒有端點、角色或欄位遮蔽的異動。**測試集答案隔離**：沒有接觸任何標準答案或測試集資料；`clock.py` 不 import 任何 `app.modules.*`。

## 技術待決問題

| #   | 問題                                                                                                                                                        | 建議                |
| :-- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------ |
| T1  | 交易邊界與 session：不變。`GoogleLoginService.complete` 仍擁有交易，`clock` 只回值，不碰 session；API 的 async session 與 worker 的 sync session 都不受影響 | 無須處理            |
| T2  | 效能：`utc_now()` 與原寫法等價，每次呼叫成本相同，無疑慮                                                                                                    | 無須處理            |
| T3  | 驗證「不改 schema」：實作後以 `alembic check`（或 autogenerate 乾跑）確認無差異，並比對 `openapi.json` 匯出不變                                             | 列入 tasks 的驗證項 |

## 對 SA 待決問題的建議

SA 2.1–2.3 已在上面「設計決定」D1–D3 給出建議（主 session 於 clarification 決定）：

| SA 問題      | 建議                                                                                                                                                                                                                                       |
| :----------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.1 入口形式 | 函式 `utc_now()` 加型別別名 `Clock`；注入靠建構子參數預設 `utc_now`，不用全域替換，不做類別式 clock（D1）                                                                                                                                  |
| 2.2 注入方式 | `GoogleLoginService.__init__` 加 keyword-only `clock: Clock = utc_now`；`begin`、`_read_flow` 用 `self._clock()`；`complete(now)` 簽章與 `get_google_login_service` 不變；`AccountPrincipalLoader` 預設值與 router `_now` 都併入入口（D2） |
| 2.3 精度     | 保持整數秒，`exp <= now_s` 為過期，剛好到期那一秒算過期（D3）                                                                                                                                                                              |

其餘 SA 待決問題維持開啟，各附建議：

| SA # | 問題                                                  | 建議                                                                                                                                                                                                                                                                                  | 狀態                             |
| :--- | :---------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------- |
| 1    | 規則是否涵蓋 `time.perf_counter()`（`middleware.py`） | 只涵蓋「牆上時間」（`datetime.now`、`time.time`、`datetime.utcnow`）；單調計時 `perf_counter`／`monotonic` 列為例外並在規則寫明理由（量經過時間，不是取得現在，也無法被測試注入有意義的值）；本次不動 `middleware.py`                                                                 | 待決                             |
| 3    | 既有測試是否一併改用時鐘                              | 本次只補 google 過期測試（含 `begin` 簽發的接線），其餘 `tests/` 的 `datetime.now(UTC)` 與 `test_envelope.py:54` 的容差斷言不改；新規則只約束 `backend/app/**`。若要改 envelope 的測試，另開 issue 並先替 `ok()` 設計注入點                                                           | 待決                             |
| 4    | 是否需要 spec delta                                   | 在既有 `backend-code-boundaries` 加一條 Requirement「後端取得現在時間經共用入口」，以及 `account-login` 加「流程到期」三個 Scenario（到期前、剛好到期、過期）；不新增 capability，因為時鐘不是獨立的使用者可見能力                                                                    | 待決                             |
| 5    | 追溯與規則編號                                        | 追溯列 `agent-rules.mdx` R4、R1，`backend-agent-rules.mdx` 新規則（建議編為 B13，接在 B12 之後）；ADR-004 D4／ADR-035 不列，因行為不變；適用路徑 `backend/app/**`，排除 `alembic/`、`tests/`                                                                                          | 待決（編號與排除範圍由維護者定） |
| 6    | 檢查方式                                              | 本次不加機械檢查：import-linter 擋不了函式呼叫，要加得動 `ruff` 的設定（例如 `DTZ` 系列禁 naive 時間只擋 `datetime.now()` 無時區，不擋有 `UTC` 的呼叫），是範圍擴大；規則的「檢查方式」寫「待建置，由 code-reviewer 審查」，`code-reviewer.md` 清單加一項，且規則文件不得宣稱已被強制 | 待決                             |
