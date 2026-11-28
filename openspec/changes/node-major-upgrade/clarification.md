# Clarification

## 檢查範圍

關卡模式：檢查 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md` 五份。specs、design、tasks 還沒產生，相關的檢查項標「後續產物」。

## 檢查結論

| 面向             | 結論                                                                                                                                                                                  | 問題數 |
| :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----- |
| 規格完整性       | 待釐清 → 已決議（Q3）：issue 說「`engines` 一起升」但三份 `package.json` 都沒有 `engines`，改為新增；技術 change，追溯 ADR-005、ADR-008 D1、Hard Rule 3 與 4、`dependency-policy.mdx` | 1      |
| API Contract     | 通過：本次無 API 變更（執行期映像是 nginx，不含 Node）                                                                                                                                | 0      |
| 邏輯一致性       | 問題 → 已決議（Q1）：`@types/node` 是 26、執行環境是 22；選 26 後一致                                                                                                                 | 1      |
| 可行性           | 通過，待實作驗證：`node:26-alpine` 是否內建 npm 尚未實測，實作第一步以 `docker run` 驗證（技術預設 F）                                                                                | 0      |
| 邊界情況         | 通過：任一工具在 26 失敗又無法在本 change 修好，整體退回 24 並另開 issue，不用 `pnpm.overrides`（Q6）                                                                                 | 0      |
| 跨功能影響       | 通過：CI 15 處 `setup-node`、前端映像、三份 `package.json`、pre-commit 訊息、本機開發文件；Node 26 本機也沒有 corepack，所有開發者需先手動裝 pnpm                                     | 0      |
| 可測試性         | 通過：`ci-workflow.test.mjs` 新增一致性斷言；驗證以 CI 全綠為準，Windows 本機為建議抽查（Q6）                                                                                         | 0      |
| 規格範圍         | 通過：pnpm 不升（Q5）                                                                                                                                                                 | 0      |
| 任務設定驅動     | 通過：與任務類型無關                                                                                                                                                                  | 0      |
| 測試集答案不外露 | 通過：不碰任何資料                                                                                                                                                                    | 0      |

## 決議（Q）

### Q1. 目標 Node 主版本

- **來源**：`system-analysis.md` 待決 1；`system-design.md` 建議
- **問題**：24（Maintenance 到 2028-04-30，映像仍有 corepack）或 26（Active LTS 到 2029-04-30，沒有 corepack），2026-11-28 查證
- **決議**：Node 26；`@types/node` 維持 `^26`
- **理由**：支援最久；`@types/node` 已對齊；corepack 問題一次解決而非延後
- **已回修**：`proposal.md`（交 planner）
- **日期**：2026-11-28

### Q2. Dockerfile 內 `npm install -g pnpm` 與 Hard Rule 3

- **來源**：`system-analysis.md` 待決 2；`system-design.md`
- **問題**：前端建置映像以 `npm install -g pnpm@<版本>` 安裝 pnpm（版本取自 `packageManager`、不寫入任何 `package.json` 或 lockfile），字面上是 `npm install`
- **決議**：建置工具的全域安裝不屬於 Hard Rule 3；在 `architecture.mdx` 決策紀錄留一列寫明此解讀。同一解讀涵蓋 `local-development.mdx` 要求本機開發者以 `npm install -g pnpm@10.18.3` 安裝 pnpm（Node 26 本機也沒有 corepack；主 session 2026-11-28 依此決議延伸）
- **理由**：Hard Rule 3 保護專案相依與 lockfile 同步；版本單一來源、可重現
- **已回修**：`architecture.mdx` 決策紀錄（tasks 排入）
- **日期**：2026-11-28

### Q3. 新增 `.nvmrc` 與 `engines`

- **來源**：`system-analysis.md` 需求矛盾 1、待決 4
- **決議**：新增 `.nvmrc`（內容 `26`），CI 全部 `setup-node` 改用 `node-version-file: .nvmrc`；三份 `package.json` 加 `engines.node`（下限 26），不設 `engine-strict`；不動 `version` 欄位（Hard Rule 4）
- **理由**：Node 版本有單一來源；`engines` 只警告不擋別人本機安裝
- **已回修**：`proposal.md`（交 planner）
- **日期**：2026-11-28

### Q4. Node 主版本的追蹤政策

- **來源**：`system-analysis.md` 待決 9、需求矛盾 4
- **決議**：在 `dependency-policy.mdx` 加一節：Node 主版本不由 Dependabot 處理，由維護者在當前 LTS 轉入 Maintenance 時整體評估（Node 26 為 2027-10-20），在那之前開評估單
- **理由**：Dependabot 已忽略所有主版本（#797），需要明文的人工追蹤點；#817 據此結案
- **已回修**：`dependency-policy.mdx`（tasks 排入）
- **日期**：2026-11-28

### Q5. pnpm 是否一起升

- **來源**：`system-analysis.md` 待決 3
- **決議**：不升，維持 10.18.3（pnpm 10 支援 Node 26）
- **理由**：升 pnpm 會牽動 lockfile 格式與 `onlyBuiltDependencies`，一張 PR 一個目的
- **已回修**：`proposal.md` §不在範圍（交 planner）
- **日期**：2026-11-28

### Q6. 驗證失敗的處置與 Windows 本機驗收

- **來源**：`system-analysis.md` 待決 10；`system-design.md` 技術待決 15
- **決議**：不使用 `pnpm.overrides`；能在本 change 修就修，否則整體退回 24 並另開 issue。驗證以 CI 全綠為準（含 `scripts-tests-windows`、`hooks (windows-latest)`）；Windows 本機實測列為建議抽查，寫進 `acceptance.md` 的人工步驟，不擋合併
- **已回修**：`proposal.md`、tasks（交 planner）
- **日期**：2026-11-28

## 依上游建議定案的技術預設（非維護者題）

主 session 依 system-design 的建議定案並在此留痕（2026-11-28）：

| 題                                          | 定案                                                                                                                                                                                                                                                |
| :------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `engine-strict`（技術 11）                  | 不設                                                                                                                                                                                                                                                |
| `.nvmrc` 或 `.node-version`（技術 12）      | `.nvmrc`（setup-node、nvm、fnm 都讀；nvm-windows 不讀，`local-development.mdx` 寫明手動 `nvm use 26`）                                                                                                                                              |
| 前端映像的 pnpm 安裝（待決 2、技術 13、14） | `npm install -g "pnpm@<packageManager 的版本>"`，版本在建置時以 `node -p` 從 `package.json` 讀出；實作第一步 `docker run node:26-alpine` 驗證內建 npm；`packageManager` 目前沒有 `+sha512` 後綴，測試斷言其格式                                     |
| CI 的兩個 Node 20 job（待決 5）             | 一起升，全 CI 只剩一個 Node 版本；改用 `.nvmrc` 時確認每個 job 在 `setup-node` 前都有 checkout                                                                                                                                                      |
| 釘版（待決 7）                              | Dockerfile 釘 `node:26-alpine@sha256:…`；CI 只釘主版本（`.nvmrc`）；不用 `lts/*`                                                                                                                                                                    |
| 版本寫在哪（待決 8）                        | `architecture.mdx` §技術選型新增 Node.js 一列與決策紀錄；散落的「NoteCraft 需要 Node 22 以上」不改（目標 ≥ 22 時仍成立）；pre-commit 訊息與 `scripts/build-design-artifact-tokens.mjs` 檔頭隨版本更新                                               |
| 一致性斷言                                  | `ci-workflow.test.mjs`：每個 `setup-node` 用 `node-version-file: .nvmrc` 且沒有 `node-version`；`.nvmrc` 存在且為純主版本號；Dockerfile 的 node 主版本等於 `.nvmrc` 且檔內沒有 `corepack`；三份 `package.json` 的 `engines` 下限主版本等於 `.nvmrc` |

## 已修正（P）

| 編號 | 位置                                                               | 問題                           | 修正                                                             |
| :--- | :----------------------------------------------------------------- | :----------------------------- | :--------------------------------------------------------------- |
| P1   | `system-analysis.md`、`system-design.md`、`proposal.md` 的待決問題 | 已在本檔決議或定案，仍寫成待決 | 各自標「已決議／已定案，見 clarification」（交 sa、sd、planner） |

## 移出本次的驗收標準

無。

## 交給後續產出

- specs：`ci-quality-gates`（CI 的 Node 版本只從 `.nvmrc` 讀、一致性斷言）、`container-runtime`（前端映像建置不經 corepack、pnpm 版本取自 `packageManager`、建置 Node 主版本與 `.nvmrc` 一致）；`workspace-commands` 視本機先決條件是否需要可測契約而定（planner 判斷，寧可併入前兩者也不要空 delta）
- design：Q1–Q6 與技術預設；退回 24 的條件與做法
- tasks：實作 `[@backend-developer]`（`.github/`、`scripts/`、Dockerfile、`package.json`、lockfile 若因 `@types/node` 不需變動則不動）；文件（`architecture.mdx`、`local-development.mdx`、`dependency-policy.mdx`）`[@technical-writer]`；第一步 `docker run node:26-alpine node -v && npm -v`；驗證含 `docker compose build` 兩層、`pnpm install --frozen-lockfile`、前端 lint／typecheck／test／build、完整 E2E、scripts tests、CI 全綠；不在 worktree 跑本機 NoteCraft build
- PR 說明寫明：只新增 `engines`，不動 `version` 欄位（Hard Rule 4）；本機開發者需裝 Node 26 並手動安裝 pnpm 10.18.3
