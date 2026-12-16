## MODIFIED Requirements

### Requirement: 列表分頁並保留查詢條件

列表 SHALL 分頁，每頁預設 20 筆，可切換為 50 或 100 筆；列表下方顯示「共 N 筆 · 第 X / Y 頁」。換頁或切換每頁筆數時，系統 MUST 保留目前的關鍵字、系統角色篩選與帳號狀態篩選；換頁時網址的頁次以 `page` 記錄（從 1 起算，第 1 頁不寫），不記 `offset`。「目前的關鍵字」是搜尋框當下顯示的文字（修剪空白後），關鍵字尚在待套用期間時也一樣；搜尋框已清空就不帶 `q`。API 的 `limit` MUST 介於 1–100、`offset` 不小於 0，超出回 `422 VALIDATION_FAILED`。

來源：06-01 §帳號列表 第 5、6、7 條與條下註、§邊界情況「篩選後結果超過一頁」；Scenario 06-01-S14、S15；clarification Q1。

#### Scenario: 換到第 2 頁

- **WHEN** 已套用關鍵字與篩選，符合的帳號有 24 筆，系統管理員換到第 2 頁
- **THEN** 顯示第 21 筆起的 4 個帳號，下方為「共 24 筆 · 第 2 / 2 頁」，關鍵字與篩選條件不變；網址的 `page` 是 `2`，沒有 `offset`，列表請求帶 `limit=20&offset=20`

#### Scenario: 改為每頁 50 筆

- **WHEN** 每頁 20 筆、已套用關鍵字與篩選，系統管理員改為每頁 50 筆
- **THEN** 每頁最多顯示 50 筆，回到第 1 頁（網址沒有 `page`），關鍵字與篩選條件不變

#### Scenario: 每頁筆數超過上限

- **WHEN** 系統管理員送出 `GET /api/v1/users?limit=101`
- **THEN** 回覆 `422 VALIDATION_FAILED`

#### Scenario: 待套用期間清空關鍵字後改每頁筆數

- **WHEN** 已套用關鍵字「old」，系統管理員清空搜尋框，在 300 ms 內改為每頁 50 筆，之後讓延遲時間過去
- **THEN** 網址有 `limit=50`，沒有 `q` 也沒有 `page`，最後一次 `GET /api/v1/users` 帶 `limit=50&offset=0` 且不帶 `q`，搜尋框仍為空

#### Scenario: 待套用期間輸入新關鍵字後換頁

- **WHEN** 符合的帳號超過一頁，系統管理員把搜尋框改成「new」，在 300 ms 內換到第 2 頁
- **THEN** 網址有 `q=new` 與 `page=2`，列表只送出一次同時帶兩者的 `GET /api/v1/users`（`offset=20`），延遲時間到點後不再重複送出查詢

## ADDED Requirements

### Requirement: 查詢條件寫進網址

關鍵字、角色篩選、狀態篩選、每頁筆數與頁次 SHALL 以 `q`、`role`、`status`、`limit`、`page` 寫進網址，預設值不寫；重新整理或把網址貼給同事都還原同一組查詢條件（看得到哪些帳號仍依對方自己的權限）。

來源：06-01 §帳號列表 第 7 條、Scenario 06-01-S93；主規格 `page-url-params`。

#### Scenario: 查詢條件寫進網址

- **WHEN** 系統管理員已輸入關鍵字、選了角色與狀態篩選、改為每頁 50 筆並換到第 2 頁，接著重新整理頁面
- **THEN** 畫面還原同一組關鍵字、角色與狀態篩選、每頁 50 筆與第 2 頁，看到同一批帳號；網址上的頁次是 `page=2`

### Requirement: 無效或舊的網址整理成第 1 頁

網址上的頁次無效，或超過最後一頁，SHALL 回到第 1 頁並以取代歷史紀錄的方式整理網址，頁面不報錯；帶前導零的頁次當成對應頁次並整理成沒有前導零；整理網址時 MUST 保留這一頁不使用的參數；舊連結的 `offset` 參數 MUST 被忽略、停在第 1 頁並從網址拿掉，MUST NOT 換算成頁次。列表 MUST NOT 以舊的 `offset` 或格式不合的頁次（`0`、負數、小數、非數字）送出請求，一律用整理後的值查詢；格式合法但超過最後一頁的頁次會先送出一次請求，收到空頁後回第 1 頁並整理網址。在最後一頁刪掉最後一列使列表超過最後一頁時，同樣回第 1 頁。

來源：06-01 §帳號列表 第 8～11 條、§已確認決議 Q22、Scenario 06-01-S94～S99；clarification Q1、Q2、Q3、Q4、Q6；主規格 `page-url-params`。

#### Scenario: 網址上的頁次無效

- **WHEN** 系統管理員分別開 `/admin/user-management?page=0`、`?page=-1`、`?page=1.5` 與 `?page=abc`
- **THEN** 每一次都顯示第 1 頁，網址整理成沒有 `page`，頁面沒有錯誤訊息

#### Scenario: 網址上的頁次超過最後一頁

- **WHEN** 查詢結果共 2 頁，系統管理員開 `/admin/user-management?page=9`
- **THEN** 顯示第 1 頁，不停在最後一頁，網址整理成沒有 `page`，頁面沒有錯誤訊息，表格不顯示成「找不到符合條件的使用者」

#### Scenario: 網址上的頁次帶前導零

- **WHEN** 查詢結果共 8 頁，系統管理員開 `/admin/user-management?page=007`
- **THEN** 顯示第 7 頁，網址整理成 `page=7`，列表請求帶 `offset=120`（每頁 20 筆）

#### Scenario: 刪掉最後一頁最後一列後回第 1 頁

- **WHEN** 系統管理員在最後一頁（第 3 頁，該頁只有 1 筆）刪除那一筆帳號，列表重新取得後總頁數剩 2 頁
- **THEN** 列表回到第 1 頁，網址整理成沒有 `page`，頁面不報錯

#### Scenario: 整理網址不新增瀏覽紀錄

- **WHEN** 系統管理員從儀表板進入使用者管理頁，網址的 `page` 是 `9`、超過最後一頁，進入後網址已被整理，接著按瀏覽器的上一頁
- **THEN** 回到儀表板，不會回到 `page=9` 的網址

#### Scenario: 整理網址時保留不認得的參數

- **WHEN** 系統管理員開 `/admin/user-management?from=mail&page=abc`
- **THEN** 顯示第 1 頁，網址是 `/admin/user-management?from=mail`，`from` 仍留在網址上

#### Scenario: 舊連結的位移量參數

- **WHEN** 系統管理員開舊連結 `/admin/user-management?q=lin&offset=20`
- **THEN** 顯示第 1 頁，網址變成 `/admin/user-management?q=lin`，沒有 `offset` 也沒有 `page`；列表請求帶 `limit=20&offset=0`，沒有被換算成第 2 頁
