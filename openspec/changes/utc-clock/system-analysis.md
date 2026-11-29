# System Analysis

## 需求依據

本 change 是後端內部重構，**沒有 `docs/specs/` 的業務需求可追溯**（無新行為、無畫面、無 API 變動），依 `openspec/config.yaml` context 的規定，改追溯到 issue、規則文件與 ADR 的條號。`docs/specs/index.mdx` 與 `glossary.mdx` 沒有與「取得現在時間」相關的規格；`docs/specs/` 中與 Google 登入、工作階段相關的規格（01 帳號模組）只定義業務行為，本次行為不變，故不引用其條文。

| 來源                                                                | 章節／編號                                        | 摘要（一句）                                                                                    |
| :------------------------------------------------------------------ | :------------------------------------------------ | :---------------------------------------------------------------------------------------------- |
| GitHub issue #809                                                   | 問題描述、範圍、已決定（維護者 2026-11-28）、待辦 | 「取得現在的 UTC 時間」在後端多處各自定義、時鐘來源不一；要收斂成 `app/core` 單一入口，行為不變 |
| `docs/development/rules/agent-rules.mdx`                            | §R4 不過度抽象                                    | 同一個概念只該有一處定義（issue 引為收斂依據；R4 的例外涵蓋真正該共用的情形）                   |
| `docs/development/rules/agent-rules.mdx`                            | §R1 先搜尋再新增                                  | 新增 helper 前要搜 `app/core/`，確實新增時在 commit body 或 PR 寫明搜過什麼                     |
| `docs/development/rules/backend-agent-rules.mdx`                    | §B12 單一入口、§決策紀錄                          | 本 change 要新增「可測的時鐘」規則；格式、檢查方式與決策紀錄一列一筆依此檔既有寫法              |
| `docs/development/rules/frontend-agent-rules.mdx`                   | §F10 日期、時區與可測的時鐘                       | 維護者決議的後端規則「對應前端的 F10」：單一入口、入口可注入時鐘、測試不依賴真實時間            |
| `docs/diagrams/architecture/backend-modules.mdx`                    | §後端基礎建設 §`core/` 各模組                     | 動到 `app/core/` 時要更新的常駐文件節（issue 待辦第 5 項）                                      |
| `docs/development/rules/backend-agent-rules.mdx`                    | §B1、`pyproject.toml` 的 import-linter 契約       | 「Core 不得依賴 modules」「模組內分層」限制了時鐘入口能放哪裡、被誰 import                      |
| `.claude/agents/backend-developer.md`、`dba.md`、`code-reviewer.md` | §程式標準、§完成前自我檢查、資料層準則、§審查清單 | issue 待辦要求同步三份 agent 定義                                                               |

## 範圍

- 這次包含：
  - 在 `app/core` 提供單一的 UTC 時鐘入口（函式或可注入的 clock，形式由 sd 決定），取代下方盤點中的各自寫法。
  - `google.py` 的流程過期判斷與過期時間簽發改用同一入口，並補流程過期的單元測試（剛好到期、過期、未過期）。
  - SQLAlchemy model 的 `default=`／`onupdate=` 指向共用入口；不改 schema、不需 migration。
  - 行為不變：所有時間仍是 timezone-aware 的 UTC。
  - 文件：`backend-agent-rules.mdx` 新增「可測的時鐘」規則（含檢查方式，尚無機械檢查時標明由審查負責）與決策紀錄一筆；`backend-modules.mdx` 「後端基礎建設」節；同步 `backend-developer.md`、`dba.md`、`code-reviewer.md` 三份 agent 定義。
- 這次不包含：
  - 任何 schema 變更、migration、資料欄位異動。
  - 任何 UI、API 契約、錯誤碼、授權的變更（`openapi.json` 預期不變）。
  - 計時用的單調時鐘（見待決問題 1）、測試程式自己用 `datetime.now(UTC)` 造資料的寫法（見待決問題 3）。
  - `docs/specs/` 需求與 `00-prd.mdx`、`design/prototype/`。

### 呼叫點盤點（行號已對照目前 worktree 的程式驗證）

issue 列的六處，行號全部與現況相符（無漂移）：

| #   | 位置（現況）                                              | 現在的寫法                                                                | 用途                                                                                                                                                   | issue 是否列出                     |
| :-- | :-------------------------------------------------------- | :------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------- |
| 1   | `backend/app/modules/account/models.py:56-57`             | `_utc_now()` → `datetime.now(UTC)`（issue 寫 :51，**實為 :56**，差 5 行） | `default=` 於 :118、:122、:290、:349、:375 共 5 處，`onupdate=` 於 :123 共 1 處                                                                        | 列出（行號漂移）                   |
| 2   | `backend/app/modules/admin/models.py:52-53`               | 同上，一字不差                                                            | `default=`／`onupdate=` 於 :104-105、:137-138                                                                                                          | 列出                               |
| 3   | `backend/app/modules/account/router.py:78-79`             | `_now()` → `datetime.now(UTC)`（issue 寫 :54，**實為 :78**）              | router 於 :116、:143、:159、:185、:210、:222、:238、:250、:260 取 `now` 後傳給 service（共 9 處呼叫）                                                  | 列出（行號漂移）                   |
| 4   | `backend/app/core/envelope.py:93、:150`                   | 直接 `datetime.now(UTC)`                                                  | 成功與錯誤 envelope 的 `timestamp`                                                                                                                     | 列出，行號相符                     |
| 5   | `backend/app/core/auth.py:116`                            | `codec.decode(raw, now=datetime.now(UTC))`                                | 驗 access token 是否過期                                                                                                                               | 列出，行號相符                     |
| 6   | `backend/app/modules/account/service/google.py:111、:161` | `int(time.time())`                                                        | :111 簽發流程 `exp`（`now + OIDC_FLOW_MAX_AGE`，600 秒）；:161 判斷 `exp <= now` 即過期                                                                | 列出，行號相符                     |
| 7   | `backend/app/modules/account/service/session.py:390`      | `clock or (lambda: datetime.now(UTC))`                                    | `AccountPrincipalLoader` 的預設時鐘（可注入，issue 引為正面對照，寫 :366 實為 :380-390 的類別；**預設值本身也是第 7 處各自寫的 `datetime.now(UTC)`**） | **issue 只當對照，未列入取代清單** |

**issue 漏列的 `backend/app` 呼叫點**（以 `datetime.now(`、`time.time(`、`utcnow`、`today`、`monotonic`、`perf_counter`、`fromtimestamp` 全面搜過）：

| #   | 位置                                                                                                        | 內容                                                                 | 是否屬於「取得現在的 UTC 時間」                                                           |
| :-- | :---------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------- | :---------------------------------------------------------------------------------------- |
| 8   | `backend/app/modules/account/service/session.py:390`                                                        | 見上表第 7 列，預設 clock 的 lambda                                  | **是**，應併入同一入口（issue 未明列）                                                    |
| 9   | `backend/app/core/middleware.py:320、:330、:345`                                                            | `time.perf_counter()` 量請求耗時                                     | 否，是經過時間的計時（單調時鐘），不是「現在的 UTC 時間」；是否落在新規則範圍見待決問題 1 |
| 10  | `backend/app/core/log_config.py:141`                                                                        | `datetime.fromtimestamp(record.created, UTC)`                        | 否，是把 logging 已記下的時間格式化，不是取得現在                                         |
| 11  | `backend/app/core/tokens.py:204-205`                                                                        | `datetime.fromtimestamp(iat/exp, UTC)`                               | 否，是解析 token 內已有的時間戳                                                           |
| 12  | `backend/app/core/db.py`、`core/schemas.py`                                                                 | 只有 `astimezone(UTC)` 轉換                                          | 否，是型別轉換，不取現在                                                                  |
| 13  | `backend/app/modules/account/service/{registration,password_reset,password_link,login}.py`、`repository.py` | 只 import `datetime`／`timedelta` 做型別與加減，`now` 由 router 傳入 | 否，已是注入式（`now` 參數），不需改                                                      |
| 14  | `backend/app/mail/service.py:136`                                                                           | `send_now`（方法名，與時間無關）                                     | 否，字面誤中                                                                              |

結論：實際需取代的「取得現在 UTC」是上表 #1–#8（共 8 處定義或呼叫點，其中 #8 是 issue 漏列）。`app/mail`、`app/oidc`、`app/worker` 沒有直接取時間的程式。

測試程式（`backend/tests/**`）中另有大量 `datetime.now(UTC)`（`tests/unit/test_auth.py:85,140`、`test_envelope.py:54`、`test_csrf_middleware.py:55`、`tests/integration/*` 數十處）；它們是測試資料的產生，不在 issue 範圍，見待決問題 3。

## 業務流程

不適用。本 change 沒有對應的 `docs/specs/` 規格（內部重構，無新增或改變的使用者流程），也沒有新的業務流程。受影響的既有流程行為不變：

| 規格                                                            | 業務流程         | 本次涉及                                                           |
| :-------------------------------------------------------------- | :--------------- | :----------------------------------------------------------------- |
| 帳號模組（Google 登入、工作階段延續、登出、註冊、密碼設定連結） | 各規格 §業務流程 | 流程不變；僅它們「取得現在時間」的來源改為共用入口，不需另畫串接圖 |

> 規格編號與流程名稱本次未逐一引用，因行為不變且本 change 不新增任何 Scenario 追溯；若 clarification 要求逐一列出，見待決問題 5。

### 內部邏輯備註：Google 流程的過期語意（行為必須保持不變）

這不是業務流程，而是行為不變的基準，寫給 sd、planner 與測試作為依據：

- **簽發**：開始 Google 登入時，流程資料帶「簽發當下的現在時間 + 600 秒（`OIDC_FLOW_MAX_AGE`）」為到期時刻，與流程 cookie 的存活時間（同為 600 秒）一致。
- **判定**：完成登入時，到期時刻 **小於等於** 現在即視為過期（boundary：剛好到期那一秒算過期；到期前一秒算未過期）。過期、簽章不符、`state` 不一致、資料格式錯誤都回同一個錯誤（流程無效），不洩漏原因。
- **精度**：現況以**整數秒**比較（`int(time.time())`，捨去小數）。改用共用時鐘後若以 `datetime` 比較並保留小數秒，邊界行為會差最多不到 1 秒（見待決問題 2）。
- 「流程過期的單元測試（剛好到期、過期、未過期）」是 issue 的驗收項；目前 `tests/integration/test_google_login.py` 有 state 不符、cookie 缺漏或偽造、之後的 `_assert_flow_invalid` 案例，但**沒有以時間控制的過期案例**（grep `expire|time` 無命中），這正是現況測不到的缺口。

## 跨模組依賴

| 依賴                                                    | 方向                                                                                                                                        | 說明                                                                                                                                                                                                                 |
| :------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/core` 新時鐘入口                                   | 被 `core/envelope.py`、`core/auth.py`、`modules/account`（models、router、service/google、service/session）、`modules/admin/models.py` 使用 | 符合 import-linter 契約「Core 不得依賴 modules」：入口放 `app/core`，modules 單向依賴 core，方向正確。入口不得 import 任何 module                                                                                    |
| model 的 `default=` 指向入口                            | `account/models.py`、`admin/models.py` 的 `default=`、`onupdate=`                                                                           | 資料層（models）可 import `app/core`；契約「資料層不得 import fastapi／starlette」不受影響（時鐘入口須是純 Python，不引入 HTTP 套件）。`default=` 在 SQLAlchemy 是可呼叫物件，改指向入口函式不改 DDL，故無 migration |
| `AccountPrincipalLoader`（`session.py`）的 `clock` 參數 | 已存在的注入點                                                                                                                              | 收斂後保留可注入的能力，只把預設值換成共用入口；`app/main.py:166` 以 `AccountPrincipalLoader()` 無參數建立，會吃預設值                                                                                               |
| `GoogleLoginService`（`google.py:63-80`）建構子         | 目前沒有 clock 參數；由 `get_google_login_service`（:190-199）以 `settings`、`flow_key` 組裝                                                | 要可注入時鐘就要動建構子或其組裝；`complete()` 已收 `now` 參數，`begin()` 與 `_read_flow()` 沒有，三者時鐘來源不一致（router 傳入的 `now` 與 `_read_flow` 內的 `time.time()` 可能相差）。此為 sd 的設計題            |
| `core/envelope.py` 的 `timestamp`                       | 所有 API 回應的外層                                                                                                                         | 行為不變，但現有測試（`test_envelope.py:54` 以真實時間 + 5 秒容差斷言）可改為注入時鐘；是否改屬待決問題 3                                                                                                            |
| `app/core/cookies.py` 的 `OIDC_FLOW_MAX_AGE`            | `google.py` 共用                                                                                                                            | 簽發 `exp` 與 cookie `max_age` 共用同一常數，不動                                                                                                                                                                    |
| 既有 capability（`openspec/specs/`）                    | `account-login`、`login-session`、`password-reset`、`api-envelope`、`backend-code-boundaries`、`permission-authorization` 等                | 這些 capability 的要求是行為面；本 change 行為不變，預期**不需要 spec delta 修改它們**。是否要新增一個 capability（例如「後端時鐘」）或僅走規則文件，見待決問題 4                                                    |
| `openspec/changes/` 進行中的其他 change                 | 目前只有 `archive/`，沒有進行中的 change                                                                                                    | 無重疊、無衝突                                                                                                                                                                                                       |
| 前置功能                                                | 無                                                                                                                                          | 不依賴尚未存在的功能                                                                                                                                                                                                 |
| 被後續功能依賴                                          | 之後任何需要「現在時間」的後端模組（例如 task、報表）都應依此入口                                                                           | 這正是新規則「可測的時鐘」要約束的對象                                                                                                                                                                               |

### 角色與權限

不適用：本 change 不涉及使用者角色、動作或權限差異，也沒有任何被遮蔽或唯讀的資料。實作角色與審查角色的差異（`backend-developer`、`dba`、`code-reviewer` 的 agent 定義同步）見「範圍」。

## 需求矛盾

| 來源                                        | 內容                                                                                                                  | 說明                                                                                                                                                                                                                                   |
| :------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| issue #809 §問題描述 對 `session.py` 的描述 | 寫 `session.py:366` 的 `clock` 可以注入                                                                               | 現況 :366 是 `get_session_service`，`clock` 注入點在 `AccountPrincipalLoader`（:380-390）；且該預設值本身（:390）也是各自寫的 `datetime.now(UTC)`，issue 把它當對照但沒列入取代清單。屬行號與範圍描述不精確，記為待決問題 2.2 的一部分 |
| issue 待辦 §規則文字 與「F10」              | 規則「對應前端的 F10」，但 F10 的「禁止」是 `new Date()`／`Date.now()` 的邏輯與測試依賴真實時間，**允許**框架計時機制 | 後端是否同樣不限制計時用的 `perf_counter`，issue 沒寫（待決問題 1）                                                                                                                                                                    |

其餘需求文件之間無矛盾。

## 待決問題

| #   | 問題                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 影響                                                                                                                                                                                                                                                                                                                                      | 狀態 |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 1   | 新規則「可測的時鐘」的適用邊界：`core/middleware.py:320,330,345` 用 `time.perf_counter()` 量請求耗時，是否在規則範圍內？規則是只禁止「取得現在的牆上時間」（`datetime.now`、`time.time`），還是涵蓋所有 `time.*`？（來源：issue #809 §已決定「後端取得現在時間一律經過共用時鐘入口」與 §待辦 backend-developer「不直接呼叫 `datetime.now`／`time.time`」；F10 沒有涵蓋單調計時；衝突點：issue 字面只點名兩個函式）                                                                                                                                                                                            | 決定 `backend-agent-rules.mdx` 新規則的「禁止」欄措辭、三份 agent 定義的寫法、檢查方式（若日後做機械檢查會不會誤擋 `middleware.py`）、以及 system-design 是否要動 `middleware.py`。建議：規則只涵蓋牆上時間，`perf_counter` 列為例外並寫明理由                                                                                            | 待決 |
| 2   | 時鐘入口的形式與 `google.py` 的精度：(2.1) 入口是模組函式（可在測試以 monkeypatch 替換）、還是可注入的 `Clock` 物件／`Callable[[], datetime]`，或兩者並存？issue 明寫「由規劃決定」；(2.2) `AccountPrincipalLoader` 的預設 `clock` 與 router 的 `_now()` 是否都併入同一入口、`get_google_login_service` 是否要把 clock 或 `now` 注入 `GoogleLoginService`；(2.3) `google.py` 現況是整數秒（`int(time.time())`、`exp <= now` 為過期），改用 `datetime` 後要保持整數秒語意，還是保留小數秒？（來源：issue #809 §範圍第 1、2 點；`backend/app/modules/account/service/google.py:111,161`；`session.py:380-390`） | 影響 system-design 的 Class Diagram（類別與建構子簽章）、`backend-modules.mdx` §`core/` 各模組新增一列、`GoogleLoginService` 建構子與 `get_google_login_service` 的組裝、以及「剛好到期」測試的斷言（整數秒與小數秒的邊界不同，要在 Scenario 寫死到期那一秒算過期）。行為不變的前提下，建議保持整數秒語意與「到期時刻小於等於現在即過期」 | 待決 |
| 3   | 既有測試怎麼處理：`tests/` 內數十處 `datetime.now(UTC)`（多為造測試資料）與 `test_envelope.py:54` 的「與真實時間差 5 秒內」斷言，這次是否一併改為使用共用時鐘或注入時鐘？（來源：issue #809 §範圍只提「補上流程過期的測試」；F10 的「測試依賴真實時間」是前端規則）                                                                                                                                                                                                                                                                                                                                           | 決定 tasks 的範圍與規模（只補 google 過期測試，或擴大到改既有測試）；若改既有測試，會牽動 `tests/integration/` 多個檔案與可能的 flaky 測試。建議：本次只補 google 過期測試，其餘既有測試不改，新規則只約束 `backend/app`                                                                                                                  | 待決 |
| 4   | 是否需要 spec delta：本 change 行為不變，新規則走 `backend-agent-rules.mdx` 與 agent 定義而不是 `openspec/specs/`，那 `specs/**/spec.md` 要寫什麼？是不寫 delta、只新增 capability（如「backend-clock」），還是補到既有 `backend-code-boundaries`？（來源：`openspec/config.yaml` specs 規則「每個 Requirement 至少一個 Scenario」；`openspec/specs/backend-code-boundaries`；追溯依 context「技術 change 沒有 `docs/specs/` 規格可追溯時追溯到 ADR 與規則文件條號」）                                                                                                                                        | 決定 planner 的 `specs/**/spec.md` 要不要產出、acceptance 的 Scenario 來源（「流程剛好到期／過期／未過期」的 Scenario 該落在哪個 capability），以及 `account-login` 既有 requirement 是否要補「流程逾期」Scenario                                                                                                                         | 待決 |
| 5   | 追溯寫法：本 change 無 `docs/specs/` 規格，追溯到哪條 ADR 與規則條號？可確認的有 `agent-rules.mdx` R4、R1，`backend-agent-rules.mdx` B12 與新增規則；Google 登入的 ADR（`docs/development/adr/004-auth-and-security.mdx` D4、ADR-035）是否也要列？（來源：`openspec/config.yaml` context 追溯格式；issue #809 引用 R4）                                                                                                                                                                                                                                                                                       | 影響 proposal 與 spec delta 的「來源：」欄；不影響行為。另新規則在 `backend-agent-rules.mdx` 的編號（B13？）與「適用路徑」`backend/app/**` 是否排除 `alembic/`、`tests/` 由維護者定                                                                                                                                                       | 待決 |
| 6   | 新規則的檢查方式：issue 寫「尚無機械檢查時標明由審查負責」，可行的機械檢查（例如 import-linter 或 `ruff` 的禁止呼叫規則擋 `datetime.now`／`time.time`）是否要在本 change 一併加，還是明確標「由 code-reviewer 審查」？（來源：issue #809 §待辦第 6 項；`docs/development/rules/backend-agent-rules.mdx` 附錄對各規則檢查狀態的寫法；`AGENTS.md` §Agent Rules Index 對「待建置」的字面要求）                                                                                                                                                                                                                   | 決定是否動 `pyproject.toml` 的 lint 設定（範圍擴大）、規則文件「檢查方式」欄怎麼寫、`code-reviewer.md` 清單是否足夠；目前最小做法是只標「人工審查」，不得宣稱已被強制                                                                                                                                                                     | 待決 |

## 參考檔案

- GitHub issue #809（本文與認領留言）
- `openspec/config.yaml`、`openspec/schemas/label-suite-sdd/templates/system-analysis.md`
- `AGENTS.md`（Hard Rules、SDD Workflow、Language Rules）
- `docs/development/rules/agent-rules.mdx`（R1、R4）
- `docs/development/rules/backend-agent-rules.mdx`（B1、B12、決策紀錄）
- `docs/development/rules/frontend-agent-rules.mdx`（F10）
- `docs/diagrams/architecture/backend-modules.mdx`（§後端基礎建設、§`core/` 各模組、§account）
- `backend/pyproject.toml`（`[tool.importlinter]` 各契約）
- `backend/app/core/{envelope,auth,cookies,middleware,tokens,log_config,db,schemas}.py`
- `backend/app/modules/account/{models,router}.py`、`backend/app/modules/account/service/{google,session}.py`
- `backend/app/modules/admin/models.py`、`backend/app/main.py`（:166 `AccountPrincipalLoader()`）
- `backend/tests/integration/test_google_login.py`、`backend/tests/unit/test_envelope.py`、`test_auth.py`
- `.claude/agents/backend-developer.md`、`.claude/agents/dba.md`、`.claude/agents/code-reviewer.md`
- `openspec/specs/`（`account-login`、`login-session`、`api-envelope`、`backend-code-boundaries`）；`openspec/changes/` 無進行中的 change
