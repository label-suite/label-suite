## 驗收：annotation-review-assignment

結論：**通過**（待維護者確認 0 筆，沒有畫面變更）。**合併的條件**：整套 CI 要全綠，最後的版本還沒有跑完

116 個情境都有證據，沒有一個失敗。規格頁的 14 條都驗完整，另有接手的一半 2 件。Hard Rule 5 與 6 成立。缺陷 1 筆，已修正並重驗。

第一次驗的是 `088d73183`；缺陷修正後，PostgreSQL 上的真實操作在 `9c7fadedf` 全部重做一次，結果相同。兩個版本之間，審核這一塊只改了 `review_units.py` 與 `review_hand_out.py` 的查詢，其他是合併 `main`；SQLite 的操作、瀏覽器與升降版沒有重做，SQLite 的測試重跑過。證據有六種：自動測試（主責的逐則讀過斷言）、規則破壞、真實操作（自己的服務、自己的 Redis 與兩個真的 Celery worker，SQLite 與 PostgreSQL 16 各一次，每個人以 Email 與密碼登入）、資料庫送出的句子、瀏覽器實測，與兩種資料庫上的升版與降版。

### Scenario 結果

| 規格                  | Scenario                                         | 規格頁驗收標準 | 證據                                                                                  | 結果 |
| :-------------------- | :----------------------------------------------- | :------------- | :------------------------------------------------------------------------------------ | :--- |
| review-assignment     | 每個審核單位恰有一位審核員                       | 04-02-S355     | `test_review_assignment_submit.py`；實測                                              | 通過 |
| review-assignment     | 很多人同時送出仍然平均                           | 無             | `test_review_assignment_race.py`；實測                                                | 通過 |
| review-assignment     | 分派出錯時送出不成立                             | 無             | `test_review_assignment_submit.py`                                                    | 通過 |
| review-assignment     | 新的給待審最少的人                               | 04-02-S421     | `test_review_assignment_submit.py`；實測                                              | 通過 |
| review-assignment     | 標記這一筆的人也可以審它                         | 無             | `test_review_assignment_submit.py`；實測                                              | 通過 |
| review-assignment     | 試標同一筆交給同一位                             | 04-02-S424     | `test_review_assignment_trial.py`、`test_review_distribution.py`；實測                | 通過 |
| review-assignment     | 換過審核員的試標還是盡量交給同一位               | 04-02-S425     | `test_review_assignment_trial.py`                                                     | 通過 |
| review-assignment     | 改過再送不重新指派                               | 04-02-S423     | `test_review_assignment_submit.py`；實測                                              | 通過 |
| review-assignment     | 沒有人可分派時照樣送得出去                       | 04-02-S422     | `test_review_assignment_submit.py`；實測                                              | 通過 |
| review-assignment     | 平台帳號停用的審核員不接新的                     | 04-02-S426     | `test_review_assignment_accounts.py`、`test_review_backlog.py`；實測                  | 通過 |
| review-assignment     | 平台帳號刪除的審核員不接新的                     | 04-02-S427     | `test_review_assignment_accounts.py`；實測                                            | 通過 |
| review-assignment     | 停用審核員時待審的交給別人                       | 無             | `test_review_assignment_members.py`、`test_review_draft_release.py`；實測             | 通過 |
| review-assignment     | 送出過審核的單位不換人                           | 無             | `test_review_assignment_members.py`                                                   | 通過 |
| review-assignment     | 交接失敗時停用不生效                             | 無             | `test_review_assignment_members.py`                                                   | 通過 |
| review-assignment     | 重新啟用時只拿沒有人接手的                       | 無             | `test_review_assignment_members.py`；實測                                             | 通過 |
| review-assignment     | 離開草稿後加入的審核員接手待審                   | 03-03-S420     | `test_review_assignment_members.py`；實測                                             | 通過 |
| review-assignment     | 舊回合的單位不再換人                             | 無             | `test_review_assignment_members.py`；實測                                             | 通過 |
| review-assignment     | 送出和名冊變動同時發生                           | 無             | `test_review_assignment_race.py`                                                      | 通過 |
| review-assignment     | 審核員自己也在送出時不會互相卡住                 | 無             | `test_review_assignment_race.py`                                                      | 通過 |
| review-assignment     | 停用和存決策草稿同時發生                         | 無             | `test_review_assignment_race.py`                                                      | 通過 |
| review-assignment     | 第一份草稿和送出審核同時發生                     | 無             | `test_review_assignment_race.py`                                                      | 通過 |
| review-assignment     | 兩個視窗同時動同一個單位                         | 無             | `test_review_assignment_race.py`                                                      | 通過 |
| review-assignment     | 別的任務的送出不必等                             | 無             | `test_review_assignment_race.py`                                                      | 通過 |
| review-assignment     | 沒有指定審核員的入口                             | 無             | `test_review_assignment_contract.py`                                                  | 通過 |
| review-assignment     | 只差答案與切分的兩份資料分派相同                 | 無             | `test_review_assignment_isolation.py`                                                 | 通過 |
| review-assignment     | 新增輸出類型不影響分派                           | 無             | `test_annotation_writes_new_output_type.py`                                           | 通過 |
| review-assignment     | 有沒有審核員時送出的回應相同                     | 無             | `test_review_assignment_isolation.py`；實測                                           | 通過 |
| review-assignment     | 有沒有審核員、有沒有積欠，送出做的事相同         | 無             | `test_review_backlog.py`；實測（PostgreSQL）                                          | 通過 |
| review-assignment     | 積欠幾千個時送出不受影響                         | 無             | `test_review_backlog.py`；實測（PostgreSQL）                                          | 通過 |
| review-assignment     | 資料庫還沒有統計過的回合，停用與送出一樣快       | 無             | `test_review_assignment_statistics.py`；實測（PostgreSQL）                            | 通過 |
| review-assignment     | 背景工作來晚了，那一回合已經結束                 | 無             | `test_review_backlog_over.py`                                                         | 通過 |
| review-assignment     | 兩件背景工作同時執行                             | 無             | `test_review_backlog.py`                                                              | 通過 |
| review-assignment     | 佇列不能用時送出照樣成立                         | 無             | `test_review_backlog.py`；實測                                                        | 通過 |
| review-assignment     | 工作在網頁行程裡執行時也在回應之後               | 無             | `test_review_backlog.py`                                                              | 通過 |
| review-assignment     | 每日工作補上漏掉的                               | 無             | `test_review_backlog.py`；實測（PostgreSQL）                                          | 通過 |
| review-assignment     | 每日工作一次做不完時留給下一次                   | 無             | `test_review_backlog.py`                                                              | 通過 |
| review-assignment     | 一直重新積欠的執行不擋住別的                     | 無             | `test_review_backlog.py`                                                              | 通過 |
| review-assignment     | 背景工作做到一半失敗後再做一次                   | 無             | `test_review_backlog_race.py`；實測（PostgreSQL）                                     | 通過 |
| review-assignment     | 背景工作和審核員異動同時發生                     | 無             | `test_review_backlog_race.py`                                                         | 通過 |
| review-assignment     | 只在有人分到工作時交出去一次                     | 無             | `test_review_assignment_notice.py`                                                    | 通過 |
| review-unit-state     | 每一種紀錄對到一種狀態                           | 無             | `test_review_unit_state.py`                                                           | 通過 |
| review-unit-state     | 逐一個數起來等於合計                             | 無             | `test_review_progress.py`、`test_review_unit_state.py`                                | 通過 |
| review-unit-state     | 沒有人接手的單位擋住回合結束                     | 無             | `test_review_progress.py`；瀏覽器實測                                                 | 通過 |
| review-unit-state     | 有送出卻沒有單位時不當成沒有                     | 無             | `test_review_progress.py`                                                             | 通過 |
| review-unit-state     | 列舉照清單順序而且只有已送出的                   | 無             | `test_review_unit_state.py`                                                           | 通過 |
| review-unit-state     | 有沒有草稿時別人看到的完全相同                   | 無             | `test_review_assignment_isolation.py`                                                 | 通過 |
| review-unit-state     | 別處直接讀草稿被擋下                             | 無             | `test_review_draft_access.py`                                                         | 通過 |
| review-unit-state     | 兩種資料庫都拒絕改動審核內容                     | 無             | `test_review_revision_append_only.py`；實測                                           | 通過 |
| review-unit-state     | 兩個是非之外什麼都沒有                           | 無             | `test_review_unit_state.py`                                                           | 通過 |
| review-unit-state     | 重新加入的人仍算審過                             | 無             | `test_review_unit_state.py`                                                           | 通過 |
| review-unit-state     | 匯出的契約沒有差異                               | 無             | `git diff`：只有 `reviewer_shortfall` 的說明文字不同；CI 的 `api-contract` 還沒有結果 | 通過 |
| database-migration    | 升到最新後有三張審核的表                         | 無             | `test_review_unit_migration.py`；實測                                                 | 通過 |
| database-migration    | 不合理的審核單位存不進去                         | 無             | `test_review_unit_schema.py`                                                          | 通過 |
| database-migration    | 之前送出的單位平均分好                           | 無             | `test_review_unit_migration.py`；實測                                                 | 通過 |
| database-migration    | 不能接工作的人補分時也不接                       | 無             | `test_review_unit_migration.py`；實測                                                 | 通過 |
| database-migration    | 後來加入的審核員補排進名冊                       | 無             | `test_review_unit_migration.py`                                                       | 通過 |
| database-migration    | 較早的回合只建單位不分派                         | 無             | `test_review_unit_migration.py`；實測                                                 | 通過 |
| database-migration    | 升版中斷後重跑結果相同                           | 無             | `test_review_unit_migration_resume.py`                                                | 通過 |
| database-migration    | 降版中斷後重跑                                   | 無             | `test_review_unit_migration_resume.py`                                                | 通過 |
| database-migration    | 有審核紀錄時降版被拒絕                           | 無             | `test_review_unit_migration.py`；實測                                                 | 通過 |
| database-migration    | 只有審核內容時也拒絕降版                         | 無             | `test_review_unit_migration.py`；實測                                                 | 通過 |
| annotation-submission | 拒絕什麼都不留                                   | 無             | `test_annotation_writes_refused.py`                                                   | 通過 |
| annotation-submission | 整合模式仍各自記錄                               | 04-02-S118     | `test_annotation_writes.py`                                                           | 通過 |
| annotation-submission | 配對任務的三元組兩端可以跨段                     | 04-02-S291     | `test_annotation_writes.py`                                                           | 通過 |
| annotation-submission | 標記員讀不到答案                                 | 無             | `test_annotation_workspace_isolation.py`、`test_annotation_writes_isolation.py`       | 通過 |
| annotation-submission | 比對真的抓得到差異                               | 無             | `test_annotation_workspace_isolation.py`、`test_annotation_writes_isolation.py`       | 通過 |
| annotation-submission | 看不出有沒有審核員                               | 無             | `test_review_assignment_isolation.py`；實測                                           | 通過 |
| annotation-history    | 還沒有審核資料時審核員與負責人得到最少           | 無             | `test_history_reader_reviewer.py`                                                     | 通過 |
| annotation-history    | 全部組合都不會因為少知道而看到更多               | 無             | `test_history_visibility_combinations.py`                                             | 通過 |
| annotation-history    | 單位歸他之後審核員看得到內容                     | 無             | `test_history_reader_reviewer.py`                                                     | 通過 |
| annotation-history    | 審過的人重新加入後仍看得到                       | 無             | `test_history_reader_reviewer.py`                                                     | 通過 |
| task-members          | 加入後成員清單更新                               | 03-03-S165     | `task-members.spec.ts`、`test_task_member_writes.py`                                  | 通過 |
| task-members          | 已持有同一角色時重複                             | 無             | `test_task_member_writes.py`                                                          | 通過 |
| task-members          | 停用的帳號加不進來                               | 無             | `test_task_member_writes.py`                                                          | 通過 |
| task-members          | 不能以加入成員加第二位專案負責人                 | 無             | `test_task_member_writes.py`                                                          | 通過 |
| task-members          | 加入時結清同角色的邀請                           | 無             | `test_task_member_writes.py`                                                          | 通過 |
| task-members          | 加入讓設定的版本前進                             | 無             | `test_task_member_writes.py`                                                          | 通過 |
| task-members          | 草稿時加入審核員不排進名冊                       | 無             | `test_review_assignment_members.py`；實測                                             | 通過 |
| task-members          | 停用審核員會移出名冊                             | 03-03-S344     | `task-members.spec.ts`、`test_task_member_impact.py`；瀏覽器實測                      | 通過 |
| task-members          | 重新啟用審核員會恢復勾選                         | 03-03-S345     | `task-members.spec.ts`、`test_task_member_lapse.py`；瀏覽器實測                       | 通過 |
| task-members          | 移除有待審的審核員                               | 03-03-S326     | `task-members.spec.ts`                                                                | 通過 |
| task-members          | 平台帳號停用的人不算能接手的人                   | 無             | `test_task_member_impact.py`                                                          | 通過 |
| task-members          | 自己的帳號已停用又沒有別人時仍要警告             | 無             | `test_task_member_impact.py`                                                          | 通過 |
| task-members          | 停用標記員保留已提交、退回未提交                 | 03-03-S179     | `test_annotator_work_release.py`                                                      | 通過 |
| task-members          | 移除標記員的作業後果與停用相同                   | 無             | `test_annotator_work_release.py`                                                      | 通過 |
| task-members          | 接手的人看不到前任的草稿                         | 03-03-S180     | `test_annotation_current_record.py`                                                   | 通過 |
| task-members          | 標記員讀目前作答只回他本人受派的那一份           | 無             | `test_annotation_current_record.py`                                                   | 通過 |
| task-members          | 重新啟用不會自動取回作業                         | 03-03-S181     | `task-members.spec.ts`、`test_annotator_work_release.py`                              | 通過 |
| task-members          | 已關閉週期的作業不受停用影響                     | 無             | `test_annotator_work_release.py`、`test_task_member_impact.py`                        | 通過 |
| task-members          | 停用審核員那一列不動他的標記作業                 | 無             | `test_annotator_work_release.py`                                                      | 通過 |
| task-members          | 停用與同一個名額的提交同時發生時已提交的名額保留 | 無             | `test_annotator_work_release_race.py`                                                 | 通過 |
| task-members          | 後續處理失敗時停用不生效                         | 無             | `test_annotator_work_release.py`                                                      | 通過 |
| task-members          | 被拒的停用與移除不動任何作業                     | 無             | `test_annotator_work_release.py`                                                      | 通過 |
| task-members          | 確認視窗的未送出作業數讀真實資料                 | 無             | `test_task_member_impact.py`                                                          | 通過 |
| task-members          | 審核負荷的已指派是推導值                         | 03-03-S174     | `test_review_workload.py`、`task-members.spec.ts`                                     | 通過 |
| task-members          | 任務完成後審核負荷仍在                           | 無             | `test_review_workload.py`                                                             | 通過 |
| task-members          | 審核指派區塊恆為唯讀                             | 03-03-S184     | `review-assignment-panel.test.tsx`、`test_review_workload.py`；瀏覽器實測             | 通過 |
| task-members          | 仲裁者有標籤                                     | 03-03-S185     | `review-assignment-panel.test.tsx`、`task-members.spec.ts`；瀏覽器實測                | 通過 |
| task-members          | 審核指派與成員清單一致                           | 03-03-S186     | `task-members.spec.ts`；瀏覽器實測                                                    | 通過 |
| task-members          | 改了審核員名冊負荷即時反映                       | 03-03-S187     | `task-settings-sections.spec.ts`                                                      | 通過 |
| task-members          | 爭議池與例外池兩列唯讀                           | 03-03-S188     | `task-members.spec.ts`；瀏覽器實測                                                    | 通過 |
| task-members          | 沒有啟用中的審核員                               | 無             | `review-assignment-panel.test.tsx`、`review-settings-editor.test.tsx`                 | 通過 |
| task-members          | 名冊變了之後負荷只在接工作的人身上               | 無             | `task-settings-sections.spec.ts` 的 S187                                              | 通過 |
| task-invitations      | 用受邀的 Email 接受                              | 無             | `test_task_invitation_acceptance.py`                                                  | 通過 |
| task-invitations      | 用別的 Email 登入不算接受邀請                    | 03-03-S347     | `task-invitation-login.spec.ts`、`test_task_invitation_acceptance.py`                 | 通過 |
| task-invitations      | 代碼不對或任務已封存                             | 無             | `test_task_invitation_acceptance.py`                                                  | 通過 |
| task-invitations      | 沒有登入不能接受                                 | 無             | `test_task_invitation_acceptance.py`                                                  | 通過 |
| task-invitations      | 代碼太長                                         | 無             | `test_task_invitation_acceptance.py`                                                  | 通過 |
| task-invitations      | 受邀者接受邀請寫一筆稽核事件                     | 無             | `test_task_invitation_acceptance_audit.py`                                            | 通過 |
| task-invitations      | 沒有新增成員就沒有事件                           | 無             | `test_task_invitation_acceptance_audit.py`                                            | 通過 |
| task-invitations      | 受邀者接受時稽核事件寫不成                       | 無             | `test_task_invitation_acceptance_audit.py`                                            | 通過 |
| task-invitations      | 同時接受與搜尋加入同一個人只有一筆事件           | 無             | `test_membership_audit_races.py`                                                      | 通過 |
| task-invitations      | 失效的連結只說失效                               | 無             | `test_task_invitation_expiry.py`                                                      | 通過 |
| task-invitations      | 陌生人點有效的連結什麼都不說                     | 無             | `test_task_invitation_expiry.py`                                                      | 通過 |
| task-invitations      | 用別的 Email 開失效的連結也是同一句              | 無             | `test_task_invitation_expiry.py`                                                      | 通過 |
| task-invitations      | 接手審核時回應仍然相同                           | 無             | `test_task_invitation_acceptance.py`；實測                                            | 通過 |

「實測」是走真的端點與真的 worker，兩種資料庫都做；只在一種做的另外寫明。

### 規格頁驗收標準覆蓋

| 原規格頁 | 驗收標準                                | 去處             | 本次驗到哪裡、證據與移交來源                                                                    |
| :------- | :-------------------------------------- | :--------------- | :---------------------------------------------------------------------------------------------- |
| 03-03    | S184 審核指派區塊恆為唯讀               | 已驗證           | `task-members.spec.ts`；瀏覽器實測                                                              |
| 03-03    | S186 審核指派與成員清單一致             | 已驗證           | `task-members.spec.ts`；瀏覽器實測                                                              |
| 03-03    | S187 改了審核員名冊負荷即時反映         | 已驗證           | `task-settings-sections.spec.ts`                                                                |
| 03-03    | S344 停用審核員會移出名冊               | 已驗證           | `task-members.spec.ts`；瀏覽器實測                                                              |
| 03-03    | S345 重新啟用審核員會恢復勾選           | 已驗證           | `task-members.spec.ts`；瀏覽器實測                                                              |
| 03-03    | S420 離開草稿後加入的審核員接手待審     | 已驗證           | `test_review_assignment_members.py`；實測                                                       |
| 03-03    | S423 帳號已停用的審核員不算在發布檢查裡 | 已驗證           | `trial-rounds-refused.spec.ts`。#1414 移交；(4) 由 `test_task_publication_refused.py` 驗        |
| 04-02    | S355 每個審核單位恰有一位審核員         | 已驗證           | `test_review_assignment_submit.py`；實測                                                        |
| 04-02    | S421 新的給待審最少的人                 | 已驗證           | `test_review_assignment_submit.py`；實測                                                        |
| 04-02    | S422 沒有人可分派時照樣送得出去         | 已驗證           | `test_review_assignment_submit.py`；實測                                                        |
| 04-02    | S423 改過再送不重新指派                 | 已驗證           | `test_review_assignment_submit.py`；實測                                                        |
| 04-02    | S424 試標同一筆交給同一位               | 已驗證           | `test_review_assignment_trial.py`；實測                                                         |
| 04-02    | S426 平台帳號停用的審核員不接新的       | 已驗證           | `test_review_assignment_accounts.py`、`test_review_backlog.py`；實測                            |
| 04-02    | S427 平台帳號刪除的審核員不接新的       | 已驗證           | `test_review_assignment_accounts.py`；實測                                                      |
| 04-02    | S396 已送出的那一筆改了可以再送一次     | 部分驗證 → #1351 | #1317 移交的一半：審核單位與審核員不變，`test_annotation_writes.py`；實測。剩下：操作紀錄的畫面 |

另外，#1414 移交的兩件都做了：分派和發布檢查用同一個「能審核的人」（`ready_roster.py`）；等待 IAA 確認時移除審核員再重新加入，他就排進名冊，之後開得了下一回合與正式標記。

03-03-S174、S326，04-02-S367、S425 要有送出過的審核，本來就由 #1229 驗；本單以準備好的審核紀錄驗過動作。

### Decision Table

「甲、乙、丙」是名冊由上到下的審核員。兩種資料庫各做一次，結果相同，另以 SQL 核對存下的歸屬。

| 系統角色 | 任務成員身分               | 動作                             | 資料狀態／輸入                                   | 預期                                                         | 實際                                          |
| :------- | :------------------------- | :------------------------------- | :----------------------------------------------- | :----------------------------------------------------------- | :-------------------------------------------- |
| 一般     | 標記員                     | 送出 6 筆                        | 正式標記，三位審核員、一位仲裁者；另一位只存草稿 | 各 2 個；草稿沒有單位；仲裁者 0                              | 相同                                          |
| 一般     | 兩位標記員                 | 同時送出 20 筆                   | 正式標記                                         | 都成立，相差不超過 1                                         | 9、8、9                                       |
| 一般     | 標記員                     | 同一筆同時送兩次                 | 兩個請求                                         | 一個單位                                                     | 相同                                          |
| 一般     | 標記員                     | 改過再送、相同內容再送           | 已經有審核員                                     | 誰的都沒有變                                                 | 相同                                          |
| 一般     | 三位標記員                 | 送出同一筆                       | 試標，先後與同時各一次                           | 都給同一位；每人的筆數相差不超過 1                           | 相同                                          |
| 一般     | 專案負責人                 | 停用甲                           | 他手上有待審                                     | 平均給乙、丙，別人的不動；試標同一筆一起走                   | 相同                                          |
| 一般     | 專案負責人                 | 啟用甲                           | 他的已經給別人；另一次還沒有人接手               | 拿不回來；另一次全部都是他的                                 | 相同                                          |
| 一般     | 專案負責人                 | 移除                             | 還有別人；沒有別人                               | 給別人；全部等著，未指派的數字跟著變                         | 相同                                          |
| 一般     | 專案負責人                 | 啟用仲裁者                       | 有 29 個等著                                     | 一個都不接                                                   | 相同                                          |
| 一般     | 專案負責人                 | 以搜尋加入；重新加入以前的仲裁者 | 試標有 21 個等著；另一次別人手上有               | 21 個都是他的，不是仲裁者；別人手上的不動                    | 相同                                          |
| 一般     | 專案負責人                 | 加入審核員                       | 任務是草稿                                       | 不在名冊                                                     | 相同                                          |
| 一般     | 受邀者                     | 接受邀請                         | 21 個等著                                        | 都是他的；回應恰為 `accepted: true`、`linkInvalid: false`    | 相同                                          |
| 一般     | 標記員                     | 送出                             | 甲的平台帳號停用                                 | 給乙，甲手上的不動                                           | 相同                                          |
| 一般     | 標記員                     | 送出                             | 兩人的帳號都停用；之後甲的帳號啟用，再送一筆     | 等著；帳號啟用當下不動；下一筆立刻給甲，等著的由 worker 給甲 | 相同                                          |
| 一般     | 專案負責人                 | 停用、移除                       | 甲的平台帳號停用、刪除                           | 手上的給乙                                                   | 相同                                          |
| 一般     | 標記員                     | 送出                             | 沒有人能審                                       | `200`，單位等著，未指派多 1                                  | 相同                                          |
| 一般     | 專案負責人兼標記員、審核員 | 送出自己標的一筆                 | 只有他能審                                       | 給他自己                                                     | 相同                                          |
| 一般     | 專案負責人                 | 加入、停用審核員                 | 等待 IAA 確認                                    | 只動名冊，舊回合的單位不變                                   | 相同                                          |
| 一般     | 標記員                     | 在第二回合送出                   | 第一回合有留下的單位                             | 只算這一回合，舊的不變                                       | 相同                                          |
| 一般     | 標記員                     | 讀成員管理                       | —                                                | `403`                                                        | 相同（`test_review_assignment_isolation.py`） |

每一步之後都比對：成員清單的審核負荷、審核指派的表格與未指派，和資料庫逐一相同。

### 背景工作

| 做了什麼                                                     | 結果                                                             |
| :----------------------------------------------------------- | :--------------------------------------------------------------- |
| 積欠 5,000 個，再送出一筆（PostgreSQL）                      | 0.1 秒成立，只動自己那一個；佇列多一件                           |
| 分到第二批時以 `kill -9` 停掉 worker                         | 第一批 2,000 個留著，剩下的 3,000 個等著，沒有自己重來           |
| 跑每日工作 `run_daily_jobs --job assign_all_waiting_reviews` | 全部分完；第一批的人都沒有換；同一筆同一位，相差不超過 1         |
| Redis 停掉時送出                                             | `200`，照樣有審核員；Redis 恢復後，下一次送出把先前的 5 個也分了 |

### 標記員看不出來

四種狀態各送出一筆並讀回：三位審核員；三位加上積欠；一位；沒有人而且有積欠。正式標記與試標、兩種資料庫都做。

- **本文與標頭**：送出、送出之後讀題目、清單的那一列、一次被拒絕的送出，把識別碼、時間與版本換成固定值之後逐字相同
- **資料庫的句子**（PostgreSQL 的紀錄）：送出加讀回，同一個版本裡，正式標記都是 87 句、試標都是 88 句，順序與內容相同。唯一的差別是查帳號那一句的名單，列了名冊上幾個人就有幾個參數
- **時間**：中位數都在 60 到 90 毫秒之間，沒有跟著審核員變多或變少
- **內容**：找不到審核員的姓名、Email，也沒有 `review` 這個字

### 升版與降版

以上面操作留下的資料庫做，兩種各一次：PostgreSQL 有 12,403 份已送出，SQLite 有 248 份。

- 降到前一版成功：三張表不見，標記、歷程、名冊、成員與名額的筆數都不變
- 再升版：每一份已送出的恰有一個單位。進行中的回合全部平均分好，試標同一筆給同一位；較早的回合與等待確認的都沒有人
- 有一個單位送出過審核，或只存著一份審核內容時，降版都失敗並寫明原因，版本、表與內容都沒有動
- 存著的審核內容改不了也刪不掉

### 瀏覽器實測

Chromium，專案負責人，試標 3 筆、兩位標記員全部送出。

- **成員管理**：審核甲「4 筆 · 4 待審」、審核乙「2 筆 · 2 待審」；審核指派是 4、4、0 與 2、2、0，仲裁者有「仲裁」標籤，未指派 0 筆，沒有任何指派的按鈕。英文是 `4 items · 4 pending`、`0 unassigned`
- **停用**：視窗寫「4 筆待審會退回，由系統重新分派。」（英文 `4 pending reviews go back and are reassigned by the system.`）；確認後審核乙是 6
- **移除最後一位**：多一句「移除後沒有人能收新的審核工作，之後發布會被擋下。」；確認後未指派 6 筆
- **啟用**：沒有視窗，6 筆立刻都是他的，未指派 0 筆
- **回合的條件**：送出前是「尚有 6 筆標註未送出」，送出後是「審核單位全部定稿：尚有 6 個審核單位未定稿」（英文 `6 review unit(s) are not yet finalized`）
- 1440、768、390 兩種語言都沒有左右捲動，沒有 JavaScript 錯誤

### 畫面對照

本次無 UI 變更。`frontend/src/` 只有產生的說明文字不同。

### 待維護者確認

無。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                   | 結果 |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 分派只看標記階段；平台沒有的輸出類型 `probe_output` 走同一條路（`test_annotation_writes_new_output_type.py`）                                                              | 通過 |
| 6 測試集答案不外露 | 只差答案與切分的兩個任務，每一步給的人相同，送往資料庫的句子沒有讀受保護的資料與作答（`test_review_assignment_isolation.py`）；標記員看不出來見上面；worker 的紀錄只有筆數 | 通過 |

### 刻意打破規則

在另一份複本裡一次改壞一條，看負責的測試變紅。工作區的程式沒有動過。

| #   | 改壞什麼                       | 紅了幾則 | 其中一則                                                                     |
| :-- | :----------------------------- | -------: | :--------------------------------------------------------------------------- |
| B1  | 一樣多時給名冊最後的人         |        7 | `test_a_new_unit_goes_to_whoever_has_the_least_pending`                      |
| B2  | 試標不看同一筆在誰手上         |       10 | `test_an_item_stays_with_its_reviewer_as_long_as_it_can`                     |
| B3  | 仲裁者也分得到                 |        5 | `test_a_reviewer_who_is_enabled_only_takes_what_nobody_has`                  |
| B4  | 不看平台帳號能不能用           |        3 | `test_a_disabled_account_gets_nothing_new_and_keeps_what_it_has`             |
| B5  | 送出時順便分掉積欠的           |        7 | `test_a_backlog_of_thousands_does_not_touch_a_submission`                    |
| B6  | 送出過審核的也換人             |        3 | `test_a_unit_that_was_reviewed_stays_and_the_rest_of_the_item_goes_together` |
| B7  | 換人之後草稿還有效             |        5 | `test_a_change_that_cannot_hand_over_does_not_happen`                        |
| B8  | 草稿任務也自動排進名冊         |        1 | `test_in_a_draft_a_new_reviewer_is_not_put_on_the_roster`                    |
| B9  | 有送出卻沒有單位時當成沒有待審 |        1 | `test_a_submission_without_a_unit_is_a_fault_and_not_done`                   |
| B10 | 背景工作不看回合還在不在進行   |        1 | `test_a_job_for_a_round_that_is_over_leaves_it_when_the_next_one_runs`       |
| B11 | 有審核內容時照樣降版           |        2 | `test_a_stored_review_alone_refuses_the_step_down`                           |
| B12 | 補分時不看平台帳號             |        1 | `test_who_cannot_take_work_gets_none`                                        |

B10 第一次沒有測試變紅，補了 `test_review_backlog_over.py` 之後會。另外把缺陷 1 的修正換回去，`test_review_assignment_statistics.py` 變紅。

### 數字

20 萬個單位的量測見 `system-design.md` §花多少，這次沒有重量。下面是修正之後，在 PostgreSQL 還沒有統計過的試標（500 筆、每筆兩位標記員）量到的，各一次：

| 動作                                      | 時間                                      |
| :---------------------------------------- | :---------------------------------------- |
| 停用手上有 330 個待審的人，修正前／修正後 | 23.0 秒／0.09 秒                          |
| 停用手上有 982 個的人，同一刻有人送出     | 0.21 秒；送出 0.23 秒                     |
| 加入、移除                                | 0.10 秒、0.11 秒                          |
| 啟用，接手 983 個                         | 0.12 秒                                   |
| S426 (3)：981 個等著時送出一筆            | 0.28 秒；其他的由 worker 在 0.13 秒內分完 |
| 讀成員管理並核對                          | 0.18 秒                                   |

### DoD

| 項目                 | 結果                                                                                           |
| :------------------- | :--------------------------------------------------------------------------------------------- |
| 情境、規格頁的列     | 通過                                                                                           |
| 主責的後端測試       | SQLite 169 passed, 2 skipped；PostgreSQL 170 passed, 1 skipped。略過的只適用另一種資料庫       |
| 平常的操作不會等很久 | 通過，缺陷 1 已修                                                                              |
| CI                   | **還沒有結果**，不算通過：`9c7fadedf` 的那一次在途中被取消，之前的也是。最後的版本全綠才能合併 |
| Alembic 升、降、再升 | 通過，兩種資料庫，見上面                                                                       |
| 契約                 | 通過：`openapi.json` 與產生的前端程式只有 `reviewer_shortfall` 的說明文字不同                  |
| 受影響文件同步       | 通過：後端模組、字典、ER、升版說明與 `CHANGELOG.md` 都有                                       |

### 帳本與進度欄

- `scenario-ledger.json` 已由本分支改好：14 條結清，沒有任何一條再指向 #1327；04-02-S396 仍指向 #1351，03-03-S174、S326 與 04-02-S367、S425 仍指向 #1229
- 04-02 的進度：S355、S421～S424、S426、S427 完整；03-03 的進度：S184、S186、S187、S344、S345、S420、S423 完整

### 移交

2026-12-24 查過都還開著。

| 接手         | 要知道的                                                                   |
| :----------- | :------------------------------------------------------------------------- |
| #1229        | 03-03-S174、S326，04-02-S367、S425；把測試的替身換成真的送出審核，再跑一次 |
| #1351        | 04-02-S396 的操作紀錄畫面                                                  |
| #1228        | 決策草稿放在哪裡、`lock_unit`；存之前先鎖單位，再確認仍歸自己              |
| #776、#1258  | 審核單位只用 `review_units` 這一份列舉與 `unit_state`                      |
| #1319        | 只有兩個是非：有沒有人送出過審核、是不是已定稿                             |
| #1350、#1259 | 最後一個爭議項解決時寫 `settled_at`。#781 已經拆掉關閉，由 #1350 接手      |
| #740         | 分派成立之後的接點 `after_reviews_assigned`                                |

### 人工驗收步驟（留作紀錄）

1. **啟動**：不設 `DATABASE_URL`，用 SQLite；要有一個 Redis。`cd backend && uv run alembic upgrade head && CORS_ALLOWED_ORIGINS=http://localhost:5427 uv run uvicorn app.main:create_app --factory --host localhost --port 8427`；第二個終端機：`cd backend && uv run celery -A app.worker worker --pool=solo`；第三個：`cd frontend && VITE_API_BASE_URL=http://localhost:8427 pnpm exec vite --host localhost --port 5427 --strictPort`
2. **帳號**：系統管理員在 `/admin/user-management` 建立專案負責人甲、標記員乙與丙、審核員丁與戊，密碼從設定密碼的連結自己設
3. **準備**：甲建立任務，加入四個人，把丁與戊都勾成審核員，試標 3 筆並發布
4. **送出**：乙與丙各送出全部 3 筆。畫面和沒有審核員時一樣，看不到由誰審
5. **看數字**：甲打開成員管理 → 丁與戊的待審加起來是 6，兩人是 4 與 2；審核指派的表格相同，「未指派 0 筆」，沒有指派的按鈕
6. **停用**：停用丁 → 視窗寫幾筆待審會由系統重新分派；確認後都是戊的
7. **沒有人**：再移除戊 → 警告之後沒有人能收新的審核工作；確認後「未指派 6 筆」。概覽寫「尚有 6 個審核單位未定稿」
8. **啟用**：啟用丁 → 沒有視窗，6 筆都是他的
9. **失敗路徑**：停掉 Redis，乙在另一個任務送出一筆 → 照樣成功；審核員都停用時送出 → 也成功。以乙打開成員管理的網址 → 看不到
10. **收尾**：停掉三個程式與 Redis，刪掉 `backend/` 裡的 SQLite 檔

### 缺陷

1. **[High] PostgreSQL 上，新的試標停用或移除一位審核員要等很久，標記員這時也送不出去**（已修正）
   - 對應 Scenario：「停用審核員時待審的交給別人」；`clarification.md` Q11 接受的是手上有 2 萬個以上時 1 到 12 秒
   - 預期／實際：試標 500 筆、每筆兩位標記員、三位審核員，停用手上有 330 個待審的那一位：23.0 秒。同一個時間，一位標記員送出一筆，等了 8 秒還沒有回應。同樣的操作，資料庫統計過那一回合之後是 0.3 秒；SQLite 是 0.13 秒。2,600 筆的試標，背景工作的同一句跑了兩分半鐘還沒有做完，我才把它停掉；停用走到這麼久時，正式的入口 60 秒就會回 `504`
   - 原因：`backend/app/modules/task/repository/review_hand_out.py` 的 `item_reviews`，把單位、名額與清單三張表接起來。資料庫的統計還不認得這一回合時，估計只有一列，就一層一層逐列比對
   - 什麼時候發生：PostgreSQL 要等一張表變動超過一成才重新統計，所以平台上已經有很多資料時，新的一回合會一直是這樣，不是只有剛發布的那幾分鐘。只有試標，正式標記不走這一句
   - 影響：停用、移除、啟用、加入與接受邀請，只要要分的筆數多就會走到；背景工作與每日工作也是。它們做的時候鎖著那一回合，那個任務的送出全部在等
   - 為什麼測試沒有抓到：量測之前先做了 `VACUUM ANALYZE`，`test_review_assignment_volume.py` 第 116 行也先做 `ANALYZE`
   - 重現：PostgreSQL 16，資料庫裡先有約一萬份送出並做過 `ANALYZE`；發布一個 500 筆的試標，1,000 個名額送出 990 份以上並分好，停用一位審核員。查 `pg_stat_activity`，跑的是 `SELECT task_annotation_assignment.dataset_item_id, annotation_review_unit.reviewer_membership_id …`
   - 可能的修法：以單位自己的 `dataset_item_id` 篩選，索引已經有這一欄；另加一則測試，先統計別的回合、再建立新的回合
   - 負責角色：`backend-developer`
   - 重驗：`2382e80ae` 把五句接表的查詢改成每個單位以完整的鍵去查。同樣的步驟，停用由 23.0 秒變成 0.09 秒，同一刻的送出 0.23 秒，見[數字](#數字)
   - 分派沒有變：兩份相同的資料庫各由修正前、後的程式分一次，13 次執行、7,216 個單位；全部重新分、每個任務少一位審核員再分、收回每筆的第二個名額再分，三次每一個單位的審核員都相同
   - 新的測試：`test_review_assignment_statistics.py` 先統計 8 萬個較早的單位，再建新的試標，逐句數資料庫走過的列；換回舊的查詢會失敗

### 觀察

- worker 被 `kill -9` 時，它在 PostgreSQL 的那一句會跑完才放開鎖。缺陷 1 修好之後，這段時間很短
- macOS 上的 worker 要加 `--pool=solo`，文件已經寫了

### 沒有查到的

- 送出過的審核都是準備好的紀錄：#1229 之前沒有送出審核的功能。試標回合也因此結束不了，等待 IAA 確認與正式標記是用測試工具結束回合之後走到的
- 正式映像檔裡的多行程 worker：這裡是 macOS 上兩個 `solo` 行程；容器由 CI 的 `compose` 驗
- 兩條連線的先後與死結由 `test_review_assignment_race.py` 在 PostgreSQL 上驗，沒有另外手動重做
- 真的寄出的邀請信：邀請的代碼由測試工具寫入，接受走真的端點

### 待處理

無。
