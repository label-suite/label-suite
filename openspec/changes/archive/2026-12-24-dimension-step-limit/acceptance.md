## 驗收：dimension-step-limit

結論：**通過**，合併前由主 session 確認最後一次 CI（4 筆畫面差異已由維護者於 2026-12-24 接受，見該節）

第一次驗收（`4e9acd575`）不通過，找到 2 個缺陷；都已修好並在 `ae4a080a2` 重驗。15 條驗收標準與所有權限、預填、字元位置的行為都通過，沒有發現任何人讀得到不該讀的內容。

- **判定的版本**：`ae4a080a2`。多數項目在 `4e9acd575`（已併入 `main` 的 #1279）做；之後的產品程式只有兩個缺陷的修正 `4c925823e`、`8c03fc01e`，修到的地方都重驗過
- **在前一版做的部分**：間距與設定檔的部分瀏覽器項目（下面標「A」「C」的截圖）在 `cbda5060d` 做；兩版之間，本單的程式只改了任務詳情「儲存」的停用條件，另由 #1279 搬走原文區塊的元件。HTTP 整套在兩版各跑一次，結果相同
- **證據**：讀過 15 條主責測試的斷言、真的服務加 HTTP（SQLite）、開發伺服器加瀏覽器、CI
- **舊資料**：不是手改資料庫，而是用規則之前的後端（`f8de883b1`）在同一個資料庫建立，再由新的後端讀

### Scenario 結果

137 個情境。新增的情境逐則讀過斷言；MODIFIED 整條複製、行為沒有改的條文由 CI 的既有測試證明，只核對名稱與編號。

| 規格                    | Scenario                                          | 規格頁驗收標準 | 證據                                                                                | 結果 |
| :---------------------- | :------------------------------------------------ | :------------- | :---------------------------------------------------------------------------------- | :--- |
| dataset-editing-preview | 空清單另外算一次                                  | 無             | `test_task_dataset_empty_lists.py`                                                  | 通過 |
| dataset-editing-preview | 移除一個檔案後重新算                              | 無             | `test_task_dataset_empty_lists.py`、`imported-dataset.test.ts`                      | 通過 |
| dataset-editing-preview | 只有空清單才算                                    | 無             | `test_column_profiles.py`                                                           | 通過 |
| dataset-editing-preview | 平台與瀏覽器算的相同                              | 無             | `test_column_profiles.py`                                                           | 通過 |
| dataset-editing-preview | 任務詳情與新增任務顯示同樣的覆蓋率                | 無             | `basic-info-editor.test.tsx`                                                        | 通過 |
| task-creation           | 三種是固定的，五種不是                            | 無             | `test_task_creation_options_always_on.py`                                           | 通過 |
| task-creation           | 任務設定選項帶同樣的值                            | 無             | `test_task_creation_options_always_on.py`                                           | 通過 |
| task-creation           | 固定的宣告不合規則時服務起不來                    | 無             | `test_output_settings_always_on.py`                                                 | 通過 |
| task-creation           | 改設定就能多固定一種                              | 無             | `test_creation_options.py`、`test_output_settings_always_on.py`                     | 通過 |
| task-creation           | 直接送關閉也存成開啟                              | 無             | `test_task_create_always_on.py`、`test_task_create_payload.py`                      | 通過 |
| task-creation           | 型別不對照樣拒絕                                  | 無             | `test_task_create_validation.py`、`test_task_label_config_update.py`                | 通過 |
| task-creation           | 重送以送來的內容比對                              | 無             | `test_task_create_replay.py`                                                        | 通過 |
| task-creation           | 沒有權限時不看內容                                | 無             | `test_task_create_authz.py`；HTTP 實測                                              | 通過 |
| task-creation           | 輸入欄位有缺值時擋下                              | 03-02-S26      | `field-preview.test.tsx`                                                            | 通過 |
| task-creation           | 背景欄位全部有值時顯示確認                        | 03-02-S27      | `field-preview.test.tsx`                                                            | 通過 |
| task-creation           | 背景欄位有缺值時擋下                              | 03-02-S28      | `field-preview.test.tsx`                                                            | 通過 |
| task-creation           | 輸出欄位有缺值不擋                                | 03-02-S29      | `field-preview.test.tsx`；瀏覽器實測                                                | 通過 |
| task-creation           | 零與否算有值                                      | 03-02-S30      | `field-profile.test.ts`、`field-preview.test.tsx`                                   | 通過 |
| task-creation           | 空陣列算缺值                                      | 03-02-S31      | `field-profile.test.ts`、`field-preview.test.tsx`                                   | 通過 |
| task-creation           | 改回不使用就解除阻擋                              | 03-02-S35      | `field-preview.test.tsx`                                                            | 通過 |
| task-creation           | 輸出欄位的空清單算有值                            | 03-02-S276     | `field-preview.test.tsx`                                                            | 通過 |
| task-creation           | 改用途時空清單重新算                              | 03-02-S277     | `field-preview.test.tsx`；瀏覽器實測                                                | 通過 |
| task-creation           | 輸出欄位全部有值時沒有那一句                      | 無             | `field-preview.test.tsx`（S276 (1)、(2)）；瀏覽器實測                               | 通過 |
| task-creation           | 其他用途沒有那一句                                | 無             | `field-preview.test.tsx`                                                            | 通過 |
| task-creation           | 任務詳情的欄位預覽也有那一句                      | 無             | `basic-info-editor.test.tsx`                                                        | 通過 |
| task-label-config       | 間距大於範圍時擋下                                | 03-02-S226     | `task-new-step-two.spec.ts`、`step-two-card.test.tsx`；瀏覽器實測                   | 通過 |
| task-label-config       | 間距除不盡範圍時照樣可以前進                      | 03-02-S228     | `task-new-step-two.spec.ts`；瀏覽器實測                                             | 通過 |
| task-label-config       | 間距剛好等於範圍時可以前進                        | 03-02-S229     | `task-new-step-two.spec.ts`；瀏覽器實測                                             | 通過 |
| task-label-config       | 多維度的每個維度各自檢查                          | 無             | `step-two-card.test.tsx`                                                            | 通過 |
| task-label-config       | 小數的間距不被浮點誤差誤擋                        | 無             | `output_settings_cases.json`（兩端共用）、`dimension-range.test.ts`；瀏覽器實測     | 通過 |
| task-label-config       | 小數位數超過 20 位時兩端答案一致                  | 無             | `output_settings_cases.json`、`dimension-range.test.ts`；40,000 組亂數，兩端相同    | 通過 |
| task-label-config       | 最小值不小於最大值時只報最小值                    | 無             | `step-two-card.test.tsx`                                                            | 通過 |
| task-label-config       | 預設與範本設定都不被新規則擋下                    | 無             | `test_output_settings.py`、`validate-label-config.test.ts`                          | 通過 |
| task-label-config       | 建立任務時間距過大回 400                          | 無             | `test_task_create_validation.py`                                                    | 通過 |
| task-label-config       | 儲存任務設定時間距過大回 400                      | 無             | `test_task_label_config_update.py`                                                  | 通過 |
| task-label-config       | 已離開草稿的任務儲存不重新檢查                    | 無             | `test_task_label_config_update.py`                                                  | 通過 |
| task-label-config       | 已存的草稿間距過大，一打開就顯示錯誤              | 無             | `label-settings-editor.test.tsx`                                                    | 通過 |
| task-label-config       | 已發布任務間距過大的舊設定凍結不顯示錯誤          | 無             | `label-settings-view.test.tsx`                                                      | 通過 |
| task-label-config       | 貼上的設定內容含間距過大時顯示同一句              | 無             | `config-tools-card.test.tsx`                                                        | 通過 |
| task-label-config       | 390 px 寬、很長又沒有空白的維度名稱不撐出橫向捲動 | 無             | `task-new-step-two.spec.ts`                                                         | 通過 |
| task-label-config       | 三種輸出類型的無法判定不能關                      | 03-02-S273     | `step-two-card.test.tsx`；瀏覽器實測                                                | 通過 |
| task-label-config       | 其他五種照樣可以關掉                              | 無             | `step-two-card.test.tsx`                                                            | 通過 |
| task-label-config       | 固定與否只看平台的宣告                            | 無             | `config-field.test.tsx`                                                             | 通過 |
| task-label-config       | 設定檔關掉也維持開啟                              | 03-02-S274     | `task-new-view.step-two.test.tsx`；瀏覽器實測                                       | 通過 |
| task-label-config       | 好幾種一起被關掉時依選擇的順序列出                | 無             | `config-tools-card.test.tsx`                                                        | 通過 |
| task-label-config       | 沒有寫那個開關時不提示                            | 無             | `config-tools-card.test.tsx`                                                        | 通過 |
| task-label-config       | 寫的不是是或否時照樣算錯誤                        | 無             | `config-tools-card.test.tsx`                                                        | 通過 |
| task-label-config       | 設定內容有其他錯誤時不提示                        | 無             | `config-tools-card.test.tsx`                                                        | 通過 |
| task-label-config       | 還原存著關閉的舊草稿                              | 無             | `task-new-draft-store.test.ts`                                                      | 通過 |
| task-label-config       | 少一筆就整欄不預填                                | 03-02-S275     | `task-new-prefill-rules.spec.ts`                                                    | 通過 |
| task-label-config       | 補齊那一筆就預填                                  | 無             | `task-new-prefill-rules.spec.ts`（S275 的後半）                                     | 通過 |
| task-label-config       | 只有另一個檔案缺值也整欄不預填                    | 無             | `plan-prefill.test.ts`                                                              | 通過 |
| task-label-config       | 空值照樣讓整欄不預填                              | 無             | `prefill-previews.test.tsx`                                                         | 通過 |
| task-label-config       | 零算有值                                          | 無             | `plan-prefill.test.ts`                                                              | 通過 |
| task-label-config       | 有缺值又有資料錯誤時維持預設且不擋                | 無             | `plan-prefill.test.ts`                                                              | 通過 |
| task-label-config       | 有缺值時不檢查選取的數量                          | 無             | `plan-prefill.test.ts`、`prefill-previews.test.tsx`                                 | 通過 |
| task-label-config       | 有缺值的欄位仍占著它的輸出類型                    | 無             | `plan-prefill.test.ts`                                                              | 通過 |
| task-label-config       | 空清單的那一筆沒有預填，其他筆照常                | 03-02-S278     | `prefill-previews.test.tsx`                                                         | 通過 |
| task-label-config       | 空清單不影響形狀與設定                            | 無             | `plan-prefill.test.ts`                                                              | 通過 |
| task-label-config       | 每一筆都是空清單時沒有東西可以帶入                | 無             | `plan-prefill.test.ts`                                                              | 通過 |
| task-label-config       | 預標記的位置把組合的表情符號照組成的部分計算      | 03-02-S272     | `task-new-prefill-rules.spec.ts`；瀏覽器實測                                        | 通過 |
| task-label-config       | 各種組合的字都照組成的部分算                      | 無             | `prefill-previews.test.tsx`                                                         | 通過 |
| task-label-config       | 範圍切在表情符號的兩個部分之間                    | 無             | `prefill-previews.test.tsx`                                                         | 通過 |
| task-label-config       | 終點等於字元數時通過，多一就拒絕                  | 無             | `check-prefill-positions.test.ts`                                                   | 通過 |
| task-label-config       | 在預覽圈選得到的位置也以字元計                    | 無             | `span-text.test.tsx`                                                                | 通過 |
| task-label-config       | 吸附到詞界後位置仍以字元計                        | 無             | `snap-selection.test.ts`                                                            | 通過 |
| task-label-config       | 有表情符號的短文字照樣讀得出來                    | 無             | `worker-messages.test.ts`                                                           | 通過 |
| task-label-config       | 項目對的兩段各自以字元計                          | 無             | `prefill-previews.test.tsx`                                                         | 通過 |
| task-label-config       | 維度的最小值不小於最大值時擋下                    | 03-02-S144     | `step-two-card.test.tsx`                                                            | 通過 |
| task-label-config       | 維度的間距不大於零時擋下                          | 03-02-S145     | `step-two-card.test.tsx`                                                            | 通過 |
| task-label-config       | 多維度沒有維度時擋下                              | 03-02-S146     | `dimension-preview.test.tsx`、`step-two-card.test.tsx`                              | 通過 |
| task-label-config       | 標籤清單有空白項目時擋下                          | 03-02-S147     | `step-two-card.test.tsx`                                                            | 通過 |
| task-label-config       | 說明超過字數時擋下並保留輸入                      | 03-02-S148     | `step-two-card.test.tsx`                                                            | 通過 |
| task-label-config       | 說明是空白時擋下                                  | 03-02-S149     | `step-two-card.test.tsx`                                                            | 通過 |
| task-label-config       | 標籤名稱重複不擋                                  | 無             | `validate-label-config.test.ts`                                                     | 通過 |
| task-label-config       | 設定欄位的錯誤在欄位下方與面板最下方各一次        | 03-02-S227     | `task-new-step-two.spec.ts`；瀏覽器實測                                             | 通過 |
| task-label-config       | 兩個面板都有問題時只列第一個                      | 無             | `step-two-card.test.tsx`                                                            | 通過 |
| task-label-config       | 收合的面板有問題時訊息照樣出現                    | 無             | `step-two-card.test.tsx`                                                            | 通過 |
| task-label-config       | 用預設值進來沒有紅字                              | 無             | `step-two-card.test.tsx`                                                            | 通過 |
| task-label-config       | 改好之後兩處一起消失                              | 無             | `step-two-card.test.tsx`                                                            | 通過 |
| task-label-config       | 任務詳情的設定分頁顯示同樣的兩處訊息              | 無             | `task-settings-edit.spec.ts`；瀏覽器實測                                            | 通過 |
| task-label-config       | 問題清單的形狀與排序                              | 無             | `test_output_settings_cases.py`                                                     | 通過 |
| task-label-config       | 間距過大的位置與代碼                              | 無             | `output_settings_cases.json`；HTTP 實測                                             | 通過 |
| task-label-config       | 預設設定都沒有問題                                | 無             | `test_output_settings.py`                                                           | 通過 |
| task-label-config       | 滑桿與數字欄位雙向同步                            | 03-02-S115     | `dimension-preview.test.tsx`                                                        | 通過 |
| task-label-config       | 數字欄位可以打小數                                | 03-02-S116     | `dimension-preview.test.tsx`                                                        | 通過 |
| task-label-config       | 超出範圍才校正                                    | 03-02-S117     | `dimension-preview.test.tsx`                                                        | 通過 |
| task-label-config       | 間距除不盡範圍時最後一格停在最大值                | 無             | `regression-slider.test.tsx`                                                        | 通過 |
| task-label-config       | 間距剛好等於範圍時只有兩格                        | 無             | `regression-slider.test.tsx`                                                        | 通過 |
| task-label-config       | 間距剛好整除時最大值不重複                        | 無             | `regression-slider.test.tsx`                                                        | 通過 |
| task-label-config       | 目前值不在停點上時箭頭移到相鄰的停點              | 無             | `regression-slider.test.tsx`                                                        | 通過 |
| task-label-config       | 設定欄位由平台的清單產生                          | 03-02-S72      | `config-field.test.tsx`                                                             | 通過 |
| task-label-config       | 單維度固定一張維度卡                              | 03-02-S118     | `config-field.test.tsx`                                                             | 通過 |
| task-label-config       | 多維度可以新增刪除維度                            | 03-02-S119     | `config-field.test.tsx`                                                             | 通過 |
| task-label-config       | 序列標註的面板沒有允許重疊                        | 03-02-S151     | `test_output_settings.py`、`config-field.test.tsx`                                  | 通過 |
| task-label-config       | 實體辨識的欄位與預設值                            | 無             | `config-field.test.tsx`                                                             | 通過 |
| task-label-config       | 清單新增鈕依語境改字                              | 無             | `config-field.test.tsx`                                                             | 通過 |
| task-label-config       | 多標籤的標籤選項是一棵樹                          | 無             | `config-field.test.tsx`、`taxonomy-tree-field.test.tsx`                             | 通過 |
| task-label-config       | 每一種都有無法判定開關                            | 無             | `config-field.test.tsx`                                                             | 通過 |
| task-label-config       | 改設定欄位設定內容跟著變                          | 03-02-S73      | `config-tools-card.test.tsx`、`task-new-draft-store.test.ts`                        | 通過 |
| task-label-config       | 在設定內容區手改後儲存                            | 03-02-S74      | `config-tools-card.test.tsx`、`task-new-draft-store.test.ts`                        | 通過 |
| task-label-config       | 設定無效時顯示可定位的錯誤                        | 03-02-S75      | `config-tools-card.test.tsx`、`task-new-draft-store.test.ts`                        | 通過 |
| task-label-config       | 設定內容不能改第一步的選擇                        | 無             | `config-tools-card.test.tsx`                                                        | 通過 |
| task-label-config       | 有未儲存改動時不能切換格式                        | 03-02-S170     | `config-tools-card.test.tsx`                                                        | 通過 |
| task-label-config       | 有未儲存改動時設定欄位不覆寫內容                  | 無             | `config-tools-card.test.tsx`                                                        | 通過 |
| task-label-config       | 單一標籤從資料帶入選項與選取                      | 03-02-S131     | `plan-prefill.test.ts`、`prefill-previews.test.tsx`、`task-new-draft-store.test.ts` | 通過 |
| task-label-config       | 多標籤依資料形狀帶入                              | 03-02-S132     | `plan-prefill.test.ts`、`prefill-previews.test.tsx`                                 | 通過 |
| task-label-config       | 多標籤從一層清單帶入                              | 無             | `plan-prefill.test.ts`、`prefill-previews.test.tsx`                                 | 通過 |
| task-label-config       | 多維度從物件的鍵帶入維度                          | 03-02-S133     | `plan-prefill.test.ts`、`prefill-previews.test.tsx`                                 | 通過 |
| task-label-config       | 語意類型從預標記帶入                              | 03-02-S134     | `plan-prefill.test.ts`、`prefill-previews.test.tsx`                                 | 通過 |
| task-label-config       | 認不出語意類型時維持空的                          | 無             | `plan-prefill.test.ts`                                                              | 通過 |
| task-label-config       | 序列標註依位置落位                                | 無             | `prefill-previews.test.tsx`                                                         | 通過 |
| task-label-config       | 兩種三元組寫法都帶得進來                          | 無             | `prefill-scan.test.ts`、`relation-preview.test.tsx`                                 | 通過 |
| task-label-config       | 沒有輸出欄位時用預設值                            | 無             | `prefill-previews.test.tsx`、`task-new-draft-store.test.ts`                         | 通過 |
| task-label-config       | 預標記超過最多可選數量時擋下                      | 03-02-S157     | `prefill-status.test.tsx`、`plan-prefill.test.ts`、`step-two-conditions.test.ts`    | 通過 |
| task-label-config       | 混用兩種形狀時擋下自動帶入                        | 03-02-S158     | `plan-prefill.test.ts`、`prefill-previews.test.tsx`                                 | 通過 |
| task-label-config       | 路徑對不上既有路徑時擋下                          | 03-02-S159     | `prefill-previews.test.tsx`、`prefill-scan.test.ts`                                 | 通過 |
| task-label-config       | 路徑段是數字時擋下                                | 無             | `prefill-scan.test.ts`                                                              | 通過 |
| task-label-config       | 列號跨檔連續                                      | 無             | `merge-prefill.test.ts`                                                             | 通過 |
| task-label-config       | 單一標籤的值超過 500 種時擋下                     | 無             | `prefill-scan.test.ts`、`prefill-previews.test.tsx`                                 | 通過 |
| task-label-config       | 單獨使用關係識別時實體唯讀                        | 03-02-S94      | `relation-preview.test.tsx`                                                         | 通過 |
| task-label-config       | 單獨使用關係識別選到非實體                        | 03-02-S95      | `relation-preview.test.tsx`                                                         | 通過 |
| task-label-config       | 單獨使用關係識別沒有內層標題                      | 03-02-S174     | `relation-preview.test.tsx`                                                         | 通過 |
| task-label-config       | 只選關係識別而資料集沒有既有實體                  | 03-02-S182     | `relation-preview.test.tsx`                                                         | 通過 |
| task-label-config       | 英文介面的既有實體提示                            | 無             | `relation-preview.test.tsx`                                                         | 通過 |
| task-label-config       | 第一筆沒有三元組而後面的紀錄有時仍提示            | 無             | `relation-preview.test.tsx`                                                         | 通過 |
| task-label-config       | 關係識別的欄位有缺值時沒有既有實體                | 無             | `prefill-previews.test.tsx`                                                         | 通過 |
| task-settings           | 設定分頁的無法判定不能關                          | 03-03-S391     | `label-settings-editor.test.tsx`、`task-settings-edit.spec.ts`；瀏覽器實測          | 通過 |
| task-settings           | 套用的設定檔關掉也維持開啟                        | 03-03-S392     | `label-settings-editor.test.tsx`、`task-settings-edit.spec.ts`；瀏覽器實測          | 通過 |
| task-settings           | 設定分頁的其他類型照樣可以關掉                    | 無             | `config-apply-card.test.tsx`                                                        | 通過 |
| task-settings           | 舊草稿存著的關閉當成開啟                          | 03-03-S393     | `task-settings-edit.spec.ts`；瀏覽器實測                                            | 通過 |
| task-settings           | 已發布的任務也讀成開啟                            | 無             | `test_task_settings_read.py`                                                        | 通過 |
| task-settings           | 儲存時送關閉也存成開啟                            | 無             | `test_task_label_config_update.py`                                                  | 通過 |
| task-settings           | 儲存時型別不對照樣拒絕                            | 無             | `test_task_label_config_update.py`                                                  | 通過 |
| task-settings           | 只差在這個值時不多設定版本                        | 無             | `test_task_basic_info_update.py`                                                    | 通過 |
| task-settings           | 已離開草稿的任務不能藉儲存改動                    | 無             | `test_task_label_config_update.py`                                                  | 通過 |
| task-settings           | 沒有權限的人讀不到也存不了                        | 無             | `test_task_settings_read_authz.py`、`test_task_settings_write_authz.py`；HTTP 實測  | 通過 |

### 規格頁驗收標準覆蓋

本單只涵蓋下列 15 條，都直接驗證，沒有移交出去的範圍。另外沒有從別的規格頁接手的條文；S272 到 S275、S29、03-03-S391 到 S393 由 #1294 指到本單。

| 原規格頁 | 驗收標準                                                | 去處   | 本次驗到哪裡、證據與移交來源                                                                             |
| :------- | :------------------------------------------------------ | :----- | :------------------------------------------------------------------------------------------------------- |
| 03-02    | 03-02-S226 間距大於範圍時擋下                           | 已驗證 | `task-new-step-two.spec.ts`；HTTP 建立與儲存都回 `step_exceeds_range`；瀏覽器中英文、1470 與 390、深淺色 |
| 03-02    | 03-02-S227 設定欄位的錯誤在欄位下方與面板最下方各一次   | 已驗證 | 同上；三個數字欄位各試過，多維度三欄同時錯時各有自己的一句、最下方只有第一個                             |
| 03-02    | 03-02-S228 間距除不盡範圍時照樣可以前進                 | 已驗證 | 同上；停點 1、3、5、6，拖曳與鍵盤相同                                                                    |
| 03-02    | 03-02-S229 間距剛好等於範圍時可以前進                   | 已驗證 | 同上；停點 1、6                                                                                          |
| 03-02    | 03-02-S272 預標記的位置把組合的表情符號照組成的部分計算 | 已驗證 | `task-new-prefill-rules.spec.ts`；見「字元位置」                                                         |
| 03-02    | 03-02-S273 三種輸出類型的無法判定不能關                 | 已驗證 | `step-two-card.test.tsx`（三種、兩種語言）；瀏覽器：滑鼠點開關與卡片、Tab、Space、Enter                  |
| 03-02    | 03-02-S274 設定檔關掉也維持開啟                         | 已驗證 | `task-new-view.step-two.test.tsx`；瀏覽器：三種加單一標籤一起關，中英文                                  |
| 03-02    | 03-02-S275 少一筆就整欄不預填                           | 已驗證 | `task-new-prefill-rules.spec.ts`                                                                         |
| 03-02    | 03-02-S276 輸出欄位的空清單算有值                       | 已驗證 | `field-preview.test.tsx`；任務詳情的畫面也看過                                                           |
| 03-02    | 03-02-S277 改用途時空清單重新算                         | 已驗證 | 同上；瀏覽器：任務詳情兩個方向                                                                           |
| 03-02    | 03-02-S278 空清單的那一筆沒有預填，其他筆照常           | 已驗證 | `prefill-previews.test.tsx`（八種）                                                                      |
| 03-02    | 03-02-S29 輸出欄位有缺值不擋                            | 已驗證 | `field-preview.test.tsx`（兩種語言）                                                                     |
| 03-03    | 03-03-S391 設定分頁的無法判定不能關                     | 已驗證 | `label-settings-editor.test.tsx`、`task-settings-edit.spec.ts`，實體辨識，兩種語言；瀏覽器               |
| 03-03    | 03-03-S392 套用的設定檔關掉也維持開啟                   | 已驗證 | 同上；瀏覽器：實體辨識，中英文，按「儲存」之後平台存的是開啟                                             |
| 03-03    | 03-03-S393 舊草稿存著的關閉當成開啟                     | 已驗證 | `task-settings-edit.spec.ts`；瀏覽器：規則之前的後端建立的草稿                                           |

**規格實作進度**（給 `ops`）：`docs/specs/03-task-management/index.mdx` 的 03-02（12 列）與 03-03（3 列）。

**`scenario-ledger.json`**（給 `ops`）：指向 #1159 的 15 筆都結清。13 筆刪除：03-02-S226 到 S229、S272 到 S278、S29，03-03-S393。03-03-S391 與 S392 現在前端測試與 E2E 都標了編號，這兩筆改成只留 `"owner": "e2e"`，否則 `check:scenarios` 會報 `NO_OWNER`。沒有要改成 `partial` 的。

**交給別張單的東西**（都還開著，不是待驗範圍）：

- [#778](https://github.com/label-suite/label-suite/issues/778)：把 `text-positions.ts` 搬到共用層；作答的預填要用同一條空清單規則（`outputCounts`、`completeColumns`）；凍結的設定經 `keep_always_on` 讀

### Decision Table

真的服務，每個人以 Email 與密碼登入，用 HTTP 呼叫；158 項檢查。

| 系統角色 × 任務身分     | 建立，間距 7              | 儲存，間距 7（草稿）        | 讀設定選項             | 讀 `task-dataset`     |
| :---------------------- | :------------------------ | :-------------------------- | :--------------------- | :-------------------- |
| 一般使用者 × 專案負責人 | `400 TASK_CREATE_INVALID` | `400 TASK_SETTINGS_INVALID` | `200`，有 `alwaysOn`   | `200`，有空清單的筆數 |
| 一般使用者 × 審核員     | 不適用                    | `403`                       | `200`，和負責人相同    | `403`                 |
| 一般使用者 × 標記員     | 不適用                    | `403`                       | `403`，沒有 `alwaysOn` | `403`                 |
| 一般使用者 × 沒有角色   | 不適用                    | `404`                       | `404`                  | `404`                 |
| 沒有登入                | `401`                     | `401`                       | `401`                  | `401`                 |

登入已失效與「建立任務」被關掉的 `403` 沒有另外呼叫，由 `test_task_create_authz.py` 與 `test_task_settings_write_authz.py` 證明。被拒絕的回應都沒有 `step_exceeds_range`，除了負責人的 `400`。

間距，建立與儲存各送一次，被拒絕時什麼都沒有寫入：

| 最小值、最大值、間距                                                                    | 結果                                          |
| :-------------------------------------------------------------------------------------- | :-------------------------------------------- |
| 1 到 6：5、5.0、2                                                                       | 通過                                          |
| 1 到 6：5.0001、7、10 的 9 次方                                                         | `step_exceeds_range`                          |
| 0.1 到 0.3：0.2；0.2 到 0.7：0.5；0.1 到 0.4：0.3；-3 到 -1：2                          | 通過                                          |
| 0.1 到 0.3：0.21；0.1 到 0.4：0.31；-3 到 -1：2.5                                       | `step_exceeds_range`                          |
| 1e-7 到 3e-7：2e-7；1E+2 到 2E+2：1E+2；0 到 1e308：1e308；0 到 10 的 30 次方：同一個數 | 通過                                          |
| 1e-7 到 3e-7：2.1e-7；1e2 到 2e2：1.0001e2；0 到 1：1e308；0 到 1e308：1.1e308          | `step_exceeds_range`                          |
| 間距 0、-1；最小值 6、最大值 1、間距 7；1 到 1                                          | `step_not_positive`；只有 `min_not_below_max` |
| 間距 `null`、`"7"`、`true`                                                              | `required`、`wrong_type`、`wrong_type`        |
| 1e400、401 位的整數                                                                     | `wrong_type`，沒有 `5xx`                      |

另以 40,000 組亂數比對兩端的判斷：完全相同。和精確的十進位相比，只有小數超過 20 位時不同，和契約寫的一樣。

「允許無法判定」：

| 送來的值                          | 序列標註、實體辨識、關係識別 | 其他五種         |
| :-------------------------------- | :--------------------------- | :--------------- |
| `false`                           | 存成 `true`，沒有提示        | 存 `false`       |
| `true`                            | 存 `true`                    | 存 `true`        |
| 沒有寫                            | 存 `true`                    | 不補，和以前相同 |
| `null`、`"false"`、`0`、`1`、`[]` | `400`，`wrong_type`          | 相同             |

規則之前的後端建立的草稿（開關關閉、間距 7）：

| 動作                                                                                                                                         | 結果                                                                          |
| :------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- |
| 讀設定                                                                                                                                       | 固定的那一種是開啟，單一標籤仍是關閉；資料庫不變                              |
| 用同一個 `Idempotency-Key` 再送一次原本的建立                                                                                                | `200`，同一個任務                                                             |
| 用新的 key 送同樣內容                                                                                                                        | `400`，`step_exceeds_range`                                                   |
| 只有開關不同時，改名、照讀到的儲存標記設定                                                                                                   | 都是 `200`，沒有新的設定版本                                                  |
| 把讀到的設定複製成新任務                                                                                                                     | `201`，固定的那一種存成開啟                                                   |
| 間距 7，照讀到的儲存標記設定                                                                                                                 | `400`，`step_exceeds_range`                                                   |
| 間距 7，只改任務名稱、清單標題，或問影響                                                                                                     | `200`，設定照原樣留著、只改名稱時沒有新的設定版本（修正前是 `400`，見缺陷 2） |
| 間距 7，追加檔案、換掉全部檔案                                                                                                               | `200`，第 2 版、第 3 版，間距仍是 7                                           |
| 間距 7，改名或換檔案的同時多選一種輸出類型、換輸出類型的順序                                                                                 | `400`，`step_exceeds_range`，沒有寫入                                         |
| 間距 7，請求自己有新的問題：名稱空白、不存在的欄位或清單標題、輸入類型和欄位數不合、沒有輸出類型、審查依據空白、只有 1 筆、過時的 `revision` | 照舊拒絕，沒有寫入                                                            |
| 間距 7，標記設定只改別的標籤名稱再儲存                                                                                                       | `400`，`step_exceeds_range`                                                   |
| 取消有問題的那一種輸出類型；把間距改好之後再多選一種                                                                                         | 都是 `200`                                                                    |
| 發布，間距 7 與開關關閉                                                                                                                      | 發布成功；審核員與負責人都讀到開啟；之後儲存是 `409 TASK_NOT_DRAFT`           |

空清單的筆數，20 筆，前 16 筆依序是三個 `[]`、`null`、沒有欄位、`[]`、`{}`、空字串、空白、`[[]]`、`[null]`、`0`、`false`、清單、文字、`[[]]`：公開欄位 `presentCount` 11、`missingCount` 9、`emptyListCount` 4；整欄都是 `[]` 的是 0、20、20。同樣的值放在標準答案與「個資或其他」欄位，那兩欄不在回應裡。

### 字元位置

期望值由 Python 的 `len` 與 `index` 算出。文字包含膚色與家庭組合、國旗、帶變體選擇符的愛心、組合用重音、中文、`\n` 與 `\r\n`。

| 項目（`ui-design.md` §C） | 驗證                                                                                                                                            | 結果                                                 |
| :------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- |
| 1 到 4、6：預標記         | 9 組文字與位置，1470；第 1、5、6 項另看 390 與深淺色                                                                                            | 畫出來的字和 Python 切出來的相同；多一的列入錯誤清單 |
| 5：切在兩個部分之間       | 同上                                                                                                                                            | 照位置載入，沒有錯誤                                 |
| 7：圈選                   | 15 段文字，往前與往後各圈一次；1470 與 390，淺色與深色四種組合都做；任務詳情另做 390 淺色與 1470 深色                                           | 180 次都相同，含跨行的 `(2, 7)`                      |
| 8：斷詞                   | 三段文字，兩個方向，四種組合                                                                                                                    | 相同，例如從 😀 到 `hel` 變成 `😀 hello` `(30, 37)`  |
| 9：截斷                   | 12,001 個字元，結尾的位置通過、多一的拒絕；落在預覽 500 之後的只列位置、沒有文字，和以前相同。單獨的代理字元由 `prefill-previews.test.tsx` 證明 | 通過                                                 |
| 10：390 一長串表情符號    | 540 個字元                                                                                                                                      | 換行，整頁寬 390                                     |
| 三元組                    | `(2, 4)` 與 `(4, 6)`                                                                                                                            | 兩端標在「今天」「天氣」                             |

預覽只在畫面上，沒有把圈選的位置存到別處，所以看的是已標記清單與畫出來的範圍。

### 畫面對照

核可的差異頁見 [Ready gate 留言](https://github.com/label-suite/label-suite/issues/1159)。截圖不提交。

| 區塊                 | 來源                                    | 視窗寬度  | 畫面狀態       | 預期                                                        | 實際                                                                                                | 證據                                                         | 結果                                                         |
| :------------------- | :-------------------------------------- | :-------- | :------------- | :---------------------------------------------------------- | :-------------------------------------------------------------------------------------------------- | :----------------------------------------------------------- | :----------------------------------------------------------- |
| 維度卡的欄位下方訊息 | `task-management/task-detail`，標記設定 | 1470、390 | 1 到 6 配 7    | 紅框，12px 紅字在間距欄正下方 4px、左緣對齊；三個輸入框同高 | 間隔 4px，左緣相同，三欄上緣 496.6；紅色淺 `185 28 28`、深 `248 113 113`，和原型相同                | `A-*`、`I-*`、`P-err-*`                                      | 相符；`task-new.html` 是凍結頁，W1                           |
| 最下方彙總           | 同上                                    | 1470、390 | 同上           | 一行，有序號與名稱                                          | 相同，`aria-live="polite"` 只有這一處                                                               | 同上                                                         | 已核可例外 W2                                                |
| 多張卡               | 同上                                    | 1470      | 一張有錯       | 卡片等寬                                                    | 兩張都寬 524                                                                                        | `A2-multi`                                                   | 相符                                                         |
| 長名稱               | 同上                                    | 390       | 45 個字母      | 換行，整頁不捲                                              | 整頁 390，中英文                                                                                    | `A-long-390`、`A-en-390-dark`                                | 相符                                                         |
| 預覽滑桿             | 沒有                                    | 1470、390 | 間距 2、5      | 只停在停點                                                  | 相同                                                                                                | `task-new-step-two.spec.ts`                                  | 相符                                                         |
| 唯讀                 | 原型，非草稿                            | 1470      | 舊資料間距過大 | 沒有訊息                                                    | 相同                                                                                                | `label-settings-view.test.tsx`、`task-settings-edit.spec.ts` | 相符                                                         |
| 固定的開關卡         | `task-management/task-detail`，實體辨識 | 1470、390 | 固定開啟       | 卡片底色、框、內距、說明的字和原型相同                      | 內距 11px 12px、圓角 8px、底 `238 242 255`、框 38%、說明 12px 都相同；開關透明度原型 0.45、前端 0.5 | `P-sw-*`、`H-*`、`B-*`                                       | 說明與固定狀態相符；透明度已核可例外 W6（維護者 2026-12-24） |
| 固定的開關，鍵盤     | 同上                                    | 1470      | 聚焦           | 原型用 `disabled`，Tab 到不了                               | 前端 Tab 到得了，讀到「已啟用」與那一句                                                             | 瀏覽器的無障礙樹                                             | 已核可例外 W7（維護者 2026-12-24）                           |
| 其他五種的開關       | 同上                                    | 1470      | 單一標籤       | 關得掉，沒有那一句                                          | 相同                                                                                                | `B switch`                                                   | 相符                                                         |
| 套用的提示           | 同上，套用                              | 1470、390 | 關掉固定的類型 | 黃色的提示                                                  | 前端是成功句加說明一行；原型只有說明那一句                                                          | `C-toast-*`、`H-toast-*`                                     | 已核可例外 W4（維護者 2026-12-24）                           |
| 輸出欄位的缺值一句   | 同上，基本資料                          | 1470、390 | 少 1 筆        | 兩行左緣對齊、同色                                          | 左緣都是 774，11px，色 `79 70 229`，和原型相同                                                      | `F-*`                                                        | 相符；多的一行原型現在也有                                   |
| 預標記範圍           | 沒有                                    | 1470、390 | 見「字元位置」 | 標對字                                                      | 相同                                                                                                | `D1-*`、`D2-*`                                               | 相符                                                         |

樣式腳本，`COMPARE_EMAIL` 是範例帳號：

```text
$ node scripts/compare-prototype-impl.mjs openspec/changes/dimension-step-limit/style-map.json --frontend http://localhost:5284
compare-prototype-impl: openspec/changes/dimension-step-limit/style-map.json, design/prototype -> http://localhost:5284
refused, not on this machine: https://fonts.googleapis.com
not compared: text content, DATA (colours that come with the task), EXCEPTION (rows of ui-design.md)
TOTAL: 3 element(s), 0 difference(s), 0 data colour(s), 0 exception(s), 0 error(s)
exit 0
```

腳本不比透明度與行高。開關卡因為行高不同，前端高 66.5px、原型 60.7px；最小高度與內距相同。說明的深色文字，原型是已棄用的 `--color-text-soft`，前端是替代的 `--color-ink-muted`，屬於 [F6](../../../../docs/development/rules/frontend-agent-rules.mdx#f6-視覺基準與-design-token-的映射)。

`ui-design.md` 的例外表已由 `b1c1253d8` 更新，核對過：W3、W5 只剩凍結的新增任務頁，W4、W6、W7、W8 列在「待維護者確認」，數值和上表相同，依據都是有效的一種。

### 待維護者確認

都不擋合併；和 `ui-design.md` 的同一張表一致。維護者已於 2026-12-24 接受這四筆，畫面維持現狀，見[裁定](https://github.com/label-suite/label-suite/issues/1392#issuecomment-8013324939)；確認單是 [#1392](https://github.com/label-suite/label-suite/issues/1392)。

| 編號 | 區塊                     | 與原型的差異                                                                                      | 量測值（原型／實作，淺色／深色） | 建議                                         | 狀態                            |
| :--- | :----------------------- | :------------------------------------------------------------------------------------------------ | :------------------------------- | :------------------------------------------- | :------------------------------ |
| W4   | 套用設定檔的提示（兩頁） | 原型只寫不能關的那一句；前端標題仍是成功句，下一行才是那一句                                      | 都是 `warning`                   | 維持前端：使用者也要知道其他設定已經套用     | 已核可例外（維護者 2026-12-24） |
| W6   | 固定的開關               | 開關淡一點的程度不同                                                                              | 透明度 0.45／0.5，兩種主題相同   | 維持 0.5，和其他停用的開關一致               | 已核可例外（維護者 2026-12-24） |
| W7   | 固定的開關，鍵盤         | 原型 Tab 到不了；前端到得了                                                                       | 不適用                           | 維持前端：鍵盤與螢幕閱讀器才讀得到原因       | 已核可例外（維護者 2026-12-24） |
| W8   | 共用開關的焦點框         | 原型沒有（[G-05](../../../../design/system/design-gaps.md)）；前端每一處的開關聚焦時都有 2px 外框 | 沒有／2px、外距 2px              | 維持前端：以前的樣式寫了卻沒有畫出來，是修正 | 已核可例外（維護者 2026-12-24） |

### 開發者的四個決定

| 決定                             | 看法                                                                                                                                                       |
| :------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 任務詳情有設定錯誤時「儲存」停用 | 合理，規格 S226 與 delta 都這樣寫。用 `aria-disabled`，Tab 到得了；原因在欄位下方與最下方。文字區改過還沒套用、又有錯誤時也停用（`4e9acd575`，瀏覽器確認） |
| 共用開關到處畫焦點框             | 合理，見 W8                                                                                                                                                |
| 開關卡的內距與高度照原型         | 內距與最小高度相同；實際高度多 5.8px，來自行高                                                                                                             |
| 開關的值不對時有自己的一句       | 合理，寫「實體辨識 › 允許無法判定 (Bypass)：型別不正確」，指得出位置，沒有套用任何部分，也沒有那則提示                                                     |

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                                                                                                                             | 結果 |
| :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 後端的複本只改 `output_settings.json`：單一標籤固定、序列標註不固定，程式不動。平台把單一標籤的 `false` 存成 `true`、序列標註照存；瀏覽器裡單一標籤關不掉、有那一句，序列標註關得掉、沒有                                                                                                                                                            | 通過 |
| 6 測試集答案不外露 | 標準答案與「個資或其他」兩欄的欄名與值都帶記號。負責人、審核員、標記員、沒有角色與沒有登入的人讀設定、設定選項與資料集，負責人另送出把受保護欄位當輸出的建立；全部回應的標頭與本文都找不到記號。伺服器 `DEBUG` 紀錄也沒有。標記員讀不到 `alwaysOn` 與空清單的筆數。本單沒有新增標記員到得了的端點，其餘端點由 CI 的 `test_dataset_leak_scan.py` 證明 | 通過 |

把受保護的欄位當輸出，負責人收到的代碼（`role_not_public`）和不存在的欄位（`not_a_column`）不同，因為那是他自己在同一個請求裡宣告的分類；回應沒有欄名。

### DoD

| 項目                                  | 結果             | 證據                                                                                                                                                                                                                                                                        |
| :------------------------------------ | :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 每個 Scenario、覆蓋表、Decision Table | 通過             | 見上                                                                                                                                                                                                                                                                        |
| 畫面對照                              | 通過             | 見上                                                                                                                                                                                                                                                                        |
| 沒有 JavaScript 錯誤                  | 通過             | 缺陷 1 修正後重驗                                                                                                                                                                                                                                                           |
| 契約和 `api-contract.md` 一致         | 通過             | 缺陷 2 修正後重驗；`openapi.json` 零差異由 CI 的 `api-contract` 證明                                                                                                                                                                                                        |
| 後端整套，SQLite 與 PostgreSQL        | 由 CI 證明       | [51377309451](https://github.com/label-suite/label-suite/actions/runs/51377309451)（`4e9acd575`）34 項全部通過。最後一次推送 `ae4a080a2` 是 [51385989282](https://github.com/label-suite/label-suite/actions/runs/51385989282)，寫報告時還在排隊，由主 session 在合併前確認 |
| 前端測試、型別、lint、建置            | 由 CI 證明，通過 | 同一次的 `frontend`                                                                                                                                                                                                                                                         |
| E2E 整套                              | 由 CI 證明       | 同一次的 `e2e (1)` 到 `(4)`、`e2e (matrix)`、`compose`                                                                                                                                                                                                                      |
| migration 往返                        | 不適用           | 沒有新的 revision                                                                                                                                                                                                                                                           |
| 規格、文件站、格式、scripts           | 由 CI 證明，通過 | 同一次的 `specs`、`docs-site`、`format`、`scripts-tests`；`openspec validate --strict` 通過                                                                                                                                                                                 |
| macOS 的 `hooks`                      | 沒有執行         | 同一次取消；本單沒有改 `scripts/`                                                                                                                                                                                                                                           |
| 大資料集加上新筆數的時間              | 沒有量           | 沒有工作項目要求                                                                                                                                                                                                                                                            |

`tasks.md` 10.1、10.2 還沒勾。

### 人工驗收步驟（留作紀錄）

1. **啟動**（SQLite，不設 `DATABASE_URL`）。開兩個終端機：
   - 後端，在 `backend/`：`uv sync`，`SQLITE_PATH=./acceptance.db uv run alembic upgrade head`，再執行 `SQLITE_PATH=./acceptance.db UPLOAD_STORAGE_ROOT=./acceptance-uploads CORS_ALLOWED_ORIGINS=http://localhost:5173 CELERY_TASK_ALWAYS_EAGER=true uv run uvicorn app.main:create_app --factory --port 8000`
   - 前端，在根目錄：`VITE_API_BASE_URL=http://localhost:8000 pnpm --filter frontend dev`
   - 後端 `http://localhost:8000`，前端 `http://localhost:5173`
2. **用什麼身分登入**：在 `backend/` 執行 `echo '<自訂密碼>' | SQLITE_PATH=./acceptance.db PYTHONPATH=. uv run python ../e2e/shared/account_db.py add --email leader@example.com --name 負責人`；密碼至少 8 個字，有大小寫字母與數字
3. **準備檔案**：一個 JSON，20 筆，每筆有 `text` 與 `spans`。第 1 筆是 `{"text": "👍🏽今天天氣很好", "spans": [{"start": 4, "end": 6, "label": "PER"}]}`，其餘 `spans` 寫 `[]`
4. **間距**：任務管理 › 新增任務，選「回歸」的單維度，走到「標記設定檔」
   - 最大值改 6、間距改 7：間距欄紅框，下方寫「「score」的間距不能大於最大值與最小值的差（5）」，面板最下方多一行「1. 單維度：…」，「下一步」不能點
   - 間距改 2：訊息都消失；預覽的滑桿用方向鍵只停在 1、3、5、6
5. **固定的開關**：重新開一個新增任務，上傳準備好的檔案，`spans` 選輸出，選「序列」的序列標註，走到「標記設定檔」
   - 預覽標起來的是「天氣」，清單寫 `(4, 6)`；用滑鼠圈「今天」再點一個標籤，清單寫 `(2, 4)`
   - 點「允許無法判定 (Bypass)」的開關：不會變，下方有一句說明。用 Tab 移過去按空白鍵，也不會變
   - 把設定內容的 `allow_bypass: true` 改成 `false`，按「儲存」：右下角黃色的提示說沒有套用，文字變回 `true`
6. **預填**：回第一步。`spans` 下方是「20/20 筆有預標記」。把其中一筆的 `[]` 改成 `null` 再上傳，下方多一句「有 1 筆沒有值，所以這一欄不會用來預填。」；走到「標記設定檔」，預覽沒有標示
7. **任務詳情**：建立任務，設定 › 標記設定 › 編輯，把間距改成 7：同樣兩處訊息，「儲存」不能點
8. **刻意要試的失敗路徑**
   - 設定內容把 `allow_bypass` 寫成 `"no"`，按「儲存」：寫「型別不正確」，沒有套用
   - 缺陷 1 的步驟：畫面照樣在，再按一次「儲存」寫「型別不正確」
9. **收尾**：兩個終端機各按 Ctrl-C。`backend/acceptance.db` 與 `backend/acceptance-uploads` 是這次建的，不要了再手動移除

### 缺陷

1. **間距的錯誤還在時，把設定內容的最大值改成無限大，整頁消失**（Medium，已修正）
   - 對應 Scenario：貼上的設定內容含間距過大時顯示同一句
   - 預期／實際：照樣顯示訊息或「型別不正確」／整頁變成「Unexpected Application Error! Cannot convert Infinity to a BigInt」，選單與已填的內容都看不到；重新開啟這一頁後內容還在
   - 重現步驟：負責人，新增任務，單維度，「標記設定檔」的設定內容改成 `max: 6`、`step: 7`，按「儲存」，出現錯誤；接著把 `6` 改打成 `.inf`。JSON 的 `1e999` 也是同一個數
   - 原因：打字時保留上一次的錯誤，卻用新打的內容重算那一句；`dimension-at.ts` 的 `read` 只檢查是數字，把無限大交給 `rangeText`，`BigInt` 就丟例外。改之前那一句沒有算差，不會發生
   - 最小修正：`read` 用 `Number.isFinite`；加一個測試，先有間距的錯誤，再打 `.inf`
   - 負責角色：`frontend-developer`
   - 修正：`8c03fc01e`
   - 重驗：通過。新增任務與任務詳情各試最大值 `.inf`、`1e999`、`.nan` 與最小值 `-.inf`，畫面都在，沒有 JavaScript 錯誤；新增任務再按「儲存」、任務詳情打完就寫「型別不正確」
2. **契約說改基本資料不檢查間距，程式會檢查，畫面的說明也誤導**（Medium，已修正）
   - 對應：`api-contract.md` §端點總覽「間距的檢查沒有其他端點執行：`createTaskBasicInfoImpact` 與 `updateTaskBasicInfo` 只走 `check_basic_info`，不呼叫 `check_config`」
   - 預期／實際：間距 7 的舊草稿改得了名稱／`400 TASK_SETTINGS_INVALID`，`config.outputs.2.config.step` 是 `step_exceeds_range`；畫面寫「儲存失敗，變更都沒有生效。內容還在，可以再按一次「儲存」。」，再按也不會成功，也沒有說要去改標記設定。`settings_update.py` 的 `_planned` 會檢查整份設定；換資料集的 `dataset_import_plan.py` 也會
   - 重現步驟：用 `f8de883b1` 的後端建立單維度、1 到 6、間距 7 的草稿，換成現在的後端，設定 › 基本資料 › 編輯，只改名稱，按「儲存」。先到標記設定把間距改好，改名就成功
   - 影響：只有規則之前建立、間距過大的草稿，例如維護者的 `[範例] single-dim`
   - 最小修正：改正契約那一句，並列出換資料集的端點。畫面的說明建議另外處理：設定本身有錯時，寫「請先到「標記設定」改好」
   - 負責角色：`sd`（契約）；畫面的說明由主 session 決定要不要在本單做，負責 `frontend-developer`
   - 修正：主 session 決定改程式，不改規則的意思：`4c925823e`，輸出類型不變時，和存著的完全相同的設定不再擋；`api-contract.md` 一起寫清楚
   - 重驗：通過。用 `f8de883b1` 的後端建立 5 個間距 7 的草稿再試，見 Decision Table；瀏覽器裡改名成功。`check_composed_config` 沒有放進新的東西：這兩個端點收不到設定內容，設定由存著的組成；只要那一種和存著的不同（例如實體來源變了）、輸出類型不同，或問題在項目名稱上，就照舊檢查。建立任務與儲存標記設定沒有用它

### 觀察

- 間距過大的舊草稿改輸出類型時仍會被拒絕，畫面還是只寫「可以再按一次「儲存」」，沒有說要先改標記設定；只影響規則之前建立的草稿
- 新增任務裡，間距的錯誤還在時把最大值改打成無限大，再按「儲存」之前那一句的括號是空的「（）」
- 一則成功的提示還在時再存一次錯誤的內容，「Code 設定已同步」會和錯誤同時出現最多 8 秒；提示比以前的 3 秒長，所以比較容易遇到
- 固定的開關聚焦時，外框跟著開關一起淡化，看得見但比較淺
- 390 寬時，原型的三個數字欄仍是三欄，前端是一欄；本單之前就是這樣
- 深色主題的數字欄，瀏覽器內建的上下箭頭是亮白色；本單之前就是這樣

### 待處理

無
