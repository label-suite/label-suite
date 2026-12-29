# Spec Delta

## MODIFIED Requirements

### Requirement: 搜尋與篩選合起來算且順序不變

搜尋字串與完成狀態 SHALL 都要符合。`total` 與頁數照結果算；順序 SHALL 是發布時定下的，MUST NOT 依相關程度重排。SQLite 與 PostgreSQL 的結果 SHALL 完全相同。審核員的清單有自己的讀取與搜尋（`review-unit-list`）；以審核員身分讀標記員的清單，帶不帶搜尋字串都是空的一頁。

來源：規格 04-01 §篩選與搜尋 第 15、17、22 條；`system-design.md` L3。

#### Scenario: 搜尋加篩選翻完每一頁

- **WHEN** 45 筆符合搜尋、其中 23 筆是已儲存，每頁 20 筆；帶搜尋與 `status=saved` 翻完每一頁
- **THEN** 共 2 頁、23 筆，不重複、不遺漏，順序和沒有搜尋時的相對順序相同

#### Scenario: 兩種資料庫的結果相同

- **WHEN** 同一份含中文、全形、重音字母、表情符號與大小寫的資料與同一組搜尋字串，在 SQLite 與 PostgreSQL 各跑一次
- **THEN** 每一次的列、順序與 `total` 都等於同一份寫定的預期結果
