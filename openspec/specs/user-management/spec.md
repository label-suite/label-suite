# user-management Specification

## Purpose

定義系統管理員管理全平台帳號的可測契約：誰可以讀取與異動帳號、帳號列表如何查詢、帳號的新增、編輯、停用與啟用規則、管理者保護，以及每次異動留下的稽核紀錄。產品需求的來源是 `docs/specs/06-admin/01-user-management.mdx`（規格 06-01），兩者不一致時以 docs 為準。

## Requirements

### Requirement: 讀取帳號須具備目前的系統管理員角色與查看權限

`GET /api/v1/users`、`GET /api/v1/users/{userId}`、`GET /api/v1/users/{userId}/account-changes` SHALL 只讓請求當下在資料庫中仍是系統管理員（含 Seeder 管理員）的帳號讀取。系統 MUST 依資料庫當下的角色判斷，不信任登入憑證內的角色；沒有可通行的登入狀態回 `401 AUTH_REQUIRED`，平台成員回 `403 PERMISSION_DENIED`，兩者錯誤外層的 `data` 都 MUST 為 `null`。

來源：06-01 §存取與分頁切換、§卡控機制 第 2、3 條；Scenario 06-01-S05、S06。

#### Scenario: 平台成員直接讀取

- **WHEN** 平台成員不經過頁面，分別送出 `GET /api/v1/users`、`GET /api/v1/users/{userId}`、`GET /api/v1/users/{userId}/account-changes`
- **THEN** 三個請求都回覆 `403`，`code` 為 `"PERMISSION_DENIED"`，`data` 為 `null`，回應中沒有任何帳號的姓名、Email 或異動紀錄

#### Scenario: 被降級的系統管理員以有效憑證讀取

- **WHEN** 系統管理員 A 仍在登入中，另一位系統管理員已把 A 降為平台成員，A 重新整理帳號列表
- **THEN** `GET /api/v1/users` 回覆 `403 PERMISSION_DENIED`，畫面導向 `/dashboard/dashboard`，看不到任何帳號資料，不必等登入狀態到期

#### Scenario: 未登入直接讀取

- **WHEN** 沒有登入 cookie 的請求送出 `GET /api/v1/users`
- **THEN** 回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，`data` 為 `null`

#### Scenario: 標記員拿不到任何帳號或任務資料

- **WHEN** 只有標記員任務角色的平台成員送出本頁八個端點中的任何一個
- **THEN** 每個請求都回覆 `403 PERMISSION_DENIED`、`data` 為 `null`，回應不含任何帳號、短碼、任務、資料集、標準答案或測試集標記；`DELETE /api/v1/users/{userId}` 的目標帳號維持原狀

### Requirement: 沒有權限的訪客導向可用的頁面

開啟 `/admin/user-management` 時，系統 SHALL 將未登入者導向登入頁、將平台成員導向儀表板；兩種情況頁面都 MUST NOT 掛載，也 MUST NOT 送出任何讀取帳號的請求。

來源：06-01 §存取與分頁切換 第 3、4 條、§卡控機制 第 1、2 條；Scenario 06-01-S03、S04。

#### Scenario: 未登入者開啟頁面

- **WHEN** 未登入的訪客開啟 `/admin/user-management`
- **THEN** 網址變成 `/account/login`，沒有送出 `GET /api/v1/users`

#### Scenario: 平台成員開啟頁面

- **WHEN** 平台成員直接開啟 `/admin/user-management`
- **THEN** 網址變成 `/dashboard/dashboard`，畫面上沒有任何帳號資料，沒有送出 `GET /api/v1/users`

### Requirement: 使用者管理與角色設定兩個分頁

使用者管理頁 SHALL 在頁首下方提供「使用者管理」與「角色設定」兩個分頁，進入時「使用者管理」為目前分頁並顯示全平台帳號列表；點「角色設定」分頁 SHALL 進入角色設定頁 `/admin/role-settings`（規格 06-02），角色設定頁的分頁列同樣是這兩個分頁，「角色設定」為目前分頁。

來源：06-01 §存取與分頁切換 第 1、2 條；06-02 §怎麼進來 第 2 條；Scenario 06-01-S01、S02（role-settings change 接手，原移交自 user-management clarification Q3）。

#### Scenario: 進入系統管理頁

- **WHEN** 系統管理員從側欄進入「系統管理」
- **THEN** 網址為 `/admin/user-management`，「使用者管理」分頁帶 `aria-selected="true"`，下方顯示全平台帳號列表

#### Scenario: 切換到角色設定

- **WHEN** 系統管理員在使用者管理分頁點「角色設定」分頁
- **THEN** 網址為 `/admin/role-settings`，畫面是角色設定頁並顯示角色權限矩陣，沒有落回儀表板
- **AND** 角色設定頁的「角色設定」分頁帶 `aria-selected="true"`，「使用者管理」分頁帶 `aria-selected="false"`

### Requirement: 窄螢幕仍可完成帳號管理

在 767px 以下的寬度，系統管理員 SHALL 仍能完成搜尋、篩選、換排序、新增、編輯、停用、啟用與刪除帳號；頁面本身 MUST NOT 出現橫向捲軸，表格放不下時由表格容器橫向捲動。工具列的搜尋框 SHALL 單獨在最上面一行，兩顆篩選、排序按鈕、「清除篩選」與「新增使用者」在它下面依寬度換行；排序按鈕只在這個寬度出現。刪除的確認視窗在這個寬度 SHALL 左右各留 16px，「取消」與「刪除」並排靠右、「取消」在左，兩顆都完整落在視窗內。

來源：06-01 §存取與分頁切換、§帳號列表 第 12、14 條、§邊界情況「以手機寬度開啟」；§已確認決議 Q7（版面與按鈕順序以原型為準）；Scenario 06-01-S08、S86、S87；issue #1185（維護者 2026-12-22 裁定手機的按鈕照原型並排靠右）。

#### Scenario: 以手機寬度管理帳號

- **WHEN** 系統管理員以 390px 寬度開啟頁面，依序搜尋、篩選、用排序按鈕換排序、新增、編輯、停用並啟用帳號
- **THEN** 每項操作都完成且畫面反映結果，文件寬度不大於視窗寬度

#### Scenario: 以手機寬度開啟刪除

- **WHEN** 系統管理員以 390px 寬度開啟頁面，帳號 B 已停用，捲動表格容器點擊 B 的「刪除」
- **THEN** 顯示刪除的確認視窗，「取消」在左、「刪除」在右，兩者上緣相同，都完整落在視窗內、可以點擊；文件寬度不大於視窗寬度

#### Scenario: 以手機寬度完成刪除

- **WHEN** 系統管理員以 390px 寬度開啟頁面，已對停用的帳號 B 點擊「刪除」，確認視窗已開啟，點擊確認視窗的「刪除」
- **THEN** `DELETE /api/v1/users/{B}` 回覆 `204`，畫面顯示「帳號已刪除」，B 的狀態為「已刪除」、從沒有選狀態的列表消失

#### Scenario: 手機上帳號列表的排序按鈕

- **WHEN** 系統管理員以手機寬度開啟，目前是預設排序，展開排序按鈕；介面分別是中文與英文
- **THEN** 按鈕中文是「建立時間：新到舊」，英文是 `Created At: newest first`；只聽文字時是「排序，建立時間：新到舊」與 `Sort, Created At: newest first`
- **AND** 選項由上而下，中文是「姓名：筆劃少到多」「姓名：筆劃多到少」「電子郵件：A 到 Z」「電子郵件：Z 到 A」「建立時間：新到舊」「建立時間：舊到新」，英文是 `Name: fewest strokes first`、`Name: most strokes first`、`Email: A to Z`、`Email: Z to A`、`Created At: newest first`、`Created At: oldest first`；目前那一個有打勾

#### Scenario: 排序按鈕只在手機出現

- **WHEN** 系統管理員把視窗分別調成 767px 與 768px 寬
- **THEN** 767px 看得到排序按鈕；768px 看不到，也不能用 `Tab` 走到

### Requirement: 以關鍵字搜尋帳號

系統 SHALL 以關鍵字同時比對未刪除帳號的姓名與 Email，採部分符合、不分大小寫；關鍵字中的 `%`、`_`、`\` MUST 當一般字元。已刪除的帳號 MUST NOT 被關鍵字比對到，也不比對它存放的改寫值。沒有符合的帳號時，系統 SHALL 顯示「找不到符合條件的使用者」「請嘗試清除篩選條件或使用不同的關鍵字」與「清除篩選」，不顯示錯誤；點「清除篩選」清空關鍵字與兩個篩選，排序與每頁筆數不變。有關鍵字（含還沒套用的字，去掉空白後）或任一個篩選時，工具列 SHALL 也有一顆「清除篩選」，作用相同；沒有時不顯示。排序不是條件，不影響它。

搜尋框當下顯示的文字（修剪空白後）就是「目前的關鍵字」；網址上的 `q` 是它被套用後的結果。關鍵字停止輸入 300 ms 後才套用；在這段待套用期間，系統管理員變更狀態或角色篩選時，列表 MUST 以搜尋框當下的文字為關鍵字，搜尋框已清空就不帶 `q`；搜尋框 MUST NOT 被網址上的舊 `q` 改回。一次操作 MUST 只送出一次對應的列表查詢，不得先送出帶舊關鍵字的查詢。待套用期間點「清除篩選」，待套用的關鍵字 MUST 作廢，延遲到點後 MUST NOT 把舊文字寫回。

來源：06-01 §帳號列表 第 1、4、5 條與條下註「關鍵字搜尋比對不到已刪除的帳號」、§邊界情況「篩選後沒有任何帳號」；待套用期間與第 2、3 條篩選交錯的情境另引第 2、3 條；Q24；Scenario 06-01-S10、S11、S84、S102、S103。

#### Scenario: 不分大小寫的部分比對

- **WHEN** 列表中有姓名含「Lin」的帳號，系統管理員搜尋「lin」
- **THEN** 只顯示姓名或 Email 含「lin」的帳號，不分大小寫

#### Scenario: 沒有符合的帳號

- **WHEN** 沒有任何帳號符合關鍵字，系統管理員送出搜尋
- **THEN** `GET /api/v1/users` 回覆 `200`、`data.items` 為空陣列，畫面顯示「找不到符合條件的使用者」與「清除篩選」，不顯示錯誤
- **AND** 點「清除篩選」後搜尋框清空、兩顆篩選按鈕回到「系統角色」「狀態」，網址沒有 `q`、`role`、`status`

#### Scenario: 關鍵字中的萬用字元當一般字元

- **WHEN** 沒有任何帳號的姓名或 Email 含 `%`，系統管理員搜尋 `%`
- **THEN** `data.items` 為空陣列，`data.total` 為 0

#### Scenario: 搜尋比對不到已刪除的帳號

- **WHEN** 帳號 B 原本姓名含「Lin」，B 已被刪除，系統管理員在「已刪除」篩選下搜尋「lin」，再分別搜尋「已刪除」與 `invalid`
- **THEN** 三次的 `GET /api/v1/users` 都回覆 `200`，`data.items` 不含 B；畫面顯示「找不到符合條件的使用者」與「清除篩選」，不顯示錯誤

#### Scenario: 待套用期間清空關鍵字後切換狀態

- **WHEN** 已套用關鍵字「old」，系統管理員清空搜尋框，在 300 ms 內把狀態篩選改為「已刪除」，之後讓延遲時間過去
- **THEN** 搜尋框為空，網址有 `status=deleted` 且沒有 `q`，最後一次 `GET /api/v1/users` 帶 `status=deleted` 且不帶 `q`，回到第一頁
- **AND** 延遲時間過去之後搜尋框仍為空、網址仍沒有 `q`

#### Scenario: 待套用期間清空關鍵字後切換角色

- **WHEN** 已套用關鍵字「old」，系統管理員清空搜尋框，在 300 ms 內把角色篩選改為「系統管理員」，之後讓延遲時間過去
- **THEN** 搜尋框為空，網址有 `role=super_admin` 且沒有 `q`，最後一次 `GET /api/v1/users` 帶 `role=super_admin` 且不帶 `q`，回到第一頁
- **AND** 延遲時間過去之後搜尋框仍為空、網址仍沒有 `q`

#### Scenario: 待套用期間輸入新關鍵字後切換篩選

- **WHEN** 系統管理員把搜尋框改成「new」，在 300 ms 內把狀態篩選改為「停用」
- **THEN** 網址同時有 `q=new` 與 `status=inactive`，列表只送出一次同時帶兩者的 `GET /api/v1/users`，延遲時間到點後不再重複送出查詢

#### Scenario: 待套用期間按清除篩選

- **WHEN** 已套用角色與狀態篩選，系統管理員在搜尋框輸入「new」，在 300 ms 內點「清除篩選」，之後讓延遲時間過去
- **THEN** 搜尋框為空，兩顆篩選按鈕回到「系統角色」「狀態」，網址沒有 `q`、`role`、`status`，每頁筆數保留，回到第一頁
- **AND** 延遲時間過去之後搜尋框仍為空、網址仍沒有 `q`，沒有任何帶舊文字的查詢送出

#### Scenario: 外部改變關鍵字時搜尋框跟著網址

- **WHEN** 搜尋框有待套用的文字，使用者按瀏覽器的上一頁使網址上的 `q` 改變
- **THEN** 搜尋框顯示網址上的 `q`，待套用的文字作廢

#### Scenario: 有條件時才出現清除篩選

- **WHEN** 列表有帳號，目前只換了排序；分兩種：(1) 不做操作；(2) 選狀態「停用」
- **THEN** (1) 工具列沒有「清除篩選」；(2) 工具列出現「清除篩選」

#### Scenario: 使用者管理清除篩選不改變排序

- **WHEN** 系統管理員已輸入關鍵字、選了狀態，並依姓名由小到大排序，點工具列的「清除篩選」
- **THEN** 關鍵字與兩個篩選都清空，仍依姓名排序；網址是 `/admin/user-management?sort=name.asc`，焦點在搜尋框

### Requirement: 依系統角色篩選

系統 SHALL 支援依系統角色篩選帳號列表，畫面是一顆單選的篩選按鈕：沒選時寫「系統角色」，選了寫那個值並多一顆只清掉它的 ×；選項只有「平台成員」「系統管理員」，沒有「全部角色」。沒選與兩個選項對應 API 的不給、`user`、`super_admin`；API MUST 以 `422 VALIDATION_FAILED` 拒絕其他值。

來源：06-01 §帳號列表 第 2、14 條、Q24；規格 03-01 §篩選按鈕；Scenario 06-01-S12、S100；clarification Q4。

#### Scenario: 只看系統管理員

- **WHEN** 列表中同時有平台成員與系統管理員，系統管理員在角色篩選選擇「系統管理員」
- **THEN** 列表只顯示系統角色為「系統管理員」的帳號，網址帶 `role=super_admin`

#### Scenario: 不存在的角色篩選值

- **WHEN** 系統管理員送出 `GET /api/v1/users?role=annotator`
- **THEN** 回覆 `422`，`code` 為 `"VALIDATION_FAILED"`

#### Scenario: 使用者管理的篩選按鈕與位置

- **WHEN** 系統管理員剛進入使用者管理，沒有套用任何條件；介面分別是中文與英文
- **THEN** 工具列由左至右是兩顆篩選按鈕、搜尋框與新增的按鈕；篩選按鈕中文是「系統角色」「狀態」，英文是 `System Role`、`Status`，都沒有 ×；沒有「清除篩選」，畫面上沒有「全部角色」「全部狀態」

### Requirement: 列表分頁並保留查詢條件

列表 SHALL 分頁，每頁預設 20 筆，可切換為 50 或 100 筆；列表下方顯示「共 N 筆 · 第 X / Y 頁」。換頁或切換每頁筆數時，系統 MUST 保留目前的關鍵字、系統角色篩選、帳號狀態篩選與排序；換頁時網址的頁次以 `page` 記錄（從 1 起算，第 1 頁不寫），不記 `offset`。「目前的關鍵字」是搜尋框當下顯示的文字（修剪空白後），關鍵字尚在待套用期間時也一樣；搜尋框已清空就不帶 `q`。API 的 `limit` MUST 介於 1–100、`offset` 不小於 0，超出回 `422 VALIDATION_FAILED`。

來源：06-01 §帳號列表 第 5、6、7 條與條下註、§邊界情況「篩選後結果超過一頁」；Scenario 06-01-S14、S15；clarification Q1。

#### Scenario: 換到第 2 頁

- **WHEN** 已套用關鍵字與篩選，並依姓名排序，符合的帳號有 24 筆，系統管理員換到第 2 頁
- **THEN** 顯示第 21 筆起的 4 個帳號，下方為「共 24 筆 · 第 2 / 2 頁」，關鍵字、篩選條件與排序不變；網址的 `page` 是 `2`，沒有 `offset`，列表請求帶 `limit=20&offset=20`

#### Scenario: 改為每頁 50 筆

- **WHEN** 每頁 20 筆、已套用關鍵字與篩選，系統管理員改為每頁 50 筆
- **THEN** 每頁最多顯示 50 筆，回到第 1 頁（網址沒有 `page`），關鍵字、篩選條件與排序不變

#### Scenario: 每頁筆數超過上限

- **WHEN** 系統管理員送出 `GET /api/v1/users?limit=101`
- **THEN** 回覆 `422 VALIDATION_FAILED`

#### Scenario: 待套用期間清空關鍵字後改每頁筆數

- **WHEN** 已套用關鍵字「old」，系統管理員清空搜尋框，在 300 ms 內改為每頁 50 筆，之後讓延遲時間過去
- **THEN** 網址有 `limit=50`，沒有 `q` 也沒有 `page`，最後一次 `GET /api/v1/users` 帶 `limit=50&offset=0` 且不帶 `q`，搜尋框仍為空

#### Scenario: 待套用期間輸入新關鍵字後換頁

- **WHEN** 符合的帳號超過一頁，系統管理員把搜尋框改成「new」，在 300 ms 內換到第 2 頁
- **THEN** 網址有 `q=new` 與 `page=2`，列表只送出一次同時帶兩者的 `GET /api/v1/users`（`offset=20`），延遲時間到點後不再重複送出查詢

### Requirement: 新增帳號並寄送設定密碼信

已設定寄信服務時，`POST /api/v1/users` SHALL 以姓名、Email、系統角色建立一個啟用中、尚未設定密碼的帳號，產生 24 小時有效的設定密碼連結並寄出設定密碼信，回 `201`、`Location` 指向新帳號、`data.setupMail` 為 `"sent"`。回應與畫面 MUST NOT 含設定密碼連結。畫面顯示「使用者已建立」與「設定密碼信已寄出」，對話框關閉。

來源：06-01 §新增帳號 第 1、2 條與條下註、§卡控機制 第 11 條；Scenario 06-01-S18、S24。

#### Scenario: 新增帳號成功

- **WHEN** 已設定寄信服務，系統管理員在「新增使用者」表單填寫姓名、未使用的 Email 與系統角色後點「儲存」
- **THEN** 收件人收到設定密碼信，列表第一列出現該帳號、狀態為「啟用」，該帳號 `passwordSetupPending` 為 `true`，畫面顯示「使用者已建立」與「設定密碼信已寄出」
- **AND** `201` 回應的 body 中沒有設定密碼連結或權杖

#### Scenario: 設定密碼信的寫法

- **WHEN** 系統管理員新增姓名為「王小明」的帳號且信已寄出，讀取那封信的主旨、純文字與 HTML 內文
- **THEN** 主旨為「設定你的 Label Suite 密碼 / Set up your Label Suite password」（ML-01），內文中文在前、英文在後，含「王小明，你好：」、ML-03 的本文、一條設定密碼連結與「這個連結在 24 小時內有效，只能使用一次。過期的話，可以在登入頁點「忘記密碼？」重新申請，或請系統管理員重發。」（ML-02～ML-06）
- **AND** 內文沒有帳號狀態、系統角色或密碼

#### Scenario: 欄位長度剛好到上限

- **WHEN** 系統管理員填寫 100 字的姓名、254 字且未使用的 Email 與系統角色後點「儲存」
- **THEN** 帳號建立成功，列表顯示完整的姓名與 Email

### Requirement: 設定密碼連結一次性且 24 小時內有效

設定密碼連結 SHALL 自產生起 24 小時內有效、只能成功使用一次；同一帳號重發時，原連結 MUST 作廢。過期、已用過或已作廢的連結一律回 `400 ACCOUNT_LINK_UNUSABLE`、顯示「連結無法使用」，不說明原因；作廢時間與使用時間 MUST 分開記錄。

來源：06-01 §新增帳號 條下註、§重發設定密碼信 條下註、§卡控機制 第 12 條、§邊界情況；Scenario 06-01-S19、S28、S29、S46。

#### Scenario: 受邀者在期限內設定密碼

- **WHEN** 帳號剛被新增，設定密碼連結產生未滿 24 小時，受邀的使用者開啟連結並設定密碼
- **THEN** 設定完成，之後可以用 Email 與該密碼登入，該帳號 `passwordSetupPending` 變為 `false`

#### Scenario: 開啟過期的連結

- **WHEN** 設定密碼連結產生已超過 24 小時，受邀的使用者開啟連結
- **THEN** 檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`，畫面顯示「連結無法使用」，無法設定密碼

#### Scenario: 連結使用兩次

- **WHEN** 受邀的使用者已用連結設定過密碼，再次開啟同一條連結
- **THEN** 檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`，畫面顯示「連結無法使用」

#### Scenario: 重發後開啟舊連結

- **WHEN** 已對帳號 A 重發設定密碼信，受邀的使用者開啟重發前的連結
- **THEN** 檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`，畫面顯示「連結無法使用」，無法設定密碼；舊連結記有作廢時間、沒有使用時間

### Requirement: 編輯帳號

`PUT /api/v1/users/{userId}` SHALL 一次送出姓名、Email、系統角色三欄並回 `200`；儲存後對話框關閉、列表顯示新內容、畫面顯示「帳號資訊已更新」。三欄的值都與目前相同時 MUST 不寫入任何資料、不留異動紀錄，照樣回 `200`。系統角色的變更自對方下一次操作起生效。

來源：06-01 §編輯帳號 第 1–3 條與條下註；Scenario 06-01-S30、S32。

#### Scenario: 修改姓名

- **WHEN** 系統管理員開啟某帳號的「編輯使用者」表單，修改姓名後點「儲存」
- **THEN** 列表顯示新的姓名，畫面顯示「帳號資訊已更新」

#### Scenario: 變更系統角色

- **WHEN** 帳號 B 是平台成員，系統管理員把 B 改為系統管理員並儲存
- **THEN** 列表顯示 B 為「系統管理員」；B 的下一次 `GET /api/v1/users` 回覆 `200`，B 可以進入使用者管理頁

#### Scenario: 沒有改任何欄位就儲存

- **WHEN** 系統管理員開啟編輯表單，不改任何欄位就點「儲存」
- **THEN** 回覆 `200`，該帳號的異動紀錄沒有新增

### Requirement: Email 正規化後唯一

系統 MUST 依規格 01-05 §Email 的識別規則正規化 Email 後判斷唯一，大小寫不同視為同一個，停用中的帳號也算；新增或編輯時 Email 已被其他帳號使用，MUST 回 `409 ACCOUNT_USER_EMAIL_EXISTS`、不寄信、不寫入，畫面顯示「Email 已存在」，表單不關閉。

來源：06-01 §卡控機制 第 6 條；Scenario 06-01-S26、01-05-S31。

#### Scenario: 大小寫不同的同一信箱

- **WHEN** 已有帳號使用 `Ann@Example.com`，系統管理員新增帳號並填寫 `ann@example.com`
- **THEN** 回覆 `409`，`code` 為 `"ACCOUNT_USER_EMAIL_EXISTS"`，畫面顯示「Email 已存在」，表單不關閉，沒有寄出任何信

#### Scenario: 大小寫不同的同一信箱視為同一個帳號

- **WHEN** 平台已有 `user@example.com`，系統管理員要用 `User@Example.com` 邀請
- **THEN** 被擋下，回覆 `409 ACCOUNT_USER_EMAIL_EXISTS`，畫面顯示「Email 已存在」，沒有新帳號

#### Scenario: 編輯成另一個帳號已使用的 Email

- **WHEN** 帳號 C 使用 `c@example.com`，系統管理員把帳號 B 的 Email 改為 `C@example.com` 並儲存
- **THEN** 回覆 `409 ACCOUNT_USER_EMAIL_EXISTS`，B 的 Email 不變，B 的登入狀態沒有失效

### Requirement: 修改 Email 使舊的登入狀態失效

修改 Email 成功時，系統 MUST 在同一筆交易讓該帳號所有登入狀態失效（不記成登出）、作廢所有未使用的一次性連結、取消待驗證的 Email 變更；對方下一次操作回 `401 AUTH_REQUIRED`，要用新 Email 重新登入。任何一步失敗時 Email 與上述狀態都 MUST 維持原狀。

來源：06-01 §編輯帳號 條下註、§邊界情況「修改正在登入中的帳號的 Email」；Scenario 06-01-S31；規格 01-03 §已確認決議 Q10；規格 01-04 §已確認決議 Q34。

#### Scenario: 修改登入中帳號的 Email

- **WHEN** 帳號 B 正在登入中，系統管理員修改 B 的 Email 並儲存
- **THEN** B 的下一次操作回覆 `401 AUTH_REQUIRED` 並回到登入頁；B 用舊 Email 登入失敗，用新 Email 與原密碼登入成功

#### Scenario: 修改 Email 讓一次性連結作廢

- **WHEN** 帳號 B 手上有一條未使用的重設密碼連結，系統管理員修改 B 的 Email
- **THEN** 那條連結的檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`

### Requirement: 停用帳號並撤銷登入狀態

列上點「停用」 SHALL 先開確認視窗「確定要停用 {姓名} 的帳號嗎？」並附警示「停用帳號後，對方會立即無法登入，所有登入中的狀態一併失效。」（DS-01），點視窗外不關閉；確認後 `PUT /api/v1/users/{userId}/account-status` 以 `{"status": "inactive"}` 停用，在同一筆交易讓登入狀態失效（不記成登出）、作廢未使用的一次性連結、取消待驗證的 Email 變更。帳號留在列表、狀態為「停用」，畫面顯示「帳號已停用」與「{姓名} 已無法登入，所有登入中的狀態都已失效。」（DS-04、DS-05）。

來源：06-01 §停用與啟用 第 1–3 條、§卡控機制 第 3 條；Scenario 06-01-S35、S36；規格 01-03 Q10；規格 01-04 Q34；clarification Q9。

#### Scenario: 停用登入中的帳號

- **WHEN** 帳號 B 啟用中且正在登入，系統管理員在確認視窗點「停用」
- **THEN** B 標示為「停用」並留在列表，畫面顯示「帳號已停用」；B 的下一次操作回覆 `401 AUTH_REQUIRED`，且 B 無法再用密碼或 Google 帳號登入

#### Scenario: 取消停用他人的帳號

- **WHEN** 系統管理員對帳號 B 點「停用」，確認視窗已開啟，點「取消」
- **THEN** 確認視窗關閉，沒有送出停用請求，B 維持「啟用」

#### Scenario: 停用讓一次性連結作廢

- **WHEN** 尚未設定密碼的帳號 A 有一條有效的設定密碼連結，系統管理員停用 A 後再啟用 A
- **THEN** 那條連結的檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`

#### Scenario: 停用不存在的狀態值

- **WHEN** 系統管理員送出 `PUT /api/v1/users/{userId}/account-status`，body 為 `{"status": "disabled"}`
- **THEN** 回覆 `422 VALIDATION_FAILED`，帳號狀態不變

### Requirement: 重新啟用不恢復舊的登入狀態

列上點「啟用」 SHALL 不經確認直接以 `{"status": "active"}` 送出，帳號標示為「啟用」、對方可以重新登入，畫面顯示「帳號已重新啟用」；啟用 MUST NOT 恢復停用前已失效的登入狀態。帳號已是要求的狀態時 MUST 不寫入、不留異動紀錄，照樣回 `200`。

來源：06-01 §停用與啟用 第 4 條與條下註、§邊界情況「停用後再重新啟用」；Scenario 06-01-S37。

#### Scenario: 啟用停用中的帳號

- **WHEN** 帳號 B 已停用，系統管理員點 B 的「啟用」
- **THEN** B 標示為「啟用」，畫面顯示「帳號已重新啟用」；B 可以重新登入，B 停用前持有的登入 cookie 仍回覆 `401`

### Requirement: 平台至少保留一位啟用中的系統管理員

系統 MUST 拒絕任何會讓平台沒有啟用中系統管理員的停用或降級，回 `409 ACCOUNT_LAST_ADMIN`、帳號維持原狀；計數不算已匿名化的帳號。檢查與更新 MUST 在同一個原子操作完成，兩位管理員同時停用對方時只有一個成功；後到者回 `409 ACCOUNT_LAST_ADMIN` 或 `409 ACCOUNT_UPDATE_CONFLICT`（clarification 技術預設 T13）。

來源：06-01 §卡控機制 第 14、15 條、§邊界情況；Scenario 06-01-S34、S40、S41；clarification Q7、T9。

#### Scenario: 降級最後一位系統管理員

- **WHEN** 平台沒有 Seeder 管理員、只有一位啟用中的系統管理員，把這位系統管理員改為平台成員並儲存
- **THEN** 回覆 `409 ACCOUNT_LAST_ADMIN`，畫面顯示「無法改為平台成員」與「平台至少要保留一位啟用中的系統管理員。」（ER-11、ER-12），系統角色不變

#### Scenario: 停用最後一位系統管理員

- **WHEN** 平台沒有 Seeder 管理員、只有一位啟用中的系統管理員，嘗試停用這位系統管理員
- **THEN** 回覆 `409 ACCOUNT_LAST_ADMIN`，畫面顯示「無法停用這個帳號」與「平台至少要保留一位啟用中的系統管理員。」（ER-10、ER-12），帳號維持「啟用」

#### Scenario: 兩位系統管理員同時停用對方

- **WHEN** 平台沒有 Seeder 管理員、只剩兩位啟用中的系統管理員，兩人同時送出停用對方的請求
- **THEN** 只有一個請求回覆 `200`，另一個回覆 `409`（`ACCOUNT_LAST_ADMIN` 或 `ACCOUNT_UPDATE_CONFLICT`），平台仍有一位啟用中的系統管理員；兩種資料庫都成立

### Requirement: 停用自己須二次確認並登出

目標是目前登入的帳號時，停用 SHALL 照樣經過確認視窗（警示改為 DS-02「這是你自己的帳號。停用後你會立即登出並回到登入頁，之後要由另一位系統管理員重新啟用才能再登入。」）並受 Seeder 與最後一位系統管理員的限制；成功時回應 `data.thisDeviceSignedOut` 為 `true` 並清掉這一台的登入 cookie，畫面清掉登入狀態後前往登入頁、不回列表、不顯示成功提示。

來源：06-01 §業務流程「停用的是自己」、§停用與啟用 條下註、§卡控機制 第 16 條；Scenario 06-01-S42、S43。

#### Scenario: 確認停用自己

- **WHEN** 系統管理員要停用自己且不違反保護規則，在確認視窗點「停用」
- **THEN** 回應 `data.thisDeviceSignedOut` 為 `true`，網址變成 `/account/login`；這一台再送出 `GET /api/v1/current-session` 回覆 `401`

#### Scenario: 取消停用自己

- **WHEN** 系統管理員對自己點「停用」，確認視窗已開啟，點「取消」
- **THEN** 帳號維持「啟用」，畫面停在列表

### Requirement: Seeder 管理員只能由初始化指令建立

第一位 Seeder 管理員 SHALL 只能由部署者明確執行的初始化指令建立，且 MUST 建立全新帳號，不得提升既有帳號；管理 API 與資料庫遷移 MUST NOT 自動建立。指令 MUST NOT 內建預設密碼。同一身分重複執行 SHALL 不產生變化；指定既有的非 Seeder 帳號時 MUST 明確失敗。帳號、憑證、角色、啟用狀態與 Seeder 標記 MUST 在同一交易完成。

來源：06-01 §卡控機制 第 18 條；Scenario 06-01-S59、S60、S61。

#### Scenario: 部署者建立第一位 Seeder 管理員

- **WHEN** 平台還沒有 Seeder 管理員，部署者執行初始化並提供密碼
- **THEN** 建立一位全新的 Seeder 管理員，可以用該密碼登入

#### Scenario: 重複執行初始化

- **WHEN** 已用某個身分建立 Seeder 管理員，以同一個身分再執行一次初始化
- **THEN** 沒有變化，平台仍只有一位 Seeder 管理員

#### Scenario: 以既有帳號執行初始化

- **WHEN** 平台上有一般帳號 E，指定 E 執行初始化
- **THEN** 指令明確失敗，E 的系統角色與權限沒有提升

### Requirement: 每次帳號異動都寫入異動紀錄

新增、編輯、角色變更、停用、啟用、生效的重發設定密碼信與刪除 SHALL 各寫一筆異動紀錄（時間、操作類型、操作者、變更前後的差異；「刪除」沒有差異），與異動在同一筆交易；一次儲存同時改了姓名或 Email 與系統角色時寫「編輯」與「角色變更」兩筆。紀錄寫不進去時異動 MUST 一併失敗、回 `500 INTERNAL_ERROR`，帳號維持原狀。

來源：06-01 §異動紀錄 條下註（七種操作類型）、§卡控機制「帳號異動的異動紀錄沒有留下」；Scenario 06-01-S51、S52、S53、S74。

#### Scenario: 五種異動各留一筆

- **WHEN** 系統管理員對帳號 B 依序新增、編輯姓名、停用、啟用，並變更 B 的系統角色，開啟 B 的異動紀錄
- **THEN** 看到五筆紀錄，`action` 依新到舊為 `roleChanged`、`activated`、`deactivated`、`updated`、`created`，各含時間、操作類型、操作者與變更前後的差異；畫面上的操作類型依序顯示「角色變更」「啟用」「停用」「編輯」「新增」（AL-05、AL-04、AL-03、AL-02、AL-01），每筆有「操作者：{名稱}」（AL-07）

#### Scenario: 重發成功留下紀錄

- **WHEN** 系統管理員已成功對帳號 A 重發設定密碼信，開啟 A 的異動紀錄
- **THEN** 最新一筆的 `action` 為 `setupMailResent`、`changes` 為空陣列；畫面顯示「重發設定密碼信」與「已產生新的設定密碼連結，舊連結已失效。」（AL-06、AL-15），不含連結

#### Scenario: 紀錄寫入失敗

- **WHEN** 異動紀錄無法寫入，系統管理員停用帳號 B
- **THEN** 回覆 `500 INTERNAL_ERROR`，畫面顯示「這次的變更沒有儲存」與「平台暫時沒有回應，帳號維持原狀。請稍後再試。」（ER-13、ER-15），B 維持「啟用」，B 的登入狀態沒有失效

#### Scenario: 刪除留下一筆沒有差異的紀錄

- **WHEN** 系統管理員刪除已停用的帳號 B，開啟 B 的異動紀錄
- **THEN** 最新一筆的 `action` 為 `deleted`、`changes` 為空陣列；畫面的操作類型徽章為「刪除」（英文介面 `Deleted`），只有時間、操作類型與「操作者：{名稱}」，沒有差異區塊

### Requirement: 異動紀錄不含敏感內容

`GET /api/v1/users/{userId}/account-changes` 的每一筆 MUST 恰好有 `id`、`occurredAt`、`action`、`actor`、`changes` 五個鍵，`changes[]` 的每一項 MUST 恰好有 `field`、`before`、`after`、`beforeRemoved`、`afterRemoved` 五個鍵，`changes[].field` 只會是 `name`、`email`、`role`、`status`；回應與畫面 MUST NOT 含密碼、設定密碼連結、權杖、請求識別碼、操作者當時的角色、寄信結果、清除原因或原始請求內容。

來源：06-01 §異動紀錄 條下註、§卡控機制 第 11 條、Q13；Scenario 06-01-S54；`api-contract.md` §listAccountChanges。

#### Scenario: 修改 Email 的紀錄

- **WHEN** 系統管理員把帳號 B 的 Email 由 `b@example.com` 改為 `b2@example.com`，檢視該筆紀錄的差異
- **THEN** 該筆 `action` 為 `updated`，`changes` 恰為 `[{"field": "email", "before": "b@example.com", "after": "b2@example.com", "beforeRemoved": false, "afterRemoved": false}]`；畫面顯示「電子郵件：b@example.com → b2@example.com」（AL-10、AL-13），沒有密碼、連結或其他登入用的資料

### Requirement: 只查詢單一帳號的異動紀錄

列表每一列 SHALL 提供「查看異動紀錄」入口，可讀名稱帶出該列的姓名；開啟側邊面板「異動紀錄」，副標「目標帳號：{姓名}」，只列出這個帳號的紀錄，由新到舊排列。查詢需要讀取帳號的權限；API 預設每頁 20 筆、上限 100，面板一次讀 100 筆。

來源：06-01 §異動紀錄 第 1、3 條與條下註；Scenario 06-01-S55、S56；clarification 技術預設 T12。

#### Scenario: 只看到目標帳號的紀錄

- **WHEN** 帳號 B 與 C 都有異動紀錄，系統管理員開啟 B 的異動紀錄
- **THEN** 面板只列出目標是 B 的紀錄，沒有 C 的紀錄

#### Scenario: 螢幕閱讀器讀出入口

- **WHEN** 使用螢幕閱讀器，移到帳號「王小明」那一列的「查看異動紀錄」入口
- **THEN** 讀出「查看 王小明 的異動紀錄」（AL-16）

### Requirement: 沒有異動紀錄時顯示空狀態

帳號沒有任何異動紀錄時，API SHALL 回 `200` 且 `data.items` 為空陣列，面板顯示「尚無異動紀錄」，不顯示錯誤。

來源：06-01 §異動紀錄 第 2 條、§邊界情況「帳號沒有任何異動」；Scenario 06-01-S58。

#### Scenario: 開啟沒有紀錄的帳號

- **WHEN** 帳號 D 沒有任何異動，系統管理員開啟 D 的異動紀錄
- **THEN** 面板顯示「尚無異動紀錄」，不顯示錯誤

### Requirement: 依帳號狀態篩選

系統 SHALL 支援依帳號狀態篩選，畫面是一顆單選的篩選按鈕：沒選時寫「狀態」，選了寫那個值並多一顆只清掉它的 ×；選項依序為「啟用」「停用」「已刪除」，沒有「全部狀態」。沒選與三個選項對應 API 與網址的不給、`active`、`inactive`、`deleted`；沒選時 MUST 只含啟用與停用，已刪除的帳號只在選「已刪除」時出現。API MUST 以 `422 VALIDATION_FAILED` 拒絕其他值；換頁時與其他條件一併保留。

來源：06-01 §帳號列表 第 3 條、§邊界情況「狀態篩選選已刪除但沒有任何已刪除的帳號」、§已確認決議 Q3、Q15、Q24；規格 03-01 §篩選按鈕；Scenario 06-01-S13、S73、S82、S83、S101；clarification 技術預設 UI-12。

#### Scenario: 只看停用的帳號

- **WHEN** 列表中同時有啟用與停用的帳號，系統管理員在狀態篩選選擇「停用」
- **THEN** 列表只顯示停用的帳號，網址帶 `status=inactive`

#### Scenario: 換頁後保留狀態篩選

- **WHEN** 系統管理員篩選「停用」後換頁
- **THEN** 狀態篩選條件不變，網址仍帶 `status=inactive`

#### Scenario: 預設列表不列已刪除的帳號

- **WHEN** 帳號 B 已刪除、帳號 C 停用，系統管理員沒有選狀態，開啟列表
- **THEN** 列表看到 C、看不到 B；`GET /api/v1/users`（沒有 `status`）的 `data.items` 不含 B，`data.total` 不計 B

#### Scenario: 只看已刪除的帳號

- **WHEN** 帳號 B 已刪除、帳號 C 停用，系統管理員在狀態篩選選擇「已刪除」
- **THEN** 列表只看到 B，網址帶 `status=deleted`；狀態篩選的選項由上而下為「啟用」「停用」「已刪除」

#### Scenario: 沒有已刪除的帳號

- **WHEN** 平台上沒有任何已刪除的帳號，系統管理員在狀態篩選選擇「已刪除」
- **THEN** `GET /api/v1/users?status=deleted` 回覆 `200`、`data.items` 為空陣列、`data.total` 為 0；畫面顯示「找不到符合條件的使用者」與「清除篩選」，不顯示錯誤

#### Scenario: 不存在的狀態篩選值

- **WHEN** 系統管理員送出 `GET /api/v1/users?status=removed`
- **THEN** 回覆 `422`，`code` 為 `"VALIDATION_FAILED"`

#### Scenario: 單獨清掉狀態

- **WHEN** 系統管理員已選系統角色「平台成員」與狀態「已刪除」，按「已刪除」那顆按鈕的 ×
- **THEN** 按鈕回到「狀態」，焦點在它上面；列出啟用與停用的平台成員，沒有已刪除的帳號；網址有 `role=user`、沒有 `status`

### Requirement: 重發設定密碼信

尚未設定密碼且啟用中的帳號那一列 SHALL 出現「重發設定密碼信」；`POST /api/v1/users/{userId}/password-setup-mails`（body 為 `{}`）作廢原連結、產生新連結並寄出，回 `201`、`data.setupMail` 為 `"sent"`，畫面顯示「設定密碼信已寄出」。已設定寄信服務但寄不出時 MUST 回 `503 ACCOUNT_SETUP_MAIL_FAILED`、什麼都不寫：原連結仍有效、沒有異動紀錄。

來源：06-01 §重發設定密碼信、§卡控機制 第 9 條；Scenario 06-01-S44、S45、S47；clarification Q1、Q4。

#### Scenario: 只有尚未設定密碼的帳號可以重發

- **WHEN** 帳號 A 尚未設定密碼、帳號 B 已設定密碼，兩者都啟用中，系統管理員檢視列表
- **THEN** 只有 A 那一列出現「重發設定密碼信」

#### Scenario: 重發設定密碼信成功

- **WHEN** 已設定寄信服務，帳號 A 尚未設定密碼，系統管理員點 A 的「重發設定密碼信」
- **THEN** 回覆 `201`、`data` 恰為 `{"setupMail": "sent"}`，A 收到新連結的信，畫面顯示「設定密碼信已寄出」

#### Scenario: 重發時郵件服務無法寄信

- **WHEN** 已設定寄信服務但郵件服務無法寄信，帳號 A 已有一條有效連結，系統管理員對 A 重發設定密碼信
- **THEN** 回覆 `503 ACCOUNT_SETUP_MAIL_FAILED`，畫面顯示「設定密碼信寄送失敗」；原本的連結仍可設定密碼，A 的異動紀錄沒有新增

#### Scenario: 重發後舊連結失效

- **WHEN** 帳號 A 已有一條有效連結，系統管理員對 A 重發設定密碼信
- **THEN** 系統寄出新連結，舊連結的檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`，新連結可以設定密碼

#### Scenario: 對已設定密碼的帳號重發

- **WHEN** 帳號 B 已設定密碼，系統管理員不經過頁面送出 B 的重發請求
- **THEN** 回覆 `409 ACCOUNT_SETUP_NOT_PENDING`，沒有寄信、沒有新連結、沒有異動紀錄

#### Scenario: 重發的 body 帶欄位

- **WHEN** 系統管理員送出重發請求，body 為 `{"email": "x@example.com"}`
- **THEN** 回覆 `422 VALIDATION_FAILED`，沒有寄信

### Requirement: 新增與編輯表單不提供帳號狀態

新增與編輯表單 MUST NOT 提供帳號狀態欄；新增的帳號一律為啟用，帳號狀態只能經由列上的「停用」「啟用」變更。`POST /api/v1/users` 與 `PUT /api/v1/users/{userId}` 的 body 帶 `status` 或任何未列出的欄位時 MUST 回 `422 VALIDATION_FAILED`。

來源：06-01 §新增帳號 條下註、§編輯帳號 條下註、§已確認決議 Q4、Q5；Scenario 06-01-S20。

#### Scenario: 表單沒有帳號狀態欄

- **WHEN** 系統管理員開啟新增或編輯表單，檢視表單欄位
- **THEN** 只有姓名、Email、系統角色三欄，沒有帳號狀態欄

#### Scenario: 新增的帳號為啟用

- **WHEN** 系統管理員新增帳號成功
- **THEN** 該帳號的 `status` 為 `"active"`，列表顯示「啟用」

#### Scenario: 繞過表單送出帳號狀態

- **WHEN** 系統管理員送出 `POST /api/v1/users`，body 多帶 `"status": "inactive"`
- **THEN** 回覆 `422 VALIDATION_FAILED`，沒有建立帳號

### Requirement: 異動帳號須另具備管理權限才會被接受

`POST /api/v1/users`、`PUT /api/v1/users/{userId}`、`PUT /api/v1/users/{userId}/account-status`、`POST /api/v1/users/{userId}/password-setup-mails`、`DELETE /api/v1/users/{userId}` SHALL 只接受請求當下是系統管理員的帳號；兩項使用者管理權限對系統管理員固定同開（06-01 Q12）。平台成員回 `403 PERMISSION_DENIED`，帶登入 cookie 卻沒有有效 CSRF 標頭回 `403 CSRF_FAILED`，沒有可通行的登入狀態回 `401 AUTH_REQUIRED`，三者都 MUST NOT 改動任何資料。

來源：06-01 §存取與分頁切換 條下註、§卡控機制 第 3 條、§已確認決議 Q12；Scenario 06-01-S07；PRD §權限矩陣「06 使用者管理」系統管理員 `D`。

#### Scenario: 被降級的系統管理員送出異動

- **WHEN** 系統管理員 A 仍在登入中，另一位系統管理員已把 A 降為平台成員，A 停用某個帳號
- **THEN** 回覆 `403 PERMISSION_DENIED`，該帳號維持「啟用」；畫面導向 `/dashboard/dashboard`

#### Scenario: 沒有 CSRF 標頭的異動

- **WHEN** 系統管理員帶著登入 cookie、不帶 CSRF 標頭送出 `POST /api/v1/users`
- **THEN** 回覆 `403`，`code` 為 `"CSRF_FAILED"`，沒有建立帳號、沒有寄信

#### Scenario: 沒有權限的刪除

- **WHEN** 帳號 B 已停用；平台成員送出 `DELETE /api/v1/users/{B}`，系統管理員帶登入 cookie 但不帶 CSRF 標頭送出同一個請求，沒有登入 cookie 的請求也送出同一個請求
- **THEN** 依序回覆 `403 PERMISSION_DENIED`、`403 CSRF_FAILED`、`401 AUTH_REQUIRED`，錯誤外層的 `data` 都為 `null`；B 維持停用，姓名與 Email 不變，異動紀錄沒有新增

### Requirement: 列表依建立時間由新到舊排序

列表預設 SHALL 依建立時間由新到舊；系統管理員可以改依姓名、電子郵件或建立時間、兩個方向排序，其他欄不能排。先後照 `list-sorting`，和介面語言無關；電子郵件不分大小寫。排序值相同時依看得到的其他內容決定，方向固定，全部相同才由帳號識別碼決定。`sort` 不是 `name`、`email`、`created_at` 加上 `.asc` 或 `.desc` 時回 `422`。

已刪除的帳號依姓名或電子郵件排時 SHALL 算沒有值，兩個方向都排最後。順序 MUST NOT 受它刪除前的姓名與 Email，或資料庫裡的改寫值影響。

來源：06-01 §帳號列表 第 12、13 條與條下註、Q15、Q17、Q24；規格 03-01 §表頭排序、Q38、Q39；Scenario 06-01-S16、S104～S107、S111。

#### Scenario: 新建立的帳號排在最前面

- **WHEN** 系統管理員剛新增一個帳號，開啟帳號列表且未調整排序
- **THEN** 那個帳號排在第 1 頁的第一列

#### Scenario: 點表頭改變帳號順序

- **WHEN** 系統管理員在第 2 頁，已選系統角色，目前是預設排序；分三種，各點一次表頭：(1)「姓名」；(2)「電子郵件」；(3)「建立時間」
- **THEN** (1) 姓名由小到大；(2) 電子郵件 A 到 Z；(3) 建立時間舊到新；三種都回到第 1 頁，系統角色仍選著，新的結果回來之前保留目前的列
- **AND** 系統角色、狀態與操作的表頭只有文字，沒有箭頭，不能點

#### Scenario: 姓名依數字、英文、筆劃排序

- **WHEN** 五個帳號的姓名是「陳思妤」「Amy」「丁語彤」「林佳蓉」「bob」，系統管理員點「姓名」表頭
- **THEN** 順序是 Amy、bob、丁語彤、林佳蓉、陳思妤；介面是中文或英文都相同

#### Scenario: 電子郵件排序不分大小寫

- **WHEN** 三個帳號建立時輸入的 Email 是 `Bob@example.com`、`amy@example.com`、`carl@example.com`，系統管理員點「電子郵件」表頭
- **THEN** 順序是 amy、Bob、carl

#### Scenario: 已刪除的帳號依姓名排序時順序固定

- **WHEN** 有 25 個已刪除的帳號，已選狀態「已刪除」、每頁 20 筆，依姓名排序，從第 1 頁換到第 2 頁，資料沒有變
- **THEN** 第 2 頁是另外 5 個帳號，沒有一個在第 1 頁出現過；`GET /api/v1/users?status=deleted` 帶 `sort=name.asc`、`name.desc`、`email.asc` 與 `email.desc`，四種的順序都相同

#### Scenario: 已刪除的帳號順序不透露原本是誰

- **WHEN** 兩個分開的平台各有一組已刪除的帳號，建立時間、系統角色與短碼逐一相同，只有刪除前的姓名與 Email 的先後相反；系統管理員在兩邊各以六種 `sort` 各讀一次 `GET /api/v1/users?status=deleted`
- **THEN** 每一種 `sort` 下兩組的短碼順序都相同；每一筆的 `name`、`email` 都是 `null`，回應不含刪除前的姓名、Email 或改寫值
- **AND** 改掉資料庫裡的改寫姓名與改寫 Email 之後再讀，順序不變

#### Scenario: 以已刪除帳號的舊資料搜尋時換排序也找不到

- **WHEN** 帳號 B 已刪除，其他帳號都不符合下列關鍵字；系統管理員分別以 B 刪除前的姓名、刪除前的 Email、存放的改寫姓名與改寫 Email 為關鍵字，各帶六種 `sort` 送出 `GET /api/v1/users`，有 `status=deleted` 與沒有 `status` 各一次
- **THEN** 每一次都回 `200`，`data.items` 是空陣列、`data.total` 是 `0`；回應不含 B 刪除前的姓名與 Email，也不含改寫值

#### Scenario: 排序值相同時依看得到的內容

- **WHEN** 兩個帳號看得到的內容只有下表的一項不同，其他都相同；把兩者的識別碼先後對調再排一次
- **THEN** 兩次的先後相同，依下表；選的排序是另一個方向時，這幾項的方向也不變

| 只有哪一項不同           | 在前面的                   |
| :----------------------- | :------------------------- |
| 建立時間                 | 較新的                     |
| 姓名、電子郵件           | 較小的；沒有值的在後       |
| 系統角色                 | 系統管理員                 |
| 狀態                     | 依啟用、停用、已刪除的先後 |
| 「停用」能不能按         | 能按的；Seeder 管理員在後  |
| 有沒有「重發設定密碼信」 | 沒有的                     |
| 短碼、姓名的大小寫       | 每次都是同一個             |

#### Scenario: 名單以外的排序被拒絕

- **WHEN** 系統管理員分別送出 `GET /api/v1/users?sort=role.asc`、`?sort=name`、`?sort=NAME.ASC` 與 `?sort=`
- **THEN** 四次都回 `422 VALIDATION_FAILED`，`errors` 只有一項，`location` 是 `query`、`field` 是 `sort`

#### Scenario: 沒有權限時先回 403

- **WHEN** 平台成員送出 `GET /api/v1/users?sort=role.asc` 與 `GET /api/v1/users?sort=name.asc`；另一次沒有登入送出同樣的請求
- **THEN** 平台成員兩次都回 `403 PERMISSION_DENIED`，沒有登入的回 `401 AUTH_REQUIRED`；回應沒有任何帳號資料，也不說 `sort` 無效

#### Scenario: 帳號列表聽得到排序

- **WHEN** 目前依別的方式排序，系統管理員只聽文字，從排序的選單選下表的一種
- **THEN** 聽到下表那一句，只有一次；那一欄的表頭說出目前是由小到大還是由大到小，別的欄位不說方向

| 選的             | 中文                     | English                                |
| :--------------- | :----------------------- | :------------------------------------- |
| 姓名：筆劃少到多 | 已依姓名排序：筆劃少到多 | `Sorted by Name: fewest strokes first` |
| 姓名：筆劃多到少 | 已依姓名排序：筆劃多到少 | `Sorted by Name: most strokes first`   |
| 電子郵件：A 到 Z | 已依電子郵件排序：A 到 Z | `Sorted by Email: A to Z`              |
| 電子郵件：Z 到 A | 已依電子郵件排序：Z 到 A | `Sorted by Email: Z to A`              |
| 建立時間：新到舊 | 已依建立時間排序：新到舊 | `Sorted by Created At: newest first`   |
| 建立時間：舊到新 | 已依建立時間排序：舊到新 | `Sorted by Created At: oldest first`   |

### Requirement: 本頁只管理系統角色

使用者管理頁 SHALL 只管理系統角色；列表、新增表單、編輯表單與 API MUST NOT 提供指派任務角色的欄位或操作。新增表單在系統角色下方提示「任務角色（標記員、審核員等）在任務詳情頁個別指派」。

來源：06-01 §使用角色、§帳號列表 條下註；Scenario 06-01-S17。

#### Scenario: 本頁沒有任務角色

- **WHEN** 系統管理員檢視列表與新增、編輯表單
- **THEN** 沒有任何指派專案負責人、審核員或標記員的欄位或操作；新增表單顯示「任務角色（標記員、審核員等）在任務詳情頁個別指派」

### Requirement: 設定密碼信寄不出去時不建立帳號

已設定寄信服務但設定密碼信當場寄不出（寄信服務拒絕、逾時、連線錯誤，只試一次）時，`POST /api/v1/users` MUST 回 `503 ACCOUNT_SETUP_MAIL_FAILED`，不寫入帳號、連結與異動紀錄；畫面顯示「設定密碼信寄送失敗」，表單保留已填內容，可以再按一次「儲存」。

來源：06-01 §業務流程 E1b、§卡控機制 第 7 條、§邊界情況「新增時郵件服務暫時無法寄信」；Scenario 06-01-S27；clarification Q1。

#### Scenario: 新增時郵件服務無法寄信

- **WHEN** 已設定寄信服務但郵件服務無法寄信，系統管理員新增帳號並點「儲存」
- **THEN** 回覆 `503`，`code` 為 `"ACCOUNT_SETUP_MAIL_FAILED"`；畫面顯示「設定密碼信寄送失敗」，對話框保留已填內容，列表沒有該帳號
- **AND** 資料庫沒有這個 Email 的帳號、沒有對應的設定密碼連結，稽核紀錄沒有新增

### Requirement: 姓名、Email 與系統角色的欄位規則

姓名、Email、系統角色 SHALL 為必填；姓名去頭尾空白後 1–100 字，Email 須為有效格式且最多 254 字，系統角色只能是平台成員或系統管理員，新增時沒有預設值。前端驗證不過時 MUST NOT 送出，顯示「請填寫姓名與有效 Email」並保留已填內容；後端 MUST 以 `422 VALIDATION_FAILED` 拒絕不合規則或多出欄位的請求，不建立也不修改帳號。

來源：06-01 §資料欄位、§卡控機制 第 4、5 條、§已確認決議 Q1；Scenario 06-01-S21、S22、S23、S25；clarification Q4。

#### Scenario: 表單未填 Email

- **WHEN** 系統管理員在「新增使用者」表單不填 Email 就點「儲存」
- **THEN** 沒有送出請求，畫面顯示「請填寫姓名與有效 Email」，表單保留已填內容

#### Scenario: 姓名超過 100 字

- **WHEN** 系統管理員填寫 101 字的姓名後點「儲存」
- **THEN** 沒有送出請求，畫面顯示「請填寫姓名與有效 Email」，表單保留已填內容；姓名欄保留完整 101 字，沒有被截斷

#### Scenario: Email 超過 254 字

- **WHEN** 系統管理員填寫 255 字的 Email 後點「儲存」
- **THEN** 沒有送出請求，畫面顯示「請填寫姓名與有效 Email」，表單保留已填內容

#### Scenario: 新增時沒有選系統角色

- **WHEN** 系統管理員開啟「新增使用者」表單，填寫姓名與 Email、不選系統角色就點「儲存」
- **THEN** 系統角色欄預設停在「請選擇系統角色」，沒有送出請求，畫面顯示「請填寫姓名與有效 Email」

#### Scenario: 送出不存在的系統角色

- **WHEN** 具備管理權限的系統管理員不經過頁面，以 `role` 為 `"annotator"` 送出 `POST /api/v1/users`
- **THEN** 回覆 `422 VALIDATION_FAILED`，沒有建立帳號、沒有寄信

### Requirement: Seeder 管理員不能被停用、降級或移除保護

系統 MUST 拒絕停用、降級或刪除 Seeder 管理員，也 MUST 拒絕取消其 Seeder 管理員身分：經由 API 回 `409 ACCOUNT_SEEDER_PROTECTED`、什麼都不寫；繞過 API 直接寫入資料庫時，SQLite 與 PostgreSQL 都 MUST 拒絕。頁面上 Seeder 管理員那一列的「停用」 SHALL 呈不可用並說明「Seeder 管理員不可停用」，點了不開確認視窗；那一列 MUST NOT 有「刪除」。

來源：06-01 §停用與啟用 條下註、§刪除帳號 條下註、§卡控機制「停用、降級、刪除 Seeder 管理員」；Scenario 06-01-S33、S38、S39；ui-design §已核可例外 E-5。

#### Scenario: 降級 Seeder 管理員

- **WHEN** 系統管理員把 Seeder 管理員的系統角色改為平台成員並儲存
- **THEN** 回覆 `409`，`code` 為 `"ACCOUNT_SEEDER_PROTECTED"`；畫面顯示「Seeder 管理員不可降為平台成員」與「Seeder 管理員是平台部署時建立的第一位系統管理員，讓平台永遠保有一位管理者。」（ER-08、ER-09），表單保留，系統角色不變

#### Scenario: 停用 Seeder 管理員

- **WHEN** 系統管理員檢視 Seeder 管理員那一列並點「停用」，另外不經過頁面送出停用該帳號的請求
- **THEN** 「停用」為 `aria-disabled="true"`、可讀名稱與滑鼠提示為「Seeder 管理員不可停用」，沒有開啟確認視窗；不經頁面的請求回覆 `409 ACCOUNT_SEEDER_PROTECTED`，帳號維持「啟用」

#### Scenario: 移除 Seeder 管理員的保護

- **WHEN** 平台有 Seeder 管理員，不經過頁面直接對資料庫刪除該帳號、把其 Seeder 標記改為否、把其停用或把其系統角色改為 `user`，在 SQLite 與 PostgreSQL 各試一次
- **THEN** 每一次寫入都被資料庫拒絕，Seeder 管理員維持不變
- **AND** `PUT /api/v1/users/{userId}` 的 body 帶 `isSeeder` 時回覆 `422 VALIDATION_FAILED`

#### Scenario: 刪除 Seeder 管理員

- **WHEN** 系統管理員不經過頁面送出 `DELETE /api/v1/users/{Seeder 管理員的 id}`
- **THEN** 回覆 `409`，`code` 為 `"ACCOUNT_SEEDER_PROTECTED"`；Seeder 管理員維持啟用，姓名、Email 與 Seeder 身分不變，`deletedCode` 為 `null`，異動紀錄沒有新增

### Requirement: 沒有設定寄信服務時照樣建立帳號

部署沒有設定寄信服務時，`POST /api/v1/users` SHALL 照樣建立帳號與設定密碼連結並寫異動紀錄，回 `201`、`data.setupMail` 為 `"not_configured"`，連結只寫進伺服器紀錄。畫面以「使用者已建立，設定密碼信沒有寄出」與「這個部署沒有設定寄信服務。設定密碼連結已寫進伺服器紀錄，請從紀錄取出後轉給對方。」（TS-03、TS-04）告知，MUST NOT 顯示「設定密碼信寄送失敗」，畫面與回應 MUST NOT 含連結本身。

來源：06-01 §新增帳號 條下註、§業務流程 E1a、§卡控機制 第 8、11 條、§已確認決議 Q9、Q11；Scenario 06-01-S48；ui-design §已核可例外 E-1。

#### Scenario: 沒有設定寄信服務時新增帳號

- **WHEN** 這個部署沒有設定寄信服務，系統管理員新增帳號並點「儲存」
- **THEN** 回覆 `201`、`data.setupMail` 為 `"not_configured"`，列表出現該帳號；畫面以資訊色提示顯示「使用者已建立，設定密碼信沒有寄出」與 TS-04 的說明，不顯示「設定密碼信寄送失敗」，畫面與回應都沒有連結本身
- **AND** 伺服器紀錄有一條這個帳號的設定密碼連結，用它可以設定密碼

### Requirement: 沒有設定寄信服務時重發仍然生效

部署沒有設定寄信服務時，重發 SHALL 照樣作廢舊連結、產生新連結、留一筆「重發設定密碼信」異動紀錄，回 `201`、`data.setupMail` 為 `"not_configured"`，新連結只寫進伺服器紀錄；畫面顯示「已產生新的設定密碼連結，信沒有寄出」與「這個部署沒有設定寄信服務。舊連結已失效，新連結在伺服器紀錄裡，請轉給對方。」（TS-08、TS-09），MUST NOT 顯示「設定密碼信寄送失敗」。

來源：06-01 §重發設定密碼信 條下註、§卡控機制 第 10 條、§邊界情況、§已確認決議 Q9；Scenario 06-01-S49；ui-design §已核可例外 E-2。

#### Scenario: 沒有設定寄信服務時重發

- **WHEN** 這個部署沒有設定寄信服務，帳號 A 尚未設定密碼，系統管理員對 A 重發設定密碼信
- **THEN** 舊連結的檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`，新連結只在伺服器紀錄裡且可用；A 的異動紀錄多一筆 `setupMailResent`；畫面以資訊色提示顯示「已產生新的設定密碼連結，信沒有寄出」與 TS-09 的說明

### Requirement: 信未寄出的標記

部署沒有設定寄信服務時，尚未設定密碼且啟用中的帳號那一列 SHALL 在狀態旁多一個「信未寄出」標記，`setupMailUnsent` 為 `true`；其餘帳號 MUST NOT 出現。停用中的帳號 MUST NOT 出現這個標記與「重發設定密碼信」，對停用中的帳號重發回 `409 ACCOUNT_SETUP_NOT_PENDING`。

來源：06-01 §帳號列表 條下註、§已確認決議 Q10；Scenario 06-01-S50；clarification Q5；ui-design §已核可例外 E-3。

#### Scenario: 信未寄出的標記只出現在尚未設定密碼的列

- **WHEN** 這個部署沒有設定寄信服務，帳號 A 尚未設定密碼、帳號 B 已設定密碼，兩者都啟用中，系統管理員開啟帳號列表
- **THEN** A 那一列有「信未寄出」，B 那一列沒有

#### Scenario: 停用中的受邀者沒有重發與標記

- **WHEN** 這個部署沒有設定寄信服務，尚未設定密碼的帳號 A 已停用，系統管理員開啟列表，再不經過頁面送出 A 的重發請求
- **THEN** A 那一列沒有「信未寄出」也沒有「重發設定密碼信」，`passwordSetupPending` 與 `setupMailUnsent` 依序為 `true`、`false`；重發回覆 `409 ACCOUNT_SETUP_NOT_PENDING`，A 的異動紀錄沒有新增

#### Scenario: 有寄信服務時沒有信未寄出的標記

- **WHEN** 這個部署已設定寄信服務，帳號 A 尚未設定密碼，系統管理員開啟列表
- **THEN** A 那一列沒有「信未寄出」，有「重發設定密碼信」

### Requirement: 尚未設定密碼的判定

帳號沒有本地密碼、也沒有連結 Google 帳號時，系統 SHALL 判定為尚未設定密碼；只用 Google 登入、沒有本地密碼的帳號 MUST NOT 算尚未設定密碼，列上不出現「重發設定密碼信」與「信未寄出」，重發回 `409 ACCOUNT_SETUP_NOT_PENDING`。

來源：06-01 §資料欄位「設定密碼狀態」；clarification Q2（取代 #724 clarification D19 的定義）。

#### Scenario: 只用 Google 登入的帳號不算尚未設定密碼

- **WHEN** 這個部署沒有設定寄信服務，帳號 G 沒有本地密碼但已連結 Google 帳號，系統管理員開啟列表，再不經過頁面送出 G 的重發請求
- **THEN** G 的 `passwordSetupPending` 為 `false`，那一列沒有「重發設定密碼信」與「信未寄出」；重發回覆 `409 ACCOUNT_SETUP_NOT_PENDING`

### Requirement: 改受邀者的 Email 不自動補寄

系統管理員改尚未設定密碼的帳號的 Email 時，系統 SHALL 只作廢舊連結、不寄任何信，儲存不因寄信而被擋；畫面在「帳號資訊已更新」之外顯示補充說明「原本的設定密碼連結已失效。請在這一列點「重發設定密碼信」，為新的電子郵件產生新連結。」（TS-06）。

來源：06-01 §編輯帳號；clarification Q6。

#### Scenario: 改受邀者的 Email 後提醒重發

- **WHEN** 帳號 A 尚未設定密碼且有一條有效連結，系統管理員把 A 的 Email 改成另一個未使用的 Email 並儲存
- **THEN** 回覆 `200`，沒有寄出任何信，舊連結的檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`；畫面顯示「帳號資訊已更新」與 TS-06 的補充說明，A 那一列仍有「重發設定密碼信」

### Requirement: 系統管理員改自己的 Email 或降級自己

系統管理員改了自己的 Email 時，回應 SHALL 帶 `data.thisDeviceSignedOut` 為 `true` 並清掉這一台的登入 cookie，畫面前往登入頁；把自己降為平台成員時，儲存成功後下一次請求回 `403 PERMISSION_DENIED`，畫面導向儀表板，看不到帳號資料。

來源：06-01 §編輯帳號 條下註；規格 01-05 §四種改動讓所有裝置重新登入 第 2 條；clarification Q8。

#### Scenario: 改自己的 Email 後這一台回到登入頁

- **WHEN** 系統管理員 A 在編輯表單把自己的 Email 改成另一個未使用的 Email 並儲存
- **THEN** 回應 `data.thisDeviceSignedOut` 為 `true`，網址變成 `/account/login`；A 用新 Email 與原密碼可以登入

#### Scenario: 把自己降為平台成員後回到儀表板

- **WHEN** 平台另有一位啟用中的系統管理員，系統管理員 A 把自己的系統角色改為平台成員並儲存
- **THEN** 回應 `data.thisDeviceSignedOut` 為 `false`；畫面接著導向 `/dashboard/dashboard`，側欄在下一次換頁後沒有「系統管理」

### Requirement: 時間依瀏覽者裝置的時區顯示

API 的時間 SHALL 以 UTC ISO 8601 回傳；列表的建立時間 SHALL 依瀏覽者裝置的時區顯示到日（YYYY-MM-DD），異動紀錄的時間依裝置時區顯示到分。

來源：06-01 §資料欄位「建立時間」、§異動紀錄 條下註、§邊界情況「兩位系統管理員的裝置在不同時區」、§已確認決議 Q2；Scenario 06-01-S57。

#### Scenario: 依裝置時區顯示紀錄時間

- **WHEN** 帳號 B 的某筆異動發生在台北時間 2026-11-04 09:00（`occurredAt` 為 `2026-11-04T01:00:00.000Z`），系統管理員的裝置設為東京時區，開啟 B 的異動紀錄
- **THEN** 該筆紀錄顯示 2026-11-04 10:00

### Requirement: 讀取失敗時可以重試

帳號列表或異動紀錄讀取失敗（`403` 以外）時，系統 SHALL 在原位置顯示「平台暫時沒有回應，請稍後再試。」與「重試」，工具列與面板保持可用；點「重試」重新讀取。登入狀態已結束時的 `401` 回到登入頁，不顯示這一句，見 `frontend-api-client`「延續後仍不通就重新問登入狀態」。讀取或送出回 `403` 時 MUST NOT 顯示錯誤提示，而是清掉畫面上的帳號資料並依當下角色導向。

來源：06-01 §存取與分頁切換 條下註；frontend-agent-rules F8；clarification 技術預設 UI-9；session-expired clarification Q4。

#### Scenario: 列表讀取失敗後重試

- **WHEN** `GET /api/v1/users` 第一次回覆 `500`、第二次回覆 `200`，系統管理員開啟頁面後點「重試」
- **THEN** 第一次後表格位置顯示「平台暫時沒有回應，請稍後再試。」與「重試」，搜尋與篩選列仍可操作；點「重試」後顯示帳號列表

#### Scenario: 異動紀錄讀取失敗後重試

- **WHEN** `GET /api/v1/users/{userId}/account-changes` 第一次回覆 `500`、第二次回覆 `200`，系統管理員開啟面板後點「重試」
- **THEN** 面板內先顯示同一句與「重試」、面板不關閉；點「重試」後列出紀錄

#### Scenario: 登入狀態還在時的 401 也可以重試

- **WHEN** 系統管理員開啟使用者管理頁，`GET /api/v1/users` 在延續後仍回覆 `401`，重新讀取登入狀態回覆 `200`、是同一個帳號
- **THEN** 表格位置顯示「平台暫時沒有回應，請稍後再試。」與「重試」，沒有被帶到儀表板或登入頁

### Requirement: 被清除的值顯示已清除

異動紀錄裡已被清除的姓名或 Email，API SHALL 在對應的 `before` 或 `after` 回 `null`，並把同一項的 `beforeRemoved` 或 `afterRemoved` 設為 `true`；其他情況這兩個旗標 MUST 為 `false`，`null` 仍表示本來沒有值。面板 SHALL 依旗標在每一個被清除的值的位置顯示「已清除」（英文介面 `Removed`），用次要文字色，MUST NOT 依 `null` 判斷；時間、操作類型與操作者照舊。清除原因 MUST NOT 出現在回應與畫面。

來源：規格 06-01 §異動紀錄、§邊界情況「新增或編輯紀錄裡的姓名與 Email 已被清除」、Q13；Scenario 06-01-S62；規格 06-02 §稽核事件與保存期限 第 4 條、Q14；`api-contract.md` §listAccountChanges、§欄位遮蔽；`ui-design.md` §渲染規則。

#### Scenario: 被清除的值顯示已清除

- **WHEN** 帳號 B 的「編輯」紀錄寫下已滿 13 個月，紀錄裡姓名由 `Amy` 改為 `Amy Chen`、Email 由 `amy@example.com` 改為 `amy.chen@example.com`，兩者都已被清除，系統管理員開啟 B 的異動紀錄
- **THEN** API 回 `200`，該筆 `action` 為 `updated`，`changes` 恰為 `[{"field": "name", "before": null, "after": null, "beforeRemoved": true, "afterRemoved": true}, {"field": "email", "before": null, "after": null, "beforeRemoved": true, "afterRemoved": true}]`，`occurredAt`、`action`、`actor` 與清除前相同
- **AND** 面板那一筆顯示「姓名：已清除 → 已清除」「電子郵件：已清除 → 已清除」，「已清除」為次要文字色，時間、操作類型徽章「編輯」與「操作者：{名稱}」照舊顯示
- **AND** 回應與畫面都不含 `Amy`、`Amy Chen`、`amy@example.com`、`amy.chen@example.com` 與任何清除原因

#### Scenario: 新增紀錄被清除的值與本來沒有的值分開顯示

- **WHEN** 帳號 B 的「新增」紀錄寫下已滿 13 個月，姓名與 Email 已被清除，系統管理員開啟 B 的異動紀錄
- **THEN** 該筆 `changes` 中 `name` 與 `email` 兩項的 `before` 為 `null`、`beforeRemoved` 為 `false`，`after` 為 `null`、`afterRemoved` 為 `true`；`role` 與 `status` 兩項的兩個旗標都是 `false`、`after` 為原值
- **AND** 面板顯示「姓名：已清除」「電子郵件：已清除」，沒有箭頭，不顯示成空白、「無」或「—」

#### Scenario: 英文介面顯示 Removed

- **WHEN** 介面語言為英文，系統管理員開啟一筆姓名改前改後都被清除的「編輯」紀錄
- **THEN** 那一行以英文模板顯示，兩個值的位置都是 `Removed`

#### Scenario: 保留期內的值照原值顯示

- **WHEN** 帳號 B 的「編輯」紀錄寫下未滿 13 個月，Email 由 `b@example.com` 改為 `b2@example.com`，系統管理員開啟 B 的異動紀錄
- **THEN** 該筆 `changes` 為 `[{"field": "email", "before": "b@example.com", "after": "b2@example.com", "beforeRemoved": false, "afterRemoved": false}]`，畫面沒有任何「已清除」

#### Scenario: 平台成員與未登入者讀不到任何紀錄

- **WHEN** 帳號 B 有已被清除與未被清除的紀錄，平台成員與未登入的訪客分別讀取 `GET /api/v1/users/{B}/account-changes`
- **THEN** 平台成員得到 `403 PERMISSION_DENIED`、`data` 為 `null`；未登入的訪客得到 `401 AUTH_REQUIRED`；兩個回應都不含 `changes`、`beforeRemoved` 或 `afterRemoved`

#### Scenario: 帳號不存在或參數不合時錯誤碼不變

- **WHEN** 系統管理員以不存在的 `userId`、不是 UUID 的 `userId`、`limit=101` 分別讀取異動紀錄
- **THEN** 依序得到 `404 NOT_FOUND`、`422 VALIDATION_FAILED`、`422 VALIDATION_FAILED`，回應都不含 `changes`

### Requirement: 其他異動不受清除影響

「停用」「啟用」「角色變更」「重發設定密碼信」「刪除」五種紀錄與操作者 MUST NOT 因個資清除而改變；`role`、`status` 兩個欄位的 `beforeRemoved`、`afterRemoved` MUST 永遠是 `false`。操作者是未刪除的帳號時顯示他目前的姓名；操作者的帳號已被刪除時，`actor.name` MUST 為 `null`、`actor.deletedCode` 為他的短碼，畫面顯示「已刪除的使用者 #{短碼}」。

來源：規格 06-01 §異動紀錄 條下註「操作者的帳號後來被刪除時」、§邊界情況「停用、啟用、角色變更、重發設定密碼信的紀錄寫下已超過 13 個月」「做過操作的系統管理員後來被刪除」、Q13、Q17；Scenario 06-01-S63、S76；規格 06-02 §稽核事件與保存期限 第 4 條。

#### Scenario: 其他異動不受清除影響

- **WHEN** 帳號 B 的「停用」紀錄寫下已超過 13 個月，每天的清除跑完後，系統管理員開啟 B 的異動紀錄
- **THEN** 該筆 `changes` 恰為 `[{"field": "status", "before": "active", "after": "inactive", "beforeRemoved": false, "afterRemoved": false}]`
- **AND** 面板那一筆照舊顯示「停用」與狀態的前後值，沒有任何「已清除」

#### Scenario: 操作者名稱不受清除影響

- **WHEN** 系統管理員 A（目前姓名 `Ben Chen`）寫下的「編輯」紀錄已被清除姓名與 Email，系統管理員開啟該帳號的異動紀錄
- **THEN** 該筆 `actor` 為 `{"id": "<A 的 id>", "name": "Ben Chen", "deletedCode": null}`，面板顯示「操作者：Ben Chen」

#### Scenario: 已刪除的操作者

- **WHEN** 系統管理員 A 停用過帳號 C，之後 A 被停用並刪除、短碼為 `R4TW9P`，系統管理員開啟 C 的異動紀錄
- **THEN** 那筆 `deactivated` 的 `actor` 恰為 `{"id": "<A 的 id>", "name": null, "deletedCode": "R4TW9P"}`，與 A 在 `GET /api/v1/users?status=deleted` 的 `deletedCode` 相同
- **AND** 面板那一筆顯示「操作者：已刪除的使用者 #R4TW9P」，與 A 在「已刪除」篩選下那一列的姓名相同；回應與畫面不含 A 原本的姓名

### Requirement: 刪除已停用的帳號

停用中、不是 Seeder 管理員的帳號，系統管理員確認刪除後，`DELETE /api/v1/users/{userId}` SHALL 回 `204` 且沒有 body；帳號的狀態成為「已刪除」（`deleted`），配發一個 6 個字元的短碼，從沒有選狀態的列表消失，畫面顯示「帳號已刪除」。刪除 MUST NOT 可以復原：沒有任何請求能把已刪除的帳號改回啟用或停用。

來源：06-01 §刪除帳號 第 1、2 條與條下註、§業務流程「刪除帳號」、Q14、Q17；Scenario 06-01-S64；ADR-008 D7；`api-contract.md` §deleteUser。

#### Scenario: 刪除已停用的帳號

- **WHEN** 帳號 B 已停用，系統管理員對 B 點擊「刪除」，在確認視窗點擊「刪除」
- **THEN** `DELETE /api/v1/users/{B}` 回覆 `204`、沒有 body，畫面顯示「帳號已刪除」
- **AND** 沒有選狀態時重查的列表沒有 B；`GET /api/v1/users/{B}` 回覆 `200`，`data.status` 為 `"deleted"`

#### Scenario: 刪除後的帳號只回短碼

- **WHEN** 帳號 B（姓名 `Ann Lin`、Email `ann@example.com`、系統角色 `user`）已停用，系統管理員刪除 B，再送出 `GET /api/v1/users/{B}`
- **THEN** `data` 恰為 `{"id": "<B>", "name": null, "email": null, "role": "user", "status": "deleted", "createdAt": "<B 的建立時間>", "isSeeder": false, "passwordSetupPending": false, "setupMailUnsent": false, "deletedCode": "<6 個字元>"}`
- **AND** `deletedCode` 只由 `23456789ABCDEFGHJKMNPQRSTUVWXYZ` 組成；回應不含 `Ann Lin`、`ann@example.com`、「已刪除的使用者」或 `@invalid`

#### Scenario: 短碼同一個帳號固定、不同帳號不同

- **WHEN** 帳號 B 與 C 都已停用，系統管理員先後刪除 B 與 C，再兩次讀取 `GET /api/v1/users?status=deleted`
- **THEN** B 與 C 的 `deletedCode` 不同，兩次讀到的 B 的 `deletedCode` 相同，C 的也相同

#### Scenario: 短碼撞號時重抽

- **WHEN** 已刪除的帳號 C 的短碼為 `7KQ2MX`，刪除帳號 B 時第一次抽到的短碼也是 `7KQ2MX`
- **THEN** 刪除成功，B 的 `deletedCode` 不是 `7KQ2MX`，C 的 `deletedCode` 仍是 `7KQ2MX`

#### Scenario: 兩次刪除同時配發到同一個短碼

- **WHEN** 已刪除的帳號 C 的短碼為 `7KQ2MX`，刪除帳號 B 時配發前的查詢沒有看到 C 的短碼（兩個交易同時配發），B 也拿到 `7KQ2MX`
- **THEN** 回覆 `409`，`code` 為 `"ACCOUNT_UPDATE_CONFLICT"`、`data` 為 `null`；B 維持停用、什麼都沒有清除、沒有刪除請求紀錄與異動紀錄，C 的短碼仍是 `7KQ2MX`

#### Scenario: 刪除不存在的帳號

- **WHEN** 系統管理員分別送出 `DELETE /api/v1/users/{不存在的 UUID}` 與 `DELETE /api/v1/users/not-a-uuid`
- **THEN** 依序回覆 `404 NOT_FOUND` 與 `422 VALIDATION_FAILED`，錯誤外層的 `data` 為 `null`，沒有任何帳號被改動

### Requirement: 列上的刪除只出現在停用中的帳號並先確認

只有停用中的帳號那一列 SHALL 出現「刪除」，位在「啟用」的右邊；點了 SHALL 先開確認視窗，標題「確定要刪除 {姓名} 的帳號嗎？」，說明「刪除後無法復原：姓名與 Email 會被清除，對方再也無法登入。他留下的紀錄會保留。」，按鈕為「取消」與「刪除」，不需要輸入對方的資料。點視窗外 MUST NOT 關閉確認視窗。

來源：06-01 §刪除帳號 第 1、3 條與條下註、Q14、Q16；Scenario 06-01-S65、S67。

#### Scenario: 啟用中的帳號沒有刪除

- **WHEN** 帳號 B 啟用中、帳號 C 停用中，系統管理員檢視列表
- **THEN** B 那一列沒有「刪除」；C 那一列的操作由左至右是「編輯」、查看異動紀錄、「啟用」、「刪除」；Seeder 管理員那一列沒有「刪除」

#### Scenario: 取消刪除

- **WHEN** 系統管理員對已停用的帳號 B 點擊「刪除」，確認視窗已開啟，點擊「取消」
- **THEN** 確認視窗關閉，沒有送出刪除請求，B 維持停用，焦點回到 B 那一列的「刪除」

#### Scenario: 確認視窗的文字

- **WHEN** 系統管理員對已停用的帳號「Ann Lin」點擊「刪除」
- **THEN** 開啟的確認視窗標題為「確定要刪除 Ann Lin 的帳號嗎？」，說明為「刪除後無法復原：姓名與 Email 會被清除，對方再也無法登入。他留下的紀錄會保留。」，按鈕為「取消」與「刪除」，焦點在「刪除」，沒有任何輸入欄
- **AND** 介面語言為英文時，標題為 `Delete Ann Lin's account?`，說明為 `This can't be undone. Their name and email are erased and they can no longer sign in. Records they left stay.`，按鈕為 `Cancel` 與 `Delete`

### Requirement: 只能刪除已停用的帳號

刪除的帳號不是停用中（含確認前被另一位系統管理員重新啟用）時，系統 MUST 擋下：回 `409 ACCOUNT_USER_NOT_DEACTIVATED`，訊息依 `Accept-Language` 為「帳號未停用，無法刪除」或 `This account isn't deactivated, so it can't be deleted`，帳號維持原狀、沒有異動紀錄；不論是否經過頁面。頁面上確認視窗關閉、列表重查。

來源：06-01 §卡控機制「刪除的帳號不是停用狀態」、§邊界情況「系統管理員開著確認視窗時，帳號被另一位系統管理員重新啟用」；Scenario 06-01-S66、S68。

#### Scenario: 不經過頁面刪除啟用中的帳號

- **WHEN** 帳號 B 啟用中，系統管理員以 `Accept-Language: zh-TW` 不經過頁面送出 `DELETE /api/v1/users/{B}`
- **THEN** 回覆 `409`，`code` 為 `"ACCOUNT_USER_NOT_DEACTIVATED"`、`message` 為「帳號未停用，無法刪除」、`data` 為 `null`，`Content-Language` 為 `zh-TW`
- **AND** B 維持啟用、姓名與 Email 不變，B 的異動紀錄沒有新增

#### Scenario: 確認前帳號被重新啟用

- **WHEN** 系統管理員對帳號 B 開著刪除的確認視窗，另一位系統管理員已把 B 重新啟用，點擊「刪除」
- **THEN** 確認視窗關閉，畫面顯示錯誤提示「帳號未停用，無法刪除」，沒有補充說明；列表重查後 B 那一列是「啟用」、出現「停用」、沒有「刪除」
- **AND** B 的異動紀錄沒有「刪除」

#### Scenario: 英文的擋下訊息

- **WHEN** 帳號 B 啟用中，系統管理員以 `Accept-Language: en` 送出 `DELETE /api/v1/users/{B}`
- **THEN** 回覆 `409 ACCOUNT_USER_NOT_DEACTIVATED`，`message` 為 `This account isn't deactivated, so it can't be deleted`，`Content-Language` 為 `en`

### Requirement: 對已刪除的帳號再刪除一次視為已完成

對已刪除的帳號送出刪除（含兩位系統管理員同時刪除同一個帳號的後到者）SHALL 回 `204`，MUST NOT 再改動帳號或短碼，MUST NOT 多留一筆「刪除」異動紀錄；頁面顯示與第一次刪除相同的「帳號已刪除」。

來源：06-01 §卡控機制「對已刪除的帳號再刪除一次」、§邊界情況「兩位系統管理員同時刪除同一個帳號」、Q20；Scenario 06-01-S69、S81。

#### Scenario: 兩位系統管理員同時刪除同一個帳號

- **WHEN** 帳號 B 已停用，兩位系統管理員同時對 B 送出刪除
- **THEN** 兩個請求都回覆 `204`；B 的狀態為 `deleted`，B 的短碼只配發一次，B 的異動紀錄恰有一筆 `deleted`
- **AND** 兩位系統管理員的頁面都顯示「帳號已刪除」，列表重查後沒有 B
- **AND** 在 SQLite 與 PostgreSQL 結果相同

#### Scenario: 不經過頁面再刪除一次

- **WHEN** 帳號 B 已刪除、`deletedCode` 為 `7KQ2MX`，系統管理員不經過頁面再送出 `DELETE /api/v1/users/{B}`
- **THEN** 回覆 `204`、沒有 body；B 的 `deletedCode` 仍是 `7KQ2MX`，B 的異動紀錄仍只有一筆 `deleted`

### Requirement: 刪除清掉帳號的所有個資

刪除 SHALL 在同一筆交易清掉這個帳號的姓名、Email、聯絡方式、頭像、本地密碼、Google 帳號回報的 Email、尚未驗證的新 Email，以及登入狀態紀錄裡的登入來源資訊，並作廢未使用的設定密碼連結與撤銷所有登入狀態；通知開關 MUST 照留。原本的 Email MUST 釋出。

來源：06-01 §刪除帳號 條下註、Q18；Scenario 06-01-S88；ADR-008 D7。

#### Scenario: 刪除時清掉其他個資

- **WHEN** 帳號 B 已停用，留有聯絡方式、頭像、Google 帳號回報的 Email、一筆尚未驗證的新 Email、三筆含登入來源資訊的登入狀態紀錄，以及兩個已關閉的通知開關，系統管理員刪除 B
- **THEN** B 不再保存原本的姓名、Email、聯絡方式、頭像參照、Google 帳號回報的 Email 與本地密碼；B 沒有待驗證的 Email 變更；B 的三筆登入狀態紀錄都還在、都已撤銷、登入來源資訊都為空
- **AND** B 的兩個通知開關仍是關閉
- **AND** 在 SQLite 與 PostgreSQL 結果相同

#### Scenario: 刪除讓設定密碼連結作廢

- **WHEN** 尚未設定密碼的帳號 A 有一條有效的設定密碼連結，系統管理員停用並刪除 A
- **THEN** 那條連結的檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`

### Requirement: 刪除解除 Google 連結

刪除 SHALL 一併解除這個帳號連結的 Google 帳號；之後那個 Google 帳號 SHALL 可以再連結到其他帳號，用它登入不會進入已刪除的帳號。

來源：06-01 §刪除帳號 條下註、Q19；Scenario 06-01-S89、S90；01-01-S28。

#### Scenario: 刪除時解除 Google 連結

- **WHEN** 帳號 B 已停用，連結了 Google 帳號 G，系統管理員刪除 B
- **THEN** B 不再連結任何 Google 帳號；以 G 完成 Google 登入回覆 `401 ACCOUNT_GOOGLE_REJECTED`，沒有進入平台

#### Scenario: 解除後的 Google 帳號可以連到新帳號

- **WHEN** 帳號 B 刪除前連結 Google 帳號 G、Email 為 `ann@example.com`；系統管理員以 `ann@example.com` 建立新帳號 C，C 設定密碼並登入後在個人設定連結 G
- **THEN** 連結成功；C 之後用 G 登入，進入平台的是 C

### Requirement: 刪除中途失敗不留部分結果

刪除的任何一步失敗（異動紀錄或稽核個資清除寫不進去、資料庫錯誤、短碼連續撞號）時，整筆刪除 MUST 一併失敗：回 `500 INTERNAL_ERROR`（寫入衝突，含兩個交易同時配發到同一個短碼，回 `409 ACCOUNT_UPDATE_CONFLICT`），帳號維持停用，個資、Google 連結、登入狀態與稽核紀錄都與刪除前相同。

來源：06-01 §卡控機制「帳號異動的異動紀錄沒有留下」；06-02 §卡控機制；`api-contract.md` §deleteUser §錯誤。

#### Scenario: 刪除的紀錄寫不進去

- **WHEN** 異動紀錄無法寫入，帳號 B 已停用並連結 Google 帳號，系統管理員在確認視窗點擊「刪除」
- **THEN** 回覆 `500 INTERNAL_ERROR`；確認視窗不關閉，畫面顯示「這次的變更沒有儲存」與「平台暫時沒有回應，帳號維持原狀。請稍後再試。」
- **AND** B 維持停用，姓名、Email、聯絡方式、頭像參照、Google 連結都與刪除前相同，`deletedCode` 為 `null`，稽核紀錄的筆數與內容都與刪除前相同
- **AND** 在 SQLite 與 PostgreSQL 結果相同

#### Scenario: 短碼連續撞號

- **WHEN** 刪除帳號 B 時連續 5 次抽到的短碼都已被其他已刪除的帳號使用
- **THEN** 回覆 `500 INTERNAL_ERROR`，B 維持停用、什麼都沒有清除

### Requirement: 已刪除的帳號無法登入

已刪除的帳號 MUST NOT 以刪除前的 Email 與密碼、Google 帳號或刪除前留下的登入狀態進入平台；以刪除前的登入狀態操作 SHALL 回 `401 AUTH_REQUIRED`，畫面回到登入頁。

來源：06-01 §卡控機制「已刪除的帳號以任何方式登入」；Scenario 06-01-S70、S85。

#### Scenario: 已刪除的帳號無法登入

- **WHEN** 帳號 B 已刪除，以 B 刪除前的 Email 與密碼送出登入
- **THEN** 回覆 `401`，`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`，`message` 與 Email 或密碼打錯時相同，沒有設定任何登入憑證

#### Scenario: 以刪除前的登入狀態操作

- **WHEN** 帳號 B 已刪除，手上留有 B 停用前取得的登入 cookie，以它開啟任何需要登入的頁面
- **THEN** 請求回覆 `401 AUTH_REQUIRED`，畫面回到登入頁

### Requirement: 刪除後原 Email 可以再用

已刪除帳號原本的 Email SHALL 可以再拿來新增帳號；新帳號與已刪除的帳號 MUST NOT 相連，新帳號的異動紀錄只有它自己的紀錄。

來源：06-01 §刪除帳號 條下註、§邊界情況「刪除後用同一個 Email 新增帳號」、Q14；Scenario 06-01-S75。

#### Scenario: 刪除後重用 Email

- **WHEN** 已刪除的帳號 B 原本使用 `ann@example.com`，系統管理員新增帳號並填寫 `ann@example.com`
- **THEN** 回覆 `201`，新帳號的 `id` 不是 B 的 `id`、`deletedCode` 為 `null`；新帳號的異動紀錄恰有一筆 `created`，看不到 B 的任何紀錄

### Requirement: 已刪除的帳號在列表上只剩查看異動紀錄

在「已刪除」篩選下，已刪除帳號那一列 SHALL 顯示姓名「已刪除的使用者 #{短碼}」（英文介面 `Deleted user #{code}`，一般字重、次要文字色）、Email「—」、狀態「已刪除」，系統角色與建立時間照舊；那一列 MUST 只有「查看異動紀錄」。

來源：06-01 §帳號列表 條下註「已刪除的帳號」、§資料欄位「帳號狀態」、Q17；Scenario 06-01-S71。

#### Scenario: 已刪除的帳號沒有其他操作

- **WHEN** 帳號 B 已刪除、短碼為 `7KQ2MX`，系統管理員在「已刪除」篩選下檢視 B 那一列
- **THEN** 姓名格為「已刪除的使用者 #7KQ2MX」、Email 格為「—」、狀態為「已刪除」，系統角色與建立時間照常
- **AND** 那一列只有「查看異動紀錄」，可讀名稱為「查看 已刪除的使用者 #7KQ2MX 的異動紀錄」；沒有編輯、重發設定密碼信、停用、啟用或刪除

#### Scenario: 英文介面的已刪除帳號

- **WHEN** 介面語言為英文，帳號 B 已刪除、短碼為 `7KQ2MX`，系統管理員在 `Deleted` 篩選下檢視 B 那一列
- **THEN** 姓名格為 `Deleted user #7KQ2MX`，狀態為 `Deleted`

### Requirement: 已刪除的帳號不能再變更

對已刪除的帳號編輯、啟用、停用或重發設定密碼信 MUST 回 `409 ACCOUNT_USER_DELETED`，在比較任何值之前判斷，什麼都不寫、沒有異動紀錄、不寄信、不產生連結。頁面上（列表過時）遇到時 SHALL 關閉對話框、重查列表，顯示「這次的變更沒有儲存」與「同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。」。

來源：06-01 §刪除帳號 條下註、§卡控機制「對已刪除的帳號編輯、啟用、停用或重發設定密碼信」；Scenario 06-01-S72、S78、S79、S80。

#### Scenario: 不經過頁面啟用已刪除的帳號

- **WHEN** 帳號 B 已刪除，系統管理員不經過頁面送出 `PUT /api/v1/users/{B}/account-status`，body 為 `{"status": "active"}`
- **THEN** 回覆 `409`，`code` 為 `"ACCOUNT_USER_DELETED"`、`data` 為 `null`；B 的 `status` 仍為 `"deleted"`，異動紀錄沒有新增

#### Scenario: 不經過頁面編輯已刪除的帳號

- **WHEN** 帳號 B 已刪除，系統管理員不經過頁面送出 `PUT /api/v1/users/{B}`，body 為 `{"name": "Ann", "email": "ann2@example.com", "role": "user"}`
- **THEN** 回覆 `409 ACCOUNT_USER_DELETED`；B 的 `status` 仍為 `"deleted"`、`name` 與 `email` 仍為 `null`，`ann2@example.com` 仍可用來新增帳號，異動紀錄沒有新增

#### Scenario: 不經過頁面停用已刪除的帳號

- **WHEN** 帳號 B 已刪除，系統管理員不經過頁面送出 `PUT /api/v1/users/{B}/account-status`，body 為 `{"status": "inactive"}`
- **THEN** 回覆 `409 ACCOUNT_USER_DELETED`（不是 `200`），B 的 `status` 仍為 `"deleted"`，異動紀錄沒有新增

#### Scenario: 不經過頁面對已刪除的帳號重發

- **WHEN** 帳號 B 刪除前尚未設定密碼，B 已刪除，系統管理員不經過頁面送出 `POST /api/v1/users/{B}/password-setup-mails`，body 為 `{}`
- **THEN** 回覆 `409 ACCOUNT_USER_DELETED`（不是 `ACCOUNT_SETUP_NOT_PENDING`），沒有寄信、沒有產生任何連結、異動紀錄沒有新增

#### Scenario: 列表過時時對已刪除的帳號寫入

- **WHEN** 列表仍顯示帳號 B 為停用，B 其實已被另一位系統管理員刪除，系統管理員點 B 的「啟用」
- **THEN** 請求回覆 `409 ACCOUNT_USER_DELETED`；畫面顯示錯誤提示「這次的變更沒有儲存」與「同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。」，列表重查後沒有 B

### Requirement: 刪除後異動紀錄的個資顯示已清除

帳號刪除後，這個帳號的異動紀錄 SHALL 仍可開啟；「新增」與「編輯」紀錄裡的姓名與 Email 每一個都顯示「已清除」，與保留期滿的外觀相同、不透露原因；最上面多一筆只有時間、操作類型「刪除」與操作者的紀錄，沒有變更前後的差異。

來源：06-01 §異動紀錄 條下註、§刪除帳號 條下註、Q13；Scenario 06-01-S74；06-02-S73。

#### Scenario: 刪除時一併清除紀錄裡的個資

- **WHEN** 帳號 B（姓名 `Ann Lin`、Email `ann@example.com`）有一筆「新增」紀錄，系統管理員 `Ben Chen` 刪除 B 後開啟 B 的異動紀錄
- **THEN** `GET /api/v1/users/{B}/account-changes` 回覆 `200`；最上面一筆 `action` 為 `deleted`、`changes` 為空陣列、`actor` 為 `{"id": "<Ben 的 id>", "name": "Ben Chen", "deletedCode": null}`；`created` 那一筆 `name`、`email` 兩項的 `after` 為 `null`、`afterRemoved` 為 `true`，`role` 與 `status` 兩項照原值
- **AND** 面板副標為「目標帳號：已刪除的使用者 #<B 的短碼>」，最上面是錯誤色徽章「刪除」與「操作者：Ben Chen」、沒有差異區塊；「新增」那一筆顯示「姓名：已清除」「電子郵件：已清除」
- **AND** 回應與畫面都不含 `Ann Lin` 或 `ann@example.com`

### Requirement: 列表涵蓋全平台帳號並標出已刪除

帳號列表 SHALL 涵蓋全平台的帳號，不受任務成員關係限制；每列顯示姓名、Email、系統角色（「平台成員」或「系統管理員」）、狀態（「啟用」「停用」或「已刪除」）、建立時間（YYYY-MM-DD）與操作。列表與單一帳號回應的每一筆 MUST 恰好是十個欄位：`id`、`name`、`email`、`role`、`status`、`createdAt`、`isSeeder`、`passwordSetupPending`、`setupMailUnsent`、`deletedCode`。`status` 為 `deleted` 時 `name`、`email` MUST 為 `null`、`deletedCode` 為短碼；其他狀態 `deletedCode` MUST 為 `null`。

來源：06-01 §帳號列表、§資料欄位、Q15、Q17；Scenario 06-01-S09；`api-contract.md` §共用的回應形狀 `ManagedUserData`。

#### Scenario: 列出所有帳號

- **WHEN** 平台上有未參與任何任務的帳號，系統管理員開啟帳號列表
- **THEN** 列表包含每個未刪除的帳號，每列顯示姓名、Email、系統角色、狀態與建立時間；停用的帳號留在列表、狀態為「停用」

#### Scenario: 帳號回應只含十個欄位

- **WHEN** 系統管理員送出 `GET /api/v1/users`、`GET /api/v1/users?status=deleted` 與 `GET /api/v1/users/{userId}`
- **THEN** 列表 `data.items` 的每一筆與單一帳號的 `data` 都恰好有上述十個鍵，沒有密碼雜湊、Google 識別、Google Email、憑證版本、聯絡方式、頭像、匿名化時間、更新時間、存放的改寫姓名或改寫 Email，或任何設定密碼連結

#### Scenario: 未刪除的帳號沒有短碼

- **WHEN** 帳號 B 啟用中、帳號 C 停用中，系統管理員送出 `GET /api/v1/users`
- **THEN** B 與 C 的 `deletedCode` 都是 `null`，`name`、`email` 都是字串

### Requirement: 只有不存在的帳號回 404

`GET /api/v1/users/{userId}`、`PUT /api/v1/users/{userId}`、`PUT /api/v1/users/{userId}/account-status`、`POST /api/v1/users/{userId}/password-setup-mails`、`GET /api/v1/users/{userId}/account-changes`、`DELETE /api/v1/users/{userId}` 對不存在的帳號 SHALL 回 `404 NOT_FOUND`，訊息與路由找不到相同；`userId` 不是 UUID 時回 `422 VALIDATION_FAILED`。已刪除的帳號 MUST NOT 回 `404`：讀取單一帳號與異動紀錄回 `200`，寫入依「已刪除的帳號不能再變更」與「對已刪除的帳號再刪除一次視為已完成」處理。

來源：06-01 §帳號列表、§異動紀錄 條下註「已刪除帳號的異動紀錄仍然可以開啟」、§卡控機制；`api-contract.md` §getUser、§listAccountChanges。

#### Scenario: 讀取單一帳號

- **WHEN** 系統管理員送出 `GET /api/v1/users/{userId}`，`userId` 是一個啟用中的帳號
- **THEN** 回覆 `200`，`data` 是該帳號的十個欄位，值與列表中那一列相同

#### Scenario: 已刪除的帳號可以讀取

- **WHEN** 帳號 X 已刪除，系統管理員分別送出 `GET /api/v1/users/{X}` 與 `GET /api/v1/users/{X}/account-changes`
- **THEN** 兩個請求都回覆 `200`；前者的 `data.status` 為 `"deleted"`、`name` 與 `email` 為 `null`、`deletedCode` 為 X 的短碼，後者的 `data.items` 第一筆 `action` 為 `deleted`

#### Scenario: 不存在的帳號回找不到

- **WHEN** 系統管理員對一個不存在的 UUID 分別送出讀取、編輯、停用、重發、讀取異動紀錄與刪除
- **THEN** 六個請求都回覆 `404`，`code` 為 `"NOT_FOUND"`，`message` 與路由找不到相同，`data` 為 `null`

#### Scenario: 帳號識別碼不是 UUID

- **WHEN** 系統管理員送出 `GET /api/v1/users/not-a-uuid`
- **THEN** 回覆 `422 VALIDATION_FAILED`

### Requirement: 帳號列表與異動紀錄不在回焦或恢復連線時重讀

使用者管理頁的帳號列表與開著的異動紀錄面板 MUST NOT 因瀏覽器視窗重新取得焦點或網路恢復連線而重讀，畫面維持原樣；進入頁面、切回這個頁籤與系統管理員自己的操作（含送出異動之後的重讀）照常讀取，並依當下的角色判定。被降級或停用的系統管理員因此要到下一次操作或切回頁籤才被擋下。讀取失敗之後恢復連線，畫面 SHALL 停在「平台暫時沒有回應，請稍後再試。」與「重試」，等使用者自己按。

來源：規格 07-02 §權限或資料失效 第 4 條、Q12；06-01 §存取與分頁切換 條列後第 1 點、§卡控機制 第 3 條、§邊界情況「存取與分頁切換」第 1 條；本 change `clarification.md` D1。

#### Scenario: 被降級的系統管理員視窗回焦時不被帶離頁面

- **WHEN** 系統管理員 A 停在 `/admin/user-management`、帳號列表已顯示，另一位系統管理員把 A 降為平台成員，接著 A 的瀏覽器視窗失去焦點再取得焦點
- **THEN** 沒有送出新的 `GET /api/v1/users`；A 仍停在 `/admin/user-management`，列表照舊顯示，沒有任何提示，也沒有重查登入狀態
- **AND** A 接著改一次角色篩選（下一次操作）時，`GET /api/v1/users` 回覆 `403 PERMISSION_DENIED`，畫面上的帳號資料被清掉、不顯示錯誤提示，並重查登入狀態，交給守門導向儀表板

#### Scenario: 恢復連線時不重讀帳號列表

- **WHEN** 帳號列表已顯示，瀏覽器先離線、再恢復連線
- **THEN** 沒有送出新的 `GET /api/v1/users`，列表、工具列與分頁器維持原樣

#### Scenario: 異動紀錄面板回焦與恢復連線時不重讀

- **WHEN** 系統管理員開啟帳號 B 的異動紀錄面板、紀錄已列出，瀏覽器視窗失去焦點再取得焦點，接著瀏覽器先離線、再恢復連線
- **THEN** 兩次都沒有送出新的 `GET /api/v1/users/{userId}/account-changes`；面板保持開啟，紀錄不變

#### Scenario: 列表讀取失敗後恢復連線停在錯誤與重試

- **WHEN** `GET /api/v1/users` 第一次回覆 `500`、之後回覆 `200`；系統管理員開啟頁面，表格位置顯示「平台暫時沒有回應，請稍後再試。」與「重試」之後，瀏覽器先離線、再恢復連線
- **THEN** 沒有送出新的 `GET /api/v1/users`；「平台暫時沒有回應，請稍後再試。」與「重試」仍在，沒有換成列表

#### Scenario: 異動紀錄讀取失敗後恢復連線停在錯誤與重試

- **WHEN** `GET /api/v1/users/{userId}/account-changes` 第一次回覆 `500`、之後回覆 `200`；系統管理員開啟面板，面板內顯示「平台暫時沒有回應，請稍後再試。」與「重試」之後，瀏覽器先離線、再恢復連線
- **THEN** 沒有送出新的異動紀錄請求；面板保持開啟，「平台暫時沒有回應，請稍後再試。」與「重試」仍在，沒有換成紀錄

### Requirement: 異動紀錄面板被錯誤提示蓋住時按 Esc 仍關閉

異動紀錄面板開著、頁面上的錯誤提示（規格 06-01 稱「錯誤通知」）蓋在面板上時，焦點在面板內按 Esc SHALL 關閉面板、回到列表；錯誤提示 MUST 留在頁面上，只能用它自己的關閉鈕關掉。錯誤提示與面板誰先出現，結果都相同。

來源：規格 06-01 §異動紀錄 第 3 條、§邊界情況「異動紀錄」最後一條、Q21；Scenario 06-01-S91；本 change `clarification.md` D5。

#### Scenario: 錯誤通知蓋在異動紀錄面板上時按 Esc

- **WHEN** 系統管理員開著某個帳號的異動紀錄面板、焦點在面板內，頁面上有一則錯誤提示蓋在面板上，他按 Esc；錯誤提示在面板開啟之後才出現，與錯誤提示先出現、再開啟面板，兩種情況各試一次
- **THEN** 兩種情況面板都關閉，回到列表；錯誤提示都仍留在頁面上

### Requirement: 新增使用者與表單儲存採用主要行動的樣式

使用者管理的「新增使用者」按鈕，以及新增與編輯使用者表單的「儲存」按鈕，SHALL 以主要行動的樣式呈現，淺色與深色主題的靜態底色與文字色都與原型 `.btn-primary` 一致（hover 見 `button.md` E-1，不在此限）；表單的「取消」MUST 維持原有的次要樣式，不得與主要行動相同。按鈕的位置、尺寸、顯示條件與行為不變。

來源：issue #1040 草圖元素清單（維護者 2026-12-11 核定）、`design/system/components/button.md` §變體與新增的對照節、原型 `admin/user-management.html:312、:514、:565`；規格 03-01／06-01 未規定顏色，不改其 Scenario。

#### Scenario: 新增使用者使用 cta 變體

- **WHEN** 系統管理員進入使用者管理，讀取篩選列最右側「新增使用者」按鈕的變體
- **THEN** 該按鈕的變體是 `cta`

#### Scenario: 新增表單的儲存使用 cta 變體

- **WHEN** 系統管理員點「新增使用者」開啟表單，讀取對話框頁腳「儲存」與「取消」的變體
- **THEN** 「儲存」的變體是 `cta`，「取消」的變體不是 `cta`

#### Scenario: 編輯表單的儲存使用 cta 變體

- **WHEN** 系統管理員點某一列的「編輯」開啟表單，讀取對話框頁腳「儲存」的變體
- **THEN** 「儲存」的變體是 `cta`

#### Scenario: 送出中的儲存不可重複送出

- **WHEN** 系統管理員在表單點「儲存」，請求尚未回應時讀取該按鈕，再點一次
- **THEN** 按鈕帶 `aria-busy="true"` 與 `aria-disabled="true"`，第二次點擊不會送出第二個請求

### Requirement: 查詢條件寫進網址

關鍵字、角色篩選、狀態篩選、排序、每頁筆數與頁次 SHALL 以 `q`、`role`、`status`、`sort`、`limit`、`page` 寫進網址，預設值不寫；重新整理或把網址貼給同事都還原同一組查詢條件（看得到哪些帳號仍依對方自己的權限）。換排序和改條件一樣，以取代的方式寫網址，不留瀏覽紀錄。

來源：06-01 §帳號列表 第 7 條、Scenario 06-01-S93、S108；規格 03-01 §表頭排序 第 6 條；主規格 `page-url-params`。

#### Scenario: 查詢條件寫進網址

- **WHEN** 系統管理員已輸入關鍵字、選了角色與狀態篩選、改為每頁 50 筆並換到第 2 頁，接著重新整理頁面
- **THEN** 畫面還原同一組關鍵字、角色與狀態篩選、每頁 50 筆與第 2 頁，看到同一批帳號；網址上的頁次是 `page=2`

#### Scenario: 使用者管理重新整理還原排序

- **WHEN** 系統管理員依電子郵件 Z 到 A 排序，網址是 `/admin/user-management?sort=email.desc`，他重新整理頁面
- **THEN** 仍依電子郵件 Z 到 A，網址不變

#### Scenario: 換排序不留瀏覽紀錄

- **WHEN** 系統管理員從側欄進入使用者管理，先後選了狀態、換了一次排序，又換到第 2 頁，接著按瀏覽器的上一頁
- **THEN** 仍在同一個使用者管理頁籤，沒有退回前一個篩選條件、前一個排序或第 1 頁；網址保留最後的篩選、排序與頁次

### Requirement: 無效或舊的網址整理成第 1 頁

網址上的頁次無效，或超過最後一頁，SHALL 回到第 1 頁並以取代歷史紀錄的方式整理網址，頁面不報錯；帶前導零的頁次當成對應頁次並整理成沒有前導零；無效的排序 SHALL 改用預設並從網址拿掉；整理網址時 MUST 保留這一頁不使用的參數；舊連結的 `offset` 參數 MUST 被忽略、停在第 1 頁並從網址拿掉，MUST NOT 換算成頁次。列表 MUST NOT 以舊的 `offset` 或格式不合的頁次（`0`、負數、小數、非數字）送出請求，一律用整理後的值查詢；格式合法但超過最後一頁的頁次會先送出一次請求，收到空頁後回第 1 頁並整理網址。在最後一頁刪掉最後一列使列表超過最後一頁時，同樣回第 1 頁。

來源：06-01 §帳號列表 第 8～11 條與條下註、§已確認決議 Q22、Scenario 06-01-S94～S99、S109；clarification Q1、Q2、Q3、Q4、Q6；主規格 `page-url-params`。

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

#### Scenario: 使用者管理網址上的排序無效

- **WHEN** 系統管理員分別開 `/admin/user-management?sort=role.asc`（那一欄不能排序）與 `?sort=name.up`（方向不對）
- **THEN** 兩種都依建立時間由新到舊，網址以取代的方式變成 `/admin/user-management`，送出的 `GET /api/v1/users` 都不帶 `sort`，頁面沒有錯誤訊息

### Requirement: 改條件與換頁時字、焦點與目前的列都留著

系統管理員改關鍵字、角色、狀態、排序、每頁筆數或換頁時，帳號列表原來有列就 SHALL 保留到新的結果回來，MUST NOT 換成載入中的骨架；原來沒有列（沒有符合的帳號，或讀取失敗）時 SHALL 換成骨架，新的結果真的回來才能說「找不到符合條件的使用者」。搜尋框裡打的字 SHALL 原樣留著，套用之後又打的字 MUST NOT 被蓋掉；焦點 SHALL 留在操作的控制項。換到第一頁或最後一頁而按下的按鈕停用時，焦點 SHALL 移到目前頁碼；其他換頁焦點留在按下的按鈕。清除篩選後焦點 SHALL 立刻移到搜尋框。按表頭換排序後讀取失敗、表格消失時，焦點 SHALL 移到「重試」；使用者已把焦點移到別處時留在那裡。

頁次超過最後一頁而回到第一頁的期間，關鍵字照樣 SHALL 停止輸入 300 ms 後才套用。重新確認登入狀態失敗之後，條件改變時 SHALL 重新讀取。

來源：規格 06-01 §帳號列表 第 1–6、8、12 條；規格 03-01 §篩選按鈕 第 7 條；list-page-stays-mounted clarification P3、P6。

#### Scenario: 停頓之後接著打不掉字

- **WHEN** 系統管理員打「li」停 300 ms，套用後立刻接著打「n」，列表的回應要 2 秒才回來
- **THEN** 搜尋框是「lin」，焦點在搜尋框，原本的列還在；最後網址是 `q=lin`，顯示「lin」的結果

#### Scenario: 用鍵盤換到最後一頁

- **WHEN** 符合的帳號有兩頁，系統管理員在第一頁把焦點移到「下一頁」按 Enter
- **THEN** 第二頁回來之前仍是第一頁的列；「下一頁」停用，焦點在目前頁碼「2」

#### Scenario: 清除篩選後的焦點

- **WHEN** 畫面是「找不到符合條件的使用者」，系統管理員用鍵盤按表格位置的「清除篩選」；另一次在列表有帳號時按工具列的「清除篩選」
- **THEN** 兩次焦點都立刻在搜尋框，框是空的；等待期間他把焦點移到別處時，列表回來之後焦點留在那裡

#### Scenario: 沒有結果之後換條件

- **WHEN** 畫面是「找不到符合條件的使用者」，系統管理員按「清除篩選」，回應要 2 秒才回來；另一次改成另一個關鍵字
- **THEN** 兩次回來之前都是載入中的骨架，不再寫「找不到符合條件的使用者」

#### Scenario: 載入失敗之後換條件

- **WHEN** 列表原本有列，改條件後讀取回 `503`、顯示「平台暫時沒有回應，請稍後再試。」；系統管理員再改狀態篩選，回應要 2 秒才回來
- **THEN** 回來之前是載入中的骨架，沒有出現更早那一組條件的列；之後顯示新的結果

#### Scenario: 頁次超過時打字仍等停頓

- **WHEN** 網址的頁次超過最後一頁，第一頁還沒回來，系統管理員在搜尋框連續打「lin」
- **THEN** 停止輸入 300 ms 之前網址沒有 `q`，畫面沒有出現「找不到符合條件的使用者」；停下來之後網址是 `q=lin`

#### Scenario: 重查失敗後換條件

- **WHEN** 讀取列表被拒絕，重新確認登入狀態時平台沒有回應；平台恢復後系統管理員改狀態篩選
- **THEN** 以新的條件重新讀取並顯示列表

#### Scenario: 骨架換成列時表頭的焦點還在

- **WHEN** 第一次載入，表格還是骨架，系統管理員用鍵盤把焦點移到「姓名」表頭按 `Enter`；列表的回應要 2 秒才回來
- **THEN** 列回來之前與之後，焦點都在「姓名」表頭

#### Scenario: 換排序時讀取失敗

- **WHEN** 系統管理員用鍵盤按「電子郵件」表頭，讀取回 `503`；另一次在回應回來之前先把焦點移到搜尋框
- **THEN** 第一次焦點在「重試」；第二次焦點仍在搜尋框。兩次網址都保留新的排序，按「重試」後依它顯示列表
