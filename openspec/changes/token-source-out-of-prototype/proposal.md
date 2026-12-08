# Proposal

## Why

design token 的宣告目前放在 `design/prototype/assets/tokens.css` 與 `data-palette.css`，前端建置、文件引用檢查、設計 Artifact 都直接讀 prototype 目錄裡的檔，prototype 的目錄因此不能自由調整，token 的正本也跟畫面原型綁在一起。#968、#969 已合併，不會再有同時修改 `tokens.css` 的 issue，維護者在 2026-12-07 裁定現在處理：正本移到 `design/system/tokens/`，prototype 與前端都改讀這裡，畫面不變。

## What Changes

- 新增 token 正本 `design/system/tokens/tokens.css` 與 `design/system/tokens/data-palette.css`：只放 token 宣告與註解（含行內註解），檔名沿用，五個區塊（淺色 `:root`、別名 `:root`、深色、資料色淺、資料色深）的順序、選擇器與宣告文字都不變，宣告的行號與原檔相同。
- prototype 的 `design/prototype/assets/tokens.css` 改為入口檔：依序載入字型、`@import` 正本、prototype 的元素規則，本身不宣告 token；`data-palette.css` 改為只 `@import` 正本。載入 `tokens.css` 的 17 個頁面與載入 `data-palette.css` 的 9 個頁面，`<link>` 都不改。
- prototype 的本機伺服另外開放 `design/system/tokens/`（只開放這一個目錄），讓 `pnpm prototype` 與文件站的 prototype iframe 都載得到正本；直接開檔（`file://`）以同一個相對路徑解析。
- 元件展示頁（`components-showcase.html`）的 token 列舉改為走進入口檔 `@import` 的正本，列出的 token 名稱與順序和搬移前相同。
- 前端的 token 取出改讀正本，缺檔時的錯誤訊息改寫成新路徑；`virtual:design-tokens.css` 的輸出與搬移前逐位元組相同（238 行、8396 位元組、SHA-256 `ebf3f8e6…7e90`），並把這份輸出留成常駐測試基準。
- 其他讀這兩個檔的地方改讀正本：前端對照層測試、dashboard e2e、Docker 建置內容（允許清單與 `COPY` 由 `design/prototype/assets` 換成 `design/system/tokens`）、設計 Artifact 的 token 產生腳本、文件引用檢查（色值表讀正本；同名檔解析優先正本；正本缺檔時報錯）。
- **BREAKING（貢獻流程）**：改 token 改的是 `design/system/tokens/`，不再是 `design/prototype/assets/`；在 prototype 入口檔宣告 token 不會進前端。治理照舊：改 token 仍過 Ready gate，`AGENTS.md`、`MASTER.md`、frontend-agent-rules F6 明文「改 `design/system/tokens/` 視同改畫面」。
- **BREAKING（CI 觸發）**：前端與 e2e 兩個 CI job 改由 `design/system/tokens/` 觸發，`design/prototype/assets/` 的異動不再觸發它們。
- 現行文件中講「token 在哪裡、改 token 改哪裡」的段落與行號引用改指正本（指向字型 `@import` 與元素規則的改指入口檔）；講「頁面載入哪個檔」的維持原文。ADR 與規則文件的決策紀錄、`openspec/changes/archive/`、打包輸出不改，唯一例外是 `bundle.css` 第 15 行註解的路徑與行號。
- 這次不改任何 token 的值、名稱與註解語意，不重跑設計交付包（`handoff/manifest.json`、`tokens.json` 不動），不改 `check-handoff-pin.mjs`。

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `design-token-mapping`：
  - 「建置只取 token 檔的自訂屬性」：兩個來源路徑與兩個缺檔 Scenario 的錯誤訊息改為 `design/system/tokens/…`；新增「取出結果與搬移前逐位元組相同」Scenario。
  - 「深色主題由 html 屬性切換」與「字級刻度含 13px 的 `--text-meta`」：Scenario 中「從實際的 token 檔取出」的路徑改為正本。
  - 新增 token 正本與 prototype 讀取的 Requirement：正本只有宣告；prototype 經入口檔、經伺服與直接開檔都載入正本，畫面與搬移前相同；元件展示頁列舉的 token 名稱與順序與搬移前相同。放在本 capability，因為它的目的就是「前端與 prototype 共用唯一的視覺基準」，不另立近似名稱的 capability。
  - 「設計系統產生物與 tokens.css 一致」與「別名改名後 prototype 畫面不變」：前者的產生來源改為正本加入口檔的元素規則，後者 Scenario 的「排除 `assets/tokens.css`」字面，是否需要改寫在 specs 階段逐條判斷。

其他 capability 不修改：`ci-quality-gates` 沒有寫 CI 觸發路徑表，容器編排驗證的觸發條件（任一 Dockerfile、`.dockerignore`）不變；`e2e-testing`、`component-gallery`、`frontend-routing` 沒有引用這兩個檔的路徑。

## 引用來源

- `docs/specs/`、PRD：無對應頁面。本單不改使用者可見的行為、角色與權限，依 config context 的技術 change 追溯格式改追溯到下列來源。
- ADR-005 D4（design token 寫一層對照）；frontend-agent-rules F6（語意色與資料色的來源）。
- `AGENTS.md` Project Board and Dispatch §Ready gate、§Dispatch；SDD Workflow §What `/sdd` authorizes。
- `design/system/MASTER.md` 第 26 行、第 178 行（§治理 token 列）。
- `docs/development/workflow/design-handoff.mdx` 步驟 4 與 `tokens.css` 變動的重跑表。
- `openspec/specs/design-token-mapping/spec.md`（上列 Requirement）。
- GitHub issue #967 任務項目，與留言「維護者裁定（2026-12-07，第二則）」「規劃中的決定（2026-12-08）」「設計階段的維護者裁定（2026-12-08）」。
- 待決問題：system-analysis Q1–Q13、system-design T1–T3 均已依上述留言定案，本提案沒有新增待決問題。

## Impact

- 設計資產：新增 `design/system/tokens/tokens.css`、`data-palette.css`；改寫 `design/prototype/assets/tokens.css`、`data-palette.css`、`design/prototype/components-showcase.html` 的 token 列舉。
- 前端：`frontend/build/extract-tokens.ts` 與其測試、新增基準 `frontend/build/fixtures/virtual-design-tokens.css`（加入 `.prettierignore`）、`frontend/src/styles/theme.test.ts`、`frontend/src/styles/theme.css` 註解；`e2e/dashboard/dashboard.spec.ts`。
- 工具與 CI：`scripts/serve-prototype.mjs`、`scripts/ci-changed-paths.mjs`、`scripts/build-design-artifact-tokens.mjs`、`scripts/check-citations.mjs` 與各自的測試。
- 容器：`.dockerignore`、`frontend/Dockerfile`、`docker-compose.yml` 註解；這次會觸發容器編排驗證。
- 治理與文件：`AGENTS.md`、`design/system/MASTER.md`、`docs/development/rules/frontend-agent-rules.mdx`、其他現行規則與架構文件、`.claude/` 與 `.agents/` 成對的 skill、agent 定義、`design/system/` 的設計文件與行號引用、`openspec/config.yaml` 的 `rules.ui-design`、常駐文件 `docs/diagrams/architecture/frontend-routes.mdx` 前端骨架節。
- 沒有 API、資料模型、後端、權限的異動；token 只有視覺值，不含任務資料或標準答案（Hard Rule 6），也不涉及任務類型（Hard Rule 5）。
- 已知後果：合併後設計交付包的釘選會落後（CI 只警告不擋），依既有流程之後重跑；正本不在 prototype 的 tree 裡，之後改 token 要手動觸發重跑交付包。

## 上游待回修

- **已解決**（clarification P1：`ui-ux` 已在 `ui-design.md` §常駐文件異動補列 `frontend-routes.mdx`，由實作者在 tasks 3.1 修改）。原問題：`ui-design.md` §常駐文件異動寫「本次無常駐文件異動」，但 `docs/diagrams/architecture/frontend-routes.mdx` 前端骨架節第 290 行寫明 `extract-tokens.ts` 讀 `design/prototype/assets/tokens.css` 與 `data-palette.css`，搬移後就不成立；system-design §文件更新範圍也把這一句歸給 ui-design。依 `rules.ui-design`，前端骨架有異動時要寫進這一節，屬明確問題，應退回 `ui-ux` 補上。
