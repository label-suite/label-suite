# page-url-params Specification

## Purpose

頁碼式表格頁一律把頁次與每頁筆數記在網址的 `page` 與 `limit`，不記 `offset`，並由前端共用處理點統一讀取、正規化、寫回與換算 API 範圍，讓各列表頁不各寫一份。

## Requirements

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

### Requirement: 頁次換成 API 範圍只在共用處理點算一次

頁次換成列表要取的範圍 SHALL 為 `offset = (page - 1) * limit`，`limit` 與網址的每頁筆數相同；這個換算全站 MUST 只在共用處理點執行一次，頁面、元件與各頁的查詢程式 MUST NOT 自己換算，也 MUST NOT 把 `offset` 換回頁次。API 的 `limit`／`offset` 契約不變。

來源：frontend-agent-rules F4 與其反例；api-agent-rules A3 與其反例；api-contract §衍生參數對照。

#### Scenario: 第 3 頁、每頁 20 筆

- **WHEN** 網址是 `page=3`（每頁 20 筆）
- **THEN** 列表請求帶 `limit=20&offset=40`

#### Scenario: 第 1 頁、每頁 100 筆

- **WHEN** 網址是 `limit=100`
- **THEN** 列表請求帶 `limit=100&offset=0`

### Requirement: 網址上無效的頁次與每頁筆數整理成預設值

網址上的 `page` 只有在是純數字、為安全整數、且大於 0 時才有效；有效時前導零不影響數值（`007` 為第 7 頁），並 SHALL 整理成沒有前導零的樣子（`page=7`）。小數、負數、0、非數字、空字串與超過安全整數的值都視為無效，頁次當成第 1 頁。無效的 `limit` 當成 20。整理網址 SHALL 以取代目前瀏覽紀錄的方式寫入，MUST NOT 新增瀏覽紀錄，頁面不報錯。

來源：規格 03-01 §查詢條件保留在網址 第 4 條、Scenario 03-01-S18、S20；規格 06-01 §帳號列表 第 8、9 條、Scenario 06-01-S94、S96；clarification Q3、Q6。

#### Scenario: 頁次是無效值

- **WHEN** 網址的 `page` 分別是 `0`、`-2`、`1.5`、`abc`、空字串、`99999999999999999999`
- **THEN** 每一次都以第 1 頁載入，網址整理成沒有 `page`，頁面沒有錯誤訊息

#### Scenario: 頁次帶前導零

- **WHEN** 網址的 `page` 是 `007`
- **THEN** 當成第 7 頁，網址整理成 `page=7`

#### Scenario: 整理網址不留瀏覽紀錄

- **WHEN** 使用者從別的頁面進入列表頁，網址的 `page` 是 `abc`，進入後網址被整理，接著按瀏覽器的上一頁
- **THEN** 回到進入前的頁面，不會回到 `page=abc` 的網址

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

### Requirement: 共用處理點不決定超出總頁數後怎麼修正

共用處理點 SHALL 只負責讀取、正規化、寫回 `page` 與 `limit` 並換算範圍；頁次超出總頁數後回第 1 頁或停在最後一頁，由各頁自己決定。任務列表與使用者管理網址上超出最後一頁的頁次都 SHALL 以第 1 頁載入並整理網址；只有任務列表在剛切換語言後才停在最後一頁。

來源：規格 03-01 §邊界情況、§語言切換 第 2 條、Scenario 03-01-S20、S66、Q25；規格 06-01 §帳號列表 第 8 條、Scenario 06-01-S95；clarification Q1、Q5。

#### Scenario: 超出總頁數的頁次由各頁修正為第 1 頁

- **WHEN** 查詢結果只有 2 頁，使用者分別在任務列表與使用者管理開 `page=9`
- **THEN** 兩頁都顯示第 1 頁，網址整理成沒有 `page`，頁面不報錯；修正完成前列表不顯示成「無資料」

#### Scenario: 只有任務列表在語言切換後停在最後一頁

- **WHEN** 使用者在任務列表第 3 頁切換語言，重新比對後只剩 2 頁
- **THEN** 任務列表停在第 2 頁（最後一頁），網址的 `page` 是 `2`；使用者管理沒有這個情境

### Requirement: 頁次、每頁筆數與列表自己的參數在同一次更新寫進網址

整理網址、換頁與改每頁筆數 SHALL 由共用處理點完成，頁碼式列表 MUST NOT 另做一份。每次更新 SHALL 以目前的網址為底，把列表自己的參數（篩選、關鍵字、退役的參數）與頁次、每頁筆數一次寫進網址，只取代目前的瀏覽紀錄，MUST NOT 出現只改了一半的網址。改每頁筆數 SHALL 回第 1 頁。共用處理點本身仍只改頁次與每頁筆數；列表自己的參數只由列表提供的改寫規則更動。輸入法裡還沒選定、又不是只由拉丁字母、數字、標點或完整韓文音節組成的字 MUST NOT 寫進網址，選定之後才開始算停頓；其他還沒選定的字 SHALL 和一般打字一樣停頓後寫入；任務列表、帳號列表與標記清單都一樣。自己的參數怎麼改由列表決定，沒有自己參數的列表只改頁次與每頁筆數。列表所在頁面的其他參數（例如分頁籤、區段）仍由該頁面自己整理，不受本條限制；頁面在離開列表所在的分頁籤時移除該列表的參數，也不受本條限制。

來源：frontend-agent-rules F4、F5；api-agent-rules A3；規格 03-01 §排序與分頁 第 5–7 條、§查詢條件保留在網址 第 4、6 條；規格 06-01 §帳號列表 第 7–11 條；規格 03-03 §網址與畫面狀態同步 第 4–8 條；clarification P1（shared-list-pagination）；clarification Q4、Q15（annotator-list-view）。

#### Scenario: 無效的篩選與頁次一次整理完

- **WHEN** 使用者從儀表板進入使用者管理，網址是 `?from=mail&role=nobody&page=abc&limit=30`
- **THEN** 網址只被取代一次，直接變成 `?from=mail`，中間沒有出現只整理了篩選或只整理了頁次的網址；按瀏覽器的上一頁回到儀表板

#### Scenario: 頁面自己退役的參數跟著同一次整理拿掉

- **WHEN** 使用者分別在使用者管理開 `?q=lin&offset=20&page=abc`、在任務列表開 `?status=draft&offset=20&page=abc`
- **THEN** 使用者管理的網址一次整理成 `?q=lin`；任務列表的網址一次整理成 `?status=draft&offset=20`，`offset` 對它是不認得的參數，原樣保留

#### Scenario: 換頁時一併寫入還沒套用的關鍵字

- **WHEN** 使用者管理的網址是 `?q=old`、任務列表的網址是 `?keyword=old`，使用者把搜尋框改成 `new`，還沒停頓到套用就換到第 2 頁
- **THEN** 網址各只被取代一次，分別是 `?q=new&page=2` 與 `?keyword=new&page=2`

#### Scenario: 改每頁筆數時篩選與頁次一起更新

- **WHEN** 任務列表的網址是 `?status=draft&page=3`，使用者改成每頁 50 筆
- **THEN** 網址只被取代一次，變成 `?status=draft&limit=50`，沒有 `page`

#### Scenario: 接連兩次更新都保留

- **WHEN** 使用者在任務列表先把狀態篩選改成草稿，畫面更新後再換到第 2 頁
- **THEN** 網址是 `?status=draft&page=2`，第二次更新沒有蓋掉第一次的篩選，瀏覽紀錄沒有增加

#### Scenario: 沒有自己參數的列表只改頁次與每頁筆數

- **WHEN** 成員管理的網址是 `?task_id=T&tab=member-management&offset=20&mm_page=abc&mm_limit=30`
- **THEN** 網址一次整理成 `?task_id=T&tab=member-management&offset=20`，其他參數原樣保留

#### Scenario: 任務列表的網址帶太長的關鍵字

- **WHEN** 任務列表的網址帶 201 個字的 `keyword`
- **THEN** 照舊以前 200 個字搜尋，搜尋框也是那 200 個字

#### Scenario: 選字途中不寫進網址

- **WHEN** 分別在任務列表、帳號列表與標記清單以注音輸入，選字框開著超過停頓的時間，之後選定
- **THEN** 選定之前網址不變、沒有送出請求，框裡正在選的字沒有被改動；選定並停頓之後網址只被取代一次

#### Scenario: 鍵盤一直不選定的英文字照樣寫進網址

- **WHEN** 分別在任務列表、帳號列表與標記清單，用打英文時也一直算還沒選定的手機鍵盤輸入 `apple`，停頓而沒有選定
- **THEN** 網址只被取代一次，關鍵字是 `apple`；框裡的字沒有被改動，可以接著打
