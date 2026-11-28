## ADDED Requirements

### Requirement: CI 的 Node 版本只有 .nvmrc 一個來源

repo 根目錄 SHALL 有 `.nvmrc`，內容只含一個 Node 主版本號（`26`）。CI 每個安裝 Node 的步驟 MUST 只從 `.nvmrc` 讀取版本，MUST NOT 在 CI 設定中寫死版本；全部 job 因此只使用同一個 Node 主版本，包含原本落後的 `hooks` 與 `specs` 兩個 job。每個安裝 Node 的步驟之前，其 job MUST 已取得 repo 內容，使 `.nvmrc` 讀得到。

來源：ADR-005（Node 只用於建置與開發）；ADR-008 D1；clarification Q1、Q3 與技術預設「CI 的兩個 Node 20 job」「釘版」。

#### Scenario: 所有 CI job 使用同一個 Node 主版本

- **WHEN** 讀取 CI 設定中每一個安裝 Node 的步驟
- **THEN** 每一步都以 `.nvmrc` 作為版本來源，沒有任何步驟帶有明寫的版本欄位，`hooks` 與 `specs` job 也不例外

#### Scenario: .nvmrc 是純主版本號

- **WHEN** 讀取 `.nvmrc`
- **THEN** 內容去除結尾換行後符合純數字（例：`26`），不含 `v` 前綴、小版本、`lts/*` 或萬用字元

#### Scenario: 新增 job 寫死 Node 版本時 CI 設定回歸測試失敗

- **WHEN** PR 新增一個 job，其安裝 Node 的步驟寫 `node-version: 22` 而不讀 `.nvmrc`
- **THEN** CI 的腳本測試檢查失敗，輸出指出該步驟必須只用 `.nvmrc` 作為版本來源

#### Scenario: 安裝 Node 的步驟前沒有取得 repo 內容時回歸測試失敗

- **WHEN** PR 讓某個 job 在取得 repo 內容之前就安裝 Node 並讀 `.nvmrc`
- **THEN** CI 的腳本測試檢查失敗，輸出指出該 job 與步驟

### Requirement: Node 主版本在各檔案之間一致

`frontend/Dockerfile` 建置階段映像的 Node 主版本、根目錄與 `frontend/`、`e2e/` 三份 `package.json` 的 `engines.node` 下限主版本、`scripts/git-hooks/pre-commit` 訊息中的最低主版本，MUST 與 `.nvmrc` 相同。三份 `package.json` 的 `engines.node` SHALL 存在；`engine-strict` MUST NOT 被設定。本 change MUST NOT 修改任何 `package.json` 的 `version` 欄位。

來源：clarification Q3、技術預設「一致性斷言」；AGENTS.md Hard Rule 4。

#### Scenario: 各檔案的 Node 主版本都等於 .nvmrc

- **WHEN** `.nvmrc` 為 `26`
- **THEN** `frontend/Dockerfile` 建置階段為 `node:26-alpine@sha256:…`，三份 `package.json` 的 `engines.node` 下限主版本為 26，pre-commit 的最低版本訊息寫 Node 26 或以上

#### Scenario: Dockerfile 映像主版本與 .nvmrc 不同時回歸測試失敗

- **WHEN** PR 把 `.nvmrc` 改為 `24`，但 `frontend/Dockerfile` 仍為 `node:26-alpine@sha256:…`
- **THEN** CI 的腳本測試檢查失敗，輸出指出 Dockerfile 的主版本與 `.nvmrc` 不一致

#### Scenario: engines 下限與 .nvmrc 不同時回歸測試失敗

- **WHEN** PR 讓 `e2e/package.json` 的 `engines.node` 下限為 `>=24.0.0`，而 `.nvmrc` 為 `26`
- **THEN** CI 的腳本測試檢查失敗，輸出指出 `e2e/package.json`

#### Scenario: 缺少 engines 時回歸測試失敗

- **WHEN** PR 移除 `frontend/package.json` 的 `engines`
- **THEN** CI 的腳本測試檢查失敗，輸出指出 `frontend/package.json` 缺少 `engines.node`

#### Scenario: 設了 engine-strict 時回歸測試失敗

- **WHEN** PR 在 `.npmrc` 或 `pnpm-workspace.yaml` 設定 `engine-strict`
- **THEN** CI 的腳本測試檢查失敗，輸出指出不得啟用 `engine-strict`

#### Scenario: pre-commit 訊息版本與 .nvmrc 不同時回歸測試失敗

- **WHEN** `.nvmrc` 為 `26`，pre-commit 的最低版本訊息仍寫 Node 22
- **THEN** CI 的腳本測試檢查失敗，輸出指出 pre-commit 訊息的版本與 `.nvmrc` 不一致

### Requirement: 全部 job 在目標 Node 版本下通過

升到目標 Node 主版本後，`docs-site`、`frontend`、`e2e`、`compose`、`scripts-tests`、`scripts-tests-windows`、`dependency-audit`，以及在 Windows 執行的 `hooks` job SHALL 全部 completed 且 success。任一檢查在目標版本失敗且無法在本 change 內修正時，整體 MUST 退回上一個仍有 corepack 的主版本（24），MUST NOT 以 `pnpm.overrides` 繞過。

來源：clarification Q6；`dependency-policy.mdx`。

#### Scenario: Node 26 下 CI 全綠

- **WHEN** PR 把全部 CI job 的 Node 升到 `.nvmrc` 指定的 26
- **THEN** 上列每個 job 都 completed 且 success，且 `package.json` 沒有新增 `pnpm.overrides`

#### Scenario: 檢查在 Node 26 失敗時不以 overrides 繞過

- **WHEN** 某個檢查在 Node 26 失敗，且只能靠新增 `pnpm.overrides` 才能通過
- **THEN** 該 PR 不得合併，改為 `.nvmrc`、Dockerfile 映像、三份 `engines` 與 pre-commit 訊息整體退回 24，並另開 issue 追蹤

### Requirement: 容器編排驗證在目標 Node 版本下建置並起來

CI 的容器編排驗證 SHALL 在目標 Node 版本下建置前端映像，Lite 與正式兩層都 MUST 能建置並到達健康狀態；前端映像建置 MUST NOT 因缺少 corepack 而失敗。

來源：ADR-008 D1；clarification Q1、Q2；PR #802 的失敗。

#### Scenario: Node 26 映像上兩層編排都能起來

- **WHEN** 前端映像建置階段使用 `node:26-alpine`，CI 執行容器編排驗證
- **THEN** Lite 層與正式層的前端映像都建置成功，所有服務到達健康狀態，`compose` job 為 success
