# Tasks

依據：行為看 `specs/`，選擇看 [design.md](./design.md)（下稱 D），做法看 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)（下稱 ac），畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)（Qn、Wn）。

## 怎麼分工

| 線   | 群組   | 只改這些                                                                                                                    | 什麼時候開始              |
| :--- | :----- | :-------------------------------------------------------------------------------------------------------------------------- | :------------------------ |
| 後端 | 1      | 契約：`backend/`、`openapi.json`、`frontend/src/api/generated/`                                                             | #1478 與 #1229 都合併之後 |
| 後端 | 2 到 4 | `backend/`、`docs/diagrams/`（`frontend-routes.mdx` 除外）、`scripts/`、`critical-coverage.json` 的後端清單、`CHANGELOG.md` | 依序                      |
|      | 5      | 關卡，不改功能                                                                                                              | 群組 4 之後               |
| 前端 | 6      | `frontend/src/`（`api/generated/` 除外）、`frontend-routes.mdx`                                                             | 5.1 通過之後，依序        |
|      | 7      | 關卡，不改功能                                                                                                              | 群組 6 之後               |
| 前端 | 8      | `e2e/`、本 change 的 `style-map.json` 與 `ui-design.md` 的數值                                                              | 7.1 通過之後              |
|      | 9      | 只檢查與併入                                                                                                                | 全部完成後                |

一個 worktree，**同時只有一位**，照編號做。以路徑 `git add`，不用 `git stash`、`--amend`。每個 task 的檢查通過就提交一次。前端發現契約要改時停下來，由後端改完、提交，前端再接。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`AL/` 是 `frontend/src/features/annotation/annotation-list/`，`APP/` 是 `frontend/src/app/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/`
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **編號**：寫在測試標題的開頭（`[04-01-S<n>]`），一個編號只由一個 task 的一則測試主責，見最後的對照表；一則測試證明兩條時兩個編號都寫在最前面。補充的測試只寫 Scenario 名稱
- **兩輪**：`cd backend && uv run pytest -n 2 <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest -n 2 <檔案>`（本機 `docker run postgres:16`，用自己的埠），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run mypy --strict --platform win32 app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`；本機有 semgrep 時照 `.github/workflows/ci.yml` 的規則跑改到的檔案，沒有就看 CI
- **查詢**：部分索引的條件用 `app.core.db.constant` 寫進句子（B5）；名額與紀錄的合併照 #1229 的 `slot_counts`（不比 `task_id`、執行以 `func.coalesce` 比對、寫出「不是已放棄」）；不寫成「每一列走一遍整次執行」的合併
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **前端測試**：`cd frontend && pnpm exec vitest run --maxWorkers=2 <檔案>`
- **標記員沒有變**：改到共用檔案的 task 另跑標記員那一側的測試，斷言一條都不改：後端 `IT/test_annotation_tasks.py`、`IT/test_annotation_list_isolation.py`、`BT/lint/test_annotation_list_readers.py`；前端 `src/features/annotation/annotation-list` 與 `src/app/annotation-list-page*.test.tsx`
- **契約零差異**：`pnpm api:sync` 之後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出
- **E2E 用自己的埠，一次一個檔案**：`E2E_BASE_URL=http://localhost:5379 E2E_API_URL=http://localhost:8379 pnpm --filter e2e exec playwright test --trace=off <檔案>`
- **完整的測試與 200,000 筆的量測不在本機跑**：前者只在 CI，後者只在 GitHub 的機器
- 假資料的記號用 `CANARY-` 開頭

## 1. 契約先定

- [x] 1.1 併入最新的 `origin/main`，確認 #1478 與 #1229 **整張**都在裡面，沒有就停下。逐項核對並把「相同／不同」寫進 issue #1479，**不同就停下回報**：(1) 維護者對 `ui-design.md` G1 到 G6、W1、W3、W4 的回答，和 `clarification.md` 不同就照「改哪裡」改本 change；(2) `ReviewerShareRepository.remaining`、`next_actionable`、`Remaining`、`ReviewActionableData`、`ReviewNextUnitData`、`ReviewSubmissionService._actionable`、`ReviewUnitRepository.state_counts`、`RunProgressRepository.slot_counts`、`round_agreement`、`effective_targets`、`completion_rate`、`shows_ids`、前端的 `NoActionableReview`、`OwnAnnotationFirst`、`workspaceHref` 都還在；(3) #1258 有沒有先合併，`review_units.py` 以它的為底，`SlotCounts` 多的欄位留著；`slot_counts` 是 #1229 `70f6bb1b0` 改過的那一份；(4) 規格的 30 列沒有改寫；`specs/` 的 MODIFIED 與 REMOVED 和 `openspec/specs/` 逐條比，只差本單改的字。驗證：`pnpm check:specs && pnpm check:er`；`pnpm exec openspec validate reviewer-list-summary --strict` [@backend-developer]
- [x] 1.2 三個端點與欄位：`TK/schemas/review_summary.py`、`TK/router/review_summary.py`（`get_review_summary`、`list_unsubmitted_items`、`get_next_review_unit`，用 `ReviewGrant`）、`TK/service/review_summary.py` 的骨架：個數先都是 0、入口先是空的一頁、沒有下一個；輪次、回合與 `runId` 就給真的（和 `TK/service/annotation_tasks.py` 共用「顯示第幾輪、第幾個回合」的函式，它的回應不變）。`listReviewUnits` 的一頁加 `runId`（`TK/schemas/review_list.py`、`TK/service/review_list.py`）。先寫失敗的 `BT/unit/task/test_review_summary_schemas.py`（欄位名單、可不可以是空值、`kind` 與數值同時有或沒有、`runId` 是空值時個數都是 0）與 `IT/test_review_summary_access.py`：「每一種身分讀任務摘要」、`422` 的每一種、標頭；`IT/test_review_summary_run.py`：三個回應的 `runId` 與輪次、回合，在 R1、發布 R2、退回草稿、正式標記四個時刻各讀一次，和 `getAnnotationTask` 的相同；`BT/unit/task/test_review_list_schemas.py` 的欄位名單；三個操作登記進 `BT/support/leak_calls.py`、`leak_scene.py` 與 `BT/unit/test_leak_scan_rules.py`；`BT/lint/test_annotation_list_readers.py` 的 `REVIEW` 加本單的檔案（只加有的，後面的 task 各自補）。驗證：以上兩輪；`BT/integration/test_dataset_leak_scan.py` 兩輪；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py tests/unit/test_openapi_tags.py`；標記員沒有變；「後端檢查」（ac；D1、D12；等 1.1） [@backend-developer]
- [x] 1.3 重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：契約零差異；`operationId` 是 `getReviewSummary`、`listUnsubmittedItems`、`getNextReviewUnit`；`pnpm --filter frontend typecheck`（等 1.2） [@backend-developer]

## 2. 後端：規則

- [x] 2.1 `TK/review_summary_rules.py`：四項計數、覆蓋率（用 `completion_rate`，全部是 0 時回 0）、`is_completed`、`summary_agreement`。先寫失敗的 `BT/unit/task/test_review_summary_rules.py`：`[04-01-S140]`、`[04-01-S207]`、`[04-01-S228]`、「好幾種輸出類型的 IAA 寫達標數」四種、「一種有門檻加一種沒有」兩種、「計算失敗的回合不算算完」、沒有目前這一輪、只有一種而沒有門檻、`probe_output` 換掉輸出類型的名稱結果相同、已完成的三件事各缺一件。驗證：該檔；「後端檢查」（D4、D8；sd §覆蓋率、§IAA；等 1.3） [@backend-developer]

## 3. 後端：讀取

- [x] 3.1 個數只有一份：`TK/repository/review_units.py` 的 `state_counts` 收好幾次執行並扣掉被排除的，「沒有被排除」的條件移到這裡，`TK/repository/reviewer_share.py` 匯入同一個；條件寫成相關的純量子查詢，以名額的鍵查排除表，不用會變成合併的 `EXISTS`。`TK/service/review_progress.py` 抽出 `require_every_unit`，行為不變。`slot_counts` 只用，不改。先寫失敗的 `IT/test_review_unit_state.py` 增補「被排除的單位不算進個數」與「一次讀好幾次執行」；`IT/test_run_progress_reader.py` 增補一則「以這個任務問別的任務真的有的執行，得到沒有」：#1229 的測試只有不存在的執行，這一則守住既有的行為，一開始就會通過。驗證：以上與 `IT/test_review_progress.py`、`test_round_completion.py`、`test_slot_states.py`、`test_reviewer_share.py`、`test_annotator_work.py`、`IT/test_review_list_volume.py`、`test_review_volume.py`、`test_run_progress_volume.py`、`test_review_submission_volume.py`（斷言不改）兩輪；`BT/lint/test_partial_index_conditions.py`；「後端檢查」（D3；sd §單位的個數；等 2.1） [@backend-developer]
- [x] 3.2 摘要：`ReviewSummaryReader`（收好幾個任務）與 `ReviewSummaryService.summary`，都在一個 `read_snapshot`；照 sd §缺了審核單位 的四步，`slot_counts` 每次都讀。先寫失敗的 `IT/test_review_summary.py`：`[04-01-S144]`、`[04-01-S190]`、「沒有送齊就不算已完成」與「只送出一部分或被排除的」平台那一半、兩種標記階段的 IAA 相同、送出了但沒有人可以分派的算待審、「已送出的標記缺了審核單位時不給數字」三種都是 `500`，本文與紀錄檔不說缺哪一個。驗證：該檔兩輪；「後端檢查」（D1、D4；等 3.1） [@backend-developer]
- [x] 3.3 尚未送出的樣本：`TK/repository/unsubmitted_items.py`、`ReviewSummaryService.unsubmitted`；編號由 `shows_ids` 與 `ItemTextReader.label` 決定。先寫失敗的 `IT/test_unsubmitted_items.py`：`[04-01-S133]`、「尚未送出的筆數和逐筆問的相同」六種資料，另外在別的任務放排除、結果不變、「尚未送出的入口一次列二十個」平台那一半（46 筆、翻完每一頁）、「自己也要標的那一筆照列」的回應、用 `id` 與用列號。驗證：該檔兩輪；「後端檢查」（D5、D6；等 3.2） [@backend-developer]
- [x] 3.4 快速審核：`TK/service/review_actionable.py` 的 `ReviewActionableReader`，`TK/service/review_submission.py` 改用它，`ReviewSummaryService.next_unit` 加上他的成員識別碼。先寫失敗的 `IT/test_review_quick_entry.py`：`[04-01-S158]`、`[04-01-S180]`、`[04-01-S193]`、「爭議中的單位在仲裁做好前不算」「三處的可處理是同一份」（真的送出審核）「只有自己還沒送出的單位而且都已定稿」、離冊的人沒有、別的階段與退回草稿時沒有、送來的 `reviewer_id` 不影響。驗證：該檔與 `IT/test_review_actionable.py`、`test_review_submission*.py`（斷言不改）兩輪；契約零差異；「後端檢查」（D2；等 3.3） [@backend-developer]

## 4. 後端：證明、量測與文件

- [x] 4.1 不外露：先寫失敗的 `IT/test_review_summary_isolation.py`：「自己還沒送出的那一筆不算可處理也不多說」（比對前不排序）「任務摘要找不到不該說的」「只差答案與切分的資料集摘要相同」，兩種語言，本文、標頭與紀錄檔，另有一則常駐的反例證明比對抓得到差異。`BT/lint/test_annotation_list_readers.py` 補齊本單的檔案並各加一則越界會失敗的樣本。驗證：以上與 `BT/integration/test_dataset_leak_scan.py` 兩輪；`BT/lint/test_answer_isolation_paths.py`；標記員沒有變；「後端檢查」（等 3.4） [@backend-developer]
- [x] 4.2 走過的列：先寫失敗的 `IT/test_review_summary_volume.py`，照 `IT/test_review_list_volume.py` 與 `BT/support/query_plans.py`：「一般與通用的計畫都不走很多遍」，三個讀取各在一筆都沒送出、只剩最後 20 筆、全部送出而且定稿時；「被排除的很多時仍在上限內」的兩種資料，以 1,000 筆的執行與別的任務 6,000 個排除比走過的列，一般與通用的計畫各一次。`slot_counts` 因別的任務的排除超過界限時停下回報，不在這裡改。把任何一句改回比 `task_id` 的合併、把部分索引的條件改回參數、或改成從排除表出發時會紅，不提交，寫在提交說明。驗證：該檔與 `IT/test_review_list_volume.py`、`test_review_volume.py` 兩輪，PostgreSQL 0 skipped（sd §花多少；等 4.1） [@backend-developer]
- [x] 4.3 **量，只在 GitHub 的機器上**。`BT/support/volume_cases.py`、`annotation_volume.py` 與 `scripts/measure-annotation-reads.mjs` 加「最大的任務摘要在上限內」的兩種資料、三個時間點與四種讀取，以及「被排除的很多時仍在上限內」的兩種資料；`slot_counts` 的時間另記一欄，PostgreSQL 量統計前後，也以 `--kept-plans` 量一次；先在 `scripts/tests/measure-annotation-reads.test.mjs` 寫失敗的判斷。照 #1478 的做法在 GitHub 的機器跑，每種資料庫三輪、每一輪每一個讀取三次，取最高，數字、提交與連結寫進 sd §花多少。**超過上限就停下回報**，不加索引、不存計數、不改上限。驗證：`pnpm test:scripts`；兩種資料庫的結束碼都是 0（等 4.2） [@backend-developer]
- [x] 4.4 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」；改 `TK/service/annotation_tasks.py` 說明裡過時的 #1479；`CHANGELOG.md` 只拿掉「Do not release before #1479 is in」那一條，其他不發版的條目留著，並在新增的項目寫上審核員的任務摘要與快速審核。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；契約零差異；`BT/integration/test_exported_document.py`；`git grep -n '#1479' backend/app CHANGELOG.md` 沒有輸出（等 4.3） [@backend-developer]

## 5. 關卡：後端完成

- [ ] 5.1 併入最新的 `origin/main`，跑「後端檢查」、契約零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`（含 semgrep），`answer-isolation` 不低於 90%。再由主 session 以 `codex exec` 審查，特別看：個數、送齊與可處理有沒有第二份條件；缺了單位的三種情況；排除表的讀取有沒有隨別的任務變大；扣掉被排除的會不會讓回合提早結束；拿掉 `task_id` 之後別的任務的執行讀不讀得到；自己還沒送出的那一筆從三個回應、時間與紀錄檔說不說得出別人做到哪；標記員的讀取碰不碰得到；有沒有每一筆走一遍整次執行的句子。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 6**（留著：Codex 後端兩輪沒有未解決的 Critical 或 High；[上一次 CI](https://github.com/label-suite/label-suite/actions/runs/52588492142)（`9e9716d70`）只有 `compose` 是紅的，測試已修正，等下一次 CI） [@backend-developer]

## 6. 前端

- [x] 6.1 句子與去處（共用層）：`frontend/src/lib/review-summary.ts`、`frontend/src/lib/annotation-address.ts` 的 `reviewEntryHref`；`common` 語言檔加 ui §摘要怎麼寫 與 §字面 的字。先寫失敗的 `src/lib/review-summary.test.ts`：`[04-01-S137]`、`[04-01-S139]`、`[04-01-S142]`、`[04-01-S143]`、`[04-01-S229]`（四種、兩種語言）、千分位、0 / 0、數值的進位和任務詳情相同；`src/lib/annotation-address.test.ts` 增補：五項與四個檢視狀態、兩種 `notice`、不帶樣本。驗證：以上；`src/lib/i18n`；「前端檢查」（D7、D8；W2；等 5.1） [@frontend-developer]
- [x] 6.2 卡片：`AL/review/use-review-summary.ts`、`AL/task-info-card.tsx`、`work-summary.ts`、`use-annotation-list.ts`、`annotation-list-cache.ts`；進度條的名稱與 `aria-valuetext`。`AL/task-picker-card.tsx` 的審核員那一張拿掉空的進度條，`AL/task-summary-layout.tsx` 沒有進度條時不留間距。先寫失敗的 `AL/task-info-card.test.tsx` 增補：`[04-01-S141]`、`[04-01-S227]`（三種、兩種語言）、後面接這次執行的樣本筆數、讀螢幕聽到分母、輪次與回合用摘要的而不是 `getAnnotationTask` 的；`APP/annotation-list-page.reviewer.test.tsx`：「審核員打開清單」「摘要讀不到」「兩次讀取之間發布了新的回合」「兩次讀取之間退回草稿」（各兩種先後）「清單或入口是另一個回合的」清單那一半（含只重讀一次）、換任務與階段時不留舊的數字、切回頁籤時重讀、離開頁籤時丟掉快取；`AL/task-picker.test.tsx`：「兼任兩種角色的卡分得出來」，連 `aria-hidden` 的進度條也找不到，標記員那一張還在。原本斷言卡片沒有數字的測試照 delta 改。驗證：以上；標記員沒有變；「前端檢查」（D1、D12；W4；等 6.1） [@frontend-developer]
- [x] 6.3 尚未送出的說明列：`AL/review/unsubmitted-note.tsx`、`use-unsubmitted-items.ts`，放在 `AL/task-summary-layout.tsx` 新的 `note` 那一格（一份 DOM，並排時用格線，不用 `order`）。通知由 `frontend/src/pages/annotation-annotation-list/` 的頁面把 `workspaceNotify(showToast)` 交給 `AL/annotation-list-view.tsx`，6.4 用同一個。先寫失敗的 `AL/review/unsubmitted-note.test.tsx`：`[04-01-S134]`、`[04-01-S136]`、`[04-01-S181]`、`[04-01-S225]`（兩種語言、焦點、列完按鈕不見）、「顯示更多讀取失敗」（`top-center`）、「英文的冒號與第一個入口之間有空白」、「窄的畫面上快速審核在說明列之前」的 DOM 與 Tab 順序、「清單或入口是另一個回合的」入口與「顯示更多」那一半、入口讀不到時的重試、入口的網址沒有 `annotator_id`、筆數 0 時沒有讀取。驗證：該檔；`node scripts/check-component-reuse.mjs`；標記員沒有變；「前端檢查」（D10、D11、D12；Q2、Q6、W1、W3；等 6.2） [@frontend-developer]
- [x] 6.4 快速審核：`AL/review/use-quick-review.ts`，換掉 `AL/task-info-card.tsx` 裡固定寫說明的那一段；按鈕的忙碌樣子。先寫失敗的 `AL/review/use-quick-review.test.tsx`：`[04-01-S160]`（兩種、兩種語言）、`[04-01-S161]`、`[04-01-S162]`（和 #1229 的定稿卡比同一份字）、`[04-01-S184]`、「快速審核讀取失敗」（`top-center`）、連按只讀一次、再按一次再讀螢幕一次、每次都重新讀。驗證：該檔；`APP/annotation-list-page.reviewer.test.tsx`；標記員沒有變；「前端檢查」（D9；Q4、Q6；等 6.3） [@frontend-developer]
- [x] 6.5 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃」；改 `AL/` 說明裡過時的 #1479。驗證：`pnpm check:specs`；`git grep -n '#1479' frontend/src` 沒有輸出；契約零差異（等 6.4） [@frontend-developer]

## 7. 關卡：前端完成

- [ ] 7.1 併入最新的 `origin/main`，「前端檢查」、契約零差異、`pnpm check:specs`；CI 全部 `success`。主 session 以 `codex exec` 審查群組 6，特別看：讀不到時有沒有任何地方寫成 0 或沒有可處理的；切換任務、角色、階段時會不會看到別的任務或別的回合的數字、列與入口；重讀會不會停不下來；句子與連結儀表板能不能直接用；連按與過期的回應；鍵盤、焦點與讀螢幕；標記員的卡片有沒有變。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 8**（留著：Codex 前端兩輪沒有未解決的 Critical 或 High；[上一次 CI](https://github.com/label-suite/label-suite/actions/runs/52588492142)（`9e9716d70`）只有 `compose` 是紅的，測試已修正，等下一次 CI） [@frontend-developer]

## 8. E2E 與畫面

- [x] 8.1 新增 `e2e/annotation/annotation-review-summary.spec.ts`，審核以 `e2e/shared/annotation-review.ts`（#1228、#1229）真的送出：`[04-01-S135]`、`[04-01-S138]`、`[04-01-S145]`、`[04-01-S197]`、`[04-01-S198]`、「自己也要標的那一筆照列」、只用鍵盤按快速審核與顯示更多。`e2e/annotation/annotation-review-list.spec.ts` 裡 S126 到 S128、S176 用到的爭議單位改成真的送出審核再跑一次，斷言不改。驗證：以自己的埠、`--repeat-each=3`；`pnpm --filter e2e test:static`（等 7.1） [@frontend-developer]
- [x] 8.2 新增 `e2e/annotation/annotation-review-summary-layout.spec.ts`：1440、1024、768、375，中文與英文，淺色與深色：摘要很長、45 筆入口、很長的樣本 ID、已完成；整頁不左右捲，「顯示更多」自成一列；「窄的畫面上快速審核在說明列之前」三種寬度，以位置與 Tab 各驗一次；通知不蓋住「快速審核」；挑任務的審核員卡片沒有進度條。驗證：同 8.1（等 8.1） [@frontend-developer]
- [x] 8.3 校正 `style-map.json` 的前端網址、步驟與 selector，啟動自己的前後端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/reviewer-list-summary/style-map.json --frontend <網址>`，除了 ui 的例外表沒有其他差異；其餘照 ui §版面與控制項對照 逐條看。驗證：結束碼 0，回報輸出（等 8.2） [@frontend-developer]

## 9. 收尾

- [x] 9.1 併入最新的 `origin/main`，照 D §和其他單的重疊 逐列對齊；MODIFIED 的條文和主規格逐條比。本機執行並回報摘要：「後端檢查」、契約零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-01`、`pnpm exec openspec validate reviewer-list-summary --strict`；`git diff --name-only origin/main...` 沒有 `docs/specs/`（索引的實作進度除外）、`design/prototype/`、`design/system/tokens/`（2026-12-30：`origin/main` 沒有新的提交；上列檢查都通過） [@backend-developer]
- [ ] 9.2 以 PR 的 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：後端兩種資料庫（PostgreSQL 0 skipped）、`coverage`、`frontend`、E2E 的各段、`api-contract`、`compose`、`scenario-coverage`、semgrep。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關（留著：由主 session 以推上去之後的 CI 確認） [@backend-developer]

## 預計的索引異動

`ops` 歸檔時更新 `docs/specs/04-annotation/index.mdx` 的 04-01 那一列實作進度。

## 編號由哪個 task 主責

| 編號                         | task                                  |
| :--------------------------- | :------------------------------------ |
| 04-01-S140、S207、S228       | 2.1                                   |
| S144、S190                   | 3.2（S144 在儀表板的那一半由 #736）   |
| S133                         | 3.3                                   |
| S158、S180、S193             | 3.4（S158 從儀表板按的那一半由 #736） |
| S137、S139、S142、S143、S229 | 6.1                                   |
| S141、S227                   | 6.2                                   |
| S134、S136、S181、S225       | 6.3                                   |
| S160、S161、S162、S184       | 6.4                                   |
| S135、S138、S145、S197、S198 | 8.1                                   |
| S159                         | 不在本單，由 #1350                    |
