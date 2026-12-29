# Tasks

依據：行為看 `specs/`，選擇看 [design.md](./design.md)（下稱 D），做法看 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)（下稱 ac），畫面看 [ui-design.md](./ui-design.md)（下稱 ui），預設做法看 [clarification.md](./clarification.md)（An）。

## 怎麼分工

| 線   | 群組 | 只改這些                                                                                                                                    | 什麼時候開始            |
| :--- | :--- | :------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------- |
| 後端 | 1    | 契約：`backend/`、`openapi.json`、`frontend/src/api/generated/`，與前端測試資料補一個欄位                                                   | **#1228 合併之後**      |
| 後端 | 2    | 鎖定：`backend/`、`docs/diagrams/`（`frontend-routes.mdx` 除外）、`critical-coverage.json` 的後端清單                                       | 群組 1 之後             |
|      | 3    | 關卡，不改功能                                                                                                                              | 群組 2 之後             |
| 前端 | 4、5 | `frontend/src/`（`api/generated/` 除外）、`e2e/`、`frontend-routes.mdx`、`critical-coverage.json` 的前端清單、本 change 的 `style-map.json` | 關卡 3.1 通過之後，依序 |
|      | 6    | 不改功能，只檢查                                                                                                                            | 全部完成後              |

一個 worktree，**同時只有一位**：後端做完群組 1 到 3，前端才開始（`AGENTS.md` §SDD Workflow）。照編號做。以路徑 `git add`，不用 `git stash`。每個 task 的檢查通過就提交一次。前端發現契約要改時停下來，由後端改完、提交，前端再接。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`，`APP/` 是 `frontend/src/app/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/`，字面照 ui §字面
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作；每次提交之後分支上沒有紅的測試
- **編號**：寫在測試標題的開頭（`[04-02-S<n>]`），一個編號只由一個 task 的一則測試主責，見最後的對照表。補充的測試只寫 Scenario 名稱
- **兩輪**：`cd backend && uv run pytest -n 2 <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest -n 2 <檔案>`（本機 `docker run postgres:16`，用自己的埠），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run --maxWorkers=2 <檔案>`
- **E2E 用自己的埠，一次一個檔案**：`E2E_BASE_URL=http://localhost:5319 E2E_API_URL=http://localhost:8319 pnpm --filter e2e exec playwright test --trace=off <檔案>`，先確認沒有人用。寄信的替身固定在 4319，別的 worktree 正在跑 E2E 時等它結束
- **契約零差異**：`pnpm api:sync` 之後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出
- **完整的測試只在 CI 跑**。本機只跑 task 列出的檔案
- 假資料的記號用 `CANARY-` 開頭。

## 1. 契約先定

- [x] 1.1 併入最新的 `origin/main`，確認 #1228 已在裡面，再核對下列各項，把「相同／不同」寫進 issue #1319；**不同就停下回報，不自己轉接**：(1) 規格 04-02 的 16 列與 §作答被鎖住的兩種情況；(2) 六份 delta 的 MODIFIED 和 `openspec/specs/` 逐條比，`annotation-workspace` 與 `backend-code-boundaries` 兩條以 #1228 的版本為底；(3) `BT/lint/test_annotation_list_readers.py` 怎麼擋標記員的讀取用到審核的程式，`review_facts.py` 的 `review_lock` 開得了例外；(4) `submitted_record`、`review_revision`、`lock_unit` 還在；`TK/service/annotation_workspace.py`、`own_answer.py`、`AW/submission/action-row.tsx` 的樣子和 sd、ui 說的相同；(5) #1258 有沒有合併；有的話，排除與作廢的寫入有沒有另一條路寫得進已審的作答。驗證：`pnpm exec openspec validate annotation-answer-lock --strict` [@backend-developer]
- [x] 1.2 契約：`TK/schemas/annotation_answers.py` 的 `AnnotationAnswerData` 加 `lock`（必有、可空、三個值）；`TK/errors.py` 加 `AnnotationInReviewError`、`AnnotationFinalizedError` 與兩種語言的訊息；兩個寫入端點在 OpenAPI 列出這兩個碼。`own_answer.py` 先一律給 `null`，和現在的行為相同。先寫失敗的 `BT/unit/task/test_annotation_workspace_schemas.py`（欄位名單、三個值、別的值不收）與 `BT/unit/task/test_annotation_errors.py`（狀態、碼、訊息是固定的字）。`pnpm api:sync` 之後，前端型別檢查指出缺欄位的測試資料（`AW/workspace-fixtures.test-helper.ts` 等）只補 `lock: null`，不改別的。驗證：以上；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py`；既有的 `IT/test_annotation_readback.py` 兩輪；`pnpm --filter frontend typecheck`；契約零差異；「後端檢查」（ac；等 1.1） [@backend-developer]

## 2. 後端：鎖定

- [x] 2.1 先後與唯一的回答：`TK/answer_lock_rules.py` 加 `AnswerLock`、`LockFacts`、`first_lock`；`TK/service/answer_lock.py` 的 `AnswerTarget` 換成 `LockTarget`，`reason(db, target)` 只在已送出時問 `review_lock`；`TK/repository/annotation_tasks.py` 加 `AnnotationTaskRow.is_running`。先寫失敗的 `BT/unit/task/test_answer_lock.py`：「每一種組合恰好一個原因」走遍 2×2×2×2×2 與兩個階段、試標沒有 `finalized`；`BT/unit/task/test_run_in_progress.py`：每一種任務狀態乘每一種週期，`is_running` 和 `running_run` 相同。`critical-coverage.json` 的 `answer-isolation` 加這兩個檔案。驗證：以上；`BT/lint/test_answer_isolation_paths.py`；「後端檢查」（D1、D2；sd §原因與先後；等 1.2） [@backend-developer]
- [x] 2.2 寫入：`TK/service/annotation_writes.py` 的 `_lock_of` 交出 `LockTarget`，`_REFUSALS` 加兩個；檔案開頭的說明寫出審核在鎖住名額之後另一句問。先寫失敗的 `IT/test_annotation_answer_lock.py`：「每一種狀態寫入的結果」「帶著舊的記號也是同一個原因」「回應遺失之後才被鎖住」「問不到審核的狀態」「拒絕沒有歷程」（以 `BT/support/annotation_writes.py` 的 `stored` 逐列比對），「任務已完成時不能再改」與「兼任的人之後被審」的寫入那一半。驗證：以上與既有的 `IT/test_annotation_writes*.py`（不改斷言）兩輪；「後端檢查」（sd §寫入時；等 2.1） [@backend-developer]
- [x] 2.3 打開一筆：`TK/service/own_answer.py` 算出 `lock`（`submission_final` 不放進去），`TK/service/annotation_workspace.py` 交給它階段與回合在不在進行。`BT/lint/test_annotation_list_readers.py` 只替 `answer_lock.py` 開 `review_lock` 這一個名稱，先寫失敗的樣本「標記員的讀取只問得到兩個是非」。同檔 `IT/test_annotation_answer_lock.py` 先寫失敗的：`[04-02-S151]`、`[04-02-S152]`、`[04-02-S153]`、`[04-02-S159]`、「讀題目時說得出為什麼不能改」「退回草稿之後同一筆又派給他」、2.2 兩則的讀取那一半，並斷言打開與寫入說的是同一個原因。驗證：以上、`IT/test_annotation_readback.py`、`test_annotation_workspace_*.py` 兩輪；`BT/lint/test_annotation_list_readers.py`；「後端檢查」（sd §打開一筆時；等 2.2） [@backend-developer]
- [x] 2.4 給 #1229 的接點與並行：`TK/repository/review_units.py` 的 `lock_slot`（`FOR UPDATE`，和歷程同一種強度）、`TK/service/review_facts.py` 的 `lock_for_review`，說明寫出 #1229 要在哪一步呼叫；`BT/support/review_units.py` 加 `send_review`，照 sd §給 #1229 的接點 **第 2 到 7 步**寫，含歷程：先 `lock_task` 與審核員自己的成員資格，再 `lock_for_review`。開工前先照 sd §每一個寫入的人怎麼上鎖 的表對過現在的程式，不同就停下回報。先寫失敗的 `IT/test_annotation_answer_lock_race.py`：「審核先完成」「標記員先完成」「自己審自己標的那一筆」「別的名額不必等」。**兩種資料庫都是兩條真的連線**：PostgreSQL 用 `BT/support/overlap.py` 的做法；SQLite 用磁碟上的檔案，第一條拿著寫入鎖時確認第二條已經送出第一句而沒有完成，不用睡，每一則有時限。驗證：兩輪各連跑 10 次；三種改法都試過會紅、不提交、寫在 PR：把 `review_lock` 移到 `lock_slot` 之前（PostgreSQL）、`lock_for_review` 不鎖名額（PostgreSQL）、`send_review` 在 `lock_task` 之前就讀受審的答案（兩種資料庫）；「後端檢查」（D3；等 2.3） [@backend-developer]
- [x] 2.5 看不出來：先寫失敗的 `IT/test_annotation_answer_lock_isolation.py`：「五種還沒送出審核的情況都相同」「試標的審核內容怎麼不同都逐字相同」「比對真的抓得到差異」（常駐的反例，不改產品的程式）「只差受保護內容時也相同」，都含讀題目、外框、左欄、標記清單與每一種拒絕，兩種語言，本文、標頭與紀錄檔。`BT/support/leak_scene.py` 多一筆審核中與一筆已定稿，讓既有的外洩掃描走到兩個新的拒絕。驗證：以上、`BT/integration/test_dataset_leak_scan.py`、`IT/test_annotation_writes_isolation.py`、`test_review_assignment_isolation.py` 兩輪；「後端檢查」（sd §標記員看得出什麼；等 2.4） [@backend-developer]
- [x] 2.6 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`（鎖定那一節、§標記歷程旁的接點、§已知限制 的鎖順序改成 sd 那張表）、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉「規劃中」。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；契約零差異；`BT/integration/test_exported_document.py`；「後端檢查」（等 2.5） [@backend-developer]

## 3. 關卡：後端審查

- [x] 3.1 併入最新的 `origin/main`，跑「後端檢查」、契約零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`，`coverage` job 的 `answer-isolation` 不低於 90%。再由主 session 以 `codex exec` 審查，特別看：有沒有一條路寫得進已審的作答、審核是不是在鎖住名額之後才問、`lock_for_review` 的順序、試標已定稿看不看得出來、靜態檢查的例外夠不夠窄。Critical 與 High 修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前前端不開始** **完成：後端各項與 `coverage` 都通過（[第一輪 CI](https://github.com/label-suite/label-suite/actions/runs/52421296248)），Codex 對後端沒有意見** [@backend-developer]

## 4. 前端

- [x] 4.1 一處對照與提示：`AW/submission/answer-lock.ts`（一個原因對到四組字與顏色）、`AW/submission/lock-notice.tsx`（`frontend/src/components/ui/alert.tsx`，`role="note"`、以標題命名）；`annotationWorkspace` 語言檔兩種語言。先寫失敗的 `AW/submission/lock-notice.test.tsx`：兩種、兩種語言、顏色、鎖頭讀螢幕跳過、沒有按鈕與連結；`round_closed` 與沒有原因時不出現。驗證：該檔、`src/lib/i18n`、`node scripts/check-component-reuse.mjs`；「前端檢查」（ui §鎖定提示；等 3.1） [@frontend-developer]
- [x] 4.2 打開就鎖住：`AW/answering/item-answering.tsx` 依 `answer.lock` 只能看、放提示、決定那一行；`AW/submission/action-row.tsx` 的 `SaveState` 多一種（鎖頭加一句），兩顆按鈕的說明連到提示。先寫失敗的 `APP/annotation-workspace-page.locked.test.tsx`：`[04-02-S148]`、`[04-02-S150]`、`[04-02-S155]`、`[04-02-S156]`、`[04-02-S157]`、`[04-02-S158]`、`[04-02-S289]`、「鎖住時只有鎖定提示」「回合結束就不能再改」的 (1)、八種控制項、讀取完成之前不先畫成可以改的。驗證：該檔、`APP/annotation-workspace-page.final.test.tsx`、`AW/submission/action-row.test.tsx`（既有的斷言不改）；「前端檢查」（ui §每一種原因；等 4.1） [@frontend-developer]
- [x] 4.3 快捷鍵：`AW/use-sample-shortcuts.ts` 收「停用時要做什麼」，`AW/annotation-workspace-view.tsx` 接上；只有兩種鎖才跳說明。先寫失敗的測試，放 `APP/annotation-workspace-page.locked.test.tsx`：`[04-02-S149]`、`[04-02-S154]`、連按只有一則、用滑鼠按沒有反應；`AW/use-sample-shortcuts.test.tsx`：回合結束與兼任照原本的沒有作用。驗證：以上與 `APP/annotation-workspace-page.shortcuts.test.tsx`；「前端檢查」（A2；等 4.2） [@frontend-developer]
- [x] 4.4 開著時才被鎖住：`AW/submission/send-answer.ts` 多兩種結果；`apply-result.ts` 清掉沒存的、重讀、一則通知；`use-open-answer.ts` 重讀到鎖住時同樣處理，通知用那一種的字，`round_closed` 時留著。先寫失敗的 `APP/annotation-workspace-page.locked-while-open.test.tsx`：「開著頁面時被鎖住會說明」四種、「結果回來時已經換到別筆」、回合結束的 (2)、存草稿被拒絕、重讀失敗時仍是只能看、沒有定時的請求；內容沒有出現在主控台。驗證：該檔、`APP/annotation-workspace-page.results.test.tsx`、`.final.test.tsx`、`.unsaved.test.tsx`、`src/features/annotation/annotation-workspace`；「前端檢查」（D5；等 4.3） [@frontend-developer]
- [x] 4.5 對話串：先寫失敗的測試，放 `APP/annotation-workspace-page.dialogue.test.tsx`：「對話串鎖住時照樣能切顯示」。預期只需要接上 `readOnly`；要改 `frontend/src/components/answer-controls/` 才做得到時停下回報。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx` 的兩列。驗證：該檔；`pnpm check:specs`；「前端檢查」（等 4.4） [@frontend-developer]

## 5. E2E 與原型對照

- [x] 5.1 準備資料：`e2e/shared/task_db.py` 用 #1228 加的「把單位寫成爭議中或已定稿」；沒有「回合已結束」時沿用 `finish_round`，不另寫。新增 `e2e/annotation/annotation-answer-lock.spec.ts`：`[04-02-S329]`（四種、兩種語言；在開著的時候寫入審核）、`[04-02-S402]`（兩種、兩種語言）、`[04-02-S411]`（審核員在另一個瀏覽器真的打開單位並存決策草稿，兩種語言）；鎖定提示、通知與按鈕在 1470、390 寬量得到、不超出，通知的顏色。標記清單那一列仍是「已送出」，沒有記號。驗證：以自己的埠、`--repeat-each=3` 通過；`pnpm --filter e2e test:static`（A8；等 4.5） [@frontend-developer]
- [x] 5.2 校正 `style-map.json` 的前端 selector 與步驟，啟動自己的前後端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-answer-lock/style-map.json --frontend <網址>`，除了 ui 的兩張例外表沒有其他差異；量不到的照 ui §版面與控制項對照 逐條看，375、768、1024、1470，淺色與深色、中文與英文。驗證：結束碼 0，回報輸出（等 5.1） [@frontend-developer]
- [ ] 5.3 **第二次審查。** CI 全部 `success`；主 session 以 `codex exec` 審查群組 4、5，特別看：有沒有先畫成可以改的、沒存的內容在哪一種原因留著或清掉、兩種鎖的字會不會對錯、主控台有沒有內容。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High **審查已過，最後沒有未解決的 Critical 或 High；CI 以合併前最後一輪為準** [@frontend-developer]

## 6. 最後核對

- [x] 6.1 併入最新的 `origin/main`，照 D §和其他單的重疊 逐列對齊；MODIFIED 的條文和主規格逐條比，只差本單改的字。本機執行並回報摘要：「後端檢查」、契約零差異、「前端檢查」、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-02`、`pnpm exec openspec validate annotation-answer-lock --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`（模組索引的實作進度除外）、`design/prototype/`、`design/system/tokens/` **完成：2026-12-29 併入 `main`，列出的檢查在本機通過，後端與前端的完整測試在 CI 通過** [@backend-developer]
- [ ] 6.2 以 PR 的 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`coverage`、`frontend` 與 E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關 **[第一輪 CI](https://github.com/label-suite/label-suite/actions/runs/52421296248)除了 `e2e (6)` 都通過：三則逐欄比對作答的舊測試不認得 `lock`，已補上；合併前最後一輪全部通過才合併，結果在 PR #1500** [@backend-developer]

## 16 條的主責測試

都是 04-02，都完整驗。

| 在哪裡驗         | task | 檔案                                            | 編號                                     | 條數 |
| :--------------- | :--- | :---------------------------------------------- | :--------------------------------------- | ---: |
| 後端 integration | 2.3  | `IT/test_annotation_answer_lock.py`             | S151、S152、S153、S159                   |    4 |
| 前端頁面         | 4.2  | `APP/annotation-workspace-page.locked.test.tsx` | S148、S150、S155、S156、S157、S158、S289 |    7 |
| 前端頁面         | 4.3  | 同上                                            | S149、S154                               |    2 |
| E2E              | 5.1  | `e2e/annotation/annotation-answer-lock.spec.ts` | S329、S402、S411                         |    3 |

S148、S150、S155、S156 平台那一半（給哪一個原因、看不出什麼）在 2.2 到 2.5 以補充的測試驗。

## Workflow follow-up

- `acceptance-verifier` 覆蓋 16 條與 issue 的移交清單；寫明審核中與已定稿是準備的資料；`coverage` 的實測值貼進 `acceptance.md`。W1 列在「待維護者確認」
- `ops` 更新 `scenario-ledger.json`：指向 #1319 的七筆（S148、S150、S152、S154、S329、S402、S411）結清；更新 `docs/specs/04-annotation/index.mdx` 裡 04-02 的實作進度
- `ops` 在接手的 issue 加移交清單：
  - #1229：照 sd §給 #1229 的接點 送出審核，一定經 `lock_for_review`；把 `send_review` 換成真的，重跑 9 條與並行測試，再加 sd 表列的並行（PostgreSQL）：對存決策草稿、對分派、對成員的停用、移除與加入；拿到單位之後不再鎖執行；任務的時間會不會讓標記員的卡片換位置；不改 `annotation_record`
  - #1350、#1259：定稿只寫 `settled_at`
  - 原型同步單：ui 的 D1、D2、D3 照這裡更新，D4、D5 補上
- PR 本文列出 W1、clarification 的預設做法與三種試過會紅的改法
