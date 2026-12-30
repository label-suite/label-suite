# Tasks

依據：行為看 `specs/`，做法與數字看 [system-design.md](./system-design.md)（sd）、[design.md](./design.md)（D），裁定看 [clarification.md](./clarification.md)。

**在 #1259 之前做，它接在後面；同一個後端模組，不同時做。** 一條分支、一張 PR，同時只有一位：後端 → 前端。路徑：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`。

- **TDD**：先寫會失敗的測試，確認紅燈是因為行為還沒做
- **兩輪**：`cd backend && uv run pytest -n 2 <檔案>`，與加上 `TEST_DATABASE_URL=postgresql+asyncpg://...` 的同一句，PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- 200,000 筆只在 GitHub 的主機量：另開拋棄式的分支放臨時的 workflow，不併進來

## 1. 核對

- [x] 1.1 併入最新的 `origin/main`，確認 #1259 還沒有在實作（沒有它的程式），有就停下。核對並把「相同／不同」寫進 issue #1483，**不同就停下回報**：(1) `next_unsubmitted`、`own_slots`、`has_no_exclusion`、`of_submission`、`slot_counts` 和 sd 寫的相同；(2) #1258 有沒有合併，合併了就連 `excluded` 一起數；(3) `specs/` 的 MODIFIED 和 `openspec/specs/annotation-submission` 逐條比，Scenario 一個不少。驗證：`cd backend && uv run alembic heads` 只有 `a3f6d08b27c1`，不同就記下實際的；`pnpm check:specs`；`pnpm exec openspec validate next-item-lookup --strict` 通過，沒有「Archive would refuse」 [@backend-developer]

## 2. 後端

- [x] 2.1 找下一筆：新增 `TK/repository/next_item.py`，`TK/repository/annotator_share.py` 拿掉 `next_unsubmitted` 與 `_listed`，`TK/service/annotation_writes.py` 換用。先寫失敗的 `IT/test_next_item_volume.py`「統計不認得這次執行時也找得快」（三種統計、兩種計畫、第 2 與第 3 段各走到一次；另跑 30 個排除，只比結果：表很小而統計過期時，資料庫會替每個名額把那 30 列看一遍）與 `IT/test_next_item.py`：「下一筆離得很遠」、固定種子的隨機組合和**舊的查詢**比對（舊的兩句原樣抄進測試；含「剛送出的那一筆馬上被作廢、又變回還沒送出」，它不能是下一筆，只剩它時回空的）；`IT/test_run_progress_volume.py` 拿掉對 `next_unsubmitted` 的排除，改成 `asked_of`。驗證：以上、`IT/test_annotation_writes*.py`、`IT/test_annotation_list_isolation.py` 兩輪，既有的斷言不改；「後端檢查」（sd §找下一筆；D1、D2；等 1.1） [@backend-developer]
- [x] 2.2 數名額：`TK/repository/run_progress.py` 的 `slot_counts`。先在 `BT/support/table_statistics.py` 加「寫入、刪光、統計」的輔助，寫失敗的 `IT/test_run_progress_volume.py`「資料庫以為表是空的時照樣數得快」，並在 `IT/test_slot_states.py` 補「數出來的和逐筆判斷相同」沒有的組合（別的任務的排除、沒有名額的執行）。SQLite 另以 `scanned_per_row` 擋住平方。驗證：以上、`IT/test_run_progress_reader.py`、`IT/test_round_completion.py`、`IT/test_closing_actions_race.py`、`IT/test_review_summary*.py`、`IT/test_arbitration_round_end.py` 兩輪，既有的斷言不改；「後端檢查」（sd §數名額；D3；等 2.1） [@backend-developer]
- [x] 2.3 重新統計：一個 Alembic revision，接在 `a3f6d08b27c1` 之後（1.1 記下的不同就照實際的）；三個 model 的類別說明各一句。先寫失敗的 `BT/integration/test_statistics_settings_migration.py`：「設定升得上去也降得回來」。跟著改釘住 head 的遷移測試。校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 的三張表。驗證：該檔、`BT/integration/test_migrations.py`、`BT/unit/test_db_comments.py` 兩輪；`pnpm check:er && pnpm check:specs`（sd §重新統計；D4；等 2.2） [@dba]
- [ ] 2.4 量測：`BT/support/volume_cases.py` 加「自己有 4,000 個」與「自己有 10,000 個」兩個案例，`scripts/measure-annotation-reads.mjs` 加對應的三種做到哪裡與統計一次的時間。`BT/support/submission_probe.py` 現在只累加資料庫執行句子的時間，另加**整段 `next_unsubmitted` 的經過時間**：從呼叫到回來，含組句子、編譯、每一句與中間；每次都是新的行程，所以含第一次編譯。兩個數字都印出，上限只看經過時間。既有的 `submit`、`send-review-trial`、摘要與概覽的案例重跑。先在 `scripts/tests/measure-annotation-reads.test.mjs` 以假的數字寫失敗的判斷：4,000 個的經過時間超過 0.1 秒、一個人 200,000 筆超過 2 秒、資料庫的時間過了而經過時間超過、沒量到，都以非 0 結束；10,000 個只記下。另以一則手動的檢查證明「超過百分之一就重新統計」：先確認 `autovacuum` 是開的，寫入的筆數照資料庫現在的完整門檻算，等到規定的時間為止。驗證：`pnpm test:scripts`；兩種資料庫各三次、取最高，PostgreSQL 另跑 `--kept-plans`；數名額改之前與之後的數字並列；連結與數字貼進 PR。**超過或慢兩成以上就停下回報**（D §Risks；等 2.3） [@backend-developer]
- [x] 2.5 校正 `docs/diagrams/architecture/backend-modules.mdx`（sd §常駐文件異動）；確認查詢與遷移沒有改到契約（之後的契約異動在 2.6）。驗證：`pnpm check:specs`；`pnpm api:sync` 後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出（等 2.4） [@backend-developer]
- [x] 2.6 讀取說得出是哪一個回合（Q6）：`getAnnotationWorkspace` 與 `getAnnotationWorkspaceItem` 的回應多 `cycleNo` 與 `roundNo`，由 `TK/repository/annotation_tasks.py` 的 `AnnotationTaskRow.numbers` 給，不多一次查詢。先寫失敗的 `IT/test_annotation_workspace_frame.py`「說得出是哪一個回合」，並把列出回應欄位的測試補上這兩個；契約與產生的型別更新。驗證：`IT/test_annotation_workspace*.py`、`IT/test_workspace_*.py`、`BT/unit/task/test_annotation_workspace_schemas.py`、`BT/integration/test_dataset_leak_scan.py` 兩輪；「後端檢查」（`api-contract.md`；等 2.5） [@backend-developer]

## 3. 前端疑點

兩個都先寫測試。**一次就通過 → 測試留下、在 issue #1483 寫「沒有重現」與試過的順序、不改程式**；失敗 → 改到通過，既有的斷言不改。

- [x] 3.1 `AW/submission/apply-result.ts` 的 `leaveTaken`：在 `frontend/src/app/annotation-workspace-page.results.test.tsx` 加兩則，經真的頁面：按送出 → 到儀表板 → 回應之前回到同一筆 → 回應是「不是他的了」（那一筆同時重新派給他，與派給別人各一次）。預期：開著的頁面照平台現在的說法重新讀，控制項可以用或那一筆已經離開。另一則回應是「回合已結束」：標示在他現在的頁面上，已經離開的頁面沒有被帶去別處。重現時的改法：結果交給現在顯示這個任務的那一頁（同 `AW/exception/use-exception-submit.ts`，main 的 `a2a9d8a5a`）：重新讀、「回合已結束」的標示與去哪一筆，都由它做；沒有頁面時只改那一筆自己。只在 `apply-result.ts` 再問一次 `isHere()` 修不好，因為它認得的是已經拆掉的那一次；要動到 `AW/submission/use-answer-writes.ts`。驗證：`cd frontend && pnpm exec vitest run src/app/annotation-workspace-page.results.test.tsx`；「前端檢查」。結果：重現，已照上面的改法修好（D5；等 2.5） [@frontend-developer]
- [x] 3.2 `AW/annotation-workspace-cache.ts` 的 `showWritten`：在 `AW/annotation-workspace-cache.test.ts` 與同一個頁面測試各加一則：框架正在讀、在寫入之前就答好的回應，於寫入之後才到；頁面還在、與已經離開再回來各一次。預期：進度數字不倒退。重現時照 `AW/review/review-cache.ts` 的 `showReviewed`：先取消正在讀的，再改數字。驗證：`cd frontend && pnpm exec vitest run src/features/annotation/annotation-workspace src/app/annotation-workspace-page.results.test.tsx src/app/annotation-workspace-page.submission.test.tsx`；「前端檢查」。結果：離開再回來時重現（1 變回 0），頁面還在時沒有；已先取消正在讀的框架（D5；等 3.1） [@frontend-developer]

## 4. 整體檢查

- [x] 4.1 併入最新的 `origin/main`，照 D §和其他單的重疊 對齊，遷移只有一個 head。跑「後端檢查」、有改前端時「前端檢查」、契約和 `api-contract.md` 一致、重新產生零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm exec openspec validate next-item-lookup --strict`；`pnpm --filter e2e exec playwright test annotation/annotation-submission.spec.ts`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/prototype/`、`design/system/tokens/`。其餘由 PR 的 CI 證明 [@backend-developer]

## Workflow follow-up

- `acceptance-verifier`：沒有新的驗收列；既有的「送出後說得出下一筆」各 Scenario 重驗。量測的數字與兩個前端疑點有沒有重現寫進 `acceptance.md`。
- `ops`：#1258 還沒合併時，在它的 issue 寫「沒有 `open_position` 要維護」；`docs/specs/` 的實作進度沒有要改的。
