# UI Design

規格 03-03 任務詳情的第二張子卡：設定分頁的外框（五個區塊的導覽、一次只顯示一個區塊、`section` 網址參數）、每個區塊「編輯」入口的三種呈現、一次只編一個區塊與未儲存保護、儲存前的影響確認、「基本資料」與「標記設定」兩個區塊的檢視與編輯，以及設定分頁自己的載入失敗（S49）與審核員直連（S53 的設定那一半）。「標記說明」「抽樣設定」「審核設定」三個區塊的內容屬 #766，本次只畫導覽項、標題列與入口狀態。

畫面長相以 `design/prototype/pages/task-management/task-detail.panels/settings.html`、`task-detail.html`（對話框 `:2033`–`:2075`、字串 `:2186`–`:2277` 與英文 `:2859`–`:2950`、設定邏輯 `:7273`–`:7660`、`:8629`–`:8870`、`:9030`–`:9070`）、`task-detail.config.js`、`task-config.engine.js` 為準（main `0dcf1c01`）；元件與狀態以 `design/system/` 為準。`task-detail.html` **不是凍結頁**；`task-config.engine.js` 與凍結頁 `task-new.html` 共用，#1093 第 15–18 條因此不改原型。

依據與限制：

- **Ready gate 的裁定有拘束力**：[#764 Ready gate 對照紀錄](https://github.com/label-suite/label-suite/issues/764)（維護者 2026-12-16，題 5–8、預設 8–12、預設 20、落差表 22 列，已由 #1092 寫回規格 Q63–Q71；預設 11 只記在 issue）、「缺的畫面已核准」（畫面 4 儲存前的影響確認，逐字文案），以及 2026-12-17「最後一個條件已成立」留言列給 clarification 定字面的 11 項（本份「文案」節逐項提案）。
- **資料來源依 `api-contract.md`**：operationId、欄位與錯誤碼字面以 `api-contract.md`（C1–C7，依 clarification Q1、Q9、Q17 定案）為準；system-design §端點一覽與權限檢查點為對照，不一致時回修本份。
- **clarification 已決（2026-12-17，Q1、Q6、Q9、Q15）**：資料集依 #762 Q1 不在平台上，檔案清單、預覽、追加、移除與讀資料的標記預覽交 #737（Q1），基本資料資料集寫 `—`、不畫空清單，標記預覽用範例文本；專案負責人的「編輯任務設定」格被關掉時比照審核員不出現「編輯」（Q6）；過時的儲存與途中狀態改變各有自己的訊息（Q9）。各項偏離列在「待維護者確認」，由維護者覆核。
- 不改 `design/prototype/`、`design/system/tokens/`、`docs/specs/`。

## Prototype 對照

| 畫面                           | prototype 來源（視圖 ID 取自 `design/system/handoff/manifest.json`，省略前綴 `task-management/task-detail`）                                                                                                      | 規格編號                                                                | 說明                                                                                    |
| :----------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| 設定分頁外框與區塊導覽         | `#tab-settings`、`#param-section-basic`／`-labeling`／`-guideline`／`-sampling`／`-review`：`settings.html:1`–`:5`；樣式 `task-detail.html:950`–`:966`；導覽 `:9030`–`:9070`；網址 `SETTINGS_SECTIONS`（`:5256`） | 03-03 §設定分頁的區塊導覽與編輯 第 1–10 條、§網址 第 5、6 條；S78–S84   | 版面基準                                                                                |
| 「編輯」入口的三種呈現         | `#role-project-leader`、`#role-reviewer`、`#param-status`：`settings.html:6`–`:15`、`:110`–`:119`；`task-detail.html:7300`–`:7322`、`:8639`–`:8680`                                                               | 03-03 §誰能編輯 表、第 11 條、Q9；S53、S85、S86、S156                   | 版面基準；唯讀原因的字面與位置見 W6、W7                                                 |
| 未儲存確認對話框               | `task-detail.html:2033`–`:2042`（`settingsLeaveModal`）                                                                                                                                                           | 03-03 第 12–18 條、Q63、Q64；S87–S90                                    | 版面基準；字面統一「區塊」（文案第 3 項）                                               |
| 儲存前的影響確認               | `#modal-save-impact`：`task-detail.html:2056`–`:2075`、`:7440`–`:7500`                                                                                                                                            | 03-03 第 20 條、Q20、Q65；S92；**核准畫面 4**                           | 版面與文案以核准畫面 4 為準；沒有值會被重設時見 W11                                     |
| 儲存中、儲存失敗、途中狀態改變 | `#sim-settings-save-error`、`#sim-settings-save-status-changed`：`task-detail.html:7615`–`:7645`                                                                                                                  | 03-03 第 19 條；S91                                                     | 行為基準；過時的儲存原型沒有（W14）                                                     |
| 基本資料（檢視）               | `#param-section-basic`：`settings.html:16`–`:45`；值 `task-detail.html:8855`–`:8870`                                                                                                                              | 03-03 §基本資料 第 1–3 條；S93、S94                                     | 版面基準；「任務類型」值的格式見 W9                                                     |
| 基本資料（編輯）               | `#param-section-basic` 按「編輯」：`settings.html:47`–`:105`                                                                                                                                                      | 03-03 §基本資料 第 4–13 條、第 21 條、Q68、Q69；S95–S101                | 名稱與三組選擇是版面基準；資料集、欄位角色表與對話串確認區因資料不在平台而不同（W2–W4） |
| 標記設定（檢視）               | `#param-section-labeling`：`settings.html:110`–`:133`；摘要 `task-detail.html:8785`–`:8848`、`task-detail.config.js:221`–`:271`                                                                                   | 03-03 §標記設定 第 1–13 條、Q19、Q66、Q70；S102–S107、S149              | 版面基準；摘要格式與空值見 W9、W10                                                      |
| 標記設定（編輯）               | `#param-section-labeling` 按「編輯」：`settings.html:135`–`:185`；`task-config.engine.js:3723`–`:3737`（有輸出類型時設定與預覽並排、工具卡在下）、`:5024`–`:5290`；窄螢幕 `task-detail.html:1846`–`:1858`         | 03-03 §標記設定 第 14–30 條、Q26、Q70、Q71；S108–S115、S147、S152、S153 | 版面基準；與原型不同處見 E1–E4、W5、W12、W13、W15                                       |
| 設定分頁載入失敗               | `#state-panel-load-failed`（`task-detail.html:4825`–`:4862`）                                                                                                                                                     | 03-03 §載入中 第 1、4、5 條、Q5；S49                                    | 沿用 #763 已實作的分頁錯誤外框                                                          |
| 三個 #766 區塊                 | `#param-section-guideline`、`#param-section-sampling`、`#param-section-review`                                                                                                                                    | 03-03 §標記說明、§抽樣設定、§審核設定（#766）                           | 本次只畫導覽項與標題列（W1）                                                            |

## 頁面與路由

| 路由                                                                                                    | 頁面                                                                                                                                                                              | 對應的規格                                                                                                                                                                         | 需要的角色                                                                                                                                                                                                                                                               |
| :------------------------------------------------------------------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/task-management/task-detail?task_id=<任務編號>&tab=settings[&section=<區塊>]`（**沿用**，不新增路由） | `TaskDetailPage`（沿用，`pages/task-management-task-detail/`）；設定分頁的內容由 `features/task-management/task-detail/settings/` 的 `SettingsTab` 取代 #763 的 `TabNotAvailable` | 03-03 §調整任務設定（設定分頁的區塊導覽與編輯、基本資料、標記設定）、§網址與畫面狀態同步 第 5、6 條與補充、§載入中 第 1、4、5 條、§不同螢幕寬度的呈現；07-02 §未儲存保護 第 4–6 條 | 系統角色：平台成員或系統管理員（不隱含任務角色）。任務成員身分：生效中的**專案負責人**（看與編，編輯另依 `viewer.canEditSettings` 與任務狀態）或**審核員**（只看）；多角色取聯集。只有標記員、或「檢視任務詳情」格關掉 → 沿用 #763 的帶回任務列表；沒有生效角色 → 找不到 |

路由 `handle` 沿用 #763：頁籤種類 `taskDetail`，同一性為完整檢視狀態。**改變的只有一件**：頁籤從「宣告會回報未儲存、恆為沒有」改成**真的回報**——設定分頁有一個區塊在編輯狀態而且內容和存檔不同時回報有未儲存變更（07-02 §未儲存保護 第 4 條；SA 待決 12、M4）。瀏覽器標題不變。

### 進入、離開與返回

依 `docs/specs/03-task-management/index.mdx` §Logic Flow：設定分頁在 P3 任務詳情之內，本次**沒有新的頁面節點或連線**；分段五第 1 條（麵包屑 → P1）在有未儲存變更時多一次頁內確認，不改去處。

| 情境                                           | Logic Flow／規格                       | 畫面行為                                                                                                                                 |
| :--------------------------------------------- | :------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| 從分頁列切到「設定」                           | 03-03 §六個分頁 第 3 條；§網址 第 4 條 | 沿用外殼：加入歷史紀錄寫 `tab=settings`；停在網址的 `section`，沒有或不認得就停在「基本資料」                                            |
| 用帶 `section` 的網址直接開                    | 03-03 第 6、7 條；分段四               | 先走 #763 的進入判定；`200` 後停在那個區塊；不認得的值以**取代**的方式拿掉、停在基本資料（S82）；審核員直連照常進入、整個分頁唯讀（S53） |
| 切區塊                                         | 第 2、5、6 條                          | 以**取代**的方式寫 `section`（`basic` 是預設、不寫；與原型 `syncUrlToViewState` 一致，只有切分頁留歷史）；有未儲存變更時先問（見下）     |
| 從設定切到別的分頁                             | 第 8 條；S83                           | 外殼寫新的 `tab` 時**一併拿掉 `section`**（外殼目前原樣保留其他參數，本次要在 `tidyTaskDetailSearch` 加這一條，見元件樹）                |
| 有未儲存變更時切區塊、切分頁、按「取消」       | 第 14–17 條、Q63、Q64；S87–S90         | 頁內確認對話框；繼續編輯或 `Esc` → 留在原處、網址不變、焦點回到「取消」；放棄變更 → 照原本的動作走，焦點依第 16 條                       |
| 有未儲存變更時點麵包屑「任務管理」（站內離開） | 第 14 條、Q63；分段五第 1 條           | 同一個頁內對話框；放棄變更後前往任務列表（沿用 #763 的頁籤開啟規則）                                                                     |
| 有未儲存變更時關掉這個工作頁籤                 | 第 14 條；07-02 §未儲存保護 第 4–6 條  | 外殼呼叫本頁登記的確認（`registerUnsavedConfirm`，task-new 已用），開同一個頁內對話框；放棄才關                                          |
| 有未儲存變更時重新整理或關瀏覽器分頁           | 第 14 條                               | 只在有未儲存變更時登記 `beforeunload`，文字由瀏覽器決定；確認後內容不保留                                                                |
| 有未儲存變更時點側欄或切到別的工作頁籤         | 第 14 條                               | 不問；切回時編輯狀態與內容原樣還在（編輯內容放在以工作頁籤為鍵的 feature 層 store，見「狀態管理」）                                      |
| 儲存成功                                       | 第 11、19 條                           | 回到檢視狀態、顯示新內容、成功通知；焦點移到這個區塊的「編輯」                                                                           |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`
- **已先改好**（本次工作樹，與 ui-design 分開提交）；實作後由實作角色依程式校正。Logic Flow 節點與連線不變。

| 節                                           | 異動     | 摘要                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| :------------------------------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §路由 任務詳情列                             | 修改     | `handle` 的「宣告會回報未儲存，本頁目前沒有可編輯的內容」改成設定分頁有區塊在編輯且改過時回報、關頁籤以頁內對話框問；網址加設定分頁認領的 `section`（`basic` 預設不寫；`labeling`、`guideline`、`sampling`、`review`；切區塊取代、無效值取代拿掉、切到別的分頁時拿掉）；「其餘五個分頁」改成設定分頁的導覽與兩個區塊的檢視編輯、三個區塊的暫時說明、資料集與預覽的暫時狀態，其餘**四個**分頁維持暫時說明；規格欄加 03-03 §調整任務設定 的三個小節與 07-02 §未儲存保護 |
| §頁面與功能元件 `TaskDetailPage` 列          | 修改     | `TabNotAvailable` 改為四個分頁共用；加 `settings/` 的元件與 hook（見本份元件樹）；生成的 hook 加 `getTaskSettingsDetail`、`getTaskSettingsOptions`、`createTaskBasicInfoImpact`、`updateTaskBasicInfo`、`updateTaskLabelConfig`（取自 system-design，字面以 `api-contract.md` 為準）與 `getTaskCreationOptions`；namespace 加 `taskNew`（沿用的設定欄位與錯誤字面）；頁面層加 `useTaskDetailUnsaved`                                                                  |
| §已知限制 「任務詳情的五個分頁與推進操作」列 | 修改     | 改成「其餘分頁」：設定分頁的三個區塊只有標題列與暫時說明（#766）；資料集檔案清單、換資料集與帶資料的標記預覽還沒有，基本資料的資料集只寫 `—` 與一句說明（#737）                                                                                                                                                                                                                                                                                                       |
| §決策紀錄                                    | 新增一列 | 2026-12-17，排在最上：規劃設定分頁；理由是規格 03-03 §調整任務設定 前三個小節落地、Logic Flow 沒有新連線；規劃，待實作後依程式校正                                                                                                                                                                                                                                                                                                                                    |

「前端骨架」節不動：沒有新的 HTTP 邊界、mock 做法或原語；元件展示頁不加節（本次新元件都是 feature 內的業務元件）。

## 元件樹

位置依 F1：本次的業務元件放 `features/task-management/task-detail/settings/`（與 `overview/` 同層的流程子目錄）。**沿用 `task-new/` 的元件一律原地匯入**（同一個 feature 內可以互相匯入，F1），不複製、不搬移；其中仍綁著新增任務 store 的，本次拆出受控版本（值與 onChange 由呼叫端給），新增任務改成包它，行為不變。共用元件（F5）只用 `frontend/src/components/` 既有的，本次**不新建共用元件**。

```text
TaskDetailPage                         pages/task-management-task-detail/task-detail-page.tsx（沿用）
├─ useTaskDetailUnsaved                新建，放 pages/task-management-task-detail/use-task-detail-unsaved.ts：
│                                      讀設定編輯 store 的未儲存旗標 → reportUnsaved、registerUnsavedConfirm、
│                                      有未儲存時才登記 beforeunload、攔站內離開（麵包屑）改走頁內對話框
└─ TaskDetailView                      features/task-management/task-detail/task-detail-view.tsx（沿用，修改）：
   │                                   設定分頁畫 SettingsTab；切分頁前先問設定編輯 store（有未儲存 → 開對話框）
   ├─ use-task-detail-params.ts        沿用，修改：tab 不是 settings 時拿掉 section（S83）
   └─ TabPanelFrame                    沿用 features/task-management/task-detail/tab-panel-frame.tsx
      ├─ TabLoadError                  card.md、button.md：沿用 features/task-management/task-detail/tab-load-error.tsx（S49）
      ├─ TabNotAvailable               card.md：沿用 tab-not-available.tsx（只剩四個分頁用）
      └─ SettingsTab                   新建 settings/settings-tab.tsx：讀設定、版面兩欄（窄螢幕上下）
         ├─ SettingsSkeleton           skeleton.md：沿用 frontend/src/components/ui/skeleton.tsx；新建 settings/settings-skeleton.tsx
         │                             （五條導覽骨架＋一張卡片骨架，貼合載入後尺寸，UXC-08）
         ├─ SettingsSectionNav         設計系統無（原型 .settings-nav-item 是本頁專屬的直向區塊導覽，不是 content-tabs.md 的橫向分頁列）；
         │                             新建 settings/settings-section-nav.tsx：role=tablist、aria-orientation 直向（窄螢幕橫向）、roving tabindex、
         │                             上下（窄螢幕左右）方向鍵與 Home／End、選中項捲進畫面
         ├─ 播報區                      新建於 settings-section-nav.tsx 同檔：視覺隱藏的 role=status，「已切換到〈區塊〉」
         └─ SettingsSectionCard        card.md：沿用 frontend/src/components/ui/card.tsx；新建 settings/settings-section-card.tsx：
            │                          role=tabpanel、標題 h2、標題列右側的動作區
            ├─ SectionActions          新建 settings/section-actions.tsx：
            │  ├─「編輯」               button.md：沿用 frontend/src/components/ui/button.tsx，ghost＋使用處 text-primary、size sm（W8）
            │  ├─ 唯讀原因              設計系統無；同檔一行文字，以 aria-describedby 綁到停用的「編輯」（W6、W7）
            │  ├─「取消」               button.md：沿用 button.tsx，outline
            │  └─「儲存」               button.md：沿用 button.tsx，cta；送出中用既有 loading（spinner.md：沿用 button.tsx 的 loading）
            ├─ SectionSaveError        設計系統無（原型 .inline-error）；沿用 frontend/src/components/field-error.tsx 的樣式與 role=alert，
            │                          新建 settings/section-save-error.tsx（失敗、過時兩種訊息，放在卡片內容最下方）
            ├─ BasicInfoSection        新建 settings/basic-info/basic-info-section.tsx
            │  ├─ BasicInfoView        新建 settings/basic-info/basic-info-view.tsx：六列定義清單（設計系統無，原型 .kv-dl）；
            │  │                       必填紅星沿用 task-new 的必填標記寫法
            │  └─ BasicInfoEditor      新建 settings/basic-info/basic-info-editor.tsx
            │     ├─ TaskNameField     input.md：沿用 features/task-management/task-new/task-name-field.tsx（含字數計數）
            │     ├─ DatasetSummaryField 新建 settings/basic-info/dataset-summary-field.tsx：唯讀的 `—` 與說明（W2、U2，#737 落地後換成
            │     │                    task-new/dataset/dataset-field.tsx 的上傳區與檔案列）
            │     ├─ FieldRoleList     data-table.md：沿用 frontend/src/components/ui/data-table.tsx；角色選單沿用 list-toolbar.md 的
            │     │                    NativeSelect（frontend/src/components/ui/list-toolbar.tsx）；新建 settings/basic-info/field-role-list.tsx：
            │     │                    一個欄位一列（欄名、角色），沒有資料列（W3）
            │     ├─ 對話串確認區        toggle-switch.md：沿用 frontend/src/components/ui/switch.tsx；沿用
            │     │                    features/task-management/task-new/field-preview/dialogue-fields.tsx 的開關與標籤，
            │     │                    對應改唯讀文字（W4），擴充一個 readOnlyMapping prop，不另寫一份
            │     ├─ 三組選擇            chip.md：沿用 frontend/src/components/ui/chip.tsx；沿用
            │     │                    features/task-management/task-new/output-selection/output-selection.tsx，拆出受控的 OutputSelectionFields
            │     │                    （值與 onChange 由呼叫端給），新增任務的 OutputSelection 改成包它
            │     └─ 欄位錯誤            沿用 frontend/src/components/field-error.tsx（設計系統無對應規格，input.md 的錯誤狀態）
            ├─ LabelSettingsSection    新建 settings/label-settings/label-settings-section.tsx
            │  ├─ LabelSettingsView    新建 settings/label-settings/label-settings-view.tsx：「設定檔」「標記類型」兩列＋每個輸出類型一列摘要
            │  │  ├─ SettingsSummary   新建 settings/label-settings/settings-summary.ts（純函式，依輸出類型的設定欄位宣告產生摘要，Hard Rule 5）
            │  │  └─ LabelTreeList     設計系統無；新建 settings/label-settings/label-tree-list.tsx：縮排清單、一節點一列、
            │  │                       沒有任何控制項（S105、S106）
            │  └─ LabelSettingsEditor  新建 settings/label-settings/label-settings-editor.tsx
            │     ├─ 版面               沿用 features/task-management/task-new/label-config/label-config-workspace.tsx（設定左、預覽右；窄時上下）
            │     ├─ 設定面板            accordion.md：沿用 frontend/src/components/ui/accordion.tsx；沿用
            │     │                    task-new/label-config/settings/label-settings-panel.tsx（含 tooltip.md、color-dot.md、input.md 的既有用法）
            │     ├─ 項目對名稱卡        沿用 task-new/label-config/settings/item-pair-names-card.tsx（S153）
            │     ├─ 標記預覽            沿用 task-new/label-config/preview/label-preview-panel.tsx，record 給 null（範例文本，W5）；
            │     │                    上方一行說明（文案表）
            │     └─ ConfigApplyCard   card.md：沿用 card.tsx；新建 settings/label-settings/config-apply-card.tsx：
            │        │                 邊打邊檢查、「套用」只回填、文字區沒有儲存（與新增任務「按儲存才檢查」是不同的概念，不擴充 ConfigToolsCard）
            │        ├─ TemplateRow    button.md：沿用 task-new/label-config/config-tools/template-row.tsx（每種已選輸出類型一顆＋上傳，E1）
            │        ├─ 寫法切換         button.md：沿用 task-new/label-config/config-tools/config-format-buttons.tsx，
            │        │                 擴充可見的鎖定說明（W12）
            │        ├─ 文字區           input.md：沿用 frontend/src/components/ui/textarea.tsx
            │        ├─ 錯誤列           alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（error，Lucide CircleAlert）；
            │        │                 字面沿用 task-new/label-config/config-tools/config-error-text.ts，「第一步」改「基本資料」（文案第 6 項）
            │        └─「套用」          button.md：沿用 button.tsx，outline
            ├─ SectionNotAvailable     card.md 內文；新建 settings/section-not-available.tsx（三個 #766 區塊共用一句，W1）
            ├─ SettingsLeaveDialog     modal.md：沿用 frontend/src/components/ui/dialog.tsx；新建 settings/settings-leave-dialog.tsx
            │                          （比照 task-new/leave-confirm-dialog.tsx 的結構，字面與焦點規則不同，不共用）
            └─ SaveImpactDialog        modal.md：沿用 dialog.tsx；表格 data-table.md：沿用 data-table.tsx；新建 settings/save-impact-dialog.tsx
```

其他新檔（非元件）：`settings/use-settings-section.ts`（`section` 的讀寫與整理）、`settings/use-task-settings.ts`（包生成的設定讀取 hook）、`settings/settings-edit-store.ts`（見「狀態管理」）、`settings/use-section-editor.ts`（一次只編一個區塊、是否改過、放棄後的焦點去處）、`settings/edit-access.ts`（由 `viewer`、`status` 推導每個區塊的「編輯」呈現，純函式）、`settings/impact-plan.ts`（由草稿與存檔推導影響確認要列的值，純函式；計算規則依 clarification Q4：只重設抽樣筆數，由後端 `plan_resets` 一處計算，前端不自己算）。通知沿用 `features/app-shell` 的 `showToast`（toast.md：沿用 `frontend/src/components/ui/toast.tsx`，`placement: "bottom-end"`）。

## 資料來源

| 區塊                                                                                                                                             | operationId                                                                                                                                                                                                  | 快取鍵／失效時機                                                                                                                                   |
| :----------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| 「編輯」入口、角色、任務狀態                                                                                                                     | `getTask`（沿用：`viewer.roles`、`viewer.canEditSettings`、`status`）                                                                                                                                        | 生成的 `getGetTaskQueryKey(taskId)`；儲存成功或回「狀態已改變」後失效重讀                                                                          |
| 設定分頁全部內容（名稱、建立者、建立時間、最近更新時間、三組選擇、欄位角色、清單標題、對話串欄位、設定內容含項目對名稱、設定檔檔名、`revision`） | `getTaskSettingsDetail`（`GET /api/v1/tasks/{taskId}/task-settings-detail`，看 `task.detail.view`）；**不帶資料集筆數**（clarification Q2）                                                                  | 生成的鍵；切到設定分頁時讀、切回這個工作頁籤時重讀（同 #763 的檢查鍵）；**有區塊在編輯狀態時不以重讀覆蓋草稿**；儲存成功以回應的新設定直接寫回快取 |
| 三組選擇的選項、輸出類型的設定欄位宣告、範本、上限                                                                                               | `getTaskSettingsOptions`（`GET /api/v1/tasks/{taskId}/task-settings-options`，看 `task.detail.view`，不看「新增任務」格；clarification Q7）                                                                  | 生成的鍵；不隨設定儲存失效                                                                                                                         |
| 儲存「基本資料」                                                                                                                                 | `updateTaskBasicInfo`（`PUT …/task-basic-info`，帶 `revision`；有重設項時帶 `acknowledgeResets: true`）                                                                                                      | 成功：以回應寫回設定快取並失效 `getTask`；不做樂觀更新                                                                                             |
| 儲存「標記設定」                                                                                                                                 | `updateTaskLabelConfig`（`PUT …/task-label-config`，帶 `revision` 與設定檔檔名）                                                                                                                             | 同上                                                                                                                                               |
| 影響確認「目前／儲存後」的值                                                                                                                     | `createTaskBasicInfoImpact`（`POST …/task-basic-info-impacts`，試算不寫入、同樣比對 `revision`）；改了任務類型（三組選擇任一）時按「儲存」先呼叫它，回的重設項就是表格的列（clarification Q4：只有抽樣筆數） | 不快取；每次按「儲存」重算                                                                                                                         |
| 三個 #766 區塊                                                                                                                                   | 無（不送請求）                                                                                                                                                                                               | —                                                                                                                                                  |

查詢設定沿用 #763：回焦不重讀；`403`／`404` 不重試，交給頁面層的既有處理（帶回或無權限、找不到）。設定讀取本身失敗（非失去權限）→ 只有設定分頁顯示錯誤與「重試」（S49）。

### 網址狀態

| 參數      | 值                                                                                               | 預設（不寫） | 寫入方式                 | 無效值                                                                     |
| :-------- | :----------------------------------------------------------------------------------------------- | :----------- | :----------------------- | :------------------------------------------------------------------------- |
| `section` | `basic`、`labeling`、`guideline`、`sampling`、`review`（與原型 `SETTINGS_SECTIONS` 同一組 slug） | `basic`      | 切區塊以**取代**的方式寫 | 以取代的方式拿掉，停在基本資料（S82）；`tab` 不是 `settings` 時拿掉（S83） |

網址只放座標：編輯中的內容、檔名、設定文字都不進網址（§網址 警示框）。

### 狀態管理

| 狀態                                                                                 | 放哪裡                                                                                                                                                                                                                                             |
| :----------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 任務、角色、可做操作；設定內容；建立選項                                             | TanStack Query                                                                                                                                                                                                                                     |
| 目前分頁、目前區塊                                                                   | 網址                                                                                                                                                                                                                                               |
| 哪個區塊在編輯、編輯中的草稿、文字區內容與「已套用」與否、上傳的設定檔名（未儲存前） | **feature 層的 store** `settings/settings-edit-store.ts`，以「工作頁籤＋任務編號」為鍵：切側欄或別的工作頁籤時頁面會卸載，規格要求切回時內容還在（第 14 條）；儲存成功、放棄變更、關掉頁籤時清掉；不寫進瀏覽器保存，重新整理就沒有（由瀏覽器先問） |
| 對話框開關、播報字                                                                   | 元件 local state                                                                                                                                                                                                                                   |
| 通知                                                                                 | `features/app-shell` 的通知 store（既有）                                                                                                                                                                                                          |

**不需要全域 store**：唯一跨頁面元件的狀態（是否有未儲存變更）由上面那個 feature 層 store 提供給頁面層的 `useTaskDetailUnsaved`，與新增任務的 `task-new-draft-store` 同一種做法。

## 畫面狀態

| 狀態              | 呈現                                                                                                                                                                                                                                                                         |
| :---------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading           | **第一次切到設定**（設定讀取還沒回來）：分頁外框內是 `SettingsSkeleton`（導覽位置五條骨架、右邊一張卡片骨架，高度貼合基本資料檢視），`aria-busy`，讀螢幕聽到一次「載入中」；不是空白也不是「尚無資料」。**切回頁籤重讀**：保留上次內容直到回來。區塊之間切換不讀取、不出骨架 |
| error（設定分頁） | 設定讀取失敗（非失去權限）：沿用 #763 的 `TabLoadError`——「這個分頁載入失敗」「其他分頁仍然可以使用。重試會重新載入整個頁面。」「重試」；標頭與分頁列留著（S49、S50）                                                                                                        |
| error（儲存）     | 見下方「儲存的狀態」                                                                                                                                                                                                                                                         |
| empty             | 設定分頁沒有「空狀態」：每個區塊都有內容。沒有值的格子照實寫 `—`（W10）；一個輸出類型都沒選時標記設定只有兩列（S149）；三個 #766 區塊是暫時說明（W1），不是空狀態                                                                                                            |
| 無權限（403）     | 設定讀取或儲存遇 `403 PERMISSION_DENIED`（`isAccessLoss`）：交給頁面層既有的處理——這個頁籤已顯示過任務，所以內容區換成 #763 的無權限畫面、頁籤標 blocked，**不給重試**；編輯中的草稿一併清掉（不留可能是別人看不到的內容）                                                   |
| 欄位被遮蔽        | 不適用：設定讀取沒有依角色遮蔽的欄位（審核員看得到全部檢視內容，SA §角色與權限）。資料集的檔案清單不是被遮蔽而是**不在平台上**：檢視寫 `—`、編輯寫 `—` 與一句說明（W2、U2），不顯示空白清單、不寫「沒有檔案」                                                                |
| 表單驗證          | 按「儲存」才驗證（UXC-04），每個有問題的欄位下方各自一行錯誤（`aria-describedby`、`aria-invalid`），焦點移到第一個有問題的欄位；開始修改就清掉那一行（UXC-05）。設定文字區例外：依規格第 20 條**邊打邊檢查**（停手後檢查一次），錯誤列在文字區下方                           |
| 送出中            | 見下方「儲存的狀態」                                                                                                                                                                                                                                                         |

### 「編輯」入口

依 `edit-access.ts` 由 `viewer` 與 `status` 推導，每個區塊一個結果：

| 條件                                           | 基本資料、標記設定                                          | 標記說明                                             | 抽樣設定、審核設定                   |
| :--------------------------------------------- | :---------------------------------------------------------- | :--------------------------------------------------- | :----------------------------------- |
| 角色含專案負責人、`canEditSettings` 為真、草稿 | 「編輯」可用                                                | 「編輯」停用＋「這個區塊尚未開放」（W1，SA 待決 10） | 同左                                 |
| 同上、等待 IAA 確認                            | 「編輯」停用＋「任務已離開草稿狀態」                        | 同「草稿」那一格（W1）                               | 「編輯」停用＋「任務已離開草稿狀態」 |
| 同上、試標中、正式標記中、已完成               | 「編輯」停用＋「任務已離開草稿狀態」（S86）                 | 同左                                                 | 同左                                 |
| 角色含專案負責人、`canEditSettings` 為假       | **不出現**，寫「你沒有編輯任務設定的權限」（W7，SA 待決 6） | 同左                                                 | 同左                                 |
| 只有審核員                                     | **不出現**，寫「只有專案負責人能編輯」（S85、預設 11；W6）  | 同左                                                 | 同左                                 |

停用的「編輯」用 `aria-disabled`（保留在 Tab 順序裡、讀得到原因），不是 `disabled`。另一個區塊在編輯狀態時，其他區塊不需要另外鎖「編輯」：切區塊本身就會先問（第 14 條）。

### 儲存的狀態

| 狀態                                                                                                                | 呈現                                                                                                                                                                                                          |
| :------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 送出中                                                                                                              | 「儲存」換成「儲存中…」（Button `loading`，按不下也觸發不了，UXC-06）；「取消」與這個區塊的欄位 `aria-disabled`；導覽與分頁列照常可點，點了先問（第 14 條）                                                   |
| 成功                                                                                                                | 回到檢視、顯示新內容；success 通知「基本資料已更新」或「標記設定已更新」；焦點移到這個區塊的「編輯」；設定與 `getTask` 失效重讀                                                                               |
| 失敗（`500`、斷線）                                                                                                 | 留在編輯、內容不動；卡片內容最下方一行 `role="alert"`：「儲存失敗，變更都沒有生效。內容還在，可以再按一次「儲存」。」；「儲存」恢復可按（同原型 `#sim-settings-save-error`）                                  |
| 驗證被平台擋下（`400 TASK_SETTINGS_INVALID`）                                                                       | 留在編輯；能對到欄位的放在欄位下方，對不到的放在卡片最下方那一行；字面同前端檢查                                                                                                                              |
| 途中狀態改變（`409 TASK_NOT_DRAFT`）                                                                                | 同原型 `#sim-settings-save-status-changed`：回到檢視、這次的內容不保留；error 通知「任務已經不是草稿，這個區塊不能再改，這次的變更沒有儲存。」（只能手動關，UXC-07）；重讀 `getTask` 後「編輯」變停用並寫原因 |
| 內容已過時（`409 TASK_SETTINGS_CONFLICT`；同一任務在別的頁籤或別人先存了）                                          | **原型沒有**（W14，SA 待決 9）：留在編輯、內容保留；卡片最下方一行 `role="alert"`「這個區塊在你編輯時已經被更新，這次的變更沒有儲存。請按「取消」放棄變更，再重新編輯。」；「儲存」停用直到放棄變更           |
| 影響確認尚未確認（`409 TASK_SETTINGS_RESET_UNCONFIRMED`；試算之後設定又變了，這次儲存會重設的值比使用者確認過的多） | 留在編輯、內容保留；重新呼叫 `createTaskBasicInfoImpact` 試算，再跳一次影響確認（新的「目前／儲存後」）；使用者確認後帶新的 `acknowledgeResets` 再儲存（clarification P1、Q4）                                |
| 內容太大（`413 TASK_SETTINGS_REQUEST_TOO_LARGE`；body 超過 2 MiB）                                                  | 留在編輯、內容保留；卡片最下方一行 `role="alert"`「設定內容太大，無法儲存。請縮減內容後再按一次「儲存」。」；「儲存」恢復可按（文案第 12 項，**待維護者確認**，clarification P1）                             |

### 影響確認（S92，核准畫面 4）

改了任務類型（大分類、輸入類型、輸出類型任一組；資料集的更換交 #737，本次不會觸發）後按「儲存」，前端檢查都通過之後才開；只改名稱、欄位角色、對話串或標記設定不開（Q65）。

- 有值會被重設：標題、說明、三欄表格（設定／目前／儲存後，只列會被重設的列）、「取消」「儲存並重設」，**逐字照核准畫面 4**。
- 沒有值會被重設：W11 的提案（照樣問，換一組字面、不畫表格）。
- 「取消」→ 回到編輯、內容都在，焦點回到「儲存」；「儲存並重設」→ 進入送出中。對話框 `role="alertdialog"`，開啟時焦點在「取消」。

### 測試集答案不外露（Hard Rule 6）

- 標記員到不了這個分頁（#763 的進入判定）；載入中的骨架不含任何內容。
- 標記預覽與清單標題不取用途是 Output 的欄位（S115）；本次預覽只有範例文本，沒有任何資料集內容。
- 欄位角色表只列欄名與用途，沒有資料值。
- 錯誤訊息不回送使用者送來的值或檔名以外的內容；設定檔錯誤只說位置與原因。網址只放 `tab`、`section` 座標。

## 版面與控制項對照

斷點依 `design/system/brand.md`：手機 `max-width: 767px`、桌面 `min-width: 768px`；標記設定編輯沿用新增任務的頁面斷點 1100（W15）。驗收寬度用規格 §不同螢幕寬度的呈現 的 **1440、768、375**。原型視圖省略前綴 `task-management/task-detail`；重現參數都加 `task_id=T001&tab=settings`，括號內另寫。淺色與深色都要比。

| 區塊             | 視窗寬度 | 原型視圖                                                          | 畫面狀態           | 可驗證的預期                                                                                                                                                                                                                                                                                                      | 例外        |
| :--------------- | :------- | :---------------------------------------------------------------- | :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------- |
| 區塊導覽         | 1440     | `#param-section-basic`（`task_role=project_leader`）              | 已載入             | 導覽在卡片**左側**、直向五項依序基本資料、標記設定、標記說明、抽樣設定、審核設定，文字置中；選中項是主色淡底加主色字、字重較粗；右邊只有一張卡片（S78）                                                                                                                                                           | W16         |
| 區塊導覽         | 1440     | 同上                                                              | 切區塊             | 焦點在導覽上按下方向鍵移到下一項並切換、`End` 到審核設定、`Home` 回基本資料；焦點不跳進卡片；網址 `section` 跟著換、不多一筆歷史（S79–S81）                                                                                                                                                                       | 無          |
| 區塊導覽         | 768      | 同上                                                              | 已載入             | 導覽仍在左側直向；卡片寬度不撐出橫向捲動                                                                                                                                                                                                                                                                          | 無          |
| 區塊導覽         | 375      | 同上                                                              | 已載入             | 導覽在卡片**上方**、單列橫排、可左右捲，選中項捲進畫面；頁面 `scrollWidth` 等於視窗寬（S84）                                                                                                                                                                                                                      | 無          |
| 卡片標題列       | 1440     | `#param-section-basic`（`task_role=project_leader&status=draft`） | 檢視               | 標題「基本資料」靠左、「編輯」靠右同一列；「編輯」是文字鈕（無框、主色字）；檢視與編輯兩種狀態卡片外觀相同，沒有徽章或彩色提示框（第 10 條）                                                                                                                                                                      | W8          |
| 卡片標題列       | 1440     | 同上按「編輯」                                                    | 編輯               | 右側換成「取消」「儲存」，「儲存」在最右；「取消」外框鈕、「儲存」實心 CTA 色                                                                                                                                                                                                                                     | 無          |
| 卡片標題列       | 1440     | `#param-status`（`status=official_running`）                      | 唯讀（專案負責人） | 「編輯」在原位、停用；它**左邊**同一列一行「任務已離開草稿狀態」（S86）；標題下方沒有另一行提示                                                                                                                                                                                                                   | W6          |
| 卡片標題列       | 1440     | `#role-reviewer`                                                  | 唯讀（審核員）     | 五個區塊都沒有「編輯」；標題列右側一行「只有專案負責人能編輯」；Tab 走不到任何編輯控制（S85）                                                                                                                                                                                                                     | W6          |
| 卡片標題列       | 1440     | `#param-status`（`status=waiting_iaa_confirmation`）              | 唯讀               | 基本資料、標記設定、抽樣、審核四個區塊的「編輯」停用並寫「任務已離開草稿狀態」                                                                                                                                                                                                                                    | W1          |
| 卡片標題列       | 375      | `#param-section-basic`                                            | 編輯               | 標題一列、按鈕可換到下一列靠右；「取消」「儲存」同一列不重疊                                                                                                                                                                                                                                                      | 無          |
| 基本資料（檢視） | 1440     | `#param-section-basic`                                            | 檢視               | 六列依序任務名稱、任務類型、資料集、建立者、建立時間、最近更新時間；標籤欄在左（固定寬）、值在右，列與列之間細分隔線；前三列標籤旁有紅色 `*`（S94）；資料集一列沒有檔名，值是 `—`（筆數沒有來源，U2；有來源後是「{n} 筆」，S93）                                                                                  | W9          |
| 基本資料（檢視） | 375      | 同上                                                              | 檢視               | 標籤欄與值欄仍左右兩欄，長值在值欄內換行，不撐出橫向捲動                                                                                                                                                                                                                                                          | 無          |
| 基本資料（編輯） | 1440     | 同上按「編輯」                                                    | 編輯               | 由上而下：任務名稱（輸入框下方右側「n / 100」）、資料集（`—` 與一句說明，**沒有上傳區與檔案列**）、欄位角色表（一列一欄位、只有欄名與角色選單）、任務類型三組（三個外框群組依序大分類、輸入類型、輸出類型）；三組反映存著的選擇（S97）                                                                            | W2、W3      |
| 基本資料（編輯） | 1440     | 對話串任務（T013）                                                | 編輯               | 三組選擇上方出現對話串確認區：開關開著、文字／發言者／發言編號的對應以文字顯示、和存著的一致（S98 完整驗收，Q16）；關掉開關後對應收起；沒存過對應的任務沒有這一區（S99 partial：本單驗這一半，「資料裡偵測不到對話串」那一半交 #737，Q16）                                                                        | W4          |
| 基本資料（編輯） | 1440     | 清空名稱後按「儲存」                                              | 驗證錯誤           | 不送出；名稱欄下方紅字錯誤、焦點在名稱欄；開始打字就收掉                                                                                                                                                                                                                                                          | 無          |
| 基本資料（編輯） | 375      | 同上                                                              | 編輯               | 所有欄位單欄滿寬；欄位角色表在自己的框內可左右捲；三組選擇的 chip 換行不溢出                                                                                                                                                                                                                                      | 無          |
| 標記設定（檢視） | 1440     | `#param-section-labeling`（T003）                                 | 檢視               | 第一列「設定檔」、第二列「標記類型」，之後每個輸出類型一列（列名是輸出類型名稱）；有必填欄位的輸出類型列名旁有紅 `*`（Q66）；階層標籤是縮排清單、一節點一列、中間層也有一列，沒有任何展開或勾選控制（S105、S106）                                                                                                 | W9          |
| 標記設定（檢視） | 1440     | 同上（T001）                                                      | 檢視               | 平的標籤清單在摘要裡以逗號串起來（S107）；沒上傳過設定檔時「設定檔」是 `—`（S104）                                                                                                                                                                                                                                | W9、W10     |
| 標記設定（編輯） | 1440     | 同上按「編輯」                                                    | 編輯               | 上半部兩欄：左「標記設定」（每個輸出類型一個可收合面板）、右「標記預覽」，上緣對齊；預覽上方一行範例文本的說明；下半部一張工具卡：第一列範本鈕（**每個已選輸出類型一顆**）與「上傳設定檔（YAML / JSON）」、分隔線、「Code」與 YAML／JSON 兩顆切換、文字區、右下「套用」；文字區附近**沒有**「儲存」（S112、S113） | E1、W5、W17 |
| 標記設定（編輯） | 1440     | 同上，文字區打錯                                                  | 檢查不過           | 停手後文字區下方出現錯誤列、「套用」停用、左側設定不變（S108）；改對後錯誤列收起、「套用」可按（S109）                                                                                                                                                                                                            | E4          |
| 標記設定（編輯） | 1440     | 同上，文字區改過未處理                                            | 切換鎖住           | YAML／JSON 兩顆停用樣式，下方一行說明為何不能切換（S152）                                                                                                                                                                                                                                                         | W12         |
| 標記設定（編輯） | 768      | 同上                                                              | 編輯               | 設定在上、預覽在下（單欄）；工具卡在最下；不撐出橫向捲動                                                                                                                                                                                                                                                          | W15         |
| 標記設定（編輯） | 375      | 同上                                                              | 編輯               | 同 768 的上下順序（第 9 條、落差 20）；文字區滿寬；範本鈕換行                                                                                                                                                                                                                                                     | 無          |
| 未儲存確認       | 1440     | `#param-section-basic` 改名稱後點導覽「抽樣設定」                 | 對話框             | 置中對話框：標題、一句說明、右下「取消」（外框）與「放棄變更」（實心紅）；開啟時焦點在「取消」；`Esc` 關閉後焦點回到卡片的「取消」、仍在基本資料、網址不變（S87、S88）                                                                                                                                            | 無          |
| 未儲存確認       | 375      | 同上                                                              | 對話框             | 對話框左右留邊、文字換行；兩顆按鈕同一列或上下排都不溢出                                                                                                                                                                                                                                                          | 無          |
| 影響確認         | 1440     | `#modal-save-impact`                                              | 對話框             | 標題「儲存會重設抽樣設定」、說明一段、三欄表（設定／目前／儲存後）只列會被重設的列、右下「取消」（外框）與「儲存並重設」（實心 CTA）                                                                                                                                                                              | 無          |
| 影響確認         | 375      | 同上                                                              | 對話框             | 表格在對話框內不溢出，長值換行                                                                                                                                                                                                                                                                                    | 無          |
| 儲存中、失敗     | 1440     | `#sim-settings-save-error`                                        | 失敗               | 「儲存」先顯示「儲存中…」且按不下；失敗後留在編輯、卡片最下方一行紅字訊息、內容沒變                                                                                                                                                                                                                               | 無          |
| 途中狀態改變     | 1440     | `#sim-settings-save-status-changed`                               | 失敗               | 回到檢視；右下角錯誤通知要手動關；「編輯」停用並寫原因                                                                                                                                                                                                                                                            | 無          |
| 三個 #766 區塊   | 1440     | `#param-section-sampling`                                         | 已載入             | 卡片只有標題列（「編輯」依上表）與一句「這個區塊尚未開放，其他區塊可以照常使用。」，沒有欄位                                                                                                                                                                                                                      | W1          |
| 設定分頁載入失敗 | 1440     | `#state-panel-load-failed`                                        | error              | 只有分頁內容區是錯誤卡；標頭與分頁列在；沒有導覽                                                                                                                                                                                                                                                                  | 無          |

### 控制項變體與底色

對照依 `design/system/components/button.md` §與前端 `Button` 變體的對照。停用一律用前端 `Button` 的停用樣式（底 `--color-slate-50`、框 `--color-border`、字 `--color-ink-muted`），同 #763。

| 控制項                   | 原型 class（出處）                                                              | 前端變體                                         | 底色 token                                                | 例外 |
| :----------------------- | :------------------------------------------------------------------------------ | :----------------------------------------------- | :-------------------------------------------------------- | :--- |
| 「編輯」                 | `.btn.btn-link`（`settings.html:9`、`:114`；樣式 `task-detail.html:199`）       | `ghost`＋使用處 `text-primary`，`sm`             | 透明；字 `--color-primary-strong`                         | W8   |
| 卡片標題列「取消」       | `.btn.btn-secondary`（`settings.html:10`、`:115`）                              | `outline`                                        | `--color-white`（`bg-card`）、框 `--color-primary-border` | 無   |
| 卡片標題列「儲存」       | `.btn.btn-primary`（`settings.html:11`、`:116`）                                | `cta`                                            | `--color-cta`                                             | 無   |
| 未儲存確認「取消」       | `.btn.btn-secondary`（`task-detail.html:2038`）                                 | `outline`                                        | 同上                                                      | 無   |
| 未儲存確認「放棄變更」   | `.btn.btn-danger`（`task-detail.html:2039`）                                    | `destructive`                                    | `--color-error`                                           | 無   |
| 影響確認「取消」         | `.btn.btn-secondary`（`task-detail.html:2073`）                                 | `outline`                                        | 同上                                                      | 無   |
| 影響確認「儲存並重設」   | `.btn.btn-primary`（`task-detail.html:2074`）                                   | `cta`                                            | `--color-cta`                                             | 無   |
| 範本鈕、「上傳設定檔」   | `.template-btn`（`settings.html:149`–`:150`，範本鈕由引擎畫進 `#templateBtns`） | `neutral-outline`＋`xs`、全圓角（沿用 task-new） | `--color-white`、框 `--color-border`                      | 無   |
| 「YAML」「JSON」         | `.btn.btn-ghost`（`settings.html:166`–`:167`）                                  | `ghost`＋`xs`（沿用 task-new）                   | 透明                                                      | 無   |
| 「套用」                 | `.btn.btn-secondary`（`settings.html:176`）                                     | `outline`                                        | `--color-white`、框 `--color-primary-border`              | 無   |
| 設定分頁載入失敗「重試」 | `.btn.btn-secondary`（`task-detail.html:4843`）                                 | `outline`（沿用 #763）                           | 同上                                                      | 無   |

區塊導覽項不是 `Button` 變體：原型 `.settings-nav-item`（`task-detail.html:952`、`:954`），未選透明底、`--color-ink-muted` 字（原型 `--color-ink-muted`），選中 `--color-primary-soft-bg` 底、`--color-primary-strong` 字。

### 已核可例外

| 編號 | 區塊                                 | 與原型的差異                                                                                                       | 依據                                                                                 |
| :--- | :----------------------------------- | :----------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------- |
| E1   | 標記設定（編輯）範本鈕               | 原型只在「實體辨識＋關係識別」時出一顆 ABSA 範本（`task-config.engine.js:5024`–`:5061`）；前端每個已選輸出類型一顆 | 規格 03-03 §標記設定 第 18 條、Q71；S113；#764 2026-12-17 留言 第 1 點               |
| E2   | 標記設定（編輯）套用範本後按「取消」 | 原型套用範本不算改過，「取消」直接丟掉；前端算改過，「取消」先問                                                   | 規格 03-03 第 14 條、Q63；#764 2026-12-17 留言 第 2 點                               |
| E3   | 設定文字區少了輸出類型               | 原型不含 `outputs` 的內容照樣顯示套用成功；前端錯誤列顯示、「套用」停用、不得送出                                  | 規格 03-03 §標記設定 第 27 條、S147；#764 2026-12-17 留言 第 3 點                    |
| E4   | 上傳設定檔                           | 原型上傳後不檢查、「套用」直接可按；前端上傳後同樣邊打邊檢查，套用前「儲存」被擋                                   | 規格 03-03 §標記設定 第 20–26 條；#764 2026-12-17 留言 第 4 點（提示的字面另見 W13） |
| E5   | 未儲存時關工作頁籤、點麵包屑、點側欄 | 原型關頁籤沒有頁內對話框、站內離開與點側欄都是瀏覽器原生提示；前端關頁籤與麵包屑用頁內對話框，點側欄不問並保留內容 | 規格 03-03 第 14 條、Q63；#764 2026-12-17 留言 第 5 點                               |
| E6   | 切分頁觸發的放棄變更                 | 原型確認後焦點掉到 `<body>`；前端焦點落在目的分頁                                                                  | 規格 03-03 第 16 條、Q64；#764 2026-12-17 留言 第 6 點                               |
| E7   | 儲存基本資料（畫面上看不到）         | 原型儲存時推導並寫入單一任務類型；前端不推導、不送                                                                 | 規格 03-03 第 24 條、Q67、S155；#764 2026-12-17 留言 第 7 點                         |

### 待維護者確認

下列與原型的差異由主 session 依維護者 2026-12-16 晚間「全部依照建議處理」的授權，在 `clarification.md`（2026-12-17）裁定；**維護者尚未覆核**，所以仍留在本表而不進「已核可例外」。不擋合併，PR 本文與 issue 留言列出。裁定依據的題號寫在裁定者欄。

| 編號 | 區塊                                             | 與原型的差異                                                                                                                                                                                                       | 偏離原型的理由                                                                                                                               | 裁定者與日期                               |
| :--- | :----------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------- |
| W1   | 標記說明、抽樣設定、審核設定                     | 原型三個區塊有完整內容與可用的「編輯」；前端只有標題列、依角色與狀態的「編輯」入口（草稿時也停用並寫「這個區塊尚未開放」）與一句暫時說明                                                                           | 內容屬 #766；做出可按但沒有內容的「編輯」等於假功能。S156 只能驗入口的一半，另一半移交 #766；S157 整條 moved → #766（U1）                    | 主 session 依授權（Q10），待維護者確認     |
| W2   | 基本資料（編輯）資料集                           | 原型有上傳區、檔案列（檔名、大小、預覽、移除）；前端檢視與編輯都寫 `—`，編輯另有一句說明                                                                                                                           | 平台沒有資料集檔案（#762 Q1），畫檔案列只能顯示假資料或空清單；S95、S96、S154 與 S92 的資料集那一半移交 #737（U2）                           | 主 session 依授權（Q1），待維護者確認      |
| W3   | 基本資料（編輯）欄位角色表                       | 原型每欄有型別徽章與前 2 筆資料；前端只有欄名與角色選單，沒有資料列與資料列來源列                                                                                                                                  | 沒有資料可顯示；角色仍可改，才能把輸入類型改成項目對（需要恰好兩個 Input）；缺值檢查移交 #737（U3）                                          | 主 session 依授權（Q1、Q5），待維護者確認  |
| W4   | 基本資料（編輯）對話串確認區                     | 原型的對應是可改的選單；前端開關可切、對應以唯讀文字顯示                                                                                                                                                           | 對應的選項來自資料偵測，資料不在平台上；開關與「沒有」的儲存（S100、S101）照做（U4）                                                         | 主 session 依授權（Q1、Q16），待維護者確認 |
| W5   | 標記設定（編輯）標記預覽                         | 原型預覽讀資料集第一筆；前端用新增任務「還沒有資料集」時的範例文本，上方一行說明                                                                                                                                   | 資料不在平台上；範例文本是讀得懂的句子、不是佔位字串，也不含任何資料內容（S115）。S114 的「一則一列」移交 #737（U5）                         | 主 session 依授權（Q1），待維護者確認      |
| W6   | 「編輯」旁的唯讀原因                             | 原型在標題下方另起一行「任務已離開草稿狀態，無法再編輯〈區塊〉。」；前端在「編輯」左邊同一列只寫「任務已離開草稿狀態」，審核員那句也放同一位置                                                                     | 規格 §誰能編輯 表寫「旁邊寫唯讀原因『任務已離開草稿狀態』」；同一位置讓兩種唯讀一眼可比（文案第 2 項、U6）                                   | 主 session 依授權（Q15），待維護者確認     |
| W7   | 「編輯任務設定」格被關掉的專案負責人             | 原型沒有這種情況；前端比照審核員不出現「編輯」，寫「你沒有編輯任務設定的權限」                                                                                                                                     | 規格沒寫（SA 待決 6）；寫「只有專案負責人能編輯」對專案負責人是錯的（U7）                                                                    | 主 session 依授權（Q15），待維護者確認     |
| W8   | 「編輯」的按鈕樣式                               | 原型 `.btn-link`：透明、無框、主色字、hover 底線；前端 `ghost`＋`text-primary`，hover 換主色淡底                                                                                                                   | `button.md` 沒有 `.btn-link` 的對照，前端 `Button` 沒有連結變體；不為一頁加共用變體（U8）                                                    | 主 session 依授權（Q17），待維護者確認     |
| W9   | 檢視狀態的值與摘要格式                           | 原型「任務類型」「標記類型」都只把輸出類型以「 + 」串起；摘要是原始值；前端「任務類型」寫三組、「標記類型」寫輸出類型、摘要依設定欄位宣告的種類轉成讀得懂的值                                                      | 規格「任務類型」是三組選擇（§基本資料 第 8 條）；文案第 7 項、Hard Rule 5（U9）                                                              | 主 session 依授權（Q15），待維護者確認     |
| W10  | 沒有值的格子                                     | 原型「設定檔」沒值寫 `—`、「標記類型」沒值寫 `-`；前端一律 `—`，讀螢幕另有「沒有上傳設定檔」                                                                                                                       | 規格「是空的」；空白會像載入壞掉，`—` 與 #763 概覽的空值一致（文案第 8 項、U10）                                                             | 主 session 依授權（Q15），待維護者確認     |
| W11  | 影響確認：沒有值會被重設                         | 原型照樣用「以下設定會改回…：」的字面、表格隱藏；前端換一組字面、不畫表格                                                                                                                                          | 核准畫面 4 預設至少一列；說「以下」卻沒有下文是錯的（文案第 9 項、U11）                                                                      | 主 session 依授權（Q15），待維護者確認     |
| W12  | 寫法切換被鎖住                                   | 原型按了沒反應、沒有停用樣式與說明；前端兩顆停用樣式＋一行可見說明                                                                                                                                                 | 第 19 條要鎖；鎖住卻不說明會被當成壞掉（文案第 10 項、U12）                                                                                  | 主 session 依授權（Q15），待維護者確認     |
| W13  | 上傳設定檔與範本載入後的提示、沒套用就儲存的提示 | 原型「設定檔已載入，請按「儲存」套用」「請先套用 Code 的修改再儲存。」；前端改成先「套用」再「儲存」的字面                                                                                                         | 原型的提示照做會被第 26 條擋下（文案第 11 項、U13）                                                                                          | 主 session 依授權（Q15），待維護者確認     |
| W14  | 內容已過時的儲存                                 | 原型沒有這種情況；前端留在編輯、寫出訊息、停用「儲存」直到放棄                                                                                                                                                     | 規格只定全有或全無；不提示會讓後存的人默默蓋掉別人（SA 待決 9、文案第 4 項、U14）                                                            | 主 session 依授權（Q15），待維護者確認     |
| W15  | 768 寬的標記設定編輯                             | 原型 768 仍是兩欄；前端沿用新增任務的 1100 頁面斷點，768 時上下排                                                                                                                                                  | 768 寬扣掉側欄與區塊導覽後每欄不到 200px，設定與預覽都會擠壓；沿用既有 `LabelConfigWorkspace` 的斷點（brand.md 允許 1100 為頁面斷點）（U15） | 主 session 依授權（Q17），待維護者確認     |
| W16  | 沒有 token 的間距與字級                          | 原型導覽欄與內容間距 28px、列間距 10px、導覽字 14px、區塊標題 16px、標籤 12px、說明字 `--color-text-soft`；前端用 `--space-lg`、`--space-sm`、`--text-caption`、`--text-body`、`--text-label`、`--color-ink-muted` | tokens.css 沒有 28、10；`--color-text-soft` 已標為前端不得使用（#427）（U16）                                                                | 主 session 依授權（Q17），待維護者確認     |
| W17  | 文字區標題                                       | 原型「CODE」；前端「Code」                                                                                                                                                                                         | 沿用新增任務已實作的字面與樣式（大寫由樣式處理）（U17）                                                                                      | 主 session 依授權（Q15），待維護者確認     |

## 文案

namespace：設定分頁新增的字面放 `taskDetail` 的 `settings.*`；沿用新增任務的欄位、選項、錯誤字面直接讀 `taskNew`（同一個 feature，不複製）。中文用「你」、日期時間 `YYYY-MM-DD HH:mm`（使用者時區）、數字千分位逗號（brand.md）。「狀態」欄：**原型**＝原型逐字；**核准**＝Ready gate 逐字核准；**沿用**＝前端已實作的字面；**待維護者確認**＝本份提案，由 clarification 定案。

### Ready gate 交給 clarification 的 11 項

| # | 項目 | 原型現況 | 規格或裁定 | 處理 | 理由 |
| :--- | :--- | :--- | :--- | :--- |
| E1 範本按鈕 | 只在「實體辨識＋關係識別」出一顆 ABSA 範本 | 規格第 18 條、Q71 | 不做 | 共用引擎牽動凍結頁 `task-new.html`（#1093 第 15–18 條「不做」） |
| E2 套用範本後取消 | 套用範本不算改過 | 規格第 14 條、Q63 | 不做 | 同 E1，共用引擎 |
| E3 設定文字區少輸出類型 | 照樣顯示套用成功 | 規格第 27 條、S147 | 不做 | 同 E1，共用引擎 |
| E4 上傳設定檔 | 上傳後不檢查 | 規格第 20–26 條 | 不做 | 同 E1，共用引擎 |
| E5 關頁籤與站內離開 | 無頁內對話框、原生提示 | Q63 | 不做 | 靜態多頁原型做不到工作頁籤與頁內對話框 |
| E6 切分頁放棄後的焦點 | 焦點掉到 `<body>` | 規格第 16 條、Q64 | 做 | 只改 `task-detail.html` 的 `setTabByRole`，不動共用引擎 |
| E7 儲存基本資料不推導單一任務類型 | 原型寫入推導出的單一任務類型 | 規格第 24 條、Q67、S155 | 不做 | 原型的標記結果與匯出分頁仍讀推導的單一任務類型；#770 建這兩個分頁時再回頭改 |
| W1 三個 #766 區塊只有入口 | 完整內容與可用「編輯」 | #766 | 不做 | 暫時狀態只在前端，#766 落地後移除 |
| W2 資料集檔案列 | 上傳區、檔案列 | #762 Q1、#737 | 不做 | 暫時狀態，#737 落地後移除 |
| W3 欄位角色表資料列 | 型別徽章與前 2 筆資料 | #737 | 不做 | 同 W2 |
| W4 對話串對應唯讀 | 可改的選單 | #737 | 不做 | 同 W2 |
| W5 標記預覽範例文本 | 讀資料集第一筆 | #737 | 不做 | 同 W2 |
| W6 唯讀原因的位置與字面 | 標題下方另起一行 | 規格 §誰能編輯 表 | 做 | 原型改成「編輯」左邊同列「任務已離開草稿狀態」 |
| W7 專案負責人「編輯任務設定」格被關掉 | 無此情況 | clarification Q6 | 做 | 加一個專案負責人變體，該格關閉：不出現「編輯」，寫「你沒有編輯任務設定的權限」 |
| W8 「編輯」按鈕樣式 | `.btn-link` | clarification Q17 | 不做 | 前端刻意用 `ghost`＋`text-primary`，沿用共用元件 |
| W9 檢視的值與摘要格式 | 任務類型、標記類型只串輸出類型；摘要為原始值 | 規格 §基本資料 第 8 條、Q15 | 做 | 原型改成任務類型寫三組、標記類型寫輸出類型、摘要依欄位宣告轉成讀得懂的值 |
| W10 空值 | 設定檔 `—`、標記類型 `-` | clarification Q15 | 做 | 原型統一 `—` |
| W11 影響確認：沒有值會被重設 | 照用「以下設定會改回…：」、表格隱藏 | clarification Q4、Q15 | 做 | 原型改成不畫表格的字面（文案第 9 項） |
| W12 寫法切換被鎖住 | 按了沒反應 | 規格第 19 條 | 做 | 原型加停用樣式與一行說明 |
| W13 上傳與範本載入後的提示 | 「請按「儲存」套用」等 | 規格第 26 條 | 做（不含共用引擎的部分） | 字面改成先「套用」再「儲存」；牽動共用引擎的部分同 E4 不做 |
| W14 內容已過時的儲存 | 無此情況 | clarification Q9 | 做 | 現有儲存模擬開關加一個 `conflict` 值，顯示過時訊息（文案第 4 項），「儲存」停用直到放棄 |
| W15 768 寬的標記設定編輯 | 兩欄 | clarification Q17 | 不做 | 前端沿用 1100 頁面斷點 |
| W16 沒有 token 的間距與字級 | 28px、10px 等 | clarification Q17 | 不做 | tokens.css 沒有對應值，前端取最接近的 token |
| W17 文字區標題 | 「CODE」 | clarification Q15 | 不做 | 前端沿用「Code」，差異極小 |

## 待決問題

| #   | 問題                                                                                                                                                                                 | 對應                          | 建議                          |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------- | :---------------------------- |
| U1  | 三個 #766 區塊本次只畫入口：草稿時「編輯」也停用並寫「這個區塊尚未開放」；S156 只驗入口那一半、另一半 partial 移交 #766；S157 整條 moved → #766                                      | SA 待決 10；W1                | 已決（clarification Q10）     |
| U2  | 基本資料的資料集本次不顯示檔案；S95、S96、S154 與 S92 的資料集那一半移交 #737。筆數：依 clarification Q2 **不帶**（沒有經過驗證的來源），檢視與編輯都寫 `—` 與說明，與 #763 概覽一致 | SA 待決 1、2；M1、M7；W2      | 已決（clarification Q1、Q2）  |
| U3  | 欄位角色表沒有資料列但角色可改；缺值檢查移交 #737；資料列來源與清單標題本次不顯示、不可改                                                                                            | SA 待決 5；W3                 | 已決（clarification Q5）      |
| U4  | 對話串確認區開關可切、對應唯讀                                                                                                                                                       | W4                            | 已決（clarification Q16）     |
| U5  | 標記預覽用範例文本；S114 移交 #737                                                                                                                                                   | W5                            | 已決（clarification Q1）      |
| U6  | 唯讀原因只寫規格那一句、放在「編輯」左邊；等待 IAA 確認時其他四個區塊沿用；審核員那句同位置                                                                                          | 11 項第 2 項；W6              | 已決（clarification Q15）     |
| U7  | 「編輯任務設定」格被關掉的專案負責人：不出現「編輯」，寫「你沒有編輯任務設定的權限」                                                                                                 | SA 待決 6；W7                 | 已決（clarification Q6）      |
| U8  | 「編輯」用 `ghost`＋`text-primary`                                                                                                                                                   | W8                            | 已決（clarification Q17）     |
| U9  | 任務類型、標記類型兩列的值與摘要格式                                                                                                                                                 | 11 項第 7 項；W9              | 已決（clarification Q15）     |
| U10 | 空值一律 `—`                                                                                                                                                                         | 11 項第 8 項；W10             | 已決（clarification Q15）     |
| U11 | 沒有值會被重設時照樣問、換字面                                                                                                                                                       | 11 項第 9 項；SA 待決 23；W11 | 已決（clarification Q4、Q15） |
| U12 | 寫法切換鎖住時的可見說明                                                                                                                                                             | 11 項第 10 項；W12            | 已決（clarification Q15）     |
| U13 | 上傳、範本、沒套用就儲存的提示字面                                                                                                                                                   | 11 項第 11 項；W13            | 已決（clarification Q15）     |
| U14 | 過時的儲存被拒、留在編輯、停用「儲存」直到放棄；system-design 已設計 `revision` 核對與 `409 TASK_SETTINGS_CONFLICT`                                                                  | SA 待決 9；W14                | 已決（clarification Q9）      |
| U15 | 標記設定編輯沿用 1100 斷點                                                                                                                                                           | W15                           | 已決（clarification Q17）     |
| U16 | 沒有 token 的值取最近的 token                                                                                                                                                        | W16                           | 已決（clarification Q17）     |
| U17 | 「CODE」改「Code」                                                                                                                                                                   | W17                           | 已決（clarification Q15）     |
| U18 | 設定分頁的選項讀取看「檢視任務詳情」格，審核員與「新增任務」格被關掉的專案負責人都讀得到                                                                                             | SA 待決 7                     | 已決（clarification Q7）      |
| U19 | 07-02 S85（任務詳情頁籤回報未儲存）在本單做並驗                                                                                                                                      | SA 待決 12；M4                | 已決（clarification Q12）     |
| U20 | ~~`frontend-routes.mdx` 未依「規劃時先改」寫入~~ **已解決**：主 session 2026-12-17 授權後已寫入，見「常駐文件異動」                                                                  | 常駐文件異動                  | 已解決                        |
