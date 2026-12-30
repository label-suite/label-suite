# Spec Delta

## REMOVED Requirements

### Requirement: e2e 自起的後端打開 IAA 替身

**Reason**: IAA 自 #1419 起由真的算法計算；替身從不給數值，從試標走到正式標記的旅程因此看不到真的結果（`clarification.md` Q11）。

**Migration**: 改由「e2e 自起的後端用真的 IAA 算法」規定；後兩個 Scenario 移到那裡。

## ADDED Requirements

### Requirement: e2e 自起的後端用真的 IAA 算法

e2e 預設跑法自起的後端 SHALL 帶 `IAA_STAND_IN_ENABLED=false`，試標回合的 IAA 由旅程真的送出的標記算出來；這個值 SHALL 寫在 e2e 設定檔，MUST NOT 讀自根目錄 `.env` 或執行時的環境。需要指定結果的旅程 SHALL 在回合真的算完之後才寫入那個結果。`E2E_TARGET=compose` 時 e2e 設定檔 MUST NOT 對容器傳入這個值。

來源：testing-agent-rules T8；ADR-007 D4；`clarification.md` Q11；主規格 `runtime-config`「IAA 替身只在非正式層可開啟」。

#### Scenario: e2e 自起的後端不開替身

- **WHEN** 不設 `E2E_TARGET`，讀取 e2e 設定檔解析後的後端伺服器環境
- **THEN** 環境中 `IAA_STAND_IN_ENABLED` 為 `false`

#### Scenario: 執行時的環境不影響 e2e 的替身設定

- **WHEN** 執行時的環境設 `IAA_STAND_IN_ENABLED=true`，不設 `E2E_TARGET`，讀取 e2e 設定檔解析後的後端伺服器環境
- **THEN** 環境中 `IAA_STAND_IN_ENABLED` 仍為 `false`

#### Scenario: 從試標走到正式標記看得到真的數值

- **WHEN** 兩位標記員送出試標、審核與仲裁都完成，專案負責人打開任務詳情
- **THEN** 那一回合的 IAA 是兩位小數的數值，不是「無法計算」

#### Scenario: 對準容器入口時不帶替身設定

- **WHEN** 以 `E2E_TARGET=compose E2E_BASE_URL=http://localhost:8080` 讀取 e2e 設定檔
- **THEN** 設定中沒有任何自起的伺服器，也沒有任何地方帶 `IAA_STAND_IN_ENABLED`
