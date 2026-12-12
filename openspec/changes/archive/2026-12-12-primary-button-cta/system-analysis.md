# System Analysis

## 需求依據

| 來源                                 | 章節／編號                                                                   | 摘要（一句）                                                                        |
| :----------------------------------- | :--------------------------------------------------------------------------- | :---------------------------------------------------------------------------------- |
| Issue #1040                          | 問題描述、草圖元素清單（維護者 2026-12-11 核可「做」）                       | 三顆主要按鈕在原型是綠色（`--color-cta`），前端是靛藍色（`--color-primary-strong`） |
| 規格 03-01 任務列表                  | §驗收標準 03-01-S33、S54、S74；§業務流程 從列表進入任務詳情 A1               | 只規定「新增任務」的有無、數量與導向，沒有規定顏色                                  |
| 規格 06-01 使用者管理                | §驗收標準 06-01-S18、S21 至 S24、S27、S30、S48；§規格 新增使用者、編輯使用者 | 只規定「新增使用者」與表單「儲存」的行為，沒有規定顏色                              |
| `design/prototype/`                  | `task-list.html:229`、`user-management.html:312`、`:514`、`:565`             | 三處用 `.btn-primary`，外觀來自 `pages/shared/button.css` 的 `--color-cta`          |
| `design/system/components/button.md` | §變體                                                                        | `.btn-primary`（別名 `.btn-cta`）為主要行動；沒有寫與前端變體的對照                 |
| 前端 `Button`                        | `frontend/src/components/ui/button.tsx`                                      | `default` 用 primary 色；`cta` 用 cta 色；兩者名稱相近但意思不同                    |

## 範圍

- 角色：系統管理員（使用者管理）、有建立任務權限的使用者（任務列表）。只有外觀變動，權限與可做的事不變，不需要角色 × 動作矩陣。
- 這次包含：
  - 三顆按鈕：任務列表「新增任務」（`task-list-toolbar.tsx:90`）、使用者管理「新增使用者」（`user-list-toolbar.tsx:94`）、新增與編輯使用者表單「儲存」（`user-form-dialog.tsx:100`）改用 `cta` 變體，淺色與深色主題都與原型一致。
  - 補測試確認三顆按鈕使用 `cta`。
  - `button.md` 補原型 class 與前端變體對照（`.btn-primary`／`.btn-cta` → `cta`；`.mini-btn-primary` → `default` 加 `size="xs"`）。
- 這次不包含：表格列「編輯」（原型本來就是靛藍，且已是 `default` 加 `xs`）、`design/prototype/`、`design/system/tokens/`、`docs/specs/`、已封存的 #730 文件。

## 業務流程

不適用：本次只改按鈕外觀，不改流程、判斷與導向。規格 03-01 §業務流程、規格 06-01 §業務流程 不變；單一模組內的規格不需串接圖。

| 規格       | 業務流程                                          | 本次涉及               |
| :--------- | :------------------------------------------------ | :--------------------- |
| 規格 03-01 | §業務流程 從列表進入任務詳情（A1 點「新增任務」） | 只有按鈕顏色，流程不變 |
| 規格 06-01 | §規格 新增使用者、編輯使用者                      | 只有按鈕顏色，流程不變 |

## 跨模組依賴

- 共用元件 `Button`（`frontend/src/components/ui/button.tsx`）已有 `cta` 變體，不需新增或修改；任務管理與管理模組各自的 feature 只改傳入的變體。
- 依賴 `--color-cta`、`--color-on-cta` 的淺色與深色主題值（色票檔已正確，issue 已確認）。
- 前置功能皆已存在；沒有被後續功能依賴的新部分。

### 盤點：前端 `default` 與原型 `.btn-primary`／`.btn-cta` 的差異

掃描 `frontend/src` 中未指定變體或指定 `default` 的 `Button`（排除測試與 `/dev/gallery`），對照原型：

| 前端位置                                             | 用途                                | 原型                           | 判斷               |
| :--------------------------------------------------- | :---------------------------------- | :----------------------------- | :----------------- |
| `task-list-toolbar.tsx:90`                           | 新增任務                            | `.btn-primary`                 | 本次範圍           |
| `user-list-toolbar.tsx:94`                           | 新增使用者                          | `.btn-primary`                 | 本次範圍           |
| `user-form-dialog.tsx:100`                           | 表單儲存                            | `.btn-primary`                 | 本次範圍           |
| `task-row-actions.tsx:53`、`user-row-actions.tsx:64` | 列上「編輯」（`xs`）                | `.mini-btn-primary`（靛藍）    | 一致，不動         |
| `components/blocked-screen.tsx:61`                   | 無權限頁「返回」（`default`、`sm`） | 未在原型找到對應頁面，未能比對 | 見待決 1           |
| `pages/dev-tab-fixtures/fixture-unsaved.tsx:57`      | 開發用測試夾具                      | 無                             | 不是產品畫面，不動 |

其餘已用 `cta` 的主要按鈕（登入、註冊、忘記與設定密碼、個人資料送出、儀表板、角色設定儲存、新增任務精靈「下一步」）與原型一致。原型中 `task-detail` 各面板的 `.btn-primary`（儲存、確認、發布等）對應的前端畫面尚未實作，目前沒有 `Button` 可比，列為後續實作時要注意的事。

## 需求矛盾

無。規格 03-01、06-01 都沒有規定按鈕顏色，顏色只在原型與 `button.md`；原型與前端的差異屬實作選錯變體，不是需求文件之間的衝突。#730 `ui-design.md` 把「新增任務」列為 `default` 的已核可例外，已由維護者 2026-12-11 撤銷（issue 附註），封存文件不回頭改。

## 待決問題

| #   | 問題                                                                                                                                                                                                                                      | 影響                                                                                                      | 狀態 |
| :-- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------- | :--- |
| 1   | `blocked-screen.tsx:61` 的「返回」按鈕用 `default`，原型沒有找到對應頁面可比對，要不要改 `cta`？（來源：issue #1040 範圍只列三顆；`design/prototype/pages/` 掃描無對應）建議：不動，維持範圍為三顆，另在 issue 留註記，待有原型依據再開卡 | 若要改，會多動共用元件 `components/blocked-screen.tsx`，牽動所有使用它的頁面，需 ui-design 與測試一併擴大 | 待決 |
| 2   | 前端變體語意不直覺（`default` 對應 `.mini-btn-primary`，`cta` 對應 `.btn-primary`），要不要只靠 `button.md` 對照表，還是順便改變體命名？建議：只補 `button.md` 對照表（issue 任務項目已列），不改命名                                     | 改命名會動 `buttonVariantValues`、`/dev/gallery` 與所有呼叫處，超出本次小型修正                           | 待決 |
| 3   | 測試要驗到什麼程度：只確認三顆按鈕帶 `cta` 的 class，還是也要驗深色主題的實際量測值？建議：單元測試驗變體 class；淺色與深色的量測值依 issue 記在 PR，不寫進自動測試                                                                       | 影響 tasks 的測試項目與 e2e 範圍                                                                          | 待決 |

## 參考檔案

- `docs/specs/03-task-management/01-task-list.mdx`
- `docs/specs/06-admin/01-user-management.mdx`
- `design/system/components/button.md`
- `design/prototype/pages/task-management/task-list.html`、`design/prototype/pages/admin/user-management.html`、`design/prototype/pages/shared/button.css`
- `frontend/src/components/ui/button.tsx`
- `frontend/src/features/task-management/task-list/task-list-toolbar.tsx`
- `frontend/src/features/admin/user-management/user-list-toolbar.tsx`
- `frontend/src/features/admin/user-management/user-form-dialog.tsx`
- `frontend/src/components/blocked-screen.tsx`
