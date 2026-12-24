# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），介面看 [api-contract.md](./api-contract.md)（下稱 ac），裁定看 [clarification.md](./clarification.md)（Qn、Pn）。沒有新端點，沒有畫面。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`。Python 用 `uv`，JavaScript 用 `pnpm`；不新增套件
- **先紅後綠**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作；同一個 task 交付測試與實作。**弄壞的既有測試在同一個 task 裡改**，每次提交之後分支上沒有紅的測試
- **編號**：`[04-02-S<n>]`、`[03-03-S<n>]` 只標在下方對照表那一則主責測試；其他只寫 Scenario 名稱。以準備好的審核紀錄驗的一律不標
- **兩輪**：`cd backend && uv run pytest <檔案>`，與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://… uv run pytest <檔案>`（`docker run postgres:16`），PostgreSQL 那一輪 0 skipped。「兩條真的連線」只在 PostgreSQL 跑，SQLite 那一輪以同一組情境依序跑；只在 SQLite 有意義的自己開 `tmp_path` 的檔案，兩輪都執行
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **契約零差異**：`pnpm api:sync` 之後，`git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出
- 假資料的記號用 `CANARY-` 開頭。本機只跑 task 列出的檔案：pytest 加 `-n 2`（lint 與 race 照各自的寫法），E2E 一次一個檔案、用自己的 port、`--trace=off`；全部的測試由 CI 證明
- 群組依序做。只有 3.1、3.2、3.3 沒有共用檔案（3.4 等它們），可以同時寫；其他都碰同一批檔案

## 1. 認領時核對

- [x] 1.1 確認 #1317 與 #1312 已合併，併入 `origin/main`（#774、#778、#773、#1310、#1340 已在）。2026-12-24 已照程式對過（D11、P6），這裡只看之後的變動，把「相同／不同」寫進 issue #1327：`TK/service/annotation_writes.py` 的 `_write` 仍是 `_remember` 之後就 `commit`、找下一筆在 commit 之後；`TK/repository/memberships.py` 的 `other_roles` 與 `TK/repository/member_writes.py` 的 `lock_member` 仍用 `key_share=True`；接受邀請在 `TK/service/invitation_acceptance.py` 的 `_join`。六個 MODIFIED 的條文和 `openspec/specs/` 比，除了本單改的字之外逐字相同；#1312 改過「接受邀請」那一條，以它的為底重寫。程式的位置不同就停下回報，不自己轉接。驗證：`cd backend && uv run alembic heads` 恰好一行，2.1 的 `down_revision` 就接它；`pnpm exec openspec validate annotation-review-assignment --strict` 沒有「Archive would refuse」（D10、D11；P4、P6） [@backend-developer]

## 2. 資料表與準備資料

- [x] 2.1 三個 model（`TK/models/review_units.py`、`review_drafts.py`、`review_revisions.py`）與一個 revision 的結構部分：表、CHECK、索引、部分唯一；草稿的 `assignment_id` 外鍵指向 `annotation_review_unit`，不指向名額（R1）；修訂的觸發器寫法同 #774，SQLite 的新增條件含 `rowid = NEW.rowid`。先寫失敗的 `BT/integration/test_review_unit_migration.py`：「升到最新後有三張審核的表」；`IT/test_review_unit_schema.py`：「不合理的審核單位存不進去」（七次）；`IT/test_review_revision_append_only.py`：「兩種資料庫都拒絕改動審核內容」，SQLite 的取代式新增三種，先看它在少了 `rowid` 條件時換掉舊的。同一個 task 改指名 head 與列出表、約束名稱的既有測試，清資料的兩份名單（`BT/integration/conftest.py`、`annotation_work_rows.py`）加三張表、修訂用 `BT/support/protected_tables.py` 的 `triggers_lifted`。`down_revision` 接 1.1 印出的 head。驗證：兩輪；`uv run alembic heads` 只有一個（D1、D8；spec `database-migration`、`review-unit-state`） [@dba]
- [x] 2.2 同一個 revision 的資料部分：補排名冊、替每一份已送出的建單位、進行中的回合輪流分派、每批 500 列；降版先檢查有沒有送出過的審核。docstring 寫明 B5 要的列數量級、能不能重跑與怎麼回復。先寫失敗的測試，放同一個遷移測試檔：「之前送出的單位平均分好」「不能接工作的人補分時也不接」「後來加入的審核員補排進名冊」「較早的回合只建單位不分派」「有審核紀錄時降版被拒絕」；`BT/integration/test_review_unit_migration_resume.py`（自己的 SQLite 檔）：「升版中斷後重跑結果相同」（兩個中斷點）「降版中斷後重跑」。驗證：兩輪（D9；Q3、R3） [@dba]
- [x] 2.3 準備資料一起寫單位：`BT/support/annotation_work.py` 的 `add_record`（狀態是已送出時）、`BT/support/closing.py` 的 `submit`、`BT/support/lifecycle.py` 與 `e2e/shared/task_db.py` 的 `submit-work`；新增 `BT/support/review_units.py`，可以指定審核員、次數、定稿、修訂與決策草稿，標明是 #1229 之前的替身。以 `grep -rl "AnnotationRecord(" backend/tests` 找出其他直接寫已送出紀錄的地方，逐一改；至少有 `BT/support/history.py` 與 `IT/test_slot_states.py`。驗證：`IT/test_task_overview_progress.py`、`test_run_progress_reader.py`、`test_closing_actions_race.py`、`test_task_cycle_closure.py`、`test_annotator_work_release.py`、`test_annotation_current_record.py` 兩輪，斷言不改；`mypy --strict` 通過 [@backend-developer]
- [x] 2.4 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`：三張表標記已落地與 revision，張數與欄數同步。驗證：`pnpm check:er && pnpm check:specs`；「後端檢查」；契約零差異 [@dba]

## 3. 規則、讀取與數字（還沒有人寫入）

- [x] 3.1 `TK/review_distribution.py` 的 `distribute`：標記階段對到粒度只有一張表。先寫失敗的 `BT/unit/task/test_review_distribution.py`：最少、平手、試標同一筆的三個順序、同一筆兩個單位只算一筆、一次分很多、沒有人；另以固定種子的隨機案例，和「每分一個就重新找最小」的笨方法比。驗證：該檔（D2） [@backend-developer]
- [x] 3.2 `TK/service/ready_roster.py`，接上 `TK/service/publication_facts.py` 與 `TK/service/member_reads.py` 的 `reviewer_shortfall`；`TK/repository/rosters.py` 加 `append`。先寫失敗的 `IT/test_publication_reviewers.py`：「帳號停用的審核員不算人數」（三種，發布與概覽一致，兩處都沒有提到帳號）、「帳號停用的標記員照舊算人數」；同一條需求原有的四個 Scenario 仍由 `IT/test_task_publication_refused.py` 驗、不改；`IT/test_task_member_impact.py` 加「平台帳號停用的人不算能接手的人」「自己的帳號已停用又沒有別人時仍要警告」——`plain == [row.id]` 改成「扣掉他之後是空的」；改 `IT/test_publication_facts.py` 裡審核員帳號停用仍算的斷言，標記員那一半不改。驗證：以上與 `IT/test_task_publication_refused.py` 兩輪。發布那一半（兩個帳號的 Scenario 與 `test_publication_facts.py`）#1414 先做完了，在 `IT/test_task_publication_refused.py`，所以不另開 `IT/test_publication_reviewers.py`（D3；Q4、R4；spec `task-publication`、`task-members`） [@backend-developer]
- [x] 3.3 `TK/repository/review_units.py` 的 `unit_state`、`review_units`、合計與負荷，`TK/service/review_facts.py`。先寫失敗的 `IT/test_review_unit_state.py`：「每一種紀錄對到一種狀態」「逐一個數起來等於合計」「列舉照清單順序而且只有已送出的」「兩個是非之外什麼都沒有」「重新加入的人仍算審過」。`REVIEW_PROGRESS` 還不換：這時真的送出還不會成立單位。驗證：該檔兩輪；「後端檢查」；契約零差異（D5；spec `review-unit-state`） [@backend-developer]
- [x] 3.4 `TK/service/workload.py` 的待審、已完成、未指派換成真的，範圍是任務指著的那一輪。先寫失敗的 `IT/test_review_workload.py`：成員清單、審核指派與試算三處相同；以準備好的紀錄「審核負荷的已指派是推導值」（兩輪、兩個回合），範圍以準備好的關閉狀態驗：結案關閉的那一輪仍算、退回草稿之後歸零。改 `BT/unit/task/test_workload.py`、`IT/test_task_member_overview.py`、`test_task_member_impact.py` 的固定 0。驗證：以上兩輪（D7；Q5、R2；等 3.3） [@backend-developer]

## 4. 分派的每一個時機

- [x] 4.1 `TK/service/review_assignment.py` 的 `unit_submitted`，接進 `TK/service/annotation_writes.py` 的 `_write`：`_remember` 之後、`commit` 之前，只在第一次送出（D11）；那個檔案不超過 400 行。先寫失敗的測試，都走 #1317 的真端點：`IT/test_review_assignment_submit.py`：`[04-02-S355]`、`[04-02-S421]`（三種）、`[04-02-S422]`（未指派筆數讀 3.4 的真數字）、`[04-02-S423]`、「分派出錯時送出不成立」、「拒絕什麼都不留」多一處、「標記這一筆的人也可以審它」（兩種，走真端點）、「新增輸出類型不影響分派」；`IT/test_review_assignment_trial.py`：`[04-02-S424]`、「換過審核員的試標還是盡量交給同一位」。`IT/test_annotation_writes.py` 的 04-02-S396 (3)、(5) 各多斷言一次單位與審核員不變，標題不改。驗證：以上與 `IT/test_annotation_writes*.py` 兩輪（D1、D2、D11；P7；等 3.1 到 3.4） [@backend-developer]
- [x] 4.2 `hand_over` 與 `ReviewerWorkRelease`，登錄進 `MEMBERSHIP_LAPSE_HANDLERS`；`TK/repository/review_drafts.py` 的 `invalidate`。先寫失敗的 `IT/test_review_assignment_members.py`：「停用審核員時待審的交給別人」三種、「交接失敗時停用不生效」、「舊回合的單位不再換人」；以準備好的紀錄「送出過審核的單位不換人」與 03-03-S326 的兩種；`IT/test_review_draft_release.py`：換人之後草稿失效、沒有讀取的路。改 `BT/unit/task/test_member_lapse.py` 的登錄清單。驗證：以上與 `IT/test_task_member_lapse.py`、`test_annotator_work_release.py` 兩輪（等 4.1） [@backend-developer]
- [x] 4.3 `reviewer_available`，接進 `TK/service/members.py` 的加入與啟用、`TK/service/invitation_acceptance.py` 的接受邀請（`_join` 新增成員之後），都在同一個交易、commit 之前；`members.py` 要排在 `_row` 之前，回應的審核負荷才是真的，稽核事件仍恰好一筆。先寫失敗的測試：同檔 `[03-03-S420]`（五種，(1) 到 (3) 先確認加入之前未指派是 6）、「重新啟用時只拿沒有人接手的」三種、「草稿時加入審核員不排進名冊」、等待 IAA 確認時只排名冊；`IT/test_task_invitation_acceptance.py` 加「接手審核時回應仍然相同」；`IT/test_review_assignment_accounts.py`：`[04-02-S426]`（四種）、`[04-02-S427]`（兩種）。驗證：以上與 `IT/test_task_member_writes.py`、`test_task_member_audit.py`、`test_task_member_audit_rollback.py`、`test_task_invitation_acceptance_audit.py`、`test_task_invitation_acceptance_races.py` 兩輪（Q1、Q2；等 4.2） [@backend-developer]
- [x] 4.4 同時發生：`IT/test_review_assignment_race.py`。兩條真的連線、兩種先後，每一對一則：送出與停用、送出與移除、送出與加入、送出與重新啟用、兩位審核員同時被停用、停用與存決策草稿（以 `lock_unit` 加準備資料代替 #1228）、停用與送出審核、第一份草稿與送出審核（#1229 的替身依序鎖任務、自己的成員資格 `FOR NO KEY UPDATE`、名額 `FOR UPDATE`、單位）；「審核員自己也在送出時不會互相卡住」；「別的任務的送出不必等」；「兩個視窗同時動同一個單位」在兩種資料庫都以兩條真的連線（SQLite 用磁碟上的檔案），把 `lock_unit` 改成 `SELECT … FOR NO KEY UPDATE` 時 SQLite 要失敗；20 條連線的「很多人同時送出仍然平均」。SQLite 以同一組情境，另有真的多個執行緒同時送出 20 筆。驗證：兩輪連跑 10 次都過；把 `other_roles` 改回 `FOR UPDATE` 時「審核員自己也在送出」要死結而失敗，拿掉執行的鎖時「仍然平均」要失敗，草稿的外鍵改回名額時「第一份草稿和送出審核同時發生」要死結而失敗，四種都試過、記進 PR、不提交（D4；R1；等 4.3） [@backend-developer]
- [x] 4.5 `after_reviews_assigned` 與隔離：送出、成員異動與接受邀請都在 commit 之後呼叫，送出的在找下一筆之前（D11）。先寫失敗的測試：`IT/test_review_assignment_isolation.py`：「只差答案與切分的兩份資料分派相同」（監聽 SQL，沒有讀受保護的資料與作答內容）、「有沒有審核員時送出的回應相同」（同時是 `annotation-submission` 的「看不出有沒有審核員」）、紀錄檔只有筆數；`IT/test_review_assignment_notice.py`：「只在有人分到工作時交出去一次」。把審核單位加進 `BT/support/leak_scan.py` 掃描的內容。驗證：以上與 `IT/test_annotation_writes_isolation.py`、`test_task_members_isolation.py` 兩輪；「後端檢查」；契約零差異（`AGENTS.md` Hard Rule 5、6；等 4.4） [@backend-developer]

## 5. 換成真的來源

- [x] 5.1 `TK/service/review_progress.py` 的 `RecordedReviews` 成為 `REVIEW_PROGRESS`，Protocol 加 `unit_state`，刪掉 `SubmittedAwaitReview` 與它的測試。先寫失敗的測試，放 `IT/test_review_progress.py`（收尾動作要自己的 fixture，不和讀取的放一起）：「沒有人接手的單位擋住回合結束」「有送出卻沒有單位時不當成沒有」，跑 `assert_review_counts_hold` 與它的 `open_dispute`；`IT/test_review_workload.py` 加「任務完成後審核負荷仍在」，走真的標記完成與退回草稿。驗證：以上與 `IT/test_task_overview_progress.py`、`test_task_cycle_closure.py`、`test_closing_actions_race.py` 兩輪（D5、D6；Q7；等 4.3） [@backend-developer]
- [x] 5.2 `TK/service/history_reader.py` 的 `REVIEW_STANDINGS` 換成 `TK/service/review_facts.py` 裡的實作（查詢次數不隨名額增加），刪掉 `NoReviewStandings`；只接 `reviews`，仲裁、裁定與例外仍回否。先寫失敗的測試，放 #774 的 `IT/test_history_reader_reviewer.py`：「單位歸他之後審核員看得到內容」「審過的人重新加入後仍看得到」「還沒有審核資料時審核員與負責人得到最少」；重跑它整組可見範圍的測試（含「全部組合都不會因為少知道而看到更多」），斷言不改。驗證：`IT/test_history_reader_*.py`、`test_history_activity.py` 兩輪；`BT/lint/test_history_access.py` 不放寬就通過（spec `annotation-history`；等 5.1） [@backend-developer]
- [x] 5.3 草稿只有一個檔案能讀：`BT/support/review_draft_check.py`、`BT/lint/test_review_draft_access.py`，先寫會失敗的樣本（「別處直接讀草稿被擋下」）；`IT/test_review_assignment_isolation.py` 加「有沒有草稿時別人看到的完全相同」。`critical-coverage.json` 的 `answer-isolation` 加上 `TK/service/review_facts.py` 與 `TK/repository/review_drafts.py`。驗證：以上、`BT/lint/test_answer_isolation_paths.py` 與 `node --test scripts/tests/check-critical-coverage.test.mjs`（D8；等 5.2） [@backend-developer]
- [x] 5.4 依實作校正 `docs/diagrams/architecture/backend-modules.mdx`：§審核的指派與單位狀態 拿掉「規劃中」、§49 張表的歸屬、§已知限制 的鎖順序、成員管理與歷程兩節裡「審核的數字是 0」「接點回空」的句子。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；「後端檢查」；契約零差異（等 5.3） [@backend-developer]

## 6. 畫面上的真數字

- [x] 6.1 只改 E2E，不改 `frontend/src/`。`e2e/task-management/task-members.spec.ts`：以 #1317 的真送出（做法同 `e2e/annotation/annotation-submission.spec.ts`）做出單位，`[03-03-S184]`、`[03-03-S186]`（數字不是 0）、`[03-03-S344]`（警告、移出名冊、未指派多 2）、`[03-03-S345]`（三種）；確認視窗的「{n} 筆待審」那一句，中英文各一次。`e2e/task-management/task-settings-sections.spec.ts`：`[03-03-S187]`，草稿改名冊、發布、送出後負荷只在新勾選的人身上，再停用、加入（Q6）。拿掉這幾則標題裡「this change's half」的說明；03-03-S174、S326 的標題與說明不動。`e2e/task-management/trial-rounds-refused.spec.ts`：`[03-03-S423]`（三種）。`scenario-ledger.json` 結清這六條與 `04-02-S355`、`S421`～`S424`、`S426`、`S427`、`03-03-S420`；`04-02-S396` 仍留給 #1351，只在 note 補上單位那一半已由本單驗。驗證：三個 spec 通過；`pnpm check:scenarios --page 03-03,04-02` 沒有本單的項目 [@frontend-developer]

## 7. 量測、升版說明與最後的核對

- [x] 7.1 大量資料：`IT/test_review_assignment_volume.py`，20 萬個單位，斷言送出多出來的查詢次數固定、兩種資料庫的查詢計畫都沒有掃整張表。另在機器空閒時（先記下平均負載，高於核心數的一半就不量）以磁碟上的 SQLite 與 PostgreSQL 各量五次：一次送出多出來的時間、停用手上有 2 萬個待審的人、完成檢查，把中位數與最大值寫進 sd §花多少。送出多出來的超過 100 毫秒就停下回報，不自己加快取。驗證：該檔兩輪；數字寫進 PR [@backend-developer]
- [x] 7.2 升版說明：`docs/development/workflow/local-development.mdx` §備份與升級 加一段，先 `stop backend` 再升版，兩層的指令都寫，並說明不停會怎樣、降版什麼時候會拒絕；`CHANGELOG.md` 的 Unreleased 以英文加一條升版事項。照寫的指令在 Lite 層走一次：停、升版、啟動、送出一筆，成員管理看得到它。驗證：走過的輸出寫進 PR；`pnpm check:specs` 通過（Q8；sd §換版） [@technical-writer]
- [x] 7.3 併入最新的 `origin/main`：有新的 revision 就把 `down_revision` 改接當時唯一的 head（不寫 merge revision），重跑 `BT/integration/test_review_unit_migration.py` 與 `test_migrations.py` 兩輪；字典與 ER 的衝突兩邊的決策紀錄都保留。驗證：`uv run alembic heads` 只有一個；`pnpm check:er` [@dba]
- [x] 7.5 驗收的 High：PostgreSQL 還沒有統計過的回合，試標的分派與交接逐列比對。先寫失敗的 `IT/test_review_assignment_statistics.py`（較早的資料先統計、關掉自動統計、再建新的試標，逐句數走過的列），再把 `repository/review_units.py` 與 `review_hand_out.py` 的接表改成每個單位各自以完整的鍵去查；負荷與未指派先讀執行再數。正式程式不做 `ANALYZE`。另補「背景工作來晚了，那一回合已經結束」的測試，在 `IT/test_review_backlog_over.py`。以沒有統計過的狀態再量一次，寫進 sd §花多少（spec「送出只做固定的工作，積欠的另外分」） [@backend-developer]
- [ ] 7.4 最後核對：「沒有指定審核員的入口」「匯出的契約沒有差異」；四個 MODIFIED 的 capability 和主規格逐條比對，只差本單改的字；下方 14 條各有一則主責測試；契約只差 `reviewer_shortfall` 的說明文字，並以 `git diff origin/main -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 證明；`pnpm exec openspec validate annotation-review-assignment --strict`；CI 全綠（D10；spec「本能力不改任何對外的契約」） [@backend-developer] （主規格已在歸檔時逐條比對；留著，由主 session 在合併前以 PR 1463 的 CI 確認）

## 對照：每一條的主責測試

| 驗收標準                     | 主責                                                 | task |
| :--------------------------- | :--------------------------------------------------- | :--- |
| 04-02-S355、S421、S422、S423 | `IT/test_review_assignment_submit.py`                | 4.1  |
| 04-02-S424                   | `IT/test_review_assignment_trial.py`                 | 4.1  |
| 04-02-S426、S427             | `IT/test_review_assignment_accounts.py`              | 4.3  |
| 03-03-S420                   | `IT/test_review_assignment_members.py`               | 4.3  |
| 03-03-S184、S186、S344、S345 | `e2e/task-management/task-members.spec.ts`           | 6.1  |
| 03-03-S187                   | `e2e/task-management/task-settings-sections.spec.ts` | 6.1  |
| 03-03-S423                   | `e2e/task-management/trial-rounds-refused.spec.ts`   | 6.1  |

接一半：04-02-S396 的「審核單位與審核員不變」在 4.1，由 #1351 結清。

留給 #1229：03-03-S174、S326，04-02-S367、S425。本單在 3.4、4.1、4.2 以準備好的紀錄驗過動作，不標編號。

## 留給後面的單

照 `proposal.md` §後續 change 得到什麼 貼到各單。另外要說的：

- #1229：寫審核內容只能加在 `repository/review_units.py` 與修訂自己的檔案；把 `BT/support/review_units.py` 的替身換成真的送出，重跑本單不標編號的那幾則；重新加入的人不能改判（Q9）；自己的成員資格用 `FOR NO KEY UPDATE` 鎖
- #1228：答案的指紋與改過的修正內容記在 `decision_payload`，不加欄位（P5）；`lock_unit` 是存草稿那個交易的第一句
- #1350、#1259：最後一個爭議項解決時寫 `settled_at`，跑 `assert_review_counts_hold`；重新加入的人不能仲裁自己審過的單位；鎖住單位之後新增的票與收尾，要先鎖名額，或外鍵指向單位
