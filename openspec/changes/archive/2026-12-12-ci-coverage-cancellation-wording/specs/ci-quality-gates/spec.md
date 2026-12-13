# Spec Delta

## MODIFIED Requirements

### Requirement: backend-redis 與兩個既有後端 job 同條件執行並併入覆蓋率

`backend-sqlite`、`backend-postgres`、`backend-redis` SHALL 使用相同的執行條件：`changes` 的 `backend` 輸出為 `true`，或 `changes` 沒有成功。`backend` 群組 MUST 涵蓋後端測試與其工具讀到的每個檔案。三個後端 job 各自上傳覆蓋率資料。`coverage` job SHALL 在 `frontend` 成功後執行：三個後端 job 都成功時合併三份後端覆蓋率資料；三個都因 `backend` 為 `false` 而被略過時，後端不重新量測、沿用基準值。`coverage` 的 job 層級條件 MUST NOT 依後端 job 的結果過濾，只在 workflow 被取消時不啟動；其他結果組合下 `coverage` MUST 失敗。

來源：clarification Q12；testing-agent-rules T4、T10；agent-hook-contract §H7；ADR-003 D1；ADR-004 D7；Issue #1039 第 2 項。

#### Scenario: 與兩個既有後端 job 同條件執行

- **WHEN** 讀取 `backend-redis` 的 job 層級條件
- **THEN** 條件與 `backend-sqlite`、`backend-postgres` 相同：`changes` 的 `backend` 輸出為 `true`，或 `changes` 沒有成功

#### Scenario: 覆蓋率合併包含 backend-redis

- **WHEN** pull request 修改 `backend/` 下的檔案，三個後端 job 都成功
- **THEN** `coverage` 下載 `backend-redis` 的覆蓋率資料並與 SQLite、PostgreSQL 兩份一起合併；`backend-redis` 失敗時 `coverage` 也失敗

#### Scenario: 只改前端時不跑後端測試

- **WHEN** pull request 只修改 `frontend/src/` 下語系檔以外的檔案
- **THEN** 三個後端 job 被略過，`frontend` 與 `e2e` 執行，`coverage` 以 `--skip-backend` 執行：輸出註明後端未重新量測並沿用基準值，前端與關鍵路徑的前端一層照常比對，PR 基準不得低於 base 分支基準的比較照常涵蓋全部欄位

#### Scenario: 改語系檔時跑後端測試

- **WHEN** pull request 只修改 `frontend/src/lib/i18n/locales/` 下的檔案
- **THEN** `changes` 的 `backend` 輸出為 `true`，三個後端 job 都執行，`coverage` 合併三份後端覆蓋率資料

#### Scenario: 後端 job 結果不一致時 coverage 不通過

- **WHEN** 三個後端 job 中只有一個被略過，或三個都被略過但 `changes` 的 `backend` 輸出不是 `false`
- **THEN** `coverage` 執行並失敗，不會被標為 skipped

#### Scenario: workflow 被取消時 coverage 不啟動

- **WHEN** 同一張 PR 有新的 push，舊的 workflow 執行被取消
- **THEN** `coverage` 不啟動；被取消的後端 job 回報 cancelled，不是成功也不是略過，合併仍被必要檢查擋下

#### Scenario: 單一後端 job 以 cancelled 結束而 workflow 繼續

- **WHEN** workflow 沒有被取消，三個後端 job 中有一個以 cancelled 結束
- **THEN** `coverage` 執行並失敗，不會被標為 skipped
