# Spec Delta

## ADDED Requirements

### Requirement: 設定範例檔說明資料集替身的開關

`.env.example` SHALL 列出 `DATASET_SOURCE_STAND_IN_ENABLED`、值為 `false`，註解說明它讓每個任務有一份只有筆數的假資料集、只供本機開發與 Lite 層、只由後端讀取，沒打開時草稿不能發布，設了 `DATABASE_URL` 時為 `true` 會拒絕啟動。

來源：backend-agent-rules B10；本規格「設定範例檔列出所有設定且不含 secret」；#1146 本文「資料集項目來源」。

#### Scenario: 範例檔說明資料集替身的開關

- **WHEN** 讀取 `.env.example` 的 `DATASET_SOURCE_STAND_IN_ENABLED`
- **THEN** 該項未註解、值為 `false`，註解包含上述各點，並寫明它不是真的資料
