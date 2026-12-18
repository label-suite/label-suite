# System Analysis：breadcrumb-task-name

## 需求依據

| 來源                                                      | 章節／編號                                                                                                                   | 摘要（一句）                                                                                                                                             |
| :-------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/specs/03-task-management/03-task-detail.mdx`        | §規格 › 進入任務詳情 › 共用任務標頭 第 3、5、9 條與第 3 條補充說明                                                           | 麵包屑後半改為任務名稱（與主標題同名、切換語言不變）；過長單行截斷但取得到完整名稱，375 寬不橫向溢出；載入中、找不到、無權限面板時麵包屑只有「任務管理」 |
| 同上                                                      | §已確認決議 Q81（取代 Q2、Q56，2026-12-17）                                                                                  | 麵包屑不再顯示任務編號；完整編號仍在網址；找不到任務與無權限面板的說明文字仍寫任務編號、不新增短編號、工作頁籤標題不變                                   |
| 同上                                                      | §驗收標準 03-03-S12（改寫）、S334（改名改寫）、S349、S350（新增）                                                            | 見下方「驗收列與測試對照」                                                                                                                               |
| 同上                                                      | §變更紀錄 #1116                                                                                                              | 本次規格異動的原本／修改後對照                                                                                                                           |
| `design/prototype/pages/task-management/task-detail.html` | 頁首樣式（`.breadcrumb-current` 單行截斷）與 `bcCurrent`                                                                     | 原型已同步；註解仍寫 Q56 編號，屬原型註解殘留（見待決問題 4）                                                                                            |
| `docs/specs/00-prd.mdx`                                   | 角色與權限上限                                                                                                               | 本次不改角色、不改權限；麵包屑只依「畫面能否顯示任務」決定第二節                                                                                         |
| `openspec/specs/task-detail/spec.md`                      | Requirement「共用任務標頭」、「找不到任務時標頭不顯示任務名稱」、「已經開著的任務詳情失權時…」、「任務詳情的載入中顯示骨架」 | 現行契約仍寫「任務管理 / 任務編號」，需 MODIFIED（見下）                                                                                                 |
| `openspec/specs/component-gallery/spec.md`                | Scenario「Breadcrumb 區塊」                                                                                                  | 共用原語 `breadcrumb` 的展示樣本；不在本次範圍（見範圍）                                                                                                 |
| Issue #1116                                               | 派工檢查點                                                                                                                   | 維護者 2026-12-18 確認先做本單；#1111、#1112 之後會再改同一個原型檔                                                                                      |

## 範圍

- 這次包含：
  - 任務詳情共用標頭的麵包屑第二節由任務編號改為任務名稱：`frontend/src/features/task-management/task-detail/task-detail-header.tsx`（`TaskDetailHeaderState` 的 `ready` 狀態目前帶 `id` 與 `name`，麵包屑用 `id`、h1 用 `name`），由 `task-detail-view.tsx` 組裝（目前傳入 `task.id`、`task.name`、`task.status`）。
  - 長名稱單行截斷、完整名稱可取得（現行 `BreadcrumbPage` 已是單行截斷並帶完整文字與 `title`，待確認可直接沿用）、375 寬無橫向溢出。
  - 載入中、找不到、無權限面板三種情況麵包屑只有「任務管理」（現行元件已如此，本次補測試與契約文字）。
  - 切換語言時任務名稱不變（名稱來自任務資料而非翻譯字串）。
  - 既有單元測試與 e2e 中斷言「麵包屑是編號」的改寫（清單見下）。
  - `openspec/specs/task-detail/spec.md` 的 MODIFIED delta。
- 這次不包含：
  - 修改 `docs/specs/`、`design/`、任何程式碼（本角色只寫分析）。
  - 後端與 API：任務詳情讀取已回傳 `name`，沒有新欄位（細節由 sd 確認）。
  - 找不到任務與無權限面板說明文字中的任務編號、工作頁籤標題、網址（Q81 明訂不變）。
  - 共用原語 `breadcrumb` 的 API 變更與元件展示頁樣本（`BreadcrumbPage` 的 `children: string`、`title` 行為已適用名稱；除非 sd 發現需調整）。
  - 標註工作區的麵包屑（#777，另案）。

## 業務流程

規格書本頁的業務流程章節未針對標頭另立流程；本次只涉及一份規格（03-03）且是顯示內容的置換，沒有新增流程節點。

| 規格       | 業務流程                                      | 本次涉及                                                                                                             |
| :--------- | :-------------------------------------------- | :------------------------------------------------------------------------------------------------------------------- |
| 規格 03-03 | §業務流程（進入任務詳情、讀取失敗類別的分支） | 不改流程；只改「任務可顯示」這條分支上麵包屑第二節的內容。載入中／找不到／無權限三條分支的麵包屑維持只有「任務管理」 |

不另畫圖：依規格 03-03 §業務流程。

## 跨模組依賴

- 資料來源：任務詳情讀取（`openspec/specs/task-detail/spec.md` 第一條 Requirement）已回傳 `name`；h1 與麵包屑改用同一個 `name`，不需新增後端欄位。
- 共用 UI：`frontend/src/components/ui/breadcrumb.tsx`（`BreadcrumbPage` 單行截斷、`title` 帶完整文字）被任務詳情標頭與元件展示頁使用；其測試 `breadcrumb.test.tsx` 以 36 字元編號做樣本（`LONG_ID`），屬原語自身的測試，不因本次改變，但命名可能與名稱語意不符（見待決問題 3）。
- 元件展示頁樣本 `breadcrumbSampleIdentifier`（`frontend/src/pages/dev-gallery/`）以編號為樣本，是展示用假資料，不在本次範圍。
- 後續：#1111、#1112 之後會再改同一個原型檔，本次不動原型。
- 與進行中 change 的重疊：`openspec/changes/` 目前除本 change 與 `archive` 外沒有其他進行中 change；無衝突。
- 國際化：`taskDetail.json`（zh-TW、en）的 `header.breadcrumbLabel`、`header.breadcrumbRoot` 維持；名稱不經翻譯，不新增 key。

### 受影響的既有測試（斷言「麵包屑是編號」）

| 檔案                                                                            | 位置                                                                  | 現況斷言                                                                                            | 處置                                                                                                                   |
| :------------------------------------------------------------------------------ | :-------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/features/task-management/task-detail/task-detail-header.test.tsx` | 「puts the breadcrumb 任務管理 / id under the title…」                | `within(nav).getByText(TASK_ID)`、`title` 為 `TASK_ID`                                              | 改為名稱；注意 h1 同為 `TASK_NAME`，查詢須限定在 `nav` 內（已是）                                                      |
| 同上                                                                            | 「shows two skeleton bars…」「任務不存在時標頭不顯示名稱」            | 只有「任務管理」、無分隔符                                                                          | 不變（對應 S349 的載入中、找不到）                                                                                     |
| `e2e/task-management/task-detail.spec.ts`                                       | `[03-03-S12]` 約第 282 行                                             | `toHaveText(\`任務管理/${task.id}\`)`                                                               | 改為 `task.name`                                                                                                       |
| 同上                                                                            | `[03-03-S334]` 約第 334–345 行                                        | 斷言 `aria-current` 節點文字與 `title` 為 `task.id`，且 `task.id` 長 36                             | 改為長名稱：需要一個名稱很長的任務種子（現有種子名稱 `task.name` 是否夠長須確認，見待決問題 2）；仍驗 375 寬無橫向溢出 |
| 同上                                                                            | 約第 626 行（載入中）                                                 | `breadcrumb` 文字只有「任務管理」                                                                   | 不變（S349 載入中）                                                                                                    |
| `e2e/task-management/task-detail-access.spec.ts`                                | `[03-03-S14]` 約第 230–237 行；`expectFallbackHeader` 約第 145–151 行 | 找不到：`breadcrumb(page).getByText(MISSING_ID)` 為 0；fallback 標頭麵包屑 `toHaveText("任務管理")` | 不變；S349 的找不到、無權限面板由此涵蓋，需確認無權限面板路徑有呼叫 `expectFallbackHeader`                             |
| `e2e/shared/task-detail-page.ts`                                                | `breadcrumb()` 輔助                                                   | 只是定位器                                                                                          | 不變                                                                                                                   |
| `e2e/task-management/task-settings-edit.spec.ts`                                | 約第 200–203 行                                                       | 只點麵包屑的「任務管理」連結                                                                        | 不變                                                                                                                   |
| `frontend/src/app/task-detail-page.settings.test.tsx`                           | 約第 108 行                                                           | 只點麵包屑離開                                                                                      | 不變                                                                                                                   |

其餘 `breadcrumb` 命中（`task-detail-view.tsx`、`settings-leave-dialog.tsx`、`use-task-detail-unsaved.ts`、`task-detail-render.test-helper.tsx` 的註解、`dev-gallery/*`、`sidebar-task-roles.spec.ts`）不斷言麵包屑的第二節內容。

### 驗收列與測試對照

| 驗收列     | 內容                                                        | 既有測試（需改或補）                                                                                                                                                                                                                                                                                | 建議層級                       |
| :--------- | :---------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------- |
| 03-03-S12  | 麵包屑「任務管理 / 任務名稱」、主標題同名、右側階段一般文字 | 單元：`task-detail-header.test.tsx` 麵包屑那一條（改）；e2e：`task-detail.spec.ts` 的 `[03-03-S12]`（改）                                                                                                                                                                                           | 單元 + e2e                     |
| 03-03-S334 | 375 寬長名稱單行截斷、取得到完整名稱、無橫向溢出            | e2e：`task-detail.spec.ts` 的 `[03-03-S334]`（改）；單元：補截斷與完整文字／`title`（jsdom 不量版面，截斷與 `scrollWidth` 只能在 e2e 驗）                                                                                                                                                           | e2e 為主，單元補文字與 `title` |
| 03-03-S349 | 載入中、找不到、無權限面板三種情況麵包屑只有「任務管理」    | 單元：header 測試的 loading、fallback 兩條已涵蓋，補明確引用 S349；e2e：載入中（`task-detail.spec.ts` 約第 626 行）、找不到（`[03-03-S14]`）、無權限面板（`task-detail-access.spec.ts` 的 fallback 檢查）。三種情況現有測試多半已存在，缺的是以 `[03-03-S349]` 標示與無權限面板那條的麵包屑斷言確認 | 單元 + e2e                     |
| 03-03-S350 | 切換語言時麵包屑的任務名稱不變                              | 目前無對應測試。單元：切換 i18n 語言後 header 名稱不變（名稱非翻譯字串）；e2e 是否需要切語言流程見待決問題 5                                                                                                                                                                                        | 單元為主                       |

## 需求矛盾

1. **現行 `openspec/specs/task-detail/spec.md` 與 `docs/specs/` 不一致**（預期中的落差，由本 change 的 delta 處理，不是待決）：
   - Requirement「共用任務標頭」本文與來源（寫「任務管理 / 任務編號」、「編號完整、窄螢幕截斷但取得到完整值」、來源引 Q2、Q56、S334）；Scenario「標頭顯示任務名稱與階段」（麵包屑 `<任務編號>`）與「窄螢幕仍取得到完整編號」。需 MODIFIED：整條 Requirement 改寫，來源改引 Q81、S12、S334、S349、S350；Scenario 改寫並新增「切換語言名稱不變」與「三種情況只有任務管理」兩個 Scenario。
   - Requirement「找不到任務時標頭不顯示任務名稱」的 Scenario「任務不存在時標頭不顯示名稱」寫「麵包屑只有『任務管理』、沒有任務編號」；規格第 9 條現在是「沒有第二節」。語意仍成立，但建議措辭同步（見待決問題 6）。
   - Requirement「已經開著的任務詳情失權時…」Scenario「權限被撤銷時留在本頁」與「任務詳情的載入中顯示骨架」：麵包屑只有「任務管理」，仍一致，不必改。
2. `docs/specs/03-task-management/03-task-detail.mdx` 內部：§已確認決議 Q2、Q56 已標註被 Q81 取代並保留原文，與現行條文沒有衝突；未發現其他殘留「麵包屑是編號」的章節（本角色只做關鍵字檢查）。

## 待決問題

| #   | 問題                                                                                                                                                                                                                                                                                                    | 影響                                                                                                                                | 狀態 |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 1   | 任務名稱本身可能含前後空白、很長的連續無空格字串或換行嗎？規格第 5 條只說「單行截斷、不換行」。（來源：`docs/specs/03-task-management/03-task-detail.mdx` §共用任務標頭 第 5 條；新增任務的名稱規則見 `02-task-new.mdx`）                                                                               | 決定是否需要在麵包屑對名稱做正規化（例如折疊空白），以及 S334 e2e 要用哪種長名稱種子；若不處理，只靠 CSS 單行截斷                   | 待決 |
| 2   | S334 e2e 需要一個「名稱很長」的任務種子；現有 e2e 種子的任務名稱長度未必夠長。長名稱由種子 API 直接建立，還是用既有種子工具改名？（來源：`e2e/task-management/task-detail.spec.ts` `[03-03-S334]`）                                                                                                     | 影響 tasks 中 e2e 種子工作量與是否動到 `e2e/shared/` 種子輔助                                                                       | 待決 |
| 3   | `breadcrumb.test.tsx`、`breadcrumbSampleIdentifier` 以「編號」為樣本與命名，原語本身仍適用任何長文字；是否順手改名為中性命名，或維持不動？（來源：`frontend/src/components/ui/breadcrumb.test.tsx`、`frontend/src/pages/dev-gallery/`；`design/system/components/breadcrumb.md` 的使用說明）            | 會不會動到共用原語與元件展示頁（`component-gallery` 契約的 Breadcrumb 樣本 Scenario）；AGENTS.md 派工規則中共用層異動會影響平行派工 | 待決 |
| 4   | 原型 `task-detail.html` 的註解仍寫「Q56（#763 第 22 條）：編號完整顯示」，與已更新的行為不符；原型已在本分支更新，註解殘留是否由維護者在原型同步單（#1111、#1112 同檔）一併處理？本 change 不得改 `design/prototype/`。（來源：`design/prototype/pages/task-management/task-detail.html` 約第 1936 行） | 僅註解；不影響 ui-design 的畫面行為，但 ui-design 引用原型時要註明                                                                  | 待決 |
| 5   | S350「切換語言時名稱不變」的驗證層級：單元（換 i18n 語言重繪標頭）是否足夠，還是需要 e2e 實際操作語言切換？現有 e2e 在任務詳情頁沒有切語言的流程，任務列表有（`task-list-layout.spec.ts`）。（來源：`docs/specs/03-task-management/03-task-detail.mdx` S350）                                           | 影響 tasks 的測試分組與 e2e 工作量                                                                                                  | 待決 |
| 6   | 「找不到任務時標頭不顯示任務名稱」Scenario 的措辭「沒有任務編號」是否同步改成「沒有第二節」（與規格第 9 條對齊）？不改也不矛盾。（來源：`openspec/specs/task-detail/spec.md` 同名 Requirement；規格 03-03 §共用任務標頭 第 9 條、S349）                                                                 | 決定 delta 是否多一條 MODIFIED Requirement；建議併入（單純措辭對齊）                                                                | 待決 |
| 7   | 名稱為空字串或後端未回傳名稱時（理論上不會），麵包屑第二節是否顯示空節或省略？規格沒有交代。（來源：`03-task-detail.mdx` §共用任務標頭 第 5 條、第 9 條；`openspec/specs/task-detail/spec.md` 第一條 Requirement 的回應欄位）                                                                           | 影響 header 元件對空名稱的分支與是否需要測試；預設建議：契約保證 `name` 非空，不另處理                                              | 待決 |

## 參考檔案

- `docs/specs/03-task-management/03-task-detail.mdx`（§共用任務標頭、§已確認決議 Q2／Q56／Q81、§驗收標準 S12／S334／S349／S350、§變更紀錄）
- `design/prototype/pages/task-management/task-detail.html`（頁首麵包屑樣式）
- `openspec/specs/task-detail/spec.md`、`openspec/specs/component-gallery/spec.md`
- `frontend/src/features/task-management/task-detail/task-detail-header.tsx`、`task-detail-header.test.tsx`、`task-detail-view.tsx`、`task-detail-fixtures.test-helper.ts`
- `frontend/src/components/ui/breadcrumb.tsx`、`breadcrumb.test.tsx`
- `frontend/src/lib/i18n/locales/{zh-TW,en}/taskDetail.json`
- `e2e/task-management/task-detail.spec.ts`、`task-detail-access.spec.ts`、`task-settings-edit.spec.ts`、`e2e/shared/task-detail-page.ts`
- `openspec/schemas/label-suite-sdd/templates/system-analysis.md`
