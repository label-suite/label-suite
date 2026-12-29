## 驗收：annotation-history

結論：**通過**（待維護者確認 0 筆），合併前由主 session 確認 `5acd19753` 的 CI 全綠。

判定的對象是 `5acd19753`，裡面有 `main`（含 #1279）、#1159 與 #1310。逐條情境與故意改壞是在 `31ebd03fc`、`74094c287` 驗的；之後的產品程式只把 `HistoryRepository.append` 改名成 `add_events`，沒有改行為。沒有發現任何人讀得到不該讀的內容。

### 併入之後的最後核對

| 看什麼                   | 結果                                                                                                                                                                                                                         |
| :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 遷移                     | 通過。只有一個 head `b4e8d1c60a27`；兩種資料庫都從空的升到最新、降到 `main` 的 `a7d3e5f1b208`、再升，觸發器都在（SQLite 三個、PostgreSQL 兩個）。測試的清資料名單有全部 18 張任務表，沒有新的表                              |
| 決定誰看得到什麼的五個檔 | 通過。和 `74094c287` 比，只有上面那個改名。「別的回合」那條再改壞一次，兩則測試照樣變紅                                                                                                                                      |
| 答案隔離的掃描           | 通過。在 `service/` 與 `router/` 各放一個沒列的檔案：讀快照欄位、讀整列、自己建 `HistoryRepository` 或拿別人給的來用 `add_events`，以及拿別人給的來用 `contents`，每一種都被指名。只讀理由的由 `test_history_access.py` 擋下 |
| 答案隔離的名單           | 通過。分支 107／108（99.1%）。拿掉讀寫歷程的三個檔任何一個都會變紅；`history_visibility.py` 不讀內容，拿掉時掃描不會提醒，要靠人記得                                                                                         |
| 契約                     | 通過。和 `origin/feat/dimension-step-limit`（#1159）沒有差異；重新產生之後也沒有差異                                                                                                                                         |
| 和新鄰居一起跑           | 通過。本單的測試加上併入時改到的，共 62 個檔：SQLite 1221 通過、2 略過（只給 PostgreSQL 的），PostgreSQL 1223 通過、0 略過；`tests/lint` 288 通過。自寫的腳本兩種資料庫各再跑兩組，結果相同                                  |
| 整套                     | 由 `5acd19753` 的 CI 證明；寫這份報告時還沒跑完                                                                                                                                                                              |

證據有四種：

- **讀測試**：138 個情境的主責測試逐則對過 Given、When、Then
- **故意改壞**：把規則一次改壞一條，共 59 種。58 種有測試變紅，剩下一種是重複的第二道防線（見觀察 1）
- **自寫的腳本**：事件全部經 `record_history` 寫入，每個人各讀一次，和照規格文字另外寫的一份對照表逐筆比對。SQLite 10 組、PostgreSQL 8 組隨機情境
- **CI**：[51371517358](https://github.com/label-suite/label-suite/actions/runs/51371517358)，`31ebd03fc`，全綠。`5acd19753` 的由主 session 確認

### Scenario 結果

138 個情境都有證據。

| 規格                     | Scenario                                     | 主責測試                                                                                                                                                                                                                                       | 結果           |
| :----------------------- | :------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------- |
| annotation-history       | 一次送出的多筆事件一起成立或一起退回         | `test_history_writer.py` `test_the_events_of_an_action_are_there_together_or_not_at_all`                                                                                                                                                       | 通過           |
| annotation-history       | 同時寫同一個單位時順序不重複                 | `test_history_writer_race.py` `test_two_writers_of_one_slot_get_two_numbers`                                                                                                                                                                   | 通過           |
| annotation-history       | 改過再送是第二筆已送出                       | `test_history_writer.py` `test_submitting_again_is_a_second_event`、`test_history_activity.py` `test_submitting_again_moves_the_last_action`、`test_history_activity.py` `test_a_slot_submitted_twice_from_one_opening_counts_the_longer_time` | 通過           |
| annotation-history       | 單位不屬於這個任務時拒絕                     | `test_history_writer.py` `test_a_slot_of_another_task_refuses_the_whole_action`                                                                                                                                                                | 通過           |
| annotation-history       | 八種動作都能由對的角色寫入                   | `test_history_writer.py` `test_every_action_is_stored_with_its_source_in_its_own_column`、`test_history_write_checks.py` `test_an_action_of_its_own_role_passes`                                                                               | 通過           |
| annotation-history       | 動作與角色不符時拒絕                         | `test_history_write_checks.py` `test_an_action_of_another_role_is_refused`                                                                                                                                                                     | 通過           |
| annotation-history       | 成員身分和角色不符時拒絕                     | `test_history_writer.py` `test_a_membership_of_another_role_or_task_is_refused`                                                                                                                                                                | 通過           |
| annotation-history       | 改過答案卻沒有快照時拒絕                     | `test_history_write_checks.py` `test_a_changed_answer_without_a_snapshot_is_refused`                                                                                                                                                           | 通過           |
| annotation-history       | 答案沒有改過的通過可以沒有快照               | `test_history_reader_output.py` `test_the_source_of_an_event_comes_with_its_content`、`test_history_write_checks.py` `test_an_unchanged_answer_needs_no_snapshot`                                                                              | 通過           |
| annotation-history       | 草稿與排除不得帶快照                         | `test_history_write_checks.py` `test_a_draft_and_an_exclusion_bring_no_snapshot`                                                                                                                                                               | 通過           |
| annotation-history       | 每一種輸出類型的作答都收                     | `test_history_writer.py` `test_every_output_type_keeps_its_answer_as_it_was_written`                                                                                                                                                           | 通過           |
| annotation-history       | 採用沒填理由的無法判定時成立                 | `test_history_writer.py` `test_what_was_settled_may_have_no_reason_and_no_entry`                                                                                                                                                               | 通過           |
| annotation-history       | 逐項採用後什麼都不剩時成立                   | `test_history_writer.py` `test_what_was_settled_may_have_no_reason_and_no_entry`                                                                                                                                                               | 通過           |
| annotation-history       | 標記員送出無法判定卻沒有理由時拒絕           | `test_history_writer.py` `test_an_annotator_may_not_submit_that`                                                                                                                                                                               | 通過           |
| annotation-history       | 標記員送出空的清單時拒絕                     | `test_history_writer.py` `test_an_annotator_may_not_submit_that`                                                                                                                                                                               | 通過           |
| annotation-history       | 評分的快照缺維度時拒絕                       | `test_history_writer.py` `test_a_snapshot_has_exactly_the_dimensions_frozen_with_its_run`                                                                                                                                                      | 通過           |
| annotation-history       | 快照的輸出類型和凍結的設定不同時拒絕         | `test_history_writer.py` `test_a_snapshot_has_exactly_the_outputs_frozen_with_its_run_in_their_order`                                                                                                                                          | 通過           |
| annotation-history       | 快照帶了作答以外的項目時拒絕                 | `test_history_write_checks.py` `test_a_protected_key_is_refused_at_any_depth_and_in_any_spelling`                                                                                                                                              | 通過           |
| annotation-history       | 拒絕的訊息不帶使用者的文字                   | `test_history_writer.py` `test_a_refusal_tells_nothing_a_person_wrote`                                                                                                                                                                         | 通過           |
| annotation-history       | 沒填理由的審核修正存成空字串                 | `test_history_reader_output.py` `test_the_source_of_an_event_comes_with_its_content`；測試用的是審核通過，審核修正由實測補（觀察 3）                                                                                                           | 通過           |
| annotation-history       | 輸出類型或理由不合規定時拒絕                 | `test_history_write_checks.py` `test_the_output_type_and_the_reason_follow_the_action`                                                                                                                                                         | 通過           |
| annotation-history       | 兩種資料庫都拒絕 NUL 字元                    | `test_history_write_checks.py` `test_a_null_character_is_refused_anywhere`                                                                                                                                                                     | 通過           |
| annotation-history       | 兩種資料庫都拒絕不成對的代理字元             | `test_history_write_checks.py` `test_half_a_surrogate_pair_is_refused_anywhere`、`test_answer_values.py` `test_every_answer_of_the_shared_list`；兩種資料庫由實測驗                                                                            | 通過           |
| annotation-history       | 三筆事件只有第一筆有耗時                     | `test_history_writer.py` `test_only_the_first_event_has_the_time`                                                                                                                                                                              | 通過           |
| annotation-history       | 量不到時是未知而不是推估值                   | `test_history_writer.py` `test_a_time_that_could_not_be_measured_is_stored_as_a_beginning_alone`                                                                                                                                               | 通過           |
| annotation-history       | 專案負責人沒有給起算時間時拒絕               | `test_history_write_checks.py` `test_a_project_leader_has_to_say_when_he_began`                                                                                                                                                                | 通過           |
| annotation-history       | 耗時超出範圍時拒絕                           | `test_history_write_checks.py` `test_a_time_that_cannot_be_stored_is_refused`；上限值存進兩種資料庫由 `test_the_longest_time_fits_the_column` 驗                                                                                               | 通過           |
| annotation-history       | 讀出姓名而沒有 Email 與識別碼                | `test_history_reader_reviewer.py` `test_a_reviewer_gets_no_email_and_no_identifier_of_a_person`                                                                                                                                                | 通過           |
| annotation-history       | 操作者的帳號刪除後改成短碼                   | `test_history_reader_access.py` `test_a_deleted_account_is_shown_by_its_code`                                                                                                                                                                  | 通過           |
| annotation-history       | 仲裁者與專案負責人的裁定分得開               | `test_history_reader_leader.py` `test_the_project_leader_and_the_arbiter_are_told_apart`                                                                                                                                                       | 通過           |
| annotation-history       | 不確定的登入紀錄留空                         | `test_history_writer.py` `test_the_actor_his_role_and_his_session_are_kept`                                                                                                                                                                    | 通過           |
| annotation-history       | SQLite 拒絕修改與刪除                        | `test_history_append_only.py` `test_sqlite_refuses_to_change_or_delete_an_event`                                                                                                                                                               | 通過           |
| annotation-history       | PostgreSQL 拒絕修改、刪除與清空              | `test_history_append_only.py` `test_postgresql_refuses_to_change_delete_or_truncate`                                                                                                                                                           | 通過           |
| annotation-history       | 有效的成員讀得到自己有權看的事件             | `test_history_reader_access.py` `test_whoever_is_no_effective_member_is_no_viewer`                                                                                                                                                             | 通過           |
| annotation-history       | 沒有有效資格的人拿不到任何事件               | `test_history_reader_access.py` `test_whoever_is_no_effective_member_is_no_viewer`                                                                                                                                                             | 通過           |
| annotation-history       | 做事的人被停用不影響他的事件                 | `test_history_reader_access.py` `test_the_events_of_a_disabled_actor_stay_with_his_name`                                                                                                                                                       | 通過           |
| annotation-history       | 負責人以標記員身分只看得到自己的事件         | `test_history_reader_leader.py` `test_only_the_role_he_acts_in_counts`                                                                                                                                                                         | 通過           |
| annotation-history       | 換成專案負責人身分才照負責人的規則           | `test_history_reader_leader.py` `test_only_the_role_he_acts_in_counts`                                                                                                                                                                         | 通過           |
| annotation-history       | 送出之後看得到決定                           | `test_history_reader_access.py` `test_a_submitted_review_is_read_with_its_content`                                                                                                                                                             | 通過           |
| annotation-history       | 審核員存草稿不能寫成事件                     | `test_history_write_checks.py` `test_an_action_of_another_role_is_refused`                                                                                                                                                                     | 通過           |
| annotation-history       | 只讀到這一回合的事件                         | `test_history_reader_access.py` `test_a_slot_tells_nothing_of_the_same_item_in_another_round`                                                                                                                                                  | 通過           |
| annotation-history       | 別的回合完全不在輸出裡                       | `test_history_reader_access.py` `test_a_slot_tells_nothing_of_the_same_item_in_another_round`                                                                                                                                                  | 通過           |
| annotation-history       | 標記員讀到自己的快照                         | `test_history_reader_annotator.py` `test_he_reads_his_own_answer_before_the_round_is_revealed`                                                                                                                                                 | 通過           |
| annotation-history       | 標記員的輸出裡沒有耗時                       | `test_history_reader_annotator.py` `test_nothing_tells_him_about_time`                                                                                                                                                                         | 通過           |
| annotation-history       | 接手的人讀到自己的事件                       | `test_history_reader_annotator.py` `test_whoever_takes_over_starts_with_his_own_event`                                                                                                                                                         | 通過           |
| annotation-history       | 別的標記員整筆不在輸出裡                     | `test_history_reader_annotator.py` `test_whoever_takes_over_starts_with_his_own_event`                                                                                                                                                         | 通過           |
| annotation-history       | 揭露前自己的事件仍在                         | `test_history_reader_annotator.py` `test_he_reads_his_own_answer_before_the_round_is_revealed`                                                                                                                                                 | 通過           |
| annotation-history       | 回合還沒揭露時標記員只看得到自己的事件       | `test_history_reader_annotator.py` `test_before_the_round_is_revealed_nobody_else_is_there`                                                                                                                                                    | 通過           |
| annotation-history       | 揭露後看得到審核員做了什麼動作               | `test_history_reader_annotator.py` `test_afterwards_he_sees_what_other_roles_did_and_not_how`                                                                                                                                                  | 通過           |
| annotation-history       | 別的角色的內容與耗時不在標記員的輸出裡       | `test_history_reader_annotator.py` `test_afterwards_he_sees_what_other_roles_did_and_not_how`                                                                                                                                                  | 通過           |
| annotation-history       | 揭露後與正式標記的清單仍是自己的已送出       | `test_history_activity.py` `test_an_annotators_list_only_knows_his_own_actions`                                                                                                                                                                | 通過           |
| annotation-history       | 同一個單位的歷程照樣有審核的事件列           | `test_history_activity.py` `test_an_annotators_list_only_knows_his_own_actions`                                                                                                                                                                | 通過           |
| annotation-history       | 還沒送出自己的標記時歷程是空的               | `test_history_reader_own_work.py` `test_the_history_is_empty_until_he_has_submitted_his_own`                                                                                                                                                   | 通過           |
| annotation-history       | 審核員的清單仍有動作與時間                   | `test_history_reader_own_work.py` `test_the_reviewers_list_still_says_that_something_happened`                                                                                                                                                 | 通過           |
| annotation-history       | 送出自己的標記之後照常看得到                 | `test_history_reader_own_work.py` `test_once_he_has_submitted_everything_is_as_usual`                                                                                                                                                          | 通過           |
| annotation-history       | 別的回合還沒送出不影響這一回合               | `test_history_reader_own_work.py` `test_work_he_owes_in_another_run_does_not_count`                                                                                                                                                            | 通過           |
| annotation-history       | 看不出回合時自己的事件仍在                   | `test_history_visibility.py` `test_a1_an_annotator_sees_the_content_of_his_own_event`                                                                                                                                                          | 通過           |
| annotation-history       | 看不出回合時別人的事件不在                   | `test_history_visibility.py` `test_a6_a_slot_of_an_unknown_round_or_stage_counts_as_not_revealed`                                                                                                                                              | 通過           |
| annotation-history       | 目前指派給他時讀得到                         | `test_history_reader_annotator.py` `test_a_slot_that_was_taken_from_him_is_like_one_that_does_not_exist`                                                                                                                                       | 通過           |
| annotation-history       | 改派之後前任什麼都讀不到                     | `test_history_reader_annotator.py` `test_a_slot_that_was_taken_from_him_is_like_one_that_does_not_exist`；清單那一半由實測補（觀察 3）                                                                                                         | 通過           |
| annotation-history       | 審核員看得到自己單位的內容與耗時             | `test_history_reader_reviewer.py` `test_the_reviewer_of_the_slot_gets_everything`                                                                                                                                                              | 通過           |
| annotation-history       | 還沒送出的單位沒有任何事件                   | `test_history_reader_reviewer.py` `test_a_slot_that_was_never_submitted_tells_a_reviewer_nothing`                                                                                                                                              | 通過           |
| annotation-history       | 看得到別的單位有哪些已送出的事件             | `test_history_reader_reviewer.py` `test_the_other_slots_are_only_known_to_have_happened`                                                                                                                                                       | 通過           |
| annotation-history       | 別的單位的內容、草稿與耗時不在輸出裡         | `test_history_reader_reviewer.py` `test_the_other_slots_are_only_known_to_have_happened`                                                                                                                                                       | 通過           |
| annotation-history       | 仲裁者看得到兩位標記員的答案                 | `test_history_reader_arbiter.py` `test_in_a_dispute_he_reads_every_annotation_and_the_claims_on_the_slot`                                                                                                                                      | 通過           |
| annotation-history       | 草稿與累計不在仲裁者的輸出裡                 | `test_history_reader_arbiter.py` `test_drafts_and_the_total_time_are_kept_from_him`                                                                                                                                                            | 通過           |
| annotation-history       | 沒有仲裁資格時拿不到標記員的內容             | `test_history_reader_arbiter.py` `test_without_the_right_to_arbitrate_there_are_only_rows`                                                                                                                                                     | 通過           |
| annotation-history       | 仲裁者看得到雙方已送出的主張                 | `test_history_reader_arbiter.py` `test_in_a_dispute_he_reads_every_annotation_and_the_claims_on_the_slot`                                                                                                                                      | 通過           |
| annotation-history       | 看不出審核員有還沒送出的判斷                 | `test_history_reader_arbiter.py` `test_he_cannot_tell_that_a_judgement_is_not_submitted_yet`；見觀察 2                                                                                                                                         | 通過           |
| annotation-history       | 看得到其他單位有審核動作                     | `test_history_reader_arbiter.py` `test_in_a_dispute_he_reads_every_annotation_and_the_claims_on_the_slot`                                                                                                                                      | 通過           |
| annotation-history       | 其他單位的審核內容不在輸出裡                 | `test_history_reader_arbiter.py` `test_in_a_dispute_he_reads_every_annotation_and_the_claims_on_the_slot`                                                                                                                                      | 通過           |
| annotation-history       | 仲裁過的單位內容還在                         | `test_history_reader_arbiter.py` `test_after_the_decision_he_keeps_the_slot_he_arbitrated`                                                                                                                                                     | 通過           |
| annotation-history       | 草稿、累計與其他單位的內容不在輸出裡         | `test_history_reader_arbiter.py` `test_after_the_decision_he_keeps_the_slot_he_arbitrated`                                                                                                                                                     | 通過           |
| annotation-history       | 負責人處置例外時看得到已送出的事件           | `test_history_reader_leader.py` `test_while_he_has_to_decide_he_reads_what_was_submitted`                                                                                                                                                      | 通過           |
| annotation-history       | 草稿與耗時不在負責人的輸出裡                 | `test_history_reader_leader.py` `test_while_he_has_to_decide_he_reads_what_was_submitted`                                                                                                                                                      | 通過           |
| annotation-history       | 正在處置的那一筆讀得到                       | `test_history_reader_leader.py` `test_a_decision_on_one_item_opens_no_other`                                                                                                                                                                   | 通過           |
| annotation-history       | 其他資料什麼都沒有                           | `test_history_reader_leader.py` `test_a_decision_on_one_item_opens_no_other`                                                                                                                                                                   | 通過           |
| annotation-history       | 還沒有審核資料時審核員與負責人得到最少       | `test_history_reader_reviewer.py` `test_without_any_review_data_a_reviewer_gets_rows_and_a_leader_nothing`                                                                                                                                     | 通過           |
| annotation-history       | 全部組合都不會因為少知道而看到更多           | `test_history_visibility_combinations.py` `test_knowing_less_never_shows_more`                                                                                                                                                                 | 通過           |
| annotation-history       | 事件由新到舊                                 | `test_history_reader_output.py` `test_the_newest_event_comes_first`                                                                                                                                                                            | 通過           |
| annotation-history       | 不同單位同一時間的事件順序固定               | `test_history_reader_output.py` `test_the_same_time_on_two_slots_is_always_read_in_one_order`                                                                                                                                                  | 通過           |
| annotation-history       | 拿掉幾筆看不出來                             | `test_history_reader_annotator.py` `test_events_left_out_leave_no_gap`                                                                                                                                                                         | 通過           |
| annotation-history       | 同名的兩個人分得開                           | `test_history_reader_output.py` `test_two_people_of_one_name_have_two_numbers`                                                                                                                                                                 | 通過           |
| annotation-history       | 同一個人用兩個角色仍是同號                   | `test_history_reader_output.py` `test_one_person_in_two_roles_has_one_number`                                                                                                                                                                  | 通過           |
| annotation-history       | 只有事件列時沒有這兩項                       | `test_history_reader_output.py` `test_numbers_only_count_people_whose_content_is_there`                                                                                                                                                        | 通過           |
| annotation-history       | 回合結束後即使 IAA 還沒算完也已揭露          | `test_round_reveal.py` `test_a_round_that_ended_is_revealed_whatever_its_iaa_is`                                                                                                                                                               | 通過           |
| annotation-history       | 進行中的回合沒有揭露                         | `test_round_reveal.py` `test_a_round_without_an_end_is_not_revealed`                                                                                                                                                                           | 通過           |
| annotation-history       | 揭露後不收回                                 | `test_round_reveal.py` `test_a_later_round_takes_nothing_back`                                                                                                                                                                                 | 通過           |
| annotation-history       | 看不到的事件不改變最後活動時間               | `test_history_activity.py` `test_an_event_he_may_not_see_does_not_move_the_last_action`                                                                                                                                                        | 通過           |
| annotation-history       | 清單與歷程的結論相同                         | `test_history_activity.py` `test_the_list_and_the_history_agree_for_every_viewer`                                                                                                                                                              | 通過           |
| annotation-history       | 一筆都看不到的單位沒有結果                   | `test_history_activity.py` `test_a_slot_he_sees_nothing_of_is_not_in_the_result`                                                                                                                                                               | 通過           |
| annotation-history       | 累計耗時同一次開啟取最大                     | `test_history_activity.py` `test_the_total_counts_one_opening_once`、`test_history_activity.py` `test_one_opening_counts_its_longest_time_and_the_others_add_up`                                                                               | 通過           |
| annotation-history       | 同一個人用兩個角色時仍算同一人               | `test_history_activity.py` `test_one_account_in_two_roles_is_one_person`、`test_history_activity.py` `test_the_same_account_in_two_roles_is_one_person`                                                                                        | 通過           |
| annotation-history       | 有一筆未知時整個是未知                       | `test_history_activity.py` `test_one_unknown_time_makes_the_total_unknown`                                                                                                                                                                     | 通過           |
| annotation-history       | 其他人的結果沒有累計                         | `test_history_activity.py` `test_nobody_else_gets_a_total`                                                                                                                                                                                     | 通過           |
| annotation-history       | 四種組合讀成三種狀態                         | `test_history_reader_output.py` `test_the_four_combinations_of_times_read_as_three_states`、`test_history_activity.py` `test_the_four_combinations_read_as_three_states`                                                                       | 通過           |
| annotation-history       | 登入來源清掉後耗時不變                       | `test_account_retention_references.py` `test_the_time_worked_is_the_same_without_the_source_of_the_session`                                                                                                                                    | 通過           |
| annotation-history       | 清單一頁的最後動作用固定次數的查詢           | `test_history_activity_volume.py` `test_a_page_costs_the_same_whatever_its_size`                                                                                                                                                               | 通過           |
| annotation-history       | 超過一百個時拒絕                             | `test_history_activity.py` `test_more_than_a_page_is_refused_and_an_empty_page_asks_nothing`                                                                                                                                                   | 通過           |
| annotation-history       | 繞過出口的程式被擋下                         | `test_history_access.py` `test_a_violation_names_the_file_the_line_and_the_rule`                                                                                                                                                               | 通過           |
| annotation-history       | 現有的程式全部通過                           | `test_history_access.py` `test_the_application_goes_through_the_entrances`                                                                                                                                                                     | 通過           |
| annotation-history       | 匯出的契約沒有差異                           | CI `api-contract`                                                                                                                                                                                                                              | 通過           |
| annotation-answer-format | 五種形狀的正確作答通過檢查                   | `test_answer_values.py` `test_every_answer_of_the_shared_list`、`test_history_writer.py` `test_every_output_type_keeps_its_answer_as_it_was_written`                                                                                           | 通過           |
| annotation-answer-format | 名稱剛好像受保護的欄位                       | `test_answer_values.py` `test_every_answer_of_the_shared_list`、`test_history_write_checks.py` `test_the_same_words_as_values_are_an_answer`                                                                                                   | 通過           |
| annotation-answer-format | 多一個鍵或少一個鍵                           | `test_answer_values.py` `test_every_answer_of_the_shared_list`                                                                                                                                                                                 | 通過           |
| annotation-answer-format | 表情符號後面的位置                           | `test_answer_values.py` `test_positions_count_code_points`                                                                                                                                                                                     | 通過           |
| annotation-answer-format | 位置不成對或前後顛倒                         | `test_answer_values.py` `test_every_answer_of_the_shared_list`                                                                                                                                                                                 | 通過           |
| annotation-answer-format | 同樣文字在兩個地方                           | `test_answer_values.py` `test_which_two_entries_are_the_same_one`                                                                                                                                                                              | 通過           |
| annotation-answer-format | 還沒作答完                                   | `test_answer_values.py` `test_every_answer_of_the_shared_list`                                                                                                                                                                                 | 通過           |
| annotation-answer-format | 多出設定沒有的維度                           | `test_answer_values.py` `test_every_answer_of_the_shared_list`                                                                                                                                                                                 | 通過           |
| annotation-answer-format | 單一爭議項的定案值                           | `test_answer_values.py` `test_every_answer_of_the_shared_list`、`test_history_writer.py` `test_a_snapshot_has_exactly_the_dimensions_frozen_with_its_run`                                                                                      | 通過           |
| annotation-answer-format | 少一種、多一種或順序不同                     | `test_answer_values.py` `test_every_answer_of_the_shared_list`                                                                                                                                                                                 | 通過           |
| annotation-answer-format | 無法判定而沒有理由                           | `test_answer_values.py` `test_every_answer_of_the_shared_list`                                                                                                                                                                                 | 通過           |
| annotation-answer-format | 逐項採用後清單是空的                         | `test_answer_values.py` `test_every_answer_of_the_shared_list`                                                                                                                                                                                 | 通過           |
| annotation-answer-format | 好幾處錯誤一次列出                           | `test_answer_values.py` `test_every_answer_of_the_shared_list`                                                                                                                                                                                 | 通過           |
| annotation-answer-format | 錯誤不帶使用者的文字                         | `test_answer_values.py` `test_a_problem_holds_nothing_a_person_wrote`                                                                                                                                                                          | 通過           |
| annotation-answer-format | 漏登錄時服務起不來                           | `test_answer_formats.py` `test_a_wrong_registration_stops_the_start_up_and_names_the_output_type`、`test_answer_formats.py` `test_an_output_type_that_does_not_register_its_answer_stops_the_start_up`                                         | 通過           |
| annotation-answer-format | 規則指到不存在的設定欄位時服務起不來         | `test_output_settings_answer_rules.py` `test_any_other_field_stops_the_start_up_and_is_named`                                                                                                                                                  | 通過           |
| annotation-answer-format | 平台沒有的輸出類型照登錄檢查                 | `test_answer_values.py` `test_an_output_type_nobody_ships_is_checked_by_its_registration`                                                                                                                                                      | 通過           |
| account-retention        | 沒有登記引用來源時什麼都不刪                 | `test_account_retention_references.py` `test_without_every_registered_source_nothing_is_purged`                                                                                                                                                | 通過           |
| account-retention        | 查詢引用失敗時那一批什麼都不動               | `test_account_retention_references.py` `test_a_source_that_cannot_answer_stops_the_whole_batch`                                                                                                                                                | 通過           |
| account-retention        | 實際執行的每日工作有登記標記歷程             | `test_worker_assembly.py` `test_the_worker_registers_the_annotation_history_as_a_source_of_references`                                                                                                                                         | 通過           |
| account-retention        | 滿 13 個月但被引用只清個資                   | `test_account_retention_references.py` `test_the_real_worker_keeps_what_the_history_refers_to`                                                                                                                                                 | 通過           |
| account-retention        | 清掉個資後耗時照樣算得出來                   | `test_account_retention.py` `test_a_scrubbed_session_keeps_the_times_its_duration_needs`；畫面上的顯示由 #1351 驗                                                                                                                              | 資料那一半通過 |
| account-retention        | 每日清除對被引用與沒被引用的登入紀錄各走各的 | `test_account_retention_references.py` `test_a_session_the_history_refers_to_stays_and_another_goes`                                                                                                                                           | 通過           |
| account-retention        | 任何一個來源引用就保留                       | `test_account_retention_references.py` `test_one_source_that_refers_to_a_session_is_enough`                                                                                                                                                    | 通過           |
| database-migration       | 有事件時升版只改這三件事                     | `test_annotation_history_migration.py` `test_upgrading_with_events_changes_only_three_things`                                                                                                                                                  | 通過           |
| database-migration       | 起算時間與耗時的四種組合都存得下             | `test_annotation_history_migration.py` `test_the_four_combinations_of_start_and_lead_time_are_stored`                                                                                                                                          | 通過           |
| database-migration       | 成對的事件可以降版再升版                     | `test_annotation_history_migration.py` `test_paired_events_step_down_and_up_again`                                                                                                                                                             | 通過           |
| database-migration       | 有未知耗時的事件時降版被拒絕                 | `test_annotation_history_migration.py` `test_an_unpaired_event_refuses_the_step_down`                                                                                                                                                          | 通過           |
| database-migration       | 升版中斷後重跑                               | `test_annotation_history_migration_resume.py` `test_an_interrupted_upgrade_can_be_run_again`                                                                                                                                                   | 通過           |
| database-migration       | 降版中斷後重跑                               | `test_annotation_history_migration_resume.py` `test_an_interrupted_downgrade_can_be_run_again`                                                                                                                                                 | 通過           |
| database-migration       | 升到最新後有九張標記作業表且沒有資料         | `test_annotation_work_schema.py` `test_head_has_the_nine_empty_tables_and_leaves_the_others_unchanged`                                                                                                                                         | 通過           |
| database-migration       | 九張表的約束名稱在兩種資料庫相同             | `test_annotation_work_schema.py` `test_the_nine_tables_carry_the_same_constraint_names_on_both_tiers`                                                                                                                                          | 通過           |
| database-migration       | 九張表在兩種資料庫都能升級也能還原           | `test_annotation_work_migration.py` `test_stepping_down_with_rows_drops_only_the_nine_tables_and_up_restores_them`                                                                                                                             | 通過           |
| database-migration       | 一個指派名額至多一份沒有作廢的標記紀錄       | `test_annotation_work_schema.py` `test_a_slot_holds_at_most_one_record_that_is_not_abandoned`                                                                                                                                                  | 通過           |
| database-migration       | 一個任務至多一個未關閉的發布週期             | `test_annotation_work_schema.py` `test_a_task_has_at_most_one_open_cycle`                                                                                                                                                                      | 通過           |
| database-migration       | 九張表擋下不合法的值                         | `test_annotation_work_checks.py` `test_the_nine_tables_reject_invalid_values`                                                                                                                                                                  | 通過           |

### 規格頁驗收標準覆蓋

不適用。本單是共用基礎建設，不擁有任何規格頁的驗收標準列，沒有移出，也沒有從別張單接手。

- **`scenario-ledger.json`**：不用改。`01-05-S42` 本來就是 `partial`、指向 #1351；本單多證明了「清掉登入來源後，讀得到的耗時不變」，畫面上的顯示仍由 #1351 驗
- **各模組索引的「實作進度」**：不用改

### Decision Table

「操作紀錄」與「清單」是兩種用途。每一格都由 `test_history_visibility.py`、對應的 `test_history_reader_*.py` 與自寫的腳本驗過，兩種資料庫都一樣。

| 作用角色   | 和單位的關係或狀態                                   | 自己的事件     | 別的標記員                             | 審核、仲裁、負責人的事件               | 已存草稿   | 清單                 |
| :--------- | :--------------------------------------------------- | :------------- | :------------------------------------- | :------------------------------------- | :--------- | :------------------- |
| 標記員     | 指派給他，試標還沒揭露，或看不出是哪一回合           | 內容，沒有耗時 | 不在                                   | 不在                                   | 只有自己的 | 只算自己的           |
| 標記員     | 指派給他，已揭露或正式標記                           | 內容，沒有耗時 | 不在                                   | 只有事件列                             | 只有自己的 | 只算自己的           |
| 標記員     | 沒有指派給他，或已經改派                             | 不在           | 不在                                   | 不在                                   | 不在       | 沒有這個單位         |
| 審核員     | 單位還沒送出                                         | —              | 不在                                   | 不在                                   | 不在       | 沒有這個單位         |
| 審核員     | 單位自己的審核員，或審過它                           | 內容加耗時     | 內容加耗時                             | 內容加耗時                             | 看得到     | 動作、時間、累計耗時 |
| 審核員     | 沒有關係                                             | 只有事件列     | 只有事件列                             | 只有事件列                             | 不在       | 動作與時間           |
| 審核員     | 爭議中有仲裁資格                                     | 內容加耗時     | 同一筆全部標記員：內容加耗時           | 這個單位：內容加耗時；其他單位：事件列 | 不在       | 動作與時間           |
| 審核員     | 仲裁過而且已定稿                                     | 內容加耗時     | 這個單位：內容加耗時；其他單位：事件列 | 同左                                   | 不在       | 動作與時間           |
| 審核員     | 以上任何一種，但自己還沒送出同一筆的標記             | 不在           | 不在                                   | 不在                                   | 不在       | 動作與時間，沒有累計 |
| 專案負責人 | 那一筆正等他處置或裁定                               | 內容，沒有耗時 | 內容，沒有耗時                         | 內容，沒有耗時                         | 不在       | 動作與時間           |
| 專案負責人 | 其他時候，或自己還沒送出同一筆的標記                 | 不在           | 不在                                   | 不在                                   | 不在       | 沒有這個單位         |
| 任何角色   | 沒有角色、停用、移除、只有系統管理員身分、任務已封存 | 不是檢視者     | —                                      | —                                      | —          | —                    |

寫入那一側：

| 輸入                                                                                                 | 結果                                                   | 證據                                       |
| :--------------------------------------------------------------------------------------------------- | :----------------------------------------------------- | :----------------------------------------- |
| 八種動作乘三種角色；已退場的 `skipped`                                                               | 只有九種組合收                                         | `test_history_write_checks.py`             |
| 成員身分是別的角色、別的任務                                                                         | 拒絕，`actor_role`                                     | `test_history_writer.py`                   |
| 別的任務的單位、不存在的單位                                                                         | 整次拒絕，`unknown_unit`                               | `test_history_writer.py`                   |
| 耗時 0、2147483647／-1、2147483648；沒有起算時間                                                     | 前兩個收，其他拒絕                                     | `test_history_write_checks.py`             |
| 快照少或多一種輸出、少或多一個維度、順序不同、多一個鍵                                               | 拒絕，不留事件                                         | `test_history_writer.py`                   |
| 受保護的鍵名（三種寫法、三種深度）；`gold-answer`、全形的 `ＧＯＬＤ`、題目文字當鍵名                 | 拒絕                                                   | `test_history_write_checks.py`；後三種實測 |
| 理由有表情符號、引號、5000 字、只有空白                                                              | 收，兩種資料庫讀回都相同                               | 實測                                       |
| NUL 字元                                                                                             | 兩種資料庫都拒絕                                       | `test_history_write_checks.py`；實測       |
| 不成對的代理字元：前一半、後一半、前後顛倒，放在理由、自由文字、標籤、無法判定的理由、三個位置的鍵名 | 兩種資料庫都以 `nul_text` 拒絕，不留事件               | `test_history_write_checks.py`；實測 28 種 |
| 成對的表情符號（JSON 寫成 `"\ud83d\ude00"`）                                                         | 當文字時收，讀回相同也送得出來；當鍵名時照多一個鍵拒絕 | 實測                                       |

### 實測

**誰看得到什麼**（`scene.py`）。一個任務裡有十五個帳號：單一角色的人，標記員兼審核員、標記員兼負責人、三種角色都有的人，後來被停用、移除、換角色、刪除帳號的人，沒有角色的人，只有系統管理員身分的人。四次執行：第一輪兩個試標回合，退回草稿並換掉輸出類型，第二輪一個試標回合與正式標記。單位有草稿、改派、送出兩次、審核、仲裁、例外收尾、送出後排除。

| 項目                                                                                  | 結果                                               |
| :------------------------------------------------------------------------------------ | :------------------------------------------------- |
| 每一組 131 到 183 筆事件，每個人以三種角色讀每一個單位（520 到 676 次）與清單         | 看得到的事件、深淺、順序、內容、累計都和對照表相同 |
| 在輸出裡找題目文字、標準答案、受保護欄位的名稱與值、Email、帳號與成員識別碼、起算時間 | 沒有                                               |
| 在輸出裡找看不到的事件：識別碼、理由、作答、來源、耗時                                | 沒有                                               |
| 直接讀整張歷程表，找題目文字、標準答案、姓名與 Email                                  | 沒有                                               |
| 只差在哪幾筆是測試集的兩個任務，再加一個完全沒有受保護欄位的任務                      | 每一份輸出都相同，含順序與號碼                     |

**改不動也刪不掉**（`attack.py`）。每次嘗試之後整張表逐欄比對，172 筆都不變：

| 做法                                                                                            | SQLite   | PostgreSQL       |
| :---------------------------------------------------------------------------------------------- | :------- | :--------------- |
| `UPDATE`、`DELETE`，含改成同一個值、經 `WITH`                                                   | 拒絕     | 拒絕             |
| 取代式的新增與修改（`OR REPLACE`、`OR IGNORE`、`OR FAIL`、`OR ROLLBACK`、沿用 `rowid`）         | 拒絕     | 不適用           |
| `ON CONFLICT DO UPDATE`，以識別碼與以單位加順序                                                 | 拒絕     | 拒絕             |
| `MERGE`、`UPDATE … FROM`、`DELETE … USING`、`TRUNCATE`                                          | 不適用   | 拒絕             |
| 刪除或清空名額、執行、成員身分、任務、帳號、登入紀錄，想連帶刪掉事件（含 `TRUNCATE … CASCADE`） | 拒絕     | 拒絕             |
| 改掉名額或成員身分的識別碼                                                                      | 拒絕     | 拒絕             |
| 程式的資料模型：改、刪、合併、整批改                                                            | 拒絕     | 拒絕             |
| 關掉外鍵檢查之後全部再試一次                                                                    | 事件不變 | 不適用           |
| 資料庫的擁有者先停用觸發器                                                                      | —        | 改得動，見觀察 5 |

**登入紀錄的清除**，用 `app.worker` 真正登記的來源，每批 2 筆：

| 登入紀錄                       | 結果                                     |
| :----------------------------- | :--------------------------------------- |
| 滿 14 個月，被事件引用（三筆） | 留著，只清掉登入來源；開始與登出時間不變 |
| 滿 14 個月，沒被引用（兩筆）   | 連延續憑證一起刪掉                       |
| 滿 12 個月，不論有沒有被引用   | 不動                                     |
| 多一個查詢會失敗的來源         | 失敗，全部不動                           |
| 再跑一次                       | 刪 0 筆、清 0 筆                         |

兩種資料庫都一樣，事件都沒有變。

**故意改壞**。SQLite 56 種、PostgreSQL 3 種。保護別人的規則都有測試變紅：

| 改壞哪一條                                                                   | 變紅的測試                                                                             |
| :--------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| 標記員看得到別的標記員的事件                                                 | `test_history_visibility.py`、`test_history_reader_annotator.py`                       |
| 還沒揭露就給標記員看；揭露後連內容也給                                       | 同上                                                                                   |
| 自己還沒送出就看得到：審核員、負責人、只存草稿的人、用成員身分而不是帳號判斷 | `test_history_reader_own_work.py`                                                      |
| 還沒送出的單位給審核員看；草稿給仲裁者或負責人看                             | `test_history_reader_reviewer.py`、`_arbiter.py`、`_leader.py`                         |
| 仲裁者看得到其他單位的審核內容；沒有關係的審核員看得到內容                   | `test_history_reader_arbiter.py`、`_reviewer.py`                                       |
| 負責人沒有要處置的事也看得到                                                 | `test_history_reader_leader.py`                                                        |
| 停用或移除的成員照樣讀得到；讀得到別的任務                                   | `test_history_reader_access.py`                                                        |
| 只有事件列的事件，內容也從資料庫讀出來                                       | `test_history_reader_output.py`                                                        |
| 同一筆資料在別的回合的事件也讀得到；別的回合欠的標記也算                     | `test_history_reader_access.py`、`test_history_reader_own_work.py`（`ed6485cfc` 之後） |
| 不成對的代理字元放行：形狀檢查、寫入、只有理由、只有鍵名                     | `test_answer_values.py`、`test_history_write_checks.py`                                |
| 存進題目文字；受保護的鍵名放行；形狀、維度、輸出類型不查；錯誤帶出鍵名       | `test_history_writer.py`、`test_history_write_checks.py`                               |
| 寫入時不鎖單位                                                               | `test_history_writer_race.py`（PostgreSQL）                                            |
| 觸發器少擋一種：修改、刪除、清空、沿用單位與順序、沿用 `rowid`               | `test_history_append_only.py`                                                          |
| 清除時不問歷程、只問第一個來源、把查詢失敗當成沒有、沒有登記也照做           | `test_account_retention_references.py`、`test_worker_assembly.py`                      |
| 在 `app/` 放一個繞過出口的檔案                                               | `tests/lint/test_history_access.py`                                                    |

### 畫面對照

本次無 UI 變更。

### 待維護者確認

無。

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                 | 結果 |
| :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 平台沒有的 `probe_output` 依序登錄成五種形狀都檢查得出對錯，不改程式；漏登錄時服務起不來。實測的兩輪用不同的輸出類型組合，走同一條路徑                                                                                   | 通過 |
| 6 測試集答案不外露 | 本單沒有端點。經 `HistoryReader` 以標記員與其他每一種人讀過每一個單位，找不到標準答案、切分、受保護欄位與題目文字；只差在測試集的任務輸出完全相同；讀取的 SQL 不讀作答的內容與受保護的資料。端點的那一半由接上的單各自驗 | 通過 |

### issue 的驗收條件

| 條件                                 | 證據                                                                                                                                                | 可以勾了嗎 |
| :----------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| 事件只能追加，不含標準答案與原文     | 上面「改不動也刪不掉」；鍵名與形狀的檢查。寫入函式看不出「值」是不是整段原文，對照原文由 #1317 做（`design.md` §Risks 已寫明）                      | 可以       |
| 分層遮蔽與盲審隔離都有負向測試       | 每一格都有，改壞會變紅                                                                                                                              | 可以       |
| 每日清理登入紀錄接上真正的引用檢查   | `test_account_retention_references.py`（含真正的 `app.worker`）與上面的實測                                                                         | 可以       |
| CI 全綠，獨立審查無 blocking finding | `31ebd03fc` 的 CI 全綠，Codex 第二次審查「No blocking findings」（主 session 告知）；`5acd19753` 的 CI，以及之後的修正有沒有審過，由主 session 確認 | 確認之後   |

### DoD

| 項目                           | 結果 | 證據                                                                                                    |
| :----------------------------- | :--- | :------------------------------------------------------------------------------------------------------ |
| Scenario、Decision Table       | 通過 | 見上                                                                                                    |
| 後端整套，SQLite               | 通過 | `31ebd03fc` 的 CI `backend-sqlite` 四段，8778 通過、49 略過                                             |
| 後端整套，PostgreSQL           | 通過 | `31ebd03fc` 的 CI `backend-postgres` 四段，8799 通過、0 略過                                            |
| 本單的測試，本機               | 通過 | `5acd19753`，見「併入之後的最後核對」                                                                   |
| migration 升、降、再升         | 通過 | 兩種資料庫都由 `test_annotation_history_migration.py` 驗；SQLite 中斷後重跑六種；不成對的耗時會擋下降版 |
| 契約零差異                     | 通過 | 和 #1159 的分支沒有差異，重新產生也沒有差異                                                             |
| 前端、E2E、建置、compose       | 通過 | 同一次 CI；本單沒有前端的程式                                                                           |
| 型別、lint、規格、文件站、格式 | 通過 | 同一次 CI；本機 `pnpm check:specs`、`pnpm check:er`、`openspec validate --strict` 通過                  |
| 字典的作答形狀（tasks 2.1）    | 通過 | 和 `a220b2549` 的同一節比對，76 行只差「只有空白也算沒填」那一格                                        |
| 覆蓋率                         | 通過 | 歷程的四個檔分支 107／108；整項由 CI 的 `coverage` 證明                                                 |
| 群組 7                         | 通過 | 7.3 的整套等 CI                                                                                         |

`tasks.md` 還沒勾的 1.4、2.4、3.4、4.2、5.4、6.4、7.3：剩下的都是整套檢查，等 `5acd19753` 的 CI 全綠後由主 session 勾。

### 交給後面的單

2026-12-24 查過，下面的單都還開著：

| 單           | 用什麼                                             | 要記得                                                                                                                                                                                                                                 |
| :----------- | :------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1317        | `record_history`、`check_answer_payload`           | 第一個真的寫入的功能。先擋 NUL、不成對的代理字元與超出範圍的耗時；同內容的重送不寫                                                                                                                                                     |
| #778         | 作答的形狀與案例檔的 UTF-16 換算                   | 前端用同一份 `answer_value_cases.json`                                                                                                                                                                                                 |
| #1338、#776  | `HistoryReader.activity`                           | 照自己那一頁的順序取值，不要照回傳的 mapping 的順序（觀察 4）                                                                                                                                                                          |
| #1228、#1229 | 換掉 `REVIEW_STANDINGS`；#1229 也寫入              | 以真的審核資料重跑整組「誰看得到什麼」；審核草稿不寫事件，那時才驗得到「看不出還沒送出的判斷」                                                                                                                                         |
| #1319        | 不直接用；擋住審核開始後的再次送出                 | 擋下的動作不寫事件                                                                                                                                                                                                                     |
| #1350        | `record_history`；`REVIEW_STANDINGS` 的仲裁與例外  | 同上                                                                                                                                                                                                                                   |
| #1351        | `HistoryReader.timeline`                           | `source_id`、`actor_no` 不得出現在回應；呼叫 `HistoryReader.timeline()` 的程式會被掃描指名；把歷程再交給別人的 service 要登記進 `backend/tests/lint/test_answer_isolation_paths.py` 的 `DOORS`（驗收後已補）；`01-05-S42` 的畫面那一半 |
| #1259        | 「標記結果」這個新用途；負責人裁定                 | 重跑整組級別測試，原本兩種用途不變                                                                                                                                                                                                     |
| #771         | `SESSION_REFERENCE_SOURCES` 加一個來源             | 沒登記時刪除會被外鍵擋下，那天的清除就失敗                                                                                                                                                                                             |
| #782         | 沒有直接的使用；之後若要統計耗時，只能經同一個出口 | —                                                                                                                                                                                                                                      |

#781 已因拆單關閉，由 #1350 與 #1351 接手。

### 人工驗收步驟（留作紀錄）

本單沒有畫面也沒有端點，用指令看。

1. **啟動**：在 `backend/` 執行 `uv sync`。PostgreSQL 用 `docker run --rm -d --name pg774 -p 127.0.0.1:55484:5432 -e POSTGRES_PASSWORD=test postgres:16`，沒有要開的網址
2. **用什麼身分登入**：不用登入；測試自己建立每一種角色的人
3. **誰看得到什麼**：`uv run pytest tests/integration/task -k history` → 全部通過，只有標 PostgreSQL 的兩則略過
4. **換成 PostgreSQL**：前面加 `TEST_DATABASE_URL=postgresql+asyncpg://postgres:test@127.0.0.1:55484/postgres` 再跑一次 → 全部通過，沒有略過
5. **刻意要試的失敗路徑**：
   - 把 `backend/app/modules/task/history_visibility.py` 裡 `return HistoryLevel.CONTENT if own else HistoryLevel.HIDDEN` 的 `HIDDEN` 改成 `ROW` 再跑步驟 3 → `test_whoever_takes_over_starts_with_his_own_event` 失敗。改回來
   - 在 `backend/` 用一個自己的檔案 `SQLITE_PATH=/tmp/history.db uv run alembic upgrade head`，再執行 `sqlite3 /tmp/history.db "SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='annotation_history_event'"` → 三個名字：`…_reject_replace`、`…_reject_update`、`…_reject_delete`
6. **收尾**：`docker stop pg774`，刪掉 `/tmp/history.db`

### 缺陷

1. **[High] 「別的回合看不到」的測試抓不到錯**：已修（`ed6485cfc`）
   - 對應 Scenario：「別的回合完全不在輸出裡」「別的回合還沒送出不影響這一回合」
   - 原本：第二個回合拿到的是另一筆資料，讀取時不比對是哪一次執行，測試照樣通過。程式本身是對的
   - 負責角色：`backend-developer`
   - 重驗：`add_two_rounds` 退回草稿後用同一筆資料，並斷言 `dataset_item_id` 相同、執行不同。查詢不比對執行時第一則失敗；判斷時也不分執行，兩則都失敗；改回來都通過
2. **[Medium][Non-blocking] 不成對的代理字元在兩種資料庫不一樣**：已修（`74094c287`）
   - 對應：`design.md` 的目標「兩種資料庫的行為相同」；修正時補了情境「兩種資料庫都拒絕不成對的代理字元」
   - 原本：SQLite 存得進快照，之後回應送不出來；PostgreSQL 丟資料庫錯誤
   - 負責角色：`backend-developer`
   - 重驗：28 種寫法在兩種資料庫都以同一個原因拒絕，事件數不變；成對的表情符號照常收。拿掉四處檢查裡的任何一處都有測試變紅
3. **[Low][Non-blocking] 規格還指向已關閉的 #781**：已在歸檔時改：讀歷程的指向 #1351；寫入與仲裁的約定留著 #781，由 #1350 接手

### 觀察

1. `HistoryReader._units` 拿掉「標記員只拿自己單位」那一行，沒有測試變紅。`level_for` 還有同一道檢查，結果不變；兩道都在是多一層保險
2. 「看不出審核員有還沒送出的判斷」的測試不可能失敗：審核的資料表還沒有，現在沒有東西可以洩漏。真的驗要等 #1228
3. 兩個小地方測試只驗了一半，實測補過，兩種資料庫都對：沒有理由的「審核修正」讀回空字串；改派之後，前任的清單沒有那個單位
4. `activity` 回傳的 mapping 沒有固定順序：PostgreSQL 上完全相同的資料跑兩次也會不同，和測試集無關。內容相同，使用的人照自己的順序取就好
5. PostgreSQL 的資料表擁有者停用觸發器之後改得動事件，這是資料庫本來就給擁有者的權力。照預設的部署，應用程式的帳號就是擁有者，所以保護擋的是程式的錯，不是拿到資料庫密碼的人
6. 專案目前沒有「只差在測試集的兩個任務，歷程相同」的自動測試，靠的是讀取不碰資料集的掃描；實測驗過

### 沒有檢查的

- `5acd19753` 的 CI 結果
- 端點與畫面：本單沒有
- 審核、仲裁與例外的真實資料：由測試給的事實代替

### 待處理

無。
