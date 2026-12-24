# Spec Delta

## MODIFIED Requirements

### Requirement: 審核員直連成員管理時導回概覽並改寫網址

生效角色不含專案負責人的人，網址帶 `tab=member-management` 時，系統 SHALL 停在概覽，以取代歷史紀錄的方式拿掉 `tab`、`mm_page`、`mm_limit`、`mm_sort`，並顯示要手動關閉的錯誤通知「審核員無權限檢視成員管理，已導回概覽。」；專案負責人帶同一個網址則停在成員管理。

來源：規格 03-03 §誰進得來 第 2 條、§網址 第 8 條、§卡控機制「審核員要看成員管理」、§邊界情況「專案負責人把帶著成員管理的網址貼給審核員」「審核員把帶著成員管理與頁碼的網址貼給專案負責人」。

#### Scenario: 審核員直連成員管理被導回概覽

- **WHEN** 在任務 T 只有審核員角色的人打開 `/task-management/task-detail?task_id=T&tab=member-management&mm_page=2&mm_sort=name.desc`
- **THEN** 選中的分頁是概覽，網址是 `/task-management/task-detail?task_id=T`，右下角顯示錯誤通知「審核員無權限檢視成員管理，已導回概覽。」
- **AND** 按一次上一頁不會回到帶 `tab=member-management` 的網址

#### Scenario: 審核員的網址給專案負責人看得到

- **WHEN** 專案負責人打開 `/task-management/task-detail?task_id=T&tab=member-management&mm_page=2`
- **THEN** 選中的分頁是成員管理，網址仍帶 `tab=member-management` 與 `mm_page=2`
