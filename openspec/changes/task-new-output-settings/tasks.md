# Tasks

目標是交付規格 03-02 的 47 列驗收標準：`03-02-S70`–`S72`、`S76`–`S77`、`S79`–`S93`、`S101`–`S102`、`S115`–`S120`、`S122`、`S143`–`S155`、`S163`–`S165`、`S173`、`S214`。其中 `S76`、`S150`、`S152`、`S153` 只驗規則那一半，畫面那一半屬 #761（clarification Q2）；`S101`、`S102` 只以元件測試驗，產品畫面上由資料集帶入實體的那一半屬 #761（Q17）。依據的文件：

- 行為：本 change 的三份 spec delta（`task-label-config`、`task-creation`、`component-gallery`）
- 端點、欄位與檢查代碼：[api-contract.md](./api-contract.md)
- 做法：[design.md](./design.md) 與 [system-design.md](./system-design.md)
- 元件位置、狀態、文案與版面：[ui-design.md](./ui-design.md)
- 裁定：[clarification.md](./clarification.md)

下文的「D」指 design.md 的決策，「Q」「P」指 clarification，「sd」指 system-design。

共同約定：

- **開工前**在此 worktree 執行一次 `pnpm install`。Python 用 `uv`、JavaScript 用 `pnpm`；不得出現 `npm install` 或 `pip install`。本單不新增套件：Accordion 與 Tooltip 取自既有的 `radix-ui`，選取吸附用瀏覽器內建的 `Intl.Segmenter`。
- **TDD**：每個 task 先寫失敗的測試，確認紅燈是因為預期的行為還沒做，再實作到通過；測試與實作在同一個 task 交付。路徑相對於 repo 根目錄；後端指令在 `backend/` 執行。
- **驗收 ID**：完整驗證某條驗收標準 Then 的測試，標題或 docstring 開頭帶 `[03-02-S<n>]`。只驗規則那一半的 S76、S150、S152、S153 與只驗元件那一半的 S101、S102 照樣帶 ID。spec 裡沒有規格 ID 的 Scenario 不帶 ID，標題寫 spec 的 Scenario 名稱。兩層都完整驗同一個 ID 時，在 5.2 加 `owner`（D8）。
- **測試層**依 testing-agent-rules T1 與 D8：後端 unit 放 `backend/tests/unit/task/`，integration 放 `backend/tests/integration/task/`；前端測試與原始碼同目錄，經真 router 的頁面測試放 `frontend/src/app/`；E2E 放 `e2e/task-management/`。資料集樣本沿用 #759 的 `frontend/src/features/task-management/task-new/dataset/dataset-samples.test-helper.ts` 與 `e2e/shared/fixtures/task-new-datasets.ts`，不提交資料檔。
- **兩種資料庫**：讀資料庫的 integration（授權依賴讀矩陣）在 SQLite（不設 `TEST_DATABASE_URL`）與 PostgreSQL 各跑一次，PostgreSQL 回合 0 skipped（B7）。PostgreSQL 自己起容器：先以 `lsof -nP -iTCP:55760 -sTCP:LISTEN` 確認埠空著（被占用就換一個五位數的空埠），再 `docker run --rm -d --name ls760-pg -e POSTGRES_USER=ls_test -e POSTGRES_PASSWORD=ls_test -e POSTGRES_DB=ls_test -p 55760:5432 postgres:16`，測試時設 `TEST_DATABASE_URL=postgresql+asyncpg://ls_test:ls_test@127.0.0.1:55760/ls_test`，做完 `docker stop ls760-pg`。
- **後端全套檢查**（1.3 跑）：
  1. SQLite：`cd backend && uv run pytest -n auto -m 'not redis'`，回報摘要與 skipped 數
  2. PostgreSQL：同上加 `TEST_DATABASE_URL`，0 skipped
  3. `uv run ruff check . && uv run ruff format --check .`
  4. `uv run mypy --strict app`
  5. `uv run lint-imports`
  6. 後端契約漂移：`cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json && test -z "$(git status --porcelain -- openapi.json ../docs/diagrams/architecture/api.openapi.json)"`
  7. 前端型別漂移（repo 根目錄）：`pnpm --filter frontend api:generate && git diff --exit-code -- frontend/src/api/generated && test -z "$(git status --porcelain -- frontend/src/api/generated)"`

  第 6、7 項第一次一定有差異，那些就是 1.3 要提交的檔案；提交後再跑要沒有差異。

- **前端全套檢查**（每個前端組提交前都跑）：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`。
- **埠**：不得連或占用 `5432`、`6379`、`4331`、`5173`、`8000`。E2E 一律帶 `E2E_BASE_URL=http://localhost:5760 E2E_API_URL=http://localhost:8760`，跑之前以 `lsof` 確認兩個埠空著，被占用就換。
- **檔案大小**：後端守 B11（400 計數行，`backend/tests/unit/test_size_limits.py`），不新增 `EXEMPTIONS`；前端守 `code-size-limits`。接近上限時依 ui-design §元件樹 已列的子元件拆檔。
- **常駐文件**：`backend-modules.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx` 在規劃階段已寫進「規劃中」的內容。各 task 的「依實作校正」是把與實際不符的地方改成實際、把「規劃中」改成現況，一致就不動。照 `openspec/config.yaml` context 的四條寫法約束：正文只寫現況，不寫 issue 編號與決議代號；在 §決策紀錄 **新增一列**（日期是實作當天，寫「已落地並依實作校正」與改了哪幾節），不改 2026-12-12 的規劃列。動到 `docs/` 時跑 `pnpm check:specs` 與 `node scripts/check-citations.mjs --strict`；不在 worktree 跑 `pnpm exec notecraftapp build`。`error-codes.mdx` 不改。
- **共用層**：第 2 組動到 `frontend/src/components/` 與 `frontend/src/pages/dev-gallery/`，標 **【共用層】**；本單不與其他產品單並行。
- **提交**：每組完成、通過該組的檢查後提交，以 `git commit -o <該組的路徑>` 指定檔案；該組要能單獨 build、測試全綠。不得用 `git stash`、`git reset --hard` 或 `--amend`；commit 帶 `Co-Authored-By` trailer。
- **範圍**：
  - 不改 `backend/app/core/`、`docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`。
  - `design/system/` 只改 2.5 列出的七個檔案（Q15 更正）。
  - 不畫設定檔工具卡、整合預覽、階層樹、預覽底部的無法判定勾選、自動帶入（#761）；不做真的第三步與建立任務（#762）。
  - 沒有 migration，沒有 `[@dba]` task（sd §資料模型異動）。

## 1. 後端：輸出類型的設定宣告與回應

- [x] 1.1 設定宣告與載入驗證（sd §元件清單「設定」「設定資料」列、§欄位種類、限制與規則、§載入時的驗證；api-contract §八種輸出類型的宣告；D1；spec `task-creation`「建立選項由設定提供並在啟動時驗證」、`task-label-config`「檢查結果有固定的代碼與位置」「序列標註不接受允許重疊」）：
  - 新增 `backend/app/modules/task/output_settings.json`：`commonFields`（`allow_bypass`）與八種宣告，值照 api-contract §八種輸出類型的宣告（`entity_recognition` 的 `allow_overlapping` 預設 `false`，P3；多標籤一層預設清單、`hint` 為 `null`、`addLabel`「新增根標籤」／`Add root label`（文案沿用原型），P6；`previewOrder` 照 D3）。
  - 新增 `backend/app/modules/task/output_settings.py`：`OutputSettingsCatalog`（`load`、`from_data`、`declaration`、`common_fields`）、`OutputSettingsEntry`、`FieldEntry`、`RejectedKeyEntry`、`FieldKind`、`PreviewKind`、`SettingsProblem`、`ProblemCode`、`OutputSettingsError`、`validate_output_settings`，模組層常數 `OUTPUT_SETTINGS_CATALOG = OutputSettingsCatalog.load(OUTPUT_SETTINGS_FILE, OUTPUT_TYPE_CATALOG)`。`min_not_below_max` 的 `path` 指向最小值、`too_few_items` 指向清單本身（D1）。
  - 新增案例清單 `backend/tests/unit/task/output_settings_cases.json`，形狀照 D1：`declaration` 只帶檢查會用到的屬性，共通的 `allow_bypass` 寫在 `fields` 最後。每一種 `kind` 的每一條規則各一正一反；D1 的缺值判定各一例（必填的鍵不存在、`null`、空清單 → `required`；`dimension_list` 空陣列只回 `too_few_items`；`""` 與只有空白的文字 → `blank_text`；`choice` 的 `""` → `not_an_option`；選填的鍵不存在與選填 `number` 的 `null` → 沒有問題）；`wrong_type` 的布林冒充數字與 `NaN`；`unknown_key`、`rejected_key`、`retired_key`、路徑與排序；含 spec「問題清單的形狀與排序」與「序列標註不接受允許重疊」兩例。
  - 新增轉換輔助 `backend/tests/unit/task/output_settings_case_support.py` 的 `entry_from_case(output_type, declaration)`（D1）。
  - 先寫測試：
    - `backend/tests/unit/task/test_output_settings.py`：正式宣告載入成功、八種恰好各一份、每一種 `fields` 最後是 `allow_bypass`；spec「設定宣告不合規則時服務起不來」的八種違規各一例、錯誤列出全部問題；「無法判定只宣告一處」；`[03-02-S152]` 的宣告那一半（`free_text` 的欄位不含 `show_reference`、`show_reference_to_annotator`，兩者在 `retiredKeys`）；`[03-02-S151]` 的宣告那一半（`sequence_tagging` 的欄位 key 只有 `entities`、`snap_unit`、`allow_bypass`）；「預設設定都沒有問題」（中英文各八份）。
    - `backend/tests/unit/task/test_output_settings_cases.py`：讀案例清單，經 `entry_from_case` 轉換後以 parametrize 逐筆比對 `validate_output_settings` 的結果；`[03-02-S150]` 的規則那一半；確認檢查後的輸入沒有被改動。
  - 驗證：`cd backend && uv run pytest tests/unit/task/test_output_settings.py tests/unit/task/test_output_settings_cases.py tests/unit/test_size_limits.py`；`uv run mypy --strict app`。[@backend-developer]
- [x] 1.2 回應帶上 `settings`（sd §元件清單 Service、Schemas 列、§關鍵情境「設定欄位由平台的清單產生」；api-contract §Response、§TaskSettingField；spec `task-creation`「建立選項的內容、語言與標頭」「第一步不送出資料集且建立選項碰不到答案」）：
  - `backend/app/modules/task/schemas.py`：`TaskCreationOutputType` 加 `settings: TaskOutputSettings`；新增 `TaskOutputSettings`、`TaskRejectedKey`、以 `kind` 為 discriminator 的九種欄位與子型別（`TaskLabelItem`、`TaskLabelNode`、`TaskSettingChoice`、`TaskDimension`、`TaskDimensionKeys`），以 `ResponseModel` 為底、camelCase，不用 `Any`。
  - `backend/app/modules/task/service/creation.py`：`TaskCreationService` 多注入 `OutputSettingsCatalog`，組輸出類型時附 `settings`，共通欄位附加在最後，字與 `text` 的預設值取請求語言；`get_task_creation_service` 以三個模組常數組出。
  - 先寫測試（擴充既有檔）：
    - `backend/tests/integration/task/test_task_creation_options.py`：「中文的建立選項」「英文的建立選項」照新的 Then；「建立選項不帶任務列表的分組」改成三個鍵；新增「每一種輸出類型帶著設定宣告」「設定宣告的字隨語言」。
    - `backend/tests/integration/task/test_task_creation_options_isolation.py`：「以標記員身分讀建立選項取不到答案」加上「任何 `fields` 都沒有參考答案的鍵」；「名單隨設定改變而不改程式」的替身設定加上替身宣告。
    - 新增 `[03-02-S143]` 的後端那一半：以替身名單、替身大分類與替身宣告多一種 `sentiment_score`（`kind` 與 `preview` 同單維度），經 `app.dependency_overrides[get_task_creation_service]` 讀取，回應帶它與它的 `settings`。
  - 驗證：兩種資料庫各跑 `cd backend && uv run pytest tests/integration/task/test_task_creation_options*.py -m 'not redis'`。[@backend-developer]
- [x] 1.3 依實作校正常駐文件，並重新產生 openapi.json 與前端型別，確認與 api-contract 一致：
  - `docs/diagrams/architecture/backend-modules.mdx`：§預定模組與資料表歸屬 的 `task` 列、§task 的分層表、§03-02 新增任務 的設定宣告一條、Class 圖與 Sequence 圖，照實作校正，§決策紀錄 新增一列。
  - `docs/diagrams/architecture/endpoint-authorization.mdx`：`getTaskCreationOptions` 那一列的遮蔽欄與來源欄照實作，§決策紀錄 新增一列。
  - 在 repo 根目錄執行 `pnpm api:sync`。預期差異只有：`TaskCreationOutputType` 多必有的 `settings`；新元件 `TaskOutputSettings`、`TaskRejectedKey`、九種欄位元件（`kind` 為單值 enum，`fields.items` 是帶 `discriminator.mapping` 的 `oneOf`）、`TaskLabelItem`、`TaskLabelNode`（遞迴）、`TaskSettingChoice`、`TaskDimension`、`TaskDimensionKeys`；`preview` 是八值 enum；路徑、method、`operationId`、`tags`、回應碼與其餘元件沒有差異；`frontend/src/api/generated/` 多出對應型別與 MSW mock。逐一核對後提交。
  - 跑 `pnpm check:specs`、`node scripts/check-citations.mjs --strict` 與共同約定的後端全套檢查七項；前端全套檢查確認第一步沒有因型別多一個欄位而壞掉。[@backend-developer]

## 2. 前端共用層（2.1～2.4 可平行，2.5 在它們全部完成後做）

- [x] 2.1 【共用層】Accordion 原語（ui-design §共用層異動 第 1 列、§響應式與 a11y「面板」；spec `component-gallery`）：新增 `frontend/src/components/ui/accordion.tsx`（shadcn Accordion，`type="multiple"`；觸發鈕是原生 `<button>`，帶 `aria-expanded`、`aria-controls`，`:focus-visible` 外框；內容區 `role="region"`；`prefers-reduced-motion` 時不做過場）。先寫 `frontend/src/components/ui/accordion.test.tsx`：多個同時展開、Enter 與 Space 切換、`aria-*` 關聯、收合時內容不在 Tab 順序。驗證：`pnpm --filter frontend test src/components/ui/accordion.test.tsx`。[@frontend-developer]
- [x] 2.2 【共用層】Color Dot 原語（ui-design §共用層異動 第 2 列；`color-dot.md`；F6）：新增 `frontend/src/components/ui/color-dot.tsx`，只收尺寸，顏色由呼叫端以 inline style 傳入，不讀 `data-palette.css`。先寫 `frontend/src/components/ui/color-dot.test.tsx`：顏色原樣套用、對輔助技術隱藏、只用 `--radius-sm`。驗證：同上指令換檔名。[@frontend-developer]
- [x] 2.3 【共用層】Tooltip 原語（ui-design §共用層異動 第 3 列；`tooltip.md`）：新增 `frontend/src/components/ui/tooltip.tsx`（shadcn Tooltip；泡泡在觸發鈕上方，hover 或聚焦時出現，`Esc` 收起，`role="tooltip"`，觸發鈕帶 `aria-describedby`；底色 `--color-ink`、字 `--color-white`）。先寫 `frontend/src/components/ui/tooltip.test.tsx`：聚焦出現、`Esc` 收起且焦點留在觸發鈕、`aria-describedby` 指向泡泡。驗證：同上。[@frontend-developer]
- [x] 2.4 【共用層】Textarea 原語（ui-design §共用層異動 第 4 列；`input.md` 的 `.input-textarea`）：新增 `frontend/src/components/ui/textarea.tsx`（外觀同 Input：`--color-border-control` 框、`--color-primary` 焦點；支援 `aria-invalid`）。先寫 `frontend/src/components/ui/textarea.test.tsx`：與 Label 關聯、`aria-invalid` 時的框色、`maxLength` 原樣傳入。驗證：同上。[@frontend-developer]
- [x] 2.5 【共用層】元件展示頁與設計系統對照（D7；clarification Q15 更正；spec `component-gallery`「展示頁列出每個宣告的項目」「目錄依網址錨點標示目前區塊」「展示頁展示 Accordion、Color Dot、Tooltip 與 Textarea」）：
  - `frontend/src/pages/dev-gallery/variant-catalog.ts` 的 `gallerySections` 加 `color-dot`（Chip 之後）、`accordion`（Separator 之後）、`tooltip`（Toast 之後），共二十六個；展示頁加三個區塊，Input 區塊多一個 Textarea 樣本（標頭計數不變）。
  - `frontend/src/pages/dev-gallery/completeness.test.tsx`：`PRIMITIVE_SECTIONS` 加四個檔案（`textarea.tsx` 對到 `input`）；「新原語各有一個區塊」改成二十六個與新順序；新增 spec 的三個 Scenario。
  - `frontend/src/pages/dev-gallery/gallery-nav.test.tsx`：目錄連結數的 `toHaveLength(23)` 改成 26，「其餘不帶 `aria-current`」的數量改成 25；新增「目錄有指向 Color Dot、Accordion 與 Tooltip 的錨點」；既有「Metric 在 Card 與 Separator 之間」「Popover 與 Toast 相鄰」照舊通過。
  - `design/system/MASTER.md`「規格與實作對照」、`design/system/components/accordion.md`、`color-dot.md`、`tooltip.md` 的「程式實作」改成實作檔路徑，`input.md` 的「程式實作」補 `textarea.tsx`。
  - `design/system/design-gaps.md` 新增一條：原型 `renderSpanTaggingPreview`、`buildSequenceSpanAlertRow` 用的 `--color-danger`、`--color-danger-bg` 在 `tokens.css` 不存在，前端改用 `--color-error*`。
  - `design/system/components/button.md`「與前端 `Button` 變體的對照」補五列（ui-design §版面與控制項對照 變體表的五顆），「一致程度」寫「近似」並寫出底色、框線、字色與原型的差異。
  - 驗證：前端全套檢查；`node scripts/check-component-reuse.mjs` 通過。[@frontend-developer]

## 3. 前端：第二步的純規則、Worker 檢視與 store

- [x] 3.1 檢查規則（D1；ui-design §元件樹 非畫面程式 `validate-label-config.ts`；api-contract §共用的檢查規則；spec `task-label-config`「第二步的設定檢查」「檢查結果有固定的代碼與位置」「序列標註不接受允許重疊」）：新增 `frontend/src/features/task-management/task-new/label-config/validate-label-config.ts`（輸入宣告與一份設定，回 `{ outputType, path, code }[]`，排序同後端；不改輸入）。先寫轉換輔助 `label-config/validation-cases.test-helper.ts` 的 `declarationFromCase(declaration)`（D1），再寫 `validate-label-config.test.ts`：以相對路徑 import `backend/tests/unit/task/output_settings_cases.json`，經 `declarationFromCase` 轉換後以 `each` 逐筆比對；另以 `?raw` 讀 `backend/app/modules/task/output_settings.json` 核對 `task-new-fixtures.test-helper.ts` 的替身宣告與正式宣告一致；`[03-02-S150]` 的規則那一半；「標籤名稱重複不擋」。驗證：`pnpm --filter frontend test src/features/task-management/task-new/label-config/validate-label-config.test.ts`。[@frontend-developer]
- [x] 3.2 設定值、讀進舊設定與 store（D5、D6；ui-design §狀態管理；spec `task-creation`「第二步的設定在換步與切換頁籤時保留」、`task-label-config`「讀進帶舊設定的設定會清掉它」「自由文字沒有顯示參考答案的設定」）：
  - 新增 `label-config/output-config.ts`：`defaultSettings(declaration, locale)`（深拷貝）、`normalizeLoadedSettings(declaration, settings, locale)`。
  - 修改 `task-new/task-new-draft-store.ts`：加 `outputSettings`；`setOutputTypeKeys` 時新加的用預設值、取消的刪掉、保留的不動；`setOutputSetting(outputType, key, value)`；`setStep` 收 `1 | 2 | 3`；清除時一併清掉。
  - 先寫測試：`label-config/output-config.test.ts`（`[03-02-S153]` 的規則那一半：讀進舊設定被移除並補說明預設值、檢查沒有問題；「空白的說明不被補值」；`[03-02-S152]` 的設定那一半：預設的自由文字設定恰好四個鍵）；`task-new/task-new-draft-store.test.ts` 擴充（取消一種只移除那一種、回第一步再回來保留、清除後是空的、預設文字取進第二步時的語言）。
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/label-config/output-config.test.ts src/features/task-management/task-new/task-new-draft-store.test.ts`。[@frontend-developer]
- [x] 3.3 預覽的純規則（D3；ui-design §元件樹 非畫面程式；spec `task-label-config`「預覽的先後與標題固定」「預覽的文字只取輸入欄位」「序列標註預覽的圈選」「選取吸附只影響落點」）：新增 `label-config/preview-order.ts`、`preview-text.ts`、`span-rules.ts`、`snap-selection.ts`，各配同名 `*.test.ts`：
  - `preview-order.test.ts`：`[03-02-S173]` 的順序那一半；勾選順序不影響；只排已選的。
  - `preview-text.test.ts`：`[03-02-S154]` 的取值那一半（輸入是空字串時是空的，不回退到背景、輸出或範例文字）；沒有資料集時回範例文字；500 字與項目對 300 字截斷；項目對小標用欄位原名；對話串依對應組出逐則的發言編號、發言者、文字，回覆對象為空值時標為根發言；`count` 大於帶回的則數時回傳未顯示的則數。正反兩組物件陣列：已確認的對話串回逐則；偵測到但取消提議、偵測不到（沒有字串子欄位）、確認前的物件陣列都回 `raw.json`，**不**回任何子欄位的字串（規格 §對話串欄位 第 4 條與補充條）；物件與數字也回 `raw.json`。輸入欄位的格子是 `omitted`、或 `firstRecord` 是 `null` 時回「無法預覽」的狀態，不當成空的，也不換成範例文字；`empty` 才是空的。
  - `span-rules.test.ts`：相交拒絕、完全落在內拒絕、相鄰允許（半開區間）。
  - `snap-selection.test.ts`：「詞」對齊到詞界；移除 `Intl.Segmenter` 時退回不吸附，回傳的設定值不變。
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/label-config/`。[@frontend-developer]
- [x] 3.4 Worker 的第一筆預覽檢視（D4；P1；api-contract §預覽的資料不經 API）：
  - 修改 `task-new/dataset/record-views.ts`（加 `firstRecordView`、`FirstRecordCell` 的 `text`／`raw`／`empty`／`omitted` 四種、`PREVIEW_TEXT_MAX = 500`、`PREVIEW_TURNS_MAX = 50`、`PREVIEW_TURN_TEXT_MAX = 500`）、`dataset/field-profile.ts`（`SourceSummary` 加 `firstRecord: FirstRecordView | null`）、`dataset/summary-budget.ts`（`firstRecord` 不屬於必要部分，排在 #759 的第 1–4 步**之後**、最後才填，只用剩下的預算並以 `FIRST_RECORD_BUDGET = 1_000_000` 為上限；先放每欄一個 `omitted` 的骨架，放不下就是 `null`；再依欄位順序換成實際內容，放不下的那一格與之後的留 `omitted`；最後一則一則填 `turns`，`count` 照實）、`dataset/dataset-worker.ts` 與 `dataset/worker-messages.ts`（帶上新欄位並驗證訊息形狀）。
  - 先寫測試（擴充同目錄既有檔）：
    - `record-views.test.ts`：800 字字串回 500 字、原長度 800、`truncated: true`；物件與數字回 `raw.json`（`JSON.stringify(value, null, 2)` 的前 500 字）；物件陣列另帶 `turns`，每則只帶字串、數字（轉字串）與 `null` 的子欄位；80 則的對話串 `count` 是 80、`turns` 是 50 則；沒有鍵或 `null` 回 `empty`。
    - `summary-budget.test.ts`：
      1. 必要部分剛好放進 `SUMMARY_BUDGET` 的檔案：仍讀得出來；`firstRecord` 放不下的格子是 `omitted`，不是 `empty`；連骨架都放不下時 `firstRecord` 是 `null`。
      2. 剩下的預算足夠時：`firstRecord` 完整，每一格都是 `text`、`raw` 或 `empty`，對話串的 `turns` 有前 50 則、`count` 是實際則數。
      3. 剩下的預算只夠一部分對話串時：`turns` 截在整則、`truncated: true`、`count` 不變。
      4. 以 #759 讀得出來的最寬檔案（必要部分剛好放進 `SUMMARY_BUDGET`，清單標題的列、對話串偵測的列與自動文字都盡量填滿）分別產生有與沒有 `firstRecord` 的摘要：除了 `firstRecord` 這個欄位，兩份摘要序列化後**逐位元相同**，也就是第一步的表格列、清單標題的列、對話串偵測的列與自動文字都沒有因 `firstRecord` 少掉任何東西；#759 既有的清單標題與對話串偵測測試照樣通過。
    - `worker-messages.test.ts`：缺 `firstRecord` 或形狀不對的訊息被拒。
    - `draft-dataset.test.ts`：多檔時取第一個取得出紀錄的檔案、換資料列來源時跟著換。
  - 驗證：`pnpm --filter frontend test src/features/task-management/task-new/dataset/ src/features/task-management/task-new/draft-dataset.test.ts`；前端全套檢查。[@frontend-developer]

## 4. 前端：第二步的畫面與第三步骨架

- [x] 4.1 設定面板（D2；ui-design §元件樹 `LabelSettingsPanel` 子樹、§設定面板、§文案 §版面、面板與欄位；spec `task-label-config`「每一種已選輸出類型各一個面板」「面板的設定欄位依輸出類型的宣告產生」）：新增 `label-config/settings/` 的 `label-settings-panel.tsx`、`output-type-panel.tsx`、`config-field.tsx`（對 `kind` 窮舉）、`label-list-field.tsx`、`snap-unit-field.tsx`、`tag-list-field.tsx`、`dimension-cards.tsx`、`instruction-field.tsx`、`number-field.tsx`、`toggle-card.tsx`；`taskNew` 語言檔（`frontend/src/lib/i18n/locales/zh-TW/taskNew.json`、`en/taskNew.json`）加 `labelConfig.*`。先寫同名 `*.test.tsx`：`[03-02-S70]`、`[03-02-S71]`、「面板依第一步的勾選順序編號」、「面板標題可以用鍵盤開合」、「關係識別標示依賴實體辨識」、`[03-02-S72]`、`[03-02-S118]`、`[03-02-S119]`、`[03-02-S151]`、「實體辨識的欄位與預設值」、「清單新增鈕依語境改字」、「多標籤這次是一層清單」、「每一種都有無法判定開關」、`[03-02-S152]` 的面板那一半；語意類型標籤列的 Enter、逗號、輸入法組字中不新增、重複不加。驗證：`pnpm --filter frontend test src/features/task-management/task-new/label-config/settings/`。[@frontend-developer]
- [x] 4.2 預覽的共通部分（ui-design §元件樹 `LabelPreviewPanel` 子樹、§預覽的共通規則；spec `task-label-config`「預覽的文字只取輸入欄位」「通用輸入區塊與背景依輸出類型的宣告」「預覽的先後與標題固定」「預覽隨設定更新且只刷新那一塊」）：新增 `label-config/preview/` 的 `label-preview-panel.tsx`、`evidence-block.tsx`、`generic-input-block.tsx`、`dialogue-thread.tsx`、`output-preview.tsx`、`output-preview-registry.ts`（以 `preview` 為鍵，D2）。先寫同名 `*.test.tsx`：`[03-02-S79]`（只在元件測試驗，Q10）、`[03-02-S80]`、`[03-02-S81]`、`[03-02-S82]`、`[03-02-S83]`、`[03-02-S84]`、`[03-02-S85]`、`[03-02-S86]`、`[03-02-S173]`、「序列標註與自由文字沒有卡片標題」、「實體辨識與關係識別是兩塊獨立預覽」、「改設定預覽立刻更新」、「項目對的兩個小標」、「對話串一則一列且根發言不縮排」、「對話串超過 50 則時註明只顯示前 50 則」（「…還有 30 則發言未顯示」）、「沒有確認成對話串的物件陣列照原始內容呈現」、「偵測不到對話串的物件陣列照原始內容呈現」、「放不下的欄位明說無法預覽」、「長文字截斷」；登錄表對 `PreviewKind` 窮舉。驗證：`pnpm --filter frontend test src/features/task-management/task-new/label-config/preview/`。[@frontend-developer]
- [x] 4.3 序列標註、實體辨識與關係識別的預覽（ui-design §八種預覽互動 前三列、§元件樹 共用的作答零件；Q15 的拒絕回饋 token；spec `task-label-config`「序列標註預覽的圈選」「選取吸附只影響落點」「實體辨識預覽兩種順序都支援」「關係識別預覽的建構器」）：新增 `preview/sequence-tagging-preview.tsx`、`entity-recognition-preview.tsx`、`relation-preview.tsx`、`answer-chip.tsx`、`span-text.tsx`、`marked-span-list.tsx`、`span-rejection.tsx`。先寫同名 `*.test.tsx`：`[03-02-S87]`–`[03-02-S93]`、`[03-02-S101]`、`[03-02-S102]`、`[03-02-S163]`、`[03-02-S164]`、`[03-02-S165]`、「退回取消上一步」、「沒有實體來源時是空的建構器」；`omitted` 的兩例：序列標註與實體辨識的可圈選原文來自 `omitted` 的格子時，不畫可圈選的原文、只顯示「這一欄內容太大，無法預覽」的說明，類型 chip 照常但圈不了任何範圍；關係識別預覽的既有實體由 props 傳入，`[03-02-S101]`、`[03-02-S102]` 以固定的兩個實體與一列三元組當前置資料（Q17），產品畫面上傳空陣列、不另造示範實體；不寫「選到不是既有實體的文字」（S95，#761）；拒絕回饋用 `--color-error*` 並有 `role="alert"` 的文字。驗證：同 4.2 指令。[@frontend-developer]
- [x] 4.4 單一標籤、多標籤、維度與自由文字的預覽（ui-design §八種預覽互動 後五列；spec `task-label-config`「單一標籤與多標籤預覽」「維度預覽的滑桿與數字欄位」「自由文字預覽」）：新增 `preview/single-label-preview.tsx`、`multi-label-preview.tsx`（一層勾選，Q3）、`dimension-preview.tsx`、`regression-slider.tsx`、`free-text-preview.tsx`（作答框用 2.4 的 Textarea）。先寫同名 `*.test.tsx`：「單一標籤只能選一個」、「多標籤勾到上限後其餘停用」、`[03-02-S115]`、`[03-02-S116]`、`[03-02-S117]`、`[03-02-S146]` 的預覽那一半、`[03-02-S120]`、`[03-02-S122]`、`[03-02-S155]`、「沒有指定輸出欄位時作答框不預填」、「序列標註加自由文字仍有輸入內容卡」、「放不下的欄位明說無法預覽」的自由文字輸入內容卡那一半、自由文字作答框的預填來源是 `omitted` 時作答框是空的、上方顯示「這一欄內容太大，無法預覽」的說明（不是預填值，也不是沒有指定輸出欄位時的樣子）（Q18：只有和 `preview === "entity_spans"` 一起選時才不畫輸入內容卡）、`[03-02-S154]` 的畫面那一半。驗證：同 4.2 指令。[@frontend-developer]
- [x] 4.5 第二步卡片、離開條件、第三步骨架與頁面接線（D5；ui-design §頁面與路由 §進入、離開與返回、§什麼時候才能離開第二步、§文案 §阻擋訊息；spec `task-creation`「四個步驟的操作列與第三步骨架」「離開第二步的三個條件」「第二步的設定在換步與切換頁籤時保留」、`task-label-config`「第二步分成標記設定與標記預覽兩塊」「第二步的設定檢查」「阻擋訊息即時出現且只列第一個」「新增一種輸出類型不必改流程」）：
  - 新增 `label-config/step-two-card.tsx`、`label-config/label-config-workspace.tsx`、`label-config/settings/step-two-blocker.tsx`、`label-config/step-two-conditions.ts`、`task-new/step-three-skeleton.tsx`；修改 `task-new/task-new-view.tsx`、`task-new/wizard-action-bar.tsx`（如需）、`task-new/step-indicator.tsx`（第三格目前）；刪除 `task-new/step-two-skeleton.tsx`。
  - 先寫測試：
    - `label-config/step-two-conditions.test.ts`：`[03-02-S76]` 的規則那一半（替身 `hasUnsaved: true` 時不能前進、設定不被改寫）、「設定內容有錯時擋下前進」、「沒有設定內容區時用預設值就能前進」。
    - `label-config/step-two-card.test.tsx`：`[03-02-S77]`、`[03-02-S144]`–`[03-02-S149]`（「下一步」不能點、訊息字面照 ui-design §阻擋訊息、`aria-invalid` 與 `aria-describedby`）、「兩個面板都有問題時只列第一個」、「收合的面板有問題時訊息照樣出現」、「用預設值進來沒有紅字」、「這次沒有設定檔工具卡」。
    - `task-new/task-new-view.test.tsx` 擴充：「填完第一步才能進第二步」（焦點在卡片標題）、「第二步過關進第三步骨架」、「從第三步骨架回第二步設定還在」、「回第一步再回來設定還在」、「取消一種輸出類型只移除那一種」、「確認離開後第二步的設定與預覽資料一起清掉」（store 的 `outputSettings` 與各來源的 `firstRecord` 都清掉）。
    - `frontend/src/app/task-new-page.step-two.test.tsx`（新增，經真 router 與外殼）：「切回頁籤還原第二步的設定」、`[03-02-S143]` 的畫面那一半（MSW 回替身建立選項多一種 `sentiment_score`，第一步選得到、第二步有它的面板與滑桿預覽、進度指示仍是四步）、`[03-02-S214]`（六種情境各走到第二步，預設值讓「下一步」可以點）、「寬螢幕上設定在左預覽在右」「窄螢幕上設定在上預覽在下」以 `matchMedia` 替身驗排列方向。
  - 依實作校正 `docs/diagrams/architecture/frontend-routes.mdx`：§路由 的新增任務列、§頁面與功能元件 `TaskNewPage`（`label-config/`、第三步骨架、四個新原語）、§已知限制，§決策紀錄 新增一列。
  - 驗證：前端全套檢查；`pnpm check:specs`、`node scripts/check-citations.mjs --strict`。[@frontend-developer]

## 5. E2E：真實路由的第二步旅程

- [x] 5.1 新增 `e2e/task-management/task-new-step-two.spec.ts`（資料集以 `e2e/shared/fixtures/task-new-datasets.ts` 組出 `Buffer`；授權用既有 `storageState`）：
  - 主要旅程：上傳兩個檔案、指定輸入與輸出、選序列標註與單一標籤、進第二步，面板與預覽照 spec；把 PER 改名、在預覽上圈選並點類型；進第三步骨架再回第二步，設定在、試標清空。
  - 「第二步設定與試標都不送出」：記錄期間所有請求，除了 `GET /api/v1/task-creation-options` 與外殼本來就有的，沒有其他對 `/api/v1/` 的請求；之後任務數不變。
  - 「第二步的設定與試標不進瀏覽器儲存」：讀 `sessionStorage`、`localStorage` 與 IndexedDB。
  - 「切回頁籤還原第二步的設定」：點側欄「儀表板」不跳確認，切回停在第二步。
  - S154 不在 E2E 驗：第一步把空的輸入當成缺值，真實路由進不了第二步。依 clarification Q19 只以元件測試驗（`preview-text.test.ts` 驗值、`free-text-preview.test.tsx` 驗畫面）。
  - 視窗 1470 與 390 各跑一次版面（兩欄並排與上下排列）。

  驗證：`E2E_BASE_URL=http://localhost:5760 E2E_API_URL=http://localhost:8760 pnpm --filter e2e test task-management/task-new-step-two.spec.ts`。[@frontend-developer]

- [x] 5.2 ledger 的 `owner`：只為兩層都完整驗同一個 ID 的情形在 `scenario-ledger.json` 加 `owner`（以實際標註為準，例如 `03-02-S143`、`S154`）。`partial` 條目與 `03-02-S47` 改指 #779 不在這裡動，由 ops 在驗收後處理（見 Workflow follow-up）。驗證：`node scripts/check-scenario-coverage.mjs --check-input` 通過；`pnpm check:scenarios --page 03-02 --kind NO_OWNER,OWNER_UNTAGGED,OWNER_NOT_NEEDED,MALFORMED,UNKNOWN_ID` 回報 0 個 finding。[@frontend-developer]

## 6. 開發文件：任務設定的片段表

- [x] 6.1 校正 `docs/development/architecture.mdx` §任務設定 的片段表（clarification Q13）：key 改成 `single_dimension`、`multi_dimension`；實體辨識補 `snap_unit`；自由文字補 `input_instruction`、`output_instruction`；補共通的 `allow_bypass`，寫明由平台統一附加；照 1.1 落地的 `output_settings.json` 核對每一列。依 doc-writing 只寫現況，在文末決策紀錄加一列。驗證：`pnpm check:specs`、`node scripts/check-citations.mjs --strict`。[@technical-writer]

## 7. 整合檢查

本組只做跨組的整合檢查，不補前面各組欠的測試或文件。

- [x] 7.1 後端整體：兩種資料庫各跑 `cd backend && uv run pytest -m 'not redis'`，回報摘要與 skipped 數，PostgreSQL 回合 0 skipped；`uv run ruff check . && uv run ruff format --check . && uv run mypy --strict app && uv run lint-imports`；後端契約漂移沒有差異；`git diff --stat origin/main -- backend/app/core backend/alembic` 沒有任何檔案。[@backend-developer]
- [x] 7.2 前端與 E2E 整體：前端全套檢查四項與前端契約漂移檢查；`E2E_BASE_URL=http://localhost:5760 E2E_API_URL=http://localhost:8760 pnpm --filter e2e test` 全套旅程（含既有的 `e2e/task-management/task-new*.spec.ts`）；`pnpm --filter e2e test:static`；`node scripts/check-component-reuse.mjs`、`pnpm check:specs`、`node scripts/check-citations.mjs --strict`、`pnpm exec openspec validate task-new-output-settings --strict` 都通過；`git diff --stat origin/main -- design/prototype design/system/tokens docs/specs` 沒有任何檔案。[@frontend-developer]

## Workflow follow-up

以下是驗收、歸檔與合併的參考資訊，不屬於實作 task；`ops` 不在 `rules.tasks` 的四個角色標記內，所以它的工作列在這裡。

- 全部 task 完成且工作區乾淨後交由 code-reviewer 審查（跨模型）；修正由實作角色另開 commit。再交由 acceptance-verifier 依 `openspec/config.yaml` 的 `operations.apply.guidance` 驗收。
- 驗收要點：
  - `acceptance.md` 的「規格頁驗收標準覆蓋」表列出 03-02 的 47 列；S76、S150、S152、S153 標「部分驗證 → #761」（規則已驗，設定內容區的畫面觸發移交）；S101、S102 標「部分驗證 → #761」（元件層已驗，產品畫面上的實體來源移交，Q17）。
  - S79 以元件測試驗（Q10）。
  - 「畫面對照」表以 ui-design §版面與控制項對照 的每一列，在 1470、1024、390 對照原型視圖；E1–E5 是已核可例外。
  - PR 本文的「待維護者確認」列出 ui-design 的待維護者確認表。
- ops，`scenario-ledger.json`（clarification §移出本次的驗收標準）：
  - 加 `03-02-S76`、`S150`、`S152`、`S153`：`status: "partial"`、`issue: 761`、`note`「規則由 #760 驗，設定內容區的畫面觸發由 #761 驗」。
  - 加 `03-02-S101`、`S102`：`status: "partial"`、`issue: 761`、`note`「元件層由 #760 以元件測試驗，產品畫面上的實體來源由 #761 的預填提供」。
  - `03-02-S47` 的 `issue` 從 760 改為 779，`note` 補「第二步預覽的對話串呈現由 #760 做，但不掛 S47」。
  - 驗證：`node scripts/check-scenario-coverage.mjs --check-input`。
- ops，移交清單（Q14）：
  - #761：S76、S150、S152、S153 的畫面那一半，S101、S102 在產品畫面上由資料集帶入實體的那一半，以及 design §#761、#762 的銜接點 的五列。
  - #779：S47「回覆對象留空就是根發言」在標記清單的下游呈現。
  - #775：§清單標題 第 6 條在標記清單上的呈現（沒有 ID）；註明 03-02 與 04-01 的兩處不一致（M5：`id` 的用途是輸出時一頁退回列號、另一頁給空字串；M6：發言者前綴與非文字形狀只在 04-01）**必須先由維護者以 spec-writing 統一**，#775 才能開工。
  - #760 本文「從 #759 移交的驗收」兩項勾成「已移交」並寫明接手單，不是「已驗過」。
- ops，規格實作進度（`AGENTS.md` §Spec delivery progress）：更新 `docs/specs/03-task-management/index.mdx` 規格一覽表 03-02 那一列的實作進度格：加上第二步五個小節的 47 列（其中 S76、S150、S152、S153、S101、S102 六列部分交付，餘下待 #761），把「S47……與 §清單標題 第 6 條……待 #760」改成待 #779、#775。
- 驗收通過後由 ops 執行 `/opsx:archive`，歸檔改動進同一張 PR，在合併之前完成。
