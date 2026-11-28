# API Contract

本次無 API 變更。

理由：本 change 只動 Node 主版本、前端映像建置階段的 pnpm 安裝方式、`ci.yml`、`package.json` 的 `engines` 與 `.nvmrc`、文件與型別套件版本。沒有新增或修改任何端點、request／response 欄位、錯誤碼或授權；前端映像的執行期階段是 `nginx:alpine`，不含 Node（ADR-005、ADR-008 D1），所以 `openapi.json` 與前端產生的 client 都不會變。

## 常駐文件異動

本次無常駐文件異動（`error-codes.mdx` 與 `endpoint-authorization.mdx` 都不動）。
