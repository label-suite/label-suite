# System Design

本次無後端變更。

## 分層與類別

不適用。本次沒有新增或修改任何 Router、Service、Repository、Model 或 Pydantic schema，不畫 Class Diagram。

證據：變更只落在前端與設計系統文件，沒有碰 `backend/` 下任何檔案。

- 前端：`task-list-toolbar.tsx`、`user-list-toolbar.tsx`、`user-form-dialog.tsx` 三顆按鈕改傳 `variant="cta"`（見 system-analysis §範圍）。
- 文件：`design/system/components/button.md` 補原型 class 與前端變體的對照表。
- 共用元件 `Button` 已有 `cta` 變體，不修改。

## 關鍵情境

不適用。按鈕外觀變更不改請求流程，沒有 Sequence Diagram 可畫；規格 03-01、06-01 的流程不變。

## 常駐文件異動

本次無常駐文件異動（`backend-modules.mdx` 不動）。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動。

## 權限檢查點

不變。沒有端點、角色或欄位遮蔽的異動；沒有涉及測試集答案。
