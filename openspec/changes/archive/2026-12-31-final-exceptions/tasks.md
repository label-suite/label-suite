# Tasks

依據：行為看 `specs/`，選擇看 [design.md](./design.md)（下稱 D），做法看 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)（下稱 ac），畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)。

## 怎麼分工

| 線   | 群組   | 只改這些                                                                                                                 | 什麼時候開始                               |
| :--- | :----- | :----------------------------------------------------------------------------------------------------------------------- | :----------------------------------------- |
| 前置 | 1      | 六份常駐文件；契約：`backend/`、`openapi.json`、`frontend/src/api/generated/`；1.6 的 `style-map.json` 與 `ui-design.md` | **#1350 與規格單合併、V1 到 V13 看過之後** |
| 後端 | 2 到 5 | `backend/`、`docs/diagrams/`（`frontend-routes.mdx` 除外）、`scripts/`、`critical-coverage.json` 的後端清單              | 群組 1 之後，依序                          |
|      | 6      | 關卡，不改功能                                                                                                           | 群組 5 之後                                |
| 前端 | 7      | `frontend/src/`（`api/generated/` 除外）、`frontend-routes.mdx`、`critical-coverage.json` 的前端清單                     | 關卡 6.1 通過之後，依序                    |
|      | 8      | 關卡，不改功能                                                                                                           | 群組 7 之後                                |
| 前端 | 9      | `e2e/`、本 change 的 `style-map.json` 與 `ui-design.md` 的例外                                                           | 關卡 8.1 通過之後                          |
|      | 10     | 不改功能，只檢查                                                                                                         | 全部完成後                                 |

一個 worktree，一次一位。群組 7 期間不能有別的單改 `frontend/src/components/`、`lib/`、`app/` 或標記工作區（D9）。

## 共同規則

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`，`EX/` 是 `AW/exception/`，`RV/` 是 `AW/review/`，`RL/` 是 `frontend/src/components/ruling/`，`APP/` 是 `frontend/src/app/`，`PG/` 是 `frontend/src/pages/annotation-annotation-workspace/`
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作；同一個 task 交付兩者。每次提交之後分支上沒有紅的測試
- **編號**：寫在測試標題的開頭（`[04-02-S<n>]`），一個編號只由一則測試主責，見最後的對照表。#1350 標過、這次驗完剩下一半的，把標記移過來，原來的測試留著、只拿掉編號
- **兩輪**：`cd backend && uv run pytest -n 2 <檔案>`，再加 `TEST_DATABASE_URL=postgresql+asyncpg://...` 跑一次（本機 `docker run postgres:16`，用自己的埠），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build && node scripts/check-component-reuse.mjs`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run --maxWorkers=2 <檔案>`
- **審核與標記沒有變**：改到共用檔案的前端 task 另跑 `src/features/annotation` 與 `src/app/annotation-workspace-page*.test.tsx`，既有的斷言一條都不改
- **契約零差異**：`pnpm api:sync` 之後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出
- **E2E 用自己的埠，一次一個檔案**：`E2E_BASE_URL=http://localhost:5350 E2E_API_URL=http://localhost:8350 pnpm --filter e2e exec playwright test --trace=off <檔案>`，先確認沒有人用
- **完整的測試與二十萬列的測試只在 CI 跑；時間只在 GitHub 的主機上量**，本機跑同一份測試的小資料
- **查詢**（#1479、#1350 群組 5 學到的）：逐項問的只看索引上的一列；數整次執行的用完整外部合併，不用 `NOT EXISTS`；已知執行時不另外比對任務。看計畫的測試先清過 PostgreSQL 索引裡刪掉的列，否則小表整張讀會被當成錯
- **同時發生的測試**：兩條真的連線、兩種先後、每一則有時限，等對方真的卡住才往下，不用睡
- 讀內容的檔案寫好的那個 task 就加進 `critical-coverage.json` 的 `answer-isolation`；假資料的記號用 `CANARY-` 開頭

## 1. 前置與契約

- [x] 1.1 #1350 合併並封存之後併入最新的 `origin/main`，逐項確認；**不同就停下回報，不自己轉接**：(1) `openspec/specs/` 有 `final-answer` 與 `review-arbitration`，`pnpm exec openspec validate final-exceptions --strict` 沒有任何提示，每一份 MODIFIED 只差本單改的字；(2) 規格頁自 `a97666dbc` 之後沒有再改到本單的條文，52 條的編號與名稱仍和最後的對照表相同（2026-12-30 已逐條對過）；(3) V1 到 V13 維護者 2026-12-30 看過並同意；(4) `ClosingActionRunner.run` 的 `replay` 在問執行之前、`lock_for_review`、`touch_membership`、`UnitRulingReader`、`RulingRepository.settle`、`RulingCounts.open_exceptions`、`final_answer`、`misfits`、`_check_rulings`、`RecordedStandings` 的簽名；(5) 端點 99 個、`cd backend && uv run alembic heads` 只有 `c4a7e19d5b83` 或說明多了什麼；(6) #1258 仍排在本單之後，03-03-S253 的標記進度由它驗；(7) #1350 群組 9 有沒有留下 `e2e/shared/annotation-arbitration.ts`。結果寫進 issue #1517 [@backend-developer]
- [x] 1.2 規劃資料表：`docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json` 的 `annotation_exception_resolution` 照 sd §資料模型異動 改小，標為規劃；`data-field-inventory.mdx` 的欄數一起對。驗證：`pnpm check:er`；`pnpm check:specs`（等 1.1） [@dba]
- [x] 1.3 規劃後端的三份：`docs/diagrams/architecture/backend-modules.mdx`、`error-codes.mdx`（四個 `EXCEPTION_*`）、`endpoint-authorization.mdx`（四列與 `getReviewGuidelineFile`），標為規劃。驗證：`pnpm check:specs`（等 1.2） [@backend-developer]
- [x] 1.4 規劃 `docs/diagrams/architecture/frontend-routes.mdx`（ui §常駐文件異動），標為規劃。驗證：`pnpm check:specs`（等 1.3） [@frontend-developer]
- [x] 1.5 端點、欄位與案例：`TK/schemas/exceptions.py`、`TK/router/exceptions.py`（授權之後才讀 body，上限 5 MiB）、`TK/errors.py` 的四個碼與兩種語言的訊息，service 先只丟 `NotFoundError`；`frontend/nginx.conf` 的 6m 路徑加 `exception-resolution`。`BT/contracts/final_answer_cases.json` 加排除與自訂的案例：每一種形狀各一、S356、S372 三種、自訂的關係用到後來不在的實體、排除之後實體變成「無法判定」；**原有的案例不改**。另新增 `BT/contracts/custom_answer_cases.json`：sd §每一項目前的結果 那張表的每一種形狀各有收與不收的，含實體是「無法判定」而自訂關係不合法、兩端的三種情形、沒有位置的實體、項目對與對話串、只有關係的任務。先寫失敗的 `BT/unit/task/test_exception_schemas.py`（欄位名單、500 字、`customAnswer` 恰好在自訂時有值）、`BT/unit/task/test_annotation_errors.py`、`BT/unit/task/test_final_answer_cases.py`（少一種形狀就失敗，兩份案例都看）、`IT/test_exception_access.py`（`401`、`403`、`404`、`413`、`422` 的形狀）；四個端點登記進 `BT/support/leak_calls.py`。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致，端點 103 個，四個 operationId 和 ac 相同。驗證：以上兩輪；契約零差異；「後端檢查」；「前端檢查」（ac；等 1.4） [@backend-developer]
- [x] 1.6 量原型：對合併後的 `design/prototype/` 跑 `node scripts/compare-prototype-impl.mjs <map> --prototype-only`，產出本 change 的 `style-map.json`（左欄、例外卡、四種處置三種狀態、彙整、定稿卡排除的那一列），在 `ui-design.md` 補重現網址、固定屬性組與例外；selector 先寫 ui §元件樹 的 `data-testid`。沒有依據的差異停下回報，不自己寫成例外。驗證：結束碼 0；`pnpm check:specs`（等 1.5；群組 7 開始之前完成） [@frontend-developer]

## 2. 遷移

- [x] 2.1 新增 Alembic revision，接在當時唯一的 head 之後：`annotation_exception_resolution`、約束、索引、兩種資料庫只能追加的觸發器；不動別的表；中斷後可以重跑；有任何收尾時拒絕降版。`TK/models/exceptions.py`。先寫失敗的 `BT/integration/test_exception_migration.py`：「升到最新後擋得住不合的收尾」「有收尾時拒絕降版」、中斷後重跑、存著的定義和 model 建出來的相同；`IT/test_exception_append_only.py`；刪除任務與帳號時既有的保留規則照樣成立（`BT/integration/account/` 裡列舉資料表的測試）。依實作校正資料表字典與 ER，標記已落地與 Alembic revision。驗證：以上與 `BT/integration/test_migrations.py`、`BT/unit/test_check_constraints_match_migrations.py` 兩輪；`pnpm check:er`；`pnpm check:specs`；「後端檢查」（D2；等 1.6） [@dba]

## 3. 後端：規則與讀取

- [x] 3.1 最後的答案加兩種結果：`TK/final_answer.py`；自訂答案的檢查：`TK/custom_answer.py`（單獨檢查、`connects`、給過他的實體；sd E8、E11）。先寫失敗的 `BT/unit/task/test_custom_answer.py`：跑完整份 `custom_answer_cases.json`、五百項的單位只走一遍不逐次重播、「控制項填不出來的都不收」平台那一半。先寫失敗的 `BT/unit/task/test_final_answer.py`：跑完整份案例檔、「收尾之後每一種形狀都組得出來」、排除的優先於「無法判定」、「自訂的關係看給他選的實體」、只有實體整個類型被排除時關係是沒有、給他選的實體不含還開著的、虛構的輸出類型。沒有收尾時和之前逐字相同（原有的案例與斷言不改）。驗證：兩檔與 `test_final_answer_cases.py`；`BT/unit/task/test_answer_check*.py`（不改）；「後端檢查」（D1；sd §每一項目前的結果；等 2.1） [@backend-developer]
- [x] 3.2 收尾的讀寫處與數字：`TK/repository/exceptions.py`；`TK/repository/rulings.py` 的 `RulingCounts` 扣掉收尾過的；`TK/service/unit_rulings.py` 讀收尾，算得到第幾次。先寫失敗的 `IT/test_exception_numbers.py`：`[03-03-S188]`、`[03-03-S199]`、`[03-03-S205]`、`[03-03-S253]`（標記進度的端點由 #1258 驗）、「收尾一次少一項」（自訂取代已定案的不多減）、被排除的名額不算、全部收尾之後別的爭議還在時是 0。收尾先由測試直接寫入資料列，4.1 之後改用真的端點。編號從 `IT/test_arbitration_numbers.py` 移過來。驗證：以上、`IT/test_arbitration_numbers.py`、`test_round_completion.py` 兩輪；「後端檢查」（sd §數字；等 3.1） [@backend-developer]
- [x] 3.3 外框、清單與一項：`TK/service/exception_viewer.py`、`exception_items.py`。先寫失敗的 `IT/test_exception_items.py`：`[04-02-S313]`（從原來的測試移過來）、「清單和數字永遠相同」「清單說得出是哪一項」「每一項的欄位恰好是列出的」「只有關係的任務給資料集的實體」（經 `prefills_of` 與 `shown_ends`，和 `getAnnotationWorkspaceItem` 給標記員的預填比對；受保護的欄位帶記號）、姓名同名加短碼與已刪除的帳號、摘要取不到、位置與第一項；`IT/test_exception_access.py`：「自己還沒送出標記的專案負責人什麼都沒有」讀的一半，與「每一種人處置一次」讀的一半。`TK/service/` 讀說明檔案的資格加專案負責人（Q2），只給這次執行釘住的版本，先在它現有的測試加失敗的一則。驗證：以上兩輪；「後端檢查」（ac；等 3.2） [@backend-developer]

## 4. 後端：確認處置

- [x] 4.1 確認處置：`TK/service/exception_resolution.py`；`TK/service/history_writer.py` 的快照照 delta 改（一次確認、每種輸出類型至多一份；只准空的被排除類型）。先寫失敗的 `IT/test_exception_resolution.py`：`[04-02-S251]`（delta 的「採審核員的無法裁決也不回填原答案」是它的 (2)）、`[04-02-S256]`、`[04-02-S259]`、「自訂答案單獨檢查不看別的類型」「關係的兩端要是給過他的實體」、`[04-02-S269]`、`[04-02-S356]`、`[04-02-S362]`、`[04-02-S371]`、`[04-02-S479]`、`[04-02-S485]`（存下來的那一半）、`[04-02-S487]`、「採用的答案合不起來時平台也擋」「收尾途中失敗時什麼都不留」「收尾定稿時恰存一份」「有一項排除時其餘收尾後仍會定稿」平台那一半、「先同一個單位再照順序」、「結案五條都滿足才完成」（`[03-03-S202]`，寫在 `IT/test_exception_numbers.py`）；`BT/unit/task/test_history_write_checks.py`、`IT/test_history_writer.py`：「一次處置每種輸出類型只存一份快照」；`IT/test_exception_access.py` 的確認那一半；`IT/test_closing_action_task_time.py` 加一則。驗證：以上兩輪；`BT/lint/test_closing_actions.py`、`test_history_access.py`；「後端檢查」（sd §確認處置；等 3.3） [@backend-developer]
- [x] 4.2 重送與變動：`exception_resolution.py` 的 `replay`，在問執行之前分出重送、已收尾、實體變了。先寫失敗的 `IT/test_exception_replay.py`：`[04-02-S358]`（`assert_last_action_replays`，試標與正式標記）、「中間有別人的處置時重送仍認得」（鎖之前與鎖之後各查一次；摘要不在回應與紀錄檔）、「兩種變動分得開」「看過再確認就成立」、送來比現在還大的次數時當成有變動。驗證：以上兩輪；「後端檢查」（D3、D4；等 4.1） [@backend-developer]
- [x] 4.3 仲裁的重送從票算：`TK/service/arbitration.py` 兩處用到 `_state(unit)` 的重送改成由那幾張票算的一個函式，#1259 接著用。單獨提交。先寫失敗的 `IT/test_arbitration_replay.py`：「例外收尾之後重送裁定仍是第一次的結果」（以 4.1 的真的端點收尾；鎖之前找到與鎖住任務之後才找到各一次）。既有的斷言不改。驗證：該檔、`IT/test_arbitration.py`、`test_arbitration_round_end.py` 兩輪；「後端檢查」（sd §仲裁的重送；等 4.2） [@backend-developer]
- [x] 4.4 審核員那一側：`TK/service/ruling_data.py`、`sent_review.py`、`TK/conflict_chain.py`。先寫失敗的 `BT/unit/task/test_conflict_chain.py` 與 `IT/test_exception_final_card.py`：「收尾一部分之後少一項」（三種人）、「收尾的定稿卡寫出依據」平台那一半、「責任鏈接上例外收尾」、路線、沒有處置的理由、只有審核員那一側有而沒被採用的項照舊不說、自訂取代別人先前沒被採用的值時不多說。驗證：以上、`IT/test_arbitration_final_card.py`、`test_arbitration_read.py` 兩輪，斷言不改；重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致，契約零差異；「後端檢查」（ac；等 4.3） [@backend-developer]

## 5. 後端：證明、量測與文件

- [x] 5.1 同時發生與回合：`IT/test_exception_race.py`：「兩位專案負責人真的同時確認」五組、「拒絕不必等別人的處置」；`IT/test_exception_round_end.py`：「例外讓回合結束」（`assert_two_last_actions_complete_once`、`assert_review_counts_hold`，最後一項是排除也一次），先到的讓回合結束時後到的原因。驗證：兩輪各連跑 10 次；四種改法試過會紅、不提交、寫在 PR：重送改回只看下一次、分出原因移到問執行之後、鎖住之後不再問自己還欠的標記、`batch_no` 在鎖之前取；「後端檢查」（sd §同時發生；等 4.4） [@backend-developer]
- [x] 5.2 誰看得到與看不出來：`TK/service/review_facts.py` 的 `RecordedStandings` 給專案負責人 `rules`；先寫失敗的 `IT/test_history_reader_exception.py`（有開著的例外項時有、收完就沒有；標記員試標結束前後）與 `IT/test_exception_isolation.py`：「標記員在試標看不出處置」「處置的理由只有專案負責人看得到」、常駐的反例，兩種語言，本文、標頭與紀錄檔。`BT/support/leak_scan.py` 預設拒絕任何讀收尾的句子，只放行列出的整句，先在 `BT/unit/test_leak_scan_rules.py` 寫失敗的反例；`BT/support/leak_scene.py` 多一個真的收尾過。驗證：以上、`BT/integration/test_dataset_leak_scan.py`、`IT/test_arbitration_isolation.py`、`test_history_reader*.py` 兩輪；「後端檢查」（等 5.1） [@backend-developer]
- [x] 5.3 靜態檢查、虛構的輸出類型與前一版：`BT/lint/test_review_readers.py` 加「讀例外收尾只有列出的地方」的六種樣本；`BT/lint/test_answering_no_type_names.py` 加新的檔案；先寫失敗的 `IT/test_exception_new_output_type.py`（四種處置不必改程式）與 `IT/test_exception_previous_version.py`：「前一版的程式讀得了收尾過的資料」（以前一版的句子，不經這一版的 repository）。`critical-coverage.json` 加 `exceptions.py`、`exception_items.py`、`exception_resolution.py`、`exception_viewer.py`。註明留給 #1517 的說明與準備資料清掉。驗證：以上兩輪；`BT/lint/test_answer_isolation_paths.py`；`git grep -n '#1517' backend` 沒有過時的；「後端檢查」（D §Migration Plan；等 5.2） [@backend-developer]
- [x] 5.4 **量**。先寫失敗的 `IT/test_exception_volume.py`：「無關的單位變多時不多查例外」，以 `BT/support/query_plans.py` 看四種時候（剛建好沒有統計、只有幾十列、別的任務有很多、留用的計畫）。`BT/support/large_rulings.py`、`volume_cases.py` 與 `scripts/measure-annotation-reads.mjs` 加「例外」：sd §花多少 的各列；先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷。**在 GitHub 的主機上**兩種資料庫各三次、取最高。驗證：該檔兩輪；`node --test scripts/tests/measure-annotation-reads.test.mjs`；「二十萬筆的處置都在上限內」結束碼 0，數字與拿著任務的鎖多久寫進 PR 與 sd。**任何一次超過上限就停下回報**，不自己加索引（等 5.3） [@backend-developer]
- [x] 5.5 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉「規劃」；`CHANGELOG.md` 加例外處置一條，「不要發版」改成等 #1259，升版事項寫有收尾之後不能降版與退回前一版時會看到什麼。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；契約零差異；`BT/integration/test_exported_document.py`；「後端檢查」（等 5.4） [@backend-developer]

## 6. 關卡：後端審查

- [x] 6.1 併入最新的 `origin/main`，跑「後端檢查」、契約零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`，`coverage` job 的 `answer-isolation` 不低於 90%。再由主 session 以 `codex exec` 審查，特別看：拒絕有沒有先等鎖、有沒有先說出不該說的；「那時」與「現在」會不會算錯而寫進他沒看過的；自訂有沒有動到別的輸出類型；有沒有收不掉的項或定不了稿的單位；數字有沒有多減；回滾之後前一版寫不寫得壞；放寬快照之後誰漏帶；標記員看不看得出來。Critical 與 High 修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前前端不開始**。結果：Codex 兩輪，沒有未解決的 Critical 或 High；CI 在 `74b468621` 除了 `hooks (macos-latest)` 都是 `success`，那一個沒有排到主機而取消 [@backend-developer]

## 7. 前端

- [x] 7.1 **共用層**：`frontend/src/lib/final-answer.ts` 加排除與自訂；`frontend/src/lib/annotation-address.ts` 加例外處置的網址，標記清單仍只認兩種角色；`RL/ruling-reason.tsx` 的提示字由呼叫的人給；`AW/sample-navigation.tsx` 的兩個字由呼叫的人給，不給時不變（`AW/sample-navigation.test.tsx`）；`RL/ruled-rows.tsx` 接排除與自訂；語言檔 `frontend/src/lib/i18n/locales/{zh-TW,en}/`。先寫失敗的 `frontend/src/lib/final-answer.test.ts`（跑完整份案例檔，「例外的預覽和平台相同」）、`frontend/src/lib/annotation-address.test.ts`、`RL/ruled-rows.test.tsx`。元件展示頁 `frontend/src/pages/dev-gallery/ruling-section.tsx` 跟著改。驗證：以上、`src/lib/i18n`、「審核與標記沒有變」；暫時改掉一邊的規則會紅，不提交；「前端檢查」（D1、D7；等 6.1） [@frontend-developer]
- [x] 7.2 外殼與左欄：`PG/exception-workspace.tsx`、`PG/annotation-workspace-page.tsx`、`EX/exception-view.tsx`、`exception-column.tsx`、`exception-reads.ts`、`use-exceptions.ts`、`AW/workspace-breadcrumb.tsx`；右欄沿用（Q2）。先寫失敗的 `APP/annotation-workspace-page.exception.test.tsx`：`[04-02-S17]`、`[04-02-S18]`、`[04-02-S266]`、`[04-02-S267]`（兩種語言）、`[04-02-S271]`、`[04-02-S486]`、`[04-02-S492]`、`[04-02-S493]`（都兩種語言）、`Alt + ←`、`Alt + →` 而「確認處置」沒有快捷鍵、讀不到與重試、不是專案負責人。頁籤與審核的並存、小標籤「例外處置」。驗證：以上、「審核與標記沒有變」、`src/features/app-shell`；「前端檢查」（ui §例外處置；等 7.1） [@frontend-developer]
- [x] 7.3 例外卡：`EX/exception-card.tsx`、`dispute-sides.tsx`、`exception-summary.tsx`。先寫失敗的 `EX/exception-card.test.tsx`：`[04-02-S260]`、`[04-02-S262]`、`[04-02-S263]`、`[04-02-S264]`、`[04-02-S265]`、`[04-02-S268]`、`[04-02-S429]`、`[04-02-S480]`、`[04-02-S483]`（都兩種語言），「還有幾項寫在卡上」、`APP/annotation-workspace-page.exception.test.tsx` 加 `[04-02-S489]`（左欄與卡片一起，兩種語言）、會不列入的關係隨選擇寫出，四顆處置有名稱、按下的狀態與選中的顏色，排除看得出不同。驗證：以上；「前端檢查」（ui §中間；等 7.2） [@frontend-developer]
- [x] 7.4 自訂答案：`EX/custom-answer.tsx`、`EX/custom-check.ts`（送出前的檢查，跑同一份 `custom_answer_cases.json`）；`AW/answering/control-adapters.tsx` 的 `RelationAnswer` 收平台給的實體而不列清單，標記員與審核員的畫面不變；沿用 `AW/answering/output-controls.tsx` 與 `frontend/src/components/answer-controls/`。先寫失敗的 `EX/custom-answer.test.tsx`：`[04-02-S257]`、`[04-02-S258]`（每一種輸出類型）、`[04-02-S361]`、`[04-02-S370]`、`[04-02-S478]`（都兩種語言）、`[04-02-S490]`（三種、兩種語言）、「沒有東西可以先處置時不叫他先處置實體」「只有關係的任務拉得出關係」會不列入的那一筆標在自己的列而定稿值不含它、`EX/use-steady-choices.ts`（補多少、哪一頭留空，元件測試只驗算出來的數）、換到別的處置再換回來填的還在、虛構的輸出類型。驗證：以上、`frontend/src/components/answer-controls` 的測試（不改）；「前端檢查」（ui §中間；等 7.3） [@frontend-developer]
- [x] 7.5 確認與去向：`EX/send-resolution.ts`、`use-exception-submit.ts`。先寫失敗的 `EX/send-resolution.test.ts`（ac 的錯誤表各列、衝突而沒有變時自動再送一次、內容沒有出現在主控台）與 `APP/annotation-workspace-page.exception-confirm.test.tsx`：`[04-02-S261]`、`[04-02-S270]`、`[04-02-S357]`、`[04-02-S473]`、`[04-02-S491]`（各兩種、兩種語言）、`[04-02-S488]`、沒有收到回應、剩下的都是自己還沒送出的、連按只送一次、結果回來時已經換到別的項。驗證：以上、「審核與標記沒有變」；「前端檢查」（ui §寫入的結果；等 7.4） [@frontend-developer]
- [x] 7.6 沒確認的處置：`EX/unsaved-exceptions.ts`；`PG/use-workspace-unsaved.ts` 的關閉視窗多收它，列名與順序的規則同一份。先寫失敗的 `EX/unsaved-exceptions.test.ts`（換任務、登出、換帳號、那一項被別人收尾）與 `APP/annotation-workspace-page.exception-unsaved.test.tsx`：`[04-02-S476]`、`[04-02-S477]`（兩種語言；兩個編號從 `annotation-workspace-page.review-unsaved.test.tsx` 移過來）、網址與瀏覽器的儲存空間沒有內容。驗證：以上，既有的斷言不改；「前端檢查」（等 7.5） [@frontend-developer]
- [x] 7.7 審核員那一側與沒有入口：`RV/final-card.tsx`、`conflict-chain.tsx`、`review-route.ts`、`RV/arbitration/ruling-results.tsx`。先寫失敗的 `RV/final-card.test.tsx`：`[04-02-S372]`（三種、兩種語言）、「收尾的定稿卡寫出依據」「責任鏈接上例外收尾」；`RV/arbitration/ruled-card.test.tsx` 加「收尾一部分之後少一項」；`RV/review-flow-sheet.test.tsx` 加例外那一條路。`APP/exception-links.test.tsx`：「任何頁面都沒有連結」，註明由 #1259 拿掉。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉「規劃」；`critical-coverage.json` 的前端清單補新的檔案。驗證：以上；`git grep -n '#1517' frontend/src` 沒有過時的；`pnpm check:specs`；「前端檢查」（ui §審核員那一側；D8；等 7.6） [@frontend-developer]

## 8. 關卡：前端審查

- [x] 8.1 併入最新的 `origin/main`，「前端檢查」、契約零差異、`pnpm check:specs`；CI 全部 `success`。主 session 以 `codex exec` 審查群組 7，特別看：最後一項、剩下的都是自己還沒送出的、被別人處置掉時，選的與理由留下什麼、丟掉什麼；結果回來時換了項；預覽和平台會不會不同；自訂有沒有帶入別人的答案；網址、儲存空間與主控台有沒有內容；有沒有任何連結。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 9**。結果（2026-12-30）：Codex 讀了前端四輪，沒有未解決的 Critical 或 High；最後一次推送的 CI 還沒有結果，由 10.2 證明 [@frontend-developer]

## 9. E2E 與原型對照

- [x] 9.1 `e2e/shared/annotation-exception.ts`：「留下一個例外項」「處置一項」，走真的端點或畫面。新增 `e2e/annotation/annotation-exception.spec.ts`：以網址進來、採用、正式標記的自訂（一般、關係、只有關係的任務）、排除、兩個瀏覽器的兩位專案負責人（兩種變動）、最後一項回任務詳情、`[04-02-S494]`、`[04-02-S495]`（三種；四顆處置真的量位置）、「選自訂答案時畫面不跳」、「三種寬度都處置得完」「只用鍵盤處置」、標記員在另一個瀏覽器看不出來、審核員看到定稿卡。驗證：以自己的埠、`--repeat-each=3`；`pnpm --filter e2e test:static`（等 8.1） [@frontend-developer]
- [x] 9.2 另一半的路：新增 `e2e/task-management/trial-to-official-exception.spec.ts`，和 #1350 的 `trial-to-official.spec.ts` 相同而試標與正式標記各有一項經例外池收尾：回合自己結束（重跑 03-03-S197）、標記完成先被擋再成立。全程只用畫面與真的端點。驗證：`--repeat-each=3`；檔案裡沒有用到 `task_db.py` 的狀態指令；一段超過 CI 的時限就停下回報（等 9.1） [@frontend-developer]
- [x] 9.3 校正 1.6 的 `style-map.json` 的前端 selector、網址與步驟；啟動自己的前後端跑 `node scripts/compare-prototype-impl.mjs openspec/changes/final-exceptions/style-map.json --frontend <網址>`，除了例外表沒有其他差異；量不到的照 ui §版面與控制項對照 逐條看，375、768、1024、1470，淺色與深色、中文與英文，V1 到 V13 逐張和維護者看過的圖比。沒有依據的差異停下回報。驗證：結束碼 0，回報輸出（等 9.2） [@frontend-developer]

## 10. 最後核對

- [x] 10.1 併入最新的 `origin/main`，照 D §和其他單的重疊 逐列對齊；MODIFIED 的條文和主規格逐條比。本機執行並回報摘要：「後端檢查」、契約零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-02,03-03`、`pnpm exec openspec validate final-exceptions --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`（模組索引的實作進度除外：`04-annotation`、`03-task-management`）、`design/prototype/`、`design/system/tokens/`。群組 9 的改動交主 session 以 `codex exec` 看過（等 9.3）（2026-12-31：其餘由驗收跑過，見 `acceptance.md` §DoD） [@backend-developer]
- [ ] 10.2 以 PR 的 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`coverage`、`frontend`、E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關（等 10.1）（歸檔後的提交由 PR #1534 的 CI 確認，未全部通過不合併） [@backend-developer]

## 52 條的主責測試

沒有寫規格編號的是 04-02；△ 是只驗一部分的，另一半見後面。

| 在哪裡驗 | task     | 檔案                                                       | 編號                                                           | 條數 |
| :------- | :------- | :--------------------------------------------------------- | :------------------------------------------------------------- | ---: |
| 後端     | 3.2、4.1 | `IT/test_exception_numbers.py`                             | 03-03-S188、03-03-S199、03-03-S202、03-03-S205、03-03-S253△    |    5 |
| 後端     | 3.3      | `IT/test_exception_items.py`                               | S313                                                           |    1 |
| 後端     | 4.1      | `IT/test_exception_resolution.py`                          | S251、S256、S259、S269、S356△、S362△、S371、S479、S485△、S487△ |   10 |
| 後端     | 4.2      | `IT/test_exception_replay.py`                              | S358△                                                          |    1 |
| 前端     | 7.2、7.3 | `APP/annotation-workspace-page.exception.test.tsx`         | S17、S18△、S266、S267、S271、S486△、S489、S492、S493           |    9 |
| 前端     | 7.3      | `EX/exception-card.test.tsx`                               | S260、S262、S263、S264、S265、S268△、S429、S480、S483          |    9 |
| 前端     | 7.4      | `EX/custom-answer.test.tsx`                                | S257、S258、S361、S370、S478、S490                             |    6 |
| 前端     | 7.5      | `APP/annotation-workspace-page.exception-confirm.test.tsx` | S261、S270△、S357、S473、S488、S491                            |    6 |
| 前端     | 7.6      | `APP/annotation-workspace-page.exception-unsaved.test.tsx` | S476、S477                                                     |    2 |
| 前端     | 7.7      | `RV/final-card.test.tsx`                                   | S372                                                           |    1 |
| E2E      | 9.1      | `e2e/annotation/annotation-exception.spec.ts`              | S494、S495                                                     |    2 |
| 合計     |          |                                                            |                                                                |   52 |

另一半：S18、S270、S486 看得到那一塊與「已清空」，S268 負責人裁定的兩種寫法 → #1259；S356、S358、S362、S485、S487 在操作紀錄頁籤上看到的 → #1351；03-03-S253 的標記進度 → #1258。

重跑不計數：03-03-S197（9.2）、04-02-S481（7.7）。
