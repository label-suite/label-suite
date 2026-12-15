# Tasks

目標是交付規格 03-02 的 61 列驗收標準：`03-02-S73`–`S75`、`S78`、`S94`–`S100`、`S103`–`S114`、`S121`、`S123`–`S142`、`S156`–`S162`、`S166`–`S172`、`S174`、`S182`、`S183`，以及 #760 移交的六列畫面那一半：`S76`、`S150`、`S152`、`S153`、`S101`、`S102`，共 67 列。依據的文件：

- 行為：本 change 的兩份 spec delta（`task-label-config`、`task-creation`）
- 回應欄位、檢查代碼與 Worker 訊息：[api-contract.md](./api-contract.md)
- 做法：[design.md](./design.md) 與 [system-design.md](./system-design.md)
- 元件位置、狀態、文案與版面：[ui-design.md](./ui-design.md)
- 裁定：[clarification.md](./clarification.md)

下文的「D」指 design.md 的決策，「Q」指 clarification，「sd」指 system-design，「ud」指 ui-design。

共同約定：

- **開工前**在此 worktree 執行一次 `pnpm install`。Python 用 `uv`、JavaScript 用 `pnpm`；不得出現 `npm install` 或 `pip install`。本單只新增一個套件：前端的 `yaml`（2.1，D1）。
- **TDD**：每個 task 先寫失敗的測試，確認紅燈是因為預期的行為還沒做，再實作到通過；測試與實作在同一個 task 交付。路徑相對於 repo 根目錄；後端指令在 `backend/` 執行。
- **驗收 ID**：完整驗證某條驗收標準 Then 的測試，標題或 docstring 開頭帶 `[03-02-S<n>]`；spec 裡沒有規格 ID 的 Scenario 不帶 ID，標題寫 spec 的 Scenario 名稱。兩層都完整驗同一個 ID 時，在 6.2 加 `owner`（D9）。
- **測試層**依 testing-agent-rules T1 與 D9：後端 unit 放 `backend/tests/unit/task/`，integration 放 `backend/tests/integration/task/`；前端測試與原始碼同目錄，經真 router 的頁面測試放 `frontend/src/app/`；E2E 放 `e2e/task-management/`。資料集樣本沿用 `frontend/src/features/task-management/task-new/dataset/dataset-samples.test-helper.ts` 與 `e2e/shared/fixtures/task-new-datasets.ts`，不提交資料檔。
- **後端全套檢查**（1.6 與 8.1 跑）：
  1. SQLite：`cd backend && uv run pytest -m 'not redis and not lint'`，回報摘要與 skipped 數
  2. PostgreSQL：同上加 `TEST_DATABASE_URL`，0 skipped
  3. `uv run ruff check . && uv run ruff format --check .`
  4. `uv run mypy --strict app tests/support`
  5. `uv run pytest -m lint -p no:xdist tests/lint`
  6. 後端契約漂移：`cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json && test -z "$(git status --porcelain -- openapi.json ../docs/diagrams/architecture/api.openapi.json)"`
  7. 前端型別漂移（repo 根目錄）：`pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated && test -z "$(git status --porcelain -- frontend/src/api/generated)"`

  第 6、7 項第一次一定有差異，那些就是 1.6 要提交的檔案；提交後再跑要沒有差異。

- **前端全套檢查**（每個前端組提交前都跑）：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`。
- **埠**：不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`。E2E 一律帶 `E2E_BASE_URL=http://localhost:5761 E2E_API_URL=http://localhost:8761`，跑之前以 `lsof` 確認兩個埠空著，被占用就換。
- **檔案大小**：後端守 B11（400 計數行，`backend/tests/unit/test_size_limits.py`），不新增 `EXEMPTIONS`，依 sd §元件清單 已列的分檔；前端守 `code-size-limits`，接近上限時依 ud §元件樹 已列的子元件拆檔。
- **常駐文件**：`backend-modules.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` 在規劃階段已寫進「規劃中」的內容。各 task 的「依實作校正」是把與實際不符的地方改成實際、把「規劃中」改成現況，一致就不動。照 `openspec/config.yaml` context 的四條寫法約束：正文只寫現況，不寫 issue 編號與決議代號；在 §決策紀錄 **新增一列**（日期是實作當天，寫「已落地並依實作校正」與改了哪幾節），不改 2026-12-15 的規劃列。動到 `docs/` 時跑 `pnpm check:specs` 與 `node scripts/check-citations.mjs --strict`；不在 worktree 跑 `pnpm exec notecraftapp build`。`error-codes.mdx` 不改。
- **共用層**：本單不改 `frontend/src/components/`、`frontend/src/app/`（測試檔除外）與 `frontend/src/lib/` 的程式；`frontend/src/lib/i18n/locales/{zh-TW,en}/taskNew.json` 只在既有分組加字（D 風險最後一列）。
- **提交**：每組完成、通過該組的檢查後提交，以 `git commit -o <該組的路徑>` 指定檔案；該組要能單獨 build、測試全綠。不得用 `git stash`、`git reset --hard` 或 `--amend`；commit 帶 `Co-Authored-By` trailer。
- **範圍**：
  - 不改 `backend/app/core/`、`docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`。例外：規劃階段已提交、以 spec-writing 改的 `docs/specs/03-task-management/02-task-new.mdx`（S157 與 Q24，`25f9a421`；實作中依維護者 2026-12-15 裁定補的 Q25，`35e42afd`），以及 ops 在歸檔時依 `AGENTS.md` §Spec delivery progress 改的 `docs/specs/03-task-management/index.mdx` 實作進度格；實作 task 不再動這兩個檔。
  - `design/system/` 只改 `components/button.md`（5.1，Q20）與 `design-gaps.md`（3.2，Q21）。
  - 不做建立任務的端點與它對 `validate_task_config` 的呼叫（#762）；不做標記工作區（#778、#779）。
  - 沒有 migration，沒有 `[@dba]` task（sd §資料模型異動）。

## 1. 後端：進階宣告、檢查規則與回應

- [x] 1.1 階層樹的檢查規則（sd §`validate_output_settings` 對 `label_tree` 的規則、§元件清單「設定」`label_tree_rules.py` 列；api-contract §`SettingsProblemCode` 新增的三個值；D5；spec `task-label-config`「階層標籤的上限與三個入口共用的檢查」）：
  - 新增 `backend/app/modules/task/label_tree_rules.py` 的 `validate_label_tree`（迴圈走訪、數到 `maxNodes + 1` 就停、同一條分支只回最淺的 `too_deep`、不先正規化）。
  - 修改 `backend/app/modules/task/output_settings_rules.py`：`ProblemCode` 加 `too_deep`、`too_many_nodes`、`branch_color`（排在 `duplicate_id` 之後）；`label_tree` 改呼叫 `validate_label_tree`；`FieldEntry` 帶 `max_depth`、`max_nodes`、`max_text_length`。
  - 擴充 `backend/tests/unit/task/output_settings_cases.json`：四條新規則與 `blank_item`、`required`、`wrong_type`（`children` 不是清單）在樹上的用法各一正一反；`too_long` 以 code point 計的一例。必要時擴充 `backend/tests/unit/task/output_settings_case_support.py` 讓 `entry_from_case` 帶三個上限。
  - 先寫測試：`backend/tests/unit/task/test_output_settings_cases.py` 照新案例跑；`[03-02-S112]` 的規則那一半（501 個節點只回一筆 `too_many_nodes`）、`[03-02-S160]` 的規則那一半（空樹 `required`、分支帶顏色 `branch_color`、顏色沒被拿掉）；檢查後輸入沒有被改動。
  - 驗證：`cd backend && uv run pytest tests/unit/task/test_output_settings_cases.py tests/unit/test_size_limits.py`；`uv run mypy --strict app`。[@backend-developer]
- [x] 1.2 範本、帶入形狀與實體來源的宣告（sd §這一單要後端做什麼 第 1–4 列、§元件清單 `output_settings_parts.py` 列、§封閉集合、§帶入的種法、§載入時多加的驗證 第 1–5 條；api-contract §`LabelTreeField`、§`TaskOutputSettings`、§`TaskPrefillDeclaration`、§`TaskEntitySource`；Q2、Q6；spec `task-creation`「建立選項由設定提供並在啟動時驗證」）：
  - 新增 `backend/app/modules/task/output_settings_parts.py`（`TemplateEntry`、`PrefillEntry`、`EntitySourceEntry`、`PrefillShape` 與讀取函式，問題交回 `_Reader`）；修改 `output_settings.py` 的 `OutputSettingsCatalog.from_data` 收集新問題；`output_settings_rules.py` 的 `OutputSettingsEntry` 多 `template`、`prefill`、`entity_source`，`validate_output_settings` 認得 `entity_source.key`（不判 `unknown_key`，值不是來源時判 `not_an_option`）。
  - 修改 `backend/app/modules/task/output_settings.json`：`label_tree` 欄位加 `maxDepth: 8`、`maxNodes: 500`、`maxTextLength: 100`；八種的 `prefill` 照 api-contract §`TaskPrefillDeclaration` 現值表；`relation_identification` 加 `entitySource`（`key: "source_output"`、`outputType: "entity_recognition"`）；`template` 照 Q6：原型既有範本（`design/prototype/pages/task-management/task-config.data.js` 的 `applyTemplate`）改以輸出類型為鍵寫進對得上的那一種，對不上的不寫，不寫組合範本；範本的 `text` 值兩種語言都寫。
  - 擴充 `output_settings_cases.json`：`source_output` 的兩條各一正一反。
  - 先寫測試：`backend/tests/unit/task/test_output_settings.py` 加 spec「進階宣告不合規則時服務起不來」的 `output_settings.json` 那幾例（9 層範本、範本帶 `show_reference_to_annotator`、範本英文說明空字串、`maxNodes` 為 0、`sentence` 形狀、`seeds` 指向不存在的欄位、`entitySource.outputType` 是自己、`entitySource.key` 撞欄位 key）各一例且錯誤列出全部問題；正式宣告載入成功、每一份範本在兩種語言下都沒有問題、只有 `relation_identification` 有 `entitySource` 且它的 `prefill.shapes` 有 `triples`；「宣告裡的參考答案鍵只是要移除的舊鍵」加上 `free_text` 的範本不含 `show_reference`、`show_reference_to_annotator`。
  - 驗證：`cd backend && uv run pytest tests/unit/task/test_output_settings.py tests/unit/task/test_output_settings_cases.py tests/unit/test_size_limits.py`；`uv run mypy --strict app`。[@backend-developer]
- [x] 1.3 項目對的退回名稱與三個新上限（sd §這一單要後端做什麼 第 5、10 列、§載入時多加的驗證 最後一段；api-contract §`TaskInputTypeOption`、§`TaskCreationLimits`；Q15、Q17、Q18）：
  - 修改 `backend/app/modules/task/creation_options.py`：`InputTypeEntry` 多 `item_name_fallbacks`（依語言），`from_data` 驗證個數等於 `inputFieldCount`、每一種語言都有非空的字、`inputFieldCount` 大於 1 時一定要有；常數 `CONFIG_FILE_MAX_BYTES = 1_048_576`、`ITEM_NAME_MAX_LENGTH = 100`、`PREFILL_DISTINCT_VALUES_MAX = 500`。
  - 修改 `backend/app/modules/task/creation_options.json`：`item_pair` 的 `itemNames` 是「句子 A」「句子 B」／`Sentence A`、`Sentence B`。
  - 先寫測試：`backend/tests/unit/task/test_creation_options.py` 加「`item_pair` 的 `itemNames` 只有一個時建構失敗」「缺英文時建構失敗」「`inputFieldCount` 為 2 卻沒有 `itemNames` 時建構失敗」；正式設定建構成功。
  - 驗證：`cd backend && uv run pytest tests/unit/task/test_creation_options.py`；`uv run mypy --strict app`。[@backend-developer]
- [x] 1.4 整份設定的檢查 `validate_task_config`（sd §`validate_task_config` 的規則、§技術決定 第 1–3 列；api-contract §整份設定與 `ConfigProblem`；D5；Q14、Q17；spec `task-label-config`「整份設定的檢查」）：
  - 新增 `backend/app/modules/task/task_config_rules.py`：`validate_task_config(document, selection, catalog) -> list[ConfigProblem]`、`ConfigProblem(path, code, output_type)`、`ConfigProblemCode`（八個值）；純函式、不改輸入、不丟例外；排序照 api-contract。本單沒有 Router 或 Service 呼叫它（#762 接上）。
  - 新增 `backend/tests/unit/task/task_config_cases.json`（形狀照 D5：`selection`、`declarations`、`itemNameFallbacks`、`document`、`expected`）：八個 `ConfigProblemCode` 各一正一反；`item_names` 101 字判 `item_names_invalid`、`""` 不是錯誤；包住片段問題時路徑接在 `["outputs", i, "config"]` 之後；spec「問題清單從整份設定的根開始」「實體來源記錄與選擇不一致時判錯」「同一種輸出類型出現兩次時判錯」三例。新增轉換輔助 `backend/tests/unit/task/task_config_case_support.py`。
  - 先寫測試：`backend/tests/unit/task/test_task_config_cases.py` 以 parametrize 逐筆比對；確認檢查後輸入沒有被改動。
  - 驗證：`cd backend && uv run pytest tests/unit/task/test_task_config_cases.py tests/unit/test_size_limits.py`；`uv run mypy --strict app`。[@backend-developer]
- [x] 1.5 回應帶上進階宣告（sd §元件清單 Service、Schemas 列；api-contract §Response、§範例；spec `task-creation`「建立選項的內容、語言與標頭」「建立選項由設定提供並在啟動時驗證」「第一步不送出資料集且建立選項碰不到答案」）：
  - `backend/app/modules/task/schemas.py`：`LabelTreeField` 多三個上限；`TaskOutputSettings` 多 `template`（`dict[str, object] | None`，不用 `Any`）、`prefill`、`entity_source`；新增 `TaskPrefillDeclaration`、`TaskEntitySource`、`PrefillShape`；`TaskInputTypeOption` 多 `item_name_fallbacks`；`TaskCreationLimits` 多三個上限。
  - `backend/app/modules/task/service/creation.py`：組 `TaskOutputSettings` 時帶 `template`（`text` 值取請求語言）、`prefill`、`entity_source`；組輸入類型時帶 `item_name_fallbacks`；`limits` 帶三個常數。
  - 先寫測試（擴充既有檔）：
    - `backend/tests/integration/task/test_task_creation_options.py`：「中文的建立選項」「英文的建立選項」照新的 Then；新增「建立選項帶第二步的進階宣告」；「設定宣告的字隨語言」加範本與退回名稱。
    - `backend/tests/integration/task/test_task_creation_options_isolation.py`：「以標記員身分讀建立選項取不到答案」加「任何 `template` 都沒有參考答案的鍵」。
    - 新增「範本以輸出類型為鍵」：以替身名單與替身宣告多一種 `sentiment_score`（帶一份範本），經 `app.dependency_overrides[get_task_creation_service]` 讀取，回應帶它的 `template`。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/task/test_task_creation_options*.py -m 'not redis'`。[@backend-developer]
- [x] 1.6 依實作校正常駐文件，並重新產生 openapi.json 與前端型別，確認與 api-contract 一致：
  - `docs/diagrams/architecture/backend-modules.mdx`：§預定模組與資料表歸屬 的 `task` 列、§task 的分層表（`output_settings_parts.py`、`label_tree_rules.py`、`task_config_rules.py`）、§03-02 新增任務 的進階宣告一條（註明 `validate_task_config` 的呼叫端屬建立任務）、Class 圖與 Sequence 圖，照實作校正，§決策紀錄 新增一列。
  - `docs/diagrams/architecture/endpoint-authorization.mdx`：`getTaskCreationOptions` 那一列的遮蔽欄照實作，§決策紀錄 新增一列。
  - 在 repo 根目錄執行 `pnpm api:sync`。預期差異只有 api-contract §預期的 openapi.json 與前端型別異動 列的那些：`LabelTreeField` 三個必有的 integer；`TaskOutputSettings` 的 `template`（`additionalProperties: true` 或 `null`）、`prefill`、`entitySource`；`TaskInputTypeOption.itemNameFallbacks`；`TaskCreationLimits` 三個上限；新元件 `TaskPrefillDeclaration`、`TaskEntitySource`、八值 enum `PrefillShape`；路徑、method、`operationId`、`tags`、回應碼不變；`frontend/src/api/generated/` 多出對應型別與 MSW mock。逐一核對後提交。
  - 跑 `pnpm check:specs`、`node scripts/check-citations.mjs --strict` 與共同約定的後端全套檢查七項；前端全套檢查確認既有第一、二步沒有因型別多欄位而壞掉（`frontend/src/features/task-management/task-new/task-new-fixtures.test-helper.ts` 的替身建立選項補上新欄位）。[@backend-developer]

## 2. 前端：相依套件、純規則、Worker 與 store

- [x] 2.1 新增 YAML 解析器（D1；clarification「交給後續產出」design）：在 repo 根目錄執行 `pnpm --filter frontend add yaml`，`frontend/package.json` 與 `pnpm-lock.yaml` 一起提交。驗證：`pnpm install --frozen-lockfile` 通過；`pnpm --filter frontend typecheck` 通過。[@frontend-developer]
- [x] 2.2 前端的檢查規則（D5；sd §元件清單 前端 `validate-label-config.ts`、`validate-task-config.ts` 列；spec `task-label-config`「階層標籤的上限與三個入口共用的檢查」「整份設定的檢查」）：
  - 修改 `frontend/src/features/task-management/task-new/label-config/validate-label-config.ts`：加四條樹規則與 `source_output`，不先正規化；修改 `label-config/validation-cases.test-helper.ts` 讓 `declarationFromCase` 帶三個上限與 `entitySource`。
  - 新增 `label-config/validate-task-config.ts` 與 `label-config/task-config-cases.test-helper.ts`。
  - 先寫測試：`validate-label-config.test.ts` 照擴充後的 `backend/tests/unit/task/output_settings_cases.json` 跑；新增 `validate-task-config.test.ts`，以相對路徑 import `backend/tests/unit/task/task_config_cases.json` 後以 `each` 逐筆比對；另以 `?raw` 讀 `backend/app/modules/task/output_settings.json` 核對 `task-new-fixtures.test-helper.ts` 的替身宣告與正式宣告一致（含新欄位）。
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/label-config/validate-label-config.test.ts src/features/task-management/task-new/label-config/validate-task-config.test.ts`。[@frontend-developer]
- [x] 2.3 整份設定的轉換與兩種格式（D1、D2；sd 約束第 4、5 條；spec `task-label-config`「兩種格式來回不失真」「設定內容與設定欄位共用同一份設定」「讀進帶舊設定的設定會清掉它」）：新增 `label-config/config-document.ts`（`toConfigDocument`、`fromConfigDocument`、`parseConfigText(text, format)` 回 `{ value } | { syntaxError: { line, col, kind } }`、`serializeConfig(value, format)`）。先寫 `label-config/config-document.test.ts`：`[03-02-S171]` 的轉換那一半（D2 的表格，YAML、JSON 各一次並來回一輪，`001` 與 `yes` 仍是字串）；`[03-02-S153]` 的讀進那一半（自由文字舊鍵經 `normalizeLoadedSettings` 移除）；YAML 的重複鍵、未閉合引號、自訂 tag、超過 alias 上限各回行與字；JSON 的尾逗號與沒加引號的鍵回行與字；`item_names` 只在項目對時出現、整合模式才有 `source_output`。驗證：`pnpm --filter frontend test src/features/task-management/task-new/label-config/config-document.test.ts`。[@frontend-developer]
- [x] 2.4 Worker 的帶入工作（sd §從資料集帶入的資料從哪裡來 第 1–3 條；api-contract §帶入的資料不經 API；D6、D7；Q2、Q7、Q12、Q16、Q18）：
  - 新增 `frontend/src/features/task-management/task-new/dataset/prefill-scan.ts`（形狀辨識照 D6 的表、彙總、資料錯誤、`selectionCounts`、`firstRecord`：取自檔案清單裡第一個取得出紀錄的檔案、目前資料列來源下的第一筆，回完整的預標記，**不在 Worker 檢查位置**，D7）；修改 `dataset/dataset-worker.ts`、`dataset/dataset-worker-client.ts`、`dataset/worker-messages.ts`、`dataset/message-guards.ts`、`dataset/summary-budget.ts`（彙總預算檢查）。
  - 先寫測試：新增 `dataset/prefill-scan.test.ts`：D6 每一列一正一反（含 spec「位置鍵名不符時不帶入」「三元組缺關係時不帶入」「兩種三元組寫法都帶得進來」的掃描那一半）；`mixed` 與路徑段是數字（Ready gate 落差 4）；單一標籤第 501 種值回那一列（Q18）；`firstRecord` 取自第一個取得出紀錄的檔案（第一個檔案在目前資料列來源下沒有紀錄時取第二個）；錯誤最多 100 筆並回總數。**答案不外流的負向測試**（spec「不是輸出的欄位不會成為預填或實體來源」的 Worker 那一半）：背景、不使用與輸入欄位放「SECRET-CTX」「SECRET-GOLD」，序列化後的彙總裡找不到；Worker 的 `prefill` 請求只列用途是輸出的欄位，沒有輸入、背景或不使用的欄位名稱（`dataset-worker-client.test.ts` 斷言送出的訊息）。擴充 `dataset/worker-messages.test.ts`（缺欄位或形狀不對的 `prefill` 回應被拒）。`dataset/message-guards.ts` 對 span 與三元組的 `start`、`end` 只要求是有限的數字，不檢查整數、正負或先後（那些由 2.5 的 `checkPrefillPositions` 拒那一個）；測試「位置是 1.5 的回應通過驗證，之後被 `checkPrefillPositions` 拒絕」寫在 `worker-messages.test.ts`，拒絕那一半在 2.5 的 `check-prefill-positions.test.ts`。
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/dataset/`。[@frontend-developer]
- [x] 2.5 合併、對應與種出（sd §從資料集帶入的資料從哪裡來 第 4、5 條、§帶入的種法；Q1、Q7、Q11）：新增 `label-config/prefill/merge-prefill.ts`（`mergePrefillSummaries`）、`label-config/prefill/plan-prefill.ts`（`planPrefill`：恰好對到一種才帶入；`label` 與 `text` 視為同一候選集合，D6；種完以 `validateTaskConfig` 檢查，有問題整份不套用）。先寫同名 `*.test.ts`：列號跨檔連續（spec「列號跨檔連續」的合併那一半）；`[03-02-S131]`、`[03-02-S132]`、`[03-02-S133]`、`[03-02-S134]` 的種法那一半；「多標籤從一層清單帶入」「認不出語意類型時維持空的」；spec「兩欄依形狀各自帶入」「一欄同時對到兩種類型時不帶入」「兩欄對到同一種類型時都不帶入」；`selectionCounts` 推出 `[03-02-S157]` 的列（改「最多可選數量」不必重讀）；`[03-02-S112]` 的帶入那一半（合併後 501 個節點整份不套用）。另新增 `label-config/prefill/check-prefill-positions.ts` 的 `checkPrefillPositions(firstRecord, firstRecordView)`（D7：`start`、`end` 不是整數、`start < 0` 或 `start >= end` 的一律放進 `rejected`；`end > L` 只在那一格有 L 時做，L 是第一個輸入欄位那一格的 `FirstRecordCell.length`，`empty` 為 0，`raw`、對話串、`omitted` 與整份 `null` 沒有 L）與 `check-prefill-positions.test.ts`：`[03-02-S162]` 的規則那一半；「起點不小於終點也只拒那一筆」；`text` 用 `length`（截斷前，600 字原文裡 550–560 的預標記被接受）；`empty` 當 0 全部拒絕；`raw`、已確認的對話串、`omitted` 與整份 `null` 只跳過 `end > L`；位置是 1.5 的預標記被拒；「原文無法預覽時仍拒絕起點不小於終點」（`raw` 格裡 `start >= end`、`start < 0` 與非整數仍被拒，`end` 很大的合法那一個照常載入）；項目對時 L 取 `columnsWithRole` 順序的第一個輸入欄位，落在第一欄長度之外的拒絕。驗證：`pnpm --filter frontend test src/features/task-management/task-new/label-config/prefill/`。[@frontend-developer]
- [x] 2.6 store、離開條件與語言切換（D3、D4；sd §狀態；ud §狀態管理；Q3、Q4、Q13、Q25；spec `task-creation`「第二步的下一步由三個條件決定」「第二步的設定在換步與切換頁籤時保留」「新增任務的內容只在記憶體並在離開時清掉」、`task-label-config`「帶入只做一次且換資料後重新帶入」「設定內容的語言切換」）：
  - 修改 `frontend/src/features/task-management/task-new/task-new-draft-store.ts`、`draft-settings.ts`、`draft-transitions.ts`、`draft-jobs.ts`、`label-config/draft-preview.ts`（預覽讀帶入結果與項目對名稱）：加 `configEditor`（D3）、`prefill`（狀態、`basis`、合併結果、帶入種出的欄位記號）、`itemNames`；換資料集、資料列來源或欄位用途時清 `basis`、取消帶入工作、重設項目對名稱（Q4）；`clearTaskNewDraft()` 一併清除並終止 Worker；語言切換逐欄比對（Q13）。
  - 修改 `label-config/step-two-conditions.ts`：照 D4 的四段順序，刪除 `NO_SETTINGS_EDITOR`。
  - 先寫測試：`task-new-draft-store.test.ts` 擴充（`[03-02-S135]` 的 store 那一半：同一份 `basis` 不重帶；「換資料集後重新帶入」「改欄位用途後重新帶入」；`[03-02-S140]` 的 store 那一半；範本與上傳只改草稿並設 `unsaved`；`synced` 時改設定重產內容、`unsaved` 時不重產；清除後帶入結果與草稿都是空的）；`step-two-conditions.test.ts` 改寫（讀取中只回讀取訊息、設定問題先於資料問題、`error` 與 `unsaved` 都回「請先儲存」、帶入讀不出不擋）；新增 `label-config/locale-switch.test.ts`（「只換仍是預設值的欄位」、帶入的值不換、`unsaved` 時不換）。
  - 修改測試輔助 `label-config/step-two-card-host.test-helper.tsx`：以真的 `configEditor` 與帶入狀態取代 `NO_SETTINGS_EDITOR`，既有的 `step-two-card.test.tsx` 照舊通過。
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/`；前端全套檢查。[@frontend-developer]

## 3. 前端：設定面板

- [x] 3.1 階層標籤樹的編輯（ud §元件樹 `TaxonomyTreeField` 子樹、§階層標籤樹、§文案 樹的各列；Q9、Q10、Q23；spec `task-label-config`「面板的欄位依輸出類型的宣告產生」「階層標籤樹的編輯」「階層標籤的上限與三個入口共用的檢查」）：新增 `label-config/settings/taxonomy-tree-field.tsx`、`taxonomy-tree-row.tsx`、`taxonomy-color-input.tsx`、`taxonomy-tree-model.ts`（新增、移動、加子節點時移除顏色、產生唯一 `id`）；修改 `settings/config-field.tsx`（`label_tree` 改派 `TaxonomyTreeField`）；`taskNew` 語言檔加樹的字。先寫同名 `*.test.tsx`／`*.test.ts`：「多標籤的標籤選項是一棵樹」、`[03-02-S103]`（含四句播報）、「改名不改識別碼」、`[03-02-S109]`、「用鍵盤走訪標籤樹」（roving tabindex 只一個停點）、「同層第一個不能上移」、`[03-02-S112]` 的手動那一半（500 個節點時新增不動作並播報「已達標籤樹限制。」）、「識別碼重複時擋下」、「名稱超過 100 字時保留輸入並擋下」（不設 `maxlength`，Q23）、「第 9 層不能新增」的手動那一半。驗證：`pnpm --filter frontend test src/features/task-management/task-new/label-config/settings/`。[@frontend-developer]
- [x] 3.2 刪除節點與確認視窗（ud §刪除分支確認；Q9、Q21；spec `task-label-config`「刪除階層標籤的節點」）：新增 `label-config/settings/taxonomy-delete-dialog.tsx`（`role="alertdialog"`、開啟時焦點在「刪除」、點遮罩不關）；在 `taxonomy-tree-field.tsx` 接上刪除、選取移除與焦點規則。先寫測試：`[03-02-S110]`（含點遮罩不關、取消後焦點回刪除鈕）、`[03-02-S111]`、`[03-02-S167]` 的樹那一半（焦點到前一個看得到的節點、播報補句）、「刪除第一個根節點後焦點移到後一個」、「刪光節點後焦點移到新增根標籤」。另在 `design/system/design-gaps.md` 登記一條：`task-new.html:1707` 刪除分支確認點遮罩會關，與 UXC-10 相反，前端照 UXC-10（Q21）。驗證：同 3.1 指令；`pnpm check:specs`。[@frontend-developer]
- [x] 3.3 項目對名稱卡（ud §元件樹 `ItemPairNamesCard`、§項目對名稱卡；spec `task-label-config`「項目對名稱」）：新增 `label-config/settings/item-pair-names-card.tsx`；修改 `settings/label-settings-panel.tsx`（依輸入類型的 `itemNameFallbacks` 是不是 `null` 掛卡，不看 key）、`preview/generic-input-block.tsx`（小標讀名稱卡，空白退回預設）。先寫測試：`[03-02-S136]`、`[03-02-S137]`、`[03-02-S138]`、`[03-02-S139]`、`[03-02-S168]`（含英文）。驗證：`pnpm --filter frontend test src/features/task-management/task-new/label-config/`。[@frontend-developer]
- [x] 3.4 阻擋訊息與帶入狀態列（D4；ud §帶入讀取中、取消與失敗、§從資料集帶入；Q1、Q25；spec `task-label-config`「帶入讀取中、取消與失敗」「帶入的資料錯誤」）：新增 `label-config/prefill-status.tsx`；修改 `settings/step-two-blocker.tsx`（讀取中訊息、資料問題的字、「請先儲存 Code 內容」）、`label-config/step-two-card.tsx`（掛 PrefillStatus、讀取中整塊 `inert`）。先寫測試：「帶入讀取中下一步不能點」、「帶入讀取失敗時改用預設值」、`[03-02-S157]` 的阻擋那一半（訊息字面照 ud §文案「超過最多可選數量」，改上限後消失）。驗證：同 3.3 指令。[@frontend-developer]

## 4. 前端：預覽

- [x] 4.1 階層選擇器（ud §元件樹 `TaxonomySelector` 子樹、§階層選擇器；Q10；spec `task-label-config`「階層選擇器」「單一標籤與多標籤預覽」）：新增 `label-config/preview/taxonomy-selector.tsx`、`taxonomy-selected-tag.tsx`；修改 `preview/multi-label-preview.tsx`（一層勾選換成選擇器）。先寫同名 `*.test.tsx`：`[03-02-S104]`、`[03-02-S105]`、`[03-02-S106]`、`[03-02-S107]`、`[03-02-S108]`、`[03-02-S113]`、`[03-02-S114]`、`[03-02-S166]`、「多標籤勾到上限後其餘停用」、「多標籤預覽是階層選擇器」、「搜尋比對節點與上層名稱」、「關閉選擇器」、`[03-02-S167]` 的預覽那一半（刪分支後選取移除）。驗證：`pnpm --filter frontend test src/features/task-management/task-new/label-config/preview/`。[@frontend-developer]
- [x] 4.2 無法判定的預覽勾選（D8；ud §元件樹 `BypassArea`、§無法判定勾選；spec `task-label-config`「無法判定的預覽勾選」）：新增 `preview/bypass-area.tsx`、`preview/bypass-toggle.tsx`；修改 `preview/answer-chip.tsx`（bypass 形態）、`preview/output-preview.tsx`（外包 BypassArea、以「輸出類型 + 帶入版本號 + 本地版本號」當 `key`）、`preview/free-text-preview.tsx`（只停用作答區）。先寫測試：`[03-02-S123]`、`[03-02-S124]`、`[03-02-S125]`、`[03-02-S126]`、`[03-02-S156]`、`[03-02-S130]` 的元件那一半（帶入版本號改變時勾選重設）、「勾選狀態不寫進設定」。驗證：同 4.1 指令。[@frontend-developer]
- [x] 4.3 整合預覽與單獨使用關係識別（D7、D8；ud §元件樹 `EntityRelationPreview`、`RelationPreview` 子樹、§整合預覽、§只選關係識別；Q2、Q5、Q24；spec `task-label-config`「整合預覽」「整合模式記下實體的來源」「單獨使用關係識別時實體唯讀」「整合預覽的無法判定」「關係識別預覽的建構器」「預覽依固定先後排列」）：新增 `preview/entity-relation-preview.tsx`、`preview/relation-entity-notice.tsx`；修改 `preview/relation-preview.tsx`（實體取關係識別那一欄三元組的兩端、唯讀高亮、非實體提示）、`preview/label-preview-panel.tsx`（依 `entitySource` 組出整合預覽，放在來源的位置）。先寫測試：`[03-02-S96]`、`[03-02-S172]`、`[03-02-S99]`、`[03-02-S94]`、`[03-02-S95]`、`[03-02-S174]`、`[03-02-S182]`（含英文）、「第一筆沒有三元組而後面的紀錄有時仍提示」、`[03-02-S101]`、`[03-02-S102]`（產品畫面：由帶入的三元組提供實體，不再以 props 傳固定實體）、「沒有實體來源時是空的建構器」、「退回取消上一步」、`[03-02-S127]`、`[03-02-S128]`、`[03-02-S129]`、「整合預覽佔實體辨識的位置」、「預覽的先後固定」、「序列標註與自由文字沒有卡片標題」。驗證：同 4.1 指令。[@frontend-developer]
- [x] 4.4 各預覽依帶入初始化與預標記錯誤清單（ud §從資料集帶入；Q12、Q16；spec `task-label-config`「從資料集帶入預設值」「預標記位置超出原文只拒那一筆」「帶入的資料錯誤」「自由文字預覽」）：新增 `preview/prefill-error-list.tsx`；修改 `preview/sequence-tagging-preview.tsx`、`entity-recognition-preview.tsx`、`single-label-preview.tsx`、`dimension-preview.tsx`、`free-text-preview.tsx`、`multi-label-preview.tsx`（依帶入初始化、觸發鈕下方的資料錯誤字）。先寫測試：「序列標註依位置落位」、`[03-02-S162]`、「起點不小於終點也只拒那一筆」、`[03-02-S158]`、`[03-02-S159]`、「路徑段是數字時擋下」、「單一標籤的值超過 500 種時擋下」、「沒有輸出欄位時用預設值」、`[03-02-S131]`、`[03-02-S132]`、`[03-02-S133]`、`[03-02-S134]` 的面板與預覽那一半（面板上的選項、樹、維度與語意類型，預覽的預選與滑桿值；兩層都完整驗時在 6.2 加 `owner`，D9）、「項目對的預標記位置對到第一個輸入欄位」（項目對時 span 落在第一個輸入欄位上，超出第一欄長度的那一個被拒並列在錯誤清單，D7）、「截斷之外的合法預標記只列在清單」（600 字原文裡 550–560 的 span 列在已標記清單、原文上不畫高亮，ud §從資料集帶入）、`[03-02-S121]`、「沒有指定輸出欄位時作答框不預填」、「自由文字依順序呈現三塊」。驗證：同 4.1 指令；前端全套檢查。[@frontend-developer]

## 5. 前端：設定檔工具卡與頁面接線

- [x] 5.1 設定檔工具卡（D1–D3；ud §元件樹 `ConfigToolsCard` 子樹、§設定檔工具卡、§文案 工具卡各列；Q3、Q6、Q8、Q14、Q15、Q20、Q22；spec `task-label-config`「範本按鈕」「上傳設定檔」「設定內容與設定欄位共用同一份設定」「兩種格式來回不失真」「自由文字沒有顯示參考答案的設定」「讀進帶舊設定的設定會清掉它」「序列標註不接受允許重疊」）：
  - 新增 `label-config/config-tools/config-tools-card.tsx`、`template-row.tsx`、`config-editor.tsx`、`config-format-toggle.tsx`、`config-error-text.ts`（`ConfigProblem.path` 與語法錯誤組成 Q8 的字，欄位以標籤、節點以識別碼指出）；修改 `label-config/step-two-card.tsx`（卡片底部掛工具卡）；`taskNew` 語言檔加工具卡的字。
  - 先寫同名 `*.test.tsx`：`[03-02-S183]`、「點範本只載入不套用」、「有未儲存改動時範本直接取代草稿」、`[03-02-S78]`、「副檔名不對時不讀」、「超過 1 MB 時不讀」、`[03-02-S73]`、`[03-02-S74]`、`[03-02-S75]`、「設定內容不能改第一步的選擇」、`[03-02-S170]`（`aria-disabled` 與 `aria-describedby`）、「有未儲存改動時設定欄位不覆寫內容」、`[03-02-S171]` 的畫面那一半、`[03-02-S150]`、`[03-02-S152]`、「在設定內容區移除舊參考答案鍵」、`[03-02-S153]`、`[03-02-S161]`、「項目對名稱超過 100 字時不套用」、`[03-02-S112]` 與 `[03-02-S160]` 的設定內容那一半、「子節點不是清單時擋下」、「第 9 層不能新增」的設定內容那一半。
  - 在 `design/system/components/button.md`「與前端 `Button` 變體的對照」補五列：`.template-btn`、`.taxonomy-action-btn`、`.taxonomy-disclosure`、`.taxonomy-selector-close`、已選標籤的移除鈕，變體照 ud §待維護者確認 M1，「一致程度」照實寫出底色、框線與 hover 的差異（Q20）。
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/label-config/config-tools/`；`node scripts/check-component-reuse.mjs`；`pnpm check:specs`。[@frontend-developer]
- [x] 5.2 頁面接線與換步（D3、D4；ud §頁面與路由 §進入、離開與返回、§狀態管理；Q4、Q13、Q25；spec `task-creation` 六個修改與新增的 Requirement、`task-label-config`「帶入只做一次且換資料後重新帶入」「設定內容的語言切換」「帶入只讀用途是輸出的欄位」）：
  - 修改 `frontend/src/features/task-management/task-new/task-new-view.tsx`、`use-task-new.ts`（進第二步時依 `basis` 排帶入工作、讀取中點「上一步」取消）。
  - 先寫測試：
    - `task-new/task-new-view.test.tsx` 擴充：`[03-02-S135]`、「換資料集後重新帶入」、「改欄位用途後重新帶入」、`[03-02-S140]`、`[03-02-S130]` 的頁面那一半、`[03-02-S100]`（以設定內容驗，Q24）、`[03-02-S97]`、`[03-02-S98]`、「取消一種輸出類型只移除那一種」、`[03-02-S169]`、「回第一步再回來設定還在」、「讀取中回上一步會取消帶入」、「帶入讀取中確認離開會停止讀取」、「確認離開後第二步的設定與預覽資料一起清掉」。
    - `frontend/src/app/task-new-page.step-two.test.tsx` 擴充（經真 router 與外殼）：「切回頁籤還原第二步的設定」（草稿與未儲存旗標還在、無法判定勾選清空）、`[03-02-S141]`、`[03-02-S142]`、「只換仍是預設值的欄位」、`[03-02-S76]`、「設定內容有錯時擋下前進」、「用預設值就能前進」、「必填設定沒過時不能前進」。
    - 新增 `frontend/src/app/task-new-page.config-tools.test.tsx`：「建立選項帶第二步的進階宣告」的畫面那一半（MSW 回替身建立選項，範本按鈕與項目對名稱卡依宣告出現，不看 key）。
  - 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`：§路由 的新增任務列、§頁面與功能元件 `TaskNewPage`、§已知限制，§決策紀錄 新增一列。
  - 驗證：前端全套檢查；`pnpm check:specs`、`node scripts/check-citations.mjs --strict`。[@frontend-developer]

## 6. E2E：真實路由的第二步旅程

- [x] 6.1 擴充 `e2e/task-management/task-new-step-two.spec.ts`（資料集以 `e2e/shared/fixtures/task-new-datasets.ts` 組出 `Buffer`，必要時加新的樣本產生函式並更新 `e2e/static/task-new-datasets.test.mjs`；授權用既有 `storageState`）：
  - 帶入旅程：上傳兩個檔案（多標籤路徑清單、關係三元組、單一標籤字串各一個輸出欄位），進第二步看到讀取中再看到帶入的樹、語意類型與預選；第二個檔案讓列號跨檔連續的資料錯誤擋下「下一步」。
  - 設定檔工具旅程：點範本、按「儲存」、上傳 JSON 設定檔並儲存，切格式來回，「下一步」進第三步骨架再回來，草稿與設定都在。
  - 「不是輸出的欄位不會成為預填或實體來源」的頁面那一半：背景與不使用欄位的「SECRET-CTX」「SECRET-GOLD」不在畫面文字與設定內容裡；記錄期間除了 `GET /api/v1/task-creation-options` 與外殼本來就有的請求，沒有其他對 `/api/v1/` 的請求（spec `task-creation`「第二步設定與試標都不送出」）。
  - 「帶入結果與設定內容不進瀏覽器儲存」：讀 `sessionStorage`、`localStorage` 與 IndexedDB。
  - 視窗 1470 與 390 各跑一次工具卡與選擇器的版面（≤480 時選擇器貼底）。

  驗證：`E2E_BASE_URL=http://localhost:5761 E2E_API_URL=http://localhost:8761 pnpm --filter e2e test task-management/task-new-step-two.spec.ts`。[@frontend-developer]

- [x] 6.2 ledger 的 `owner`：只為兩層都完整驗同一個 ID 的情形在 `scenario-ledger.json` 加 `owner`（以實際標註為準；`03-02-S131`–`S134` 在 2.5 與 4.4 兩層都帶 ID，兩層都完整驗時要加，D9）。六條 `partial` 不在這裡動，由 ops 在驗收後處理（見 Workflow follow-up）。驗證：`node scripts/check-scenario-coverage.mjs --check-input` 通過；`pnpm check:scenarios --page 03-02 --kind NO_OWNER,OWNER_UNTAGGED,OWNER_NOT_NEEDED,MALFORMED,UNKNOWN_ID` 回報 0 個 finding。[@frontend-developer]

## 7. 開發文件：任務設定的片段表

- [x] 7.1 校正 `docs/development/architecture.mdx` §任務設定 的片段表（D10；sd §常駐文件異動 最後一段；clarification「交給後續產出」tasks）：`relation_identification` 那一列補回 `source_output`，寫明只在實體辨識與關係識別同時選時由平台寫入、值是 `entity_recognition`；`multi_label` 那一列寫明樹的三個上限；照 1.2 落地的 `output_settings.json` 核對。依 doc-writing 只寫現況，在文末決策紀錄加一列。驗證：`pnpm check:specs`、`node scripts/check-citations.mjs --strict`。[@technical-writer]

## 8. 整合檢查

本組只做跨組的整合檢查，不補前面各組欠的測試或文件。

- [x] 8.1 後端整體：共同約定的後端全套檢查七項，PostgreSQL 回合 0 skipped；`git diff --stat origin/main -- backend/app/core backend/alembic` 沒有任何檔案。[@backend-developer]
- [ ] 8.2 前端與 E2E 整體：前端全套檢查四項與前端契約漂移檢查；`E2E_BASE_URL=http://localhost:5761 E2E_API_URL=http://localhost:8761 pnpm --filter e2e test` 全套旅程（含既有的 `e2e/task-management/task-new*.spec.ts`）；`pnpm --filter e2e test:static`；`node scripts/check-component-reuse.mjs`、`pnpm check:specs`、`node scripts/check-citations.mjs --strict`、`pnpm exec openspec validate task-new-preview-advanced --strict` 都通過；`git diff --stat origin/main...HEAD -- design/prototype design/system/tokens docs/specs ':(exclude)docs/specs/03-task-management/index.mdx' ':(exclude)docs/specs/03-task-management/02-task-new.mdx'` 沒有任何檔案，且 `git log --format=%h origin/main..HEAD -- docs/specs/03-task-management/02-task-new.mdx` 只有 `25f9a421` 與 `35e42afd`（以三點差異只看本分支的改動，合併 main 帶進來的不算；`index.mdx` 留給 ops 改實作進度格）。[@frontend-developer]

## Workflow follow-up

以下是驗收、歸檔與合併的參考資訊，不屬於實作 task；`ops` 不在 `rules.tasks` 的四個角色標記內，所以它的工作列在這裡。

- 全部 task 完成且工作區乾淨後交由 code-reviewer 審查（跨模型）；修正由實作角色另開 commit。再交由 acceptance-verifier 依 `openspec/config.yaml` 的 `operations.apply.guidance` 驗收。
- 驗收要點：
  - `acceptance.md` 的「規格頁驗收標準覆蓋」表列出 03-02 的 67 列；#760 移交的 S76、S150、S152、S153、S101、S102 這次驗畫面那一半，與 #760 已驗的規則或元件那一半合起來結清。
  - 「畫面對照」表以 ud §版面與控制項對照 的每一列，在 1470、1024、390 對照原型視圖；E1–E9 是已核可例外，M1–M7 是待維護者確認。
  - PR 本文的「待維護者確認」列出 ud §待維護者確認 M1–M7；另寫明 D7：項目對時預標記位置只對第一個輸入欄位，是維護者 2026-12-15 依已交付的 #760 行為所做的 Q19 裁定，規格缺口記在 #1079。
- ops，`scenario-ledger.json`：`03-02-S76`、`S150`、`S152`、`S153`、`S101`、`S102` 六條 `partial`（`issue: 761`）依驗收證據改成由本單結清（clarification「交給後續產出」tasks）。驗證：`node scripts/check-scenario-coverage.mjs --check-input`。
- ops，移交清單：#762 在建立端點呼叫 `validate_task_config`、建立前重驗涵蓋階層樹、無法判定、項目對名稱與實體來源記錄；#778、#779 沿用階層選擇器與無法判定勾選時再搬到共用層（ud §元件樹 開頭）。
- ops，規格實作進度（`AGENTS.md` §Spec delivery progress）：更新 `docs/specs/03-task-management/index.mdx` 規格一覽表 03-02 那一列的實作進度格：第二步六個小節的 61 列與 #760 移交的六列已交付，餘下第三、四步待 #762。
- 驗收通過後由 ops 執行 `/opsx:archive`，歸檔改動進同一張 PR，在合併之前完成。
