## 驗收：task-lifecycle

結論：**通過**（待維護者確認 6 筆，補寫的文字 8 句）

#1199 已經併入分支並重驗過（tasks 11.1）。合併前只剩 CI 那一輪要全綠。

判定的對象是 `7e5eaf36a`，已包含 #1199、`origin/main` 與登入結束處理的簡化（`a85a9100c`）。併入之後在兩種資料庫以真的資料集重跑整套 API 實測，並重跑三個 `task-lifecycle*.spec.ts`、樣式腳本與中文 1440 的走一遍；其餘三次走一遍（`85743469`）、四種狀態與 98 個 E2E（`a756e88b`）是併入之前的結果。驗收期間審查與 CI 找到的問題都已修好並重驗，見「缺陷」。整套後端與完整 E2E 以 PR #1285 的 CI 為準，合併前那一輪要全綠（見 DoD）。

證據有四種：

- **自動測試**：各列寫檔名。逐則讀過斷言，不是只看有沒有同名的測試
- **故意改錯**：在另一份程式副本改錯十處，各跑相關的測試，十次都變紅（見「測試抓不抓得到錯」）
- **API 實測**：起真的服務，每個角色以 Email 與密碼登入，用 HTTP 呼叫，再直接讀資料庫。任務用真的匯入的資料集。SQLite 93 項、PostgreSQL 16 93 項，全部成立。最後一個收尾動作還沒有端點，由產品的 `ClosingActionRunner` 寫進同一個資料庫，再以 HTTP 讀回
- **瀏覽器走一遍**：真的前端與後端，1440 與 390 寬、中文與英文四種組合，從草稿走到已完成各一次

資料集不再有替身。IAA 的替身仍然不能和 `DATABASE_URL` 同時打開，所以 PostgreSQL 那一輪由驗收用的啟動檔打開它，並讓計算在同一個程序裡執行，其餘都是正式的程式。

### Scenario 結果

196 個情境，全部有證據。

| 規格               | Scenario                                       | 對應的規格書驗收標準 | 證據                                                                                                                                                          | 結果 |
| :----------------- | :--------------------------------------------- | :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| database-migration | 升到最新後有排除紀錄表且沒有資料               | 無                   | `test_annotation_exclusion_migration.py`；兩種資料庫實跑                                                                                                      | 通過 |
| database-migration | 排除紀錄表可以還原再升級                       | 無                   | `test_annotation_exclusion_migration.py`；兩種資料庫實跑                                                                                                      | 通過 |
| database-migration | 排除紀錄表擋下不合法的值                       | 無                   | `test_annotation_exclusion_schema.py`                                                                                                                         | 通過 |
| e2e-testing        | 指到別的資料庫時拒絕                           | 無                   | `e2e-static-checks.test.mjs`                                                                                                                                  | 通過 |
| e2e-testing        | 產品程式沒有準備資料的指令                     | 無                   | `e2e-static-checks.test.mjs`                                                                                                                                  | 通過 |
| iaa-calculation    | 以標記員身分到不了計算狀態與結果               | 無                   | `test_iaa_isolation.py`                                                                                                                                       | 通過 |
| iaa-calculation    | 介面描述裡含 iaa 的名稱只有計算狀態與重試      | 無                   | `test_iaa_isolation.py`                                                                                                                                       | 通過 |
| iaa-calculation    | 專案負責人與審核員看得到結果而看不到計算的細節 | 無                   | `test_iaa_isolation.py`                                                                                                                                       | 通過 |
| task-lifecycle     | 草稿按新增試標回合進試標中                     | 03-03 S189           | `test_task_lifecycle_transitions.py`；API 實測                                                                                                                | 通過 |
| task-lifecycle     | 開始正式標記進正式標記中                       | 03-03 S193           | `test_task_lifecycle_transitions.py`；API 實測                                                                                                                | 通過 |
| task-lifecycle     | 跳階被擋下                                     | 03-03 S322           | `test_task_lifecycle_transitions.py`；API 實測                                                                                                                | 通過 |
| task-lifecycle     | 試標中退不回草稿                               | 03-03 S323           | `test_task_lifecycle_transitions.py`；API 實測                                                                                                                | 通過 |
| task-lifecycle     | 其餘的起點與動作都被拒絕                       | 無                   | `test_task_lifecycle_transitions.py`                                                                                                                          | 通過 |
| task-lifecycle     | 狀態改變寫一筆紀錄                             | 03-03 S195           | `test_task_lifecycle_transitions.py`；API 實測                                                                                                                | 通過 |
| task-lifecycle     | 值沒變不寫紀錄                                 | 03-03 S196           | `test_task_lifecycle_transitions.py`                                                                                                                          | 通過 |
| task-lifecycle     | 系統的轉換以系統身分記錄                       | 無                   | `test_round_completion.py`；API 實測                                                                                                                          | 通過 |
| task-lifecycle     | 試標五條都滿足才自動轉                         | 03-03 S197           | `test_round_completion.py`；API 實測                                                                                                                          | 通過 |
| task-lifecycle     | 新回合不會立刻轉回等待確認                     | 03-03 S200           | `test_round_completion.py`                                                                                                                                    | 通過 |
| task-lifecycle     | 從試標完成到算完                               | 無                   | `test_round_completion.py`、`test_task_overview_agreement.py`                                                                                                 | 通過 |
| task-lifecycle     | 平台名單以外的輸出類型也能完成                 | 無                   | `test_round_completion.py`                                                                                                                                    | 通過 |
| task-lifecycle     | 還有待審就維持試標中                           | 03-03 S198           | `task-lifecycle.spec.ts`、`test_round_completion.py`                                                                                                          | 通過 |
| task-lifecycle     | 待審核與待仲裁分開列                           | 03-03 S199           | `completion-conditions.test.ts`、`test_round_completion.py`                                                                                                   | 通過 |
| task-lifecycle     | 被排除的作業不算進完成度                       | 03-03 S201           | `test_round_completion.py`                                                                                                                                    | 通過 |
| task-lifecycle     | 檢查進行中有人提交最後一筆                     | 無                   | `test_closing_actions_race.py`                                                                                                                                | 通過 |
| task-lifecycle     | 未指派的試標作業擋住自動轉換                   | 03-03 S329           | `test_round_completion.py`                                                                                                                                    | 通過 |
| task-lifecycle     | 檢查途中失敗時收尾動作也不成立                 | 無                   | `test_closing_actions_rollback.py`                                                                                                                            | 通過 |
| task-lifecycle     | 計算送不進佇列時收尾動作仍成立                 | 無                   | `test_round_completion.py`；API 實測                                                                                                                          | 通過 |
| task-lifecycle     | 重送讓回合完成的那個動作                       | 無                   | `test_round_completion.py`                                                                                                                                    | 通過 |
| task-lifecycle     | 兩位審核員同時做完最後兩筆                     | 無                   | `test_closing_actions_race.py`；API 實測                                                                                                                      | 通過 |
| task-lifecycle     | 回合結束後才到的新動作                         | 無                   | `test_round_completion.py`                                                                                                                                    | 通過 |
| task-lifecycle     | 等待期間被停用的審核員                         | 無                   | `test_closing_actions_race.py`                                                                                                                                | 通過 |
| task-lifecycle     | 審核的數字讀不到                               | 無                   | `test_round_completion.py`                                                                                                                                    | 通過 |
| task-lifecycle     | 沒有任何作業不等於完成                         | 無                   | `test_run_progress_reader.py`、`test_task_cycle_closure.py`                                                                                                   | 通過 |
| task-lifecycle     | 排除最後一筆作業                               | 無                   | `test_round_completion.py`；API 實測                                                                                                                          | 通過 |
| task-lifecycle     | 退回草稿不刪任何既有紀錄                       | 03-03 S236           | `test_task_cycle_closure.py`；API 實測                                                                                                                        | 通過 |
| task-lifecycle     | 退回草稿後重新從 R1 算                         | 03-03 S327           | `test_task_cycle_closure.py`；API 實測                                                                                                                        | 通過 |
| task-lifecycle     | 正在算的計算照常算完                           | 無                   | `test_task_cycle_closure.py`                                                                                                                                  | 通過 |
| task-lifecycle     | 計算沒有結束也能退回                           | 無                   | `test_task_cycle_closure.py`                                                                                                                                  | 通過 |
| task-lifecycle     | 退回的理由是選填                               | 03-03 S238           | `task-lifecycle.spec.ts`、`test_task_cycle_closure.py`                                                                                                        | 通過 |
| task-lifecycle     | 退回原因超過 500 字時退不回去                  | 03-03 S373           | `task-lifecycle.spec.ts`、`test_task_cycle_closure.py`；API 實測                                                                                              | 通過 |
| task-lifecycle     | 原因的其他錯誤                                 | 無                   | `test_task_cycle_closure.py`；API 實測                                                                                                                        | 通過 |
| task-lifecycle     | 結案五條都滿足才完成                           | 03-03 S202           | `test_task_cycle_closure.py`；API 實測                                                                                                                        | 通過 |
| task-lifecycle     | 算不出來也算就緒                               | 03-03 S204           | `test_task_cycle_closure.py`                                                                                                                                  | 通過 |
| task-lifecycle     | 試標的例外不算進結案                           | 無                   | `test_task_cycle_closure.py`                                                                                                                                  | 通過 |
| task-lifecycle     | 品質指標還在算就擋下結案                       | 03-03 S203           | `completion-conditions.test.ts`、`test_task_cycle_closure.py`                                                                                                 | 通過 |
| task-lifecycle     | 結案被擋要逐項列原因                           | 03-03 S205           | `test_task_cycle_closure.py`                                                                                                                                  | 通過 |
| task-lifecycle     | 未指派的正式標記作業也算沒送出                 | 無                   | `test_task_cycle_closure.py`；API 實測                                                                                                                        | 通過 |
| task-lifecycle     | 算失敗可以重試                                 | 03-03 S317           | `test_task_iaa_retry.py`；API 實測                                                                                                                            | 通過 |
| task-lifecycle     | 兩個人同時重試                                 | 無                   | `test_task_lifecycle_races.py`；API 實測                                                                                                                      | 通過 |
| task-lifecycle     | 計算服務連不上                                 | 無                   | `test_task_iaa_retry.py`                                                                                                                                      | 通過 |
| task-lifecycle     | 不能重試的回合                                 | 無                   | `test_task_iaa_retry.py`；API 實測                                                                                                                            | 通過 |
| task-lifecycle     | 退回草稿後仍可重試                             | 無                   | `test_task_iaa_retry.py`                                                                                                                                      | 通過 |
| task-lifecycle     | 審核員執行三個動作被拒                         | 無                   | `test_task_lifecycle_authz.py`；API 實測                                                                                                                      | 通過 |
| task-lifecycle     | 標記員執行三個動作被拒                         | 無                   | `test_task_lifecycle_authz.py`；API 實測                                                                                                                      | 通過 |
| task-lifecycle     | 沒有生效角色的人得到找不到                     | 無                   | `test_task_lifecycle_authz.py`；API 實測                                                                                                                      | 通過 |
| task-lifecycle     | 沒有登入或沒有 CSRF 憑證                       | 無                   | `test_task_lifecycle_authz.py`；API 實測                                                                                                                      | 通過 |
| task-lifecycle     | 被拒絕的人看不到內容的檢查結果                 | 無                   | `test_task_lifecycle_authz.py`；API 實測                                                                                                                      | 通過 |
| task-lifecycle     | 等待期間失去專案負責人角色                     | 無                   | `test_task_lifecycle_races.py`                                                                                                                                | 通過 |
| task-lifecycle     | 很晚才到的重送不會關掉新的一輪                 | 無                   | `test_task_lifecycle_races.py`；API 實測                                                                                                                      | 通過 |
| task-lifecycle     | 兩個人同時退回或同時完成                       | 無                   | `test_task_lifecycle_races.py`；API 實測                                                                                                                      | 通過 |
| task-lifecycle     | 退回和發布同時發生                             | 無                   | `test_task_lifecycle_races.py`；API 實測                                                                                                                      | 通過 |
| task-lifecycle     | 標記完成和收尾動作同時發生                     | 無                   | `test_task_lifecycle_races.py`                                                                                                                                | 通過 |
| task-lifecycle     | 請求的形狀不對                                 | 無                   | `test_task_lifecycle_authz.py`；API 實測                                                                                                                      | 通過 |
| task-lifecycle     | 標記員讀得到的地方沒有退回原因                 | 無                   | `test_task_lifecycle_isolation.py`；API 實測                                                                                                                  | 通過 |
| task-lifecycle     | 紀錄與日誌沒有退回原因                         | 無                   | `test_task_lifecycle_isolation.py`；API 實測                                                                                                                  | 通過 |
| task-lifecycle     | 退回草稿要先確認                               | 03-03 S237           | `back-to-draft-dialog.test.tsx`、`task-lifecycle.spec.ts`；瀏覽器走一遍                                                                                       | 通過 |
| task-lifecycle     | 原因留空也能確認                               | 無                   | `back-to-draft-dialog.test.tsx`                                                                                                                               | 通過 |
| task-lifecycle     | 取消退回                                       | 無                   | `back-to-draft-dialog.test.tsx`、`overview-tab.test.tsx`、`task-lifecycle-acceptance.spec.ts`                                                                 | 通過 |
| task-lifecycle     | 視窗擋下 501 字                                | 無                   | `back-to-draft-dialog.test.tsx`                                                                                                                               | 通過 |
| task-lifecycle     | 刪掉一個字後可以退回                           | 無                   | `back-to-draft-dialog.test.tsx`                                                                                                                               | 通過 |
| task-lifecycle     | 連按兩次只送一次                               | 無                   | `overview-tab.test.tsx`、`use-lifecycle-flow.test.tsx`、`use-publish-task.test.tsx`                                                                           | 通過 |
| task-lifecycle     | 退回成功後的畫面                               | 無                   | `overview-tab.test.tsx`；瀏覽器走一遍                                                                                                                         | 通過 |
| task-lifecycle     | 標記完成後的畫面                               | 無                   | `overview-tab.test.tsx`；瀏覽器走一遍                                                                                                                         | 通過 |
| task-lifecycle     | 重試後畫面是計算中                             | 無                   | `overview-tab.test.tsx`；瀏覽器走一遍                                                                                                                         | 通過 |
| task-lifecycle     | 標記完成被擋下時列出全部原因                   | 無                   | `lifecycle-errors.test.ts`、`overview-tab.test.tsx`                                                                                                           | 通過 |
| task-lifecycle     | 回應弄丟後再按一次                             | 無                   | `use-lifecycle-flow.test.tsx`、`task-lifecycle-acceptance.spec.ts`                                                                                            | 通過 |
| task-lifecycle     | 別人剛改過任務                                 | 無                   | `lifecycle-errors.test.ts`、`overview-tab.test.tsx`、`task-lifecycle-acceptance.spec.ts`                                                                      | 通過 |
| task-lifecycle     | 沒有收到結果                                   | 無                   | `lifecycle-errors.test.ts`、`overview-tab.test.tsx`、`use-lifecycle-flow.test.tsx`、`task-lifecycle-acceptance.spec.ts`                                       | 通過 |
| task-lifecycle     | 計算服務無法使用                               | 無                   | `lifecycle-errors.test.ts`、`overview-tab.test.tsx`                                                                                                           | 通過 |
| task-lifecycle     | 動作途中失去權限，還讀得到任務                 | 無                   | `task-lifecycle-acceptance.spec.ts`（退回、完成、重試各一次；原本沒有測試，驗收時補）                                                                         | 通過 |
| task-lifecycle     | 動作途中失去權限，已讀不到任務                 | 無                   | `overview-tab.test.tsx`（三個動作的 `403`、`404`）；`task-lifecycle-acceptance.spec.ts`                                                                       | 通過 |
| task-lifecycle     | 動作還沒完成時離開                             | 無                   | `task-detail-page.lifecycle.test.tsx`                                                                                                                         | 通過 |
| task-lifecycle     | 打了退回原因後切走再回來                       | 無                   | `task-detail-page.lifecycle.test.tsx`                                                                                                                         | 通過 |
| task-lifecycle     | 沒有原因時不問                                 | 無                   | `task-detail-page.lifecycle.test.tsx`                                                                                                                         | 通過 |
| task-list          | 等待時被移除的負責人                           | 無                   | `test_task_delete_race.py`                                                                                                                                    | 通過 |
| task-list          | 等待時只剩審核員角色                           | 無                   | `test_task_delete_race.py`                                                                                                                                    | 通過 |
| task-list          | 等待時任務離開草稿                             | 無                   | `test_task_delete_race.py`                                                                                                                                    | 通過 |
| task-list          | 封存有回合資料的草稿                           | 無                   | `test_task_delete_race.py`；API 實測                                                                                                                          | 通過 |
| task-overview      | 試標中的剩餘數                                 | 無                   | `test_task_overview_progress.py`                                                                                                                              | 通過 |
| task-overview      | 正式標記中的剩餘數                             | 無                   | `test_task_overview_progress.py`                                                                                                                              | 通過 |
| task-overview      | 條件和標記完成的結果一致                       | 無                   | `test_task_overview_progress.py`                                                                                                                              | 通過 |
| task-overview      | 讀取概覽不會推進任務                           | 無                   | `test_task_overview_progress.py`；API 實測                                                                                                                    | 通過 |
| task-overview      | 剛發布還沒有人送出                             | 無                   | `completion-conditions.test.ts`、`test_task_overview_progress.py`、`task-lifecycle.spec.ts`；API 實測                                                         | 通過 |
| task-overview      | 第一筆送出之後                                 | 無                   | `completion-conditions.test.ts`、`test_task_overview_progress.py`                                                                                             | 通過 |
| task-overview      | 全部被排除時兩項仍算完成                       | 無                   | `test_task_overview_progress.py`                                                                                                                              | 通過 |
| task-overview      | 退回過的任務有兩輪                             | 無                   | `test_task_overview_agreement.py`；API 實測                                                                                                                   | 通過 |
| task-overview      | 還沒發布過的任務沒有輪次                       | 無                   | `test_task_overview.py`；API 實測                                                                                                                             | 通過 |
| task-overview      | 每一種輸出類型各自的結果                       | 無                   | `test_round_agreement.py`                                                                                                                                     | 通過 |
| task-overview      | 改門檻不影響舊回合                             | 無                   | `test_task_overview_agreement.py`                                                                                                                             | 通過 |
| task-overview      | 剛好等於門檻就是達標                           | 無                   | `test_round_agreement.py`                                                                                                                                     | 通過 |
| task-overview      | 沒算完的回合沒有結果                           | 無                   | `test_task_overview_agreement.py`；API 實測                                                                                                                   | 通過 |
| task-overview      | 好幾種輸出類型有一種低於門檻                   | 03-03 S370           | `task-lifecycle.spec.ts`                                                                                                                                      | 通過 |
| task-overview      | 沒有一種低於門檻時的結果                       | 03-03 S371           | `overview-tab.test.tsx`                                                                                                                                       | 通過 |
| task-overview      | 只有兩位標記員時沒有標準差                     | 03-03 S372           | `overview-tab.test.tsx`                                                                                                                                       | 通過 |
| task-overview      | 只有一種輸出類型時的 IAA                       | 03-03 S376           | `overview-tab.test.tsx`                                                                                                                                       | 通過 |
| task-overview      | 計算中不顯示任何 IAA 數值                      | 03-03 S316           | `overview-tab.test.tsx`                                                                                                                                       | 通過 |
| task-overview      | 算失敗不等於未達標                             | 03-03 S319           | `next-step-card.test.tsx`、`overview-tab.test.tsx`；瀏覽器走一遍                                                                                              | 通過 |
| task-overview      | 不是計算失敗就沒有重試                         | 無                   | `next-step-card.test.tsx`                                                                                                                                     | 通過 |
| task-overview      | 五列各寫自己的剩餘數                           | 無                   | `completion-conditions.test.ts`                                                                                                                               | 通過 |
| task-overview      | 只剩審核時的清單                               | 無                   | `completion-conditions.test.ts`                                                                                                                               | 通過 |
| task-overview      | 個數讀不到                                     | 無                   | `completion-conditions.test.ts`                                                                                                                               | 通過 |
| task-overview      | 人數的兩列                                     | 無                   | `next-step-conditions.test.ts`；瀏覽器走一遍                                                                                                                  | 通過 |
| task-overview      | 好幾種未達標時逐一提醒                         | 無                   | `agreement-text.test.ts`、`next-step-conditions.test.ts`；瀏覽器走一遍                                                                                        | 通過 |
| task-overview      | 兩位小數看起來一樣時多寫位數                   | 無                   | `agreement-text.test.ts`                                                                                                                                      | 通過 |
| task-overview      | 結案條件的五列                                 | 無                   | `completion-conditions.test.ts`、`task-detail.spec.ts`；瀏覽器走一遍                                                                                          | 通過 |
| task-overview      | 品質指標沒有就緒的說明                         | 無                   | `completion-conditions.test.ts`                                                                                                                               | 通過 |
| task-overview      | 剛退回還沒發新回合                             | 03-03 S240           | `task-lifecycle.spec.ts`、`trial-round-table.test.tsx`                                                                                                        | 通過 |
| task-overview      | 已關閉的輪次留在回合表上                       | 03-03 S241           | `task-lifecycle.spec.ts`、`trial-round-table.test.tsx`；瀏覽器走一遍                                                                                          | 通過 |
| task-overview      | 退回原因給審核員看、不給標記員看               | 03-03 S374           | `task-lifecycle-access.spec.ts`                                                                                                                               | 通過 |
| task-overview      | 第二次退回還沒發新回合                         | 無                   | `trial-round-table.test.tsx`                                                                                                                                  | 通過 |
| task-overview      | 試標結束後的輪次                               | 無                   | `trial-round-table.test.tsx`；瀏覽器走一遍                                                                                                                    | 通過 |
| task-overview      | 很長的退回原因                                 | 無                   | `cycle-separator-row.test.tsx`、`task-lifecycle.spec.ts`（390 寬）                                                                                            | 通過 |
| task-overview      | 條件沒滿足時按鈕停用                           | 03-03 S61            | `next-step-card.test.tsx`                                                                                                                                     | 通過 |
| task-overview      | 停用的按鈕按了沒有任何請求                     | 無                   | `next-step-card.test.tsx`                                                                                                                                     | 通過 |
| task-overview      | 條件都成立時可以發布                           | 無                   | `next-step-card.test.tsx`                                                                                                                                     | 通過 |
| task-overview      | 試標中那顆按鈕停用且寫出原因                   | 03-03 S190           | `next-step-card.test.tsx`、`task-lifecycle.spec.ts`                                                                                                           | 通過 |
| task-overview      | 點停用的按鈕不會建立回合                       | 03-03 S191           | `task-lifecycle.spec.ts`                                                                                                                                      | 通過 |
| task-overview      | 計算中兩顆都停用                               | 03-03 S315           | `next-step-card.test.tsx`、`task-lifecycle.spec.ts`                                                                                                           | 通過 |
| task-overview      | 退回草稿的入口不被那兩顆的條件停用             | 03-03 S239           | `next-step-card.test.tsx`、`task-lifecycle.spec.ts`                                                                                                           | 通過 |
| task-overview      | 提醒不會讓按鈕停用                             | 03-03 S62            | `next-step-card.test.tsx`、`task-lifecycle.spec.ts`                                                                                                           | 通過 |
| task-overview      | 無法計算也算算完                               | 03-03 S320           | `overview-model.test.ts`                                                                                                                                      | 通過 |
| task-overview      | 算完之後未達標不停用                           | 03-03 S321           | `task-lifecycle.spec.ts`                                                                                                                                      | 通過 |
| task-overview      | 草稿任務的回合歷程沒有列                       | 無                   | `trial-round-table.test.tsx`                                                                                                                                  | 通過 |
| task-overview      | 非草稿任務沒有回合資料時不畫假的列             | 無                   | `trial-round-table.test.tsx`                                                                                                                                  | 通過 |
| task-overview      | 回合表有七個欄位                               | 無                   | `trial-round-table.test.tsx`、`trial-rounds.spec.ts`                                                                                                          | 通過 |
| task-overview      | 進行中的回合也在表上                           | 無                   | `trial-round-table.test.tsx`、`trial-rounds.spec.ts`                                                                                                          | 通過 |
| task-overview      | 試標回合表不畫連接線                           | 無                   | `trial-round-table.test.tsx`、`trial-rounds.spec.ts`                                                                                                          | 通過 |
| task-overview      | 回合結果分得出計算中與失敗                     | 無                   | `trial-round-table.test.tsx`、`trial-rounds.spec.ts`                                                                                                          | 通過 |
| task-overview      | 算完而且有數值的回合顯示數值與結果             | 無                   | `trial-round-table.test.tsx`                                                                                                                                  | 通過 |
| task-overview      | 審核員讀概覽沒有發布條件                       | 無                   | `test_task_overview.py`；API 實測                                                                                                                             | 通過 |
| task-overview      | 標記員與非成員讀不到概覽                       | 無                   | `test_task_overview_authz.py`；API 實測                                                                                                                       | 通過 |
| task-overview      | 概覽的回應找不到樣本與種子                     | 無                   | `test_task_publication_isolation.py`                                                                                                                          | 通過 |
| task-overview      | 草稿就提前揭露池不足                           | 無                   | `next-step-card.test.tsx`、`next-step-conditions.test.ts`、`trial-rounds-refused.spec.ts`                                                                     | 通過 |
| task-overview      | 草稿的條件都成立                               | 無                   | `next-step-conditions.test.ts`；瀏覽器走一遍                                                                                                                  | 通過 |
| task-overview      | 審核員全都是仲裁者                             | 無                   | `next-step-conditions.test.ts`                                                                                                                                | 通過 |
| task-overview      | 沒有資料集的草稿                               | 無                   | `next-step-conditions.test.ts`、`overview-tab.test.tsx`、`task-detail.spec.ts`                                                                                | 通過 |
| task-overview      | 下一步卡片列出條件                             | 03-03 S60            | `next-step-conditions.test.ts`                                                                                                                                | 通過 |
| task-overview      | 兩組資料池條件都成立                           | 無                   | `next-step-conditions.test.ts`                                                                                                                                | 通過 |
| task-overview      | 兩組資料池條件都不成立                         | 無                   | `next-step-conditions.test.ts`                                                                                                                                | 通過 |
| task-overview      | 概覽讀取失敗不影響其他分頁                     | 無                   | `overview-tab.test.tsx`；瀏覽器走一遍                                                                                                                         | 通過 |
| task-overview      | 成員改變後回到概覽                             | 無                   | `trial-rounds.spec.ts`                                                                                                                                        | 通過 |
| task-overview      | 切回概覽時任務已經完成試標                     | 無                   | `use-task-overview.test.tsx`                                                                                                                                  | 通過 |
| task-overview      | 切換語言時輸出類型的名稱跟著換                 | 無                   | `overview-tab.test.tsx`、`task-lifecycle-acceptance.spec.ts`                                                                                                  | 通過 |
| task-overview      | 草稿任務的判定框                               | 無                   | `decision-box.test.tsx`；瀏覽器走一遍                                                                                                                         | 通過 |
| task-overview      | 沒有回合資料時判定框不帶數字                   | 無                   | `decision-box.test.tsx`                                                                                                                                       | 通過 |
| task-overview      | 判定框依最新回合說明現況                       | 無                   | `decision-box.test.tsx`、`overview-model.test.ts`；瀏覽器走一遍                                                                                               | 通過 |
| task-overview      | 試標中的判定框寫出四件事都要完成               | 03-03 S375           | `decision-box.test.tsx`                                                                                                                                       | 通過 |
| task-overview      | 無法判定的說明分得出原因                       | 無                   | `decision-box.test.tsx`                                                                                                                                       | 通過 |
| task-overview      | 概覽顯示四張數字卡                             | 無                   | `task-detail.spec.ts`；瀏覽器走一遍                                                                                                                           | 通過 |
| task-overview      | 草稿任務的概覽                                 | 無                   | `overview-tab.test.tsx`、`task-detail.spec.ts`                                                                                                                | 通過 |
| task-overview      | 非草稿任務沒有回合資料時也不補數字             | 無                   | `overview-metrics.test.tsx`                                                                                                                                   | 通過 |
| task-overview      | 沒有資料集的草稿概覽                           | 無                   | `overview-tab.test.tsx`、`task-detail.spec.ts`                                                                                                                | 通過 |
| task-overview      | 已用試標顯示成分數                             | 無                   | `overview-metrics.test.tsx`、`overview-model.test.ts`、`task-detail.spec.ts`；瀏覽器走一遍                                                                    | 通過 |
| task-overview      | 最新 IAA 沒有數值時的寫法                      | 無                   | `overview-metrics.test.tsx`、`overview-model.test.ts`                                                                                                         | 通過 |
| task-overview      | 超過 999 的數量用逗號分隔                      | 無                   | `overview-metrics.test.tsx`、`trial-round-table.test.tsx`、`sample-pool-split.test.tsx`、`completion-conditions.test.ts`；12,480 筆的任務看過畫面             | 通過 |
| task-overview      | 概覽顯示下一步該做什麼                         | 03-03 S21            | `next-step-card.test.tsx`、`task-detail.spec.ts`；瀏覽器走一遍                                                                                                | 通過 |
| task-overview      | 草稿任務的下一步卡片                           | 無                   | `next-step-card.test.tsx`；瀏覽器走一遍                                                                                                                       | 通過 |
| task-overview      | 已完成任務的下一步卡片                         | 無                   | `next-step-card.test.tsx`、`task-detail.spec.ts`；瀏覽器走一遍                                                                                                | 通過 |
| task-overview      | 等待確認時兩顆並列                             | 03-03 S192           | `task-lifecycle.spec.ts`                                                                                                                                      | 通過 |
| task-overview      | 等待 IAA 確認有退回草稿的入口                  | 03-03 S235           | `task-lifecycle.spec.ts`                                                                                                                                      | 通過 |
| task-overview      | 已完成不顯示執行按鈕                           | 03-03 S194           | `task-lifecycle.spec.ts`                                                                                                                                      | 通過 |
| task-overview      | 審核員的概覽是唯讀                             | 無                   | `next-step-card.test.tsx`、`task-detail.spec.ts`                                                                                                              | 通過 |
| task-overview      | 審核員的下一步卡片沒有條件清單                 | 無                   | `next-step-card.test.tsx`、`task-detail.spec.ts`                                                                                                              | 通過 |
| task-overview      | 審核員看不到重試計算                           | 03-03 S318           | `next-step-card.test.tsx`、`task-lifecycle-access.spec.ts`                                                                                                    | 通過 |
| task-overview      | 審核員在正式標記中的卡片                       | 無                   | `next-step-card.test.tsx`                                                                                                                                     | 通過 |
| task-overview      | 兼任標記員的審核員在概覽看不到答案             | 無                   | `overview-tab.test.tsx`                                                                                                                                       | 通過 |
| task-overview      | 退回原因當成純文字                             | 無                   | `cycle-separator-row.test.tsx`                                                                                                                                | 通過 |
| task-publication   | 發布成功的回應                                 | 無                   | `test_task_publication.py`                                                                                                                                    | 通過 |
| task-publication   | 請求的形狀不對                                 | 無                   | `test_task_publication_authz.py`；API 實測                                                                                                                    | 通過 |
| task-publication   | 兩位負責人同時發布                             | 無                   | `test_task_publication_races.py`                                                                                                                              | 通過 |
| task-publication   | 畫面上的回合已經過時                           | 無                   | `test_task_publication_replay.py`                                                                                                                             | 通過 |
| task-publication   | 狀態不允許發布                                 | 無                   | `test_task_publication_replay.py`                                                                                                                             | 通過 |
| task-publication   | 停用標記員和發布同時發生                       | 無                   | `test_task_publication_races.py`                                                                                                                              | 通過 |
| task-publication   | 儲存抽樣設定和發布同時發生                     | 無                   | `test_task_publication_races.py`                                                                                                                              | 通過 |
| task-publication   | 停在前一輪的畫面不能發布                       | 無                   | `publication-errors.test.ts`、`test_task_publication_replay.py`；API 實測                                                                                     | 通過 |
| task-publication   | 退回過的草稿發布第一個回合                     | 無                   | `test_task_publication_replay.py`；API 實測                                                                                                                   | 通過 |
| task-publication   | 重送發布回傳原結果                             | 無                   | `test_task_publication_replay.py`                                                                                                                             | 通過 |
| task-publication   | 同一個鍵帶不同內容                             | 無                   | `test_task_publication_replay.py`                                                                                                                             | 通過 |
| task-publication   | 同一個請求同時送達兩次                         | 無                   | `test_task_publication_races.py`                                                                                                                              | 通過 |
| task-publication   | 資料池與人數都不足                             | 無                   | `overview-tab.test.tsx`、`publication-errors.test.ts`                                                                                                         | 通過 |
| task-publication   | 任務剛有變動                                   | 無                   | `overview-tab.test.tsx`、`publication-errors.test.ts`、`trial-rounds-acceptance.spec.ts`                                                                      | 通過 |
| task-publication   | 發布之後讀不到新的資料                         | 無                   | `overview-tab.test.tsx`（發布後讀不回來；`409` 而且讀不回來）                                                                                                 | 通過 |
| task-publication   | 被拒絕的原因有不認得的代碼                     | 無                   | `overview-tab.test.tsx`、`publication-errors.test.ts`                                                                                                         | 通過 |
| task-publication   | 沒有收到發布的結果                             | 無                   | `overview-tab.test.tsx`、`publication-errors.test.ts`、`task-detail-page.publishing.test.tsx`、`trial-rounds-acceptance.spec.ts`、`use-publish-task.test.tsx` | 通過 |
| task-publication   | 發布時失去權限                                 | 無                   | `task-lifecycle-acceptance.spec.ts`（發布的人變成審核員；原本沒有測試，驗收時補）                                                                             | 通過 |
| task-publication   | 發布時失去權限且已讀不到任務                   | 無                   | `task-detail-page.access.test.tsx`                                                                                                                            | 通過 |

**測試抓不抓得到錯**：

| 改錯的地方                   | 變紅的測試                                                       |
| :--------------------------- | :--------------------------------------------------------------- |
| 關閉時不比對 `cycleNo`       | `test_a_late_repeat_does_not_close_the_next_cycle`               |
| 審核員也能執行三個動作       | `test_a_refused_caller_learns_nothing_about_the_request`         |
| 讀不到的數字當成 0           | `test_numbers_that_cannot_be_read_are_not_zero`                  |
| 結案時漏算未指派的作業       | `test_the_other_reasons_that_are_refused`                        |
| 把退回原因寫進日誌           | `test_no_answer_record_or_log_repeats_the_reason`                |
| 收尾動作先 commit 再檢查     | `test_a_failure_at_any_write_or_at_the_commit_undoes_the_action` |
| 系統的轉換記成某個人         | `test_the_last_open_condition_ends_the_round`                    |
| 剛好等於門檻算未達標         | `test_the_value_is_compared_as_computed`                         |
| 等鎖時被移除的負責人仍可執行 | `test_a_leader_removed_while_waiting_moves_nothing`              |
| 計算失敗也能結案             | `test_the_quality_must_be_computed`                              |

### 規格頁驗收標準覆蓋

本單的 45 條：36 條已驗證、9 條部分驗證。

| 原規格頁 | 驗收標準（ID 與 Scenario 名稱）         | 去處             | 本次驗到哪裡、證據與移交來源                                                                                                        |
| :------- | :-------------------------------------- | :--------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| 03-03    | S189 草稿按新增試標回合進試標中         | 已驗證           | `test_task_lifecycle_transitions.py`；API 實測（本單）                                                                              |
| 03-03    | S190 試標中那顆按鈕停用且寫出原因       | 已驗證           | `task-lifecycle.spec.ts`（本單）                                                                                                    |
| 03-03    | S191 點停用的按鈕不會建立回合           | 已驗證           | `task-lifecycle.spec.ts`（本單）                                                                                                    |
| 03-03    | S192 等待確認時兩顆並列                 | 已驗證           | `task-lifecycle.spec.ts`（本單）                                                                                                    |
| 03-03    | S193 開始正式標記進正式標記中           | 已驗證           | `test_task_lifecycle_transitions.py`；API 實測（本單）                                                                              |
| 03-03    | S194 已完成不顯示執行按鈕               | 已驗證           | `task-lifecycle.spec.ts`（本單）                                                                                                    |
| 03-03    | S195 狀態改變寫一筆紀錄                 | 已驗證           | `test_task_lifecycle_transitions.py`；API 實測（本單）                                                                              |
| 03-03    | S196 值沒變不寫紀錄                     | 已驗證           | `test_task_lifecycle_transitions.py`；API 實測（本單）                                                                              |
| 03-03    | S197 試標五條都滿足才自動轉             | 部分驗證 → #740  | `test_round_completion.py`；API 實測；條件與轉換；待驗：發提醒給專案負責人。真實的審核、仲裁與例外另由 #1229、#781 接上（本單）     |
| 03-03    | S198 還有待審就維持試標中               | 已驗證           | `task-lifecycle.spec.ts`（本單）                                                                                                    |
| 03-03    | S199 待審核與待仲裁分開列               | 部分驗證 → #781  | `completion-conditions.test.ts`；兩列各自的數字與單位；待驗：真實的爭議（本單）                                                     |
| 03-03    | S200 新回合不會立刻轉回等待確認         | 已驗證           | `test_round_completion.py`（本單）                                                                                                  |
| 03-03    | S201 被排除的作業不算進完成度           | 已驗證           | `test_round_completion.py`（本單）                                                                                                  |
| 03-03    | S202 結案五條都滿足才完成               | 部分驗證 → #781  | `test_task_cycle_closure.py`；API 實測；真的作業名額、由測試給審核的數字；待驗：真實的審核（#1229）、爭議與例外（#781）（本單）     |
| 03-03    | S203 品質指標還在算就擋下結案           | 已驗證           | `completion-conditions.test.ts`（本單）                                                                                             |
| 03-03    | S204 算不出來也算就緒                   | 已驗證           | `test_task_cycle_closure.py`（本單）                                                                                                |
| 03-03    | S205 結案被擋要逐項列原因               | 部分驗證 → #781  | `test_task_cycle_closure.py`；API 實測；一次列完全部原因；待驗：真實的爭議與例外（本單）                                            |
| 03-03    | S235 等待 IAA 確認有退回草稿的入口      | 已驗證           | `task-lifecycle.spec.ts`（本單）                                                                                                    |
| 03-03    | S236 退回草稿不刪任何既有紀錄           | 已驗證           | `test_task_cycle_closure.py`；API 實測（本單）                                                                                      |
| 03-03    | S237 退回草稿要先確認                   | 已驗證           | `task-lifecycle.spec.ts`（本單）                                                                                                    |
| 03-03    | S238 退回的理由是選填                   | 已驗證           | `task-lifecycle.spec.ts`（本單）                                                                                                    |
| 03-03    | S239 退回草稿的入口不被那兩顆的條件停用 | 已驗證           | `task-lifecycle.spec.ts`（本單）                                                                                                    |
| 03-03    | S315 計算中兩顆都停用                   | 已驗證           | `task-lifecycle.spec.ts`（本單）                                                                                                    |
| 03-03    | S316 計算中不顯示任何 IAA 數值          | 已驗證           | `overview-tab.test.tsx`（本單）                                                                                                     |
| 03-03    | S317 算失敗可以重試                     | 已驗證           | `test_task_iaa_retry.py`；API 實測（本單）                                                                                          |
| 03-03    | S318 審核員看不到重試計算               | 已驗證           | `task-lifecycle-access.spec.ts`（本單）                                                                                             |
| 03-03    | S319 算失敗不等於未達標                 | 已驗證           | `overview-tab.test.tsx`（本單）                                                                                                     |
| 03-03    | S320 無法計算也算算完                   | 已驗證           | `overview-model.test.ts`（本單）                                                                                                    |
| 03-03    | S321 算完之後未達標不停用               | 已驗證           | `task-lifecycle.spec.ts`（本單）                                                                                                    |
| 03-03    | S322 跳階被擋下                         | 已驗證           | `test_task_lifecycle_transitions.py`；API 實測（本單）                                                                              |
| 03-03    | S323 試標中退不回草稿                   | 已驗證           | `test_task_lifecycle_transitions.py`；API 實測（本單）                                                                              |
| 03-03    | S327 退回草稿後重新從 R1 算             | 已驗證           | `test_task_cycle_closure.py`；API 實測（本單）                                                                                      |
| 03-03    | S329 未指派的試標作業擋住自動轉換       | 部分驗證 → #1229 | `test_round_completion.py`；真的作業名額；待驗：Given 裡「審核都完成」由真實的審核達成（本單）                                      |
| 03-03    | S370 好幾種輸出類型有一種低於門檻       | 部分驗證 → #784  | `task-lifecycle.spec.ts`；預備的數值；待驗：由真實標記算出的數值（本單）                                                            |
| 03-03    | S371 沒有一種低於門檻時的結果           | 部分驗證 → #784  | `overview-tab.test.tsx`；預備的數值；待驗：由真實標記算出的數值（本單）                                                             |
| 03-03    | S372 只有兩位標記員時沒有標準差         | 部分驗證 → #784  | `overview-tab.test.tsx`；兩位標記員寫 `—`、給了標準差就寫兩位小數、算不出來寫「無法計算」；待驗：三位以上標記員真正的標準差（本單） |
| 03-03    | S373 退回原因超過 500 字時退不回去      | 已驗證           | `task-lifecycle.spec.ts`（本單）                                                                                                    |
| 03-03    | S374 退回原因給審核員看、不給標記員看   | 已驗證           | `task-lifecycle-access.spec.ts`（本單）                                                                                             |
| 03-03    | S375 試標中的判定框寫出四件事都要完成   | 已驗證           | `decision-box.test.tsx`；中文與英文兩句都逐字比對（#1268 新增的英文那一半）；瀏覽器走一遍（本單）                                   |
| 03-03    | S376 只有一種輸出類型時的 IAA           | 部分驗證 → #784  | `overview-tab.test.tsx`；預備的數值；待驗：由真實標記算出的數值（本單）                                                             |
| 03-03    | S60 下一步卡片列出條件                  | 已驗證           | `next-step-conditions.test.ts`（#763 整條移交）                                                                                     |
| 03-03    | S61 條件沒滿足時按鈕停用                | 已驗證           | `next-step-card.test.tsx`（#763 整條移交）                                                                                          |
| 03-03    | S62 提醒不會讓按鈕停用                  | 已驗證           | `task-lifecycle.spec.ts`（#763 整條移交）                                                                                           |
| 03-03    | S240 剛退回還沒發新回合                 | 已驗證           | `task-lifecycle.spec.ts`（#763 整條移交）                                                                                           |
| 03-03    | S241 已關閉的輪次留在回合表上           | 已驗證           | `task-lifecycle.spec.ts`（#763 整條移交）                                                                                           |

另外接手的一條，不算在 45 條裡：

| 原規格頁 | 驗收標準（ID 與 Scenario 名稱） | 去處   | 本次驗到哪裡、證據與移交來源                                                                                                       |
| :------- | :------------------------------ | :----- | :--------------------------------------------------------------------------------------------------------------------------------- |
| 03-03    | S21 概覽顯示下一步該做什麼      | 已驗證 | `task-detail.spec.ts`；瀏覽器走一遍五個狀態。草稿的條件清單已由 #1146 驗過（#763、#1146 移交等待確認、試標中與正式標記中的那一半） |

- S66 有回合資料的那一半，#1146 已經驗完，本單沒有剩下的
- 別的規格頁：03-01 §刪除任務的競態與「退回過的草稿也能封存」是本 change 自己的情境，03-01 沒有新增或改寫驗收標準；06-02 的「推進任務生命週期」那一格不啟用，仍由 #781 處理
- 接手的 #740、#781、#784、#1229 都還開著。S197 與 S202 有兩張以上的接手單，帳本每個 ID 只放一張，另一張寫在 `note`；`ops` 寫移交清單時 #1229 也要收到 S197 與 S202

給 `ops` 的移交清單：

| 接手 issue | 條目                                                                                                                                                                                                          |
| :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| #740       | S197：發提醒給專案負責人                                                                                                                                                                                      |
| #1229      | S329、S197、S202：真實的審核經由收尾動作完成一個回合、放行結案。要用 `backend/tests/support/closing.py` 的 `assert_two_last_actions_complete_once`、`assert_last_action_replays`、`assert_review_counts_hold` |
| #781       | S197、S199、S202、S205：真實的爭議、仲裁與例外處置                                                                                                                                                            |
| #784       | S370、S371、S376：由真實標記算出的數值；S372：三位以上標記員的標準差                                                                                                                                          |

`scenario-ledger.json` 已照這張表更新九筆。S60、S61、S62、S240、S241、S373、S374、S375 與 S21 已完整驗證，各自只有一個測試檔帶編號，移交的九筆已經結清。

### Decision Table

全部以 API 實測，兩種資料庫各一次。

| 系統角色   | 任務成員身分                 | 退回、完成、重試（內容合法或亂寫） | 讀概覽                                                              | 結果 |
| :--------- | :--------------------------- | :--------------------------------- | :------------------------------------------------------------------ | :--- |
| 一般使用者 | 專案負責人                   | 看狀態與條件                       | `200`，有 `progress` 與 `publications`                              | 通過 |
| 一般使用者 | 專案負責人兼標記員           | 同上                               | `200`，`progress` 和負責人相同                                      | 通過 |
| 一般使用者 | 審核員                       | `403`                              | `200`，`progress`、`publications` 是 `null`，輪次與回合和負責人相同 | 通過 |
| 一般使用者 | 審核員兼標記員               | `403`                              | 同上                                                                | 通過 |
| 一般使用者 | 標記員                       | `403`                              | `403`                                                               | 通過 |
| 一般使用者 | 停用或移除的負責人、沒有角色 | `404`                              | `404`                                                               | 通過 |
| 系統管理員 | 沒有任務角色                 | `404`                              | `404`                                                               | 通過 |
| 沒有登入   | —                            | `401`                              | `401`                                                               | 通過 |

- 同一個人的五次請求（三個動作，加兩次亂寫的內容），拒絕的內文除時間與追蹤編號外完全相同，沒有 `errors`
- 不存在、編號不是 UUID、已封存的任務，和外人得到的 `404` 相同；不帶 CSRF 是 `403 CSRF_FAILED`
- 實際放行的人與欄位，和 `endpoint-authorization.mdx` 那三列相同

| 任務狀態           | 動作與輸入                                                                   | 結果                                                               |
| :----------------- | :--------------------------------------------------------------------------- | :----------------------------------------------------------------- |
| 草稿               | 標記完成；開始正式標記                                                       | 都是 `409`                                                         |
| 草稿，退回過       | 以 `cycleNo: 1` 發布；不帶 `cycleNo`；以 `null` 發布                         | `409`；`422`；`201`，第 2 輪 R1                                    |
| 試標中             | 退回草稿                                                                     | `409`                                                              |
| 試標中             | 12 個名額剩一個沒完成                                                        | 仍是試標中，剩餘數寫 1                                             |
| 試標中             | 做完最後一個，佇列連不上                                                     | 等待 IAA 確認，計算失敗，一筆系統的紀錄、一份工作                  |
| 試標中             | 兩位審核員同時做完最後兩個，五次                                             | 每次都只完成一次、一份工作                                         |
| 等待確認，計算失敗 | 開始正式標記；重試                                                           | `400 iaa_not_computed`；`201`，算完後「無法判定」                  |
| 等待確認，算完     | 重試；過時的輪或回合                                                         | 都是 `409`                                                         |
| 等待確認           | 少欄位、多欄位、`null`、不認得的種類、陣列、小數、負數、超大的數             | `422`，合格式而對不上的是 `409`，沒有 `500`                        |
| 等待確認           | 空的、壞掉的 JSON、不是 UTF-8、單獨的代理字元；超過 2 MiB                    | `400` 或 `422`；`413`                                              |
| 等待確認           | 原因 501 字、含 NUL、前後有空白                                              | `400 too_long`；`400 invalid_characters`；去掉空白後保存           |
| 等待確認           | 兩人同時重試，八次                                                           | 每次一個 `201`、一個 `409`、一份工作                               |
| 等待確認           | 兩人同時退回；退回與發布同時                                                 | 每次一個 `201`、一個 `409`、一筆紀錄，沒有「草稿卻有進行中的回合」 |
| 第 2 輪等待確認    | 第 1 輪的退回請求晚到；第 1 輪的畫面發布 R2；兩輪的完成時間相同，重試第 1 輪 | 都是 `409`；第 2 輪可以重試                                        |
| 正式標記中         | 退回；還有名額沒完成就標記完成；標記完成帶原因                               | `409`；`400 work_not_submitted`；`400 reason_not_allowed`          |
| 正式標記中         | 做完最後一個名額；標記完成；再送一次                                         | 不會自己完成；`201`；`409`                                         |

走完全程恰好七筆狀態紀錄，都沒有退回原因。退回前後，回合、清單、名額、排除、計算工作與結果的每一列都相同。

### 畫面對照

在 1470、768、390 三種寬度、兩種主題看 14 個視圖。截圖沒有提交。

| 區塊                 | 來源（原型視圖）                     | 視窗寬度       | 畫面狀態             | 預期與實際                                                                     | 證據                                                     | 結果                                       |
| :------------------- | :----------------------------------- | :------------- | :------------------- | :----------------------------------------------------------------------------- | :------------------------------------------------------- | :----------------------------------------- |
| 下一步，試標中       | `#tab-overview`（T014）              | 1470、768、390 | 有未滿足的列         | 按鈕停用，原因一直看得見；五列順序相同；未滿足是灰色空心圓                     | 樣式腳本；截圖 `01-running-*`                            | 已核可例外 E1、E2；待維護者確認（W1）      |
| 下一步，計算失敗     | `#tab-overview`（T018）              | 1470           | 計算失敗、池不足     | 三顆同一列，前兩顆停用；「重試計算」在第一列文字後面；沒有紅色                 | 樣式腳本；截圖 `02-failed-1440-*`                        | 已核可例外 E1、E2；待維護者確認（W1）      |
| 下一步，計算失敗     | 同上                                 | 390            | 同上                 | 三顆等寬，字在按鈕裡換行；「重試計算」換到下一行。兩顆按鈕的內距四邊都是 `8px` | 樣式腳本，見下                                           | 已核可例外 E1、E2；待維護者確認（W1、W14） |
| 下一步，計算中       | 接上一列，按「重試計算」             | 1470、390      | 計算中               | 改寫「IAA 計算中，完成後才能繼續」，按鈕消失，沒有任何 IAA 數值                | 截圖 `03-pending-*`；`task-lifecycle.spec.ts`            | 相符；待維護者確認（W7）                   |
| 下一步，等待確認     | `#param-status`（T001）              | 1470           | 無法判定             | 四組，順序相同；三顆都可按                                                     | 樣式腳本；瀏覽器走一遍                                   | 已核可例外 E1、E2；待維護者確認（W1）      |
| 下一步，等待確認     | T019，`many-below`                   | 1470、390      | 未達標               | 提醒只有低於門檻的那一種，寫出數值與目標                                       | 截圖 `05-many-outputs-*`；`task-lifecycle.spec.ts`       | 相符                                       |
| 下一步，審核員       | `#role-reviewer`（T018）             | 1440、390      | 計算失敗、正式標記中 | 按鈕在原位、停用、有「（唯讀）」；沒有清單、個數與「重試計算」                 | 四種狀態腳本；截圖 `13-*`、`14-*`                        | 相符                                       |
| 下一步，正式標記中   | `#tab-overview`（T016）              | 1470、390      | 有未滿足的列         | 一組五列，最後是「品質指標就緒」；按鈕停用                                     | 樣式腳本；瀏覽器走一遍                                   | 已核可例外 E1、E2；待維護者確認（W1）      |
| 下一步，已完成       | `#param-status`（T001，`completed`） | 1470、390      | 已完成               | 只有一句，沒有按鈕與清單                                                       | 樣式腳本；瀏覽器走一遍                                   | 相符                                       |
| 數字卡，最新 IAA     | T019                                 | 1440、390      | 一種、多種           | 「0.62」、「1/3 達標」，沒有超出框                                             | 截圖 `05-*`；瀏覽器走一遍                                | 相符                                       |
| 回合表               | `#param-status`（T016）              | 1470           | 未通過與已通過       | 未通過是紅字、已通過是綠字                                                     | 樣式腳本                                                 | 相符；待維護者確認（W8）                   |
| 回合表，多種輸出類型 | T019，`many-below`                   | 1470、390      | 四種                 | 一種一行、不折行；390 在自己的框內左右捲                                       | 樣式腳本；截圖 `05-*`                                    | 相符；待維護者確認（W8）                   |
| 回合表，兩輪         | T001，退回後再發布                   | 1470、390      | 兩輪、500 字的原因   | 每一輪一列分隔列；長原因換行，捲到最右仍在框內                                 | 樣式腳本；截圖 `11-*`、`12-*-scrolled`                   | 相符                                       |
| 退回草稿視窗         | T018，按「退回草稿」                 | 1470、390      | 剛打開               | 焦點在原因欄；取消在左、紅色按鈕在右；左右各留 16px                            | 樣式腳本；`task-lifecycle-acceptance.spec.ts`            | 已核可例外 E1、E2；待維護者確認（W1、W9）  |
| 退回草稿視窗         | 同上，填 501 字                      | 390            | 欄位錯誤             | 紅框、一句紅字寫出 500 與 501                                                  | 截圖 `10-dialog-501-*`；`task-lifecycle.spec.ts`         | 相符；待維護者確認（W9）                   |
| 送出中               | 無                                   | 1470           | 送出中               | 按下的那顆 `aria-busy`，連按兩次一個請求，`Esc` 與「取消」不作用               | `overview-tab.test.tsx`、`back-to-draft-dialog.test.tsx` | 待維護者確認（W3）                         |
| 數字與英文狀態名     | T014                                 | 1440、390      | 12,480 筆            | `1,248`、`12,480`；`Awaiting IAA Confirmation`                                 | 截圖 `12-long-reason-*`                                  | 已核可例外 E3、E4                          |

樣式腳本 `node scripts/compare-prototype-impl.mjs openspec/changes/task-lifecycle/style-map.json --frontend <前端>`，結束碼 `0`：

```text
TOTAL: 70 element(s), 0 difference(s), 0 data colour(s), 88 exception(s), 0 error(s)
```

按鈕的底色與變體都在腳本裡，兩種主題各量一次：「標記完成」是 `cta`，「退回草稿」（卡片）、「重試計算」、「取消」是 `outline`，視窗的「退回草稿」是 `destructive`，和 `button.md` 的對照一致；差異都是登記過的 E2。E1 的依據是 F6 取值通則、E2 是維護者的裁定、E3 是 `brand.md` 的數字格式、E4 是 #1268 的定案，都有效。

其他瀏覽器實測：

- **走一遍**（`85743469`）：四種組合都是六個寫入、十二個畫面，頁面沒有左右捲動。每次成功後焦點在卡片標題。通知中英文都對
- **鍵盤**：`Enter` 開視窗，`Tab` 依序是原因、取消、退回草稿，焦點不會跑出視窗；`Esc` 關閉、清掉原因、焦點回按鈕；點遮罩不關
- **四種狀態**（中文 1440、英文 390）：載入中有骨架與「載入中」，標頭照常；`500` 只影響概覽，不顯示後端的訊息，按「重試」恢復；找不到任務換成整頁；標記員被帶回任務列表並說明沒有權限
- **請求**：都打在契約的端點，帶 cookie 與 CSRF。登入前的 `401` 與換頁時取消的讀取是既有現象，沒有 JS 錯誤
- **瀏覽器儲存**：只有語言與工作頁籤，沒有退回原因；`document.cookie` 只讀得到 CSRF

### 待維護者確認

| 編號 | 區塊                                         | 與原型的差異                                 | 看到的結果                         |
| :--- | :------------------------------------------- | :------------------------------------------- | :--------------------------------- |
| W1   | 七顆按鈕                                     | 字重 500，原型 600                           | 淺色與深色都是 500                 |
| W3   | 退回草稿視窗，送出中                         | 視窗留著、按鈕轉圈，收到結果才關             | 斷線時原因還在，再按一次就成立     |
| W7   | 計算中                                       | 算完之後畫面不會自己更新                     | 和登記相同，要切換分頁或重新整理   |
| W8   | `Std` 欄                                     | 算得出 IAA 時寫 `—`，#784 之前沒有標準差     | 和登記相同；算不出來寫「無法計算」 |
| W9   | 退回原因的文字框                             | 內距 12px、最小高 100px；原型 8px 10px、88px | 和登記相同，兩種主題都一樣         |
| W14  | 390 寬的「退回草稿」「開始正式標記（停用）」 | 內距小，原型 10px 20px                       | 四邊都是 8px，和登記相同           |

規劃時自己補寫的八句（`ui-design.md` 的 N2 到 N8、N12）也請一起看。N2、N5 在瀏覽器裡看到過，其餘由單元測試逐字比對。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                                                                                                                                                                                                                     | 結果 |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | API 實測：換成關係識別加自由文字，同一條路徑發布、自動完成、重試、退回、封存都成立，結果是「無法判定」，自由文字是沒有自動指標。平台名單以外的類型由 `test_round_completion.py` 驗                                                                                                                                                                                                                                                           | 通過 |
| 6 測試集答案不外露 | API 實測：任務的資料集帶有標了記號的答案、切分、個資與審核依據。專案負責人、審核員、標記員、外人與系統管理員得到的 126 個回應裡，都找不到這些記號與任何項目的編號。標記員讀 24 個 `GET` 端點，都沒有退回原因、剩餘數、IAA 數值或計算狀態；任務底下的八個都是 `403`。三個動作的回應、狀態紀錄與兩份服務日誌都找不到退回原因。`test_dataset_leak_scan.py` 也呼叫這兩個新端點。瀏覽器那一半是 `task-lifecycle-access.spec.ts` 的 `[03-03-S374]` | 通過 |

### DoD

| 項目                             | 結果         | 證據                                                                                                                                                                                                                                                                                                                               |
| :------------------------------- | :----------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scenario、覆蓋表、Decision Table | 通過         | 見上                                                                                                                                                                                                                                                                                                                               |
| 畫面對照                         | 通過         | 樣式腳本結束碼 `0`                                                                                                                                                                                                                                                                                                                 |
| 後端整套                         | 由 CI 證明   | `8c24327a` 那一輪兩種資料庫只有一則失敗（缺陷 4），修正後要全綠。同一個版本，本單的 13 個整合測試檔在 SQLite 另跑過一次，190 個通過、4 個只在 PostgreSQL 跑                                                                                                                                                                        |
| 前端                             | 由 CI 證明   | 本機的 lint 與型別檢查通過；測試與建置以合併前那一輪為準                                                                                                                                                                                                                                                                           |
| E2E，本單動到的範圍              | 通過         | `7e5eaf36a`：`task-lifecycle*.spec.ts` 三個檔 38 個通過。併入之前的 `a756e88b`：連同 `trial-rounds*.spec.ts` 五個檔與 `task-detail.spec.ts`，98 個通過。都沒有重試                                                                                                                                                                 |
| E2E 整套                         | 由 CI 證明   | `e2e (1)` 到 `(4)`、`e2e (matrix)`、`e2e-checks`                                                                                                                                                                                                                                                                                   |
| migration，SQLite                | 通過         | 只有一個 head，`a7d3e5f1b208` 接在 `a7c3e5190b42` 之後。有 47 個任務、61 次執行、436 個名額、45 份資料集時降一版再升：37 張表變 36 張再變 37 張，其他表的列數不變；`alembic check` 沒有差異。再往下一版因為有資料集而拒絕，資料與版本編號仍然一致；一次降兩版時停在 `a7c3e5190b42`，可以再升回來。降版會刪掉排除紀錄，這是規格要的 |
| migration，PostgreSQL 16         | 通過         | 同上，數字相同。一次降兩版時整個退回，仍在 `a7d3e5f1b208`                                                                                                                                                                                                                                                                          |
| 建置與啟動                       | 通過         | 前後端都起得來；整套建置見 CI 的 `frontend`、`compose`                                                                                                                                                                                                                                                                             |
| 契約                             | 通過         | `pnpm api:sync` 後沒有差異；回應的形狀與 `api-contract.md` 相同                                                                                                                                                                                                                                                                    |
| 端點權限文件                     | 通過         | 和實測相同                                                                                                                                                                                                                                                                                                                         |
| 後端檢查、文件與規格             | 通過         | `ruff`、`mypy --strict`、`lint-imports`；`pnpm check:specs`、`pnpm check:er`、`openspec validate --strict`、`test:static`；`check-scenario-coverage.mjs` 沒有本單的項目；本單沒有改 `docs/specs/` 與 `design/`（分支上的差異是 #1199 歸檔時更新的索引）                                                                            |
| CI                               | 合併前要全綠 | 以併入 #1199 之後的那一輪為準                                                                                                                                                                                                                                                                                                      |

### 人工驗收步驟（留作紀錄）

1. **啟動**（Lite 層，不設 `DATABASE_URL`）：
   - `pnpm install`，再 `cd backend && uv sync`；`mkdir -p e2e/test-results/manual`
   - 在 `.env` 寫 `IAA_STAND_IN_ENABLED=true`、`CELERY_TASK_ALWAYS_EAGER=true`、`SQLITE_PATH=<倉庫的絕對路徑>/e2e/test-results/manual/ls.db`，並填 `DEV_SEED_ADMIN_EMAIL`、`DEV_SEED_ADMIN_NAME`、`DEV_SEED_ADMIN_PASSWORD`。`UPLOAD_STORAGE_ROOT` 留著不設，讓指令和後端用同一個地方。資料庫一定要放在 `e2e/test-results/` 底下，第 3 步的指令才肯寫
   - `pnpm run dev`；前端 `http://localhost:5173`，後端 `http://localhost:8000`
2. **用什麼身分登入**：先用 `.env` 填的管理員登入，在使用者管理建立一位負責人、兩位標記員與一位審核員；沒有寄信服務時，用 `e2e/shared/account_db.py add --email … --name …` 建立，密碼從標準輸入給。之後用負責人登入
3. **準備任務**：任務管理 › 新增任務，每回合抽樣 5 筆。新增任務的畫面還不會存下資料集（#1200），建好之後用下面的 `add-dataset --task <編號> --rows 100` 匯入 100 筆編造的資料；在「成員管理」加入兩位標記員與審核員，在「設定」› 審核設定勾選審核員、不選仲裁者。現在畫面上還不能送出標記與定稿（#779、#1229），所以回合用指令結束。在 `backend/` 執行：`PYTHONPATH=. SQLITE_PATH=<同一個檔> uv run python ../e2e/shared/task_db.py <指令>`，任務編號在網址的 `task_id`
4. **每一步預期看到什麼**：
   - 按「新增試標回合 R1」，問「發布試標回合 R1？」，按「發布」：判定框「R1 進行中，標註、審核、仲裁與例外處置都完成後進入等待 IAA 確認」；「新增試標回合 R2」停用，清單第二列「尚有 10 筆標註未送出」
   - 執行 `finish-round --task <編號> --iaa failed`，重新整理：判定框「IAA 計算失敗」，回合表「計算失敗」，都沒有「未達標」；前兩顆按鈕停用，「退回草稿」可按
   - 按「重試計算」：按鈕消失，不跳通知；重新整理後「R1 尚無法判定是否達標」，數字卡「無法計算」
   - 按「退回草稿」：視窗「退回草稿？」，游標在「退回原因（選填）」；填一句再按「退回草稿」：通知「任務已退回草稿」，標頭「草稿」，目前回合 `—`，回合表還有 R1，但看不到原因
   - 再發布一次：回合表多出「第 1 輪試標（已退回：你填的原因）」與「第 2 輪試標（進行中）」
   - 執行 `finish-round --task <編號> --iaa computed --value single_label=0.62`，重新整理：「R1 未達標…」，「未通過」是紅字，提醒「IAA 0.62，低於目標 0.80；只是提醒，不阻擋任何動作」，三顆都可按
   - 按「開始正式標記」：「標記完成」停用，清單第一列「尚有 95 筆標註未送出」
   - 執行 `exclude-work --task <編號>`，重新整理：五列都是「已滿足」；按「標記完成」：沒有確認視窗，通知「任務已標記完成」，卡片只有「任務已完成，無待執行動作」
   - 切成 EN，把視窗縮到 390 寬再看一次：頁面不左右滑
5. **刻意要試的失敗路徑**：
   - 退回原因貼 501 個字：視窗留著，欄位下方寫「最多 500 字，目前 501 字，請刪減後再退回。」
   - 打了原因後關閉工作頁籤：問「放棄未儲存的變更？」；切到儀表板再回來，視窗和原因都還在
   - 兩個瀏覽器用兩位負責人打開同一個等待確認的任務，先後按退回：後按的看到「任務剛剛有變動，這次沒有退回草稿…」
   - 用審核員打開同一個任務：按鈕都有「（唯讀）」，沒有清單與「重試計算」，看得到退回原因
   - 用標記員貼上同一個網址：被帶回任務列表並說明沒有權限
   - 停掉後端再按「標記完成」：通知「沒有收到標記完成的結果。請再按一次，不會重複處理。」
6. **收尾**：停掉 `pnpm run dev`；刪掉測試用的 SQLite 檔，把 `.env` 改回來

### 缺陷

都已修正並重驗，沒有未結的。

1. W14 登記的內距和實際不同，比對腳本不是 `0`
   - 對應 Scenario：無（畫面對照、DoD；tasks 10.1）
   - 預期／實際：登記 `0px 8px`／量到 `8px`（四邊）。`next-step-card.tsx` 第 99 行同時有 `px-(--space-sm)` 與 `py-(--space-sm)`
   - 重現步驟：啟動前後端、準備十個「[範例] …」任務，跑上面的樣式腳本
   - 負責角色：`frontend-developer`（只改登記，程式沒有錯）
   - 重驗：`608028c5` 改成 `8px` 之後，正式檔案 0 個差異、結束碼 `0`
2. 兩輪的失敗回合完成時間相同時，重試可能挑到已關閉的那一輪
   - 對應 Scenario：「過時的畫面不能推進任務」「不能重試的回合」
   - 預期／實際：以輪與回合的編號決定最新／以時間，再以隨機編號決定（`iaa_jobs.py`）。由獨立審查找到
   - 負責角色：`backend-developer`
   - 重驗：`150e0658` 之後，兩種資料庫各試六次，舊的一輪都是 `409`、新的都是 `201`
3. `semgrep` 擋下 PR：三處測試換掉 `REVIEW_PROGRESS`，沒有寫例外
   - 對應 Scenario：無（DoD 的檢查）
   - 重現步驟：CI 的 `semgrep`，`8c24327a` 那一輪，`label-suite-test-self-mock-object`
   - 負責角色：`backend-developer`
   - 重驗：`6d4d0490` 寫明例外，`85743469` 的 `semgrep` 通過
4. 訊息鍵的清單少了兩個新的鍵，兩種資料庫的後端測試各一則失敗
   - 對應 Scenario：無（DoD 的檢查）
   - 重現步驟：`test_i18n.py::test_bundled_catalog_has_exactly_the_contract_keys`，`8c24327a`
   - 負責角色：`backend-developer`
   - 重驗：`58481a8a` 修正；以合併前那一輪 CI 為準
5. 登入仍有效卻得到 `401` 時，視窗關掉、原因不見；兩次重讀互相覆寫；重讀途中換語言時類型名稱是舊的
   - 對應 Scenario：「沒有收到結果」「切換語言時輸出類型的名稱跟著換」「切回概覽時任務已經完成試標」
   - 重現步驟：由獨立審查找到，`use-overview-action.ts`、`read-together.ts`
   - 負責角色：`frontend-developer`
   - 重驗：`85743469`、`a756e88b` 之後，`task-lifecycle-acceptance.spec.ts` 的四則都通過：`401` 而登入有效時留住原因、登入真的過期時回登入頁、重讀途中切換語言、回應弄丟後只送一次
6. 兩個情境沒有測試：動作途中失去負責人角色，但仍是審核員，讀得到任務（三個動作）；發布時同樣的情形
   - 對應 Scenario：「動作途中失去權限，還讀得到任務」、`task-publication`「發布時失去權限」
   - 預期／實際：有會失敗的測試／只有讀不到任務的那一半
   - 負責角色：驗收者補上 `task-lifecycle-acceptance.spec.ts`，行為本來就對
7. 登入已經結束，途中的讀取或動作仍把上一個人的資料寫進快取，換人登入後可能看到
   - 對應 Scenario：「沒有收到結果」、`auth-guard` 的登出規則
   - 重現步驟：由獨立審查找到，`read-together.ts`、`use-overview-action.ts`、`use-task-settings.ts`
   - 負責角色：`frontend-developer`
   - 重驗：`5c0b7b64` 之後，瀏覽器裡按「重試計算」、回應還沒到就登出，同一個分頁不重新載入，換審核員登入並打開同一個任務，再放行回應：他仍是唯讀的卡片、沒有清單與通知、沒有多讀一次。修正前沒有在瀏覽器重現過，修正前後的差別由 `read-together.test.ts`、`use-overview-action.test.tsx`、`use-task-settings.test.tsx` 驗。`a85a9100c` 簡化成清掉快取就算登入結束，同一則旅程在 `7e5eaf36a` 又通過一次

### 觀察

- 排除紀錄寫進資料庫之後就不要再降版：降一版會刪掉它們。#1199 那一版有資料集時也拒絕降版，要用升級前的備份
- 審核與仲裁還沒有真的資料，這次的個數由測試傳入。真實的三種收尾動作要在 #1229、#781 各自再驗一次「同時做完最後兩筆」
- #784 之前，沒有打開替身的正式環境每一回合都是計算失敗，只能重試或退回草稿（`clarification.md` Q11）
- 判定框的英文「R1 did not pass. Start official work or add another round」是既有的字，本單沒有動

### 待處理

無。找得到接手 issue 的都已指派。
