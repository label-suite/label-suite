# Tasks

目標是交付規格 03-02 第 61–69、175–178、185–213 列共 42 條驗收標準：`03-02-S63`、`S64`、`S66`–`S69`、`S175`–`S178`、`S185`–`S213`（`S61`、`S62`、`S65` 已由 #759 驗收，不重驗），以及 #761 移交的「建立前用第二步那一套整份設定檢查再驗一次」。`S188`、`S199`、`S200`、`S203` 只驗本單那一半（clarification §移出本次的驗收標準）。依據的文件：

- 行為：本 change 的 spec delta `specs/task-creation/spec.md`
- 請求、回應與錯誤碼：[api-contract.md](./api-contract.md)
- 做法：[design.md](./design.md) 與 [system-design.md](./system-design.md)
- 元件位置、狀態、文案與版面：[ui-design.md](./ui-design.md)
- 裁定：[clarification.md](./clarification.md)

下文的「D」指 design.md 的決策，「Q」「P」指 clarification，「sd」指 system-design，「ud」指 ui-design，「ac」指 api-contract。

共同約定：

- **開工前**在此 worktree 執行一次 `pnpm install`。Python 用 `uv`、JavaScript 用 `pnpm`；不得出現 `npm install` 或 `pip install`。本單不新增任何套件。
- **TDD**：每個 task 先寫失敗的測試，確認紅燈是因為預期的行為還沒做，再實作到通過；測試與實作在同一個 task 交付。路徑相對於 repo 根目錄；後端指令在 `backend/` 執行。
- **驗收 ID**：完整驗證某條驗收標準 Then 的測試，標題或 docstring 開頭帶 `[03-02-S<n>]`；spec 裡沒有規格 ID 的 Scenario 不帶 ID，標題寫 spec 的 Scenario 名稱。`S188`、`S199`、`S200`、`S203` 的測試照樣帶 ID，由 8.3 在 ledger 標 `partial`（D9）。
- **測試層**依 testing-agent-rules T1 與 D9：後端 unit 放 `backend/tests/unit/task/`，integration 放 `backend/tests/integration/task/`；前端測試與原始碼同目錄，經真 router 的頁面測試放 `frontend/src/app/`；E2E 放 `e2e/task-management/`，經公開入口的放 `e2e/public-entry/`。資料集樣本沿用 `frontend/src/features/task-management/task-new/dataset/dataset-samples.test-helper.ts` 與 `e2e/shared/fixtures/task-new-datasets.ts`，不提交資料檔。
- **後端全套檢查**（2.3、3.7 與 10.1 跑）：
  1. SQLite：`cd backend && uv run pytest -m 'not redis and not lint'`，回報摘要與 skipped 數
  2. PostgreSQL：同上加 `TEST_DATABASE_URL`，0 skipped
  3. `uv run ruff check . && uv run ruff format --check .`
  4. `uv run mypy --strict app tests/support`
  5. `uv run pytest -m lint -p no:xdist tests/lint`
  6. 後端契約漂移：`cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json && test -z "$(git status --porcelain -- openapi.json ../docs/diagrams/architecture/api.openapi.json)"`
  7. 前端型別漂移（repo 根目錄）：`pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated && test -z "$(git status --porcelain -- frontend/src/api/generated)"`

  第 6、7 項第一次一定有差異，那些就是 2.3、3.7 要提交的檔案；提交後再跑要沒有差異。

- **前端全套檢查**（每個前端組提交前都跑）：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`。
- **埠**：不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`。E2E 一律帶 `E2E_BASE_URL=http://localhost:5762 E2E_API_URL=http://localhost:8762`，跑之前以 `lsof` 確認兩個埠空著，被占用就換。
- **檔案大小**：後端守 B11（400 計數行，`backend/tests/unit/test_size_limits.py`），不新增 `EXEMPTIONS`，依 sd §元件清單 已列的分檔；前端守 `code-size-limits`，接近上限時依 ud §元件樹 已列的子元件拆檔。
- **常駐文件**：`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`、`data-table-dictionary.mdx`、`database-schema.er.json` 在規劃階段已寫進「規劃」的內容。各 task 的「依實作校正」是把與實際不符的地方改成實際、把「規劃」改成現況，一致就不動。照 `openspec/config.yaml` context 的四條寫法約束：正文只寫現況，不寫 issue 編號與決議代號；在 §決策紀錄 **新增一列**（日期是實作當天，寫「已落地並依實作校正」與改了哪幾節），不改 2026-12-16 的規劃列。動到 `docs/` 時跑 `pnpm check:specs` 與 `node scripts/check-citations.mjs --strict`；不在 worktree 跑 `pnpm exec notecraftapp build`。
- **共用層**：本單不改 `backend/app/core/`、`frontend/src/components/`、`frontend/src/lib/`（語言檔除外）、`frontend/src/app/`（測試檔與 4.5 在 `app-root.tsx` 加的一個呼叫除外，design D3）與 `frontend/src/features/app-shell/` 的程式；本單因此不與其他動到 `frontend/src/app/` 的產品單並行；`frontend/src/lib/i18n/locales/{zh-TW,en}/taskNew.json` 只在既有的 `taskNew` 加 `startup.*`、`guidelines.*`、`create.*`、`restore.*` 分組。
- **提交**：每組完成、通過該組的檢查後提交，以 `git commit -o <該組的路徑>` 指定檔案；該組要能單獨 build、測試全綠。不得用 `git stash`、`git reset --hard` 或 `--amend`；commit 帶 `Co-Authored-By` trailer。
- **範圍**：不改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`。`design/system/` 只改 `components/button.md`（6.3，ud M2）。例外：ops 在歸檔前依 `AGENTS.md` §Spec delivery progress 改 `docs/specs/03-task-management/index.mdx` 的實作進度格（11.2）。規格 03-02 的 Q3、Q4 回寫不在實作範圍（Workflow follow-up）。

## 1. 資料表與 migration

- [x] 1.1 新的兩張表與 `task` 第二批四欄（sd §資料模型異動、§元件清單 Model 三列；D10；spec「建立時一次完成四件事並建出草稿」「同一次建立的重送」）：
  - 新增 `backend/app/modules/task/models/guideline_versions.py`（`TaskGuidelineVersion`）、`models/creation_requests.py`（`TaskCreationRequest`）；修改 `models/tasks.py`（四欄、`ck_task_sampling_value_positive`、指向 `task_guideline_version(task_id, id)` 的延後複合 FK，`use_alter=True`）與 `models/__init__.py`。
  - 新增 `backend/alembic/versions/<日期>_<revision>_add_task_creation_tables.py`，`down_revision = "62c090bfe99d"`：upgrade 與 downgrade 開頭數 `task` 的列，有列就以說明停下；PostgreSQL 以 `ALTER TABLE`，SQLite 以重建空的 `task` 表並重建 `ix_task_updated_at_id`。
  - 修改 `backend/tests/factories/tasks.py` 的 `add_task`：一起寫第 1 版指引（空字串、空清單）、`sampling_value`、`isolation_enabled`、`force_guideline`，參數可覆寫（sd T5）。
  - 修改 `e2e/shared/task_db.py` 的 `_add_one`（約第 66–110 行）照同一個做法寫第 1 版指引與三個值（`sampling_value` 預設 1），並把模組說明的「There is no endpoint that creates a task yet」改成現況：建立任務的端點存在，任務列表的旅程為了指定建立者、更新時間、封存與成員仍直接寫資料庫（design D10）。驗證另加：`E2E_BASE_URL=http://localhost:5762 E2E_API_URL=http://localhost:8762 pnpm --filter e2e test task-management/task-list` 全綠。
  - 先寫測試：`backend/tests/integration/test_migrations.py` 加「upgrade → downgrade → upgrade 往返」「`task` 有列時 upgrade 停下」「`task` 有列時 downgrade 停下」；`backend/tests/unit/test_check_constraints_match_migrations.py` 涵蓋 `ck_task_sampling_value_positive`、`task_guideline_version` 的 `version_no >= 1`、`task_creation_request` 的 `expires_at > created_at`；`backend/tests/integration/task/test_task_constraints.py` 加：`sampling_value` 為 0 被擋、同一任務兩個 `version_no` 1 的指引被擋、同一使用者同一 key 兩筆重送紀錄被擋、commit 時 `current_guideline_version_id` 指向別的任務的指引被擋。
  - 依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`：`task`（第二批四欄落地、落地欄位範圍）、`task_guideline_version`、`task_creation_request` 標記已落地與 Alembic revision；`task_config_version.config_payload` 的鍵照 sd §`config_payload` 怎麼組；`pnpm check:er` 通過。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/test_migrations.py tests/unit/test_check_constraints_match_migrations.py tests/integration/task/ -m 'not redis'`（既有任務列表、刪除與授權測試照舊全綠）；`uv run mypy --strict app`；`pnpm check:er`、`pnpm check:specs`。[@dba]

## 2. 後端：套件搬移與建立選項的試標比例、指引上限

- [x] 2.1 `repository.py` 與 `schemas.py` 改成套件，排在任何加欄位的 task 之前（`schemas.py` 已 379 計數行；sd §元件清單「搬移」兩列、技術決定 8）：`backend/app/modules/task/repository/{__init__,memberships,listing}.py`、`schemas/{__init__,listing,creation_options}.py`，內容搬移不改寫，`__init__.py` 轉出原有的公開名稱，呼叫端不改。驗證：`cd backend && uv run pytest tests/ -m 'not redis and not lint' -q` 全綠、`uv run pytest -m lint -p no:xdist tests/lint`（架構契約不變）、`uv run pytest tests/unit/test_size_limits.py`；`git diff -M --stat` 顯示為搬移。[@backend-developer]
- [x] 2.2 試標比例與三個上限（sd §元件清單「設定」「Service」兩列；ac §getTaskCreationOptions；Q12；spec「建立選項的內容、語言與標頭」「建立選項由設定提供並在啟動時驗證」）：
  - 修改 `backend/app/modules/task/creation_options.json`：每個大分類加 `dryRunSampleRatio`（分類 0.12、回歸 0.15、序列 0.15、生成 0.18）。
  - 修改 `backend/app/modules/task/creation_options.py`：`CategoryEntry` 多比例，`from_data` 驗證是大於 0、小於 1 的數（布林與字串不算、缺少不算），錯誤指出大分類與鍵；常數 `GUIDELINE_TEXT_MAX_LENGTH = 10_000`、`GUIDELINE_ATTACHMENTS_MAX_COUNT = 10`、`GUIDELINE_ATTACHMENT_MAX_BYTES = 20_971_520`、`CREATE_REPLAY_WINDOW = timedelta(hours=24)`。
  - 修改 `backend/app/modules/task/schemas/creation_options.py` 的 `TaskCategoryOption`（`dry_run_sample_ratio`）與 `TaskCreationLimits`（三個上限），`service/creation.py` 帶上。
  - 先寫測試：`backend/tests/unit/task/test_creation_options.py` 加「試標比例不合規則時服務起不來」五例（0、1、`true`、`"0.12"`、缺少）；`backend/tests/integration/task/test_task_creation_options.py` 的「中文的建立選項」「英文的建立選項」照 spec 的新 Then（比例與九個上限）；新增「試標比例隨設定改變而不改程式」的後端那一半（替身設定的「分類」比例 0.2 經 `app.dependency_overrides[get_task_creation_service]` 回 `0.2`）。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/unit/task/test_creation_options.py tests/integration/task/test_task_creation_options*.py -m 'not redis'`；`uv run mypy --strict app`。[@backend-developer]
- [ ] 2.3 重新產生 openapi.json 與前端型別並確認與 api-contract 一致：在 repo 根目錄執行 `pnpm api:sync`。預期差異只有 ac §getTaskCreationOptions 的四個欄位：`TaskCategoryOption.dryRunSampleRatio`（number）與 `TaskCreationLimits` 的 `guidelineTextMaxLength`、`guidelineAttachmentsMaxCount`、`guidelineAttachmentMaxBytes`（integer），路徑、method、`operationId`、`tags`、回應碼不變；`frontend/src/api/generated/` 多出對應的欄位與 MSW mock。逐一核對後提交；`frontend/src/features/task-management/task-new/task-new-fixtures.test-helper.ts` 的替身建立選項補上四個欄位，前端全套檢查照舊全綠；跑共同約定的後端全套檢查七項。[@backend-developer]

## 3. 後端：建立任務端點

- [ ] 3.1 建立前的規則檢查與附件政策（sd §請求的形狀、§元件清單 `task_create_rules.py`、`guideline_attachments.py` 兩列；ac §TaskCreateFields、§附件、`CreateProblemCode`；Q1、Q12、P5；spec「建立前在平台端再檢查一次」「建立前再驗一次整份設定」）：
  - 新增 `backend/app/modules/task/schemas/task_create.py`（`TaskCreateFields`、`TaskThreadFields`，`RequestModel`、`extra="forbid"`；`TaskCreateAttachment`、`TaskCreateForm` frozen dataclass；`TaskCreatedData`）。
  - 新增 `backend/app/modules/task/task_create_rules.py`（`check_task_create`、`TaskCreateRules.from_configuration`、`CreateProblem`、`CreateProblemCode`；呼叫既有 `validate_task_config`，路徑前加 `config`；問題依 ac 的欄位與附件順序）與 `guideline_attachments.py`（`GUIDELINE_ATTACHMENT_POLICY`：七個副檔名、位元組上限、`validate_content` 檢查 `%PDF-`、PNG／JPEG／WebP 檔頭與 Markdown 是不含 NUL 的 UTF-8；0 位元組歸 `unsupported_format`；`guideline_scope(task_id)`）。
  - 先寫測試：新增 `backend/tests/unit/task/test_task_create_rules.py`：每個 `CreateProblemCode` 一正一反；`samplingValue` 為 100、0、-3、99 對 `datasetRecordCount` 100；`single_selection_exceeded`、`output_outside_category`、`input_count_mismatch`；`listTitle`、`threadFields` 的 `not_a_column` 與 `role_not_allowed`；名稱以 code point 計；「建立前再驗一次整份設定」的三例（`branch_color`、`source_mismatch`、`selection_mismatch`，路徑接在 `config` 之後）；檢查後輸入沒被改動。新增 `backend/tests/unit/task/test_guideline_attachments.py`：七個副檔名（含大寫）通過、`.gif`、`.docx` 判 `unsupported_format`、`.pdf` 檔頭不符、0 位元組 `.md`、20,971,521 位元組。
  - 驗證：`cd backend && uv run pytest tests/unit/task/test_task_create_rules.py tests/unit/task/test_guideline_attachments.py tests/unit/test_size_limits.py`；`uv run mypy --strict app`。[@backend-developer]
- [ ] 3.2 設定版本的組法與請求摘要（sd §`config_payload` 怎麼組、§請求摘要、§元件清單 `service/task_create_payload.py` 列；技術決定 6）：新增 `backend/app/modules/task/service/task_create_payload.py`（`config_payload_of`、`guideline_assets_of`、`request_digest`、`content_digest`）。先寫 `backend/tests/unit/task/test_task_create_payload.py`：`outputs` 是 key 清單、片段在 `output_configs`、`field_role_map` 不含 `unused`、`thread_field_map` 的鍵改成 snake_case、`dataset_record_count`；摘要在改一個字、換附件順序、換附件內容時不同，鍵順序不同時相同；`Idempotency-Key` 不進摘要。驗證：`cd backend && uv run pytest tests/unit/task/test_task_create_payload.py`。[@backend-developer]
- [ ] 3.3 寫入、交易與重送（sd §分層與類別、§交易邊界與 session、§狀態、Scenario S200、S206、S208、S209、S202；D1；spec「建立時一次完成四件事並建出草稿」「建立中途失敗就整件事回到原狀」「同一次建立的重送」）：
  - 新增 `backend/app/modules/task/repository/creation.py`（`TaskCreationRepository`：`find_request`、`delete_request`、`add_task`，不 commit）與 `service/task_create.py`（`TaskCreateService.create`、`TaskCreateOutcome`、依賴工廠 `get_task_create_service`；同步 I/O 經 `anyio.to_thread.run_sync`；失敗分類照 `ProfileService._save`）。
  - 先寫測試（service 經真的 async session 與暫存目錄的 `UploadStorage`，不經 HTTP）：新增 `backend/tests/integration/task/test_task_create_service.py`：寫入五列與第 1 版指引兩組分開；兩組都空也建第 1 版；第 n 個 `stage` 失敗、`add_task` 丟錯、commit 時延後 FK 不成立都不留任何列與檔案；相同摘要回原本的 `task_id` 且不寫入、不暫存；不同摘要丟 `TaskCreateConflictError`；`now` 替換成 24 小時又 1 秒後當成新的建立並刪舊列；不同使用者同一個 key 各自建立；PostgreSQL 兩個連線同時建立同一個 key 只留一筆、另一個回 `replayed=True`（SQLite 驗後到者等鎖後讀到第一筆）。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/task/test_task_create_service.py -m 'not redis'`；`uv run mypy --strict app`。[@backend-developer]
- [ ] 3.4 端點、讀取 multipart、授權與帳號核對（sd §元件清單 Router、`creation_form.py`、`errors.py`、i18n、`main.py` 五列、§權限檢查點、Scenario「另一個分頁換了帳號後建立任務被擋下」；ac §createTask Request、§錯誤、四個新訊息鍵；Q6；spec「建立任務依新增任務那一格放行且每個請求重看」「另一個分頁換了帳號時建立被擋下」「建立請求的形狀」）：
  - 新增 `backend/app/modules/task/creation_form.py`（有界串流讀 multipart、`payload` 以 `TaskCreateFields` 驗證、附件寫暫存檔同時算 SHA-256、檔名經 `validate_upload_filename`、`task_create_multipart_schema()`）；修改 `router.py`（`create_task`：依賴依序是 `require_permission(task.create)` 與緊接其後的帳號核對依賴；`Idempotency-Key` 不宣告成 `Header` 參數，在 handler 裡解析成 UUID，所以順序固定是 `401` → `403 PERMISSION_DENIED` → `403 TASK_CREATE_ACCOUNT_MISMATCH` → `422` → 讀 multipart → service，design D1；`201` 帶 `Location`、`200` 不帶；`try/finally` 關暫存檔；`openapi_extra`）、`errors.py`（四個錯誤）、`backend/app/i18n/{zh-TW,en}/messages.json`（四個訊息鍵，文字照 ac）、`backend/app/main.py`（`CORS_ALLOWED_HEADERS` 加 `Idempotency-Key`）。
  - 先寫測試：新增 `backend/tests/integration/task/test_task_create_authz.py`：「平台成員與系統管理員建立任務」（三種角色、`Location`）、`[03-02-S201]`「權限被收回時重送也擋下」、「新增任務那一格關掉時不看請求內容」（壞 `payload` 與缺 key 仍回 `403`）、「沒有登入時回需要登入」、「驗不過 CSRF 時擋下」、「任務角色與檢視任務列表那一格不影響建立」、「另一個分頁換了帳號後建立任務被擋下」、「預期帳號相同或沒帶時照常建立」、「預期帳號不是 UUID」、「新增任務那一格先於帳號核對」、「帳號不符而且缺 `Idempotency-Key` 時回 `403 TASK_CREATE_ACCOUNT_MISMATCH`」（鎖住判定順序），每一例都確認沒有寫入。新增 `backend/tests/integration/task/test_task_create_validation.py`：「缺少或寫錯重送識別」「payload 不合契約」六例、「附件檔名不合法」、「請求超過總量上限」（以替身把上限調小）、「平台端擋下不在範圍內的抽樣筆數」（`[03-02-S185]` 的平台那一半不帶 ID）、「平台端擋下不合規則的第一步選擇」、「錯誤不回送來的值」、「平台端擋下不合規則的附件」、「接受的附件格式」、「建立前再驗一次整份設定」與另兩例；外層 `message` 隨 `Accept-Language`。CORS 預檢帶 `Access-Control-Request-Headers: idempotency-key,x-expected-account-id` 時兩者都在允許標頭裡（擴充 `backend/tests/integration/test_csrf.py` 或既有 CORS 測試）。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/task/test_task_create_authz.py tests/integration/task/test_task_create_validation.py tests/integration/test_csrf.py -m 'not redis'`；`uv run mypy --strict app`；`uv run pytest -m lint -p no:xdist tests/lint`。[@backend-developer]
- [ ] 3.5 經 HTTP 的建立結果、回到原狀與重送（spec 同 3.3 三條與「建立的請求與回應碰不到答案」；D1）：新增 `backend/tests/integration/task/test_task_create.py`：`[03-02-S204]`、`[03-02-S199]`（成員資格一筆、`listTasks` 有這一列且 `canDelete` 為 `true`、另一位平台成員看不到；partial）、`[03-02-S188]`（抽樣 7、隔離關；partial）、`[03-02-S200]`（標記員那一組的說明與 `guide.pdf` 大小與內容相同、審核員那一組空；partial）、`[03-02-S189]`–`[03-02-S192]` 的平台那一半（不帶 ID，標題寫 spec 名稱）、「第二步的設定存成第 1 版」（含以「單一標籤」與「多標籤」篩選 `listTasks`）；新增 `test_task_create_replay.py`：`[03-02-S208]`、`[03-02-S209]`（改筆數與附件順序對調兩例）、「不同內容就算不合規則也是衝突」、`[03-02-S202]`（替換 `now`）、「同時送出兩次同一次建立只建一個」、「不同的人用同一個識別各自建立」、「失敗之後同一次建立可以再送」；新增 `test_task_create_rollback.py`：`[03-02-S206]`（`add_task` 丟錯、第二個附件 `stage` 失敗兩例，查 `listTasks`、資料表與共用儲存）；新增 `test_task_create_isolation.py`：「以標記員身分建立任務只拿回自己的任務 ID」（`REVIEW-CANARY-8812` 不在回應）與 `409`、`400` 的回應不帶任務 ID、說明文字或檔名。驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/task/test_task_create*.py -m 'not redis'`。[@backend-developer]
- [ ] 3.6 依實作校正常駐文件（sd §常駐文件異動；ac §常駐文件異動）：`docs/diagrams/architecture/backend-modules.mdx`（§模組一覽、§預定模組與資料表歸屬、§task、§03-01 任務列表、§03-02 新增任務、§後端基礎建設 的目錄與 CORS）、`error-codes.mdx`（§通用碼 五列的 `createTask`、§模組專屬碼 › task 四列）、`endpoint-authorization.mdx`（§端點 的總數、`createTask` 列、`getTaskCreationOptions` 的遮蔽欄），照實作改成現況，各自 §決策紀錄 新增一列。驗證：`pnpm check:specs`、`node scripts/check-citations.mjs --strict`。[@backend-developer]
- [ ] 3.7 重新產生 openapi.json 與前端型別並確認與 api-contract 一致：在 repo 根目錄執行 `pnpm api:sync`。預期差異只有 ac §預期的 openapi.json 與前端型別異動 列的那些：`POST /api/v1/tasks`（`createTask`、`tags: ["task"]`、`Idempotency-Key` 必填與 `X-Expected-Account-Id` 選用兩個 header、`multipart/form-data` 的 `payload` 與兩組附件、`201` 帶 `Location`、`200`、`400`、`401`、`403`、`409`、`413`、`422`）、元件 `TaskCreateFields`、`TaskThreadFields`、`ApiResponse_TaskCreatedData_`；`frontend/src/api/generated/` 多 `createTask`、`useCreateTask` 與 MSW mock。逐一核對後提交；前端全套檢查照舊全綠；跑共同約定的後端全套檢查七項。[@backend-developer]

## 4. 前端：純規則、store 與還原的保存

- [ ] 4.1 第三步的預填與檢查（D6；Q3、Q7、Q10；spec「抽樣筆數依大分類預填」「抽樣筆數沒過時下一步不能點」）：新增 `frontend/src/features/task-management/task-new/startup/startup-rules.ts`（`prefillSampling`、`checkSampling`）。先寫 `startup/startup-rules.test.ts`：100 筆只選分類是 12、分類加生成是 18、2 筆是 0、200 筆分類加生成是 36；`checkSampling` 對 `""`、`"2.5"`、`"1e2"`、`"0"`、`"-2"`、`"100"`（總筆數 100）、`"99"`、`"1"`；比例只從參數讀。驗證：`pnpm --filter frontend test src/features/task-management/task-new/startup/`。[@frontend-developer]
- [ ] 4.2 附件與說明的檢查（D7；Q12、P4、P5；spec「附件逐檔檢查」「說明字數上限」）：新增 `task-new/guidelines/attachment-rules.ts`（`admitAttachments`、`guidelineTextTooLong`）。先寫 `guidelines/attachment-rules.test.ts`：七個副檔名（含大寫）接受、`.docx`、`.gif` 為 `format`、0 位元組為 `format`、20,971,521 位元組為 `size`、已有 9 個再選三個時第一個合格的進、之後的為 `count`、同名各自接受；10,000 與 10,001 個字（含 emoji 以 code point 計）。驗證：`pnpm --filter frontend test src/features/task-management/task-new/guidelines/attachment-rules.test.ts`。[@frontend-developer]
- [ ] 4.3 建立請求的組法（D5；ac §TaskCreateFields；spec「建立的請求與回應碰不到答案」）：新增 `task-new/create/create-task-payload.ts`（`buildTaskCreateFields(draft)`、`buildTaskCreateForm(fields, attachments)`）。先寫 `create/create-task-payload.test.ts`：欄位名與型別照 ac 的請求範例；`config` 等於 `toConfigDocument` 的結果；`fieldRoles` 含 `unused`；附件依組別與加入順序；**負向**：資料集含 `gold_label: "GOLD-CANARY-5521"` 與輸入欄位值「SECRET-INPUT」時，序列化後的 `payload` 與 `FormData` 找不到兩者。驗證：`pnpm --filter frontend test src/features/task-management/task-new/create/create-task-payload.test.ts`。[@frontend-developer]
- [ ] 4.4 store 擴充（D4、D6；ud §狀態管理；Q10、Q11、Q14；spec「同一次建立帶同一個識別」「抽樣筆數依大分類預填」「送出中不能重複送出」）：新增 `task-new/startup/task-new-startup-store.ts`（第三步的原字串、「手改過」、資料隔離；進第三步時沒手改過就重算）、`task-new/guidelines/task-new-guidelines-store.ts`（兩組說明、附件清單、強制顯示）、`task-new/create/create-attempt-store.ts`（`createAttempt`：`key`、`expectedAccountId`、`phase`、`lastError`、`createdTaskId`）；`task-new-draft-store.ts` 只改快照彙總、「和空白的第一步不一樣」納入第三、四步與 `clearTaskNewDraft()` 依序清三個新 store，`draft-transitions.ts` 不加內容（兩檔已近 300 計數行，design D4）；修改 `draft-conditions.ts`（第三步的條件）、`use-task-new.ts`。先寫測試（新增 `startup/task-new-startup-store.test.ts`、`guidelines/task-new-guidelines-store.test.ts`、`create/create-attempt-store.test.ts`，擴充 `task-new-draft-store.test.ts`）：「沒手改過時依新的資料重算」「手改過的筆數不被覆蓋」的 store 那一半、第一次按產生 key、失敗後沿用、`409` 後清空、清除後全部回到初始；第三步與預填值不同、第四步有文字或附件或開關打開時回報未儲存。驗證：`pnpm --filter frontend test src/features/task-management/task-new/`；`code-size-limits` 檢查通過（`task-new-draft-store.ts`、`draft-transitions.ts` 都不超過 300 計數行）。[@frontend-developer]
- [ ] 4.5 重新整理還原的保存（D3；Q2、Q6；ud §重新整理後的還原；spec「新增任務的內容只存在這個瀏覽器分頁並在離開時清掉」「重新整理後還原到原本那一步」）：新增 `task-new/draft-persistence.ts`（分頁識別存 `sessionStorage` 的 `labelSuite.taskNew.tabId`；IndexedDB `label-suite-task-new` 以分頁識別為鍵存 `ownerAccountId`、`savedAt`、`draft`、`files`；300 ms 去抖動與 `pagehide` 寫入；寫 `files` 失敗時分三類記「沒存下」；讀回時擁有者不符就刪；`BroadcastChannel("label-suite-task-new")` 的孤兒清除；對外只依賴注入的儲存介面與頻道工廠）；修改 `task-new-draft-store.ts` 的 `clearTaskNewDraft()` 一併刪保存與分頁識別；從 `frontend/src/features/task-management/index.ts` 匯出 `purgeTaskNewSavedDrafts(currentAccountId)`，`frontend/src/app/app-root.tsx` 在既有的登入狀態訂閱裡，整頁載入後第一次讀到帳號 ID 時與帳號 ID 換了時都呼叫它（只刪別人的保存、不清記憶體，design D3）。既有 `task-new-draft-store.test.ts` 的「browser storage」測試（約第 647–664 行，斷言從不碰 `sessionStorage` 與 IndexedDB）改寫成：store 本身不碰，保存只經 `draft-persistence.ts` 的注入介面。先寫 `task-new/draft-persistence.test.ts`（注入記憶體版本，不新增套件）：寫入後讀回相同、`phase` 不保存、擁有者不同時刪掉並回空、`files` 寫入丟 `QuotaExceededError` 時其餘照存並記「資料集沒存下」、清除後讀不到、300 ms 內沒有回應的分頁的紀錄被刪而有回應的保留、登入狀態結束時整個資料庫刪掉、`purgeTaskNewSavedDrafts` 只刪擁有者不同的紀錄；擴充 `frontend/src/app/app-root.tabs.test.tsx`：登入狀態快取的帳號 ID 從 A 換成 B 時呼叫 `purgeTaskNewSavedDrafts(B)`、記憶體裡的新增任務內容不變；整頁載入後第一次讀到帳號 ID（沒有上一個值）時也呼叫一次 `purgeTaskNewSavedDrafts(該帳號)`。驗證：`pnpm --filter frontend test src/features/task-management/task-new/ src/app/app-root`；前端全套檢查。[@frontend-developer]

## 5. 前端：第三步「啟動設定」

- [ ] 5.1 第三步卡片（ud §元件樹 `StepThreeCard` 子樹、§第三步「啟動設定」、§文案 第三步各列、§版面與控制項對照 第三步各列、E1、E2、E9；Q3、Q7、Q9；spec「第三步的提示與抽樣筆數欄位」「抽樣筆數依大分類預填」「抽樣筆數沒過時下一步不能點」「資料隔離開關」）：新增 `task-new/startup/step-three-card.tsx`、`startup/sampling-section.tsx`、`task-new/step-notice.tsx`、`task-new/toggle-row.tsx`；刪除 `task-new/step-three-skeleton.tsx`；修改 `task-new/step-one-blocker-banner.tsx`（第三步也傳入第一個沒過的原因）、`task-new/task-new-view.tsx`（第三步換卡片）；`taskNew` 語言檔加 `startup.*`。先寫同名 `*.test.tsx`：`[03-02-S175]`、`[03-02-S186]`、「說明泡泡寫出範圍」、`[03-02-S176]`、`[03-02-S177]`、「資料集剛好 2 筆時預填 0 並擋下」、`[03-02-S178]`（含 `-2`）、`[03-02-S185]`、「筆數空白或不是整數時擋下」、「不能點的下一步用鍵盤也按不到」、`[03-02-S187]`、「關掉資料隔離不跳確認」、「英文介面的資料隔離說明」、「試標比例隨設定改變而不改程式」的畫面那一半（MSW 回「分類」比例 `0.2` 的替身建立選項，100 筆只選分類預填 20）；欄位 `aria-invalid` 與 `aria-describedby`。既有 `task-new/task-new-view.step-two.test.tsx` 的「第二步過關進第三步骨架, 從第三步骨架回第二步設定還在」（約第 107 行）改寫成第三步卡片的版本。驗證：`pnpm --filter frontend test src/features/task-management/task-new/startup/ src/features/task-management/task-new/step-one-blocker-banner.test.tsx src/features/task-management/task-new/task-new-view.step-two.test.tsx`。[@frontend-developer]

## 6. 前端：第四步「標記說明」

- [ ] 6.1 兩組說明與附件清單（ud §元件樹 `StepFourCard` 子樹、§第四步「標記說明」、§文案 第四步各列、E3、E6；spec「第四步的兩組說明與附件」「說明字數上限」）：新增 `task-new/guidelines/step-four-card.tsx`、`guideline-role-section.tsx`、`guideline-drop-zone.tsx`、`guideline-file-list.tsx`、`guideline-file-row.tsx`；`taskNew` 語言檔加 `guidelines.*`。先寫同名 `*.test.tsx`：`[03-02-S193]`、`[03-02-S194]`（含焦點落點）、「附件清單的類型標記跟著語言」、「進第四步時附件清單是空的」、`[03-02-S197]`、「說明超過上限時擋下建立」（不截斷、欄位下方與頁首、`aria-invalid`）；上傳區是 `<button>`、Enter 與 Space 開檔案選擇器、可存取名稱含組別；移除鈕名稱「移除「{檔名}」」。驗證：`pnpm --filter frontend test src/features/task-management/task-new/guidelines/`。[@frontend-developer]
- [ ] 6.2 附件被擋下的通知（ud §第四步「加入附件」、§文案 附件三列、E5；Q8、Q12、Q14 U5；spec「附件逐檔檢查」）：在 `guideline-drop-zone.tsx` 與 `step-four-card.tsx` 接上 `admitAttachments` 與頁面傳入的 `notify`（error、不自動消失、同一批一則、每檔一行）。先寫測試：`[03-02-S195]`、`[03-02-S196]`、「空檔案被當成格式不支援」、「超過大小與數量上限的檔案被擋下」、「同名檔案各自一列」。驗證：同 6.1 指令。[@frontend-developer]
- [ ] 6.3 操作列與移除鈕的變體對照（ud §控制項變體與底色、M1、M2；spec「四個步驟的操作列」）：修改 `task-new/wizard-action-bar.tsx`（第三步「下一步」依筆數檢查、第四步「建立任務」不帶右箭頭、送出中用 Button `loading`、「上一步」「取消」在送出中 `aria-disabled`）。先寫測試（新增 `task-new/wizard-action-bar.test.tsx`，換步那幾例擴充既有的 `task-new/task-new-steps.test.tsx`）：「第二步過關進第三步」「從第三步回第二步設定還在」「第三步過關進第四步」、`[03-02-S198]`、「從第四步回第三步內容還在」。在 `design/system/components/button.md`「與前端 `Button` 變體的對照」補 `.guideline-item-remove` 一列（`ghost` 只放圖示，hover 差異照 ud M2 寫出）。驗證：`pnpm --filter frontend test src/features/task-management/task-new/`；`node scripts/check-component-reuse.mjs`；`pnpm check:specs`。[@frontend-developer]

## 7. 前端：建立任務、離開與還原

- [ ] 7.1 送出與五種結果（D2、D4、D5；ud §建立任務、§建立失敗與其他四種狀態、§資料來源 錯誤對照、E4、E10、C1；Q5、Q6、Q8、Q11、Q14；spec「送出中不能重複送出」「建立沒有成功時留在第四步」「同一次建立帶同一個識別」）：新增 `task-new/create/use-create-task.ts`（包 `useCreateTask`、帶 `Idempotency-Key` 與 `X-Expected-Account-Id`、依 `code` 分成六種、成功後以 `getListTasksQueryKey()` 前綴失效）、`task-new/create/create-task-error.tsx`；修改 `task-new-view.tsx`（按「建立任務」先跑 `validateTaskConfig`、送出中鎖欄位）；`taskNew` 語言檔加 `create.*`。先寫測試（`create/use-create-task.test.ts`、`create/create-task-error.test.tsx`、擴充 `task-new-view.test.tsx`，MSW 回應）：`[03-02-S205]`、「設定沒過時不送出」、`[03-02-S207]`（`500`、網路中斷、`413`、`422`、`CSRF_FAILED` 同一句）、「重送衝突時留在第四步並說明」、「權限被收回時留在第四步」、「換了帳號時留在第四步並說明」、「平台端的其他檢查沒過時顯示建立失敗」、「平台端的設定重驗沒過時說明是哪一個面板」（第一步先勾序列標註、再勾多標籤；MSW 回 `payload.config.outputs.1.config.label_options.0.color` 的 `branch_color`，說明以「第二步的設定沒有通過檢查：2. 多標籤：」開頭）、「再按一次時先拿掉說明」、「失敗後再按用同一個識別」、「衝突之後再按換新的識別」；說明框 `role="alert"` 並取得焦點。驗證：`pnpm --filter frontend test src/features/task-management/task-new/`。[@frontend-developer]
- [ ] 7.2 成功後的導覽與瀏覽器提示（D5；ud §進入、離開與返回 成功、F5 兩列；Q4、Q5、Q14 U3、U9；spec「建立成功後前往任務詳情並清掉暫存」「按 F5 或關閉瀏覽器分頁時由瀏覽器先問」）：新增 `frontend/src/pages/task-management-task-new/use-task-new-before-unload.ts`；修改 `pages/task-management-task-new/task-new-page.tsx`（成功通知 → `clearTaskNewDraft()` → 移除新增任務頁籤 → push `taskDetailHref(taskId)`；送出中切走時等切回才前往）。先寫測試：`use-task-new-before-unload.test.ts`（改過才登記、成功後移除、沒改過不登記）；擴充 `frontend/src/app/task-new-page.test.tsx`（經真 router 與外殼）：`[03-02-S203]`（以 push 前往 `taskDetailHref(T)`、瀏覽紀錄多一筆、新增任務頁籤移除；任務詳情頁籤與畫面交 #763，partial）、`[03-02-S210]`（上一頁回到空白的第一步）、「送出中切走時成功之後回來才前往」；擴充 `frontend/src/app/task-new-page.tabs.test.tsx`：「在第四步取消並離開不建立任務」「選繼續編輯留在原處」（第三、四步；規格名稱是「選繼續編輯就留在原處」，見 Workflow follow-up）「關閉頁籤也會先確認」（走到第三步）。驗證：`pnpm --filter frontend test src/app/task-new-page src/pages/task-management-task-new/`。[@frontend-developer]
- [ ] 7.3 重新整理後的還原畫面（D3；ud §重新整理後的還原、§元件樹 `DatasetRestoreNotice`、`AttachmentRestoreNotice`、E7、E11、C3；Q2；spec「重新整理後還原到原本那一步」「新增任務的內容只存在這個瀏覽器分頁並在離開時清掉」「第二步的設定在換步、切換頁籤與重新整理時保留」）：新增 `task-new/dataset-restore-notice.tsx`；修改 `guidelines/guideline-role-section.tsx`（附件沒存下的說明）、`task-new-view.tsx` 與 `use-task-new.ts`（掛載時讀保存、骨架、停在原本那一步、Worker 重讀資料集 `File`、帶入不重跑）、`task-name-field.tsx`（還原後字數）；`taskNew` 語言檔加 `restore.*`。先寫測試（擴充 `task-new-view.test.tsx`，注入記憶體保存）：「第四步的內容也還原」、「資料集沒存下時其餘照常還原」、「附件沒存下時其餘照常還原」、「保存讀不回時從空白開始」、「換了帳號後重新整理從空白開始」、「重新整理後再按仍是同一次」（還原後再按「建立任務」，`Idempotency-Key` 與保存的相同）、任務名稱字數。驗證：`pnpm --filter frontend test src/features/task-management/task-new/`。[@frontend-developer]
- [ ] 7.4 深色模式與減少動畫（ud §design token 對應「過場」、§版面與控制項對照 深色與減少動畫兩列、E8；spec「深色模式、減少動畫與手機」）：換步與頁首說明的 `scrollTo`、`scrollIntoView` 在 `prefers-reduced-motion: reduce` 時用 `auto`（修改 `task-new-view.tsx` 與 `step-one-blocker-banner.tsx` 的捲動呼叫）；開關不滑動沿用 `Switch`。先寫測試：以 `matchMedia` 替身驗兩處捲動的 `behavior` 是 `auto`；`frontend/src/features/task-management/task-new/colour-literals.test.ts` 擴充到新檔案（不寫色碼）。驗證：`pnpm --filter frontend test src/features/task-management/task-new/`；前端全套檢查。[@frontend-developer]
- [ ] 7.5 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`（ud §常駐文件異動）：§路由 的新增任務列、§頁面與功能元件 `TaskNewPage`（含 `draft-persistence.ts`、`create/`、`startup/`、`guidelines/` 與三個新 store）與 `AppRoot`（帳號換了時刪掉別人的保存）、§已知限制，§決策紀錄 新增一列。驗證：`pnpm check:specs`、`node scripts/check-citations.mjs --strict`。[@frontend-developer]

## 8. E2E 與 ledger

- [ ] 8.1 擴充 `e2e/task-management/task-new.spec.ts` 或新增 `e2e/task-management/task-new-create.spec.ts`（資料集以 `e2e/shared/fixtures/task-new-datasets.ts` 組出 `Buffer`，附件在測試內組出；授權用既有 `storageState`）：
  - 主要旅程：上傳 100 筆資料集、選分類與生成，第三步預填 18、改成 7、關資料隔離，第四步填標記員說明並上傳 `guide.pdf`，建立成功；網址到任務詳情（#763 合併前落在儀表板）、任務列表有這個任務且建立者那一列可刪除；按上一頁停在空白的第一步（`[03-02-S210]` 的 E2E 那一半）。
  - `[03-02-S68]`：第三步改筆數後按 F5（先以 `page.on("dialog", …)` 註冊處理 `beforeunload` 的監聽，再呼叫 `page.reload()`；只註冊在 reload 之後會漏掉對話），停在第三步、回第一步名稱與字數、選擇、檔案列表與欄位預覽都回填；第四步附件也還原。另開一個瀏覽器分頁進新增任務是空白的第一步。
  - 「改過東西時按 F5 由瀏覽器先問」「沒改過時按 F5 不問」「關閉瀏覽器分頁時由瀏覽器先問」（以 `page.on("dialog")` 觀察 `beforeunload` 型別；關分頁用 `page.close({ runBeforeUnload: true })`，不帶這個選項時 Playwright 不觸發 `beforeunload`）。
  - #759 移交的重驗：`[03-02-S63]`、`[03-02-S64]`、`[03-02-S66]`、`[03-02-S67]`、`[03-02-S69]` 在走到第三、四步之後再跑一次（兩層都完整驗時由 8.3 加 `owner`）；`[03-02-S69]` 與「確認離開後第二步的設定與預覽資料一起清掉」另斷言確認離開後這個分頁的 `sessionStorage` 沒有 `labelSuite.taskNew.tabId`、IndexedDB `label-suite-task-new` 沒有任何紀錄。
  - 「建立請求不帶資料集內容」：資料集含 `GOLD-CANARY-5521`，攔下 `POST /api/v1/tasks` 的 body 找不到它；「走到第四步按建立任務之前都不送出」記錄請求。「登出後下一位看不到上一位的內容」：登出後讀這個分頁的 `sessionStorage` 與 IndexedDB 找不到上一位的任務名稱與資料集內容。
  - 視窗 1470 與 390 各跑一次第三、四步（`[03-02-S213]`：沒有橫向捲軸、錯誤說明看得到）；深色模式走過四步（`[03-02-S211]`）以 axe 的對比規則檢查；`reducedMotion: "reduce"` 下換步沒有平滑捲動（`[03-02-S212]`）。

  驗證：`E2E_BASE_URL=http://localhost:5762 E2E_API_URL=http://localhost:8762 pnpm --filter e2e test task-management/`；`pnpm --filter e2e test:static`。[@frontend-developer]

- [ ] 8.2 既有 E2E 的第三步骨架斷言改寫：`e2e/task-management/task-new.spec.ts` 的 `test.describe("第三步骨架")`（約第 798 行）、`task-new-step-two.spec.ts` 與 `task-new-step-two-handover.spec.ts` 裡「進第三步骨架」的斷言改成第三步卡片（spec「第一步不送出資料集且建立選項碰不到答案」的「第二步設定與試標都不送出」）；「帶入結果與設定內容不進瀏覽器儲存」那一段改寫成「預覽上的試標不進瀏覽器儲存」（spec 已移除原 Scenario，clarification Q2）。驗證：同 8.1 指令全綠。[@frontend-developer]
- [ ] 8.3 `scenario-ledger.json`：加四筆 `status: "partial"`：`03-02-S188`（`issue: 766`，本單驗抽樣筆數與資料隔離確實保存）、`03-02-S199`（`issue: 766`，本單驗成員資格寫入與任務列表該列可刪除）、`03-02-S200`（`issue: 766`，本單驗說明與附件存進標記員那一組）、`03-02-S203`（`issue: 763`，本單驗以 push 前往任務詳情網址、新增任務頁籤移除；任務詳情頁籤與畫面待 #763），`note` 寫明本單驗到哪裡、餘下哪一半（clarification §移出本次的驗收標準）；兩層都完整驗同一個 ID 的情形加 `owner`（以實際標註為準）。驗證：`node scripts/check-scenario-coverage.mjs --check-input` 通過；`pnpm check:scenarios --page 03-02 --kind NO_OWNER,OWNER_UNTAGGED,OWNER_NOT_NEEDED,MALFORMED,UNKNOWN_ID` 回報 0 個 finding。[@frontend-developer]

## 9. 公開入口與部署文件

- [ ] 9.1 Nginx 為建立任務放寬請求大小（D8；sd §部署注意；Q12）：修改 `frontend/nginx.conf`，在 `location /api/v1/` 裡加 `location = /api/v1/tasks`（`client_max_body_size 410m`、`proxy_request_buffering off`、`client_body_timeout 300s`、`proxy_read_timeout 300s`、`proxy_pass http://backend:8000`）。先寫 `e2e/public-entry/task-create-upload.spec.ts`（照 `profile-avatar.spec.ts`）：經公開入口以合法內容與 2 MiB 的 `guide.pdf` 建立任務回 `201`，回應帶安全標頭；`scripts/check-security-headers.sh` 照常通過。驗證：`docker compose up --build --wait` 後 `E2E_TARGET=compose E2E_BASE_URL=http://localhost:<FRONTEND_PORT> pnpm --filter e2e test public-entry/task-create-upload.spec.ts` 與 `scripts/check-security-headers.sh http://localhost:<FRONTEND_PORT>`；`node --test scripts/tests/check-security-headers.test.mjs`。[@backend-developer]
- [ ] 9.2 部署文件記下請求大小（D8；sd §部署注意；clarification §交給後續產出 design、tasks）：`docs/development/architecture.mdx` §部署與維運 加一列「請求大小」：建立任務單一請求約 402 MiB（`payload` 2 MiB 加兩組 × 10 個 × 20 MB），公開入口的 Nginx 對這一條放寬到 410 MiB、不在 Nginx 暫存請求；前面若有邊緣代理，它的請求上限與讀取逾時要配合，否則大附件的建立在邊緣就被擋下；API 容器的暫存目錄與共用上傳儲存各要留一個請求上限的空間。依 doc-writing 只寫現況，文末決策紀錄加一列。驗證：`pnpm check:specs`、`node scripts/check-citations.mjs --strict`。[@technical-writer]

## 10. 整合檢查

本組只做跨組的整合檢查，不補前面各組欠的測試或文件。

- [ ] 10.1 後端整體：共同約定的後端全套檢查七項，PostgreSQL 回合 0 skipped；`git diff --stat origin/main...HEAD -- backend/app/core` 沒有任何檔案。[@backend-developer]
- [ ] 10.2 前端與 E2E 整體：前端全套檢查四項與前端契約漂移檢查；`E2E_BASE_URL=http://localhost:5762 E2E_API_URL=http://localhost:8762 pnpm --filter e2e test` 全套旅程；`pnpm --filter e2e test:static`；`node scripts/check-component-reuse.mjs`、`pnpm check:specs`、`node scripts/check-citations.mjs --strict`、`pnpm exec openspec validate task-new-create --strict` 都通過；`git diff --stat origin/main...HEAD -- design/prototype design/system/tokens docs/specs ':(exclude)docs/specs/03-task-management/index.mdx'` 沒有任何檔案。[@frontend-developer]

## 11. 歸檔前的交接

驗收通過、`/opsx:archive` 之前由 ops 完成，與歸檔同一張 PR。

- [ ] 11.1 移交清單寫進接手 issue 的本文（clarification Q1、Q5、Q9、§移出本次的驗收標準；sd T3、T4；design 風險）：
  - #737：資料集的匯入、分類與定版交給它，並補上「既有草稿任務怎麼補上資料集」；綁定資料集時以真實筆數再檢查抽樣筆數（sd T4）；`backend-modules.mdx` §預期的跨模組呼叫 第 2 列「03-02 建任務時上傳資料集」由它的 sd 改寫（sd T8）。
  - #763：`03-02-S203` 的任務詳情畫面那一半；24 小時內重送拿回已封存任務時任務詳情的找不到（sd T3）。
  - #766：`03-02-S188`、`S199`、`S200` 在任務詳情查看的那一半；讀指引的端點對標記員只回標記員那一組（字典 §`task_guideline_version`）；編輯標記說明沿用 10,000 字、20 MB、10 個的上限與同一套附件檢查。
  - #768：發布試標前以真實筆數再檢查抽樣筆數（sd T4）；第三步關掉資料隔離不另確認，03-03 的二次確認在發布前做（Q9）。

  驗證：四張 issue 的本文各有一段「從 #762 移交」，`gh issue view <N>` 看得到。[@ops]

- [ ] 11.2 規格實作進度（`AGENTS.md` §Spec delivery progress）：更新 `docs/specs/03-task-management/index.mdx` 規格一覽表 03-02 那一列的實作進度格：第三、四步、建立任務、深色模式與動畫、離開這一頁與重新整理共 42 列中 39 列由本單驗收（S61、S62、S65 已由 #759 驗收），其中 S188、S199、S200 的任務詳情那一半待 #766、S203 待 #763；把原本「第三、四步待 #762」「S63、S64、S66～S69、F5 與 `beforeunload` 確認待 #762」改成已交付並附本單 PR 與歸檔驗收連結。只改那一格，不動其他欄與表外內容。驗證：`pnpm check:specs`。[@ops]

## Workflow follow-up

以下是驗收、歸檔與合併的參考資訊，以及排在外部條件之後的工作，不屬於實作 task。

- 全部 task 完成且工作區乾淨後交由 code-reviewer 審查（跨模型）；修正由實作角色另開 commit。再交由 acceptance-verifier 依 `openspec/config.yaml` 的 `operations.apply.guidance` 驗收。
- 驗收要點：
  - `acceptance.md` 的「規格頁驗收標準覆蓋」表列出 03-02 的 42 列：S61、S62、S65 指回 #759 的驗收；S188、S199、S200、S203 標 partial 與接手 issue；#761 移交的「建立前用整份設定檢查再驗一次」另列一行。
  - 「畫面對照」表以 ud §版面與控制項對照 的每一列，在 1470、1024、390 對照原型視圖；E1–E11 是已核可例外，M1–M4、C1–C4 是待維護者確認。
  - 已知限制：瀏覽器禁止 IndexedDB 時 F5 無法還原（design 風險第 3 列）。
- PR 本文的「待維護者確認」列出 ud §待維護者確認 M1–M4、C1–C4。
- S64 的 spec Scenario 名稱沿用既有的「選繼續編輯留在原處」，與規格驗收名「選繼續編輯就留在原處」差一個字：要改名得把整條「取消與關閉頁籤共用離開確認」改名重寫（validate 不准同名的 REMOVED 加 ADDED，MODIFIED 不准換既有 Scenario 的名稱），代價大於收益；測試以 `[03-02-S64]` 對到規格。
- 主 session，規格回寫（clarification Q3、Q4）：**#1079 合併後**以 `spec-writing` 改 `docs/specs/03-task-management/02-task-new.mdx`：S178、S185 的 When 改成「查看第三步」、§離開這一頁與重新整理 第 1 條把「含關閉瀏覽器分頁」改成關閉瀏覽器分頁與 F5 由瀏覽器原生提示先問、§已確認決議 新增兩題（第三步「下一步」的擋法、關閉瀏覽器分頁的提示）。在 #1079 合併前不動規格頁；若本單合併時 #1079 仍開著，主 session 在 #762 留檢查點記下這一項待辦。[@main-session]
- 驗收通過後由 ops 完成第 11 組，再執行 `/opsx:archive`，歸檔改動進同一張 PR，在合併之前完成。
