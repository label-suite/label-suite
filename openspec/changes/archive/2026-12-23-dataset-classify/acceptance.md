## 驗收：dataset-classify

結論：**通過**，合併前由主 session 確認最後一次 CI（11 筆畫面差異已由維護者於 2026-12-24 接受，見該節）

第一次驗收不通過，找到的 2 個畫面缺陷都已修好並重驗。行為、權限、受保護內容的隔離、換帳號、大檔案與兩條 Hard Rule 都通過，沒有發現任何人讀得到不該讀的內容。

- **判定的版本**：產品程式 `0ea5e0dbb`。後端與入口的程式從 `798bd2b8c` 起沒有再改；換帳號的多數項目、四種資料集畫面的截圖在 `798bd2b8c` 做，之後的產品程式只改外觀：欄位預覽表的外框，以及兩個缺陷的修正（`f641746b9`、`501a61a77`），在 `fd8c8e517` 重驗
- **證據**：自動測試、真的服務加 HTTP、開發伺服器加瀏覽器、兩種 Compose 編排，以及 CI
- **測試工具直接寫資料庫的部分**：成員身分、結束試標回合、「已完成」狀態與沒有資料集的舊草稿

### Scenario 結果

677 個情境。121 個是 MODIFIED 整條複製、這次沒有改行為的條文，由 CI 的既有測試證明，沒有逐則重讀。72 條規格頁驗收標準的主責測試在 `279c39915` 逐則讀過斷言，之後改的在 `798bd2b8c` 重讀；其餘情境以名稱對到測試，由 CI 證明通過，沒有逐則讀斷言。

| 規格                      | Scenario                                                 | 規格頁驗收標準 | 證據                                                                                                         | 結果 |
| :------------------------ | :------------------------------------------------------- | :------------- | :----------------------------------------------------------------------------------------------------------- | :--- |
| account-profile           | 相符或省略標頭均可依本人權限讀寫                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| account-profile           | 帳號條件不符或格式無效時拒絕請求                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| account-profile           | 帳號被換掉時顯示新帳號的個人設定而不是無權限畫面         | 無             | `account-change.test.tsx`                                                                                    | 通過 |
| account-profile           | 換帳號之前開始的重查晚回來時不影響新帳號                 | 無             | `profile-page.blocked.test.tsx`                                                                              | 通過 |
| account-profile           | 原本帳號的表單不送進新的帳號                             | 無             | `profile-avatar.spec.ts`、`account-change.test.tsx`                                                          | 通過 |
| backend-code-boundaries   | 一個模組的 router import 另一個模組的 service 時檢查失敗 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| backend-code-boundaries   | 組裝點 import 多個模組不違反獨立性                       | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| backend-code-boundaries   | 放行只涵蓋操作紀錄讀操作者名稱那一條                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| backend-code-boundaries   | 放行以外的跨模組 import 仍失敗                           | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| backend-code-boundaries   | 任務只能經資料集的公開介面使用它                         | 無             | `test_module_independence_exemption.py`                                                                      | 通過 |
| backend-code-boundaries   | 放行項沒有註解時測試失敗                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| backend-code-boundaries   | 單行陣列的放行項使測試失敗                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| backend-code-boundaries   | 註解沒有來源時測試失敗                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| backend-code-boundaries   | 註解同時有理由與來源時通過                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| backend-code-boundaries   | 契約關閉過期警示時測試失敗                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| backend-code-boundaries   | 過期的放行項使分層檢查失敗                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| backend-code-boundaries   | 既有設定沒有任何豁免                                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| backend-code-boundaries   | 既有設定只有一條豁免                                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| container-runtime         | 接近上限的換檔通過入口                                   | 無             | 兩種編排實測，見「入口與大檔案」                                                                             | 通過 |
| container-runtime         | 換資料集以外的路徑沒有放寬                               | 無             | 兩種編排實測；`nginx-task-limits.test.mjs`                                                                   | 通過 |
| dataset-classification    | 新欄位都是未分類                                         | 03-02-S231     | `classification-state.test.ts`、`task-new-classification.spec.ts`                                            | 通過 |
| dataset-classification    | 有未分類欄位不能前進                                     | 03-02-S232     | `classification-card.test.tsx`                                                                               | 通過 |
| dataset-classification    | 欄名像答案也照宣告處理                                   | 03-02-S237     | `classification-card.test.tsx`、`classification-state.test.ts`                                               | 通過 |
| dataset-classification    | 標準答案可以有多欄                                       | 03-02-S256     | `classification-problems.test.ts`                                                                            | 通過 |
| dataset-classification    | 全空與只出現幾次的欄位也要分類                           | 無             | `classification-files.test.ts`                                                                               | 通過 |
| dataset-classification    | 巢狀欄位整欄一起分類                                     | 03-02-S241     | `classification-card.test.tsx`、`classification-rows.test.tsx`                                               | 通過 |
| dataset-classification    | 有用途的欄位只能可公開                                   | 03-02-S234     | `classification-rows.test.tsx`                                                                               | 通過 |
| dataset-classification    | 回第一步改用途造成衝突                                   | 03-02-S235     | `classification-card.test.tsx`、`classification-problems.test.ts`                                            | 通過 |
| dataset-classification    | 任務詳情的用途衝突                                       | 無             | `classification-rows.test.tsx`                                                                               | 通過 |
| dataset-classification    | 其餘一次標成個資或其他                                   | 03-02-S236     | `classification-state.test.ts`                                                                               | 通過 |
| dataset-classification    | 切分只能有一欄                                           | 03-02-S238     | `classification-card.test.tsx`、`classification-problems.test.ts`                                            | 通過 |
| dataset-classification    | 切分值不合法就擋下                                       | 03-02-S239     | `classification-card.test.tsx`、`classification-rows.test.tsx`                                               | 通過 |
| dataset-classification    | 切分有空值可以前進                                       | 無             | `split-check.test.ts`                                                                                        | 通過 |
| dataset-classification    | 沒有標準答案只提示                                       | 03-02-S240     | `dataset-classification.test.tsx`                                                                            | 通過 |
| dataset-classification    | 有測試集而沒有標準答案時說出後果                         | 03-02-S269     | `dataset-classification.test.tsx`                                                                            | 通過 |
| dataset-classification    | 審查結果是三個固定選項                                   | 03-02-S259     | `privacy-review-form.test.tsx`                                                                               | 通過 |
| dataset-classification    | 沒完成個資審查不能前進                                   | 03-02-S242     | `privacy-review-form.test.tsx`                                                                               | 通過 |
| dataset-classification    | 審查依據不能只有空白                                     | 03-02-S243     | `classification-problems.test.ts`                                                                            | 通過 |
| dataset-classification    | 審查依據最多五百字                                       | 03-02-S260     | `classification-problems.test.ts`                                                                            | 通過 |
| dataset-classification    | 審查與分類互相矛盾                                       | 03-02-S244     | `classification-problems.test.ts`                                                                            | 通過 |
| dataset-classification    | 證明文件是選填                                           | 03-02-S245     | `classification-card.test.tsx`                                                                               | 通過 |
| dataset-classification    | 證明文件不符格式或大小時擋下                             | 03-02-S261     | `privacy-review-form.test.tsx`                                                                               | 通過 |
| dataset-classification    | 證明文件每個檔案最多一份                                 | 03-02-S270     | `privacy-review-form.test.tsx`                                                                               | 通過 |
| dataset-classification    | 都分類且審查完成才能前進                                 | 03-02-S233     | `classification-card.test.tsx`                                                                               | 通過 |
| dataset-classification    | 每個檔案都要完成                                         | 03-02-S246     | `classification-file-buttons.test.tsx`                                                                       | 通過 |
| dataset-classification    | 沒分類完不能套用到其他檔案                               | 03-02-S257     | `classification-summary.test.tsx`                                                                            | 通過 |
| dataset-classification    | 蓋掉既有分類前先確認                                     | 03-02-S258     | `apply-classification-dialog.test.tsx`                                                                       | 通過 |
| dataset-classification    | 套用分類不套用審查                                       | 03-02-S247     | `classification-state.test.ts`                                                                               | 通過 |
| dataset-classification    | 只有一個檔案時不出現套用                                 | 無             | `classification-summary.test.tsx`                                                                            | 通過 |
| dataset-classification    | 追加檔案不影響已完成的                                   | 03-02-S248     | `classification-card.test.tsx`、`classification-state.test.ts`                                               | 通過 |
| dataset-classification    | 重新上傳同一個檔案要重做                                 | 03-02-S249     | `classification-card.test.tsx`、`classification-state.test.ts`                                               | 通過 |
| dataset-classification    | 換資料列來源會清空分類                                   | 03-02-S250     | `classification-card.test.tsx`、`classification-state.test.ts`                                               | 通過 |
| dataset-classification    | 用途重設不影響分類                                       | 無             | `classification-card.test.tsx`、`classification-state.test.ts`                                               | 通過 |
| dataset-classification    | 受保護的 id 不當清單標題                                 | 03-02-S252     | `classification-card.test.tsx`                                                                               | 通過 |
| dataset-classification    | 重新整理後分類還在                                       | 03-02-S251     | `draft-restore.test.ts`、`task-new-classification-restore.spec.ts`、`task-new-view.restore.test.tsx`         | 通過 |
| dataset-classification    | 瀏覽器存不下資料集時重選並重新分類                       | 03-02-S262     | `draft-restore.test.ts`、`task-new-classification-restore.spec.ts`、`task-new-view.restore.test.tsx`         | 通過 |
| dataset-classification    | 只有證明文件存不下                                       | 無             | `draft-persistence.test.ts`、`draft-restore.test.ts`、`privacy-review-form.test.tsx`                         | 通過 |
| dataset-classification    | 還原更新前畫面留下的內容                                 | 無             | `draft-restore-parse.test.ts`、`draft-restore.test.ts`、`task-new-classification-restore.spec.ts`            | 通過 |
| dataset-classification    | 手機完成得了欄位分類                                     | 03-02-S255     | `task-new-classification-mobile.spec.ts`                                                                     | 通過 |
| dataset-classification    | 只用鍵盤完成                                             | 無             | `classification-rows.test.tsx`、`privacy-review-form.test.tsx`、`task-new-classification-mobile.spec.ts`     | 通過 |
| dataset-classification    | 一千個欄位全部列出                                       | 無             | `classification-rows.test.tsx`                                                                               | 通過 |
| dataset-classification    | 虛構的輸出類型走得完                                     | 無             | `dataset-classification.test.tsx`；瀏覽器實測                                                                | 通過 |
| dataset-editing-preview   | 每一種角色讀已匯入的內容                                 | 無             | `test_task_dataset_authz.py`；HTTP 實測                                                                      | 通過 |
| dataset-editing-preview   | 離開草稿後讀不到                                         | 無             | `test_task_dataset_authz.py`；HTTP 實測                                                                      | 通過 |
| dataset-editing-preview   | 只關掉編輯任務設定那一格                                 | 無             | `test_task_dataset_authz.py`                                                                                 | 通過 |
| dataset-editing-preview   | 檢視資料集的那一格被關掉                                 | 無             | `test_task_dataset_authz.py`                                                                                 | 通過 |
| dataset-editing-preview   | 檔名與大小只有負責人編輯時讀得到                         | 05-03-S68      | `task-dataset-access.spec.ts`、`test_task_dataset_reading.py`                                                | 通過 |
| dataset-editing-preview   | 沒有其他端點回檔名                                       | 無             | `test_task_dataset_reading.py`                                                                               | 通過 |
| dataset-editing-preview   | 受保護的欄位不在回應裡                                   | 無             | `test_task_dataset_reading.py`                                                                               | 通過 |
| dataset-editing-preview   | 一個檔案公開而另一個受保護                               | 無             | `test_task_dataset_reading.py`                                                                               | 通過 |
| dataset-editing-preview   | 受保護的 id 不當缺值的指路                               | 無             | `test_column_profiles.py`、`test_task_dataset_reading.py`                                                    | 通過 |
| dataset-editing-preview   | 沒有任何欄位可公開                                       | 無             | `test_task_dataset_reading.py`                                                                               | 通過 |
| dataset-editing-preview   | 帶參數也只有前三筆                                       | 無             | `test_task_dataset_reading.py`                                                                               | 通過 |
| dataset-editing-preview   | 數字保留原本的寫法                                       | 無             | `test_task_dataset_reading.py`                                                                               | 通過 |
| dataset-editing-preview   | 看不到舊版本                                             | 無             | `test_task_dataset_lineage.py`、`test_task_dataset_reading.py`                                               | 通過 |
| dataset-editing-preview   | 和瀏覽器算的相同                                         | 無             | `reading-cases.test.ts`、`test_column_profiles.py`                                                           | 通過 |
| dataset-editing-preview   | 缺值不在前三筆也算得到                                   | 無             | `test_task_dataset_reading.py`                                                                               | 通過 |
| dataset-editing-preview   | 偵測得到但讀不到內容                                     | 無             | `test_task_dataset_reading.py`                                                                               | 通過 |
| dataset-editing-preview   | 預覽不取 Output 欄位                                     | 03-03-S115     | `label-settings-section.test.tsx`、`task-settings-edit.spec.ts`、`test_task_label_preview.py`                | 通過 |
| dataset-editing-preview   | 項目對的順序照來源檔                                     | 無             | `test_task_label_preview.py`                                                                                 | 通過 |
| dataset-editing-preview   | 沒有資料集的草稿                                         | 無             | `basic-info-section.test.tsx`、`basic-info-view.test.tsx`、`next-step-conditions.test.ts`                    | 通過 |
| dataset-editing-preview   | 兼任前後相同                                             | 無             | `test_task_dataset_reading.py`                                                                               | 通過 |
| dataset-editing-preview   | 離開編輯就丟掉                                           | 無             | `basic-info-editor.test.tsx`、`use-task-settings.test.tsx`                                                   | 通過 |
| dataset-item-source       | 測試集沒答案就擋下發布                                   | 無             | `test_task_publication_answer_gaps.py`                                                                       | 通過 |
| dataset-item-source       | 怎樣算沒有答案                                           | 無             | `test_task_publication_answer_gaps.py`                                                                       | 通過 |
| dataset-item-source       | 標準答案是空清單時算有答案                               | 05-03-S77      | `test_task_publication_answer_gaps.py`                                                                       | 通過 |
| dataset-protected-content | 標記員與審核員拿不到受保護的資料                         | 03-02-S254     | `test_dataset_leak_scan.py`；HTTP 與瀏覽器實測                                                               | 通過 |
| dataset-protected-content | 專案負責人也拿不到                                       | 無             | `test_task_dataset_update_leaks.py`                                                                          | 通過 |
| dataset-protected-content | 換檔的紀錄沒有內容                                       | 無             | `test_task_dataset_update_leaks.py`                                                                          | 通過 |
| dataset-protected-content | 答案也不得留在標記員看不到的地方                         | 05-03-S23      | `test_dataset_leak_scan.py`                                                                                  | 通過 |
| dataset-protected-content | 紀錄與副本不含受保護的內容與名稱                         | 05-03-S57      | `test_dataset_leak_scan.py`                                                                                  | 通過 |
| dataset-protected-content | 來源資訊只有專案負責人讀得到                             | 05-03-S58      | `test_task_dataset_lineage.py`                                                                               | 通過 |
| dataset-protected-content | 登出或換人後讀不到匯入前的內容                           | 無             | `task-new-classification-restore.spec.ts`                                                                    | 通過 |
| e2e-testing               | 舊草稿準備得出來                                         | 無             | `task-settings.spec.ts`、`test_task_support_defaults.py`                                                     | 通過 |
| frontend-api-client       | 換了帳號之後不以新帳號送出寫入                           | 無             | `session-watch.test.ts`、`account-change.spec.ts`；瀏覽器實測                                                | 通過 |
| frontend-api-client       | 同一個帳號重新登入時照常送出                             | 無             | `session-watch.test.ts`；瀏覽器實測                                                                          | 通過 |
| frontend-api-client       | 回應前換了帳號就不交出結果                               | 無             | `session-watch.test.ts`；瀏覽器實測                                                                          | 通過 |
| frontend-i18n             | 兩份語言檔的鍵集一致                                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-i18n             | 語言檔缺鍵時測試失敗                                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-i18n             | 開發頁的語言檔不進正式建置                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-i18n             | 開發頁載入後才有該頁的文字                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-i18n             | 夾具頁沒有掛載時夾具頁籤的標題仍畫得出來                 | 無             | `router.test.tsx`、`workspace-tabs.spec.ts`                                                                  | 通過 |
| frontend-i18n             | 工作頁籤的文字啟動時就在                                 | 無             | `index.test.ts`                                                                                              | 通過 |
| frontend-i18n             | 儀表板的語言檔啟動時就在                                 | 無             | `locales.test.ts`                                                                                            | 通過 |
| frontend-i18n             | 註冊頁與落地頁的文字在 auth 語言檔                       | 無             | `index.test.ts`                                                                                              | 通過 |
| frontend-i18n             | 申請頁與設定密碼頁的文字在 auth 語言檔                   | 無             | `index.test.ts`                                                                                              | 通過 |
| frontend-i18n             | 任務列表的語言檔啟動時就在                               | 無             | `index.test.ts`                                                                                              | 通過 |
| frontend-i18n             | 輸出類型的名稱不在前端語言檔                             | 無             | `task-list-labels.test.ts`                                                                                   | 通過 |
| frontend-i18n             | 新增任務的語言檔啟動時就在                               | 無             | `index.test.ts`                                                                                              | 通過 |
| frontend-i18n             | 大分類與輸入類型的名稱不在前端語言檔                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-i18n             | 任務詳情的語言檔啟動時就在                               | 無             | `index.test.ts`                                                                                              | 通過 |
| frontend-i18n             | 設定分頁的文字在任務詳情語言檔                           | 無             | `index.test.ts`                                                                                              | 通過 |
| frontend-i18n             | 設定分頁跟著介面語言切換                                 | 無             | `task-detail-page.settings.test.tsx`                                                                         | 通過 |
| frontend-i18n             | 一致性指標的名稱取自平台                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-i18n             | 標記清單的語言檔啟動時就在                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-i18n             | 標記階段與角色名稱只有一份                               | 無             | `shared-labels.test.ts`                                                                                      | 通過 |
| frontend-routing          | 健康檢查頁的瀏覽器標題                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-routing          | 元件展示頁的瀏覽器標題                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-routing          | 登入頁的瀏覽器標題                                       | 無             | `login-page.spec.ts`                                                                                         | 通過 |
| frontend-routing          | 儀表板的瀏覽器標題                                       | 無             | `dashboard-page.test.tsx`、`router.test.tsx`                                                                 | 通過 |
| frontend-routing          | 註冊頁的瀏覽器標題                                       | 無             | `router.test.tsx`                                                                                            | 通過 |
| frontend-routing          | 驗證連結落地頁的瀏覽器標題                               | 無             | `router.test.tsx`                                                                                            | 通過 |
| frontend-routing          | 申請頁的瀏覽器標題                                       | 無             | `forgot-password-view.test.tsx`、`router.test.tsx`                                                           | 通過 |
| frontend-routing          | 設定密碼頁的瀏覽器標題                                   | 無             | `reset-password-view.test.tsx`、`router.test.tsx`、`set-password-variant.test.ts`                            | 通過 |
| frontend-routing          | 個人設定頁的瀏覽器標題                                   | 無             | `profile-page.test.tsx`                                                                                      | 通過 |
| frontend-routing          | 使用者管理頁與角色設定頁的瀏覽器標題                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-routing          | 任務列表的瀏覽器標題                                     | 無             | `task-list-page.test.tsx`                                                                                    | 通過 |
| frontend-routing          | 新增任務的瀏覽器標題                                     | 無             | `task-new-page.test.tsx`                                                                                     | 通過 |
| frontend-routing          | 任務詳情的瀏覽器標題                                     | 無             | `router.test.tsx`、`task-detail-tabs.spec.ts`                                                                | 通過 |
| frontend-routing          | 標記清單的瀏覽器標題                                     | 無             | `annotation-list.spec.ts`                                                                                    | 通過 |
| frontend-routing          | 正式建置剪除開發頁                                       | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-routing          | 正式建置開啟根路徑依登入狀態導向                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-routing          | 正式建置在開發頁路徑也不顯示開發頁                       | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-routing          | 正式建置沒有頁籤夾具頁                                   | 無             | `router.test.tsx`                                                                                            | 通過 |
| frontend-routing          | 正式建置含儀表板的文字                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-routing          | 正式建置含註冊頁與驗證連結落地頁                         | 無             | `router.test.tsx`                                                                                            | 通過 |
| frontend-routing          | 正式建置含申請頁與設定密碼頁                             | 無             | `router.test.tsx`                                                                                            | 通過 |
| frontend-routing          | 正式建置含已上線的登入後頁面                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| frontend-routing          | 正式建置含新增任務                                       | 無             | `router.test.tsx`                                                                                            | 通過 |
| frontend-routing          | 正式建置含任務詳情                                       | 無             | `router.test.tsx`                                                                                            | 通過 |
| frontend-routing          | 正式建置含標記清單                                       | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-creation             | 超過資料集上限時擋下那一個檔案                           | 03-02-S263     | `analyze-dataset.test.ts`、`dataset-field.test.tsx`                                                          | 通過 |
| task-creation             | 剛好在上限                                               | 無             | `dataset-field.test.tsx`                                                                                     | 通過 |
| task-creation             | 檔名有不收的符號                                         | 無             | `dataset-field.test.tsx`                                                                                     | 通過 |
| task-creation             | 讀不了的紀錄在畫面上說出第幾筆                           | 03-02-S266     | `create-task-error.test.tsx`、`task-new-view.create.test.tsx`；瀏覽器實測                                    | 通過 |
| task-creation             | 其他讀不了的紀錄                                         | 無             | `dataset-error-text.test.ts`、`test_task_create_dataset_errors.py`；瀏覽器實測                               | 通過 |
| task-creation             | 不是物件的紀錄不影響第幾筆                               | 無             | `test_task_create_dataset_errors.py`                                                                         | 通過 |
| task-creation             | 沒有對應文字的代碼                                       | 無             | `dataset-error-text.test.ts`                                                                                 | 通過 |
| task-creation             | 總筆數不同時告訴建立者                                   | 03-02-S268     | `test_task_create_dataset.py`                                                                                | 通過 |
| task-creation             | 總筆數不同時的畫面                                       | 無             | `task-new-view.create.test.tsx`                                                                              | 通過 |
| task-creation             | 上傳中的說明                                             | 無             | `basic-info-save.test.tsx`、`use-create-task.test.ts`                                                        | 通過 |
| task-creation             | 暫存清不掉                                               | 無             | `draft-persistence-browser.test.ts`、`draft-persistence.test.ts`、`task-new-view.create.test.tsx`            | 通過 |
| task-creation             | 下次仍然清不掉                                           | 無             | `draft-persistence.test.ts`                                                                                  | 通過 |
| task-creation             | 沒有用途的欄位當清單標題                                 | 無             | `test_task_create_rules.py`                                                                                  | 通過 |
| task-creation             | 中文的建立選項                                           | 無             | `test_task_creation_options.py`                                                                              | 通過 |
| task-creation             | 英文的建立選項                                           | 無             | `test_task_creation_options.py`                                                                              | 通過 |
| task-creation             | 建立選項不帶任務列表的分組                               | 無             | `test_task_creation_options.py`                                                                              | 通過 |
| task-creation             | 每一種輸出類型帶著設定宣告                               | 無             | `test_task_creation_options.py`                                                                              | 通過 |
| task-creation             | 建立選項帶標記設定檔的進階宣告                           | 無             | `task-new-page.config-tools.test.tsx`                                                                        | 通過 |
| task-creation             | 設定宣告的字隨語言                                       | 無             | `test_task_creation_options.py`                                                                              | 通過 |
| task-creation             | 以標記員身分讀建立選項取不到答案                         | 無             | `test_task_creation_options_isolation.py`                                                                    | 通過 |
| task-creation             | 走完第一步與回上一步都不送出資料集                       | 無             | `task-new.spec.ts`                                                                                           | 通過 |
| task-creation             | 標記設定檔設定與試標都不送出                             | 無             | `task-new-step-two.spec.ts`                                                                                  | 通過 |
| task-creation             | 走到標記說明按建立任務之前都不送出                       | 無             | `task-new-create-acceptance.spec.ts`                                                                         | 通過 |
| task-creation             | 五個步驟依序顯示                                         | 03-02-S01      | `task-new-classification.spec.ts`、`task-new-page.test.tsx`、`task-new-steps.test.tsx`                       | 通過 |
| task-creation             | 建立選項回來之前只有骨架                                 | 無             | `task-new-steps.test.tsx`、`task-new-view.test.tsx`                                                          | 通過 |
| task-creation             | 取消會先確認                                             | 無             | `task-new-tabs.spec.ts`                                                                                      | 通過 |
| task-creation             | 選離開就不建立任務                                       | 無             | `task-new-tabs.spec.ts`                                                                                      | 通過 |
| task-creation             | 什麼都沒改就取消不確認                                   | 無             | `task-new-tabs.spec.ts`                                                                                      | 通過 |
| task-creation             | 選繼續編輯留在原處                                       | 無             | `task-new-page.tabs.test.tsx`、`task-new-view.test.tsx`                                                      | 通過 |
| task-creation             | 在標記說明取消並離開不建立任務                           | 無             | `task-new-page.tabs.test.tsx`                                                                                | 通過 |
| task-creation             | 關閉頁籤也會先確認                                       | 無             | `task-new-create.spec.ts`、`task-new-page.tabs.test.tsx`、`task-new-tabs.spec.ts`                            | 通過 |
| task-creation             | 什麼都沒填就關閉新增任務的頁籤                           | 無             | `task-new-page.tabs.test.tsx`、`task-new-tabs.spec.ts`                                                       | 通過 |
| task-creation             | 建立出來的任務是草稿                                     | 無             | `test_task_create.py`、`test_task_create_service.py`                                                         | 通過 |
| task-creation             | 建立成功後成為專案負責人                                 | 無             | `task-members.spec.ts`、`test_task_create.py`                                                                | 通過 |
| task-creation             | 抽樣設定在任務詳情看到同一份                             | 無             | `task-settings-sections.spec.ts`、`test_task_create.py`                                                      | 通過 |
| task-creation             | 標記說明存進任務                                         | 無             | `task-settings-sections.spec.ts`、`test_task_create.py`、`test_task_create_service.py`                       | 通過 |
| task-creation             | 標記說明整步可以空著                                     | 無             | `task-new-create-acceptance.spec.ts`                                                                         | 通過 |
| task-creation             | 只填標記員說明也可以                                     | 無             | `task-new-create-acceptance.spec.ts`、`test_task_create.py`                                                  | 通過 |
| task-creation             | 只填審核員說明也可以                                     | 無             | `task-new-create-acceptance.spec.ts`、`test_task_create.py`                                                  | 通過 |
| task-creation             | 只上傳檔案不填說明也可以                                 | 無             | `task-new-create-acceptance.spec.ts`、`test_task_create.py`                                                  | 通過 |
| task-creation             | 標記設定檔的設定存成第 1 版                              | 無             | `test_task_create.py`（只改了步驟名稱）                                                                      | 通過 |
| task-creation             | 紀錄的值只在來源檔裡                                     | 無             | `create-task-payload.test.ts`、`task-new-create.spec.ts`                                                     | 通過 |
| task-creation             | 以標記員身分建立任務只拿回自己的任務 ID                  | 無             | `test_task_create_isolation.py`                                                                              | 通過 |
| task-creation             | 帶資料集建立時回應只有總筆數                             | 無             | `test_task_create_dataset.py`、`test_task_create_dataset_errors.py`                                          | 通過 |
| task-creation             | 啟動設定提示成員在建立後邀請                             | 無             | `step-three-card.test.tsx`（只改了步驟名稱）                                                                 | 通過 |
| task-creation             | 啟動設定沒有進度條                                       | 無             | `step-three-card.test.tsx`（只改了步驟名稱）                                                                 | 通過 |
| task-creation             | 說明泡泡寫出範圍                                         | 無             | `step-three-card.test.tsx`、`task-new-create-acceptance.spec.ts`                                             | 通過 |
| task-creation             | 兩組附件清單彼此獨立                                     | 無             | `step-four-card.test.tsx`、`task-new-create-acceptance.spec.ts`                                              | 通過 |
| task-creation             | 附件支援多檔與逐檔移除                                   | 無             | `step-four-card.test.tsx`                                                                                    | 通過 |
| task-creation             | 附件清單的類型標記跟著語言                               | 無             | `step-four-card.test.tsx`                                                                                    | 通過 |
| task-creation             | 進標記說明時附件清單是空的                               | 無             | `step-four-card.test.tsx`                                                                                    | 通過 |
| task-creation             | 強制顯示預設關閉                                         | 無             | `step-four-card.test.tsx`、`task-new-create-acceptance.spec.ts`                                              | 通過 |
| task-creation             | 建立失敗後留在標記說明                                   | 無             | `task-new-create-acceptance.spec.ts`、`task-new-view.create.test.tsx`                                        | 通過 |
| task-creation             | 重送衝突時留在標記說明並說明                             | 無             | `task-new-view.create.test.tsx`                                                                              | 通過 |
| task-creation             | 平台端的抽樣筆數沒過時說明原因                           | 無             | `task-new-view.create.test.tsx`                                                                              | 通過 |
| task-creation             | 平台端的設定重驗沒過時說明是哪一個面板                   | 無             | `task-new-create-acceptance.spec.ts`、`task-new-view.create.test.tsx`                                        | 通過 |
| task-creation             | 權限被收回時留在標記說明                                 | 無             | `task-new-view.create.test.tsx`                                                                              | 通過 |
| task-creation             | 再按一次時先拿掉說明                                     | 無             | `task-new-view.create.test.tsx`                                                                              | 通過 |
| task-creation             | 重新整理後還原到原本那一步                               | 無             | `task-new-create.spec.ts`、`task-new-view.restore.test.tsx`                                                  | 通過 |
| task-creation             | 標記說明的內容也還原                                     | 無             | `task-new-create.spec.ts`、`task-new-view.restore.test.tsx`                                                  | 通過 |
| task-creation             | 資料集沒存下時其餘照常還原                               | 無             | `draft-persistence.test.ts`、`task-new-view.restore.test.tsx`                                                | 通過 |
| task-creation             | 附件沒存下時其餘照常還原                                 | 無             | `task-new-view.restore.test.tsx`                                                                             | 通過 |
| task-creation             | 保存讀不回時從空白開始                                   | 無             | `draft-restore-parse.test.ts`、`task-new-view.restore.test.tsx`                                              | 通過 |
| task-creation             | 深色模式下五步都看得清楚                                 | 無             | `task-new-create.spec.ts`                                                                                    | 通過 |
| task-creation             | 要求減少動畫時動畫降到最低                               | 無             | `task-new-create.spec.ts`                                                                                    | 通過 |
| task-creation             | 手機能完整操作                                           | 無             | `task-detail-tabs.spec.ts`、`task-list.spec.ts`                                                              | 通過 |
| task-creation             | 回第一步再回來設定還在                                   | 無             | `task-new-view.step-two.test.tsx`                                                                            | 通過 |
| task-creation             | 取消一種輸出類型只移除那一種                             | 無             | `task-new-view.step-two.test.tsx`                                                                            | 通過 |
| task-creation             | 改第一步的選擇只移除被取消的設定                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-creation             | 切回頁籤還原標記設定檔的設定                             | 無             | `task-new-page.step-two.test.tsx`、`task-new-step-two.spec.ts`                                               | 通過 |
| task-creation             | 預覽上的試標不進瀏覽器儲存                               | 無             | `task-new-step-two.spec.ts`                                                                                  | 通過 |
| task-creation             | 確認離開後標記設定檔的設定與預覽資料一起清掉             | 無             | `task-new-view.step-two.test.tsx`                                                                            | 通過 |
| task-creation             | 第一步看不到上一步                                       | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-creation             | 填完第一步才能進第二步                                   | 03-02-S05      | `task-new-classification.spec.ts`、`task-new-steps.test.tsx`                                                 | 通過 |
| task-creation             | 第一步之後是欄位分類                                     | 03-02-S230     | `task-new-classification.spec.ts`、`task-new-view.test.tsx`                                                  | 通過 |
| task-creation             | 回上一步內容還在                                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-creation             | 不能點的下一步用鍵盤也按不到                             | 無             | `step-three-card.test.tsx`、`task-new-steps.test.tsx`                                                        | 通過 |
| task-creation             | 標記設定檔過關進啟動設定                                 | 無             | `task-new-steps.test.tsx`、`task-new-view.step-two.test.tsx`                                                 | 通過 |
| task-creation             | 從啟動設定回標記設定檔設定還在                           | 無             | `task-new-steps.test.tsx`、`task-new-view.step-two.test.tsx`                                                 | 通過 |
| task-creation             | 啟動設定過關進標記說明                                   | 無             | `task-new-steps.test.tsx`                                                                                    | 通過 |
| task-creation             | 最後一步的下一步變成建立任務                             | 無             | `task-new-steps.test.tsx`                                                                                    | 通過 |
| task-creation             | 從標記說明回啟動設定內容還在                             | 無             | `task-new-steps.test.tsx`                                                                                    | 通過 |
| task-creation             | 繞過畫面也擋得住                                         | 03-02-S253     | `test_task_create_dataset_form.py`                                                                           | 通過 |
| task-creation             | 只帶一半                                                 | 無             | `test_task_create_dataset_form.py`                                                                           | 通過 |
| task-creation             | 更新前建好的任務重送仍認得                               | 無             | `test_task_create_dataset_replay.py`                                                                         | 通過 |
| task-creation             | 更新前就開著的畫面                                       | 無             | `task-new-classification-restore.spec.ts`                                                                    | 通過 |
| task-creation             | 清單標題只列得出輸入與背景                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-creation             | 清單標題預覽顯示前三筆                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-creation             | 清單標題的欄位失效後回到自動                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-creation             | id 改成輸出時清單標題回到自動                            | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-creation             | 失效提示會一直留著                                       | 無             | `list-title.test.ts`                                                                                         | 通過 |
| task-creation             | id 改成不使用時清單標題不變                              | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-creation             | 選定欄位的標題截斷與空白                                 | 無             | `list-title-dialogue.test.tsx`、`list-title.test.ts`                                                         | 通過 |
| task-creation             | 平台端擋下不在範圍內的抽樣筆數                           | 無             | `test_task_create_rules.py`、`test_task_create_validation.py`                                                | 通過 |
| task-creation             | 平台端擋下不合規則的第一步選擇                           | 無             | `test_task_create_rules.py`、`test_task_create_validation.py`                                                | 通過 |
| task-creation             | 錯誤不回送來的值                                         | 無             | `test_task_create_rules.py`、`test_task_create_validation.py`                                                | 通過 |
| task-creation             | 平台端擋下不合規則的附件                                 | 無             | `test_guideline_attachments.py`、`test_task_create_rules.py`、`test_task_create_validation.py`               | 通過 |
| task-creation             | 接受的附件格式                                           | 無             | `attachment-rules.test.ts`、`test_guideline_attachments.py`、`test_task_create_validation.py`                | 通過 |
| task-creation             | 對話串任務建立得起來                                     | 無             | `task-new-dialogue.spec.ts`、`test_task_create.py`                                                           | 通過 |
| task-creation             | 對話串指到沒有的欄位                                     | 無             | `test_task_create.py`                                                                                        | 通過 |
| task-creation             | 退役的輸出類型不出現                                     | 無             | `test_task_creation_options.py`                                                                              | 通過 |
| task-creation             | 設定引用不在名單的輸出類型時服務起不來                   | 無             | `test_creation_options.py`                                                                                   | 通過 |
| task-creation             | 名單隨設定改變而不改程式                                 | 無             | `test_task_creation_options_isolation.py`、`test_task_output_type_catalog.py`                                | 通過 |
| task-creation             | 設定宣告不合規則時服務起不來                             | 無             | `test_output_settings.py`                                                                                    | 通過 |
| task-creation             | 無法判定只宣告一處                                       | 無             | `test_output_settings.py`                                                                                    | 通過 |
| task-creation             | 進階宣告不合規則時服務起不來                             | 無             | `test_creation_options.py`、`test_output_settings.py`、`test_output_settings_prefill.py`                     | 通過 |
| task-creation             | 範本以輸出類型為鍵                                       | 無             | `test_task_creation_options_isolation.py`                                                                    | 通過 |
| task-creation             | 試標比例不合規則時服務起不來                             | 無             | `test_creation_options.py`                                                                                   | 通過 |
| task-creation             | 試標比例隨設定改變而不改程式                             | 無             | `step-three-card.test.tsx`、`test_task_creation_options_isolation.py`                                        | 通過 |
| task-creation             | 必填設定沒過時不能前進                                   | 無             | `step-two-conditions.test.ts`、`task-new-page.step-two.test.tsx`                                             | 通過 |
| task-creation             | 有未儲存改動時擋下前進                                   | 無             | `task-new-step-two-handover.spec.ts`                                                                         | 通過 |
| task-creation             | 設定內容有錯時擋下前進                                   | 無             | `task-new-page.step-two.test.tsx`                                                                            | 通過 |
| task-creation             | 用預設值就能前進                                         | 無             | `step-two-conditions.test.ts`、`task-new-page.step-two.test.tsx`                                             | 通過 |
| task-creation             | 缺少或寫錯重送識別                                       | 無             | `test_task_create_validation.py`                                                                             | 通過 |
| task-creation             | payload 不合契約                                         | 無             | `test_task_create_validation.py`                                                                             | 通過 |
| task-creation             | 附件檔名不合法                                           | 無             | `test_task_create_validation.py`                                                                             | 通過 |
| task-creation             | 請求超過總量上限                                         | 無             | `test_task_create_request_size.py`                                                                           | 通過 |
| task-creation             | 來源檔的檔名或段數不合法                                 | 無             | `test_task_create_dataset_form.py`                                                                           | 通過 |
| task-creation             | 建立前再驗一次整份設定                                   | 無             | `test_task_create_rules.py`、`test_task_create_validation.py`                                                | 通過 |
| task-creation             | 實體來源記錄與選擇不一致時建立被擋下                     | 無             | `test_task_create_rules.py`、`test_task_create_validation.py`                                                | 通過 |
| task-creation             | 設定與第一步的選擇不符時建立被擋下                       | 無             | `test_task_create_rules.py`、`test_task_create_validation.py`                                                | 通過 |
| task-creation             | 抽樣筆數自動預填                                         | 無             | `step-three-card.test.tsx`                                                                                   | 通過 |
| task-creation             | 多個大分類取最高比例                                     | 無             | `step-three-card.test.tsx`、`task-new-create-acceptance.spec.ts`                                             | 通過 |
| task-creation             | 資料集剛好 2 筆時預填 0 並擋下                           | 無             | `step-three-card.test.tsx`                                                                                   | 通過 |
| task-creation             | 沒手改過時依新的資料重算                                 | 無             | `startup-rules.test.ts`、`step-three-card.test.tsx`、`task-new-create-acceptance.spec.ts`                    | 通過 |
| task-creation             | 手改過的筆數不被覆蓋                                     | 無             | `step-three-card.test.tsx`、`task-new-draft-store.test.ts`、`task-new-startup-store.test.ts`                 | 通過 |
| task-creation             | 抽樣筆數為零時擋下                                       | 無             | `step-three-card.test.tsx`                                                                                   | 通過 |
| task-creation             | 抽樣筆數不小於總筆數時擋下                               | 無             | `step-three-card.test.tsx`                                                                                   | 通過 |
| task-creation             | 筆數空白或不是整數時擋下                                 | 無             | `step-three-card.test.tsx`                                                                                   | 通過 |
| task-creation             | 不能點的下一步用鍵盤也按不到                             | 無             | `step-three-card.test.tsx`、`task-new-steps.test.tsx`                                                        | 通過 |
| task-creation             | 資料隔離預設開啟                                         | 無             | `step-three-card.test.tsx`、`task-settings-sections.spec.ts`                                                 | 通過 |
| task-creation             | 關掉資料隔離不跳確認                                     | 無             | `step-three-card.test.tsx`                                                                                   | 通過 |
| task-creation             | 英文介面的資料隔離說明                                   | 無             | `step-three-card.test.tsx`                                                                                   | 通過 |
| task-creation             | 說明超過上限時擋下建立                                   | 無             | `step-four-card.test.tsx`                                                                                    | 通過 |
| task-creation             | 建立中不能重複點                                         | 無             | `task-new-create-acceptance.spec.ts`、`task-new-view.create.test.tsx`                                        | 通過 |
| task-creation             | 送出中切走再切回仍在等待                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-creation             | 設定沒過時不送出                                         | 無             | `task-new-view.create.test.tsx`                                                                              | 通過 |
| task-creation             | 建立成功後前往任務詳情                                   | 無             | `task-detail-tabs.spec.ts`、`task-new-create.spec.ts`、`task-new-page.test.tsx`                              | 通過 |
| task-creation             | 建立成功後暫存清掉                                       | 無             | `task-new-create.spec.ts`、`task-new-page.test.tsx`                                                          | 通過 |
| task-creation             | 送出中切走時成功之後回來才前往                           | 無             | `task-new-create-acceptance.spec.ts`、`task-new-page.test.tsx`                                               | 通過 |
| task-creation             | 失敗後再按用同一個識別                                   | 無             | `create-attempt-store.test.ts`、`use-create-task.test.ts`                                                    | 通過 |
| task-creation             | 衝突之後再按換新的識別                                   | 無             | `create-attempt-store.test.ts`、`use-create-task.test.ts`                                                    | 通過 |
| task-creation             | 重新整理後再按仍是同一次                                 | 無             | `task-new-view.restore.test.tsx`                                                                             | 通過 |
| task-creation             | 改過東西時按 F5 由瀏覽器先問                             | 無             | `task-new-create.spec.ts`、`use-task-new-before-unload.test.ts`                                              | 通過 |
| task-creation             | 沒改過時按 F5 不問                                       | 無             | `task-new-create.spec.ts`、`use-task-new-before-unload.test.ts`                                              | 通過 |
| task-creation             | 關閉瀏覽器分頁時由瀏覽器先問                             | 無             | `task-new-create.spec.ts`                                                                                    | 通過 |
| task-creation             | 頁籤保存的資料不含資料集內容                             | 無             | `task-new-page.tabs.test.tsx`、`task-new-tabs.spec.ts`                                                       | 通過 |
| task-creation             | 另開的瀏覽器分頁讀不到保存                               | 無             | `draft-persistence.test.ts`、`task-new-classification-restore.spec.ts`                                       | 通過 |
| task-creation             | 從別的地方進來就從空白開始                               | 無             | `task-new-create.spec.ts`、`task-new-page.tabs.test.tsx`                                                     | 通過 |
| task-creation             | 帶入讀取中確認離開會停止讀取                             | 無             | `task-new-view.step-two.test.tsx`                                                                            | 通過 |
| task-creation             | 登出後下一位看不到上一位的內容                           | 無             | `task-new-create.spec.ts`、`task-new-page.tabs.test.tsx`、`task-new-tabs.spec.ts`                            | 通過 |
| task-creation             | 換了帳號後重新整理從空白開始                             | 無             | `draft-persistence.test.ts`、`task-new-view.restore.test.tsx`                                                | 通過 |
| task-creation             | 換了帳號之後才按建立任務                                 | 無             | `account-change.test.tsx` `[03-02-S279]` (1)(4)、`account-change.spec.ts`；瀏覽器實測                        | 通過 |
| task-creation             | 送出之後才換了帳號                                       | 無             | `account-change.test.tsx` `[03-02-S279]` (5)；瀏覽器實測                                                     | 通過 |
| task-creation             | 同一個帳號重新登入時內容還在                             | 07-02-S88      | `account-change.test.tsx`                                                                                    | 通過 |
| task-creation             | 剛建立的任務沒有目標門檻                                 | 無             | `test_task_settings_thresholds_read.py`                                                                      | 通過 |
| task-creation             | 建立請求帶目標門檻被拒                                   | 無             | `test_task_create_validation.py`                                                                             | 通過 |
| task-creation             | 資料集檔案列的兩顆按鈕                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-creation             | 附件的移除鈕                                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-dataset-replacement  | 每一種角色換檔                                           | 無             | `test_task_dataset_authz.py`；HTTP 實測                                                                      | 通過 |
| task-dataset-replacement  | 離開草稿後不能換檔                                       | 無             | `test_task_dataset_authz.py`                                                                                 | 通過 |
| task-dataset-replacement  | 三格少一格就不能換檔                                     | 無             | `test_task_dataset_authz.py`                                                                                 | 通過 |
| task-dataset-replacement  | 換檔案就是後繼版本                                       | 05-03-S67      | `test_task_dataset_update.py`                                                                                | 通過 |
| task-dataset-replacement  | 追加檔案                                                 | 無             | `classification-card.test.tsx`、`classification-state.test.ts`、`test_task_dataset_update.py`                | 通過 |
| task-dataset-replacement  | 只移除其中一個檔案                                       | 無             | `test_task_dataset_update.py`                                                                                | 通過 |
| task-dataset-replacement  | 退回草稿的任務換檔                                       | 無             | `test_task_dataset_update.py`                                                                                | 通過 |
| task-dataset-replacement  | 沒有資料集的草稿可以補上                                 | 03-03-S368     | `basic-info-section.test.tsx`、`task-dataset-replacement.spec.ts`、`test_task_dataset_update.py`             | 通過 |
| task-dataset-replacement  | 存過的用途保留新檔案有的                                 | 無             | `basic-info-section.test.tsx`、`dataset-draft.test.ts`、`test_task_dataset_update.py`                        | 通過 |
| task-dataset-replacement  | 資料集至少要留一個                                       | 03-03-S95      | `basic-info-section.test.tsx`、`test_task_dataset_impact.py`、`test_task_dataset_update_refused.py`          | 通過 |
| task-dataset-replacement  | 繞過畫面送出沒有檔案的儲存                               | 無             | `test_task_basic_info_columns.py`、`test_task_dataset_update_refused.py`                                     | 通過 |
| task-dataset-replacement  | 其他四個區塊照常能存                                     | 無             | `test_task_basic_info_columns.py`                                                                            | 通過 |
| task-dataset-replacement  | 檔案清單沒有改變                                         | 無             | `test_task_dataset_impact.py`、`test_task_dataset_update_refused.py`                                         | 通過 |
| task-dataset-replacement  | 換上的檔案要分類與審查才能儲存                           | 03-03-S367     | `basic-info-section.test.tsx`                                                                                | 通過 |
| task-dataset-replacement  | 繞過畫面也要分類與審查                                   | 無             | `test_task_dataset_update_refused.py`                                                                        | 通過 |
| task-dataset-replacement  | 已匯入的檔案不用重做                                     | 無             | `basic-info-section.test.tsx`、`dataset-classification.test.tsx`                                             | 通過 |
| task-dataset-replacement  | 不存在與受保護的欄位得到同一個答案                       | 無             | `test_bound_files.py`、`test_task_basic_info_columns.py`、`test_task_dataset_update_leaks.py`；HTTP 實測     | 通過 |
| task-dataset-replacement  | 追加的檔案欄位不同                                       | 無             | `test_bound_files.py`、`test_task_dataset_update_refused.py`                                                 | 通過 |
| task-dataset-replacement  | 移除唯一有發言者的檔案                                   | 無             | `test_bound_files.py`、`test_task_dataset_update_refused.py`                                                 | 通過 |
| task-dataset-replacement  | 追加沒有發言者的檔案                                     | 無             | `test_bound_files.py`、`test_task_dataset_update.py`                                                         | 通過 |
| task-dataset-replacement  | 同時移除與追加                                           | 無             | `test_bound_files.py`、`test_task_dataset_update_refused.py`                                                 | 通過 |
| task-dataset-replacement  | 有已匯入的檔案時不能換資料列來源                         | 03-03-S380     | `basic-info-editor.test.tsx`、`dataset-draft.test.ts`、`test_task_dataset_impact.py`                         | 通過 |
| task-dataset-replacement  | 移除已匯入的檔案後可以換資料列來源                       | 03-03-S381     | `basic-info-editor.test.tsx`、`test_task_dataset_update_refused.py`                                          | 通過 |
| task-dataset-replacement  | 繞過畫面換來源                                           | 無             | `test_task_dataset_impact.py`、`test_task_dataset_update_refused.py`                                         | 通過 |
| task-dataset-replacement  | 合起來剛好與超過上限                                     | 無             | `test_bound_files.py`、`test_task_dataset_impact.py`                                                         | 通過 |
| task-dataset-replacement  | 檔案數與合計大小                                         | 無             | `test_bound_files.py`、`test_task_dataset_impact.py`、`test_task_dataset_update_refused.py`                  | 通過 |
| task-dataset-replacement  | 不能建立任務的負責人照樣換檔                             | 無             | `test_task_dataset_update.py`                                                                                | 通過 |
| task-dataset-replacement  | 改任務類型後儲存要先確認影響                             | 03-03-S92      | `basic-info-save.test.tsx`、`basic-info-section.test.tsx`、`save-impact-dialog.test.tsx`                     | 通過 |
| task-dataset-replacement  | 只改資料集不動目標門檻                                   | 03-03-S365     | `test_task_dataset_impact.py`、`test_task_dataset_update.py`                                                 | 通過 |
| task-dataset-replacement  | 沒有值會變也要問                                         | 無             | `test_task_dataset_impact.py`                                                                                | 通過 |
| task-dataset-replacement  | 沒有確認的換檔被拒絕                                     | 無             | `test_task_dataset_update_refused.py`                                                                        | 通過 |
| task-dataset-replacement  | 上傳之前就知道別人改過                                   | 無             | `basic-info-save.test.tsx`、`test_task_dataset_impact.py`                                                    | 通過 |
| task-dataset-replacement  | 換資料集後項目對名稱重新初始化                           | 03-03-S154     | `test_task_dataset_update.py`                                                                                | 通過 |
| task-dataset-replacement  | 只追加檔案時名稱不變                                     | 無             | `test_task_dataset_update.py`                                                                                | 通過 |
| task-dataset-replacement  | 標記設定保留調過的內容                                   | 無             | `test_task_dataset_update.py`                                                                                | 通過 |
| task-dataset-replacement  | 移除已匯入的檔案會重設用途                               | 無             | `basic-info-editor.test.tsx`                                                                                 | 通過 |
| task-dataset-replacement  | 換檔案時筆數不同仍然照存                                 | 03-03-S383     | `basic-info-save.test.tsx`、`test_task_dataset_update.py`                                                    | 通過 |
| task-dataset-replacement  | 換檔案時筆數不同仍然照存的畫面                           | 無             | `basic-info-save.test.tsx` `[03-03-S383]`                                                                    | 通過 |
| task-dataset-replacement  | 平台數出來少於兩筆時不能換檔案                           | 03-03-S384     | `basic-info-save.test.tsx`、`test_task_dataset_update_refused.py`                                            | 通過 |
| task-dataset-replacement  | 平台數出來少於兩筆時的畫面                               | 無             | `basic-info-save.test.tsx` `[03-03-S384]`                                                                    | 通過 |
| task-dataset-replacement  | 換檔案失敗時不留新版本                                   | 05-03-S69      | `test_task_dataset_update_rollback.py`                                                                       | 通過 |
| task-dataset-replacement  | 換檔案失敗之後可以再換一次                               | 05-03-S70      | `test_task_dataset_update_rollback.py`                                                                       | 通過 |
| task-dataset-replacement  | 補上第一個資料集失敗之後可以再補一次                     | 05-03-S71      | `test_task_dataset_update_rollback.py`                                                                       | 通過 |
| task-dataset-replacement  | 換檔案匯入失敗時不影響任務                               | 03-03-S382     | `basic-info-save.test.tsx`                                                                                   | 通過 |
| task-dataset-replacement  | 提交的結果不明時不誤刪                                   | 無             | `test_task_dataset_update_rollback.py`                                                                       | 通過 |
| task-dataset-replacement  | 兩個人同時換檔                                           | 無             | `task-dataset-replacement.spec.ts`、`test_task_dataset_update_races.py`                                      | 通過 |
| task-dataset-replacement  | 收檔案之前就知道過時                                     | 無             | `test_task_dataset_authz.py`                                                                                 | 通過 |
| task-dataset-replacement  | 換檔與發布同時                                           | 無             | `test_task_dataset_update_races.py`                                                                          | 通過 |
| task-dataset-replacement  | 上傳到一半權限改變                                       | 無             | `test_task_dataset_update_races.py`                                                                          | 通過 |
| task-dataset-replacement  | 其實已經換好                                             | 無             | `basic-info-save.test.tsx`                                                                                   | 通過 |
| task-dataset-replacement  | 還沒換好                                                 | 無             | `basic-info-save.test.tsx`                                                                                   | 通過 |
| task-dataset-replacement  | 前一次沒有回答時不說沒有生效                             | 無             | `basic-info-save.test.tsx`                                                                                   | 通過 |
| task-dataset-replacement  | 別人先存了                                               | 無             | `basic-info-save.test.tsx`                                                                                   | 通過 |
| task-dataset-replacement  | 任務已經離開草稿                                         | 無             | `basic-info-save.test.tsx`                                                                                   | 通過 |
| task-dataset-replacement  | 失去權限                                                 | 無             | `app-shell-layout.tabs.test.tsx`、`basic-info-save.test.tsx`、`basic-info-section.test.tsx`                  | 通過 |
| task-dataset-replacement  | 還是連不上                                               | 無             | `basic-info-save.test.tsx`                                                                                   | 通過 |
| task-dataset-replacement  | 上傳中的說明                                             | 無             | `basic-info-save.test.tsx`、`use-create-task.test.ts`                                                        | 通過 |
| task-dataset-replacement  | 超過五分鐘仍然等                                         | 無             | `basic-info-save.test.tsx`                                                                                   | 通過 |
| task-dataset-replacement  | 切到別的頁籤再回來                                       | 無             | `task-detail-page.settings.test.tsx`                                                                         | 通過 |
| task-dataset-replacement  | 不能匯入的負責人                                         | 無             | `basic-info-section.test.tsx`                                                                                | 通過 |
| task-dataset-replacement  | 也不能檢視的負責人                                       | 無             | `basic-info-section.test.tsx`                                                                                | 通過 |
| task-dataset-replacement  | 舊草稿又沒有匯入權限                                     | 無             | `basic-info-section.test.tsx`                                                                                | 通過 |
| task-dataset-replacement  | 還沒匯入的檔案可以預覽                                   | 03-03-S369     | `basic-info-editor.test.tsx`                                                                                 | 通過 |
| task-dataset-replacement  | 接近上限時追加檔案                                       | 無             | `measure-dataset-import.mjs`，後端開發者量測，見 DoD                                                         | 通過 |
| task-dataset-replacement  | 接近上限時進入編輯                                       | 無             | `measure-dataset-import.mjs`，後端開發者量測，見 DoD                                                         | 通過 |
| task-dataset-replacement  | 兩個匯入進行中時進入編輯                                 | 無             | `measure-dataset-import.mjs`，後端開發者量測，見 DoD                                                         | 通過 |
| task-dataset-replacement  | 虛構的類型走得完換檔                                     | 無             | `test_task_dataset_update_kinds.py`；瀏覽器實測                                                              | 通過 |
| task-detail               | 專案負責人看得到六個分頁                                 | 無             | `task-detail.spec.ts`、`test_task_detail.py`、`test_task_detail_service.py`                                  | 通過 |
| task-detail               | 審核員看不到成員管理                                     | 無             | `task-detail.spec.ts`、`test_task_detail.py`、`test_task_detail_service.py`                                  | 通過 |
| task-detail               | 同一人有多個角色取聯集                                   | 無             | `task-detail.spec.ts`、`test_task_detail.py`、`test_task_detail_service.py`                                  | 通過 |
| task-detail               | 任務頁面取聯集                                           | 無             | `task-detail-access.spec.ts`、`test_task_detail_authz.py`                                                    | 通過 |
| task-detail               | 推進的布林看是不是專案負責人                             | 無             | `test_task_detail_service.py`                                                                                | 通過 |
| task-detail               | 專案負責人那幾格被關掉時布林回否                         | 無             | `test_task_detail_service.py`                                                                                | 通過 |
| task-detail               | 讀取任務詳情的回應碰不到答案                             | 無             | `test_task_detail_isolation.py`                                                                              | 通過 |
| task-detail               | 沒有資料集時總筆數是空值                                 | 無             | `test_task_detail.py`                                                                                        | 通過 |
| task-detail               | 資料集的兩個布林                                         | 無             | `test_task_detail.py`                                                                                        | 通過 |
| task-detail               | 在任務詳情頁時任務管理是目前位置                         | 無             | `task-detail-page.tabs.test.tsx`、`task-detail-tabs.spec.ts`                                                 | 通過 |
| task-detail               | 點任務列進入任務詳情                                     | 無             | `task-detail-tabs.spec.ts`、`task-row.test.tsx`                                                              | 通過 |
| task-detail               | 點編輯進入任務詳情                                       | 無             | `task-detail-tabs.spec.ts`、`task-row.test.tsx`                                                              | 通過 |
| task-detail               | 建立成功後前往任務詳情                                   | 無             | `task-detail-tabs.spec.ts`、`task-new-create.spec.ts`、`task-new-page.test.tsx`                              | 通過 |
| task-detail               | 階段小標跟著網址的階段                                   | 無             | `task-detail-page.tabs.test.tsx`、`task-detail-tabs.spec.ts`                                                 | 通過 |
| task-detail               | 切回頁籤時依網址還原分頁                                 | 無             | `task-detail-tabs.spec.ts`                                                                                   | 通過 |
| task-detail               | 名稱讀不到時退回任務編號                                 | 無             | `task-detail-page.test.tsx`、`task-detail-tabs.spec.ts`                                                      | 通過 |
| task-detail               | 任務詳情的瀏覽器標題                                     | 無             | `router.test.tsx`、`task-detail-tabs.spec.ts`                                                                | 通過 |
| task-detail               | 登出後下一位從空白開始                                   | 無             | `app-root.tabs.test.tsx`、`task-detail-tabs.spec.ts`、`workspace-tabs.spec.ts`                               | 通過 |
| task-detail               | 登入狀態失效後頁籤清空                                   | 無             | `task-detail-tabs.spec.ts`、`workspace-tabs.spec.ts`                                                         | 通過 |
| task-label-config         | 寬螢幕上設定在左預覽在右                                 | 無             | `task-new-page.step-two.test.tsx`                                                                            | 通過 |
| task-label-config         | 窄螢幕上設定在上預覽在下                                 | 無             | `task-new-page.step-two.test.tsx`                                                                            | 通過 |
| task-label-config         | 這次沒有設定檔工具卡                                     | 無             | `step-two-card.test.tsx`                                                                                     | 通過 |
| task-label-config         | 每一種輸出類型各一個面板                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 選三種以上只展開第一個                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 面板依第一步的勾選順序編號                               | 無             | `label-settings-panel.test.tsx`                                                                              | 通過 |
| task-label-config         | 面板標題可以用鍵盤開合                                   | 無             | `label-settings-panel.test.tsx`                                                                              | 通過 |
| task-label-config         | 關係識別標示依賴實體辨識                                 | 無             | `label-settings-panel.test.tsx`                                                                              | 通過 |
| task-label-config         | 新增一種輸出類型不必改流程                               | 無             | `task-new-page.step-two.test.tsx`、`test_task_creation_options_isolation.py`                                 | 通過 |
| task-label-config         | 六種現行任務情境都設定得出來                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 自由文字沒有顯示參考答案的設定                           | 無             | `config-tools-card.test.tsx`、`output-config.test.ts`、`task-new-step-two-handover.spec.ts`                  | 通過 |
| task-label-config         | 在設定內容區移除舊參考答案鍵                             | 無             | `config-tools-card.test.tsx`、`task-new-step-two-handover.spec.ts`                                           | 通過 |
| task-label-config         | 宣告裡的參考答案鍵只是要移除的舊鍵                       | 無             | `test_output_settings.py`                                                                                    | 通過 |
| task-label-config         | 維度的最小值不小於最大值時擋下                           | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 維度的間距不大於零時擋下                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 多維度沒有維度時擋下                                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 標籤清單有空白項目時擋下                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 說明超過字數時擋下並保留輸入                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 說明是空白時擋下                                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 標籤名稱重複不擋                                         | 無             | `validate-label-config.test.ts`                                                                              | 通過 |
| task-label-config         | 兩個面板都有問題時只列第一個                             | 無             | `step-two-card.test.tsx`                                                                                     | 通過 |
| task-label-config         | 收合的面板有問題時訊息照樣出現                           | 無             | `step-two-card.test.tsx`                                                                                     | 通過 |
| task-label-config         | 用預設值進來沒有紅字                                     | 無             | `step-two-card.test.tsx`                                                                                     | 通過 |
| task-label-config         | 問題清單的形狀與排序                                     | 無             | `test_output_settings_cases.py`                                                                              | 通過 |
| task-label-config         | 預設設定都沒有問題                                       | 無             | `test_output_settings.py`                                                                                    | 通過 |
| task-label-config         | 沒有資料集時顯示範例文字                                 | 無             | `preview-text.test.ts`                                                                                       | 通過 |
| task-label-config         | 有資料集時顯示實際內容                                   | 無             | `preview-text.test.ts`                                                                                       | 通過 |
| task-label-config         | 輸入內容卡不回退顯示其他欄位                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 長文字截斷                                               | 無             | `label-preview-panel.test.tsx`、`preview-text.test.ts`                                                       | 通過 |
| task-label-config         | 放不下的欄位明說無法預覽                                 | 無             | `free-text-preview.test.tsx`、`label-preview-panel.test.tsx`、`preview-text.test.ts`                         | 通過 |
| task-label-config         | 在一種預覽上操作不影響其他                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 改設定預覽立刻更新                                       | 無             | `choice-previews.test.tsx`                                                                                   | 通過 |
| task-label-config         | 實體辨識先選類型再圈文字                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 實體辨識先圈文字再選類型                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 新圈的範圍取代舊的未分類範圍                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 完成新增後類型保持作用中                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 完全相同的實體再圈一次不新增                             | 無             | `entity-recognition-preview.test.tsx`、`entity-relation-preview.test.tsx`                                    | 通過 |
| task-label-config         | 先圈再選類型時重複的實體不新增                           | 無             | `entity-recognition-preview.test.tsx`                                                                        | 通過 |
| task-label-config         | 不同類型或部分重疊的實體照舊新增                         | 無             | `entity-recognition-preview.test.tsx`                                                                        | 通過 |
| task-label-config         | 帶入的重複實體只留第一筆                                 | 無             | `prefill-previews.test.tsx`                                                                                  | 通過 |
| task-label-config         | 語意類型是空的就沒有類型選單                             | 無             | `task-new-step-two-handover.spec.ts`                                                                         | 通過 |
| task-label-config         | 新增語意類型後出現類型選單                               | 無             | `task-new-step-two-handover.spec.ts`                                                                         | 通過 |
| task-label-config         | 退回取消上一步                                           | 無             | `relation-preview.test.tsx`                                                                                  | 通過 |
| task-label-config         | 沒有實體來源時是空的建構器                               | 無             | `relation-preview.test.tsx`                                                                                  | 通過 |
| task-label-config         | 單一項目的三元組列與三格顯示位置                         | 無             | `relation-preview.test.tsx`                                                                                  | 通過 |
| task-label-config         | 還沒選取時三格沒有位置                                   | 無             | `relation-preview.test.tsx`                                                                                  | 通過 |
| task-label-config         | 自由文字依順序呈現三塊                                   | 無             | `free-text-preview.test.tsx`、`prefill-previews.test.tsx`                                                    | 通過 |
| task-label-config         | 兩段說明取代原始欄位名稱                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 說明清空時預覽顯示空值                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 沒有指定輸出欄位時作答框不預填                           | 無             | `free-text-preview.test.tsx`、`prefill-previews.test.tsx`                                                    | 通過 |
| task-label-config         | 沒有輸出欄位時作答框是空的                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 序列標註加自由文字仍有輸入內容卡                         | 無             | `free-text-preview.test.tsx`                                                                                 | 通過 |
| task-label-config         | 兩種同時選就合併成整合預覽                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 整合預覽有自己的標題                                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 選關係識別不會自動加實體辨識                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 項目對的整合預覽共用一組兩塊文字                         | 無             | `entity-relation-preview.test.tsx`                                                                           | 通過 |
| task-label-config         | 整合模式記下實體的來源                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 單獨使用時不記實體來源                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 取消實體辨識後三元組留著                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 單獨使用關係識別時實體唯讀                               | 無             | `relation-preview.test.tsx`                                                                                  | 通過 |
| task-label-config         | 單獨使用關係識別選到非實體                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 單獨使用關係識別沒有內層標題                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 只選關係識別而資料集沒有既有實體                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 英文介面的既有實體提示                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 第一筆沒有三元組而後面的紀錄有時仍提示                   | 無             | `relation-preview.test.tsx`                                                                                  | 通過 |
| task-label-config         | 超過上限時三個入口一起擋                                 | 無             | `test_output_settings_cases.py`                                                                              | 通過 |
| task-label-config         | 沒有根節點或分支被設顏色時擋下                           | 無             | `test_output_settings_cases.py`                                                                              | 通過 |
| task-label-config         | 子節點不是清單時擋下                                     | 無             | `config-tools-card.test.tsx`                                                                                 | 通過 |
| task-label-config         | 識別碼重複時擋下                                         | 無             | `taxonomy-tree-field.test.tsx`                                                                               | 通過 |
| task-label-config         | 名稱超過 100 字時保留輸入並擋下                          | 無             | `taxonomy-tree-field.test.tsx`                                                                               | 通過 |
| task-label-config         | 第 9 層不能新增                                          | 無             | `config-tools-card.test.tsx`、`taxonomy-tree-field.test.tsx`                                                 | 通過 |
| task-label-config         | 預設開啟無法判定                                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 勾了無法判定就清空停用                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 取消無法判定會重新初始化                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 關掉允許無法判定就清除狀態                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 自由文字勾無法判定只停用作答區                           | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 重新上傳資料集重設無法判定                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 勾選狀態不寫進設定                                       | 無             | `bypass-area.test.tsx`                                                                                       | 通過 |
| task-label-config         | 單一標籤從資料帶入選項與選取                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 多標籤依資料形狀帶入                                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 多標籤從一層清單帶入                                     | 無             | `plan-prefill.test.ts`、`prefill-previews.test.tsx`                                                          | 通過 |
| task-label-config         | 多維度從物件的鍵帶入維度                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 語意類型從預標記帶入                                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 認不出語意類型時維持空的                                 | 無             | `plan-prefill.test.ts`                                                                                       | 通過 |
| task-label-config         | 序列標註依位置落位                                       | 無             | `prefill-previews.test.tsx`                                                                                  | 通過 |
| task-label-config         | 兩種三元組寫法都帶得進來                                 | 無             | `prefill-scan.test.ts`、`relation-preview.test.tsx`                                                          | 通過 |
| task-label-config         | 沒有輸出欄位時用預設值                                   | 無             | `prefill-previews.test.tsx`、`task-new-draft-store.test.ts`                                                  | 通過 |
| task-label-config         | 兩欄依形狀各自帶入                                       | 無             | `plan-prefill.test.ts`                                                                                       | 通過 |
| task-label-config         | 一欄同時對到兩種類型時不帶入                             | 無             | `plan-prefill.test.ts`                                                                                       | 通過 |
| task-label-config         | 兩欄對到同一種類型時都不帶入                             | 無             | `plan-prefill.test.ts`                                                                                       | 通過 |
| task-label-config         | 位置鍵名不符時不帶入                                     | 無             | `prefill-scan.test.ts`                                                                                       | 通過 |
| task-label-config         | 三元組缺關係時不帶入                                     | 無             | `prefill-scan.test.ts`                                                                                       | 通過 |
| task-label-config         | 段落寫錯不讓整欄認不出來                                 | 無             | `prefill-scan.test.ts`                                                                                       | 通過 |
| task-label-config         | 關係只寫起點時認不出來                                   | 無             | `prefill-scan.test.ts`                                                                                       | 通過 |
| task-label-config         | 自動帶入只做一次                                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 換資料集後重新帶入                                       | 無             | `task-new-draft-store.test.ts`、`task-new-view.step-two.test.tsx`                                            | 通過 |
| task-label-config         | 改欄位用途後重新帶入                                     | 無             | `task-new-draft-store.test.ts`、`task-new-view.step-two.test.tsx`                                            | 通過 |
| task-label-config         | 預標記超過最多可選數量時擋下                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 混用兩種形狀時擋下自動帶入                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 路徑對不上既有路徑時擋下                                 | 無             | `prefill-scan.test.ts`                                                                                       | 通過 |
| task-label-config         | 路徑段是數字時擋下                                       | 無             | `prefill-previews.test.tsx`、`prefill-scan.test.ts`                                                          | 通過 |
| task-label-config         | 列號跨檔連續                                             | 無             | `merge-prefill.test.ts`                                                                                      | 通過 |
| task-label-config         | 單一標籤的值超過 500 種時擋下                            | 無             | `prefill-previews.test.tsx`、`prefill-scan.test.ts`                                                          | 通過 |
| task-label-config         | 不是輸出的欄位不會成為預填或實體來源                     | 無             | `dataset-worker-client.test.ts`、`prefill-scan.test.ts`、`task-new-step-two.spec.ts`                         | 通過 |
| task-label-config         | 帶入讀取中下一步不能點                                   | 無             | `prefill-status.test.tsx`、`step-two-conditions.test.ts`、`task-new-draft-store.test.ts`                     | 通過 |
| task-label-config         | 讀取中回上一步會取消帶入                                 | 無             | `task-new-draft-store.test.ts`、`task-new-view.step-two.test.tsx`                                            | 通過 |
| task-label-config         | 帶入讀取失敗時改用預設值                                 | 無             | `prefill-status.test.tsx`、`step-two-conditions.test.ts`、`task-new-draft-store.test.ts`                     | 通過 |
| task-label-config         | 項目對任務顯示名稱設定卡                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 改項目對名稱預覽即時更新                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 清空項目對名稱退回預設                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 單一項目不顯示名稱設定卡                                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 換資料集後項目對名稱重新初始化                           | 03-03-S154     | `test_task_dataset_update.py`                                                                                | 通過 |
| task-label-config         | 沒有輸入欄位時項目對名稱用預設                           | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 項目對名稱不是兩個文字時不套用                           | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 項目對名稱超過 100 字時不套用                            | 無             | `config-tools-card.test.tsx`                                                                                 | 通過 |
| task-label-config         | 每一種已選輸出類型都有範本按鈕                           | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 點範本只載入不套用                                       | 無             | `config-tools-card.test.tsx`                                                                                 | 通過 |
| task-label-config         | 有未儲存改動時範本直接取代草稿                           | 無             | `config-tools-card.test.tsx`                                                                                 | 通過 |
| task-label-config         | 問題清單從整份設定的根開始                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 實體來源記錄與選擇不一致時判錯                           | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 同一種輸出類型出現兩次時判錯                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 一般作答 chip 是小圓角矩形                               | 無             | `answer-chip.test.tsx`、`task-new-step-two.spec.ts`、`task-settings-edit.spec.ts`                            | 通過 |
| task-label-config         | 較大 chip 與「無法判定」chip                             | 無             | `task-new-step-two.spec.ts`、`task-settings-edit.spec.ts`                                                    | 通過 |
| task-label-config         | 已標記清單的列、徽章與位置                               | 無             | `marked-span-list.test.tsx`、`task-new-step-two.spec.ts`、`task-settings-edit.spec.ts`                       | 通過 |
| task-label-config         | 清單的「刪除」鈕是透明底紅框                             | 無             | `marked-span-list.test.tsx`、`task-new-step-two.spec.ts`、`task-settings-edit.spec.ts`                       | 通過 |
| task-label-config         | 三元組的「刪除」鈕與清單的相同                           | 無             | `relation-preview.test.tsx`、`task-new-step-two.spec.ts`、`task-settings-edit.spec.ts`                       | 通過 |
| task-label-config         | 四種預覽的原文塊都是淺灰底                               | 無             | `span-text.test.tsx`、`task-new-step-two.spec.ts`、`task-settings-edit.spec.ts`                              | 通過 |
| task-label-config         | 整合預覽有白底內框，其他預覽沒有                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 新增任務與任務詳情的樣式相同                             | 無             | `task-settings-edit.spec.ts`                                                                                 | 通過 |
| task-label-config         | 深色主題沿用同一組樣式                                   | 無             | `task-settings-edit.spec.ts`                                                                                 | 通過 |
| task-label-config         | 窄螢幕不破版                                             | 無             | `marked-span-list.test.tsx`、`task-settings-edit.spec.ts`                                                    | 通過 |
| task-label-config         | 樣式修正不改行為                                         | 無             | `answer-chip.test.tsx`、`marked-span-list.test.tsx`、`relation-preview.test.tsx`                             | 通過 |
| task-label-config         | 已核可的例外                                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 預覽的小標題是深色粗體                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 標記設定與標記預覽兩個標題相同                           | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 小標題離自己的內容比離上一塊近                           | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 面板、分隔線與「無法判定」列的距離                       | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 兩個「無法判定」放得下就並排                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 標題與間距不同於原型的地方                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 項目對的兩段上下排、各帶小標                             | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 四種預覽都分兩塊                                         | 無             | `label-preview-panel.test.tsx`                                                                               | 通過 |
| task-label-config         | 改項目對名稱時小標跟著變且標記留著                       | 無             | `sequence-tagging-preview.test.tsx`                                                                          | 通過 |
| task-label-config         | 其中一段是空的                                           | 無             | `preview-source.test.ts`、`sequence-tagging-preview.test.tsx`                                                | 通過 |
| task-label-config         | 其中一段放不下                                           | 無             | `preview-source.test.ts`、`sequence-tagging-preview.test.tsx`、`span-sources.test.tsx`                       | 通過 |
| task-label-config         | 沒有資料集時也是兩塊                                     | 無             | `preview-source.test.ts`、`sequence-tagging-preview.test.tsx`                                                | 通過 |
| task-label-config         | 窄螢幕的兩塊不破版                                       | 無             | `task-new-pair-segments.spec.ts`                                                                             | 通過 |
| task-label-config         | 項目對的預標記依段落落位                                 | 無             | `check-prefill-positions.test.ts`、`prefill-error-list.test.tsx`、`task-new-pair-segments.spec.ts`           | 通過 |
| task-label-config         | 項目對的預標記超出所在那一段時只拒那一筆                 | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 預標記指向不存在的段落時只拒那一筆                       | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 預標記沒記段落時不帶入                                   | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-label-config         | 段落是其他值時算不存在                                   | 無             | `prefill-previews.test.tsx`                                                                                  | 通過 |
| task-label-config         | 三元組任一處不合法就整筆不帶入                           | 無             | `check-prefill-positions.test.ts`、`prefill-previews.test.tsx`                                               | 通過 |
| task-label-config         | 一段量不出長度時另一段照查                               | 無             | `check-prefill-positions.test.ts`、`prefill-previews.test.tsx`                                               | 通過 |
| task-label-config         | 改名後錯誤清單的名稱跟著變                               | 無             | `prefill-error-list.test.tsx`、`prefill-previews.test.tsx`                                                   | 通過 |
| task-label-config         | 英文介面的三種原因                                       | 無             | `prefill-error-list.test.tsx`                                                                                | 通過 |
| task-label-config         | 錯誤清單不列標籤與文字                                   | 無             | `check-prefill-positions.test.ts`、`prefill-previews.test.tsx`                                               | 通過 |
| task-label-config         | 關係沒有位置時只顯示文字                                 | 無             | `relation-preview.test.tsx`                                                                                  | 通過 |
| task-label-config         | 關係帶位置時顯示位置                                     | 無             | `relation-preview.test.tsx`                                                                                  | 通過 |
| task-label-config         | 關係的位置不合法時整筆不帶入                             | 無             | `check-prefill-positions.test.ts`、`prefill-previews.test.tsx`                                               | 通過 |
| task-label-config         | 預標記位置超出原文只拒那一筆                             | 無             | `prefill-previews.test.tsx`                                                                                  | 通過 |
| task-label-config         | 原文無法預覽時仍拒絕起點不小於終點                       | 無             | `check-prefill-positions.test.ts`                                                                            | 通過 |
| task-label-config         | 截斷之外的合法預標記只列在清單                           | 無             | `prefill-previews.test.tsx`                                                                                  | 通過 |
| task-label-config         | 起點不小於終點也只拒那一筆                               | 無             | `check-prefill-positions.test.ts`、`prefill-previews.test.tsx`                                               | 通過 |
| task-label-config         | 單一項目忽略段落                                         | 無             | `check-prefill-positions.test.ts`、`prefill-previews.test.tsx`                                               | 通過 |
| task-list                 | 尚無任務時只有一顆新增                                   | 無             | `task-list-states.test.tsx`                                                                                  | 通過 |
| task-list                 | 沒有建立任務權限時不顯示新增                             | 無             | `task-list-states.test.tsx`                                                                                  | 通過 |
| task-list                 | 點新增任務                                               | 無             | `task-list.spec.ts`、`task-new-create.spec.ts`、`task-new-page.tabs.test.tsx`                                | 通過 |
| task-list                 | 新增任務入口的權限回報                                   | 無             | `test_task_list_access.py`                                                                                   | 通過 |
| task-list                 | 列表載入失敗時新增任務照實顯示                           | 無             | `task-list-states.test.tsx`                                                                                  | 通過 |
| task-members              | 成員清單的欄位與排序                                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-members              | 建立成功後成為專案負責人                                 | 無             | `task-members.spec.ts`、`test_task_create.py`                                                                | 通過 |
| task-members              | 已刪除的帳號只回短碼                                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-members              | 每頁筆數超出範圍                                         | 無             | `test_task_list_paging.py`                                                                                   | 通過 |
| task-members              | 頁次超出時照實回總數                                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-overview             | 條件沒滿足時按鈕停用                                     | 無             | `next-step-card.test.tsx`                                                                                    | 通過 |
| task-overview             | 停用的按鈕按了沒有任何請求                               | 無             | `next-step-card.test.tsx`                                                                                    | 通過 |
| task-overview             | 條件都成立時可以發布                                     | 無             | `next-step-card.test.tsx`                                                                                    | 通過 |
| task-overview             | 試標中那顆按鈕停用且寫出原因                             | 無             | `next-step-card.test.tsx`、`task-lifecycle.spec.ts`                                                          | 通過 |
| task-overview             | 點停用的按鈕不會建立回合                                 | 無             | `task-lifecycle.spec.ts`                                                                                     | 通過 |
| task-overview             | 計算中兩顆都停用                                         | 無             | `next-step-card.test.tsx`、`task-lifecycle.spec.ts`                                                          | 通過 |
| task-overview             | 退回草稿的入口不被那兩顆的條件停用                       | 無             | `next-step-card.test.tsx`、`task-lifecycle.spec.ts`                                                          | 通過 |
| task-overview             | 提醒不會讓按鈕停用                                       | 無             | `next-step-card.test.tsx`、`task-lifecycle.spec.ts`                                                          | 通過 |
| task-overview             | 無法計算也算算完                                         | 無             | `overview-model.test.ts`                                                                                     | 通過 |
| task-overview             | 算完之後未達標不停用                                     | 無             | `task-lifecycle.spec.ts`                                                                                     | 通過 |
| task-overview             | 只剩資料集沒滿足時仍可按發布                             | 03-03-S436     | `trial-rounds-refused.spec.ts`                                                                               | 通過 |
| task-overview             | 等待 IAA 確認時只剩資料集沒準備好                        | 無             | `next-step-card.test.tsx`                                                                                    | 通過 |
| task-overview             | 草稿就提前揭露池不足                                     | 無             | `next-step-card.test.tsx`、`next-step-conditions.test.ts`、`trial-rounds-refused.spec.ts`                    | 通過 |
| task-overview             | 草稿的條件都成立                                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-overview             | 審核員全都是仲裁者                                       | 無             | `next-step-conditions.test.ts`                                                                               | 通過 |
| task-overview             | 沒有資料集的草稿                                         | 無             | `basic-info-section.test.tsx`、`basic-info-view.test.tsx`、`next-step-conditions.test.ts`                    | 通過 |
| task-overview             | 下一步卡片列出條件                                       | 無             | `next-step-conditions.test.ts`                                                                               | 通過 |
| task-publication          | 缺答案時告訴負責人是哪幾筆的畫面                         | 無             | `missing-answer-alert.test.tsx`                                                                              | 通過 |
| task-publication          | 全部列得完                                               | 無             | `missing-answer-alert.test.tsx`                                                                              | 通過 |
| task-publication          | 兼任標記員的負責人只看到總數的畫面                       | 無             | `missing-answer-alert.test.tsx`                                                                              | 通過 |
| task-publication          | 離開就清掉                                               | 無             | `trial-rounds-refused.spec.ts`、`overview-tab.test.tsx`                                                      | 通過 |
| task-settings             | 取消提議後存成「沒有」                                   | 無             | `task-settings-edit.spec.ts`、`test_task_basic_info_update.py`                                               | 通過 |
| task-settings             | 改輸出類型後結果與匯出讀目前的選擇                       | 無             | `task-settings-access.spec.ts`、`test_task_basic_info_update.py`                                             | 通過 |
| task-settings             | 取消的輸出類型設定被移除                                 | 無             | `test_task_basic_info_update.py`                                                                             | 通過 |
| task-settings             | 沒有用途的可公開欄位可以改回輸入                         | 無             | `test_task_basic_info_columns.py`                                                                            | 通過 |
| task-settings             | 新的輸入欄位有缺值                                       | 無             | `test_task_basic_info_columns.py`                                                                            | 通過 |
| task-settings             | 欄位不在可公開的範圍                                     | 無             | `test_task_basic_info_columns.py`、`test_task_basic_info_update.py`                                          | 通過 |
| task-settings             | 清單標題和用途一起存                                     | 無             | `test_task_basic_info_update.py`                                                                             | 通過 |
| task-settings             | 沒有更新的舊畫面送出                                     | 無             | `test_task_basic_info_update.py`                                                                             | 通過 |
| task-settings             | 輸入欄位數不合輸入類型                                   | 無             | `test_task_basic_info_update.py`                                                                             | 通過 |
| task-settings             | 完全沒有改變的儲存不更新最近更新時間                     | 無             | `test_task_basic_info_update.py`                                                                             | 通過 |
| task-settings             | 對話串的子欄位要真的有                                   | 無             | `test_task_basic_info_columns.py`                                                                            | 通過 |
| task-settings             | 進編輯時反映存著的任務類型                               | 無             | `basic-info-editor.test.tsx`、`task-settings-edit.spec.ts`                                                   | 通過 |
| task-settings             | 已上傳的檔案一檔一列                                     | 03-03-S96      | `basic-info-editor.test.tsx`                                                                                 | 通過 |
| task-settings             | 欄位預覽用真實資料                                       | 無             | `basic-info-editor.test.tsx`                                                                                 | 通過 |
| task-settings             | 自動清單標題不用受保護的 id                              | 無             | `basic-info-editor.test.tsx`                                                                                 | 通過 |
| task-settings             | 對話串任務帶出確認區                                     | 無             | `basic-info-editor.test.tsx`、`task-settings-edit.spec.ts`                                                   | 通過 |
| task-settings             | 非對話串任務不顯示確認區                                 | 03-03-S99      | `basic-info-editor.test.tsx`、`task-settings-edit.spec.ts`                                                   | 通過 |
| task-settings             | 存成沒有的對話串不會自動打開                             | 03-03-S340     | `basic-info-editor.test.tsx`                                                                                 | 通過 |
| task-settings             | 取消提議後再進編輯開關維持關閉                           | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-settings             | 取消編輯會還原對話串設定                                 | 無             | `basic-info-section.test.tsx`、`task-settings-edit.spec.ts`                                                  | 通過 |
| task-settings             | 名稱空白按儲存被擋                                       | 無             | `basic-info-section.test.tsx`                                                                                | 通過 |
| task-settings             | 清單標題那一欄改成輸出時退回自動                         | 無             | `basic-info-editor.test.tsx`                                                                                 | 通過 |
| task-settings             | 專案負責人與審核員讀到相同的欄位集合                     | 無             | `test_task_settings_read.py`、`test_task_settings_sections_read.py`、`test_task_settings_thresholds_read.py` | 通過 |
| task-settings             | 沒上傳過設定檔時檔名是空值                               | 無             | `test_task_settings_read.py`                                                                                 | 通過 |
| task-settings             | 建立者帳號已刪除時只回短碼                               | 無             | `test_task_settings_read.py`                                                                                 | 通過 |
| task-settings             | 欄位用途只有欄位名稱與用途                               | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-settings             | 審核設定只回人數                                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-settings             | 隔離沒有變動過                                           | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-settings             | 每個輸出類型帶目標門檻與生效門檻                         | 無             | `test_task_settings_thresholds_read.py`                                                                      | 通過 |
| task-settings             | 讀取設定帶最新回合的實際筆數                             | 無             | `test_task_settings_sections_read.py`                                                                        | 通過 |
| task-settings             | 設定帶真實的總筆數                                       | 無             | `test_task_settings_sections_read.py`                                                                        | 通過 |
| task-settings             | 設定裡沒有受保護欄位的名稱                               | 無             | `test_task_settings_sections_read.py`                                                                        | 通過 |
| task-settings             | 欄位的順序照來源檔                                       | 無             | `field-role-list.test.tsx`、`test_task_field_order.py`                                                       | 通過 |
| task-settings             | 儲存後順序仍照資料集                                     | 無             | `test_task_basic_info_columns.py`、`test_task_dataset_update.py`                                             | 通過 |
| task-settings             | 沒有存過順序的舊設定                                     | 無             | `test_task_basic_info_columns.py`、`test_task_field_order.py`                                                | 通過 |
| task-settings             | 改任務類型後試算列出要重設的抽樣筆數                     | 無             | `test_task_basic_info_impact.py`                                                                             | 通過 |
| task-settings             | 只改名稱時沒有重設項                                     | 無             | `test_task_basic_info_impact.py`                                                                             | 通過 |
| task-settings             | 換算結果夾在可存的範圍內                                 | 無             | `test_task_basic_info_impact.py`                                                                             | 通過 |
| task-settings             | 沒有確認重設就儲存被拒                                   | 無             | `test_task_basic_info_update.py`                                                                             | 通過 |
| task-settings             | 確認重設後抽樣筆數改成試算的值                           | 無             | `test_task_basic_info_impact.py`                                                                             | 通過 |
| task-settings             | 基本資料的檢視只顯示筆數                                 | 03-03-S93      | `basic-info-view.test.tsx`、`task-settings.spec.ts`                                                          | 通過 |
| task-settings             | 必填星號在檢視狀態也要有                                 | 無             | `basic-info-view.test.tsx`、`task-settings.spec.ts`                                                          | 通過 |
| task-settings             | 任務類型寫出三組選擇                                     | 無             | `basic-info-view.test.tsx`                                                                                   | 通過 |
| task-settings             | 預覽不取 Output 欄位                                     | 03-03-S115     | `label-settings-section.test.tsx`、`task-settings-edit.spec.ts`、`test_task_label_preview.py`                | 通過 |
| task-settings             | 對話串的標記預覽一則一列                                 | 03-03-S114     | `label-settings-section.test.tsx`                                                                            | 通過 |
| task-settings             | 沒有資料集時用範例文本                                   | 無             | `label-settings-editor.test.tsx`                                                                             | 通過 |
| task-settings             | 序列標註的範例文本                                       | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-settings             | 項目對任務的預覽畫兩塊                                   | 無             | `label-settings-editor.test.tsx`、`task-settings-edit.spec.ts`                                               | 通過 |
| task-settings             | 標記員到不了標記設定                                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-settings             | 設定檔內容邊打邊檢查                                     | 無             | `config-apply-card.test.tsx`、`task-settings-edit.spec.ts`                                                   | 通過 |
| task-settings             | 改成合法就恢復                                           | 無             | `config-apply-card.test.tsx`、`task-settings-edit.spec.ts`                                                   | 通過 |
| task-settings             | 套用只回填不送出                                         | 無             | `config-apply-card.test.tsx`、`task-settings-edit.spec.ts`                                                   | 通過 |
| task-settings             | 沒套用就儲存會被擋                                       | 無             | `label-settings-section.test.tsx`、`task-settings-edit.spec.ts`                                              | 通過 |
| task-settings             | 文字區沒有第二顆儲存                                     | 無             | `task-settings-edit.spec.ts`                                                                                 | 通過 |
| task-settings             | 每種已選輸出類型各有一顆範本按鈕                         | 無             | `config-apply-card.test.tsx`、`task-settings-edit.spec.ts`                                                   | 通過 |
| task-settings             | 設定檔少了某個輸出類型就不通過                           | 無             | `config-apply-card.test.tsx`、`task-settings-edit.spec.ts`                                                   | 通過 |
| task-settings             | 文字區有草稿時鎖住格式切換                               | 無             | `config-apply-card.test.tsx`、`task-settings-edit.spec.ts`                                                   | 通過 |
| task-settings             | 項目對任務有名稱設定卡                                   | 無             | `label-settings-editor.test.tsx`、`task-settings-edit.spec.ts`                                               | 通過 |
| task-settings             | 上傳設定檔後提示先套用再儲存                             | 無             | `config-apply-card.test.tsx`                                                                                 | 通過 |
| task-settings             | 寬度 768 時設定與預覽上下排                              | 無             | `label-settings-editor.test.tsx`                                                                             | 通過 |
| task-settings             | 標記說明分兩個角色                                       | 無             | `task-settings-sections.spec.ts`                                                                             | 通過 |
| task-settings             | 標記說明存進任務                                         | 無             | `task-settings-sections.spec.ts`、`test_task_create.py`、`test_task_create_service.py`                       | 通過 |
| task-settings             | 摘要超過 80 個字                                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-settings             | 只改標記員那邊                                           | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-settings             | 等待 IAA 確認時標記說明可以編輯                          | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-settings             | 等待階段改不了強制顯示                                   | 無             | `task-settings-sections.spec.ts`、`test_task_guideline_race.py`、`test_task_guideline_update.py`             | 通過 |
| task-settings             | 強制顯示的開關在等待 IAA 確認時有說明                    | 無             | `task-settings-sections.spec.ts`                                                                             | 通過 |
| task-settings             | 說明過長在欄下說明                                       | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-settings             | 被拒的附件不加入                                         | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-settings             | 抽樣設定的檢視欄位                                       | 無             | `task-settings-sections.spec.ts`                                                                             | 通過 |
| task-settings             | 抽樣設定不重複顯示回合                                   | 無             | `task-settings-sections.spec.ts`                                                                             | 通過 |
| task-settings             | 小樣本忠告不擋操作                                       | 無             | `task-settings-sections.spec.ts`                                                                             | 通過 |
| task-settings             | 抽樣筆數 5 筆以上沒有忠告                                | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-settings             | 資料隔離預設開啟                                         | 無             | `step-three-card.test.tsx`、`task-settings-sections.spec.ts`                                                 | 通過 |
| task-settings             | 抽樣設定在任務詳情看到同一份                             | 無             | `task-settings-sections.spec.ts`、`test_task_create.py`                                                      | 通過 |
| task-settings             | 隔離異動顯示最後一筆                                     | 無             | 既有測試，這次沒有改行為                                                                                     | 通過 |
| task-settings             | 已建立的回合顯示實際筆數                                 | 無             | `sampling-view.test.tsx`、`task-settings-sections.spec.ts`                                                   | 通過 |
| task-settings             | 回到草稿後顯示存著的值                                   | 無             | `sampling-view.test.tsx`                                                                                     | 通過 |
| task-settings             | 有未儲存變更時切區塊會先問                               | 無             | `task-settings-edit.spec.ts`                                                                                 | 通過 |
| task-settings             | 繼續編輯會保住改過的內容                                 | 無             | `settings-leave-dialog.test.tsx`、`task-settings-edit.spec.ts`                                               | 通過 |
| task-settings             | 放棄變更回到檢視狀態                                     | 無             | `label-settings-section.test.tsx`、`task-settings-edit.spec.ts`                                              | 通過 |
| task-settings             | 按「取消」也要先問                                       | 無             | `task-settings-edit.spec.ts`                                                                                 | 通過 |
| task-settings             | 沒改過就按取消不問                                       | 無             | `basic-info-section.test.tsx`、`settings-leave-dialog.test.tsx`、`task-settings-edit.spec.ts`                | 通過 |
| task-settings             | 停留很久之後按取消一樣先問                               | 無             | `basic-info-section.test.tsx`                                                                                | 通過 |
| task-settings             | 有未儲存變更時切分頁先問且焦點落在目的分頁               | 無             | `task-detail-page.settings.test.tsx`                                                                         | 通過 |
| task-settings             | 點麵包屑離開也用頁內對話框                               | 無             | `task-detail-page.settings.test.tsx`、`task-settings-edit.spec.ts`                                           | 通過 |
| task-settings             | 重新整理由瀏覽器先問                                     | 無             | `task-settings-edit.spec.ts`                                                                                 | 通過 |
| task-settings             | 點側欄不問且切回時內容還在                               | 無             | `task-detail-page.settings.test.tsx`、`task-settings-edit.spec.ts`                                           | 通過 |
| task-settings             | 一次只有一個區塊在編輯                                   | 無             | `use-section-editor.test.tsx`                                                                                | 通過 |
| task-settings             | 換了帳號就丟掉還沒儲存的設定                             | 03-03-S448     | `account-change.test.tsx`                                                                                    | 通過 |
| task-settings             | 換了帳號而沒有改過時不通知                               | 無             | `account-change.test.tsx` `[03-03-S448]` (2)；瀏覽器實測                                                     | 通過 |
| workspace-tabs            | 登出後下一位從空白開始                                   | 無             | `app-root.tabs.test.tsx`、`task-detail-tabs.spec.ts`、`workspace-tabs.spec.ts`                               | 通過 |
| workspace-tabs            | 登入狀態失效後頁籤清空                                   | 無             | `task-detail-tabs.spec.ts`、`workspace-tabs.spec.ts`                                                         | 通過 |
| workspace-tabs            | 別的分頁換了帳號時清空頁籤                               | 07-02-S87      | `account-change.test.tsx`                                                                                    | 通過 |
| workspace-tabs            | 還沒送出的內容在沒有顯示的頁籤裡                         | 無             | `account-change.test.tsx` `[07-02-S87]` (3)；瀏覽器實測                                                      | 通過 |
| workspace-tabs            | 同一個帳號重新登入時內容還在                             | 07-02-S88      | `account-change.test.tsx`                                                                                    | 通過 |

### 規格頁驗收標準覆蓋

共 72 條：71 條已驗證，1 條部分驗證。

| 原規格頁 | 驗收標準                                       | 去處                                        | 本次驗到哪裡、證據與移交來源                                                                                |
| :------- | :--------------------------------------------- | :------------------------------------------ | :---------------------------------------------------------------------------------------------------------- |
| 03-02    | 03-02-S01 五個步驟依序顯示                     | 已驗證                                      | `task-new-classification.spec.ts`                                                                           |
| 03-02    | 03-02-S05 填完第一步才能進第二步               | 已驗證                                      | `task-new-classification.spec.ts`                                                                           |
| 03-02    | 03-02-S230 第一步之後是欄位分類                | 已驗證                                      | `task-new-classification.spec.ts`                                                                           |
| 03-02    | 03-02-S231 新欄位都是未分類                    | 已驗證                                      | `task-new-classification.spec.ts`                                                                           |
| 03-02    | 03-02-S232 有未分類欄位不能前進                | 已驗證                                      | `classification-card.test.tsx`                                                                              |
| 03-02    | 03-02-S233 都分類且審查完成才能前進            | 已驗證                                      | `classification-card.test.tsx`                                                                              |
| 03-02    | 03-02-S234 有用途的欄位只能可公開              | 已驗證                                      | `classification-rows.test.tsx`                                                                              |
| 03-02    | 03-02-S235 回第一步改用途造成衝突              | 已驗證                                      | `task-new-classification-changes.spec.ts`                                                                   |
| 03-02    | 03-02-S236 其餘一次標成個資或其他              | 已驗證                                      | `classification-state.test.ts`                                                                              |
| 03-02    | 03-02-S237 欄名像答案也照宣告處理              | 已驗證                                      | `classification-card.test.tsx`                                                                              |
| 03-02    | 03-02-S238 切分只能有一欄                      | 已驗證                                      | `classification-card.test.tsx`；瀏覽器實測：那一句與停用的「下一步」                                        |
| 03-02    | 03-02-S239 切分值不合法就擋下                  | 已驗證                                      | `classification-rows.test.tsx`；`split-check.test.ts`（300 筆第 50 筆）、`classification-card.test.tsx`     |
| 03-02    | 03-02-S240 沒有標準答案只提示                  | 已驗證                                      | `dataset-classification.test.tsx`                                                                           |
| 03-02    | 03-02-S241 巢狀欄位整欄一起分類                | 已驗證                                      | `classification-rows.test.tsx`                                                                              |
| 03-02    | 03-02-S242 沒完成個資審查不能前進              | 已驗證                                      | `privacy-review-form.test.tsx`                                                                              |
| 03-02    | 03-02-S243 審查依據不能只有空白                | 已驗證                                      | `classification-problems.test.ts`；瀏覽器實測                                                               |
| 03-02    | 03-02-S244 審查與分類互相矛盾                  | 已驗證                                      | `classification-problems.test.ts`；瀏覽器實測                                                               |
| 03-02    | 03-02-S245 證明文件是選填                      | 已驗證                                      | `classification-card.test.tsx`                                                                              |
| 03-02    | 03-02-S246 每個檔案都要完成                    | 已驗證                                      | `classification-file-buttons.test.tsx`                                                                      |
| 03-02    | 03-02-S247 套用分類不套用審查                  | 已驗證                                      | `classification-state.test.ts`                                                                              |
| 03-02    | 03-02-S248 追加檔案不影響已完成的              | 已驗證                                      | `task-new-classification-changes.spec.ts`                                                                   |
| 03-02    | 03-02-S249 重新上傳同一個檔案要重做            | 已驗證                                      | `task-new-classification-changes.spec.ts`                                                                   |
| 03-02    | 03-02-S250 換資料列來源會清空分類              | 已驗證                                      | `task-new-classification-changes.spec.ts`                                                                   |
| 03-02    | 03-02-S251 重新整理後分類還在                  | 已驗證                                      | `task-new-classification-restore.spec.ts`                                                                   |
| 03-02    | 03-02-S252 受保護的 id 不當清單標題            | 已驗證                                      | `classification-card.test.tsx`                                                                              |
| 03-02    | 03-02-S253 繞過畫面也擋得住                    | 已驗證                                      | `test_task_create_dataset_form.py`；HTTP 實測                                                               |
| 03-02    | 03-02-S254 標記員與審核員拿不到受保護的資料    | 部分驗證 → #778、#1279、#1338、#1228、#1258 | `test_dataset_leak_scan.py`；HTTP 與瀏覽器實測。剩下：清單的標題與摘要、項目內容、預填、標記結果            |
| 03-02    | 03-02-S255 手機完成得了欄位分類                | 已驗證                                      | `task-new-classification-mobile.spec.ts`；瀏覽器實測 390，中英文、深淺色                                    |
| 03-02    | 03-02-S256 標準答案可以有多欄                  | 已驗證                                      | `classification-problems.test.ts`                                                                           |
| 03-02    | 03-02-S257 沒分類完不能套用到其他檔案          | 已驗證                                      | `classification-summary.test.tsx`                                                                           |
| 03-02    | 03-02-S258 蓋掉既有分類前先確認                | 已驗證                                      | `apply-classification-dialog.test.tsx`                                                                      |
| 03-02    | 03-02-S259 審查結果是三個固定選項              | 已驗證                                      | `privacy-review-form.test.tsx`                                                                              |
| 03-02    | 03-02-S260 審查依據最多五百字                  | 已驗證                                      | `classification-problems.test.ts`；瀏覽器實測：500 字通過、501 字擋下                                       |
| 03-02    | 03-02-S261 證明文件不符格式或大小時擋下        | 已驗證                                      | `privacy-review-form.test.tsx`                                                                              |
| 03-02    | 03-02-S262 瀏覽器存不下資料集時重選並重新分類  | 已驗證                                      | `task-new-classification-restore.spec.ts`                                                                   |
| 03-02    | 03-02-S263 超過資料集上限時擋下那一個檔案      | 已驗證                                      | `dataset-field.test.tsx`                                                                                    |
| 03-02    | 03-02-S266 讀不了的紀錄在畫面上說出第幾筆      | 已驗證                                      | `create-task-error.test.tsx`；瀏覽器實測：真的檔案，同名欄位、太大的數字、超過 100 層、資料列外面同名       |
| 03-02    | 03-02-S268 總筆數不同時告訴建立者              | 已驗證                                      | `task-new-view.create.test.tsx`；平台那一半 `test_task_create_dataset.py`                                   |
| 03-02    | 03-02-S269 有測試集而沒有標準答案時說出後果    | 已驗證                                      | `dataset-classification.test.tsx`                                                                           |
| 03-02    | 03-02-S270 證明文件每個檔案最多一份            | 已驗證                                      | `privacy-review-form.test.tsx`                                                                              |
| 03-02    | 03-02-S279 換了帳號就清掉新增任務的內容        | 已驗證                                      | `account-change.test.tsx`；瀏覽器實測：兩個真的帳號，中英文                                                 |
| 05-03    | 05-03-S67 換檔案就是後繼版本                   | 已驗證                                      | `test_task_dataset_update.py`                                                                               |
| 05-03    | 05-03-S68 檔名與大小只有負責人編輯時讀得到     | 已驗證                                      | `task-dataset-access.spec.ts`；HTTP 實測                                                                    |
| 05-03    | 05-03-S69 換檔案失敗時不留新版本               | 已驗證                                      | `test_task_dataset_update_rollback.py`；`test_a_refused_change_can_be_corrected`（分類、審查）              |
| 05-03    | 05-03-S70 換檔案失敗之後可以再換一次           | 已驗證                                      | `test_task_dataset_update_rollback.py`                                                                      |
| 05-03    | 05-03-S71 補上第一個資料集失敗之後可以再補一次 | 已驗證                                      | `test_task_dataset_update_rollback.py`                                                                      |
| 05-03    | 05-03-S77 標準答案是空清單時算有答案           | 已驗證                                      | `test_task_publication_answer_gaps.py`                                                                      |
| 05-03    | 05-03-S23 答案也不得留在標記員看不到的地方     | 已驗證                                      | `test_dataset_leak_scan.py`；從 #1199 移交的瀏覽器那一半：`task-dataset-access.spec.ts`；瀏覽器實測         |
| 05-03    | 05-03-S57 紀錄與副本不含受保護的內容與名稱     | 已驗證                                      | `test_dataset_leak_scan.py`；同上，另查審查依據與文件                                                       |
| 05-03    | 05-03-S58 來源資訊只有專案負責人讀得到         | 已驗證                                      | `test_task_dataset_lineage.py`；從 #1199 移交的瀏覽器那一半：`task-dataset-access.spec.ts`；HTTP 實測       |
| 03-03    | 03-03-S448 換了帳號就丟掉還沒儲存的設定        | 已驗證                                      | `account-change.test.tsx`；瀏覽器實測：兩個真的帳號，中英文                                                 |
| 03-03    | 03-03-S436 只剩資料集沒滿足時仍可按發布        | 已驗證                                      | `trial-rounds-refused.spec.ts`；瀏覽器實測 (1)                                                              |
| 03-03    | 03-03-S96 已上傳的檔案一檔一列                 | 已驗證                                      | `basic-info-editor.test.tsx`                                                                                |
| 03-03    | 03-03-S367 換上的檔案要分類與審查才能儲存      | 已驗證                                      | `basic-info-section.test.tsx`                                                                               |
| 03-03    | 03-03-S368 沒有資料集的草稿可以補上            | 已驗證                                      | `task-dataset-replacement.spec.ts`                                                                          |
| 03-03    | 03-03-S369 還沒匯入的檔案可以預覽              | 已驗證                                      | `basic-info-editor.test.tsx`                                                                                |
| 03-03    | 03-03-S380 有已匯入的檔案時不能換資料列來源    | 已驗證                                      | `basic-info-editor.test.tsx`                                                                                |
| 03-03    | 03-03-S381 移除已匯入的檔案後可以換資料列來源  | 已驗證                                      | `basic-info-editor.test.tsx`                                                                                |
| 03-03    | 03-03-S382 換檔案匯入失敗時不影響任務          | 已驗證                                      | `basic-info-save.test.tsx`；平台 `test_task_dataset_update_rollback.py`；`task-dataset-replacement.spec.ts` |
| 03-03    | 03-03-S383 換檔案時筆數不同仍然照存            | 已驗證                                      | `basic-info-save.test.tsx`；平台 `test_task_dataset_update.py`                                              |
| 03-03    | 03-03-S384 平台數出來少於兩筆時不能換檔案      | 已驗證                                      | `basic-info-save.test.tsx`；平台 `test_task_dataset_update_refused.py`                                      |
| 03-03    | 03-03-S92 改任務類型後儲存要先確認影響         | 已驗證                                      | `basic-info-save.test.tsx`；`save-impact-dialog.test.tsx`（說明文字）；從 #737 移交                         |
| 03-03    | 03-03-S93 基本資料的檢視只顯示筆數             | 已驗證                                      | `basic-info-view.test.tsx`；從 #737 移交                                                                    |
| 03-03    | 03-03-S95 資料集至少要留一個                   | 已驗證                                      | `basic-info-section.test.tsx`；從 #737 移交                                                                 |
| 03-03    | 03-03-S99 非對話串任務不顯示確認區             | 已驗證                                      | `basic-info-editor.test.tsx`；從 #737 移交                                                                  |
| 03-03    | 03-03-S114 對話串的標記預覽一則一列            | 已驗證                                      | `label-settings-section.test.tsx`；`label-preview-panel.test.tsx`（逐列比對）；從 #737 移交                 |
| 03-03    | 03-03-S115 預覽不取 Output 欄位                | 已驗證                                      | `label-settings-section.test.tsx`；平台那一半 `test_task_label_preview.py`；從 #737 移交                    |
| 03-03    | 03-03-S154 換資料集後項目對名稱重新初始化      | 已驗證                                      | `test_task_dataset_update.py`；`task-dataset-replacement.spec.ts`；從 #737 移交                             |
| 03-03    | 03-03-S340 存成沒有的對話串不會自動打開        | 已驗證                                      | `basic-info-editor.test.tsx`；從 #737 移交                                                                  |
| 03-03    | 03-03-S365 只改資料集不動目標門檻              | 已驗證                                      | `test_task_dataset_impact.py`；儲存後 `test_task_dataset_update.py`；從 #737 移交                           |
| 07-02    | 07-02-S87 別的分頁換了帳號時清空頁籤           | 已驗證                                      | `account-change.test.tsx`；瀏覽器實測：兩個真的帳號，中英文                                                 |
| 07-02    | 07-02-S88 同一個帳號重新登入時內容還在         | 已驗證                                      | `account-change.test.tsx`；瀏覽器實測：兩個真的帳號                                                         |

**規格實作進度**（給 `ops`）：`docs/specs/03-task-management/index.mdx`（03-02、03-03）、`docs/specs/05-dataset/index.mdx`（05-03）、`docs/specs/07-shared/index.mdx`（07-02，因為 S87、S88）。`tasks.md` 的 Workflow follow-up 只列了前兩個。

**`scenario-ledger.json`**（給 `ops`）：指向 #1200 的 70 筆，刪掉 69 筆，03-02-S254 改成 `partial` 指到 #778。五張接手單（#1279、#778、#1338、#1228、#1258）都還開著，但本文還沒有 03-02-S254，歸檔時要加上移交清單；#778 另加「換檔後預標記和標記設定對不上時怎麼顯示」（clarification Q4）。

### Decision Table

真的服務（SQLite），每個人以 Email 與密碼登入，用 HTTP 呼叫。資料集是兩個檔案、三種受保護各一欄，欄名、值、檔名、審查依據、文件都帶記號。143 項檢查全部通過，另收集 4,119 個回應搜尋記號。

| 身分                                                   | 讀 `task-dataset`、`task-label-preview`（草稿） | 試算、換檔（草稿） | 發布缺答案的任務  | 任務離開草稿之後的讀取 |
| :----------------------------------------------------- | :---------------------------------------------- | :----------------- | :---------------- | :--------------------- |
| 專案負責人                                             | `200`                                           | `200`              | `400`，總數加位置 | `409`                  |
| 專案負責人兼標記員                                     | `200`，`data` 和上一列完全相同                  | 試算 `200`         | `400`，只有總數   | `409`                  |
| 專案負責人兼審核員                                     | `200`，`data` 和第一列完全相同                  | 沒有另外呼叫       | 沒有另外呼叫      | `409`                  |
| 審核員、標記員、審核員兼標記員                         | `403`                                           | `403`              | `403`             | `403`                  |
| 停用的成員、沒有任務角色的人、沒有任務角色的系統管理員 | `404`                                           | `404`              | `404`             | `404`                  |
| 沒有登入、登入已失效                                   | `401`                                           | `401`              | `401`             | `401`                  |

其他輸入，都由專案負責人送出：

| 輸入                                             | 結果                                                                                 |
| :----------------------------------------------- | :----------------------------------------------------------------------------------- |
| `?page=2`、`?limit=100`、`?offset=3`             | 和不帶參數相同，只有前 3 筆                                                          |
| 少一欄分類、輸入欄位受保護、審查與分類矛盾       | `400`，`unclassified_column`、`role_not_public`、`review.outcome`                    |
| 審查依據空白、501 字                             | `400`，`blank`、`too_long`                                                           |
| 切分值 `holdout`、欄位和已匯入的不同、只有 1 筆  | `400`，`unknown_split`、`columns_differ`、`too_few_records`                          |
| 沒有留檔案、沒有改變、不存在的來源、換資料列來源 | `400`，`dataset_required`、`dataset_unchanged`、`unknown_source`、`row_source_fixed` |
| 沒有確認、過時的 `revision`                      | `409`，`TASK_SETTINGS_RESET_UNCONFIRMED`、`TASK_SETTINGS_CONFLICT`                   |
| 受保護的欄名與不存在的欄名，五種寫法，兩種負責人 | 狀態碼、代碼、位置與訊息完全相同                                                     |
| 關掉「編輯任務設定」                             | 讀取、試算、換檔都是 `403`                                                           |
| 關掉「看資料匯入與版本」                         | 讀取、試算、換檔都是 `403`                                                           |
| 關掉「匯入資料並建立版本」                       | 讀取 `200`，試算、換檔 `403`                                                         |
| 試標中、等待 IAA、正式標記中、已完成             | 讀取 `409`；試標中與已完成的換檔 `409`                                               |

每一次被拒絕之後，任務仍綁第 1 版。之後換檔成功：17 筆，來源是保留的第 1 個檔案加新檔案。

### 入口與大檔案

兩種編排各從公開入口送一次，後端限 2 顆 CPU、1 GB：

| 請求                                                                 | SQLite                   | PostgreSQL              |
| :------------------------------------------------------------------- | :----------------------- | :---------------------- |
| 換成兩個 200 MB 的檔案，合計剛好 400 MB                              | `200`，12.9 秒，第 2 版  | `200`，11.8 秒，第 2 版 |
| 接著讀 `task-dataset`                                                | `200`，4.5 秒            | `200`，5.1 秒           |
| 留著那 400 MB 再加一個小檔案                                         | `400`，`total_too_large` | 相同                    |
| 一個 200 MB 又 1 位元組的檔案                                        | `400`，`too_large`       | 相同                    |
| 換檔 611 MB，宣告長度與真的送出各一次                                | `413`                    | `413`                   |
| 影響試算 4 MB、儲存基本資料 4 MB、標記說明 411 MB、建立任務 1,011 MB | 都是 `413`               | 都是 `413`              |

之後健康檢查是 `200`，後端沒有重新啟動，紀錄裡沒有檔名。

### 換帳號

兩個真的帳號、同一個瀏覽器的兩個分頁，開發伺服器加真的後端：

| 情況                                          | 語言   | 結果                                                       |
| :-------------------------------------------- | :----- | :--------------------------------------------------------- |
| 03-02-S279 (1) 按「建立任務」                 | 中英文 | 停在空白的第一步，一則通知，沒有送出 `POST /api/v1/tasks`  |
| 03-02-S279 (2) 重新整理                       | 中英文 | 同上；再重新整理一次沒有通知                               |
| 03-02-S279 (3) 空白的頁面重新整理             | 中英文 | 沒有通知                                                   |
| 03-02-S279 (4) 新帳號不能建立任務             | 中文   | 任務列表，「無權限建立任務」，同一則通知一次               |
| 03-02-S279 (5) 送出後才換人，回應是成功與失敗 | 中英文 | 空白的第一步，兩種都沒有通知與錯誤                         |
| 03-03-S448 (1) 按「儲存」                     | 中英文 | 沒有送出寫入，`revision` 不變，新檔案不見，一則通知        |
| 03-03-S448 (2) 切區塊                         | 中英文 | 照常切換，沒有通知                                         |
| 07-02-S87 (1) (2)                             | 中文   | 只剩一個頁籤，「重開剛關閉的」停用，沒有任務名稱，沒有通知 |
| 07-02-S87 (3)                                 | 中英文 | 一則通知，瀏覽器裡找不到任務名稱、檔案內容與編輯           |
| 07-02-S88 (1) (2) 登入狀態先由平台撤銷        | 中文   | 內容、檔案與三個頁籤都在；最少標記者數存成 4               |

找的地方：`localStorage`、`sessionStorage`、IndexedDB（含存著的檔案內容）、快取、網址、標題與整頁的內容。

### 畫面對照

第二步對核可圖 1、3、4，任務詳情與發布照 `ui-design.md` §版面與控制項對照的預期。1440、768、390 三種寬度，淺色與深色，中文與英文，共 84 張；另量每一張的整頁捲動寬度與文字對比。截圖不提交。

| 區塊                 | 來源                                              | 視窗寬度     | 畫面狀態                   | 預期                                     | 實際                                                                                                      | 證據                                                 | 結果                                                          |
| :------------------- | :------------------------------------------------ | :----------- | :------------------------- | :--------------------------------------- | :-------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- | :------------------------------------------------------------ |
| 進度指示             | 核可圖 1、3                                       | 1440         | 第二步                     | 五個圓點平均排開，名稱在下方             | 相同                                                                                                      | `cls-*-1440`                                         | 相符                                                          |
| 進度指示             | 核可圖 1                                          | 768 到約 814 | 第二到五步，英文、側欄展開 | 整頁不左右捲                             | 修正前 768 多 44 到 46px，800 多 12 到 14px；修正後 768、800、820、834 都是 0px，名稱換行、沒有截斷或重疊 | `scrollWidth - clientWidth`，`cls-open-en-768-light` | 相符（缺陷 1，修正後重驗）                                    |
| 進度指示             | 核可圖 1                                          | 768          | 第二到五步，中文           | 整頁不左右捲、名稱不重疊                 | 0px                                                                                                       | 同上                                                 | 相符                                                          |
| 進度指示             | 核可圖 4                                          | 390          | 第二步                     | 一列、不顯示名稱                         | 相同                                                                                                      | `cls-*-390`                                          | 相符                                                          |
| 開頭說明、檔案按鈕   | 核可圖 1、3、4                                    | 三種         | 未完成、完成               | 桌面並排，手機上下排、滿寬               | 相同                                                                                                      | `cls-*`                                              | 相符                                                          |
| 統計列               | 核可圖 1、3、4                                    | 三種         | 未完成、完成               | 停用的按鈕白底淡字                       | 共用的灰底                                                                                                | `cls-*`                                              | 已核可例外 W2、W3（維護者 2026-12-24）                        |
| 分類表               | 核可圖 1、3                                       | 1440         | 未完成、完成               | 四欄，未分類的列換底色；型別是白底小方框 | 版面相同；型別是灰底膠囊                                                                                  | `cls-half`、`cls-done`                               | 已核可例外 W17（維護者 2026-12-24）；W1 是已核可例外          |
| 分類表               | 核可圖 4                                          | 768、390     | 同上                       | 一欄一塊，下拉滿寬                       | 相同                                                                                                      | 同上                                                 | 已核可例外 W4、W17（維護者 2026-12-24）                       |
| 個資審查             | 核可圖 1、3                                       | 三種，淺色   | 沒填、已填                 | 三個選項，選中的有實心圓點               | 相同                                                                                                      | 同上                                                 | 相符                                                          |
| 個資審查             | 核可圖 1、3                                       | 三種，深色   | 沒填、已填                 | 看得出選了哪一個                         | 修正前沒選的是整顆亮白的圓；修正後沒選的是暗色的圓，選中的是亮色的圓圈加實心圓點                          | `cls-done-zh-TW-1440-dark`                           | 相符（缺陷 2，修正後重驗）                                    |
| 頁首說明             | 核可圖 3                                          | 三種         | 有未分類                   | 一句，有檔名與欄位                       | 相同                                                                                                      | `cls-open`、`cls-half`                               | 相符                                                          |
| 操作列               | 核可圖 1、`task-management/task-new#state-step2`  | 三種         | 第二步                     | 「取消」靠左，另兩顆靠右                 | 相同；停用的「下一步」是灰底                                                                              | `cls-*`                                              | 已核可例外 W3（維護者 2026-12-24）                            |
| 資料集（編輯）       | 補圖 a                                            | 1440         | 一個已匯入、一個新檔案     | 上傳區在上，已匯入的沒有預覽             | 相同                                                                                                      | `edit-*-1440`                                        | 已核可例外 W6、W14（維護者 2026-12-24）；W5、W13 是已核可例外 |
| 資料集（編輯）       | 補圖 a                                            | 768、390     | 同上                       | 檔名看得到全名                           | 檔名換行，大小在下一行                                                                                    | `edit-*`                                             | 已核可例外 W6、W16（維護者 2026-12-24）                       |
| 欄位預覽             | 補圖 a、b                                         | 三種         | 有已匯入的檔案             | 來源停用並說明；只有表格在框內捲         | 相同                                                                                                      | `edit-*`                                             | 已核可例外 W14（維護者 2026-12-24）；W7、W8、W13 是已核可例外 |
| 欄位分類（任務詳情） | 補圖 a                                            | 三種         | 一個新檔案                 | 在欄位預覽之下、任務類型之上             | 相同                                                                                                      | `edit-*`                                             | 已核可例外 W2、W9、W17（維護者 2026-12-24）                   |
| 等待說明             | 補圖 c                                            | 1440、390    | 送出中                     | 桌面靠右、手機靠左、不蓋住按鈕           | 相同                                                                                                      | `task-dataset-look.spec.ts`                          | 已核可例外 W10（維護者 2026-12-24）                           |
| 發布被擋             | 補圖 d                                            | 三種         | 60 筆缺答案                | 按鈕下方、條件清單上方，前 50 筆         | 相同                                                                                                      | `gap-*`                                              | 已核可例外 W11（維護者 2026-12-24）                           |
| 舊草稿               | 補圖 e                                            | 三種         | 沒選檔案就儲存             | 提示在上傳區之上，框變錯誤色             | 相同                                                                                                      | `old-*`                                              | 已核可例外 W12（維護者 2026-12-24）                           |
| 資料集（檢視）       | `task-management/task-detail#param-section-basic` | 三種         | 1,200 筆                   | 只有「1,200 筆」，沒有檔名               | 相同                                                                                                      | `view-*`                                             | 相符                                                          |

`COMPARE_EMAIL=… COMPARE_PASSWORD=… node scripts/compare-prototype-impl.mjs openspec/changes/dataset-classify/style-map.json --frontend http://localhost:5471`，結束碼 `0`：

```text
compare-prototype-impl: openspec/changes/dataset-classify/style-map.json, design/prototype -> http://localhost:5471
EXCEPTION W14 基本資料 編輯 1470 › 資料集標籤 [light, dark] font-size: 12px -> 13px
EXCEPTION W14 基本資料 編輯 1470 › 資料集標籤 [light] color: rgb(94 107 127) -> rgb(30 27 75)
EXCEPTION W14 基本資料 編輯 1470 › 資料集標籤 [dark] color: rgb(156 163 175) -> rgb(226 232 240)
EXCEPTION W14 基本資料 編輯 1470 › 上傳區 [light, dark] padding: 16px -> 24px
EXCEPTION W13 基本資料 編輯 1470 › 上傳區限制 [light] color: no difference
EXCEPTION W13 基本資料 編輯 1470 › 上傳區限制 [dark] color: rgb(161 161 170) -> rgb(156 163 175)
EXCEPTION W13 基本資料 編輯 1470 › 已匯入檔案列 [light, dark] padding: 10px 14px -> 8px 16px
EXCEPTION W6 基本資料 編輯 1470 › 已匯入檔案列 [light] background-color: rgb(240 253 244) -> rgb(248 250 252)
EXCEPTION W6 基本資料 編輯 1470 › 已匯入檔案列 [light] border-color: rgb(187 247 208) -> rgb(226 232 240)
EXCEPTION W6 基本資料 編輯 1470 › 已匯入檔案列 [dark] background-color: rgb(15 42 24) -> rgb(31 31 40)
EXCEPTION W6 基本資料 編輯 1470 › 已匯入檔案列 [dark] border-color: rgb(31 81 50) -> rgb(42 42 53)
EXCEPTION W14 基本資料 編輯 1470 › 欄位預覽標題 [light, dark] font-size: 12px -> 14px
EXCEPTION W14 基本資料 編輯 1470 › 欄位預覽標題 [light] color: rgb(94 107 127) -> rgb(30 27 75)
EXCEPTION W14 基本資料 編輯 1470 › 欄位預覽標題 [dark] color: rgb(161 161 170) -> rgb(226 232 240)
EXCEPTION W13 基本資料 編輯 1470 › 欄位預覽提示 [light, dark] font-size: 11px -> 12px
EXCEPTION W14 基本資料 編輯 1470 › 資料列來源列 [light, dark] font-size: 12px -> 14px
EXCEPTION W14 基本資料 編輯 1470 › 資料列來源列 [light, dark] padding: 8px 12px -> 16px
refused, not on this machine: https://fonts.googleapis.com
not compared: text content, DATA (colours that come with the task), EXCEPTION (rows of ui-design.md)
TOTAL: 9 element(s), 0 difference(s), 0 data colour(s), 17 exception(s), 0 error(s)
```

### 待維護者確認

維護者已於 2026-12-24 接受這 11 筆，畫面維持現狀，見[裁定](https://github.com/label-suite/label-suite/issues/1384#issuecomment-8013324176)；先前是主 session 2026-12-23 依維護者的概括授權[接受](https://github.com/label-suite/label-suite/issues/1200#issuecomment-7994436020)。`openspec/config.yaml` 的 `rules.ui-design` 規定這一類在維護者確認之前留在這一節；現在的狀態見下表「狀態」欄。它們不擋合併，確認單是 [#1384](https://github.com/label-suite/label-suite/issues/1384)。量測值見 `ui-design.md` 的同一張表與上面的樣式腳本。

| 編號 | 區塊                                           | 與原型的差異                                     | 量測值                                                                                         | 狀態                            |
| :--- | :--------------------------------------------- | :----------------------------------------------- | :--------------------------------------------------------------------------------------------- | :------------------------------ |
| W2   | 統計列                                         | 只有一個檔案時不出現「把這份分類套用到其他檔案」 | 不適用                                                                                         | 已核可例外（維護者 2026-12-24） |
| W3   | 統計列與操作列的停用按鈕                       | 白底淡字與淡綠底，改成共用的灰底                 | 底 `--color-border-muted`、字 `--color-ink-muted`                                              | 已核可例外（維護者 2026-12-24） |
| W4   | 分類表                                         | 768 用手機的排法                                 | 容器不滿 640px 時換排法                                                                        | 已核可例外（維護者 2026-12-24） |
| W6   | 已匯入檔案列                                   | 綠底綠框改成灰底，寫「已匯入」                   | 底 `--color-slate-50`、框 `--color-border`                                                     | 已核可例外（維護者 2026-12-24） |
| W9   | 欄位分類（任務詳情）                           | 多一個區塊                                       | 不適用                                                                                         | 已核可例外（維護者 2026-12-24） |
| W10  | 等待說明                                       | 多一句                                           | 不適用                                                                                         | 已核可例外（維護者 2026-12-24） |
| W11  | 發布被擋                                       | 多一塊紅色說明                                   | 底 `--color-error-bg`、框 `--color-error-border`                                               | 已核可例外（維護者 2026-12-24） |
| W12  | 舊草稿                                         | 多一則提示                                       | 不適用                                                                                         | 已核可例外（維護者 2026-12-24） |
| W14  | 資料集標籤、上傳區、欄位預覽標題、資料列來源列 | 字級與內距照新增任務                             | 標籤 12px → 13px；標題 12px → 14px；上傳區內距 16px → 24px；來源列 12px、8px 12px → 14px、16px | 已核可例外（維護者 2026-12-24） |
| W16  | 資料集檔案列（任務詳情）                       | 清單不滿 640px 時檔名換行                        | 640px                                                                                          | 已核可例外（維護者 2026-12-24） |
| W17  | 分類表的型別標記                               | 白底小方框改成灰底膠囊                           | 圓角 4px → 膠囊                                                                                | 已核可例外（維護者 2026-12-24） |

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 結果 |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 後端的一份複本只改三個 JSON 設定檔，加上虛構的大分類、輸出類型與需要三個輸入欄位的輸入類型，程式不動。瀏覽器走完五步並建立任務，再追加一個檔案儲存：10 筆變成 16 筆，抽樣筆數照虛構的比例預填 5。平台那一半另有 `test_task_dataset_update_kinds.py`                                                                                                                                                                                                            | 通過 |
| 6 測試集答案不外露 | 12 種身分在草稿、換檔後、試標中、等待 IAA、正式標記中與已完成，各呼叫每一個 `GET`（Google 授權除外）；4,119 個回應的標頭與本文都找不到受保護的值、欄名、審查結果與依據、文件。檔名與大小只出現在專案負責人的 `getTaskDataset`。伺服器的 `DEBUG` 紀錄與稽核表也沒有。瀏覽器：建立與換檔之後，六個分頁、設定的每一區、標記預覽、儲存空間（含檔案內容）、主控台與收到的回應都找不到；審核員、標記員與沒有角色的人各走任務列表、任務詳情、設定與標記清單，也找不到 | 通過 |

### DoD

| 項目                                  | 結果                         | 證據                                                                                                                                            |
| :------------------------------------ | :--------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------- |
| 每個 Scenario、覆蓋表、Decision Table | 見結論                       | 見上                                                                                                                                            |
| 畫面對照                              | 通過                         | 見上                                                                                                                                            |
| 後端整套，SQLite 與 PostgreSQL        | 由 CI 證明                   | [51336645215](https://github.com/label-suite/label-suite/actions/runs/51336645215)（`764b0b0fe`）的 `backend-sqlite`、`backend-postgres` 各四份 |
| 前端測試、型別、lint、建置            | 由 CI 證明                   | 同一次的 `frontend`                                                                                                                             |
| E2E 整套                              | 由 CI 證明                   | 同一次的 `e2e (1)` 到 `(4)`、`e2e (matrix)`、`compose`                                                                                          |
| migration 往返                        | 不適用                       | 本單沒有新的 revision；既有的往返測試在同一次 CI                                                                                                |
| 契約零差異                            | 由 CI 證明                   | 同一次的 `api-contract`                                                                                                                         |
| 規格、文件站、格式、scripts           | 由 CI 證明                   | 同一次的 `specs`、`docs-site`、`format`、`scripts-tests`；`openspec validate dataset-classify --strict` 通過                                    |
| macOS 的 `hooks`                      | 沒有執行                     | 同一次取消，沒有分到機器                                                                                                                        |
| 接近上限的量測                        | 後端開發者量測，驗收沒有重跑 | `tasks.md` 12.2：兩層的寫入鎖、讀取與儲存都在上限內                                                                                             |

上面那一次的整體結果顯示失敗，只因為 macOS 的 `hooks` 被取消。之後併入 `main`、歸檔並修正兩個缺陷，最後一次推送 `fd8c8e517` 的 CI 是 [51351556912](https://github.com/label-suite/label-suite/actions/runs/51351556912)；寫這份報告時它還在排隊，由主 session 在合併前確認。

### 人工驗收步驟（留作紀錄）

1. **啟動**（SQLite，不設 `DATABASE_URL`）。開兩個終端機：
   - 後端，在 `backend/`：`uv sync`，`SQLITE_PATH=./acceptance.db uv run alembic upgrade head`，再執行 `SQLITE_PATH=./acceptance.db UPLOAD_STORAGE_ROOT=./acceptance-uploads CORS_ALLOWED_ORIGINS=http://localhost:5173 CELERY_TASK_ALWAYS_EAGER=true uv run uvicorn app.main:create_app --factory --port 8000`
   - 前端，在根目錄：`VITE_API_BASE_URL=http://localhost:8000 pnpm --filter frontend dev`
   - 後端 `http://localhost:8000`，前端 `http://localhost:5173`
2. **用什麼身分登入**：在 `backend/` 替負責人、審核員、標記員各執行一次 `echo '<自訂密碼>' | SQLITE_PATH=./acceptance.db PYTHONPATH=. uv run python ../e2e/shared/account_db.py add --email leader@example.com --name 負責人`，換掉 Email 與姓名；密碼至少 8 個字，有大小寫字母與數字
3. **準備檔案**：兩個 JSON，內容自己編，每筆有 `id`、`text`、`meta`（物件）、`gold_label`、`split`、`note`；`a.json` 6 筆、`b.json` 4 筆，`split` 只用 `train` 與 `test`
4. **新增任務**：以負責人登入，任務管理 › 新增任務
   - 填第一步、上傳兩個檔案，按「下一步」：到「欄位分類」，步驟共五個，每一欄都是「請選擇」，頁首寫「a.json 的「id」還沒有分類…」
   - `text` 的三種受保護點不下去，下方寫「這一欄有用途，只能是可公開。」
   - `gold_label` 選標準答案、`split` 選資料切分，按「其餘都標成「個資或其他」」：只有還沒選、沒有用途的欄位改變
   - 選審查結果、寫依據，按「把這份分類套用到其他檔案」：先問一次；確認後 `b.json` 的審查仍是空的
   - 按 F5 並選繼續：停在「欄位分類」，選過的都在
   - 走到最後按「建立任務」：到任務詳情，總筆數 10
5. **換檔**：設定 › 基本資料 › 編輯
   - 看得到檔名與大小；已匯入的沒有預覽；資料列來源不能換，下方寫原因
   - 追加欄位相同的檔案、完成分類，按「儲存」：先問影響，確認後合計筆數增加
   - 移除全部檔案再按「儲存」：寫「至少要有一個資料集。」
6. **刻意要試的失敗路徑**
   - 把審核員、標記員加進任務。審核員打開設定：沒有檔名、沒有「編輯」；標記員打開同一個網址：沒有權限的畫面
   - `split` 放一個 `holdout`：寫有 1 筆的值不是訓練、驗證或測試，「下一步」不能點
   - 測試那幾筆不填答案，按「新增試標回合 R1」：卡片寫是第幾個檔案的第幾筆；兼任標記員的負責人只看到總數
   - 某一筆有兩個同名的欄位：按「建立任務」後停在第五步，寫檔名與第幾筆，已填的內容都在
   - 分頁甲填到一半，分頁乙登出並換另一個帳號登入，回到甲按「建立任務」：停在空白的第一步，寫「已改用另一個帳號登入。上一個帳號還沒送出的內容已經清掉。」
7. **收尾**：兩個終端機各按 Ctrl-C。`backend/acceptance.db` 與 `backend/acceptance-uploads` 是這次建的，不要了再手動移除

### 缺陷

1. **新增任務在 768 到約 814 寬、英文、側欄展開時整頁左右捲**（Medium）
   - 對應：`ui-design.md` §寬度、深色、長字與大量欄位「整頁不左右捲」；進度指示的對照列
   - 預期／實際：整頁捲動寬度等於視窗寬度／768 多 44 到 46px，800 多 12 到 14px。第五步的名稱「Guidelines」超出畫面。五個名稱都不換行，加上連接線的最小寬度，放不進內容區
   - 重現：英文介面、視窗 768 × 1024、側欄展開，新增任務第二到第五步，讀 `document.documentElement.scrollWidth - clientWidth`
   - 負責角色：`frontend-developer`（`task-new/step-indicator.tsx`）
   - 修正：`f641746b9`，名稱依可用寬度換行
   - 重驗：通過。英文、側欄展開，五個步驟在 768、800、820、834 都是 0px；五個圓點在同一列，名稱沒有截斷或重疊。中文同樣四種寬度，加上兩種語言的 1440 與 390，也都是 0px
2. **深色主題的「審查結果」看不出選了哪一個**（Medium）
   - 對應：03-02-S259；核可圖 1 的選中樣式
   - 預期／實際：選中的比較明顯／沒選的是整顆亮白的圓，選中的比較暗。這是瀏覽器原生的單選鈕，頁面沒有宣告深色的 `color-scheme`。這一欄是建立者對個資的聲明，選錯會照存
   - 重現：深色主題，新增任務第二步，選任何一個審查結果
   - 負責角色：`frontend-developer`（`dataset-classification/privacy-review-form.tsx`）
   - 修正：`f641746b9`；同一種問題在審核名冊、修訂紀錄與對話串開關也有，`501a61a77` 一起修
   - 重驗：通過。單選鈕的 `color-scheme` 在淺色是 `normal`、深色是 `dark`，兩種主題都看得出選了哪一個，有焦點時也是。另外三處在深色各看過勾選與沒勾選，都分得出來

### 觀察

- 平台以自己數的總筆數拒絕抽樣筆數（`samplingValue` 的 `out_of_range`）時，回應沒有那個筆數，畫面寫的是這一頁算的總筆數。要改得先改契約；主 session 2026-12-23 決定本單照現況
- 淺色的兩處文字對比略低於 4.5：進度指示目前那一步的數字 4.47，選中檔案按鈕的「…審查完成」4.49。顏色都是核可圖指定的 token，不在本單改
- 任務詳情在 768 寬時，上傳區的「UTF-8」會在連字號處斷行

### 待處理

無
