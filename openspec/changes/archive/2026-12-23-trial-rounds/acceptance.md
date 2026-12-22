## 驗收：trial-rounds

結論：**通過**（待維護者確認 11 筆，補寫的文字 7 句）

驗收期間程式有修正，最後判定的對象是 `b8ea7736`（已併入 `origin/main`）。它和 `17a09cc9` 只差讀取快照的連線處理，受影響的測試在兩種資料庫都重跑過（SQLite 60 個、PostgreSQL 48 個）。找到的缺陷都已修好並重驗，沒有未結的。整套後端與完整 E2E 以 PR #1217 的 CI 為準，合併前那一輪要全綠（見 DoD）。

證據有三種：

- **自動測試**：各列寫檔名，都在 `17a09cc9` 或只差前端的 `e8784bdf` 上由驗收者重跑過
- **API 實測**：起真的服務，每個角色以 Email 與密碼登入，用 HTTP 呼叫，再直接讀資料庫。SQLite 69 項、PostgreSQL 16 69 項，全部成立，兩邊的筆數、每人分到幾筆與每兩人遇到幾次都相同
- **瀏覽器實測**：真的前端與後端，1470、768、390 寬，淺色與深色，中文與英文

替身和 `DATABASE_URL` 不能同時打開，所以 PostgreSQL 那一輪由驗收用的啟動檔把替身注入，其餘都是正式的程式。

### Scenario 結果

185 個情境，全部有證據。

| 規格                | Scenario                                     | 對應的規格書驗收標準 | 證據                                                                                                                       | 結果 |
| :------------------ | :------------------------------------------- | :------------------- | :------------------------------------------------------------------------------------------------------------------------- | :--- |
| ci-quality-gates    | 資料集替身的設定傳錯時 CI 失敗               | 無                   | `ci-workflow.test.mjs`                                                                                                     | 通過 |
| container-runtime   | 範例檔說明資料集替身的開關                   | 無                   | 讀 `.env.example` 第 167–175 行，六點都在                                                                                  | 通過 |
| database-migration  | 既有的任務升級後指向自己的發布週期           | 無                   | `test_task_current_cycle_migration.py`                                                                                     | 通過 |
| database-migration  | 有資料時也能還原與再升級                     | 無                   | `test_task_current_cycle_migration.py`                                                                                     | 通過 |
| database-migration  | 指不到不存在的發布週期                       | 無                   | `test_task_current_cycle_migration.py`                                                                                     | 通過 |
| database-migration  | 升到最新後有九張標記作業表且沒有資料         | 無                   | `test_annotation_work_schema.py`                                                                                           | 通過 |
| database-migration  | 九張表的約束名稱在兩種資料庫相同             | 無                   | `test_annotation_work_schema.py`                                                                                           | 通過 |
| database-migration  | 九張表在兩種資料庫都能升級也能還原           | 無                   | `test_annotation_work_migration.py`                                                                                        | 通過 |
| database-migration  | 一個指派名額至多一份沒有作廢的標記紀錄       | 無                   | `test_annotation_work_schema.py`                                                                                           | 通過 |
| database-migration  | 一個任務至多一個未關閉的發布週期             | 無                   | `test_annotation_work_schema.py`                                                                                           | 通過 |
| database-migration  | 九張表擋下不合法的值                         | 無                   | `test_annotation_work_checks.py`、`test_annotation_work_schema.py`                                                         | 通過 |
| dataset-item-source | 抽樣讀不到答案                               | 03-03-S274           | `test_task_publication_isolation.py`                                                                                       | 通過 |
| dataset-item-source | 清單不帶測試集標記                           | 03-03-S275           | `test_task_publication_isolation.py`                                                                                       | 通過 |
| dataset-item-source | 來源的介面多給東西時測試失敗                 | 無                   | `test_dataset_sources.py`                                                                                                  | 通過 |
| dataset-item-source | 來源倒過來時清單不變                         | 無                   | `test_run_selection.py`                                                                                                    | 通過 |
| dataset-item-source | 沒有來源時不能發布                           | 無                   | `test_task_overview.py`、`test_task_publication_refused.py`                                                                | 通過 |
| dataset-item-source | 資料集還沒準備好                             | 無                   | `test_task_overview.py`、`test_task_publication_refused.py`                                                                | 通過 |
| dataset-item-source | 識別碼重複或少一筆                           | 無                   | `test_task_publication_refused.py`                                                                                         | 通過 |
| dataset-item-source | 以替身發布                                   | 無                   | `test_task_publication.py`                                                                                                 | 通過 |
| dataset-item-source | 沒有宣告筆數的任務沒有替身資料集             | 無                   | `test_task_publication_refused.py`、`test_dataset_sources.py`                                                              | 通過 |
| dataset-item-source | 真的版本不會被當成替身                       | 無                   | `test_dataset_sources.py`                                                                                                  | 通過 |
| dataset-item-source | 替身開啟時留下警告                           | 無                   | `test_dataset_sources.py`                                                                                                  | 通過 |
| e2e-testing         | e2e 自起的後端打開資料集替身                 | 無                   | `e2e-static-checks.test.mjs`                                                                                               | 通過 |
| e2e-testing         | 對準容器入口時不帶資料集替身的設定           | 無                   | `e2e-static-checks.test.mjs`                                                                                               | 通過 |
| iaa-calculation     | 以標記員身分到不了計算狀態與結果             | 無                   | `test_iaa_isolation.py`                                                                                                    | 通過 |
| iaa-calculation     | 介面描述裡只有回合列帶計算狀態               | 無                   | `test_iaa_isolation.py`                                                                                                    | 通過 |
| iaa-calculation     | 專案負責人與審核員只看得到計算狀態           | 無                   | `test_iaa_isolation.py`                                                                                                    | 通過 |
| runtime-config      | 正式層打開資料集替身時拒絕啟動               | 無                   | `test_dataset_stand_in_setting.py`                                                                                         | 通過 |
| runtime-config      | 資料集替身預設是關的                         | 無                   | `test_dataset_stand_in_setting.py`                                                                                         | 通過 |
| runtime-config      | 資料集替身的值不是布林時拒絕啟動             | 無                   | `test_dataset_stand_in_setting.py`                                                                                         | 通過 |
| runtime-config      | Lite 層預設不開資料集替身                    | 無                   | `docker compose config` 展開兩次：只有 `backend` 是 `false`                                                                | 通過 |
| runtime-config      | Lite 層以 .env 打開資料集替身                | 無                   | 同上，疊加 `true`：只有 `backend` 是 `true`                                                                                | 通過 |
| runtime-config      | 正式層編排不傳資料集替身的設定               | 無                   | 同上，展開 `docker-compose.prod.yml`：七個服務都沒有                                                                       | 通過 |
| task-detail         | 專案負責人看得到六個分頁                     | 03-03-S01            | `test_task_detail.py`、`test_task_detail_service.py`、`task-detail.spec.ts`                                                | 通過 |
| task-detail         | 審核員看不到成員管理                         | 03-03-S02            | `test_task_detail.py`、`test_task_detail_service.py`、`task-detail.spec.ts`                                                | 通過 |
| task-detail         | 同一人有多個角色取聯集                       | 03-03-S08            | `test_task_detail.py`、`test_task_detail_service.py`、`task-detail.spec.ts`                                                | 通過 |
| task-detail         | 任務頁面取聯集                               | 無                   | `test_task_detail_authz.py`、`task-detail-access.spec.ts`                                                                  | 通過 |
| task-detail         | 推進的布林看是不是專案負責人                 | 無                   | `test_task_detail_service.py`                                                                                              | 通過 |
| task-detail         | 專案負責人那幾格被關掉時布林回否             | 無                   | `test_task_detail_service.py`                                                                                              | 通過 |
| task-detail         | 讀取任務詳情的回應碰不到答案                 | 無                   | `test_task_detail_isolation.py`                                                                                            | 通過 |
| task-detail         | 標頭顯示任務名稱與階段                       | 03-03-S12            | `task-detail.spec.ts`、`task-detail-header.test.tsx`                                                                       | 通過 |
| task-detail         | 標頭不放主要操作                             | 03-03-S13            | `task-detail.spec.ts`、`task-detail-header.test.tsx`                                                                       | 通過 |
| task-detail         | 標頭的階段與概覽同源                         | 03-03-S15            | `task-detail.spec.ts`、`stage-label.test.ts`、`task-detail-header.test.tsx`                                                | 通過 |
| task-detail         | 窄螢幕仍取得到完整編號                       | 無                   | `task-detail.spec.ts`（03-03-S334）                                                                                        | 通過 |
| task-detail         | 載入中、找不到、無權限時麵包屑只有任務管理   | 03-03-S349           | `task-detail-access.spec.ts`、`task-detail-page.access.test.tsx`（沿用，本單沒改）                                         | 通過 |
| task-detail         | 切換語言時麵包屑的任務名稱不變               | 03-03-S350           | `task-detail.spec.ts`                                                                                                      | 通過 |
| task-overview       | 審核員讀概覽沒有發布條件                     | 無                   | `test_task_overview.py`                                                                                                    | 通過 |
| task-overview       | 標記員與非成員讀不到概覽                     | 無                   | `test_task_overview_authz.py`                                                                                              | 通過 |
| task-overview       | 概覽的回應找不到樣本與種子                   | 無                   | `test_task_publication_isolation.py`                                                                                       | 通過 |
| task-overview       | 草稿的發布條件                               | 無                   | `test_task_overview.py`                                                                                                    | 通過 |
| task-overview       | 條件和發布的結果一致                         | 無                   | `test_task_publication_refused.py`                                                                                         | 通過 |
| task-overview       | 草稿就提前揭露池不足                         | 03-03-S220           | `trial-rounds-refused.spec.ts`、`next-step-card.test.tsx`、`next-step-conditions.test.ts`                                  | 通過 |
| task-overview       | 草稿的條件都成立                             | 無                   | `next-step-conditions.test.ts`                                                                                             | 通過 |
| task-overview       | 審核員全都是仲裁者                           | 無                   | `next-step-conditions.test.ts`                                                                                             | 通過 |
| task-overview       | 沒有資料集的草稿                             | 無                   | `task-detail.spec.ts`、`next-step-conditions.test.ts`、`overview-tab.test.tsx`                                             | 通過 |
| task-overview       | 兩組資料池條件都成立                         | 無                   | `next-step-conditions.test.ts`                                                                                             | 通過 |
| task-overview       | 兩組資料池條件都不成立                       | 無                   | `next-step-conditions.test.ts`                                                                                             | 通過 |
| task-overview       | 概覽讀取失敗不影響其他分頁                   | 無                   | `overview-tab.test.tsx`                                                                                                    | 通過 |
| task-overview       | 成員改變後回到概覽                           | 無                   | `trial-rounds.spec.ts`                                                                                                     | 通過 |
| task-overview       | 草稿任務的判定框                             | 無                   | `decision-box.test.tsx`                                                                                                    | 通過 |
| task-overview       | 沒有回合資料時判定框不帶數字                 | 無                   | `decision-box.test.tsx`                                                                                                    | 通過 |
| task-overview       | 判定框依最新回合說明現況                     | 無                   | `decision-box.test.tsx`、`overview-model.test.ts`                                                                          | 通過 |
| task-overview       | 概覽顯示四張數字卡                           | 03-03-S17            | `task-detail.spec.ts`                                                                                                      | 通過 |
| task-overview       | 草稿任務的概覽                               | 03-03-S56            | `task-detail.spec.ts`、`overview-tab.test.tsx`                                                                             | 通過 |
| task-overview       | 非草稿任務沒有回合資料時也不補數字           | 無                   | `overview-metrics.test.tsx`                                                                                                | 通過 |
| task-overview       | 沒有資料集的草稿概覽                         | 無                   | `task-detail.spec.ts`、`overview-tab.test.tsx`                                                                             | 通過 |
| task-overview       | 已用試標顯示成分數                           | 03-03-S18            | `task-detail.spec.ts`、`overview-metrics.test.tsx`、`overview-model.test.ts`                                               | 通過 |
| task-overview       | 最新 IAA 沒有數值時的寫法                    | 無                   | `overview-metrics.test.tsx`、`overview-model.test.ts`                                                                      | 通過 |
| task-overview       | 草稿任務的樣本池只顯示總筆數                 | 無                   | `sample-pool-split.test.tsx`                                                                                               | 通過 |
| task-overview       | 概覽顯示樣本池分配                           | 03-03-S20            | `sample-pool-split.test.tsx`                                                                                               | 通過 |
| task-overview       | 樣本池顯示三段摘要                           | 03-03-S68            | `sample-pool-split.test.tsx`                                                                                               | 通過 |
| task-overview       | 沒有資料集時的樣本池                         | 無                   | `sample-pool-split.test.tsx`                                                                                               | 通過 |
| task-overview       | 正式標記池用完與超過五個回合                 | 無                   | `sample-pool-split.test.tsx`                                                                                               | 通過 |
| task-overview       | 樣本池只畫目前這一輪                         | 無                   | `overview-model.test.ts`、`sample-pool-split.test.tsx`                                                                     | 通過 |
| task-overview       | 概覽顯示下一步該做什麼                       | 03-03-S21            | `task-detail.spec.ts`、`next-step-card.test.tsx`                                                                           | 通過 |
| task-overview       | 草稿任務的下一步卡片                         | 無                   | `next-step-card.test.tsx`                                                                                                  | 通過 |
| task-overview       | 已完成任務的下一步卡片                       | 03-03-S57            | `task-detail.spec.ts`、`next-step-card.test.tsx`                                                                           | 通過 |
| task-overview       | 專案負責人的推進按鈕停用並說明原因           | 無                   | `next-step-card.test.tsx`                                                                                                  | 通過 |
| task-overview       | 停用的按鈕按了沒有任何請求                   | 無                   | `next-step-card.test.tsx`                                                                                                  | 通過 |
| task-overview       | 條件都成立時可以發布                         | 無                   | `next-step-card.test.tsx`                                                                                                  | 通過 |
| task-overview       | 最新回合沒算完時兩顆都停用                   | 無                   | `next-step-card.test.tsx`                                                                                                  | 通過 |
| task-overview       | 等待確認時人數不足仍可按                     | 無                   | `next-step-card.test.tsx`                                                                                                  | 通過 |
| task-overview       | 審核員的概覽是唯讀                           | 03-03-S04            | `task-detail.spec.ts`、`next-step-card.test.tsx`                                                                           | 通過 |
| task-overview       | 審核員的下一步卡片沒有條件清單               | 03-03-S64            | `task-detail.spec.ts`、`next-step-card.test.tsx`                                                                           | 通過 |
| task-overview       | 草稿任務的回合歷程沒有列                     | 無                   | `trial-round-table.test.tsx`                                                                                               | 通過 |
| task-overview       | 非草稿任務沒有回合資料時不畫假的列           | 無                   | `trial-round-table.test.tsx`                                                                                               | 通過 |
| task-overview       | 回合表有七個欄位                             | 03-03-S59            | `trial-rounds.spec.ts`、`trial-round-table.test.tsx`                                                                       | 通過 |
| task-overview       | 進行中的回合也在表上                         | 03-03-S58            | `trial-rounds.spec.ts`、`trial-round-table.test.tsx`                                                                       | 通過 |
| task-overview       | 試標回合表不畫連接線                         | 03-03-S24            | `trial-rounds.spec.ts`、`trial-round-table.test.tsx`                                                                       | 通過 |
| task-overview       | 回合結果分得出計算中與失敗                   | 03-03-S331           | `trial-rounds.spec.ts`、`trial-round-table.test.tsx`                                                                       | 通過 |
| task-overview       | 算完而且有數值的回合先不顯示數值             | 無                   | `trial-round-table.test.tsx`                                                                                               | 通過 |
| task-overview       | 兼任標記員的審核員在概覽看不到答案           | 無                   | `overview-tab.test.tsx`                                                                                                    | 通過 |
| task-publication    | 審核員與標記員發布被拒                       | 無                   | `test_task_publication_authz.py`                                                                                           | 通過 |
| task-publication    | 沒有生效角色的人發布得到找不到               | 無                   | `test_task_publication_authz.py`                                                                                           | 通過 |
| task-publication    | 沒有登入時發布                               | 無                   | `test_task_publication_authz.py`                                                                                           | 通過 |
| task-publication    | 被拒絕的人看不到內容的檢查結果               | 無                   | `test_task_publication_authz.py`                                                                                           | 通過 |
| task-publication    | 發布途中失去專案負責人角色                   | 無                   | `test_task_publication_races.py`                                                                                           | 通過 |
| task-publication    | 發布成功的回應                               | 無                   | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 請求的形狀不對                               | 無                   | `test_task_publication_authz.py`                                                                                           | 通過 |
| task-publication    | 建立任務時不預建清單                         | 03-03-S206           | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 新增回合才建立清單                           | 03-03-S207           | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 新回合不重用舊清單                           | 03-03-S208           | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 建立回合時寫入當時的指引版本                 | 03-03-S209           | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 回合釘住當時的指引版本                       | 03-03-S120           | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 退回草稿之後開新的一輪                       | 無                   | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 已發布的回合不受登錄改變影響                 | 無                   | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 平台名單以外的輸出類型也能發布               | 無                   | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 抽樣排除本輪已用過的樣本                     | 03-03-S210           | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 樣本不重疊與開關無關                         | 03-03-S256           | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 新一輪可以抽到舊樣本                         | 03-03-S328           | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 同一顆種子重現同一次抽樣                     | 無                   | `test_run_selection.py`                                                                                                    | 通過 |
| task-publication    | 每一筆剛好幾位而且筆數平均                   | 無                   | `test_task_publication.py`、`test_run_selection.py`                                                                        | 通過 |
| task-publication    | 一起標的人有變化                             | 無                   | `test_run_selection.py`                                                                                                    | 通過 |
| task-publication    | 標記員剛好等於最少標記者數                   | 無                   | `test_run_selection.py`                                                                                                    | 通過 |
| task-publication    | 平台帳號停用但任務裡仍啟用的標記員照樣被指派 | 無                   | `test_publication_facts.py`、`test_task_publication.py`                                                                    | 通過 |
| task-publication    | 正式標記筆數是扣掉試標的剩餘                 | 03-03-S214           | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 正式標記一筆一個人且輪流分派                 | 03-03-S215           | `test_task_publication.py`、`test_run_selection.py`                                                                        | 通過 |
| task-publication    | 一個任務只能發一次正式標記                   | 03-03-S216           | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 試標不得吃光正式標記池                       | 03-03-S217           | `test_task_publication_refused.py`、`trial-rounds-refused.spec.ts`                                                         | 通過 |
| task-publication    | 正式池為 0 擋下發布                          | 03-03-S218           | `test_task_publication_refused.py`、`trial-rounds-refused.spec.ts`                                                         | 通過 |
| task-publication    | 資料池不足與 IAA 分開講                      | 03-03-S219           | `trial-rounds-refused.spec.ts`                                                                                             | 通過 |
| task-publication    | 繞過按鈕直接發布也失敗                       | 03-03-S221           | `test_task_publication_refused.py`                                                                                         | 通過 |
| task-publication    | 標記員人數不足擋下發布                       | 03-03-S311           | `test_task_publication_refused.py`、`trial-rounds-refused.spec.ts`                                                         | 通過 |
| task-publication    | 審核員不足一位擋下發布                       | 03-03-S312           | `test_task_publication_refused.py`、`trial-rounds-refused.spec.ts`                                                         | 通過 |
| task-publication    | 人數檢查看的是現在還在不在                   | 03-03-S313           | `test_task_publication_refused.py`                                                                                         | 通過 |
| task-publication    | 發布時非仲裁者的審核員歸零                   | 03-03-S263           | `test_task_publication_refused.py`                                                                                         | 通過 |
| task-publication    | 還在算或算失敗時擋下發布                     | 無                   | `test_task_publication_refused.py`                                                                                         | 通過 |
| task-publication    | 算完但沒有數值時可以發布                     | 無                   | `test_task_publication_refused.py`                                                                                         | 通過 |
| task-publication    | 同時缺修訂紀錄、標記員與資料池               | 無                   | `test_task_publication_refused.py`                                                                                         | 通過 |
| task-publication    | 第二回合起要填修訂紀錄                       | 03-03-S211           | `test_task_publication_refused.py`、`trial-rounds-refused.spec.ts`                                                         | 通過 |
| task-publication    | 第一回合不必填修訂紀錄                       | 03-03-S212           | `test_task_publication.py`                                                                                                 | 通過 |
| task-publication    | 勾未變更仍要填理由                           | 03-03-S213           | `test_task_publication_refused.py`、`trial-rounds-refused.spec.ts`                                                         | 通過 |
| task-publication    | 修訂紀錄的其他錯誤                           | 無                   | `test_task_publication_refused.py`                                                                                         | 通過 |
| task-publication    | 兩位負責人同時發布                           | 無                   | `test_task_publication_races.py`                                                                                           | 通過 |
| task-publication    | 畫面上的回合已經過時                         | 無                   | `test_task_publication_replay.py`                                                                                          | 通過 |
| task-publication    | 狀態不允許發布                               | 無                   | `test_task_publication_replay.py`                                                                                          | 通過 |
| task-publication    | 停用標記員和發布同時發生                     | 無                   | `test_task_publication_races.py`                                                                                           | 通過 |
| task-publication    | 儲存抽樣設定和發布同時發生                   | 無                   | `test_task_publication_races.py`                                                                                           | 通過 |
| task-publication    | 發布是全有或全無                             | 03-03-S222           | `test_task_publication_rollback.py`                                                                                        | 通過 |
| task-publication    | 重送發布回傳原結果                           | 03-03-S223           | `test_task_publication_replay.py`                                                                                          | 通過 |
| task-publication    | 同一個鍵帶不同內容                           | 無                   | `test_task_publication_replay.py`                                                                                          | 通過 |
| task-publication    | 同一個請求同時送達兩次                       | 無                   | `test_task_publication_races.py`                                                                                           | 通過 |
| task-publication    | 紀錄不含答案                                 | 03-03-S260           | `test_task_publication_isolation.py`                                                                                       | 通過 |
| task-publication    | 被拒絕與重送不寫紀錄                         | 無                   | `test_task_publication_isolation.py`                                                                                       | 通過 |
| task-publication    | 每一種發布回應都找不到樣本與修訂紀錄         | 無                   | `test_task_publication_isolation.py`                                                                                       | 通過 |
| task-publication    | 標記員讀得到的地方沒有發布的內容             | 無                   | `test_task_publication_isolation.py`                                                                                       | 通過 |
| task-publication    | 仲裁者留空不擋發布但要警示                   | 03-03-S314           | `trial-rounds-refused.spec.ts`、`publish-confirm-dialog.test.tsx`                                                          | 通過 |
| task-publication    | 取消發布確認                                 | 無                   | `publish-confirm-dialog.test.tsx`                                                                                          | 通過 |
| task-publication    | 有仲裁者的第一回合直接送出                   | 無                   | `overview-tab.test.tsx`                                                                                                    | 通過 |
| task-publication    | 缺項時在畫面上擋下                           | 無                   | `revision-notes-dialog.test.tsx`                                                                                           | 通過 |
| task-publication    | 切換勾選時文字留著                           | 無                   | `revision-notes-dialog.test.tsx`                                                                                           | 通過 |
| task-publication    | 修訂欄位太長                                 | 無                   | `revision-notes-dialog.test.tsx`                                                                                           | 通過 |
| task-publication    | 關掉對話框就清空                             | 無                   | `overview-tab.test.tsx`                                                                                                    | 通過 |
| task-publication    | 連按兩次只送一次                             | 無                   | `overview-tab.test.tsx`、`use-publish-task.test.tsx`                                                                       | 通過 |
| task-publication    | 發布成功後的畫面                             | 無                   | `overview-tab.test.tsx`                                                                                                    | 通過 |
| task-publication    | 發布還沒完成時離開                           | 無                   | `task-detail-page.publishing.test.tsx` 前三則                                                                              | 通過 |
| task-publication    | 切走再回來                                   | 無                   | `task-detail-page.publishing.test.tsx`；`trial-rounds-acceptance.spec.ts`（新增）                                          | 通過 |
| task-publication    | 沒有東西會遺失時不問                         | 無                   | `task-detail-page.publishing.test.tsx` 後兩則                                                                              | 通過 |
| task-publication    | 資料池與人數都不足                           | 無                   | `overview-tab.test.tsx`、`publication-errors.test.ts`                                                                      | 通過 |
| task-publication    | 任務剛有變動                                 | 無                   | `overview-tab.test.tsx`、`publication-errors.test.ts`                                                                      | 通過 |
| task-publication    | 發布之後讀不到新的資料                       | 無                   | `overview-tab.test.tsx`「發布後讀不回來」「409 而且讀不回來」                                                              | 通過 |
| task-publication    | 被拒絕的原因有不認得的代碼                   | 無                   | `overview-tab.test.tsx`、`publication-errors.test.ts`                                                                      | 通過 |
| task-publication    | 沒有收到發布的結果                           | 無                   | `task-detail-page.publishing.test.tsx`、`overview-tab.test.tsx`、`publication-errors.test.ts`、`use-publish-task.test.tsx` | 通過 |
| task-publication    | 發布時失去權限                               | 無                   | `task-detail-page.access.test.tsx`                                                                                         | 通過 |
| task-settings       | 專案負責人與審核員讀到相同的欄位集合         | 無                   | `test_task_settings_read.py`、`test_task_settings_sections_read.py`、`test_task_settings_thresholds_read.py`               | 通過 |
| task-settings       | 沒上傳過設定檔時檔名是空值                   | 無                   | `test_task_settings_read.py`                                                                                               | 通過 |
| task-settings       | 建立者帳號已刪除時只回短碼                   | 無                   | `test_task_settings_read.py`                                                                                               | 通過 |
| task-settings       | 欄位用途只有欄位名稱與用途                   | 無                   | `test_task_settings_read.py`（沿用）                                                                                       | 通過 |
| task-settings       | 審核設定只回人數                             | 無                   | `test_task_settings_sections_read.py`                                                                                      | 通過 |
| task-settings       | 隔離沒有變動過                               | 無                   | `test_task_settings_sections_read.py`；API 實測 `isolationLastChange: null`                                                | 通過 |
| task-settings       | 每個輸出類型帶目標門檻與生效門檻             | 無                   | `test_task_settings_thresholds_read.py`                                                                                    | 通過 |
| task-settings       | 讀取設定帶最新回合的實際筆數                 | 無                   | `test_task_settings_sections_read.py`                                                                                      | 通過 |
| task-settings       | 關掉資料隔離沒帶確認被擋                     | 無                   | `test_task_sampling_update.py`（needs the confirmation）                                                                   | 通過 |
| task-settings       | 關掉資料隔離要先警示                         | 03-03-S134           | `test_task_sampling_update.py`、`task-settings-sections.spec.ts`                                                           | 通過 |
| task-settings       | 關掉之後再打開各寫一筆                       | 無                   | `test_task_sampling_update.py`（recorded each time）；S257–S259 的 E2E                                                     | 通過 |
| task-settings       | 隔離沒變不寫紀錄                             | 無                   | `test_task_sampling_update.py`（sending back what was read）                                                               | 通過 |
| task-settings       | 抽樣設定的檢視欄位                           | 03-03-S121           | `task-settings-sections.spec.ts`                                                                                           | 通過 |
| task-settings       | 抽樣設定不重複顯示回合                       | 03-03-S122           | `task-settings-sections.spec.ts`                                                                                           | 通過 |
| task-settings       | 小樣本忠告不擋操作                           | 03-03-S124           | `task-settings-sections.spec.ts`                                                                                           | 通過 |
| task-settings       | 抽樣筆數 5 筆以上沒有忠告                    | 無                   | `sampling-view.test.tsx`（no advice at 5）                                                                                 | 通過 |
| task-settings       | 資料隔離預設開啟                             | 03-03-S133           | `task-settings-sections.spec.ts`、`step-three-card.test.tsx`                                                               | 通過 |
| task-settings       | 抽樣設定在任務詳情看到同一份                 | 無                   | `test_task_create.py`、`task-settings-sections.spec.ts`                                                                    | 通過 |
| task-settings       | 隔離異動顯示最後一筆                         | 無                   | `sampling-view.test.tsx`；S257–S259 的 E2E                                                                                 | 通過 |
| task-settings       | 已建立的回合顯示實際筆數                     | 03-03-S123           | `task-settings-sections.spec.ts`、`sampling-view.test.tsx`                                                                 | 通過 |
| task-settings       | 回到草稿後顯示存著的值                       | 無                   | `sampling-view.test.tsx`                                                                                                   | 通過 |

沒有寫在 spec 卻出現的行為：沒有發現。

### 規格頁驗收標準覆蓋

38 條：35 條已驗證、2 條部分驗證、1 條移出。

| 原規格頁 | 驗收標準（ID 與 Scenario 名稱）   | 去處                      | 本次驗到哪裡、證據與移交來源                                                                   |
| :------- | :-------------------------------- | :------------------------ | :--------------------------------------------------------------------------------------------- |
| 03-03    | S24 試標回合表不畫連接線          | 已驗證                    | `trial-rounds.spec.ts`（由 #763 整條移交）                                                     |
| 03-03    | S58 進行中的回合也在表上          | 已驗證                    | `trial-rounds.spec.ts`（由 #763 整條移交）                                                     |
| 03-03    | S59 回合表有七個欄位              | 已驗證                    | `trial-rounds.spec.ts`（由 #763 整條移交）                                                     |
| 03-03    | S120 回合釘住當時的指引版本       | 已驗證                    | `test_task_publication.py`（由 #766 整條移交）                                                 |
| 03-03    | S123 已建立的回合顯示實際筆數     | 已驗證                    | `task-settings-sections.spec.ts`（由 #766 整條移交）                                           |
| 03-03    | S206 建立任務時不預建清單         | 已驗證                    | `test_task_publication.py`；API 實測（本單）                                                   |
| 03-03    | S207 新增回合才建立清單           | 已驗證                    | `test_task_publication.py`；API 實測（本單）                                                   |
| 03-03    | S208 新回合不重用舊清單           | 已驗證                    | `test_task_publication.py`；API 實測（本單）                                                   |
| 03-03    | S209 建立回合時寫入當時的指引版本 | 已驗證                    | `test_task_publication.py`；API 實測（本單）                                                   |
| 03-03    | S210 抽樣排除本輪已用過的樣本     | 已驗證                    | `test_task_publication.py`；API 實測 R1、R2 沒有重疊（本單）                                   |
| 03-03    | S211 第二回合起要填修訂紀錄       | 已驗證                    | `trial-rounds-refused.spec.ts`；API 實測（本單）                                               |
| 03-03    | S212 第一回合不必填修訂紀錄       | 已驗證                    | `test_task_publication.py`；API 實測（本單）                                                   |
| 03-03    | S213 勾未變更仍要填理由           | 已驗證                    | `trial-rounds-refused.spec.ts`；API 實測（本單）                                               |
| 03-03    | S214 正式標記筆數是扣掉試標的剩餘 | 已驗證                    | `test_task_publication.py`；API 實測 100 − 40 = 60（本單）                                     |
| 03-03    | S215 正式標記一筆一個人且輪流分派 | 已驗證                    | `test_task_publication.py`；API 實測 27、27、26（本單）                                        |
| 03-03    | S216 一個任務只能發一次正式標記   | 已驗證                    | `test_task_publication.py`；API 實測 409（本單）                                               |
| 03-03    | S217 試標不得吃光正式標記池       | 已驗證                    | `trial-rounds-refused.spec.ts`、`test_task_publication_refused.py`（本單）                     |
| 03-03    | S218 正式池為 0 擋下發布          | 已驗證                    | `trial-rounds-refused.spec.ts`、`test_task_publication_refused.py`（本單）                     |
| 03-03    | S219 資料池不足與 IAA 分開講      | 已驗證                    | `trial-rounds-refused.spec.ts`；API 實測（本單）                                               |
| 03-03    | S220 草稿就提前揭露池不足         | 已驗證                    | `trial-rounds-refused.spec.ts`（本單）                                                         |
| 03-03    | S221 繞過按鈕直接發布也失敗       | 已驗證                    | `test_task_publication_refused.py`；API 實測（本單）                                           |
| 03-03    | S222 發布是全有或全無             | 已驗證                    | `test_task_publication_rollback.py`（本單）                                                    |
| 03-03    | S223 重送發布回傳原結果           | 已驗證                    | `test_task_publication_replay.py`；`trial-rounds-acceptance.spec.ts`（回應遺失後重按）（本單） |
| 03-03    | S255 隔離開著仍可同檔匯出兩階段   | clarification 移出 → #770 | 動作是匯出，本單沒有匯出                                                                       |
| 03-03    | S256 樣本不重疊與開關無關         | 已驗證                    | `test_task_publication.py`（本單）                                                             |
| 03-03    | S257 關隔離要高風險確認           | 已驗證                    | `task-settings-sections.spec.ts`（本單）                                                       |
| 03-03    | S258 開啟隔離不需二次確認         | 已驗證                    | `task-settings-sections.spec.ts`（本單）                                                       |
| 03-03    | S259 隔離變動各寫一筆紀錄         | 已驗證                    | `task-settings-sections.spec.ts`（本單）                                                       |
| 03-03    | S260 紀錄不含答案                 | 已驗證                    | `test_task_publication_isolation.py`；API 實測（本單）                                         |
| 03-03    | S263 發布時非仲裁者的審核員歸零   | 已驗證                    | `test_task_publication_refused.py`；`trial-rounds-acceptance.spec.ts`（畫面）（本單）          |
| 03-03    | S274 抽樣讀不到答案               | 部分驗證 → #1199          | `test_task_publication_isolation.py`；待驗：真實受保護紀錄的那一半（本單）                     |
| 03-03    | S275 清單不帶測試集標記           | 部分驗證 → #1199          | `test_task_publication_isolation.py`；待驗：真實受保護紀錄的那一半（本單）                     |
| 03-03    | S311 標記員人數不足擋下發布       | 已驗證                    | `trial-rounds-refused.spec.ts`、`test_task_publication_refused.py`（本單）                     |
| 03-03    | S312 審核員不足一位擋下發布       | 已驗證                    | `trial-rounds-refused.spec.ts`、`test_task_publication_refused.py`（本單）                     |
| 03-03    | S313 人數檢查看的是現在還在不在   | 已驗證                    | `test_task_publication_refused.py`（本單）                                                     |
| 03-03    | S314 仲裁者留空不擋發布但要警示   | 已驗證                    | `trial-rounds-refused.spec.ts`（本單）                                                         |
| 03-03    | S328 新一輪可以抽到舊樣本         | 已驗證                    | `test_task_publication.py`；API 實測（本單）                                                   |
| 03-03    | S331 回合結果分得出計算中與失敗   | 已驗證                    | `trial-rounds.spec.ts`（由 #763 整條移交）                                                     |

另外由 #763 接手的七條，不算在 38 條裡：

| 原規格頁 | 驗收標準（ID 與 Scenario 名稱） | 去處             | 本次驗到哪裡、證據與移交來源                                                                                 |
| :------- | :------------------------------ | :--------------- | :----------------------------------------------------------------------------------------------------------- |
| 03-03    | S12 標頭顯示任務名稱與階段      | 已驗證           | `task-detail.spec.ts`（由 #763 移交有回合資料的那一半）                                                      |
| 03-03    | S15 標頭的階段與概覽同源        | 已驗證           | `task-detail.spec.ts`（由 #763 移交有回合資料的那一半）                                                      |
| 03-03    | S18 已用試標顯示成分數          | 部分驗證 → #1199 | `task-detail.spec.ts`；待驗：真實資料集的總筆數（由 #763 移交有回合資料的那一半）                            |
| 03-03    | S20 概覽顯示樣本池分配          | 已驗證           | `task-detail.spec.ts`（由 #763 移交有回合資料的那一半）                                                      |
| 03-03    | S21 概覽顯示下一步該做什麼      | 部分驗證 → #1147 | `task-detail.spec.ts`；待驗：等待 IAA 確認的人數、IAA 與提醒，以及其他狀態（由 #763 移交有回合資料的那一半） |
| 03-03    | S66 等待 IAA 確認落在試標階段   | 已驗證           | `task-detail.spec.ts`（由 #763 移交有回合資料的那一半）                                                      |
| 03-03    | S68 樣本池顯示三段摘要          | 部分驗證 → #1199 | `task-detail.spec.ts`；待驗：真實資料集的總筆數（由 #763 移交有回合資料的那一半）                            |

接手的 #770、#1199、#1147 都還開著，本文都已寫到這些編號。

`17a09cc9` 併入的規格 PR #1223 在 03-03 新增 S370 到 S376 並改寫 S190，都標「變更 #1147」，#1147 本文已列入，不屬本單。

### Decision Table

全部以 API 實測，兩種資料庫各一次。

| 系統角色             | 任務成員身分                 | 發布（內容合法或亂寫）          | 讀概覽                                                | 結果 |
| :------------------- | :--------------------------- | :------------------------------ | :---------------------------------------------------- | :--- |
| 一般使用者           | 專案負責人                   | `201`；內容有錯才看得到檢查結果 | `200`，有 `publications`                              | 通過 |
| 一般使用者           | 審核員                       | `403`                           | `200`，`publications` 是 `null`，其他欄位和負責人相同 | 通過 |
| 一般使用者           | 審核員兼標記員               | `403`                           | 同上                                                  | 通過 |
| 一般使用者           | 標記員                       | `403`                           | `403`                                                 | 通過 |
| 一般使用者           | 停用或移除的負責人、沒有角色 | `404`                           | `404`                                                 | 通過 |
| 系統管理員           | 沒有任務角色                 | `404`                           | `404`                                                 | 通過 |
| 沒有登入、登入已撤銷 | —                            | `401`                           | `401`                                                 | 通過 |

- 停用、移除、外人、系統管理員、不存在的任務、編號不是 UUID，六種 `404` 的內文除了時間與追蹤碼完全相同
- 沒有權限的人送不認得的種類、錯的鍵與兩萬字，仍是 `403` 或 `404`，沒有 `errors`；不帶 CSRF 是 `403 CSRF_FAILED`

| 任務狀態             | 動作與輸入                                                              | 結果                                              |
| :------------------- | :---------------------------------------------------------------------- | :------------------------------------------------ |
| 草稿                 | 沒有鍵、鍵不是 UUID、不認得的種類、少一欄、多一欄                       | 都是 `422`，沒有寫入                              |
| 草稿                 | 內容超過 2 MiB                                                          | `413`                                             |
| 草稿                 | 開始正式標記                                                            | `409`                                             |
| 草稿                 | 兩位負責人同時發布 R1                                                   | 一個 `201`、一個 `409`，只有一個 R1               |
| 草稿                 | 沒有資料集；人數不足而且審核員全是仲裁者                                | `400`，一次列完缺口                               |
| 試標中               | 同一個鍵重送；同一個鍵換內容；再發布一次                                | `200` 而且 `data` 相同；`409`；`409`              |
| 等待 IAA 確認        | 還在算、算失敗                                                          | 兩種發布都是 `400 iaa_not_computed`               |
| 等待 IAA 確認        | R2 不填、理由是空白、10,001 字、含 NUL、兩種摘要都填、10,000 個表情符號 | 前五種 `400` 並指到欄位；最後一種長度可以         |
| 等待 IAA 確認        | `latestRoundNo` 過時                                                    | `409`                                             |
| 等待 IAA 確認        | 同一個 R2 請求同時送兩次                                                | `201` 與 `200`，`data` 相同                       |
| 等待 IAA 確認        | 池是 0、IAA 有數值時開始正式標記                                        | `400`，只有 `official_pool_short`                 |
| 等待 IAA 確認        | 21 筆、已用 20 筆，再抽 20 筆                                           | `400`，沒有自動縮小                               |
| 正式標記中           | 再開始一次；重送 R1                                                     | `409`；`200`，內容沒變                            |
| 舊的一輪關閉後的草稿 | 發布 R1                                                                 | `cycleNo` 2、`roundNo` 1，20 筆裡至少 19 筆是舊的 |

**發布寫進資料庫的內容**（100 筆、每回合 20 筆、每筆 2 位、5 位標記員，兩種資料庫相同）：

| 執行     | 筆數 | 每人 | 每兩人一起標    | 留存                                                                     |
| :------- | :--- | :--- | :-------------- | :----------------------------------------------------------------------- |
| R1       | 20   | 8    | 十種組合各 2 次 | 指引版本 1、要求 20 筆、每筆 2 位、`single_label` 的指標名稱與門檻 `0.8` |
| R2       | 20   | 8    | 十種組合各 2 次 | 同上，加上兩欄修訂紀錄                                                   |
| 正式標記 | 60   | 12   | —               | 同上，沒有要求筆數                                                       |

三份清單合起來剛好 100 筆，沒有一筆出現兩次。狀態紀錄恰好三筆，只有前後狀態與原因碼。

### 畫面對照

照 `ui-design.md`「版面與控制項對照」逐區塊看，每種狀態各拍 1470、768、390 三種寬度、兩種主題；概覽另拍中文與英文。截圖沒有提交。

| 區塊                     | 來源（原型視圖）            | 視窗寬度       | 畫面狀態               | 預期與實際                                                            | 證據                                     | 結果                                          |
| :----------------------- | :-------------------------- | :------------- | :--------------------- | :-------------------------------------------------------------------- | :--------------------------------------- | :-------------------------------------------- |
| 標頭                     | `#tab-overview`             | 1470、390      | 試標中 R1              | 名稱右邊是一般文字的階段與回合；390 換到下一行                        | 截圖 `running-*`、`waiting-*`            | 相符                                          |
| 數字卡                   | 同上                        | 1470、768、390 | 草稿、等待確認         | 1470 四張一列；768 與 390 兩欄；沒有溢出                              | 截圖 `draft-*`、`waiting-*`              | 相符                                          |
| 樣本池                   | 同上                        | 1470、390      | 草稿、一個與兩個回合   | 草稿整條中性色；有回合時每段一色，圖例同順序                          | 樣式腳本；截圖                           | 相符；E1、E4 已核可例外                       |
| 樣本池                   | 同上                        | 1470           | 六個回合               | R6 和 R1 同是 `rgb(99, 102, 241)`，不相鄰，正式是 `rgb(20, 184, 166)` | 瀏覽器實測                               | 待維護者確認（W11）                           |
| 下一步，草稿             | 同上                        | 1470、768、390 | 條件都滿足、資料池不足 | 按鈕靠右；390 和卡片內容同寬                                          | 樣式腳本；`trial-rounds.spec.ts` 的 390  | 已核可例外 E1、E2；待維護者確認（W1）         |
| 下一步，等待確認         | `#param-status`             | 1470、768、390 | 算不出數值             | 1470 三顆同一列；390 三顆等寬等高、字在按鈕裡換行                     | 樣式腳本；截圖 `waiting-*`               | 已核可例外 E2；待維護者確認（W1、W3、W4）     |
| 下一步，審核員           | `#role-reviewer`            | 1470           | 等待確認               | 三顆都停用、都有「（唯讀）」，一句說明，沒有條件清單                  | 瀏覽器實測                               | 相符                                          |
| 回合表                   | `#tab-overview`             | 1470、390      | 一到六個回合           | 七欄、沒有直線、日期一行；390 在自己的框內左右捲，頁面不左右滑        | `trial-rounds.spec.ts`；樣式腳本         | 相符；待維護者確認（W5、W6）                  |
| 發布確認                 | `#modal-publish-no-arbiter` | 1470           | 沒有仲裁者             | 焦點在「取消」，標題與說明逐字相同                                    | 樣式腳本；`trial-rounds-refused.spec.ts` | 已核可例外 E1、E2；待維護者確認（W1）         |
| 修訂紀錄                 | 等待確認後按 R2             | 1470、768、390 | 缺項                   | 紅框與紅字在各自欄位下方，焦點在第一個錯的欄位；兩顆按鈕看得到        | 樣式腳本；截圖 `notes-*`                 | 已核可例外 E1、E2；待維護者確認（W1、W2、W7） |
| 送出中                   | 無                          | 1470           | 送出中                 | 轉圈、`aria-busy`，寬度 86px 變 110px，沒有變窄；連按兩次一個請求     | 瀏覽器實測                               | 待維護者確認（W8）                            |
| 設定分頁，每回合抽樣筆數 | `#param-section-sampling`   | 1470           | 已有回合               | 顯示實際筆數                                                          | `task-settings-sections.spec.ts`（S123） | 相符                                          |

樣式腳本 `node scripts/compare-prototype-impl.mjs openspec/changes/trial-rounds/style-map.json --frontend <前端>`，五個「[範例] …」任務由暫時的測試重新建立，資料庫隨測試清掉：

```text
TOTAL: 85 element(s), 0 difference(s), 0 data colour(s), 82 exception(s), 0 error(s)
```

82 筆例外是 E1 34 筆、E2 34 筆、W1 12 筆、W2 2 筆，都有登記。E1 的依據是 F6 取值通則、E2 是維護者的裁定、E4 是規格條文，都有效。

其他瀏覽器實測：

- **鍵盤**：`Enter` 發布 R1，連按兩次只有一個請求，成功後焦點在卡片標題。修訂紀錄的 Tab 順序是第一欄、勾選框、第二欄、取消、建立；`Esc` 關閉後焦點回到按鈕，內容清空
- **請求**：發布 R1 後恰好是一個發布、任務詳情與概覽各讀一次
- **四種狀態**：骨架與「載入中」；`500` 只影響概覽，按「重試」恢復；沒有回合與沒有資料集各有說明；沒有權限換成整頁
- **回應遺失**：後端其實已經建立 R2，畫面說沒有收到結果、內容留著；再按一次用同一個鍵與同一份內容，仍只有一個 R2
- **登入過期時發布**：回到登入頁（缺陷 1 修正後）
- **瀏覽器儲存**：只有語言與工作頁籤；`document.cookie` 只讀得到 CSRF

### 待維護者確認

| 編號 | 區塊             | 與原型的差異                                      | 看到的結果                                                                            |
| :--- | :--------------- | :------------------------------------------------ | :------------------------------------------------------------------------------------ |
| W1   | 八顆按鈕         | 字重 500，原型 600                                | 淺色與深色都是 500                                                                    |
| W2   | 修訂紀錄的文字框 | 內距 12px，原型 8px 10px；最小高 100px，原型 88px | 內距量到 12px，兩種主題相同                                                           |
| W3   | 退回草稿         | 停用，寫「退回草稿尚未開放」                      | 和登記相同；#1147 做好後拿掉                                                          |
| W4   | 條件清單、回合表 | 等待確認少人數、IAA 與提醒列；沒有分隔列          | 和登記相同；由 #1147 補上                                                             |
| W5   | Std 欄           | 一律 `—`                                          | 和登記相同。**規格 PR #1223 已改成算不出數值時也寫「無法計算」（S372）**，由 #1147 改 |
| W6   | 已有數值的回合   | IAA 寫 `—`、結果寫「無法判定」                    | 和登記相同，頁面找不到數值；#1223 已定寫法，由 #1147 改                               |
| W7   | 修訂紀錄         | 點遮罩不關閉                                      | 點遮罩後字都在；`Esc` 與「取消」會關閉並清空                                          |
| W8   | 送出中           | 對話框留到有結果才關                              | 送出中按 `Esc` 與「取消」都沒有作用，欄位唯讀                                         |
| W9   | 計算中           | 算完後畫面不會自己更新                            | 要重新整理或切換分頁才看得到新狀態                                                    |
| W10  | 草稿，沒有資料集 | 第一列寫「這個任務還沒有資料集」                  | 和登記相同；#1199 之前正式環境都是這樣                                                |
| W11  | 第六回合起的顏色 | 五色循環                                          | R6 和 R1 同色，圖例寫出 R6                                                            |

**挑標記員的規則（`clarification.md` Q1）**。維護者選的是照成員清單輪流；主 session 多加一條：筆數一樣少時，先挑最少一起標過的人。4 位標記員 A 到 D、每筆 2 位、6 筆：

| 筆       | 1   | 2   | 3   | 4   | 5   | 6   | 每人 | 出現的組合       |
| :------- | :-- | :-- | :-- | :-- | :-- | :-- | :--- | :--------------- |
| 現在     | A+B | C+D | A+C | B+D | A+D | B+C | 3 筆 | 六種各一次       |
| 單純輪流 | A+B | C+D | A+B | C+D | A+B | C+D | 3 筆 | 只有兩種，各三次 |

兩種做法每個人的筆數都一樣。要改回單純輪流，只動 `run_selection.py` 的一個函式；已發布的回合不會跟著變。

補寫的文字（規格與原型都沒有）：

| #   | 中文                                                         | English                                                                                              | 看到的地方                                   |
| :-- | :----------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- | :------------------------------------------- |
| N1  | 這個任務還沒有資料集                                         | This task has no dataset yet                                                                         | 草稿的條件清單                               |
| N2  | 資料集還沒有準備好，暫時不能發布                             | The dataset isn't ready, so nothing can be published yet                                             | 只有單元測試看得到，#1199 之前沒有來源會觸發 |
| N3  | 任務剛剛有變動，這次沒有發布。畫面已更新，請確認後再試一次。 | The task just changed, so nothing was published. The page is up to date now; check it and try again. | 另一人先建立 R2 後的通知                     |
| N4  | 沒有收到發布的結果。請再按一次，不會重複發布。               | We didn't get the result. Press the button again; it won't publish twice.                            | 斷線後的通知                                 |
| N5  | 最多 10,000 字，目前 {count} 字，請刪減後再建立。            | Up to 10,000 characters. This one has {count}. Shorten it before creating the round.                 | 修訂紀錄，實測「目前 10,001 字」             |
| N6  | 內容有無法儲存的字元，請重新輸入這一欄。                     | This field has characters that can't be saved. Type it again.                                        | 只有單元測試看得到                           |
| N7  | 退回草稿尚未開放                                             | Back to draft isn't available yet                                                                    | 等待確認的按鈕下方                           |

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                                                                  | 結果 |
| :----------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | API 實測：項目對加上自由文字與單一標籤兩種輸出，同一條路徑發布成功；留存自由文字是沒有指標與門檻、單一標籤是 `0.8`。平台名單以外的類型由 `test_task_publication.py` 驗                                                                                                                    | 通過 |
| 6 測試集答案不外露 | API 實測：標記員、兼任標記員的審核員、審核員與負責人讀 15 個端點，連同所有發布與被拒絕的回應共 123 個，都找不到樣本識別碼、種子、清單摘要與修訂紀錄。標記員讀任務的五種端點都是 `403`，任務列表的欄位和發布前相同。服務日誌也找不到修訂紀錄。瀏覽器那一半是 `trial-rounds-access.spec.ts` | 通過 |

概覽給審核員與負責人的回合列只有計算狀態；數值 `0.8231` 在回應與頁面都找不到。

### DoD

| 項目                             | 結果         | 證據                                                                                                                                                                                                                                                                                                                    |
| :------------------------------- | :----------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scenario、覆蓋表、Decision Table | 通過         | 見上                                                                                                                                                                                                                                                                                                                    |
| 後端，本單動到的範圍             | 通過         | SQLite 1299 個通過；PostgreSQL 16 1299 個通過，都沒有略過                                                                                                                                                                                                                                                               |
| 後端整套                         | 由 CI 證明   | PR #1217 的 `backend-sqlite`、`backend-postgres`、`backend-redis`                                                                                                                                                                                                                                                       |
| 前端                             | 通過         | CI 的 `frontend`（lint、型別、測試、建置）在 `17a09cc9` 通過。本機跑任務詳情的 96 個檔時，機器負載超過 60，4 則失敗；那 4 個檔單獨跑兩次，40 則都通過                                                                                                                                                                   |
| E2E，本單動到的範圍              | 通過         | 98 個通過：試標的四個檔、`task-detail.spec.ts`、`task-settings-sections.spec.ts`                                                                                                                                                                                                                                        |
| E2E 整套                         | 由 CI 證明   | 同一個 PR 的 `e2e (1)` 到 `(4)`、`e2e (matrix)`、`e2e-checks`                                                                                                                                                                                                                                                           |
| migration，SQLite                | 通過         | 有 8 個任務、11 次執行、552 個指派時降一版再升：各表列數不變，欄位拿掉又補回，值和原本相同；`alembic check` 沒有差異                                                                                                                                                                                                    |
| migration，PostgreSQL 16         | 通過         | 同上，數字相同                                                                                                                                                                                                                                                                                                          |
| 建置與啟動                       | 通過         | 前後端都起得來；整套建置見 CI 的 `frontend`、`compose`                                                                                                                                                                                                                                                                  |
| 契約                             | 通過         | `pnpm api:sync` 後沒有差異                                                                                                                                                                                                                                                                                              |
| 端點權限文件                     | 通過         | `endpoint-authorization.mdx` 兩列和實測相同                                                                                                                                                                                                                                                                             |
| 替身的設定                       | 通過         | Lite 層預設 `false`、可打開；正式層七個服務都沒有；設了 `DATABASE_URL` 又打開時以 `1` 結束，訊息沒有密碼                                                                                                                                                                                                                |
| 文件與規格                       | 通過         | `pnpm check:specs`、`pnpm check:er`、`openspec validate --strict`；沒有改 `docs/specs/` 與 `design/`                                                                                                                                                                                                                    |
| CI                               | 合併前要全綠 | `17a09cc9` 的那一輪（run 51105776732）：後端兩種資料庫、`frontend`、E2E 全部、`semgrep`、`api-contract`、`compose`、`specs`、Ubuntu 與 Windows 的 hooks 都通過；`hooks (macos-latest)` 因為排不到機器被取消，不是測試失敗。本單改到 `scripts/` 與 `.github/`，合併前要重跑它。`b8ea7736` 的那一輪在寫這份報告時還沒跑完 |

### 人工驗收步驟（留作紀錄）

1. **啟動**（Lite 層，不設 `DATABASE_URL`）：
   - `pnpm install`，再 `cd backend && uv sync`
   - 在 `.env` 寫 `DATASET_SOURCE_STAND_IN_ENABLED=true`、`IAA_STAND_IN_ENABLED=true`，並填 `DEV_SEED_ADMIN_EMAIL`、`DEV_SEED_ADMIN_NAME`、`DEV_SEED_ADMIN_PASSWORD`
   - `pnpm run dev`；前端 `http://localhost:5173`，後端 `http://localhost:8000`
2. **用什麼身分登入**：先用 `.env` 填的管理員登入，在使用者管理建立一位負責人、兩位標記員與一位審核員；沒有寄信服務時，用 `e2e/shared/account_db.py add --email … --name …` 建立，密碼從標準輸入給。之後用負責人登入
3. **準備任務**：任務管理 › 新增任務，上傳 100 筆的資料，每回合抽樣 10 筆；在「成員管理」加入兩位標記員與審核員，在「設定」› 審核設定勾選審核員、不選仲裁者
4. **每一步預期看到什麼**：
   - 概覽：四張卡是 `—`、`—`、`0 / 100`、`100`；三列都是「已滿足」
   - 按「新增試標回合 R1」：先問「發布試標回合 R1？」，按「發布」
   - 通知「已建立試標回合」；標頭「試標階段 · 第 1 回合」；卡片是 `R1`、`10 / 100`、`90`；回合表多一列「進行中」
   - #1147 之前沒有結束回合的按鈕：在 `backend/` 執行 `PYTHONPATH=. SQLITE_PATH=<資料庫檔> uv run python ../e2e/shared/task_db.py finish-round --task <任務編號> --iaa uncomputable`，再重新整理
   - 按「新增試標回合 R2」：確認後出現修訂紀錄；空著按「建立 R2」，兩個欄位下方各一句紅字；填好再按，標頭變成第 2 回合
   - 再結束一次，按「開始正式標記」：標頭「正式標記中」，判定框「正式標記進行中，共 80 筆」
5. **刻意要試的失敗路徑**：
   - 用審核員打開同一個任務：按鈕都停用、有「（唯讀）」，沒有條件清單
   - 用標記員貼上同一個網址：被帶回任務列表並說明沒有權限
   - 在成員管理停用一位標記員，草稿的按鈕停用，那一列寫「標記員還差 1 位」
   - 兩個瀏覽器用兩位負責人打開同一個草稿，先後按發布：後按的看到「任務剛剛有變動…」，沒有 R2
   - `.env` 不設替身再啟動：草稿寫「這個任務還沒有資料集」，不能發布
6. **收尾**：停掉 `pnpm run dev`；刪掉測試用的 SQLite 檔，或把 `.env` 的兩個替身改回 `false`

### 缺陷

都已修正並重驗，沒有未結的。

1. 登入過期時發布，畫面停在「任務詳情載入失敗」，沒有回登入頁
   - 對應 Scenario：「離開前先問還沒完成的發布」那一條需求，以及共用的登入守門
   - 預期／實際：回登入頁並清掉修訂紀錄／停在任務頁，按「重試」也沒有用
   - 重現步驟：在 `97fcea4b` 打開草稿，清掉登入 cookie，按「新增試標回合 R1」
   - 負責角色：`frontend-developer`
   - 重驗：`e8784bdf` 之後同樣的步驟回到 `/account/login`
2. `semgrep` 擋下 PR：測試換掉自己的 `TrialRoundRepository`
   - 對應 Scenario：無（DoD 的檢查）
   - 預期／實際：0 筆／1 筆，`label-suite-test-self-mock-object`，在 `test_task_overview_snapshot.py`
   - 重現步驟：CI 的 `semgrep`，`97fcea4b` 那一輪
   - 負責角色：`backend-developer`
   - 重驗：`73441a53` 改用資料庫事件；`17a09cc9` 的 `semgrep` 通過，同一檔在兩種資料庫都通過

### 觀察

- 規格 PR #1223 之後，試標中的判定框要寫「標註、審核、仲裁與例外處置都完成後…」（S375），算不出數值時 `Std` 寫「無法計算」（S372）。本單仍是舊的字面；兩條都標給 #1147，它的本文已列入
- 既有現象，`origin/main` 也一樣：從任務列表點進任務後按瀏覽器的上一頁，第一次網址不變，第二次跳到儀表板，回不到任務列表。本單沒有動到這一段
- 對話框開著時，滑鼠碰不到側欄與工作頁籤，要用上一頁或快捷鍵才離得開。內容會留著，不影響結果

### 待處理

無。
