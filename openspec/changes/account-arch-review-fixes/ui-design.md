# UI Design

本次無 UI 變更。

理由：三條發現都是後端與測試基礎設施的結構調整（core 的 session 工廠、帳號寫入閘門的架構檢查位置、整合測試替身的型別），沒有任何頁面、路由、文案、元件或 token 受影響，使用者看得到的行為不變。

證據（以本分支相對 `main` 的差異與 `system-analysis.md` 為準）：

- 本分支相對 `main` 只新增 `openspec/changes/account-arch-review-fixes/` 下的文件，沒有 `frontend/`、`design/`、i18n 或路由的異動。
- `system-analysis.md` 第 32 行已列為範圍外：任何使用者看得到的畫面、文案、錯誤訊息或 API 都不在本次範圍內，`ui-design` 預期為「本次無 UI 變更」。
- 第 33 行已列為禁止變更：`docs/specs/`、PRD、`design/prototype/`、`design/system/tokens/`。
- 預期會碰到的檔案都在後端與 CI：`backend/app/core/worker_db.py`、`backend/app/modules/account/repository/account_lock.py`、`backend/tests/`，以及 `.github/workflows/ci.yml` 與 `scripts/` 的檢查入口。

因此不適用下列章節，依 `openspec/config.yaml` 的 `rules.ui-design` 不列出 UI 細節：

## 頁面與路由

不適用：本次無 UI 變更，沒有受影響的頁面或路由。

## 常駐文件異動

本次無常駐文件異動（`docs/diagrams/architecture/frontend-routes.mdx` 不需修改）。

## 元件樹

不適用：本次無 UI 變更。

## 資料來源

不適用：本次無 UI 變更，沒有前端資料區塊；API 端點不變（見 `api-contract.md` 的預期）。

## 畫面狀態

不適用：本次無 UI 變更。

## 版面與控制項對照

不適用：本次無 UI 變更，沒有需要在瀏覽器比對的區塊。

## 元件與 design token

不適用：本次無 UI 變更，沒有新增或修改的元件與 token。
