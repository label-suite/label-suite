# API Contract

本次無 API 變更。

前端路由套件由 `react-router-dom` 6 換成 `react-router` 7（data mode，見 `system-design.md`），不新增、修改或移除任何後端端點、Pydantic schema、錯誤碼或端點授權；`backend/openapi.json` 不變，`/api/v1` 前綴與成功回應的 envelope 照現行定案，回應語言與 `Content-Language` 照 api-agent-rules A8，不受影響。

## 端點總覽

無新增或修改的端點。

## 常駐文件異動

本次無常駐文件異動（`docs/diagrams/architecture/error-codes.mdx`、`endpoint-authorization.mdx` 不改）。

## 前端 HTTP 邊界不受影響

以原始碼查證，路由套件與前端唯一的 HTTP 邊界（api-agent-rules 的單一前端 client）沒有相依，換套件不會改變送出的請求：

| 項目                                                                                                             | 查證結果                                                                                                                                                                                                                    |
| :--------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 單一 HTTP client `frontend/src/api/mutator.ts`、`session-refresh.ts`、`envelope.ts`、`api-error.ts`、`config.ts` | 沒有任何檔案匯入 `react-router-dom` 或 `react-router`；只依賴 `@/lib/abort`、`@/lib/i18n` 與 `api/` 內部模組                                                                                                                |
| 生成的 hooks 與型別 `frontend/src/api/generated/`                                                                | 由 Orval 從 `backend/openapi.json` 產生（`client: "react-query"`，mutator 指向 `src/api/mutator.ts`），不匯入路由套件；`openapi.json` 不變，重新產生應無漂移                                                                |
| `frontend/src/lib/`                                                                                              | 不匯入路由套件；離站導向 `goToExternalUrl` 用 `window.location.assign`，與路由版本無關                                                                                                                                      |
| 會送請求的時機                                                                                                   | 由守門與頁面掛載決定（例如管理頁守門擋下時頁面不掛載、不送請求）；`system-design.md` 已要求守門判定與掛載順序不變，以既有測試與 e2e 證明「請求數與請求內容不變」（例如登入頁導向時只送 1 次 `GET /api/v1/current-session`） |

驗證方式（交 tasks）：`pnpm --filter frontend api:generate` 後 `git diff --exit-code frontend/src/api/generated` 無差異；`frontend/src/api/` 下既有測試（`generated-contract.test.ts`、`generated-types.test.ts`、`mutator.test.ts`、`session-refresh.test.ts`）不改斷言全數通過。

## 測試集答案隔離

無風險：沒有新的端點、欄位或回應，標記員能到達的回應內容不變。
