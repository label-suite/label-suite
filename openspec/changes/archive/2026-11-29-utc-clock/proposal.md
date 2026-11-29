# Proposal

## Why

後端「取得現在的 UTC 時間」散在 8 處各自定義，時鐘來源也不一致：`account/models.py` 與 `admin/models.py` 各有一字不差的 `_utc_now`，`account/router.py` 另有 `_now`，`core/envelope.py`、`core/auth.py` 直接寫 `datetime.now(UTC)`，`AccountPrincipalLoader` 的預設時鐘（`session.py`）又寫一次，`google.py` 則用 `int(time.time())`。依 `agent-rules.mdx` R4，這是同一個概念，只該有一處定義；而 `google.py` 的流程過期判斷無法在測試中控制時間，目前沒有任何以時間控制的過期案例（剛好到期、過期、未過期都測不到）。維護者已於 2026-11-28 決定補一條「可測的時鐘」規則，讓後端取得現在時間一律經過共用入口。

本 change 是純後端內部重構：行為不變（所有時間仍是 timezone-aware 的 UTC），沒有 schema 變更、沒有 migration、沒有 API 契約變動，沒有 UI。

## What Changes

對應 issue #809 的待辦，逐項如下：

- 在 `backend/app/core` 新增共用的 UTC 時鐘入口（SD 建議：模組 `clock.py`，提供零參數函式 `utc_now()` 與型別別名 `Clock`；最終形式見待決問題）。
- 以共用入口取代各處自己的寫法（SA 盤點共 8 處：`google.py` 之外 7 處在 `account/models.py`、`admin/models.py`、`router.py`、`envelope.py`、`auth.py`、`session.py`，加上 `google.py` 第 8 處）：
  - `account/models.py`、`admin/models.py`：刪除各自的 `_utc_now`，`default=`／`onupdate=` 改指向共用入口，欄位型別與約束不動。
  - `account/router.py`：刪除 `_now`，9 處呼叫改用共用入口。
  - `core/envelope.py`（2 處）、`core/auth.py`（1 處）：改用共用入口。
  - `account/service/session.py`：`AccountPrincipalLoader` 預設時鐘改為共用入口，仍可注入。issue 把這處當正面對照、未列入取代清單，但其預設值本身也是各自寫的 `datetime.now(UTC)`，是 SA 發現的第 8 處，一併收斂。
- `account/service/google.py` 改用可注入的時鐘（建構子加 keyword-only `clock`，預設為共用入口；簽發流程到期時刻與判斷過期都用它；保持整數秒比較，`exp <= now` 為過期），移除 `time.time()`；補流程過期的單元測試：到期前、剛好到期、已過期，並涵蓋 `begin` 簽發的接線。
- `uv run pytest` 全過（SQLite 與 PostgreSQL），`uv run lint-imports` 通過；另驗證不改 schema（`alembic check` 無差異）、`openapi.json` 重新匯出後逐字不變。
- 文件：
  - 更新 `docs/diagrams/architecture/backend-modules.mdx`「後端基礎建設」節（`core/` 新增時鐘入口一列），並依該檔寫法在文件結尾「決策紀錄」留一筆。
  - 在 `docs/development/rules/backend-agent-rules.mdx` 新增「可測的時鐘」規則（對應前端 F10；SD 建議編為 B13，適用 `backend/app/**`），依 `doc-writing` 寫法含檢查方式，尚無機械檢查時標明由審查負責，並在決策紀錄留一筆。
- 同步三份 sub agent 定義：
  - `.claude/agents/backend-developer.md`：「程式標準」與完成清單寫明時間一律取自共用時鐘入口，不直接呼叫 `datetime.now`／`time.time`。
  - `.claude/agents/dba.md`：寫明 model 的時間欄位 `default=` 指向共用時鐘入口。
  - `.claude/agents/code-reviewer.md`：審查清單加一項「後端沒有繞過共用時鐘」。

本 change 沒有 **BREAKING** 項目：不改任何 API、欄位、錯誤碼或授權。

不包含：schema、migration、UI、API 契約、`docs/specs/` 需求與 `00-prd.mdx`、`design/prototype/`；`core/middleware.py` 的 `time.perf_counter()`（單調計時，見待決問題 1）；`backend/tests/` 內既有的 `datetime.now(UTC)`（見待決問題 3）。

## Capabilities

### New Capabilities

無。時鐘不是獨立的使用者可見能力，新規則屬於既有的後端原始碼邊界約束，不新增 capability。

### Modified Capabilities

已逐一對照 `openspec/specs/`（`pnpm exec openspec list --specs` 與 `openspec show`）：

- `backend-code-boundaries`：新增一條 Requirement「後端取得現在時間一律經過共用時鐘入口」，其 Scenario 涵蓋入口位置、`default=` 指向入口、需要判斷時間的服務可注入時鐘。該 capability 目前只規範機械分層檢查與第三方套件單一入口，沒有涵蓋「現在時間」，故需新增 Requirement；來源寫 `agent-rules.mdx` R4、R1 與 `backend-agent-rules.mdx` 新規則，無 `docs/specs/` 規格可追溯（依 `openspec/config.yaml` context 的技術 change 追溯格式）。
- `account-login`（待決問題 4，SD 建議）：「Google 驗證沒通過時安靜回到登入頁」已寫「流程 cookie 不在或過期」回 `400 ACCOUNT_GOOGLE_FLOW_INVALID`，但現有 Scenario 沒有以時間控制的案例。建議在該 Requirement 下補三個 Scenario：流程到期前完成、剛好到期、已過期。這只是把既有行為寫成可測，不改要求本身；若 clarification 決定不動 `account-login`，則 Scenario 改落在 `backend-code-boundaries` 或不寫 delta。

其餘既有 capability（`login-session`、`api-envelope`、`password-reset`、`permission-authorization` 等）行為不變，不需要 delta。

## Impact

- **後端程式**：`backend/app/core/clock.py`（新）、`core/envelope.py`、`core/auth.py`、`modules/account/{models,router}.py`、`modules/account/service/{google,session}.py`、`modules/admin/models.py`；`core/middleware.py` 不動。
- **測試**：補 `google.py` 流程過期單元測試；既有測試不改（待決問題 3）。
- **依賴方向**：入口放 `app/core`，只 import 標準庫；modules 單向依賴 core，符合 import-linter 既有契約，不新增契約、不需 `ignore_imports`。
- **API／資料庫**：無變動；`openapi.json` 須逐字不變，不需 migration，也無回滾需求。
- **文件與工具**：`backend-agent-rules.mdx`、`backend-modules.mdx`，以及 `.claude/agents/` 三份定義。
- **後續功能**：之後任何需要「現在時間」的後端模組都受新規則約束。

### 引用的需求來源

無 `docs/specs/` 規格可追溯（內部重構，行為不變），依 context 追溯到 issue 與規則文件：

- GitHub issue #809（問題描述、範圍、已決定、待辦）
- `agent-rules.mdx` §R4 不過度抽象、§R1 先搜尋再新增
- `backend-agent-rules.mdx` §B1、§B12、決策紀錄
- `frontend-agent-rules.mdx` §F10 日期、時區與可測的時鐘
- `backend-modules.mdx` §後端基礎建設
- 既有 capability：`backend-code-boundaries`、`account-login`

## 待決問題

下列為 `system-analysis.md` 與 `system-design.md` 的待決問題，由主 session 在 clarification 解決；括號內為 SD 建議。入口形式、`GoogleLoginService` 注入方式與整數秒精度（SA 2.1–2.3）SD 已在 D1–D3 給建議，列於最後供確認。

| #   | 問題                                                                                                 | SD 建議                                                                                                                                                                                                                     |
| :-- | :--------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 規則是否涵蓋 `core/middleware.py` 的 `time.perf_counter()` 單調計時                                  | 只涵蓋牆上時間（`datetime.now`、`time.time`、`datetime.utcnow`），`perf_counter`／`monotonic` 列為例外並寫明理由；本次不動 `middleware.py`                                                                                  |
| 2   | 入口形式、注入方式與精度（SA 2.1–2.3）                                                               | 函式 `utc_now()` 加型別別名 `Clock`，注入靠建構子參數預設值而非替換全域；`GoogleLoginService` 加 keyword-only `clock`，`complete(now)` 簽章與 `get_google_login_service` 不變；保持整數秒，剛好到期那一秒算過期（SD D1–D3） |
| 3   | 既有測試是否一併改用時鐘（`tests/` 大量 `datetime.now(UTC)`、`test_envelope.py:54` 的 5 秒容差斷言） | 本次只補 google 過期測試，其餘不改；新規則只約束 `backend/app/**`；若要改 envelope 測試，另開 issue 並先設計注入點                                                                                                          |
| 4   | 是否需要 spec delta、落在哪個 capability                                                             | `backend-code-boundaries` 加一條 Requirement，`account-login` 補流程到期三個 Scenario，不新增 capability（本 proposal 暫依此撰寫）                                                                                          |
| 5   | 追溯寫法、新規則編號與適用範圍                                                                       | 追溯列 R4、R1 與新規則；ADR-004 D4／ADR-035 不列（行為不變）；編為 B13，適用 `backend/app/**`，排除 `alembic/` 與 `tests/`；編號與排除範圍由維護者定                                                                        |
| 6   | 新規則的檢查方式是否本次加機械檢查                                                                   | 不加：import-linter 擋不了函式呼叫，`ruff` 設定屬範圍擴大；「檢查方式」標「待建置，由 code-reviewer 審查」，不宣稱已被強制                                                                                                  |
