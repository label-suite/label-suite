# Tasks

目標是交付規格 03-02 的 67 列驗收標準：`03-02-S01`～`S60`、`S179`、`S180`、`S181`、`S184`，以及依 clarification Q12 移入的 `S61`、`S62`、`S65`；另加 #725（工作頁籤）與 #730（`03-01-S54`、`07-03-S10`）移交到本單的驗收。依據的文件：

- 行為：本 change 的五份 spec delta
- 端點、欄位與錯誤碼：[api-contract.md](./api-contract.md)
- 做法：[design.md](./design.md) 與 [system-design.md](./system-design.md)
- 元件位置、狀態、文案與版面：[ui-design.md](./ui-design.md)
- 裁定：[clarification.md](./clarification.md)

下文的「決策 N」指 design.md，「Q」指 clarification，「sd」指 system-design。

共同約定：

- **開工前**在此 worktree 執行一次 `pnpm install`，之後才跑任何 `pnpm` 指令。Python 用 `uv`、JavaScript 用 `pnpm`；不得出現 `npm install` 或 `pip install`。本單不新增套件，`ToggleGroup` 與 `Progress` 都取自既有的 `radix-ui`。
- **TDD**：
  - 每個 task 先寫失敗的測試，確認紅燈是因為預期的行為還沒做，再實作到通過；測試與實作在同一個 task 交付。
  - 路徑相對於 repo 根目錄；後端指令在 `backend/` 執行。
  - 完整驗證某條驗收標準 Then 的測試，標題或 docstring 開頭帶 ID：`[03-02-S<n>]`、`[03-01-S54]`、`[07-03-S10]`、`[07-02-S<n>]`。
  - spec 裡沒有規格 ID 的 Scenario 不帶 ID，標題寫 spec 的 Scenario 名稱。
  - 同一個 ID 由兩層各驗一半時，兩層都標，並在 `scenario-ledger.json` 加一筆 `owner`（決策 11）。
- **測試層**依 testing-agent-rules T1 與決策 11：
  - 後端 unit 放 `backend/tests/unit/task/`，integration 放 `backend/tests/integration/task/`。
  - 前端測試與原始碼同目錄；經真 router、守門與外殼的頁面測試放 `frontend/src/app/`。
  - E2E 放 `e2e/task-management/`。
  - 資料集樣本不提交資料檔（決策 3）：前端以 `frontend/src/features/task-management/task-new/dataset/dataset-samples.test-helper.ts` 在測試裡組出位元組，E2E 以 `e2e/shared/fixtures/task-new-datasets.ts` 組出 `Buffer`。unit 不讀檔案（testing-agent-rules T1），`e2e/shared/fixtures/` 只放 TypeScript（`e2e-testing`「共用 fixtures 不含資料檔」）。
  - 授權結果由後端 integration 以真矩陣驗（`backend/tests/support/profile.py` 的 `set_cell`）；前端的 MSW 與 E2E 的 `page.route` 只負責畫面狀態。
- **兩種資料庫**：會讀資料庫的 integration（這次是授權依賴讀矩陣）在 SQLite（不設 `TEST_DATABASE_URL`）與 PostgreSQL 各跑一次，PostgreSQL 回合必須 0 skipped（B7）。
  - PostgreSQL 一律自己起容器。先以 `lsof -nP -iTCP:55759 -sTCP:LISTEN` 確認埠空著（被占用就換一個五位數的空埠），再執行 `docker run --rm -d --name ls759-pg -e POSTGRES_USER=ls_test -e POSTGRES_PASSWORD=ls_test -e POSTGRES_DB=ls_test -p 55759:5432 postgres:16`。
  - 測試時設 `TEST_DATABASE_URL=postgresql+asyncpg://ls_test:ls_test@127.0.0.1:55759/ls_test`。
  - 全部做完後 `docker stop ls759-pg`。
- **後端全套檢查**（第 1 組最後一個 task 跑；依 `openspec/config.yaml` operations.apply.guidance 後端段落）：
  1. SQLite：`cd backend && uv run pytest -n auto -m 'not redis'`，回報 pytest 摘要與 skipped 數量
  2. PostgreSQL：同上，加 `TEST_DATABASE_URL=...`，確認 0 skipped
  3. `cd backend && uv run ruff check . && uv run ruff format --check .`
  4. `cd backend && uv run mypy --strict app`
  5. `cd backend && uv run lint-imports`
  6. 後端契約漂移：`cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json && test -z "$(git status --porcelain -- openapi.json ../docs/diagrams/architecture/api.openapi.json)"`。第一次加端點時一定會有差異，那些就是這一組要提交的檔案；提交後再跑一次要沒有差異。
  7. 前端型別漂移（repo 根目錄）：`pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated && test -z "$(git status --porcelain -- frontend/src/api/generated)"`，判讀方式同第 6 項。
- **前端全套檢查**（每個前端組提交前都跑）：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`。
- **埠**：測試、開發伺服器與 E2E 不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`。E2E 一律帶 `E2E_BASE_URL=http://localhost:5759 E2E_API_URL=http://localhost:8759`；跑之前以 `lsof -nP -iTCP:5759 -sTCP:LISTEN` 與 `lsof -nP -iTCP:8759 -sTCP:LISTEN` 確認兩個埠空著，被占用就換。
- **檔案大小**：
  - 後端檔案（含測試）守 B11（400 計數行，`backend/tests/unit/test_size_limits.py`），不新增 `EXEMPTIONS`。
  - 前端守 `code-size-limits`。
  - 元件或測試接近上限時，依 ui-design §元件樹 已列的子元件或依主題拆檔，不塞進同一支。
- **常駐文件**：
  - `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` 在規劃階段已寫進「規劃中」的內容。下面各 task 的「依實作校正」，是把與實際程式不符的地方改成實際，並把「規劃中」改成現況；一致就不動。
  - 照 `openspec/config.yaml` context 的四條寫法約束：正文只寫現況，不寫 issue 編號與決議代號；異動寫進結尾的決策紀錄，依日期由新到舊。
  - 實作時的校正一律在 §決策紀錄 **新增一列**：日期是實作當天，內容寫「已落地並依實作校正」與改了哪幾節。**不改** 2026-12-12 的規劃列。
  - 動到 `docs/` 時跑 `pnpm check:specs` 與 `node scripts/check-citations.mjs --strict`。**不在 worktree 跑 `pnpm exec notecraftapp build`**，文件站建置以 CI 的 `docs-site` job 為準。
- **共用層**：第 2 組與 5.2 動到前端共用層：
  - `frontend/src/components/`
  - `frontend/src/features/app-shell/`
  - `frontend/src/app/`
  - `frontend/src/lib/i18n/`

  這些 task 標了 **【共用層】**。依 `AGENTS.md` Project Board and Dispatch，本單不與其他產品單並行。

- **提交**：
  - 每組完成、通過該組動到的檢查後提交一次，以 `git commit -o <該組的路徑>` 指定檔案。
  - 該組要能單獨 build，測試全綠。
  - 不得用 `git stash`、`git reset --hard` 或 `--amend`；commit 帶 `Co-Authored-By` trailer。
- **範圍**：
  - 不改 `backend/app/core/`、`docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`。
  - `design/system/` 只改 2.4 列出的實作對照欄。
  - 不改工作頁籤的保存格式與頁籤層行為。
  - 沒有 migration，沒有 `[@dba]` task（sd §資料模型異動）。
  - 沒有規則文件要改，沒有 `[@technical-writer]` task。

## 1. 後端：建立選項的設定與端點

- [x] 1.1 建立選項設定與啟動核對（決策 1；sd §元件清單「設定」「設定資料」列、§關鍵情境「退役的輸出類型不出現」；spec `task-creation`「建立選項由設定提供並在啟動時驗證」）：
  - 新增 `backend/app/modules/task/creation_options.json`，內容逐字照 sd §分層與類別 的 JSON。
  - 新增 `backend/app/modules/task/creation_options.py`：
    - 型別：`TaskCreationOptions`（`categories()`、`input_types()`、`auto_input_guess()`）、`CategoryEntry`、`InputTypeEntry`、`AutoInputGuessEntry`、`TaskCreationOptionsError`
    - 常數：`TASK_NAME_MAX_LENGTH = 100`、`DATASET_FILE_MAX_BYTES = 200 * 1024 * 1024`、`DATASET_MIN_RECORDS = 2`
    - 建構：`load(path, catalog)`、`from_data(data, catalog)`
    - 模組層常數：`TASK_CREATION_OPTIONS = TaskCreationOptions.load(CREATION_OPTIONS_FILE, OUTPUT_TYPE_CATALOG)`
    - 驗證規則：引用的 key 都在名單裡；名單每個 key 恰好歸一個大分類；每一種語言都有名稱；`selection` 只能是 `single` 或 `multiple`；`inputFieldCount` 與 `limitWithoutInputType` 是正整數；線索詞小寫、不重複、非空；key 只含小寫字母與底線。所有問題收集完才一起丟出。
  - 先寫測試 `backend/tests/unit/task/test_creation_options.py`：
    - 正式設定載入後，大分類、輸入類型、線索詞與上限都等於 api-contract 範例
    - 八個輸出類型 key 恰好各出現一次（`[03-02-S57]` 的設定那一半）
    - 各種違規各一例：引用 `legacy_type`、名單 key 沒有歸類、重複歸類、缺 `en` 名稱、`selection: "any"`、`inputFieldCount: 0`、線索詞重複或有大寫
    - 錯誤訊息列出全部問題
    - 以只有一個大分類的替身資料加替身名單建構成功
  - 驗證：`cd backend && uv run pytest tests/unit/task/test_creation_options.py`；`uv run mypy --strict app`。[@backend-developer]
- [x] 1.2 `getTaskCreationOptions` 端點（決策 1；sd §元件清單 Router、Service、Schemas 列，§關鍵情境 四張 Sequence 圖，§權限檢查點；api-contract §getTaskCreationOptions；spec `task-creation` 的五條端點 Requirement）：
  - `backend/app/modules/task/schemas.py`：加 `TaskCreationOptionsData`、`TaskCategoryOption`、`TaskCreationOutputType`、`TaskInputTypeOption`、`TaskAutoInputGuess`、`TaskCreationLimits`，以 `ResponseModel` 為底、camelCase；`selection` 用 `Literal["single", "multiple"]`。
  - 新增 `backend/app/modules/task/service/creation.py`：`TaskCreationService(options=..., catalog=...)` 與 `options(locale)`，輸出類型名稱取自 `OutputTypeCatalog.name`；依賴工廠 `get_task_creation_service`，由 `service/__init__.py` 匯出。
  - `backend/app/modules/task/router.py`：加 `get_task_creation_options`，`GET /task-creation-options`。
    - 授權依賴 `require_permission(PermissionKey.TASK_CREATE)`
    - 語言取自 `MessageCatalog.effective_locale(request.state.locale)`
    - 設 `Cache-Control: private, no-store` 與 `Vary: Accept-Language`
    - 以 `ok()` 包 envelope
    - operationId 由 `generate_operation_id` 產生，不手寫
  - 先寫測試：
    - `backend/tests/integration/task/test_task_creation_options.py`，內容與語言：「中文的建立選項」「英文的建立選項」「建立選項不帶任務列表的分組」「未宣告的參數被忽略」，含兩個回應標頭
    - `backend/tests/integration/task/test_task_creation_options_authz.py`，授權與錯誤：
      - 「平台成員與系統管理員取得建立選項」（含 Seeder 管理員）
      - 「建立新任務那一格關掉時回無權限」（關掉與缺列兩種，`message` 不含 `task.create`）
      - 「沒有登入時回需要登入」（沒有 cookie 與帳號已停用）
      - 「打開那一格後下一個請求就通過」
      - 「檢視任務列表那一格與任務角色都不影響」（以 `backend/tests/factories/tasks.py` 建一個任務並讓他當標記員）
      - 「用 GET 以外的 method 呼叫」「只接受不支援的語言」
      - 「讀權限矩陣失敗」：monkeypatch 讓矩陣讀取丟 `OperationalError`，回 `500 INTERNAL_ERROR`，不是 `403`
    - `backend/tests/integration/task/test_task_creation_options_isolation.py`：
      - 「以標記員身分讀建立選項取不到答案」：任務資料含 `gold_label`；回應序列化後不含 `gold_label`、`answer`、`groundTruth`、`isTestItem`、任務名稱或識別碼；沿用 `backend/tests/support/task_authz.py` 的 `assert_no_answer`
      - 「名單隨設定改變而不改程式」：以 `app.dependency_overrides[get_task_creation_service]` 換成替身設定
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/task/test_task_creation_options*.py -m 'not redis'`；`uv run pytest tests/unit/task/ tests/unit/test_size_limits.py`。[@backend-developer]
- [x] 1.3 依實作校正常駐文件，並重新產生 openapi.json 與前端型別，確認與 api-contract 一致：
  - `docs/diagrams/architecture/backend-modules.mdx`：§模組一覽、§預定模組與資料表歸屬 的 `task` 列；§task 開頭與分層表；§task › 03-02 新增任務：端點、授權、資料集不經後端、設定檔與載入時驗證、三個上限、Class 圖、Sequence 圖。「規劃中」改成現況，§決策紀錄 新增一列。
  - `docs/diagrams/architecture/endpoint-authorization.mdx`：§端點 的總數與 `getTaskCreationOptions` 那一列照實際，§決策紀錄 新增一列。
  - `docs/diagrams/architecture/error-codes.mdx`：§通用碼 `AUTH_REQUIRED`、`PERMISSION_DENIED` 的端點欄照實際，§決策紀錄 新增一列。
  - 在 repo 根目錄執行 `pnpm api:sync`。預期差異只有：
    - `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json` 多出 `/api/v1/task-creation-options` 的 `get`（`operationId: getTaskCreationOptions`、`tags: ["task"]`）
    - 七個新元件：`TaskCreationOptionsData`、`TaskCategoryOption`、`TaskCreationOutputType`、`TaskInputTypeOption`、`TaskAutoInputGuess`、`TaskCreationLimits`、`TaskCreationOptionsDataResponse`；`selection` 是 `enum: ["single", "multiple"]`；`401`、`403` 是 `ErrorResponse`
    - `frontend/src/api/generated/` 多出這些型別、`getTaskCreationOptions` 的 hook 與 MSW mock
    - 既有路徑與元件沒有差異

    逐一核對後提交。

  - 跑 `pnpm check:specs`、`node scripts/check-citations.mjs --strict` 與共同約定的後端全套檢查七項。[@backend-developer]

## 2. 前端共用層（2.1～2.3 可平行，2.4 在它們全部完成後跑）

- [x] 2.1 【共用層】Chip 原語（決策 8；ui-design §共用層異動 第 1 列、§響應式與 a11y「三組選擇」；spec `component-gallery`「原語宣告的 variant 集合固定」）：
  - 新增 `frontend/src/components/ui/chip.tsx`，以 `radix-ui` 的 `ToggleGroup` 為底，匯出 `chipSelectionValues = ["single", "multiple"] as const`。
    - `multiple`：容器 `role="group"`，每個 chip 是 `role="checkbox"` 加 `aria-checked`，帶方形勾選框
    - `single`：容器 `role="radiogroup"`，每個 chip 是 `role="radio"` 加 `aria-checked`，帶圓點；方向鍵移動並選取，整組只有一個 Tab 位
    - 組名以 `aria-labelledby` 連到組標題
    - 顏色照 ui-design §design token 對應「選取 chip」列
  - 先寫測試 `frontend/src/components/ui/chip.test.tsx`：
    - 「Chip 的選擇方式集合」
    - 單選組按右方向鍵選到下一個、Tab 離開整組
    - 多選組 Space 切換 `aria-checked`
    - 選中狀態不只靠顏色（勾選框或圓點的元素存在）
  - 驗證：`pnpm --filter frontend test src/components/ui/chip.test.tsx`。[@frontend-developer]
- [x] 2.2 【共用層】Progress 原語（決策 8；ui-design §共用層異動 第 2 列）：
  - 新增 `frontend/src/components/ui/progress.tsx`，以 `radix-ui` 的 `Progress` 為底：`role="progressbar"`、`aria-valuenow`、`aria-valuemin`、`aria-valuemax`，可存取名稱由呼叫端傳入；軌道 `--color-border`、填充 `--color-cta`、`--radius-full`；`prefers-reduced-motion` 時沒有過場。
  - 先寫測試 `frontend/src/components/ui/progress.test.tsx`：值 40 時 `aria-valuenow="40"`；可存取名稱是傳入的檔名。
  - 驗證：`pnpm --filter frontend test src/components/ui/progress.test.tsx`。[@frontend-developer]
- [x] 2.3 【共用層】FieldError 往下搬（決策 8；ui-design §共用層異動 第 3 列；frontend-agent-rules F5）：
  - 把 `frontend/src/features/auth/field-error.tsx` 與 `field-error.test.tsx` 搬到 `frontend/src/components/field-error.tsx` 與 `frontend/src/components/field-error.test.tsx`，行為不變，不加 `role="alert"`。
  - 改 import 位置的四個檔：`features/auth/login/login-form.tsx`、`features/auth/registration/register-form.tsx`、`features/auth/password-recovery/forgot-password-form.tsx`、`features/auth/password-recovery/set-password-form.tsx`。
  - 驗證：`pnpm --filter frontend test src/components/field-error.test.tsx src/features/auth/`，既有斷言不改，全部綠燈；`grep -rn "features/auth/field-error\|from \"\./field-error\"\|from \"\.\./field-error\"" frontend/src/features` 沒有結果。[@frontend-developer]
- [x] 2.4 【共用層】展示頁、擋下說明與設計系統對照（決策 5、8；spec `component-gallery` 三條 MODIFIED Requirement；ui-design §共用層異動 第 4、5 列）：
  - 展示頁：
    - `frontend/src/pages/dev-gallery/variant-catalog.ts`：`gallerySections` 在 Badge 之後加 `chip`、在 Skeleton · Empty 之後加 `progress`，共二十三個區塊；加 Chip 的 `selection` 集合
    - `frontend/src/pages/dev-gallery/primitive-sections.tsx`：加兩個區塊的樣本，Chip 的 `single` 與 `multiple` 各一組、Progress 一個，都用固定示意文字
  - 擋下說明：
    - `frontend/src/features/app-shell/blocked-notice-state.ts` 的 `blockedNoticeKinds` 加 `taskCreate`
    - `frontend/src/lib/i18n/locales/{zh-TW,en}/appShell.json` 的 `blocked` 加 `taskCreate`：「無權限建立任務」／`You don't have permission to create tasks.`
  - 設計系統實作對照：`design/system/MASTER.md`「規格與實作對照」、`design/system/components/chip.md` 與 `progress-bar.md` 的「程式實作」補上檔案位置與展示頁錨點（`#chip`、`#progress`）。
  - 先寫或改測試：
    - `frontend/src/pages/dev-gallery/completeness.test.tsx`、`dev-gallery-page.test.tsx`、`gallery-nav.test.tsx`：「新原語各有一個區塊」（二十三個與順序）、「Chip 與 Progress 區塊」（標頭「selection × 2」）、「目錄有指向 Chip 與 Progress 的錨點」、「開啟帶錨點的網址時目錄標示該區塊」（其餘二十二個不帶 `aria-current`）
    - `frontend/src/features/app-shell/blocked-notice.test.tsx`：帶 `taskCreate` 的 router state 時頁首下方顯示那一句，英文介面為英文
  - 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx` §元件展示頁 的原語清單，§決策紀錄 新增一列。
  - 驗證：`node scripts/check-component-reuse.mjs`；`pnpm check:specs`、`node scripts/check-citations.mjs --strict`；共同約定的前端全套檢查四項。[@frontend-developer]

## 3. 前端：第一步的純規則、資料集讀取與頁面內容 store

- [x] 3.1 資料集樣本的位元組組裝（決策 3）：
  - 新增 `frontend/src/features/task-management/task-new/dataset/dataset-samples.test-helper.ts`，匯出案例清單；每個案例有名稱、`Uint8Array` 內容與預期結果。案例：
    - `array`：整份是 5 筆物件陣列，含 `id`、`text`、`label`、`meta`
    - `nestedTwoSources`：`train` 3 筆、`test` 2 筆
    - `jsonl`：一行一筆，3 個非空行夾 1 個空白行
    - `bom`：開頭 `[0xEF, 0xBB, 0xBF]`
    - `replacementChar`：合法 UTF-8，字串值含 `[0xEF, 0xBF, 0xBD]`
    - `big5`：以位元組陣列寫死的 Big5 編碼合法 JSON
    - `noRecords`、`oneRecord`、`twoRecords`
    - `differentColumns`：`id`、`body`
    - `missingValues`：缺鍵、`null`、空字串、只有空白、空陣列、空物件、`0`、`false` 各一
    - `mixedType`
    - `cues`：`text`、`content`、`gold_label`、`answer`、`gold_entities`、`context`
    - `dialogue`：`turns` 物件陣列，含 `text`、`speaker`、`turn_id`、`reply_to`，其中一則是 `null`
    - `dialogueNoReply`
    - `longTitle`：一筆 60 字、一筆空字串

    `bom`、`replacementChar`、`big5` 用位元組陣列，其餘以 `TextEncoder` 編出。另匯出 `toFile(sample)`，回傳 `new File([bytes], name)`。

  - 新增 `e2e/shared/fixtures/task-new-datasets.ts`：
    - 以同樣的案例名稱與內容組出 `{ name, mimeType: "application/json", buffer }`，供 `setInputFiles` 使用，不經過磁碟
    - 另提供兩個函式，在暫存目錄產生指定大小的檔案、跑完刪掉：150 MB 的進度用檔，`200 * 1024 * 1024 + 1` 位元組的超限用檔
  - 先寫同目錄測試 `dataset-samples.test-helper.test.ts`：
    - `big5` 以 `TextDecoder("utf-8", { fatal: true })` 解碼會丟錯
    - `bom` 前三個位元組是 BOM
    - `replacementChar` 嚴格解碼成功，而且含 U+FFFD
  - 案例名稱以前端的 `dataset-samples.test-helper.ts` 為準，E2E 的檔案跟著它。兩個檔案各自匯出一個 `caseNames` 常數陣列；新增 `e2e/static/task-new-datasets.test.mjs`，以文字讀出兩個檔案的 `caseNames` 字面，斷言兩邊的名稱集合相同。用文字比對，是因為 e2e 與 frontend 是不同的 package，不能互相 import；這支測試由 `pnpm --filter e2e test:static` 執行。
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/dataset/dataset-samples.test-helper.test.ts`；`pnpm --filter e2e test:static` 通過（`shared/fixtures/` 底下只有 `.ts`，`task-new-datasets.test.mjs` 的名稱集合一致）。[@frontend-developer]
- [x] 3.2 資料列來源與欄位剖析（決策 2；sd §前端檢查的順序與規則 第 1–3 條；spec `task-creation`「資料列來源」「欄位預覽」「欄位用途與缺值回饋」「資料集至少要 2 筆」）：
  - 新增 `frontend/src/features/task-management/task-new/dataset/record-source.ts`：
    - 嚴格解碼與去 BOM
    - 整份 JSON 失敗時改一行一筆
    - 找出候選陣列（含多層），附位置與筆數，選最合適的
    - 依指定來源取紀錄，取不出回 `null`
    - 追加檔的來源與欄位集合比對
    - 預覽的三段退路
  - 新增 `frontend/src/features/task-management/task-new/dataset/field-profile.ts`：
    - 欄位聯集
    - 型別摘要（字串、數字、布林、陣列、物件、混合、全空）
    - 缺值判斷照 Q13
    - 用途回饋需要的筆數與前 3 筆的 `id` 或列號
    - 輸出的預標記覆蓋率
  - 先寫測試 `record-source.test.ts`、`field-profile.test.ts`（同目錄），以 3.1 的 `dataset-samples.test-helper.ts` 組出的位元組餵入，不讀檔案：
    - `[03-02-S11]`、`[03-02-S15]`、`[03-02-S16]`、`[03-02-S17]` 的偵測那一半
    - `[03-02-S20]`、`[03-02-S30]`、`[03-02-S31]`、`[03-02-S32]` 的計算那一半
    - 「帶 BOM 或含替代字元的 UTF-8 照常接受」與 `big5` 被判為編碼錯誤
    - 追加 `differentColumns` 判為欄位不同
    - 換到 `test` 時指名取不出紀錄的檔案
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/dataset/`。[@frontend-developer]
  - 實作備註：
    - 候選陣列只在陣列長度為 1 時往下找包在裡面的清單（原型是 ≤3）。理由：3 筆的對話串資料會把 `[0].turns` 誤當成第二個候選。
    - 追加的檔案在目前的資料列來源下取不出紀錄時，也以「欄位不一致：「{檔名}」…」擋下。理由：追加檔只有這一句文案（system-analysis 決議 2），「取不出紀錄」那句只用於換來源。
  - 實作備註（Codex 審查 714ed48b 後修改）：Worker 不再回傳解析後的檔案，改回傳精簡結果 `FileSummary`：所有候選資料列來源與筆數、被摘要的來源，以及該來源的 `SourceSummary`（欄位聯集、各欄型別、有值與缺值筆數、每欄最多 50 筆缺值的 `id` 或列號、前 50 筆的參照、含物件陣列的欄位、前 20 筆樣本）。頁面只保留 `File` 與這些摘要，以 `mergeSummaries` 合併多檔，列號依檔案順序接續。逐行解析不再拆出整份行陣列。理由：原本 Worker 的位元組副本、整段文字、根節點經 `postMessage` 複製到主執行緒、主執行緒再合併與剖析，兩個約 150 MB 的檔案就讓主執行緒堆積到約 386 MB。
  - 實作備註（Codex 再審 d92b92be 後修改）：摘要不再帶前 20 筆紀錄，改帶 Worker 依用途算好的有界檢視（`dataset/record-views.ts`）：表格的前 2 列，每格是顯示字串（上限 2,000 字）與滑過時的原始 JSON（上限 600 字，附 `truncated`）；清單標題的前 3 列，每欄是指定欄位的標題（40 字規則）、自動模式取用的文字與對話串各子欄位串接的文字（各上限 2,000 字）以及 `id` 文字；對話串偵測的前 20 列只帶結構（子欄位名稱與其值的性質，每欄最多 100 個子欄位，名稱超過 200 字的不列）。紀錄參照的 `id` 上限 200 字。頁面狀態不再持有任何 `DatasetRecord`。理由：一筆極大的第一筆紀錄原本會整筆複製到主執行緒（50,000,000 字的欄位讓主執行緒堆積到 148 MB）。
  - 實作備註（Codex 第五輪審查後修改，總量上限）：一個檔案的摘要另有總量上限 4,000,000（字元數加元素數：字串算長度，數字、布林、null 算 1，陣列與物件算 1 加上內容，物件的鍵另算長度）。Worker 依固定順序放進上限，每一步放到第一個放不下的就停：① 必要部分（欄位剖析、缺值參照、含物件陣列的欄位、表格 2 列），放不下就整個檔案顯示為讀不了；② 清單標題各列但不含自動模式的文字（`id` 與每欄指定欄位的標題），整列依序；③ 對話串偵測各列，整列依序；④ 清單標題的自動文字（同一格的 `text` 與 `turns` 一起），依列再依欄，某一格放不下，該格與其後各格都留空。主執行緒以同一上限驗證，超過就拒收。表格儲存格顯示字串的上限同時從 2,000 降為 200 字（儲存格只顯示截斷的一行，滑過看原始 JSON），讓 1,000 欄的寬資料集仍放得進必要部分。
  - 實作備註（Codex 第六輪審查後修改）：總量上限涵蓋整個 `FileSummary`，不只 `source`：Worker 先扣掉候選資料列來源與 `sourcePath` 的份量，剩下的才給 `source` 依上述順序填入；候選來源加上必要部分放不下時，檔案顯示為讀不了。主執行緒也以整個 `FileSummary` 的份量驗證。
- [x] 3.3 自動猜測、清單標題與對話串偵測（決策 2；spec `task-creation`「自動猜測只指定輸入」「清單標題」「對話串欄位」）：
  - 新增 `frontend/src/features/task-management/task-new/dataset/auto-input-guess.ts`：線索詞與上限取自建立選項，只猜輸入，不覆寫已指定的欄位。
  - 新增 `frontend/src/features/task-management/task-new/field-preview/list-title.ts`：選項過濾、自動標題、40 字截斷與「（空白）」、失效判斷與 `id` 例外。
  - 新增 `frontend/src/features/task-management/task-new/field-preview/dialogue-detect.ts`：提議條件、預填三個對應、回覆對象候選但不預填、失效時重新偵測、回覆對象失效只清它。「只適用單一項目」以目前輸入類型的 `inputFieldCount === 1` 判斷，不比對輸入類型的 key。
  - 先寫同目錄測試：
    - `[03-02-S21]`、`[03-02-S22]`、`[03-02-S23]`、`[03-02-S33]`、`[03-02-S34]` 的規則那一半，含 `cues` 案例的 `gold_label`、`answer`、`gold_entities` 一律「不使用」；「選了項目對時補猜沒指定過的欄位」「改回單一項目時不收回輸入」「手動改成不使用的欄位不再被猜」的規則那一半
    - `[03-02-S38]`、`[03-02-S40]`、`[03-02-S41]`、`[03-02-S43]` 的規則那一半、「選定欄位的標題截斷與空白」
    - `[03-02-S44]`、`[03-02-S45]`、`[03-02-S46]`、`[03-02-S48]`、`[03-02-S50]` 的規則那一半、「項目對不提議對話串」（替身建立選項把項目對的 key 改成 `pair_x`、`inputFieldCount` 仍是 2，照樣不提議）
    - 「回覆對象留空就是根發言」的第一步那一半：`null` 不算缺值、對應保留
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/`。[@frontend-developer]
  - 實作備註：
    - 對話串預填的欄名提示詞（文字、發言者、發言編號）寫在 `dialogue-detect.ts`，照抄原型 `task-config.engine.js` 的 `DIALOGUE_FIELD_NAME_HINTS`。理由：建立選項沒有這份清單，規格只說欄名決定預填什麼；它們不是任務類型，不屬 Hard Rule 5。
    - 還沒選輸入類型時照樣提議對話串，選了 `inputFieldCount !== 1` 的類型才不提議。理由：比照原型預設單一項目，也和還沒選時猜測上限為 1 一致。
    - 對話串只看前 20 筆判斷（規格「前幾筆」）。理由：取足以看出形狀的樣本，又不必走訪 200 MB 的全部紀錄。
- [x] 3.4 六個條件與說明的先後（決策 7；ui-design §頁首說明與欄位下方的說明；Q18、Q22）：
  - 新增 `frontend/src/features/task-management/task-new/step-one-conditions.ts`，回傳 `canProceed`、頁首要列的第一個資料條件與各欄位下方的說明鍵與參數。
  - 輸入類型名稱以建立選項的 `name` 代入。
  - 有檔案在讀取、或沒有讀完的檔案時，不回傳任何資料條件。
  - 先寫測試 `step-one-conditions.test.ts`：
    - 六個條件逐一不成立時 `canProceed` 為假
    - 名稱空白與沒選輸出類型不產生任何說明（`[03-02-S06]`、`[03-02-S07]` 的規則那一半）
    - 頁首順序：輸入類型 → 找不到資料列 → 少於 2 筆 → 數量 → 表格順序第一個缺值欄位
    - 讀取中不回傳說明
    - 被擋下的檔案不進頁首
    - `[03-02-S24]`、`[03-02-S25]`、`[03-02-S179]`、`[03-02-S180]` 的規則那一半
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/step-one-conditions.test.ts`。[@frontend-developer]
- [x] 3.5 Web Worker 與用戶端（決策 2；ui-design §Web Worker 的讀取狀態；Q14）：
  - 新增 `frontend/src/features/task-management/task-new/dataset/dataset-worker.ts`：
    - 以 `File.stream()` 分段讀取並回報進度
    - 嚴格解碼後呼叫 3.2 的規則
    - 回傳紀錄與剖析，不回傳整段文字
  - 新增 `frontend/src/features/task-management/task-new/dataset/dataset-worker-client.ts`：
    - 每檔一個 Worker，建立方式固定為 `new Worker(new URL("./dataset-worker.ts", import.meta.url), { type: "module" })`；依選取順序排隊，讀完就 `terminate()`
    - 讀檔之前在主執行緒以 `limits.datasetFileMaxBytes` 擋大小、以副檔名擋格式
    - `cancel(fileId)` 終止並不產生說明
    - Worker 的 `error` 與 `messageerror` 轉成「無法讀取」
    - Worker 工廠可注入，Vitest 用同步替身
  - 先寫測試 `dataset-worker-client.test.ts`：
    - 依序處理，第二個檔案等第一個完成
    - 超過上限的檔案沒有建立 Worker
    - 取消後排隊的下一個照常處理
    - 替身丟錯時回報無法讀取
    - 進度事件依序遞增
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/dataset/`。Worker 的建置輸出在 5.3 檢查。[@frontend-developer]
  - 實作備註（Codex 審查 714ed48b 後修改）：Worker 的請求改為 `{ kind: "summarize", file, append, sourcePath }` 或 `{ kind: "preview", file, sourcePath }`，回覆為 `progress`、`analyzing`、`{ type: "result", outcome }`（`outcome` 帶 `FileSummary`，不帶根節點）或 `{ type: "preview", text }`。用戶端的工作分 `read`（第一次讀，含追加比對）、`summarize`（換資料列來源時以新的 Worker 重讀該檔）與 `preview`（摘要裡沒有可顯示的紀錄時重讀），仍逐一排隊、答完就 `terminate()`。讀取改以串流 `TextDecoder`（`fatal: true`、`stream: true`）邊讀邊解碼，不保留分段也不拼接位元組；BOM 與嚴格 UTF-8 行為不變。design.md 決策 2 需要 planner 同步。
  - 實作備註（Codex 再審 d92b92be 後修改）：每個工作有編號，送給 Worker 作為 `requestId`，Worker 的每則訊息都帶回；編號不符的訊息當作讀不了。`enqueue` 回傳 `{ jobId }` 或 `{ blocked }`，新增 `cancelJob(jobId)`：執行中的就終止它的 Worker，排隊中的就移出佇列，兩者都不再回報。預覽工作帶頁碼 `page`，Worker 回 `{ type: "preview", requestId, page: { text, index, count } | null }`。
  - 實作備註（Codex 再審 d92b92be 後修改，訊息驗證）：Worker 的訊息改為精確結構驗證：每個物件只能有規定的鍵，多一個就拒收；清單與字串都有上限（資料列來源最多 100 個，Worker 只送分數最高的 100 個；欄位最多 1,000 個，欄名與路徑每段最多 1,000 字，路徑最多 16 段；缺值參照最多 50 筆；表格 2 列、清單標題 3 列、偵測 20 列；預覽每頁最多 1,000,000 字）。結束訊息依工作種類限定：預覽工作只收 `preview`，讀取與摘要只收 `result`，其餘一律當作讀不了。超過 1,000 欄的資料集因此顯示為讀不了，這是實作上限。
- [x] 3.6 頁面內容 store（決策 4；ui-design §狀態管理）：
  - 新增 `frontend/src/features/task-management/task-new/task-new-draft-store.ts`：
    - 外部 store，內容照 ui-design §狀態管理「跨掛載的頁面內容」列
    - 提供 `isTaskNewDirty()`、`clearTaskNewDraft()`（含終止所有 Worker）、`resetTaskNewDraft()`
    - 移除檔案時重新偵測、重設用途；「已取消對話串提議」旗標不清
    - 換來源時各來源的用途各自保存
    - 自動猜測的時點照決策 4：重新上傳（清單是空的時候上傳）或移除任一檔案就重設並猜、第一次換到某個來源時猜、選擇或改變輸入類型時只對沒指定過的欄位補猜、追加相容檔案不重設也不猜；每個來源記一份「指定過的欄位」
    - 不碰任何瀏覽器儲存
  - `frontend/src/features/task-management/index.ts` 匯出 `clearTaskNewDraft`、`isTaskNewDirty`。
  - 先寫測試 `task-new-draft-store.test.ts`：
    - 「改過東西才回報未儲存」的判斷那一半：填一字再刪掉不算；被擋下的檔案說明不算
    - `[03-02-S36]`、`[03-02-S37]`、`[03-02-S49]` 的狀態那一半
    - 「移除其中一個檔案也重設用途」「追加相容的檔案不重設用途」「選了項目對時補猜沒指定過的欄位」「改回單一項目時不收回輸入」「手動改成不使用的欄位不再被猜」
    - 清除後回到空白，Worker 替身被終止
    - 以 spy 確認 `sessionStorage`、`localStorage`、`indexedDB` 都沒有被呼叫
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/`；共同約定的前端全套檢查四項。[@frontend-developer]
  - 實作備註：取消讀取中或排隊中的檔案不重設欄位用途，只有移除已讀完的檔案才重設並重猜。理由：讀取中的檔案還沒加進資料集，重設會白白丟掉建立者已指定的用途。

## 4. 前端：新增任務的畫面（第一步與第二步骨架）

本組依賴第 1 組產生的前端型別、第 2 組的 Chip、Progress 與 FieldError，以及第 3 組的規則。

- [x] 4.1 語言檔與建立選項的讀取（決策 9、10；spec `frontend-i18n`「介面文字只取自語言檔」；ui-design §文案、§資料來源）：
  - 新增 `frontend/src/lib/i18n/locales/{zh-TW,en}/taskNew.json`，逐字照 ui-design §文案 三張表，加 SA 文案提案表的字句與 Q15 的檔名前綴；輸入欄位數量的說明只有一個樣板「輸入類型是「{name}」，請恰好指定 {count} 個輸入欄位（目前 {n} 個）」（英文照 ui-design），不分單一項目與項目對兩句；不放大分類、輸入類型、輸出類型的名稱。
  - `frontend/src/lib/i18n/index.ts` 啟動時載入 `taskNew`，模組說明改成十一組。
  - 新增 `frontend/src/features/task-management/task-new/use-task-creation-options.ts`：包生成的 `useGetTaskCreationOptions`；快取鍵帶語言；`staleTime: 0`、`refetchOnMount: "always"`；換語言用前一份當佔位；以 `isAccessLoss` 分出無權限。
  - 先寫測試：
    - `frontend/src/lib/i18n/index.test.ts`：加「新增任務的語言檔啟動時就在」
    - `frontend/src/lib/i18n/locales.test.ts`：鍵集一致涵蓋十一組
    - `use-task-creation-options.test.tsx`：每次掛載都送請求、`403` 回報無權限、換語言時舊名稱留到新的回來
  - 驗證：`pnpm --filter frontend test src/lib/i18n/ src/features/task-management/task-new/`。[@frontend-developer]
  - 實作備註：上傳區說明的「200 MB」與「至少要 2 筆」照規格文案寫成固定字，不由 `limits` 組字；`limits-copy.test.ts` 讀後端 `creation_options.py` 的 `DATASET_FILE_MAX_BYTES`、`DATASET_MIN_RECORDS`（`getTaskCreationOptions` 回傳的 `limits` 即取自它們），兩者與文案不符時測試失敗，避免各自漂移。
- [x] 4.2 頁首、進度指示、骨架、載入失敗、操作列、第二步骨架與任務名稱（ui-design §元件樹、§操作列、§第二步骨架、§任務名稱、§畫面狀態；Q17）：
  - 在 `frontend/src/features/task-management/task-new/` 新增：`task-new-header.tsx`、`step-indicator.tsx`、`task-new-skeleton.tsx`、`task-new-load-error.tsx`、`wizard-action-bar.tsx`、`step-two-skeleton.tsx`、`basic-info-card.tsx`、`task-name-field.tsx`。
  - 「下一步」不能點時用原生 `disabled`；換步時焦點移到新卡片標題。
  - 先寫同目錄測試 `task-new-steps.test.tsx`：
    - `[03-02-S01]`、`[03-02-S02]` 的畫面那一半
    - 「不能點的下一步用鍵盤也按不到」
    - `[03-02-S04]`、`[03-02-S05]` 的元件那一半
    - 「建立選項回來之前只有骨架」
    - 「第一次到達時讀取失敗」（重試中按鈕停用）
    - 「任務名稱空白時不能前進」（沒有紅字）
    - 「任務名稱最多 100 字」
    - 「名稱和既有任務相同也能前進」
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/task-new-steps.test.tsx`。[@frontend-developer]
  - 實作備註（TDD 未照做）：本 task 的八個元件先寫了實作，`task-new-steps.test.tsx` 是之後補上的，沒有先確認紅燈；測試內容照本 task 列的項目。
- [x] 4.3 上傳、檔案列、擋下說明與單檔預覽（ui-design §上傳資料集、§Web Worker 的讀取狀態、§單檔預覽視窗；Q14、Q15）：
  - 在 `frontend/src/features/task-management/task-new/dataset/` 新增：`dataset-field.tsx`、`dataset-drop-zone.tsx`、`dataset-file-row.tsx`（Progress 來自 2.2；300 毫秒內讀完不畫）、`dataset-rejections.tsx`（FieldError 來自 2.3）、`dataset-preview-dialog.tsx`。
  - 先寫同目錄測試 `dataset-field.test.tsx`，Worker 用替身：
    - `[03-02-S08]`、`[03-02-S09]`、`[03-02-S10]`、`[03-02-S12]`、`[03-02-S13]`、`[03-02-S14]`、`[03-02-S18]`、`[03-02-S181]` 的畫面那一半
    - 「點檔案列本身也開預覽」「取不出紀錄時退回原始根節點」
    - 「讀取中顯示進度」「讀取中按移除就取消」「讀取意外失敗」
    - 「擋下的說明在下一次選取檔案時換掉」
    - 「多個檔案合成一個資料集」
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/dataset/`。[@frontend-developer]
  - 實作備註（TDD 未照做）：`dataset-samples.test-helper.test.ts` 與本 task 的元件同樣是先寫實作、後補測試；`dataset-field.test.tsx` 起的測試改為先寫，但與實作在同一輪一起跑，沒有單獨確認紅燈。
  - 實作備註（Codex 再審 d92b92be 後修改）：單檔預覽依規格顯示第一筆紀錄的完整原始 JSON，不再截在 200,000 字。Worker 每次重讀檔案、把該筆紀錄序列化，回傳第 k 頁（每頁 1,000,000 字，頁界不切開代理對）；視窗捲到接近底部時以 `IntersectionObserver` 載入下一頁，鍵盤使用者用「載入更多」，可以一路讀到最後一個字，頁面只保留已載入的頁。關閉視窗會以 `cancelJob` 停掉等待中的頁，重開後舊的回覆一律忽略。表格儲存格滑過時的原始 JSON 上限 600 字，超過的結尾加「…」與「完整內容請開預覽」（clarification Q20，實作上限，在授權下決定）；「載入更多」與該提示的中英文字串是新增文案。
  - 實作備註（Codex 再審 d92b92be 後修改，無障礙）：檔案列只有檔名是按鈕（開預覽），大小、進度條與狀態文字移到按鈕外。讀取狀態另以 `aria-live="polite"` 的隱藏區域報讀「{檔名} 讀取中 {p}%」或「{檔名} 分析中…」：進度條出現時報一次，之後只在進度跨進下一個四分之一或開始分析時再報，避免報讀過於頻繁。
  - 實作備註（Codex 第三輪審查 a8834265 後修改）：預覽分頁改為依序切：第 k 頁是 `[上一頁結尾, min(上一頁結尾 + 1,000,000, 長度))`，結尾會切開代理對時往前退一個字。原本是把頁首往前退，頁尾沒退時那一頁會有 1,000,001 字而被訊息驗證拒收，使用者讀不到結尾。
- [x] 4.4 欄位預覽、清單標題與對話串（ui-design §欄位預覽區、§元件樹 `FieldPreview` 以下）：
  - 在 `frontend/src/features/task-management/task-new/field-preview/` 新增：`field-preview.tsx`、`record-source-bar.tsx`、`field-preview-table.tsx`、`field-role-note.tsx`、`list-title-preview.tsx`、`dialogue-fields.tsx`。
  - 輸入欄位數量的說明用 `components/field-error.tsx`。
  - 「標記清單預覽」與對話串在表格下方，清單標題下拉在資料列來源列（Q1）。
  - 先寫同目錄測試 `field-preview.test.tsx` 與 `list-title-dialogue.test.tsx`：
    - `[03-02-S15]`、`[03-02-S16]`、`[03-02-S17]`、`[03-02-S19]`、`[03-02-S20]` 的畫面那一半
    - `[03-02-S21]`～`[03-02-S23]`、`[03-02-S26]`～`[03-02-S31]`、`[03-02-S32]`～`[03-02-S43]` 的畫面那一半（`[03-02-S30]` 全部是 `0` 與另一次全部是 `false` 都是綠色確認；`[03-02-S31]` 全部是空陣列的欄位指定為輸入後顯示缺值錯誤並擋下）
    - `[03-02-S44]`～`[03-02-S50]` 的畫面那一半
    - 「換來源後取不出紀錄的檔案被指名」
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/field-preview/`。[@frontend-developer]
  - 實作備註（Codex 再審 d92b92be 後修改）：表格、清單標題預覽與對話串偵測改讀 3.2 的有界檢視，不再讀紀錄；自動模式的清單標題文字上限 2,000 字（原本不截），這是實作上限。
- [x] 4.5 三組選擇與頁首說明（ui-design §三組選擇、§頁首說明與欄位下方的說明；E1、E2、E9、E10）：
  - 新增 `frontend/src/features/task-management/task-new/output-selection/output-selection.tsx`：三組都用 2.1 的 Chip，名稱只取自建立選項，選取狀態以 key 保存。
  - 新增 `frontend/src/features/task-management/task-new/step-one-blocker-banner.tsx`：Alert error、`aria-live="polite"`。
  - 先寫同目錄測試 `output-selection.test.tsx` 與 `step-one-blocker-banner.test.tsx`：
    - `[03-02-S51]`～`[03-02-S60]`、`[03-02-S184]`
    - 「選項目對時大分類與輸出類型不變」「輸入類型互斥」
    - 「剛進頁時沒有任何說明」「多個條件沒過時頁首只列第一個」「被擋下的檔案不進頁首」「沒選輸出類型時不能前進」
    - `[03-02-S24]`、`[03-02-S25]`、`[03-02-S179]`、`[03-02-S180]` 的畫面那一半
    - 以 MSW 把「分類」的英文名回成 `CANARY Category` 時顯示 `CANARY Category`
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/output-selection/ src/features/task-management/task-new/step-one-blocker-banner.test.tsx`。[@frontend-developer]
- [x] 4.6 組裝 `TaskNewView` 與離開確認對話：
  - 新增 `frontend/src/features/task-management/task-new/task-new-view.tsx`（組合 4.2～4.5 與 store）與 `leave-confirm-dialog.tsx`（ui-design §離開確認視窗）。
  - `features/task-management/index.ts` 匯出 `TaskNewView`、`useTaskNew`。
  - 先寫測試 `task-new-view.test.tsx`：
    - `[03-02-S04]`、`[03-02-S05]` 的整頁那一半：走完第一步、進第二步骨架、回上一步，名稱、檔案列、用途、清單標題、對話串與三組選擇都在
    - 「選繼續編輯留在原處」的對話框那一半：焦點、`Esc`、點外面
  - 驗證：`pnpm --filter frontend test src/features/task-management/`；共同約定的前端全套檢查四項。[@frontend-developer]

## 5. 前端：頁面、路由與工作頁籤

- [x] 5.1 頁面、路由與失權（決策 5、10；ui-design §頁面與路由、§工作頁籤的行為、§畫面狀態「無權限」）：
  - 新增 `frontend/src/pages/task-management-task-new/index.ts`、`task-new-page.tsx`、`use-task-new-tab-marks.ts`（照 `pages/task-management-task-list/use-task-list-tab-marks.ts`）。
  - 頁面設定瀏覽器標題「Label Suite — 新增任務」。失權時畫 `components/blocked-screen.tsx`：kind `denied`，字面與「回任務列表」由頁面傳入（Q16）。
  - `frontend/src/app/router.tsx`【共用層】以 lazy import 註冊 `/task-management/task-new`，`handle` 照 ui-design §路由 handle。
  - 先寫測試：
    - `frontend/src/app/task-new-page.test.tsx`：「四個步驟依序顯示」（側欄目前位置是「任務管理」）、「新增任務的瀏覽器標題」
    - `frontend/src/app/task-new-page.blocked.test.tsx`：
      - 「沒有權限的人進不來」「角色設定關掉建立新任務那一格的系統管理員也進不來」「英文介面被帶回任務列表的說明」「重新整理後說明不再出現」
      - 「切回時沒有權限」「切回已載入過的頁籤時發現失去權限」「點回任務列表」「切回時讀取失敗仍保留內容」
      - 「邊界：被權限矩陣帶回的那一頁也擋下他」的畫面那一半：MSW 讓兩個端點都回 `403`，落在儀表板，只有「無權限檢視任務列表」
    - `frontend/src/app/router.test.tsx`：以 `vi.stubEnv("DEV", false)` 呼叫 `createAppRouter()`，斷言 `/task-management/task-new` 對到新增任務的路由、`handle` 正確（spec `frontend-routing`「正式建置含新增任務」的路由那一半）
  - 驗證：`pnpm --filter frontend test src/app/`。[@frontend-developer]
- [x] 5.2 【共用層】未儲存回報、「取消」與關閉頁籤的確認、清除訂閱（決策 4、6；Q12；spec `task-creation`「新增任務是只能開一個且會回報未儲存的工作頁籤」「取消與關閉頁籤共用離開確認」「新增任務的內容只在記憶體並在離開時清掉」）：
  - 新增 `frontend/src/pages/task-management-task-new/use-task-new-unsaved.ts`：
    - `reportUnsaved` 跟著 `isTaskNewDirty()`
    - `registerUnsavedConfirm` 登記開 `LeaveConfirmDialog` 的確認函式
    - 「取消」走同一個確認：確認後 `clearTaskNewDraft()` → `removeTab` → 以 `replace` 前往 `TASK_LIST_HREF`
  - `frontend/src/app/app-root.tsx`：加一個一般 effect，訂閱 `subscribeWorkspaceTabs`、卸載時取消訂閱，緊鄰既有的登入狀態結束時 `clearWorkspaceTabs()`；清單裡沒有 `taskNew` 頁籤時呼叫 `clearTaskNewDraft()`（決策 4、ui-design §狀態管理「清除時機」）。
  - 先寫測試 `frontend/src/app/task-new-page.tabs.test.tsx`：
    - `[03-02-S61]`、`[03-02-S62]`、`[03-02-S65]`
    - 「選繼續編輯留在原處」（第二步骨架上取消）
    - 「關閉頁籤也會先確認」（先切過去、是本頁對話不是原生提示）
    - 「什麼都沒填就關閉新增任務的頁籤」「失權的頁籤關掉時不確認」
    - 「新增任務只能開一個」（`[07-02-S08]` 的元件那一半）、「再點新增任務切回既有頁籤」「點側欄切頁籤不跳確認」「改過東西才回報未儲存」「切回時讀取中的檔案照實際進度顯示」
    - 「從別的地方進來就從空白開始」「登出後下一位看不到上一位的內容」「頁籤保存的資料不含資料集內容」
    - 「切到別的頁籤後仍記得未儲存」「有未儲存變更的頁籤不被淘汰」「達上限時淘汰最久沒用的」「全部關閉跳過未儲存的」的元件那一半
  - 驗證：`pnpm --filter frontend test src/app/ src/features/task-management/`。[@frontend-developer]
- [x] 5.3 依實作校正常駐文件並跑前端整組檢查：
  - 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`：
    - §路由 開頭一段、表格的 `/task-management/task-new` 列與 `/task-management/task-list` 列的 `taskCreate`
    - §頁面與功能元件 的 `TaskNewPage` 列
    - §已知限制 兩列
    - `AppRoot` 列補上清除新增任務內容的訂閱（5.2 加在 `app-root.tsx` 的 effect）
    - 「規劃中」改成現況，§決策紀錄 新增一列
  - 跑 `pnpm check:specs`、`node scripts/check-citations.mjs --strict`；共同約定的前端全套檢查四項。
  - 前端契約漂移沒有差異：`pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated && test -z "$(git status --porcelain -- frontend/src/api/generated)"`。
  - Worker 的建置輸出：`pnpm --filter frontend build` 後，`frontend/dist/assets/` 有一支由 `dataset-worker.ts` 產生的獨立 `.js` 檔，主程式以同源的相對路徑建立它；`grep -rn "new Worker(\"data:\|new Worker(\"blob:\|URL.createObjectURL" frontend/dist` 與 `frontend/src` 都沒有建立 Worker 的結果（`frontend/nginx.conf` 的 CSP 沒有 `worker-src`，會退回 `script-src`）。
  - `grep -rn "單一項目\|項目對\|single_item\|item_pair\|classification\|Single item\|Item pair" frontend/src --include='*.ts' --include='*.tsx' --include='*.json' | grep -v '\.test\.' | grep -v '\.test-helper\.' | grep -v 'api/generated'` 沒有結果（spec `frontend-i18n`「大分類與輸入類型的名稱不在前端語言檔」）。[@frontend-developer]
  - 實作備註：英文任務名稱提示改為 `Example: News headline sentiment labeling`，與 ui-design §文案「任務名稱與上傳」表的英文（`Example: News headline sentiment classification`）不同。理由：規格只逐字定中文，英文是本單提案（決議 3），原句含 `classification` 會讓上面的字面 grep 失敗。ui-design 那一列已同步為 `labeling`（8aa73bb0）。

## 6. E2E：真實路由的旅程與移交驗收

- [x] 6.1 新增任務旅程：新增 `e2e/task-management/task-new.spec.ts`。真前後端、真瀏覽器、真 Worker；帳號以 `e2e/shared/accounts.ts` 建立，經真登入頁登入；矩陣以真實的角色設定 API 關格（比照 `e2e/admin/role-settings.spec.ts`）；資料集用 3.1 的 `e2e/shared/fixtures/task-new-datasets.ts` 以 `setInputFiles({ name, mimeType, buffer })` 上傳；150 MB 與超限檔在執行時於暫存目錄產生，跑完刪掉。涵蓋：
  - `[03-01-S54]`：手機寬度 390 點「新增任務」後到達新增任務頁，顯示主標題與停在「基本資料」的進度指示
  - `[03-02-S01]`、`[03-02-S03]`（真矩陣）
  - `[07-03-S10]`：真矩陣關掉 `task.create` 與 `task.list.view`，直接開新增任務，落在儀表板且只有「無權限檢視任務列表」
  - `[03-02-S05]`、`[03-02-S04]` 的整條旅程
  - `[03-02-S10]`、`[03-02-S11]`、`[03-02-S12]`、`[03-02-S181]` 的真檔案上傳
  - 「讀取中顯示進度」（150 MB 檔）
  - 「走完第一步與回上一步都不送出資料集」：記錄所有請求，斷言沒有帶資料集內容的請求，任務數不變
  - ui-design §版面與控制項對照 每一區塊在 1470 與 390 的每一條預期，標題不加 Scenario 前綴

  驗證：`E2E_BASE_URL=http://localhost:5759 E2E_API_URL=http://localhost:8759 pnpm --filter e2e test task-management/task-new.spec.ts` 與 `pnpm --filter e2e test:static`。[@frontend-developer]
  - 實作備註：以真矩陣關格的旅程（`[03-02-S03]`、「重新整理後說明不再出現」、`[07-03-S10]`，以及 6.2 的 `[07-02-S26]`、`[07-02-S28]`、「點回任務列表」）放在 `e2e/task-management/task-new-matrix.spec.ts`，列入 `playwright.config.ts` 的 matrix-exclusive project，並把該 project 設成 `workers: 1`。理由：關掉平台成員的「建立新任務」與「檢視任務列表」會讓 chromium project 裡同時跑的任務列表旅程失敗，而與 `task-list-matrix.spec.ts` 同時跑又會互相改到對方要開著的格子。

- [x] 6.2 新增任務的工作頁籤旅程（#725 移交）：新增 `e2e/task-management/task-new-tabs.spec.ts`，以 `/task-management/task-new` 真實路由驗證：
  - 開啟：在目前頁籤右邊新開
  - 去重：`[07-02-S08]`，從任務列表與網址各開一次，頁籤列只有一個新增任務
  - 切回還原：填名稱、上傳、指定用途、選三組後點側欄「儀表板」不跳確認，切回時都在、沒有骨架
  - 失權顯示：`[07-02-S26]`、`[07-02-S28]` 的新增任務那一項，以真矩陣關格
  - 取消與關閉的確認：`[03-02-S61]`、`[03-02-S62]`、`[03-02-S65]`、「關閉頁籤也會先確認」、「什麼都沒填就關閉新增任務的頁籤」
  - 「切到別的頁籤後仍記得未儲存」：填了名稱後切到儀表板，新增任務頁籤仍標示未儲存，從儀表板點它的關閉按鈕會先切過去再問
  - 達上限時的淘汰：`[07-02-S13]` 的新增任務那一項（開滿 8 個、最久沒用的是有輸入的新增任務，開第 9 個時它保留、內容不變）；`[07-02-S11]` 的新增任務那一項（最久沒用的是沒填的新增任務，開第 9 個時它被淘汰，再開是空白的第一步）
  - 全部關閉：`[07-02-S35]` 的新增任務那一項（有輸入的新增任務被跳過、沒輸入的被關掉）
  - 登出清除：「登出後下一位看不到上一位的內容」
  - 「頁籤保存的資料不含資料集內容」：讀取 `sessionStorage`、`localStorage` 與 IndexedDB
  - 英文介面頁籤名稱 `New Task`（`07-02-S65` 的新增任務那一項，不標 ID）

  驗證：`E2E_BASE_URL=http://localhost:5759 E2E_API_URL=http://localhost:8759 pnpm --filter e2e test task-management/task-new-tabs.spec.ts`。[@frontend-developer]

- [x] 6.3 ledger 的 `owner`：
  - 只為兩層都標了同一個 ID 的情形在 `scenario-ledger.json` 加 `owner`（例如 `07-02-S08`、`03-02-S01`、`S03`、`S04`、`S05`、`S10`、`S11`、`S12`、`S181`，以實際標註為準）。
  - 指向 #759 的 `03-01-S54` 與 `07-03-S10` 兩筆 `partial` 不在這裡動，由 `ops` 在歸檔時刪除；S47 移交 #760 的 `partial` 由 acceptance-verifier 加入（見 Workflow follow-up）。
  - 驗證：`node scripts/check-scenario-coverage.mjs --check-input` 通過；`pnpm check:scenarios --page 03-02,03-01,07-02,07-03 --kind NO_OWNER,OWNER_UNTAGGED,OWNER_NOT_NEEDED,MALFORMED,UNKNOWN_ID` 回報 0 個 finding。[@frontend-developer]

## 7. 整合檢查

本組只做跨組的整合檢查，不補前面各組欠的測試或文件。

- [x] 7.1 後端整體：
  - 兩種資料庫各跑 `cd backend && uv run pytest -m 'not redis'`，回報 pytest 摘要與 skipped 數量；PostgreSQL 回合 0 skipped。
  - `uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app && uv run lint-imports`。
  - 後端契約漂移檢查沒有差異。
  - `git diff --stat origin/main -- backend/app/core backend/alembic` 沒有任何檔案。[@backend-developer]
- [x] 7.2 前端與 E2E 整體：
  - 前端全套檢查四項與前端契約漂移檢查。
  - `E2E_BASE_URL=http://localhost:5759 E2E_API_URL=http://localhost:8759 pnpm --filter e2e test` 的全套旅程（含既有的 `e2e/app-shell/workspace-tabs.spec.ts` 與 `e2e/task-management/task-list*.spec.ts`）522 個中通過 521 個。唯一的失敗是本單沒有改動的儀表板旅程 `e2e/dashboard/dashboard.spec.ts:639` 的鍵盤偶發失敗，已在 #733 追蹤，單獨重跑 3 次都通過。
  - `pnpm --filter e2e test:static` 通過。
  - `node scripts/check-component-reuse.mjs`、`pnpm check:specs`、`node scripts/check-citations.mjs --strict` 通過。
  - `pnpm exec openspec validate task-new-basics --strict` 通過。[@frontend-developer]
  - 實作備註（2026-12-12 在 `2d4e9017` 重跑，涵蓋第 6 組之後 Codex 六輪審查的前端修正）：
    - 前端全套檢查：lint 0 個問題、`tsc -b` 通過、vitest 200 個檔案 3,206 個測試全過、build 成功；前端契約漂移沒有差異。
    - 全套 E2E（埠 5759／8759）：chromium 495 通過、1 失敗；失敗的是 `e2e/dashboard/dashboard.spec.ts`「鍵盤可以走完整頁 (focus ring is a solid 2px outline)」，在整套負載下按 Tab 後找不到取得焦點的元素（預期「開始建立任務」），單獨重跑 3 次都通過，本單沒有改動儀表板。因 chromium 有失敗而沒有執行的 26 個依序補跑：matrix-exclusive 22、matrix-ceiling 3、matrix-corrupt 1，全部通過。
    - `test:static` 51 通過；`check-component-reuse`、`pnpm check:specs`、`check-citations --strict`、`openspec validate task-new-basics --strict` 都通過。
    - 第 6 組後端只改了 `backend/app/modules/task/router.py` 的模組說明（`30e794c9`）；重新匯出的後端契約沒有差異，ruff 檢查與格式檢查通過，7.1 的 pytest 結果仍有效。

## Workflow follow-up

以下是驗收與合併的參考資訊，不屬於實作 task。

- 全部 task 完成且工作區乾淨後，交由 code-reviewer 審查（跨模型）；修正由實作角色另開 commit。再交由 acceptance-verifier 依 `openspec/config.yaml` 的 `operations.apply.guidance` 驗收。
- 驗收要點：
  - `acceptance.md` 的「規格頁驗收標準覆蓋」表，列出 03-02 的 67 列，以及 `03-01-S54`、`07-03-S10` 與 #725 移交的頁籤各項。
  - S04、S05 以第二步骨架驗收（決議 7）。
  - S47 標「部分驗證 → #760」（第一步的對應已驗，下游呈現移交）。
  - §清單標題 第 6 條的標記清單呈現移交 #760。
  - S63、S64、S66–S69 屬 #762。
- 「畫面對照」表以 ui-design §版面與控制項對照 的每一列，在 1470 與 390 對照原型視圖；E1–E17 是已核可例外。
- 人工驗收步驟：以系統管理員在角色設定頁真的關掉「建立新任務」，再以平台成員走一次直接開網址被帶回、從任務列表進入、上傳樣本、切頁籤、取消與關閉頁籤。
- 規格實作進度：歸檔時由 `ops` 依 `AGENTS.md` §Spec delivery progress 更新 `docs/specs/03-task-management/index.mdx` 的 03-02 列與 `docs/specs/07-shared/index.mdx` 的對應列。
- ledger：acceptance-verifier 在驗收時加入 S47 移交 #760 的 `partial`；`ops` 在歸檔時直接刪除 `03-01-S54` 與 `07-03-S10` 兩筆指向 #759 的 `partial`。
- 歸檔時由 `ops` 在 #760 加入移交驗收清單（S47 的下游呈現、§清單標題 第 6 條），在 #762 註記 S61、S62、S65 已由本單驗收（clarification Q12），並把 F5 與 `beforeunload` 列為 #762 的待辦（Q13）。
- 驗收通過後由 `ops` 執行 `/opsx:archive`，歸檔改動進同一張 PR，在合併之前完成。
