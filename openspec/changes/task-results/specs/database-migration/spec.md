# Spec Delta

## ADDED Requirements

### Requirement: 樣本編號的排序值存得下來而且補得齊

升級 SHALL 在 `task_item_search_text` 加上可空的 `label_sort_key` 與 `label_exact_key`，兩欄 SHALL 同時為空或同時有值，既有的列是空值；降級 SHALL 只拿掉這兩欄。清單顯示 `id` 而它們是空值時 SHALL 視為還沒備妥，由既有的備妥與補齊一起補上；清單顯示列號時 SHALL 保持空值。值 MUST NOT 出現在任何回應與系統紀錄。

來源：規格 03-03 §標記結果 第 41 條；`system-design.md` §排序、O7；issue #1258 2026-12-24 的裁定；ADR-004。

#### Scenario: 有資料時加上排序值再補齊

- **WHEN** 已有發布過的任務與備妥的字，清單分別顯示 `id` 與列號；升級、跑補齊的指令兩次、降級、再升級，SQLite 與 PostgreSQL 各一次
- **THEN** 第一次補齊後，顯示 `id` 的每一列兩欄都有值，顯示列號的都是空值；第二次沒有事可做；其他欄位的內容從頭到尾不變；降級只少那兩欄

#### Scenario: 補齊之前依樣本 ID 排序

- **WHEN** 清單顯示 `id`、排序值還沒補齊，依樣本 ID 讀標記結果，再依完成時間讀
- **THEN** 明確失敗並記下是哪一個設定版本，不回錯的順序；依完成時間照常，同分的列順序固定，逐頁讀完不重複也不漏掉
