# Tasks

前置：在 worktree `/Users/mandy610425/project/label-suite-oss/.claude/worktrees/issue-969-retire-token-aliases` 執行 `pnpm install`（依賴齊全才能跑前端與腳本檢查）。全程不使用 `git stash`、`git reset`；改前基準一律取自 main checkout `/Users/mandy610425/project/label-suite-oss`，不在 worktree 內暫存還原。

## 1. 前端別名檢查（紅燈先行）

- [ ] 1.1 `pnpm install` 後新增 `frontend/src/styles/token-aliases.test.ts`：常數 `RETIRED_ALIASES`（`--color-text-muted`、`--color-text-soft`、六個 `--color-{error,success,warning}-soft-{bg,border}`、`--fg-2`、`--fg-3`），以 `import.meta.glob("/src/**/*.{ts,tsx,css}", { query: "?raw", import: "default", eager: true })` 掃描並排除測試檔自己；比對用整名邊界 `(?![\w-])`。案例：清單每個名稱都比對得到自己（含 `--color-text-soft`）、`--color-primary-soft-bg`／`--color-error-bg`／`--color-ink-muted` 不被判命中、掃描路徑集合含 `src/styles/theme.css`、`it.each` 每個來源檔不含別名。確認紅燈：以合成輸入的案例（比對規則）先通過或失敗符合預期，並用暫時含別名的合成字串證明失敗訊息含檔名與別名（合成輸入，不改真實檔）。驗證：`pnpm --filter frontend test -- src/styles/token-aliases.test.ts` 依預期（真實 `frontend/src` 本來就 0 處，所以此時整體為綠，合成案例證明檢查有效）。[@frontend-developer]

## 2. tokens.css 標棄用（不改行為）

- [ ] 2.1 `design/prototype/assets/tokens.css` 淺色與深色兩區塊：7 個將刪別名的註解統一為 `/* deprecated alias of --color-xxx; removed in #969 */`（寫明對應正式名稱）；`--color-text-soft` 註解寫明已棄用、淺色同 `--color-ink-muted`、深色 `#A1A1AA` 與 `#9CA3AF` 不同、保留待維護者裁定、前端不得使用；更正 `--color-ink-muted` 註解（淺色 34 行、深色 212 行附近）不再宣稱 `--color-text-soft` 共用其值。只改註解。驗證：`git diff` 只有註解行變動；`pnpm --filter frontend build` 通過。[@frontend-developer]

## 3. prototype 49 處改名

- [ ] 3.1 先建立改前基準：在 main checkout 啟動 `pnpm prototype`（埠 4331，重啟 serve，以頁面文字確認不是舊內容），對 `ui-design.md` §附：驗證計畫第 2 點的頁面與狀態、淺色與深色，以 Playwright 逐元素擷取 `getComputedStyle`（`color`、`background-color`、`border-{top,right,bottom,left}-color`、`outline-color`、`box-shadow`、`text-decoration-color`、`fill`、`stroke`，另含 `caret-color`）存成 JSON 到 scratchpad（不入庫）。狀態網址以 `design/system/handoff/manifest.json` 的視圖 ID 為準。同時記下改前 `git grep` 計數：七個別名 49 處、`--color-text-soft` 206 處、`--color-primary-soft-bg` 處數。驗證：基準 JSON 檔存在且各頁 `html[data-theme]` 為預期值。[@frontend-developer]
- [ ] 3.2 對 `ui-design.md` §二所列 12 個檔案（`pages/task-management/task-config.css`、`task-new.html`、`task-detail.html`、`pages/admin/role-settings.html`、`user-management.html`、`pages/shared/sidebar.css`、`pages/account/profile.html`、`pages/annotation/annotation-workspace.html`、`annotation-workspace.config.js`、`annotation-list.html`、`pages/dashboard/dashboard.layout.css`、`components-showcase.html`，均在 `design/prototype/` 下）以精確字串置換 7 個別名為正式名稱（邊界 `(?![\w-])`，不換行，不動 `--color-text-soft` 與兩處後備色值，不動 `--color-primary-soft-bg`）。驗證：`git diff --word-diff=porcelain` 抽出的每個刪詞與增詞恰為對照表的一組；`git grep` 七個別名在 `design/prototype/` 除 `tokens.css` 外為 0；`--color-text-soft` 仍 206 處。[@frontend-developer]

## 4. 刪除別名並證明畫面不變

- [ ] 4.1 `design/prototype/assets/tokens.css`：刪 `:root` Semantic aliases 的 `--fg-2`、`--fg-3`（保留 `--fg-1`），再刪淺色區塊 7 個別名宣告與深色區塊 7 個宣告；`--color-text-soft` 兩區塊宣告保留。驗證：`git grep -nP -e '--(color-text-muted|color-(error|success|warning)-soft-(bg|border)|fg-2|fg-3)(?![\w-])' -- design/prototype` 為 0；`pnpm --filter frontend build` 通過；`pnpm --filter frontend test`（含 `token-aliases.test.ts`、`tokens-usage.test.ts`、`theme.test.ts`）通過。[@frontend-developer]
- [ ] 4.2 改後比對：在本 worktree 啟動 `PROTOTYPE_PORT=4332 node scripts/serve-prototype.mjs`，以與 3.1 相同的頁面、狀態、主題與腳本重新擷取，逐元素逐屬性比對基準 JSON，差異數必須為 0；另列斷言（`.status-submitted`／`.status-saved` 底色等於 `--color-success-bg`／`--color-warning-bg` 解析值、error 區塊底與邊框、`role-settings`／`user-management` warning 提示、`annotation-workspace.config.js` 注入元素）。並對 `tokens.css` 改前改後解析兩主題的所有保留 token 計算值，確認相同。結果（含任何縮小範圍的說明）記到 `acceptance.md` 要引用的 scratchpad 輸出，不入庫。驗證：差異報告為 0 差異。[@frontend-developer]

## 5. 文件與 SKILL.md

- [ ] 5.1 `design/system/components/status-pill.md`（15、16、30 行）、`design/system/brand.md`、`design/system/design-gaps.md`（29 行）、`design/system/artifact/project/README.md` 只改被刪 7 個別名的名稱；`brand.md:176`、`project/README.md:33` 與 `.claude/skills/label-suite-design/SKILL.md`、`.agents/skills/label-suite-design/SKILL.md` 第 45 行改成只說 `--color-text-soft` 已棄用保留（深色值與 `--color-ink-muted` 不同、待裁定、新元件用 `--color-ink-muted`），兩份 SKILL.md 內容一致，`project/README.md` 一併移除 `--fg-2`、`--fg-3` 的提及；不動 `bundle.css`、`status-pill.md` 48、50 行的語意描述。核對 `design-gaps.md:29` 引用的 `components-showcase.html:379` 行號仍對得上。驗證：`git grep` 七個別名在 `design/system/`（排除 `artifact/project/components/bundle.css`）與兩份 SKILL.md 為 0；`diff .claude/skills/label-suite-design/SKILL.md .agents/skills/label-suite-design/SKILL.md` 無差異（或與改前同樣的差異範圍）；`node scripts/check-citations.mjs --strict` 通過。[@frontend-developer]

## 6. 設計系統產生物

- [ ] 6.1 先實測 `node scripts/build-design-artifact-tokens.mjs` 在 `contrast` 清單引用不存在 token 時的行為（記錄結果）；再改 `design/system/artifact/token-usage.json`：刪 7 個別名與 `fg-2`、`fg-3` 旁注，`contrast` 清單已刪別名前景（`color-text-muted`）改 `color-ink-muted`（已有相同組合則刪重複項），`color-text-soft` 的旁注與 `contrast` 條目保留並補棄用說明；執行 `node scripts/build-design-artifact-tokens.mjs` 重新產生 `design/system/artifact/project/tokens.json`（不手改）。驗證：`node scripts/build-design-artifact-tokens.mjs --check` 通過；`tokens.json` 不含 7 個別名與 `fg-2`、`fg-3`、仍含 `--color-text-soft`。[@frontend-developer]

## 7. 整體驗證

- [ ] 7.1 殘留與計數：`git grep` 七個別名在 `design/prototype/`、`design/system/`（排除 `bundle.css`）、兩份 SKILL.md 為 0；`--color-text-soft` 在 `design/prototype/` 仍 206 處（兩處後備色值未動）；`--color-primary-soft-bg` 處數與改前相同；`git status` 確認未動 `docs/specs/`、`bundle.css`、`design/system/handoff/*`、`openspec/changes/archive/*`。驗證：上述 grep 輸出貼進 `acceptance.md`。[@frontend-developer]
- [ ] 7.2 全套檢查通過：`pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`、`pnpm --filter frontend test`、`pnpm --filter frontend build`、`node scripts/build-design-artifact-tokens.mjs --check`、`node scripts/check-citations.mjs --strict`、`pnpm check:specs`。不列本機 `notecraftapp build`。`scripts/check-handoff-pin.mjs` 的 WARN 為預期，不處理，PR 說明註記，並註記 `status-pill.md` 的「`-soft-bg` 比 `-bg` 更淡」語意敘述未動。驗證：各指令結束碼為 0。[@frontend-developer]
