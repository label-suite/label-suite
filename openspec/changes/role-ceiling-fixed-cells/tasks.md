# Tasks

目標是交付規格 06-02 的 S78、S79、S80、S82、S83 與改寫過的 S40（clarification Q2），加上 issue #1022 §從 #1019 移交 的三項與升版資料修正（Q1）。S81 的到達端已由 #1019 移交 #763，本單不碰。行為以本 change 的兩份 spec delta 為準，端點語意以 [api-contract.md](./api-contract.md) 為準，做法以 [design.md](./design.md) 與 [system-design.md](./system-design.md) 為準，元件與畫面以 [ui-design.md](./ui-design.md) 為準，裁定以 [clarification.md](./clarification.md) 為準。下文的 Q、P 指 clarification，「決策 N」指 design.md，「sd T1」指 system-design 的技術待決。

共同約定：

- **開工前**在此 worktree 執行一次 `pnpm install`，再跑任何 `pnpm` 指令。Python 用 `uv`、JavaScript 用 `pnpm`；不得出現 `npm install` 或 `pip install`。
- **TDD**：每個 task 先寫失敗的測試、確認紅燈原因是預期的行為缺口，再實作到通過；測試與實作在同一個 task 交付。路徑相對於 repo 根目錄，後端指令在 `backend/` 執行。Scenario ID 的標法照決策 7：完整驗證某條 06-02 驗收標準 Then 的測試在標題或 docstring 開頭帶 `[06-02-S<n>]`；兩層各驗一半的兩層都標，並在 `scenario-ledger.json` 加一筆 `owner` 與一句 `note`；只驗一半而另一層驗全的，照既有寫法在註解寫「The API half of 06-02-S<n>」、不標 ID。spec 裡沒有規格 ID 的 Scenario（升版修正、「任務角色欄恰有 23 個固定格」「版本不對時送成開也先回內容不合法」）不帶 ID，在 docstring 或標題寫出 spec 的 Scenario 名稱。
- **測試層**依 testing-agent-rules T1 與決策 7：後端單元放 `backend/tests/unit/`（矩陣規則放 `backend/tests/unit/admin/`），整合放 `backend/tests/integration/admin/`；前端測試與原始碼同目錄，經真 router 的放 `frontend/src/app/`；E2E 放 `e2e/admin/`。
- **兩種資料庫**：會讀寫資料庫的 integration 在 SQLite（未設 `TEST_DATABASE_URL`）與 PostgreSQL 各跑一次，PostgreSQL 回合必須 0 skipped（B7）。PostgreSQL 一律自己起容器：先以 `lsof -nP -iTCP:55022 -sTCP:LISTEN` 確認埠空著（被占用就換一個五位數的空埠），再 `docker run --rm -d --name ls1022-pg -e POSTGRES_USER=ls_test -e POSTGRES_PASSWORD=ls_test -e POSTGRES_DB=ls_test -p 55022:5432 postgres:16`，以 `TEST_DATABASE_URL=postgresql+asyncpg://ls_test:ls_test@127.0.0.1:55022/ls_test` 執行。下文寫「兩種資料庫各跑」即指這兩個回合。全部做完後 `docker stop ls1022-pg`。
- **後端全套檢查**（每個後端組的最後一個 task 都跑，依 `openspec/config.yaml` operations.apply.guidance 後端段落）：
  1. SQLite：`cd backend && uv run pytest -n auto -m 'not redis'`，回報 pytest 摘要與 skipped 數量
  2. PostgreSQL：同上加 `TEST_DATABASE_URL=...`，確認 0 skipped
  3. `cd backend && uv run ruff check . && uv run ruff format --check .`
  4. `cd backend && uv run mypy --strict app`
  5. `cd backend && uv run lint-imports`
  6. 後端契約漂移：`cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json && test -z "$(git status --porcelain -- openapi.json ../docs/diagrams/architecture/api.openapi.json)"`；本單沒有契約變更，**必須沒有差異**
  7. 前端型別漂移（repo 根目錄）：`pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated && test -z "$(git status --porcelain -- frontend/src/api/generated)"`；同樣必須沒有差異
- **前端全套檢查**（每個前端組提交前跑）：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`。
- **埠**：測試、開發伺服器與 E2E 不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`。E2E 一律帶 `E2E_BASE_URL=http://localhost:5722 E2E_API_URL=http://localhost:8722`，跑之前以 `lsof -nP -iTCP:5722 -sTCP:LISTEN` 與 `lsof -nP -iTCP:8722 -sTCP:LISTEN` 確認兩個埠空著，被占用就換。
- **檔案大小**：後端檔案（含測試）守 B11（400 計數行，`backend/tests/unit/test_size_limits.py`，不新增 `EXEMPTIONS`），前端守 `code-size-limits`。新測試放下面各 task 指定的新檔，不往已在 300 行以上的檔案裡塞（design 風險 R6）；接近上限時依主題拆檔。
- **常駐文件**：`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`data-table-dictionary.mdx` 與 `database-schema.er.json` 已在規劃階段寫進規劃中的部分（2026-12-11 列標「規劃，待實作後依程式校正」）；下面各 task 的「依實作校正」是把與實際程式不符的地方改成實際，一致就不動。照 `openspec/config.yaml` context 的四條寫法約束（正文只寫現況、不寫 issue 編號與決議代號，異動寫進結尾的決策紀錄並依日期由新到舊）。實作時的校正一律在 §決策紀錄 **新增一列**，日期是實作當天，內容寫「已落地並依實作校正」與改了哪幾節；**不改** 2026-12-11 的規劃列。動到 `docs/` 時跑 `pnpm check:specs` 與 `node scripts/check-citations.mjs --strict`；**不在 worktree 跑 `pnpm exec notecraftapp build`**（會污染共用的 NoteCraft 快取），文件站建置以 CI 的 `docs-site` job 為準。
- **提交**：每組完成並通過該組動到的檢查後提交一次，以 `git commit -o <該組的路徑>` 指定檔案；該組要能單獨 build 與測試全綠。不得用 `git stash`、`git reset --hard` 或 `--amend`；commit 帶 `Co-Authored-By` trailer。
- **範圍**：本單**有改** `backend/app/core/permissions.py`（`_task` 由 `ceiling` 推出 `fixed`；介面說明見 system-design §給使用者的介面說明），這是唯一的 core 改動；不改 `backend/app/core/authz.py`、`backend/app/modules/admin/` 的 service、router、repository 與 schema，不改前端的產品元件（決策 5）。不改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/` 與 `design/system/`。本單改後端共用層，依 `AGENTS.md` Project Board and Dispatch 不與其他產品單並行。

## 1. 資料修正 migration 與資料表字典

- [ ] 1.1 資料修正 revision（決策 3；Q1；sd §資料修正、§關鍵情境「升版時把已存成開的上限外任務層格改成關」）：在 `backend/` 以 `uv run alembic revision -m "reset task cells outside ceiling"` 產生 `backend/alembic/versions/<YYYYMMDD_HHMM>_<rev>_reset_task_cells_outside_ceiling.py`，`down_revision` 為 `c5917723a094`（開工時以 `uv run alembic heads` 確認 head 仍是它；不是的話接在實際的 head 並在 PR 寫明）。內容：模組層常數 `TASK_CELLS_OUTSIDE_CEILING`（23 組 `(role_key, permission_key)` 字面值，照 api-contract §23 格）；`upgrade()` 只取一次 `now = datetime.now(UTC)`，以 `sa.table()`／`sa.column()` 宣告兩張表，對每一格執行 `update(...).where(role_type == "task", role_key == ..., permission_key == ..., allowed.is_(True)).values(allowed=False, updated_at=now)`，累計 `rowcount`；合計大於 0 時 `UPDATE admin_role_permission_version SET version = version + 1, updated_at = :now WHERE id = 1` 並以 `logging` 記一行 `roleMatrix=ceiling_cells_reset cells=<筆數>`（不記格與值）；合計為 0 時不動版本、不記 log；不寫 `audit_events`；不 import model 或登錄表。`downgrade()` 只有 docstring 說明為什麼不還原（決策 3），可執行、不報錯。同一 task 把 `backend/tests/integration/test_migrations.py` 斷言唯一 head 的那一支改成新 revision、`down_revision` 為 `c5917723a094`。先寫測試：
  - `backend/tests/unit/test_ceiling_cells_migration_list.py`：以 `ast` 讀新 migration 檔（不 import，做法同 `backend/tests/unit/test_check_constraints_match_migrations.py`）取出 `TASK_CELLS_OUTSIDE_CEILING`，集合等於 `PERMISSION_REGISTRY` 裡任務層各鍵 `ceiling` 為假的 `(role, key)`，且恰 23 組、沒有重複（決策 4）
  - `backend/tests/integration/admin/test_ceiling_cells_migration.py`（docstring 寫 spec `role-permission-matrix` 的五個 Scenario 名稱，不帶 ID）：以 `matrix_db` 起手與收尾、`tests.conftest.run_alembic` 升降版，在 head 以 `sa.table()` 直接寫值後 `downgrade -1` 再 `upgrade head`：「升版時把存成開的上限外格改成關」（兩格變關、其餘 60 格不變、版本由 3 變 4、`audit_events` 筆數不變）、「上限外的格都是關時升版不動版本」（62 格的值與 `updated_at`、版本都不變）、「上限內的格不受升版修正影響」（專案負責人 × `annotation.review` 仍開）、「其他種類的損壞不由升版修正處理」（多一列白名單外的鍵仍在）、「降版不還原升版修正改掉的值」；另驗 `upgrade` 過程中任一敘述失敗時整個交易 rollback（以 monkeypatch 讓版本那一句丟例外，23 格與版本維持升版前）
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/admin/test_ceiling_cells_migration.py tests/integration/test_migrations.py -m 'not redis'`；`uv run pytest tests/unit/test_ceiling_cells_migration_list.py tests/unit/test_check_constraints_match_migrations.py tests/unit/test_size_limits.py`。[@dba]
- [ ] 1.2 Model docstring 與資料表字典依實作校正（決策 2、8；sd §元件清單 Model 列、§資料模型異動）：`backend/app/modules/admin/models.py` 只改 docstring，寫明 `ck_admin_role_permission_fixed_cells` 只管平台層的固定格，任務層的固定格由儲存規則擋、授權取交集；CHECK 的文字與常數不變，`backend/tests/unit/test_check_constraints_match_migrations.py` 照舊通過。依實作校正 `docs/diagrams/architecture/data-table-dictionary.mdx` §三 `admin` 組（`admin_role_permission.allowed` 的限制「CHECK 只管平台層的固定格」、兩張表的寫入者加上升版的資料修正與 1.1 的 revision 編號）與 `docs/diagrams/architecture/database-schema.er.json`，§決策紀錄 新增一列（實作當天，「已落地並依實作校正」）。本單沒有 schema 變更，不加新的落地標記。跑 `pnpm check:er`、`pnpm check:specs`、`node scripts/check-citations.mjs --strict`，以及 `cd backend && uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app`。[@dba]

## 2. 後端：任務層固定格由上限推出

- [ ] 2.1 `_task` 推出 `fixed` 與一致性測試（決策 1、4；sd §`_task` 推出 `fixed` 的規則、§一致性檢查；issue §從 #1019 移交 第 1 項）：`backend/app/core/permissions.py` 的 `_task` 以 `ceiling` 推出 `fixed`（上限外的角色為 `False`，上限內的不放進 `fixed`），不新增 `fixed` 參數；模組 docstring 改寫固定格與上限的關係（平台層逐鍵寫、任務層由上限推出）。先寫或改測試：`backend/tests/unit/test_permission_registry.py` 的 `FIXED` 常數補 23 格（照規格 06-02 §固定格不能改 第 6 條手抄，不從登錄表推出），`test_fixed_cells_are_exactly_the_06_02_fixed_cells` 與 `test_a_fixed_cell_starts_at_its_permanent_value` 照舊通過；新檔 `backend/tests/unit/test_permission_ceiling_fixed.py`：任務層 `fixed` 的格集合等於上限外的格、每個值都是 `False`，專案負責人 × `annotation.review` 不在 `fixed`（spec `role-permission-matrix`「白名單把上限外的 23 個任務層格記為固定關」）。新檔 `backend/tests/unit/admin/test_matrix_rules_ceiling.py`：23 格逐格參數化，送成開時 `check_submission` 回 `fixed_cell`、存成開時 `check_stored` 算一筆固定格不合法；專案負責人 × `annotation.review` 送成開不擋。驗證：`cd backend && uv run pytest tests/unit/`；`uv run mypy --strict app`。[@backend-developer]
- [ ] 2.2 換掉既有測試裡的可改範例格（決策 6；sd §對既有測試的影響）：`backend/tests/integration/admin/test_role_matrix_save.py`、`test_role_matrix_changes.py`、`test_role_matrix_save_failures.py`，以及 `backend/tests/integration/admin/` 與 `backend/tests/unit/admin/` 其他把「審核員 × `dataset.export`」當成可改格的地方（以 `grep -rn "dataset.export" backend/tests` 逐一確認），從關改開的一律換成專案負責人 × `annotation.review`，從開改關的換成標記員 × `annotation.annotate`；斷言形狀（`before: false, after: true`）不變。「多列被拒絕」那類以重複為原因的測試也換成專案負責人 × `annotation.review`（spec `role-settings`「多列被拒絕」）。#1019 的 `backend/tests/integration/test_authz_task_ceiling.py`、`test_authz_task_matrix.py`、`backend/tests/unit/test_authorizer_ceiling.py` 不改（決策 2）。驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/admin/ tests/integration/test_authz_task_ceiling.py tests/integration/test_authz_task_matrix.py -m 'not redis'`。[@backend-developer]
- [ ] 2.3 端點層的新 Scenario（spec `role-settings`；sd §關鍵情境 S78、S79、S80、S82、S83、S40；api-contract §getRoleMatrix、§updateRoleMatrix）：新檔 `backend/tests/integration/admin/test_role_matrix_ceiling.py`，兩種資料庫：
  - S78 的 API 那一半：`GET /api/v1/role-matrix` 的三種格（標記員 × `task.detail.view`、審核員 × `task.delete`、審核員 × `annotation.exception.resolve`）都是 `allowed: false, fixed: true`；「任務角色欄恰有 23 個固定格」
  - S79 的 API 那一半：送上審核員 × `task.detail.edit` 為開回 `400 ADMIN_ROLE_MATRIX_INVALID`，`errors` 只有一筆 `cells.reviewer.task.detail.edit`、`fixed_cell`，版本、每一格與 `audit_events` 筆數不變；「版本不對時送成開也先回內容不合法」（過期版本加標記員 × `dataset.stats.view` 為開，回 `400` 不是 `409`）；S75 的三格送成開時 `errors` 的順序與三筆 `fixed_cell`
  - S80 的 API 那一半：直接把標記員 × `task.detail.view` 寫成開後，`GET` 回 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`、`data` 為 `null`，那一格、版本與 `audit_events` 筆數都不變；同一存檔下 `PUT` 也回同一個 `409`（06-02 §儲存成功與失敗的回饋 第 11 條）
  - S82、S83 的 API 那一半：專案負責人 × `annotation.review` 是 `fixed: false`；送成開回 `200`、`changed: true`、版本加一、那一格 `allowed: true, fixed: false`，稽核事件一筆，`cells` 為 `project_leader`、`annotation.review`、`false` → `true`
  - S40 的 API 那一半：四個任務層待啟用鍵的審核員與標記員 8 格 `fixed: true`、專案負責人 4 格 `fixed: false`；送上專案負責人 × `task.delete` 改值回 `200`，送上審核員 × `task.delete` 為開回 `400`、`fixed_cell`
  - 既有 `backend/tests/integration/admin/test_role_matrix_read.py` 第 122 行附近「The API half of 06-02-S40」的斷言若與改寫後的 Then 不符，就改成上面的內容或刪掉重複的那一支，只留一處
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/admin/ -m 'not redis'`。[@backend-developer]
- [ ] 2.4 依實作校正常駐文件並確認 openapi.json 與前端型別沒有差異（決策 8；sd §常駐文件異動；api-contract §常駐文件異動）：`docs/diagrams/architecture/backend-modules.mdx`（§admin 開頭說明的固定格兩種來源與升版資料修正、§admin §分層與類別 圖下說明「CHECK 只管平台層的固定格」、§`core/` 各模組 `permissions.py` 列、§已知限制 刪掉「角色設定還擋不住 PRD 上限外的任務層格」那一列）、`docs/diagrams/architecture/error-codes.mdx`（§admin `ADMIN_ROLE_MATRIX_INVALID`、`ADMIN_ROLE_MATRIX_STORED_INVALID` 兩列的觸發條件）、`docs/diagrams/architecture/endpoint-authorization.mdx`（§端點 `getRoleMatrix`、`updateRoleMatrix` 兩列），三份各在 §決策紀錄 新增一列「已落地並依實作校正」。在 repo 根目錄執行 `pnpm run api:sync`，確認 `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與 `frontend/src/api/generated/` **沒有任何差異**（api-contract：形狀不變）；有差異就停下回報。跑 `pnpm check:specs`、`node scripts/check-citations.mjs --strict` 與共同約定的後端全套檢查七項。[@backend-developer]

## 3. 前端：夾具與畫面測試

- [ ] 3.1 夾具的任務層固定格（決策 5；ui-design §夾具 `frontend/src/test/role-matrix-fixtures.ts`）：任務層列的 `fixed` 改成與 `values` 對應的每角色旗標，照規格 06-02 §固定格不能改 第 6 條逐格標示，不另寫一份 23 格清單常數；`SeedRow` 的註解改成任務層也有固定格；23 格的 `allowed` 都是 `false`、`fixed` 都是 `true`，專案負責人 × `annotation.review` 的 `fixed` 為假、初始為關；回應形狀不變。在 `frontend/src/features/admin/role-settings/role-settings-read.test.tsx` 加一條「夾具的任務層固定格恰為 23 格（已啟用的鍵 15 格、待啟用的鍵 8 格）」。產品元件 `matrix-cell.tsx`、`mobile-role-matrix.tsx`、`fixed-lock.tsx` 不改；若測試顯示需要改，停下回報（ui-design §元件樹）。驗證：`pnpm --filter frontend test src/features/admin/role-settings/role-settings-read.test.tsx`。[@frontend-developer]
- [ ] 3.2 換掉既有測試裡的可改範例格（決策 6；ui-design §以「審核員 × 下載/匯出資料結果」當作可改格的測試要換格 表）：
  - `frontend/src/app/router.test.tsx`（約第 901、933、956、989 行的 `審核員 × 下載/匯出資料結果` 與對應的儲存回應夾具）
  - `frontend/src/features/admin/role-settings/role-audit-log-sheet.test.tsx`（約第 162、311、660 行；紀錄文字改成 `project_leader · annotation.review  OFF → ON`）
  - `frontend/src/features/admin/role-settings/role-settings-save.test.tsx`（約第 41、196、241 行）
  - `frontend/src/features/admin/role-settings/use-matrix-draft.test.ts`（第 15、59、65 行；`annotator × dataset.export` 那組對照改用標記員 × `annotation.annotate`）
  - `frontend/src/features/admin/role-settings/role-settings-edit.test.tsx`：可勾選格數的斷言由 50 改成 27（62 − 35）；`[06-02-S40]` 那一支改成勾選四個待啟用鍵的專案負責人格，並斷言審核員與標記員那 8 格停用、帶 `固定關閉，不能修改` 的鎖頭、沒有待啟用標示（design 決策 6）
  - 其餘以 `grep -rn "dataset.export\|下載/匯出資料結果" frontend/src` 找到的同類用法一併換掉
  - 驗證：`pnpm --filter frontend test src/app/router.test.tsx src/features/admin/role-settings/`。[@frontend-developer]
- [ ] 3.3 新的畫面測試（spec `role-settings`；ui-design §要新增的前端測試）：
  - `role-settings-edit.test.tsx`：`[06-02-S78]` 桌面表格的三種格停用、鎖頭的可存取名稱與 `title` 都是 `固定關閉，不能修改`，點了不出現 `有未儲存的變更`；英文介面為 `Always off, can't be changed`；閱覽模式同樣帶鎖頭；「任務角色欄恰有 23 個固定格」的畫面那一半（編輯模式下 23 格停用並帶鎖頭）；`[06-02-S82]` 專案負責人 ×「以審核員身分審核」沒有鎖頭、可勾選、勾選後出現 `有未儲存的變更`
  - `frontend/src/features/admin/role-settings/mobile-role-matrix.test.tsx`：`[06-02-S78]` 在 767 以下分段的三種格（選任務角色再選標記員或審核員），開關停用、列有 `data-locked`、帶鎖頭；選審核員時恰有 9 列帶鎖頭；選專案負責人時只有「以標記員身分標記」一列帶鎖頭（spec「手機版分段呈現」）
  - `role-settings-save.test.tsx`：`[06-02-S83]` 打開專案負責人 ×「以審核員身分審核」後儲存，顯示 `角色權限設定已儲存`、那一格為開；`[06-02-S79]` 伺服器回 `400` 與 `cells.reviewer.task.detail.edit` 一筆時，通知為 `無法儲存：「審核員 × 編輯任務設定」的設定不合法，你的修改仍保留。`、仍在編輯模式；既有 `[06-02-S75]` 那一支補斷言三格的錯誤外框畫在帶鎖頭的格上
  - `role-settings-read.test.tsx`：`[06-02-S80]` 夾具把標記員 ×「檢視任務詳情」存成開（MSW 回 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`），整份拒絕載入、沒有任何矩陣格、橫幅標題與說明逐字、`重試` 在、「編輯」停用；既有 `[06-02-S40]` 那一支依改寫後的 Then 補「8 格帶鎖頭」
  - 兩層都標 ID 的列，在 `scenario-ledger.json` 加 `owner` 與 `note`（共同約定）
  - 驗證：前端全套檢查四項。[@frontend-developer]

## 4. E2E：換格與新旅程

- [ ] 4.1 E2E 的矩陣種子：`e2e/shared/task_db.py` 新增子指令，直接把一個任務層格寫成開或關（角色與權限鍵為參數，只接受白名單內的任務層格；比照既有的 `drop-cell`、`restore-cell`，不經 API），`e2e/shared/tasks.ts` 加對應的包裝；供 S80 造前提、旅程結束時改回關。驗證：`pnpm --filter e2e test:static`。[@frontend-developer]
- [ ] 4.2 換掉三支 spec 的可改範例格（決策 6；ui-design 表的 e2e 三列）：`e2e/admin/role-settings.spec.ts`（第 29 行 `EXPORT` 改成 `專案負責人 × 以審核員身分審核`，常數可改名 `REVIEW_AS_LEADER`；第 199–265 行；第 309–311 行的手機版先點 `專案負責人` 再切 `以審核員身分審核`）、`e2e/admin/role-settings-acceptance.spec.ts`（第 37 行 `EXPORT` 及第 146、388、482、491 行）、`e2e/admin/admin-refetch-acceptance.spec.ts`（第 85 行 `DESKTOP_CELL`；第 86 行 `PHONE_CELL` 是系統角色格，不改）。驗證：`E2E_BASE_URL=http://localhost:5722 E2E_API_URL=http://localhost:8722 pnpm --filter e2e test admin/role-settings.spec.ts admin/role-settings-acceptance.spec.ts admin/admin-refetch-acceptance.spec.ts`。[@frontend-developer]
- [ ] 4.3 新旅程：新檔 `e2e/admin/role-settings-ceiling.spec.ts`，真前後端與真瀏覽器，系統管理員經真登入頁登入：`[06-02-S78]` 1470 與 390 兩種寬度的三種格（鎖頭的名稱與 `title`、改不動、沒有未儲存橫幅）；`[06-02-S79]` 以 `page.route` 把送出的 body 改成審核員 ×「編輯任務設定」為開，看到通知逐字、仍在編輯模式，再以 API 讀回那一格仍是關；`[06-02-S80]` 以 4.1 的子指令把標記員 ×「檢視任務詳情」寫成開後進入角色設定頁，看到錯誤橫幅與 `重試`、矩陣一格都不顯示，結束時改回關；`[06-02-S82]`、`[06-02-S83]` 打開專案負責人 ×「以審核員身分審核」、看到 `有未儲存的變更`、儲存看到 `角色權限設定已儲存`，結束時改回關並儲存；`[06-02-S40]` 四個待啟用鍵的審核員與標記員 8 格帶鎖頭、專案負責人 4 格可勾選、沒有待啟用標示；ui-design §版面與控制項對照 每一列在 1470、1024、390 的預期（標題不加 Scenario 前綴）。與 Vitest 兩層都標同一個 ID 的，照共同約定在 `scenario-ledger.json` 記 `owner`。驗證：`E2E_BASE_URL=http://localhost:5722 E2E_API_URL=http://localhost:8722 pnpm --filter e2e test admin/role-settings-ceiling.spec.ts` 與 `pnpm --filter e2e test:static`。[@frontend-developer]

## 5. 整合檢查

本組只做跨組的整合檢查，不補前面各組欠的測試或文件。

- [ ] 5.1 後端整體：兩種資料庫各跑 `cd backend && uv run pytest -m 'not redis'`（回報 pytest 摘要與 skipped 數量，PostgreSQL 回合 0 skipped）；`uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app && uv run lint-imports`；後端契約漂移檢查沒有差異；`git diff --stat origin/main -- backend/app/core` 只有 `backend/app/core/permissions.py`；`git diff --stat origin/main -- backend/alembic` 只有 1.1 的新 revision；`git diff --stat origin/main -- backend/app/modules/admin` 只有 `models.py`。[@backend-developer]
- [ ] 5.2 前端與 E2E 整體：前端全套檢查四項與前端契約漂移檢查；`E2E_BASE_URL=http://localhost:5722 E2E_API_URL=http://localhost:8722 pnpm --filter e2e test` 全部旅程通過、`pnpm --filter e2e test:static` 通過；`pnpm check:scenarios --page 06-02` 的報告裡 S78、S79、S80、S82、S83 與 S40 都對得到測試，兩處以上標註的都有 `owner`，S81 仍是 ledger 的 `partial → 763`；`node scripts/check-scenario-coverage.mjs --check-input`、`pnpm check:specs`、`node scripts/check-citations.mjs --strict` 通過；`git diff --stat origin/main -- frontend/src` 只有測試檔與 `frontend/src/test/role-matrix-fixtures.ts`；`grep -rn "審核員 × 下載/匯出資料結果" e2e frontend/src` 沒有結果。[@frontend-developer]

## Workflow follow-up

以下是驗收與合併的參考資訊，不屬於實作 task。

- 全部 task 完成且工作區乾淨後，交由 code-reviewer 審查（跨模型），修正由實作角色另開 commit；再交由 acceptance-verifier 依 `openspec/config.yaml` 的 `operations.apply.guidance` 驗收。
- 驗收要點：`acceptance.md` 的「規格頁驗收標準覆蓋」表列 06-02 的 S78、S79、S80、S82、S83 與 S40；S81 寫明授權面已由 #1019 驗、到達端在 #763。「畫面對照」表以 ui-design §版面與控制項對照 的每一列為準，任務層固定格依 §已核可例外 E1 以規格為準、不以原型為準。人工驗收步驟照「停舊版、升版、起新版」寫（design 風險 R1）：升版前以資料庫把兩格上限外的任務層格寫成開，升版後確認變關、版本加一、操作紀錄沒有多一筆，再以系統管理員走一次 S78、S82、S83。
- issue #1022 §從 #1019 移交 第 3 項（「若以資料庫 CHECK 鎖住」時改用替身）：依 sd T1 與 design 決策 2 不加 CHECK，**不適用、不需實作**。合併前由主 session 在 issue 留言註明「不適用」與理由（引 clarification §交給後續產出、design 決策 2），再勾選該項；issue 列的 `test_task_cells_report.py` 與 system-design 列的 `test_authz_task_matrix.py` 都不改。
- 規格實作進度：歸檔時由 `ops` 依 `AGENTS.md` §Spec delivery progress 更新 `docs/specs/06-admin/index.mdx` §規格一覽 06-02 列的實作進度（S78–S80、S82、S83 由「待 #1022」改為已交付，S40 重驗）。
- 驗收通過後由 `ops` 執行 `/opsx:archive`，歸檔改動進同一張 PR，在合併之前完成。
