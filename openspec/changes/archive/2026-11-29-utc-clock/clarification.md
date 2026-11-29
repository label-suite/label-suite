# Clarification

## 檢查範圍

關卡模式：檢查 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md` 五份；specs、design、tasks 尚未產生，相關檢查項標「後續產物」。本 change 為技術重構，沒有 `docs/specs/` 規格頁可追溯（spec-migration D4），追溯改列 issue #809、規則文件條號與 `backend-modules.mdx`。

## 檢查結論

| 面向             | 結論                                                                                                                         | 問題數 |
| :--------------- | :--------------------------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 已決議（Q1–Q6）：`sa` 與 `sd` 留下的 6 題技術待決都已定案；issue 待辦 9 項與 SA 新找到的第 8 處呼叫點都在 proposal 範圍內    | 6      |
| API Contract     | 通過：本次無 API 變更，`openapi.json` 須逐字不變                                                                             | 0      |
| 邏輯一致性       | 通過：五份產出對入口形式、注入方式、整數秒比較一致；issue 對 `session.py:366` 的指涉有誤，已由 SA 更正為 :380-390 的預設時鐘 | 0      |
| 可行性           | 通過：入口只 import 標準庫，符合 import-linter 既有契約；SQLAlchemy `default=` 需零參數 callable，SD D1 已考慮               | 0      |
| 邊界情況         | 通過：Google 流程剛好到期那一秒算過期（`exp <= now`，整數秒），行為不變；三個邊界由後續產物寫成 Scenario                     | 0      |
| 跨功能影響       | 通過：只動 `backend/app/core` 與 account、admin 模組的時間取得；schema、migration、前端都不動                                | 0      |
| 可測試性         | 已決議（Q3）：補 Google 流程到期的單元測試；SQLite 與 PostgreSQL 兩層 pytest 都跑（後續產物）                                | 1      |
| 規格範圍         | 通過：沒有改 `docs/specs/`、`00-prd.mdx`、`design/prototype/`；不新增 proposal 以外的功能                                    | 0      |
| 任務設定驅動     | 通過：與任務類型無關，沒有寫死任何任務類型                                                                                   | 0      |
| 測試集答案不外露 | 通過：只改時間取得方式，不碰任何回應內容或標準答案                                                                           | 0      |

## 決議（Q）

六題都是技術預設，不涉 `docs/specs/` 需求、PRD 或角色權限上限。依維護者 2026-11-25 授權（2026-11-27 再確認）：實作中的取捨直接採用主 session 建議並留痕，維護者可事後推翻。

### Q1. 新規則是否涵蓋單調計時

- **來源**：`system-analysis.md` 待決問題 1；`system-design.md` 待決表
- **問題**：`core/middleware.py` 以 `time.perf_counter()` 量請求耗時，是否也要經過共用時鐘入口
- **決議**：規則只涵蓋牆上時間（`datetime.now`、`datetime.utcnow`、`time.time`）；`time.perf_counter()`、`time.monotonic()` 這類單調計時列為例外並寫明理由；本次不動 `middleware.py`
- **理由**：單調計時量的是經過時間，不是「現在幾點」，換成牆上時鐘反而會受系統校時影響
- **已回修**：無（proposal 已依此撰寫）
- **日期**：2026-11-29（採用主 session 建議）

### Q2. 入口形式、注入方式與精度

- **來源**：`system-analysis.md` 待決問題 2.1–2.3；`system-design.md` D1–D3
- **問題**：入口用函式還是物件；`GoogleLoginService` 怎麼拿到時鐘；流程到期比較的精度
- **決議**：照 SD D1–D3：`app/core/clock.py` 提供零參數 `utc_now() -> datetime` 與型別別名 `Clock = Callable[[], datetime]`；測試靠建構子參數注入，不替換全域、不 monkeypatch；`GoogleLoginService` 加 keyword-only `clock: Clock = utc_now`，`begin` 與 `_read_flow` 用它，`complete(..., now)` 簽章與 `get_google_login_service` 不變；`AccountPrincipalLoader` 預設時鐘改為 `utc_now`；router 的 `_now` 刪除，9 處改呼叫 `utc_now()`；保留整數秒比較，剛好到期那一秒算過期
- **理由**：函式最小，SQLAlchemy `default=` 能直接用；建構子注入與 `session.py` 既有做法一致；整數秒與現行 `int(time.time())` 截斷方式相同，邊界不變
- **已回修**：無
- **日期**：2026-11-29（採用主 session 建議）

### Q3. 既有測試是否一併改用時鐘

- **來源**：`system-analysis.md` 待決問題 3
- **問題**：`backend/tests/` 內大量 `datetime.now(UTC)` 與 `test_envelope.py:54` 的 5 秒容差斷言是否要改
- **決議**：本次只補 Google 流程到期測試（到期前、剛好到期、已過期），既有測試不改；新規則只約束 `backend/app/**`
- **理由**：測試造資料用現在時間不影響可測性；改 envelope 測試需要先設計注入點，屬範圍擴大
- **已回修**：無
- **日期**：2026-11-29（採用主 session 建議）

### Q4. spec delta 落在哪個 capability

- **來源**：`system-analysis.md` 待決問題 4；`proposal.md` §Capabilities
- **問題**：要不要寫 spec delta，寫在哪裡
- **決議**：不新增 capability；`backend-code-boundaries` 加一條 Requirement「後端取得現在時間一律經過共用時鐘入口」；`account-login` 在「Google 驗證沒通過時安靜回到登入頁」下補三個以時間控制的 Scenario（到期前完成、剛好到期、已過期），只把既有行為寫成可測，不改要求
- **理由**：前者是新的程式邊界約束；後者既有 Requirement 已涵蓋流程過期，只缺可驗證的 Scenario
- **已回修**：無
- **日期**：2026-11-29（採用主 session 建議）

### Q5. 追溯、規則編號與適用範圍

- **來源**：`system-analysis.md` 待決問題 5
- **問題**：新規則的編號、追溯寫法與排除範圍
- **決議**：新規則編為 **B13 可測的時鐘**，接在 B12 之後；適用 `backend/app/**`，排除 `backend/alembic/` 與 `backend/tests/`；delta 的來源列 issue #809、agent-rules R4、R1、backend-agent-rules B13；ADR-004 D4、ADR-035 不列（行為不變）；B13 的決策紀錄註明「維護者 2026-11-28 於 #809 裁定新增此規則」
- **理由**：規則本身由維護者 2026-11-28 決定新增；編號與排除範圍屬寫法，沿用既有編號順序與 B5 對 migration 目錄的排除慣例
- **已回修**：無
- **日期**：2026-11-29（採用主 session 建議）

### Q6. 新規則的檢查方式

- **來源**：`system-analysis.md` 待決問題 6
- **問題**：本次要不要加機械檢查
- **決議**：不加；B13 的「檢查方式」寫「**待建置**，目前由 code-reviewer 審查」，並同步更新 backend-agent-rules 開頭「哪些條在 CI 跑」的那段敘述（B13 不在其中），不宣稱已被強制
- **理由**：import-linter 擋不了函式呼叫；ruff 的 `DTZ` 規則抓不到帶 `UTC` 參數的呼叫，加設定屬範圍擴大
- **已回修**：無
- **日期**：2026-11-29（採用主 session 建議）

## 已修正（P）

| 編號 | 位置                              | 問題                                                                                                               | 修正                                                  |
| :--- | :-------------------------------- | :----------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------- |
| P1   | issue #809 對 `session.py` 的描述 | 寫成 `session.py:366` 的時鐘可注入，實為 :380-390 `AccountPrincipalLoader` 的預設 lambda，且它本身也是各自寫的時鐘 | SA 已列為第 8 處取代對象，proposal 已納入；issue 不改 |

## 移出本次的驗收標準

無。

## 交給後續產出

- specs：`backend-code-boundaries` 加一條 Requirement（Q4），來源寫 issue #809、R4、R1、B13（Q5）；`account-login` 補三個流程到期 Scenario（Q4），名稱沿用 `system-design.md` 的提案
- design：照 SD D1–D4 與 Q1–Q6；說明流程到期與資料庫時間仍是兩次時鐘讀取（與現況相同）
- tasks：`[@backend-developer]` 實作入口與取代 8 處、補 Google 到期測試；`[@dba]` 確認 model `default=`／`onupdate=` 改指共用入口且 `alembic check` 無差異；`[@technical-writer]` 寫 B13、更新開頭的 CI 敘述與決策紀錄，並同步 `.claude/agents/backend-developer.md`、`dba.md`、`code-reviewer.md`
- 驗證：`uv run pytest`（SQLite 與 PostgreSQL）、`uv run lint-imports`、ruff、`alembic check` 無差異、`openapi.json` 重新匯出後逐字不變、`pnpm check:specs`、CI 三步 semgrep；不跑本機 NoteCraft build
- `backend-modules.mdx` 已由 `sd` 在規劃階段更新，tasks 只需在實作後校正
- 不寫 `password:`／`token:`／`secret:` 加字串字面值的形狀，不用 `nosemgrep`，整合測試不 monkeypatch 本專案物件（#723、#724 的教訓）
