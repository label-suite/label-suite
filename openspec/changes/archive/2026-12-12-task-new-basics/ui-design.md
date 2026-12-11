# UI Design

規格 03-02 新增任務第一步「基本資料」的前端結構，加上第二步的骨架與新增任務頁籤的保留、還原與離開確認：路由、元件樹、資料來源、畫面狀態、工作頁籤的行為、文案、token 對應與版面預期。畫面長相以 `design/prototype/pages/task-management/task-new.html`（含 `task-config.css`、`task-config.engine.js`、`task-config.data.js`）為準；元件與狀態以 `design/system/` 為準。這一份不重新設計畫面，只寫前端照著做的結構與狀態。

依據與限制：

- 規格與原型不同的 14 處，依 [#759 Ready gate 對照紀錄](https://github.com/label-suite/label-suite/issues/759#issuecomment-7622856848) 以規格為準；原型多出的「選項目對時隱藏序列與生成」不實作。逐項列在「版面與控制項對照 › 已核可例外」。
- 規格沒有逐字訂的文案，依 [#759 決議留言](https://github.com/label-suite/label-suite/issues/759#issuecomment-7626507412) 第 2、3 條採 `system-analysis.md` 的「文案提案」表；那張表以外、這一份才提出的字句標「本份提案」，已由 clarification Q12–Q18 定案（見文末「clarification 決議」）。
- 資料來源以 `api-contract.md` 的 `getTaskCreationOptions` 為準（見「資料來源」）。
- 不改 `design/prototype/` 與 `design/system/tokens/`。

## Prototype 對照

| 畫面                                             | prototype 來源                                                                                                                                          | 規格編號                                                                                | 說明                                                                                                       |
| :----------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| 第一步（頁首、進度指示、基本資料卡片、操作列）   | `task-new.html`，視圖 `task-management/task-new#state-step1`                                                                                            | 03-02 §四個步驟、§填基本資料 全部九小節；S01、S02、S05–S60、S179–S181、S184             | 版面基準。外層標題、輸出類型的「（可多選）」、表格上方的標記清單預覽與對話串區照規格改（已核可例外 E1–E3） |
| 欄位預覽（資料列來源列、表格、清單標題、對話串） | 同上，上傳資料集後出現；`task-config.engine.js` 的 `renderInlineSourceBar`、`renderInlineDatasetPreview`、`renderListTitleBlock`、`renderDialogueBlock` | 03-02 §資料列來源、§欄位預覽與欄位的用途、§自動猜測輸入欄位、§清單標題、§對話串欄位；Q1 | 「清單標題」下拉留在資料列來源列（表格之上）；「標記清單預覽」與「對話串欄位」移到表格下方（E3）           |
| 單檔預覽視窗                                     | 視圖 `task-management/task-new#modal-dataset-preview`                                                                                                   | 03-02 §上傳資料集 第 5、6 條與補充條「預覽退路」；S14                                   | 版面照原型；點檔案列本身也開（E11）                                                                        |
| 離開確認                                         | 視圖 `task-management/task-new#modal-leave-confirm`                                                                                                     | 03-02 §離開這一頁與重新整理 第 1–3 條；07-02 §未儲存保護 第 6 條                        | 「取消」與關閉新增任務的頁籤共用這一個確認對話（E14；clarification Q12）                                   |
| 第二步骨架                                       | 視圖 `task-management/task-new#state-step2` 只取頁首、進度指示、卡片標題與操作列                                                                        | 03-02 §四個步驟 第 1–3 條；S04；#759 決議第 7 條                                        | 卡片內容不畫（E15）                                                                                        |
| 頁首說明（資料條件沒過）                         | `task-new.html:236` 的 `bannerError`；交付包列為無法重現 `task-management/task-new#state-banner-error`                                                  | 03-02 §什麼時候才能離開第一步 補充條、Q22                                               | 原型叫不出來；規格 Q22 定了出現時機（E7）                                                                  |
| 任務列表上的「無權限建立任務」                   | 無；版面沿用 `task-management/task-list#state-default` 頁首下方的擋下說明位置                                                                           | 03-02 §卡控機制 前兩列、§邊界情況 第 1 列、S03、Q18；07-03-S10                          | 原型沒畫（E8）                                                                                             |
| 頁籤內的無權限畫面                               | 無；07-03 Q1 定這兩種畫面不另做 prototype；沿用 `components/blocked-screen.tsx`（`design-gaps.md` G-68 已登記沒有元件規格）                             | 07-02 §權限或資料失效 第 1、3、5 條；07-03 §無權限的畫面；#759 決議第 6 條              | 標題由決議第 6 條逐字給出                                                                                  |
| 整頁骨架、載入失敗                               | 無；原型沒有載入狀態                                                                                                                                    | F8；03-02 S03「沒有進到精靈」                                                           | 版面照本份「畫面狀態」                                                                                     |
| 資料集讀取中（Web Worker 進度）                  | 無；原型同步讀檔                                                                                                                                        | 03-02 §上傳資料集；`system-design.md` 技術待決第 2 列                                   | 本份提案，clarification Q14 定案                                                                           |

## 頁面與路由

| 路由                        | 頁面                                                                 | 對應的規格                                                                                                                                                                                                                   | 需要的角色                                                                                                                                                                        |
| :-------------------------- | :------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/task-management/task-new` | `TaskNewPage`（`pages/task-management-task-new/`），畫在登入後外殼裡 | 03-02 §四個步驟、§填基本資料、§離開這一頁與重新整理 第 1–3、5、7、8 條、§卡控機制 前兩列；03-01 §新增任務；07-02 §開啟頁籤與去重、§切換頁籤與狀態還原、§權限或資料失效、§未儲存保護 第 4–6 條；07-03 §返回操作的去處 第 3 條 | 系統角色：平台成員或系統管理員，而且權限矩陣「建立新任務」那一格開著（後端 `require_permission(task.create)` 判，前端不自己判角色）。任務角色：不適用（這一頁在任務存在之前使用） |

### 路由 handle

- `navKey: "taskManagement"`：停在新增任務時側欄的目前位置是「任務管理」（07-01 §目前位置 第 2 條）。
- `workspaceTab`：`kind: "taskNew"`、`title: "workspaceTabs.pageName.taskNew"`（`appShell` 已有「新增任務」／`New Task`）、`iconNavKey: "taskManagement"`、`identity: "single"`、`reportsUnsaved: true`。沒有小標籤，不回報任務名稱。

### 網址上的狀態

**沒有查詢條件。**理由：

- 07-02 的同一性對新增任務是「永遠只能開一個」，網址不必區分兩個新增任務。
- 目前在第幾步、已填的內容都不是可分享的檢視狀態，而且含建立者的原始資料；不寫進網址，也就不會進瀏覽紀錄或頁籤的 `sessionStorage`。
- 切回頁籤要還原的內容由本頁自己保留（見「狀態管理」），不靠網址（#759 決議第 4、5 條）。

### 進入、離開與返回

照 `docs/specs/03-task-management/index.mdx` §Logic Flow 的節點：

| 情境                                 | Logic Flow                                      | 畫面行為                                                                                                                                                                                                                                                   |
| :----------------------------------- | :---------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 任務列表點「新增任務」，頁籤不在     | 分段一第 6 條、分段二第 1、3 條（P1 → D3 → P2） | 外殼依開啟規則在目前頁籤右邊新開「新增任務」頁籤；本頁畫整頁骨架、讀建立選項，200 後停在空白的第一步（S01、03-01-S54；「從別的地方進來就從空白開始」，驗收屬 #762）                                                                                        |
| 直接打開網址                         | 分段二第 2 條（S → D3）                         | 同上                                                                                                                                                                                                                                                       |
| 「建立新任務」那一格關著，這次才到達 | 分段二第 6 條（D3 否 → D1）                     | 移除這次新開的頁籤，以取代的方式導向任務列表，router state 帶 `taskCreate`；任務列表頁首下方顯示一次「無權限建立任務」。任務列表也擋下他時由那一頁再轉到儀表板，顯示它自己的「無權限檢視任務列表」（07-03-S10）。整個過程只看得到骨架，沒有進到精靈（S03） |
| 頁籤還開著，再點「新增任務」         | 分段三第 5 條（P1 → P2）                        | 外殼依同一性切回那個頁籤；本頁還原已填的內容（「再點新增任務切回既有頁籤」，驗收屬 #762）                                                                                                                                                                  |
| 在新增任務點側欄或另一個頁籤         | 分段三第 4 條（P2 → X1）                        | 切換頁籤，不跳確認，本頁內容保留（「點側欄切頁籤不跳確認」，驗收屬 #762）                                                                                                                                                                                  |
| 切回已開著的新增任務頁籤             | 07-02 §切換頁籤與狀態還原 第 3 條               | 先畫保留的內容，同時重讀建立選項；回 403 時內容換成頁籤內的無權限畫面（決議第 6 條）                                                                                                                                                                       |
| 關閉新增任務頁籤                     | 分段三第 1 條（P2 → D5，關閉頁籤那一支）        | 「關閉頁籤也會先確認」（驗收屬 #762）。改過東西：外殼先切到這個頁籤，本頁顯示「離開此頁面？」；選「離開」關掉並清掉保留的內容，選「繼續編輯」留在原處。沒改過：直接關掉。頁籤已顯示無權限畫面：直接關掉、不確認                                            |
| 第一步過關、點「下一步」             | 03-02 §業務流程「填完基本資料」主流程第 3 步    | 同一頁換成第二步骨架，焦點移到第二步卡片標題                                                                                                                                                                                                               |
| 第二步點「上一步」                   | 03-02 §業務流程「設定標記方式」A2               | 回到第一步，已填的都在（S04）                                                                                                                                                                                                                              |
| 點「取消」                           | 分段三第 1–3 條                                 | 本單實作（clarification Q12；S61、S62、S65 移進本次）。改過東西：顯示同一個「離開此頁面？」，選「離開」就移除新增任務頁籤、清掉保留的內容，再依開啟規則前往任務列表；選「繼續編輯」留在原處。沒改過：直接移除頁籤、前往任務列表                            |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`（已先改好）

| 節                                        | 異動               | 摘要                                                                                                                                                                               |
| :---------------------------------------- | :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §路由 開頭一段                            | 修改               | 兩種模式都註冊的頁加「新增任務」                                                                                                                                                   |
| §路由 表格                                | 新增一列           | `/task-management/task-new`：`TaskNewPage`、`handle`、版面由上而下的區塊、資料集在瀏覽器讀取、第二步骨架、進頁與切回的讀取、兩種無權限落點、關閉頁籤的確認；規格與 Logic Flow 節點 |
| §路由 表格 › `/task-management/task-list` | 修改               | 擋下說明加上「沒有建立任務權限而被帶回」，kind 是 `taskCreate`                                                                                                                     |
| §頁面與功能元件                           | 新增一列           | `TaskNewPage` 的功能元件、hook、store、Web Worker、純規則、共用原語與 namespace `taskNew`                                                                                          |
| §已知限制                                 | 修改一列、新增一列 | 「工作頁籤的多數頁面種類」改成單一實例與未儲存保護已有正式頁面；新增「新增任務的第二到第四步」                                                                                     |
| §決策紀錄                                 | 新增一列           | 2026-12-12，規劃，待實作後依程式校正                                                                                                                                               |

「前端骨架」節不動：單一 HTTP 邊界、生成的 hooks 與 MSW mock 照既有做法，Web Worker 屬功能內部。

## 元件樹

位置依 F1：頁面放 `pages/task-management-task-new/`，業務元件放 `features/task-management/task-new/`（一個流程一個子目錄），`features/task-management/index.ts` 是唯一入口。共用元件依 F5 與 `design/system/screen-inventory.md` 判定：用到它的產品畫面分屬一個以上 feature 的才放 `frontend/src/components/`。

```text
TaskNewPage                       pages/task-management-task-new/task-new-page.tsx（新建）
│  設計系統無（路由頁）。讀 useActiveTabFresh／useActiveTabBlocked，設定 document.title
├─ useTaskNewTabMarks             pages/task-management-task-new/use-task-new-tab-marks.ts（新建）
│    比照 use-task-list-tab-marks：新開頁籤被拒 → removeTab 並導向任務列表帶 taskCreate；
│    已開頁籤被拒 → reportBlocked(true)；有結果 → consumeFresh；重新畫出內容 → reportBlocked(false)
├─ useTaskNewUnsaved              pages/task-management-task-new/use-task-new-unsaved.ts（新建）
│    reportUnsaved（和空白的第一步不一樣）、registerUnsavedConfirm（開 LeaveConfirmDialog）；
│    「取消」也開同一個 LeaveConfirmDialog
│    （保留內容的清除不在這裡，在 frontend/src/app/app-root.tsx，見「狀態管理 › 清除時機」）
├─ BlockedScreen（頁籤內無權限）    設計系統無（design-gaps.md G-68）：沿用 frontend/src/components/blocked-screen.tsx
└─ TaskNewView                    features/task-management/task-new/task-new-view.tsx（新建）
   ├─ TaskNewSkeleton             skeleton.md：沿用 frontend/src/components/ui/skeleton.tsx；
   │                              組合檔新建，放 features/task-management/task-new/task-new-skeleton.tsx
   ├─ TaskNewLoadError            empty-state.md：沿用 frontend/src/components/ui/empty.tsx（panel 尺寸）＋
   │                              button.md：沿用 frontend/src/components/ui/button.tsx；組合檔新建，放 task-new/task-new-load-error.tsx
   ├─ TaskNewHeader               設計系統無（頁首字級沿用 token）：新建，放 task-new/task-new-header.tsx
   ├─ StepOneBlockerBanner        alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（error 變體）；
   │                              組合檔新建，放 task-new/step-one-blocker-banner.tsx
   ├─ StepIndicator               step-indicator.md（單頁專屬）：新建，放 task-new/step-indicator.tsx
   ├─ BasicInfoCard（第一步）      card.md：沿用 frontend/src/components/ui/card.tsx；組合檔新建，放 task-new/basic-info-card.tsx
   │  ├─ TaskNameField            input.md：沿用 frontend/src/components/ui/input.tsx；
   │  │                           標籤沿用 frontend/src/components/ui/label.tsx（設計系統無對應規格）；新建，放 task-new/task-name-field.tsx
   │  ├─ DatasetField             新建，放 task-new/dataset/dataset-field.tsx
   │  │  ├─ DatasetDropZone       設計系統無：新建，放 task-new/dataset/dataset-drop-zone.tsx
   │  │  ├─ DatasetFileRow        設計系統無：新建，放 task-new/dataset/dataset-file-row.tsx
   │  │  │  ├─ 讀取進度           progress-bar.md：新建，放 frontend/src/components/ui/progress.tsx（shadcn Progress）
   │  │  │  └─ 預覽鈕、移除鈕      button.md：沿用 frontend/src/components/ui/button.tsx（icon 尺寸、ghost）
   │  │  ├─ DatasetRejections     input.md 的 `.field-error`：沿用 FieldError，自 features/auth/field-error.tsx
   │  │  │                        搬到 frontend/src/components/field-error.tsx（見「共用層異動」）；新建，放 task-new/dataset/dataset-rejections.tsx
   │  │  └─ DatasetPreviewDialog  modal.md：沿用 frontend/src/components/ui/dialog.tsx；新建，放 task-new/dataset/dataset-preview-dialog.tsx
   │  ├─ FieldPreview             新建，放 task-new/field-preview/field-preview.tsx
   │  │  ├─ RecordSourceBar       list-toolbar.md 的 NativeSelect：沿用 frontend/src/components/ui/list-toolbar.tsx；
   │  │  │                        新建，放 task-new/field-preview/record-source-bar.tsx（內含「清單標題」下拉與失效提示）
   │  │  ├─ FieldPreviewTable     data-table.md：沿用 frontend/src/components/ui/data-table.tsx；
   │  │  │  │                     新建，放 task-new/field-preview/field-preview-table.tsx
   │  │  │  ├─ 型別摘要           badge.md：沿用 frontend/src/components/ui/badge.tsx（neutral）
   │  │  │  ├─ 用途下拉           list-toolbar.md 的 NativeSelect：沿用（sm）
   │  │  │  └─ FieldRoleNote      設計系統無：新建，放 task-new/field-preview/field-role-note.tsx
   │  │  ├─ InputCountMessage     input.md 的 `.field-error`：沿用 frontend/src/components/field-error.tsx
   │  │  ├─ ListTitlePreview      設計系統無：新建，放 task-new/field-preview/list-title-preview.tsx
   │  │  └─ DialogueFields        設計系統無（勾選項用原生 checkbox）＋ NativeSelect 沿用；
   │  │                           新建，放 task-new/field-preview/dialogue-fields.tsx
   │  └─ OutputSelection          新建，放 task-new/output-selection/output-selection.tsx
   │     ├─ 大分類、輸入類型、輸出類型 chip.md（選取 chip）：新建，放 frontend/src/components/ui/chip.tsx（shadcn ToggleGroup 為底）
   │     └─ 欄位說明（輸入類型）   沿用 frontend/src/components/field-error.tsx
   ├─ StepTwoSkeleton（第二步）    card.md：沿用 frontend/src/components/ui/card.tsx；新建，放 task-new/step-two-skeleton.tsx
   ├─ WizardActionBar             button.md：沿用 frontend/src/components/ui/button.tsx；新建，放 task-new/wizard-action-bar.tsx
   └─ LeaveConfirmDialog          modal.md：沿用 frontend/src/components/ui/dialog.tsx；新建，放 task-new/leave-confirm-dialog.tsx
```

非畫面的程式（都在 `features/task-management/task-new/`，新建）：

| 檔案                                                                                                                                                     | 職責                                                                                                                                 |
| :------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| `use-task-creation-options.ts`                                                                                                                           | 包生成的 `useGetTaskCreationOptions`；快取鍵帶介面語言；每次掛載都重讀；以 `isAccessLoss` 分出「無權限」                             |
| `task-new-draft-store.ts`                                                                                                                                | 保留內容的外部 store（`useSyncExternalStore`）、「和空白的第一步不一樣」的判斷、`clearTaskNewDraft()`；清除時終止所有讀取中的 Worker |
| `dataset/dataset-worker.ts`、`dataset/dataset-worker-client.ts`                                                                                          | Web Worker 入口與用戶端：依檔案排隊、回報進度、可取消、回傳紀錄與剖析                                                                |
| `dataset/record-source.ts`、`dataset/field-profile.ts`、`dataset/auto-input-guess.ts`、`field-preview/list-title.ts`、`field-preview/dialogue-detect.ts` | 第一步的純規則；Worker 與畫面共用同一份                                                                                              |
| `step-one-conditions.ts`                                                                                                                                 | 六個條件、資料條件的順序與頁首要列的第一個                                                                                           |

`features/task-management/index.ts` 另匯出 `TaskNewView`、`useTaskNew`（組合 options、store 與條件）、`clearTaskNewDraft`、`isTaskNewDirty`。

### 共用層異動

| 位置                                                                                                                             | 異動                                                                                                                                               | 依據                                                                                                                                                                 |
| :------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/src/components/ui/chip.tsx`                                                                                            | 新建：選取 chip 群組，`multiple`（`role="checkbox"`）與 `single`（`role="radio"`、方向鍵巡覽、整組一個 Tab 位）兩種；chip 內含勾選框（方形）或圓點 | `chip.md`；Chip 用在 task-management 與 dataset 兩個 feature（`screen-inventory.md`），屬共用；鍵盤契約補 chip.md 列的兩個缺口（`design-gaps.md` G-05、G-11 已登記） |
| `frontend/src/components/ui/progress.tsx`                                                                                        | 新建：shadcn `Progress`，自帶 `role="progressbar"` 與 `aria-value*`，填充 `--color-cta`                                                            | `progress-bar.md`；用在 dashboard、annotation、dataset 等多個 feature                                                                                                |
| `frontend/src/components/field-error.tsx`                                                                                        | 自 `features/auth/field-error.tsx` 搬過來，`features/auth` 改 import 它；不加 `role="alert"`（本頁訊息即時出現，朗讀交給頁首說明的 live region）   | `input.md` 的 `.field-error`；F5「第二個 feature 要用的那個 PR 就搬」                                                                                                |
| `features/app-shell/blocked-notice-state.ts`、`appShell` 語言檔                                                                  | `blockedNoticeKinds` 加 `taskCreate`；`blocked.taskCreate` 兩種語言                                                                                | 03-02 Q18；決議第 3 條                                                                                                                                               |
| `design/system/MASTER.md`「規格與實作對照」、`chip.md`／`progress-bar.md` 的「程式實作」、`pages/dev-gallery/variant-catalog.ts` | 實作後補上兩個新元件的檔案與展示頁錨點（`check-component-reuse.mjs` 會核對）                                                                       | F5 檢查方式                                                                                                                                                          |

這幾項動到共用層（`components/`、`features/app-shell/`），依 `AGENTS.md` Dispatch，本單不和其他產品程式單並行。

`/dev/tabs/task-new` 夾具保留不動：它示範的是頁籤層本身，真實頁面的 e2e 另外補（#725 移交）。

## 資料來源

| 區塊                                | operationId                                                                                | 查詢參數                     | 快取鍵／失效時機                                                                                                                                                                                                                                         |
| :---------------------------------- | :----------------------------------------------------------------------------------------- | :--------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 整頁（進頁與切回時的權限判斷）      | `getTaskCreationOptions`                                                                   | 無；語言走 `Accept-Language` | 鍵帶介面語言。`staleTime: 0`、每次掛載都重讀（`refetchOnMount: "always"`），不拿上一次的結果判斷權限（`system-design.md` 第一步要後端做什麼 第 1 列、07-02-S28）。換語言時用前一份資料當佔位，名稱回來才換（S60）。沒有 mutation，不 invalidate 任何查詢 |
| 大分類、輸入類型、輸出類型三組 chip | 同上的 `categories`、`inputTypes`                                                          | —                            | 同上；畫面與 store 只存 key，名稱每次從回應取                                                                                                                                                                                                            |
| 自動猜測輸入欄位                    | 同上的 `autoInputGuess`（線索詞、還沒選輸入類型時的上限）與 `inputTypes[].inputFieldCount` | —                            | 同上                                                                                                                                                                                                                                                     |
| 任務名稱上限、單檔上限、最少筆數    | 同上的 `limits`                                                                            | —                            | 同上；`maxlength` 與字數計數器、Worker 的大小檢查、少於 2 筆的判斷都讀這三個值                                                                                                                                                                           |
| 資料集、欄位預覽、清單標題、對話串  | 無；只在瀏覽器讀取與計算，建立任務之前一個位元組都不送                                     | —                            | 保留在 `task-new-draft-store`，不進 TanStack Query                                                                                                                                                                                                       |

上表欄位名與 `api-contract.md` 的 `getTaskCreationOptions` 回應一致。

上傳區的說明文字「僅支援 JSON · 最大 200 MB · UTF-8」是規格逐字給的靜態文案，不由 `limits` 組字。

## 狀態管理

| 狀態             | 放哪裡                                                                                        | 內容                                                                                                                                                                                                                                                                                                                                         |
| :--------------- | :-------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 伺服器狀態       | TanStack Query                                                                                | 只有建立選項                                                                                                                                                                                                                                                                                                                                 |
| URL 狀態         | 無                                                                                            | 理由見「網址上的狀態」                                                                                                                                                                                                                                                                                                                       |
| 跨掛載的頁面內容 | `features/task-management/task-new/task-new-draft-store.ts`，模組層的外部 store，只活在記憶體 | 目前在第幾步；任務名稱；已選的大分類、輸入類型、輸出類型（key）；檔案清單（`File` 參照、讀取狀態與進度、讀取結果）；被擋下的檔案說明；候選資料列來源與目前選的那一個；各資料列來源各自的欄位用途；各資料列來源各自「指定過的欄位」（自動猜過與手動選過都算，`design.md` 決策 4）；清單標題與「失效提示」旗標；對話串對應與「已取消提議」旗標 |
| 純 UI 狀態       | 元件本地 state                                                                                | 預覽視窗開哪一個檔案、離開確認是否開著、拖曳中                                                                                                                                                                                                                                                                                               |

**為什麼要一個 store，而不是全域 store 或 React state：**

- 07-02 Q6 定頁籤只記網址，切走時頁面卸載；決議第 4、5 條又要求切回時還原第一步已填的內容。React state 撐不過卸載，所以內容要放在元件樹之外。
- 這份內容只屬於新增任務這一頁、而且同時只會有一份（只能開一個頁籤），所以是 feature 內的一個 store，不是 app 層的全域 store，也不放 context。
- 不寫進 `sessionStorage`、`localStorage` 或 IndexedDB：資料集可能含答案與個資（`clarification` 第 10 面向的前提），只在記憶體裡就不會在瀏覽器關掉後留下。F5 還原（§離開這一頁與重新整理 第 4 條）屬 #762，由它決定持久化方式（`system-design.md` 技術待決第 4 列）。

**清除時機**（決議第 10 條）：工作頁籤清單裡已沒有 `taskNew` 頁籤時清掉。這個訂閱放在 `frontend/src/app/app-root.tsx`，是一個一般的 effect（訂閱工作頁籤快照、卸載時取消訂閱），緊鄰既有的 signedOut 時 `clearWorkspaceTabs()`；`app/` 可以 import 全部（F1），頁面卸載也不影響它。它涵蓋確認離開後關掉、沒改過直接關掉、無權限畫面上關掉、被淘汰（只會淘汰沒改過的）、全部關閉、登入狀態結束（外殼清空頁籤清單）。清除時終止讀取中的 Worker、丟掉 `File` 參照。

**未儲存回報**（決議第 5 條，07-02 §未儲存保護 第 4 條）：store 和「空白的第一步」比較，任一項不同就 `reportUnsaved(true)`，回到相同就 `reportUnsaved(false)`。算「不同」的：任務名稱不是空字串、檔案清單不是空的（讀取中的也算）、選了任何 chip、目前不在第一步。只有被擋下的檔案說明、沒有任何檔案時不算。

## 工作頁籤的行為

| 情況                                          | 本頁做什麼                                                                                                                                                                   | 依據                                                                                         |
| :-------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------- |
| 新開的頁籤，建立選項回來之前                  | 畫整頁骨架；不畫進度指示、操作列與任何表單                                                                                                                                   | S03「沒有進到精靈」                                                                          |
| 新開的頁籤，回 401 或 403 `PERMISSION_DENIED` | 骨架不變，`removeTab(activeId)`，以 `replace` 導向任務列表並帶 `blockedNoticeState("taskCreate")`                                                                            | S03、Q18；`system-design.md` Scenario「沒有權限的人進不來」                                  |
| 新開的頁籤，回 200                            | 畫空白的第一步，`consumeFresh`                                                                                                                                               | S01                                                                                          |
| 切回已開著的頁籤（先前載入過）                | 先畫 store 保留的內容（不畫骨架），同時重讀建立選項                                                                                                                          | 07-02 §切換頁籤與狀態還原 第 3 條                                                            |
| 切回時回 401 或 403 `PERMISSION_DENIED`       | 內容區只畫 `BlockedScreen`（頁首、進度指示、卡片與操作列都不畫），`reportBlocked(true)`；store 先留著，頁籤關掉時才清                                                        | 決議第 6 條；07-02 §權限或資料失效 第 1、3、5 條                                             |
| 切回時其他讀取失敗                            | 照舊畫保留的內容，不另外提示；下一次掛載再重讀                                                                                                                               | 設定是固定內容，保留的那份仍可用；權限由下一次請求重判（`system-design.md` 技術待決第 6 列） |
| 「關閉頁籤也會先確認」                        | 外殼呼叫本頁登記的確認：開 `LeaveConfirmDialog`；「離開」回 `true`（外殼關頁籤，接著依「清除時機」清掉），「繼續編輯」、Esc、點外面回 `false`                                | 03-02 §離開這一頁與重新整理 第 1–3 條；07-02 §未儲存保護 第 6 條                             |
| 點「取消」                                    | 改過東西：開同一個 `LeaveConfirmDialog`；「離開」→ 移除新增任務頁籤、`clearTaskNewDraft()`、依開啟規則前往任務列表；「繼續編輯」留在原處。沒改過：直接移除頁籤、前往任務列表 | 03-02 §離開這一頁與重新整理 第 1–3 條與補充條；clarification Q12                             |
| 「從別的地方進來就從空白開始」                | 新增任務頁籤不在時，store 已被清掉，進來就是空白的第一步                                                                                                                     | 03-02 §離開這一頁與重新整理 第 5 條                                                          |
| 頁籤在無權限畫面上被關掉                      | 外殼不確認（blocked 標記），內容一併捨棄                                                                                                                                     | 決議第 6 條                                                                                  |
| 「點側欄切頁籤不跳確認」                      | 什麼都不做；頁面卸載，store 留著；讀取中的 Worker 繼續跑                                                                                                                     | Q23；03-02 §離開這一頁與重新整理 第 7 條                                                     |
| 「再點新增任務切回既有頁籤」                  | 外殼依同一性 `single` 切回，本頁照「切回」那兩列                                                                                                                             | 03-02 §離開這一頁與重新整理 第 8 條、07-02-S08                                               |
| 任務名稱                                      | 不呼叫 `reportTaskName`；頁籤標題固定是頁面名稱                                                                                                                              | 07-02 §頁籤的標題 第 2 條                                                                    |

捲動位置由外殼記與還原（07-02 §切換頁籤與狀態還原 第 1、2 條），本頁不處理。

## 第一步各區塊

### 版面順序

由上而下（`task-new.html:226`–`:338`，依規格 Q1、Q2 調整）：

1. 頁首：主標題、副標題
2. 頁首說明（資料條件沒過時才有）
3. 四步進度指示
4. 「基本資料」卡片
   1. 任務名稱
   2. 資料集：上傳區 → 檔案列 → 被擋下的檔案說明 → 欄位預覽區
      - 欄位預覽區：標題列（左標題、右說明與總筆數）→ 資料列來源列（含「清單標題」下拉與失效提示、資料列來源的錯誤與不相容提示）→ 表格 → 輸入欄位數量的說明 → 「標記清單預覽」→ 「對話串欄位」
   3. 三組選擇：大分類 → 輸入類型（含它的欄位說明）→ 輸出類型
5. 操作列

### 任務名稱

- 單行輸入，必填星號；`maxlength` 取 `limits.taskNameMaxLength`（100）；提示文字「例：新聞標題情感分類」；欄位右下字數「{n} / 100」。
- 空白時不顯示紅字、不加錯誤框（Q22、S06）。可以和別的任務重複，不檢查。

### 上傳資料集

- 上傳區：可以點也可以拖，`role="button"`、Enter／Space 開檔案選擇器；`accept=".json"`、可多選。拖曳經過時框線換主色。上傳區永遠在（S13）。
- 檔案依選取順序**一個一個**交給 Worker（追加檔要對目前的資料列來源比對，所以不能並行）。
- 每個接受的檔案一列：檔案圖示、檔名（太長截斷、`title` 顯示全名）、大小、預覽鈕、移除鈕。讀完的列用成功色系（原型 `.upload-file-preview`）。點列本身或預覽鈕都開單檔預覽（§上傳資料集 第 5 條）。
- 欄位用途什麼時候重設、什麼時候猜（`design.md` 決策 4）：
  - 追加相容的檔案：不重設用途、不再猜，只重算缺值與預標記覆蓋率。
  - 重新上傳（檔案清單是空的時候上傳）或移除任一檔案：所有來源的用途與「指定過」紀錄重設，再猜一次（S36）。
  - 第一次換到某個資料列來源：對那個來源猜一次；換回已去過的來源時還原它記著的用途（S37）。
  - 選擇或改變輸入類型：只對從沒指定過的欄位補猜到新的數量，已指定的（含先前猜的）一律不收回（S23）。
- 移除任一檔案：重新偵測資料列來源、重建剖析，所有欄位用途重設（§上傳資料集 第 7 條、§欄位預覽與欄位的用途 第 11 條）；移除到一個都不剩時，欄位預覽區、清單標題、失效提示一起消失，「下一步」回到不能點（S09）。「已取消對話串提議」旗標**不清**（S49，E12）。
- 檢查順序（`system-design.md` §前端檢查的順序與規則）：副檔名 → 大小（讀檔之前）→ 嚴格 UTF-8 → 整份 JSON 或一行一筆 → 追加時的資料列來源與欄位集合。任一項不過：**那個檔案不加入清單**，在檔案列下方多一行說明，其他檔案不受影響（S10、S12、S18、S181，決議第 11 條）。
- 被擋下的檔案說明：一個被擋下的檔案一行，依發生順序排列；下一次選取或拖入檔案時清掉舊的、再列這一次的；移除所有檔案時也清掉。顏色用錯誤色，上傳區框線換錯誤色到說明清掉為止。

### Web Worker 的讀取狀態（本份提案，clarification Q14 定案）

| 階段                                    | 檔案列的樣子                                                                                                                    | 「下一步」與訊息                                                       |
| :-------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------- |
| 排隊中、讀取中                          | 列立刻出現，用中性色（框線 `--color-border`、底 `--color-slate-50`）；檔名下方一條進度條與「讀取中 {p}%」，`p` 是已讀位元組比例 | 不能點；頁首說明與資料條件的欄位說明都先不出現（避免一邊讀一邊跳訊息） |
| 解析與剖析中                            | 進度條滿格，文字換成「分析中…」                                                                                                 | 同上                                                                   |
| 完成                                    | 進度條與文字消失，列換成功色系，預覽鈕可按                                                                                      | 依六個條件重算                                                         |
| 擋下                                    | 列移除，在被擋下的檔案說明加一行                                                                                                | 依剩下的檔案重算                                                       |
| 讀取失敗（Worker 意外中止、記憶體不足） | 列移除，加一行「「{檔名}」無法讀取，請重新上傳」                                                                                | 同上                                                                   |
| 使用者取消                              | 讀取中按該列的移除鈕：終止這個檔案的工作，列直接移除，不加任何說明；排在後面的檔案照常往下讀                                    | 同上                                                                   |

- 讀取中預覽鈕停用（還沒有第一筆可看）；移除鈕一直可按，它就是取消，不另加取消鈕。
- 一個檔案在約 300 毫秒內讀完時不畫進度條與文字，避免閃一下。
- 切到別的頁籤時 Worker 繼續跑，切回來列照實際進度顯示。

### 單檔預覽視窗

- 接近滿視窗：寬 `min(1280px, 92vw)`、高上限 88vh（brand.md 的 1280 個案例外）；標題「資料集預覽」，副標「顯示第 1 筆原始資料・僅供確認用途」，右上關閉鈕（名稱「關閉」）。
- 內容是那個檔案第一筆紀錄的原始 JSON，等寬字、縮排 2、長字串在寬度內換行、視窗內上下捲（§上傳資料集 第 5 條）。取紀錄的退路照補充條：目前資料列來源 → 那個檔案自己最佳的候選 → 原始根節點，打開一定有東西。
- 唯讀；關閉鈕、Esc、點視窗外面都關（第 6 條）；關閉後焦點回到觸發的那一列或預覽鈕。

### 欄位預覽區

- 有至少一個讀完的檔案、而且取得出欄位時出現，不必點按鈕（S19）。
- 標題列：左「欄位預覽・指定欄位角色」，右「前 2 筆資料・為每個欄位指定 Evidence / Input / Output 角色・共 {n} 筆資料」（英文的分隔號用「 · 」）。
- **資料列來源列**（表格之上，框線與 `--color-slate-50` 底）：
  - 第一行：資料庫圖示、「資料列來源」、下拉（選項「{位置} · {n} 筆」）、有兩個以上候選時「偵測到 {n} 個候選陣列」（S16）。只有一個候選時下拉停用（S17）。
  - 第二行（以分隔線隔開）：「標記清單標題欄位（清單標題）」與下拉，選項依 §清單標題 第 2–4 條；失效時下方顯示「原本選定的欄位已不可用，清單標題已改回自動。」，一直留到重新選一次清單標題或移除所有檔案（S42）。
  - 錯誤與提示放在這個框的最後一行：找不到資料列（錯誤色，S15）；資料集少於 2 筆（錯誤色，S180）；換資料列來源後某些檔案取不出紀錄（警示色，逐檔一行，不擋前進，換到都取得出的來源就消失，§資料列來源 第 5、6 條）。
  - 找不到資料列時不畫表格與表格下方的區塊。
- **表格**（沿用 Data Table，可鍵盤捲動的橫捲容器）：
  - 每一欄的表頭依序是原始鍵名、型別摘要徽章（字串、數字、布林、陣列、物件、混合、—）、用途下拉（四個選項；可存取名稱「角色：{欄名}」）、用途回饋。
  - 用途回饋（§欄位預覽與欄位的用途 第 7 條）：輸入或背景有缺值 → 錯誤色兩行「{m}/{t} 筆缺值」「如：{列出前 3 筆}」（多於 3 筆加「…」，`title` 列出全部）；全部有值 → 成功色「全部 {t} 筆有值」；輸出 → 主色「{p}/{t} 筆有預標記」；不使用 → 不畫。
  - 內容只有前 2 筆；陣列或物件的格子顯示摘要，`title` 是原始內容（截到 600 字）；格子不換行、過長截斷。還沒指定用途的欄，格子文字改用淡色（`--color-ink-muted`）。
- **表格下方**（Q1）：
  1. 輸入欄位數量的說明（錯誤色，一行，S24、S25）。
  2. 「標記清單預覽」框：小標題加前 3 筆的標題，一筆一行（S39）；選了某一欄時超過 40 字截斷加「…」、空的顯示「（空白）」。
  3. 「對話串欄位 ({欄名})」框：只在 §對話串欄位 第 1 條成立時出現（S44、S45）；勾選項「以對話串呈現此輸入欄位」，下面四個下拉，取消勾選時四個下拉停用並保留原值顯示；沒有回覆對象候選時不畫那一個下拉（S48），回覆對象預設「不使用」（S46）。

### 三組選擇

- 沒有外層標題（Q2、S184）；三組各自一個框（框線、`--color-slate-50` 底），各有自己的標題：「大分類（可多選）」「輸入類型（單選）」「輸出類型」（Q3）。
- 大分類：多選 chip，名稱取回應，不帶英文括註（E10）。輸入類型：單選 chip（互斥）。
- 輸出類型：
  - 沒選大分類 → 灰色「請先選擇大分類」，不畫任何 chip（S51）。
  - 選一個 → 直接列它的 chip，不加子標題（S52）；選兩個以上 → 依大分類的順序分組、各有子標題（S53）。
  - 每一組依回應的 `selection`：`single` 是單選 chip（S55、S56），`multiple` 是多選 chip（S58）。跨組可以同時選（S59）。
  - 取消某個大分類 → 那一組消失、已選的一起取消（S54）。
  - 輸入類型不過濾輸出類型（E9）。
- 換語言：名稱跟著回應換，已選的以 key 保存不變（S60）。

### 頁首說明與欄位下方的說明

依 Q22 與決議第 1 條：

- **什麼時候出現**：檔案清單裡至少有一個讀完的檔案、而且沒有檔案還在讀取時，才計算並顯示資料條件的說明（clarification Q18）。
- **頁首只列第一個**，順序照 §什麼時候才能離開第一步 的條號：
  1. 沒選輸入類型（第 3 條）
  2. 找不到資料列（第 4 條，§資料列來源 第 4 條）
  3. 少於 2 筆（第 4 條）
  4. 輸入欄位數量不符（第 5 條）
  5. 缺值：依欄位在表格裡的順序，第一個有缺值的輸入或背景欄位（第 6 條）
- **欄位下方各顯示一次**：1 在輸入類型那一組下方；2、3 在資料列來源列的最後一行；4 在表格正下方；5 是那一欄表頭裡的用途回饋。
- 任務名稱空白、沒選輸出類型：只讓「下一步」不能點，不出現任何說明（Q22、S06、S07）。
- 被擋下的檔案說明不進頁首：被擋下的檔案沒有加入資料集，留下的檔案仍可能讓「下一步」可點；它只在檔案列下方說明（E4 的說明）。
- 頁首說明是一個 `aria-live="polite"` 的區塊，內容換了才朗讀；欄位下方的說明以 `aria-describedby` 掛在對應的控制項上，不另設 live region，避免同一句念兩次。

### 操作列

- 「取消」靠左（ghost 按鈕），每一步都可按，行為見「工作頁籤的行為」的「點「取消」」列；右邊依序「上一步」（第二步才有，次要按鈕、左箭頭）與「下一步」（主要按鈕、右箭頭）（S02）。
- 第一步「下一步」在六個條件都成立且沒有檔案在讀取時才可點（S05）；不能點時用原生 `disabled`，滑鼠與鍵盤都按不到。
- 點「下一步」：換成第二步骨架、捲到頁頂（減少動態時不做平滑捲動）、焦點移到第二步卡片標題。

### 第二步骨架

- 頁首與副標同第一步；進度指示第一格「完成」（勾號＋只給螢幕閱讀器的「已完成」）、第二格「目前」。
- 卡片只有標題「標記設定檔」，卡片內不放任何內容或說明（規格沒有逐字訂說明文字）。
- 操作列：「取消」、「上一步」、「下一步」（停用）。
- 點「上一步」回第一步，store 的內容原封不動（S04）；焦點移到第一步卡片標題。

### 離開確認視窗

- 標題「離開此頁面？」，內容「你有尚未儲存的變更，離開將會遺失所有已填寫的內容。」，按鈕「繼續編輯」（次要）與「離開」（破壞性），靠右、「離開」在最右。
- 兩個觸發處共用這一個對話（clarification Q12）：點「取消」、關閉新增任務的頁籤。
- 開啟時焦點在「繼續編輯」；Esc 與點視窗外面等於「繼續編輯」；關閉後焦點回到觸發處（「取消」鈕或外殼的頁籤關閉鈕）。

## 畫面狀態

| 狀態                                                                     | 呈現                                                                                                                                                                                                                                                                                                                       |
| :----------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading（新開頁籤，建立選項回來前）                                      | 頁首骨架（標題與副標兩條）＋一張卡片骨架（標題列、名稱欄、上傳區大小的方塊、三組選擇的三個方塊），尺寸貼合載入後的版面（UXC-08）；不畫進度指示與操作列                                                                                                                                                                     |
| loading（切回、換語言）                                                  | 不畫骨架，照舊畫保留的內容或前一份名稱                                                                                                                                                                                                                                                                                     |
| loading（資料集讀取中）                                                  | 見「Web Worker 的讀取狀態」                                                                                                                                                                                                                                                                                                |
| error（建立選項讀取失敗，不是失去權限；含 `403 CSRF_FAILED`、5xx、網路） | 第一次到達：頁首照畫，下方一個 Empty 面板（錯誤圖示、標題「新增任務載入失敗」、說明「請重試或稍後再開啟新增任務。」、「重試」）；不畫進度指示、表單與操作列。「重試」送出中按鈕顯示載入中並停用（UXC-06）。文案依 clarification Q17。切回時的失敗見「工作頁籤的行為」                                                      |
| empty                                                                    | 頁面本身沒有「沒有資料」的狀態：建立選項由設定提供、載入時已驗證不會是空的。區塊層的空：還沒上傳時不畫欄位預覽區與表格下方區塊（不畫空表格）；沒選大分類時輸出類型顯示「請先選擇大分類」（S51）；沒有回覆對象候選時不畫那個下拉（S48）                                                                                     |
| 無權限（`isAccessLoss`：401，或 403 `PERMISSION_DENIED`）                | 新開頁籤：不顯示任何畫面，移除頁籤、帶回任務列表並在那一頁頁首下方顯示「無權限建立任務」（S03）。已開頁籤：內容區只畫 `BlockedScreen`，標題「無法開啟新增任務」，說明比照任務列表的 `denied.description`、返回鈕「回任務列表」（clarification Q16）；不給重試；權限在背景恢復時不自動變回去（07-03 §無權限的畫面 第 3 條） |
| 欄位被遮蔽                                                               | 本頁沒有被遮蔽的欄位：回應只有設定與常數；建立者看得到自己上傳的全部原始內容（05-03 §匯入前的預覽只屬於匯入前 第 1 條）。所以沒有「已遮蔽」的呈現                                                                                                                                                                          |
| 表單驗證錯誤                                                             | 只有資料條件會出現說明（見「頁首說明與欄位下方的說明」）；名稱與輸出類型不出現紅字                                                                                                                                                                                                                                         |
| 送出中                                                                   | 第一步沒有送出：資料集不送到後端，「下一步」只是換步。防重複點不適用；「重試」照 UXC-06                                                                                                                                                                                                                                    |

### 測試集答案不外露（Hard Rule 6）

- 能到達這一頁的只有建立者（平台成員或系統管理員），標記員以標記員身分到不了這一頁的內容；被擋下時骨架與無權限畫面都不含任何任務或資料集的內容。
- 頁籤層只存網址與旗標，頁籤標題是固定的頁面名稱，不回報任務名稱；保留的內容只在記憶體。
- 三條防線在畫面上的落點：自動猜測只指定輸入，用途回饋與下拉都不會把任何欄位預設成背景或輸出（S22）；清單標題下拉的選項過濾掉用途是輸出的欄位（S38）；表格與預覽只是建立者看自己的資料，送出時只帶已指定用途的欄位屬 #762。

## 文案

namespace：本頁 `taskNew`（新建）；頁籤名稱沿用 `appShell` 的 `workspaceTabs.pageName.taskNew`；任務列表的擋下說明加在 `appShell` 的 `blocked.taskCreate`。出處欄：「規格」＝規格逐字；「SA 表」＝`system-analysis.md` 文案提案表（決議第 2、3 條）；「原型」＝原型既有字句，照用；「本份提案」＝本份才提出，已由 clarification Q12–Q18 定案。

### 頁面骨架與操作

| 用途                       | 中文                                             | 英文                                                   | 出處                                                         |
| :------------------------- | :----------------------------------------------- | :----------------------------------------------------- | :----------------------------------------------------------- |
| 主標題、瀏覽器標題         | 新增任務（瀏覽器標題「Label Suite — 新增任務」） | New Task（`Label Suite — New Task`）                   | 規格；英文依 07-02 Q20 頁面名稱，與任務列表的做法一致（E16） |
| 副標題                     | 依序完成四個步驟以建立標記任務                   | Complete four steps to create an annotation task       | 規格；英文原型                                               |
| 進度指示                   | 基本資料／標記設定檔／啟動設定／標記說明         | Basic info／Label config／Startup settings／Guidelines | 規格；英文原型                                               |
| 進度指示的可存取名稱       | 建立步驟                                         | Creation steps                                         | 中文原型；英文本份提案                                       |
| 完成步驟（只給螢幕閱讀器） | 已完成                                           | Completed                                              | 原型                                                         |
| 卡片標題                   | 基本資料／標記設定檔                             | Basic info／Label configuration                        | 原型                                                         |
| 操作列                     | 取消／上一步／下一步                             | Cancel／Back／Next                                     | 規格；英文原型                                               |

### 任務名稱與上傳

| 用途                                                    | 中文                                               | 英文                                                                     | 出處                                                                                                   |
| :------------------------------------------------------ | :------------------------------------------------- | :----------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| 欄位標籤                                                | 任務名稱                                           | Task name                                                                | 規格；英文原型                                                                                         |
| 提示文字                                                | 例：新聞標題情感分類                               | Example: News headline sentiment labeling                                | 規格；英文由原型改寫，去掉大分類名稱 `classification`（frontend-i18n 的檢查不允許，見 `tasks.md` 5.3） |
| 字數                                                    | {n} / 100                                          | {n} / 100                                                                | 原型                                                                                                   |
| 欄位標籤                                                | 資料集                                             | Dataset                                                                  | 原型                                                                                                   |
| 上傳區                                                  | 點擊或拖曳上傳資料集                               | Click or drag to upload dataset                                          | 原型                                                                                                   |
| 上傳區說明                                              | 僅支援 JSON · 最大 200 MB · UTF-8                  | JSON only · max 200 MB · UTF-8                                           | 規格；英文原型                                                                                         |
| 預覽鈕名稱                                              | 預覽資料集                                         | Preview dataset                                                          | 原型                                                                                                   |
| 移除鈕名稱                                              | 移除檔案                                           | Remove file                                                              | 原型                                                                                                   |
| 不是 JSON                                               | 不支援此格式，請上傳 JSON 檔案（.json）            | Unsupported format. Please upload a JSON file (.json).                   | SA 表                                                                                                  |
| 超過 200 MB                                             | 檔案超過 200 MB 上限                               | The file exceeds the 200 MB limit.                                       | SA 表                                                                                                  |
| 不是 UTF-8                                              | 「{檔名}」不是 UTF-8 編碼，請轉成 UTF-8 後重新上傳 | "{name}" is not UTF-8 encoded. Convert it to UTF-8 and upload it again.  | SA 表                                                                                                  |
| 追加的檔案欄位不同                                      | 欄位不一致：「{檔名}」的欄位與已上傳的檔案不同     | Column mismatch: "{name}" has different columns from the uploaded files. | SA 表                                                                                                  |
| 被擋下的檔案說明前綴（不是 JSON、超過上限兩句不含檔名） | 「{檔名}」：{訊息}                                 | "{name}": {message}                                                      | 本份提案（clarification Q15）                                                                          |
| 讀取中                                                  | 讀取中 {p}%                                        | Reading {p}%                                                             | 本份提案（clarification Q14）                                                                          |
| 解析中                                                  | 分析中…                                            | Analyzing…                                                               | 本份提案（clarification Q14）                                                                          |
| 讀取失敗                                                | 「{檔名}」無法讀取，請重新上傳                     | "{name}" couldn't be read. Upload it again.                              | 本份提案（clarification Q14）                                                                          |
| 預覽視窗標題                                            | 資料集預覽                                         | Dataset Preview                                                          | 原型                                                                                                   |
| 預覽視窗副標                                            | 顯示第 1 筆原始資料・僅供確認用途                  | Showing the first record — for verification only                         | 原型                                                                                                   |
| 預覽視窗關閉鈕                                          | 關閉                                               | Close                                                                    | 原型                                                                                                   |

### 欄位預覽

| 用途                 | 中文                                                                      | 英文                                                                                            | 出處                                                                                                                                                 |
| :------------------- | :------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| 區塊標題             | 欄位預覽・指定欄位角色                                                    | Column preview · assign field roles                                                             | 原型                                                                                                                                                 |
| 區塊說明             | 前 2 筆資料・為每個欄位指定 Evidence / Input / Output 角色・共 {n} 筆資料 | First 2 rows · assign Evidence / Input / Output role to each field · {n} rows total             | 原型                                                                                                                                                 |
| 資料列來源           | 資料列來源                                                                | Record source                                                                                   | 原型                                                                                                                                                 |
| 來源選項             | {位置} · {n} 筆                                                           | {path} · {n} rows                                                                               | 原型                                                                                                                                                 |
| 候選數               | 偵測到 {n} 個候選陣列                                                     | {n} candidate arrays detected                                                                   | 原型                                                                                                                                                 |
| 找不到資料列         | 找不到資料列：JSON 中沒有可辨識的物件陣列                                 | No records found: the JSON contains no recognizable array of objects                            | SA 表                                                                                                                                                |
| 換來源後取不出紀錄   | 「{檔名}」在資料列來源「{來源}」下取不出紀錄，這個檔案的資料不算進總筆數  | No records found in "{name}" under record source "{path}"; its records are not counted.         | SA 表                                                                                                                                                |
| 少於 2 筆            | 資料集至少要 2 筆資料，目前只有 {n} 筆                                    | The dataset needs at least 2 records; it has {n}.                                               | SA 表                                                                                                                                                |
| 型別摘要             | 字串／數字／布林／陣列／物件／混合／—                                     | string／number／boolean／array／object／mixed／—                                                | 規格；英文原型                                                                                                                                       |
| 用途選項             | — 不使用 —／Evidence（背景）／Input（輸入）／Output（輸出）               | — not used —／Evidence／Input／Output                                                           | 規格；英文原型                                                                                                                                       |
| 用途下拉的可存取名稱 | 角色：{欄名}                                                              | Role for: {column}                                                                              | 原型                                                                                                                                                 |
| 用途回饋             | {m}/{t} 筆缺值／如：{列出}／全部 {t} 筆有值／{p}/{t} 筆有預標記           | {m}/{t} rows empty／e.g. {refs}／All {t} rows present／{p}/{t} rows pre-annotated               | 原型                                                                                                                                                 |
| 輸入欄位數量         | 輸入類型是「{name}」，請恰好指定 {count} 個輸入欄位（目前 {n} 個）        | The input type is {name}; assign exactly {count} Input field(s) (currently {n}).                | SA 表（合成一個樣板）；`{name}` 取 `getTaskCreationOptions` 回傳的輸入類型名稱、`{count}` 取它的 `inputFieldCount`，語言檔不寫輸入類型或大分類的名稱 |
| 缺值（頁首）         | {用途}欄位「{欄名}」有 {m} 筆缺值，請補齊資料或把它改成「不使用」         | {role} field "{column}" is missing values in {m} records. Fill them in or set it to "not used". | SA 表；`{用途}` 中文填「輸入」「背景」，英文填 `Input`、`Evidence`                                                                                   |
| 清單標題下拉         | 標記清單標題欄位（清單標題）                                              | List title field                                                                                | 規格；英文原型                                                                                                                                       |
| 清單標題選項         | 自動（依資料形狀）／{欄名}（取第 1 則的文字）                             | Auto (by data shape)／{column} (first item text)                                                | 規格；英文原型                                                                                                                                       |
| 清單標題失效         | 原本選定的欄位已不可用，清單標題已改回自動。                              | The selected field is no longer available; the list title was reset to auto.                    | SA 表                                                                                                                                                |
| 標記清單預覽         | 標記清單預覽                                                              | Labeling list preview                                                                           | 規格；英文原型                                                                                                                                       |
| 空的標題             | （空白）                                                                  | (empty)                                                                                         | 規格；英文原型                                                                                                                                       |
| 對話串區標題         | 對話串欄位 ({欄名})                                                       | Dialogue fields ({column})                                                                      | 原型                                                                                                                                                 |
| 對話串勾選項         | 以對話串呈現此輸入欄位                                                    | Show this input field as a dialogue thread                                                      | 規格；英文原型                                                                                                                                       |
| 對話串四個對應       | 文字欄位／發言者欄位／發言編號欄位／回覆對象欄位                          | Text field／Speaker field／Turn ID field／Reply-to field                                        | 規格；英文原型                                                                                                                                       |
| 對話串的「無」選項   | 發言者：不使用；發言編號：使用陣列序號；回覆對象：不使用                  | Speaker: None；Turn ID: Use array position；Reply-to: Not used                                  | 原型                                                                                                                                                 |

### 三組選擇、說明與離開

| 用途                             | 中文                                                                             | 英文                                                                                                | 出處                                                              |
| :------------------------------- | :------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- |
| 三組標題                         | 大分類（可多選）／輸入類型（單選）／輸出類型                                     | Category (multi-select)／Input type (single-select)／Output type                                    | 原型（輸出類型去掉「（可多選）」，Q3）                            |
| 大分類、輸入類型、輸出類型的名稱 | 由 `getTaskCreationOptions` 回傳                                                 | 同左                                                                                                | 決議第 3 條：輸出類型用既有名單的英文，大分類與輸入類型照原型英文 |
| 沒選大分類                       | 請先選擇大分類                                                                   | Please select a category first                                                                      | 規格；英文原型                                                    |
| 沒選輸入類型                     | 請先選擇輸入類型                                                                 | Choose an input type first.                                                                         | SA 表                                                             |
| 離開確認                         | 離開此頁面？／你有尚未儲存的變更，離開將會遺失所有已填寫的內容。／繼續編輯／離開 | Leave this page?／You have unsaved changes. Leaving will discard all progress.／Keep editing／Leave | 規格；英文原型                                                    |
| 任務列表的擋下說明               | 無權限建立任務                                                                   | You don't have permission to create tasks.                                                          | 規格；英文決議第 3 條                                             |
| 頁籤內無權限畫面標題             | 無法開啟新增任務                                                                 | Can't open New Task                                                                                 | 決議第 6 條                                                       |
| 頁籤內無權限畫面說明             | 目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。               | 比照任務列表 `denied.description` 的英文                                                            | 本份提案，比照任務列表（clarification Q16）                       |
| 頁籤內無權限畫面返回             | 回任務列表                                                                       | Back to task list                                                                                   | 本份提案（clarification Q16）                                     |
| 載入失敗                         | 新增任務載入失敗／請重試或稍後再開啟新增任務。／重試                             | Couldn't load New Task／Try again, or open New Task later.／Retry                                   | 本份提案，比照任務列表 `loadError`（clarification Q17）           |

## design token 對應

只用 `design/system/tokens/tokens.css` 的語意名稱；元件經 `src/styles/theme.css` 的對照層取用，不寫色碼與自訂間距。

| 用途                                       | 語意 token                                                                                                                                                                                              |
| :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 頁面底、內容寬度與內距                     | `--color-surface`；內容最大寬 1280px（brand.md）；內距 `--space-lg`（桌面）、`--space-md`（手機）                                                                                                       |
| 主標題                                     | `--font-serif-display`、`--text-h1`、`--color-ink`                                                                                                                                                      |
| 副標題、說明文字                           | `--text-caption`、`--color-text-soft`                                                                                                                                                                   |
| 卡片                                       | `--color-white`、`--color-border`、`--radius-lg`、`--shadow-card`（沿用 Card）                                                                                                                          |
| 進度指示：未到／目前／完成                 | 未到 `--color-border` 框、`--color-white` 底、`--color-ink-muted` 字；目前 `--color-primary` 底、`--color-on-cta` 字、標籤 `--color-primary-strong`；完成 `--color-cta` 底與連接線、`--color-on-cta` 勾 |
| 頁首說明                                   | `--color-error`、`--color-error-bg`、`--color-error-border`（Alert error）                                                                                                                              |
| 欄位標籤、必填星號                         | `--text-label`、`--color-ink`；星號 `--color-error`                                                                                                                                                     |
| 輸入框、下拉                               | `--color-border-control`、焦點 `--color-primary` 與它的 focus ring、`--radius-md`                                                                                                                       |
| 字數計數                                   | `--text-meta`、`--color-ink-muted`                                                                                                                                                                      |
| 上傳區                                     | 預設 `--color-border` 虛線、`--color-slate-50` 底；滑過與拖曳中 `--color-primary`、`--color-primary-soft-bg`；有被擋下的檔案 `--color-error`                                                            |
| 檔案列：讀完／讀取中                       | 讀完 `--color-success-border`、`--color-success-bg`、檔名 `--color-success`；讀取中 `--color-border`、`--color-slate-50`；滑過 `--color-primary`、`--color-primary-soft-bg`                             |
| 讀取進度條                                 | 軌道 `--color-border`、填充 `--color-cta`、`--radius-full`（Progress Bar）                                                                                                                              |
| 被擋下的檔案說明、數量與找不到、少於 2 筆  | `--color-error`、`--text-label`                                                                                                                                                                         |
| 換來源後不相容提示                         | `--color-warning`                                                                                                                                                                                       |
| 資料列來源列、表格下方兩個框、三組選擇的框 | `--color-border`、`--color-slate-50`、`--radius-md`                                                                                                                                                     |
| 表格                                       | 表頭 `--color-slate-50`、`--color-ink-muted`；格線 `--color-border`；未指定用途的格子 `--color-ink-muted`                                                                                               |
| 型別徽章                                   | Badge neutral（`--color-border`、`--color-ink-muted`）                                                                                                                                                  |
| 用途回饋：缺值／全有值／預標記             | `--color-error`／`--color-success`／`--color-primary-strong`                                                                                                                                            |
| 選取 chip：預設／滑過／選中                | `--color-border`、`--color-white`、`--color-ink`；`--color-primary`、`--color-primary-soft-bg`、`--color-primary-strong`；選中同滑過並加粗、勾選框 `--color-primary` 底；`--radius-full`                |
| 「請先選擇大分類」                         | `--color-ink-muted`                                                                                                                                                                                     |
| 操作列                                     | `--color-white`、`--color-border`、`--radius-lg`；按鈕沿用 Button 的 ghost、secondary、primary、destructive 變體                                                                                        |
| 預覽視窗內容                               | `--font-mono`、`--color-slate-50` 底、`--color-border` 框                                                                                                                                               |
| 過場                                       | `--dur-fast`；`prefers-reduced-motion` 時不做過場與平滑捲動                                                                                                                                             |

圖示一律 Lucide：上傳 `Upload`、檔案 `File`、預覽 `Eye`、移除 `X`、資料列來源 `Database`、缺值與頁首說明 `CircleAlert`、預標記 `Info`、全有值與完成步驟 `Check`、上一步 `ChevronLeft`、下一步 `ChevronRight`。

## 響應式與 a11y

**斷點**依 brand.md：手機 `max-width: 767px`、桌面 `min-width: 768px`。第一步沒有用到 task-new 自己的 480、1100（那兩個屬第二步的設定區）。

| 項目         | 桌面                          | 手機                                                                                                       |
| :----------- | :---------------------------- | :--------------------------------------------------------------------------------------------------------- |
| 頁首         | 標題與副標靠左                | 同左，直向排列                                                                                             |
| 進度指示     | 四個圓與標籤、之間連接線      | 只畫圓與連接線，標籤改成只給螢幕閱讀器（原型 `.step-label` 隱藏；目前步驟仍以 `aria-current="step"` 讀出） |
| 欄位預覽表格 | 容器內橫捲                    | 同左，容器可鍵盤捲動                                                                                       |
| 資料列來源列 | 同一行：標籤、下拉、候選數    | 換行排列，下拉寬度不超過容器                                                                               |
| 三組選擇     | 三個框直向堆疊，chip 自動換行 | 同左                                                                                                       |
| 操作列       | 「取消」靠左、其餘靠右同一行  | 允許換行（原型 `.action-bar { flex-wrap: wrap }`），「取消」仍在左                                         |
| 預覽視窗     | 寬 `min(1280px, 92vw)`        | 92vw，高上限 88vh                                                                                          |

**a11y**：

- 頁首主標題是 `h1`；卡片標題 `h2`；換步時焦點移到新卡片標題（`tabIndex=-1`）。
- 進度指示：目前步驟 `aria-current="step"`，完成的步驟有只給螢幕閱讀器的「已完成」（`design-gaps.md` G-44 已修）。
- 任務名稱：`label` 關聯、`aria-required="true"`，字數以 `aria-describedby` 連到計數。
- 上傳區：`role="button"`、可聚焦、Enter／Space 開檔案選擇器；隱藏的 `input[type=file]` 不進 Tab 順序。
- 檔案列：預覽鈕與移除鈕都有可存取名稱；整列可點只是滑鼠的捷徑，鍵盤走預覽鈕。讀取中的進度條有 `aria-label`（「{檔名}」）與 `aria-valuenow`。
- 用途下拉、資料列來源、清單標題、對話串下拉都有可見或可存取的名稱；表格用 `scope="col"`。
- 三組選擇：每組 `role="group"`（多選）或 `role="radiogroup"`（單選）並以組標題 `aria-labelledby`；單選組方向鍵切換、整組一個 Tab 位；選中狀態用 `aria-checked`，不只靠顏色（勾選框與加粗）。
- 頁首說明 `aria-live="polite"`；欄位下方的說明以 `aria-describedby` 連到控制項。
- 兩個視窗：焦點困在視窗內、Esc 關閉、關閉後焦點回到觸發處（Dialog 原語已提供）。
- 對比：狀態色都用 tokens.css 的語意色；進度指示目前步驟的 `--color-on-cta` 疊 `--color-primary` 是 tokens.css 已記的取捨（step-indicator.md）。

## 版面與控制項對照

斷點寫實際寬度：桌面 1470、手機 390。原型視圖是 `design/system/handoff/manifest.json` 的 ID。

| 區塊                 | 視窗寬度  | 原型視圖                                                 | 畫面狀態       | 可驗證的預期                                                                                                                                                                                                                                                                                | 已核可例外            |
| :------------------- | :-------- | :------------------------------------------------------- | :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------- |
| 頁首與頁首說明       | 桌面 1470 | `task-management/task-new#state-step1`                   | 已載入         | 1. 主標題「新增任務」與副標題靠左、在進度指示之上；2. 剛進頁、什麼都沒填時沒有任何紅字或說明框；3. 上傳一個只有 1 筆的檔案並選好輸入類型後，進度指示之上出現一個錯誤框，只有一句「資料集至少要 2 筆資料，目前只有 1 筆」；4. 同時沒選輸入類型時，那個框只顯示「請先選擇輸入類型」           | E7                    |
| 頁首與頁首說明       | 手機 390  | 同上                                                     | 已載入         | 1. 標題與副標直向排列、靠左；2. 錯誤框寬度不超出內容區；3. 錯誤框只有一句                                                                                                                                                                                                                   | E7                    |
| 進度指示             | 桌面 1470 | `#state-step1`、`#state-step2`                           | 第一步／第二步 | 1. 四格依序「基本資料、標記設定檔、啟動設定、標記說明」橫向排在卡片之上；2. 第一步時第一格是目前樣式、其餘未到；3. 第二步時第一格是勾號、第二格是目前樣式                                                                                                                                   | 無                    |
| 進度指示             | 手機 390  | 同上                                                     | 同上           | 1. 只看得到四個圓與連接線，看不到步驟名稱；2. 四個圓同一行不換行                                                                                                                                                                                                                            | 無                    |
| 任務名稱             | 桌面 1470 | `#state-step1`                                           | 已載入         | 1. 標籤「任務名稱」後有紅色星號；2. 輸入框佔卡片內容寬；3. 字數「0 / 100」在輸入框右下，打 101 字只留 100 字；4. 清空名稱後輸入框沒有紅框、下方沒有紅字                                                                                                                                     | 無                    |
| 任務名稱             | 手機 390  | 同上                                                     | 已載入         | 1. 輸入框佔滿卡片內容寬；2. 字數仍靠右                                                                                                                                                                                                                                                      | 無                    |
| 上傳與檔案列         | 桌面 1470 | `#state-step1`                                           | 已上傳兩個檔案 | 1. 上傳區在上、檔案列在下，上傳後上傳區仍在；2. 每列由左而右：檔案圖示、檔名、大小、預覽鈕、移除鈕，後兩者靠右；3. 拖入一個 `.txt` 與一個合格檔：合格檔多一列，上傳區下方一行紅字說明 `.txt` 被擋；4. 點檔案列本身開出預覽視窗                                                              | E11                   |
| 上傳與檔案列         | 桌面 1470 | 無（本份提案）                                           | 讀取中         | 1. 拖入一個大檔後立刻出現一列，檔名下方有進度條與「讀取中 n%」；2. 讀取中預覽鈕停用、移除鈕可按；3. 按移除鈕後那一列消失、沒有任何錯誤說明；4. 讀取中「下一步」不能點、頁首沒有說明框                                                                                                       | 無；clarification Q14 |
| 上傳與檔案列         | 手機 390  | `#state-step1`                                           | 已上傳         | 1. 檔名過長時截斷，預覽與移除鈕仍在同一行最右；2. 上傳區佔滿卡片內容寬                                                                                                                                                                                                                      | 無                    |
| 欄位預覽（表格之上） | 桌面 1470 | `#state-step1`（上傳後）                                 | 兩個候選來源   | 1. 上傳後不點任何按鈕，上傳區下方出現「欄位預覽・指定欄位角色」；2. 資料列來源列在表格之上，下拉可點、旁邊寫「偵測到 2 個候選陣列」；3. 「標記清單標題欄位（清單標題）」下拉在同一個框的第二行，也在表格之上；4. 只有一個候選時資料列來源下拉停用                                           | 無                    |
| 欄位預覽（表格之上） | 手機 390  | 同上                                                     | 同上           | 1. 框內的標籤與下拉換行排列、不超出容器；2. 清單標題下拉仍在表格之上                                                                                                                                                                                                                        | 無                    |
| 欄位預覽表格         | 桌面 1470 | `#state-step1`（上傳後）                                 | 已載入         | 1. 只有 2 列資料；2. 每欄表頭由上而下：鍵名與型別徽章、用途下拉、回饋；3. 叫 `text` 的欄用途已是「Input（輸入）」、叫 `gold_label` 的欄是「— 不使用 —」；4. 未指定用途的欄格子是淡色；5. 欄位多時表格在容器內橫捲，頁面本身不橫捲                                                           | 無                    |
| 欄位預覽表格         | 手機 390  | 同上                                                     | 已載入         | 1. 表格在容器內橫捲，Tab 到容器後可用方向鍵捲動；2. 頁面本身沒有橫向捲軸                                                                                                                                                                                                                    | 無                    |
| 表格之下             | 桌面 1470 | `#state-step1`（上傳後）                                 | 有對話串的資料 | 1. 表格正下方先是數量說明（有的話），再來「標記清單預覽」框，最後「對話串欄位 (欄名)」框；2. 「標記清單預覽」列出 3 行；3. 對話串框的勾選項已勾、文字與發言者已預填、回覆對象是「不使用」；4. 取消勾選後四個下拉停用                                                                        | E3                    |
| 表格之下             | 手機 390  | 同上                                                     | 同上           | 1. 兩個框都在表格之下、直向堆疊；2. 對話串的四個下拉各佔一行                                                                                                                                                                                                                                | E3                    |
| 三組選擇             | 桌面 1470 | `#state-step1`                                           | 已載入         | 1. 沒有「任務類型」標題；三個框依序標「大分類（可多選）」「輸入類型（單選）」「輸出類型」；2. 大分類 chip 名稱沒有英文括註；3. 沒選大分類時輸出類型框只有灰字「請先選擇大分類」；4. 選「分類」與「序列」後輸出類型分兩組、各有子標題；5. 選「項目對」後「序列」「生成」與它們的輸出類型仍在 | E1、E2、E9、E10       |
| 三組選擇             | 手機 390  | 同上                                                     | 已載入         | 1. 三個框直向堆疊、佔滿卡片內容寬；2. chip 自動換行，不出現橫向捲動                                                                                                                                                                                                                         | E1、E2                |
| 操作列               | 桌面 1470 | `#state-step1`、`#state-step2`                           | 第一步／第二步 | 1. 第一步只有「取消」（左）與「下一步」（右），沒有「上一步」；2. 第一步條件未全過時「下一步」停用、Tab 到它按 Enter 沒反應；3. 第二步右側依序「上一步」「下一步」，「下一步」停用                                                                                                          | E15                   |
| 操作列               | 手機 390  | 同上                                                     | 同上           | 1. 「取消」仍在左；2. 按鈕不超出操作列，空間不夠時換行                                                                                                                                                                                                                                      | 無                    |
| 第二步骨架           | 桌面 1470 | `#state-step2`                                           | 第二步         | 1. 卡片只有標題「標記設定檔」，卡片內沒有任何設定欄位或預覽；2. 點「上一步」回到第一步，名稱、檔案列、欄位用途、三組選擇都在                                                                                                                                                                | E15                   |
| 第二步骨架           | 手機 390  | 同上                                                     | 同上           | 1. 卡片標題在進度指示之下；2. 「上一步」可點                                                                                                                                                                                                                                                | E15                   |
| 預覽視窗             | 桌面 1470 | `task-management/task-new#modal-dataset-preview`         | 開啟           | 1. 視窗寬約 1280、置中；2. 標題「資料集預覽」與關閉鈕分在兩端；3. 內容是第一筆的 JSON，長字串換行、沒有橫向捲軸；4. 點視窗外面會關                                                                                                                                                          | 無                    |
| 預覽視窗             | 手機 390  | 同上                                                     | 開啟           | 1. 視窗幾乎佔滿寬度；2. 內容在視窗內上下捲                                                                                                                                                                                                                                                  | 無                    |
| 離開確認             | 桌面 1470 | `task-management/task-new#modal-leave-confirm`           | 開啟           | 1. 填了名稱後關閉新增任務頁籤，出現「離開此頁面？」而不是瀏覽器原生提示；2. 「繼續編輯」「離開」靠右、「離開」在最右且是破壞性樣式；3. 焦點在「繼續編輯」；4. 什麼都沒填就關頁籤，直接關掉                                                                                                  | E14                   |
| 離開確認             | 手機 390  | 同上                                                     | 開啟           | 1. 視窗寬度不超出畫面；2. 兩顆按鈕都看得到                                                                                                                                                                                                                                                  | E14                   |
| 點取消→確認          | 桌面 1470 | `task-management/task-new#modal-leave-confirm`           | 開啟           | 1. 填了任務名稱後點操作列左側的「取消」，出現同一個「離開此頁面？」視窗；2. 選「繼續編輯」留在原處、名稱還在，焦點回到「取消」；3. 選「離開」落在任務列表，頁籤列上沒有新增任務頁籤；4. 什麼都沒填就點「取消」，不跳確認、直接落在任務列表                                                  | E14                   |
| 點取消→確認          | 手機 390  | 同上                                                     | 開啟           | 1. 「取消」在操作列左側、可點；2. 視窗寬度不超出畫面，兩顆按鈕都看得到                                                                                                                                                                                                                      | E14                   |
| 切回頁籤             | 桌面 1470 | 無（07-02 行為）                                         | 切回           | 1. 填了名稱、上傳檔案、選了用途後點側欄「儀表板」，沒有確認視窗；2. 點回新增任務頁籤，沒有骨架，名稱、檔案列、用途、清單標題、三組選擇與目前步驟都還在；3. 從任務列表再點「新增任務」，頁籤列上仍只有一個新增任務                                                                           | E14                   |
| 頁籤內無權限         | 桌面 1470 | 無（07-03 Q1 不做 prototype）                            | 已開頁籤失權   | 1. 內容區只有一張卡片：標題「無法開啟新增任務」、說明、返回鈕；2. 頁首、進度指示、表單與操作列都不見；3. 關掉頁籤不跳確認                                                                                                                                                                   | E17                   |
| 頁籤內無權限         | 手機 390  | 同上                                                     | 同上           | 1. 卡片佔滿內容寬；2. 返回鈕可點                                                                                                                                                                                                                                                            | E17                   |
| 任務列表的擋下說明   | 桌面 1470 | `task-management/task-list#state-default` 的頁首下方位置 | 被帶回         | 1. 直接打開新增任務網址被帶回任務列表，頁首下方、工具列之上有一個資訊框「無權限建立任務」；2. 頁籤列上沒有新增任務頁籤；3. 重新整理後說明不再出現                                                                                                                                           | E8                    |
| 任務列表的擋下說明   | 手機 390  | 同上                                                     | 被帶回         | 1. 說明框在頁首之下、寬度不超出內容區                                                                                                                                                                                                                                                       | E8                    |
| 整頁骨架與載入失敗   | 桌面 1470 | 無                                                       | 載入中／失敗   | 1. 載入中看不到進度指示與操作列，只有頁首與一張卡片的骨架；2. 讀取失敗時頁首下方是一個面板，有標題、說明與「重試」，沒有表單                                                                                                                                                                | 無；clarification Q17 |
| 整頁骨架與載入失敗   | 手機 390  | 無                                                       | 同上           | 1. 骨架卡片佔滿內容寬；2. 「重試」可點                                                                                                                                                                                                                                                      | 無                    |

### 已核可例外

E1–E14 對應 [#759 Ready gate 對照紀錄](https://github.com/label-suite/label-suite/issues/759#issuecomment-7622856848) 的落差編號，結論「以規格為準」；文案與時機依 [#759 決議留言](https://github.com/label-suite/label-suite/issues/759#issuecomment-7626507412)。

| #   | 與原型的差異                                                                                     | 依據                                                             |
| :-- | :----------------------------------------------------------------------------------------------- | :--------------------------------------------------------------- |
| E1  | 拿掉外層標題「任務類型」與「請選擇任務類型」                                                     | 落差 1；規格 Q2、S184                                            |
| E2  | 輸出類型標題不寫「（可多選）」                                                                   | 落差 2；規格 Q3                                                  |
| E3  | 「標記清單預覽」與「對話串欄位」移到表格下方；清單標題下拉留在資料列來源列                       | 落差 3；規格 Q1                                                  |
| E4  | 真的檢查 UTF-8，逐檔擋下並指名檔案                                                               | 落差 4；規格 Q6、S181；決議第 11 條                              |
| E5  | 少於 2 筆擋下並說明                                                                              | 落差 5；規格 Q9、S180                                            |
| E6  | 沒選輸入類型不能離開第一步，並說明                                                               | 落差 6；規格 Q4、S179                                            |
| E7  | 「下一步」停用時，資料條件的說明即時出現在欄位下方與頁首，頁首只列第一個；名稱與輸出類型不出紅字 | 落差 7；規格 Q22；決議第 1 條                                    |
| E8  | 被帶回任務列表時顯示「無權限建立任務」                                                           | 落差 8；規格 S03、Q18                                            |
| E9  | 選「項目對」時不隱藏序列與生成                                                                   | 落差 9：原型多出的過濾規則不實作                                 |
| E10 | 大分類不加英文括註                                                                               | 落差 10                                                          |
| E11 | 點檔案列本身也開預覽                                                                             | 落差 11；規格 §上傳資料集 第 5 條                                |
| E12 | 取消對話串提議後，移除全部檔案再上傳仍不預填                                                     | 落差 12；規格 S49                                                |
| E13 | 「欄位不一致」拆成兩句：追加檔案欄位不同、換來源後取不出紀錄                                     | 落差 13；決議第 2 條                                             |
| E14 | 切回頁籤時還原第一步；關閉頁籤用本頁的「離開此頁面？」，不是瀏覽器原生提示；點側欄不跳確認       | 落差 14；規格 Q23；決議第 4、5 條                                |
| E15 | 第二步只有骨架：卡片只有標題、「下一步」停用                                                     | 決議第 7 條                                                      |
| E16 | 英文主標題寫 `New Task`（原型 `New task`）                                                       | 規格 07-02 §頁籤的標題 英文頁面名稱（Q20）；任務列表已用同一做法 |
| E17 | 已開頁籤失權時顯示頁籤內無權限畫面「無法開啟新增任務」                                           | 決議第 6 條；07-02 §權限或資料失效                               |

原型與規格之間沒有其他未經核可的差異被寫進本份；本份新提出、原型沒有的畫面（Web Worker 讀取狀態、被擋下的檔案說明的格式、頁籤內無權限的說明與返回、載入失敗面板）由 clarification Q14–Q17 定案，依據見文末「clarification 決議」，沒有放進已核可例外。

## clarification 決議

本份原列的七題待決，已由 `clarification.md` Q12–Q18（2026-12-12）定案，下表只寫落在畫面的哪裡。本份沒有未決問題。

| 原題                 | clarification | 決議                                                                                       | 落在本份                                                                                        |
| :------------------- | :------------ | :----------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- |
| 「取消」             | Q12           | 本單接上「取消」，和關閉頁籤共用同一個確認對話；S61、S62、S65 移進本次                     | 「進入、離開與返回」、「工作頁籤的行為」、「操作列」、「離開確認視窗」、版面對照「點取消→確認」 |
| 關閉瀏覽器分頁       | Q13           | 用 `beforeunload`，和 F5 一起交 #762，本單不做                                             | 本單不登記 `beforeunload`                                                                       |
| Web Worker 讀取狀態  | Q14           | 照本份的讀取狀態與文案                                                                     | 「Web Worker 的讀取狀態」、文案表                                                               |
| 擋下說明加檔名       | Q15           | 「不支援此格式」「檔案超過 200 MB 上限」前面加「「{檔名}」：」                             | 文案表                                                                                          |
| 頁籤內無權限文案     | Q16           | 說明比照任務列表 `denied.description`，返回鈕「回任務列表」                                | 「畫面狀態」無權限列、文案表                                                                    |
| 載入失敗面板         | Q17           | 「新增任務載入失敗」「請重試或稍後再開啟新增任務。」「重試」                               | 「畫面狀態」error 列、文案表                                                                    |
| 頁首說明的範圍與時機 | Q18           | 被擋下的檔案只在檔案列下方說明；資料條件的說明在至少一個檔案讀完、且沒有檔案在讀取時才出現 | 「頁首說明與欄位下方的說明」                                                                    |
