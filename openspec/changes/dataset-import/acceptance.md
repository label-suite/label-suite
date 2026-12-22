## 驗收：dataset-import

結論：**通過**

280 個情境都有證據，大檔案的量測在上限內。找到的缺陷都已修好並重驗，獨立審查的修正也重驗過。判定的程式是 `87c2c4039`，之後到 `fa5a5963a` 只改了文件、帳本與量測腳本。

合併前還要做的都不在本單的程式裡：再併一次 `main`、`main` 的比對工具修好（PR #1291）、最後一輪 CI 全綠，見 DoD。

驗收分三輪：`3f0882ce`、`52cc08e6`、`87c2c4039`。下面的實測 A 每一輪都在兩種資料庫整套重跑；第三輪另外驗了設定裡每一層的鍵、紀錄外面有大量欄位名稱，以及 Lite 層改用 WAL。證據有三種：

- **自動測試**：各列寫檔名，由 PR #1275 的 CI 在 SQLite 與 PostgreSQL 各跑一次。本機很忙，沒有重跑整套
- **實測 A**：起真的服務，用 Email 與密碼登入，以 HTTP 送編造的資料，再直接讀資料庫、檔案與紀錄。SQLite 與 PostgreSQL 16 各 63 項，全部成立，兩邊的回應碼、欄位與筆數逐行相同；另有大小與被拒絕的欄位 30 項、設定的鍵與大量名稱 9 項、失敗注入 6 項，在兩種資料庫也都成立
- **瀏覽器**：真的前端接上面的 SQLite 服務，看專案負責人、審核員與標記員三種人

為了確認測試抓得到錯，另外在記憶體裡把行為改壞再跑（沒有改檔案）：讓兼任標記員的負責人看到位置，05-03-S61 失敗；讓三個匯入同時讀檔，補的那一則失敗。失敗後不刪檔案，05-03-S52 的 24 種有 22 種失敗；發布時不管缺不缺答案，7 則失敗；摘要用固定的隨機值，3 則失敗。把答案的欄名寫進紀錄，外露掃描的 7 則全部失敗（沒改時 7 則都通過）。

### Scenario 結果

280 個情境，全部通過。其中 51 個主要由部署設定與分層檢查證明，44 個另外做過實測。

| 規格                      | Scenario                                                 | 對應的規格書驗收標準 | 證據                                                                                                                                                      | 結果 |
| :------------------------ | :------------------------------------------------------- | :------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| backend-code-boundaries   | 一般程式碰受保護的模型時檢查失敗                         | —                    | `test_layer_boundaries.py`                                                                                                                                | 通過 |
| backend-code-boundaries   | 一般程式用計分的讀取時檢查失敗                           | —                    | `test_layer_boundaries.py`                                                                                                                                | 通過 |
| backend-code-boundaries   | 一個模組的 router import 另一個模組的 service 時檢查失敗 | —                    | `test_layer_boundaries.py`                                                                                                                                | 通過 |
| backend-code-boundaries   | 組裝點 import 多個模組不違反獨立性                       | —                    | `test_layer_boundaries.py`                                                                                                                                | 通過 |
| backend-code-boundaries   | 放行只涵蓋操作紀錄讀操作者名稱那一條                     | —                    | `test_module_independence_exemption.py`                                                                                                                   | 通過 |
| backend-code-boundaries   | 放行以外的跨模組 import 仍失敗                           | —                    | `test_module_independence_exemption.py`                                                                                                                   | 通過 |
| backend-code-boundaries   | 任務只能經資料集的公開介面使用它                         | —                    | `test_module_independence_exemption.py`                                                                                                                   | 通過 |
| backend-code-boundaries   | 放行項沒有註解時測試失敗                                 | —                    | `test_contract_exemptions.py`                                                                                                                             | 通過 |
| backend-code-boundaries   | 單行陣列的放行項使測試失敗                               | —                    | `test_contract_exemptions.py`                                                                                                                             | 通過 |
| backend-code-boundaries   | 註解沒有來源時測試失敗                                   | —                    | `test_contract_exemptions.py`                                                                                                                             | 通過 |
| backend-code-boundaries   | 註解同時有理由與來源時通過                               | —                    | `test_contract_exemptions.py`                                                                                                                             | 通過 |
| backend-code-boundaries   | 契約關閉過期警示時測試失敗                               | —                    | `test_contract_exemptions.py`                                                                                                                             | 通過 |
| backend-code-boundaries   | 過期的放行項使分層檢查失敗                               | —                    | `test_contract_exemptions.py`                                                                                                                             | 通過 |
| backend-code-boundaries   | 既有設定沒有任何豁免                                     | —                    | `test_contract_exemptions.py`                                                                                                                             | 通過 |
| backend-code-boundaries   | 既有設定只有一條豁免                                     | —                    | `test_contract_exemptions.py`                                                                                                                             | 通過 |
| backend-code-boundaries   | 契約名稱集合                                             | —                    | `test_layer_boundaries.py`                                                                                                                                | 通過 |
| backend-code-boundaries   | 乾淨的樣本樹通過全部契約                                 | —                    | `test_layer_boundaries.py`                                                                                                                                | 通過 |
| backend-code-boundaries   | 刪一條契約同時加一條時測試失敗                           | —                    | `test_layer_boundaries.py`                                                                                                                                | 通過 |
| backend-code-boundaries   | 每條新契約都有會失敗的樣本                               | —                    | `test_layer_boundaries.py`                                                                                                                                | 通過 |
| ci-quality-gates          | 資料集的部署設定錯誤時 CI 失敗                           | —                    | `ci-workflow.test.mjs`                                                                                                                                    | 通過 |
| ci-quality-gates          | 展開正式層時提供摘要密鑰                                 | —                    | `ci-workflow.test.mjs`                                                                                                                                    | 通過 |
| container-runtime         | 正式層編排缺摘要密鑰時拒絕啟動                           | —                    | `ci-workflow.test.mjs`                                                                                                                                    | 通過 |
| container-runtime         | Lite 層的摘要密鑰跟著資料 volume                         | —                    | 升級演練 Lite：新的容器配同一份 volume，重送得到 `200` 與原任務；CI `compose`（起服務前的編排檢查）確認只有 `backend` 的設定有這個變數，Lite 沒設時是空的 | 通過 |
| container-runtime         | 範例檔說明摘要密鑰                                       | —                    | `ci-workflow.test.mjs`                                                                                                                                    | 通過 |
| container-runtime         | 接近上限的建立請求通過入口                               | —                    | 「大檔案量測」：合計 400 MB 的請求從公開入口送出，兩種部署都是 `201`（51.9 秒、61.5 秒）                                                                  | 通過 |
| container-runtime         | 其他路徑的上限沒有放寬                                   | —                    | `ci-workflow.test.mjs`；實測 A（真的 nginx）                                                                                                              | 通過 |
| container-runtime         | 資料庫以精簡的紀錄設定啟動                               | —                    | CI `compose` 起正式層後跑 `check-dataset-db-log.sh`                                                                                                       | 通過 |
| container-runtime         | 正式層編排缺 AUTH_SECRET 時拒絕啟動                      | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| container-runtime         | 正式層編排缺資料庫密碼時拒絕啟動                         | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| container-runtime         | 缺資料庫密碼時正式層編排檔無法解析                       | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| container-runtime         | 正式層編排以 PostgreSQL 起服務並通過健康檢查             | —                    | CI `compose`；升級演練正式層                                                                                                                              | 通過 |
| container-runtime         | 兩層宣告同一組子網段與前端位址                           | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| container-runtime         | 子網段在 Docker 預設位址池之外                           | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| container-runtime         | Lite 層的 worker 與後端掛同一個 volume                   | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| container-runtime         | 正式層的 worker 不掛 Lite 的 volume                      | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| container-runtime         | 兩層的 scheduler 掛專用 volume                           | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| container-runtime         | 重啟後排程狀態保留                                       | —                    | 本單只多了前提裡的一個變數；CI `compose`（起服務前的編排檢查）確認具名 volume 仍在，保留的行為沿用 `daily-scheduler` 的歸檔驗收，這次沒有重跑             | 通過 |
| database-migration        | 升到最新後有五張資料集表且沒有資料                       | —                    | `test_dataset_schema.py`                                                                                                                                  | 通過 |
| database-migration        | 沒有資料集時可以還原與再升級                             | —                    | `test_dataset_migration.py`；實測 A                                                                                                                       | 通過 |
| database-migration        | 有資料集時停止降級                                       | —                    | `test_dataset_migration.py`；實測 A                                                                                                                       | 通過 |
| database-migration        | 資料集的表擋下不合法的值                                 | —                    | `test_dataset_schema.py`                                                                                                                                  | 通過 |
| database-migration        | Lite 層清掉替身的回合                                    | —                    | `test_dataset_migration.py`                                                                                                                               | 通過 |
| database-migration        | 有認不出來的回合時停止升級                               | —                    | `test_dataset_migration.py`                                                                                                                               | 通過 |
| database-migration        | 正式層有回合時停止升級                                   | —                    | `test_dataset_migration.py`                                                                                                                               | 通過 |
| database-migration        | 既有的任務升級後指向自己的發布週期                       | —                    | `test_task_current_cycle_migration.py`                                                                                                                    | 通過 |
| database-migration        | 有資料時也能還原與再升級                                 | —                    | `test_task_current_cycle_migration.py`                                                                                                                    | 通過 |
| database-migration        | 指不到不存在的發布週期                                   | —                    | `test_task_current_cycle_migration.py`                                                                                                                    | 通過 |
| database-migration        | 升到最新後有九張標記作業表且沒有資料                     | —                    | `test_annotation_work_schema.py`                                                                                                                          | 通過 |
| database-migration        | 九張表的約束名稱在兩種資料庫相同                         | —                    | `test_annotation_work_schema.py`                                                                                                                          | 通過 |
| database-migration        | 九張表在兩種資料庫都能升級也能還原                       | —                    | `test_annotation_work_migration.py`                                                                                                                       | 通過 |
| database-migration        | 一個指派名額至多一份沒有作廢的標記紀錄                   | —                    | `test_annotation_work_schema.py`                                                                                                                          | 通過 |
| database-migration        | 一個任務至多一個未關閉的發布週期                         | —                    | `test_annotation_work_schema.py`                                                                                                                          | 通過 |
| database-migration        | 九張表擋下不合法的值                                     | —                    | `test_annotation_work_checks.py`、`test_annotation_work_schema.py`                                                                                        | 通過 |
| database-migration        | 升到最新後有試標 IAA 結果表且沒有資料                    | —                    | `test_trial_iaa_result_migration.py`                                                                                                                      | 通過 |
| database-migration        | 試標 IAA 結果表的約束名稱在兩種資料庫相同                | —                    | `test_trial_iaa_result_migration.py`、`test_trial_iaa_result_model.py`                                                                                    | 通過 |
| database-migration        | 有結果時也能還原與再升級                                 | —                    | `test_trial_iaa_result_migration.py`                                                                                                                      | 通過 |
| database-migration        | 結果表擋下不合法的值                                     | —                    | `test_trial_iaa_result_migration.py`                                                                                                                      | 通過 |
| database-migration        | 刪除試標回合時一併刪除結果                               | —                    | `test_trial_iaa_result_migration.py`                                                                                                                      | 通過 |
| dataset-ingestion         | 每一筆資料追溯得到來源                                   | 05-03-S01            | `test_importing.py`                                                                                                                                       | 通過 |
| dataset-ingestion         | 跨批次的相同內容不算重複                                 | 05-03-S04            | `test_importing.py`                                                                                                                                       | 通過 |
| dataset-ingestion         | 略過的紀錄不影響行序                                     | 05-03-S66            | `test_importing.py`                                                                                                                                       | 通過 |
| dataset-ingestion         | 同批次同行序拒絕重複                                     | 05-03-S02            | `test_dataset_schema.py`                                                                                                                                  | 通過 |
| dataset-ingestion         | 同版本同來源順序拒絕重複                                 | 05-03-S03            | `test_dataset_schema.py`                                                                                                                                  | 通過 |
| dataset-ingestion         | 共用的案例兩邊結果相同                                   | —                    | `test_reading_cases.py`、前端 `reading-cases.test.ts`，讀同一份 `dataset_reading_cases.json`                                                              | 通過 |
| dataset-ingestion         | 只有平台會擋的案例                                       | —                    | 同上                                                                                                                                                      | 通過 |
| dataset-ingestion         | 新的案例只加一處                                         | —                    | 同上                                                                                                                                                      | 通過 |
| dataset-ingestion         | 來源以外的答案沒有被存下來                               | —                    | `test_importing.py`                                                                                                                                       | 通過 |
| dataset-ingestion         | 讀不了的紀錄整次拒絕                                     | 03-02-S265           | `test_task_create_dataset_errors.py`                                                                                                                      | 通過 |
| dataset-ingestion         | 紀錄外面的物件有同名欄位                                 | 03-02-S265           | `test_task_create_dataset_errors.py`；實測 A（六種寫法）                                                                                                  | 通過 |
| dataset-ingestion         | 紀錄外面的物件有大量欄位                                 | —                    | `test_task_create_dataset_limits.py`、`test_record_reader_limits.py`；實測 A（20 萬個名稱、最前面的再寫一次、一個超過 1 MB）                              | 通過 |
| dataset-ingestion         | 檔案本身讀不了                                           | —                    | `test_import_refusals.py`、`test_task_create_dataset_errors.py`                                                                                           | 通過 |
| dataset-ingestion         | 一行一筆的某一行壞掉                                     | —                    | `test_reading_cases.py`                                                                                                                                   | 通過 |
| dataset-ingestion         | 問題很多時只列前幾筆                                     | —                    | `test_import_refusals.py`                                                                                                                                 | 通過 |
| dataset-ingestion         | 繞過畫面也不能超過上限                                   | 03-02-S264           | `test_task_create_dataset_limits.py`                                                                                                                      | 通過 |
| dataset-ingestion         | 合計少於兩筆                                             | —                    | `test_import_refusals.py`                                                                                                                                 | 通過 |
| dataset-ingestion         | 二十萬筆的匯入在時限內完成                               | —                    | 「大檔案量測」：371 MB，39.7 秒與 59.0 秒；記憶體 197 MB 與 175 MB                                                                                        | 通過 |
| dataset-ingestion         | 匯入時別人照常用                                         | —                    | 「大檔案量測」：期間每一次讀取都是 `200`；實測 A 另有寫入與登入，全部成立                                                                                 | 通過 |
| dataset-ingestion         | 第三個匯入排隊                                           | —                    | `test_import_queue.py`（驗收補的：兩個讀到一半時第三個沒有開始，放行後三個都成立；把上限改成 3 會失敗）；完整請求的時間見「大檔案量測」                   | 通過 |
| dataset-ingestion         | 零筆可接受的檔案仍成一批                                 | 05-03-S19            | `test_importing.py`；實測 A                                                                                                                               | 通過 |
| dataset-ingestion         | 空的檔案也要有個資審查                                   | 05-03-S65            | `test_task_create_dataset_errors.py`                                                                                                                      | 通過 |
| dataset-ingestion         | 切分只收三個值                                           | 05-03-S17            | `test_import_refusals.py`；實測 A                                                                                                                         | 通過 |
| dataset-ingestion         | 英文的切分寫法視為同義                                   | 05-03-S50            | `test_importing.py`                                                                                                                                       | 通過 |
| dataset-ingestion         | 切分是空白的紀錄照常匯入                                 | 05-03-S59            | `test_importing.py`                                                                                                                                       | 通過 |
| dataset-ingestion         | 四個選項各自存到對的位置                                 | 05-03-S49            | `test_classification.py`；實測 A（讀資料庫）                                                                                                              | 通過 |
| dataset-ingestion         | 不得用欄名猜受保護欄位                                   | 05-03-S11            | `test_classification.py`                                                                                                                                  | 通過 |
| dataset-ingestion         | 受保護非答案的位置不得存答案                             | 05-03-S21            | `test_classification.py`                                                                                                                                  | 通過 |
| dataset-ingestion         | 受保護非答案的鍵名取自分類清單                           | 05-03-S26            | `test_classification.py`                                                                                                                                  | 通過 |
| dataset-ingestion         | 公開的部分只有允許清單                                   | 05-03-S12            | `test_classification.py`                                                                                                                                  | 通過 |
| dataset-ingestion         | 受保護紀錄恰好一筆                                       | 05-03-S14            | `test_importing.py`                                                                                                                                       | 通過 |
| dataset-ingestion         | 沒有答案時那一格可以是空的                               | 05-03-S15            | `test_importing.py`                                                                                                                                       | 通過 |
| dataset-ingestion         | 分類不完整或互相矛盾                                     | —                    | `test_task_create_dataset_errors.py`、`test_classification.py`                                                                                            | 通過 |
| dataset-ingestion         | 有用途的欄位標成受保護                                   | —                    | `test_task_create_dataset_errors.py`、`test_classification.py`；實測 A                                                                                    | 通過 |
| dataset-ingestion         | 有用途的欄位不在檔案裡                                   | —                    | `test_task_create_dataset_errors.py`                                                                                                                      | 通過 |
| dataset-ingestion         | 零筆的檔案不檢查有用途的欄位                             | —                    | `test_task_create_dataset_errors.py`                                                                                                                      | 通過 |
| dataset-ingestion         | 輸入或背景有缺值                                         | —                    | `test_import_refusals.py`                                                                                                                                 | 通過 |
| dataset-ingestion         | 個資審查記下誰與什麼時候                                 | 05-03-S53            | `test_task_create_dataset.py`                                                                                                                             | 通過 |
| dataset-ingestion         | 審查不完整或矛盾                                         | —                    | `test_task_create_dataset_errors.py`、`test_classification.py`                                                                                            | 通過 |
| dataset-ingestion         | 新的輸出類型不改匯入                                     | —                    | `test_importing.py`；實測 A（六種輸出設定，存下的內容相同）                                                                                               | 通過 |
| dataset-ingestion         | 結果不明時留下的檔案隔天清掉                             | —                    | `test_orphan_files.py`；實測 A（真的跑每日工作）                                                                                                          | 通過 |
| dataset-ingestion         | 還在建立中的檔案不刪                                     | —                    | `test_orphan_files.py`；實測 A                                                                                                                            | 通過 |
| dataset-ingestion         | 清理的紀錄不含檔案資訊                                   | —                    | `test_orphan_files.py`、`test_dataset_leak_scan.py`                                                                                                       | 通過 |
| dataset-item-source       | 任務只能綁已定版的版本                                   | 05-03-S41            | `test_bound_dataset_source.py`                                                                                                                            | 通過 |
| dataset-item-source       | 回合指向真實的版本與項目                                 | —                    | `test_bound_dataset_source.py`；實測 A                                                                                                                    | 通過 |
| dataset-item-source       | 測試集沒答案就擋下發布                                   | 05-03-S20            | `test_task_publication_answer_gaps.py`                                                                                                                    | 通過 |
| dataset-item-source       | 怎樣算沒有答案                                           | 05-03-S62            | `test_task_publication_answer_gaps.py`                                                                                                                    | 通過 |
| dataset-item-source       | 已用試標顯示成分數                                       | 03-03-S18            | `test_bound_dataset_source.py`、`task-dataset-totals.spec.ts`、`task-detail.spec.ts`；實測 A、瀏覽器                                                      | 通過 |
| dataset-item-source       | 草稿任務的概覽                                           | 03-03-S56            | `task-dataset-totals.spec.ts`、`task-detail.spec.ts`                                                                                                      | 通過 |
| dataset-item-source       | 樣本池顯示三段摘要                                       | 03-03-S68            | `task-dataset-totals.spec.ts`                                                                                                                             | 通過 |
| dataset-item-source       | 抽樣讀不到答案                                           | 03-03-S274           | `test_task_publication_isolation.py`                                                                                                                      | 通過 |
| dataset-item-source       | 清單不帶測試集標記                                       | 03-03-S275           | `test_task_publication_isolation.py`                                                                                                                      | 通過 |
| dataset-item-source       | 來源的介面多給東西時測試失敗                             | —                    | `test_dataset_sources.py`                                                                                                                                 | 通過 |
| dataset-item-source       | 沒有來源時不能發布                                       | —                    | `test_bound_dataset_source.py`、`test_task_overview.py`；實測 A                                                                                           | 通過 |
| dataset-item-source       | 資料集還沒準備好                                         | —                    | `test_task_overview.py`、`test_task_publication_answer_gaps.py`、`test_task_publication_refused.py`                                                       | 通過 |
| dataset-lineage           | 來源資訊只有專案負責人讀得到                             | 05-03-S58            | `test_task_dataset_lineage.py`；實測 A                                                                                                                    | 通過 |
| dataset-lineage           | 那一格被關掉                                             | —                    | `test_task_dataset_lineage.py`、`task-members-access.spec.ts`、`task-settings-access.spec.ts`                                                             | 通過 |
| dataset-lineage           | 未登入或找不到任務                                       | —                    | `test_task_dataset_lineage.py`；實測 A                                                                                                                    | 通過 |
| dataset-lineage           | 帶兩個來源檔的任務                                       | —                    | `test_task_dataset_lineage.py`；實測 A                                                                                                                    | 通過 |
| dataset-lineage           | 沒有資料集的任務                                         | —                    | `test_bound_dataset_source.py`、`test_task_dataset_lineage.py`；實測 A                                                                                    | 通過 |
| dataset-lineage           | 相同檔案的兩個任務                                       | —                    | `test_task_dataset_lineage.py`                                                                                                                            | 通過 |
| dataset-lineage           | 檔名對專案負責人也不說                                   | —                    | `test_task_dataset_lineage.py`                                                                                                                            | 通過 |
| dataset-lineage           | 換過版本之後看不到舊版本                                 | —                    | `test_task_dataset_lineage.py`                                                                                                                            | 通過 |
| dataset-protected-content | 受保護的內容沒有角色讀得到                               | 05-03-S54            | `test_dataset_leak_scan.py`；實測 A                                                                                                                       | 通過 |
| dataset-protected-content | 新增的端點自動受檢                                       | —                    | `test_dataset_leak_scan.py`                                                                                                                               | 通過 |
| dataset-protected-content | 公開的部分不含四樣                                       | 05-03-S13            | `test_dataset_leak_scan.py`                                                                                                                               | 通過 |
| dataset-protected-content | 標記員讀不到答案                                         | 05-03-S22            | `test_dataset_leak_scan.py`；實測 A、瀏覽器                                                                                                               | 通過 |
| dataset-protected-content | 不得因部署方式降低保護                                   | 05-03-S48            | `test_dataset_leak_scan.py`；實測 A                                                                                                                       | 通過 |
| dataset-protected-content | 匯入後預覽不得再讀受限來源                               | 05-03-S27            | `test_dataset_leak_scan.py`                                                                                                                               | 通過 |
| dataset-protected-content | 答案只有計分程序讀得到                                   | 05-03-S24            | `test_scoring_access.py`                                                                                                                                  | 通過 |
| dataset-protected-content | 受保護非答案的值分開授權                                 | 05-03-S25            | `test_scoring_access.py`                                                                                                                                  | 通過 |
| dataset-protected-content | 正式程式沒有任何計分授權                                 | —                    | `test_scoring_access.py`                                                                                                                                  | 通過 |
| dataset-protected-content | 答案摘要不得反推                                         | 05-03-S16            | `test_digests.py`                                                                                                                                         | 通過 |
| dataset-protected-content | 來源摘要碼試不出答案                                     | 05-03-S63            | `test_digests.py`                                                                                                                                         | 通過 |
| dataset-protected-content | 經由平台也試不出答案                                     | —                    | `test_task_dataset_lineage.py`                                                                                                                            | 通過 |
| dataset-protected-content | 同一個版本裡也試不出答案                                 | —                    | `test_drafts.py`                                                                                                                                          | 通過 |
| dataset-protected-content | 答案也不得留在標記員看不到的地方                         | 05-03-S23            | `test_dataset_leak_scan.py`；實測 A（中文記號）                                                                                                           | 通過 |
| dataset-protected-content | 個資審查不寫進系統紀錄檔                                 | 05-03-S55            | `test_dataset_leak_scan.py`；實測 A（中文記號）                                                                                                           | 通過 |
| dataset-protected-content | 紀錄與副本不含受保護的內容與名稱                         | 05-03-S57            | `test_dataset_leak_scan.py`；實測 A（中文記號）                                                                                                           | 通過 |
| dataset-protected-content | 寫入失敗時資料庫紀錄沒有內容                             | —                    | CI `compose` 起正式層後跑 `check-dataset-db-log.sh`；腳本自己的測試 `check-dataset-db-log.test.mjs`                                                       | 通過 |
| dataset-version           | 分類不完整不得定版                                       | 05-03-S08            | `test_sealing.py`                                                                                                                                         | 通過 |
| dataset-version           | 分類重疊不得定版                                         | 05-03-S09            | `test_sealing.py`                                                                                                                                         | 通過 |
| dataset-version           | 個資審查未完成不得定版                                   | 05-03-S10            | `test_sealing.py`                                                                                                                                         | 通過 |
| dataset-version           | 快照不完整不得定版                                       | —                    | `test_sealing.py`                                                                                                                                         | 通過 |
| dataset-version           | 定版四樣一起成立                                         | 05-03-S32            | `test_sealing.py`                                                                                                                                         | 通過 |
| dataset-version           | 定版失敗完全回滾                                         | 05-03-S33            | `test_sealing.py`                                                                                                                                         | 通過 |
| dataset-version           | 定版不讀含答案的原始資料                                 | 05-03-S34            | `test_sealing.py`                                                                                                                                         | 通過 |
| dataset-version           | 重試得到同樣的結果                                       | 05-03-S35            | `test_sealing.py`                                                                                                                                         | 通過 |
| dataset-version           | 並行定版不重複發布                                       | 05-03-S36            | `test_sealing.py`                                                                                                                                         | 通過 |
| dataset-version           | 相同內容的兩個版本摘要不同                               | —                    | `test_sealing.py`                                                                                                                                         | 通過 |
| dataset-version           | 已定版不得原地改                                         | 05-03-S37            | `test_sealed_immutable.py`；實測 A（直接改資料庫 11 種）                                                                                                  | 通過 |
| dataset-version           | 已定版不得回到草稿                                       | 05-03-S39            | `test_sealed_immutable.py`；實測 A                                                                                                                        | 通過 |
| dataset-version           | 改內容要建後繼版本                                       | 05-03-S38            | `test_drafts.py`                                                                                                                                          | 通過 |
| dataset-version           | 父版本只記錄版本來源                                     | 05-03-S07            | `test_drafts.py`                                                                                                                                          | 通過 |
| dataset-version           | 既有版本不因後繼版本改變                                 | 05-03-S40            | `test_drafts.py`                                                                                                                                          | 通過 |
| dataset-version           | 父版本不得跨資料集                                       | 05-03-S05            | `test_dataset_schema.py`、`test_drafts.py`                                                                                                                | 通過 |
| dataset-version           | 父版本不得形成循環                                       | 05-03-S06            | `test_drafts.py`                                                                                                                                          | 通過 |
| dataset-version           | 版本號要遞增                                             | —                    | `test_dataset_schema.py`                                                                                                                                  | 通過 |
| dataset-version           | 第二個草稿被拒絕                                         | 05-03-S18            | `test_draft_races.py`                                                                                                                                     | 通過 |
| dataset-version           | 草稿改分類只允許一個方向                                 | 05-03-S28            | `test_drafts.py`                                                                                                                                          | 通過 |
| dataset-version           | 受保護改公開被拒絕                                       | 05-03-S29            | `test_drafts.py`                                                                                                                                          | 通過 |
| dataset-version           | 未分類欄位新增分類被拒絕                                 | 05-03-S30            | `test_drafts.py`                                                                                                                                          | 通過 |
| dataset-version           | 修正分類不新增可讀答案的角色                             | 05-03-S31            | `test_drafts.py`                                                                                                                                          | 通過 |
| dataset-version           | 改分類和定版同時發生                                     | —                    | `test_draft_races.py`                                                                                                                                     | 通過 |
| dataset-version           | 加檔案和定版同時發生                                     | —                    | `test_draft_races.py`                                                                                                                                     | 通過 |
| dataset-version           | 丟棄和定版同時發生                                       | —                    | `test_draft_races.py`                                                                                                                                     | 通過 |
| dataset-version           | 未定版草稿可以整批刪除                                   | 05-03-S43            | `test_discarding.py`                                                                                                                                      | 通過 |
| dataset-version           | 丟棄途中失敗                                             | —                    | `test_discarding.py`                                                                                                                                      | 通過 |
| dataset-version           | 被引用時不得刪除                                         | 05-03-S42            | `test_discarding.py`                                                                                                                                      | 通過 |
| dataset-version           | 被回合引用的項目不得刪除                                 | 05-03-S44            | `test_discarding.py`                                                                                                                                      | 通過 |
| dataset-version           | 版本下架在定案前不得刪除                                 | 05-03-S45            | `test_discarding.py`                                                                                                                                      | 通過 |
| dataset-version           | 已刪除的資料不得被回傳                                   | 05-03-S46            | `test_discarding.py`                                                                                                                                      | 通過 |
| dataset-version           | 一個資料集只給一個任務用                                 | 05-03-S64            | `test_dataset_schema.py`                                                                                                                                  | 通過 |
| dataset-version           | 兩種部署方式的保護一致                                   | 05-03-S47            | `test_sealing.py`                                                                                                                                         | 通過 |
| dataset-version           | 特殊字元與數字原樣保留                                   | —                    | `test_sealing.py`                                                                                                                                         | 通過 |
| e2e-testing               | 準備好的任務可以發布                                     | —                    | `trial-rounds.spec.ts`、`task-dataset-totals.spec.ts`                                                                                                     | 通過 |
| e2e-testing               | 設定檔沒有替身                                           | —                    | `e2e-static-checks.test.mjs`                                                                                                                              | 通過 |
| runtime-config            | 正式層沒設摘要密鑰時拒絕啟動                             | —                    | `test_dataset_digest_key_startup.py`                                                                                                                      | 通過 |
| runtime-config            | 摘要密鑰太短時拒絕啟動                                   | —                    | `test_dataset_digest_key_startup.py`                                                                                                                      | 通過 |
| runtime-config            | Lite 層自動產生並重用                                    | —                    | `test_task_create_dataset_replay.py`、`test_dataset_digest_key_startup.py`                                                                                | 通過 |
| runtime-config            | 換登入的祕密不影響摘要                                   | —                    | `test_task_create_dataset_replay.py`                                                                                                                      | 通過 |
| runtime-config            | 只有後端拿到摘要密鑰                                     | —                    | `ci-workflow.test.mjs`                                                                                                                                    | 通過 |
| runtime-config            | worker 不需要 API 專用的設定                             | —                    | `test_worker_settings.py`                                                                                                                                 | 通過 |
| runtime-config            | worker 的設定不合格時拒絕啟動                            | —                    | `test_worker_settings.py`                                                                                                                                 | 通過 |
| runtime-config            | scheduler 只靠佇列與觸發時刻的設定就能載入               | —                    | `test_worker_settings.py`                                                                                                                                 | 通過 |
| runtime-config            | 編排檔把 LOG_LEVEL 傳進後端容器                          | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| runtime-config            | 兩個服務都帶佇列與寄信設定                               | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| runtime-config            | .env 的寄信設定傳進兩個服務                              | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| runtime-config            | 對外網址只傳進後端                                       | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| runtime-config            | 編排檔不傳寄信服務位址                                   | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| runtime-config            | scheduler 不帶資料庫設定與祕密                           | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| runtime-config            | 每日觸發時刻只傳給 scheduler                             | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| runtime-config            | Lite 層預設不開替身                                      | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| runtime-config            | Lite 層以 .env 打開替身                                  | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| runtime-config            | 正式層編排不傳替身設定                                   | —                    | CI `compose`（起服務前的編排檢查）                                                                                                                        | 通過 |
| task-creation             | 建立任務時就定版                                         | 05-03-S51            | `test_task_create_dataset.py`；實測 A                                                                                                                     | 通過 |
| task-creation             | 沒有權限時不收檔案                                       | —                    | `test_task_create_dataset_form.py`                                                                                                                        | 通過 |
| task-creation             | 總筆數以平台數的為準                                     | 03-02-S267           | `test_task_create_dataset.py`、`test_task_create_dataset_errors.py`；實測 A                                                                               | 通過 |
| task-creation             | 對話串任務建立得起來                                     | —                    | `test_task_create.py`、`task-new-dialogue.spec.ts`                                                                                                        | 通過 |
| task-creation             | 對話串指到沒有的欄位                                     | —                    | `test_task_create.py`                                                                                                                                     | 通過 |
| task-creation             | 舊表單照常建立                                           | —                    | `test_task_create_dataset.py`、`task-new-create.spec.ts`；實測 A                                                                                          | 通過 |
| task-creation             | 只帶一半                                                 | —                    | `test_task_create_dataset_form.py`；實測 A                                                                                                                | 通過 |
| task-creation             | 中文的建立選項                                           | —                    | `test_task_creation_options.py`                                                                                                                           | 通過 |
| task-creation             | 英文的建立選項                                           | —                    | `test_task_creation_options.py`                                                                                                                           | 通過 |
| task-creation             | 建立選項不帶任務列表的分組                               | —                    | `test_task_creation_options.py`                                                                                                                           | 通過 |
| task-creation             | 每一種輸出類型帶著設定宣告                               | —                    | `test_task_creation_options.py`                                                                                                                           | 通過 |
| task-creation             | 建立選項帶第二步的進階宣告                               | —                    | `test_task_creation_options.py`、`task-new-page.config-tools.test.tsx`                                                                                    | 通過 |
| task-creation             | 設定宣告的字隨語言                                       | —                    | `test_task_creation_options.py`                                                                                                                           | 通過 |
| task-creation             | 以標記員身分讀建立選項取不到答案                         | —                    | `test_task_creation_options_isolation.py`                                                                                                                 | 通過 |
| task-creation             | 走完第一步與回上一步都不送出資料集                       | —                    | `task-new.spec.ts`                                                                                                                                        | 通過 |
| task-creation             | 第二步設定與試標都不送出                                 | —                    | `task-new-step-two.spec.ts`                                                                                                                               | 通過 |
| task-creation             | 走到第四步按建立任務之前都不送出                         | —                    | `task-new-create-acceptance.spec.ts`                                                                                                                      | 通過 |
| task-creation             | 缺少或寫錯重送識別                                       | —                    | `test_task_create_validation.py`                                                                                                                          | 通過 |
| task-creation             | payload 不合契約                                         | —                    | `test_task_create_validation.py`                                                                                                                          | 通過 |
| task-creation             | 附件檔名不合法                                           | —                    | `test_task_create_validation.py`                                                                                                                          | 通過 |
| task-creation             | 請求超過總量上限                                         | —                    | `test_task_create_request_size.py`                                                                                                                        | 通過 |
| task-creation             | 來源檔的檔名或段數不合法                                 | —                    | `test_task_create_dataset_form.py`                                                                                                                        | 通過 |
| task-creation             | 平台端擋下不在範圍內的抽樣筆數                           | —                    | `test_task_create_validation.py`、`test_task_create_rules.py`                                                                                             | 通過 |
| task-creation             | 平台端擋下不合規則的第一步選擇                           | —                    | `test_task_create_validation.py`、`test_task_create_rules.py`                                                                                             | 通過 |
| task-creation             | 錯誤不回送來的值                                         | —                    | `test_task_create_validation.py`、`test_task_create_rules.py`                                                                                             | 通過 |
| task-creation             | 平台端擋下不合規則的附件                                 | —                    | `test_task_create_validation.py`、`test_guideline_attachments.py`、`test_task_create_rules.py`                                                            | 通過 |
| task-creation             | 接受的附件格式                                           | —                    | `test_task_create_validation.py`、`test_guideline_attachments.py`、`attachment-rules.test.ts`                                                             | 通過 |
| task-creation             | 建立出來的任務是草稿                                     | —                    | `test_task_create.py`、`test_task_create_service.py`                                                                                                      | 通過 |
| task-creation             | 建立成功後成為專案負責人                                 | —                    | `test_task_create.py`、`task-members.spec.ts`                                                                                                             | 通過 |
| task-creation             | 抽樣設定在任務詳情看到同一份                             | —                    | `test_task_create.py`、`task-settings-sections.spec.ts`                                                                                                   | 通過 |
| task-creation             | 標記說明存進任務                                         | —                    | `test_task_create.py`、`test_task_create_service.py`、`task-settings-sections.spec.ts`                                                                    | 通過 |
| task-creation             | 第四步整步可以空著                                       | —                    | `test_task_create.py`、`test_task_create_service.py`、`task-new-create-acceptance.spec.ts`                                                                | 通過 |
| task-creation             | 只填標記員說明也可以                                     | —                    | `test_task_create.py`、`task-new-create-acceptance.spec.ts`                                                                                               | 通過 |
| task-creation             | 只填審核員說明也可以                                     | —                    | `test_task_create.py`、`task-new-create-acceptance.spec.ts`                                                                                               | 通過 |
| task-creation             | 只上傳檔案不填說明也可以                                 | —                    | `test_task_create.py`、`task-new-create-acceptance.spec.ts`                                                                                               | 通過 |
| task-creation             | 第二步的設定存成第 1 版                                  | —                    | `test_task_create.py`、`test_task_create_payload.py`                                                                                                      | 通過 |
| task-creation             | 建立中途失敗就全部回到原狀                               | —                    | `test_task_create_rollback.py`                                                                                                                            | 通過 |
| task-creation             | 失敗之後同一次建立可以再送                               | —                    | `test_task_create_replay.py`                                                                                                                              | 通過 |
| task-creation             | 建立任務失敗時不留資料                                   | 05-03-S52            | `test_task_create_dataset_rollback.py`；實測 A（儲存拒寫、寫到一半砍掉服務）                                                                              | 通過 |
| task-creation             | 不知道有沒有成立時用同一個識別再送                       | —                    | `test_task_create_dataset_rollback.py`；實測 A（砍掉服務後重送）                                                                                          | 通過 |
| task-creation             | 重送相同內容拿到原本那一個                               | —                    | `test_task_create_replay.py`                                                                                                                              | 通過 |
| task-creation             | 同時送出兩次同一次建立只建一個                           | —                    | `test_task_create_replay.py`、`test_task_create_service.py`；實測 A（三個同時送）                                                                         | 通過 |
| task-creation             | 重送不同內容回報衝突                                     | —                    | `test_task_create_replay.py`                                                                                                                              | 通過 |
| task-creation             | 不同內容就算不合規則也是衝突                             | —                    | `test_task_create_replay.py`                                                                                                                              | 通過 |
| task-creation             | 重送超過二十四小時不保證同一個                           | —                    | `test_task_create_replay.py`                                                                                                                              | 通過 |
| task-creation             | 不同的人用同一個識別各自建立                             | —                    | `test_task_create_replay.py`、`test_task_create_service.py`                                                                                               | 通過 |
| task-creation             | 帶資料集的重送                                           | —                    | `test_task_create_dataset_replay.py`；實測 A                                                                                                              | 通過 |
| task-creation             | 升級前後的重送認得出來                                   | —                    | `test_task_create_dataset_replay.py`                                                                                                                      | 通過 |
| task-creation             | 建立請求不帶資料集內容                                   | —                    | `task-new-create.spec.ts`、`create-task-payload.test.ts`                                                                                                  | 通過 |
| task-creation             | 以標記員身分建立任務只拿回自己的任務 ID                  | —                    | `test_task_create_isolation.py`                                                                                                                           | 通過 |
| task-creation             | 帶資料集建立時回應只有總筆數                             | —                    | `test_task_create_dataset.py`、`test_task_create_dataset_errors.py`；實測 A                                                                               | 通過 |
| task-detail               | 專案負責人看得到六個分頁                                 | —                    | `test_task_detail.py`、`test_task_detail_service.py`、`task-detail.spec.ts`                                                                               | 通過 |
| task-detail               | 審核員看不到成員管理                                     | —                    | `test_task_detail.py`、`test_task_detail_service.py`、`task-detail.spec.ts`                                                                               | 通過 |
| task-detail               | 同一人有多個角色取聯集                                   | —                    | `test_task_detail.py`、`test_task_detail_service.py`、`task-detail.spec.ts`                                                                               | 通過 |
| task-detail               | 任務頁面取聯集                                           | —                    | `test_task_detail_authz.py`、`task-detail-access.spec.ts`                                                                                                 | 通過 |
| task-detail               | 推進的布林看是不是專案負責人                             | —                    | `test_task_detail_service.py`                                                                                                                             | 通過 |
| task-detail               | 專案負責人那幾格被關掉時布林回否                         | —                    | `test_task_detail_service.py`                                                                                                                             | 通過 |
| task-detail               | 讀取任務詳情的回應碰不到答案                             | —                    | `test_task_detail_isolation.py`                                                                                                                           | 通過 |
| task-detail               | 沒有資料集時總筆數是空值                                 | —                    | `test_task_detail.py`                                                                                                                                     | 通過 |
| task-publication          | 缺答案時告訴負責人是哪幾筆                               | 05-03-S60            | `test_task_publication_answer_gaps.py`；實測 A                                                                                                            | 通過 |
| task-publication          | 兼任標記員的負責人只看到總數                             | 05-03-S61            | `test_task_publication_answer_gaps.py`；實測 A                                                                                                            | 通過 |
| task-publication          | 審核員與標記員拿不到位置                                 | —                    | `test_task_publication_answer_gaps.py`；實測 A                                                                                                            | 通過 |
| task-publication          | 同時缺修訂紀錄、標記員與資料池                           | —                    | `test_task_publication_refused.py`                                                                                                                        | 通過 |
| task-publication          | 每一種發布回應都找不到樣本與修訂紀錄                     | —                    | `test_task_publication_isolation.py`                                                                                                                      | 通過 |
| task-publication          | 標記員讀得到的地方沒有發布的內容                         | —                    | `test_task_publication_isolation.py`                                                                                                                      | 通過 |
| task-settings             | 對話串任務改名稱存得起來                                 | —                    | `test_task_basic_info_update.py`                                                                                                                          | 通過 |
| task-settings             | 對話串的欄位改成不使用                                   | —                    | `test_task_basic_info_update.py`                                                                                                                          | 通過 |
| task-settings             | 專案負責人與審核員讀到相同的欄位集合                     | —                    | `test_task_settings_read.py`、`test_task_settings_sections_read.py`、`test_task_settings_thresholds_read.py`                                              | 通過 |
| task-settings             | 沒上傳過設定檔時檔名是空值                               | —                    | `test_task_settings_read.py`                                                                                                                              | 通過 |
| task-settings             | 建立者帳號已刪除時只回短碼                               | —                    | `test_task_settings_read.py`                                                                                                                              | 通過 |
| task-settings             | 欄位用途只有欄位名稱與用途                               | —                    | `test_task_settings_read.py`                                                                                                                              | 通過 |
| task-settings             | 審核設定只回人數                                         | —                    | `test_task_settings_sections_read.py`                                                                                                                     | 通過 |
| task-settings             | 隔離沒有變動過                                           | —                    | `test_task_settings_sections_read.py`                                                                                                                     | 通過 |
| task-settings             | 每個輸出類型帶目標門檻與生效門檻                         | —                    | `test_task_settings_thresholds_read.py`                                                                                                                   | 通過 |
| task-settings             | 讀取設定帶最新回合的實際筆數                             | —                    | `test_task_settings_sections_read.py`                                                                                                                     | 通過 |
| task-settings             | 設定帶真實的總筆數                                       | —                    | `test_task_settings_sections_read.py`                                                                                                                     | 通過 |
| task-settings             | 設定裡沒有受保護欄位的名稱                               | —                    | `test_task_settings_sections_read.py`；實測 A                                                                                                             | 通過 |
| upload-storage            | 列出含未定稿的舊批次                                     | —                    | `test_upload_stale_batches.py`                                                                                                                            | 通過 |
| upload-storage            | 刪掉一整批                                               | —                    | `test_upload_stale_batches.py`                                                                                                                            | 通過 |
| upload-storage            | 刪除時儲存故障                                           | —                    | `test_upload_stale_batches.py`                                                                                                                            | 通過 |
| upload-storage            | 不跟隨連結                                               | —                    | `test_upload_stale_batches.py`                                                                                                                            | 通過 |
| worker-database           | SQLite 同步連線啟用外鍵並設有界的等鎖時間                | —                    | `test_sync_engine.py`、`test_worker_db.py`                                                                                                                | 通過 |
| worker-database           | Lite 層 worker 與 API 同時寫入同一個 SQLite 檔           | —                    | `test_sync_engine.py`、`test_worker_db.py`                                                                                                                | 通過 |
| worker-database           | 舊模式的既有資料庫升級後自動變成 WAL                     | —                    | `test_sqlite_wal.py`；實測：前一版的資料庫（`delete`）升級後是 `wal`；`3f0882ce` 留下的 53 MB 資料庫直接啟動，原本的任務讀得到                            | 通過 |
| worker-database           | 大的寫入交易進行中，另一條連線的讀取立即回應             | —                    | `test_sqlite_wal.py`；實測：匯入 16 萬筆、101 MB 期間 396 次讀取都是 `200`，最慢 0.8 秒                                                                   | 通過 |
| worker-database           | 大的寫入之後的第一次寫入，WAL 檔縮回                     | —                    | `test_sqlite_wal.py`；實測：匯入並再寫入之後是 64 MB，等於上限                                                                                            | 通過 |
| worker-database           | 非同步連線用同樣的等鎖時間                               | —                    | `test_db.py`                                                                                                                                              | 通過 |

### 規格頁驗收標準覆蓋

本單 74 條：69 條已驗證、4 條部分驗證、1 條移出。最後 5 列是同一頁上原本就屬於 #1200 的。03-02 與 03-03 的其他列本單沒有動到。

| 原規格頁 | 驗收標準（ID 與 Scenario 名稱）          | 去處                       | 本次驗到哪裡、證據與移交來源                                                                                                         |
| :------- | :--------------------------------------- | :------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| 05-03    | S01 每一筆資料追溯得到來源               | 已驗證                     | `test_importing.py`（本單）                                                                                                          |
| 05-03    | S02 同批次同行序拒絕重複                 | 已驗證                     | `test_dataset_schema.py`（本單）                                                                                                     |
| 05-03    | S03 同版本同來源順序拒絕重複             | 已驗證                     | `test_dataset_schema.py`（本單）                                                                                                     |
| 05-03    | S04 跨批次的相同內容不算重複             | 已驗證                     | `test_importing.py`（本單）                                                                                                          |
| 05-03    | S05 父版本不得跨資料集                   | 已驗證                     | `test_drafts.py`（本單）                                                                                                             |
| 05-03    | S06 父版本不得形成循環                   | 已驗證                     | `test_drafts.py`（本單）                                                                                                             |
| 05-03    | S07 父版本只記錄版本來源                 | 已驗證                     | `test_drafts.py`（本單）                                                                                                             |
| 05-03    | S08 分類不完整不得定版                   | 已驗證                     | `test_sealing.py`（本單）                                                                                                            |
| 05-03    | S09 分類重疊不得定版                     | 已驗證                     | `test_sealing.py`（本單）                                                                                                            |
| 05-03    | S10 個資審查未完成不得定版               | 已驗證                     | `test_sealing.py`（本單）                                                                                                            |
| 05-03    | S11 不得用欄名猜受保護欄位               | 已驗證                     | `test_classification.py`（本單）                                                                                                     |
| 05-03    | S12 公開的部分只有允許清單               | 已驗證                     | `test_classification.py`（本單）                                                                                                     |
| 05-03    | S13 公開的部分不含四樣                   | 已驗證                     | `test_dataset_leak_scan.py`（本單）                                                                                                  |
| 05-03    | S14 受保護紀錄恰好一筆                   | 已驗證                     | `test_importing.py`（本單）                                                                                                          |
| 05-03    | S15 沒有答案時那一格可以是空的           | 已驗證                     | `test_importing.py`（本單）                                                                                                          |
| 05-03    | S16 答案摘要不得反推                     | 已驗證                     | `test_digests.py`（本單）                                                                                                            |
| 05-03    | S17 切分只收三個值                       | 已驗證                     | `test_import_refusals.py`（本單）                                                                                                    |
| 05-03    | S18 第二個草稿被拒絕                     | 已驗證                     | `test_draft_races.py`（本單）                                                                                                        |
| 05-03    | S19 零筆可接受的檔案仍成一批             | 已驗證                     | `test_importing.py`（本單）                                                                                                          |
| 05-03    | S20 測試集沒答案就擋下發布               | 已驗證                     | `test_task_publication_answer_gaps.py`（本單）                                                                                       |
| 05-03    | S21 受保護非答案的位置不得存答案         | 已驗證                     | `test_classification.py`（本單）                                                                                                     |
| 05-03    | S22 標記員讀不到答案                     | 部分驗證 → #1279、#779     | `test_dataset_leak_scan.py`；任務、儀表板、概覽、設定、來源與狀態都讀不到；指派與項目待 #1279，提交待 #779。排行榜沒有這一頁（本單） |
| 05-03    | S23 答案也不得留在標記員看不到的地方     | 部分驗證 → #1200           | `test_dataset_leak_scan.py`；系統紀錄檔、追蹤、稽核、背景工作、伺服器暫存與測試資料；瀏覽器的暫存與畫面截圖待 #1200（本單）          |
| 05-03    | S24 答案只有計分程序讀得到               | 已驗證                     | `test_scoring_access.py`（本單）                                                                                                     |
| 05-03    | S25 受保護非答案的值分開授權             | 已驗證                     | `test_scoring_access.py`（本單）                                                                                                     |
| 05-03    | S26 受保護非答案的鍵名取自分類清單       | 已驗證                     | `test_classification.py`（本單）                                                                                                     |
| 05-03    | S27 匯入後預覽不得再讀受限來源           | 已驗證                     | `test_dataset_leak_scan.py`（本單）                                                                                                  |
| 05-03    | S28 草稿改分類只允許一個方向             | 已驗證                     | `test_drafts.py`（本單）                                                                                                             |
| 05-03    | S29 受保護改公開被拒絕                   | 已驗證                     | `test_drafts.py`（本單）                                                                                                             |
| 05-03    | S30 未分類欄位新增分類被拒絕             | 已驗證                     | `test_drafts.py`（本單）                                                                                                             |
| 05-03    | S31 修正分類不新增可讀答案的角色         | 已驗證                     | `test_drafts.py`（本單）                                                                                                             |
| 05-03    | S32 定版四樣一起成立                     | 已驗證                     | `test_sealing.py`（本單）                                                                                                            |
| 05-03    | S33 定版失敗完全回滾                     | 已驗證                     | `test_sealing.py`（本單）                                                                                                            |
| 05-03    | S34 定版不讀含答案的原始資料             | 已驗證                     | `test_sealing.py`（本單）                                                                                                            |
| 05-03    | S35 重試得到同樣的結果                   | 已驗證                     | `test_sealing.py`（本單）                                                                                                            |
| 05-03    | S36 並行定版不重複發布                   | 已驗證                     | `test_sealing.py`（本單）                                                                                                            |
| 05-03    | S37 已定版不得原地改                     | 已驗證                     | `test_sealed_immutable.py`、`test_sealed_races.py`、`test_sealed_truncate.py`（本單）                                                |
| 05-03    | S38 改內容要建後繼版本                   | 已驗證                     | `test_drafts.py`（本單）                                                                                                             |
| 05-03    | S39 已定版不得回到草稿                   | 已驗證                     | `test_sealed_immutable.py`（本單）                                                                                                   |
| 05-03    | S40 既有版本不因後繼版本改變             | 已驗證                     | `test_drafts.py`（本單）                                                                                                             |
| 05-03    | S41 任務只能綁已定版的版本               | 已驗證                     | `test_bound_dataset_source.py`（本單）                                                                                               |
| 05-03    | S42 被引用時不得刪除                     | 已驗證                     | `test_discarding.py`、`test_orphan_files.py`（本單）                                                                                 |
| 05-03    | S43 未定版草稿可以整批刪除               | 已驗證                     | `test_discarding.py`（本單）                                                                                                         |
| 05-03    | S44 被回合引用的項目不得刪除             | 已驗證                     | `test_discarding.py`（本單）                                                                                                         |
| 05-03    | S45 版本下架在定案前不得刪除             | 已驗證                     | `test_discarding.py`（本單）                                                                                                         |
| 05-03    | S46 已刪除的資料不得被回傳               | 已驗證                     | `test_discarding.py`（本單）                                                                                                         |
| 05-03    | S47 兩種部署方式的保護一致               | 已驗證                     | `test_sealing.py`（本單）                                                                                                            |
| 05-03    | S48 不得因部署方式降低保護               | 已驗證                     | `test_dataset_leak_scan.py`（本單）                                                                                                  |
| 05-03    | S49 四個選項各自存到對的位置             | 已驗證                     | `test_classification.py`（本單）                                                                                                     |
| 05-03    | S50 英文的切分寫法視為同義               | 已驗證                     | `test_importing.py`（本單）                                                                                                          |
| 05-03    | S51 建立任務時就定版                     | 已驗證                     | `test_task_create_dataset.py`（本單）                                                                                                |
| 05-03    | S52 建立任務失敗時不留資料               | 已驗證                     | `test_task_create_dataset_rollback.py`（本單）                                                                                       |
| 05-03    | S53 個資審查記下誰與什麼時候             | 已驗證                     | `test_task_create_dataset.py`（本單）                                                                                                |
| 05-03    | S54 受保護的內容沒有角色讀得到           | 已驗證                     | `test_dataset_leak_scan.py`（本單）                                                                                                  |
| 05-03    | S55 個資審查不寫進系統紀錄檔             | 已驗證                     | `test_dataset_leak_scan.py`（本單）                                                                                                  |
| 05-03    | S56 匯出檔不含受保護的資料               | clarification 移出 → #1260 | 整條。`clarification.md` 寫 #770，它已在 2026-12-23 拆單關閉，匯出由 #1260 做（本單）                                                |
| 05-03    | S57 紀錄與副本不含受保護的內容與名稱     | 部分驗證 → #1200           | `test_dataset_leak_scan.py`；同 S23（本單）                                                                                          |
| 05-03    | S58 來源資訊只有專案負責人讀得到         | 部分驗證 → #1200           | `test_task_dataset_lineage.py`；來源摘要碼、紀錄路徑、前處理版本與受限來源參照；來源名稱（05-03-S68）待 #1200（本單）                |
| 05-03    | S59 切分是空白的紀錄照常匯入             | 已驗證                     | `test_importing.py`（本單）                                                                                                          |
| 05-03    | S60 缺答案時告訴負責人是哪幾筆           | 已驗證                     | `test_task_publication_answer_gaps.py`（本單）                                                                                       |
| 05-03    | S61 兼任標記員的負責人只看到總數         | 已驗證                     | `test_task_publication_answer_gaps.py`（本單）                                                                                       |
| 05-03    | S62 怎樣算沒有答案                       | 已驗證                     | `test_task_publication_answer_gaps.py`（本單）                                                                                       |
| 05-03    | S63 來源摘要碼試不出答案                 | 已驗證                     | `test_digests.py`（本單）                                                                                                            |
| 05-03    | S64 一個資料集只給一個任務用             | 已驗證                     | `test_dataset_schema.py`（本單）                                                                                                     |
| 05-03    | S65 空的檔案也要有個資審查               | 已驗證                     | `test_task_create_dataset_errors.py`（本單）                                                                                         |
| 05-03    | S66 略過的紀錄不影響行序                 | 已驗證                     | `test_importing.py`（本單）                                                                                                          |
| 03-02    | S264 繞過畫面也不能超過上限              | 已驗證                     | `test_task_create_dataset_limits.py`（本單）                                                                                         |
| 03-02    | S265 讀不了的紀錄整次拒絕                | 已驗證                     | `test_task_create_dataset_errors.py`；實測 A 四種都試過，第 4 種原本不通過（缺陷 1），已修（本單）                                   |
| 03-02    | S267 總筆數以平台數的為準                | 已驗證                     | `test_task_create_dataset_errors.py`（本單）                                                                                         |
| 03-03    | S18 已用試標顯示成分數                   | 已驗證                     | `task-dataset-totals.spec.ts`（由 #1146 移交）                                                                                       |
| 03-03    | S56 草稿任務的概覽                       | 已驗證                     | `task-dataset-totals.spec.ts`（由 #763 移交）                                                                                        |
| 03-03    | S68 樣本池顯示三段摘要                   | 已驗證                     | `task-dataset-totals.spec.ts`（由 #1146 移交）                                                                                       |
| 03-03    | S274 抽樣讀不到答案                      | 已驗證                     | `test_task_publication_isolation.py`（由 #1146 移交）                                                                                |
| 03-03    | S275 清單不帶測試集標記                  | 已驗證                     | `test_task_publication_isolation.py`（由 #1146 移交）                                                                                |
| 05-03    | S67 換檔案就是後繼版本                   | 移交前就屬於 → #1200       | 換檔案與編輯草稿的畫面，`clarification.md` 裁定歸 #1200；沒有動                                                                      |
| 05-03    | S68 檔名與大小只有負責人編輯時讀得到     | 移交前就屬於 → #1200       | 換檔案與編輯草稿的畫面，`clarification.md` 裁定歸 #1200；沒有動                                                                      |
| 05-03    | S69 換檔案失敗時不留新版本               | 移交前就屬於 → #1200       | 換檔案與編輯草稿的畫面，`clarification.md` 裁定歸 #1200；沒有動                                                                      |
| 05-03    | S70 換檔案失敗之後可以再換一次           | 移交前就屬於 → #1200       | 換檔案與編輯草稿的畫面，`clarification.md` 裁定歸 #1200；沒有動                                                                      |
| 05-03    | S71 補上第一個資料集失敗之後可以再補一次 | 移交前就屬於 → #1200       | 換檔案與編輯草稿的畫面，`clarification.md` 裁定歸 #1200；沒有動                                                                      |

### Decision Table

實測 A，兩種資料庫各一次，結果相同。資料的欄名、值、檔名、審查依據與證明文件都帶中文記號；下表每一格的本文與標頭都找不到記號。

| 系統角色              | 任務成員身分                       | 讀來源與版本 | 讀任務、概覽、設定                | 發布，測試集有 60 筆缺答案      |
| :-------------------- | :--------------------------------- | :----------- | :-------------------------------- | :------------------------------ |
| 平台成員              | 專案負責人                         | `200`        | `200`                             | `400`，總數 60 加前 50 筆的位置 |
| 平台成員              | 專案負責人兼標記員                 | `200`        | `200`                             | `400`，只有總數 60              |
| 平台成員              | 審核員                             | `403`        | `200`，欄位集合和負責人相同       | `403`，沒有總數                 |
| 平台成員              | 標記員（有兩位，發布前後各讀一次） | `403`        | `403`；任務列表的欄位發布前後相同 | `403`，沒有總數                 |
| 平台成員              | 沒有角色                           | `404`        | `404`                             | `404`                           |
| 系統管理員            | 沒有角色                           | `404`        | `404`                             | `404`                           |
| 未登入                | —                                  | `401`        | `401`                             | `401`                           |
| 登出後沿用舊的 cookie | —                                  | `401`        | —                                 | —                               |

| 動作                          | 輸入                                                                                                                                                            | 結果                                                                                                                                                                     |
| :---------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 建立，帶資料集                | 40 筆加一個 `[]`，宣告 999 筆                                                                                                                                   | `201`，只回 `taskId` 與 `datasetRecordCount` 40；三個讀取的總筆數都是 40                                                                                                 |
| 建立，不帶資料集              | 舊表單                                                                                                                                                          | `201`，總筆數 `null`；不能發布（`dataset_missing`）                                                                                                                      |
| 建立，只帶一半                | 只有檔案、只有分類、一份分類配兩個檔案、只有證明文件                                                                                                            | 都是 `400 incomplete_dataset`                                                                                                                                            |
| 建立，內容不合                | 切分寫錯、少分類一欄、同一欄分兩類、輸入欄或清單標題標成受保護、審查依據空白、JSON 壞掉、抽樣筆數不小於真實筆數                                                 | 都是 `400`，只有檔案序號、行序與代碼；任務沒有變多                                                                                                                       |
| 建立，形狀不對                | 檔名有冒號、多一個鍵、清單是 `null`、不認得的段                                                                                                                 | 都是 `422`，沒有寫出送來的名稱                                                                                                                                           |
| 重送                          | 同一個鍵：內容相同；檔案對調；三個同時送                                                                                                                        | `200` 與原任務；`409` 而且沒有原任務的編號；一個 `201`、兩個 `200`，同一個任務                                                                                           |
| 沒有 CSRF；未登入；登入已結束 | —                                                                                                                                                               | `403`；`401`；`401`                                                                                                                                                      |
| 資料列外面有同名的欄位        | 寫在資料列前、後、前後各一、巢狀物件裡、用跳脫字元寫、資料列來源自己重複                                                                                        | 六種都是 `400`，`datasetFiles.1` 的 `duplicate_field`，沒有第幾筆；不同物件裡的同名欄位照收                                                                              |
| 超過上限一個單位              | 一個檔案 200 MB、合計 400 MB、證明文件與說明附件 20 MB，各多 1 位元組；200,001 筆；1,001 欄；一筆 1 MB 多 1 位元組；11 個檔案；11 份證明文件；整個請求 1,100 MB | 前七種 `400` 並說是哪一項；11 個是 `422`；最後一種還沒收內容就 `413`。列數、檔案與暫存目錄都沒有變                                                                       |
| 剛好到上限                    | 一個 200 MB 的檔案；1,000 欄；200,000 筆另夾一筆不是物件的                                                                                                      | 都是 `201`                                                                                                                                                               |
| 資料庫存不下的文字            | 有用途的欄位、清單標題、任務名稱含 `U+0000`；欄位名稱含未配對的代理字元；設定分頁的名稱含 `U+0000`                                                              | 都是 `422`，不再是 `500`；沒有用途的欄位可以有這種名稱，是 `201`                                                                                                         |
| 紀錄外面有大量名稱            | 20 萬個不同的名稱；最前面的一個在最後再寫一次；一個名稱超過 1 MB；十萬個物件各有相同的兩個名稱                                                                  | `201`；`400 duplicate_field`；`400 column_name_too_long`；`201`。暫存目錄都是空的                                                                                        |
| 設定裡的鍵含 `U+0000`         | 最外層、輸出、輸出的設定、標籤選項；設定分頁儲存                                                                                                                | 都是 `422 invalid_characters`，位置只到 `payload.config` 或 `config`                                                                                                     |
| 匯入大檔案時別人在用          | 16 萬筆、101 MB 正在匯入；同時讀列表、健康檢查與概覽，另外改名稱、建立任務、登入                                                                                | 讀取全部 `200`（Lite 396 次，最慢 0.8 秒；正式層 192 次，最慢 0.7 秒）。寫入全部成立；Lite 要等匯入寫完，最慢 22 秒，正式層最慢 1 秒                                     |
| 儲存空間拒絕寫入              | 帶資料集與證明文件                                                                                                                                              | `500`；八張表的列數與檔案都沒有變                                                                                                                                        |
| 寫到一半砍掉服務（`kill -9`） | 90,000 筆                                                                                                                                                       | 沒有留下任何列，留下 1 個來源檔；重啟後同一個鍵重送是 `201`，再送是 `200`，恰好一個任務。Lite 改用 WAL 之後重做一次，結果相同，`integrity_check` 是 `ok`、沒有斷掉的外鍵 |
| 每日清理                      | 上面留下的檔案，先是剛放的，再改成 25 小時前                                                                                                                    | 第一次不刪；第二次看過 48 批、刪 1 批，用到的檔案都在                                                                                                                    |
| 直接改已定版的資料庫          | 改狀態、審查、來源參照、公開內容、答案、切分；刪每一層                                                                                                          | 11 種都被資料庫拒絕                                                                                                                                                      |

- 稽核只有 `dataset_version.sealed`，細節是版本號、批次數與總筆數；應用程式的紀錄開到 `DEBUG`、PostgreSQL 自己的紀錄與暫存目錄都找不到記號
- 語言：錯誤的外層 `message` 隨 `Accept-Language`，成功一律是 `Success` 與 `Content-Language: en`，符合 A8

### 畫面對照

本次無 UI 變更：`git diff` 的 `frontend/src/` 只有產生的 client、測試檔，以及讀檔的 `field-profile.ts`（工作 7.5，只影響缺值筆數）。概覽的數字在瀏覽器看過：40 筆的任務發布 5 筆之後，專案負責人與審核員都看到「總筆數 40 筆 · 已用試標 5 筆 · 可進正式 35 筆」與 `5 / 40`；標記員被帶回任務列表。三個人的網路回應、頁面與瀏覽器暫存都沒有記號，暫存裡只有工作頁籤，登入用的 cookie 讀不到。

### 待維護者確認

無。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                         | 結果 |
| :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 同一份資料用單一標籤、多標籤、序列標註、實體加關係、自由文字各建一個任務，存下的公開內容、切分、答案與個資逐筆相同；項目對也建得起來。分層檢查確認匯入不認得任務 | 通過 |
| 6 測試集答案不外露 | 外露掃描：六種人各呼叫契約的 69 個操作，含發布前後的讀取與會失敗的寫入，兩種資料庫；實測 A 另以標記員讀 12 個讀取端點。瀏覽器以標記員登入                        | 通過 |

### 大檔案量測

**兩種部署的每一項都在上限內。**

以 `scripts/measure-dataset-import.mjs` 在 `6d8bfb52` 到 `caf130ab` 上量，後端限 2 顆 CPU、1 GB，資料都是編造的，從公開入口送出。機器同時在跑別的測試，括號裡是量之前與之後的一分鐘平均負載；整個請求含上傳。

| 量什麼                                     | 上限                              | Lite 層                                   | 正式層                                    |
| :----------------------------------------- | :-------------------------------- | :---------------------------------------- | :---------------------------------------- |
| 20 萬筆、371 MB：整個請求                  | 150 秒，規格 300 秒               | 39.7 秒（10→17）                          | 59.0 秒（20→20）                          |
| 20 萬筆、371 MB：讀檔                      | 30 秒                             | 10.4 秒                                   | 15.7 秒                                   |
| 20 萬筆、371 MB：寫入的時間                | 50 秒／60 秒                      | 23.1 秒                                   | 34.8 秒                                   |
| 20 萬筆、371 MB：後端記憶體高點            | 200 MB                            | 197 MB                                    | 175 MB                                    |
| 同一段期間的任務列表與健康檢查             | 每一次都是 `200`                  | 各 39 次都是 `200`，最慢 0.6 秒           | 各 58 次都是 `200`，最慢 0.4 秒           |
| 1,000 欄、400 MB：讀檔                     | 90 秒                             | 33.4 秒；整個請求 51.9 秒，`201`（14→13） | 32.7 秒；整個請求 61.5 秒，`201`（12→12） |
| 400 MB 都不是物件：讀檔後拒絕              | 250 秒                            | 20.9 秒，`too_few_records`（19→16）       | 20.4 秒，`too_few_records`（16→14）       |
| 觸發器多花的時間（20 萬筆、53 MB）         | 3 秒／10 秒                       | 1.1 秒（17→14）                           | 3.8 秒（16→19）                           |
| 三個同時送、每個 60 MB：同時讀檔的最多幾個 | 2 個                              | 2 個，三個都是 `201`（21→15）             | 2 個，三個都是 `201`（17→18）             |
| 三個同時送、每個 60 MB：健康檢查           | 每一次都是 `200`                  | 24 次都是 `200`                           | 17 次都是 `200`                           |
| 三個同時送、每個 60 MB：後端記憶體高點     | 400 MB（同時讀的兩個，各 200 MB） | 238 MB                                    | 227 MB                                    |

- 三個同時送只量了每個 60 MB：磁碟空間不夠，原本的大小（每個 370 MB）沒有量到，那時的記憶體與寫入時間都不知道。
- 200 MB 是單獨一次匯入的記憶體上限。三個同時送時至多兩個同時讀檔，所以上限是兩份、400 MB（主 session 2026-12-23 裁定）；腳本由這兩個數字算出來。
- Lite 層還沒有用 WAL 時，20 萬筆的寫入四次是 31.3 到 44.7 秒，期間健康檢查每一次量測都有 `503`，任務列表四次裡有三次出現 `500`；改用 WAL 就是因為這個結果。

### 升級、回滾與還原的實際演練

另開專案名、網段與埠，照 `local-development.mdx` §備份與升級 的指令做，沒有動到既有的 volume。

| 步驟                                     | 正式層（PostgreSQL）                         | Lite 層（SQLite）                               |
| :--------------------------------------- | :------------------------------------------- | :---------------------------------------------- |
| 舊版（`origin/main` 的 `786a12f6`）起來  | 健康，`e2c94b7d10a6`                         | 健康，`e2c94b7d10a6`                            |
| 備份                                     | `pg_dump` 184,138 位元組、上傳的檔案、`.env` | 兩個 volume 各一個壓縮檔、`.env`                |
| 沒設 `DATASET_DIGEST_KEY` 就升級         | 結束碼 1，訊息指名這個變數                   | 不必設；資料 volume 裡多了 `dataset_digest_key` |
| 升級                                     | 健康，`a7c3e5190b42`                         | 健康，`a7c3e5190b42`                            |
| 建立一個 3 筆的任務                      | `201`，總筆數 3                              | `201`                                           |
| 回滾：還原備份，用舊映像啟動             | 健康，`e2c94b7d10a6`，任務 0 個              | 健康，`e2c94b7d10a6`，任務 0 個                 |
| 再升級、建立、備份，在另一個空的專案還原 | 健康                                         | 健康                                            |
| 用同一個鍵重送                           | `200`，同一個任務，總筆數 3                  | `200`，同一個任務                               |

### DoD

| 項目                     | 結果          | 證據                                                                                                                                                                              |
| :----------------------- | :------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 每個 Scenario            | 通過          | 見上                                                                                                                                                                              |
| 大檔案量測               | 通過          | 見「大檔案量測」。三個同時送的只量了每個 60 MB，情境只要求排隊與全部成立，已滿足                                                                                                  |
| 規格頁驗收標準           | 通過          | 每一條都有去處                                                                                                                                                                    |
| Decision Table           | 通過          | 見上                                                                                                                                                                              |
| 後端 SQLite              | 通過          | CI（`87c2c4039`）`backend-sqlite`、`backend-redis`                                                                                                                                |
| 後端 PostgreSQL          | 通過          | CI（`87c2c4039`）`backend-postgres`                                                                                                                                               |
| 前端                     | 等最後一輪 CI | 6,002 則有 1 則失敗：側欄提示的 07-01-S97，等待時間不夠，是既有的測試，記在 #1287；本單沒有動到，本機連跑 3 次都通過                                                              |
| E2E                      | 通過          | CI `e2e (1)` 到 `(4)`、`e2e (matrix)`、`e2e-checks`                                                                                                                               |
| migration，SQLite        | 通過          | 升、降一版、再升、降到底、再升，`alembic check` 沒有差異；有資料集時拒絕降級，版本與 29 個資料集都還在                                                                            |
| migration，PostgreSQL 16 | 通過          | 同上；兩張回合表都有指向資料集的外鍵                                                                                                                                              |
| 建置與啟動               | 通過          | CI `compose` 起兩種部署；上面的演練                                                                                                                                               |
| 契約                     | 通過          | CI `api-contract` 沒有差異；端點、欄位與代碼和實測相同                                                                                                                            |
| 端點權限文件             | 通過          | `endpoint-authorization.mdx` 的 `getTaskDatasetLineage`、`createTask`、`createTaskPublication` 和實測相同                                                                         |
| 文件、腳本、文件站       | 等最後一輪 CI | `docs-site`、`format`、`semgrep` 通過。`specs` 與 `scenario-coverage` 因為缺陷 5 失敗，已修；`scripts-tests` 是 `main` 自己的失敗（單獨跑 `main` 也一樣），由 PR #1291 修         |
| 併入最新的 `main`        | 還要再併一次  | `main` 又往前了；併入後把帳本裡 05-03-S22 那一筆改成 `partial`，見「移交」。`main` 自己的 `annotation-workspace.html`（#1286）讓 `scripts-tests` 失敗，和本單無關，由 PR #1291 修 |

### 人工驗收步驟（留作紀錄）

需要 Node 26、pnpm、uv、`curl`、`jq`。資料都是編造的。

1. **啟動**（Lite 層，不設 `DATABASE_URL`）
   - `pnpm run bootstrap`，`cp .env.example .env`，在 `.env` 把 `IAA_STAND_IN_ENABLED` 改成 `true`
   - `pnpm run dev`；前端 `http://localhost:5173`，後端 `http://localhost:8000`
2. **準備帳號**：在 `backend/` 執行，每個人一次；密碼自己定，從標準輸入給

   ```bash
   echo '你定的密碼' | PYTHONPATH=. uv run python ../e2e/shared/account_db.py add --email leader@example.com --name 負責人
   ```

   再加 `reviewer@example.com`、`annotator@example.com`、`outsider@example.com`，以及 `admin@example.com`（多加 `--role super_admin`）

3. **送一個帶資料集的建立請求**。本單沒有畫面，用指令送（從畫面分類要等 #1200）

   ```bash
   API=http://localhost:8000/api/v1
   login() { curl -s -c "$1.jar" -H 'Content-Type: application/json' -d "{\"email\":\"$2\",\"password\":\"$3\"}" $API/sessions | jq -r .code; }
   csrf() { awk '$6=="__Host-ls_csrf"{print $7}' "$1.jar"; }
   get() { curl -s -b "$1.jar" -w '\n%{http_code}\n' "$API/$2"; }
   cat > data.json <<'J'
   [{"id":1,"text":"物流很快","split":"test","label":"正面","name":"測試甲"},
    {"id":2,"text":"包裝破損","split":"test","label":"","name":"測試乙"},
    {"id":3,"text":"還可以","split":"train","label":"中性","name":"測試丙"}]
   J
   cat > payload.json <<'J'
   {"name":"驗收：帶資料集","categories":["classification"],"inputType":"single_item","outputTypes":["single_label"],
    "config":{"input_type":"single_item","outputs":[{"type":"single_label","config":{"label_options":[{"name":"正面","color":"#10B981"},{"name":"負面","color":"#EF4444"}],"allow_bypass":true}}]},
    "fieldRoles":{"text":"input","id":"unused","split":"unused","label":"unused","name":"unused"},"listTitle":null,"threadFields":null,"rowSource":[],
    "datasetRecordCount":999,"samplingValue":1,"isolationEnabled":true,"annotatorGuidelineText":"","reviewerGuidelineText":"","forceGuideline":false,
    "dataset":{"files":[{"classification":{"public":["id","text"],"answer":["label"],"split":["split"],"other":["name"]},
      "review":{"outcome":"sensitive_fields_protected","basis":"姓名已標成受保護，其餘是編造的。","evidenceIndex":null}}]}}
   J
   create() { curl -s -b "$1.jar" -H "X-CSRF-Token: $(csrf $1)" -H "Idempotency-Key: ${KEY:-$(uuidgen)}" -F 'payload=<payload.json' -F "datasetFiles=@${2:-data.json};type=application/json" -w '\n%{http_code}\n' $API/tasks; }
   login leader leader@example.com '你定的密碼'
   create leader          # 記下 taskId
   ID=剛才的taskId
   ```

4. **每一步預期看到什麼**
   - `create leader`：`201`，`data` 只有 `taskId` 與 `datasetRecordCount: 3`，不是送出去的 999
   - `get leader tasks/$ID/task-dataset-lineage`：`200`；版本 1、`sealed`、一個來源 3 筆、兩個 64 字的摘要；沒有檔名、大小、分類與審查
   - 在前端用負責人登入，打開這個任務：概覽的總筆數是 3；成員管理加入審核員與標記員
   - 換 `reviewer`、`annotator`、`outsider`、`admin` 各登入一次，再讀同一個網址：`403`、`403`、`404`、`404`，內文沒有 `label`、`split`、`name` 這幾個欄名，也沒有姓名
5. **刻意要試的失敗路徑**
   - 用負責人發布（第 2 筆是測試而沒有答案）：

     ```bash
     curl -s -b leader.jar -H "X-CSRF-Token: $(csrf leader)" -H "Idempotency-Key: $(uuidgen)" -H 'Content-Type: application/json' \
       -d '{"kind":"dry_run","latestRoundNo":null,"revisionNotes":null}' $API/tasks/$ID/task-publications | jq '.errors[]|[.field,.code]'
     ```

     除了人數不足的項目，要有 `dataset_not_ready`、`dataset.missingAnswerTotal.1` 與 `dataset.files.1.records.2`。把負責人也加成標記員再送一次：最後一項不見，只剩總數

   - `sed 's/"train"/"holdout"/' data.json > bad.json; create leader bad.json`：`400`，`datasetFiles.0.records.3` 的 `unknown_split`，沒有寫出 `holdout`；任務列表沒有多一個
   - `KEY=$(uuidgen)` 之後連送兩次 `create leader`：`201`，再來 `200` 同一個任務；把 `payload.json` 的 `samplingValue` 改成 2 再送：`409`，沒有任務編號
   - 從新增任務的畫面照常建立一個任務：成功，概覽的總筆數是 `—`，發布鈕停用並說「這個任務還沒有資料集」
   - 正式層把 `DATASET_DIGEST_KEY` 留空，執行 `docker compose -f docker-compose.prod.yml config --quiet`：結束碼不是 0，訊息有這個變數名
   - 直接改資料庫：`sqlite3 <資料庫檔> "update dataset_item set public_payload='{}'"`，回 `a sealed dataset version never changes`
6. **收尾**：停掉 `pnpm run dev`；刪掉測試用的 SQLite 檔（連同旁邊的 `-wal`、`-shm`）、同一個目錄的 `dataset_digest_key` 與上傳目錄；`IAA_STAND_IN_ENABLED` 改回 `false`

### 缺陷

都已修好並重驗，沒有未結的。

1. **資料列外面有同名的欄位，平台照收**
   - 對應 Scenario：規格 03-02-S265 的第 4 種、03-02 §上傳資料集 第 10 條「包在資料列外面的物件都算」、Q45、§卡控機制。`specs/dataset-ingestion` 的「讀不了的紀錄整次拒絕」只寫了三種，少了這一種，所以測試也沒有
   - 預期／實際：`400`，`datasetFiles.1` 的 `duplicate_field`，沒有第幾筆／`201`，任務建起來了
   - 重現步驟：資料列來源選 `data`，第一個檔案正常，第二個檔案是 `{"x":1,"x":2,"data":[{"text":"b"}]}`，或同名的鍵寫在 `data` 後面。只有 `data` 自己重複時才會擋
   - 位置：`backend/app/modules/dataset/record_reader.py` 的 `_document`、`_enter_key`、`_leave`（第 226 行起）：只記資料列來源那個鍵有沒有再出現，其他的鍵直接略過
   - 負責角色：`backend-developer`（程式、共用案例檔、經端點的測試）、`planner`（`specs/dataset-ingestion`、`api-contract.md` 與 `system-design.md` 第 36 行那句「資料列來源經過的鍵」）
   - 重驗：`a5b4a75c` 之後，兩種資料庫各試六種寫法都被拒絕，沒有留下資料；`ca0f1603` 補了情境與契約
2. **一個測試檔超過行數上限，後端兩個檢查都是紅的**
   - 對應 Scenario：無（DoD）
   - 預期／實際：每檔至多 400 行／`tests/integration/test_dataset_leak_scan.py` 411 行
   - 重現步驟：CI `backend-sqlite (2)`、`backend-postgres (2)` 的 `test_real_backend_is_within_the_limit_and_the_exemption_table_is_empty`
   - 負責角色：`backend-developer`
   - 重驗：`9a9114c1`；`52cc08e6` 的 `backend-sqlite`、`backend-postgres` 都通過
3. **六個驗收編號，覆蓋檢查讀不到**
   - 對應 Scenario：05-03-S07、S40、S46、S48、S55、S57
   - 預期／實際：帳本結清後，`pnpm check:scenarios --page 05-03` 每一個都算有測試／工具只認緊接在引號後面、彼此沒有空格的編號，這六個寫在句子中間或隔了空格；S07、S40、S46、S48 現在就列在沒有測試，S55、S57 結清帳本後會跟著出現
   - 重現步驟：`pnpm check:scenarios --page 05-03`。位置：`tests/integration/dataset/test_drafts.py` 第 49 行、`test_discarding.py` 第 47 行、`tests/integration/test_dataset_leak_scan.py` 的兩則
   - 負責角色：`backend-developer`；把編號一起放在說明的最前面，例如 `"""[05-03-S38][05-03-S07][05-03-S40] …`
   - 重驗：`fde1fb06` 之後 `pnpm check:scenarios --page 05-03` 沒有 `UNMATCHED`
4. **05-03-S56 的接手單已經關閉**
   - 對應 Scenario：05-03-S56「匯出檔不含受保護的資料」
   - 預期／實際：接手的單要開著／`clarification.md`、`proposal.md`、`tasks.md` 寫 #770，它在 2026-12-23 拆成 #1258、#1259、#1260 後關閉
   - 處理：匯出由 #1260 做，本文涵蓋匯出檔，條數 18，加一條不會超過 75。`ops` 歸檔時移交 #1260，不要寫 #770；三份規劃文件的編號由 `planner` 改
   - 負責角色：`planner`、`ops`
   - 重驗：`78bf8caa`；`tasks.md`、`proposal.md` 與帳本都是 #1260。`clarification.md` 也都改了

5. **帳本裡 05-03-S22 有兩筆**
   - 對應 Scenario：無（DoD）
   - 預期／實際：每個編號一筆／`main` 從 #777 的拆單拿到一筆，本單也有一筆，併起來重複，`specs` 與 `scenario-coverage` 失敗
   - 重現步驟：把 `87c2c4039` 和 `main` 併起來，執行 `node scripts/check-scenario-coverage.mjs`
   - 負責角色：`acceptance-verifier`
   - 重驗：拿掉本單的那一筆，併起來只有一筆

### 觀察

- Lite 層單獨匯入 371 MB 時記憶體是 197 MB，離上限 200 MB 很近；三個同時送的原本大小沒有量到，合計上限 400 MB 是主 session 的裁定
- Lite 層匯入大檔案時，別人的寫入要等它寫完（實測最慢 22 秒），等待的上限是 60 秒；讀取不受影響
- 設定的「基本資料」儲存對話串時，只核對欄位本身，不核對裡面的子欄位；負責人自己打一個受保護欄位的名稱當子欄位，存得進去，審核員就讀得到那幾個字。這和在任務名稱裡打字一樣，不是平台說出來的，規格也只要求查欄位本身；建立任務時則會核對。#1200 接上資料集的編輯時，可以一起核對
- 服務在寫到一半被砍掉時，標記說明的附件也可能留在磁碟上。規格要求每日清理的只有來源檔與證明文件，說明附件是既有的情況
- 前端登入前會有兩次 `401`，本單沒有動到

### 移交（給 `ops`）

| 驗收標準  | 帳本                                                                   | 還要驗什麼                                                              |
| :-------- | :--------------------------------------------------------------------- | :---------------------------------------------------------------------- |
| 05-03-S56 | `moved` → #1260                                                        | 匯出檔與說明區沒有受保護的內容與名稱，也沒有個資審查與證明文件          |
| 05-03-S22 | `main` 已有一筆 `moved` → #779（最後做完的那張）；併入後改成 `partial` | 標記員讀指派與項目由 #1279 驗，提交的回應由 #779 驗，兩張單的本文都要列 |
| 05-03-S23 | `partial` → #1200                                                      | 瀏覽器的暫存與畫面截圖                                                  |
| 05-03-S57 | `partial` → #1200                                                      | 同上，含受保護欄位的名稱                                                |
| 05-03-S58 | `partial` → #1200                                                      | 來源名稱只在編輯草稿的基本資料時讀得到（05-03-S68）                     |

- 可以結清的：05-03-S49 到 S55、S59 到 S66，03-02-S264、S265、S267，03-03-S18、S56、S68、S274、S275
- 除了 S22，上表都已經寫進 `scenario-ledger.json`；其餘指向 #1199 的由 `ops` 在歸檔時結清

### 待處理

無。
