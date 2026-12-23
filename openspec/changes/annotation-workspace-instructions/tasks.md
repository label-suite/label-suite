# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)。

**1.1 不需要 #1279，可以提早試**：它不留下任何修改，而結果決定這個做法走不走得通。**其餘的 task 都等 #1279 合併**（規格 #1307 已合併）：每一組都改到 #1279 建立的檔案。

## 怎麼分工

| 線   | 群組    | 只改這些                                                                                                                      | 什麼時候開始                      |
| :--- | :------ | :---------------------------------------------------------------------------------------------------------------------------- | :-------------------------------- |
|      | 1       | 試驗與核對，不留產品程式                                                                                                      | 1.1 可以提早；1.2 起等 #1279 合併 |
| 後端 | 2、3    | `backend/`、`docs/`（`frontend-routes.mdx` 除外）、`critical-coverage.json`、`frontend/src/api/generated/`                    | 1.1 到 1.3 通過之後，依序         |
| 前端 | 4       | `frontend/`（`src/api/generated/` 除外）、`pnpm-lock.yaml`、`.github/workflows/ci.yml`、`e2e/public-entry/`、`scripts/tests/` | 1.1 到 1.3 通過之後，依序         |
|      | 5       | 關卡，不改功能                                                                                                                | 2 到 4 都完成之後                 |
| 前端 | 6、7、8 | `frontend/src/`、`e2e/`、`critical-coverage.json` 的前端清單、`frontend-routes.mdx`、本 change 的 `style-map.json`            | 關卡 5.1 通過之後，依序           |
|      | 9       | 不改功能，只檢查                                                                                                              | 全部完成後                        |

一個 worktree，同時最多一位後端與一位前端。可以同時做的只有：群組 2、3 和群組 4。同一組裡依序。各自以路徑 `git add`，不同時提交。

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`，`MD/` 是 `frontend/src/features/annotation/markdown/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/annotationWorkspace.json`，字面照 ui §字面
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **編號**：寫在測試標題的開頭（`[04-02-S<n>]`），一個編號只由一個 task 的一則測試主責，見最後的對照表。補充的測試只寫 Scenario 名稱
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run <檔案>`。`pnpm --filter frontend test -- <檔案>` 會忽略檔名、跑完全部
- **E2E 用自己的埠**：`E2E_BASE_URL=http://localhost:5280 E2E_API_URL=http://localhost:8280 pnpm --filter e2e exec playwright test <檔案>`，先確認沒有人用。寄信的替身固定在 4319，別的 worktree 正在跑 E2E 時等它結束
- **經公開入口**：照 CI 的 `compose` job 起 Lite 編排（`docker compose up --build --wait`），再跑 `E2E_TARGET=compose E2E_BASE_URL=http://localhost:8080 pnpm --filter e2e test <檔案>`；做完 `docker compose down -v` 只清自己的
- 本機只跑 task 列出的檔案，全部的測試由 PR 的 CI 證明（9.2）。每個群組完成、檢查通過才提交；提交後分支上沒有紅的測試
- 假資料要一眼看得出是假的，記號用 `CANARY-` 開頭。不在 worktree 建置文件站，文件只跑 `pnpm check:specs`

## 1. 試驗與核對（依序）

- [ ] 1.1 **試一份真的 PDF。** 併入 `origin/main`，起 Lite 編排，用專案負責人的附件下載加一段**不提交**的修改改成 `inline`，在同源的頁面裡以內嵌框打開一份多頁、有文字的 PDF；整組安全標頭照 `frontend/nginx.conf`，不改值。分別在一般的 Chrome 與 Playwright 看：內容有沒有真的畫出來、有沒有 CSP 違規、`navigator.pdfViewerEnabled` 是什麼、自動測試要用哪一種瀏覽器模式才有檢視器、怎麼斷言看得到內容。**一般的 Chrome 畫不出來就停下回報，不放寬標頭、不改成下載。** 驗證：結果與截圖貼進 issue #1280；`git status --short` 沒有留下修改（D4） [@frontend-developer]
- [ ] 1.2 核對後端：逐項把「相同／不同／沒有」寫進 issue #1280。**#1279**（`TK/router/common.py` 的 `WORKSPACE_GRANT`、`TK/service/annotation_tasks.py` 的 `find_granted_task` 與 `frozen_settings`、`TK/service/annotation_workspace.py` 的 `open`、`TK/repository/annotation_workspace.py` 的 `annotator_guideline`、`BT/unit/task/test_annotation_workspace_schemas.py`、`BT/integration/task/test_annotation_workspace_isolation.py` 的比對工具、`critical-coverage.json` 的 `answer-isolation`）；既有的 `TK/router/settings_sections.py` 的 `_AttachmentResponse`、`TK/service/guideline_update.py` 的 `attachment`、`BT/support/leak_calls.py`。**規格頁**：`specs/` 的 40 條 Scenario、規格 Q72、Q73，與 ui §字面的每一句，2026-12-23 已和 `main` 的 04-02 比過，這裡再逐字比一次；不同時以規格頁為準，由主 session 派 `planner` 改規劃。#1279 沒合併或名稱不同就停下回報。驗證：核對表在 #1280；`pnpm check:specs`、`pnpm check:er`、`pnpm exec openspec validate annotation-workspace-instructions --strict` 通過，而且沒有「Archive would refuse」（等 1.1） [@backend-developer]
- [ ] 1.3 核對前端：#1279 的 `AW/guideline-column.tsx`、`guideline-drawer.tsx`、`task-guide.tsx`、`use-annotation-workspace.ts`、`annotation-workspace-cache.ts`、`use-sample-shortcuts.ts` 與 `frontend/src/pages/annotation-annotation-workspace/`；ui §元件樹 每一個「沿用」。跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-workspace-instructions/style-map.json --prototype-only`；#1303 已合併，#1308 也合併過就依量到的值校正 `style-map.json`，要改 `ui-design.md` 時回報。驗證：結束碼 0，結果補進同一則核對表（等 1.2） [@frontend-developer]

## 2. 後端：資料表與任務詳情的修正

- [ ] 2.1 說明確認紀錄表：`TK/models/guideline_confirmations.py`、`TK/models/__init__.py`、`backend/alembic/versions/` 一支新的遷移（接在當時最新的一版之後）。先寫失敗的 `BT/integration/test_guideline_confirmation_migration.py`：spec database-migration 的三個 Scenario、兩種資料庫的欄位說明。依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`，標記已落地與 Alembic revision。驗證：該檔、`BT/integration/test_migrations.py`、`BT/unit/test_db_comments.py`、`BT/unit/test_check_constraints_match_migrations.py` 兩輪；`pnpm check:er && pnpm check:specs`；「後端檢查」（D6） [@dba]
- [ ] 2.2 附件不在時由 `500` 改成 `404`。**先改既有的測試**：`BT/integration/task/test_task_guideline_attachment.py` 的 `test_a_file_missing_from_the_storage_is_a_server_error` 改名 `…_is_not_found` 並改斷言，加「附件不在儲存裡」的另一半（儲存故障仍是 `500`、紀錄檔一行沒有檔名），確認是紅的。再搬出 `TK/service/guideline_files.py` 的 `GuidelineFileOpener` 與 `TK/router/guideline_files.py` 的 `GuidelineFileResponse`；`settings_sections.py`、`guideline_update.py` 改用它們，成功時的標頭逐字不變。校正 `error-codes.mdx`、`endpoint-authorization.mdx`、`backend-modules.mdx` 裡寫 `500` 的地方。驗證：該檔與 `BT/integration/task/test_task_guideline_update.py` 兩輪；「後端檢查」；`pnpm check:specs`（等 2.1；D7） [@backend-developer]

## 3. 後端：說明檔案與確認

- [ ] 3.1 外框的三個欄位：`TK/guideline_confirmation_rules.py`、`TK/repository/annotation_workspace.py`、`TK/service/annotation_workspace.py`、`TK/schemas/annotation_workspace.py`。先改 `BT/unit/task/test_annotation_workspace_schemas.py` 的名單，並寫失敗的 `BT/unit/task/test_guideline_confirmation_rules.py`（四項各少一項、只有空白的說明）、外框的類型遇到不認得的是 `application/octet-stream` 而不是失敗，與 `BT/integration/task/test_annotation_guideline_required.py`：`[04-02-S39]`（以固定的 `Clock` 差 14 個月、換一個 client）、`[04-02-S66]`（含釘住同一版）、`[04-02-S67]`、`[04-02-S380]`、「移出再加回來」「別人確認不影響我」；確認的列先由測試直接寫進表。外框的句數不變。驗證：以上與 `BT/integration/task/test_annotation_workspace_frame.py` 兩輪；「後端檢查」（等 2.2；D3） [@backend-developer]
- [ ] 3.2 兩個端點：`TK/router/annotation_guideline.py`、`TK/service/annotation_guideline.py`、`TK/schemas/annotation_guideline.py`、`TK/repository/guideline_confirmations.py`。先寫失敗的 `BT/integration/task/test_annotation_guideline_files.py`：「每一種不能讀的情況」「沒有登入、權限關掉與形狀不對」「儲存故障」「每一種類型的標頭」「不認得的類型」「另存新版之後」、用戶端斷線後檔案有關、20 MB 的位元組相同；`BT/integration/task/test_annotation_guideline_confirmation.py`：`[04-02-S383]`（以固定的 `Clock` 確認、真的刪除帳號）、「重複與同時確認」「送來別人的身分或多的欄位」「不需要確認時不記」「沒有確認仍讀得到題目」，以及句數上限。**同一次**把兩個 `operationId` 登記進 `BT/support/leak_calls.py`，兩個 service 檔加進 `critical-coverage.json` 的 `answer-isolation`；**跑外洩掃描之前先跑 `pnpm api:sync`**，產生的契約與前端型別一起提交。驗證：以上兩輪；`BT/integration/test_dataset_leak_scan.py` 兩輪；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py tests/unit/test_openapi_tags.py`；`node --test scripts/tests/check-critical-coverage.test.mjs`；「後端檢查」（等 3.1；D1、D2、D5） [@backend-developer]
- [ ] 3.3 看不到的都看不出來：先寫失敗的 `BT/integration/task/test_annotation_guideline_isolation.py`：`[04-02-S378]`（帶記號的審核員那一組，外框、每一個位置、每一種錯誤與紀錄檔）、「兼任的人讀到的相同」「只差測試集的兩個任務」（比對前不排序）；反例：把審核員那一組的檔案個數加進回應，比對必須失敗。`BT/integration/test_dataset_leak_scan.py` 加受派的標記員在發布之後讀這兩個都是 `200`。驗證：兩輪；「後端檢查」（等 3.2） [@backend-developer]
- [ ] 3.4 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；`pnpm api:sync` 後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出；`BT/integration/test_exported_document.py` 兩輪；「後端檢查」（等 3.3） [@backend-developer]

## 4. 影響全站的兩個檔案與 Markdown 的規則

- [ ] 4.1 公開入口的重複標頭：先擴充 `e2e/public-entry/task-guideline-upload.spec.ts`，逐行讀附件下載的原始標頭，**確認現在 `X-Content-Type-Options` 真的有兩行**；沒有就不改設定，只留測試並回報。有的話在 `frontend/nginx.conf` 的 `/api/v1/` 加 `proxy_hide_header X-Content-Type-Options;`，並確認裡面每一個巢狀的 location 都繼承得到。驗證：經公開入口跑這一檔與 `scripts/check-security-headers.sh http://localhost:8080`，結束碼 0；`node --test scripts/tests/check-security-headers.test.mjs`；spec security-headers「檔案下載沒有重複的安全標頭」的附件那一半（工作區的三種檔案由 7.4 補）（D10） [@frontend-developer]
- [ ] 4.2 HTTP 出口：`frontend/src/api/mutator.ts` 改成由呼叫端宣告要收哪些檔案類型，加 `headersOnly`；頭像的操作宣告三種圖片，行為不變。檔案現在 287 行，上限 300；放不下時先把「回應是不是檔案」搬到 `frontend/src/api/file-response.ts`，行為不變。先在 `mutator.test.ts` 寫失敗的「讀 Markdown 說明檔案」「只看 PDF 的標頭」；`mutator.test.ts` 已經 616 行，新的案例放 `frontend/src/api/mutator.files.test.ts`。既有的測試一條斷言都不改。驗證：`cd frontend && pnpm exec vitest run src/api` 與「前端檢查」；完整的 E2E 由 5.1 的 CI 跑（等 4.1；D10） [@frontend-developer]
- [ ] 4.3 Markdown 的規則：以 `pnpm --filter frontend add react-markdown remark-gfm` 加套件。新增 `MD/heading-anchors.ts`、`MD/markdown-address.ts`、`MD/markdown-document.tsx`。先寫失敗的同名測試：`[04-02-S51]`、`[04-02-S54]`、`[04-02-S55]`、`[04-02-S57]`、`[04-02-S58]`、`[04-02-S391]`、`[04-02-S392]`、「兩份說明有同名的標題」「連結裡包著外部圖片」「固定的例子」「不能排版時仍讀得到全文」（載不進來、內容出錯各一則）、外部圖片沒有產生 `img` 元素、標題階層不亂跳。原始碼 MUST NOT 出現 `dangerouslySetInnerHTML`。還沒有接進頁面。驗證：`cd frontend && pnpm exec vitest run src/features/annotation/markdown`；「前端檢查」，建置輸出裡這兩個套件在自己的一塊；`pnpm audit --prod` 沒有 High 以上（等 4.2；D8、D9） [@frontend-developer]

## 5. 關卡：第一次審查

- [ ] 5.1 併入最新的 `origin/main`，跑「後端檢查」「前端檢查」、`pnpm api:sync` 零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`，含完整的 E2E、`compose` 與 `coverage`；再由主 session 以 `codex exec` 審查群組 1 到 4，特別看標記員拿得到哪一組哪一版、相同的 `404`、內嵌的名單、位址的判斷與兩個全站的檔案。Critical 與 High 由寫那段程式的角色修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 6**（D11） [@backend-developer]

## 6. 前端：清單、預覽與彈窗（依序）

- [ ] 6.1 讀檔案與清單：`AW/use-guideline-file.ts`、`AW/guideline-file-list.tsx`，接進 `guideline-column.tsx` 與 `guideline-drawer.tsx`；`annotation-workspace-cache.ts` 一起清說明檔案；`frontend/src/styles/theme.css` 補 `--file-markdown`；新增語言檔全部的鍵；`use-guideline-file.ts` 加進 `critical-coverage.json` 的前端清單。先寫失敗的同名測試：`[04-02-S47]`、「不認得的類型」的畫面那一半（照常列出、點了不送請求）、「沒有檔案」「換筆時檔案清單不變」「開檔案時發現說明換了版本」「看著檔案時失去角色」（快取是空的）、重讀外框只有一次；`frontend/src/app/annotation-workspace-page.guideline.test.tsx`：`[04-02-S48]`。驗證：`cd frontend && pnpm exec vitest run src/features/annotation src/app/annotation-workspace-page.guideline.test.tsx src/lib/i18n` 與「前端檢查」；`node --test scripts/tests/check-critical-coverage.test.mjs`（D2） [@frontend-developer]
- [ ] 6.2 預覽視窗：`AW/guideline-preview-dialog.tsx`，接進 `annotation-workspace-view.tsx`。先寫失敗的同名測試：三種內容與標題、關閉鈕的名稱、關掉就取消讀取、不能內嵌時不畫框、`showToast` 收到的句子裡沒有追蹤碼而 `traceId` 是讀檔案那一次的、沒有回應時是空值（外殼不改）、記得剛點的那一列。驗證：同 6.1（等 6.1；D4） [@frontend-developer]
- [ ] 6.3 進場彈窗：`AW/guideline-gate-dialog.tsx`、`AW/use-guideline-gate.ts`；彈窗開著時 `use-sample-shortcuts.ts` 只攔下、不換筆。先寫失敗的同名測試：`[04-02-S68]`、`[04-02-S69]`、`[04-02-S314]`、`[04-02-S382]`、`[04-02-S394]`、`[04-02-S395]`、「兩份之中一份已經不在」「伺服器沒有記下時有追蹤碼」「不能排版的說明可以確認」「較早的讀取晚回來」（舊的回應晚到、換語言各一則）spec error-trace-display「說明檔案的三句錯誤附上追蹤碼」的彈窗那兩句、一份一份讀、記下之後不重讀外框。驗證：同 6.1，加 `src/features/annotation/annotation-workspace/use-sample-shortcuts.test.tsx`（等 6.2；D3、D7） [@frontend-developer]

## 7. E2E（依序）

- [ ] 7.1 準備資料：新增 `e2e/shared/annotation-guidelines.ts`，以產品的操作建立帶說明檔案的任務並發布，提供真的多頁 PDF、圖片與 Markdown；`e2e/shared/annotation-workspace-page.ts` 加檔案清單、預覽與彈窗的操作；`e2e/shared/task_db.py` 只加「把一個說明檔案從儲存拿掉」，防護不變。驗證：每一種各做一次並以端點讀回；`pnpm --filter e2e test:static` [@frontend-developer]
- [ ] 7.2 新增 `e2e/annotation/annotation-guideline-files.spec.ts`：`[04-02-S38]`、`[04-02-S49]`、`[04-02-S52]`、`[04-02-S53]`（含從手機抽屜打開）、`[04-02-S56]`、`[04-02-S315]`（兩種、兩種語言，通知下方的追蹤碼那一行與「複製」）、`[04-02-S384]`（監聽請求，外部網站一個都沒有）、`[04-02-S389]`、`[04-02-S390]`（進頁面前把 `navigator.pdfViewerEnabled` 設成 `false`，真的下載）、「寬的表格」；375、768、1440 整頁不左右滑。驗證：以自己的埠、`--repeat-each=3` 通過（等 7.1） [@frontend-developer]
- [ ] 7.3 新增 `e2e/annotation/annotation-guideline-gate.spec.ts`：`[04-02-S40]`、`[04-02-S59]`、`[04-02-S60]`、`[04-02-S61]`、`[04-02-S62]`、`[04-02-S63]`、`[04-02-S64]`、`[04-02-S65]`、`[04-02-S393]`（用 7.1 真的拿掉檔案，兩種語言）。驗證：同 7.2（等 7.2） [@frontend-developer]
- [ ] 7.4 經公開入口：新增 `e2e/public-entry/annotation-guideline-pdf.spec.ts`：`[04-02-S50]`（照 1.1 定下的瀏覽器模式，斷言看得到 PDF 的內容、沒有新分頁、沒有 CSP 違規）、「PDF 不下載兩次」（20 MB，第一次請求是被中止的）、「檔案下載沒有重複的安全標頭」的三種檔案。需要的標記員帳號由 `.github/workflows/ci.yml` 的 `compose` job 照現有拋棄式帳號的步驟建立，連同 `scripts/tests/ci-workflow.test.mjs`。驗證：經公開入口跑這一檔 `--repeat-each=3`；`node --test scripts/tests/ci-workflow.test.mjs`（等 7.3；D4） [@frontend-developer]

## 8. 原型對照與第二次審查

- [ ] 8.1 校正 `style-map.json` 的前端 selector，啟動自己的前後端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-workspace-instructions/style-map.json --frontend <網址>`，沒有登記外的差異；量不到的照 ui §版面與控制項對照 逐條看，淺色與深色、中文與英文各一次。手邊有 iPhone 就在真機開一次 PDF，沒有就記下「沒有驗到」。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃」。驗證：比對的結束碼 0，回報輸出；`pnpm check:specs` [@frontend-developer]
- [ ] 8.2 **第二次審查。** 本機檢查與 CI 同 5.1；主 session 以 `codex exec` 審查群組 6 到 8，特別看失去角色與換版本時殘留什麼、彈窗擋不擋得住、焦點，以及 PDF 測試是不是真的看到內容。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High（D11） [@frontend-developer]

## 9. 整體檢查

- [ ] 9.1 併入最新的 `origin/main`，本機執行並回報摘要：「後端檢查」、`pnpm api:sync` 零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-02`、`pnpm exec openspec validate annotation-workspace-instructions --strict`；`git diff --name-only origin/main...HEAD` 沒有 `design/prototype/`、`design/system/tokens/`，`docs/specs/` 只有 ops 之後要改的索引 [@backend-developer]
- [ ] 9.2 推上 PR 後，以 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`coverage`、`frontend`、E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關 [@backend-developer]

## 40 條的主責測試

都是 04-02；＊是只驗一部分的 1 條。

| 在哪裡驗         | task | 編號                                              | 條數 |
| :--------------- | :--- | :------------------------------------------------ | ---: |
| 後端 integration | 3.1  | S39、S66、S67、S380                               |    4 |
| 後端 integration | 3.2  | S383                                              |    1 |
| 後端 integration | 3.3  | S378                                              |    1 |
| 前端             | 4.3  | S51、S54、S55、S57、S58、S391、S392               |    7 |
| 前端             | 6.1  | S47、S48                                          |    2 |
| 前端             | 6.3  | S68、S69、S314、S382、S394、S395                  |    6 |
| E2E              | 7.2  | S38、S49、S52、S53、S56、S315＊、S384、S389、S390 |    9 |
| E2E              | 7.3  | S40、S59、S60、S61、S62、S63、S64、S65、S393      |    9 |
| E2E，公開入口    | 7.4  | S50                                               |    1 |

S315 剩下的「中欄照樣可以作答」由 #1317 驗。S378 的文字那一半先在 #1279 驗過，在這裡整條結清。

## Workflow follow-up

- `acceptance-verifier` 覆蓋 40 條：39 條完整、S315「部分驗證 → #1317」。1.1 的試驗結果、`coverage` 的實測值與 iPhone 有沒有看過寫進 `acceptance.md`。
- `ops` 更新 `scenario-ledger.json`：39 條結清，S315 指向 #1317。
- `ops` 在接手的 issue 加移交清單：
  - #1317：S315 的作答；彈窗要擋住操作列與兩個快捷鍵；沒有確認過也不擋送出
  - #778：彈窗出現時作答控制項不能操作（S61 的「不能開始作答」與 S393 的「可以作答」再驗一次）
  - #1228：外框與檔案端點加審核員的兩組，要另外決定怎麼分辨是哪一組；審核員不出現彈窗（S379、S381）
  - #1229、#775：排版用 `MarkdownDocument`；引用只存 `MD/heading-anchors.ts` 推導、沒有前綴的錨點，規則不得改
  - #781：右欄換成兩個頁籤時，檔案清單留在第一個
- `ops` 更新 `docs/specs/04-annotation/index.mdx` 裡 04-02 的實作進度。歸檔前從主規格重新複製本單改過的條文；#1279 要先歸檔。
- PR 本文列出 ui §待維護者確認（W1 到 W3）、補寫的文字 N1、N2、N4 到 N6、兩個新套件，與 clarification 的決議。原型同步 #1308 不擋本單。
