# Tasks

依據：行為看 `specs/`，做法看 [design.md](./design.md)（下稱 D）與 [system-design.md](./system-design.md)（下稱 sd），欄位看 [api-contract.md](./api-contract.md)，畫面看 [ui-design.md](./ui-design.md)（下稱 ui），裁定看 [clarification.md](./clarification.md)。

順序是 #1279 → #778 → #1317 → 本單。2026-12-24 已和 #1279、#774、#1159、#778 的程式與 #1317 的規劃逐項對過；開工時只看後來的差別。

## 怎麼分工

| 線   | 群組    | 只改這些                                                                                                                                       | 什麼時候開始                       |
| :--- | :------ | :--------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------- |
|      | 1       | 試驗與核對，不留產品程式                                                                                                                       | 1.1 已完成；1.2、1.3 等 #1317 合併 |
| 後端 | 2、3    | `backend/`、`docs/`（`frontend-routes.mdx` 除外）、`critical-coverage.json` 的後端清單、`frontend/src/api/generated/`                          | 見下                               |
| 前端 | 4       | `frontend/`（`src/api/generated/` 除外）、`pnpm-lock.yaml`、`.github/workflows/ci.yml`、`e2e/public-entry/`、`scripts/tests/`                  | 見下                               |
|      | 5       | 關卡，不改功能                                                                                                                                 | 2 到 4 都完成之後                  |
| 前端 | 6、7、8 | `frontend/src/`、`e2e/`、`.github/workflows/ci.yml`、`critical-coverage.json` 的前端清單、`frontend-routes.mdx`、本 change 的 `style-map.json` | 關卡 5.1 通過之後，依序            |
|      | 9       | 不改功能，只檢查                                                                                                                               | 全部完成後                         |

一個 worktree，一位後端、一位前端。可以同時做的只有群組 2、3 和群組 4。同一組裡依序。各自以路徑 `git add`，不同時提交。

### 什麼可以先開始

| 什麼時候                              | 後端                  | 前端            |
| :------------------------------------ | :-------------------- | :-------------- |
| #1317 還在做，**主 session 通知之後** | 2.1 → 2.2             | 4.1 → 4.2 → 4.3 |
| #1317 的後端做完並推上（它的 5.6）    | 3.1 → 3.2 → 3.3 → 3.4 | 修 4 的問題     |
| #1317 合併之後                        | 1.2；5.1              | 1.3             |
| 關卡 5.1 通過之後                     | 修審查的問題；9       | 6 → 7 → 8       |

- **第一列已准（clarification Q8），但要等通知**：一次最多兩張產品單，有空位時主 session 才通知；沒有通知不開始，也只做這一列
- **第一列的程式檔案，#1317 都不碰**，只有兩處例外：`frontend/nginx.conf`（4.1 加一行在 `/api/v1/`，它加的是另外兩個路徑）；字典與 ER（2.1 改自己的那張表、已落地的張數與決策紀錄，它改 `annotation_record`、`task_membership`）。合併時兩邊都留
- **2.2 不改常駐文件**，三份都留到 3.4，#1317 那時已經改完
- **群組 3 要等 #1317 的後端**：兩張都改 `TK/service/annotation_workspace.py`、`TK/schemas/annotation_workspace.py`、`BT/unit/task/test_annotation_workspace_schemas.py`、`BT/lint/test_annotation_list_readers.py`、`BT/support/leak_calls.py`、`critical-coverage.json`、`openapi.json` 與產生的 client
- **群組 6 要等 #1317 的前端**：兩張都改 `annotation-workspace-view.tsx`、`annotation-workspace-cache.ts`、語言檔；彈窗還要擋住它的按鈕與計時
- 遷移接在開工當時最新的一版之後（現在是 `c6f2a9d41b73`）；#1317 沒有遷移。提早做而別的單先加了遷移，就改 `down_revision`，不另加合併用的遷移

共同約定：

- **路徑**：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`AW/` 是 `frontend/src/features/annotation/annotation-workspace/`，`MD/` 是 `frontend/src/features/annotation/markdown/`。語言檔在 `frontend/src/lib/i18n/locales/{zh-TW,en}/annotationWorkspace.json`，字面照 ui §字面，用語照 `design/system/brand.md`（「你」、「送出」、不用文字字元當圖示）
- **TDD**：先寫失敗的測試，確認紅燈是因為行為還沒做，再實作。同一個 task 交付測試與實作
- **編號**：寫在測試標題的開頭（`[04-02-S<n>]`），一個編號只由一個 task 的一則測試主責，見最後的對照表。補充的測試只寫 Scenario 名稱
- **兩輪**：同一組後端測試跑 `cd backend && uv run pytest <檔案>` 與 `cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest <檔案>`（本機 `docker run postgres:16`），PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **跑指定的前端測試**：`cd frontend && pnpm exec vitest run --maxWorkers=2 <檔案>`；下面寫的 `vitest run` 都要加 `--maxWorkers=2`。`pnpm --filter frontend test -- <檔案>` 會忽略檔名、跑完全部
- **追蹤碼**：一律用共用的 `frontend/src/components/trace-id-line.tsx`，不自己畫，也不斷言那一行只有「複製」（「回報問題」之後會加在同一個元件裡）
- **E2E 用自己的埠**：`E2E_BASE_URL=http://localhost:5280 E2E_API_URL=http://localhost:8280 pnpm --filter e2e exec playwright test <檔案>`，先確認沒有人用。寄信的替身固定在 4319，別的 worktree 正在跑 E2E 時等它結束
- **經公開入口**：照 CI 的 `compose` job 起 Lite 編排（`docker compose up --build --wait`），再跑 `E2E_TARGET=compose E2E_BASE_URL=http://localhost:8080 pnpm --filter e2e test <檔案>`；做完 `docker compose down -v` 只清自己的
- 本機只跑 task 列出的檔案，全部的測試由 PR 的 CI 證明（9.2）。每個群組完成、檢查通過才提交；提交後分支上沒有紅的測試
- 假資料要一眼看得出是假的，記號用 `CANARY-` 開頭。不在 worktree 建置文件站，文件只跑 `pnpm check:specs`

## 1. 試驗與核對（依序）

- [x] 1.1 （2026-12-24 完成：畫得出來，沒有改標頭；結果在 issue #1280，寫進 D4、D12。沒有先併入 `origin/main`，用的是 Playwright 的 Chromium，不是一般的 Chrome）**試一份真的 PDF。** 併入 `origin/main`，起 Lite 編排，用專案負責人的附件下載加一段**不提交**的修改改成 `inline`，在同源的頁面裡以內嵌框打開一份多頁、有文字的 PDF；整組安全標頭照 `frontend/nginx.conf`，不改值。分別在一般的 Chrome 與 Playwright 看：內容有沒有真的畫出來、有沒有 CSP 違規、`navigator.pdfViewerEnabled` 是什麼、自動測試要用哪一種瀏覽器模式才有檢視器、怎麼斷言看得到內容。**一般的 Chrome 畫不出來就停下回報，不放寬標頭、不改成下載。** 驗證：結果與截圖貼進 issue #1280；`git status --short` 沒有留下修改（D4） [@frontend-developer]
- [x] 1.2 核對後端：逐項把「相同／不同／沒有」寫進 issue #1280，只看 2026-12-24 之後的差別。**#1317**：`TK/service/annotation_workspace.py` 的 `open`、`TK/service/own_answer.py`、`TK/router/common.py` 的 `read_json_body`、`BT/lint/test_annotation_list_readers.py` 的 `ENTRIES` 與例外、`critical-coverage.json`、`compose` job 準備的標記員與任務。**既有的**：`WORKSPACE_GRANT`、`find_granted_task`、`TK/repository/annotation_workspace.py` 的 `annotator_guideline`、`TK/router/settings_sections.py` 的 `_AttachmentResponse`、`TK/service/guideline_update.py` 的 `attachment`；`uv run alembic heads` 只有一個。**規格頁**：40 條 Scenario、Q72、Q73 與 ui §字面 的每一句再逐字比一次；不同時以規格頁為準，由主 session 派 `planner` 改規劃。`specs/` 的 delta 照開頭寫的底重新複製。#1317 沒合併或名稱不同就停下回報。驗證：核對表在 #1280；`pnpm check:specs`、`pnpm check:er`、`pnpm exec openspec validate annotation-workspace-instructions --strict` 通過，而且沒有「Archive would refuse」 [@backend-developer]
- [x] 1.3 核對前端：#1317 的 `AW/workspace-notice.ts`、`AW/submission/use-lead-time.ts`、`action-row.tsx`、`AW/use-sample-shortcuts.ts`（有視窗開著就只攔下）、`annotation-workspace-view.tsx` 的行數、`e2e/shared/annotation-submission.ts`；ui §元件樹 每一個「沿用」。跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-workspace-instructions/style-map.json --prototype-only`；要改 `ui-design.md` 時回報。驗證：結束碼 0，結果補進同一則核對表（等 1.2） [@frontend-developer]

## 2. 後端：資料表與任務詳情的修正

- [x] 2.1 說明確認紀錄表：`TK/models/guideline_confirmations.py`、`TK/models/__init__.py`、`backend/alembic/versions/` 一支新的遷移（接在當時最新的一版之後，現在是 `c6f2a9d41b73`）。先寫失敗的 `BT/integration/test_guideline_confirmation_migration.py`：spec database-migration 的三個 Scenario、兩種資料庫的欄位說明。依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`，標記已落地與 Alembic revision，已落地的張數加一。驗證：該檔、`BT/integration/test_migrations.py`、`BT/unit/test_db_comments.py`、`BT/unit/test_check_constraints_match_migrations.py` 兩輪；`pnpm check:er && pnpm check:specs`；「後端檢查」（D6） [@dba]
- [x] 2.2 附件不在時由 `500` 改成 `404`。**先改既有的測試**：`BT/integration/task/test_task_guideline_attachment.py` 的 `test_a_file_missing_from_the_storage_is_a_server_error` 改名 `…_is_not_found` 並改斷言（現在 `attachment` 丟 `LookupError`），加「附件不在儲存裡」的另一半（儲存故障仍是 `500`、紀錄檔一行沒有檔名），確認是紅的。再搬出 `TK/service/guideline_files.py` 的 `GuidelineFileOpener`（連同 `GuidelineAttachmentFile`）與 `TK/router/guideline_files.py` 的 `GuidelineFileResponse`；`TK/guideline_attachments.py` 加「給出去的類型」與「能不能內嵌」兩個純函式與 `BT/unit/task/` 的測試，並改掉檔頭「一律下載」的說明；`settings_sections.py`、`guideline_update.py` 改用它們，成功時的標頭逐字不變。常駐文件留到 3.4。驗證：該檔與 `BT/integration/task/test_task_guideline_update.py` 兩輪；「後端檢查」（等 2.1；D7） [@backend-developer]

## 3. 後端：說明檔案與確認

- [x] 3.1 外框的三個欄位：`TK/guideline_confirmation_rules.py`、`TK/repository/annotation_workspace.py`（同一句多讀任務的 `force_guideline`、附件與本人的確認；`AnnotationTaskRow` 不改）、`TK/service/annotation_workspace.py`、`TK/schemas/annotation_workspace.py`。先改 `BT/unit/task/test_annotation_workspace_schemas.py` 的名單，並寫失敗的 `BT/unit/task/test_guideline_confirmation_rules.py`（四項各少一項、只有空白的說明）、外框的類型遇到不認得的是 `application/octet-stream` 而不是失敗，與 `BT/integration/task/test_annotation_guideline_required.py`：`[04-02-S39]`（以固定的 `Clock` 差 14 個月、換一個 client）、`[04-02-S66]`（含釘住同一版）、`[04-02-S67]`、`[04-02-S380]`、「移出再加回來」「別人確認不影響我」；確認的列先由測試直接寫進表。外框的句數不變。驗證：以上與 `BT/integration/task/test_annotation_workspace_frame.py`、`test_annotation_workspace_snapshot.py` 兩輪；「後端檢查」（等 2.2；D3） [@backend-developer]
- [x] 3.2 兩個端點：`TK/router/annotation_guideline.py`、`TK/service/annotation_guideline.py`、`TK/schemas/annotation_guideline.py`、`TK/repository/guideline_confirmations.py`。先寫失敗的 `BT/integration/task/test_annotation_guideline_files.py`：「每一種不能讀的情況」「沒有登入、權限關掉與形狀不對」「儲存故障」「每一種類型的標頭」「不認得的類型」「另存新版之後」、用戶端斷線後檔案有關、20 MB 的位元組相同；`BT/integration/task/test_annotation_guideline_confirmation.py`：`[04-02-S383]`（以固定的 `Clock` 確認、真的刪除帳號）、「重複與同時確認」「送來別人的身分或多的欄位」「不需要確認時不記」「沒有確認仍讀得到題目」（含直接存草稿與送出）、本文太大是 `413`，以及句數上限。確認的本文用既有的 `read_json_body` 讀。`BT/lint/test_annotation_list_readers.py` 的 `ENTRIES` 加這一個 router 與 service，並加一個反例。**同一次**把兩個 `operationId` 登記進 `BT/support/leak_calls.py`，兩個 service 檔加進 `critical-coverage.json` 的 `answer-isolation`；**跑外洩掃描之前先跑 `pnpm api:sync`**，產生的契約與前端型別一起提交。驗證：以上兩輪；`BT/integration/test_dataset_leak_scan.py` 兩輪；`cd backend && uv run pytest tests/unit/test_openapi.py tests/unit/test_openapi_components.py tests/unit/test_openapi_tags.py`；`node --test scripts/tests/check-critical-coverage.test.mjs`；「後端檢查」（等 3.1；D1、D2、D5） [@backend-developer]
- [x] 3.3 看不到的都看不出來：先寫失敗的 `BT/integration/task/test_annotation_guideline_isolation.py`：`[04-02-S378]`（帶記號的審核員那一組，外框、每一個位置、每一種錯誤與紀錄檔）、「兼任的人讀到的相同」「只差測試集的兩個任務」（比對前不排序）；反例：把審核員那一組的檔案個數加進回應，比對必須失敗。`BT/integration/test_dataset_leak_scan.py` 加受派的標記員在發布之後讀這兩個都是 `200`。驗證：兩輪；「後端檢查」（等 3.2） [@backend-developer]
- [x] 3.4 依實作校正 `docs/diagrams/architecture/` 的 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`，拿掉本單的「規劃中」，並改掉檔案不在儲存裡寫 `500` 的地方。重新產生 `openapi.json` 與前端型別並確認與 `api-contract.md` 一致。驗證：`pnpm check:specs`；`pnpm api:sync` 後 `git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出；`BT/integration/test_exported_document.py` 兩輪；「後端檢查」（等 3.3） [@backend-developer]

## 4. 影響全站的兩個檔案與 Markdown 的規則

- [x] 4.1 公開入口的重複標頭：先擴充 `e2e/public-entry/task-guideline-upload.spec.ts`，逐行讀附件下載的原始標頭，**確認現在 `X-Content-Type-Options` 真的有兩行**；沒有就不改設定，只留測試並回報。有的話在 `frontend/nginx.conf` 的 `/api/v1/` 加 `proxy_hide_header X-Content-Type-Options;`，並確認裡面每一個巢狀的 location 都繼承得到。驗證：經公開入口跑這一檔與 `scripts/check-security-headers.sh http://localhost:8080`，結束碼 0；`node --test scripts/tests/check-security-headers.test.mjs`；spec security-headers「檔案下載沒有重複的安全標頭」的附件那一半（工作區的三種檔案由 7.4 補）（D10） [@frontend-developer]
- [x] 4.2 HTTP 出口：`frontend/src/api/mutator.ts` 改成由呼叫端宣告要收哪些檔案類型，加 `headersOnly`；頭像的操作宣告三種圖片，行為不變。檔案現在算 213 行，上限 300，不必搬；`headersOnly` 也走既有的「還是不是同一個人」與登入延續，停止接收時不得叫 `onFailed`。先在 `mutator.test.ts` 寫失敗的「讀 Markdown 說明檔案」「只看 PDF 的標頭」；`mutator.test.ts` 已經 616 行，新的案例放 `frontend/src/api/mutator.files.test.ts`。既有的測試一條斷言都不改。驗證：`cd frontend && pnpm exec vitest run src/api` 與「前端檢查」；完整的 E2E 由 5.1 的 CI 跑（等 4.1；D10） [@frontend-developer]
- [x] 4.3 Markdown 的規則：以 `pnpm --filter frontend add react-markdown remark-gfm` 加套件。新增 `MD/heading-anchors.ts`、`MD/markdown-address.ts`、`MD/markdown-document.tsx`。先寫失敗的同名測試：`[04-02-S51]`、`[04-02-S54]`、`[04-02-S55]`、`[04-02-S57]`、`[04-02-S58]`、`[04-02-S391]`、`[04-02-S392]`、「兩份說明有同名的標題」「連結裡包著外部圖片」「固定的例子」「不能排版時仍讀得到全文」（載不進來、內容出錯各一則）、外部圖片沒有產生 `img` 元素、標題階層不亂跳。原始碼 MUST NOT 出現 `dangerouslySetInnerHTML`。還沒有接進頁面。驗證：`cd frontend && pnpm exec vitest run src/features/annotation/markdown`；「前端檢查」，建置輸出裡這兩個套件在自己的一塊；`pnpm audit --prod` 沒有 High 以上（等 4.2；D8、D9） [@frontend-developer]

## 5. 關卡：第一次審查

- [ ] 5.1 併入最新的 `origin/main`，跑「後端檢查」「前端檢查」、`pnpm api:sync` 零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`，推上草稿 PR，CI 全部 `success`，含完整的 E2E、`compose` 與 `coverage`；再由主 session 以 `codex exec` 審查群組 1 到 4，特別看標記員拿得到哪一組哪一版、相同的 `404`、內嵌的名單、位址的判斷與兩個全站的檔案。Critical 與 High 由寫那段程式的角色修好、重審。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High；**通過之前不開始群組 6**（D11） [@backend-developer] （留著：由主 session 在合併前以 PR 1446 的 CI 確認）

## 6. 前端：清單、預覽與彈窗（依序）

- [x] 6.1 讀檔案與清單：`AW/use-guideline-file.ts`（經 `guardedRead`）、`AW/guideline-file-list.tsx`，接在 `TaskGuide` 下方，接進 `guideline-column.tsx` 與 `guideline-drawer.tsx`；`workspace-model.ts` 與 `workspace-screen.ts` 帶出三個欄位與重讀外框的方法；`annotation-workspace-cache.ts` 加說明檔案的鍵（開頭和其他讀取相同，既有的清除就清得到）；`frontend/src/styles/theme.css` 補 `--file-markdown`；新增語言檔全部的鍵；`use-guideline-file.ts` 加進 `critical-coverage.json` 的前端清單。先寫失敗的同名測試：`[04-02-S47]`、「不認得的類型」的畫面那一半（照常列出、點了不送請求）、「沒有檔案」「換筆時檔案清單不變」「開檔案時發現說明換了版本」「看著檔案時失去角色」（快取是空的）、換了帳號時檔案也清掉、重讀外框只有一次；`frontend/src/app/annotation-workspace-page.guideline.test.tsx`：`[04-02-S48]`。驗證：`cd frontend && pnpm exec vitest run src/features/annotation src/app/annotation-workspace-page.guideline.test.tsx src/lib/i18n` 與「前端檢查」；`node --test scripts/tests/check-critical-coverage.test.mjs`（D2） [@frontend-developer]
- [x] 6.2 預覽視窗：`AW/guideline-preview-dialog.tsx` 與拿著它的 `AW/guideline-layer.tsx`；`annotation-workspace-view.tsx` 只掛上後者，不超過 300 行。打不開的通知用 `AW/workspace-notice.ts`，在上方置中。`AW/submission/use-lead-time.ts` 改成焦點在預覽的 PDF 裡時繼續計時，只加 `document.hasFocus()` 這一問，心跳與 `visibilitychange` 是 #1317 的（D12）；在 `use-lead-time.test.tsx` 先寫失敗的「看預覽的時間算作答」（假的時鐘與 `document.hasFocus()`：進到內嵌框時有 `blur` 而仍有焦點；在框裡離開、沒有任何事件；直接回到框裡、也沒有事件；在框裡換分頁），既有的測試一條都不改就通過，含失焦時暫停與停下時沒有心跳。先寫失敗的同名測試：三種內容與標題、關閉鈕的名稱、關掉就取消讀取、`pdfViewerEnabled` 是 `false` 或沒有時都沒有內嵌框、是 `true` 時問到 `200` 才有框，沒有「下載檔案」、通知收到的句子裡沒有追蹤碼而 `traceId` 是讀檔案那一次的、沒有回應時是空值（外殼不改）、記得剛點的那一列。驗證：同 6.1（等 6.1；D4、D12） [@frontend-developer]
- [x] 6.3 進場彈窗：`AW/guideline-gate-dialog.tsx`、`AW/use-guideline-gate.ts`，由 `guideline-layer.tsx` 畫；`AW/submission/use-lead-time.ts` 在說明還沒確認時不計時。`use-sample-shortcuts.ts` 不改，加測試證明四個鍵都只攔下。先寫失敗的同名測試：`[04-02-S68]`、`[04-02-S69]`、`[04-02-S314]`、`[04-02-S382]`、`[04-02-S394]`、`[04-02-S395]`、「兩份之中一份已經不在」「伺服器沒有記下時有追蹤碼」「不能排版的說明可以確認」「較早的讀取晚回來」（舊的回應晚到、換語言、正等著外框重讀時確認各一則）、「讀說明的時間不算作答」、彈窗開著時兩顆按鈕與控制項都沒有作用而且沒有送出請求、spec error-trace-display「說明檔案的三句錯誤附上追蹤碼」的彈窗那兩句、一份一份讀、記下之後不重讀外框。驗證：同 6.1，加 `src/features/annotation/annotation-workspace/use-sample-shortcuts.test.tsx`、`submission/use-lead-time.test.tsx`，既有的斷言不改（等 6.2；D3、D7、D12） [@frontend-developer]

## 7. E2E（依序）

- [x] 7.1 準備資料：新增 `e2e/shared/annotation-guidelines.ts`，以產品的操作建立帶說明檔案的任務並發布，提供真的多頁 PDF（每一頁有不同的文字與色塊）、圖片與 Markdown；`e2e/shared/annotation-workspace-page.ts` 加檔案清單、預覽與彈窗的操作；`e2e/shared/task_db.py` 只加「把一個說明檔案從儲存拿掉」，防護不變。驗證：每一種各做一次並以端點讀回；`pnpm --filter e2e test:static` [@frontend-developer]
- [x] 7.2 新增 `e2e/annotation/annotation-guideline-files.spec.ts`：`[04-02-S38]`、`[04-02-S49]`、`[04-02-S52]`、`[04-02-S53]`（含從手機抽屜打開；S52、S53 用圖片與 Markdown，有檢視器的 PDF 由 7.4 補）、`[04-02-S56]`、`[04-02-S315]`（兩種、兩種語言，通知下方的追蹤碼那一行與「複製」；通知還在時作答、存草稿、再送出都成立，並以端點讀回）、`[04-02-S384]`（監聽請求，外部網站一個都沒有）、`[04-02-S389]`、`[04-02-S390]`（Playwright 預設的模式本來就沒有檢視器，先斷言 `pdfViewerEnabled` 是 `false`，不另外設；開啟時沒有任何下載，按了才下載到 `guide.pdf`）、「寬的表格」；375、768、1440 整頁不左右滑。驗證：以自己的埠、`--repeat-each=3` 通過（等 7.1） [@frontend-developer]
- [x] 7.3 新增 `e2e/annotation/annotation-guideline-gate.spec.ts`：`[04-02-S40]`、`[04-02-S59]`、`[04-02-S60]`、`[04-02-S61]`、`[04-02-S62]`、`[04-02-S63]`、`[04-02-S64]`、`[04-02-S65]`、`[04-02-S393]`（用 7.1 真的拿掉檔案，兩種語言）。S60、S61、S393 用真的作答控制項、「儲存草稿」「送出標記」與四個快捷鍵驗：彈窗開著時沒有任何寫入，確認之後作答並存得下。驗證：同 7.2（等 7.2） [@frontend-developer]
- [x] 7.4 經公開入口：新增 `e2e/public-entry/annotation-guideline-pdf.spec.ts`：`[04-02-S50]`（整個檔案在最上層設 `test.use({ channel: "chromium" })`，先斷言 `pdfViewerEnabled` 是 `true`。看得到內容用三頁各自的顏色證明：截圖裡先有第一頁色塊的像素，往下捲之後依序變成第二頁、第三頁的，每一種都多到不會是旁邊的縮圖。不用複製出來的文字：檢視器選取的快慢不一定。沒有新分頁、沒有自動下載、沒有 CSP 違規，並以一個 `blob:` 的框證明抓得到違規）、PDF 預覽的三條關閉路徑與焦點歸還、「看預覽的時間算作答」的真的瀏覽器那一半（點進 PDF 停幾秒再送出，看送出的請求帶的耗時含那幾秒；Playwright 讓每一頁都有焦點，所以離開的那一段不在這裡驗）、「PDF 不下載兩次」（20 MB，第一次請求是被中止的）、「檔案下載沒有重複的安全標頭」的三種檔案。需要的標記員帳號沿用 #1317 在 `.github/workflows/ci.yml` 的 `compose` job 準備的；不夠才照同樣的步驟加，連同 `scripts/tests/ci-workflow.test.mjs`。驗證：經公開入口跑這一檔 `--repeat-each=3`；`node --test scripts/tests/ci-workflow.test.mjs`（等 7.3；D4） [@frontend-developer]

## 8. 原型對照與第二次審查

- [x] 8.1 校正 `style-map.json` 的前端 selector，啟動自己的前後端，跑 `node scripts/compare-prototype-impl.mjs openspec/changes/annotation-workspace-instructions/style-map.json --frontend <網址>`，沒有登記外的差異；量不到的照 ui §版面與控制項對照 逐條看，淺色與深色、中文與英文各一次。用真的 Safari 開一次 PDF：說能顯示卻是空白或自動下載就停下回報，附上看到的，由維護者決定（D4）；手邊有 iPhone 也在真機開一次；沒有就記下「沒有驗到」。依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`，拿掉本單的「規劃」。驗證：比對的結束碼 0，回報輸出；`pnpm check:specs` [@frontend-developer] （真的 Safari 由待確認單 #1466 看）
- [x] 8.2 **第二次審查。** 本機檢查與 CI 同 5.1；主 session 以 `codex exec` 審查群組 6 到 8，特別看失去角色與換版本時殘留什麼、彈窗擋不擋得住、焦點，以及 PDF 測試是不是真的看到內容。驗證：PR 上有審查留言，沒有未解決的 Critical 或 High（D11） [@frontend-developer] （Codex 六輪的結果都貼在 PR 1446；CI 見 9.2）

## 9. 整體檢查

- [ ] 9.1 併入最新的 `origin/main`，本機執行並回報摘要：「後端檢查」、`pnpm api:sync` 零差異、「前端檢查」、`pnpm --filter e2e test:static`、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:er`、`pnpm check:scenarios --page 04-02`、`pnpm exec openspec validate annotation-workspace-instructions --strict`；`git diff --name-only origin/main...HEAD` 沒有 `design/prototype/`、`design/system/tokens/`，`docs/specs/` 只有 ops 之後要改的索引 [@backend-developer] （留著：由主 session 在合併前以 PR 1446 的 CI 確認）
- [ ] 9.2 推上 PR 後，以 CI 證明本機沒有跑的全部測試並回報每個 job 的連結：`backend-sqlite`、`backend-postgres`（0 skipped）、`backend-redis`、`coverage`、`frontend`、E2E 的各段、`api-contract`、`compose`、`scenario-coverage`。驗證：全部 `success`；有偶發失敗要查出原因，不靠重跑過關 [@backend-developer] （留著：由主 session 在合併前以 PR 1446 的 CI 確認）

## 40 條的主責測試

都是 04-02，40 條都驗完整。

| 在哪裡驗         | task | 編號                                            | 條數 |
| :--------------- | :--- | :---------------------------------------------- | ---: |
| 後端 integration | 3.1  | S39、S66、S67、S380                             |    4 |
| 後端 integration | 3.2  | S383                                            |    1 |
| 後端 integration | 3.3  | S378                                            |    1 |
| 前端             | 4.3  | S51、S54、S55、S57、S58、S391、S392             |    7 |
| 前端             | 6.1  | S47、S48                                        |    2 |
| 前端             | 6.3  | S68、S69、S314、S382、S394、S395                |    6 |
| E2E              | 7.2  | S38、S49、S52、S53、S56、S315、S384、S389、S390 |    9 |
| E2E              | 7.3  | S40、S59、S60、S61、S62、S63、S64、S65、S393    |    9 |
| E2E，公開入口    | 7.4  | S50                                             |    1 |

S378 的文字那一半先在 #1279 驗過，在這裡整條結清。

## Workflow follow-up

- `acceptance-verifier` 覆蓋 40 條，都完整。1.1 的試驗結果、`coverage` 的實測值、Safari 與 iPhone 有沒有看過寫進 `acceptance.md`。另在沒鎖的螢幕上用一般的 Chrome 驗一次計時：焦點在 PDF 裡時換到別的視窗，再回到 PDF，離開的那一段不算、回來之後繼續算；看送出的請求帶的耗時。
- `ops` 更新 `scenario-ledger.json`：40 條結清，S378 由部分改成完成。
- `ops` 在接手的 issue 加移交清單：
  - #1228：外框與檔案端點加審核員的兩組，要另外決定怎麼分辨是哪一組；審核員不出現彈窗（S379、S381）
  - #1229、#775：排版用 `MarkdownDocument`；引用只存 `MD/heading-anchors.ts` 推導、沒有前綴的錨點，規則不得改
  - #781：右欄換成兩個頁籤時，檔案清單留在第一個
- `ops` 更新 `docs/specs/04-annotation/index.mdx` 裡 04-02 的實作進度。歸檔前從主規格重新複製本單改過的條文；#778 與 #1317 要先歸檔，每份 delta 開頭寫著以哪一張為底。
- PR 本文列出 ui §待維護者確認（W1、W2）、兩個新套件，與 clarification 的決議。
