## Context

`create_app`（`backend/app/main.py`）在 `_mount_modules` 之後呼叫 `assert_unique_operation_ids(app)`，`install_openapi` 產生的 `app.openapi()` 第一次呼叫時又檢查一次（路由可能在 `create_app` 之後才掛上，既有測試 `test_openapi_generation_rechecks_routes_added_after_create_app` 鎖住）。`assert_unique_operation_ids` 走 `iter_route_contexts(app.routes)`，並以 `context.operation_id or context.unique_id` 分組。

issue #936 把 `create_app` 的時間歸因於這個檢查（5.0 / 9.5 秒）；維護者 2026-12-12 在 issue #1039 第 4 項裁定方案 C。本 change 沒有 system-design、ui-design、api-contract（技術 change，無 API 與畫面異動），決策對應 issue #936 方案 C 列與風險欄。

規劃時在 `main`（`25b43b5f`）上的量測（本機，SQLite，`create_app(make_test_settings(...))`，fastapi 0.165）：

| 項目                                                                    | 結果                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 同一 app 第二次以後呼叫 `assert_unique_operation_ids`                   | 約 0.1 毫秒                                                                                                                                                                                                          |
| 新 app 上第一次呼叫（20 次平均）                                        | 約 45 毫秒，`create_app` 平均 93 毫秒                                                                                                                                                                                |
| 第一次呼叫的成本在哪                                                    | `fastapi.routing._IncludedRouter.effective_route_contexts` → `_build_effective_context` → `_populate_api_route_state`（88 條路由、770 次 `create_model_field`）；每個 app 一份，快取在該 app 的 `_IncludedRouter` 上 |
| 把檢查換成空函式，`create_app` 加一次 `GET /api/v1/health`（15 次平均） | 有檢查 0.1046 秒，無檢查 0.1055 秒                                                                                                                                                                                   |

結論：檢查的邏輯本身幾乎免費；它昂貴是因為它第一個觸發 FastAPI 為這個 app 建有效路由情境，而同一份情境之後處理請求與產生文件都要用。省掉檢查只是把成本搬到第一次請求，對有發請求的測試沒有淨省。這個推論需要在真正的整合測試上驗證，所以放在關卡（D1）。

## Goals / Non-Goals

**Goals:**

- 驗證方案 C 在帳號整合測試上的實際省時；有淨省才實作。
- 實作時保留「重複 operationId 讓啟動失敗」，且不因路由集合不同而放行。

**Non-Goals:**

- 不改 operationId 的產生規則、`openapi.json`、API。
- 不用環境變數、`Settings`、pytest 旗標或任何 production 讀得到的開關跳過檢查。
- 不快取 FastAPI 的有效路由情境（那是 FastAPI 內部、每個 app 一份）；不更換 `include_router` 的做法。
- 方案 D、G 與其他方案不在本 change。

## Decisions

### D1 先量測、再決定是否實作（關卡）

task 1.0 量改動前基準；task 1.1 在工作樹暫時把 `create_app` 裡的 `assert_unique_operation_ids(app)` 與 `install_openapi` 內的呼叫改成空操作（實驗，不提交），以同一組指令再量一次，得到方案 C 的省時上限，然後還原。關卡判準：帳號整合測試總時間的省時至少 5%（issue #936 預估 10～15%，取下限的一半，留給量測雜訊）。

- 通過：進入 D2 到 D4 的實作。
- 未通過：不改 `app/`；把兩組數字、剖析（成本在有效路由情境）與結論回報維護者，建議關閉第 4 項的方案 C，改評估其他方案。這個結論不屬規格需求變更，無需動 `docs/specs/`。

### D2 快取鍵是「完整路由集合的內容」，每次呼叫都重算

若實作，檢查拆成兩步：先由 `app.routes` 取出每條有文件的路由的 `(方法, path_format, 實際 operationId, endpoint 的模組與限定名稱)` 排序後組成指紋（tuple），再以指紋查行程層字典。指紋由「當下」的路由內容算出，路由新增、刪除、改 `operation_id` 或 `include_in_schema` 都會改變指紋，所以快取不可能在路由集合不同時命中，不存在需要手動失效的時機。

- 只快取「通過」：指紋命中代表此內容已在本行程檢查通過，直接放行；未命中則完整檢查，通過才寫入，撞名丟 `OperationIdCollisionError` 且不寫入，之後相同內容仍會再失敗。
- 字典是模組層、只在 `app/core/openapi.py` 內讀寫，沒有公開的清除或停用函式，沒有環境變數入口；行程結束即消失。
- 正確性論證：檢查結果是指紋內容的純函式（分組比對只用指紋裡的欄位），指紋相等則結果相等；所以命中放行與完整檢查等價，不會有過期的假通過。

取捨：指紋需要走過每條路由，其成本與檢查的分組比對同級；若指紋只能由有效路由情境取得，D1 的實驗已預告省不到時間。實作者必須在 task 2.x 先證明指紋可由不觸發有效路由情境的公開屬性取得；做不到就回到 D1 的未通過處置，不採用 FastAPI 的私有屬性（升級 FastAPI 時會無聲失效）。

### D3 呼叫點不變，保留兩次檢查

`create_app` 與 `install_openapi` 內的呼叫都留著，路由集合相同時第二次直接命中。這保留「組裝後才掛上的路由在第一次產生文件前被重新檢查」。

### D4 測試與替代方案

既有三個撞名測試（`test_duplicate_operation_ids_raise_with_the_id_and_both_paths`、`test_create_app_fails_to_start_on_duplicate_operation_ids`、`test_openapi_generation_rechecks_routes_added_after_create_app`）保留，不放寬；新增對應 spec 新 Scenario 的測試：先通過再撞名、撞名連續兩次、組裝後掛無撞名路由、環境變數不影響。測試不使用 `monkeypatch` 替換 `app` 內的物件來關檢查。

替代方案：

- 移到單一測試加啟動時檢查（方案 C 後半）：production 啟動仍要檢查，且測試 app 因而不檢查，等於 harness 與 production 組裝不同，違反 testing-agent-rules T6 的精神；不採用。
- 依 app 實例快取：每個測試都是新 app，永遠不命中；不採用。
- `Settings` 或環境變數旗標：違反 non-goal 與規格的「沒有關閉途徑」；不採用。

## Risks / Trade-offs

- **風險：方案 C 沒有淨省時間。** 緩解：D1 關卡先量，不通過就不寫程式。
- **風險：快取造成假通過。** 緩解：鍵是當下完整內容（D2）、只快取通過、新增 spec Scenario 的測試。
- **風險：指紋與 FastAPI 的 operationId 決定方式漂移（例如 `generate_unique_id_function` 改變）。** 緩解：指紋用與現有檢查相同的 `operation_id or unique_id`，沿用同一個取得函式；既有測試仍跑。
- **風險：行程層字典在 pytest-xdist 下各 worker 獨立。** 無害，各自檢查一次。

## Migration Plan

無資料或 schema 異動，不需要 migration，上線行為不變。回滾：還原 `app/core/openapi.py` 與 `tests/unit/test_openapi.py` 的變更。

## Open Questions

待維護者確認（不阻擋進入 apply，採下列預設）：

1. 關卡門檻取 5%（D1）。預設：低於 5% 就不實作並回報。
2. 關卡未通過時，預設建議關閉第 4 項的方案 C、不另做替代，並在 issue #1039 記下數據；是否改做其他方案由維護者決定。
3. 若通過，指紋只用 FastAPI 公開屬性（D2）；做不到時預設走未通過處置，而不是用私有屬性。

## 引用

- issue #936 方案 C 列與項目 4 量測；issue #1039 第 4 項；已封存 `test-argon2-params` 的 design 為格式前例。
- 規則：api-agent-rules A1；testing-agent-rules T4、T6。
- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx` 的「後端基礎建設」`openapi.py` 一列、§app factory 步驟 7、§OpenAPI 匯出與 operationId 檢查。
