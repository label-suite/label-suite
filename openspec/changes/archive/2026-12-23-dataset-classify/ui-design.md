# UI Design

本次改兩個既有頁面：新增任務多一步「欄位分類」；任務詳情的草稿可以追加、換掉或補上資料集。發布試標被擋時，另外說出測試集缺答案的是哪幾筆。

用詞同 `system-analysis.md`：**已匯入的檔案**是任務現在綁定的版本裡的檔案，**新檔案**是這次剛選、還在瀏覽器裡的檔案。「決定 n」指 [#1200 的規劃決定](https://github.com/label-suite/label-suite/issues/1200)第 n 題。

依據：

- 規格以 `origin/main`（`0d26b168`，已含 #1249）為準。
- 第二步以維護者看過的四張圖為準（下稱核可圖 1–4）：[artifact](https://claude.ai/artifact/MuKDcBvXmhYNnUxbt4xmVc)、[裁定留言](https://github.com/label-suite/label-suite/issues/1144#issuecomment-7946347282)。圖 1 是桌面、圖 2 是**沒有採用**的替代方案、圖 3 是沒分類完、圖 4 是手機。
- 任務詳情以 `design/prototype/pages/task-management/task-detail.html` 為準。原型沒有的五處以[補圖 a–e](https://claude.ai/artifact/WRAYTdH8zCGn3Fm1NMQUoo)為準；主 session 依授權採用，維護者可覆核（[畫面對照](https://github.com/label-suite/label-suite/issues/1200#issuecomment-7960107290)）。
- `task-new.html` 是凍結頁，不改；和它的差異照規格 03-02 Q40 登記。
- 本 change 的決議與修正見 `clarification.md`（Q1–Q6、P1–P11）。

## 頁面與路由

沒有新路由，網址、頁籤種類與瀏覽器標題都不變。

| 路由                                                  | 頁面                                                     | 對應的規格                                                   | 需要的角色                                                 |
| :---------------------------------------------------- | :------------------------------------------------------- | :----------------------------------------------------------- | :--------------------------------------------------------- |
| `/task-management/task-new`                           | `TaskNewPage`（沿用）                                    | 03-02 §五個步驟、§分類欄位、§建立任務、§離開這一頁與重新整理 | 平台成員、系統管理員                                       |
| `/task-management/task-detail?task_id=…&tab=settings` | `TaskDetailPage`（沿用），設定的「基本資料」「標記設定」 | 03-03 §設定分頁的區塊導覽與編輯、§基本資料、§標記設定        | 編輯：專案負責人，而且任務是草稿。檢視：專案負責人、審核員 |
| `/task-management/task-detail?task_id=…`              | `TaskDetailPage`（沿用），概覽的「下一步」卡片           | 05-03 §誰讀得到什麼 第 6 條、S60、S61                        | 專案負責人                                                 |

| 動作                         | 去處                                               |
| :--------------------------- | :------------------------------------------------- |
| 第一步「下一步」             | 欄位分類；焦點到卡片標題「欄位分類」               |
| 欄位分類「上一步」「下一步」 | 基本資料；標記設定檔                               |
| 建立成功                     | 任務詳情，取代歷史紀錄（沿用）                     |
| 任務詳情儲存成功             | 留在同一區塊，回到檢視狀態，焦點到「編輯」（沿用） |

目前在第幾步照舊不寫進網址。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

**還沒改。** 這次派工不准動 `docs/`，而且該文件寫明只記已合併的程式。由 `frontend-developer` 在實作的同一個 PR 改，`tasks.md` 要列一項。

| 節              | 異動 | 摘要                                                                                |
| :-------------- | :--- | :---------------------------------------------------------------------------------- |
| §路由           | 修改 | 新增任務改成五步，多第二步「欄位分類」；任務詳情的基本資料可以改資料集              |
| §頁面與功能元件 | 修改 | 新增 `features/task-management/dataset-classification/`；拿掉 `DatasetSummaryField` |
| §已知限制       | 刪除 | 「沒有檔案清單與換資料集」「標記預覽用範例文本」兩項                                |

## 元件樹

「沿用」後面有說明的，是既有檔案要擴充。設計系統沒有規格的寫「設計系統無」。路徑都在 `frontend/src/` 底下；`T/` 是 `features/task-management/`。

分類與審查在同一個 feature 的兩個流程都要用，所以放 `T/dataset-classification/`，不放進 `task-new/`，也不放共用的 `components/`（只有一個 feature 用到，F5）。

```text
TaskNewView                         沿用 T/task-new/task-new-view.tsx（四步改五步）
├─ TaskNewHeader                    設計系統無：沿用 T/task-new/task-new-header.tsx（副標題改「五個」）
├─ StepOneBlockerBanner             alert-banner.md：沿用 T/task-new/step-one-blocker-banner.tsx（第二步也用）
├─ StepIndicator                    step-indicator.md：沿用 T/task-new/step-indicator.tsx（多 classification）
├─ DatasetRestoreNotice             alert-banner.md：沿用 T/task-new/dataset-restore-notice.tsx
├─ ClassificationCard               card.md：新建，放 T/task-new/classification/classification-card.tsx（外框用既有 StepCard）
│  └─ DatasetClassification         設計系統無：新建，放 T/dataset-classification/dataset-classification.tsx
│     ├─ Alert（info，沒有圖示）      alert-banner.md：沿用 components/ui/alert.tsx
│     ├─ ClassificationFileButtons  設計系統無：新建，放 T/dataset-classification/classification-file-buttons.tsx
│     ├─ ClassificationSummary      設計系統無：新建，放 T/dataset-classification/classification-summary.tsx
│     │  └─ Button（neutral-outline、xs）×2  button.md：沿用 components/ui/button.tsx
│     ├─ ClassificationRows         設計系統無：新建，放 T/dataset-classification/classification-rows.tsx
│     │  ├─ Badge（neutral）          badge.md：沿用 components/ui/badge.tsx
│     │  ├─ NativeSelect            list-toolbar.md：沿用 components/ui/list-toolbar.tsx
│     │  ├─ Button（ghost、xs）「看內容」 button.md：沿用 components/ui/button.tsx
│     │  └─ FieldError              input.md：沿用 components/field-error.tsx
│     ├─ PrivacyReviewForm          設計系統無：新建，放 T/dataset-classification/privacy-review-form.tsx
│     │  ├─ 三選一                   設計系統無：原生 fieldset 與 radio，寫在同一個檔案
│     │  ├─ Textarea                input.md：沿用 components/ui/textarea.tsx
│     │  ├─ Button（outline）「選擇檔案」 button.md：沿用 components/ui/button.tsx
│     │  └─ GuidelineFileRow        設計系統無：沿用 T/task-new/guidelines/guideline-file-row.tsx
│     ├─ ColumnContentDialog        modal.md：新建，放 T/dataset-classification/column-content-dialog.tsx
│     └─ ApplyClassificationDialog  modal.md：新建，放 T/dataset-classification/apply-classification-dialog.tsx
├─ CreateTaskError                  alert-banner.md：沿用 T/task-new/create/create-task-error.tsx（多資料集的錯誤）
└─ WizardActionBar                  設計系統無：沿用 T/task-new/wizard-action-bar.tsx（第五步才是建立任務）
   └─ UploadWaitNote                設計系統無：新建，放 T/dataset-classification/upload-wait-note.tsx

BasicInfoSection                    沿用 T/task-detail/settings/basic-info/basic-info-section.tsx
├─ SectionActions                   button.md：沿用 T/task-detail/settings/section-actions.tsx
├─ UploadWaitNote                   同上一個；在標題列下方，不在停用的表單裡
├─ BasicInfoView                    設計系統無：沿用 T/task-detail/settings/basic-info/basic-info-view.tsx（資料集寫總筆數）
├─ BasicInfoEditor                  沿用 T/task-detail/settings/basic-info/basic-info-editor.tsx
│  ├─ TaskNameField                 input.md：沿用 T/task-new/task-name-field.tsx
│  ├─ DatasetEditField              設計系統無：新建，放 T/task-detail/settings/basic-info/dataset-edit-field.tsx
│  │  │                             （取代並刪除 dataset-summary-field.tsx）
│  │  ├─ Alert（info）「還沒有資料集」 alert-banner.md：沿用 components/ui/alert.tsx
│  │  ├─ DatasetDropZone            設計系統無：沿用 T/task-new/dataset/dataset-drop-zone.tsx
│  │  ├─ ImportedFileRow            設計系統無：新建，放 T/task-detail/settings/basic-info/imported-file-row.tsx
│  │  ├─ DatasetFileRow             設計系統無：沿用 T/task-new/dataset/dataset-file-row.tsx（多一個可選的說明字「新檔案」）
│  │  ├─ DatasetRejections          input.md：沿用 T/task-new/dataset/dataset-rejections.tsx
│  │  └─ DatasetPreviewDialog       modal.md：沿用 T/task-new/dataset/dataset-preview-dialog.tsx（只給新檔案）
│  ├─ FieldPreview                  data-table.md：沿用 T/task-new/field-preview/field-preview.tsx
│  │  │                             （改成由外面給資料與動作，兩頁共用；多「來源不能換」）
│  │  └─ RecordSourceBar、FieldPreviewTable、ListTitlePreview、DialogueFields  沿用同目錄的檔案
│  ├─ FieldRoleList                 data-table.md：沿用 T/task-detail/settings/basic-info/field-role-list.tsx
│  │                                （只剩「沒有讀取資料集的權限」時用）
│  ├─ DatasetClassification         同新增任務；只有新檔案
│  └─ OutputSelectionFields         chip.md：沿用 T/task-new/output-selection/output-selection-fields.tsx
├─ SaveImpactDialog                 modal.md：沿用 T/task-detail/settings/save-impact-dialog.tsx
└─ SectionSaveError                 input.md：沿用 T/task-detail/settings/section-save-error.tsx（多資料集的錯誤）

LabelSettingsEditor                 沿用 T/task-detail/settings/label-settings/label-settings-editor.tsx（預覽改用第一筆真實資料）

NextStepCard                        card.md：沿用 T/task-detail/overview/next-step-card.tsx
└─ MissingAnswerAlert               alert-banner.md：新建，放 T/task-detail/overview/missing-answer-alert.tsx
```

`GuidelineFileRow`、`FieldPreview`、`DatasetFileRow` 等仍留在 `task-new/`，因為任務詳情已經從同一個 feature 直接引用它們，F1 允許。

## 資料來源

名稱依 `system-design.md`；欄位與錯誤代碼以 `api-contract.md` 為準。

| 區塊                                                                        | operationId                                                            | 快取鍵／失效時機                                                                                                       |
| :-------------------------------------------------------------------------- | :--------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- |
| 新增任務的選項與所有上限                                                    | `getTaskCreationOptions`                                               | 沿用；上限都從 `limits` 讀，不寫死                                                                                     |
| 任務詳情的選項與所有上限                                                    | `getTaskSettingsOptions`                                               | 沿用；同一組 `limits`。**不得**改用上一支，它要「建立任務」的權限，沒有的專案負責人會得到 `403`                        |
| 分類、審查、檔案內容（新檔案）                                              | 不呼叫平台，瀏覽器讀檔                                                 | 新增任務的暫存；任務詳情的編輯內容                                                                                     |
| 建立任務                                                                    | `createTask`（多 `dataset`、`datasetFiles`、`reviewEvidence`）         | 成功後讓任務列表失效，並清掉暫存                                                                                       |
| 檢視的總筆數                                                                | `getTaskSettingsDetail` 的 `totalItemCount`                            | 沿用；檢視狀態的欄位與項目，照 `fieldOrder` 的順序列出，不照 `fieldRoles` 物件的鍵順序                                 |
| 已匯入檔案的檔名與大小；可公開欄位的名稱、型別、缺值；前 3 筆與對話串的形狀 | `getTaskDataset`                                                       | **只有**基本資料的編輯用；有讀取權限的專案負責人按「編輯」才讀；儲存後失效；離開編輯就從快取移除                       |
| 標記預覽的第 1 筆                                                           | `getTaskLabelPreview`                                                  | **只有**標記設定的編輯用；回應只有輸入與背景，沒有檔名、大小與輸出。離開編輯就從快取移除；儲存基本資料後失效           |
| 影響確認                                                                    | 有動檔案：`createTaskDatasetImpact`；沒有：`createTaskBasicInfoImpact` | 不快取；有動檔案時上傳前一定先呼叫                                                                                     |
| 儲存基本資料                                                                | 有動檔案：`updateTaskDataset`；沒有：`updateTaskBasicInfo`             | 成功後讓 `getTask`、`getTaskSettingsDetail`、`getTaskOverview`、`getTaskDataset`、`getTaskLabelPreview` 與任務列表失效 |
| 能不能讀取、匯入資料集                                                      | `getTask` 的 `viewer`（多兩個布林）                                    | 沿用                                                                                                                   |
| 發布試標                                                                    | `createTaskPublication` 的 `missing_answer_total`、`missing_answer`    | 結果只放元件狀態，不進快取                                                                                             |

狀態放哪裡：

- 伺服器狀態用 TanStack Query。`tab`、`section` 照舊放網址，本次沒有新的網址參數。
- 分類、審查與新檔案放既有的兩個 store：新增任務的暫存、設定的編輯內容。不加新的全域 store。
- 選中哪一個檔案、哪個視窗打開，放元件自己的狀態。
- **檔名、分類與審查都不寫進網址、瀏覽器標題或 console。**

## 互動規則

### 第二步與任務詳情共用

1. 分類從「請選擇」開始。有用途的欄位，三種受保護在選單裡看得到但不能選；**系統不代選**「可公開」。
2. 還沒完成的原因一進來就顯示，不等按下按鈕（規格 03-02 §什麼時候才能離開欄位分類）。一格只顯示一句，順序：還沒分類 → 用途衝突 → 切分有兩欄 → 切分的值不合法。
3. 檔案按鈕的第二行：「{n} 欄都已分類・審查完成」是成功色；只要有一樣沒完成就整行用錯誤色。用途衝突或切分不合法時，前半寫「分類有問題」（N1）。
4. 選了「資料切分」後，由背景程式檢查全部紀錄；檢查中那一格寫 N2，這時不能往下。
5. 「把這份分類套用到其他檔案」只有一個新檔案時不出現；有兩個以上而目前這份沒分類完時停用。按下先開確認視窗，焦點在「取消」。
6. 「看內容」只出現在陣列與物件。視窗顯示那一欄第一筆的完整內容，唯讀，內容分頁載入（同單檔預覽）。
7. 證明文件附上後，「選擇檔案」仍在；再選一份就擋下並說明 N7，原本那份不變。
8. 換了資料列來源 → 開頭說明下方出現警告「已換資料列來源，請重新分類。」，選了任何一欄的分類就收起。
9. 把清單標題用的欄位標成受保護 → 清單標題退回自動，開頭說明下方出現警告 N25，和第 8 條同一個位置，兩句都有時各一行。這一步留著 N25，直到那一欄改回可公開；回第一步時，清單標題旁照舊寫既有的「原本選定的欄位已不可用，清單標題已改回自動。」，直到重新選一次（規格 03-02 §清單標題 第 11 條）。

### 任務詳情的資料集

| 情況                                | 畫面                                                                                                                                                                   |
| :---------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 只有已匯入的檔案                    | 檔案列、欄位預覽；沒有「欄位分類」區塊                                                                                                                                 |
| 加了新檔案                          | 欄位預覽之下、任務類型之上，多出「欄位分類」區塊，只列新檔案                                                                                                           |
| 還有任何已匯入的檔案                | 資料列來源的下拉停用，下方寫規格 03-03 §基本資料 第 17 條的那一句                                                                                                      |
| 已匯入的全部移除                    | 沒有檔案時欄位預覽收起；加了新檔案後重新偵測來源，下拉可以用                                                                                                           |
| 移除                                | 立即從清單拿掉、不另外確認，因為要按「儲存」才生效；「取消」全部還原。移除**已匯入**的檔案會重設用途：原本有指定過就在欄位預覽標題下方寫 N27，改了任何一欄的用途後收起 |
| 舊草稿                              | 資料集標籤下方一則提示 N12；選好檔案後才出現欄位預覽，存過的用途照決定 6 保留                                                                                          |
| 只有存過的用途少了欄位              | 欄位預覽標題下方寫 N13                                                                                                                                                 |
| 沒有「05 資料匯入與版本」的新增權限 | 檔案列照顯示，但沒有上傳區與移除；資料集標籤下方寫 N14。其他欄位照常能改（決定 14）。舊草稿一定要先有資料集才能存，所以「儲存」停用，並加寫 N14 的第二句               |
| 連讀取權限也沒有                    | 只寫總筆數與 N15；欄位用途改用 `FieldRoleList`                                                                                                                         |

欄位表只列**每個檔案都可公開**的欄位。不寫「另有幾欄」，也不因為新檔案的欄位比較多而說差在哪裡。平台回報欄位不同時，只寫 N16。

### 儲存與建立

1. 「儲存」不因為沒分類完而停用（沿用這一頁的做法）。按下時還有問題 → 不送出，焦點到第一個有問題的控制項；「欄位分類」區塊最上方有一句第一個問題，等於新增任務的頁首說明。
2. 沒有檔案 → 上傳區框線變錯誤色，下方「至少要有一個資料集。」，焦點到上傳區。舊草稿只改名稱也一樣（決定 5）。
3. 檔案有變動 → 先出現既有的影響確認；確認後才上傳。
4. 帶著檔案送出時顯示 N17（決定 11）。按鈕維持等待狀態；「取消」「上一步」不能按。只改用途、名稱時不顯示 N17。
5. 表單在送出中不能改；離開這一頁由既有的離開提示與瀏覽器提示處理。切到別的工作頁籤不會中斷。
6. 失敗 → 檔案、分類與審查全部留著，可以再按一次。
7. **沒有得到明確的成功或拒絕**時，建立任務用同一次的識別再送；換檔不自動重送，先重新讀取，按鈕保持等待（決定 9）。有平台外層的 `4xx` 是明確拒絕，照 §錯誤碼對到畫面上的字。其餘分兩種：

   - **平台回了錯誤**：有平台外層的 `5xx`（`INTERNAL_ERROR`）。這次請求已經結束，但有可能存好之後才出錯，所以仍要重讀。
   - **沒有平台的回應**：斷線、逾時，或 `502`、`503`、`504` 等沒有平台外層的回應。平台可能還在處理。

   重讀到的結果：

   | 讀到                                    | 畫面                                                                                                                                        |
   | :-------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------ |
   | 已換好                                  | 回到檢視狀態，通知「基本資料已更新」                                                                                                        |
   | `revision` 沒變，平台回了錯誤           | 確定沒有存。留在編輯，內容都在，卡片下方寫既有的「儲存失敗，變更都沒有生效。…」（`role="alert"`），焦點留在「儲存」，可以再按（03-03-S382） |
   | `revision` 沒變，沒有平台的回應         | 留在編輯，內容都在，寫 N36。**不得**寫「變更都沒有生效」                                                                                    |
   | 別人先存                                | 留在編輯，既有的「這個區塊在你編輯時已經被更新…」                                                                                           |
   | 任務已離開草稿（`409 TASK_NOT_DRAFT`）  | 離開編輯、丟掉新檔案，回到檢視狀態；警告通知 N28，焦點到停用的「編輯」                                                                      |
   | 失去任務權限（設定也是 `403` 或 `404`） | 任務詳情既有的整頁無權限畫面，編輯內容清掉                                                                                                  |
   | 只有資料集讀不到（`403`），設定讀得到   | 離開編輯、丟掉新檔案，回到檢視狀態；警告通知寫 N14 第一句（只關掉新增）或 N15（關掉讀取）。不猜這次有沒有成立，筆數照重讀到的               |
   | 重讀本身連不上或 `5xx`                  | 留在編輯，N18                                                                                                                               |
   - 同一次編輯裡，前面有一次沒有平台的回應時，那一次可能還在處理；之後就算平台回了錯誤、`revision` 沒變，也寫 N36。
   - N36 與 N18 寫在標題列下方，就是 N17 原本的位置，用警告色；兩句放同一個一直存在的 `role="status"` 容器，唸一次。焦點留在「儲存」，它恢復可以按。
   - 再按「儲存」→ 先重新讀取一次：已換好就不再上傳，照上表；還是沒變才重送。重送得到 `409` 或 `403` 也照上表。
   - 沒動檔案的儲存（`updateTaskBasicInfo`）也分這兩種，只是「已換好」改成比對重讀到的內容和送出的是否相同。
   - 「儲存失敗，變更都沒有生效。…」只用在兩種情況：明確拒絕而沒有更具體的字可寫；平台回了錯誤，而且重讀後 `revision` 沒變。

8. 筆數不同 → 通知用警告樣式，第一行是成功的句子，第二行「實際匯入 {n} 筆，和剛才顯示的 {m} 筆不同。」整頁一次只有一則通知，所以合成一則。建立任務在前往任務詳情之後顯示，換檔在同一頁顯示。
9. 建立成功後，瀏覽器裡的暫存清不掉（決定 13）→ 不影響建立。任務詳情的成功通知改用警告樣式，第二行寫 N26；和第 8 條同時發生就再多一行。下次打開平台先清完才讀暫存；仍清不掉就不讀，從空白的第一步開始。

### 發布試標被擋

1. 沒滿足的條件只剩資料集那一項時，發布鈕仍可按，那一列照樣是未滿足；還有別的條件沒滿足就停用（規格 03-03 §概覽 第 18 條、Q123）。回應有 `missing_answer_total` → 在「下一步」卡片的按鈕下方、條件清單上方出現紅色說明；不另外跳通知。沒有這一項時照既有做法。
2. 有位置時依檔案分組，寫「第 n 個檔案」與筆數；不寫檔名。筆數是平台給的原位置，不換算。
3. 同時是標記員時平台不給位置，畫面寫 N22；只有總筆數。
4. 還有其他沒滿足的條件 → 那些照舊用通知說明。
5. 再按一次發布、切到別的分頁或離開就清掉；不存進瀏覽器，也不寫進紀錄。

### 舊的暫存

內容全部還原。原本停在第一步的回第一步，其他都回到「欄位分類」（決定 12）。資料集存不下時停在原本那一步，沿用既有的「重新整理後需要重新選擇資料集檔案。」；只有證明文件存不下時寫 N8，不擋「下一步」。

## 誰看得到什麼

| 誰                   | 看得到                                           | 任何地方都不能有                                       |
| :------------------- | :----------------------------------------------- | :----------------------------------------------------- |
| 建立者，在新增任務   | 自己檔案的全部內容與分類                         | —                                                      |
| 專案負責人，編輯草稿 | 新檔案的全部；已匯入檔案的檔名、大小與可公開欄位 | 已匯入檔案的受保護欄位名稱、**有幾欄**、審查與證明文件 |
| 專案負責人，檢視     | 總筆數                                           | 檔名、分類                                             |
| 審核員               | 總筆數、有用途的欄位                             | 檔名、大小、沒有用途的欄位、任何分類                   |
| 標記員               | 本次沒有給他任何新東西                           | 分類、檔名、總欄數、有沒有答案、測試集筆數             |

- 專案負責人如果也是標記員，在編輯畫面照專案負責人那一列。所以已匯入的那一側不顯示分類，也不顯示欄數。
- 載入中的骨架固定三列，不隨欄位數改變。錯誤說明、提示文字、給螢幕閱讀器的文字都守同一條。
- 清單標題選「自動」而 `id` 受保護時，預覽顯示列號，不說原因。

## 畫面狀態

| 狀態          | 新增任務第二步                            | 任務詳情的資料集                                                    | 標記設定的預覽                      | 發布被擋                       |
| :------------ | :---------------------------------------- | :------------------------------------------------------------------ | :---------------------------------- | :----------------------------- |
| loading       | 檔案在第一步已讀完；檢查切分時那一格寫 N2 | 上傳區照顯示但停用；下方三列骨架，`aria-busy`                       | 預覽位置一塊骨架                    | 發布按鈕等待中（沿用）         |
| error         | 暫存失效時用既有的重新選檔說明            | 骨架換成 N19 與「重試」；其他欄位照常能改，但資料集在讀到之前不能改 | 改用範例文本，上方寫 N20 與「重試」 | 沒有回應時沿用既有通知         |
| empty         | 不會發生：沒有檔案到不了這一步            | 舊草稿：N12 加上傳區。檢視狀態寫「—」                               | 改用範例文本，寫 N21                | 沒有缺答案就不出現             |
| 無權限（403） | 沿用整頁的「無權限建立任務」              | 失去任務權限：沿用整頁的無權限畫面。只缺資料集權限：N14 或 N15      | 改用範例文本，寫 N15                | 沿用整頁的無權限畫面           |
| 欄位被遮蔽    | 不適用，都是自己的檔案                    | 受保護的欄位**不列出，也不說沒列**（決定 2）                        | 同左                                | 位置被省略時明說 N22，不留空白 |
| 驗證錯誤      | 欄位下方與頁首各一句                      | 欄位下方與區塊上方各一句                                            | 沿用                                | 不適用                         |
| 送出中        | 第五步：N17                               | N17                                                                 | 沿用                                | 沿用                           |

## 文案

除了標明的那一句，規格只給中文。下表的中文照規格與核可圖逐字用，英文是本份補寫的（F6 的畫面文字通則）。大括號是變數。

### 規格或核可圖有的字

| 中文                                                                                                             | 英文                                                                                                                                                                        | 出處                                         |
| :--------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------- |
| 依序完成五個步驟以建立標記任務                                                                                   | Complete five steps to create an annotation task                                                                                                                            | §五個步驟                                    |
| 欄位分類                                                                                                         | Column classification                                                                                                                                                       | 同上                                         |
| 決定每一欄能不能給標記員看。標成受保護的欄位，標記員在任何地方都看不到；匯入之後，你也不能再從平台讀回它的內容。 | Decide whether annotators can see each column. Annotators never see a protected column anywhere, and after import you can't read its content back from the platform either. | §逐欄選分類 第 1 條                          |
| {n} 欄都已分類・審查完成                                                                                         | All {n} columns classified · Review complete                                                                                                                                | 核可圖 1                                     |
| {n} 欄未分類・審查未完成                                                                                         | {n} columns not classified · Review incomplete                                                                                                                              | 核可圖 3                                     |
| 可公開 {a}・標準答案 {b}・資料切分 {c}・個資或其他 {d}・未分類 {e}                                               | Public {a} · Ground truth {b} · Data split {c} · Personal or other {d} · Not classified {e}                                                                                 | 核可圖 1                                     |
| 欄位／第一筆的內容／用途（在基本資料設定）／分類；手機：第一筆／用途                                             | Column / First record / Role (set in Basic info) / Classification; phone: First record / Role                                                                               | 核可圖 1、4                                  |
| 請選擇／可公開／受保護：標準答案／受保護：資料切分／受保護：個資或其他                                           | Choose / Public / Protected: ground truth / Protected: data split / Protected: personal data or other                                                                       | 第 4、5 條                                   |
| 不使用                                                                                                           | Not used                                                                                                                                                                    | 核可圖 1                                     |
| 其餘都標成「個資或其他」                                                                                         | Mark the rest as "Personal data or other"                                                                                                                                   | 第 7 條                                      |
| 把這份分類套用到其他檔案                                                                                         | Apply this classification to the other files                                                                                                                                | §多個檔案 第 1 條                            |
| 這一欄有用途，只能是可公開。                                                                                     | This column has a role, so it can only be public.                                                                                                                           | 第 6 條                                      |
| 看內容                                                                                                           | View content                                                                                                                                                                | 第 10 條                                     |
| 裡面的所有子欄位都會一起公開。                                                                                   | All fields inside it become public too.                                                                                                                                     | 第 10 條                                     |
| 這個檔案沒有標準答案欄位。                                                                                       | This file has no ground truth column.                                                                                                                                       | 第 11 條                                     |
| 這個檔案有測試集，但沒有標準答案欄位。可以建立任務，但不能發布試標。                                             | This file has a test set but no ground truth column. You can create the task, but you can't publish a trial round.                                                          | 第 11 條                                     |
| 還沒有分類，請選擇可公開或受保護。                                                                               | Not classified yet. Choose public or protected.                                                                                                                             | §卡控機制                                    |
| {檔名} 的「{欄位}」還沒有分類，請選擇可公開或受保護。                                                            | "{column}" in {file} isn't classified yet. Choose public or protected.                                                                                                      | 同上                                         |
| 「{欄位}」的用途是{用途}，不能受保護。請改成可公開，或回基本資料把用途改成不使用。                               | "{column}" has the role {role}, so it can't be protected. Make it public, or go back to Basic info and set its role to not used.                                            | 同上                                         |
| 一個檔案只能有一欄是資料切分。                                                                                   | A file can have only one data split column.                                                                                                                                 | 同上                                         |
| 「{欄位}」有 {n} 筆的值不是訓練、驗證或測試，請修正來源檔後重新上傳。                                            | {n} records in "{column}" aren't train, validation or test. Fix the source file and upload it again.                                                                        | 同上                                         |
| 個資審查：{檔名}                                                                                                 | Personal data review: {file}                                                                                                                                                | 核可圖 1                                     |
| 審查結果；這個檔案沒有個資或敏感內容／有，相關欄位都已標成受保護／有，上傳前已經去識別化                         | Review result; This file has no personal data or sensitive content / It does, and those columns are marked as protected / It did, and it was de-identified before upload    | §個資審查 第 2 條                            |
| 審查依據；只寫依據，不要貼上資料裡的真實個資。最多 500 字。                                                      | Basis for the review; Write only the basis. Don't paste real personal data from the file. Up to 500 characters.                                                             | 第 3 條                                      |
| 例：依哪一份同意書或去識別化程序、什麼時候、由誰檢查過                                                           | Example: which consent form or de-identification procedure, when, and who checked it                                                                                        | 核可圖 3                                     |
| 證明文件（選填）；選擇檔案                                                                                       | Evidence (optional); Choose file                                                                                                                                            | 核可圖 1                                     |
| PDF、圖片（PNG、JPG、JPEG、WebP）或 Markdown。標記員與審核員看不到。                                             | PDF, image (PNG, JPG, JPEG, WebP) or Markdown. Annotators and reviewers can't see it.                                                                                       | 核可圖 1                                     |
| 請選擇審查結果。／請寫下審查依據。                                                                               | Choose a review result. / Write the basis for the review.                                                                                                                   | §卡控機制                                    |
| 還沒有任何欄位標成受保護，請修改分類或審查結果。                                                                 | No column is marked as protected yet. Change the classification or the review result.                                                                                       | 同上                                         |
| 已換資料列來源，請重新分類。                                                                                     | The record source changed. Classify the columns again.                                                                                                                      | §多個檔案 第 4 條                            |
| 實際匯入 {n} 筆，和剛才顯示的 {m} 筆不同。                                                                       | {n} records were imported, not the {m} shown before.                                                                                                                        | §建立任務 第 9 條                            |
| 要換資料列來源，請先移除已匯入的檔案。                                                                           | To change the record source, remove the imported files first.                                                                                                               | 03-03 §基本資料 第 17 條（中英文都由規格定） |
| 「{檔名}」：資料集超過 10 個檔案上限                                                                             | "{file}": the dataset is over the limit of 10 files                                                                                                                         | §上傳資料集 第 12 條                         |
| 「{檔名}」：所有檔案合計超過 400 MB 上限                                                                         | "{file}": the files together are over the 400 MB limit                                                                                                                      | 同上                                         |
| 「{檔名}」：資料列合計 {n} 筆，超過 200,000 筆上限                                                               | "{file}": {n} records in total, over the limit of 200,000                                                                                                                   | 同上                                         |
| 「{檔名}」：欄位超過 1,000 個上限                                                                                | "{file}": over the limit of 1,000 columns                                                                                                                                   | 同上                                         |
| 「{檔名}」：第 {n} 筆超過 1 MB 上限                                                                              | "{file}": record {n} is over the 1 MB limit                                                                                                                                 | 同上                                         |
| 「{檔名}」：第 {n} 筆有同名的欄位，請修正來源檔後重新上傳                                                        | "{file}": record {n} has columns with the same name. Fix the source file and upload it again.                                                                               | 同上                                         |
| 「{檔名}」有同名的欄位，請修正來源檔後重新上傳                                                                   | "{file}" has columns with the same name. Fix the source file and upload it again.                                                                                           | 同上                                         |
| 「{檔名}」：第 {n} 筆有平台存不下的數字，請修正來源檔後重新上傳                                                  | "{file}": record {n} has a number the platform can't store. Fix the source file and upload it again.                                                                        | 同上                                         |
| 「{檔名}」：第 {n} 筆的內容超過 100 層，請修正來源檔後重新上傳                                                   | "{file}": record {n} is nested more than 100 levels deep. Fix the source file and upload it again.                                                                          | 同上                                         |

上限的數字由 `limits` 帶入。型別、用途選項、證明文件的格式與大小錯誤、「至少要有一個資料集。」、「重試」沿用語言檔既有的字。

### 任何頁面都沒有給的字

| #   | 用在哪裡                                                               | 中文                                                                                                                                                                                                                                                                           | 英文                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| :-- | :--------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1  | 檔案按鈕，分類有衝突                                                   | 分類有問題                                                                                                                                                                                                                                                                     | Classification needs fixing                                                                                                                                                                                                                                                                                                                                                                                                                |
| N2  | 檢查資料切分的值                                                       | 正在檢查這一欄的值…                                                                                                                                                                                                                                                            | Checking this column's values…                                                                                                                                                                                                                                                                                                                                                                                                             |
| N3  | 「看內容」的視窗標題                                                   | 「{欄位}」第一筆的內容                                                                                                                                                                                                                                                         | First record of "{column}"                                                                                                                                                                                                                                                                                                                                                                                                                 |
| N4  | 套用分類的確認視窗：標題、內容、確認鈕                                 | 套用到其他檔案？／「{檔名}」的分類會蓋掉其他 {n} 個檔案已經選的分類。個資審查不會複製。／套用                                                                                                                                                                                  | Apply to the other files? / The classification of "{file}" will replace what you chose for the other {n} files. The personal data review isn't copied. / Apply                                                                                                                                                                                                                                                                             |
| N5  | 套用或批次標示之後的播報                                               | 已套用到 {n} 個檔案，請逐一完成個資審查。／已把 {n} 欄標成「個資或其他」。                                                                                                                                                                                                     | Applied to {n} files. Complete the review for each one. / Marked {n} columns as "Personal data or other".                                                                                                                                                                                                                                                                                                                                  |
| N6  | 審查依據太長                                                           | 審查依據最多 {max} 字，目前 {n} 字。                                                                                                                                                                                                                                           | The basis can be up to {max} characters. It has {n}.                                                                                                                                                                                                                                                                                                                                                                                       |
| N7  | 再附一份證明文件                                                       | 「{新檔名}」沒有加入，這個檔案已經有一份證明文件。要換的話，請先移除原本的。                                                                                                                                                                                                   | "{name}" wasn't added because this file already has an evidence document. Remove it first to replace it.                                                                                                                                                                                                                                                                                                                                   |
| N8  | 重新整理後，證明文件存不下                                             | 重新整理後需要重新附上「{檔名}」的證明文件。不附也可以繼續。                                                                                                                                                                                                                   | Attach the evidence for "{file}" again after reloading. You can also continue without it.                                                                                                                                                                                                                                                                                                                                                  |
| N9  | 選檔時檔名有不收的符號                                                 | 「{檔名}」的檔名有不能用的符號，請改名後重新上傳。不能用：\ / : < > " \| ? *                                                                                                                                                                                                   | The name "{file}" has characters that aren't allowed. Rename it and upload it again. Not allowed: \ / : < > " \| ? *                                                                                                                                                                                                                                                                                                                       |
| N10 | 檔案列的來歷；「欄位分類」區塊的說明                                   | 已匯入／新檔案／只有這次新增的檔案要分類與審查，已匯入的檔案不用重做。                                                                                                                                                                                                         | Imported / New file / Only the files you added this time need classification and review. Imported files don't.                                                                                                                                                                                                                                                                                                                             |
| N12 | 舊草稿                                                                 | 這個任務還沒有資料集。上傳檔案，再完成欄位分類與個資審查，就能補上。                                                                                                                                                                                                           | This task has no dataset yet. Upload the files and complete the classification and review to add one.                                                                                                                                                                                                                                                                                                                                      |
| N13 | 存過的用途少了欄位                                                     | 新檔案沒有「{欄位}」，原本的用途已拿掉。其他欄位的用途都保留。                                                                                                                                                                                                                 | The new files don't have "{column}", so its role was removed. The other roles are kept.                                                                                                                                                                                                                                                                                                                                                    |
| N14 | 不能新增資料集；第二句只給舊草稿                                       | 你沒有匯入資料集的權限，不能追加或移除檔案。／這個任務要先有資料集才能儲存基本資料，請洽系統管理員。                                                                                                                                                                           | You don't have permission to import datasets, so you can't add or remove files. / This task needs a dataset before Task basics can be saved. Contact a system administrator.                                                                                                                                                                                                                                                               |
| N15 | 不能讀取資料集                                                         | 你沒有查看資料集的權限。                                                                                                                                                                                                                                                       | You don't have permission to view the dataset.                                                                                                                                                                                                                                                                                                                                                                                             |
| N16 | 平台說欄位不同                                                         | 「{檔名}」的欄位和已匯入的檔案不同，請確認後重新上傳。                                                                                                                                                                                                                         | "{file}" has different columns from the imported files. Check it and upload it again.                                                                                                                                                                                                                                                                                                                                                      |
| N17 | 上傳中                                                                 | 正在上傳並匯入資料集，檔案較大時可能要幾分鐘，請不要關閉這個分頁。                                                                                                                                                                                                             | Uploading and importing the dataset. Large files can take a few minutes. Don't close this tab.                                                                                                                                                                                                                                                                                                                                             |
| N18 | 結果不明，又讀不到設定                                                 | 沒有收到儲存的結果，也讀不到目前的設定。請確認網路後再按一次「儲存」。                                                                                                                                                                                                         | We didn't get the result and couldn't read the current settings. Check your connection, then press Save again.                                                                                                                                                                                                                                                                                                                             |
| N19 | 檔案清單讀取失敗                                                       | 讀不到已匯入的檔案。                                                                                                                                                                                                                                                           | Couldn't load the imported files.                                                                                                                                                                                                                                                                                                                                                                                                          |
| N20 | 預覽讀取失敗                                                           | 讀不到資料集的第一筆，先用範例文本預覽。                                                                                                                                                                                                                                       | Couldn't load the first record, so the preview uses sample text.                                                                                                                                                                                                                                                                                                                                                                           |
| N21 | 沒有資料集的預覽                                                       | 這個任務還沒有資料集，先用範例文本預覽。                                                                                                                                                                                                                                       | This task has no dataset yet, so the preview uses sample text.                                                                                                                                                                                                                                                                                                                                                                             |
| N22 | 發布被擋：標題、怎麼改、清單說明、分組、兼任標記員                     | 測試集有 {n} 筆沒有標準答案，不能發布試標。／請在來源檔補上答案，再到「設定」的「基本資料」移除原本的檔案、重新上傳。／以下是前 {k} 筆。檔案順序和「基本資料」的檔案清單相同，筆數照檔案原本的位置數。／第 {n} 個檔案：第 {…} 筆／你也是這個任務的標記員，所以不列出是哪幾筆。 | {n} test set records have no ground truth, so the trial round can't be published. / Add the answers to the source file, then go to Task basics in Settings, remove the original file and upload it again. / These are the first {k}. Files are in the same order as in Task basics, and records are counted by their position in the file. / File {n}: records {…} / You are also an annotator on this task, so the records aren't listed. |
| N23 | 平台擋下、畫面沒有對應的字                                             | 「{檔名}」沒有通過平台的檢查，請確認分類與檔案內容後再試一次。                                                                                                                                                                                                                 | "{file}" didn't pass the platform's check. Check its classification and content, then try again.                                                                                                                                                                                                                                                                                                                                           |
| N24 | 任務詳情的用途衝突（沒有「回基本資料」可走）                           | 「{欄位}」的用途是{用途}，不能受保護。請改成可公開，或在上方把用途改成不使用。                                                                                                                                                                                                 | "{column}" has the role {role}, so it can't be protected. Make it public, or set its role to not used above.                                                                                                                                                                                                                                                                                                                               |
| N25 | 第二步：清單標題退回自動                                               | 「{欄位}」標成受保護，清單標題已改回自動。                                                                                                                                                                                                                                     | "{column}" is protected, so the list title was reset to auto.                                                                                                                                                                                                                                                                                                                                                                              |
| N26 | 建立成功，暫存清不掉                                                   | 這次填寫的內容還留在瀏覽器裡，下次打開平台時會清掉。                                                                                                                                                                                                                           | What you entered is still stored in this browser. It will be cleared the next time you open the platform.                                                                                                                                                                                                                                                                                                                                  |
| N27 | 移除已匯入的檔案                                                       | 檔案已移除，欄位用途已重設，請重新確認。                                                                                                                                                                                                                                       | The file was removed and the column roles were reset. Check them again.                                                                                                                                                                                                                                                                                                                                                                    |
| N28 | 重新讀取時任務已離開草稿                                               | 任務已經不是草稿，不能再編輯。這裡顯示目前存著的設定。                                                                                                                                                                                                                         | The task is no longer a draft, so it can't be edited. The saved settings are shown here.                                                                                                                                                                                                                                                                                                                                                   |
| N29 | 平台數出來太少                                                         | 資料集至少要 {min} 筆資料。                                                                                                                                                                                                                                                    | The dataset needs at least {min} records.                                                                                                                                                                                                                                                                                                                                                                                                  |
| N30 | 合計超過上限，平台沒有說是哪一個檔案                                   | 資料集超過 {max} 個檔案上限。／所有檔案合計超過 {max} MB 上限。／資料列合計超過 {max} 筆上限。                                                                                                                                                                                 | The dataset is over the limit of {max} files. / The files together are over the {max} MB limit. / The dataset is over the limit of {max} records.                                                                                                                                                                                                                                                                                          |
| N31 | 已匯入的紀錄缺值                                                       | 「{欄位}」在已匯入的資料裡有缺值，例如「{檔名}」第 {n} 筆，不能當輸入或背景。請改成不使用。                                                                                                                                                                                    | "{column}" has missing values in the imported data, for example record {n} of "{file}", so it can't be Input or Evidence. Set it to not used.                                                                                                                                                                                                                                                                                              |
| N32 | 平台說欄位不能用（不存在或受保護，**不分開說**）                       | 「{欄位}」不是可以用的欄位，請改選其他欄位。                                                                                                                                                                                                                                   | "{column}" isn't a column you can use. Choose another one.                                                                                                                                                                                                                                                                                                                                                                                 |
| N33 | 要保留的檔案和平台上的不同                                             | 檔案清單和平台上的不同，這次的變更沒有儲存。請按「取消」放棄變更，再重新編輯。                                                                                                                                                                                                 | The file list differs from the one on the platform, so your changes were not saved. Press Cancel to discard them, then edit again.                                                                                                                                                                                                                                                                                                         |
| N34 | 新檔案某一筆有問題                                                     | 「{檔名}」：第 {n} 筆不是合法的 JSON，請修正來源檔後重新上傳。／「{檔名}」：第 {n} 筆的資料切分不是訓練、驗證或測試，請修正來源檔後重新上傳。／「{檔名}」：第 {n} 筆在有用途的欄位缺值，請修正來源檔後重新上傳。                                                               | "{file}": record {n} isn't valid JSON. Fix the source file and upload it again. / "{file}": the data split of record {n} isn't train, validation or test. Fix the source file and upload it again. / "{file}": record {n} is missing a value in a column that has a role. Fix the source file and upload it again.                                                                                                                         |
| N35 | 送出的內容太大（建立任務）                                             | 送出的檔案太大，任務沒有建立。請減少檔案後再試一次。                                                                                                                                                                                                                           | The files sent are too large, so the task wasn't created. Remove some files and try again.                                                                                                                                                                                                                                                                                                                                                 |
| N36 | 沒有平台的回應，重新讀取後 `revision` 沒變                             | 還沒有收到儲存的結果，平台可能還在處理。請稍後再按一次「儲存」確認。                                                                                                                                                                                                           | We haven't received the result of the save yet. The platform may still be working on it. Press Save again in a moment to check.                                                                                                                                                                                                                                                                                                            |
| N37 | 第一步：檔案在目前的資料列來源下沒有紀錄，「下一步」不能點（頁首說明） | 「{檔名}」在目前的資料列來源下取不出紀錄，請移除它，或換一個資料列來源。                                                                                                                                                                                                       | "{name}" has no records in the current record source. Remove it or choose another source.                                                                                                                                                                                                                                                                                                                                                  |

N22 只有全部列得完時（{n} 不超過 50）改寫「以下是這 {n} 筆。」（These are the {n} records.），其餘不變。

### 錯誤碼對到畫面上的字

「建」是新增任務第五步，「詳」是任務詳情的基本資料。編號對到上面的表；引號內是語言檔或規格既有的字。平台的 `message` 一律不直接顯示。

顯示的規則：

1. 位置只有序號，由畫面對回自己的檔名；`datasetFiles.<n>` 只數這次的新檔案。行序照平台的，不換算。`fieldRoles.<i>` 的 `<i>` 是那個鍵在**送出的 JSON 文字**裡的位置，不是畫面上表格的第幾列，也不是 `fieldOrder` 的第幾個。瀏覽器會把整數樣子的鍵（例如欄名 `"2"`、`"1"`）排到物件最前面，所以畫面要對**自己送出的那個物件**：把它的鍵照序列化的順序排好，取第 `<i>` 個，再用欄位名稱對回表格的那一列。
2. 同一個檔案、同一種代碼只寫第一筆。一次最多列五句，其餘不列；修好再送會看到剩下的。
3. 建：寫在操作列上方的錯誤框，焦點移過去。詳：能對到欄位的寫在那個欄位下方並移動焦點，其餘寫在卡片最下方，`role="alert"`。
4. 沒有列在表裡的代碼（限有平台外層的 `4xx`）：有檔案序號寫 N23；沒有就寫「任務沒有建立成功。…」（建）或「儲存失敗，變更都沒有生效。…」（詳），不得當成功。

**外層的錯誤碼**

| HTTP                             | `code`                                                | 畫面                                                                                                                                                                          |
| :------------------------------- | :---------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400                              | `TASK_CREATE_INVALID`、`TASK_SETTINGS_INVALID`        | 看下一張表                                                                                                                                                                    |
| 400                              | `TASK_PUBLICATION_INVALID`                            | `missing_answer_total`、`missing_answer`：N22。`dataset_not_ready` 單獨出現：「資料集還沒有準備好，暫時不能發布」。`dataset_missing`：「這個任務還沒有資料集」。其他代碼沿用  |
| 401                              | `AUTH_REQUIRED`                                       | 沿用全站的登入失效處理                                                                                                                                                        |
| 403                              | `PERMISSION_DENIED`                                   | 建：「無權限建立任務」。詳：重讀設定與權限，照 §儲存與建立 第 7 條「失去任務權限」「只有資料集讀不到」兩列                                                                    |
| 403                              | `CSRF_FAILED`、帳號不符                               | 沿用                                                                                                                                                                          |
| 404                              | `NOT_FOUND`                                           | 詳：沿用整頁的找不到畫面                                                                                                                                                      |
| 409                              | `TASK_CREATE_CONFLICT`                                | 建：「這次建立已經用不同的內容送出過…」                                                                                                                                       |
| 409                              | `TASK_NOT_DRAFT`                                      | 儲存或試算得到：「任務已經不是草稿，這個區塊不能再改，這次的變更沒有儲存。」。重新讀取或按「編輯」得到：N28。前一次沒有得到明確結果時，照 §儲存與建立 第 7 條離開編輯，寫 N28 |
| 409                              | `TASK_SETTINGS_CONFLICT`                              | 「這個區塊在你編輯時已經被更新…」。前一次沒有得到明確結果時，先照 §儲存與建立 第 7 條判斷                                                                                     |
| 409                              | `TASK_SETTINGS_RESET_UNCONFIRMED`                     | 不寫字，重新開影響確認                                                                                                                                                        |
| 413                              | `TASK_CREATE_REQUEST_TOO_LARGE`，或沒有外層的 `413`   | 建：N35                                                                                                                                                                       |
| 413                              | `TASK_SETTINGS_REQUEST_TOO_LARGE`，或沒有外層的 `413` | 詳：有動檔案寫 N30 第二句；沒有則「設定內容太大，無法儲存。…」                                                                                                                |
| 422                              | `VALIDATION_FAILED`                                   | 「任務沒有建立成功。…」「儲存失敗，變更都沒有生效。…」；檔名不收的符號在選檔時已用 N9 擋下                                                                                    |
| 500 等有平台外層的 `5xx`         | `INTERNAL_ERROR`                                      | 建：「任務沒有建立成功。…」，同一次的識別再送。詳：先照 §儲存與建立 第 7 條重讀，`revision` 沒變就寫「儲存失敗，變更都沒有生效。…」                                           |
| 斷線、逾時、沒有平台外層的 `5xx` | 沒有代碼                                              | 建：同上一列。詳：先照第 7 條重讀，`revision` 沒變就寫 N36                                                                                                                    |

**`errors[]` 的規則代碼**

| `code`                                               | 位置                                                                                 | 畫面上的字                                                                                                                   |
| :--------------------------------------------------- | :----------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| `dataset_required`                                   | 整體                                                                                 | 詳：「至少要有一個資料集。」，上傳區下方                                                                                     |
| `dataset_unchanged`                                  | 整體                                                                                 | 不該發生：沒動檔案就不走這支端點。收到時照第 4 條                                                                            |
| `too_many_files`、`too_many_records`                 | 整體                                                                                 | N30 的對應那一句，上傳區下方                                                                                                 |
| `total_too_large`                                    | 整體                                                                                 | N30 第二句，上傳區下方。**單獨一項**：平台在收檔案的當下就停止讀取，不和其他錯誤一起回，上傳中途就會得到                     |
| `too_few_records`                                    | 整體                                                                                 | N29，不寫檔名（03-03-S384）                                                                                                  |
| `incomplete_dataset`                                 | 整體                                                                                 | 照第 4 條                                                                                                                    |
| `unknown_source`                                     | `keptSources`                                                                        | 詳：N33，卡片最下方；「儲存」停用                                                                                            |
| `row_source_fixed`                                   | `rowSource`                                                                          | 詳：「要換資料列來源，請先移除已匯入的檔案。」                                                                               |
| `unsupported_format`、`invalid_json`                 | `datasetFiles.<n>`                                                                   | 「「{檔名}」：不支援此格式，請上傳 JSON 檔案（.json）」                                                                      |
| `too_large`                                          | `datasetFiles.<n>`                                                                   | 「「{檔名}」：檔案超過 200 MB 上限」。**單獨一項**：平台收到第一個超過的檔案就停止讀取，上傳中途就會得到，不和其他錯誤一起回 |
| `not_utf8`                                           | `datasetFiles.<n>`                                                                   | 「「{檔名}」不是 UTF-8 編碼，請轉成 UTF-8 後重新上傳」                                                                       |
| `record_source_missing`                              | `datasetFiles.<n>`                                                                   | N23                                                                                                                          |
| `columns_differ`                                     | `datasetFiles.<n>`                                                                   | 有保留的檔案：N16。都是新檔案：「欄位不一致：「{檔名}」的欄位與已上傳的檔案不同」                                            |
| `too_many_columns`                                   | `datasetFiles.<n>`                                                                   | 規格 03-02 §上傳資料集 第 12 條「欄位超過 1,000 個上限」                                                                     |
| `column_name_too_long`                               | `datasetFiles.<n>`                                                                   | N23                                                                                                                          |
| `duplicate_field`                                    | 檔案；紀錄                                                                           | 同第 12 條：資料列外面的那一句；有第幾筆的那一句                                                                             |
| `record_too_large`、`unsupported_number`、`too_deep` | 紀錄                                                                                 | 同第 12 條各自那一句                                                                                                         |
| `invalid_json`、`unknown_split`、`missing_value`     | `datasetFiles.<n>.records.<r>`                                                       | N34 的對應那一句                                                                                                             |
| `missing_value`                                      | `fieldRoles.<i>` 加 `dataset.files.<s>.records.<r>`                                  | 詳：N31，欄位表下方；`<s>` 用 `getTaskDataset` 的檔名                                                                        |
| `unclassified_column`                                | 分類                                                                                 | N23；平台不說是哪一欄                                                                                                        |
| `not_a_column`、`duplicate`                          | `classification.<類別>.<i>`                                                          | N23                                                                                                                          |
| `role_not_public`                                    | 分類                                                                                 | 建：規格的用途衝突那一句。詳：N24                                                                                            |
| `list_title_not_public`、`thread_field_not_public`   | 分類                                                                                 | N23                                                                                                                          |
| `several_split_columns`                              | 分類                                                                                 | 「一個檔案只能有一欄是資料切分。」                                                                                           |
| `review_contradicts_classification`                  | 審查結果                                                                             | 「還沒有任何欄位標成受保護，請修改分類或審查結果。」                                                                         |
| `blank`、`too_long`                                  | 審查依據                                                                             | 「請寫下審查依據。」；N6                                                                                                     |
| `invalid_characters`                                 | 宣告的欄位（名稱、有用途的欄位名稱、`listTitle`、`threadFields`、`rowSource`）、審查 | N23（含 `U+0000` 等平台存不下的文字，同審查那一列的句子）                                                                    |
| `evidence_mismatch`                                  | 審查                                                                                 | N23                                                                                                                          |
| `unsupported_format`、`too_large`                    | `reviewEvidence.<i>`                                                                 | 附件既有的格式、大小兩句                                                                                                     |
| `not_a_column`                                       | `fieldRoles.<i>`、`listTitle`、`threadFields.*`                                      | N32。**受保護與不存在用同一句**                                                                                              |
| `role_not_allowed`、`list_title_column`              | `listTitle`                                                                          | 「原本選定的欄位已不可用，清單標題已改回自動。」，並退回自動                                                                 |
| `input_count_mismatch`                               | 用途                                                                                 | 既有的輸入欄位數量那一句                                                                                                     |
| `out_of_range`                                       | `samplingValue`                                                                      | 建：第四步既有的抽樣筆數那一句，加「任務沒有建立成功。…」                                                                    |
| 名稱、三組選擇、標記設定的其他代碼                   | 各自的欄位                                                                           | 沿用                                                                                                                         |

**要一起改的既有字**：語言檔 `create.configInvalid` 與 `create.configInvalidRoot` 寫「第二步的設定沒有通過檢查」，標記設定檔變成第三步後要改成「第三步」（英文 Step 3）。`settings.basic.datasetNote`、`settings.basic.fieldRolesNote`、`settings.labeling.previewNote`、`settings.basic.errors.listTitleColumn` 不再用，刪掉。

## 鍵盤、焦點與播報

| 項目             | 做法                                                                                                                |
| :--------------- | :------------------------------------------------------------------------------------------------------------------ |
| Tab 順序         | 檔案按鈕 → 兩顆批次按鈕 → 逐列（看內容 → 分類）→ 審查結果 → 依據 → 證明文件 → 操作列                                |
| 檔案按鈕         | 原生按鈕，`aria-pressed` 表示選中；整組有名稱「資料集」。切換後焦點留在按鈕上                                       |
| 分類下拉         | 名稱是「{欄位} 的分類」（英文 Classification for {column}）；錯誤與說明用 `aria-describedby`；有錯加 `aria-invalid` |
| 審查結果         | 原生單選，整組一個 Tab 位、方向鍵切換；`fieldset` 的標題是「審查結果」                                              |
| 表格             | 手機改成一列一塊時保留表格語意（明寫 `role`），螢幕閱讀器仍讀得到欄名                                               |
| 頁首說明         | 沿用 `aria-live="polite"`；只在第一個問題換了才唸，所以每選完一欄會唸下一欄                                         |
| 批次動作         | 完成後以 `aria-live="polite"` 唸 N5；N25、N27 也用同一個容器唸一次，焦點不動，焦點留在按鈕上                        |
| 移除檔案         | 焦點到下一列的移除鈕；沒有下一列就到上傳區。移除鈕名稱帶檔名                                                        |
| 視窗             | 「看內容」關閉後焦點回到那顆按鈕；套用確認按「取消」或 Esc 回到「套用」那顆                                         |
| 上傳中           | N17 放在一直存在的 `role="status"` 容器，只唸一次；焦點留在送出鈕                                                   |
| 儲存沒有收到回應 | N36、N18 用 N17 的同一個容器唸一次；焦點留在「儲存」                                                                |
| 發布被擋         | 只有第一句是 `role="alert"`，清單不自動唸；焦點留在發布鈕                                                           |
| 減少動畫         | 轉圈停住，文字照常                                                                                                  |

狀態都有文字，不只靠顏色。

## 寬度、深色、長字與大量欄位

- 分類表看**容器**寬度：640px 以上是四欄表格，以下是一列一塊。所以 768 而側欄展開時用一列一塊，不會把下拉擠到讀不出字。
- 整頁不左右捲。只有欄位預覽表（任務詳情與第一步）在自己的框裡左右捲。
- 1,000 欄全部列出，不分頁、不虛擬捲動，瀏覽器的頁內搜尋才找得到。頁首說明與統計列告訴人還差幾欄。
- 欄位名稱在任何位置都能斷行，最多三行，`title` 有全名。第一筆的內容最多三行，字元上限沿用既有的 600。
- 檔名：桌面一行、太長用省略號，`title` 有全名；任務詳情的檔案清單不滿 640px 時（手機，以及 768 而側欄展開）換行顯示全名，大小在下一行。個資審查的標題換行顯示全名。
- 10 個檔案時，檔案按鈕在桌面換行，在手機上下排。
- 深色不另寫樣式，全部用語意 token。

## 版面與控制項對照

「核可圖」是 Ready gate 的 artifact；「補圖」是主 session 依授權採用的五處，連結見開頭。第二步沒有原型頁可以量，所以原型數值寫核可圖對應的 token。

| 區塊                 | 視窗寬度                 | 原型視圖                                                             | 畫面狀態               | 可驗證的預期                                                                                                               | 原型數值                                                                                                                                                                                                             | 例外        |
| :------------------- | :----------------------- | :------------------------------------------------------------------- | :--------------------- | :------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------- |
| 進度指示             | 桌面 1440                | 核可圖 1                                                             | 第二步                 | 五個圓點平均排開；第一個是勾，第二個是目前；圓點下方有名稱                                                                 | 無                                                                                                                                                                                                                   | 無          |
| 進度指示             | 768                      | 核可圖 1                                                             | 第二步                 | 同 1440，名稱不重疊                                                                                                        | 無                                                                                                                                                                                                                   | 無          |
| 進度指示             | 手機 390                 | 核可圖 4                                                             | 第二步                 | 五個圓點在同一列；名稱不顯示但讀得到；不左右捲                                                                             | 無                                                                                                                                                                                                                   | 無          |
| 開頭說明             | 桌面 1440                | 核可圖 1                                                             | 已載入                 | 在卡片標題的分隔線下方，滿寬，沒有圖示                                                                                     | 底 `--color-info-bg`、框 `--color-info-border`、字 `--color-info`、`--text-label`、`--radius-md`                                                                                                                     | 無          |
| 檔案按鈕             | 桌面 1440                | 核可圖 1                                                             | 兩個檔案               | 靠左並排；選中的框與底換色；每顆兩行                                                                                       | 框 `--color-border`、選中框 `--color-primary`、底 `--color-primary-soft-bg`、`--radius-md`；檔名 `--text-meta` 600；狀態 `--text-label`、`--color-success` 或 `--color-error`                                        | 無          |
| 檔案按鈕             | 手機 390                 | 核可圖 4                                                             | 兩個檔案               | 上下排、滿寬                                                                                                               | 同上                                                                                                                                                                                                                 | 無          |
| 統計列               | 桌面 1440                | 核可圖 1                                                             | 分類完成               | 統計在左、兩顆按鈕在右，同一列；「其餘都標成…」停用，「把這份…」可按。兩顆都是 `neutral-outline`、`xs`，底 `--color-white` | 字 `--text-meta`、`--color-ink-muted`；數字 600、`--color-ink`                                                                                                                                                       | W2、W3      |
| 統計列               | 桌面 1440                | 核可圖 3                                                             | 有未分類               | 「未分類 2」是錯誤色粗體；「其餘都標成…」可按，「把這份…」停用                                                             | 錯誤 `--color-error`                                                                                                                                                                                                 | W3          |
| 統計列               | 手機 390                 | 核可圖 4                                                             | 分類完成               | 統計換行；兩顆按鈕在下方各一行、靠左                                                                                       | 無                                                                                                                                                                                                                   | W3          |
| 分類表               | 桌面 1440                | 核可圖 1                                                             | 分類完成               | 四欄依序是欄位、第一筆的內容、用途、分類；各列靠上對齊；下拉滿欄寬；說明在下拉下方                                         | 表頭底 `--color-slate-50`、`--text-label` 600；格 `--text-meta`；框 `--color-border`、`--radius-md`                                                                                                                  | W1、W17     |
| 分類表               | 桌面 1440                | 核可圖 3                                                             | 有未分類               | 未分類的整列換底色；下拉框是錯誤色並寫「請選擇」；下方有錯誤                                                               | 底 `--color-error-bg`、框 `--color-error`、字 `--text-label`                                                                                                                                                         | W17         |
| 分類表               | 768，側欄展開            | 核可圖 4                                                             | 已載入                 | 一列一塊，和手機相同                                                                                                       | 無                                                                                                                                                                                                                   | W4、W17     |
| 分類表               | 手機 390                 | 核可圖 4                                                             | 已載入                 | 一列一塊：名稱與型別、第一筆、用途、滿寬的下拉；沒有表頭；不左右捲                                                         | 無                                                                                                                                                                                                                   | W17         |
| 個資審查             | 桌面 1440                | 核可圖 1                                                             | 已填                   | 標題有檔名；三個選項上下排；依據滿寬；「選擇檔案」靠左，是 `outline`                                                       | 框內底 `--color-slate-50`、框 `--color-border`、`--radius-md`、內距 `--space-md`                                                                                                                                     | 無          |
| 個資審查             | 桌面 1440                | 核可圖 3                                                             | 沒填                   | 「請選擇審查結果。」在選項下方；依據的框是錯誤色，錯誤在提醒的下一行                                                       | `--color-error`、`--text-label`                                                                                                                                                                                      | 無          |
| 個資審查             | 768、手機 390            | 核可圖 1、4                                                          | 已填                   | 上下排，不左右捲；格式說明換行                                                                                             | 無                                                                                                                                                                                                                   | 無          |
| 頁首說明             | 桌面 1440、手機 390      | 核可圖 3                                                             | 有未分類               | 在副標題與進度指示之間；只有一句，有檔名與欄位；「下一步」停用                                                             | 底 `--color-error-bg`、框 `--color-error-border`、字 `--color-error`                                                                                                                                                 | 無          |
| 操作列               | 桌面 1440、手機 390      | `task-management/task-new#state-step2`                               | 第二步                 | 「取消」靠左；「上一步」「下一步」靠右。「下一步」原型 `.btn-primary` → `cta`，底 `--color-cta`                            | 無                                                                                                                                                                                                                   | W3          |
| 資料集（編輯）       | 桌面 1440                | `task-management/task-detail#param-section-basic` 按「編輯」、補圖 a | 兩個已匯入、一個新檔案 | 上傳區在檔案列之上；已匯入的沒有預覽鈕；新檔案有；大小與「已匯入／新檔案」在移除鈕左邊                                     | 上傳區 2px dashed `--color-border`、`--color-slate-50`、`--radius-md`、`--space-md`；主句 `--text-caption` 500；限制 `--text-label`；檔案列 10px 14px、`--color-success-bg`、`--color-success-border`、`--radius-md` | W5、W6、W13 |
| 資料集（編輯）       | 768、手機 390            | 補圖 a                                                               | 同上                   | 390：檔名換行、大小在下一行、移除鈕不被擠出；768：和 390 相同，清單寬度滿 640px 才排成一行                                 | 無                                                                                                                                                                                                                   | W6、W16     |
| 欄位預覽             | 桌面 1440                | `#param-section-basic` 按「編輯」、補圖 a、b                         | 有已匯入的檔案         | 來源的下拉停用，下方是不能換的說明；清單標題下拉可用；清單預覽與對話串在表格下方                                           | 標題 `--text-label` 600；提示 11px；來源列 8px 12px、`--color-slate-50`、`--color-border`、`--radius-md`；表格框 `--color-border`、`--radius-md`、`--color-white`                                                    | W7、W8、W13 |
| 欄位預覽             | 768、手機 390            | 補圖 a、b                                                            | 同上                   | 只有表格在框內左右捲；說明換行                                                                                             | 無                                                                                                                                                                                                                   | W8          |
| 欄位分類（任務詳情） | 桌面 1440                | 補圖 a                                                               | 有一個新檔案           | 在欄位預覽之下、任務類型之上，上方有分隔線；只有新檔案的按鈕；沒有「把這份分類套用到其他檔案」；第三欄標題是「用途」       | 同第二步各列                                                                                                                                                                                                         | W2、W9、W17 |
| 欄位分類（任務詳情） | 768、手機 390            | 補圖 a                                                               | 同上                   | 一列一塊                                                                                                                   | 無                                                                                                                                                                                                                   | W9、W17     |
| 等待說明             | 桌面 1440                | 補圖 c                                                               | 送出中                 | 新增任務：在操作列的按鈕上方、靠右。任務詳情：在標題列下方、靠右。送出鈕轉圈並停用                                         | 無                                                                                                                                                                                                                   | W10         |
| 等待說明             | 768、手機 390            | 補圖 c                                                               | 送出中                 | 390 靠左、滿寬、在按鈕附近；不蓋住按鈕                                                                                     | 無                                                                                                                                                                                                                   | W10         |
| 發布被擋             | 桌面 1440                | `task-management/task-detail#tab-overview`、補圖 d                   | 60 筆缺答案            | 紅色說明在按鈕下方、條件清單上方；依檔案分兩組；發布鈕仍可按（`cta`，底 `--color-cta`）                                    | 底 `--color-error-bg`、框 `--color-error-border`                                                                                                                                                                     | W11         |
| 發布被擋             | 768、手機 390            | 補圖 d                                                               | 同上                   | 390：發布鈕滿寬；檔案在上、筆數在下；數字換行，不左右捲                                                                    | 無                                                                                                                                                                                                                   | W11         |
| 舊草稿               | 桌面 1440、768、手機 390 | 補圖 e                                                               | 編輯，沒有檔案         | N12 在標籤與上傳區之間；沒有檔案列與欄位表；沒選檔案就儲存時，上傳區框變錯誤色                                             | 無                                                                                                                                                                                                                   | W12         |
| 資料集（檢視）       | 桌面 1440、手機 390      | `task-management/task-detail#param-section-basic`                    | 有資料集               | 只有總筆數，千分位用逗號；沒有檔名                                                                                         | 無                                                                                                                                                                                                                   | 無          |

### selector 對照

- 對照檔：`style-map.json`，只放原型量得到的「基本資料 編輯」。
- 前端的 `data-testid` 是預定名稱，實作後由 `frontend-developer` 校正。
- 第二步在原型是凍結頁沒有的畫面，腳本量不到；驗收時拿核可圖人工比對。

### 逐列核對結果

在瀏覽器以真後端走出每一個狀態，1440、768、390 各拍淺色與深色，共 66 張；第二步對核可圖，任務詳情與發布對補圖。66 張都沒有左右捲。腳本比對 `style-map.json` 的 9 個元素：0 處未登記差異。「例外」指只剩已登記的差異，編號見下面兩張表。

| 區塊                 | 寬度              | 結果                                                                                                         |
| :------------------- | :---------------- | :----------------------------------------------------------------------------------------------------------- |
| 進度指示             | 1440、768、390    | 相符                                                                                                         |
| 開頭說明             | 1440              | 相符                                                                                                         |
| 檔案按鈕             | 1440、390         | 相符                                                                                                         |
| 統計列，分類完成     | 1440、390         | 已核可例外 W2、W3（維護者 2026-12-24）                                                                       |
| 統計列，有未分類     | 1440              | 已核可例外 W3（維護者 2026-12-24）                                                                           |
| 分類表               | 1440              | 已核可例外 W1；已核可例外 W17（維護者 2026-12-24）                                                           |
| 分類表               | 768 側欄展開、390 | 已核可例外 W4（維護者 2026-12-24）（768）、W17                                                               |
| 個資審查，已填與沒填 | 1440、768、390    | 相符                                                                                                         |
| 頁首說明             | 1440、390         | 相符；多檔時的審查四句是已核可例外 W15                                                                       |
| 操作列               | 1440、390         | 已核可例外 W3（維護者 2026-12-24）                                                                           |
| 資料集（編輯）       | 1440              | 已核可例外 W5、W13；已核可例外 W6、W14（維護者 2026-12-24）                                                  |
| 資料集（編輯）       | 768、390          | 已核可例外 W6、W16（維護者 2026-12-24）                                                                      |
| 欄位預覽             | 1440              | 已核可例外 W7、W8、W13；已核可例外 W14（維護者 2026-12-24）                                                  |
| 欄位預覽             | 768、390          | 已核可例外 W8；只有表格在框內左右捲                                                                          |
| 欄位分類（任務詳情） | 1440、768、390    | 已核可例外 W2、W9、W17（維護者 2026-12-24）                                                                  |
| 等待說明             | 1440、768、390    | 已核可例外 W10（維護者 2026-12-24）                                                                          |
| 發布被擋             | 1440、768、390    | 已核可例外 W11（維護者 2026-12-24）。實走是一個檔案 60 筆；分成兩個檔案由 `missing-answer-alert.test.tsx` 驗 |
| 舊草稿               | 1440、768、390    | 已核可例外 W12（維護者 2026-12-24）                                                                          |
| 資料集（檢視）       | 1440、390         | 相符                                                                                                         |

### 已核可例外

| 編號 | 區塊                                   | 與原型的差異                                                                                                                                                        | 依據                                                   |
| :--- | :------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------- |
| W1   | 分類表                                 | 凍結的 `task-new.html` 只有四步、沒有這一步。另外核可圖沒畫「看內容」、子欄位說明、沒有標準答案的提示、用途衝突與切分錯誤，前端都有                                 | 規格 03-02 Q38、Q40、§逐欄選分類 第 9–11 條、§卡控機制 |
| W5   | 資料集檔案列                           | 原型每一列都有預覽；前端已匯入的檔案沒有                                                                                                                            | 規格 03-03 §基本資料 第 7 條、Q88                      |
| W7   | 清單預覽、對話串                       | 原型的標記清單預覽在來源列裡；前端在表格下方                                                                                                                        | 規格 03-02 Q1                                          |
| W8   | 資料列來源列                           | 原型的來源一律可以換；前端還有已匯入的檔案時停用下拉，並寫出原因                                                                                                    | 規格 03-03 §基本資料 第 17 條、Q98、S380               |
| W13  | 上傳區限制、欄位預覽提示、已匯入檔案列 | 限制的字色 `--color-text-soft` 改 `--color-ink-muted`；提示 11px 改 `--text-label`（12px）；檔案列內距 10px 14px 改 8px 16px（`--space-sm`、`--space-md`）          | F6 取值通則                                            |
| W15  | 頁首說明                               | 核可圖只畫了未分類的那一句；有兩個以上檔案時，前端在審查的四句（沒選結果、互相矛盾、沒寫依據、依據太長）前面加上「{檔名}」：，英文是 "{file}": 。只有一個檔案時不加 | 規格 03-02 §什麼時候才能離開欄位分類：頁首要寫出檔名   |

### 待維護者確認

維護者已於 2026-12-24 接受下列 11 筆差異（W2、W3、W4、W6、W9、W10、W11、W12、W14、W16、W17），畫面維持現狀，見[裁定](https://github.com/label-suite/label-suite/issues/1384#issuecomment-8013324176)。下表的「狀態」欄是這個結果；原先的「裁定者與日期」是當時由主 session 代為決定的紀錄。

| 編號 | 區塊                                           | 與原型的差異                                                                                                                                                                | 偏離原型的理由                                                                                     | 裁定者與日期                                                                               | 狀態                            |
| :--- | :--------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- | :------------------------------ |
| W2   | 統計列                                         | 核可圖兩顆按鈕都在；前端只有一個檔案時不出現「把這份分類套用到其他檔案」                                                                                                    | 沒有其他檔案可以套用，停用的按鈕說不出原因                                                         | 主 session 依授權，2026-12-23（[補圖](https://claude.ai/artifact/WRAYTdH8zCGn3Fm1NMQUoo)） | 已核可例外（維護者 2026-12-24） |
| W3   | 統計列與操作列的停用按鈕                       | 核可圖的統計列是白底淡字、「下一步」是淡綠底；前端是共用按鈕的灰底 `--color-border-muted`、`--color-ink-muted` 字                                                           | 淡字的對比不夠；同一頁的其他停用按鈕都是這一種                                                     | 主 session 依授權，2026-12-23（clarification Q5）                                          | 已核可例外（維護者 2026-12-24） |
| W4   | 分類表                                         | 核可圖沒有 768 寬；前端在表格放不下時用手機的排法                                                                                                                           | 四欄擠在約 430px 裡，下拉讀不出字                                                                  | 主 session 依授權，2026-12-23（clarification Q5）                                          | 已核可例外（維護者 2026-12-24） |
| W6   | 已匯入檔案列                                   | 原型是綠底綠框；前端是 `--color-slate-50` 底、`--color-border` 框，大小旁寫「已匯入」                                                                                       | 兩種檔案能做的事不同，要一眼分得出來                                                               | 主 session 依授權，2026-12-23（[補圖](https://claude.ai/artifact/WRAYTdH8zCGn3Fm1NMQUoo)） | 已核可例外（維護者 2026-12-24） |
| W9   | 欄位分類（任務詳情）                           | 原型沒有；前端在欄位預覽與任務類型之間多一個區塊                                                                                                                            | 規格 03-03 §基本資料 第 14 條要走同一套分類；要先指定用途才能分類，所以排在欄位預覽之後            | 主 session 依授權，2026-12-23（[補圖](https://claude.ai/artifact/WRAYTdH8zCGn3Fm1NMQUoo)） | 已核可例外（維護者 2026-12-24） |
| W10  | 等待說明                                       | 原型只有送出鈕的等待狀態；前端多一句 N17                                                                                                                                    | 上傳可能要幾分鐘，沒有說明會被當成當掉                                                             | 主 session 依授權，2026-12-23（[補圖](https://claude.ai/artifact/WRAYTdH8zCGn3Fm1NMQUoo)） | 已核可例外（維護者 2026-12-24） |
| W11  | 發布被擋                                       | 原型沒有；前端在「下一步」卡片多一塊紅色說明                                                                                                                                | 規格 05-03 S60 要列出最多 50 筆，通知放不下                                                        | 主 session 依授權，2026-12-23（[補圖](https://claude.ai/artifact/WRAYTdH8zCGn3Fm1NMQUoo)） | 已核可例外（維護者 2026-12-24） |
| W12  | 舊草稿                                         | 原型一定有檔案；前端多一則提示 N12                                                                                                                                          | 沒有說明，使用者不知道為什麼不能發布、要在哪裡補                                                   | 主 session 依授權，2026-12-23（[補圖](https://claude.ai/artifact/WRAYTdH8zCGn3Fm1NMQUoo)） | 已核可例外（維護者 2026-12-24） |
| W14  | 資料集標籤、上傳區、欄位預覽標題、資料列來源列 | 標籤 12px `--color-ink-muted` 改 13px `--color-ink`；標題 12px `--color-text-soft` 改 14px `--color-ink`；上傳區內距 16px 改 24px；來源列 12px、內距 8px 12px 改 14px、16px | 和新增任務共用同一批元件；同一個表單不要有兩套字級                                                 | 主 session 依授權，2026-12-23（clarification Q5）                                          | 已核可例外（維護者 2026-12-24） |
| W16  | 資料集檔案列（任務詳情）                       | 補圖 a 在 768 以上把檔名、大小與「已匯入／新檔案」排成一行；前端改看清單自己的寬度，不滿 640px 時檔名完整換行、大小在下一行，和手機相同                                     | 768 而側欄展開時一行只剩一到五個字母的檔名，分不出是哪個檔案；640px 和分類表換成一列一塊的寬度相同 | 主 session 依授權，2026-12-23                                                              | 已核可例外（維護者 2026-12-24） |
| W17  | 分類表的型別標記                               | 核可圖與補圖是白底、圓角 4px 的小方框；前端是共用標記 `neutral` 的淡灰底膠囊，位置同樣在欄位名稱右邊                                                                        | 上方的欄位預覽已經用同一個標記，同一頁不要有兩種                                                   | 主 session 依授權，2026-12-23                                                              | 已核可例外（維護者 2026-12-24） |

## 元件與 design token

| 用途                                       | token                                                                                           |
| :----------------------------------------- | :---------------------------------------------------------------------------------------------- |
| 卡片、區塊的框                             | `--color-white`、`--color-border`、`--radius-lg`（卡片）、`--radius-md`（區塊）                 |
| 下拉、文字框的框                           | `--color-border-control`                                                                        |
| 淡底：表頭、審查區、上傳區、已匯入的檔案列 | `--color-slate-50`                                                                              |
| 選中的檔案                                 | `--color-primary`、`--color-primary-soft-bg`                                                    |
| 完成／錯誤／警告／說明                     | `--color-success`、`--color-error`、`--color-warning`、`--color-info` 與各自的 `-bg`、`-border` |
| 內文、次要字                               | `--color-ink`、`--color-ink-muted`                                                              |
| 送出鈕                                     | `--color-cta`、`--color-on-cta`                                                                 |
| 字級                                       | `--text-body`（標題）、`--text-caption`、`--text-meta`、`--text-label`                          |
| 間距                                       | `--space-xs`、`--space-sm`、`--space-md`、`--space-lg`                                          |

圖示只用 Lucide：`File`、`Eye`、`X`、`Upload`、`Database`、`CircleAlert`、`ChevronDown`、`LoaderCircle`。

## 待決問題

1. 平台以自己數的總筆數拒絕抽樣筆數時（`samplingValue` 的 `out_of_range`），回應沒有它數到的筆數。畫面只能沿用既有的那一句，帶的是這一頁算的總筆數，兩邊不同時會誤導。先照現在的做法，要不要改由主 session 決定。

原本的七題已由 `clarification.md` 的 Q2、Q3、Q5、P6 與 `system-design.md` 定案。
