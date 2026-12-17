# UI Design

本次無 UI 變更。

本 change（#1114）不新增、不修改任何畫面、元件、路由或 design token，只替 03-03-S336–S342 補測試標籤與缺的測試，對象是 #764 已實作的設定分頁。沒有新頁面與路由、沒有常駐文件異動、沒有版面與控制項對照要寫（依 `openspec/config.yaml` 的 `rules.ui-design`，無 UI 變更時不寫該節）。

以下是給測試作者的參考：每列對應的既有畫面、元件與斷言文案（出處為 `frontend/src/lib/i18n/locales/zh-TW/taskDetail.json` 與元件原始碼），讓測試斷言真實的文案。元件目錄皆在 `frontend/src/features/task-management/task-detail/settings/` 下。

## 七列對照

| ID   | 既有畫面與元件                                                                                                                                  | 測試可斷言的畫面狀態                                                                                                                                                                                                                     | 可觀察                                                                |
| :--- | :---------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------- |
| S336 | 基本資料區塊編輯中，關閉工作頁籤。`settings-leave-dialog.tsx`（`role="alertdialog"`）、`use-settings-leave.ts`                                  | 對話框標題「放棄未儲存的變更？」、說明「這個區塊有尚未儲存的變更，離開後這些變更將會遺失。」；兩顆按鈕「取消」（焦點起點，即繼續編輯）與「放棄變更」。按「取消」後對話框消失、頁籤仍在、名稱欄位仍是改過的值，焦點回卡片的「取消」       | 是                                                                    |
| S337 | 編輯中點側欄切到別的頁籤再切回。`use-settings-leave.ts`、`settings-edit-store.ts`                                                               | 點側欄後沒有 `alertdialog`；切回後仍在編輯狀態：卡片有「取消」「儲存」按鈕、名稱欄位為改過的值（「儲存」可見可直接證明編輯狀態）                                                                                                         | 是                                                                    |
| S338 | 編輯中重新整理。頁面層 `beforeunload`（`frontend/src/pages/task-management-task-detail/use-task-detail-unsaved.ts`，無應用內 UI）               | 瀏覽器原生對話框，無應用內文案可斷言；只能斷言 `beforeunload` 對話框出現次數，以及選留在頁面（dismiss）後欄位值仍在、「儲存」仍可見                                                                                                      | 部分：原生對話框文字不可斷言，見待決問題 1                            |
| S339 | 標記設定區塊編輯，套用後按「儲存」。`label-settings/label-settings-section.tsx`、`use-label-settings-save.ts`、`save-impact-dialog.tsx`         | 沒有 `alertdialog`，也沒有「儲存會重設抽樣設定」「儲存會改變標記預覽」標題；按鈕短暫顯示「儲存中…」後回檢視；通知「標記設定已更新」；焦點回「編輯」入口（名稱為 `editLabel`「編輯{{section}}」）。無影響檢查請求（MSW handler 計數為 0） | 是                                                                    |
| S340 | 基本資料區塊編輯，對話串存成「沒有」。`basic-info/basic-info-editor.tsx`（`threadFields === null` 時整個對話串確認區不渲染）                    | 能斷言：進編輯後沒有對話串確認區（`dialogue-fields-block` 數量 0）、沒有預填的對應欄位。不能斷言：「開關是關的」，因為現行畫面沒有顯示該開關                                                                                             | 部分，見待決問題 2                                                    |
| S341 | 標記設定檢視的「設定檔」列。`label-settings/label-settings-view.tsx`、`label-settings-section.tsx`                                              | 檢視狀態「設定檔」列顯示檔名（如 `labels.yaml`）；沒有檔時顯示「—」並帶 sr-only「沒有上傳設定檔」。手動改視覺設定、儲存、回檢視後，「設定檔」列仍是原檔名                                                                                | 是（檢視列可斷言；保留語意由後端 `null` 不動決定，屬後端測試，非 UI） |
| S342 | 標記設定檢視的摘要列。`label-settings-view.tsx` 以 `hasRequiredField` 傳 `required`，`basic-info/basic-info-view.tsx` 的 `SettingsRow` 繪出紅星 | 每個輸出類型一列，列標籤為類型名稱；只有含必填欄位的列在標籤旁有紅色 `*`，螢幕閱讀器讀為「必填」。不含必填欄位的列沒有 `*`                                                                                                               | 是                                                                    |

## 待決問題

1. S338：瀏覽器原生 `beforeunload` 對話框沒有應用內文案，畫面上無「問一次」的可見證據。Then 的「由瀏覽器先問一次」只能以事件觸發次數驗證，「沒有直接遺失內容」只能以選留在頁面後的欄位值驗證。這是否算「完整」由 system-analysis 待決問題 2 決定，本份不提議 UI 變更。
2. S340：Then「對話串開關是關的」在現行畫面上無法觀察。`threadFields === null` 時整個對話串區塊不出現，沒有「關閉的開關」。這與 system-analysis 的待決問題 1 是同一件事，由維護者決定（驗到「不自動打開、不預填」並標 `partial`，或視為實作缺漏另開 Bug）。本 change 不改畫面。
