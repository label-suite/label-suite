# Spec Delta

## ADDED Requirements

### Requirement: 沒有資料集的舊草稿由測試工具準備

需要沒有資料集的草稿時，e2e SHALL 由測試工具直接準備；MUST NOT 為了測試保留不帶資料集的建立入口。瀏覽器走不出來的回應（筆數不同、結果不明）SHALL 只在網路邊界替換，平台那一半由後端測試以真的檔案驗。

來源：testing-agent-rules T4、T8；system-design §測試怎麼接；clarification P9。

#### Scenario: 舊草稿準備得出來

- **WHEN** 測試準備一個沒有資料集的草稿，專案負責人打開它
- **THEN** 檢視狀態的資料集是 `—`，發布的條件寫「這個任務還沒有資料集」；以 API 不帶資料集建立任務則是 `400`
