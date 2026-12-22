# Spec Delta

## ADDED Requirements

### Requirement: e2e 自起的後端打開資料集替身

e2e 預設跑法自起的後端 SHALL 帶 `DATASET_SOURCE_STAND_IN_ENABLED=true`，讓草稿能發布試標回合；這個值 SHALL 寫在 e2e 設定檔，MUST NOT 讀自 `.env` 或執行時的環境。`E2E_TARGET=compose` 時 MUST NOT 對容器傳入這個值。

來源：testing-agent-rules T8；ADR-007 D4；主規格 `runtime-config`「資料集替身只在非正式層可開啟」。

#### Scenario: e2e 自起的後端打開資料集替身

- **WHEN** 不設 `E2E_TARGET`，讀取 e2e 設定檔解析後的後端伺服器環境；再把執行時的環境設成 `DATASET_SOURCE_STAND_IN_ENABLED=false` 讀一次
- **THEN** 兩次都是 `true`

#### Scenario: 對準容器入口時不帶資料集替身的設定

- **WHEN** 以 `E2E_TARGET=compose E2E_BASE_URL=http://localhost:8080` 讀取 e2e 設定檔
- **THEN** 設定中沒有任何地方帶 `DATASET_SOURCE_STAND_IN_ENABLED`
