# Spec Delta

## MODIFIED Requirements

### Requirement: 網址只記檢視座標且無效值安靜退回

任務詳情的網址 SHALL 只放任務編號、分頁、階段與各分頁的篩選、排序、頁碼這類座標，處於預設值的不寫進網址；MUST NOT 放標記內容、別人的資料、Email、姓名或搜尋關鍵字。外殼只整理自己認領的 `tab` 與 `ap_stage`：無效的 `tab` 與格式不對的 `ap_stage` SHALL 以取代歷史紀錄的方式拿掉並照常畫出畫面，`ap_stage` 在任何分頁下都保留；設定分頁認領的 `section` 只在 `tab=settings` 時保留，切到其他分頁時 SHALL 一併拿掉；成員管理認領的 `mm_page` 與 `mm_limit` 只在 `tab=member-management` 時由成員管理整理（無效值與超出總頁數的頁次以取代的方式拿掉並顯示第一頁，見 `task-members`「成員清單的頁碼記在網址的 mm_page 與 mm_limit」），在其他分頁原樣保留；標記進度認領其他 `ap_` 開頭的參數、標記結果認領 `ar_` 開頭的參數，各自只在自己的分頁整理（見 `annotation-progress`、`annotation-results`），在其他分頁原樣保留；其他參數 MUST 原樣保留，留給各分頁認領；唯一的例外是生效角色不含專案負責人的人被導回概覽時，一併拿掉 `mm_page` 與 `mm_limit`（見「審核員直連成員管理時導回概覽並改寫網址」）。

來源：規格 03-03 §網址與畫面狀態同步 第 1–9 條與警示框、§設定分頁的區塊導覽與編輯 第 8 條、§卡控機制「網址上的分頁值無效」「網址裡出現標記答案的內容」、§邊界情況「從設定分頁換到別的分頁」；Scenario 03-03-S71、S83；clarification Q2、Q17（task-detail-overview）；task-settings-edit clarification §交給後續產出；task-members-settings clarification Q10；規格 03-03 §網址與畫面狀態同步 第 10 條（#1258）。

#### Scenario: 無效的分頁參數回到概覽

- **WHEN** 專案負責人打開 `/task-management/task-detail?task_id=T&tab=nope`
- **THEN** 選中的分頁是概覽，網址是 `/task-management/task-detail?task_id=T`，畫面沒有錯誤

#### Scenario: 預設值不出現在網址上

- **WHEN** 專案負責人從任務列表進入任務 T、什麼都沒改
- **THEN** 網址只有 `task_id=T` 一個參數

#### Scenario: 網址不承載標記內容

- **WHEN** 專案負責人依序切過六個分頁，每次讀取網址
- **THEN** 網址的參數只有 `task_id` 與 `tab`，沒有任何標記內容、Email 或姓名
- **AND** 在標記進度與標記結果用過篩選、排序、頁碼與細項之後，多出來的參數都是 `ap_` 或 `ar_` 開頭，人只有成員識別碼

#### Scenario: 分享網址重現同一個畫面

- **WHEN** 專案負責人在標記進度分頁，複製網址後在另一個瀏覽器分頁以同一個帳號打開
- **THEN** 停在同一個任務的標記進度分頁

#### Scenario: 沒有分頁認領的參數原樣保留

- **WHEN** 專案負責人打開 `/task-management/task-detail?task_id=T&tab=work-log&wl_from=2026-12-01&mm_page=2`
- **THEN** 停在工時紀錄，網址的 `wl_from=2026-12-01` 與 `mm_page=2` 都還在，畫面沒有錯誤

#### Scenario: 階段在任何分頁下都保留

- **WHEN** 專案負責人打開 `/task-management/task-detail?task_id=T&tab=work-log&ap_stage=r2`，再切到概覽
- **THEN** 兩次的網址都帶 `ap_stage=r2`，頁籤的小標籤是「試標 R2」

#### Scenario: 格式不對的階段被拿掉

- **WHEN** 專案負責人打開 `/task-management/task-detail?task_id=T&ap_stage=r0`
- **THEN** 網址是 `/task-management/task-detail?task_id=T`，小標籤是「詳情」，畫面沒有錯誤；按一次上一頁不會回到帶 `ap_stage=r0` 的網址

#### Scenario: 離開設定分頁就不帶區塊

- **WHEN** 專案負責人在 `/task-management/task-detail?task_id=T&tab=settings&section=review`，點分頁列的「工時紀錄」
- **THEN** 網址是 `/task-management/task-detail?task_id=T&tab=work-log`，不再帶 `section`

#### Scenario: 不在設定分頁時網址上的區塊被拿掉

- **WHEN** 專案負責人打開 `/task-management/task-detail?task_id=T&tab=work-log&section=labeling`
- **THEN** 停在工時紀錄，網址是 `/task-management/task-detail?task_id=T&tab=work-log`，畫面沒有錯誤

#### Scenario: 無效的頁碼安靜退回

- **WHEN** 任務有 3 位成員，專案負責人打開 `/task-management/task-detail?task_id=T&tab=member-management&mm_page=9`
- **THEN** 停在成員管理並顯示第一頁，網址是 `/task-management/task-detail?task_id=T&tab=member-management`，畫面沒有空白清單或錯誤

#### Scenario: 兩個標記分頁的參數在別的分頁保留

- **WHEN** 專案負責人打開 `/task-management/task-detail?task_id=T&tab=work-log&ap_sort=last_submitted.desc&ar_status=submitted`
- **THEN** 停在工時紀錄，兩個參數都還在

### Requirement: 尚未開放的分頁只顯示一句暫時說明

工時紀錄分頁的內容尚未提供時，內容區 SHALL 只有一張卡片寫「這個分頁尚未開放，其他分頁可以照常使用。」，MUST NOT 有按鈕、插圖、表格或任何示範資料，也不得顯示成空狀態或載入失敗。

來源：task-detail-overview clarification Q3；規格 03-03 §載入中、空的與載入失敗 表下說明；設定分頁的內容見 `task-settings`（規格 03-03 §調整任務設定），成員管理的內容見 `task-members`（規格 03-03 §成員管理）；標記進度與標記結果的內容見 `annotation-progress`、`annotation-results`。

#### Scenario: 未開放的分頁不冒充空狀態

- **WHEN** 專案負責人切到「工時紀錄」分頁
- **THEN** 內容區只有「這個分頁尚未開放，其他分頁可以照常使用。」一句，沒有按鈕、表格、「重試」或空狀態的說明

#### Scenario: 設定分頁不再是暫時說明

- **WHEN** 專案負責人切到「設定」分頁
- **THEN** 內容區有五個區塊的導覽與「基本資料」卡片，沒有「這個分頁尚未開放，其他分頁可以照常使用。」

#### Scenario: 成員管理分頁不再是暫時說明

- **WHEN** 專案負責人切到「成員管理」分頁
- **THEN** 內容區由上而下是「加入成員」「目前成員清單」「審核指派」三張卡片，沒有「這個分頁尚未開放，其他分頁可以照常使用。」

#### Scenario: 標記進度依角色打開

- **WHEN** 試標中的任務，分別以專案負責人、同時是審核員的專案負責人、只有審核員角色的人切到「標記進度」
- **THEN** 三位都看到進度的內容，沒有那一句暫時說明；第三位沒有負責人裁定與最終例外池，收到的資料裡也沒有

#### Scenario: 標記進度與標記結果不再是暫時說明

- **WHEN** 專案負責人依序切到草稿任務的「標記進度」與「標記結果」分頁
- **THEN** 依序是「尚無成員進度資料」與「尚無標記結果」，都沒有「這個分頁尚未開放，其他分頁可以照常使用。」
