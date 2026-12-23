# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)。

## 怎麼分工

| 線   | 群組     | 只改這些                                                                                                               | 什麼時候開始                        |
| :--- | :------- | :--------------------------------------------------------------------------------------------------------------------- | :---------------------------------- |
| 後端 | 2 到 5   | `backend/`、`docs/`（`frontend-routes.mdx` 除外）、`frontend/src/api/generated/`、`scripts/`、`critical-coverage.json` | 群組 1 之後，依序                   |
| 前端 | 6        | `frontend/src/`（`api/generated/` 除外）、`design/system/components/`、`design/system/MASTER.md`                       | 群組 1 之後，和 2 到 5 同時         |
|      | 7        | 關卡，不改功能                                                                                                         | 2 到 6 都完成之後                   |
| 前端 | 8、9、10 | 同 6，加 `e2e/`、`frontend-routes.mdx` 與本 change 的 `style-map.json`                                                 | 關卡 7.1 通過、#1287 合併之後，依序 |
|      | 11       | 不改功能，只檢查                                                                                                       | 全部完成後                          |

可以同時做的只有：群組 2 到 5 和 6；群組 6 的三個 task 彼此；8.2 和 8.3。其餘依序。兩條線在同一個 worktree：各自以路徑 `git add`，不同時提交。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`AL/` 是 `frontend/src/features/annotation/annotation-list/`，`C/` 是 `frontend/src/components/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/`，字面照 ui §字面
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **編號**：寫在測試標題的開頭（`[04-01-S<n>]`），一個編號只標在一則主責測試，見最後的對照表。補充的測試只寫 Scenario 名稱
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run <檔案>`。`pnpm --filter frontend test -- <檔案>` 會忽略檔名、跑完全部
- **重新產生契約**：`pnpm api:sync`，再逐欄和 `api-contract.md` 核對
- 本機只跑 task 列出的檔案，全部的測試由 PR 的 CI 證明（11.2）。每個群組完成、檢查通過才提交；提交後分支上沒有紅的測試
- 假資料要一眼看得出是假的，記號用 `CANARY-` 開頭。不在 worktree 建置文件站，文件只跑 `pnpm check:specs`

## 1. 認領時核對

- [x] 1.1 併入 `origin/main`。後端（群組 2 到 5）與 6 不等別的單就能開始；#1287 只擋群組 8 起的頁面。這條分支帶著 #1294（PR #1298）的規格頁改動，它要在 7.1 之前先合併，不然本單的 PR 會帶著規格頁。規劃時已逐項核對規格頁與已合併的程式（D §規格頁的比對、sd §和已合併的程式核對），這裡只看那之後的差異：規格 04-01、05-03、07-01 有沒有再改到 72 列；`BT/support/bound_dataset.py` 的 `write_dataset(sealed=False)`、`BT/support/leak_calls.py`、`TrialRoundRepository.current_cycle` 的 `latest_round.run_id` 與 `official_run_id`、`RunProgressRepository.slot_counts`、`e2e/shared/task_db.py` 的 `submit-work --task --count` 與 `finish-round` 是否還在；#1200 有沒有先合併（看 `backend/app/modules/dataset/repository/public_contents.py` 在不在），2.2 與 4.3 照它走。結果寫進 #773，有不同就停下回報；在 #1258 的 issue 留言「共用部分由 #773 先建」。驗證：核對結果在 #773；`pnpm check:specs`、`pnpm check:er`、`pnpm exec openspec validate annotation-list-shell --strict` 通過，而且沒有「Archive would refuse」（D1） [@backend-developer]
- [x] 1.2 核對前端：ui §元件樹 每一個「沿用」的檔案都在；要搬的是 `features/task-management/task-list/` 的 `output-type-tags.tsx`、`run-stage-badge.tsx` 與 `task-detail/members/member-role-badge.tsx`；`frontend/src/lib/route-paths.ts` 的 `ANNOTATION_LIST_PATH`、`annotationEntryHref`；主規格 `component-gallery` 那一條和本單的 delta 從同一份改起。有不同就停下回報。驗證：結果補進同一則核對表 [@frontend-developer]

## 2. 後端：共用部分

- [x] 2.1 作業狀態：新增 `TK/repository/slot_states.py` 與 `BT/integration/task/test_slot_states.py`，照 sd §共用部分由本單建「名額狀態」：`SlotState` 的五個值依判定順序是 `excluded`、`submitted`、`unassigned`、`draft`、`pending`；`slot_state()` 是一個 `CASE`，`join_slot_state(statement)` 加兩個 `LEFT JOIN`；`GROUP BY` 用標籤名稱。不改 #1147 的 `TK/repository/run_progress.py`。先寫失敗的測試：排除、受派者、沒有紀錄／草稿／已提交／作廢的全部組合各一例，合計和 `slot_counts` 相等，不選作答內容；不標 03-03 的編號。驗證：該檔兩輪通過 [@backend-developer]
- [x] 2.2 樣本編號（sd §共用部分由本單建）：建 `backend/app/modules/dataset/` 的 `service/public_values.py`、`repository/public_items.py`、`service/public_columns.py`、`repository/public_columns.py`，由 `service/__init__.py` 匯出 `public_values`、`NumberText` 與 `is_public_in_every_record`；`public_values` 讀 `public_payload` 的原文、在 Python 只留點名的欄位，數字留成檔案裡的寫法（`NumberText`）；`TK/item_summary.py` 的 `RunItem`（`item_id: UUID`、從 1 起算的 `position: int`）與 `sample_label`；`TK/service/item_texts.py` 的 `ItemTextReader.labels(config, version_id, items)`。不建摘要。**讀分類不得直接用 `->`**：受保護欄位的名稱含 `U+0000` 或單獨的代理字元時，PostgreSQL 會失敗，錯誤還會引出那些名稱。#1200 沒有先合併：把它在 `5e06d0037` 加進 `repository/json_text.py` 的 `json_member_as_text`、`read_member_text` 與 `MemberKey` 一字不改帶過來，連同它在 `BT/integration/dataset/test_public_contents.py` 的 `AWKWARD` 名稱與 `test_the_statement_takes_the_public_member_only`（放進 `test_public_columns.py`；那一則經 #1200 的 repository 送查詢，改由本單的送，斷言不改）。#1200 已先合併：改用它的 `PublicContentRepository.batches`，不另寫查詢。`backend/pyproject.toml` 加一條 `ignore_imports` 與註解（含 `#773` 與 `D12`），`BT/unit/import_tree.py` 的樣本樹與 `BT/unit/test_contract_exemptions.py` 的預期清單各加這一條。先寫失敗的 `BT/unit/task/test_item_summary.py`、`BT/integration/dataset/test_public_columns.py`、`BT/integration/dataset/test_public_values.py`：一個檔案受保護、一筆沒有值、空字串、只有空白、`null`、陣列與物件、數字與布林、零筆的檔案、別的欄位含 `U+0000`、受保護欄位的**名稱**含 `U+0000`、另一個含單獨的代理字元，其餘名稱照 `AWKWARD`（兩種資料庫都答得出來；讓那一句失敗一次，例外與紀錄檔都沒有任何欄位名稱）、`id` 是 `1.10` 的仍是 `1.10`、5,000 位的整數是前 200 位加「…」、巢狀裡的數字也不改寫、200 與 201 個碼位、第二次問不再看過每一筆、草稿不記、記住的最多 1,024、點名受保護的欄位也沒有值。驗證：三個檔兩輪、`cd backend && uv run pytest tests/unit/test_module_independence_exemption.py tests/unit/test_contract_exemptions.py`、「後端檢查」通過（等 2.1；D1） [@backend-developer]

## 3. 後端：作用角色與契約

- [x] 3.1 作用角色：新增 `backend/app/core/authz_paths.py`（由 `authz.py` 搬出，行為不變）與 `backend/app/core/authz_acting.py` 的 `require_acting_permission`；同一次把這兩個檔加進 `critical-coverage.json` 的 `authorization`，搬出去的程式才仍受 90% 分支覆蓋的門檻。先寫失敗的 `BT/unit/test_authorizer_acting.py` 與 `BT/integration/test_authz_acting.py`（用 `BT/authz_probe.py` 的路由）：spec permission-authorization「每種作用角色用自己的權限鍵」「不在對照裡的角色」「權限關掉而且看不到」「權限開著但看不到」，另驗空的對照載入時就失敗、`visible` 的其他例外是 `500`。既有的 `test_authorizer_*.py`、`test_authz_task*.py` 一條斷言都不改。驗證：以上兩輪、`node --test scripts/tests/check-critical-coverage.test.mjs`；兩個檔的分支覆蓋由 7.1 的 CI `coverage` job 證明；「後端檢查」通過（D2） [@backend-developer]
- [x] 3.2 三個端點的契約：`TK/schemas/annotation_list.py`、`TK/router/annotation_list.py`、`TK/router/common.py` 的 `ACTING_GRANT`、`TK/service/conditions.py` 的 `TaskPublishedCondition`、`TK/repository/annotation_tasks.py` 的 `is_published`；`service/annotation_tasks.py`、`service/annotation_items.py` 的方法先丟 `NotImplementedError`。先寫失敗的 `BT/integration/task/test_annotation_list_authz.py`：spec annotation-list-access「四種看不到的回應相同」「專案負責人與不認得的作用角色」「從沒發布過而權限也被關掉」「沒有登入」「看不到的任務先於形狀」與 `422` 的形狀；`BT/unit/task/test_annotation_list_schemas.py` 鎖住四個 schema 的欄位名稱與可不可以是空值。同一次照 `BT/support/leak_calls.py` 檔頭的步驟，把三個 `operationId` 登記進 `CALLS`（兩個帶任務的帶 `runType`），`Target.path` 加 `actingRole`＝`annotator`。驗證：以上兩輪通過；`pnpm api:sync` 之後 `BT/integration/test_dataset_leak_scan.py` 兩輪通過；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py tests/unit/test_openapi_tags.py` 通過（等 3.1） [@backend-developer]
- [x] 3.3 重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`BT/integration/test_exported_document.py` 兩輪、`pnpm --filter frontend typecheck`、「後端檢查」通過（等 3.2） [@backend-developer]

## 4. 後端：三個讀取

- [x] 4.1 標記員的數字：新增 `TK/annotator_work_rules.py`、`TK/repository/annotator_share.py` 的 `counts` 與 `items_at`、`TK/service/annotator_work.py`，由 `TK/service/__init__.py` 匯出 `AnnotatorWorkReader`。`BT/support/annotation_work.py` 的 `add_record` 加提交時間、`add_run` 加正式標記。先寫失敗的 `BT/unit/task/test_annotator_work_rules.py`（「完成率的邊界」五種、台北零點的兩個邊界、優先序）與 `BT/integration/task/test_annotator_work.py`：`[04-01-S37]`、`[04-01-S38]`、`[04-01-S39]`、`[04-01-S213]`、`[04-01-S214]`（固定的 `Clock`），以及「別人的與被排除的都不算」「移除後又加回來」「停用後重新啟用」「只算正在看的回合」「還沒有工時來源」。同一份資料裡，每一位標記員的筆數加起來等於 `slot_counts` 的已提交加未送出。驗證：兩輪通過，一次問三個任務也只有固定的句數（D3） [@backend-developer]
- [x] 4.2 挑任務與任務資訊卡：完成 `TK/repository/annotation_tasks.py`、`TK/service/annotation_tasks.py`。先寫失敗的 `BT/integration/task/test_annotation_tasks.py`：`[04-01-S21]`、`[04-01-S48]`（以 #736 會用的方式呼叫同一個來源比對）、spec annotation-list-access 的「挑任務時不列從沒發布過的草稿」「同一個任務兩種角色各一筆」「順序固定而且分頁」「挑任務拿得到的」「任務資訊卡拿得到的」「兼任標記員與審核員時各讀各的」「一種角色的權限不能代替另一種」「還沒開始的標記階段」「較早的回合與已關閉的那一輪」；`listAnnotationTasks` 加進 `BT/support/leak_calls.py` 的 `LEADER_DOES`；退回草稿（用 #1147 真的動作）、設定讀最近一次發布的那一份、和 `current_cycle` 的 `latest_round.run_id`、`official_run_id` 指同一次執行（等待 IAA 確認、正式標記中看試標、已完成都要驗）。驗證：兩輪通過（等 4.1） [@backend-developer]
- [x] 4.3 清單的一頁：完成 `TK/repository/annotator_share.py` 的 `page` 與 `TK/service/annotation_items.py`。先寫失敗的 `BT/integration/task/test_annotation_items.py`：「清單的一列拿得到的」「請求帶別人的身分」「篩選只在自己那一份裡」「位置是整個階段的位置」「每一筆都有可公開的 id」「四種不能用 id 的資料集」「編號的長度」「形狀不對與超過最後一頁」「重新指派之後」，以及 `total` 等於卡片的 `itemCount`。`id` 是 `1.10`、5,000 位整數與受保護欄位名稱含 `U+0000` 的三個資料集，清單都回 `200`。外洩掃描的放行只有一處，就在這裡加：讀分類的那一句到這個 task 才會送出，掃描會抓到它。#1200 沒有先合併：把它 `BT/support/leak_scan.py` 的 `_PUBLIC_LIST`、`MAY_SELECT` 與 `forbidden_statement` 收端點名稱的那一段照原樣帶過來，`MAY_SELECT` 只登記 `listAnnotationItems` 取 `_PUBLIC_LIST`，並新增 `BT/unit/test_leak_scan_rules.py`（`main` 上沒有這個檔）；已先合併：只在它的 `MAY_SELECT` 與測試各加這個端點。仍要抓到的反例：別的端點取 `public`、這個端點取 `answer`、`split`、`other` 任何一個鍵、讀整份分類、同一句取了 `public` 又讀整份分類。並改 `leak_calls.py` 檔頭第 5 條的說明。驗證：以上與 `BT/integration/test_dataset_leak_scan.py` 兩輪通過；`grep -rn NotImplementedError backend/app/modules/task` 沒有本單留下的（等 4.2） [@backend-developer]
- [x] 4.4 隔離、一致與靜態檢查。先寫失敗的 `BT/integration/task/test_annotation_list_isolation.py`：`[04-01-S195]`「哪一個角色都看不出測試集」（標記員、審核員、兼任專案負責人與標記員三種人；有與沒有測試集的兩個資料集經 #1199 的真實匯入；照 sd §測試怎麼守 在發布前固定種子、讓對應的樣本用同一組識別碼，再逐字比對，**比對前不得排序**；另斷言順序等於 `list_position`。測試裡常駐一個反例：先斷言測試集題目散在清單各處，再把同樣的列改成依切分排，逐字比對與順序兩個檢查都要失敗；不改產品的查詢）、「兼任專案負責人的標記員讀到的相同」「沒有標記員人數的欄位」「每一種不提供的內容都帶記號」（回應、標頭、`repr` 與紀錄檔）；`test_annotation_list_snapshot.py`：「讀到一半有人動作」四種、「授權之後才失去角色」「讀取的句數固定」；`BT/lint/test_annotation_list_readers.py`：「三種越界都被擋下」與三個反例。`BT/integration/test_dataset_leak_scan.py`：受派的標記員在發布之後讀三個端點都是 `200`、清單有列，鍵和沒有測試集的任務相同，沒有任何記號（兩個帶任務的端點對專案負責人本來就是 `404`，所以不進 `LEADER_DOES`）。驗證：含這個檔，兩輪通過；`cd backend && uv run pytest -m lint -p no:xdist tests/lint` 通過（等 4.3；D4） [@backend-developer]
- [x] 4.5 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；`pnpm api:sync` 後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出；「後端檢查」通過（等 4.4） [@backend-developer]
- [x] 4.6 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx`：`task_run.item_count` 與推導值的說明和 4.1 的算法一致；沒有表、欄或索引異動。驗證：`pnpm check:er && pnpm check:specs`（等 4.1） [@dba]

## 5. 後端：量測

- [x] 5.1 `scripts/measure-annotation-reads.mjs` 與 `BT/support/annotation_volume.py` 由本單新建，只含本單的三個端點（寫法參考 `scripts/measure-dataset-import.mjs`），並在 `scripts/tests/measure-annotation-reads.test.mjs` 以假的數字先寫失敗的判斷：超過上限以非 0 結束。後端容器限 1 GB、2 顆 CPU，兩種資料庫；量 sd §資料量 的三種大小，第一頁與最後一頁、有篩選與沒有篩選；前兩種另量新的行程第一次讀與之後再讀。驗證：`node --test scripts/tests/measure-annotation-reads.test.mjs`；主機閒置時 spec annotation-list-access「三種資料量都在上限內」結束碼都是 0，數字貼進 PR，留給 `acceptance.md`。**任何一次超過 PostgreSQL 5 秒或 SQLite 10 秒，停下回報，不進關卡****證據**：判斷的測試 13 則通過；2026-12-23 量測，後端 1 GB、2 顆 CPU，兩種資料庫結束碼都是 0。SQLite（上限 10 秒，負載 15 到 20）：20 萬個名額 1.70 到 4.90 秒，60 萬個 2.34 到 8.12 秒，100 個任務 0.45 與 2.04 秒。PostgreSQL（上限 5 秒，開始時負載 5，期間 6 到 20）：剛發布、還沒有標記紀錄也沒有統計資訊時，20 萬個 0.61 到 2.42 秒，60 萬個 0.73 到 3.11 秒，100 個任務 0.25 與 0.38 秒；做過一半、有統計資訊時最慢 2.30 秒。只供參考、不列入判定：60 萬個名額加 30 萬筆紀錄而沒有統計資訊時，前兩次量測各有三項 5.2 到 7.0 秒；紀錄是好幾天陸續寫入的，那時 PostgreSQL 早已分析過表，實際不會出現（主 session 2026-12-23 決定） [@backend-developer]

## 6. 前端：不讀資料的共用部分（可平行，和 2 到 5 同時）

- [x] 6.1 搬共用元件，連同使用者一次改完：`C/output-type-tags.tsx`、`C/run-stage-badge.tsx`、`C/task-role-badge.tsx`，徽章的形狀由 `C/ui/badge.tsx` 匯出；標記階段與三個角色名稱移到 `common.json`；改 `features/task-management/task-list/`（`task-row.tsx`、`task-status-badge.tsx`）與 `task-detail/members/member-list-table.tsx`；刪掉三個舊檔與舊的鍵。先寫失敗的同名元件測試（含 `probe_output`「平台名單以外的輸出類型」）；`member-badges.test.tsx` 只改匯入。spec frontend-i18n「標記階段與角色名稱只有一份」放語言檔的鍵集測試。校正 `design/system/components/badge.md` 與 `design/system/MASTER.md` 的實作路徑。驗證：`cd frontend && pnpm exec vitest run src/components src/features/task-management/task-list src/features/task-management/task-detail/members src/lib/i18n`；`pnpm --filter e2e exec playwright test task-management/task-list.spec.ts task-management/task-look.spec.ts task-management/task-members.spec.ts`；「前端檢查」（D8） [@frontend-developer]
- [x] 6.2 `C/ui/empty.tsx` 加 `page` 尺寸，展示頁的 `variant-catalog.ts` 與樣本跟著加。先改失敗的 `frontend/src/pages/dev-gallery/dev-gallery-page.test.tsx`、`completeness.test.tsx`：spec component-gallery「Empty 區塊有整頁樣本」與「Empty 區塊有表格儲存格樣本」。驗證：`cd frontend && pnpm exec vitest run src/pages/dev-gallery src/components/ui` 與「前端檢查」 [@frontend-developer]
- [x] 6.3 網址與焦點：新增 `frontend/src/lib/annotation-address.ts`；`frontend/src/lib/list-focus.ts`（新建）。先寫失敗的 `annotation-address.test.ts`：`[04-01-S18]`、`[04-01-S22]`、`[04-01-S24]`、`[04-01-S52]`，ui §網址參數 的每一列、「審核員的完成狀態先保留」、換任務、換角色、換標記階段、換頁、改每頁筆數與進工作區組成的網址都不帶 `notice`、每種組合換到工作區再換回來等於原本的網址、不帶 `task_type` 與 `sampleId` 的值；`list-focus.test.tsx`。驗證：`cd frontend && pnpm exec vitest run src/lib/annotation-address.test.ts src/lib/list-focus.test.tsx` 與「前端檢查」（D7） [@frontend-developer]

## 7. 關卡：第一次審查

- [x] 7.1 確認 PR #1298（#1294 的規格頁）已合併，併入最新的 `origin/main`，`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`；跑「後端檢查」「前端檢查」、`pnpm api:sync` 零差異、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`；再由主 session 以 `codex exec` 審查群組 1 到 6 的差異，特別看標記員拿得到什麼、四種 `404`、作用角色與數字的唯一來源，結果留在 PR。Critical 與 High 由寫那段程式的角色修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 8**（D10） [@backend-developer]
  - 順序異動（主 session 決定）：群組 8 現在就和群組 4、5 同時開始；7.1 的審查仍在群組 9（E2E）之前。審查若在群組 8 的底子上發現問題，到時再修
  - 證據：第一次審查的兩條 High 都已處理；[CI](https://github.com/label-suite/label-suite/actions/runs/51261907319) 在 `523e3369e` 除了被取消的 `hooks (macos-latest)`，每個 job 都是 `success`

## 8. 前端：標記清單的頁面

- [x] 8.1 路由、頁首與挑任務（#1287 要先合併；先對一次 sd §頁籤 與它的夾具 `frontend/src/pages/dev-tab-fixtures/fixture-item-list.tsx`、`fixture-item-workspace.tsx`，不同就停下回報）：`frontend/src/pages/annotation-annotation-list/annotation-list-page.tsx`、`use-annotation-list-tab-marks.ts`（同一個目錄；寫法同 `frontend/src/pages/task-management-task-list/use-task-list-tab-marks.ts`，但不導走，照 sd §頁籤）、`frontend/src/app/router.tsx`（`handle.workspaceTab`：`annotationList`、`identity: "viewState"`、`reportsUnsaved: false`）、`frontend/src/features/annotation/index.ts`、`AL/` 的 `annotation-list-view.tsx`、`annotation-list-header.tsx`、`use-annotation-list-params.ts`、`use-task-picker.ts`、`task-picker.tsx`、`task-picker-card.tsx`、`task-picker-empty.tsx`、`task-summary-layout.tsx`、`work-summary.ts`，以及 `annotationList.json` 全部的鍵。先寫失敗的 `frontend/src/app/annotation-list-page.entry.test.tsx`：`[04-01-S07]`、`[04-01-S08]`、`[04-01-S10]`、`[04-01-S34]`、`[04-01-S50]`、`[04-01-S53]`、`[04-01-S54]`、「兼任兩種角色的卡分得出來」「有角色但任務還沒發布」，spec frontend-routing 與 frontend-i18n 新加的 Scenario；`frontend/src/app/app-shell-layout.test.tsx` 的 `UNBUILT_PAGE` 換成還沒有頁面的 `/annotation/annotation-workspace`；`AL/` 同名測試驗 25 張卡分頁與焦點。驗證：`cd frontend && pnpm exec vitest run src/app/annotation-list-page.entry.test.tsx src/features/annotation src/app/router.test.tsx src/app/app-shell-layout.test.tsx src/lib/i18n` 與「前端檢查」 [@frontend-developer]
- [x] 8.2 任務資訊卡：`AL/task-info-card.tsx`。先寫失敗的 `AL/task-info-card.test.tsx`：`[04-01-S40]`、`[04-01-S41]`、`[04-01-S43]`、`[04-01-S44]`、`[04-01-S45]`（兩種都驗）、`[04-01-S46]`、`[04-01-S55]`、`[04-01-S205]`、審核員的「快速審核」是可以按的按鈕，按下以取代的方式加上 `notice=no_actionable_review`、焦點不動、「只有清單讀取失敗時仍讀得到停用的原因」（原因在卡片裡、只給讀螢幕）、審核員沒有任何數字。驗證：`cd frontend && pnpm exec vitest run src/features/annotation`（等 8.1；可和 8.3 同時） [@frontend-developer]
- [x] 8.3 清單：`AL/` 的 `annotation-list-card.tsx`、`annotation-table.tsx`、`completion-status-pill.tsx`、`annotation-table-skeleton.tsx`、`annotation-list-empty.tsx`、`annotation-load-error.tsx`，與 `frontend/src/features/annotation/no-actionable-review.tsx`（字在 `common.json` 的 `noActionableReview`，給 04-02 共用）。先寫失敗的同名測試：「每一列的內容」「整列與編輯去同一個地方」、三種狀態的字、很長的 ID、沒有可處理的說明（中英文逐字，換掉「目前尚無資料。」；清單讀取失敗時在失敗那一塊上方）、換頁與改每頁筆數的焦點與朗讀。校正 `design/system/components/status-pill.md` 與 `MASTER.md` 的實作路徑。驗證：`cd frontend && pnpm exec vitest run src/features/annotation src/lib/i18n`（等 8.1；可和 8.2 同時） [@frontend-developer]
- [x] 8.4 接起來：`AL/use-annotation-list.ts`、`AL/annotation-list-cache.ts`、`annotation-list-view.tsx`，`frontend/src/app/workspace-tabs/use-tab-cache-release.ts` 的 `RELEASES` 加上釋放；讀取跟著開始時的那次登入（`frontend/src/lib/session-signal.ts`），登入結束後到的回應不進快取，測試驗這一種。先寫失敗的 `frontend/src/app/annotation-list-page.list.test.tsx`：`[04-01-S26]`、`[04-01-S27]`、`[04-01-S28]`、`[04-01-S29]`、`[04-01-S30]`、`[04-01-S31]`、`[04-01-S32]`、`[04-01-S113]`；`annotation-list-page.test.tsx`：`[04-01-S15]`、`[04-01-S23]`、`[04-01-S25]`、`[04-01-S216]`、「任務資訊卡或清單讀取失敗」「開著的時候失去角色」「平台關掉那個角色的權限」「審核員打開清單」「快速審核沒有可處理的單位」「沒有可處理的說明記在網址上」（按下、重新整理、對標記員沒有作用；其他情況由 6.3 驗）、換任務時不殘留、關頁籤釋放快取。驗證：`cd frontend && pnpm exec vitest run src/app/annotation-list-page.list.test.tsx src/app/annotation-list-page.test.tsx src/features/annotation src/app/app-root.tabs.test.tsx` 與「前端檢查」（等 8.2、8.3） [@frontend-developer]
- [x] 8.5 側欄：`frontend/src/features/app-shell/sidebar/sidebar-nav-model.ts`、`frontend/src/app/use-sidebar-nav.ts`，標記清單回報作用角色。先寫失敗的 `sidebar-nav-model.test.ts` 與 `frontend/src/app/app-shell-layout.sidebar-roles.test.tsx`：spec app-shell-sidebar「任務載入失敗時去挑任務」「按過快速審核再點側欄，沒有多開頁籤」、任務讀取中只帶入口標記，task-role-summary「標記清單取網址上的作用角色」「標記清單看不到任務時沒有目前任務」；「點標記作業回到儀表板」的舊斷言跟著改。驗證：`cd frontend && pnpm exec vitest run src/features/app-shell src/app/app-shell-layout.sidebar-roles.test.tsx src/app/app-shell-layout.test.tsx` 與「前端檢查」（等 8.4） [@frontend-developer]

## 9. E2E

- [x] 9.1 準備資料：`e2e/shared/task_db.py` 的 `submit-work` 加三個選項：哪一位成員、已送出或草稿、提交時間；本單不讀作答，沿用它現在寫的假答案（`{"made_up": true}`）。包裝放 `e2e/shared/trial-rounds.ts`；新增 `e2e/shared/annotation-list-page.ts`。三道防線不變。驗證：每個選項各寫一次並以 `getAnnotationTask` 讀回；`pnpm --filter e2e test:static` [@frontend-developer]
- [x] 9.2 新增 `e2e/annotation/annotation-list.spec.ts`：`[04-01-S01]`、`[04-01-S02]`、`[04-01-S04]`、`[04-01-S06]`、`[04-01-S09]`、`[04-01-S11]`、`[04-01-S12]`、`[04-01-S19]`、`[04-01-S51]`、`[04-01-S56]`、`[04-01-S99]`、`[04-01-S208]`。S04 看連結帶的那一筆，S02、S06 直接開網址。驗證：`pnpm --filter e2e exec playwright test annotation/annotation-list.spec.ts --repeat-each=3`（等 9.1） [@frontend-developer]
- [x] 9.3 新增 `e2e/annotation/annotation-list-access.spec.ts`：`[04-01-S05]`、`[04-01-S13]`、`[04-01-S14]`、`[04-01-S16]`、`[04-01-S17]`、`[04-01-S49]`、`[04-01-S59]`、`[04-01-S209]`、`[04-01-S210]`、`[04-01-S215]`；另驗背景恢復時「找不到」不自己換回去，帶記號的受保護欄位與別人的姓名不在畫面、網址與瀏覽器儲存。驗證：`pnpm --filter e2e exec playwright test annotation/annotation-list-access.spec.ts --repeat-each=3`（等 9.1） [@frontend-developer]
- [x] 9.4 新增 `e2e/annotation/annotation-list-cycles.spec.ts`：`[04-01-S20]`、`[04-01-S42]`、`[04-01-S47]`、`[04-01-S211]`、`[04-01-S212]`；第 1 回合的完成用 `finish-round` 準備，退回草稿與重新發布用產品操作。驗證：`pnpm --filter e2e exec playwright test annotation/annotation-list-cycles.spec.ts --repeat-each=3`（等 9.1） [@frontend-developer]
- [x] 9.5 側欄與版面：`e2e/app-shell/sidebar-task-roles.spec.ts` 改成真的進到頁面：`[07-01-S05]`、`[07-01-S06]`、`[07-01-S14]`、`[07-01-S17]`、`[07-01-S104]`（(1)、(3)、(5)）；一個編號在這個檔只留一則；`app-shell-layout.test.tsx`、`app-shell-layout.sidebar-roles.test.tsx`、`sidebar-nav-model.test.ts` 裡同樣編號的「側欄半段」測試留著、拿掉編號（含 `[04-01-S13]`，主責在 9.3）。新增 `e2e/annotation/annotation-list-layout.spec.ts`：`[04-01-S33]`、「中等寬度的卡片」，375、768、1440 整頁不左右滑。驗證：兩個 E2E 檔 `--repeat-each=3` 通過，三個前端檔以 `cd frontend && pnpm exec vitest run` 通過（等 9.2、9.3） [@frontend-developer]

## 10. 畫面對照與第二次審查

- [x] 10.1 校正 `style-map.json` 的 selector 與任務名稱，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-list-shell/style-map.json --frontend <網址>`，沒有登記外的差異；量不到的照 ui §版面與控制項對照 逐條看。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃」，並改 §已知限制 與側欄連結那兩段。驗證：比對的結束碼 0，回報輸出；`pnpm check:specs` [@frontend-developer]
- [x] 10.2 **第二次審查。** 本機檢查與 CI 同 7.1；主 session 以 `codex exec` 審查群組 8 到 10 的差異，特別看角色回退、切換任務時的殘留、停用的入口與側欄。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High（D10） [@frontend-developer]
  - 證據：`codex exec` 共八輪，最後一輪在 `e7c04d57e` 是「No blocking findings」

## 11. 整體檢查

- [x] 11.1 併入最新的 `origin/main`，照 D §和其他單的重疊 逐列對齊；#1200 在這段期間合併時，由主 session 派 `planner` 照 `specs/backend-code-boundaries/spec.md` 開頭寫的數目改 delta，程式的清單兩邊都留。本機執行並回報摘要：「後端檢查」、`pnpm api:sync` 零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-01,07-01`、`pnpm exec openspec validate annotation-list-shell --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/prototype/`、`design/system/tokens/` [@backend-developer]
  - 證據：`1bc4d26c1` 已含最新的 `origin/main`
- [ ] 11.2 推上 PR 後，以 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`frontend` 與 E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關 [@backend-developer]
  - 由主 session 在合併前確認，連結在 PR 1336

## 72 條的主責測試

74 條扣掉 S03（#736）與 S101（#1338）。沒有寫規格編號的是 04-01；＊是只驗一部分的 19 條，接手的單在 `proposal.md`。

| 在哪裡驗         | task | 編號                                                                | 條數 |
| :--------------- | :--- | :------------------------------------------------------------------ | ---: |
| 後端 integration | 4.1  | S37＊、S38＊、S39＊、S213＊、S214                                   |    5 |
| 後端 integration | 4.2  | S21＊、S48＊                                                        |    2 |
| 後端 integration | 4.4  | S195＊                                                              |    1 |
| 前端 unit        | 6.3  | S18＊、S22＊、S24＊、S52＊                                          |    4 |
| 前端             | 8.1  | S07、S08、S10、S34、S50、S53、S54                                   |    7 |
| 前端             | 8.2  | S40＊、S41、S43、S44、S45、S46、S55、S205                           |    8 |
| 前端             | 8.4  | S15、S23＊、S25、S26、S27、S28、S29、S30、S31、S32、S113、S216      |   12 |
| E2E              | 9.2  | S01、S02＊、S04＊、S06＊、S09、S11、S12、S19、S51＊、S56、S99、S208 |   12 |
| E2E              | 9.3  | S05、S13、S14、S16、S17、S49、S59、S209、S210、S215                 |   10 |
| E2E              | 9.4  | S20、S42、S47、S211、S212                                           |    5 |
| E2E              | 9.5  | S33＊，07-01 的 S05、S06、S14、S17、S104＊                          |    6 |

## Workflow follow-up

- `acceptance-verifier` 覆蓋 74 條：53 條完整、19 條「部分驗證」、2 條移出。量測的數字貼進 `acceptance.md`；寫明哪些列用準備的資料。
- `ops` 更新 `scenario-ledger.json`：53 條結清；部分的 19 條與 S03、S101 指向 `proposal.md` 寫的接手單。
- `ops` 在接手的 issue 加移交清單：
  - #736：S02、S03、S06、S21、S48；用 `AnnotatorWorkReader`，不另外計算
  - #771：S40 的速度，只在同一個來源接上
  - #1338：S22 的篩選控制項、S33、S101、S195；多一個欄位就要改欄位名單與隔離測試
  - #1339：試標歷史回饋，放在任務資訊卡與清單之間
  - #776：接上可處理單位的推導（S157–S161），按鈕與第 82 條的說明已經在；審核員的列、摘要與完成狀態，換掉 spec 的「審核員打開清單」
  - #1279：S04、S18、S22、S23、S24、S37、S38、S39、S51、S52、S213 與 07-01-S104 的 (2)；用 `annotation-address.ts`
  - #1228：07-01-S104 的 (4)
  - #1317：用真的提交重跑準備資料的那幾列
  - #1319：審核開始後鎖住作答；清單沒有「他人編輯中」（規格已拿掉）
- `ops` 更新 `docs/specs/04-annotation/index.mdx` 的 04-01 與 `docs/specs/07-shared/index.mdx` 的 07-01 實作進度。歸檔前從主規格重新複製本單改過的條文。
- PR 本文列出 ui §待維護者確認（W1 到 W16）、補寫的文字與 clarification 的六題。原型同步單 #1273 已完成。
