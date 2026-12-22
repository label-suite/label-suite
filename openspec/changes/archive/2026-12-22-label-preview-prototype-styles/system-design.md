# System Design

本次無後端變更：不新增或修改 Router、Service、Repository、Model 與 Pydantic schema，沒有端點、權限、欄位遮蔽或錯誤碼的異動。這是前端 `task-management` feature 的樣式修正；元件層級的做法見 `ui-design.md`，本文件不重述。

## 分層與類別

本次無後端分層異動，不畫 Class Diagram。

## 關鍵情境

本次無後端情境，不畫 Sequence Diagram。兩頁預覽的資料流不變（同一份任務設定進、同一份預覽出），也沒有狀態轉換。

## 常駐文件異動

本次無常駐文件異動

## 資料模型異動

本次無資料模型異動

## 給使用者的介面說明

本次無共用元件異動（`backend/app/core/` 沒有變動）

## 權限檢查點

本次無權限異動。預覽只顯示任務設定，不含測試集答案或測試集辨識資訊；樣式修正不改變任何回應內容，標記員能接觸到的範圍不變。

## 驗證方式

「無後端變更」以下列檢查證明，任一項出現 diff 即與本文件矛盾，須回報：

- `git diff main -- backend/` 無輸出。
- 重新匯出的 `openapi.json` 與 `main` 相同。
- 前端產生的 API client 無 diff。
- `docs/diagrams/architecture/`（`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`data-table-dictionary.mdx`、`database-schema.er.json`）無 diff。
