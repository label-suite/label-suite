## 注意事項（#723、#724 的教訓，所有 task 都適用）

- 測試與程式不寫 `password:`／`token:`／`secret:` 加字串字面值的形狀。
- 不使用 `nosemgrep`。
- 整合測試不 monkeypatch 本專案物件；時間控制靠建構子注入（design 決定 1、2）。
- Python 用 `uv`、JavaScript 用 `pnpm`；不執行本機 NoteCraft build。

## 1. 時鐘入口與取代 7 處（`google.py` 第 8 處在群組 2；backend-developer 與 dba，同一組提交）

- [ ] 1.1 新增 `backend/app/core/clock.py`，提供零參數 `utc_now() -> datetime`（回傳 `datetime.now(UTC)`）與 `Clock = Callable[[], datetime]`，只 import 標準庫；`tests/unit/` 加測試：回傳值帶時區且 UTC 位移為 0（specs/backend-code-boundaries「共用時鐘入口回傳帶時區的 UTC 時間」；design 決定 1）[@backend-developer]
- [ ] 1.2 取代 `core/envelope.py`（2 處）、`core/auth.py`（1 處）、`modules/account/router.py`（刪除 `_now`，9 處改呼叫 `utc_now()`）、`modules/account/service/session.py`（`AccountPrincipalLoader` 預設時鐘改為 `utc_now`，仍可注入）；`core/middleware.py` 不動；既有測試不改（design 決定 1、4；clarification Q2、Q3）[@backend-developer]
- [ ] 1.3 `modules/account/models.py`、`modules/admin/models.py`：刪除各自的 `_utc_now`，`default=`／`onupdate=` 直接指向 `utc_now`（不包 lambda／partial），欄位型別、註解、約束不動；`uv run alembic check` 無差異（design 決定 1、風險；system-design §資料模型異動）[@dba]
- [ ] 1.4 以 `uv run lint-imports` 確認無新增 `ignore_imports`，並搜尋 `backend/app/` 的 `datetime.now`、`datetime.utcnow`、`time.time`（排除 `google.py`），確認只剩 `clock.py`（`perf_counter` 不在此限）（specs/backend-code-boundaries「共用時鐘入口不破壞分層檢查」）[@backend-developer]

## 2. GoogleLoginService 注入時鐘與到期測試（backend-developer）

- [ ] 2.1 `modules/account/service/google.py`：建構子加 keyword-only `clock: Clock = utc_now`；`begin()` 與 `_read_flow()` 用 `self._clock()`，保持整數秒比較（`exp <= now_s` 為過期，簽發與檢查時刻各自捨去小數），移除 `import time`；`complete(..., now)` 與 `get_google_login_service` 簽章不變；不新增 client factory 注入點；docstring 寫明流程過期與資料庫時間是兩次時鐘讀取。`tests/unit/` 加測試（design 決定 3，選項 (a)）：(1) 固定時鐘簽發於 T.9 秒，`_read_flow` 在 (T+599).1 回傳流程、在 (T+600).1 與 (T+601).1 丟 `GoogleFlowInvalidError`；(2) `begin()` 以帶 Google 設定的設定物件與固定時鐘建構（`db`／`sessions` 為不會被碰到的替身，不 monkeypatch），用 `verify_payload` 解開 flow cookie，斷言 `exp` 等於固定時間的整數秒加 `OIDC_FLOW_MAX_AGE`；(3) 過期的 flow cookie 交給 `complete` 在流程檢查就丟 `GoogleFlowInvalidError`。測試不斷言有沒有呼叫 Google（specs/account-login 三個流程到期 Scenario）[@backend-developer]
- [ ] 2.2 搜尋 `backend/app/` 的 `datetime.now(`、`datetime.utcnow(`、`time.time(`，確認只有 `clock.py` 定義取得現在時間，其他檔案一律沒有（`time.perf_counter` 不在此限）（specs/backend-code-boundaries「應用程式碼沒有另外定義的取時間函式」「應用程式碼不直接呼叫牆上時間來源」）[@backend-developer]

## 3. 規則與 agent 定義文件（可平行：與群組 1、2 平行，必須在群組 5 之前完成）

- [ ] 3.1 `docs/development/rules/backend-agent-rules.mdx`：新增 B13「可測的時鐘」，適用 `backend/app/**`，排除 `backend/alembic/` 與 `backend/tests/`，單調計時列為例外並寫理由，檢查方式標「待建置，目前由 code-reviewer 審查」；更新開頭的規則條數與「哪些條在 CI 跑」的敘述（B13 不在其中），並在決策紀錄留一筆「維護者 2026-11-28 於 #809 裁定新增此規則」；必要時同步 `updatedAt`（design 決定 5；clarification Q5、Q6）[@technical-writer]
- [ ] 3.2 同步 `.claude/agents/backend-developer.md`（程式標準與完成清單：時間一律取自共用時鐘入口，不直接呼叫 `datetime.now`／`time.time`）、`.claude/agents/dba.md`（model 的 `default=`／`onupdate=` 指向共用入口）、`.claude/agents/code-reviewer.md`（清單加 B13 一項）（clarification §交給後續產出）[@technical-writer]

## 4. 常駐文件校正（在群組 2 之後）

- [ ] 4.1 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`：§後端基礎建設 `core/` 新增 `clock.py` 一列、account 分層表與 Class Diagram（`GoogleLoginService` 的 `clock` 參數、`AccountPrincipalLoader` 預設時鐘、Router 不再有 `_now`）、§新增業務模組檢查清單新增一項；正文只寫現況，不出現 issue 編號與決議代號，依據寫在結尾「決策紀錄」留一筆（design 決定 6）[@backend-developer]

## 5. 整合驗證（最後）

- [ ] 5.1 在 `backend/` 執行並確認全過：`uv run pytest`（SQLite 與 PostgreSQL 兩層）、`uv run lint-imports`、ruff（check 與 format check）、`uv run alembic check` 無差異；重新匯出 `openapi.json` 並確認與匯出前逐字相同（`git diff --exit-code`），與 `api-contract.md`「本次無 API 變更」一致（specs/backend-code-boundaries「既有 API 輸出不變」；system-design T3）[@backend-developer]
- [ ] 5.2 在 repo 根目錄執行 `pnpm check:specs`，並依 CI 執行三個 semgrep 步驟；確認注意事項的三條沒被違反（無 `nosemgrep`、無 `password:`／`token:`／`secret:` 字串字面值形狀）；不跑本機 NoteCraft build [@backend-developer]
