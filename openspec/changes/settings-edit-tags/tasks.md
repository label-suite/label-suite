# Tasks

不改產品程式。每個測試 task 在同一個 task 內交付測試與標籤；補測試時若發現行為與 Then 不符，停下回報，不在本 change 修。

## 1. 後端整合測試（S341）（可平行）

- [ ] 1.1 在 `backend/tests/integration/task/test_task_label_config_update.py` 新增整合測試，docstring 以 `[03-03-S341]` 開頭：先儲存 `labels.yaml`，再送 `configFileName: null` 與改過的 `config`，儲存後以 `getTaskSettingsDetail` 讀取，`configFileName` 仍為 `labels.yaml`（D3）；跑 `cd backend && uv run pytest tests/integration/task/test_task_label_config_update.py` 通過，並通過 `uv run ruff check .`、`uv run ruff format --check .`、`uv run mypy --strict app tests/support` [@backend-developer]

## 2. 前端單元測試（可平行）

- [ ] 2.1 `frontend/src/features/task-management/task-detail/settings/label-settings/label-settings-section.test.tsx`（既有 :102 測試）：標 `[03-03-S339]`，補斷言 `impact.requests()` 長度 0 且沒有 `alertdialog`（D2） [@frontend-developer]
- [ ] 2.2 `frontend/src/features/task-management/task-detail/settings/label-settings/label-settings-view.test.tsx`：新增 `[03-03-S342]` 測試，兩種輸出類型（一含必填、一不含），斷言只有含必填那一列有 `*`（D4） [@frontend-developer]
- [ ] 2.3 執行 `pnpm --filter frontend test -- label-settings-section label-settings-view`、`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck` 通過，不得出現 `any` [@frontend-developer]

## 3. e2e（依 2 之後；同一檔案的 task 依序做）

- [ ] 3.1 `e2e/task-management/task-settings-edit.spec.ts`：S336 測試（:228）名稱改為 `[07-02-S85][03-03-S336]`；S337 測試（:198）標 `[03-03-S337]` 並補切回後「儲存」按鈕可見；S338 測試（:212）標 `[03-03-S338]` 並補 dismiss 分支（選留在頁面後名稱欄位仍是改過的值、「儲存」可見）（D5） [@frontend-developer]
- [ ] 3.2 `e2e/task-management/task-settings-edit.spec.ts`：S100 測試（:310）名稱連寫 `[03-03-S100][03-03-S340]`，補「進編輯後沒有預填對應欄位」斷言（D1） [@frontend-developer]
- [ ] 3.3 `e2e/task-management/task-settings-edit.spec.ts` 標記設定編輯群組：新增 `[03-03-S339]` 旅程（改標籤 → 套用 → 儲存 → 直接回檢視，無 `alertdialog`，通知「標記設定已更新」）與 `[03-03-S341]` 旅程（以 `e2e/shared/task-settings.ts` 的 `storeConfigFileName` 存 `labels.yaml`，改一個視覺欄位，儲存後「設定檔」列仍為 `labels.yaml`） [@frontend-developer]
- [ ] 3.4 `e2e/task-management/task-settings.spec.ts` 標記設定檢視群組：新增 `[03-03-S342]` 測試，含 `required: true` 欄位的輸出類型那列有 `*`、另一列沒有；helper 不足時只在 `e2e/shared/task-settings.ts` 擴充寫設定的函式，不改產品程式；建不出來就停下回報，不降為 `partial`（D4） [@frontend-developer]
- [ ] 3.5 執行 e2e：`E2E_BASE_URL` 與 `E2E_API_URL` 指到空閒的埠，跑 `e2e/task-management/task-settings-edit.spec.ts` 與 `e2e/task-management/task-settings.spec.ts` 通過 [@frontend-developer]

## 4. Scenario ledger 與覆蓋檢查（依 1、2、3 之後）

- [ ] 4.1 `scenario-ledger.json` 新增 `03-03-S339`（`owner: "e2e"`）、`03-03-S340`（`status: "partial"`、`issue: 737`）、`03-03-S341`（`owner: "e2e"`）、`03-03-S342`（`owner: "e2e"`），note 依 design 的 Ledger 表，英文撰寫 [@frontend-developer]
- [ ] 4.2 執行 `node scripts/check-scenario-coverage.mjs --offline --page 03-03`，S336–S342 不再列為 UNMATCHED，且不出現缺 `owner` 的重複標籤；有缺漏就補 ledger 項目 [@frontend-developer]
- [ ] 4.3 執行 `pnpm check:specs` 通過 [@frontend-developer]

## 5. 規格實作進度（依 4 之後）

- [ ] 5.1 `docs/specs/03-task-management/index.mdx` 的 03-03 實作進度格依 `.claude/agents/ops.md` §規格實作進度補上 S336–S342（S340 算部分，接手 #737）；在 #737 本文補「從 #1114 移交的驗收」清單；只動 `規格一覽` 表的進度格（Q5、D6）。此為 `ops` 在歸檔步驟的工作，不派給實作角色。
