# Spec Delta

## ADDED Requirements

### Requirement: e2e 的任務帶真的資料集

需要發布試標的 e2e 旅程 SHALL 用經過同一套匯入與定版寫入的資料集，內容都是編造的；MUST NOT 直接插入資料集的資料列，也 MUST NOT 依賴任何假的資料來源設定。

來源：testing-agent-rules T8；規格 05-03 Q20；ADR-007 D4。

#### Scenario: 準備好的任務可以發布

- **WHEN** 測試準備一個 100 筆、抽樣 20 筆、人數足夠的草稿任務，由畫面發布 R1
- **THEN** 發布成功，概覽是 `20 / 100`

#### Scenario: 設定檔沒有替身

- **WHEN** 不設與設成 `E2E_TARGET=compose` 各讀一次 e2e 設定檔解析後的環境
- **THEN** 都沒有 `DATASET_SOURCE_STAND_IN_ENABLED`

## REMOVED Requirements

### Requirement: e2e 自起的後端打開資料集替身

**Reason**: 替身已移除；e2e 改用真的資料集。

**Migration**: 靠 `--record-count` 宣告筆數來發布的旅程，改成準備帶資料集的任務，見「e2e 的任務帶真的資料集」。
