## 驗收：utc-clock

結論：通過

驗收對象：分支 `refactor/utc-clock`，head f7cb4243（驗收前）。純後端重構，前端與 e2e 不受影響（`git diff` 的 `backend/app` 只動 8 個檔，`frontend/`、`e2e/` 無異動），因此未重跑 e2e，也沒有前端畫面可驗。

### Scenario 結果

#### backend-code-boundaries

| Scenario                           | 證據                                                                                                                                                                                   | 結果           |
| :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------- |
| 共用時鐘入口回傳帶時區的 UTC 時間  | `backend/tests/unit/test_clock.py`（3 條）；手動 `utc_now().utcoffset()` 為 `0:00:00`，tzinfo 為 UTC                                                                                   | 通過           |
| 應用程式碼沒有另外定義的取時間函式 | `grep -rnE "def _?(utc_)?now\|def _utc_now" backend/app` 只有 `core/clock.py:21 utc_now`                                                                                               | 通過           |
| 應用程式碼不直接呼叫牆上時間來源   | `grep -rnE "datetime\.now\|datetime\.utcnow\|time\.time\(" backend/app` 只有 `core/clock.py:27`（另有 docstring 文字提及）                                                             | 通過           |
| 單調計時不受限制                   | `core/middleware.py:320,330` 仍使用 `time.perf_counter`，未改動；規則 B13 寫明例外                                                                                                     | 通過           |
| 資料表欄位的自動時間取自共用入口   | `modules/account/models.py:115` 等 `default=utc_now`；`tests/integration/test_account_schema.py`（讀回 tz 為 UTC）；`alembic check` 兩層皆「No new upgrade operations detected」       | 通過           |
| 需要判斷時間的類別可以注入時鐘     | `tests/unit/test_google_flow_clock.py`（`begin` 的 exp 取自注入時鐘、`_read_flow` 在 599／600／601 秒的行為）                                                                          | 通過           |
| 未傳入時鐘時使用共用入口           | 指令檢查 `inspect.signature(GoogleLoginService.__init__)` 的 `clock` 預設值 `is utc_now` 為 True；注意：沒有專屬單元測試斷言這點，由 code-reviewer 與程式碼（`google.py:83`）把關      | 通過（見備註） |
| 共用時鐘入口不破壞分層檢查         | `uv run lint-imports`：11 kept, 0 broken；`git diff <merge-base> -- backend/pyproject.toml` 無輸出（沒有新增 `ignore_imports`）                                                        | 通過           |
| 規則文件不宣稱已被強制             | `docs/development/rules/backend-agent-rules.mdx` 第 16 行「B13 …仍標『待建置』（B13 目前由 code-reviewer 審查）」，B13 檢查方式（第 267 至 270 行）標「待建置」；CI 敘述的清單不含 B13 | 通過           |
| 既有 API 輸出不變                  | 重新匯出後 `git diff --exit-code -- backend/openapi.json docs/diagrams/architecture/api.openapi.json` 無差異                                                                           | 通過           |

#### account-login（3 條既有加 3 條新增）

| Scenario                          | 對應的規格書驗收標準   | 證據                                                                                                                                                                                              | 結果             |
| :-------------------------------- | :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------------- |
| Google 驗證沒通過回到登入頁       | 規格 01-01 業務流程 E1 | 前端行為，本 change 未動前端；既有 E2E／元件測試不受影響                                                                                                                                          | 通過（未受影響） |
| state 不符時回 400                | 同上                   | `tests/integration/test_google_login.py::test_a_state_that_differs_from_the_flow_cookie_is_400`（SQLite 與 PostgreSQL 皆過）                                                                      | 通過             |
| 同一組回調只送出一次              | 同上                   | 前端行為，本 change 未動前端                                                                                                                                                                      | 通過（未受影響） |
| Google 登入流程在到期前完成       | 同上                   | `test_google_flow_clock.py::test_a_flow_issued_at_t_is_readable_one_second_before_it_expires`（599 秒）                                                                                           | 通過             |
| Google 登入流程剛好到期即視為過期 | 同上                   | `test_google_flow_clock.py::test_a_flow_is_invalid_at_and_after_its_expiry`（T.9 簽發、(T+600).1 檢查拋 `GoogleFlowInvalidError`）；`test_complete_rejects_an_expired_flow_before_calling_google` | 通過             |
| Google 登入流程過期               | 同上                   | 同一參數化測試的 601 秒案例；`tests/integration/test_google_flow_edges.py`                                                                                                                        | 通過             |

### Decision Table

本 change 不新增端點與授權變化，所以不列系統角色與任務成員身分矩陣；只列時間輸入的邊界。

| 流程簽發後經過          | 簽發／檢查的小數秒 | 預期                                                   | 驗證方式                     |
| :---------------------- | :----------------- | :----------------------------------------------------- | :--------------------------- |
| 599 秒                  | T.9 與 (T+599).1   | 可讀，不以過期拒絕                                     | 單元測試（自動化）           |
| 600 秒                  | T.9 與 (T+600).1   | `GoogleFlowInvalidError`                               | 單元測試（自動化）           |
| 601 秒                  | 同上               | `GoogleFlowInvalidError`，回應與簽章不符相同           | 單元測試加整合測試（自動化） |
| 過期流程交給 `complete` | 不適用             | 在流程檢查就拒絕，未呼叫 Google                        | 單元測試（自動化）           |
| state 與 cookie 不符    | 不適用             | 400 `ACCOUNT_GOOGLE_FLOW_INVALID`，清 `__Host-ls_oidc` | 整合測試（自動化）           |

### 行為不變：真實 HTTP 呼叫

以 `uvicorn --factory app.main:create_app --port 8809` 啟動（SQLite、`CORS_ALLOWED_ORIGINS=http://localhost:5173`），本機沒有設定 Google，所以 Google 流程 400 的路徑改由整合測試涵蓋（見上）。真實呼叫結果：

- `POST /api/v1/google-sessions`（未設定 Google）回 `409 ACCOUNT_GOOGLE_UNAVAILABLE`，回應清掉 `__Host-ls_oidc`，`timestamp` 為 `2026-11-29T10:49:50.943Z`
- `GET /api/v1/me`（未登入）回 `404 NOT_FOUND`，`timestamp` 為 `2026-11-29T10:49:50.956Z`
- 兩者 `timestamp` 以 `Z` 結尾，與系統 UTC 時間一致；單元測試 `test_envelope.py:53` 以 `replace(tzinfo=UTC)` 解析並與 `datetime.now(UTC)` 比對，誤差小於 5 秒

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                             | 結果           |
| :----------------- | :----------------------------------------------------------------------------------- | :------------- |
| 5 任務設定驅動     | 本 change 不涉及任務類型或標註流程，只換取得時間的方式；不適用                       | 不適用         |
| 6 測試集答案不外露 | 沒有新增或修改任何端點、payload 與欄位，openapi 無差異；標記員可達端點的回應形狀未變 | 通過（無影響） |

### DoD

| 項目                                             | 指令與結果                                                                                                        | 結果             |
| :----------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- | :--------------- |
| 後端 pytest，SQLite                              | `cd backend && uv run pytest -q`：1882 passed, 5 skipped                                                          | 通過             |
| 後端 pytest，PostgreSQL                          | 臨時容器 `postgres:16`，`TEST_DATABASE_URL=postgresql+asyncpg://…`：1887 passed, 0 skipped；容器已 `docker rm -f` | 通過             |
| Alembic upgrade、downgrade base、upgrade，SQLite | 三步皆成功，`alembic check`：No new upgrade operations detected，head 為 93afc46933b9                             | 通過             |
| Alembic 同上，PostgreSQL                         | 同上，head 93afc46933b9                                                                                           | 通過             |
| `uv run lint-imports`                            | 11 kept, 0 broken                                                                                                 | 通過             |
| ruff                                             | `ruff check .`：All checks passed；`ruff format --check .`：206 files already formatted                           | 通過             |
| openapi.json 匯出                                | `python -m app.scripts.export_openapi` 後 `git diff --exit-code` 無差異                                           | 通過             |
| `pnpm check:specs`                               | `check-specs: docs OK`                                                                                            | 通過             |
| semgrep 步驟 1（`--test .semgrep/`）             | 以 CI 同版本映像 `semgrep/semgrep:1.186.0` 執行：7/7 passed                                                       | 通過             |
| semgrep 步驟 2（project rules）                  | `Ran 2 rules on 388 files: 0 findings`                                                                            | 通過             |
| semgrep 步驟 3（test-boundaries）                | `Ran 5 rules on 57 files: 0 findings`                                                                             | 通過             |
| 前端元件與 e2e                                   | 不受影響（`frontend/`、`e2e/` 無異動），未執行                                                                    | 略過（說明如上） |
| 動到 `scripts/`                                  | 本 change 未改 `scripts/`（合併基準以來的差異來自 main 較新，非本分支）                                           | 不適用           |
| 文件同步                                         | B13 已寫入 `backend-agent-rules.mdx`，決策紀錄 2026-11-28 一筆；`core/clock.py` docstring 與行為一致              | 通過             |
| 注意事項三條                                     | 無新增 `nosemgrep`（僅既有測試檔的 regex 文字）、semgrep 無 findings                                              | 通過             |

### 人工驗收步驟（留作紀錄）

純後端重構，沒有畫面。

1. **啟動**：`cd backend && uv run alembic upgrade head`（不設 `DATABASE_URL` 即走 SQLite），然後 `CORS_ALLOWED_ORIGINS=http://localhost:5173 uv run uvicorn --factory app.main:create_app --port 8809`。後端網址 `http://localhost:8809`，前端不需啟動。
2. **身分**：不需要登入；檢查的是未登入也能打的端點。
3. **要看的端點**：`curl -i http://localhost:8809/api/v1/me`。
4. **預期**：回 404 的標準 envelope，`timestamp` 形如 `2026-11-29T10:49:50.956Z`，以 `Z` 結尾且與當下 UTC 時間相符，不是本地時區。
5. **失敗路徑**：`curl -i -X POST localhost:8809/api/v1/google-sessions -H 'content-type: application/json' -d '{"code":"x","state":"y"}'`，沒設定 Google 時預期 `409 ACCOUNT_GOOGLE_UNAVAILABLE` 並清掉 `__Host-ls_oidc`。到期邊界（599、600、601 秒）靠 `uv run pytest tests/unit/test_google_flow_clock.py` 驗。
6. **靜態檢查**：`grep -rnE "datetime\.now|datetime\.utcnow|time\.time\(" backend/app` 應只命中 `core/clock.py`。
7. **收尾**：`pkill -f "uvicorn --factory"`；刪除用到的 SQLite 檔；PostgreSQL 驗證用的容器以 `docker rm -f` 移除。

### 缺陷

無。

備註（非缺陷）：「未傳入時鐘時使用共用入口」沒有專屬單元測試，只由指令檢查預設值與程式碼對照；若維護者希望機械化，可另開 issue 補一條，不影響本次結論。
