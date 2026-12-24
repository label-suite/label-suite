# Spec Delta

## ADDED Requirements

### Requirement: 整欄紀錄的欄位在兩種資料庫上可升可降

新增的遷移 SHALL 為 `dataset_import_batch` 加上可空的 `public_column_facts`，兩種資料庫的欄位說明與資料表字典相同。升級 MUST NOT 補算既有的批次，也 MUST NOT 改動其他欄位、資料、限制與定版後不能改的保護。降回前一版 MUST 只拿掉這一欄，有已定版的資料時也不得失敗。

來源：ADR-003 D7、D10；backend-agent-rules B6、B7；testing-agent-rules T4；資料表字典 `dataset_import_batch`；clarification Q10。

#### Scenario: 有已定版的資料也能升級

- **WHEN** 在前一版有一個已定版與一個草稿的資料集，升到新增這一欄的那一版
- **THEN** 兩種資料庫都成功；既有批次的這一欄是空的，筆數、摘要與項目都不變

#### Scenario: 整欄紀錄的欄位可以還原再升級

- **WHEN** 承上，匯入一個有整欄紀錄的資料集，降回前一版，再升上來
- **THEN** 兩種資料庫都成功；降回後只少這一欄；再升級後那個資料集的這一欄是空的，其他資料都在

#### Scenario: 升降之後保護還在

- **WHEN** 升級之後，與降回再升級之後，各嘗試修改已定版批次的筆數與整欄紀錄、刪除它的項目
- **THEN** 兩種資料庫每一次都拒絕
