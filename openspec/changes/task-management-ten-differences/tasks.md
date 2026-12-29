# Tasks

依據：十處見 [ui-design.md](./ui-design.md) §十處（下稱 ui），行為見 `specs/`，選擇見 [design.md](./design.md)（下稱 D）。一位前端開發者，照編號做。

- **路徑**：`TN/` 是 `frontend/src/features/task-management/task-new/`，`AC/` 是 `frontend/src/components/answer-controls/`，`E/` 是 `e2e/task-management/`
- **TDD**：先寫失敗的測試再改；每個 task 的檢查通過就提交一次，以路徑 `git add`，不用 `git stash`
- **跑指定的測試**：`cd frontend && pnpm exec vitest run --maxWorkers=2 <檔案>`
- **前端檢查**：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend build`
- **E2E**：`E2E_BASE_URL=http://localhost:5515 E2E_API_URL=http://localhost:8515 pnpm --filter e2e exec playwright test --trace=off <檔案>`，一次一個檔案；別的 worktree 正在跑時等它結束
- 不改 `backend/`、`docs/specs/`、`design/prototype/`、`design/system/tokens/`；完整的測試只在 CI 跑

## 1. 設定欄位與字

- [x] 1.1 U01、U23：`TN/label-config/settings/field-frame.tsx` 抽出 `RequiredStar`，`dimension-cards.tsx` 用它，「新增維度」改成同寬、靠左。先寫失敗的測試，放 `TN/label-config/settings/config-field.test.tsx`、`editors.test.tsx`：「評分的欄位標出必填」（可存取名稱仍是「維度名稱」）、「新增維度和卡片同寬」的類別。驗證：以上與 `TN/label-config/step-two-card.test.tsx`；「前端檢查」 [@frontend-developer]
- [x] 1.2 U02、U08、U09：`taxonomy-tree-field.tsx` 的說明、`instruction-field.tsx` 的提示文字、`frontend/src/lib/i18n/locales/{zh-TW,en}/taskNew.json`（新增 `labelConfig.tree.help`，改英文的 `taskName.placeholder`）。先寫失敗的測試，放 `config-field.test.tsx`（「標籤選項的說明」兩種語言、平台給了 `hint` 時用平台的、「說明欄清空後的提示」）與 `TN/task-new-steps.test.tsx`（「英文的任務名稱例子」）。驗證：以上、`src/lib/i18n`；「前端檢查」（等 1.1） [@frontend-developer]

## 2. 樣子

- [x] 2.1 U14、U19、U20、U22：`TN/label-config/config-tools/config-format-buttons.tsx`、`TN/basic-info-card.tsx`、`TN/task-new-skeleton.tsx`、`TN/field-preview/field-preview-table.tsx`、`TN/leave-confirm-dialog.tsx`，共用的 `Card` 與 `Button` 不改。先寫失敗的測試，放 `config-format-buttons.test.tsx`（可切換與停用兩種）、`TN/field-preview/field-preview.test.tsx`、`TN/task-new-view.test.tsx`（卡片與骨架沒有陰影、「繼續編輯」的變體是 `outline`）。驗證：以上；「前端檢查」（D1；等 1.2） [@frontend-developer]

## 3. 對不到設定的標記

- [x] 3.1 U18：`AC/entity-palette.ts` 加 `UNLISTED_COLOR`，`AC/answer-settings.ts` 的 `colorFor` 找不到時用它；`paintColor(null)` 不變。先寫失敗的 `AC/unlisted-color.test.ts`：讀 `design/system/tokens/tokens.css`，照混合的比例算出淺色與深色在 `--surface-subtle`、`--card` 上的 20% 底，與清單標籤，六個都至少 4.5:1；不是調色盤的任何一色。改 `TN/label-config/preview/preview-source.test.ts` 裡「找不到時是框線色」那一條；在 `entity-recognition-preview.test.tsx` 加「類型不在設定裡」「後來加了那個類型」。驗證：以上、`src/components/answer-controls`、`src/features/annotation/annotation-workspace`（既有的斷言不改）；「前端檢查」（D2；等 2.1） [@frontend-developer]

## 4. E2E、比對與文件

- [x] 4.1 新增 `E/task-new-prototype-rulings.spec.ts`：「類型不在設定裡」（淺色與深色，量瀏覽器算出的對比）、「每一步的卡片都沒有陰影」、「欄位預覽放得下一句話」、「新增維度和卡片同寬」、「離開確認的繼續編輯」（和刪除確認的「取消」比對計算樣式），1470 與 390 寬、中文與英文；任務詳情的編輯設定另驗 U02、U20、U23。驗證：該檔 `--repeat-each=3`；既有的 `E/task-dialogs-look.spec.ts`、`task-new-preview-look.spec.ts`、`task-dataset-look.spec.ts`、`task-settings-preview-look.spec.ts`、`task-new-step-two.spec.ts` 各跑一次；`pnpm --filter e2e test:static`（等 3.1） [@frontend-developer]
- [x] 4.2 比對資料（D3）：`scripts/prototype-pages/task-management.differences.mjs` 刪掉 U01、U02、U08、U09、U14；U18 與 U03 到 U07、U10 到 U13（含 `U12-tags`）、U15 到 U17、U27、U28 移到 `known`，`spec` 換成 `ruling`（issue #1515），`open` 是空的。`task-management.mjs` 的 `new-leave-asked` 加量「繼續編輯」，名稱用 `dialog cancel`。跑 `node scripts/compare-prototype-pages.mjs task-management --out <暫存資料夾>`：結束碼 0、`0 new, 0 open`、0 error，最後沒有列出對不到的登記；每一張 `new-*` 的圖看過，淺色、深色、英文、手機。有新的差異就停下回報，不自己登記。驗證：貼出摘要那一行；`node --test scripts/tests/compare-prototype-pages.test.mjs`（等 4.1） [@frontend-developer]
- [x] 4.3 更新 `docs/development/workflow/prototype-comparison-report.mdx`：§第一批的結果 的數字、§未知差異 改成沒有，十處寫成已修正、18 處與 U18 剩下的移到 §已知差異 並連到 #1515，§待決 第 1 列刪掉，§決策紀錄 加一列；§已登記但還沒有裁定 的 16 筆由「等確認」改成已接受，移到 §已知差異，依據寫 #1515 同一次的裁定（clarification §主 session 的裁定），§待決 第 2 列一起刪掉；比對資料本來沒有這 16 筆的登記，不必改。驗證：`pnpm check:specs`；`pnpm exec prettier --check docs/development scripts openspec/changes/task-management-ten-differences`；`pnpm exec openspec validate task-management-ten-differences --strict`（等 4.2） [@frontend-developer]

## Workflow follow-up

- 主 session 以 `codex exec` 審查，CI 全部 `success`
- `acceptance-verifier`：規格頁驗收標準覆蓋寫不適用（沒有驗收標準列）；逐項對 issue 的工作項目與 delta 的 Scenario，附比對工具的摘要
- `ops`：任務列表的原型不是凍結頁，照現狀的裁定裡屬於它的（U03、U05、U16、U17、U21、U24、U25 等）依 `AGENTS.md` 的 Prototype sync 查有沒有同步單，沒有就開，逐條標做或不做；`task-new.html` 是凍結頁，不開
