# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: e2e 每張 PR 執行`
- TO: `### Requirement: e2e 在相關路徑變更時執行`

## MODIFIED Requirements

### Requirement: e2e 在相關路徑變更時執行

CI SHALL 在 `changes` 的 `e2e` 輸出為 `true`，或 `changes` 沒有成功時，以 SQLite 與前端開發伺服器執行 e2e。`e2e` 輸出 SHALL 在 pull request 動到 `backend/`、`frontend/`、`e2e/`、`design/system/tokens/`、覆蓋率與 skip 的三支檢查腳本、樣式比對腳本、它的瀏覽器測試與它使用的 prototype 伺服器腳本，或任一全域觸發路徑時為 `true`。任一旅程失敗 MUST 讓該 job 失敗並保留報告供下載。

來源：clarification Q1、Q3；ADR-007 D1、D4；#506 §驗收條件 1；agent-hook-contract §H7；Issue #823；Issue #1039 第 2 項。

#### Scenario: e2e 旅程失敗時 CI 失敗並保留報告

- **WHEN** PR 讓健康檢查頁的標題文字改變，使旅程找不到標題
- **THEN** CI 的 e2e job 失敗，該次執行有可下載的 e2e 報告

#### Scenario: 只改前端時 e2e 照樣執行

- **WHEN** pull request 只修改 `frontend/src/` 下的檔案
- **THEN** `changes` 的 `e2e` 輸出為 `true`，e2e job 執行，即使三個後端 job 被略過

#### Scenario: 只改文件時略過 e2e

- **WHEN** pull request 只修改 `docs/` 下的檔案
- **THEN** `changes` 的 `e2e` 輸出為 `false`，e2e job 被標為 skipped

### Requirement: CI 輔助腳本的測試獨立執行

CI 輔助腳本（覆蓋率比較、跳過數檢查、變更路徑判斷、本機自查與本機開發指令）、安全標頭比對腳本與 CI 設定本身的回歸測試 SHALL 在 `changes` 的 `scripts` 輸出為 `true`，或 `changes` 沒有成功時執行；`scripts` 輸出在 pull request 動到 `scripts/`、`.gitignore` 或任一全域觸發路徑（含 `.github/**`）時為 `true`。這些測試 MUST NOT 等待 `changes` 以外的 CI 檢查完成才開始，也 MUST NOT 因其他檢查失敗而不執行；任一測試失敗 MUST 讓該檢查失敗。

來源：testing-agent-rules T9、T11；agent-rules（loud failure）；system-design D13；nginx-security-headers clarification Q4、design D3；agent-hook-contract §H7；Issue #823。

#### Scenario: 後端測試失敗時腳本測試照樣執行

- **WHEN** PR 讓後端測試失敗，同時讓覆蓋率比較腳本的一個測試失敗
- **THEN** CI 的腳本測試檢查照樣執行並失敗，輸出指出失敗的腳本測試；它的結果不必等覆蓋率檢查

#### Scenario: CI 設定的回歸測試抓到被跳過的檢查

- **WHEN** PR 在 CI 設定中給每次都跑的 job 之一（例如 `semgrep`）加上 job 層級的 `if`
- **THEN** CI 的腳本測試檢查失敗，輸出指出該 job 不得帶 job 層級的條件

#### Scenario: 安全標頭比對腳本的測試在腳本測試檢查中執行

- **WHEN** PR 修改安全標頭比對腳本，使它收到重複的同名標頭時不再失敗
- **THEN** CI 的腳本測試檢查失敗，輸出指出安全標頭比對腳本中檢查重複標頭的那一個測試；這個結果不必等容器編排驗證
