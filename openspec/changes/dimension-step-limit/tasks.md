# Tasks

順序：共用案例清單先寫、兩端各自確認紅燈，再各自轉綠（後端與前端可平行），接著契約確認、E2E、畫面比對，最後全部檢查。每個 task 同時交付測試與實作。測試標題開頭寫規格編號，格式 `"[03-02-S226][03-02-S227] …"`（編號緊接在字串的開頭引號後）。

## 1. 共用案例清單與兩端的紅燈

- [ ] 1.1 在 `backend/tests/unit/task/output_settings_cases.json` 先加主案例：0.1 到 0.3 配 0.2 通過、配 0.21 回 `step_exceeds_range`（顯示的差是 0.2）；0.2 到 0.7 配 0.5 通過（這兩組用一般浮點比較會被誤擋，才能證明整數比較）；再加 1 到 6 配 5 通過、配 7 回；剛好等於與除不盡通過；0.1 到 0.4 配 0.31 只用來驗顯示的差沒有雜訊；最小值不小於最大值時只有 `min_not_below_max`；同欄位多問題的順序；一個超過 20 位小數的案例；預設與範本不受影響。執行 `cd backend && uv run pytest tests/unit/task/test_output_settings_cases.py`，確認以目前的浮點比較是紅的，並把失敗的案例名稱記進 commit 說明 [@backend-developer]
- [ ] 1.2 前端確認紅燈（依賴 1.1 的案例清單）：前端讀取者 `frontend/src/features/task-management/task-new/label-config/validation-cases.test-helper.ts` 不改邏輯，執行 `pnpm --filter frontend test -- validate-label-config.test.ts`，確認新案例以目前的前端檢查器是紅的，失敗的案例名稱記進 commit 說明 [@frontend-developer]

## 2. 後端規則（可平行）

- [ ] 2.1 `backend/app/modules/task/output_settings_rules.py`：加私有 `_scaled`（整數換算，超過 20 位小數退回浮點）；`ProblemCode` 在 `step_not_positive` 之後、`too_few_items` 之前加 `step_exceeds_range`；`_dimension` 改用整數比較並加新規則；`backend/tests/unit/task/test_output_settings.py`、`test_output_settings_cases.py` 轉綠 [@backend-developer]
- [ ] 2.2 整合測試：`backend/tests/integration/task/test_task_create_validation.py`（`createTask`）與 `test_task_label_config_update.py`（`updateTaskLabelConfig`）各加一個間距過大案例，斷言 400、`TASK_CREATE_INVALID`／`TASK_SETTINGS_INVALID`、`field` 與 `code`、沒有寫入；已發布任務回 409 `TASK_NOT_DRAFT` 且不回 `step_exceeds_range` 在 `test_task_label_config_update.py` 加一個斷言。401、403、404 由授權測試證明，本單只核對它們仍涵蓋這兩個端點、不新增：`backend/tests/integration/task/test_task_create_authz.py`（建立任務）與 `test_task_settings_write_authz.py`（儲存標記設定，其中 `Write("label", …)` 一列）[@backend-developer]
- [ ] 2.3 重新匯出契約並確認與 api-contract 一致、沒有差異：`cd backend && uv run python -m app.scripts.export_openapi && git diff --exit-code -- openapi.json ../docs/diagrams/architecture/api.openapi.json`；`pnpm --filter frontend api:generate` 後前端型別也無差異；PR 說明寫「`openapi.json` 與 `error-codes.mdx` 查過，不需要改」。`backend-modules.mdx` 沒有新模組或類別，核對後不改 [@backend-developer]

## 3. 前端規則與顯示（可平行，與第 2 組無相依，只讀第 1 組的案例清單）

- [ ] 3.1 `frontend/src/features/task-management/task-new/label-config/validate-label-config.ts`：`settingsProblemCodes` 在 `step_not_positive` 之後加 `step_exceeds_range`；整數比較（`BigInt`，超過 20 位退回浮點）、最小值與最大值同改；差的格式化（依最長小數位數，退回時四捨五入到 15 位有效數字）；`validate-label-config.test.ts` 轉綠，新增格式化的案例 [@frontend-developer]
- [ ] 3.2 語系與訊息：`frontend/src/lib/i18n/locales/zh-TW/taskNew.json`、`en/taskNew.json` 加 `labelConfig.blocker.stepTooLarge`；`use-step-two-reason-message.ts` 與 `config-tools/config-error-text.ts` 認得新代碼，測試 `config-tools/config-error-text.test.ts` 確認貼上的設定內容顯示同一句、設定沒有被套用 [@frontend-developer]
- [ ] 3.3 預覽滑桿的停點：`frontend/src/features/task-management/task-new/label-config/preview/regression-slider.tsx`（停點是最小值、每次加一個間距、最後一格是最大值；拖曳連續移動、放開落到最近的停點；方向鍵、Home、End；目前值不在停點上時箭頭移到相鄰停點；小數間距照同一個小數位數整理），測試 `preview/regression-slider.test.tsx` 涵蓋 1–6 間距 2 是 1、3、5、6，間距 5 是 1、6，1–7 間距 2 是 1、3、5、7，2.5 的箭頭，小數間距沒有浮點雜訊；`preview/dimension-preview.tsx` 與 `dimension-preview.test.tsx` 隨之核對 [@frontend-developer]
- [ ] 3.4 欄位下方訊息，「全部問題」的來源：`step-two-conditions.ts` 除了第一個原因 `problem` 之外，另提供全部設定問題的清單（對每個設定檢查的問題取 `fragmentProblem`），`step-two-card.tsx` 把這份清單傳進面板；任務詳情的 `task-detail/settings/label-settings/label-settings-editor.tsx` 改用 `stepTwoProblems(chosen)` 的全部結果（今天只取第一個），彙總仍只傳第一個。`settings/field-a11y.ts` 改成接全部問題，有提示的欄位 `aria-describedby` 同時指向提示與自己的訊息；`settings/output-type-panel.tsx`、`settings/toggle-card.tsx` 往下傳全部問題（折疊面板的標題維持指向最下方那一行）；`settings/dimension-cards.tsx`、`label-list-field.tsx`、`tag-list-field.tsx`、`number-field.tsx`、`instruction-field.tsx`、`snap-unit-field.tsx` 各加欄位下方訊息；`settings/taxonomy-tree-field.tsx` 只核對、不重複加；共用 `frontend/src/components/field-error.tsx` 加 `overflow-wrap:anywhere`，訊息帶 `data-testid="settings-field-error"`；`label-settings-panel.tsx` 傳全部問題。測試 `step-two-conditions.test.ts`、`settings/editors.test.tsx`、`settings/label-settings-panel.test.tsx`、`step-two-card.test.tsx`、`label-settings-editor.test.tsx`、`label-settings-view.test.tsx` 涵蓋：兩處顯示、有提示的欄位同時指向提示與自己的訊息、改好後消失、預設沒有紅字、唯讀不顯示、已存草稿一打開就顯示（以替代的回應提供設定）、已發布凍結不顯示 [@frontend-developer]
- [ ] 3.5 長名稱：維度卡的欄位容器與格子加 `min-w-0`、名稱輸入框寬 100%，名稱換行不截斷；在 390 px、45 個沒有空白的字母量 `scrollWidth`（不大於 390），結果記進第 4 組的 E2E。依實作核對 `docs/diagrams/architecture/frontend-routes.mdx`（規劃時已改，正文只寫現況、沒有 issue 編號）[@frontend-developer]
- [ ] 3.6 驗證：`pnpm --filter frontend lint`、`typecheck`、`test`、`build`；契約漂移指令（見 `openspec/config.yaml` apply 段）[@frontend-developer]

## 4. E2E 與畫面比對

- [ ] 4.1 新增任務一條旅程，加在 `e2e/task-management/task-new-step-two.spec.ts`，標題開頭寫 `"[03-02-S226][03-02-S227][03-02-S228][03-02-S229] …"`：單維度 1–6 配 7 擋下且間距欄位下方與最下方兩處顯示；改成 0 時兩處顯示「間距要大於 0」（S227 的步驟）；改成 5 通過，滑桿用拖曳與鍵盤都只停在 1 與 6（S229）；改成 2 通過，停點是 1、3、5、6，`End` 到 6（S228）；390 px 長名稱 `scrollWidth` 不大於 390。執行 `pnpm --filter e2e exec playwright test task-management/task-new-step-two.spec.ts`（整個檔名；只寫 `task-new-step-two` 會同時選到 `task-new-step-two-handover.spec.ts`）[@frontend-developer]
- [ ] 4.2 任務詳情一條旅程，加在 `e2e/task-management/task-settings-edit.spec.ts`，標題開頭寫 `"[03-02-S226][03-02-S227] …"`：專案負責人在草稿按「編輯」，把間距改成 7 立即兩處顯示、「儲存」不能點，改成 0 兩處顯示，改好後可儲存；已發布任務的設定唯讀、沒有訊息。已存草稿一打開就顯示由 3.4 的元件測試負責（建立端點存不下間距過大的草稿，端對端無法準備）。執行 `pnpm --filter e2e exec playwright test task-management/task-settings-edit.spec.ts` [@frontend-developer]
- [ ] 4.3 校正 `openspec/changes/dimension-step-limit/style-map.json` 的網址、步驟與選擇器（TODO 改成實際值，間距過大的狀態用 E2E 的步驟輸入取得），執行 `node scripts/compare-prototype-impl.mjs openspec/changes/dimension-step-limit/style-map.json`，原樣貼進 `acceptance.md`；腳本量不到的以 `getComputedStyle` 補量 [@frontend-developer]

## 5. 合併前檢查

- [ ] 5.1 合併順序：本單沒有改 `task_create_rules.py`、兩份 `openapi.json`、`error-codes.mdx`，這四份與 #1199、#1147 沒有文字衝突。`docs/diagrams/architecture/frontend-routes.mdx` 的 `task-new` 一列與決策紀錄表頂端，三張單都可能改到：後合併的一張先把 `origin/main` 併進分支，手動解決這份檔案（本單只留自己那一句與一列紀錄），再重跑 2.3 的契約漂移指令，確認沒有本單造成的差異 [@backend-developer]
- [ ] 5.2 後端全部檢查：SQLite `cd backend && uv run pytest -m 'not redis and not lint'`；PostgreSQL 同指令加 `TEST_DATABASE_URL=...`，確認 0 skipped；`uv run ruff check . && uv run ruff format --check .`；`uv run mypy --strict app tests/support`；`uv run pytest -m lint -p no:xdist tests/lint` [@backend-developer]
- [ ] 5.3 前端與文件全部檢查：`pnpm --filter frontend lint`、`typecheck`、`test`、`build`、契約漂移；根目錄 `pnpm check:specs`；`pnpm check:scenarios` 的結束碼永遠是 0，要讀輸出，確認 `03-02-S226` 到 `S229` 不在 UNMATCHED 清單；`pnpm exec openspec validate dimension-step-limit --strict`；Prettier 格式化 `openspec/changes/dimension-step-limit/` [@frontend-developer]
