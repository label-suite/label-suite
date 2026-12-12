# Design

## Context

三顆按鈕目前傳預設的 `default` 變體，渲染成 `--color-primary-strong` 的靛藍；原型的 `.btn-primary` 用 `--color-cta`。共用元件 `frontend/src/components/ui/button.tsx` 已有 `cta` 變體，並把 `data-variant` 輸出到 DOM，不需要修改（ui-design §元件樹；system-design 本次無後端變更；api-contract 本次無 API 變更）。

## Goals / Non-Goals

**Goals:**

- 三顆按鈕使用 `cta`，淺色與深色主題都與原型一致（ui-design §色彩預期）。
- 在 `design/system/components/button.md` 留下原型 class 與前端變體的對照，避免後續畫面再選錯。
- 讓測試擋得住按鈕被改回 `default`。

**Non-Goals:**

- 不改 `Button` 元件、變體命名、`design/prototype/`、`design/system/tokens/`、`docs/specs/`（clarification Q1–Q3）。
- 不動 `components/blocked-screen.tsx`、列上「編輯」、已封存的 #730 文件。
- 不新增 `warning-soft` 變體（clarification Q5）。

## Decisions

1. **只改傳入的變體，不改 `Button`。** 三個 feature 元件各加 `variant="cta"`（ui-design §元件樹）。替代方案是把 `default` 的色改成 cta，會連帶改變列上「編輯」與所有使用 `default` 的地方，並與 `design-token-mapping` 已核可的 `--primary` 對照衝突，不採用。
2. **不改變體命名，用對照表消除混淆**（clarification Q1–Q3、Q7，system-analysis 待決 2）。對照表放在 `button.md`，內容與「一致程度」欄依 ui-design §`button.md` 對照表，其中：
   - 前端 `default` 用 `--color-primary-strong`，對應原型 `.mini-btn-primary`（`--color-primary`），兩者同為靛藍系但色值不同，該列標「近似」並寫出兩個 token；也不是 `.btn-primary`。
   - 每一列都有「一致程度」（一致，或近似並寫出差異）。實作者在 `/dev/gallery` 以計算後樣式逐列比對（Q7），與 ui-design 的 token 層級判定不同的改標「近似」並附差異，不改 `Button`。
   - `.mini-btn-warning` 該列寫「尚無對應變體，前端尚未使用」（Q5）。
   - 備註原型 `.btn-primary` 一律對應 `cta`，日後 task-detail 實作照用（Q6）。
   - hover 與原型不同（E-1，待維護者確認）只在對照表如實標註，不改共用元件，也不視為已核可例外。
3. **測試用 `data-variant` 斷言。** `Button` 已輸出 `data-variant`，單元測試讀它即可，不比對 class 字串或色碼，之後調整 token 對照不會讓測試誤報。測試放在各 feature 既有測試檔旁：任務列表的 `task-list-toolbar.test.tsx`；使用者管理沿用 `user-writes.test.tsx` 的開啟表單流程，新增或補在同目錄的測試（F1：測試與原始碼同目錄）。
4. **顏色量測不進自動測試**（clarification Q1–Q3）。淺色與深色的實際色值由實作者在瀏覽器量測、記在 PR；驗收以 ui-design §色彩預期的表為準。自動測試只守「用哪個變體」，色值由 token 與 `Button` 負責。
5. **spec delta 各一條 Requirement**（clarification Q4）。`task-list`、`user-management` 各 ADDED 一條，來源追溯到 issue #1040 草圖元素清單、`button.md` 與原型行號，因為規格頁 03-01、06-01 沒有規定顏色。

## Risks / Trade-offs

- **對照表本身可能寫錯。** 這次的問題就來自對照缺失，錯一列會重蹈覆轍。緩解：每列附 `button.css`、`button.tsx` 或 `theme.css` 行號依據與一致程度；全部列以 gallery 計算後樣式實測（Q7）。`button.md` 不在 `check:specs` 的檢查範圍，由實作者人工逐列核對。
- **深色主題未經自動測試。** 測試只守變體。緩解：PR 記錄深色量測值，驗收依 token 表；`--color-on-cta` 對比度已由 token 註解載明（5.48:1、8.32:1）。
- **「儲存」送出中的外觀。** spec 與自動測試只守 `aria-busy`、`aria-disabled` 與不重複送出；實際填色由實作者在瀏覽器以節流量測一次，記在 PR。若與 ui-design 預期不同，在 PR 寫明，不在本次改 `Button`（範圍外）。
- **遷移與回滾。** 沒有 migration、資料或 API 異動；回滾就是把三個 prop 還原並還原 `button.md` 的新增節，不需要資料處理。
