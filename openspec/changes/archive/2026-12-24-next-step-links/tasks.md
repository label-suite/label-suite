# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（D1～D8）、[system-design.md](./system-design.md)（下稱 sd）與 [ui-design.md](./ui-design.md)（下稱 ui），欄位看 [api-contract.md](./api-contract.md)。

路徑縮寫：`TK/` 是 `backend/app/modules/task/`，`IT/` 是 `backend/tests/integration/task/`，`TD/` 是 `frontend/src/features/task-management/task-detail/`。

## 怎麼分工

| 線   | 群組 | 只改這些                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 什麼時候開始      |
| :--- | :--- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------- |
| 後端 | 1、3 | `TK/service/` 的 `ready_roster.py`（新）、`publication_facts.py`、`overview.py`；`TK/publication_checks.py`、`TK/schemas/overview.py`；1.1 與 3.1 列出的測試；`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`；`docs/diagrams/architecture/backend-modules.mdx`                                                                                                                                                                                                                                                                                                                     | 馬上              |
| 前端 | 2、4 | `frontend/src/api/generated/`；`TD/overview/overview-fixtures.test-helper.ts`；`TD/` 的 `use-task-detail-params.ts`、`visible-tabs.ts`、`task-detail-view.tsx`、`task-detail-tabs.tsx`、`settings/use-settings-section.ts`；`TD/overview/` 的 `condition-list.tsx`、`condition-link.tsx`（新）、`condition-rows.ts`、`next-step-conditions.ts`、`completion-conditions.ts`、`next-step-card.tsx`、`overview-tab.tsx`；以上的測試；`frontend/src/lib/i18n/locales/` 兩種語言的 `taskDetail.json`；`frontend/src/app/task-detail-page.lifecycle.test.tsx`；`docs/diagrams/architecture/frontend-routes.mdx` | 1.1 提交之後      |
| 旅程 | 5    | `e2e/task-management/next-step-links.spec.ts`（新）、`scenario-ledger.json`、本 change 的 `style-map.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 3 與 4 都完成之後 |

兩條線在同一個 worktree：各自以路徑 `git add`，不同時提交。

### 和正在做的單共用的檔案

| 檔案                                                                                                 | 也在改的單          | 怎麼合                                                        |
| :--------------------------------------------------------------------------------------------------- | :------------------ | :------------------------------------------------------------ |
| `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated/` | #1338、#1280        | 不手動合，合併後重跑 `pnpm api:sync`                          |
| `IT/test_task_publication_volume.py` 的 `FIXED`                                                      | #1338               | 兩邊各加 1，合併後是 `[23, 23, 21]`，重跑確認                 |
| `docs/diagrams/architecture/backend-modules.mdx`                                                     | #1338、#1280        | 只改 §03-03 發布試標與正式標記 與自己的決策紀錄，別人的列都留 |
| `docs/diagrams/architecture/frontend-routes.mdx`                                                     | #1396、#1338、#1280 | 只改任務詳情那一列與自己的決策紀錄，別人的列都留              |
| `scenario-ledger.json`                                                                               | #1338、#1280        | 只改 03-03-S459～S470                                         |

- **不碰**：`frontend/src/app/` 的程式、`frontend/src/features/app-shell/`、`frontend/src/features/annotation/`、`frontend/src/components/`、`TK/service/publication.py`、`TK/repository/`、`TK/service/settings.py`。需要改到時停下來回報。
- **TDD**：先寫測試，看過它因為行為還沒做而失敗，再實作。
- **驗收編號**：只有下面寫明的測試在標題開頭帶 `[03-03-Snnn]`，一條只標一處；其他測試不標。
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- **兩輪**：同一批測試在 SQLite 與 PostgreSQL（`TEST_DATABASE_URL`）都通過。
- 每個群組完成、檢查全綠才提交；1.1 與 2.1 各自一個 commit，依序，一起推；之後 3 與 4 才同時做。

## 1. 後端：能審核的人與新的人數

- [x] 1.1 新增 `TK/service/ready_roster.py` 的 `ready_reviewers(db, rows)`；`TK/service/publication_facts.py` 讀一次 `effective`，由它的結果算 `reviewers`、`arbiters`、`unselected_reviewers`，由過濾帳號之前的那一份算 `arbiter_listed`；`TK/publication_checks.py` 的 `PublicationFacts` 加 `unselected_reviewers` 與 `arbiter_listed`，條件都不讀；`TK/service/overview.py` 的 `arbiter_missing` 改讀 `not arbiter_listed`，意思和欄位說明都不變（D1）；`TK/schemas/overview.py` 加 `unselected_reviewer_count`，`TK/service/overview.py` 填上（D1、D2；sd §能審核的人）。先寫：`IT/test_publication_facts.py` 的 task-overview「沒有勾選的人數只算能審核的人」，含帳號停用與刪除、在任務裡停用、已移除、還沒接受邀請，並改檔頭說明，標記員那一則斷言不改；`backend/tests/unit/task/test_publication_checks.py` 證明 `unselected_reviewers` 與 `arbiter_listed` 不改變條件；`IT/test_task_overview.py` 加一則：名冊有一位審核員與一位平台帳號已停用的仲裁者時，`arbiterMissing` 仍是 `false`、`canPublish` 是 `true`；`IT/test_task_overview.py` 的「等待 IAA 確認的兩項人數相同」，審核員讀到的整個回應找不到 `unselectedReviewerCount`，並把草稿與等待確認的句數改成 8 與 7；`IT/test_task_overview_authz.py` 的標記員 403 與沒有角色 404 都沒有人數。接著 `cd backend && uv run python -m app.scripts.export_openapi` 更新 `openapi.json` 與它的副本，不動 `frontend/`（D8）。驗證：以上後端測試與 `backend/tests/integration/test_export_openapi.py` 兩輪、後端檢查都通過；`openapi.json` 的差異只有這個欄位，和 api-contract 一致 [@backend-developer]

## 2. 前端：重新產生型別

- [x] 2.1 跑 `pnpm --filter frontend api:generate` 更新 `frontend/src/api/generated/`，並在 `TD/overview/overview-fixtures.test-helper.ts` 的三個項目補 `unselectedReviewerCount: 0`，放在同一個 commit（D8）。驗證：`pnpm api:sync` 提交後再跑一次沒有差異；前端檢查通過，既有的斷言都不改 [@frontend-developer]

## 3. 後端：發布跟著改（可和群組 4 平行）

- [x] 3.1 證明發布用同一個條件，程式應該不必再改。`IT/test_task_publication_refused.py` 加 task-publication「帳號已停用的審核員不算在發布檢查裡」四種、「帳號停用的審核員不算人數」三種與「帳號停用的標記員照舊算人數」，回應沒有提到帳號、什麼都沒寫；概覽和發布一致的那一則加上帳號停用與只有沒勾選的人兩種缺口。`IT/test_task_publication_volume.py` 的 `FIXED` 三個數各加 1。S423 留給 #1327，不帶編號。暫時把帳號的判斷拿掉，確認帳號停用的那幾則會失敗。驗證：兩個檔案與 `IT/test_task_publication_replay.py`、`IT/test_task_review_roster.py`、`IT/test_task_overview_snapshot.py` 兩輪都通過 [@backend-developer]
- [x] 3.2 依實作校正 `docs/diagrams/architecture/backend-modules.mdx` §03-03 發布試標與正式標記 的分層表與 Class Diagram（加 `service/ready_roster.py`，標記員與審核員的算法分開寫），§決策紀錄 加一列。重新產生 openapi.json 與前端型別並確認與 api-contract 一致。驗證：`pnpm api:sync` 沒有差異（型別已由 2.1 提交）；`pnpm check:specs` 與後端檢查通過 [@backend-developer]

## 4. 前端：連結與兩種說明（可和群組 3 平行）

- [x] 4.1 一次切到分頁與區塊，以及哪些分頁已開放（D3、D4、D5、D7）。`TD/settings/use-settings-section.ts` 匯出 `withSection`；`TD/use-task-detail-params.ts` 的 `selectTab`、`tabHref` 多一個可省略的區塊；`TD/visible-tabs.ts` 加還沒開放的分頁與查詢函式，並移入 `opensElsewhere`；`TD/task-detail-tabs.tsx` 改用它；`TD/task-detail-view.tsx` 的 `openMembers` 改成通用的前往，`TabContent` 先問分頁開放了沒，其餘分支用型別保證都有內容。先寫 `TD/use-task-detail-params.test.tsx`（三個設定區塊與成員管理的位址，`basic` 不寫 `section`，只多一筆歷史，`ap_stage` 與其他參數留著）與新的 `TD/visible-tabs.test.ts`（三個沒開放的分頁）。驗證：兩個測試檔通過；`TD/task-detail-tabs.test.tsx`、`TD/task-detail-view.test.tsx`、`TD/settings/` 的既有斷言不改也通過 [@frontend-developer]
- [x] 4.2 每一列的連結與說明（D3、D5、D6）。`TD/overview/condition-list.tsx` 的 `ConditionItem` 加 `link`；`TD/overview/condition-rows.ts` 帶出它；`TD/overview/next-step-conditions.ts` 決定 ui §12 列 的第 1 到 8 列與說明 A、B；`TD/overview/completion-conditions.ts` 決定第 9 列，分頁開放了沒由參數傳入；兩種語言的 `taskDetail.json` 加五個連結名稱與兩種說明。`reviewerGap` 不改。先寫 `TD/overview/next-step-conditions.test.ts`：`[03-03-S459]`、`[03-03-S460]`、`[03-03-S462]`、`[03-03-S464]`、`[03-03-S465]`（最少標記者數用 2），各條寫明的中英文都驗；`TD/overview/completion-conditions.test.ts`：`[03-03-S463]` 三種，加上沒有數字的列；`TD/overview/publication-errors.test.ts`：「發布被擋下的通知不寫沒有勾選」。驗證：三個測試檔通過 [@frontend-developer]
- [x] 4.3 畫出連結並接上前往。新增 `TD/overview/condition-link.tsx`（`data-testid` 是 `condition-link`，樣式照 ui §版面與控制項對照），由 `TD/overview/condition-list.tsx` 畫在帶 `id` 的文字之外；`TD/overview/next-step-card.tsx`、`TD/overview/overview-tab.tsx`、`TD/task-detail-view.tsx` 往下傳位址與前往，離開確認通過之後才 `requestTabFocus`。先寫 `TD/overview/condition-link.test.tsx`（位址、一般點擊切換、按著 `Ctrl`／`Command`／`Shift`／`Alt` 與中鍵時不攔）、`TD/overview/next-step-card.test.tsx` 的 `[03-03-S468]`，以及 `TD/task-detail-view.test.tsx`：四種目的地都先問離開確認、再以正確的分頁與區塊切換；「標記進度」還沒開放時沒有它的連結。`frontend/src/app/task-detail-page.lifecycle.test.tsx` 加「有沒完成的內容時先問」：「取消」後網址不變、焦點回到連結，「放棄變更」後在成員管理、焦點在分頁上。驗證：以上測試通過 [@frontend-developer]
- [x] 4.4 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`（ui §常駐文件異動）：§路由 的任務詳情那一列與決策紀錄。驗證：`pnpm check:specs` 與前端檢查通過 [@frontend-developer]

## 5. 旅程、樣式比對與整合檢查

- [x] 5.1 新增 `e2e/task-management/next-step-links.spec.ts`，資料用現有的 `addTeam`、`storeRoster`、`setTaskMember`、`setActive`，不替換回應：`[03-03-S461]` 三種，刪除帳號照 `e2e/admin/account-deletion.spec.ts` 由系統管理員刪；`[03-03-S466]` 只有審核員角色的人，畫面沒有清單與連結；`[03-03-S467]` (1) 到 (4)，用鍵盤，逐一核對網址、檢視狀態、焦點、頁籤數與一次上一頁；`[03-03-S469]` 從連結到勾選、儲存、回來；`[03-03-S470]` 1470 與 390 寬量位置，390 寬中英文都沒有橫向捲動。`scenario-ledger.json`：S459～S462、S464、S466、S468～S470 拿掉；S463 改 `partial`、#1258，note 寫 (1)、(2) 的畫面；S467 改 `partial`、#1258，note 寫 (5)；S465 改 `partial`、#1406，note 寫最少標記者數是 1 的那一種。驗證：`cd e2e && pnpm exec playwright test task-management/next-step-links.spec.ts task-management/trial-rounds-refused.spec.ts task-management/trial-rounds-acceptance.spec.ts task-management/trial-rounds-access.spec.ts task-management/task-detail-tabs.spec.ts`、`pnpm --filter e2e test:static` 通過；`pnpm check:scenarios` 沒有關於 S459～S470 的項目 [@frontend-developer]
- [x] 5.2 樣式比對。在自己的前後端用設定 API 建一個草稿任務，名稱是 `[驗收] 審核員未勾選`，有一位啟用中的審核員、沒有勾選；設 `COMPARE_EMAIL` 與 `COMPARE_PASSWORD`，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/next-step-links/style-map.json --frontend <網址>`。量不到的（底線變粗、焦點框、說明 B 的換行、390 寬的左緣）照 ui §版面與控制項對照 逐條看，淺色與深色、中文與英文各一次。建資料的腳本不提交。驗證：結束碼 0，回報輸出與看過的項目 [@frontend-developer]
- [ ] 5.3 整合檢查：先把 `origin/main` 合進分支，照「和正在做的單共用的檔案」處理；合進來的有 #1396 時，再跑一次 `[03-03-S467]`。`pnpm check`、後端檢查、前端檢查、`pnpm exec openspec validate next-step-links --strict` 通過；`git diff --name-only origin/main...HEAD` 沒有「不碰」的檔案。完整的測試以 pull request 的 CI 確認 [@frontend-developer] （由主 session 在合併前以 PR 1448 的 CI 確認；#1396 先合併時，合進來之後再跑一次 `[03-03-S467]`）

## Workflow follow-up

- 群組 5 完成後做一次程式審查與一次 Codex 審查，再驗收。
- `acceptance.md` 寫明 S463 (1)、(2) 與 S467 (5) 移交 #1258，S465 的 1 位那一種移交 #1406，並在兩張 issue 補上要驗的項目。S423 留在 #1327，在它的 issue 註明條件已由本單做好，規格差異與它 `tasks.md` 的 3.2 要以合併後的條文為底。
- 歸檔時更新 `docs/specs/03-task-management/index.mdx` 03-03 那一列的實作進度。
