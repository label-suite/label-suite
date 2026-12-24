# Spec Delta

## MODIFIED Requirements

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
