# Spec Delta

## REMOVED Requirements

### Requirement: 前後端檢查每張 PR 都執行

**Reason**: CI 已依 `changes` job 的路徑表略過條件 job，「每張 PR 都執行、不得依路徑跳過」與它的兩個 Scenario（只改文件也跑前後端、`docs-site` 等四個 job 不變）都不再成立。

**Migration**: 由新增的「前後端檢查依變更路徑決定是否執行」取代。

## ADDED Requirements

### Requirement: 前後端檢查依變更路徑決定是否執行

CI SHALL 在每一張 pull request 執行 `commit-messages`、`format`、`specs`、`semgrep`、`dependency-audit`、`changes`、`scenario-coverage`，這些 job MUST NOT 帶 job 層級的條件。其餘 job SHALL 依 `changes` job 由 `scripts/ci-changed-paths.mjs` 路徑表算出的輸出，以 job 層級的 `if` 決定是否執行，MUST NOT 使用 workflow 層級的 `paths` 篩選。改到全域觸發路徑、base 算不出差異，或 `changes` 沒有成功時，條件 job MUST 全部執行。

來源：ADR-003 D1；agent-hook-contract §H7；testing-agent-rules T9；Issue #823；Issue #1039 第 2 項。

#### Scenario: 只改文件的 PR 略過前後端檢查

- **WHEN** 開一張只修改 `docs/` 下檔案的 pull request
- **THEN** `changes` 的 `backend`、`frontend`、`e2e` 輸出都是 `false`，三個後端 job、`frontend`、`e2e` 與 `coverage` 被標為 skipped，每次都跑的 job 照常執行

#### Scenario: 改到全域觸發路徑時全部執行

- **WHEN** pull request 修改 `.github/workflows/ci.yml`、lockfile、任一份覆蓋率基準、`.nvmrc` 或 `scripts/ci-changed-paths.mjs`
- **THEN** `changes` 的每個輸出都是 `true`，所有條件 job 都執行

#### Scenario: changes 失敗時條件 job 照樣執行

- **WHEN** `changes` job 沒有成功
- **THEN** 每個條件 job 的 `if` 仍成立而執行，不會因此被標為 skipped

## MODIFIED Requirements

### Requirement: backend-redis 與兩個既有後端 job 同條件執行並併入覆蓋率

`backend-sqlite`、`backend-postgres`、`backend-redis` SHALL 使用相同的執行條件：`changes` 的 `backend` 輸出為 `true`，或 `changes` 沒有成功。`backend` 群組 MUST 涵蓋後端測試讀到的每個檔案，包括 `backend/` 以外的前端語系檔。三個後端 job 都上傳自己的覆蓋率資料。`coverage` job SHALL 在 `frontend` 成功後執行：三個後端 job 都成功時合併三份後端覆蓋率資料；三個都因 `backend` 為 `false` 而被略過時，後端不重新量測、沿用基準值。其他結果組合下 `coverage` MUST NOT 以通過結束。

來源：clarification Q12；testing-agent-rules T4、T10；agent-hook-contract §H7；ADR-003 D1；ADR-004 D7；Issue #1039 第 2 項。

#### Scenario: 與兩個既有後端 job 同條件執行

- **WHEN** 讀取 `backend-redis` 的 job 層級條件
- **THEN** 條件與 `backend-sqlite`、`backend-postgres` 相同：`changes` 的 `backend` 輸出為 `true`，或 `changes` 沒有成功

#### Scenario: 覆蓋率合併包含 backend-redis

- **WHEN** pull request 修改 `backend/` 下的檔案，三個後端 job 都成功
- **THEN** `coverage` 下載 `backend-redis` 的覆蓋率資料並與 SQLite、PostgreSQL 兩份一起合併；`backend-redis` 失敗時 `coverage` 不執行

#### Scenario: 只改前端時不跑後端測試

- **WHEN** pull request 只修改 `frontend/src/` 下語系檔以外的檔案
- **THEN** 三個後端 job 被略過，`frontend` 與 `e2e` 執行，`coverage` 以 `--skip-backend` 執行：輸出註明後端未重新量測並沿用基準值，前端與關鍵路徑的前端一層照常比對，PR 基準不得低於 base 分支基準的比較照常涵蓋全部欄位

#### Scenario: 改語系檔時跑後端測試

- **WHEN** pull request 只修改 `frontend/src/lib/i18n/locales/` 下的檔案
- **THEN** `changes` 的 `backend` 輸出為 `true`，三個後端 job 都執行，`coverage` 合併三份後端覆蓋率資料

#### Scenario: 後端 job 結果不一致時 coverage 不通過

- **WHEN** 三個後端 job 中只有一個被略過，或三個都被略過但 `changes` 的 `backend` 輸出不是 `false`
- **THEN** `coverage` 不以通過結束
