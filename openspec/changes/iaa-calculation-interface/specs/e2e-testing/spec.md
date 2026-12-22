# Spec Delta

## ADDED Requirements

### Requirement: e2e 自起的後端打開 IAA 替身

e2e 預設跑法自起的後端 SHALL 帶 `IAA_STAND_IN_ENABLED=true`，讓試標回合能走到算完；這個值 SHALL 寫在 e2e 設定檔，MUST NOT 讀自根目錄 `.env` 或執行時的環境。`E2E_TARGET=compose` 時 e2e 設定檔 MUST NOT 對容器傳入這個值。

來源：testing-agent-rules T8；ADR-007 D4；iaa-calculation-interface clarification Q1；主規格 `runtime-config`「IAA 替身只在非正式層可開啟」。

#### Scenario: e2e 自起的後端打開替身

- **WHEN** 不設 `E2E_TARGET`，讀取 e2e 設定檔解析後的後端伺服器環境
- **THEN** 環境中 `IAA_STAND_IN_ENABLED` 為 `true`

#### Scenario: 執行時的環境不影響 e2e 的替身設定

- **WHEN** 執行時的環境設 `IAA_STAND_IN_ENABLED=false`，不設 `E2E_TARGET`，讀取 e2e 設定檔解析後的後端伺服器環境
- **THEN** 環境中 `IAA_STAND_IN_ENABLED` 仍為 `true`

#### Scenario: 對準容器入口時不帶替身設定

- **WHEN** 以 `E2E_TARGET=compose E2E_BASE_URL=http://localhost:8080` 讀取 e2e 設定檔
- **THEN** 設定中沒有任何自起的伺服器，也沒有任何地方帶 `IAA_STAND_IN_ENABLED`
