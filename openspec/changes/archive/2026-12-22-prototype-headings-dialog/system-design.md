# System Design

本次無後端變更：不新增或修改 Router、Service、Repository、Model 與 Pydantic schema，沒有端點、權限、欄位遮蔽或錯誤碼的異動。這是前端樣式修正（卡片與區塊標題改襯線體、共用對話框五處照原型）；元件層級的做法見 `ui-design.md`，本文件不重述。

新增的遮罩色票（黑 50%，淺色與深色同值）是 `design/system/tokens/tokens.css` 的設計 token，不屬於後端；來源為 #1185 工作項目第一項，維護者已同意。

## 分層與類別

本次無後端分層異動，不畫 Class Diagram。

## 關鍵情境

本次無後端情境，不畫 Sequence Diagram。沒有資料流與狀態轉換的異動；對話框的焦點、Esc、點遮罩規則不變。

## 常駐文件異動

本次無常駐文件異動

## 資料模型異動

本次無資料模型異動

## 給使用者的介面說明

本次無共用元件異動（`backend/app/core/` 沒有變動）

## 權限檢查點

本次無權限異動。樣式修正不改變任何回應內容，標記員能接觸到的範圍不變，不涉及測試集答案或測試集辨識資訊。

## 驗證方式

「無後端變更」以下列檢查證明，任一項出現 diff 即與本文件矛盾，須回報：

- `git diff origin/main...HEAD -- backend/ docs/diagrams/` 無輸出。
- 重新匯出的 `openapi.json` 與 `main` 相同。
- 前端產生的 API client 無 diff。
