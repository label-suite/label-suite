# Tasks

依據：行為看 `specs/`，理由看 [design.md](./design.md)（D1～D6），後端看 [system-design.md](./system-design.md)（sd），畫面看 [ui-design.md](./ui-design.md)（ui），契約看 [api-contract.md](./api-contract.md)，裁定看 [clarification.md](./clarification.md)。

路徑縮寫：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`SM/` 是 `frontend/src/features/task-management/task-detail/settings/sampling/`，`OV/` 是 `frontend/src/features/task-management/task-detail/overview/`，`I18N/` 是 `frontend/src/lib/i18n/locales/`。

## 怎麼做

後端、前端各一人，同一個分支與 worktree。第 1、2 組照順序做完，之後第 3 組和第 4 組平行，第 5 組等兩邊都完成。標 `[@dba]` 的由後端那一位照那個角色的定義做。

- **TDD**：先寫測試，看過它因為行為還沒做而失敗，再實作。
- **提交**：每個 task 一個 commit，只加自己的檔案。`scenario-ledger.json` 只由 5.3 改。
- **驗收編號**：標題開頭寫 `[03-03-S<n>]`，後面接 Scenario 名稱；每個編號由哪個 task 驗，寫在該 task 裡。
- **後端兩輪**：`cd backend && uv run pytest <檔案>`，再加 `TEST_DATABASE_URL=postgresql+asyncpg://…`（本機 `docker run postgres:16`）跑一次；只給 SQLite 的案例以外不得有 skipped。
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- **不碰**：`backend/app/core/`、`TK/iaa_measures/`、`TK/run_selection.py`、`TK/publication_checks.py`、`frontend/src/components/`、`design/`、`docs/specs/`。需要改到時停下來回報。
- **檔案長度**：`BT/integration/task/test_task_schema.py` 已 397 行，只改既有的值，不加行；`test_task_overview.py` 357 行，新案例放新檔。

## 1. 合併前置與資料庫（照順序）

- [x] 1.1 合進 `origin/main`，它要已經含 #1327、#769 與 #1295；還缺哪一個就停下回報，由主 session 決定要不要先疊在它的分支上。遷移接在**開工時 `main` 的 head** 之後，不管那時是哪一個；今天規劃的是 `f4b7d2c81e63`（#1295）。`cd backend && uv run alembic heads` 要恰好一個；有兩個就停下回報，不自己寫合併的遷移。驗證：`cd backend && uv run pytest tests/integration/test_migrations.py`、`pnpm check:er`、`pnpm check:specs` [@backend-developer]
- [x] 1.2 下限與預設拆開並改兩張表的檢查（D1～D3；sd §Migration）：`TK/models/tasks.py` 的 `MIN_ANNOTATORS_FLOOR` 改成 1、新增 `DEFAULT_MIN_ANNOTATORS = 2`，`TK/models/sample_snapshots.py` 的檢查用同一個下限，兩個欄位的說明改字；新的 revision 接在 1.1 的 head 之後，docstring 寫明 SQLite 為什麼只能這樣、升降級不動資料、什麼時候降不了。SQLite 的寫法以 #1295 的 `f4b7d2c81e63` 的 `_edit_definition` 與 `_prove` 為範本，含 `PRAGMA foreign_key_check`，兩個方向都跑。先寫失敗的 `BT/integration/test_single_annotator_migration.py`：spec「升級後可以存 1」含先開著的第二條連線、「升級與降級不動資料」「已經有 1 時停止降級」三種、「定義和預期不同時不改」「外鍵檢查有問題時整個回復」兩個方向（用關掉外鍵的連線先寫進一列壞的）；中途失敗後重跑成功。既有的測試只改值：`BT/unit/test_check_constraints_match_migrations.py`、`BT/integration/task/test_task_member_schema.py`（1 改成存得進、0 被擋）、`BT/integration/task/test_annotation_work_schema.py`，以及釘住 head 的測試。驗證：以上與 `BT/integration/test_migrations.py`、`BT/unit/test_db_comments.py`、`BT/integration/test_db_comments_postgres.py` 兩輪；拿掉 `schema_version` 那一步時，第二條連線那一則要轉紅（試過、不提交）；「後端檢查」（等 1.1） [@dba]
- [x] 1.3 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx`、`database-schema.er.json`、`data-field-inventory.mdx`：兩張表的檢查是大於等於 1、預設 2，加上 Alembic revision 與決策紀錄一列；表數與欄數不變。驗證：`pnpm check:er && pnpm check:specs`（等 1.2） [@dba]

## 2. 契約（照順序）

- [x] 2.1 儲存收 1，概覽多一個欄位：`TK/service/problems.py` 的 `below_minimum` 改成 `Must be at least 1`；`TK/schemas/settings.py`、`TK/schemas/settings_sections.py` 的說明改字；`TK/schemas/overview.py` 的 `TaskPublicationOptionData` 加 `single_annotator`，`TK/service/overview.py` 先一律回假，判斷在 3.1。先改 `BT/integration/task/test_task_sampling_update.py`：`[03-03-S130]` 0 與 -1 回 `below_minimum`、存著的值不變，1 存得起來，1.5 與字串照舊 `422`；原本以 1 當錯誤值的案例改用 0（也在 `test_task_sections_error_echo.py`）；`BT/unit/task/test_task_member_errors.py` 的訊息。重新產生 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`（`cd backend && uv run python -m app.scripts.export_openapi`）；不改 `frontend/`。驗證：以上兩輪、`BT/unit/test_openapi.py`、「後端檢查」（等 1.2） [@backend-developer]
- [x] 2.2 重新產生前端用戶端：`pnpm --filter frontend api:generate`，並在 `OV/overview-fixtures.test-helper.ts` 補上 `singleAnnotator: false`，同一個 commit。驗證：「前端檢查」（等 2.1） [@frontend-developer]

## 3. 後端：判斷與整條流程（可和第 4 組平行）

- [x] 3.1 是不是只有 1 位標記員（D4；sd §是不是只有 1 位標記員）：`TK/repository/rounds.py` 加 `submitter_count(run_id)`，`TK/service/overview.py` 判斷；超過 400 行時放 `TK/service/single_annotator.py`。先寫失敗的 `BT/integration/task/test_task_overview_single_annotator.py`：spec「概覽說出是不是只有一位標記員」的五個 Scenario，含審核員、標記員、沒有角色的人；`[03-03-S451]` 平台的那一半；最少標記者數是 2 的任務不多一句查詢；`canPublish` 與 `conditions` 不變。再加一則：把輸出類型換成測試登錄、平台沒有的一種，有指標時為真、沒有時為假。驗證：該檔、`test_task_overview*.py` 與 `test_iaa_overview_results.py` 兩輪；「後端檢查」（等 2.1） [@backend-developer]
- [x] 3.2 發布與指派：先寫 `BT/integration/task/test_task_publication_single_annotator.py`，產品程式預期不必改，有一則紅就停下回報：`[03-03-S454]`、`[03-03-S455]` 的 (1)、`[03-03-S456]`、「一位標記員時仍要先試標也要有審核員」；`BT/unit/task/test_run_selection.py` 的 `assign_trial` 測試加一筆一個人、3 個人平均分。驗證：該檔兩輪；「後端檢查」（等 2.1） [@backend-developer]
- [x] 3.3 用真的 IAA 計算走一次：新增 `BT/integration/task/test_iaa_single_annotator.py`，做法照 `test_iaa_trial_to_official.py`，不用替身：`[03-03-S452]` 四種輸出類型，送出、結束回合、算完，概覽的狀態是「無法計算」而不是失敗；`[03-03-S458]` 三位各標不同筆；`[03-03-S453]` 接著開始正式標記，8 筆都給那一位；`[03-03-S457]` 2 位與 3 位照舊有數值。`[03-03-S455]` 的 (3) 以準備好的審核資料走 `createTaskCycleClosure`，任務變成已完成。驗證：該檔兩輪；「後端檢查」；結果寫進 issue #1406，勾「確認只有 1 位標記員的試標回合」那一項（等 3.1、3.2） [@backend-developer]
- [x] 3.4 文件與契約：依實作校正 `docs/diagrams/architecture/backend-modules.mdx`（sd §常駐文件異動），寫法照 `openspec/config.yaml` 的四條。驗證：`pnpm check:specs`（等 3.3） [@backend-developer]
- [x] 3.5 重新產生 openapi.json 與前端型別並確認與 api-contract 一致：跑 `pnpm api:sync`，三處都沒有差異；有差異時只提交後端的兩個，用戶端交給前端開發者。驗證：沒有差異；「後端檢查」（等 3.4） [@backend-developer]

## 4. 前端（可和第 3 組平行）

- [x] 4.1 下限與字：`SM/sampling-form.ts` 的下限改成 1，它與 `SM/sampling-editor.tsx` 說明裡的「2 or more」「below 2」一起改；兩種語言的 `I18N/*/taskDetail.json` 改錯誤的字、加 `settings.sampling.singleAnnotatorNote`（ui §畫面上的字）。先改 `SM/sampling-form.test.ts` 與 `SM/sampling-editor.test.tsx`、`SM/use-sampling-save.test.tsx`：`[03-03-S130]` 空白、0、1.5、1 四種，中英文；「幾個欄位一起錯時全部顯示」改用 0。驗證：三個檔；`git grep -n ">= 2" -- frontend/src/lib/i18n` 沒有輸出；「前端檢查」（等 2.2） [@frontend-developer]
- [x] 4.2 抽樣設定的說明：新增 `SM/single-annotator-note.tsx`，用在 `SM/sampling-editor.tsx` 與 `SM/sampling-view.tsx`（D5；ui §什麼時候出現、§焦點、鍵盤與聽到的內容）。先寫 `SM/single-annotator-note.test.tsx` 與改 `SM/sampling-view.test.tsx`：`[03-03-S449]` 中英文，出現與收起、`role="status"` 一直都在、`aria-describedby` 指到現在有字的那一句、輸入框沒有 `aria-invalid`；前後有空白的 1 也算；`[03-03-S450]` 三種，中英文；只有自由文字的任務也有說明；和錯誤不同時出現。驗證：三個檔；「前端檢查」（等 4.1） [@frontend-developer]
- [x] 4.3 「提醒」那一列：`OV/next-step-conditions.ts` 的草稿、`OV/agreement-text.ts` 的無法判定，在 `singleAnnotator` 為真時換成說明（D4）；平台沒有給時當成假。先改 `OV/next-step-conditions.test.ts` 與 `OV/agreement-text.test.ts`：`[03-03-S451]` 三種、`[03-03-S452]` 四種的提醒列、`[03-03-S458]` 兩種、`[03-03-S465]` 的 1 位那一種沒有連結；中英文；列名不變；推進按鈕不因此停用；最少標記者數 2 與 3 的字和以前相同（`[03-03-S457]`）。驗證：兩個檔與 `OV/next-step-card.test.tsx`；「前端檢查」（等 4.1） [@frontend-developer]

## 5. 前端：真的瀏覽器、樣式與文件

- [x] 5.1 改既有的 E2E：`e2e/task-management/task-settings-sections.spec.ts` 的 `[03-03-S130]` 改成 0 被擋、1 存得起來；「一次儲存是全有或全無」改用 0。驗證：`cd e2e && pnpm exec playwright test task-management/task-settings-sections.spec.ts task-management/task-settings-thresholds.spec.ts`、`pnpm --filter e2e test:static`（等 3.5、4.3） [@frontend-developer]
- [x] 5.2 一個人的旅程：新增 `e2e/task-management/single-annotator.spec.ts`。`e2e/shared/trial-rounds.ts` 加「讓專案負責人自己也是標記員與審核員」的準備，成員資料照 `addTeam` 的做法。從畫面走：抽樣設定填 1、看到說明、儲存；發布 R1；在標記工作區把自己的每一筆送出；**由 `finishRound` 結束回合**，註解寫明等 #1229；概覽看到「無法計算」與提醒；開始正式標記，剩餘的每一筆都給他。390 寬、英文再看一次說明，沒有橫向捲動。不用固定的等待。驗證：該檔與 `task-management/trial-rounds.spec.ts`、`task-management/next-step-links.spec.ts`、`pnpm --filter e2e test:static`（等 5.1） [@frontend-developer]
- [x] 5.3 驗收紀錄：`scenario-ledger.json` 拿掉 03-03-S130、S449～S454、S456～S458、S465 的移交；S455 改成 partial、`issue` 是 1259，說明寫 (1) 與 (3) 的後端那一半已驗、(2) 等 #1259、(3) 從畫面走等 #1229。兩層以上都有測試的各寫明由哪一層負責（`owner`）與理由。驗證：`pnpm check:scenarios --page 03-03` 對這 12 條沒有任何一行；`node scripts/check-scenario-coverage.mjs --check-input` 通過（等 5.2） [@frontend-developer]
- [x] 5.4 樣式比對：以真的 API 準備「[驗收] 一位標記員草稿」，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/single-annotator/style-map.json --frontend <網址>`，需要時校正前端的 selector。量不到的照 ui §版面與控制項對照 逐條看，淺色與深色、中文與英文各一次。驗證：結束碼 0，回報輸出與看過的項目（等 5.2） [@frontend-developer]
- [x] 5.5 文件：依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`（ui §常駐文件異動），寫法照 `openspec/config.yaml` 的四條。驗證：`pnpm check:specs` 與 `node scripts/check-component-reuse.mjs`（等 5.2） [@frontend-developer]

## 6. 整合檢查

- [x] 6.1 把 `origin/main` 合進分支：兩邊的內容都留，產生的檔案以 `pnpm api:sync` 重做；`alembic heads` 恰好一個，別的單先加了遷移時改接在它後面並重跑 1.2 的測試。跑「後端檢查」、「前端檢查」、`pnpm check:specs && pnpm check:er`、`pnpm exec openspec validate single-annotator --strict`；`git grep -nE "min_annotators >= 2|at least 2, and 2|需 >= 2|of 2 or more" -- backend/app frontend/src docs/diagrams` 沒有輸出；`git diff --name-only origin/main...HEAD` 沒有「不碰」的檔案；鎖定檔沒有因本單改變。完整的測試以 PR 的 CI 確認（本機只跑檢查與本單動到的測試檔，前後端完整的測試由 CI 判定；`git grep` 剩 `data-table-dictionary.mdx` 一行，是舊 revision 的說明，照舊）（等 5.3、5.4、5.5） [@frontend-developer]

## Workflow follow-up

- 第 1、3 組完成後審查後端那一半，第 4 組完成後審查前端那一半；第 5、6 組完成後再審一次，然後驗收。
- 移交已寫進對方的 issue（2026-12-24），驗收後由 `ops` 補上 `acceptance.md` 的位置：#1259 接 S455 的 (2)；#1229 接 S455 的 (3) 從畫面走的那一半，以及把 5.2 的 `finishRound` 換成真的送出審核。
- 歸檔時由 `ops` 改 `docs/specs/03-task-management/index.mdx` 的 03-03 那一列。
