# UI Design

> **狀態更正（2026-12-22）**：本文寫「待維護者確認」的項目已經裁定，結果與依據見下方「已核可例外」與「照原型修正」兩節。

規格 03-02 新增任務第三步「啟動設定」、第四步「標記說明」、按「建立任務」之後的送出與結果，以及重新整理（F5）與關閉瀏覽器分頁時的處理。路由、頁首、進度指示、操作列、工作頁籤的保留與離開確認沿用 #759（`openspec/changes/archive/2026-12-12-task-new-basics/ui-design.md`，下稱「#759 ui-design」）；第二步沿用 #760、#761 的 ui-design（`openspec/changes/archive/2026-12-12-task-new-output-settings/`、`openspec/changes/archive/2026-12-15-task-new-preview-advanced/`）。這一份只寫新增或改變的部分。

畫面長相以 `design/prototype/pages/task-management/task-new.html` 第三步（`:395`–`:443`）、第四步（`:446`–`:509`）、操作列（`:512`–`:527`）、送出（`submitTask`，`:1469`–`:1485`）與重新整理還原（`:1736`–`:1763`）為準，樣式加上 `task-config.css` 的 `.toggle-row`、`.toggle-switch`、`.field-help-tooltip`；元件與狀態以 `design/system/` 為準。`task-new.html` 是 `AGENTS.md` 名單上的凍結頁，本單不改它，也不開原型同步單。

依據與限制：

- **Ready gate 落差 1–8 以規格為準**，依據是 [#762 Ready gate 對照紀錄](https://github.com/label-suite/label-suite/issues/762#issuecomment-7754063396)（維護者 2026-12-16）。八條都登記在「已核可例外」E1–E8。
- **規格沒有逐字訂的文案與畫面規則**已由 `clarification.md`（e421f147）定案：Q1–Q8 由維護者裁定，Q9–Q14 由主 session 依維護者授權採建議。本份依 Q2–Q8、Q10–Q12、Q14 與 P1、P4–P6 回修，對照見文末「clarification 決議」。
- 與原型的差異：依據是規格條文、Ready gate 留言或維護者裁定（Q1–Q8）的列「已核可例外」；主 session 代為決定（Q14）的列「待維護者確認」；本份依 Q8、Q12 授權補寫的文案也列「待維護者確認」。
- 資料來源以 `api-contract.md` 為準：建立任務是 `createTask`（`POST /api/v1/tasks`，multipart，`Idempotency-Key` 與 `X-Expected-Account-Id` 標頭），試標比例與第四步的上限由 `getTaskCreationOptions` 新增的欄位提供（見「資料來源」）。
- 不改 `design/prototype/`、`design/system/tokens/`、`docs/specs/`。

## Prototype 對照

| 畫面                                     | prototype 來源                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 規格編號                                                                                                                                                                                                        | 說明                                                                                                                                                       |
| :--------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 第三步「啟動設定」                       | 視圖 `task-management/task-new#state-step3`：`task-new.html:395`–`:443`（`.notice-info`、`.startup-section`、`.field-label-row` 與 `.field-help-tooltip`、`#samplingValueInput`、`.toggle-row--plain` 的資料隔離）；樣式 `:87`–`:91`、`task-config.css:237`–`:248`、`:259`–`:329`；行為 `syncRunInitFromControls`（`:1285`）、`validateStep3`（`:1130`）、`revalidateCurrentStep`（`:1139`）；預填 `onChipSelectionChange`（`:1508`）、`task-config.data.js:599`–`:605` | 03-02 §啟動設定 第 1–9 條與補充條；§資料欄位「每回合抽樣筆數」「資料隔離」列；§卡控機制「每回合抽樣筆數是 0…」列；§邊界情況「第三步的筆數剛好等於…」「資料集剛好 2 筆」「選了多個大分類」；S175–S178、S185–S187 | 版面基準。總筆數寫死 10000（E1）、預填依單一任務類型（E2）、說明出不來（E9）；隱藏的抽樣分佈條（`:417`，`hidden`、`aria-hidden`）不實作，與規格第 3 條一致 |
| 第四步「標記說明」                       | 視圖 `task-management/task-new#state-step4`：`task-new.html:446`–`:509`（`.notice-info`、`.guideline-role-grid` 兩個 `.guideline-role-section`、`.upload-multi-zone`、`.guideline-list`、`.toggle-row` 的強制顯示）；樣式 `:118`–`:130`；行為 `addGuidelineFiles`（`:1327`）、`renderGuidelineList`（`:1343`）、`applyDefaultGuidelineFiles`（`:1382`）                                                                                                                 | 03-02 §標記說明 第 1–8 條與補充條；§資料欄位 第四步五列；§卡控機制 第四步四列；S189–S198                                                                                                                        | 版面基準。選輸出類型時自動放入預設附件（E3）、格式錯誤不指名且中斷同批（E5）、類型標記寫死 `Image`（E6）                                                   |
| 操作列（第三、四步）                     | `task-new.html:512`–`:527`；`showStep`（`:956`）：第四步「下一步」換成「建立任務」、拿掉右箭頭、不停用                                                                                                                                                                                                                                                                                                                                                                  | 03-02 §四個步驟 第 3、4 條；§標記說明 第 8 條；S198                                                                                                                                                             | 版面基準                                                                                                                                                   |
| 送出中與成功                             | `submitTask`（`:1469`–`:1485`）：`.btn-loading`、文字「建立中…」、成功通知「任務建立成功，正在前往任務詳情…」後前往任務詳情                                                                                                                                                                                                                                                                                                                                             | 03-02 §建立任務 第 2、4 條；S203、S205、S210                                                                                                                                                                    | 行為基準。送出中的外觀見 M1                                                                                                                                |
| 建立失敗、重送衝突、權限被收回、換了帳號 | 無（原型只有成功）                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 03-02 §建立任務 第 3、6、7 條；Q19；S201、S206、S207、S209；clarification Q6、Q8                                                                                                                                | 本份畫 wireframe（E4、E10）                                                                                                                                |
| 離開確認（第三、四步）                   | 視圖 `task-management/task-new#modal-leave-confirm`                                                                                                                                                                                                                                                                                                                                                                                                                     | 03-02 §離開這一頁與重新整理 第 1–3 條；S61–S67                                                                                                                                                                  | 沿用 #759，本單在走得完四步之後重驗 S63、S64、S66、S67                                                                                                     |
| F5 與關閉瀏覽器分頁                      | `beforeunload`（`:1716`）；還原 `restoreWizardState`（`:1736`–`:1763`）                                                                                                                                                                                                                                                                                                                                                                                                 | 03-02 §離開這一頁與重新整理 第 1、4–6 條；Q17；S68、S69、S210；clarification Q2、Q4                                                                                                                             | 行為基準。還原後字數沒更新（E7）；資料集存不下時的說明原型沒有（E11）                                                                                      |
| 頁首說明（第三步）                       | 交付包列為無法重現 `task-management/task-new#state-banner-error`（`:236`）                                                                                                                                                                                                                                                                                                                                                                                              | 03-02 §卡控機制「每回合抽樣筆數…」列；S178、S185；clarification Q3                                                                                                                                              | 即時出現（E9）                                                                                                                                             |

## 頁面與路由

| 路由                                | 頁面                                                                      | 對應的規格                                                                                                                                           | 需要的角色                                                                                                                                                                                     |
| :---------------------------------- | :------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/task-management/task-new`（不變） | `TaskNewPage`（不變）。第三、四步在同一頁，`TaskNewView` 依目前步驟換卡片 | 03-02 §啟動設定、§標記說明、§建立任務、§深色模式與動畫、§離開這一頁與重新整理 第 1–8 條；§業務流程「設定啟動條件」「建立任務」「中途離開或重新整理」 | 不變：平台成員或系統管理員，而且權限矩陣「新增任務」那一格（`task.create`）開著；後端判斷，建立與每一次重送都重看（§建立任務 第 7 條）。任務角色不適用：建立成功的那一刻建立者才成為專案負責人 |

網址狀態不變，**沒有查詢條件**：第三、四步的內容、送出狀態與重送識別都不進網址（理由同 #759 ui-design「網址上的狀態」）。

### 進入、離開與返回

依 `docs/specs/03-task-management/index.mdx` §Logic Flow 分段二、分段三與 03-02 §業務流程。

| 情境                         | Logic Flow／規格                                                                                                          | 畫面行為                                                                                                                                                                                                                                                                                                                                                           |
| :--------------------------- | :------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 第二步過關，點「下一步」     | 03-02 §業務流程「設定標記方式」主流程第 2 步                                                                              | 換成第三步卡片，捲到頁頂（減少動畫時不平滑捲動）、焦點移到卡片標題「啟動設定」（沿用 `useStepFocus`）                                                                                                                                                                                                                                                              |
| 第三步點「上一步」           | §業務流程「設定啟動條件」A2                                                                                               | 回第二步，第三步的筆數、是否手改過、資料隔離都保留                                                                                                                                                                                                                                                                                                                 |
| 第三步過關，點「下一步」     | §業務流程「設定啟動條件」主流程第 2 步                                                                                    | 換成第四步卡片，焦點移到「標記說明」標題                                                                                                                                                                                                                                                                                                                           |
| 第四步點「上一步」           | §業務流程「建立任務」A2                                                                                                   | 回第三步，兩組說明、附件、強制顯示都保留                                                                                                                                                                                                                                                                                                                           |
| 第四步點「建立任務」，成功   | 分段二第 4、5 條（P2 → D4 是 → P3）；§建立任務 第 2 條；clarification Q5                                                  | 顯示成功通知 → 清掉保留的內容（含重新整理用的保存）→ 移除新增任務頁籤 → 以 **push** 前往 `taskDetailHref(taskId)`（Q5、design D5）。外殼依開啟規則為那個網址開頁籤，新增任務頁籤換成該任務的頁籤（位置不保證原位，Q14）。任務詳情頁（#763）合併前，這個網址經「其他路徑」以取代的方式回到 `/`，再由 `RootRedirect` 導向落點儀表板（frontend-routes.mdx §已知限制） |
| 第四步點「建立任務」，失敗   | 分段二第 7 條（D4 否 → P2）；§建立任務 第 3 條；Q19                                                                       | 留在第四步，內容原封不動，操作列上方出現說明（見「建立失敗與其他四種狀態」），焦點移到說明框，「建立任務」恢復可按                                                                                                                                                                                                                                                 |
| 建立成功後按瀏覽器上一頁     | §邊界情況「建立成功之後按瀏覽器上一頁」；§離開這一頁與重新整理 第 6 條；規格 03-02 Q31；07-02 §切換頁籤與狀態還原 第 7 條 | 照工作頁籤的規則：新增任務的頁籤已不在，留在作用中的頁籤，**不回到新增任務**，新增任務不另設例外                                                                                                                                                                                                                                                                   |
| 建立成功後再點「新增任務」   | §離開這一頁與重新整理 第 5、6 條；S210（Q31 改寫的驗法）                                                                  | 保留的內容與重新整理用的保存已清掉 → 外殼新開頁籤，停在空白的第一步（#759 已做的「從別的地方進來」）                                                                                                                                                                                                                                                               |
| 點「取消」或關閉新增任務頁籤 | 分段三第 1–3 條                                                                                                           | 不變（#759）：改過東西跳「離開此頁面？」。第三、四步的任何輸入都算改過東西                                                                                                                                                                                                                                                                                         |
| 按 F5 或關閉瀏覽器分頁       | §離開這一頁與重新整理 第 1、4 條；§業務流程「中途離開或重新整理」E1；clarification Q4                                     | 改過東西時登記 `beforeunload`，由瀏覽器原生提示先問，文字由瀏覽器決定；沒改過不登記、不問                                                                                                                                                                                                                                                                          |
| F5 確認後重新載入            | §離開這一頁與重新整理 第 4 條；Q17；S68；clarification Q2                                                                 | 先畫整頁骨架，讀回保存的內容與建立選項後，停在原本那一步並回填所有已填資料（見「重新整理後的還原」）                                                                                                                                                                                                                                                               |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`
- **已先改好**（本次工作樹，與 ui-design 一同提交），並依 clarification 回修；實作後由寫那段程式的實作角色依實作校正。

| 節                                       | 異動     | 摘要                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| :--------------------------------------- | :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §路由 表格 › `/task-management/task-new` | 修改     | 保留內容加上「F5 後還原到原本那一步、含資料集，只存在這個瀏覽器分頁與這次登入、建立成功時也清；資料集存不下時其餘照常還原並說明要重新選擇」；第三步骨架換成第三步與第四步的版面、建立任務的送出與四種失敗、成功後以 push 前往任務詳情（上一頁不回到新增任務，Q31）；結尾加 F5 與關閉瀏覽器分頁的瀏覽器提示；規格欄補 §啟動設定、§標記說明、§建立任務、§深色模式與動畫、§離開這一頁與重新整理 第 1–8 條與規格 03-03；Logic Flow 補分段二第 4、5、7 條 |
| §頁面與功能元件 › `TaskNewPage`          | 修改     | `StepThreeSkeleton` 換成 `StepThreeCard`、`StepFourCard`、`guidelines/`、`useCreateTask`（帶重送識別與預期帳號）、`CreateTaskError`、`beforeunload` 與還原；生成的 hook 欄加 `createTask`                                                                                                                                                                                                                                                            |
| §已知限制                                | 修改一列 | 「新增任務的第三、四步」改成「新增任務建立成功後的落點」（任務詳情還沒有頁面）                                                                                                                                                                                                                                                                                                                                                                       |
| §決策紀錄                                | 新增一列 | 2026-12-16，排在最上                                                                                                                                                                                                                                                                                                                                                                                                                                 |

「前端骨架」節不動：沒有新的 HTTP 邊界、mock 做法或原語。

## 元件樹

位置依 F1：業務元件放 `features/task-management/task-new/`，第三步放 `startup/`，第四步放 `guidelines/`，建立任務放 `create/`（新子目錄，一個流程一個子目錄）。本單**不新增共用原語**，也不動 `frontend/src/components/`、`frontend/src/lib/`、`features/app-shell/`；`frontend/src/app/` 只有一個例外：`app-root.tsx` 在登入的帳號改變時多呼叫一次 `features/task-management` 的 `purgeTaskNewSavedDrafts(currentAccountId)`，清掉不屬於目前帳號的重新整理保存（Hard Rule 6，見 `design.md` D3），其餘不動。用到的原語（`alert`、`input`、`label`、`tooltip`、`switch`、`textarea`、`badge`、`button`、`toast`、`skeleton`、`field-error`）都已存在，用法在既有的變體與尺寸之內。

```text
TaskNewPage                                 沿用 pages/task-management-task-new/task-new-page.tsx
│                                           （修改：把 useTaskNewBeforeUnload、建立成功的去處接上）
├─ useTaskNewUnsaved                        沿用 pages/task-management-task-new/use-task-new-unsaved.ts（不改）
├─ useTaskNewBeforeUnload                   設計系統無（瀏覽器事件）：新建，放 pages/task-management-task-new/use-task-new-before-unload.ts
│                                           改過東西且還沒建立成功時才登記 beforeunload；沒改過就移除
└─ TaskNewView                              沿用 features/task-management/task-new/task-new-view.tsx（修改：第三、四步、送出）
   ├─ TaskNewSkeleton                       skeleton.md：沿用 task-new/task-new-skeleton.tsx（F5 還原讀取中也用它）
   ├─ TaskNewHeader                         沿用 task-new/task-new-header.tsx
   ├─ StepOneBlockerBanner                  alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（error 變體）；
   │                                        沿用 task-new/step-one-blocker-banner.tsx（修改：第三步、第四步也傳入第一個沒過的原因；檔名不改）
   ├─ StepIndicator                         step-indicator.md：沿用 task-new/step-indicator.tsx（第三、四步已支援）
   ├─ DatasetRestoreNotice                  alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（info 變體）；
   │                                        新建，放 task-new/dataset-restore-notice.tsx（F5 後資料集沒還原時，目前那一步卡片之上；原型沒有，E11）
   ├─ StepThreeCard（第三步）                card.md：沿用 frontend/src/components/ui/card.tsx 經 task-new/basic-info-card.tsx 的 StepCard；
   │  │                                     新建，放 task-new/startup/step-three-card.tsx（取代並刪除 task-new/step-three-skeleton.tsx）
   │  ├─ StepNotice「完成任務建立後…」      alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（info 變體，原型 `.notice-info`）；
   │  │                                     新建，放 task-new/step-notice.tsx（第三、四步共用，Lucide `CircleAlert`）
   │  └─ SamplingSection「抽樣設定」          設計系統無（原型 `.startup-section` 框）：新建，放 task-new/startup/sampling-section.tsx
   │     ├─ 標籤「每回合抽樣筆數」            沿用 frontend/src/components/ui/label.tsx（設計系統無對應規格）
   │     ├─ 說明泡泡「?」                     tooltip.md：沿用 frontend/src/components/ui/tooltip.tsx（欄位說明變體，同第二步）
   │     ├─ 筆數輸入框                        input.md：沿用 frontend/src/components/ui/input.tsx（`type="number"`、`inputmode="numeric"`）
   │     ├─ 筆數的說明                        input.md 的 `.field-error`：沿用 frontend/src/components/field-error.tsx（Q3）
   │     └─ IsolationToggleRow「資料隔離」     toggle-switch.md：沿用 frontend/src/components/ui/switch.tsx；
   │                                          列外框新建，放 task-new/toggle-row.tsx（原型 `.toggle-row` 與 `--plain` 兩種，第三、四步共用）
   ├─ StepFourCard（第四步）                 card.md：沿用 StepCard；新建，放 task-new/guidelines/step-four-card.tsx
   │  ├─ StepNotice「此步驟為選填…」         同上，沿用 task-new/step-notice.tsx
   │  ├─ GuidelineRoleSection × 2             設計系統無（原型 `.guideline-role-section` 框）：新建，放 task-new/guidelines/guideline-role-section.tsx
   │  │  │                                   （標記員、審核員各一，props 決定標題、欄位名稱與預留文字）
   │  │  ├─ 說明欄位                          input.md 的 `.input-textarea`：沿用 frontend/src/components/ui/textarea.tsx（6 列高）；
   │  │  │                                    標籤沿用 frontend/src/components/ui/label.tsx
   │  │  ├─ 說明字數超過上限的說明            input.md 的 `.field-error`：沿用 frontend/src/components/field-error.tsx（Q12）
   │  │  ├─ GuidelineDropZone                 設計系統無（原型 `.upload-multi-zone`）：新建，放 task-new/guidelines/guideline-drop-zone.tsx
   │  │  │                                    （真的 `<button>`，Enter／Space 開檔案選擇器，可拖放；隱藏的 `input[type=file]` 多選、不進 Tab 順序；
   │  │  │                                    做法同 dataset/dataset-drop-zone.tsx，不共用：文案、接受的格式與被擋下的外觀都不同）
   │  │  ├─ AttachmentRestoreNotice           alert-banner.md：沿用 alert.tsx（info 變體）；在 guideline-role-section.tsx 內（F5 後附件沒還原時）
   │  │  └─ GuidelineFileList                 設計系統無（原型 `.guideline-list`）：新建，放 task-new/guidelines/guideline-file-list.tsx
   │  │     └─ GuidelineFileRow               新建，放 task-new/guidelines/guideline-file-row.tsx
   │  │        ├─ 檔案圖示                    Lucide `File`（照原型 `makeFileSvg`）
   │  │        ├─ 檔名                        文字，過長截斷
   │  │        ├─ 類型標記                    badge.md：沿用 frontend/src/components/ui/badge.tsx（neutral，圓角 `--radius-sm`，原型 `.guideline-item-type`）
   │  │        └─ 移除鈕                      button.md：沿用 frontend/src/components/ui/button.tsx（`ghost`、只放圖示；原型 `.guideline-item-remove`，M2）
   │  └─ ForceDisplayToggleRow「開始標記前強制顯示」  toggle-switch.md：沿用 switch.tsx；列外框沿用 task-new/toggle-row.tsx（有框的那一種）
   ├─ CreateTaskError                       alert-banner.md：沿用 frontend/src/components/ui/alert.tsx（error 變體）；
   │                                        新建，放 task-new/create/create-task-error.tsx（原型沒有，見 wireframe）
   ├─ WizardActionBar                       沿用 task-new/wizard-action-bar.tsx（修改：第四步文字「建立任務」、不帶右箭頭、
   │                                        送出中的狀態；變體不變，見「控制項變體與底色」）
   └─ LeaveConfirmDialog                    modal.md：沿用 task-new/leave-confirm-dialog.tsx（不改）
```

附件被擋下、建立成功的通知用 toast.md：沿用 `frontend/src/components/ui/toast.tsx`，經頁面已傳入 `TaskNewView` 的 `notify`（`features/app-shell` 的通知 store；第二步工具卡已這樣用）。

非畫面的程式（純規則與狀態）的檔名與分工以 `system-design.md` 為準，本份只列畫面需要它們提供什麼：

| 需要                                                                                                                                                                                                                                                                                                          | 畫面怎麼用                                                                                                               |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------- |
| 資料集實際總筆數（第一步讀完的紀錄數，跨檔合計）                                                                                                                                                                                                                                                              | 筆數上限、預填的基準、範圍提示裡的數字（E1）                                                                             |
| 預填筆數：已選大分類中最高的試標比例（`categories[].dryRunSampleRatio`）× 總筆數，四捨五入                                                                                                                                                                                                                    | 第一次到第三步、以及沒手改過時資料變了的重算（E2、Q10）                                                                  |
| 筆數檢查：空白或不是整數、小於 1、不小於總筆數，三種結果                                                                                                                                                                                                                                                      | 「下一步」可不可點、欄位下方與頁首的原因（Q3、Q7）                                                                       |
| 附件檢查，逐檔：副檔名 `.pdf`、`.png`、`.jpg`、`.jpeg`、`.webp`、`.md`、`.markdown`（P4）；0 位元組算格式不支援（P5，平台端的代碼同為 `unsupported_format`）；單檔不超過 `limits.guidelineAttachmentMaxBytes`；每組不超過 `limits.guidelineAttachmentsMaxCount`（Q12 定案：20 MB、10 個，值由 `limits` 提供） | 合格的依序加入清單、不合格的進通知，同一批其他檔案照常處理（E5）                                                         |
| 說明字數：不超過 `limits.guidelineTextMaxLength`（Q12：10,000 字）                                                                                                                                                                                                                                            | 欄位下方的說明、「建立任務」可不可點                                                                                     |
| 建立前的整份設定檢查（沿用 #761 的 `validate-task-config.ts`）                                                                                                                                                                                                                                                | 不過就不送出，CreateTaskError 說明第一個沒過的項目                                                                       |
| 送出內容的組裝、重送識別與預期帳號                                                                                                                                                                                                                                                                            | 同一次建立帶同一個 `Idempotency-Key`（Q11）；`X-Expected-Account-Id` 帶新增任務開始時記下的帳號（Q6）                    |
| 「和空白的第一步不一樣」                                                                                                                                                                                                                                                                                      | 第三步只要和預填值、預設開關不同，第四步只要有任何文字、附件或開關打開，就算改過東西（未儲存回報與 `beforeunload` 共用） |

## 資料來源

| 區塊                                            | operationId                                                                                                                                                                                                                                                                                                                                              | 查詢參數                     | 快取鍵／失效時機                                                                                                    |
| :---------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| 整頁權限、大分類與試標比例、第四步的上限        | `getTaskCreationOptions`（沿用；api-contract 新增欄位）：試標比例讀 `categories[].dryRunSampleRatio`，前端不另存常數（Hard Rule 5）；上限讀 `limits.guidelineTextMaxLength`、`limits.guidelineAttachmentsMaxCount`、`limits.guidelineAttachmentMaxBytes`，畫面不寫死數字                                                                                 | 無；語言走 `Accept-Language` | 沿用 #759：鍵帶介面語言、每次掛載都重讀                                                                             |
| 預期帳號                                        | 無新呼叫：讀既有的登入狀態快取（`getCurrentSession` 的帳號 ID），新增任務頁打開時記進 store，送出時以 Orval 產生的 `createTask` 選用 header 參數帶上 `X-Expected-Account-Id`（api-contract：進新增任務頁時登入的帳號 ID），比照個人設定（`features/account-profile/profile-query.ts`、`use-profile-info-form.ts` 以 `owner` 帶 `X-Expected-Account-Id`） | —                            | 放 `task-new-draft-store`，隨 F5 的保存一起保存                                                                     |
| 資料集總筆數                                    | 無 HTTP。第一步 Worker 的讀取結果                                                                                                                                                                                                                                                                                                                        | —                            | 放 `task-new-draft-store`                                                                                           |
| 第三步的筆數與資料隔離                          | 無。建立時才送                                                                                                                                                                                                                                                                                                                                           | —                            | 放 `task-new-draft-store`                                                                                           |
| 第四步的兩組說明、附件（`File` 參照）、強制顯示 | 無。建立時才送                                                                                                                                                                                                                                                                                                                                           | —                            | 放 `task-new-draft-store`                                                                                           |
| 建立任務                                        | `createTask`（`POST /api/v1/tasks`，multipart：`payload` 一份 JSON 加兩組附件；`Idempotency-Key` 帶重送識別、`X-Expected-Account-Id` 帶預期帳號）。欄位以 api-contract 為準；資料集內容不送（clarification Q1）                                                                                                                                          | —                            | mutation。成功後 invalidate 任務列表的讀取（`getListTasksQueryKey()` 前綴，所有篩選與語言）；不 invalidate 建立選項 |
| 建立結果                                        | 同上的回應：`taskId`（前往任務詳情用）；錯誤依下表分成五種畫面                                                                                                                                                                                                                                                                                           | —                            | 不進快取；送出狀態與最後一次錯誤放 `task-new-draft-store`                                                           |

錯誤對照（錯誤碼依 api-contract）：

| 回應                                                                                | 畫面                                                                                               |
| :---------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------- |
| `201`／`200`（含 24 小時內同一次重送、內容相同，S208）                              | 成功流程                                                                                           |
| `403 TASK_CREATE_ACCOUNT_MISMATCH`（Q6；兩種 `403` 一律依 `code` 分流，不看狀態碼） | 換了帳號                                                                                           |
| `403 PERMISSION_DENIED`，其餘                                                       | 權限被收回（S201）。不換成頁籤內的無權限畫面：規格要留在第四步、不回傳任務                         |
| `409 TASK_CREATE_CONFLICT`（重送內容不同）                                          | 重送衝突（S209）                                                                                   |
| `400 TASK_CREATE_INVALID`，`errors[]` 裡有 `field` 以 `payload.config` 開頭的       | 設定沒過：取第一筆 `payload.config…` 的路徑，依 `outputs` 的序號對到面板序號與名稱                 |
| `400 TASK_CREATE_INVALID`，其餘（抽樣筆數、附件、其他欄位）                         | 建立失敗（S207）。前端在送出前已擋過這些，走到這裡代表前後端規則不同步，不逐欄顯示                 |
| `413 TASK_CREATE_REQUEST_TOO_LARGE`                                                 | 建立失敗（S207）                                                                                   |
| `422`（schema 驗證）                                                                | 建立失敗（S207）                                                                                   |
| `401`                                                                               | 先經既有的登入延續；延續失敗由外殼轉登入頁                                                         |
| `403 CSRF_FAILED`、`5xx`、網路、逾時、`invalidResponse`                             | 建立失敗（S206、S207）。網路與逾時時結果不明，再按一次用同一個識別重送，平台回原本那一個或照常建立 |

## 狀態管理

| 狀態                   | 放哪裡                                                   | 內容                                                                                                                                                                                                   |
| :--------------------- | :------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 伺服器狀態             | TanStack Query                                           | 建立選項（沿用）；建立任務是 mutation                                                                                                                                                                  |
| URL 狀態               | 無                                                       | 理由同 #759                                                                                                                                                                                            |
| 跨掛載的頁面內容       | `task-new-draft-store.ts`（沿用並擴充）                  | 加存：預期帳號；第三步的筆數輸入原字串、「是否手改過」、資料隔離；第四步兩組的說明文字與附件清單（`File` 參照、類型）、強制顯示；送出狀態（閒置、送出中、成功的任務 ID）、最後一次的錯誤種類、重送識別 |
| 重新整理後還原用的保存 | 瀏覽器本機，只給這個分頁與這次登入讀（clarification Q2） | 和 store 同一份內容，**含資料集與附件的 `File`**。清除時機同 store（#759 決議 10：確認離開、關掉頁籤、登入狀態結束），加上建立成功                                                                     |
| 純 UI 狀態             | 元件本地 state                                           | 拖曳中、說明泡泡開關                                                                                                                                                                                   |

**不需要全域 store**：理由同 #759（只屬於這一頁、同時只有一份）。

**送出狀態放 store，不放 mutation 的元件狀態**（clarification Q14 的 U3）：送出中切到別的頁籤，頁面會卸載（07-02 Q6），回來時「建立任務」仍要是送出中、不能再按；結果回來時頁面不在的話，成功通知當下就發，等切回這個頁籤才前往任務詳情；失敗則切回時看到 CreateTaskError。

**筆數存原字串**：清空或打了非整數時，欄位照使用者打的顯示，不偷偷改成 0 或上一個合法值。

**重送識別**（Q11）：第一次按「建立任務」時產生；之後再按（含 F5 還原後）沿用，直到成功或離開這一頁；收到重送衝突之後，下一次按才換新的。

## 第三步「啟動設定」

由上而下（原型 `:397`–`:441`）：

1. 卡片標題「啟動設定」。
2. 開頭提示（Alert info，`CircleAlert`）：「完成任務建立後，再邀請標記員與審核員加入任務。」（規格 §啟動設定 第 1 條、S175）。
3. 「抽樣設定」框（`--color-slate-50` 底、`--color-border` 框）：
   - 第一行：標籤「每回合抽樣筆數」與緊接的「?」說明泡泡（hover 或鍵盤聚焦時顯示範圍提示，Q7）。
   - 第二行：數字輸入框，佔框內整寬。進第三步時已預填（S176、S177）；只顯示筆數，沒有百分比、沒有進度條（S186）。
   - 輸入框正下方：筆數沒過時的說明（紅字，`aria-describedby` 連到輸入框並標 `aria-invalid`），跟著輸入即時出現與消失（Q3）。原型的 `#errStartupRun` 在框底、資料隔離之下而且從來出不來，本份照 Q3 放在欄位正下方（E9）。
   - 同一框的最後：「資料隔離」列（不帶框的 `.toggle-row--plain`）：左邊標題與說明，右邊開關，第一次進來是開（S187）。關掉時不跳確認（Q9）。
4. 頁首說明（進度指示之上）：筆數沒過時列同一句（Q3；頁首只列第一個，與第一步同一個 live region）。
5. 操作列：「取消」、「上一步」、「下一步」；筆數沒過或欄位空白時「下一步」停用（原生 `disabled`，Q3）。

**預填與重算**（E1、E2、Q10）：

- 預填值 = 四捨五入（總筆數 × 已選大分類中最高的 `dryRunSampleRatio`）。資料集剛好 2 筆時算出 0，照樣填 0，欄位下方即出現「至少要 1 筆」的說明、「下一步」停用（§邊界情況「資料集剛好 2 筆」）。
- 建立者手改過之後，回第一步換資料集或大分類不再覆蓋他的值；他的值若因此不再小於新總筆數，照筆數檢查擋下。沒手改過時依新的總筆數與大分類重算。

## 第四步「標記說明」

由上而下（原型 `:447`–`:507`）：

1. 卡片標題「標記說明」。
2. 選填提示（Alert info，`CircleAlert`）：「此步驟為選填。不上傳說明，仍可完成任務建立。」
3. 「提供給標記員」框、「提供給審核員」框，**上下排**（原型 `.guideline-role-grid` 是單欄），兩框各自獨立（S193）。每一框由上而下：框標題、欄位「標記說明內容」或「審核說明內容」與 6 列高的說明欄位（超過字數上限時欄位下方紅字）、欄位標籤「上傳檔案」、上傳區（圖示、「上傳檔案」、格式提示 `PDF · PNG / JPG / JPEG / WEBP · Markdown`）、附件清單。
4. 附件清單：每一列由左而右是檔案圖示、檔名（過長截斷）、類型標記（PDF、圖片或 Markdown，跟著介面語言，E6）、移除鈕（最右）。依加入順序排列。進第四步時兩個清單都是空的（E3）。
5. 「開始標記前強制顯示」列（有框的 `.toggle-row`）：左邊標題與說明，右邊開關，預設關（S197）。
6. 操作列：「取消」、「上一步」、「建立任務」；「建立任務」不因沒填而停用（S198）。

**加入附件**（E5、Q8、Q12、P4、P5）：一次選或拖入多個檔案時逐檔判斷，合格的依序加進那一組的清單，不合格的不加入。不合格的三種：格式不支援（副檔名不在清單內，或 0 位元組）、單檔超過 `guidelineAttachmentMaxBytes`、這一組已達 `guidelineAttachmentsMaxCount`（同一批裡依序加到滿為止，之後的每一個都算這一種）。同一批只要有不合格的，發**一則** error 通知（不自動消失，UXC-07），每個不合格的檔案一行、寫出檔名與原因（Q14 的 U5）。同名檔案照樣加入、各自一列。

**說明字數**（Q12）：說明欄位不設 `maxlength`（貼上時不默默截斷），超過 `guidelineTextMaxLength` 時欄位下方即時出現紅字、欄位 `aria-invalid`，頁首說明列同一句，「建立任務」停用直到改回上限內（比照第三步的即時說明；「不會因為沒填而不能點」只涵蓋沒填，見 M4）。

**移除附件**：只移除那一列（S194）；焦點移到下一列的移除鈕，沒有下一列就移到上一列，清單空了就回到上傳區。

## 建立任務

**送出**（§建立任務 第 1、4 條；S205）：

1. 按「建立任務」→ 先用第二步那一套整份設定檢查再驗一次（#761 移交）。沒過：不送出，CreateTaskError 說明第一個沒過的項目（設定沒過）。
2. 過了 → 送出，「建立任務」進入送出中：文字換成「建立中…」、按不下去也觸發不了（Button `loading`，M1）；同時「上一步」「取消」設 `aria-disabled`、第四步欄位唯讀與上傳區停用，結果回來就解開（Q14 的 U2）。
3. 送出中的頁首、進度指示、卡片都照常顯示，沒有整頁遮罩。

**成功**（§建立任務 第 2 條；S203、S210；Q5、Q31）：發 success 通知「任務建立成功，正在前往任務詳情…」（原型 `toastCreated`），接著依「進入、離開與返回」的成功列以 push 前往任務詳情。成功後不再登記 `beforeunload`，前往時不跳任何確認。

### 建立失敗與其他四種狀態

原型沒有這些狀態（落差 4，E4；換了帳號 E10），畫在操作列正上方（Q8）：

```text
┌ 第四步卡片「標記說明」 ───────────────────────────────┐
│ …兩組說明、附件、強制顯示（內容原封不動）…           │
└──────────────────────────────────────────────────────┘
┌ CreateTaskError（Alert error，CircleAlert） ─────────┐
│ (!) 任務沒有建立成功。已填的內容都還在，請再按一次  │
│     「建立任務」。                                   │
└──────────────────────────────────────────────────────┘
┌ 操作列 ──────────────────────────────────────────────┐
│ 取消                          〈 上一步   [建立任務] │
└──────────────────────────────────────────────────────┘
```

| 種類                   | 說明框內容                                                                                                   | 「建立任務」                                                                                                     |
| :--------------------- | :----------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- |
| 建立失敗（S206、S207） | 「任務沒有建立成功。已填的內容都還在，請再按一次「建立任務」。」（Q8）                                       | 恢復可按；再按用同一個重送識別                                                                                   |
| 重送內容衝突（S209）   | 「這次建立已經用不同的內容送出過，所以沒有建立新任務。上一次可能已經建立了任務，請先到任務列表確認。」（Q8） | 恢復可按；再按算新的一次建立、換新的識別（Q11）                                                                  |
| 權限被收回（S201）     | 「無權限建立任務」（Q8，沿用 Q18 字面）                                                                      | 恢復可按；再按照樣送出，由後端重判                                                                               |
| 換了帳號（Q6）         | 「你已在其他分頁切換帳號，這個任務沒有建立。請重新整理後用目前的帳號再試一次。」（Q6）                       | 恢復可按；再按照樣帶原本的預期帳號，結果相同。重新整理後，保存只給原本那次登入讀，新帳號從空白的第一步開始（Q2） |
| 設定沒過               | 「第二步的設定沒有通過檢查：{面板序號}. {輸出類型名稱}：{原因}。請按「上一步」回去修正。」（本份補寫，C1）   | 恢復可按；不加跳回第二步的按鈕（畫面上沒有這種控制項）                                                           |

- 說明框 `role="alert"`，出現時焦點移到說明框（`tabIndex=-1`），讀螢幕先聽到原因。
- 說明框一直留著，直到下一次按「建立任務」（送出時先拿掉）或離開第四步；回第三步再回來不再顯示。
- 這五種都不換成頁籤內的無權限畫面，也不清任何內容。

## 重新整理後的還原

依 clarification Q2：

- 重新載入時，建立選項與保存的內容都讀回來之前畫整頁骨架（沿用 TaskNewSkeleton，UXC-08）；讀回後直接停在原本那一步，不先閃第一步。
- 回填：任務名稱（字數計數同時更新，E7）、三組選擇、資料集檔案列表與欄位預覽、清單標題、對話串、第二步的設定與預覽（帶入不重跑）、第三步的筆數與資料隔離、第四步的說明、附件與強制顯示、重送識別與預期帳號。
- **資料集存不下或讀不回**：其餘內容照樣還原，**停在原本那一步**（E11）。目前那一步卡片之上顯示 DatasetRestoreNotice「重新整理後需要重新選擇資料集檔案。」（Q2）；第一步的檔案列表空著、上傳區上方同一句。第一步的阻擋照常生效：沒有資料集時第一步的條件不成立，所以第二、三步的「下一步」與第四步的「建立任務」都停用，頁首說明列這一句；重選檔案後恢復。
- **附件存不下或讀不回**：照常停在原本那一步，那一組的清單上方顯示「重新整理後需要重新上傳這一組的附件。」（本份補寫，C3），不擋建立。
- 保存讀取失敗或保存屬於另一次登入：從空白的第一步開始，不顯示訊息。

## 畫面狀態

| 狀態                     | 呈現                                                                                                                                                                                                                                           |
| :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| loading                  | 第三、四步不另取 HTTP 資料：建立選項在進頁時已讀好。F5 還原讀取中：整頁骨架（同第一次到達）。送出中：「建立任務」的送出中狀態，其餘控制項鎖住（見「建立任務」）                                                                                |
| error                    | 建立選項讀取失敗：沿用 #759 的載入失敗面板與「重試」。建立任務的五種失敗：CreateTaskError（見上）。附件被擋下：error 通知。還原沒有資料集或附件：見「重新整理後的還原」                                                                        |
| empty                    | 頁面層沒有空狀態。區塊層：附件清單空的時候不畫清單（不畫空框、不寫「沒有附件」，照原型）；兩組說明都空著是合法狀態（S189），沒有提示                                                                                                           |
| 無權限（`isAccessLoss`） | 進頁與切回：沿用 #759（新開頁籤帶回任務列表並顯示「無權限建立任務」；已開頁籤換成 BlockedScreen「無法開啟新增任務」）。建立時的 `403`：**不**換成 BlockedScreen，留在第四步、CreateTaskError 顯示權限被收回或換了帳號（§建立任務 第 7 條、Q6） |
| 欄位被遮蔽               | 沒有：建立者看自己上傳的資料與自己填的內容，回應只有 `taskId`，沒有被遮蔽的欄位，也沒有唯讀角色                                                                                                                                                |
| 表單驗證錯誤             | 第三步：筆數的說明在欄位下方與頁首（Q3、Q7），輸入框 `aria-invalid`。第四步：附件不合格的通知；說明超過字數上限時欄位下方與頁首（Q12）                                                                                                         |
| 送出中（防重複送出）     | 「建立任務」送出中按不下去、鍵盤也觸發不了（UXC-06；G-06 的缺口由 Button 的 `loading` 補上）；送出狀態記在 store，切走再切回仍按不下去（S205）                                                                                                 |

### 測試集答案不外露（Hard Rule 6）

能到達這一頁的只有建立者（平台成員或系統管理員）；標記員以標記員身分到不了這一頁。本單新增的畫面守住：

- 成功通知、CreateTaskError、頁籤標題都不帶任何資料集內容、欄位值或任務設定；錯誤說明只寫原因與面板名稱。
- 重新整理用的保存含資料集，但只在建立者自己的這個瀏覽器分頁與這次登入、清除時機同 store（Q2）；網址不帶內容。
- 建立請求只帶已指定用途的欄位對應與設定，資料集內容不送（Q1）；平台端的答案隔離屬 sd。
- 換了帳號時擋下（Q6），新帳號不會在不知情下成為這個任務的專案負責人，也讀不到上一個帳號的保存。

## 版面與控制項對照

斷點寫實際寬度（brand.md：共用 767／768；第三、四步沒有用到 task-new 自己的 1100 與 480）：桌面 1470、手機 390。原型視圖寫 `design/system/handoff/manifest.json` 的 ID，下表簡寫 `#state-step3`、`#state-step4`、`#modal-leave-confirm`，括號寫重現方式。

| 區塊               | 視窗寬度  | 原型視圖                                                                         | 畫面狀態 | 可驗證的預期                                                                                                                                                                                                                                                                                                                            | 例外       |
| :----------------- | :-------- | :------------------------------------------------------------------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| 第三步版面         | 桌面 1470 | `#state-step3`                                                                   | 已載入   | 1. 卡片標題「啟動設定」之下第一個元素是藍色提示框「完成任務建立後，再邀請標記員與審核員加入任務。」；2. 提示框之下一個淡底有框的「抽樣設定」區，框內由上而下：「每回合抽樣筆數」與緊接的圓形「?」、整寬數字輸入框、「資料隔離」標題與說明在左、開關在右；3. 框內沒有任何進度條、百分比或「總筆數／試標／正式」圖例；4. 資料隔離開關是開 | 無         |
| 第三步版面         | 手機 390  | 同上                                                                             | 已載入   | 1. 輸入框佔滿框內寬；2. 資料隔離的說明可換行，開關仍在右側同一列；3. 頁面沒有橫向捲軸                                                                                                                                                                                                                                                   | 無         |
| 抽樣筆數預填       | 桌面 1470 | `#state-step3`（第一步上傳 100 筆、選「分類」與「生成」的各一個輸出類型）        | 已載入   | 1. 輸入框是 18，不是 12，也不是原型的 1800；2. 改選只有「分類」並回到第三步（沒手改過）：輸入框是 12；3. 手改成 30 再回第一步改大分類、回來：仍是 30                                                                                                                                                                                    | E1、E2     |
| 抽樣筆數檢查       | 桌面 1470 | `#state-step3`（資料集 100 筆）                                                  | 錯誤     | 1. 改成 0：「下一步」停用，輸入框正下方紅字「每回合抽樣筆數至少要 1 筆。」、頁首出現同一句；2. 改成 100：「下一步」停用、紅字寫「…請改成 99 筆以下。」；3. 清空：「下一步」停用、紅字「請輸入每回合抽樣筆數（整數）。」；4. 改回 10：紅字與頁首說明都消失、「下一步」可點；5. 「?」聚焦時泡泡出現在它上方，寫「1 到 99」與「共 100 筆」 | E9         |
| 抽樣筆數檢查       | 手機 390  | 同上                                                                             | 錯誤     | 1. 紅字在輸入框正下方、不超出框；2. 頁首說明寬度不超出內容區                                                                                                                                                                                                                                                                            | E9         |
| 第四步版面         | 桌面 1470 | `#state-step4`                                                                   | 已載入   | 1. 卡片標題「標記說明」之下是藍色選填提示；2. 「提供給標記員」框在上、「提供給審核員」框在下，上下排、不是左右；3. 每一框由上而下：框標題、欄位名稱與說明欄位、「上傳檔案」標籤、虛線上傳區；4. 最下方是有框的「開始標記前強制顯示」列，開關是關；5. 進第四步時兩個附件清單都是空的                                                     | E3         |
| 第四步版面         | 手機 390  | 同上                                                                             | 已載入   | 1. 兩框都佔滿卡片內容寬；2. 上傳區佔滿框內寬；3. 頁面沒有橫向捲軸                                                                                                                                                                                                                                                                       | 無         |
| 附件清單           | 桌面 1470 | `#state-step4`（標記員那一組上傳 `a.pdf`、`b.png`、`c.markdown`）                | 已上傳   | 1. 三列依序出現在上傳區下方，每列：檔案圖示、檔名、類型標記、最右的移除鈕；2. 類型標記依序「PDF」「圖片」「Markdown」，切換到英文後是 `PDF`、`Image`、`Markdown`；3. 審核員那一組沒有任何列；4. 移除 `b.png`：只有那一列消失，焦點落在 `c.markdown` 的移除鈕                                                                            | E5、E6；M2 |
| 附件清單           | 手機 390  | 同上                                                                             | 已上傳   | 1. 長檔名截斷，類型標記與移除鈕仍在同一行最右；2. 移除鈕可點                                                                                                                                                                                                                                                                            | 無         |
| 附件不合格         | 桌面 1470 | `#state-step4`（一次拖入 `a.pdf`、`b.gif`、`c.docx`、0 位元組的 `e.md`、`d.md`） | 錯誤     | 1. 清單多出 `a.pdf` 與 `d.md` 兩列；2. 出現**一則**紅色通知，分三行指出 `b.gif`、`c.docx`、`e.md` 不是支援的格式；3. 通知不會自己消失，要按關閉                                                                                                                                                                                         | E5；C2     |
| 附件上限           | 桌面 1470 | `#state-step4`（標記員那一組已有 9 個，再一次拖入 3 個合格檔，其中一個 25 MB）   | 錯誤     | 1. 清單只多 1 列，共 10 列；2. 一則紅色通知，超過 20 MB 的那一個寫「超過 20 MB」、其餘寫「已達 10 個」；3. 審核員那一組不受影響                                                                                                                                                                                                         | C2         |
| 說明字數           | 桌面 1470 | `#state-step4`（貼上 10,001 字到「標記說明內容」）                               | 錯誤     | 1. 內容沒有被截斷；2. 欄位下方紅字寫上限與目前字數、頁首出現同一句；3. 「建立任務」停用；4. 刪掉一個字：紅字與頁首說明消失、「建立任務」可點                                                                                                                                                                                            | M4；C2     |
| 操作列（第三步）   | 桌面 1470 | `#state-step3`                                                                   | 已載入   | 1. 「取消」靠左；右側依序「上一步」「下一步」；2. 「下一步」帶右箭頭                                                                                                                                                                                                                                                                    | M3         |
| 操作列（第四步）   | 桌面 1470 | `#state-step4`                                                                   | 已載入   | 1. 右側依序「上一步」「建立任務」，「建立任務」沒有右箭頭；2. 兩組說明都空著，「建立任務」仍可點                                                                                                                                                                                                                                        | M3         |
| 操作列（第四步）   | 手機 390  | 同上                                                                             | 已載入   | 1. 「取消」仍在左，按鈕空間不夠時換行；2. 「建立任務」整顆看得到、可點                                                                                                                                                                                                                                                                  | M3         |
| 送出中             | 桌面 1470 | `#state-step4`（送出後、結果回來前）                                             | 送出中   | 1. 按鈕文字變「建立中…」、前面有轉圈；2. 再點或 Tab 到它按 Enter 都沒有第二次送出；3. 「上一步」「取消」點了沒反應、說明欄位打不進字；4. 切到儀表板再切回，仍是「建立中…」                                                                                                                                                              | M1         |
| 建立失敗           | 桌面 1470 | 無（原型沒有，看本份 wireframe）                                                 | 錯誤     | 1. 停在第四步，兩組說明與附件都在；2. 操作列正上方一個紅框說明，焦點在它上面；3. 「建立任務」可再按；4. 任務列表沒有多出任務                                                                                                                                                                                                            | E4         |
| 建立失敗           | 手機 390  | 同上                                                                             | 錯誤     | 1. 說明框在操作列之上、寬度不超出內容區；2. 文字換行，不截斷                                                                                                                                                                                                                                                                            | E4         |
| 重送衝突           | 桌面 1470 | 同上                                                                             | 錯誤     | 1. 同位置紅框說明衝突、建議先看任務列表；2. 任務列表沒有新任務，也沒有被當成這次結果的舊任務                                                                                                                                                                                                                                            | E4         |
| 權限被收回         | 桌面 1470 | 同上                                                                             | 錯誤     | 1. 同位置紅框「無權限建立任務」；2. 仍在第四步、內容都在；3. 沒有變成「無法開啟新增任務」的無權限畫面                                                                                                                                                                                                                                   | E4         |
| 換了帳號           | 桌面 1470 | 同上（另一個分頁換成別的帳號登入後，回原分頁按「建立任務」）                     | 錯誤     | 1. 同位置紅框「你已在其他分頁切換帳號，這個任務沒有建立。…」；2. 仍在第四步、內容都在；3. 兩個帳號的任務列表都沒有新任務                                                                                                                                                                                                                | E10        |
| 建立成功           | 桌面 1470 | `#state-step4`（按「建立任務」成功）                                             | 成功     | 1. 右下出現綠色通知「任務建立成功，正在前往任務詳情…」；2. 頁籤列上沒有新增任務頁籤；3. #763 合併前落在儀表板；4. 按瀏覽器上一頁，不回到新增任務；5. 從任務列表再點「新增任務」，停在空白的第一步                                                                                                                                       | 無         |
| 離開確認           | 桌面 1470 | `#modal-leave-confirm`（第四步填了說明後點「取消」）                             | 開啟     | 1. 出現「離開此頁面？」，「繼續編輯」「離開」靠右；2. 選「繼續編輯」留在第四步、說明還在；3. 選「離開」落在任務列表、沒有建立任務                                                                                                                                                                                                       | 無         |
| F5                 | 桌面 1470 | 無（瀏覽器原生提示）                                                             | 重新整理 | 1. 第三步改過筆數後按 F5：出現瀏覽器自己的離開提示；2. 選重新載入：先是骨架，再直接停在第三步，筆數是剛改的值，第一步的檔案列表與欄位預覽都在；3. 第一步的任務名稱字數與名稱長度一致；4. 什麼都沒改就按 F5：沒有提示                                                                                                                    | E7         |
| F5（資料集沒還原） | 桌面 1470 | 無（原型沒有；資料集大到存不下時）                                               | 重新整理 | 1. 仍停在原本那一步，卡片之上一個藍框「重新整理後需要重新選擇資料集檔案。」；2. 「下一步」或「建立任務」停用；3. 回第一步重選檔案後，藍框消失、可往前                                                                                                                                                                                   | E11        |
| 深色模式           | 桌面 1470 | `#state-step3`、`#state-step4`（深色主題）                                       | 已載入   | 1. 提示框、抽樣設定框、兩個說明框、上傳區、附件列、開關的文字與邊框都看得清楚；2. 開關開與關分得出來                                                                                                                                                                                                                                    | 無         |
| 減少動畫           | 桌面 1470 | `#state-step3`（系統設定減少動畫）                                               | 換步     | 1. 從第二步按「下一步」到第三步，頁面直接跳到頂端、沒有平滑捲動；2. 開關切換沒有滑動動畫                                                                                                                                                                                                                                                | E8         |

### 控制項變體與底色

依 `design/system/components/button.md` 的原型 class 對照：

| 控制項                       | 原型 class                                                                                                   | 前端變體                                                               | 底色                                                | 與原型                                                                |
| :--------------------------- | :----------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------- | :-------------------------------------------------- | :-------------------------------------------------------------------- |
| 「下一步」（第三步）         | `.btn.btn-primary`                                                                                           | `cta`                                                                  | `--color-cta`                                       | 近似（button.md：hover 不同，E-1，維護者 2026-12-22 核可）；沿用 #759 |
| 「建立任務」                 | `.btn.btn-primary`                                                                                           | `cta`                                                                  | `--color-cta`                                       | 同上                                                                  |
| 「建立中…」                  | `.btn.btn-primary.btn-loading`（`opacity .7`、無 spinner）                                                   | `cta` 加 `loading`（spinner、`aria-busy`、`aria-disabled` 的停用外觀） | `--color-slate-50`（`control-disabled`）            | 不同，M1                                                              |
| 「上一步」                   | `.btn.btn-secondary`                                                                                         | `outline`                                                              | `bg-card`（`--color-white`）                        | 近似（button.md），M3                                                 |
| 「取消」                     | `.btn.btn-ghost`                                                                                             | `ghost`（字色加 `text-primary`）                                       | 透明                                                | 近似（button.md），M3                                                 |
| 附件移除鈕                   | `.guideline-item-remove`（透明、無框、`--color-ink-muted`；hover `--color-error-bg` 底、`--color-error` 字） | `ghost`、只放圖示、字色加 `text-muted-foreground`                      | 透明                                                | 近似：hover 前端 `--color-primary-soft-bg` 底，M2                     |
| 「?」說明鈕                  | `.field-help-tooltip`                                                                                        | 不是 Button：沿用 `tooltip.tsx` 的觸發鈕（同第二步）                   | 同原型                                              | 一致                                                                  |
| 資料隔離、強制顯示開關       | `.toggle-switch`                                                                                             | 不是 Button：`Switch`                                                  | 關 `--color-border-control`、開 `--color-primary`   | 一致（`Switch` 另有 focus-visible 外框，G-05）                        |
| 上傳區                       | `.upload-multi-zone`                                                                                         | 不是 Button 變體：`GuidelineDropZone` 自己的樣式                       | `--color-slate-50`；hover `--color-primary-soft-bg` | 一致                                                                  |
| 離開確認「繼續編輯」「離開」 | `.btn-secondary`；`.btn-primary` 加 inline `--color-error` 底                                                | `outline`；`destructive`                                               | `bg-card`；`--color-error`                          | 沿用 #759，不改                                                       |

### 已核可例外

E1–E8 對應 [#762 Ready gate 對照紀錄](https://github.com/label-suite/label-suite/issues/762#issuecomment-7754063396) 的落差編號，結論「以規格為準」；E9–E11 依據 `clarification.md` 中維護者 2026-12-16 的裁定。`task-new.html` 是凍結頁，不開原型同步單，差異只登記在這裡。

| 編號 | 區塊                     | 與原型的差異                                                                                                                                                                        | 依據                                                                                                                                       |
| :--- | :----------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| E1   | 抽樣筆數的上限與預填基準 | 用第一步上傳的實際總筆數；原型寫死 10000（`task-new.html:1127`–`:1129`）                                                                                                            | 規格 03-02 §啟動設定 第 7 條、§資料欄位「每回合抽樣筆數」列、§邊界情況「第三步的筆數剛好等於資料集總筆數」、S185；同一則留言 落差 1        |
| E2   | 抽樣筆數的預填           | 依已選大分類取最高比例（分類 12%、回歸 15%、序列 15%、生成 18%，由建立選項提供）；原型依單一任務類型取比例、對照表沒有生成 18%（`:1502`–`:1505`、`task-config.data.js:599`–`:605`） | 規格 03-02 §啟動設定 第 4、5 條、§邊界情況「選了多個大分類」、S176、S177；同一則留言 落差 2                                                |
| E3   | 第四步附件清單           | 進第四步時兩個清單都是空的；原型選輸出類型時自動放入預設附件（`:1382`–`:1388`、`:1507`）                                                                                            | 規格 03-02 §建立任務 第 1 條「沒填就是空的」、§標記說明 第 3 條、S189、S193；同一則留言 落差 3                                             |
| E4   | 建立結果                 | 多出建立失敗、重送衝突、權限被收回三種狀態，留在第四步並在操作列上方說明；原型只有成功（`:1469`–`:1488`）                                                                           | 規格 03-02 §建立任務 第 3、6、7 條、§已確認決議 Q19、S201、S206、S207、S209；同一則留言 落差 4；位置與文字依 `clarification.md` Q8         |
| E5   | 附件格式錯誤             | 逐檔判斷、指出是哪個檔案，同一批其他合格檔案照常加入；原型只跳格式說明、不指名，而且同一批後面的檔案不處理（`:1334`）                                                               | 規格 03-02 §標記說明 第 6 條、§卡控機制「附件不是 PDF…」「圖片不是 PNG…」兩列、S195、S196；同一則留言 落差 5；文字依 `clarification.md` Q8 |
| E6   | 附件類型標記             | 跟著介面語言（中文「圖片」、英文 `Image`）；原型寫死英文 `Image`（`:1335`）                                                                                                         | 規格 03-02 §標記說明 第 5 條；同一則留言 落差 6                                                                                            |
| E7   | 重新整理後的任務名稱字數 | 字數計數依還原的名稱顯示；原型還原後仍顯示 0（`:275`、`:1736` 起）                                                                                                                  | 規格 03-02 §離開這一頁與重新整理 第 4 條、S68；同一則留言 落差 7                                                                           |
| E8   | 減少動畫                 | 要求減少動畫時，換步與頁首說明都不平滑捲動、開關不滑動；原型只縮短 CSS 過場，`scrollTo` 與 `scrollIntoView` 仍是 `smooth`（`:201`、`:906`、`:975`）                                 | 規格 03-02 §深色模式與動畫 第 2 條、S212；同一則留言 落差 8                                                                                |
| E9   | 第三步筆數的說明         | 筆數沒過時說明即時出現在輸入框正下方與頁首；原型的 `#errStartupRun` 在框底、資料隔離之下，而且「下一步」停用後點不到、說明永遠出不來（交付包的 `#state-banner-error` 無法重現）     | 規格 03-02 §啟動設定 第 9 條；`clarification.md` Q3（維護者 2026-12-16）；文字依 Q7                                                        |
| E10  | 換了帳號                 | 第五種建立失敗狀態與它的說明；原型沒有                                                                                                                                              | `clarification.md` Q6（維護者 2026-12-16）                                                                                                 |
| E11  | F5 後資料集沒還原        | 停在原本那一步、卡片之上與第一步上傳區上方說明要重新選擇資料集、往前的按鈕停用；原型沒有這個狀態                                                                                    | 規格 03-02 §離開這一頁與重新整理 第 4 條；`clarification.md` Q2（維護者 2026-12-16）                                                       |

下表原由主 session 依維護者的概括授權，在 `clarification.md`（e421f147）Q8、Q12、Q14 代為決定或授權本份補寫，現在的依據：

- M1、M3：[維護者 2026-12-22 的裁定](https://github.com/label-suite/label-suite/issues/1164#issuecomment-7940685949)第 4 題，接受現狀
- M4：同一則裁定第 7 題，照用並補進規格，[#1169](https://github.com/label-suite/label-suite/issues/1169)；C2 說的附件上限相同
- C1–C4：第 6 題，文案照用

| 編號 | 區塊                       | 與原型的差異                                                                                                                                                                                                          | 偏離原型的理由                                                                                           | 裁定者與日期                                    |
| :--- | :------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- | :---------------------------------------------- |
| M1   | 「建立中…」                | 前端 `cta` 加 `loading`：左側轉圈、`control-disabled` 底與 `--color-ink-muted` 字、`aria-busy`；原型 `.btn-loading` 是 `--color-cta` 底降到透明度 .7、沒有轉圈                                                        | Button 的 `loading` 是前端唯一的送出中做法：補上 UXC-06 的轉圈與 G-06 的鍵盤缺口；前端不得自造按鈕（F5） | 主 session，clarification Q14（U1），2026-12-16 |
| M3   | 操作列「上一步」「取消」   | 「上一步」前端 `outline`（`bg-card` 底、`--color-primary-border` 框），原型 `.btn-secondary` 透明底、`--color-border` 框；「取消」前端 `ghost`，hover 換 `--color-primary-soft-bg` 底，原型 `.btn-ghost` hover 加底線 | 沿用 #759 的操作列與既有變體，`button.md` 標「近似」；比照 #761 M8、M9，**不改程式**                     | 主 session，clarification Q14（U8），2026-12-16 |
| M4   | 說明字數超過上限           | 欄位下方與頁首即時說明、「建立任務」停用；原型沒有字數上限                                                                                                                                                            | Q12 定了 10,000 字並要在欄位下方擋下；比照第三步的即時說明，貼上時不默默截斷                             | 主 session，clarification Q12，2026-12-16       |
| C1   | 設定沒過的說明             | 原型與規格都沒有這句                                                                                                                                                                                                  | 本份依 Q8 的口吻補寫，見「文案」                                                                         | 主 session，clarification Q8，2026-12-16        |
| C2   | 附件超過上限、說明超過字數 | 原型與規格都沒有這幾句                                                                                                                                                                                                | 本份依 Q8 的口吻補寫 Q12 的上限文案，見「文案」                                                          | 主 session，clarification Q12，2026-12-16       |
| C3   | 重新整理後的還原說明       | 原型沒有；資料集那句中文由 Q2 給，英文與附件那句由本份補寫                                                                                                                                                            | 本份依 Q8 的口吻補寫，見「文案」                                                                         | 主 session，clarification Q2、Q8，2026-12-16    |
| C4   | 兩個可存取名稱             | 「?」的英文名稱、附件移除鈕帶檔名的名稱；原型只有中文「抽樣筆數規則」與不帶檔名的「移除」                                                                                                                             | 同一組多個檔案時讀不出要移除哪一個；英文原型沒有                                                         | 主 session，clarification Q8，2026-12-16        |

### 照原型修正（不是例外）

[維護者 2026-12-22 的裁定](https://github.com/label-suite/label-suite/issues/1164#issuecomment-7940685949)第 5 題：移除附件的鈕滑過照原型變紅，由 [#1177](https://github.com/label-suite/label-suite/issues/1177) 修正。

| 編號 | 區塊       | 與原型的差異                                                                                                                                                                                           | 偏離原型的理由                                                                                                                                         | 裁定者與日期                                    |
| :--- | :--------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------- |
| M2   | 附件移除鈕 | 前端 `ghost` 只放圖示、`text-muted-foreground`；hover 是 `--color-primary-soft-bg` 底與 `--color-primary-strong` 字，原型 `.guideline-item-remove` hover 是 `--color-error-bg` 底與 `--color-error` 字 | `button.md` 沒有這個原型樣式的對照，前端不得自造按鈕（F5），取最接近的既有變體（同第二步 `.entity-remove-btn` 的選擇）；對照列在實作時補進 `button.md` | 主 session，clarification Q14（U4），2026-12-16 |

## clarification 決議

本份原列的 U1–U10、引用的 system-analysis 待決 #1–#12 與 sd 的 A1 都已由 `clarification.md`（e421f147）定案。下表只寫落在本份的哪裡。

| 原題                          | clarification                                  | 決議                                                                                                                                   | 落在本份                                                           |
| :---------------------------- | :--------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------- |
| sa #1                         | Q1                                             | 資料集內容不送                                                                                                                         | 資料來源、Hard Rule 6                                              |
| sa #2、U7                     | Q2                                             | 含資料集保存在本機、只給這個分頁與這次登入；存不下時停在原步並說明                                                                     | 狀態管理、「重新整理後的還原」、E11、C3                            |
| sa #4                         | Q3                                             | 「下一步」停用，說明即時在欄位下方與頁首                                                                                               | 第三步、E9                                                         |
| sa #3                         | Q4                                             | 只在改過東西時用瀏覽器原生提示                                                                                                         | 「進入、離開與返回」                                               |
| sa #9、U10、P1                | Q5                                             | push 前往任務詳情，頁籤換成任務頁籤；#763 前落在儀表板                                                                                 | 「進入、離開與返回」成功列、版面對照「建立成功」                   |
| Q5 的「上一頁回得到新增任務」 | 規格 03-02 Q31（維護者 2026-12-16；design D5） | 取代 Q5 這一半：上一頁照 07-02 的工作頁籤規則，不回到新增任務；S210 改驗成功後再點「新增任務」停在空白的第一步。仍以 push 前往任務詳情 | 「進入、離開與返回」上一頁與再點新增任務兩列、版面對照「建立成功」 |
| sd A1                         | Q6                                             | 帶 `X-Expected-Account-Id`，不符擋下並說明                                                                                             | 資料來源、建立失敗表、E10、文案                                    |
| sa #5、#6                     | Q7                                             | 採草案                                                                                                                                 | 文案                                                               |
| sa #10                        | Q8                                             | 採草案；補寫的句子列待維護者確認                                                                                                       | 建立失敗表、文案、C1–C4                                            |
| sa #7                         | Q9                                             | 不加確認                                                                                                                               | 第三步                                                             |
| sa #8                         | Q10                                            | 沒手改過才重算                                                                                                                         | 第三步「預填與重算」                                               |
| sa #11                        | Q11                                            | 同一次的範圍                                                                                                                           | 狀態管理「重送識別」                                               |
| sa #12、P4、P5                | Q12                                            | 20 MB、10 個、10,000 字；`.md`、`.markdown`；0 位元組算格式不支援                                                                      | 第四步、非畫面需求表、M4、C2                                       |
| U1、U4、U8                    | Q14                                            | 照做，列待維護者確認                                                                                                                   | M1–M3                                                              |
| U2、U3、U5、U9                | Q14                                            | 照建議做                                                                                                                               | 「建立任務」、狀態管理、第四步「加入附件」、成功列                 |
| U6                            | Q8                                             | 句子由本份補寫                                                                                                                         | 建立失敗表、C1                                                     |
| P6                            | —                                              | 權限格名稱寫「新增任務」                                                                                                               | 頁面與路由                                                         |

## 文案

namespace：`taskNew`（沿用），第三步放 `startup.*`、第四步放 `guidelines.*`、建立任務放 `create.*`。出處欄：「規格」是規格逐字；「原型」是 `task-new.html` 既有字句；「Qn」是 `clarification.md` 定案的字；「C1–C4」是本份依 Q8、Q12 授權補寫、列在「待維護者確認」的字。數字 `{上限}` 一律由建立選項的值組字，不寫死。

| 用途                                    | 中文                                                                                                     | 英文                                                                                                                                                               | 出處                                       |
| :-------------------------------------- | :------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------- |
| 第三步卡片標題                          | 啟動設定                                                                                                 | Startup settings                                                                                                                                                   | 規格；英文原型（已在語言檔）               |
| 第三步提示                              | 完成任務建立後，再邀請標記員與審核員加入任務。                                                           | Create the task first, then invite annotators and reviewers to join it.                                                                                            | 規格；英文原型                             |
| 抽樣設定框標題                          | 抽樣設定                                                                                                 | Sampling settings                                                                                                                                                  | 規格；英文原型                             |
| 筆數欄位                                | 每回合抽樣筆數                                                                                           | Sample count per round                                                                                                                                             | 規格；英文原型                             |
| 「?」的可存取名稱                       | 抽樣筆數規則                                                                                             | Sample count rules                                                                                                                                                 | 中文原型；英文 C4                          |
| 範圍提示（泡泡）                        | 每回合抽樣筆數要是 1 到 {上限} 之間的整數（資料集共 {總筆數} 筆，試標只抽其中一部分）。                  | Enter a whole number from 1 to {max}. The dataset has {total} rows, and a dry run samples only part of them.                                                       | Q7                                         |
| 筆數空白或不是整數                      | 請輸入每回合抽樣筆數（整數）。                                                                           | Enter the sample count per round as a whole number.                                                                                                                | Q7                                         |
| 筆數小於 1                              | 每回合抽樣筆數至少要 1 筆。                                                                              | The sample count per round must be at least 1.                                                                                                                     | Q7                                         |
| 筆數不小於總筆數                        | 每回合抽樣筆數要小於資料集總筆數 {總筆數} 筆，請改成 {上限} 筆以下。                                     | The sample count per round must be less than the dataset's {total} rows. Enter {max} or fewer.                                                                     | Q7（{上限} = 總筆數 − 1）                  |
| 資料隔離                                | 資料隔離；預設啟用，避免試標與正式標記資料混用                                                           | Data isolation；On by default so dry-run and official-run data don't get mixed.                                                                                    | 中文規格；英文 Q7（落差 9）                |
| 第四步卡片標題                          | 標記說明                                                                                                 | Annotation guidelines                                                                                                                                              | 規格；英文原型                             |
| 選填提示                                | 此步驟為選填。不上傳說明，仍可完成任務建立。                                                             | This step is optional. You can create the task without uploading guidelines.                                                                                       | 規格；英文原型                             |
| 兩框標題                                | 提供給標記員；提供給審核員                                                                               | For annotators；For reviewers                                                                                                                                      | 規格；英文原型                             |
| 說明欄位                                | 標記說明內容；審核說明內容                                                                               | Annotation guideline content；Review guideline content                                                                                                             | 規格；英文原型                             |
| 說明欄位預留文字                        | 輸入提供給標記員的任務說明、判斷準則與注意事項；輸入通過、修正、無法裁決的判定原則、理由要求與注意事項。 | 原型英文                                                                                                                                                           | 原型                                       |
| 上傳標籤與上傳區                        | 上傳檔案                                                                                                 | Upload files                                                                                                                                                       | 原型                                       |
| 格式提示                                | PDF · PNG / JPG / JPEG / WEBP · Markdown                                                                 | 同左                                                                                                                                                               | 原型                                       |
| 類型標記                                | PDF；圖片；Markdown                                                                                      | PDF；Image；Markdown                                                                                                                                               | 中文規格 §標記說明 第 5 條（E6）；英文原型 |
| 移除鈕的可存取名稱                      | 移除「{檔名}」                                                                                           | Remove "{file}"                                                                                                                                                    | C4                                         |
| 附件格式不支援（含 0 位元組，每檔一行） | 「{檔名}」不是支援的格式，沒有加入。附件只接受 PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。            | "{file}" wasn't added because its format isn't supported. Attachments must be PDF, images (PNG, JPG, JPEG, WebP), or Markdown.                                     | Q8；0 位元組依 P5                          |
| 附件超過大小（每檔一行）                | 「{檔名}」超過 {上限} MB，沒有加入。每個附件最多 {上限} MB。                                             | "{file}" wasn't added because it's larger than {max} MB. Each attachment can be up to {max} MB.                                                                    | C2                                         |
| 附件超過數量（每檔一行）                | 「{檔名}」沒有加入，這一組的附件已達 {上限} 個。                                                         | "{file}" wasn't added because this group already has {max} attachments.                                                                                            | C2                                         |
| 說明超過字數                            | 說明最多 {上限} 字，目前 {字數} 字，請刪減後再建立任務。                                                 | Guidelines can be up to {max} characters. This one has {count}. Shorten it before creating the task.                                                               | C2                                         |
| 強制顯示                                | 開始標記前強制顯示；啟用後，標記員進入作業前必須先閱讀說明                                               | Force display before annotation；Annotators must read the guideline before starting work                                                                           | 規格；英文原型                             |
| 建立任務鈕                              | 建立任務                                                                                                 | Create task                                                                                                                                                        | 規格；英文原型                             |
| 送出中                                  | 建立中…                                                                                                  | Creating…                                                                                                                                                          | 原型                                       |
| 成功通知                                | 任務建立成功，正在前往任務詳情…                                                                          | Task created — opening task detail…                                                                                                                                | 原型                                       |
| 建立失敗                                | 任務沒有建立成功。已填的內容都還在，請再按一次「建立任務」。                                             | The task wasn't created. Everything you entered is still here. Select Create task to try again.                                                                    | Q8                                         |
| 重送衝突                                | 這次建立已經用不同的內容送出過，所以沒有建立新任務。上一次可能已經建立了任務，請先到任務列表確認。       | This creation was already submitted with different content, so no new task was created. The earlier submission may have created a task. Check the task list first. | Q8                                         |
| 權限被收回                              | 無權限建立任務                                                                                           | You don't have permission to create tasks.                                                                                                                         | 規格 Q18；Q8                               |
| 換了帳號                                | 你已在其他分頁切換帳號，這個任務沒有建立。請重新整理後用目前的帳號再試一次。                             | You switched accounts in another tab, so the task wasn't created. Reload and try again with the current account.                                                   | Q6                                         |
| 設定沒過                                | 第二步的設定沒有通過檢查：{面板序號}. {輸出類型名稱}：{原因}。請按「上一步」回去修正。                   | Step 2 settings didn't pass the check: {n}. {output type}: {reason}. Select Back to fix them.                                                                      | C1（原因沿用第二步阻擋列的句子）           |
| 重新整理後資料集要重選                  | 重新整理後需要重新選擇資料集檔案。                                                                       | Select the dataset files again after reloading.                                                                                                                    | 中文 Q2；英文 C3                           |
| 重新整理後附件要重傳                    | 重新整理後需要重新上傳這一組的附件。                                                                     | Upload this group's attachments again after reloading.                                                                                                             | C3                                         |
| F5 與關閉瀏覽器分頁                     | 瀏覽器自己的文字                                                                                         | 同左                                                                                                                                                               | Q4                                         |

## design token 對應

只用 `design/system/tokens/tokens.css` 的語意名稱，經 `src/styles/theme.css` 的對照層取用；不寫色碼與自訂間距。原型寫 `--color-text-soft` 的地方，前端讀 `--color-ink-muted`（#760 clarification P4）。原型的 `font-size` 字面值對到最接近的字級 token（`--text-label`、`--text-caption`、`--text-meta`），不新增字級。

| 用途                         | 語意 token                                                                                                                                                                              |
| :--------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 卡片、卡片標題               | 沿用 StepCard：`--color-white`、`--color-border`、`--radius-lg`、`--shadow-card`                                                                                                        |
| 開頭提示、選填提示、還原說明 | Alert info：`--color-info-bg` 底、`--color-info-border` 框、`--color-info` 字、`--radius-md`；字級 `--text-label`                                                                       |
| 抽樣設定框                   | `--color-slate-50` 底、`--color-border` 框、`--radius-md`、內距 `--space-md`；框標題 `--text-caption`、700 字重、`--color-ink`                                                          |
| 欄位標籤                     | `--text-label`、`--color-ink`                                                                                                                                                           |
| 筆數輸入框、說明欄位         | `--color-white` 底、`--color-border-control` 框、`--radius-md`；焦點 `--color-primary` 與既有 focus ring；`aria-invalid` 時 `--color-error` 框                                          |
| 欄位說明、頁首說明           | 欄位說明 `--color-error`、`--text-label`；頁首 Alert error（`--color-error-bg`、`--color-error-border`、`--color-error`）                                                               |
| 說明泡泡                     | 沿用 Tooltip：`--color-ink` 底、`--color-white` 字；觸發鈕 `--color-ink-muted`、焦點 `--color-primary`；層級 `--z-tooltip`（沿用原語）                                                  |
| 開關列                       | 有框：`--color-white` 底、`--color-border` 框、`--radius-md`、內距 `--space-md`；不帶框：透明。標題 `--text-caption`、600 字重、`--color-ink`；說明 `--text-label`、`--color-ink-muted` |
| 開關                         | 沿用 Switch：關 `--color-border-control` 軌道與 `--color-toggle-thumb` 圓鈕；開 `--color-primary` 軌道與 `--color-on-cta` 圓鈕                                                          |
| 兩組說明框                   | `--color-slate-50` 底、`--color-border` 框、`--radius-lg`、內距 `--space-md`；框標題 `--text-body`、700 字重、`--color-ink`；兩框間距 `--space-md`                                      |
| 上傳區                       | `--color-border` 2px 虛線、`--color-slate-50` 底、`--radius-md`；hover 與拖曳中 `--color-primary` 框、`--color-primary-soft-bg` 底；停用時降低不透明度；圖示與提示 `--color-ink-muted`  |
| 附件列                       | `--color-white` 底、`--color-border` 框、`--radius-md`；列間距 `--space-xs`；檔案圖示 `--color-primary`；檔名 `--text-label`、`--color-ink`                                             |
| 類型標記                     | Badge neutral：`--color-border` 框、`--color-ink-muted` 字；圓角 `--radius-sm`；字級 `--text-meta`                                                                                      |
| 移除鈕                       | Button `ghost`、`--color-ink-muted` 圖示（hover 見 M2）                                                                                                                                 |
| 建立結果說明框               | Alert error                                                                                                                                                                             |
| 成功與附件錯誤通知           | 沿用 Toast 的 success、error                                                                                                                                                            |
| 操作列                       | 沿用 #759                                                                                                                                                                               |
| 過場                         | `--dur-fast`；`prefers-reduced-motion` 時不做過場、開關不滑動、`scrollTo` 與 `scrollIntoView` 一律 `auto`                                                                               |

圖示一律 Lucide：提示框與還原說明 `CircleAlert`（照原型的驚嘆號圓）、上傳區 `Upload`、附件 `File`、移除 `X`、建立結果說明 `CircleAlert`、上一步 `ChevronLeft`、下一步 `ChevronRight`（「建立任務」不帶圖示）、送出中 `LoaderCircle`（Button 內建，M1）。

## 響應式與 a11y

**斷點**：共用 767／768（brand.md）。第三、四步沒有兩欄，不用 1100 與 480。

| 項目                     | 桌面                                              | 手機                             |
| :----------------------- | :------------------------------------------------ | :------------------------------- |
| 抽樣設定框               | 單欄（原型 `.startup-layout-single`）；輸入框整寬 | 同左                             |
| 開關列                   | 標題說明在左、開關在右，同一列                    | 同左；說明換行，開關不換到下一行 |
| 兩組說明框               | 上下排                                            | 同左                             |
| 附件列                   | 圖示、檔名、類型、移除鈕同一行                    | 同左；檔名截斷                   |
| 建立結果說明框、還原說明 | 整寬                                              | 同左                             |
| 操作列                   | 沿用 #759：「取消」靠左、其餘靠右                 | 沿用 #759：可換行                |

S213（手機完整操作）：四步的填寫與驗證、設定與預覽、抽樣與資料隔離、上傳或略過、取消返回都在 390 寬做得到；驗證錯誤在欄位下方與頁首都看得到；整頁沒有橫向捲軸（第二步的表格在容器內橫捲不算頁面橫捲，沿用 #759）。

**a11y**：

- 換步時焦點移到新卡片標題（`h2`、`tabIndex=-1`，沿用）。
- 筆數輸入框：`<Label htmlFor>`；`aria-describedby` 連到範圍提示泡泡與說明；沒過時 `aria-invalid="true"`；`min="1"`、`max={總筆數−1}` 只作提示，檢查以筆數規則為準。
- 「?」：可聚焦的按鈕，以「抽樣筆數規則」命名；聚焦或 hover 顯示泡泡，Esc 收起（Radix Tooltip 提供，補 tooltip.md 的「未觀察到」）。
- 開關：`Switch` 是 `role="switch"`、`aria-checked`，以列標題命名、`aria-describedby` 指說明；Space 切換；有可見的焦點外框。
- 說明欄位：`<Label htmlFor>` 關聯；超過字數時 `aria-invalid` 並以 `aria-describedby` 連到說明。
- 上傳區：真的 `<button>`，可存取名稱含所屬組別（「提供給標記員：上傳檔案」），Enter／Space 開檔案選擇器；檔案輸入不進 Tab 順序；送出中 `aria-disabled`。
- 附件清單：`<ul>`；每列移除鈕以「移除「{檔名}」」命名；移除後焦點依「移除附件」那一段移動。
- 頁首說明 `aria-live="polite"`（沿用）；建立結果說明框 `role="alert"` 並接焦點；附件錯誤通知沿用 Toast 的播報。
- 「建立任務」送出中：`aria-busy="true"`、`aria-disabled="true"`，焦點留在按鈕上（Button `loading`）。
- 對比：狀態色都用語意 token；開關的開與關除了顏色還有圓鈕位置。

## 待決問題

無。本份原列的問題都已由 `clarification.md`（e421f147）定案；依授權補寫的文案與代為決定的差異列在「待維護者確認」，不擋合併。

## 阻擋

無。錯誤對照已依 `api-contract.md` 對齊，含 Q6 的 `403 TASK_CREATE_ACCOUNT_MISMATCH`（平台先判「新增任務」那一格、再核對帳號）。
