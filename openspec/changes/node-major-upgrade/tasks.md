# Tasks

## 1. 驗證前提（STOP 條件）

- [ ] 1.1 執行 `docker run --rm node:26-alpine sh -c 'node -v && npm -v'`，記錄 node 與 npm 版本；同時確認映像無 corepack（`corepack --version` 失敗）。**若 `npm -v` 失敗（映像沒有 npm），立即停止整個 change 並回報，不得改用外部安裝腳本，交由 planner 回修 design D3。**來源：design D3 [@backend-developer]

## 2. 版本單一來源與一致性斷言（TDD）

- [ ] 2.1 先在 `scripts/tests/ci-workflow.test.mjs` 新增 `describe`，依 specs 寫斷言並確認在現況下失敗：每個 `actions/setup-node@` 步驟只有 `node-version-file: .nvmrc`、無 `node-version`、其前有 checkout；`.nvmrc` 為純數字；Dockerfile `FROM node:<N>-alpine@sha256:` 的 N 等於 `.nvmrc`、檔內無 `corepack` 與明寫 pnpm 版本；三份 `package.json` 的 `engines.node` 存在且下限主版本等於 `.nvmrc`、`engine-strict` 未設；`packageManager` 格式為 `pnpm@<x.y.z>`；pre-commit 訊息主版本等於 `.nvmrc`。再新增 `.nvmrc`（內容 `26`）、三份 `package.json` 只加 `engines.node: ">=26.0.0"`（不動 `version`，Hard Rule 4）、`.github/workflows/ci.yml` 15 處 `setup-node` 改為 `node-version-file: .nvmrc`（15 個 job 的 `setup-node` 前現況都已有 checkout，斷言只守住順序，不需補 checkout；`.npmrc` 現況不存在，`engine-strict` 斷言須容許檔案不存在）、`scripts/git-hooks/pre-commit` 訊息與 `scripts/build-design-artifact-tokens.mjs` 檔頭註解改為 Node 26，使斷言通過。`pnpm test:scripts` 通過。來源：design D2、D4、D5；specs ci-quality-gates [@backend-developer]

## 3. 前端映像移除 corepack

- [ ] 3.1 修改 `frontend/Dockerfile`：建置階段 `FROM` 改 `node:26-alpine@sha256:<取自 docker pull 的摘要>`；移除 `corepack enable pnpm` 與 `COREPACK_ENABLE_DOWNLOAD_PROMPT`，保留 `CI=true`；在 `COPY package.json …` 之後、`pnpm install --frozen-lockfile --filter frontend...` 之前，以 `npm install -g "pnpm@$(node -p …packageManager…)"` 安裝，版本從 `package.json` 的 `packageManager` 讀出；更新檔內註解（不再提 Corepack）。驗證：`docker build -f frontend/Dockerfile .` 成功、建置階段 pnpm 版本為 `10.18.3`、最終映像內沒有 node／pnpm／npm 與 `node_modules`、`git status` 顯示 lockfile 未變；2.1 的 Dockerfile 斷言通過。來源：design D3；specs container-runtime [@backend-developer]

## 4. 本機驗證（Node 26）

- [ ] 4.1 在 worktree 以 Node 26 驗證：`pnpm install --frozen-lockfile`；`pnpm --filter frontend lint`、`typecheck`、`test`、`build`；完整 E2E；`pnpm test:scripts`；`pnpm check:specs`。不在 worktree 跑本機 NoteCraft 建置，`docs-site` 交 CI。任一失敗依 design D8 處置：能在本 change 修就修，不用 `pnpm.overrides`，否則停止並回報，由維護者決定退回 24。來源：design D8；clarification Q6 [@backend-developer]
- [ ] 4.2 兩層 Compose 各驗一次：`cp .env.example .env`，Lite 層與正式層各執行 `docker compose up --build --wait` 到全部服務健康，之後 `docker compose down`；不提交 `.env`。來源：design D8；specs ci-quality-gates「容器編排驗證在目標 Node 版本下建置並起來」 [@backend-developer]

## 5. 文件（可平行）

- [ ] 5.1 `docs/development/architecture.mdx`：§技術選型新增「Node.js」一列（主版本、版本來源 `.nvmrc`、只用於建置與開發不進 runtime）；§決策紀錄新增列：目標 Node 26、Dockerfile 以 npm 全域安裝 pnpm、Hard Rule 3 解讀（建置工具的全域安裝不屬於該規則）；正文只寫現況、不寫日期與 issue 編號，理由一句連到 ADR-005、ADR-008。來源：design D1、D3；clarification Q2 [@technical-writer]
- [ ] 5.2 `docs/development/workflow/local-development.mdx` §第一次設定：新增先決條件，寫 Node 26、Node 26 沒有 corepack 需先 `npm install -g pnpm@10.18.3`、nvm-windows 不讀 `.nvmrc` 需手動 `nvm use 26`、Windows 在 Git Bash 執行。來源：design Risks；system-design §驗證設計 [@technical-writer]
- [ ] 5.3 `docs/development/workflow/dependency-policy.mdx`：新增「Node 主版本」一節：Dependabot 不處理 Node 主版本，由維護者在 LTS 轉入 Maintenance（Node 26 為 2027-10-20）時整體評估，之前開評估單。來源：design D6；clarification Q4 [@technical-writer]
- [ ] 5.4 `pnpm exec notecraftapp build docs --rebuild` 不在 worktree 本機執行（worktree 建置會污染共用快取，見 D8）；5.1 至 5.3 的格式與連結檢查交 CI 的 `docs-site` job，並跑 `pnpm check:specs`。來源：design D8 [@technical-writer]

## 6. 交付

- [ ] 6.1 PR 說明寫明：只新增 `engines`、不動 `version` 欄位（Hard Rule 4）；本機開發者需裝 Node 26 並手動安裝 pnpm 10.18.3；Windows 本機實測為建議抽查（寫進 `acceptance.md`）。確認 CI 每個 job（含 `docs-site`、`compose`、`scripts-tests-windows`、`hooks (windows-latest)`、`dependency-audit`）completed 且 success；失敗依 design D8 退回 24 並另開 issue。來源：clarification「交給後續產出」；specs ci-quality-gates [@backend-developer]
