# Tasks

依據：行為看 `specs/review-unit-list/spec.md`，做法看 [system-design.md](./system-design.md)（sd）、[design.md](./design.md)（D），畫面看 [ui-design.md](./ui-design.md)（ui），欄位看 [api-contract.md](./api-contract.md)。

一條分支、一張 PR，同時只有一位：後端做完才換前端。路徑：`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `backend/tests/integration/task/`，`RV/` 是 `frontend/src/features/annotation/annotation-list/review/`。

- **TDD**：先寫會失敗的測試，確認紅燈是因為行為還沒做
- **兩輪**：`cd backend && uv run pytest -n 2 <檔案>`，與加上 `TEST_DATABASE_URL=postgresql+asyncpg://...` 的同一句，PostgreSQL 那一輪 0 skipped
- **後端檢查**：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app tests/support && uv run lint-imports && uv run pytest -m lint -p no:xdist tests/lint && uv run pytest tests/unit/test_size_limits.py`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- 測試不真的等 5 秒或 25 秒：後端由 `ItemPlaces` 的參數給短的時間，並用閘門卡住，不用 `sleep` 猜，前端用假的時鐘

## 1. 後端

- [ ] 1.1 名額與期限。先併入最新的 `origin/main`：#1259 要在裡面，`ReviewListService.item`、`ReviewAnswerReader.item`、`review_item_limiter`、`use-deferred-results.ts` 和 sd、ui 寫的不同就停下回報。再新增 `TK/service/item_places.py`（`ItemPlaces.run`、`close`、`ItemPlace.check`、`ReaderLeftError`，`MAX_CONCURRENT_ITEMS` 搬進來）、`TK/errors.py` 的 `TaskAnnotationAnswersBusyError` 與 `backend/app/i18n/{zh-TW,en}/messages.json`。先寫失敗的 `BT/unit/task/test_item_places.py`：先到先得、等不到、進來時已經過期、滿期限而工作還在跑（請求先回答、名額還占著、停下才還）、`still_wanted` 是 `True` 照常做完、是 `False` 丟 `ReaderLeftError`、`still_wanted` 或工作自己丟例外、請求被取消、工作被取消（在執行緒裡時等執行緒結束才還）、`close()`；每一種之後名額恰好是空的。超過 150 行就停下回報，不加機制。驗證：該檔、`BT/unit/task/test_annotation_errors.py`、「後端檢查」（sd §`ItemPlaces`） [@backend-developer]
- [ ] 1.2 接上 `getReviewItem`，連契約與文件：`backend/app/main.py` 的 `app.state.item_places`（關機時先 `close()` 再關引擎）、`TK/service/review_item.py`、`TK/service/review_list.py`、`TK/service/review_list_answers.py` 的 `check`（要下一份之前，兩輪都是）、`TK/router/review_list.py`（`started` 是第一個相依項目，`TK/router/common.py` 的 `RequestStart`；宣告 `503`；人走了回 `499`），`_CLIENT_LEFT` 由 `TK/router/exports.py` 搬到 `TK/router/common.py` 的 `CLIENT_LEFT`。先寫失敗的 `IT/test_review_list_queue.py`：「排不到時先說忙碌」（三個同時的真請求，並查連線池）、「授權之後任何一步卡住都在期限內回答」（六段各一，用閘門）、「授權花掉的時間算在內」、「到期之後沒有第二筆同時在算」、「請求被中斷時位置仍只還一次」（執行緒與資料庫查詢各一，取消請求與取消工作各一）、「忙碌時不說那一筆的事」；`IT/test_review_list_leaving.py`：「排隊時離開」、「算到一半離開」（兩輪各一，斷言讀作答的句子數），另一則經 ASGI 送 `http.disconnect`，一則人一直在、照常 `200`。閘門一律有自己的逾時並在收尾放開，測試失敗時不會卡住整份。`IT/test_review_list_large.py` 只把 `review_item_limiter` 的那一則改成新的欄位，其他斷言不改。`BT/lint/test_review_list_readers.py` 的起點加 `service/review_item.py`；`503` 加進 `BT/support/leak_calls.py` 要掃的回應。校正 `docs/diagrams/architecture/backend-modules.mdx`（sd §常駐文件異動）與 `error-codes.mdx`（`api-contract.md` §常駐文件異動），重新產生 `openapi.json` 與前端型別。驗證：以上、`IT/test_review_list*.py`、`IT/test_task_export_download*.py` 兩輪，新的兩個檔案各連跑 10 次；「後端檢查」；`pnpm check:specs`；提交後 `pnpm api:sync`，`git status --porcelain -- backend/openapi.json docs/diagrams/architecture/api.openapi.json frontend/src/api/generated` 沒有輸出；`pnpm --filter frontend typecheck`（等 1.1） [@backend-developer]
- [ ] 1.3 量測：新增 `scripts/large-answer-reads.mjs`（照 `exception-reads.mjs` 的分法），接進 `scripts/measure-annotation-reads.mjs` 的 `review-large`，經公開入口量兩項：三個人同時讀同一筆（每一個回答都在 25 秒內，忙碌的照畫面的規則再試，最後都讀到）；一個人讀到一半中斷，接著的人 5 秒內開始（證明 Nginx 與 uvicorn 把離開傳到了）。先在 `scripts/tests/measure-annotation-reads.test.mjs` 以假的數字寫失敗的判斷。**只在 GitHub 的主機上量，本機不量**：另開一條拋棄式的分支放臨時的 workflow，不併進來。驗證：`pnpm test:scripts`；兩種資料庫的數字與連結貼進 PR，記憶體仍在 700 MB 內；**離開沒有傳到就停下回報**（等 1.2） [@backend-developer]

## 2. 前端

- [ ] 2.1 共用的部分與清單：`frontend/src/lib/busy-retry.ts`、`frontend/src/components/large-answer/`（`busy-note.tsx`、`unread-note.tsx`、`index.ts`）、`frontend/src/lib/i18n/locales/{zh-TW,en}/common.json`；`RV/use-deferred-results.ts`（回每一筆樣本的狀態，取代 `isFailed`）、`RV/use-review-list.ts`、`RV/review-row.tsx`。先寫失敗的測試，用假的時鐘：
  - `frontend/src/lib/busy-retry.test.ts`：第幾次成功、6 次都忙碌、其他錯誤不再試、等的時候中止、`onBusy` 叫幾次；`frontend/src/components/large-answer/large-answer.test.tsx`：中英文、有沒有按鈕、載入中、`neutral-outline` 與 `xs`、沒有 import 任何 feature
  - `RV/use-deferred-results.test.tsx`：舊的「補讀失敗換成清單失敗」改成新的規則，其他斷言不改；加「很多人在讀時只有那一筆寫明」、「讀不到時只有那一筆可以重試」（四種來源；30 秒沒有回應用真的 `apiFetch` 的期限）、「按重試只重讀那一筆」、「換頁就不再試」、同一筆跨兩頁、重讀後仍 `404` 的那一筆是沒讀到
  - 同一檔，#1259 學到的三件事：(1) 「晚到的回應只算在它那一次的清單」，忙碌、失敗、內容各一次，按「重試」之後才重讀清單也一次；(2) 清單重讀、換頁、換條件、換語言、按「重試」五種各驗記錄清乾淨，程式只有一處清；(3) 讀到一半離開清單再回來，忙碌、失敗、內容三種結果都寫得出來
  - `RV/review-row.test.tsx`：兩種狀態、焦點、按「重試」沒有打開那一列

  依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`。驗證：`cd frontend && pnpm exec vitest run --maxWorkers=2 src/lib/busy-retry.test.ts src/components/large-answer src/features/annotation/annotation-list src/app/annotation-list-page.reviewer.test.tsx`；`pnpm check:specs`；「前端檢查」（ui §給兩頁共用的前端、§畫面狀態；等 1.3） [@frontend-developer]

- [ ] 2.2 旅程與整體檢查：`e2e/annotation/annotation-review-list.spec.ts` 加兩則，真的很大的樣本占兩列、另一筆一般大小：`[04-01-S243]` 攔下補讀回兩次 `503` 再放行，看到第一列的字、沒有按任何東西就換上內容；`[04-01-S244]` 6 次都是 `503`，與斷線，兩種都看到「重試」、按了讀到、焦點在「編輯」。中英文各一次，1470 與 390 各看一次版面（ui §版面與控制項對照）。再併入最新的 `origin/main`，跑「後端檢查」、「前端檢查」、契約零差異、`pnpm test:scripts`、`pnpm check:specs`、`pnpm check:scenarios --page 04-01`、`pnpm exec openspec validate large-answers-queue --strict`；`git diff --name-only origin/main...HEAD` 沒有 `docs/specs/`、`design/prototype/`、`design/system/tokens/` 與 `backend/alembic/versions/`。驗證：以上，與 `pnpm --filter e2e exec playwright test annotation/annotation-review-list.spec.ts --repeat-each=3`、`annotation/annotation-review-list-layout.spec.ts`；完整的測試由 PR 的 CI 證明，不靠重跑過關（等 2.1） [@frontend-developer]

## Workflow follow-up

- `acceptance-verifier`：S238 仍通過，加 S243、S244，由 2.3 主責。`ops` 在 `scenario-ledger.json` 結清這兩筆。維護者看過的圖對照 ui 的表；量測的數字貼進 `acceptance.md`。
- `acceptance-verifier` 錄步驟回放（`pnpm replay 1524`），主 session 上傳並把連結放進 issue 與 PR（AGENTS.md §Step replay）。
- `ops`：確認 #1258 的 `tasks.md` 1.1、6.4、9.4 與 `system-design.md` §作答內容的上限 寫的名稱和實際交付的相同，用的是同一個 `app.state.item_places`；`docs/specs/04-annotation/index.mdx` 的 04-01 那一列照實更新。
