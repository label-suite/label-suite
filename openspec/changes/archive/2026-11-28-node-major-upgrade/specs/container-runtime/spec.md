## ADDED Requirements

### Requirement: 前端映像建置不依賴 corepack

前端映像的建置階段 SHALL 在 `.nvmrc` 指定的 Node 主版本映像上安裝 pnpm，MUST NOT 使用 corepack，也 MUST NOT 設定 corepack 的相關環境變數。安裝的 pnpm 版本 MUST 等於根目錄 `package.json` 的 `packageManager` 所寫版本，且 MUST NOT 在 Dockerfile 或其他檔案中另寫第二份版本號。依賴安裝 MUST 維持 `--frozen-lockfile`，lockfile 與 workspace 設定不得因建置而被改寫。建置階段的 Node 映像 MUST 以 `@sha256` 摘要釘版。

來源：ADR-008 D1；AGENTS.md Hard Rule 3（建置工具的全域安裝不屬於該規則，解讀記在 `architecture.mdx` 決策紀錄）；clarification Q1、Q2、技術預設「前端映像的 pnpm 安裝」「釘版」。

#### Scenario: Node 26 映像沒有 corepack 時前端映像仍建置成功

- **WHEN** 以 `docker build -f frontend/Dockerfile .` 建置前端映像，建置階段為 `node:26-alpine@sha256:…`
- **THEN** 建置成功，建置階段執行的 `pnpm --version` 輸出等於 `packageManager` 所寫版本（`10.18.3`），`pnpm install --frozen-lockfile` 沒有修改 lockfile

#### Scenario: Dockerfile 不含 corepack

- **WHEN** 搜尋 `frontend/Dockerfile` 的內容
- **THEN** 找不到 `corepack` 字樣，也找不到 pnpm 的明寫版本號

#### Scenario: 建置階段映像以摘要釘版

- **WHEN** 讀取 `frontend/Dockerfile` 的建置階段 `FROM` 行
- **THEN** 其形式為 `node:<主版本>-alpine@sha256:<64 位十六進位>`，且主版本等於 `.nvmrc`

#### Scenario: packageManager 改版時映像跟著用新版本

- **WHEN** PR 只把 `packageManager` 的 pnpm 版本改為另一個版本並同步 lockfile，沒有改 Dockerfile
- **THEN** 前端映像建置階段安裝的 pnpm 版本等於新版本

### Requirement: 前端映像的執行期階段不含 Node

前端映像 SHALL 維持兩階段：最終映像只含靜態輸出與 Web 伺服器，MUST NOT 含 Node、pnpm、`node_modules` 或 Playwright。升級建置階段的 Node 主版本 MUST NOT 改變最終映像的內容類型。

來源：ADR-005；ADR-008 D1。

#### Scenario: 最終映像沒有 Node

- **WHEN** 在建置完成的前端映像內執行 `node -v`、`pnpm -v`、`npm -v`
- **THEN** 三個指令都找不到執行檔，回非零結束碼

#### Scenario: 最終映像沒有 node_modules

- **WHEN** 列出建置完成的前端映像內 `node_modules` 目錄是否存在
- **THEN** 該目錄不存在，Web 伺服器提供的內容只有靜態輸出
