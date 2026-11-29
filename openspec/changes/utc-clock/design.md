# Design

## Context

動機與範圍見 `proposal.md`（Why、What Changes）；可測行為見 `specs/backend-code-boundaries/spec.md` 與 `specs/account-login/spec.md`。這是行為不變的後端內部重構：沒有 schema 變更、沒有 migration、沒有 API 契約變動（`api-contract.md` 寫明本次無異動），沒有 UI（`ui-design.md`）。

現況（`system-design.md` §設計決定、§分層與類別）：取得現在 UTC 時間的寫法散在 8 處（`google.py` 之外 7 處在 models 兩份、router、envelope、auth、session，加上 `google.py` 第 8 處），其中 `google.py` 用 `int(time.time())`，無法在測試中控制。技術決策的完整推導在 `system-design.md` D1–D4，本文只記錄採用的決定、取捨與落地順序，不重抄。

限制：

- SQLAlchemy 的 `default=`／`onupdate=` 要零參數可呼叫物件（SD D1）。
- import-linter 既有契約不得新增 `ignore_imports`（SD D4）。
- 實作中的取捨依 clarification Q1–Q6（2026-11-29，採用主 session 建議）。

## Goals / Non-Goals

**Goals:**

- `backend/app/` 只有一個「現在的 UTC 時間」入口，其餘一律使用它。
- `GoogleLoginService` 的流程過期判斷可在測試中以注入的時鐘控制，補到期前、剛好到期、已過期三個單元測試。
- 驗證不改 schema、不改 `openapi.json`。

**Non-Goals:**

- 不動 `core/middleware.py` 的 `time.perf_counter()`（Q1）。
- 不改 `backend/tests/` 既有的 `datetime.now(UTC)` 與 `test_envelope.py` 的容差斷言（Q3）。
- 不加機械檢查（Q6）；不新增 import-linter 契約。
- 不改 `complete(..., now)` 的簽章與 `get_google_login_service`。

## Decisions

### 1. 入口是純函式 `utc_now()` 加型別別名 `Clock`

放在 `backend/app/core/clock.py`，只 import 標準庫。對應 SD D1、Q2。

- 替代方案：類別式 clock、Protocol、可替換的全域 singleton、以 monkeypatch 替換模組屬性。不採用：只有一個實作，R4 不過度抽象；全域替換讓平行測試互相影響，也看不出哪個類別吃哪個時間。
- 可測性來自建構子注入，與 `AccountPrincipalLoader` 既有做法一致。
- model 的 `default=`／`onupdate=` 直接指向 `utc_now`，不得包 `lambda`、`functools.partial` 或帶預設參數的函式。

### 2. `GoogleLoginService` 以 keyword-only `clock: Clock = utc_now` 注入

對應 SD D2、Q2。`begin()` 與 `_read_flow()` 用 `self._clock()`；`complete(..., now)` 與 `get_google_login_service` 不變。

- 替代方案 A：讓 `begin()`、`_read_flow()` 吃 router 傳入的 `now`。不採用：要改 router 與 service 的簽章，且「流程過期」是 service 內部判斷。
- 替代方案 B：`complete` 也改用 `self._clock()`。不採用：動到 8 個 service 共用的 `now` 慣例，超出範圍。
- 代價：流程過期與資料庫時間仍是兩次時鐘讀取，相差為請求處理的毫秒級，與現況（`time.time()` 與 router 的 `_now()`）相同；寫進 `GoogleLoginService` 的 docstring。

### 3. 保持整數秒比較，剛好到期那一秒算過期

對應 SD D3、Q2。簽發與判定都用 `int(clock().timestamp())`，`exp <= now_s` 為過期。

- 替代方案：小數秒。不採用：到期那一秒的後半段會變成未過期，行為與現況不同，也與整數秒的 cookie `max_age` 不對齊。
- 比較的是簽發時刻與檢查時刻「各自捨去小數」後的整數秒，不是實際經過的時間：簽發於 T.9、檢查於 (T+600).1 也算剛好到期。

**測試做法（選項 (a)，主 session 於 2026-11-29 依維護者 2026-11-25 授權決定；clarification 不改）**：`GoogleLoginService._client()` 在內部直接建構 `GoogleOidcClient`，沒有可放測試替身的縫。不新增 client factory 注入點（那是選項 (b)，超出範圍）。改成：

- 到期判斷的單元測試止於 `_read_flow`：以固定時鐘簽發，晚 `OIDC_FLOW_MAX_AGE - 1` 秒（599）回傳流程；晚 600、601 秒丟 `GoogleFlowInvalidError`。測試只斷言「不因過期被拒」，不斷言有沒有呼叫 Google。
- `begin` 的接線：`tests/integration/test_google_login.py` 目前靠兩個機制避開真的 Google：`google_client` fixture 以設定（`google_client_id`、`google_client_secret`、`google_redirect_uri`）建出真的 app，`FakeGoogle` 在網路層替換 `httpx.AsyncClient.send`（只攔 Google 的 token 與 keys 端點）。`authorization_url` 不發網路請求，所以 `begin` 的測試不需要 `FakeGoogle`，也不需 monkeypatch：在 `tests/unit/` 以帶 Google 設定的設定物件、固定時鐘與不會被碰到的 `db`／`sessions` 替身直接建構 `GoogleLoginService`，呼叫 `begin()`，用 `verify_payload` 解開回傳的 flow cookie，斷言 `exp == int(固定時間.timestamp()) + OIDC_FLOW_MAX_AGE`。
- `complete` 到流程檢查為止：以過期的 flow cookie 呼叫 `complete`，在 `_read_flow` 就丟 `GoogleFlowInvalidError`，不需 Google。不為「到期前」案例走完整個 `complete`。

### 4. 依賴方向：入口放 `app/core`，不新增契約

對應 SD D4。modules → core 方向被既有契約允許；`admin.models` 與 `account.models` 都 import `app.core.clock`，不互相 import，所以不需要 `ignore_imports`。`clock.py` 不是第三方 SDK 入口，不登記到 B12 的入口套件清單。

### 5. 新規則 B13 只寫文件，標「待建置」

對應 Q5、Q6。B13 適用 `backend/app/**`，排除 `backend/alembic/` 與 `backend/tests/`；單調計時列為例外並寫明理由（Q1）。檢查方式標「待建置，目前由 code-reviewer 審查」，並更新 `backend-agent-rules.mdx` 開頭「哪些條在 CI 跑」的敘述。替代方案是以 ruff 規則擋直接呼叫：`DTZ` 系列抓不到帶 `UTC` 參數的呼叫，加設定屬範圍擴大，不採用。

### 6. 常駐文件由寫程式的角色在實作後校正

`backend-modules.mdx` 已由 sd 在規劃階段更新；實作後由 `[@backend-developer]` 依實作校正，依 `openspec/config.yaml` `rules.tasks`，不拆成 `[@technical-writer]` 的 task。

## Risks / Trade-offs

- [`default=` 被包成 lambda 或 partial 後 SQLAlchemy 把它當成帶 execution context 的函式] → 任務明確寫零參數直接引用；`alembic check` 與雙資料庫 `uv run pytest` 會抓到。
- [取代 8 處時漏掉一處，規則形同虛設] → 群組 1 結束時 grep（排除 `google.py`）、群組 2 結束時完整 grep：`backend/app/` 的 `datetime.now`、`datetime.utcnow`、`time.time` 只剩 `clock.py`；以 `system-analysis.md` 的清單做對照。
- [B13 沒有機械檢查，日後會被繞過] → 標明「待建置」不宣稱強制，`code-reviewer.md` 清單加一項；是否補檢查另開 issue。
- [測試寫法踩 #723、#724 的坑] → tasks 開頭列出：不寫 `password:`／`token:`／`secret:` 加字串字面值的形狀，不用 `nosemgrep`，整合測試不 monkeypatch 本專案物件。
- [整數秒比較與資料庫時間兩次取時] → 與現況相同，行為不變，寫進 docstring。
- [`openapi.json` 意外變動] → 重新匯出後逐字比對。

## Migration Plan

無 schema 變更、無 migration、無資料搬移。`alembic check` 須無差異作為「不改 schema」的證明。

回滾：整個 change 是單一 PR 的程式與文件變更，直接 revert 該 PR 即可，沒有資料或部署順序的相依。

## Open Questions

無。
