# Tasks

依據：行為看 `specs/`，選擇看 [design.md](./design.md)（下稱 D），做法看 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)（下稱 ac），畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)。

## 怎麼分工

| 線   | 群組   | 只改這些                                                                                                    | 什麼時候開始                                         |
| :--- | :----- | :---------------------------------------------------------------------------------------------------------- | :--------------------------------------------------- |
| 前置 | 1      | 六份常駐文件；契約；1.6 的 `style-map.json` 與 `ui-design.md`                                               | **維護者看過 L1 到 L10 之後**（#1517、#1532 已合併） |
| 後端 | 2 到 5 | `backend/`、`docs/diagrams/`（`frontend-routes.mdx` 除外）、`scripts/`、`critical-coverage.json` 的後端清單 | 群組 1 之後，依序                                    |
|      | 6      | 關卡，不改功能                                                                                              | 群組 5 之後                                          |
| 前端 | 7      | `frontend/src/`（`api/generated/` 除外）、`frontend-routes.mdx`、`critical-coverage.json` 的前端清單        | 關卡 6.1 通過之後，依序                              |
|      | 8      | 關卡，不改功能                                                                                              | 群組 7 之後                                          |
| 前端 | 9      | `e2e/`、本 change 的 `style-map.json` 與 `ui-design.md` 的例外                                              | 關卡 8.1 通過之後                                    |
|      | 10     | 不改功能，只檢查                                                                                            | 全部完成後                                           |

一個 worktree，一次一位。

## 共同規則

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`TD/` 是 `frontend/src/features/task-management/task-detail/`，`LR/` 是 `frontend/src/features/annotation/leader-rulings/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`，`RL/` 是 `frontend/src/components/ruling/`，`APP/` 是 `frontend/src/app/`，`PG/` 是 `frontend/src/pages/task-management-task-detail/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/`
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作；同一個 task 交付兩者。每次提交之後分支上沒有紅的測試
- **編號**：寫在測試標題的開頭（`[03-03-S<n>]`），一個編號只由一則測試主責；別的單標過、這次驗完剩下一半的，把標記移過來，原來的測試留著、只拿掉編號
- **兩輪**：`cd backend && uv run pytest -n 2 <檔案>`，再加 `TEST_DATABASE_URL=postgresql+asyncpg://...` 跑一次（本機 `docker run postgres:16`，用自己的埠），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build && node scripts/check-component-reuse.mjs`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run --maxWorkers=2 <檔案>`
- **契約零差異**：`pnpm api:sync` 之後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出
- **E2E 用自己的埠，一次一個檔案**：`E2E_BASE_URL=http://localhost:5360 E2E_API_URL=http://localhost:8360 pnpm --filter e2e exec playwright test --trace=off <檔案>`，先確認沒有人用
- **完整的測試與二十萬列的測試只在 CI 跑；時間只在 GitHub 的主機上量**
- **查詢**：數整次執行的用完整外部合併，不用 `NOT EXISTS`；四種時候看計畫（沒有統計、只有幾十列、別的任務有很多、留用的計畫），PostgreSQL 先清過索引裡刪掉的列
- **同時發生的測試**：兩條真的連線、兩種先後、有時限、不用睡
- **SQLite 也要數**：每一個新的計數或清單，寫好的那個 task 就在兩種資料庫看它走過幾列（`BT/support/query_plans.py` 的 `rows_visited`、`whole_tables`、`run_walked_per_row`、`scanned_per_row`，配 `counted_by_hand`），不等 5.3；不和子查詢的結果合併，SQLite 那邊沒有索引
- **#1517 前端審查學到的，每一個前端 task 自己驗**：(1) 回應到的時候送出的元件可能已經不在：狀態放在元件樹外，結果交給現在顯示這個頁籤的頁面，照 `AW/exception/use-exception-submit.ts` 的 `shown`；(2) 重讀之後清單變短：頁碼、打開的那一個與焦點都有去處；(3) 每一個讀取失敗都有「重試」，重試時與成功後畫面各是對的，失敗不讓別的東西按不動；(4) 做到一半的內容（只選了幾項、只寫了理由）在重讀、換頁、切走再回來之後都在
- **E2E**：先等到那一塊的內容真的出現才讀字；一顆按鈕按一次，等它的結果，不用重試去蓋過去；每一則自己建任務與人，跑完不留下別的測試會數到的東西；新檔的時間加進 `e2e/part-weights.json`
- **測試不留東西**：計時器、`msw` 的回應與元件樹外的狀態在每一則之後清掉（`prune…([])`）；後端用既有的 fixture，不寫進共用的表再不清
- 讀內容的檔案寫好的那個 task 就加進 `critical-coverage.json` 的 `answer-isolation`；記號用 `CANARY-` 開頭

## 1. 前置與契約

- [x] 1.1 併入最新的 `origin/main`，逐項確認；**不同就停下回報，不自己轉接**。2026-12-31 已對 `44491a3c1` 逐項核對過，只要看之後有沒有再變：(1) 嚴格驗證沒有任何提示；(2) 30 條與 6 條一半的編號、名稱和規格頁、`scenario-ledger.json` 相同；(3) `open_exceptions(run_id)`、`left_to_the_leader`、`ExceptionRepository.page`／`people`、`is_unresolved`、`resolved_votes`、`RulingCounts.open_exceptions(run_ids)`、`items_to_rule_on(run_ids)`、`ruled_state(choices)`、`ruling_of`、`RulingWriter.write(locked, unit, ruling, by)`、`RuledBy`、`RulingRepository.record`、`_Order`、`_prepared`、`ExceptionViewerReader.stage`、`ExceptionGrant`、`LeaderRolePath`、`ready_roster`、`RecordedStandings`；(4) 前端的 `exceptionHref`、`exceptionPoolHref`、`personName`、`RulingItem`、`RulingReason` 的 `label`、`RuledRows`、`LeavingRelations`、`ReasonAudienceNote`、`UnsavedDialog` 的 `words`、`useSettingsLeave`、`dropPreviousAccount`；(5) 端點 103 個、`alembic heads` 只有 `b7d2c9e4f135`（#1483 加的，之前是 `a3f6d08b27c1`）；(6) L1 到 L10 維護者看過。結果寫進 issue #1259 [@backend-developer]
- [x] 1.2 規劃資料表：`docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json` 的 `annotation_arbitration_vote` 加 `ruled_as`，標為規劃；`data-field-inventory.mdx` 的欄數一起對。驗證：`pnpm check:er`；`pnpm check:specs`（等 1.1） [@dba]
- [x] 1.3 規劃後端的三份：`docs/diagrams/architecture/backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`（sd、ac §常駐文件異動），標為規劃。驗證：`pnpm check:specs`（等 1.2） [@backend-developer]
- [x] 1.4 規劃 `docs/diagrams/architecture/frontend-routes.mdx`（ui §常駐文件異動），標為規劃。驗證：`pnpm check:specs`（等 1.3） [@frontend-developer]
- [x] 1.5 端點與欄位：`TK/schemas/leader_rulings.py`、`TK/router/leader_rulings.py`（沿用 `ExceptionGrant`、`LeaderRolePath`、`RunTypeQuery`、`read_json_body`）、`TK/errors.py` 的 `LEADER_RULING_NOT_OPEN` 與兩種語言的訊息；`TK/schemas/arbitration.py` 的 `SettledBy` 加兩種，`TK/schemas/review_workspace.py` 的四種依據、`ruledAs` 與步驟的 `isRuling`，`TK/schemas/exceptions.py` 的 `ExceptionRulerData`；service 先只丟 `NotFoundError`；`frontend/nginx.conf` 的 6m 路徑加 `leader-ruling`，`scripts/tests/nginx-task-limits.test.mjs` 跟著加。先寫失敗的 `BT/unit/task/test_leader_ruling_schemas.py`（欄位名單、四種依據、遮過的單位只剩輸出類型與項數）、`BT/unit/task/test_annotation_errors.py`、`IT/test_leader_ruling_access.py`（`401`、`403`、`404`、`413`、`422` 的形狀）；四個端點登記進 `BT/support/leak_calls.py`。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致，端點 107 個，四個 operationId 和 ac 相同；前端新的列舉值先接上既有的顯示，不出現空白。驗證：以上兩輪；契約零差異；「後端檢查」；「前端檢查」（ac；等 1.4） [@backend-developer]
- [x] 1.6 量原型：`node scripts/compare-prototype-impl.mjs <map> --prototype-only`，產出本 change 的 `style-map.json`（兩張卡、一個單位的各段、三個選項、例外池的表與空的），在 `ui-design.md` 補重現網址、固定屬性組與例外。沒有依據的差異停下回報。驗證：結束碼 0；`pnpm check:specs`（等 1.5；群組 7 開始之前完成） [@frontend-developer]

## 2. 遷移

- [x] 2.1 新增 Alembic revision，接在 `b7d2c9e4f135`（#1483）之後（那時的 head 不同就照實際的）：`annotation_arbitration_vote.ruled_as`，不可為空、預設 `arbiter`、欄位層的 CHECK；兩種資料庫都用加欄位，不重建表；有專案負責人的票時拒絕降版。`TK/models/rulings.py`、`TK/work_states.py` 同步。先寫失敗的 `BT/integration/test_leader_ruling_migration.py`：「升版之後舊的票都是仲裁者裁的」「有負責人裁定時拒絕降版」、觸發器與被參照的外鍵都還在、中斷後重跑、存著的定義和 model 建出來的相同。依實作校正資料表字典與 ER，標記已落地與 Alembic revision。驗證：以上與 `BT/integration/test_arbitration_migration*.py`、`test_exception_migration.py`、`test_migrations.py`、`BT/unit/test_check_constraints_match_migrations.py` 兩輪；`pnpm check:er`；`pnpm check:specs`；「後端檢查」（D3；等 1.6） [@dba]

## 3. 後端：規則與讀取

- [x] 3.1 誰能裁：`TK/repository/arbitration_rules.py` 的 `Arbiters` 與 `open_to_leader`、`TK/repository/leader_rulings.py`；能用的仲裁者用 `TK/service/ready_roster.py`。先寫失敗的 `IT/test_leader_ruling_rules.py`：「每個單位恰好一條通道」（整個組合表，三位以上不逐位比）。仲裁者那一側的條件不改。驗證：以上、`IT/test_arbitration_rules.py`（不改）兩輪；「後端檢查」（D2；sd §開放給專案負責人的條件；等 2.1） [@backend-developer]
- [x] 3.2 清單與一個單位：`TK/service/leader_rulings.py` 讀的一半；項數用最後一次審核的 `dispute_count`，做法照 `ReviewRevisionRepository.items_to_rule_on`。先寫失敗的 `IT/test_leader_rulings_read.py`：`[03-03-S262]`、`[03-03-S293]`、`[03-03-S386]`、`[03-03-S509]`、「自己還沒送出的只剩輪廓」讀的一半、和仲裁者拿到的 `arbitration_data` 逐欄相同、項數不讀答案（數查詢）、分頁與順序、兩種資料庫走過幾列；`IT/test_leader_ruling_access.py`：「每一種人裁一次」讀的一半。驗證：以上兩輪；「後端檢查」（ac；等 3.1） [@backend-developer]
- [x] 3.3 例外池的表：`TK/service/final_exceptions.py`，列用 `ExceptionRepository.page`，三個人一頁一次讀，理由、時間與身分由 `RulingRepository` 給（`TK/repository/exceptions.py` 不讀理由）。先寫失敗的 `IT/test_final_exceptions.py`：`[03-03-S291]`、三種來源、同名加短碼、空的理由、自己還沒送出的那幾列、`total` 和左欄、概覽、成員管理相同、一頁不隨項數多查；`TK/service/exception_items.py` 的 `ruler`（`IT/test_exception_items.py` 加兩種，既有的斷言不改）。驗證：以上兩輪；「後端檢查」（ac；等 3.2） [@backend-developer]

## 4. 後端：確認裁定

- [x] 4.1 **先搬、不改行為**：`TK/service/arbitration.py` 的 `_Order`、`_prepared` 與 `ArbitrationItemsError` 搬到 `TK/service/ruling_request.py`。單獨提交。驗證：`IT/test_arbitration*.py`、`BT/unit/task/test_arbitration_schemas.py` 兩輪，斷言一條都不改；「後端檢查」（D4；等 3.3） [@backend-developer]
- [x] 4.2 寫入：`TK/service/leader_rulings.py` 寫的一半；`RuledBy.ruled_as` 經 `RulingWriter` 與 `RulingRepository.record` 存進票。先寫失敗的 `IT/test_leader_ruling.py`：`[03-03-S295]`、`[04-02-S354]`、「和仲裁者裁的只差身分」「裁定途中失敗時什麼都不留」；`IT/test_leader_ruling_replay.py`：「確認時已經有能裁的仲裁者」「負責人裁定重送不多寫」（`assert_last_action_replays`）、「例外收尾之後重送仍是第一次的結果」（真的以 #1517 的端點收尾）；`IT/test_leader_ruling_access.py` 寫的一半與「輪到的人暫時不能送時通道不換人」（和 3.1 的通道分開驗）；`IT/test_closing_action_task_time.py` 加一則。驗證：以上兩輪；`BT/lint/test_closing_actions.py`、`test_history_access.py`；「後端檢查」（sd §確認裁定；等 4.1） [@backend-developer]
- [x] 4.3 等鎖時身分變了：`TK/service/arbitration.py` 與 `leader_rulings.py` 把 `ClosingActionRunner` 丟的 `PermissionDeniedError` 換成 `NotFoundError`，做法同 `exception_resolution.py`。先寫失敗的 `IT/test_arbitration_race.py`：「等待時被移出名冊而還有別的角色」（兩條真的連線），`IT/test_leader_ruling_access.py` 專案負責人的同一則。平台關掉那一格仍是 `403`。驗證：以上、`IT/test_arbitration_access.py`（不改）兩輪；「後端檢查」（sd §等鎖的時候身分變了；等 4.2） [@backend-developer]
- [x] 4.4 審核員那一側：`TK/service/ruling_data.py`、`sent_review.py`、`TK/conflict_chain.py`、`review_unit_reader.py`：四種依據、決定者與 `ruledAs` 由票的 `ruled_as` 換；責任鏈的角色看事件的角色（現在 `_step` 一律寫仲裁者）並給 `is_ruling`；逐列照 sd §看來源、路線或角色的地方。先寫失敗的 `BT/unit/task/test_conflict_chain.py` 與 `IT/test_leader_ruling_final_card.py`：四種依據、名冊之後改變仍不變、還沒定稿與有例外收尾時 `ruledAs` 都在、沒有理由、「責任鏈接上負責人裁定」「裁定與例外收尾都是專案負責人時分得開」平台那一半；`IT/test_arbitration_read.py` 旁的同一檔加只能看的卡（`by` 的三種）。驗證：以上、`IT/test_arbitration_final_card.py`、`test_exception_final_card.py` 兩輪，斷言不改；重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致；「後端檢查」（ac；等 4.3） [@backend-developer]

## 5. 後端：證明、量測與文件

- [x] 5.1 同時發生與回合：`IT/test_leader_ruling_race.py`：「裁定和別的動作真的同時發生」五組；`IT/test_leader_ruling_round_end.py`：「負責人的裁定讓回合結束」（`assert_two_last_actions_complete_once`、`assert_review_counts_hold`）、拒絕不必等別人的寫入。驗證：兩輪各連跑 10 次；兩種改法試過會紅、不提交、寫在 PR：鎖住之後不再問開不開放、來源用鎖之前算的；「後端檢查」（sd §同時發生；等 4.4） [@backend-developer]
- [x] 5.2 誰看得到與看不出來：`TK/service/review_facts.py` 的 `RecordedStandings` 給專案負責人「可以由他裁定」；先寫失敗的 `BT/unit/task/test_history_visibility*.py` 加專案負責人的 `adjudicated` 事件（斷言不改、只加）、`IT/test_history_reader_leader_ruling.py`（`test_history_reader_leader.py` 是準備的資格，不改）與 `IT/test_leader_ruling_isolation.py`：「裁定的內容只到該到的地方」「哪一個角色都看不出測試集」、常駐的反例，兩種語言。`BT/support/leak_scan.py` 只放行列出的整句；`BT/lint/test_review_readers.py` 加「專案負責人的裁定只經列出的地方」。驗證：以上、`BT/integration/test_dataset_leak_scan.py`、`IT/test_history_reader*.py`、`test_arbitration_isolation.py`、`test_exception_isolation.py` 兩輪；「後端檢查」（等 5.1） [@backend-developer]
- [x] 5.3 前一版與量測：`IT/test_leader_ruling_previous_version.py`：「前一版的程式讀得了負責人裁定過的單位」；`IT/test_leader_ruling_volume.py`：「無關的單位變多時不多查裁定」（四種計畫）；`BT/support/large_rulings.py`、`volume_cases.py` 與新的 `scripts/leader-ruling-reads.mjs`（照 `exception-reads.mjs`）加「負責人」，接進 `scripts/measure-annotation-reads.mjs`，先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷。**在 GitHub 的主機上**兩種資料庫各三次、取最高。驗證：兩檔兩輪；`node --test scripts/tests/measure-annotation-reads.test.mjs`；「二十萬筆的負責人裁定都在上限內」結束碼 0，數字寫進 PR 與 sd。**超過上限就停下回報**，不自己加索引（等 5.2） [@backend-developer]
- [x] 5.4 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉「規劃」；`critical-coverage.json` 加 `leader_rulings.py` 兩份、`final_exceptions.py`、`ruling_request.py`；程式裡註明留給 #1259 的說明清掉。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；契約零差異；`BT/integration/test_exported_document.py`；`git grep -n '#1259' backend` 沒有過時的；「後端檢查」（等 5.3） [@backend-developer]

## 6. 關卡：後端審查

- [x] 6.1 併入最新的 `origin/main`，跑「後端檢查」、契約零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`，`answer-isolation` 不低於 90%。再由主 session 以 `codex exec` 審查，特別看：有沒有單位兩邊都能裁或都不能裁；名冊、帳號、重新加入的人；拒絕有沒有先等鎖、有沒有說出別的單位；來源是不是當時的；和仲裁者的結果差在哪裡；遮過的單位漏了什麼；前一版讀不讀得了。Critical 與 High 修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前前端不開始** [@backend-developer]

## 7. 前端

- [x] 7.1 分頁的外框：`TD/visible-tabs.ts` 的 `isTabOpen` 看角色、`TD/task-detail-view.tsx` 收 `rulings` 與 `exceptions` 兩個位置、`TD/progress/progress-tab.tsx`、`progress-empty.tsx`、四個參數用 `frontend/src/lib/use-page-params.ts` 的字首 `ap_ruling_`、`ap_pool_`、`TD/overview/completion-conditions.ts` 只給兩種連結、例外池錨點（整理網址時留著錨點，內容到了才捲）。先寫失敗的 `TD/progress/progress-tab.test.tsx`（順序、最上面那一行、草稿的那一句，兩種語言；註明由 #1258 拿掉）、`TD/visible-tabs.test.ts`、`TD/overview/completion-conditions.test.ts`：「分頁裡有內容的條件才有連結」、`APP/task-detail-page.progress.test.tsx`：`[03-03-S292]`、「標記進度依角色打開」。S463 的既有斷言改成「進度的內容也有了」那一種，註明由 #1258 打開。驗證：以上、`src/features/task-management/task-detail`、`src/app/task-detail-page*.test.tsx`；「前端檢查」（ui §頁面與路由；等 6.1） [@frontend-developer]
- [x] 7.2 最終例外池：`LR/final-exception-card.tsx`，由 `frontend/src/features/annotation/index.ts` 匯出，`PG/task-detail-page.tsx` 組進去；連結用 `exceptionHref`，人名用 `personName`。先寫失敗的 `LR/final-exception-card.test.tsx`：`[03-03-S287]`、`[03-03-S289]`、`[03-03-S290]`、`[03-03-S387]`（都兩種語言）、例外池逐筆欄位的字、連結的網址與名稱、讀不到只有這一張而有「重試」、清單變短、分頁列只在超過一頁時有。#1517 的「已清空」通知拿掉（`AW/exception/use-exception-events.ts` 的 `exception.notice.empty` 與兩份語言檔）；`APP/exception-links.test.tsx` 換成「入口只有最終例外池」。`APP/annotation-workspace-page.exception.test.tsx` 改那一則通知的斷言，其他不改。驗證：以上、`AW/exception`；「前端檢查」（ui §最終例外池；等 7.1） [@frontend-developer]
- [x] 7.3 負責人裁定的樣子：`LR/leader-ruling-card.tsx`、`ruling-unit.tsx`、`hidden-items.tsx`、`use-leader-rulings.ts`。先寫失敗的 `LR/leader-ruling-card.test.tsx`：`[03-03-S294]`、`[03-03-S385]`、`[03-03-S424]`、`[03-03-S510]`、`[03-03-S512]`（都兩種語言）、0 項時、一次只打開一個、題目的框捲得動也用鍵盤捲得動、標題下面只有審核員而沒有定案來源、兩塊每頁筆數的字（經 `formatPageSizeOption`，元件不改）、打開才讀而收起就放掉、送出的回應延遲時打開別的（只留打開的那一個的內容；失敗後再打開會重讀，選的與理由都在）、一個讀不到、「清單變短時停得住」；`APP/task-detail-page.progress.test.tsx`：`[03-03-S400]`（兩塊、兩種語言）、`[03-03-S519]`（兩種、兩種語言）。驗證：以上、`src/features/annotation`（既有的斷言不改）；「前端檢查」（ui §負責人裁定；D5；等 7.2） [@frontend-developer]
- [x] 7.4 確認：`LR/send-leader-ruling.ts`、`use-leader-ruling-submit.ts`，合不起來與會不列入的關係用 `frontend/src/lib/final-answer.ts`。先寫失敗的 `LR/ruling-unit.test.tsx`：`[03-03-S296]`、`[03-03-S511]`（兩種語言）、「沒有寫入時說得出原因」（審核改過時選的留到按「重新載入」）、會不列入的關係、連按只送一次、確認之後的焦點與兩塊、概覽一起重讀；`APP/task-detail-page.progress.test.tsx`：`[03-03-S518]`（兩種、兩種語言）、「送出的頁面已經不在」；`LR/send-leader-ruling.test.ts`：ac 的錯誤表各列、內容沒有出現在主控台。驗證：以上；「前端檢查」（ui §負責人裁定；等 7.3） [@frontend-developer]
- [x] 7.5 沒確認的裁定：`LR/unsaved-leader-rulings.ts`，`frontend/src/app/account-change.ts` 換帳號時一起清；`PG/use-task-detail-unsaved.ts` 把兩份「還沒存」合起來報給工作頁籤：只有裁定時用 `UnsavedDialog`（給 `words`），只有設定時照舊，兩種都有時 `TD/settings/settings-leave-dialog.tsx` 收一段說明、只問一次（L10）；在任務詳情裡切換分頁時裁定不問。先寫失敗的 `LR/unsaved-leader-rulings.test.ts`（換任務、登出、失去權限、別人先裁定、審核改過、內容放掉再讀回來）、「再打開時審核已經改過」與 `APP/task-detail-page.unsaved-rulings.test.tsx`：`[03-03-S513]`（三種、兩種語言）、`[03-03-S521]`（兩種語言）、「晚到的結果只動它自己的單位」（兩種交錯：已經打開乙；離開的視窗開著）、網址與瀏覽器的儲存空間沒有內容。驗證：以上、`PG/use-task-detail-unsaved.test.ts` 的既有斷言；「前端檢查」（ui §元件樹；等 7.4） [@frontend-developer]
- [x] 7.6 別處的字，逐列照 sd §看來源、路線或角色的地方：`RL/ruled-rows.tsx`、`AW/review/arbitration/ruling-results.tsx` 的 `basisOf`、`AW/review/final-card.tsx`、`conflict-chain.tsx`、`review-flow-sheet.tsx`、`unit-context.tsx`、`review-unit.tsx`、`review-status-track.tsx`、`AW/exception/dispute-sides.tsx`。先寫失敗的 `AW/review/final-card.test.tsx`：`[04-02-S368]`（三種、兩種語言）、`[03-03-S297]`；`AW/review/review-flow-sheet.test.tsx`：`[04-02-S496]`（三種、兩種語言；`route` 與 `ruledAs` 一起決定）；「責任鏈接上負責人裁定」「裁定與例外收尾都是專案負責人時分得開」（兩種語言）；`AW/review/arbitration/ruled-card.test.tsx`：「負責人裁定而等處置的卡寫出來源」（兩種來源、兩種語言，處置前後）；認不得的來源不寫依據；`AW/exception/exception-card.test.tsx`：`[04-02-S268]`（「負責人裁定的來源也寫得出來」，標記留在仲裁者的測試，見 Q18）；`APP/annotation-workspace-page.exception.test.tsx`：`[04-02-S18]`、`[04-02-S486]`，`APP/annotation-workspace-page.exception-confirm.test.tsx`：`[04-02-S270]`（標記留在原處，斷言加看得到那一塊與已清空）。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉「規劃」。驗證：以上、`src/features/annotation`；`git grep -n '#1259' frontend/src` 沒有過時的；`pnpm check:specs`；「前端檢查」（ui §別處接上的字；等 7.5） [@frontend-developer]

## 8. 關卡：前端審查

- [x] 8.1 併入最新的 `origin/main`，「前端檢查」、契約零差異、`pnpm check:specs`；CI 全部 `success`。主 session 以 `codex exec` 審查群組 7，特別看：審核員有沒有任何一條路看到兩塊；自己還沒送出的單位；別人先裁定、換頁、重讀時選的內容留下什麼、丟掉什麼；只問一次的視窗；功能之間有沒有互相匯入；連結有沒有把人帶到沒有答案的地方。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 9** [@frontend-developer]

## 9. E2E 與原型對照

- [x] 9.1 新增 `e2e/shared/leader-rulings.ts`（接 `annotation-exception.ts` 的 `disputedTask`、`leaveExceptions`）與 `e2e/task-management/leader-rulings.spec.ts`，走真的端點與畫面：`[03-03-S288]`、`[03-03-S520]`、`[03-03-S522]`、沒有仲裁者時裁定到定稿、仲裁者是當事人時、一項兩者皆非經例外池收尾、從例外池進去再回來、裁定時加了仲裁者（兩個瀏覽器）、「裁定在上、例外池在下」、「三種寬度與鍵盤」、審核員看到定稿卡與看不到兩塊。`e2e/task-management/single-annotator.spec.ts` 接上 `[03-03-S455]` 的 (2)。驗證：以自己的埠、`--repeat-each=3`；`pnpm --filter e2e test:static`（等 8.1） [@frontend-developer]
- [x] 9.2 瀏覽器的上限：`scripts/measure-annotation-reads.mjs` 加案例 `leader-rulings-browser`，照 sd §花多少「瀏覽器也量」，先在 `scripts/tests/measure-annotation-reads.test.mjs` 以假的數字寫失敗的判斷；**在 GitHub 的主機上**跑「打開過一整頁最大的答案」，數字貼進 PR，超過就停下回報。校正 1.6 的 `style-map.json` 的前端 selector、網址與步驟；跑 `node scripts/compare-prototype-impl.mjs openspec/changes/leader-rulings/style-map.json --frontend <網址>`，除了例外表沒有其他差異；量不到的照 ui §版面與控制項對照 逐條看，375、768、1024、1470，淺色與深色、中文與英文，L1 到 L10 逐張和維護者看過的圖比。驗證：結束碼 0，回報輸出（等 9.1） [@frontend-developer]

## 10. 最後核對

- [x] 10.1 `CHANGELOG.md` 加負責人裁定與最終例外池一條，**拿掉「Do not release before #1259 is merged」那一條**，例外處置那一條的「Nothing links to it yet…」也改掉，升版事項寫有負責人裁定的票之後不能降版與退回前一版時會看到什麼。併入最新的 `origin/main`，照 D §和其他單的重疊 逐列對齊；MODIFIED 的條文和主規格逐條比。本機執行並回報摘要：「後端檢查」、契約零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 03-03,04-02`、`pnpm exec openspec validate leader-rulings --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`（模組索引的實作進度除外：`03-task-management`、`04-annotation`）、`design/prototype/`、`design/system/tokens/`。群組 9 的改動交主 session 以 `codex exec` 看過（等 9.2） [@backend-developer]
- [ ] 10.2 以 PR 的 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`coverage`、`frontend`、E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關（等 10.1）（歸檔後的提交由 PR #1545 的 CI 確認，未全部通過不合併） [@backend-developer]

## 32 條的主責測試

沒有寫規格編號的是 03-03；△ 是只驗一部分的，另一半見後面。

| 在哪裡驗 | task          | 檔案                                            | 編號                         | 條數 |
| :------- | :------------ | :---------------------------------------------- | :--------------------------- | ---: |
| 後端     | 3.2           | `IT/test_leader_rulings_read.py`                | S262、S293、S386、S509       |    4 |
| 後端     | 3.3           | `IT/test_final_exceptions.py`                   | S291                         |    1 |
| 後端     | 4.2           | `IT/test_leader_ruling.py`                      | S295、04-02-S354△            |    2 |
| 前端     | 7.1、7.3、7.4 | `APP/task-detail-page.progress.test.tsx`        | S292、S400、S518、S519、S526 |    5 |
| 前端     | 7.2           | `LR/final-exception-card.test.tsx`              | S287、S289、S290、S387△      |    4 |
| 前端     | 7.3           | `LR/leader-ruling-card.test.tsx`                | S294、S385、S424、S510、S512 |    5 |
| 前端     | 7.4           | `LR/ruling-unit.test.tsx`                       | S296、S511                   |    2 |
| 前端     | 7.5           | `APP/task-detail-page.unsaved-rulings.test.tsx` | S513、S521、S525             |    3 |
| 前端     | 7.6           | `AW/review/final-card.test.tsx`                 | S297△、04-02-S368            |    2 |
| 前端     | 7.6           | `AW/review/review-flow-sheet.test.tsx`          | 04-02-S496                   |    1 |
| E2E      | 9.1           | `e2e/task-management/leader-rulings.spec.ts`    | S288、S520、S522             |    3 |
| 合計     |               |                                                 |                              |   32 |

別張交來的一半，由本單驗完、結清：S455 的 (2)（9.1）、04-02-S18、S268、S270、S486（7.6）。S231 只驗兩塊的先後（9.1），整條由 #1258 驗完。

另一半：S297、S387 的匯出 → #1260；04-02-S354 的操作紀錄 → #1351。
