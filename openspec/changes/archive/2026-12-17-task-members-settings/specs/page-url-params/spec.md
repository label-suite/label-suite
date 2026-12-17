## MODIFIED Requirements

### Requirement: 頁碼式表格的頁次與每頁筆數以 page 與 limit 記在網址

頁碼式表格頁 SHALL 把頁次與每頁筆數以 `page`（從 1 起算）與 `limit` 記在網址，MUST NOT 記 `offset`。同一頁有多張頁碼式表格、或表格放在帶分頁的頁面裡時，那張表格 SHALL 改用帶字首的名稱（例如成員管理的 `mm_page`、`mm_limit`），規則與不帶字首時完全相同。每頁筆數只有 20、50、100 三個值，預設 20；第 1 頁與每頁 20 筆是預設值，寫進網址時省略。頁面、元件與查詢程式只看到頁次與每頁筆數。

來源：frontend-agent-rules F4；ux-conventions UXC-11；docs/prototype/navigation.mdx §網址參數；規格 03-01 §排序與分頁、§查詢條件保留在網址；規格 06-01 §帳號列表 第 7 條；規格 03-03 §網址與畫面狀態同步 第 4–7 條；clarification Q5（page-url-params）；本 change ui-design §共用層的異動。

#### Scenario: 預設值不寫進網址

- **WHEN** 使用者在第 1 頁、每頁 20 筆
- **THEN** 網址沒有 `page` 也沒有 `limit`

#### Scenario: 非預設值寫進網址

- **WHEN** 使用者換到第 3 頁，或改為每頁 50 筆並換到第 2 頁
- **THEN** 網址分別是 `page=3`，以及 `limit=50&page=2`；網址沒有 `offset`

#### Scenario: 每頁筆數不是 20、50、100

- **WHEN** 使用者開的網址帶 `limit=30`
- **THEN** 以每頁 20 筆載入，網址整理成沒有 `limit`，頁面不報錯

#### Scenario: 帶字首的頁次與每頁筆數

- **WHEN** 成員管理的成員清單以字首 `mm_` 讀寫頁碼，使用者換到第 2 頁、再改成每頁 50 筆；另一次打開帶 `mm_page=abc&mm_limit=30` 的網址
- **THEN** 第一次網址依序是 `mm_page=2`、`mm_limit=50`（換每頁筆數回第 1 頁，沒有 `mm_page`），網址沒有 `page`、`limit` 或 `offset`；第二次以第 1 頁、每頁 20 筆載入，網址整理成沒有 `mm_page` 與 `mm_limit`

### Requirement: 寫網址時保留不認識的參數

共用處理點寫回網址時 SHALL 只改它這一次負責的頁次與每頁筆數兩個參數（不帶字首時是 `page` 與 `limit`，帶字首時是加了字首的那兩個），網址上它不認識的參數 MUST 原樣保留，包括各頁自己的篩選條件、這一頁不使用的參數，以及不帶字首或別的字首的頁碼參數；網址上重複出現的那兩個參數（例如 `page=2&page=3`）寫回時 MUST 收斂成一個。各頁自己退役的參數由該頁自己的程式拿掉，共用處理點 MUST NOT 內建任何頁的舊參數處理。

來源：規格 06-01 §帳號列表 第 10 條、Scenario 06-01-S98；規格 03-03 §網址與畫面狀態同步 第 6–8 條；clarification Q4、Q5（page-url-params）；本 change ui-design §共用層的異動。

#### Scenario: 整理頁次時保留其他參數

- **WHEN** 網址是 `?status=draft&from=mail&page=abc`
- **THEN** 整理後網址是 `?status=draft&from=mail`，`status` 與 `from` 原樣保留

#### Scenario: 換頁時保留其他參數

- **WHEN** 網址是 `?status=draft&from=mail`，使用者換到第 2 頁
- **THEN** 網址是 `?status=draft&from=mail&page=2`

#### Scenario: 重複的頁次參數收斂成一個

- **WHEN** 網址是 `?status=draft&page=2&page=3`，使用者換到第 4 頁
- **THEN** 網址是 `?status=draft&page=4`，只有一個 `page`

#### Scenario: 帶字首的寫入不動其他參數

- **WHEN** 網址是 `?task_id=T&tab=member-management&page=3&section=review`，成員清單以字首 `mm_` 換到第 2 頁
- **THEN** 網址是 `?task_id=T&tab=member-management&page=3&section=review&mm_page=2`，`page`、`section`、`task_id`、`tab` 原樣保留
