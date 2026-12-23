# Spec Delta

## ADDED Requirements

### Requirement: 標記清單搜尋用的字可升可降

升級 SHALL 建立 `task_run_item_text`，並替每一次既有執行的每一筆補一列，結果 SHALL 和現在發布時備妥的相同；既有的表與資料 MUST NOT 改變。降級 SHALL 只刪除這張表。兩種資料庫的欄位、約束名稱與結果 SHALL 相同。

來源：`system-design.md` §資料模型異動；規格 04-01 §篩選與搜尋 第 17 條。

#### Scenario: 既有的執行升級後搜得到

- **WHEN** 資料庫已有試標、正式標記與已關閉那一輪的執行，欄位有每一種形狀，升到最新
- **THEN** 每一次執行的每一筆恰好一列，內容等於以同一份設定重新發布時備妥的；裡面沒有答案、受保護與沒有用途的欄位

#### Scenario: 降回再升級結果相同

- **WHEN** 降回前一版再升到最新，SQLite 與 PostgreSQL 各一次
- **THEN** 降級後只少這張表；再升級後的列和第一次相同

### Requirement: 搜尋用的字升級中斷後可以重跑

在 SQLite 上升級或降級中斷之後，再執行一次 SHALL 完成，結果和沒有中斷過相同；既有的資料 MUST NOT 遺失或重複。

來源：clarification P1；backend-agent-rules B6、B7。

#### Scenario: 補到一半中斷後重跑

- **WHEN** 在 SQLite 上，升級分別在建完表之後、補到一半時中斷，再升級一次；另一份沒有中斷
- **THEN** 三份的結果相同，其他表都沒有變

#### Scenario: 降級中斷後重跑搜尋用的字

- **WHEN** 在 SQLite 上，降級在刪掉表之後、記下版本之前中斷，再降級一次
- **THEN** 完成，表不在，其他表都沒有變

### Requirement: 搜尋用的字只能屬於那一次執行的一筆

資料庫 SHALL 拒絕同一筆的第二列、指向不在那一次執行裡的資料，以及只有數字沒有種類（或相反）的摘要筆數。執行刪除時一起刪除。

來源：`system-design.md` §資料模型異動；data-table-dictionary §task_run_item_text。

#### Scenario: 搜尋用的字擋下不合法的列

- **WHEN** 分別寫入同一筆的第二列、不在執行裡的一筆、只有數字、只有種類、不認得的種類
- **THEN** 五次都被資料庫拒絕，兩種資料庫相同
