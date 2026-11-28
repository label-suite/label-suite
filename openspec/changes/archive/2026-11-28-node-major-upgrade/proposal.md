# Proposal

## Why

PR #802 把前端映像升到 `node:26-alpine` 後，`compose` job 因 Node 26 映像沒有 corepack（`corepack enable pnpm` exit 127）而失敗；維護者 2026-11-28 裁定先維持 Node 22，Node 升版要整個專案一起評估（issue #827、#817、#797）；clarification Q1 決議整體升到 Node 26。目前 Node 版本散落在 `ci.yml` 15 處、`frontend/Dockerfile`、pre-commit 訊息與多份文件，沒有單一來源，也沒有 `engines`；CI 還有兩個 job 跑在已 EOL（2026-04-30）的 Node 20，Node 22 將於 2027-04-30 EOL，而 Dependabot 已不再自動開主版本更新，不處理就只能等 CI 紅燈才發現。

## What Changes

本 change 是工具鏈與建置環境變更，沒有 `docs/specs/` 業務規格、沒有 API、資料模型或畫面異動（`ui-design.md`、`api-contract.md` 皆「本次無變更」）。依 system-design 的設計：

- 以 `.nvmrc`（內容 `26`）作為 CI 的單一版本來源：`ci.yml` 全部 15 處 `setup-node`（含 `hooks`、`specs` 兩個原本是 Node 20 的 job）改讀 `node-version-file: .nvmrc`，不再寫死 `node-version`。
- `frontend/Dockerfile` builder 階段改用目標 Node 映像（維持 `@sha256` 摘要釘版），移除 `corepack enable pnpm` 與 `COREPACK_ENABLE_DOWNLOAD_PROMPT`，改為 `npm install -g pnpm@<版本>` 安裝 pnpm（Q2：建置工具的全域安裝不屬於 Hard Rule 3，解讀記在 `architecture.mdx` 決策紀錄），版本在建置時由 `package.json` 的 `packageManager` 讀出，`pnpm install --frozen-lockfile` 維持不變。
- 新增 `engines.node`（根目錄、`frontend/`、`e2e/` 三份 `package.json`，下限 `>=26.0.0`，不設 `engine-strict`）與 `.nvmrc`；只動 `engines`，不碰 `version` 欄位（Hard Rule 4），PR 說明要寫明。
- `scripts/tests/ci-workflow.test.mjs` 新增斷言：每個 `actions/setup-node` 步驟只用 `node-version-file: .nvmrc`；`.nvmrc` 格式；Dockerfile 的 `FROM node:<N>` 與 `.nvmrc` 一致且不含 corepack；三份 `engines.node` 下限主版本與 `.nvmrc` 一致；pre-commit 訊息版本一致（可選）。
- `scripts/git-hooks/pre-commit` 的最低版本訊息與 `scripts/build-design-artifact-tokens.mjs` 檔頭註解改為與新下限一致。
- 文件：`docs/development/workflow/local-development.mdx` 補 Node 先決條件，並寫明 Node 26 本機同樣沒有 corepack，需先自行安裝 pnpm（含 Windows Git Bash 前提）；`docs/development/architecture.mdx` §技術選型 新增 Node.js 一列、§決策紀錄 新增依據列；在 `dependency-policy.mdx` 加「Node 主版本」一節（Q4：Node 主版本不由 Dependabot 處理，由維護者在 Node 26 轉入 Maintenance（2027-10-20）前開評估單，#817 據此結案）。
- `@types/node` 維持 `^26`，不動，鎖檔不因此變動。
- pnpm 維持 `10.18.3`，不在本 change 升級（Q5）。
- 驗證失敗的處置（Q6）：不用 `pnpm.overrides`；能在本 change 修就修，否則整體退回 24（映像仍有 corepack）並另開 issue。驗證以 CI 全綠為準，Windows 本機實測是建議抽查，寫進 `acceptance.md` 人工步驟，不擋合併。實作第一步先驗 `node:26-alpine` 內建 npm，缺 npm 即停（見 tasks）。

沒有 **BREAKING** 的對外行為；對開發者的影響是本機 Node 需為 26 以上，且 Node 26 沒有 corepack，需先自行安裝 pnpm 10.18.3。PR 說明須寫明：只新增 `engines`、不動 `version` 欄位（Hard Rule 4）。

不包含：後端 Python 與其映像、`nginx`／`postgres`／`redis` 映像、pnpm 主版本升級、TypeScript 7、恢復 Dependabot 主版本更新（#817）、任何 `docs/specs/` 或 `design/prototype/` 變更。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

（`openspec/specs/` 已盤點：下列 capability 目前都沒有 Node 版本或 corepack 的 requirement，delta 皆為新增 requirement。）

- `ci-quality-gates`：CI 的 Node 版本只有 `.nvmrc` 一個來源、所有 `setup-node` 不得寫死版本；`ci-workflow.test.mjs` 對 `.nvmrc`、Dockerfile 映像主版本、三份 `engines`、pre-commit 訊息的一致性斷言。
- `container-runtime`：前端映像建置不依賴 corepack、pnpm 版本取自 `packageManager`、建置階段 Node 主版本與 `.nvmrc` 一致、執行期階段仍不含 Node。

`workspace-commands` 不建 delta（clarification「交給後續產出」允許 planner 判斷）：本機先決條件的可測部分只有 `engines` 與 pre-commit 訊息的版本一致，已併入 `ci-quality-gates` 的斷言；其餘（`engines` 只警告、nvm-windows 手動 `nvm use`）屬 pnpm 與工具行為及文件，沒有 `pnpm run bootstrap`／`dev` 行為上的新契約，寫成 requirement 會是空 delta。

## Impact

- 程式與設定：`.github/workflows/ci.yml`、`frontend/Dockerfile`、`.nvmrc`（新）、`package.json`、`frontend/package.json`、`e2e/package.json`（只加 `engines`）、`scripts/git-hooks/pre-commit`、`scripts/build-design-artifact-tokens.mjs`、`scripts/tests/ci-workflow.test.mjs`。`pnpm-lock.yaml` 與 `@types/node` 不動。
- 文件：`docs/development/architecture.mdx`（§技術選型、§決策紀錄含 Hard Rule 3 解讀）、`docs/development/workflow/local-development.mdx`、`docs/development/workflow/dependency-policy.mdx`。散落的「Node 22 以上」（NoteCraft 下限）不改。
- 驗證面：`docs-site`（NoteCraft）、`frontend`、`e2e`、`compose`、`scripts-tests`、`scripts-tests-windows`、`dependency-audit` 在 Node 26 下全綠；Vite 8、Playwright、esbuild 在 26 下未實測，失敗處置見上方 Q6。
- 無 API、資料表、migration、權限、錯誤碼或端點異動；不涉及 Hard Rule 5、6；後端模組與常駐文件（`backend-modules`、`error-codes`、`endpoint-authorization`）不動。
- 追溯來源（無 `docs/specs/` 規格可引用，依 spec-migration D4）：issue #827、#817、#797、PR #802、#825、#806；ADR-005（Node 不進 runtime）、ADR-008 D1（前端兩階段映像、`compose` job）；`AGENTS.md` Hard Rule 3、4；`docs/development/workflow/dependency-policy.mdx`；`.github/dependabot.yml`。事實查證日期 2026-11-28（Node 與 pnpm 狀態會過期，引用前需重查）。

## 待決問題（皆已解決）

system-analysis 1 到 10、system-design 11 到 15 全部已在 `clarification.md` 決議或定案（P1），本 change 沒有未決問題。

| 問題                                           | 解決位置                                                              |
| :--------------------------------------------- | :-------------------------------------------------------------------- |
| 1 目標版本                                     | Q1：Node 26，`@types/node` 維持 `^26`                                 |
| 2、13、14 pnpm 安裝方式與 Hard Rule 3          | Q2；技術預設「前端映像的 pnpm 安裝」                                  |
| 3 pnpm 是否升                                  | Q5：不升                                                              |
| 4、11、12 `engines`、`engine-strict`、`.nvmrc` | Q3；技術預設（不設 `engine-strict`、用 `.nvmrc`）                     |
| 5 兩個 Node 20 job                             | 技術預設：一起升                                                      |
| 6 `@types/node`                                | Q1：不動                                                              |
| 7 釘版                                         | 技術預設：Dockerfile 釘 digest、CI 只釘主版本                         |
| 8 版本寫在哪                                   | 技術預設：`architecture.mdx` 新增列，NoteCraft 的「Node 22 以上」不改 |
| 9 追蹤政策                                     | Q4：`dependency-policy.mdx` 新節                                      |
| 10、15 失敗處置與 Windows 驗收                 | Q6：退回 24；Windows 本機為建議抽查                                   |
