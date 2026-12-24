# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)。

## 怎麼分工

| 線     | 群組                      | 只改這些                                                                                                                                                                                                             | 什麼時候開始                                                  |
| :----- | :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------ |
|        | 1                         | 核對；只留 1.2 的 `frontend-routes.mdx`                                                                                                                                                                              | #778 合併之後；規劃時已對過一次（2026-12-24），只看後來的差別 |
| 後端   | 2、3、4、5                | `backend/`、`docs/`（`frontend-routes.mdx` 除外）、`scripts/`、`critical-coverage.json`、`frontend/nginx.conf`、`e2e/public-entry/`、`.github/workflows/ci.yml`（只有 `compose` job）、`frontend/src/api/generated/` | 依序；**2、3 不必等 #778**，見下                              |
| 前端甲 | 6.1 到 6.3、9.1、9.4、9.5 | `frontend/src/components/`、`frontend/src/lib/date.ts`、`e2e/shared/`、`AW/workspace-notice.ts`、自己的 `e2e/annotation/` 檔案                                                                                       | 見下                                                          |
| 前端乙 | 6.4、6.5、8、9.2、9.3、10 | `AW/`、`PG/`、`frontend/src/app/`、語言檔、`frontend-routes.mdx`、`critical-coverage.json` 的前端清單、自己的 `e2e/annotation/` 檔案、本 change 的 `style-map.json` 與 `ui-design.md` 的數值                         | 見下                                                          |
|        | 7                         | 關卡，不改功能                                                                                                                                                                                                       | 2 到 6 都完成之後                                             |
|        | 11                        | 不改功能，只檢查                                                                                                                                                                                                     | 全部完成後                                                    |

一個 worktree，最多一位後端、兩位前端；只有一位前端時照編號的順序做。每個檔案只屬於上表的一個人，要動別人的檔案就請他改。各自以路徑 `git add`，不同時提交。每個 task 的檢查通過就提交一次。

### 什麼可以先開始

| 什麼時候                | 後端                              | 前端甲                            | 前端乙                       |
| :---------------------- | :-------------------------------- | :-------------------------------- | :--------------------------- |
| #778 還在做             | 2.1 → 2.2 → 2.3 → 3.1 → 3.2 → 3.3 | 6.1                               | 6.5                          |
| #778 合併之後，關卡之前 | 1.1；4.1 → … → 5.6                | 6.2 → 6.3                         | 1.2；6.4（等 6.2）           |
| 關卡 7.1 之後           | 修審查的問題；11                  | 9.1（等 8.2）；9.4（等 8.6）→ 9.5 | 8.1 → … → 8.6；9.2 → 9.3；10 |

- **先開始的那幾個和 #778 沒有共用的檔案**：後端的群組 2 只動成員資格與 `annotation_work.py`，群組 3 只動輸出類型的登錄與新的純函式；6.1 只動通知、外殼的位置與日期；6.5 是新的檔案
- **4.1 起要等 #778**，因為兩張都改 `TK/service/annotation_workspace.py`、`item_texts.py`、`TK/schemas/annotation_workspace.py`、`openapi.json` 與產生的 client、`critical-coverage.json`、`scripts/measure-annotation-reads.mjs`、`BT/support/annotation_volume.py`、`BT/lint/` 的兩支、`backend-modules.mdx`、`endpoint-authorization.mdx`、字典
- 3.2 先以自己的小型別收題目的文字與設定，不 import #778 的；4.2 才接上 `workspace_outputs` 與 `item_fields` 做好的文字

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`，`AC/` 是 `frontend/src/components/answer-controls/`，`PG/` 是 `frontend/src/pages/annotation-annotation-workspace/`，`UI/` 是 `frontend/src/components/ui/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/`，字面照 ui §字面
- **前面的單**：#1279、#1159、#774 已對過程式（2026-12-24）；#778 對過它的規劃與已經寫好的 `AW/answering/`。合併之後只看後來的差別
- **三種測試各放哪裡**：純規則放 `BT/unit/task/` 與前端同名的 `.test.ts(x)`；平台的行為放 `IT/`，用真的路由與資料庫；畫面放前端的頁面測試；要真的瀏覽器、兩個分頁或重新整理的才放 `e2e/`。一件事只在一層主責
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **編號**：寫在測試標題的開頭（`[04-02-S<n>]`），一個編號只由一個 task 的一則測試主責，見最後的對照表。前面的單標過、這次才驗到剩下一半的，在主責的 task 把標記移過來，原來的測試留著、只拿掉編號。補充的測試只寫 Scenario 名稱
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped。兩條真的連線的測試只在 PostgreSQL 跑，SQLite 那一輪以同一組情境依序跑
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run <檔案>`。`pnpm --filter frontend test -- <檔案>` 會忽略檔名、跑完全部
- **E2E 用自己的埠**：`E2E_BASE_URL=http://localhost:5282 E2E_API_URL=http://localhost:8282 pnpm --filter e2e exec playwright test <檔案>`，先確認沒有人用。寄信的替身固定在 4319，別的 worktree 正在跑 E2E 時等它結束
- **重新產生契約**：`pnpm api:sync`，再逐欄和 `api-contract.md` 核對
- 本機只跑 task 列出的檔案，全部的測試由 PR 的 CI 證明（11.2）。提交後分支上沒有紅的測試
- 假資料要一眼看得出是假的，記號用 `CANARY-` 開頭。不在 worktree 建置文件站，文件只跑 `pnpm check:specs`

## 1. 認領時核對

- [x] 1.1 併入 `origin/main`，逐項核對並把「相同／不同／沒有」寫進 issue #1317。**#1321**：規格 04-02 的 63 列與 05-03-S22、Q75 到 Q83、07-02 §未儲存保護，對 `specs/` 與 ui §字面 的每一句，兩種語言。**#774**：`TK/answer_values.py` 的 `check_answer_payload`、`dimension_names` 與五個參數（含 `expected_outputs`），`TK/answer_formats.py`、`TK/output_types.json` 的 `presentation` 與 `answer_rules`，`record_history` 與 `HistoryWrite`、`WorkTiming`（耗時未知怎麼傳），`BT/support/annotation_work.py`。**#1279**：`WORKSPACE_GRANT`、`TK/service/annotation_workspace.py`、`TK/repository/annotator_share.py`、`IT/test_annotation_workspace_isolation.py` 的工具、`BT/lint/test_annotation_list_readers.py`、`test_answer_isolation_paths.py`、`BT/support/leak_calls.py`、`scripts/measure-annotation-reads.mjs`。**#778**：`workspace_outputs`、`ItemTextReader.answering`、`BT/lint/test_answering_no_type_names.py`。**現在的程式**：`TK/service/members.py` 的 `_lock`、`TK/repository/member_writes.py`、`TK/repository/annotation_work.py`、`TK/router/common.py` 的 `read_json_body`、`TK/request_body.py`。沒有合併或行為不同就停下回報；只有名稱不同時先改本文件。驗證：核對表在 #1317；`pnpm check:specs`、`pnpm check:er`、`pnpm exec openspec validate annotation-submission --strict` 通過，而且沒有「Archive would refuse」 [@backend-developer] （核對的結論寫在 issue #1317 2026-12-24 的檢查點：已和 #1279、#774、#778 的程式逐項對過；那裡只有結論，沒有「相同／不同／沒有」的逐項清單）
- [x] 1.2 核對前端，補進同一則：**#778** 的 `AW/answering/`（`item-answering.tsx`、`use-item-answer.ts`、`answer-check.ts`、`answer-values.ts`、`output-block.tsx`、`annotation-card.tsx`、`output-starts.ts`、`answering-key.ts`、`use-control-words.ts`）與 `AC/` 的檔名；**#1279** 的 `AW/annotation-workspace-view.tsx`、`use-annotation-workspace.ts`、`workspace-screen.ts`、`workspace-course.ts`、`use-workspace-events.ts`、`workspace-reads.ts`、`annotation-workspace-cache.ts`、`use-sample-shortcuts.ts`、`PG/use-workspace-tab-marks.ts`；`frontend/src/app/account-change.ts`；工作區現在哪些地方呼叫通知；**#1287** 的 `frontend/src/app/workspace-tabs/`。照 ui §常駐文件異動 先改 `docs/diagrams/architecture/frontend-routes.mdx`，標為規劃中。跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-submission/style-map.json --prototype-only`，量到不同時校正 `style-map.json` 與 `ui-design.md`。驗證：結束碼 0，輸出補進核對表；`pnpm check:specs` [@frontend-developer]

## 2. 後端：角色的時間先可靠

這一組不加新功能，只讓「什麼時候」說得準。拒絕再改（4.4）靠它。

- [x] 2.1 停用與移除在鎖住之後才讀時鐘：`TK/repository/member_writes.py` 加 `lock_member`（`FOR NO KEY UPDATE`，不擋外鍵）；`TK/service/members.py` 的停用與移除先鎖任務、再鎖那一列、再讀時鐘，寫進 `updated_at` 與交接處理器。先寫失敗的測試，放 `IT/test_task_member_lock_race.py`：另一條連線拿著那一列的鎖，停用先開始、等到鎖放開才成立，寫下的時間不早於放開的時間；移除也一次；每次給不同時間的時鐘。SQLite 以同一個時鐘驗先鎖再讀的次序。驗證：該檔、`IT/test_task_member_writes.py`、`test_task_member_lapse.py`、`test_annotator_work_release.py`、`test_annotator_work_release_race.py` 兩輪，舊的斷言不改；把時鐘移回鎖之前，新測試會紅（試過、不提交）；「後端檢查」（D3；spec「角色改變和送出的先後分得清楚」） [@backend-developer]
- [x] 2.2 最後活動不動角色的時間：`TK/repository/annotation_work.py` 加 `touch_membership`，明白把 `updated_at` 寫回原值，沒有更新到列時回空值。先寫失敗的 `IT/test_membership_activity.py`：「送出不改變角色的時間」的平台那一半（只有標記員那一列的 `last_activity_at` 變，任何一列的 `updated_at` 都不變）、停用的與封存的任務不更新。驗證：兩輪；拿掉寫回原值會紅；「後端檢查」（D3；等 2.1） [@backend-developer]
- [x] 2.3 判斷的規則：`TK/repository/memberships.py` 加 `other_roles`（可以鎖、依 `id`，`FOR NO KEY UPDATE`），純函式 `final_by_role` 放新的 `TK/answer_lock_rules.py`（4.3 讀題目也用它，不能連到整輪的進度）。先寫失敗的 `BT/unit/task/test_answer_lock.py`：sd 那張表的每一列、時間相等、「先停用後移除的誤差」、只有邀請中、同時有兩種角色；`IT/test_membership_activity.py` 加 `other_roles` 只回這個任務、這個人。這一組不改契約：`pnpm api:sync` 之後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出。驗證：以上與「後端檢查」（D3；等 2.2） [@backend-developer]

## 3. 後端：檢查作答的規則

- [x] 3.1 案例檔與登錄：新增 `BT/contracts/answer_check_cases.json`，一例給設定片段、題目各段文字、整筆作答、存草稿或送出，期望每一個錯誤的代碼與位置；涵蓋 sd §檢查什麼 第 1 到 3、5 到 12 步與連帶的兩個方向，草稿與送出各一次，含 😀、👍🏽、3.4、維度叫 `split`、沒有類型的三元組。`TK/output_types.json` 的 `answer_rules` 補「標籤的選項在哪一個欄位」與「字數上限在哪一個欄位」；`TK/answer_formats.py` 的 `_RULES`、`AnswerFormat` 與 `SETTINGS_RULES` 登錄它們，`SETTINGS_RULES` 改成可以收幾種欄位，因為標籤有清單、樹與標籤列三種；載入時的檢查沿用 `TK/output_settings_parts.py` 的 `check_answer_rules`（`output_settings.py` 已經 400 行，不動）。`BT/support/output_entries.py` 跟著補。先寫失敗的 `BT/unit/task/test_answer_formats.py` 與 `test_output_settings.py`：「規則指錯欄位時起不來」。驗證：該檔與「後端檢查」；案例檔的格式由 3.2、6.4 各自讀得懂（D7） [@backend-developer]
- [x] 3.2 檢查：`TK/answer_check.py`，形狀與完不完整呼叫 #774 的 `check_answer_payload`，不重寫；連帶在它之前做；少一種、順序不同、重複與多的輸出類型也由它查（`expected_outputs`）。先寫失敗的 `BT/unit/task/test_answer_check.py`：跑全部案例、「對照設定與題目」「好幾種錯誤一次回報」「只勾關係不影響實體」、錯誤裡找不到 `CANARY-` 開頭的標籤與文字、位置由 `bypass_reason` 換成 `bypassReason`、十萬筆範圍不會變成兩兩比較。驗證：該檔與「後端檢查」（D7；等 3.1） [@backend-developer]
- [x] 3.3 記號與耗時：`TK/answer_revision.py`、`TK/work_timing.py`。先寫失敗的 `BT/unit/task/test_answer_revision.py`（來回一次相同、同一個名額沒有紀錄時每次相同、不同名額不同、看不懂的格式）與 `BT/unit/task/test_work_timing.py`（「耗時的每一種」，剛好 60 秒與 61 秒）。這一組不改契約，確認同 2.3。驗證：以上與「後端檢查」（等 3.2） [@backend-developer]

## 4. 後端：契約、寫入與讀回

- [x] 4.1 契約與授權：`TK/schemas/annotation_answers.py`、`TK/router/annotation_writes.py`、`TK/errors.py`、`TK/service/problems.py`（六個碼與固定句子），service 先丟 `NotImplementedError`；`TK/router/common.py` 的 `read_json_body` 改成上限與錯誤可以傳入，不另寫一份；`TK/request_body.py` 的 `_FIELDS` 加 `outputs`，作答裡的 NUL 才會是 `422` 而不是 PostgreSQL 的 `500`。先寫失敗的 `IT/test_annotation_writes_authz.py`：「沒有登入與權限關掉」、`422` 的每一種（含作答裡的 NUL 與單獨的代理字元）、「剛好與多一個位元組」；`BT/unit/task/test_annotation_answers_schemas.py` 鎖住欄位。同一次登記進 `BT/support/leak_calls.py`，跑 `pnpm api:sync` 並一起提交。驗證：兩輪；既有的 `IT/test_task_settings_request_size.py` 不改就通過；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py`；`pnpm --filter frontend typecheck`；「後端檢查」 [@backend-developer]
- [x] 4.2 存草稿與送出：`TK/service/annotation_writes.py`、`TK/service/annotation_events.py`、`AnswerLockReader` 的回合那一半、`TK/repository/annotation_work.py` 的 `lock_slot`（只鎖名額、比受派者；排除與目前的執行在鎖到之後另一句問，sd 第 6、6a 步）與 `write_record`；步驟的先後照 sd，寫完歷程到找下一筆之間留給 #1327，不建任何東西；`TK/repository/annotator_share.py` 的 `next_unsubmitted`（沿用 `slot_states.py` 的狀態）。**同一次**把 `TK/service/annotation_writes.py`、`TK/answer_check.py` 加進 `critical-coverage.json` 的 `answer-isolation`，不然 `test_answer_isolation_paths.py` 會失敗。先寫失敗的 `IT/test_annotation_writes.py`：`[04-02-S118]`、`[04-02-S291]`、`[04-02-S317]`、`[04-02-S110]`、`[04-02-S326]`、`[04-02-S396]`（五種）、`[04-02-S404]`、「拒絕什麼都不留」「不能寫的都是同一個找不到」「上一輪的記號在新的一輪」「這一輪已經結束」「沒答完也存得下」「草稿裡有超出原文的範圍」「重送只有一筆已送出」的依序那一半、「已送出的不能再存成草稿」「往後找再從頭找」，與 sd 兩張表的每一列。驗證：兩輪；`grep -rn NotImplementedError backend/app/modules/task` 沒有本單留下的；「後端檢查」（D1、D2、D4；等 4.1） [@backend-developer]
- [x] 4.3 讀回：`TK/service/annotation_workspace.py`、`TK/schemas/annotation_workspace.py` 的 `answer`，只經新的 `TK/service/own_answer.py`，它用 `current_record`。先寫失敗的 `IT/test_annotation_readback.py`：「草稿與送出後都讀得回」「接手的人看不到前一位的草稿」「讀題目時說得出能不能再改」九種、不合現在檢查的舊內容照給、「別人的作答不在任何讀取裡」；`BT/lint/test_annotation_list_readers.py` 比照 `DATASET_DOOR` 只放行 `own_answer.py`，加「讀自己的作答只有一處」；它也加進 `critical-coverage.json`。用真的寫入重跑 #1279 以準備資料驗過的左欄狀態與進度。驗證：該檔、`IT/test_annotation_workspace_item.py`、`test_annotation_workspace_items.py`、`test_annotation_workspace_frame.py` 兩輪；「後端檢查」（等 4.2） [@backend-developer]
- [x] 4.4 也負責審核或管理的人：`AnswerLockReader` 接上 `other_roles` 與 `final_by_role`，順序照 sd 第 5a、9a 步。先寫失敗的 `IT/test_annotation_writes_final.py`：`[04-02-S414]`（五種）、存草稿與記號過期都是同一個碼、相同內容仍成功、回合結束優先、「先停用後移除的誤差」、「有沒有別人的答案都一樣」（兩個任務逐字相同）。驗證：兩輪；「後端檢查」（D3；等 4.3、2.3） [@backend-developer]
- [x] 4.5 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`（另寫明「更新成員資格時不得動到角色的時間」）、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；`pnpm api:sync` 後那三處 `git status --porcelain` 沒有輸出；`node --test scripts/tests/check-critical-coverage.test.mjs`；「後端檢查」（等 4.4） [@backend-developer]
- [x] 4.6 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`：`annotation_record` 的 `version`、`saved_at`、`submitted_at` 誰更新，`task_membership.updated_at` 只記狀態改變；拿掉「規劃」。沒有表、欄或 migration，`uv run alembic heads` 不變。驗證：`pnpm check:er && pnpm check:specs`；`cd backend && uv run pytest tests/integration/test_migrations.py` 兩輪（等 4.4） [@dba]

## 5. 後端：同時發生、隔離與量測

- [x] 5.1 兩條真的連線：先寫 `IT/test_annotation_writes_race.py`：「兩條連線送不同的內容」（存草稿、送出、第一次寫入）、同內容同時送出只有一筆、「加上角色與送出同時發生」「停用角色與送出同時發生」（停用與移除）、「每一對的兩種先後」（停用標記員、排除、退回草稿、最後一筆的收尾）、「等鎖的時候被排除」（排除與改派）、「鎖住角色時不擋住指向他的新資料」。每一對兩種先後都跑，用另一條連線拿著鎖控制先後，不用睡；每一則有時限，超過就是卡死。驗證：PostgreSQL 連跑 20 次都通過；依序拿掉第 5 步的鎖、第 5a 步的鎖、把 2.1 的時鐘移回去、把 6a 併回第 6 步的同一句、把第 5a 步與 `lock_member` 換成 `FOR UPDATE`，各有測試會紅（試過、不提交，寫在 PR）；「後端檢查」（D2、D3） [@backend-developer]
- [x] 5.2 隔離：先寫失敗的 `IT/test_annotation_writes_isolation.py`：`[05-03-S22]`（從 #1279 的測試移過來；兩份只差受保護部分的資料集，存草稿、送出、讀回與每一種拒絕逐字比對，**比對前不得排序**；SQL 監聽；log 的記號）、「比對真的抓得到差異」（兩個常駐的反例，不改產品的程式）；`BT/integration/test_dataset_leak_scan.py` 讓受派的標記員走到兩個寫入，不加例外。驗證：兩輪；「後端檢查」（等 5.1） [@backend-developer]
- [x] 5.3 不看輸出類型的名稱：先寫失敗的 `IT/test_annotation_writes_new_output_type.py`：「虛構的輸出類型走完全程」（含連帶）；清單以 #778 的兩個 dependency 換掉，`history_writer.py` 用的是模組常數，測試要一起換 `OUTPUT_TYPE_CATALOG` 與 `dimension_names`；`BT/lint/test_answering_no_type_names.py` 的名單加本單的後端檔案與 `AW/submission/`。驗證：前者兩輪；「後端檢查」（等 5.2） [@backend-developer]
- [x] 5.4 公開入口：`frontend/nginx.conf` 只替兩個寫入路徑加 6m，讀取路徑不變。先寫失敗的 `e2e/public-entry/annotation-write-size.spec.ts`，做法照 `task-settings-request-size.spec.ts`：「接近上限的作答通過入口」「讀題目與其他路徑沒有放寬」。需要的標記員帳號與發布過的任務，由 `.github/workflows/ci.yml` 的 `compose` job 照現有的步驟準備。驗證：照 CI 起 Lite 編排，`E2E_TARGET=compose E2E_BASE_URL=http://localhost:8080 pnpm --filter e2e test public-entry/` 全部通過；既有的不改（等 5.3） [@backend-developer]
- [x] 5.5 **量找下一筆**（D6）。`scripts/measure-annotation-reads.mjs` 與 `BT/support/annotation_volume.py` 加「二十萬筆只剩最後一筆」：同一位標記員 200,000 筆、只剩最後一筆。先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷。後端限 1 GB、2 顆 CPU，**主機閒置時**才量，兩種資料庫各三次、取最高；另記整個送出的時間與拿著鎖多久。**超過 1 秒就改成寫入成立之後再找，不必先問**，重跑 4.2 與 5.1 的測試，再量一次。驗證：`node --test scripts/tests/measure-annotation-reads.test.mjs`；結束碼 0，數字寫進 PR，留給 `acceptance.md`。**兩種做法都超過就停下回報**，附數字與「加索引」這個選擇，不進關卡（等 5.4） [@backend-developer]

  量的結果（2026-12-24，移到 commit 之後的前一版；上限之後改成 2 秒，clarification Q12）：

  | 資料庫                           | 找下一筆，三次（秒） | 整個送出，最高（秒） | 拿著鎖，最高（秒，當時含找下一筆） |
  | :------------------------------- | :------------------- | -------------------: | ---------------------------------: |
  | PostgreSQL，剛寫完、沒有統計資料 | 1.30、1.12、1.07     |                 1.36 |                               1.34 |
  | PostgreSQL，有統計資料           | 0.23、0.22、0.23     |                 0.27 |                               0.25 |
  | SQLite                           | 1.20、1.21、1.21     |                 1.25 |                               1.23 |

- [x] 5.6 重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致，逐欄核對三個操作與六個錯誤碼。驗證：`pnpm api:sync` 之後沒有新的差異；`BT/integration/test_exported_document.py` 兩輪；`pnpm --filter frontend typecheck`；「後端檢查」（等 5.5） [@backend-developer]

## 6. 前端：不碰頁面的部分（可和 2 到 5 同時）

- [x] 6.1 通知在上方：`UI/toast.tsx` 的 `ToastPlacement` 加 `top-center`，`frontend/src/components/app-shell/shell-main.tsx`、`dimensions.ts` 的位置；工作區呼叫通知的地方收成一處 `AW/workspace-notice.ts`，一律給上方；`frontend/src/lib/date.ts` 加「月/日 時:分」。先寫失敗的測試：`frontend/src/components/app-shell/app-shell.test.tsx` 加上方一則，既有的不改；`date.test.ts` 含時區。驗證：`cd frontend && pnpm exec vitest run src/components/app-shell src/components/ui src/lib src/features/annotation src/features/app-shell`；「前端檢查」 [@frontend-developer]
- [x] 6.2 控制項的連帶與存回：`AC/entity-relation-control.tsx`、`AC/bypass-tick.tsx` 的 `linkedNote`、`locked`；只畫樣子，清空由 #778 的 `use-item-answer.ts` 做（`b7831954e`）。先寫失敗的同名測試：`[04-02-S116]`、`[04-02-S117]`、`[04-02-S143]`、`[04-02-S144]`、`[04-02-S325]`、`[04-02-S328]`（含先勾關係再勾實體）；不給時和現在相同。驗證：`cd frontend && pnpm exec vitest run src/components/answer-controls src/features/task-management`，既有的斷言一個都不改；「前端檢查」（等 6.1） [@frontend-developer]
- [x] 6.3 只能看的樣子（D8）：`AC/` 八種控制項與整合區塊的 `readOnly`，連同 #778 加的鍵盤與手指選取（`use-span-cursor.ts`、`use-touch-settle.ts`）、三元組的建構器（`use-relation-builder.ts`）與刪除。先寫失敗的同名測試：「八種控制項都只能看」（滑鼠、鍵盤、手指三種操作內容不變；哪些不出現照 ui §只能看的作答；讀螢幕讀得出選了哪一個；沒有用 `inert`）；不給時和現在相同。驗證：同 6.2（等 6.2） [@frontend-developer]
- [x] 6.4 理由與整筆答案：`AW/submission/bypass-reason.tsx`、`AW/answering/output-block.tsx`、`use-item-answer.ts`、`answer-check.ts`；理由欄的上限用 `AC/use-limited-text.ts`。**改掉 #778 的一條**：先勾關係、再勾實體、再取消時，它現在留著關係自己的勾選，規格 §「無法判定」 第 13 條要兩者一起取消；`annotation-card.test.tsx` 的「the relations' own tick stays what it is…」跟著改斷言。`withheld` 的那一種算已作答，存與送時是無法判定加實體的理由。先寫失敗的同名測試：`[04-02-S138]`、`[04-02-S139]`（兩種）、`[04-02-S140]`、`[04-02-S327]`、`[04-02-S406]`（打字、貼上、輸入法）；`AW/submission/check-sent-answer.test.ts` 讀 `backend/tests/contracts/answer_check_cases.json` 跑全部案例（檢查送出去的那一份，新的 `check-sent-answer.ts` 與 `sent-answer.ts`；`answer-check.ts` 不動）；起始值依序用沒存的、存著的、預填，取消「無法判定」時仍回到預填；「有存下的作答就不帶入」；空的一律是 `null`，存著的作答打開後沒有動就不算改過。存著的作答先用自己的型別 `AW/submission/stored-answer.ts`，照 `api-contract.md` §一筆作答 寫，不等 4.3 的 client；8.1 接上。驗證：`cd frontend && pnpm exec vitest run src/features/annotation/annotation-workspace`；暫時改掉一條規則，案例會紅（不提交）；「前端檢查」（D7；等 6.2、3.1） [@frontend-developer]
- [x] 6.5 沒存的內容與計時：`AW/submission/unsaved-answers.ts`、`AW/submission/use-lead-time.ts`，都還沒接進頁面。先寫失敗的同名測試（假的時鐘）：`[04-02-S405]`（兩種）、改了又改回來不算、頁籤／任務／階段／那一筆分開、「認得出是上一輪的內容」兩種（D4）、設定變了、清掉一筆不動別筆、「送過什麼、結果不知道」換筆之後還在而且有確定的結果才拿掉、分頁在背景與失焦時暫停、以平台的時間換算起算時間、數字沒有出現在主控台。驗證：同 6.4（D5；可以在 #778 完成之前做） [@frontend-developer]

## 7. 關卡：第一次審查

- [x] 7.1 併入最新的 `origin/main`，跑「後端檢查」「前端檢查」、`pnpm api:sync` 零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`，含 `compose` 與 `coverage`（`answer-isolation` 前後端都不低於 90%）；再由主 session 以 `codex exec` 審查群組 1 到 6 的差異，特別看：上鎖的順序與時鐘、拒絕之後有沒有留下東西、已送出又改過的每一條路、回應說不說得出別人的事、新增任務的控制項有沒有變。Critical 與 High 由寫那段程式的角色修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 8**（D9） [@backend-developer] （Codex 審查共六輪，最後一輪沒有 blocking finding；CI 見 11.2）

## 8. 前端：接進標記工作區

頁面的測試都放 `frontend/src/app/annotation-workspace-page.submission.test.tsx`，超過好讀的長度時依下面的 task 分檔；用真的 `QueryClient` 與攔下的請求。每個 task 的驗證都是：`cd frontend && pnpm exec vitest run src/app src/features/annotation src/lib/i18n` 與「前端檢查」。

- [x] 8.1 兩個寫入：`AW/submission/use-answer-writes.ts`，把每一種回應變成 ui §寫入的結果 的一列；語言檔 `annotationWorkspace` 全部的字；`AW/annotation-workspace-cache.ts` 在成功後換掉那一筆、左欄那一列與進度，並丟掉先讀好的那一份；還沒改過時以正式的讀取換掉先讀好的作答與版本，改過就不換；`404` 走 `workspace-course.ts` 既有的重讀外框；讀取用的登入檢查（`guarded-read.ts`）寫入也用。先寫失敗的 `AW/submission/use-answer-writes.test.tsx`：照 `api-contract.md` 的錯誤表逐列驗；不確定之後先重讀再送；`stored-answer.ts` 換成由產生的 client 而來，型別檢查證明兩者相符；回應晚到時只改那一筆；spec frontend-i18n 的 Scenario。它和 6.4 的 `check-sent-answer.ts`、`sent-answer.ts` 加進 `critical-coverage.json` 的 `answer-isolation` 前端清單。驗證：上面的指令；`node --test scripts/tests/check-critical-coverage.test.mjs`（D1） [@frontend-developer]
- [x] 8.2 操作列、狀態與快捷鍵：`AW/submission/action-row.tsx`、`AW/use-sample-shortcuts.ts`、`AW/annotation-workspace-view.tsx`、快捷鍵總覽的兩列；拿掉 #778 還不能儲存的那一句。先寫失敗的測試，放 `annotation-workspace-page.submission.test.tsx`：`[04-02-S161]`、`[04-02-S162]`、`[04-02-S166]`、`[04-02-S167]`、`[04-02-S168]`、`[04-02-S29]`（從 #1279 的測試移過來）、`[04-02-S33]`、「寫入期間不送第二次」「已送出的那一行」「停用時快捷鍵沒有作用」「還不能作答的說明」（改成那一句不再出現）「寫入之後那一列立刻更新」「只有第一次送出才加一」、`app-shell-sidebar` 的四列。驗證：上面的指令（等 8.1） [@frontend-developer]
- [x] 8.3 被擋的時候：`AW/answering/output-block.tsx` 的紅框與句子、焦點、通知。先寫失敗的 `frontend/src/app/annotation-workspace-page.blocked.test.tsx`：`[04-02-S160]`、`[04-02-S141]`、`[04-02-S142]`、`[04-02-S173]`、`[04-02-S102]`、`[04-02-S103]`、`[04-02-S293]`、`[04-02-S297]`、`[04-02-S75]`、`[04-02-S89]`、`[04-02-S92]`、`[04-02-S146]`、`[04-02-S321]`、`[04-02-S05]`（前面的單標過的，把編號移過來；都要真的按下按鈕，並確認有沒有送出請求）、「對話串的項目還不能送出」、改好一塊只消掉一塊。驗證：上面的指令（等 8.2） [@frontend-developer]
- [x] 8.4 每一種結果：先寫失敗的 `frontend/src/app/annotation-workspace-page.results.test.tsx`：`[04-02-S10]`、`[04-02-S401]`（八種、兩種語言）、`[04-02-S407]`（三種，含又改了內容）、`[04-02-S408]`、`[04-02-S415]`（兩種乘兩顆）、「沒有重新打開就按下去」（兩顆）、「斷線之後去看別筆再回來」（兩種）、「結果回來時已經在別筆」「只有一行」；spec error-trace-display「不確定有沒有存入時附上追蹤碼」（兩顆、兩種語言；用共用的 `TraceIdLine`，不另寫）；S404 的畫面（兩種、兩種語言：通知在上方、左下角的時間、左欄那一列）、S396 (3) 與 (5) 的畫面（兩種語言：通知「標記已送出」、開下一筆、回到那一筆時的時間）、`annotation-workspace` 改過的「目前那一筆改派給別人」。驗證：上面的指令（等 8.3） [@frontend-developer]
- [x] 8.5 沒存的內容接進頁籤：`PG/use-workspace-unsaved.ts`、`AW/submission/unsaved-dialog.tsx`、`frontend/src/app/app-root.tsx` 與 `account-change.ts`（清掉、請瀏覽器先問）、`router.tsx` 的 `reportsUnsaved`、`AW/answering/item-answering.tsx` 的起始值。先寫失敗的 `frontend/src/app/annotation-workspace-page.unsaved.test.tsx`：`[04-02-S397]`、`[04-02-S398]`（四種、兩種語言）、`[04-02-S403]`、`[04-02-S410]`、「三種都有時」「兩件事分開」「關閉背景的頁籤」「下一個人看不到」「換了帳號就清掉」（有沒存的通知一次、沒有就不通知、寫入還沒回來）、`annotation-answer-controls` 改過的「會清掉的」「不會清掉的」「設定改了就重新開始」「沒有任何寫入」。驗證：上面的指令；既有的 `frontend/src/app/app-root.tabs.test.tsx`、`task-detail-page.settings.test.tsx`、`task-new-page.tabs.test.tsx`、`account-change.test.tsx` 不改就通過（D5；等 8.4） [@frontend-developer]
- [x] 8.6 只能看與兼任的人：把 `readOnly` 與三句說明的先後接進頁面。先寫失敗的 `frontend/src/app/annotation-workspace-page.final.test.tsx`：「改到一半時加上角色」（按下去與切回來兩種）、兩種原因各一次、讀螢幕走到按鈕聽得到那一行、頁籤不算未儲存。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃中」。驗證：上面的指令；`pnpm check:specs`（D8；等 8.5） [@frontend-developer]

## 9. E2E

- [x] 9.1 準備資料：新增 `e2e/shared/annotation-submission.ts`，以真的作答存草稿與送出；`e2e/shared/annotation-workspace-page.ts` 加操作列、確認視窗與說明的操作；角色的加上、停用、移除走產品的成員管理，不直接改資料庫。驗證：每一種各做一次並以端點讀回；`pnpm --filter e2e test:static` [@frontend-developer]
- [x] 9.2 新增 `e2e/annotation/annotation-submission.spec.ts`：`[04-02-S163]`、`[04-02-S164]`、`[04-02-S165]`、`[04-02-S169]`（兩個瀏覽器分頁）、`[04-02-S170]`、`[04-02-S171]`、`[04-02-S172]`、`[04-02-S288]`、`[04-02-S324]`；另走一次八種輸出類型與配對，存草稿、重新整理、送出、再改再送。另用真的儲存與送出重跑前面以準備資料驗過的列，斷言不改：`annotation-list.spec.ts` 的 04-01-S02、S04、S19，`annotation-list-layout.spec.ts` 的 04-01-S33，`annotation-list-access.spec.ts` 查別人姓名與受保護欄位的那一則，`annotation-workspace-open.spec.ts` 的 04-02-S08、S11，`annotation-workspace-return.spec.ts` 的 04-01-S37、S38、S39、S213（issue 的移交清單）。驗證：以自己的埠、`--repeat-each=3` 通過（等 8.6、9.1） [@frontend-developer]
- [x] 9.3 新增 `e2e/annotation/annotation-unsaved-work.spec.ts`：`[04-02-S399]`、`[04-02-S400]`（真的瀏覽器的詢問，停在兩種頁籤）；檢查瀏覽器的儲存空間沒有作答。驗證：同 9.2（等 9.2） [@frontend-developer]
- [x] 9.4 新增 `e2e/annotation/annotation-final-answer.spec.ts`：`[04-02-S412]`（六種角色、兩種語言，文字真的選得起來）、`[04-02-S413]`（四種、兩種語言）。驗證：同 9.2（等 8.6、9.1） [@frontend-developer]
- [x] 9.5 新增 `e2e/annotation/annotation-action-row-layout.spec.ts`：「各種寬度的操作列」；375 寬時理由欄聚焦、錯誤的通知還在，兩顆都按得到；抽屜打開時蓋在操作列上，收起就按得到。驗證：同 9.2；`e2e/annotation/` 全部以自己的埠通過（等 9.4） [@frontend-developer]

## 10. 原型對照與第二次審查

- [x] 10.1 校正 `style-map.json` 的前端 selector，啟動自己的前後端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-submission/style-map.json --frontend <網址>`，除了 ui 兩張例外表沒有其他差異。量不到的照 ui §版面與控制項對照 與 §操作列 的表逐格看，1470 與 390、淺色與深色、中文與英文，含 N11、N12 折成幾行。手機鍵盤彈出時用裝置模擬看，沒有真的手機就記下「沒有驗」。驗證：結束碼與輸出回報 [@frontend-developer]
- [x] 10.2 **第二次審查。** 本機檢查與 CI 同 7.1；主 session 以 `codex exec` 審查群組 8 到 10 的差異，特別看：說「已儲存」時是不是真的寫了、沒存的內容會不會跑到別筆或下一個人、上一輪的內容、晚到的回應、只能看時有沒有漏掉能改的地方、焦點。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High（D9） [@frontend-developer] （同一次審查的六輪之內，最後一輪沒有 blocking finding；CI 見 11.2）

## 11. 整體檢查

- [x] 11.1 併入最新的 `origin/main`，照 D §和其他單的重疊 逐列對齊。本機執行並回報摘要：「後端檢查」、`pnpm api:sync` 零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-02,05-03`、`pnpm exec openspec validate annotation-submission --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/prototype/`、`design/system/tokens/` [@backend-developer] （整套以 PR 1398 的 CI 證明；最後的 head 由主 session 在合併前看）
- [x] 11.2 推上 PR 後，以 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`coverage`、`frontend` 與 E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關 [@backend-developer] （各 job 的結果見 `acceptance.md` §DoD，CI [51460480929](https://github.com/label-suite/label-suite/actions/runs/51460480929)，`879f50227`；最後的 head 由主 session 在合併前看）

## 64 條的主責測試

沒有寫規格編號的是 04-02；＊是只驗一部分的 3 條。

| 在哪裡驗         | task | 檔案                                                                                                          | 編號                                                                           | 條數 |
| :--------------- | :--- | :------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------- | ---: |
| 後端 integration | 4.2  | `IT/test_annotation_writes.py`                                                                                | S110、S118、S291、S317、S326＊、S396＊、S404                                   |    7 |
| 後端 integration | 4.4  | `IT/test_annotation_writes_final.py`                                                                          | S414                                                                           |    1 |
| 後端 integration | 5.2  | `IT/test_annotation_writes_isolation.py`                                                                      | 05-03-S22                                                                      |    1 |
| 前端 unit        | 6.2  | `AC/entity-relation-control.test.tsx`                                                                         | S116、S117、S143、S144、S325、S328                                             |    6 |
| 前端 unit        | 6.4  | `AW/answering/annotation-card.test.tsx`、`AW/submission/bypass-reason.test.tsx`                               | S138、S139、S140、S327、S406                                                   |    5 |
| 前端 unit        | 6.5  | `AW/submission/use-lead-time.test.tsx`                                                                        | S405                                                                           |    1 |
| 前端頁面         | 8.2  | `frontend/src/app/annotation-workspace-page.submission.test.tsx`、`AW/submission/action-row.test.tsx`（S168） | S10、S29、S33、S161、S162、S166、S167、S168＊                                  |    8 |
| 前端頁面         | 8.3  | `frontend/src/app/annotation-workspace-page.blocked.test.tsx`                                                 | S05、S75、S89、S92、S102、S103、S141、S142、S146、S160、S173、S293、S297、S321 |   14 |
| 前端頁面         | 8.4  | `frontend/src/app/annotation-workspace-page.results.test.tsx`                                                 | S401、S407、S408、S415                                                         |    4 |
| 前端頁面         | 8.5  | `frontend/src/app/annotation-workspace-page.unsaved.test.tsx`                                                 | S397、S398、S403、S410                                                         |    4 |
| E2E              | 9.2  | `e2e/annotation/annotation-submission.spec.ts`                                                                | S163、S164、S165、S169、S170、S171、S172、S288、S324                           |    9 |
| E2E              | 9.3  | `e2e/annotation/annotation-unsaved-work.spec.ts`                                                              | S399、S400                                                                     |    2 |
| E2E              | 9.4  | `e2e/annotation/annotation-final-answer.spec.ts`                                                              | S412、S413                                                                     |    2 |

S396、S404 的平台那一半由 4.2 主責並帶編號；畫面那一半只寫 Scenario 名稱：S396 (1)、(2)、(4) 在 8.2「已送出的那一行」，(3)、(5) 與 S404 兩種在 8.4。

剩下的由誰驗：S168 審核員真的看工作區 → #1228；S326 在操作紀錄頁籤上看到 → #1351；S396 操作紀錄的畫面 → #1351、審核單位與審核員不變 → #1327。

## Workflow follow-up

- `acceptance-verifier` 覆蓋 64 條：61 條完整、3 條「部分驗證」。量到的數字與 `coverage` 的實測值貼進 `acceptance.md`；手機瀏覽器重新整理不一定會問、沒有用真的手機看過鍵盤，寫進「沒有查到的」。
- `acceptance-verifier` 把這個已知的限制寫進 `acceptance.md`：某一筆改過沒存，之後在他看別筆時被改派走，而他沒有再打開它，頁籤的未儲存清單仍列著這一筆，直到他放棄。不會存錯任何內容（主 session，2026-12-24 接受）。
- `ops` 更新 `scenario-ledger.json`：61 條結清，含 #1279、#778 移交的那一半；部分的 3 條指向上面的接手單。
- `ops` 在接手的 issue 加移交清單：
  - #1318：`answer_check.py` 的「還不能作答」那一步與它的句子要拿掉；位置多一種「第幾則」；`unsaved-answers.ts` 不必改
  - #1319：`AnswerLockReader` 加審核中與已定稿；打開題目時就說回合已經結束；鎖定的提示蓋過操作列上方那一行；`readOnly` 直接用；S402、S411
  - #1280（重新規劃時要守的）：
    - 說明彈窗開著時，作答控制項、「儲存草稿」「送出標記」與兩個快捷鍵都沒有作用
    - 它的通知用 `AW/workspace-notice.ts`，在畫面上方置中，不蓋住操作列
    - 讀說明的時間不算作答：按下彈窗之前，`use-lead-time.ts` 不開始計
    - S61、S393 以真的作答控制項驗；S315 整條由它驗，含照樣能存能送
    - 沒有確認過說明也不擋送出
  - #1228：S168；上線前已送出、還沒指派審核員的那些；審核草稿要記下看到的版本
  - #1327：第一次送出時的分派接在 `AnnotationWriteService` 寫完歷程之後、commit 之前，同一個交易；找下一筆在 commit 之後，接在它前面就太晚了
  - #1229：送出審核時比對作答的識別與版本；更新審核員的最後活動時不得動到 `updated_at`；S409
  - #1258：把 `service/annotation_writes.py` 登記進讀作答的名單；改派時，名額上已送出的那一筆紀錄也要作廢，不能只作廢草稿，否則接手的人在左欄看到「已送出」，存與送都是 `500`（一個名額只能有一份有效的紀錄）
  - #1351：S326、S396 的畫面。#740：`after_all_submitted` 是送出成立之後的接點，全部送完時至少說一次；最後兩筆同時送出，或全部送完之後同內容再送一次，都會再說，接上去的東西要做到被說很多次也沒有影響。改了再送不說
- `ops` 更新 `docs/specs/` 的 04、05 模組索引裡 04-02、05-03 的實作進度。
- 歸檔前 #1279、#778、#774 要先歸檔；從主規格重新複製本單改過的條文，每份 delta 開頭寫著以哪一張為底。
- PR 本文列出 ui §待維護者確認、§原型沒有的新東西，與 `clarification.md` 的十二題。
