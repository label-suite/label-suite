# Spec Delta

## ADDED Requirements

### Requirement: 標記清單搜尋用的字可升可降

升級 SHALL 建立空的 `task_item_search_text`，並在 `annotation_history_event` 加一個以作業、操作者、序號排的索引；除此之外 MUST NOT 寫入資料或改變既有的表。降級 SHALL 只刪除這張表與這個索引。在 SQLite 上中斷之後再執行一次 SHALL 完成。兩種資料庫的欄位、約束名稱與結果 SHALL 相同。

來源：`system-design.md` §資料模型異動；clarification Q8、P1；backend-agent-rules B6、B7。

#### Scenario: 升到最新後有一張空的搜尋文字表

- **WHEN** 資料庫已有每一種狀態的任務與執行，升到最新，降回前一版，再升一次
- **THEN** 升級後多一張空表與一個索引，降級後兩者都不在，其他表的欄位與列都沒有變

#### Scenario: 升降版中斷後可以重跑

- **WHEN** 在 SQLite 上，升級在建表之後、降級在刪表之後，各在記下版本之前中斷，再執行一次
- **THEN** 兩次都完成，和沒有中斷過相同

### Requirement: 搜尋用的字一個設定版本一筆只有一份

資料庫 SHALL 拒絕同一個設定版本、同一筆資料的第二列，指向不存在的設定版本或資料的列，以及只有數字沒有種類（或相反）的摘要筆數。設定版本或那一筆資料刪除時 SHALL 一起刪除。

來源：`system-design.md` §資料模型異動；data-table-dictionary §task_item_search_text。

#### Scenario: 搜尋用的字擋下不合法的列

- **WHEN** 分別寫入同一筆的第二列、不存在的設定版本、不存在的資料、只有數字、只有種類、不認得的種類
- **THEN** 六次都被資料庫拒絕，兩種資料庫相同

#### Scenario: 資料刪除時搜尋用的字一起刪

- **WHEN** 刪除一個沒有發布過、已經備妥的資料集版本的項目
- **THEN** 它們的搜尋文字也不在了，其他版本的不變
