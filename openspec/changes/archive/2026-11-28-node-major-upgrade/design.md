# Design

## Context

目前 Node 版本散落在 `ci.yml` 15 處 `setup-node`（13 處 22、`hooks` 與 `specs` 兩處 20）、`frontend/Dockerfile`、pre-commit 訊息與文件，沒有單一來源也沒有 `engines`。Node 26 的 Docker 映像沒有 corepack，`corepack enable pnpm` 會失敗（PR #802 的 `compose` job）。本 change 是工具鏈變更，沒有後端模組、API、資料表、權限或畫面異動（`system-design.md` §分層與類別、§資料模型異動、§權限檢查點；`api-contract.md`、`ui-design.md` 皆「本次無變更」）。動機見 proposal，不在此重述。

## Goals / Non-Goals

**Goals:**

- 全專案只有一個 Node 主版本（26），CI 的版本只有 `.nvmrc` 一個來源，其餘檔案的主版本由測試斷言一致。
- 前端映像不經 corepack 取得 pnpm，pnpm 版本維持單一來源（`packageManager`）。
- 有明文的 Node 主版本追蹤點，取代已停用的 Dependabot 主版本更新。

**Non-Goals:**

- 後端 Python 與其映像、`nginx`／`postgres`／`redis` 映像、pnpm 主版本升級、TypeScript 7、恢復 Dependabot 主版本更新（#817）、任何 `docs/specs/` 或 `design/prototype/` 變更。

## Decisions

各決策的選項比較與證據在 `system-design.md` §設計；以下只記最終採用與其決議出處。

### D1 目標 Node 26，`@types/node` 不動

來源：clarification Q1；system-design Q1、Q6。替代方案 24：支援期較短（Maintenance，EOL 2028-04-30），且 corepack 路線已無後續，問題只是延後；且需降 `@types/node` 並重產鎖檔。採 26 後 `@types/node ^26` 已對齊，鎖檔不變。

### D2 `.nvmrc` 為 CI 版本單一來源，Dockerfile 由測試斷言對齊

來源：clarification Q3、技術預設「`.nvmrc` 或 `.node-version`」；system-design §單一來源與 CI 設計。`.nvmrc` 內容 `26`。15 處 `setup-node` 全部改為 `node-version-file: .nvmrc`，兩個原 Node 20 的 job 一起升。Dockerfile 的 `FROM` 在建置前解析、讀不到 `.nvmrc`，所以映像主版本是第二個來源，用測試斷言而不用 `ARG` 串接。替代方案：`.node-version`（nvm-windows 兩者皆不讀，無差別，維持 `.nvmrc`）；`lts/*`（Node 27 成為 LTS 時會無聲升主版本，與主版本整體評估相反）。每個 job 的 `setup-node` 前必須有 checkout，否則補上；這是實作時的檢查項目，並由斷言覆蓋。

### D3 前端映像以 `npm install -g pnpm@<packageManager 版本>` 取代 corepack

來源：clarification Q2、技術預設「前端映像的 pnpm 安裝」；system-design Q2(a)。版本在建置時以 `node -p` 從已 COPY 的 `package.json` 的 `packageManager` 讀出，安裝步驟位於 `COPY package.json …` 之後、`pnpm install --frozen-lockfile` 之前，快取層不變。移除 `corepack enable pnpm` 與 `COREPACK_ENABLE_DOWNLOAD_PROMPT`，保留 `CI=true`。`FROM` 維持 `@sha256` 摘要釘版。

Hard Rule 3 的解讀：建置工具的全域安裝不寫入任何 `package.json` 或 lockfile，不屬於該規則保護的專案相依；此解讀記在 `architecture.mdx` §決策紀錄一列（維護者在 Q2 裁定）。替代方案：(b) 下載外部安裝腳本、(c) `npx get-pnpm`，可重現性與供應鏈較差；(d) 靠 `packageManager` 自切，映像內沒有第一個 pnpm，行不通。

前提與停止條件：`node:26-alpine` 必須內建 npm。實作第一步 `docker run --rm node:26-alpine sh -c 'node -v && npm -v'`；若 npm 缺席，D3 不成立，停止實作並回報，由 planner 回修，不得自行改用 (b)、(c)。`packageManager` 目前沒有 `+sha512` 後綴，`ci-workflow.test.mjs` 斷言其格式為 `pnpm@<x.y.z>`，之後若加後綴測試會先失敗而提醒修 `node -p` 的切法（技術預設，技術待決 14）。

### D4 `engines` 新增、不設 `engine-strict`

來源：clarification Q3；system-design Q4、技術待決 11。根目錄、`frontend/`、`e2e/` 三份 `package.json` 加 `"engines": { "node": ">=26.0.0" }`，與 Vite（`>=22.12.0`）與 Playwright（`>=20`）相容。pnpm 對不符的 Node 預設只警告，不擋別人本機安裝；不改任何 `version` 欄位（Hard Rule 4），PR 說明寫明。`scripts/git-hooks/pre-commit` 的最低版本訊息與 `scripts/build-design-artifact-tokens.mjs` 檔頭註解改為與下限一致（Node 26）。

### D5 一致性斷言放進 `ci-workflow.test.mjs`（TDD）

來源：clarification 技術預設「一致性斷言」；system-design §`ci-workflow.test.mjs` 的釘法。斷言以步驟內容尋找，不靠步驟名稱（沿用既有 R10 做法）：每個 `actions/setup-node@` 步驟只有 `node-version-file: .nvmrc` 且無 `node-version`、其前有 checkout；`.nvmrc` 為純數字；Dockerfile 的 `FROM node:<N>-alpine@sha256:` 之 N 等於 `.nvmrc` 且檔內無 `corepack`、無明寫 pnpm 版本；三份 `engines.node` 下限主版本等於 `.nvmrc` 且 `engine-strict` 未設；`packageManager` 格式；pre-commit 訊息主版本等於 `.nvmrc`。先寫斷言並確認在現況下失敗，再改實作使其通過。斷言只讀檔案內容，`scripts-tests-windows` 也能跑。

### D6 Node 主版本追蹤政策

來源：clarification Q4。`dependency-policy.mdx` 新增「Node 主版本」一節：Dependabot 不處理 Node 主版本，由維護者在當前 LTS 轉入 Maintenance 時整體評估（Node 26 為 2027-10-20），在那之前開評估單。#817 據此結案。

### D7 pnpm 不升

來源：clarification Q5。維持 `10.18.3`；升 pnpm 牽動 lockfile 格式與 `onlyBuiltDependencies`，一張 PR 一個目的。Dockerfile 與 `pnpm/action-setup` 都讀 `packageManager`，之後升 pnpm 只改一處。

### D8 驗證與退回 24 的做法

來源：clarification Q6；system-design §驗證設計。權威驗證是 CI 全綠。實作過程的本機驗證：兩層 Compose 都建置並起來（`cp .env.example .env`、`docker compose up --build --wait`，兩層各一次）、`pnpm install --frozen-lockfile`、frontend lint／typecheck／test／build、完整 E2E、scripts tests、`pnpm check:specs`。不在 worktree 跑本機 NoteCraft 建置（會污染共用快取）；`docs-site` 交 CI 驗證。Windows 本機實測是建議抽查，寫進 `acceptance.md` 的人工步驟，不擋合併。

退回 24 的條件：任一檢查在 26 失敗且不能在本 change 內修，且只能靠 `pnpm.overrides` 才過。做法：`.nvmrc` 改 `24`、Dockerfile 改 `node:24-alpine@sha256:…` 並可改回 corepack 兩行、三份 `engines` 下限與 pre-commit 訊息改 24、`@types/node` 兩處降到 `^24` 並重產鎖檔（`pnpm install` 由 `pnpm add` 路徑完成，不手改 lockfile），由斷言保證各檔一致；另開 issue 記錄失敗原因。不混用版本。

## Risks / Trade-offs

- Vite 8、Playwright、esbuild、`notecraftapp` 在 Node 26 下未實測：以 CI 全綠與 D8 的退路控制，退回是檔案層級的可逆變更，沒有 migration 或資料需要回滾。
- 本機開發者影響：Node 26 沒有 corepack，需先 `npm install -g pnpm@10.18.3`；nvm-windows 不讀 `.nvmrc`，要手動 `nvm use 26`。以 `local-development.mdx` 寫明（見 tasks）。
- CI 只釘主版本：同一個 `.nvmrc` 在不同日子可能解析成不同小版本，換取自動取得安全修補；要可重現再改為完整版本，需人工定期升。
- `npm install -g` 在建置時連外：版本固定且來自受鎖定的 `packageManager`，比外部腳本可重現；仍是建置時的網路相依，與 `pnpm install` 相同。
- 單一 Node 版本讓 `hooks`、`specs` 兩個原 Node 20 的 job 跟著升：它們只用 Node 內建模組，風險低。

## Migration Plan

無資料或 schema 遷移。部署面只有 CI 與前端映像的建置階段；回滾即還原本 change 的檔案或套用 D8 的退回 24。
