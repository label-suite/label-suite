# task-invitations Specification

## Purpose

專案負責人以電子郵件邀請還沒有帳號或尚未加入的人成為任務成員；規範邀請的寄出、撤銷、接受（含登入頁的邀請代碼處理）與沒有寄信服務時的降級，讓受邀者經信中連結登入後加入任務。

## Requirements

### Requirement: 寄出電子郵件邀請要先寄出才記下

寄出邀請 SHALL 以 `email` 與 `taskRole`（`reviewer` 或 `annotator`）寄出一封邀請信，寄出之後才記下邀請，回 `201` 與成員清單的一列（`kind: "invitation"`、`status: "invited"`、`name: null`、正規化之後的 `email`）。部署沒有寄信服務 SHALL 回 `409 TASK_MEMBER_INVITATION_UNAVAILABLE`；寄信失敗、逾時或連不上（只試一次）SHALL 回 `503 TASK_MEMBER_INVITATION_NOT_SENT`；兩者都 MUST NOT 記下邀請。信寄出之後 SHALL 再確認一次同一個 Email、同一個角色有沒有重複：有就回 `409 TASK_MEMBER_DUPLICATE`，MUST NOT 多一列，那封信的連結不生效。

來源：規格 03-03 §成員管理 第 9–11 條、Q77；Scenario 03-03-S168、S348；api-contract §createTaskMemberInvitation；clarification Q6；invitation-expiry clarification P4。

#### Scenario: 邀請成功顯示邀請中

- **WHEN** 專案負責人以標記員身分邀請 `new.annotator@example.com`
- **THEN** 回 `201`，`data` 是 `kind: "invitation"`、`status: "invited"`、`name: null`、`email: "new.annotator@example.com"`、`taskRole: "annotator"`
- **AND** 寄信替身收到一封寄給 `new.annotator@example.com` 的信；成員清單多一列邀請中

#### Scenario: 沒有寄信服務時寄不出邀請

- **WHEN** 部署沒有設定寄信服務，專案負責人寄出邀請
- **THEN** 回 `409 TASK_MEMBER_INVITATION_UNAVAILABLE`，沒有記下邀請；讀成員管理時 `invitationAvailable` 是 `false`

#### Scenario: 寄信失敗時什麼都不記

- **WHEN** 寄信替身對這封邀請回失敗
- **THEN** 回 `503 TASK_MEMBER_INVITATION_NOT_SENT`，成員清單沒有多一列；以同一個 Email 與角色再寄一次不會被判成重複

#### Scenario: 兩人同時第一次邀請同一個人

- **WHEN** 兩位專案負責人同時以標記員身分第一次邀請 `amy@example.com`，兩封信都寄出
- **THEN** 一邊回 `201`，另一邊回 `409 TASK_MEMBER_DUPLICATE`，成員清單只多一列
- **AND** Amy 用記下的那一封加入之後，以沒有生效的那一封的代碼接受邀請，回 `{ "accepted": false, "linkInvalid": false }`；還沒加入時則是 `{ "accepted": false, "linkInvalid": true }`

### Requirement: 邀請的 Email 格式與重複在寄出前擋下

Email 正規化後不符合形狀或超過 254 字 SHALL 回 `400 TASK_MEMBER_INVALID`（`errors` 只有 `field: email`、`code: invalid_email`，MUST NOT 回送值）；同一個 Email、同一個角色已有還沒接受的邀請（含已過期的），或那個 Email 的帳號已在這個任務持有這個角色，SHALL 回 `409 TASK_MEMBER_DUPLICATE`。兩者都不寄信、不記下。持有別的角色不算重複；停用的帳號照樣可以被邀請。

來源：規格 03-03 §成員管理 第 9、10 條、§卡控機制「同一任務、同一 Email、同一角色重複邀請」；Scenario 03-03-S166、S167；api-contract §createTaskMemberInvitation；clarification Q6；規格 03-03 §已確認決議 Q104。

#### Scenario: Email 格式不對擋下

- **WHEN** 專案負責人以 `not-an-email` 寄出審核員邀請
- **THEN** 回 `400 TASK_MEMBER_INVALID`，`errors` 恰有一項 `{ "location": "body", "field": "email", "code": "invalid_email" }` 與固定英文的 `message`，回應本文找不到 `not-an-email`
- **AND** 寄信替身沒有收到任何信，成員清單沒有多一列

#### Scenario: 重複邀請同角色擋下

- **WHEN** `rev@example.com` 已以審核員身分被邀請，專案負責人再以審核員身分邀請 `REV@example.com`
- **THEN** 回 `409 TASK_MEMBER_DUPLICATE`，寄信替身沒有收到第二封信

#### Scenario: 已持有角色的帳號不能再以同角色邀請

- **WHEN** `ming@example.com` 的帳號已是本任務的標記員，專案負責人以標記員身分邀請 `ming@example.com`，再以審核員身分邀請
- **THEN** 第一次回 `409 TASK_MEMBER_DUPLICATE`；第二次回 `201`

#### Scenario: 停用的帳號照樣可以被邀請

- **WHEN** `off@example.com` 的帳號已停用，專案負責人以審核員身分邀請它
- **THEN** 回 `201`，成員清單多一列邀請中

#### Scenario: 已過期的邀請仍算重複

- **WHEN** `rev@example.com` 以審核員身分受邀，信在 8 天前寄出、還沒接受，專案負責人再以審核員身分邀請 `rev@example.com`
- **THEN** 回 `409 TASK_MEMBER_DUPLICATE`，沒有寄出信，成員清單沒有多一列

### Requirement: 邀請信只帶任務名稱、角色與連結

邀請信 SHALL 以中英並列寫出任務名稱（經跳脫）、受邀的任務角色、一個連結 `/account/login?taskInvitation=<代碼>`，並各寫一句期限：「這個連結 7 天內有效。」與 `This link is valid for 7 days.`；重寄用同一封信；信件參數、寄信紀錄與任何 API 回應 MUST NOT 含標記內容、資料集內容、指引內容或標準答案。連結的代碼 MUST NOT 出現在任何 API 回應。

來源：規格 03-03 §成員管理 第 11 條、§邀請的期限與重寄 第 8 條；PRD §系統情境 Resend 那一列；`AGENTS.md` Hard Rule 6、Hard Rule 9；ui-design §文案「邀請信」；api-contract §createTaskMemberInvitation §測試集答案隔離；clarification Q6、Q11、P13。

#### Scenario: 邀請信的內容

- **WHEN** 任務名稱是 `意圖分類 <b>v2</b>`，專案負責人以審核員身分邀請 `rev@example.com`
- **THEN** 寄信替身收到的信主旨含「邀請你加入任務「意圖分類 &lt;b&gt;v2&lt;/b&gt;」」，內文含「審核員」與一個指向 `/account/login?taskInvitation=` 的連結
- **AND** HTML 內文沒有未跳脫的 `<b>`；純文字與 HTML 都各有「這個連結 7 天內有效。」與 `This link is valid for 7 days.`

#### Scenario: 邀請信與回應不含答案或代碼

- **WHEN** 任務的審核員說明文字與標籤名稱含 `GOLD-CANARY-6610`，專案負責人寄出一封邀請
- **THEN** 信件主旨、內文與寄信紀錄都找不到 `GOLD-CANARY-6610`；寄出邀請與讀取成員管理的回應本文都找不到信裡連結的代碼

### Requirement: 電子郵件邀請的畫面

「電子郵件邀請」SHALL 有電子郵件欄、角色選單（審核員、標記員）與「寄送邀請」。按下前先檢查格式，不合就在欄下說明且不送出；送出中按鈕不能再按。重複與寄送失敗的說明放在欄下並保留已填內容；成功時通知、清空電子郵件欄、清單多一列「邀請中」。成員管理讀到 `invitationAvailable: false` 時三個控制項都停用並在下方說明原因，搜尋照常可用。錯誤文字 MUST 依錯誤代碼取自語言檔，MUST NOT 顯示後端的 `message`。

來源：規格 03-03 §成員管理 第 9–11 條、Q77；Scenario 03-03-S166、S167、S168、S348；ui-design §成員操作的狀態、W6；clarification Q11。

#### Scenario: 格式不對在畫面上就擋下

- **WHEN** 專案負責人在電子郵件欄填 `abc` 並按「寄送邀請」
- **THEN** 欄下顯示「請輸入有效的電子郵件」，欄位 `aria-invalid="true"` 並以 `aria-describedby` 指向那一行，沒有送出邀請的請求

#### Scenario: 重複邀請在欄下說明

- **WHEN** 專案負責人以審核員身分邀請一個已以審核員受邀的 Email，平台回 `409 TASK_MEMBER_DUPLICATE`，`message` 是 `CANARY-duplicate`
- **THEN** 欄下顯示「這個電子郵件已經以審核員受邀或加入，不能重複邀請。」，畫面找不到 `CANARY-duplicate`

#### Scenario: 寄送失敗保留內容

- **WHEN** 寄出邀請回 `503 TASK_MEMBER_INVITATION_NOT_SENT`
- **THEN** 欄下顯示「邀請沒有寄出，請稍後再試。」，電子郵件欄仍是原本填的值

#### Scenario: 邀請成功顯示邀請中

- **WHEN** 專案負責人寄出一封標記員邀請且成功
- **THEN** 通知「邀請已寄出，等待對方接受後加入任務」，電子郵件欄清空，成員清單多一列：姓名欄是受邀的 Email、任務角色「標記員」、狀態「邀請中」；他另一個角色的列狀態不變

#### Scenario: 沒有寄信服務時停用電子郵件邀請

- **WHEN** 部署沒有設定寄信服務，專案負責人查看「加入成員」
- **THEN** 電子郵件欄、角色選單與「寄送邀請」都停用，下方寫「這個平台沒有設定寄信服務，無法寄送邀請。請改用搜尋加入已有帳號的成員。」；搜尋框可以輸入、搜尋結果的「加入任務」可以按

### Requirement: 移除邀請之後連結就失效

`DELETE /api/v1/tasks/{taskId}/task-member-invitations/{invitationId}` SHALL 刪除那一筆還沒接受的邀請、回 `204` 無 body，已過期的也一樣；之後寄過的每一封信的連結都失效。`invitationId` 不是 UUID、不在這個任務、已被接受或已移除時回 `404 NOT_FOUND`。按「移除」SHALL 先開確認視窗，標題「移除{Email}（{角色}）？」，說明是邀請自己的一句，MUST NOT 提到作業或人數；確認後那一列消失，通知「成員設定已更新」。

來源：規格 03-03 §成員管理 第 21 條、§移除與停用的後果 第 9 條、Q111、§卡控機制「想停用或啟用「邀請中」的人」、§邊界情況「邀請寄出但對方一直沒接受」；Scenario 03-03-S176、S422；api-contract §deleteTaskMemberInvitation；clarification Q6。

#### Scenario: 移除邀請

- **WHEN** 專案負責人移除 `new@example.com` 的邀請中那一列並確認
- **THEN** 平台回 `204`，那一列不在成員清單；受邀者之後以 `new@example.com` 帶那封信的連結登入，在這個任務沒有任何角色

#### Scenario: 已被接受的邀請移除不了

- **WHEN** 受邀者已接受邀請，專案負責人以原本的邀請識別碼呼叫移除邀請
- **THEN** 回 `404 NOT_FOUND`，受邀者的成員資格仍是啟用

#### Scenario: 移除邀請有自己的確認句子

- **WHEN** 成員清單有「邀請中」的標記員 `amy@example.com` 與「邀請已過期」的審核員 `ben@example.com`，專案負責人在中文與英文介面各按那兩列的「移除」
- **THEN** 說明分別是「要移除寄給 amy@example.com 的標記員邀請嗎？移除之後，信裡的連結就不能再用來加入這個任務。」與「要移除寄給 ben@example.com 的審核員邀請嗎？移除之後，信裡的連結就不能再用來加入這個任務。」；英文是 `Remove the annotator invitation sent to amy@example.com? The link in the email will no longer let them join this task.` 與 `Remove the reviewer invitation sent to ben@example.com? The link in the email will no longer let them join this task.`
- **AND** 確認之前那一列還在，沒有送出請求

### Requirement: 接受邀請只認登入者目前的 Email 且不透露任務

`POST /api/v1/task-invitation-acceptances` SHALL 只要求登入，以 body 的 `token`（1 到 128 字）找邀請。連結仍有效、登入者目前的 Email 等於受邀的 Email 時，成員資格變啟用、邀請結清，回 `200` 與 `accepted: true`；其餘情況回 `200` 與 `accepted: false`，MUST NOT 改變任何資料。`data` SHALL 恰有 `accepted` 與 `linkInvalid`：連結已失效，而且他沒有以那個角色在那個任務裡（未移除，含停用）時 `linkInvalid` 為 `true`，其他都是 `false`。先看連結有沒有失效，再看 Email。回應 MUST NOT 說明失效的原因，MUST NOT 含任務識別碼、名稱、角色、邀請人或受邀的 Email；「已在任務裡」與「連結是別人的」的回應 SHALL 相同。他已持有那個角色時不另加一列。真的新增成員時 SHALL 在同一個交易寫一筆 `member.added`（操作者是受邀者自己，不是寄出邀請的人）；其餘每一種 `accepted: false` 與他已持有那個角色的情況 MUST NOT 寫事件；事件寫不進去時整筆不成立，回既有的 `500 INTERNAL_ERROR`，邀請仍是邀請中。以審核員身分接受、而任務已離開草稿時，SHALL 在同一個動作裡排進審核員名冊並接手沒有人接手的審核，規則見 `review-assignment`；回應 MUST NOT 因此不同。任何登入方式都算。

來源：規格 03-03 §成員管理 第 11、29 條、§卡控機制「用不是受邀 Email 的帳號登入」、Q50、Q51；Scenario 03-03-S170、S171、S347；api-contract §createTaskInvitationAcceptance；規格 03-03 §成員異動的稽核 第 1、4 條、Q105；Scenario 03-03-S410；clarification Q6；規格 03-03 §邀請的期限與重寄 第 5 條、Q115、Q117、Q118；Scenario 03-03-S418、S437、S438、S439；invitation-expiry clarification Q2、Q10。本次修改來源：規格 03-03 §審核設定 第 17 條；issue #1327。

#### Scenario: 用受邀的 Email 接受

- **WHEN** `new@example.com` 在任務 T 以標記員身分是邀請中，以 `new@example.com` 登入的人帶那封信的代碼呼叫接受邀請
- **THEN** 回 `200`，`data` 恰為 `{ "accepted": true, "linkInvalid": false }`；專案負責人的成員清單上那一列變成 `kind: "membership"`、`status: "active"`、`taskRole: "annotator"`

#### Scenario: 用別的 Email 登入不算接受邀請

- **WHEN** 以 `other@example.com` 登入的人帶 `new@example.com` 那封信的代碼呼叫接受邀請
- **THEN** 回 `200`，`data` 恰為 `{ "accepted": false, "linkInvalid": false }`；他在任務 T 沒有任何角色，那一筆邀請仍是邀請中

#### Scenario: 代碼不對或任務已封存

- **WHEN** 登入者帶一個不存在的代碼呼叫接受邀請；另一次，受邀的任務已封存，受邀者帶正確的代碼呼叫
- **THEN** 兩次都回 `200`、`{ "accepted": false, "linkInvalid": true }`，回應本文沒有任務識別碼、名稱或角色

#### Scenario: 沒有登入不能接受

- **WHEN** 沒有登入的人呼叫接受邀請
- **THEN** 回 `401 AUTH_REQUIRED`，邀請仍是邀請中

#### Scenario: 代碼太長

- **WHEN** 登入者以 129 個字的 `token` 呼叫接受邀請
- **THEN** 回 `422`，`errors` 沒有送出的值

#### Scenario: 受邀者接受邀請寫一筆稽核事件

- **WHEN** 李小美的 Email 是任務 T 以審核員身分寄出的邀請的受邀 Email，陳小華是寄出邀請的專案負責人；李小美登入並帶那封信的代碼接受邀請
- **THEN** 從資料庫查核，恰好多一筆 `member.added`，`actor_user_id` 是李小美、`actor_role` 是 `user`，`task_id` 是 T，`target_type` 是 `task_membership`，`target_id` 是新成員資格的識別碼，`details` 恰為 `{"user_id": <李小美的識別碼>, "task_role": "reviewer"}`；陳小華的識別碼不出現在事件裡
- **AND** 事件與請求期間的記錄沒有姓名與 Email；回應是 `{ "accepted": true, "linkInvalid": false }`，不含任務識別碼、名稱或角色

#### Scenario: 沒有新增成員就沒有事件

- **WHEN** 分四種各接受一次：(1) 用別的 Email 登入；(2) 邀請已被專案負責人移除；(3) 邀請所屬的任務已封存；(4) 受邀者本來就有那個角色，那一筆邀請還在
- **THEN** 都回 `200`；(1) 至 (3) 的 `accepted` 是 `false`，(4) 是 `true` 但沒有新成員列；四種都沒有多出 `member.added`

#### Scenario: 受邀者接受時稽核事件寫不成

- **WHEN** 受邀者以正確的 Email 接受邀請，這一次稽核事件寫不進去
- **THEN** 回 `500 INTERNAL_ERROR`；沒有新的成員資格，邀請仍是邀請中，沒有事件；事件寫入恢復後，同一個人再接受一次成功並寫一筆

#### Scenario: 同時接受與搜尋加入同一個人只有一筆事件

- **WHEN** 受邀者接受邀請與專案負責人以搜尋把同一個人加為同一個角色同時送出，兩種先後各做一次
- **THEN** 搜尋加入先成立時，接受回 `{ "accepted": false, "linkInvalid": false }`；接受先成立時，搜尋加入回 `409 TASK_MEMBER_DUPLICATE`
- **AND** 兩種先後都只有一列成員資格、恰好一筆 `member.added`

#### Scenario: 失效的連結只說失效

- **WHEN** 登入者以六種代碼各接受一次：(1) 已過期；(2) 重寄之前的；(3) 邀請已被移除；(4) 他接受過，現在是「啟用」；(5) 他接受過，現在是「停用」；(6) 他接受過，之後被移除
- **THEN** (1)、(2)、(3)、(6) 的回應本文除了 `timestamp` 與 `traceId` 都相同，`data` 是 `{ "accepted": false, "linkInvalid": true }`；(4)、(5) 是 `{ "accepted": false, "linkInvalid": false }`；六種都沒有改變成員清單

#### Scenario: 陌生人點有效的連結什麼都不說

- **WHEN** `ben@example.com` 帶 `amy@example.com` 還在期限內的代碼接受邀請，之後 Amy 以同一個代碼接受
- **THEN** Ben 得到 `{ "accepted": false, "linkInvalid": false }`，和他已在任務裡時的回應相同，那一筆仍是邀請中；Amy 得到 `accepted: true` 並成為啟用的成員

#### Scenario: 用別的 Email 開失效的連結也是同一句

- **WHEN** 不在任務裡的 `ben@example.com` 帶 `amy@example.com` 已過期的代碼接受邀請
- **THEN** 回 `{ "accepted": false, "linkInvalid": true }`，和 Amy 自己帶那個代碼時相同

#### Scenario: 接手審核時回應仍然相同

- **WHEN** 受邀當審核員的人分別在草稿任務、試標中沒有待接手的任務、試標中有 6 個沒有人接手的任務接受邀請
- **THEN** 三次都回 `200`、`data` 恰為 `{ "accepted": true, "linkInvalid": false }`；第三個任務的 6 個單位都是他的

### Requirement: 受邀者點信裡的連結從登入頁接受邀請

信裡的連結 SHALL 落在 `/account/login` 並帶 `taskInvitation` 參數。沒有登入的人照常在登入頁以 Email 或 Google 登入；登入成功或註冊完成之後 SHALL 照原落點前往，在畫出頁面之前處理那個連結一次；已經登入的人打開這個連結時相同，MUST NOT 看到登入頁。同一個瀏覽器分頁裡不論最後用哪一種方式登入都算，含 Google 取消後改用 Email；先後打開兩個連結時只處理後開的。登入頁 MUST NOT 顯示任何與邀請有關的說明；儀表板只在連結失效時說明，見「失效的邀請連結在儀表板說明一次」。還沒有帳號的人可以從登入頁前往註冊。接受之後任務角色來源重新讀取。

來源：規格 03-03 §成員管理 第 11、29 條、Q50、Q51；規格 01-01 §登入頁 第 8、9 條；Scenario 03-03-S169、S170、S171、S347；ui-design §進入、離開與返回「受邀者點信裡的連結」；clarification Q6；invitation-expiry clarification Q6、Q15。

#### Scenario: 邀請信的連結落在登入頁

- **WHEN** 沒有登入的人打開信裡的連結
- **THEN** 網址是 `/account/login?taskInvitation=<代碼>`，畫面是登入卡，有前往註冊的連結，沒有任何邀請相關的文字

#### Scenario: 受邀者登入後成員資格變啟用

- **WHEN** 承上，他以受邀的 Email 與密碼登入成功
- **THEN** 進入 `/dashboard/dashboard`，畫出儀表板之前送出了一次接受邀請；專案負責人的成員清單上他那一列的狀態變成「啟用」

#### Scenario: 已登入的受邀者點連結就變啟用

- **WHEN** 已經以受邀的 Email 登入的人打開信裡的連結
- **THEN** 送出了一次接受邀請，直接進入 `/dashboard/dashboard`，沒有畫出登入卡；專案負責人的成員清單上他那一列的狀態變成「啟用」

#### Scenario: 用 Google 登入也算接受

- **WHEN** 受邀的 Email 已連結 Google 帳號，他打開信裡的連結後以 Google 登入成功
- **THEN** 回到平台後送出了一次接受邀請，進入 `/dashboard/dashboard`；他那一列的狀態變成「啟用」

#### Scenario: 用別的 Email 登入的人照常進儀表板

- **WHEN** 分兩種，各做一個操作：(1) 收到連結的人在登入頁用另一個 Email 的帳號登入；(2) 已經用另一個 Email 登入的人點連結
- **THEN** 兩種都進入 `/dashboard/dashboard`，畫面沒有任何邀請說明；他在這個任務沒有因此得到任何角色，那一筆邀請仍然是「邀請中」

#### Scenario: 接受的請求失敗也照原落點

- **WHEN** 已登入的受邀者打開連結，接受邀請的請求回 `500`
- **THEN** 進入 `/dashboard/dashboard`，畫面沒有錯誤或邀請相關的說明，他仍是登入狀態；連結沒有用掉，見「沒有答案的邀請連結留到下次」

#### Scenario: Google 取消後改用 Email 登入也處理連結

- **WHEN** 受邀者打開信裡的連結，按 Google 登入後在 Google 取消，回到登入頁改用受邀的 Email 與密碼登入
- **THEN** 只送出一次接受邀請，成員清單上他那一列變成「啟用」

#### Scenario: 同一個分頁完成註冊也處理連結

- **WHEN** 還沒有帳號的受邀者打開信裡的連結，在同一個分頁註冊並開啟驗證連結，驗證成功後前往儀表板
- **THEN** 只送出一次接受邀請，成員清單上他那一列變成「啟用」

#### Scenario: 先後打開兩個連結只處理後開的

- **WHEN** 沒有登入的人在同一個分頁先打開標記員的邀請連結，再打開審核員的邀請連結，然後登入
- **THEN** 只送出一次接受邀請，代碼是審核員的那一個；標記員的那一筆仍是邀請中，之後再點仍可接受

### Requirement: 邀請從寄出起 7 天有效

邀請 SHALL 從最近一次信寄出的那一刻起 7 天有效，剛好滿 7 天就算過期；看的是接受邀請成立的那一刻，不是點連結的時間。過期是時間到了就成立，MUST NOT 靠排程，也 MUST NOT 刪除或改寫那一筆邀請。這個規則實施前寄出的邀請 SHALL 從原本寄出的時間算。任務封存後，期限內的連結 SHALL 同樣失效。專案負責人改用搜尋把那個 Email 的帳號以同一角色加入時，還沒接受的邀請（含已過期的）SHALL 結清。

來源：規格 03-03 §邀請的期限與重寄 第 1、2、10 條、Q104、Q118；Scenario 03-03-S404、S405、S409；invitation-expiry clarification Q1、Q7。

#### Scenario: 滿 7 天之前仍可接受

- **WHEN** 邀請寄出 7 天差 1 分鐘，受邀者以正確的 Email 接受
- **THEN** 回 `accepted: true`，成員清單上他是啟用的標記員

#### Scenario: 過期的連結不算接受邀請

- **WHEN** 分兩種：(1) 邀請剛好滿 7 天才點連結；(2) 期限內點了連結、停在登入頁，登入時已滿 7 天
- **THEN** 兩種都沒有加入任務，進入儀表板並看到失效的通知；成員清單上他是「邀請已過期」

#### Scenario: 規則實施前寄出的邀請從原本的時間算

- **WHEN** 資料庫裡有兩筆升級之前寄出的邀請，一筆在 3 天前、一筆在 8 天前，升級後專案負責人讀取成員管理
- **THEN** 前一筆的 `status` 是 `invited`，後一筆是 `invitation_expired`，兩筆的 `joinedAt` 都沒有變

#### Scenario: 搜尋加入邀請已過期的人

- **WHEN** 某個帳號以標記員身分受邀、邀請已過期，專案負責人用搜尋以標記員身分加入他
- **THEN** 成員清單上他只有一列、是啟用；之後以那封信的代碼接受回 `{ "accepted": false, "linkInvalid": false }`

### Requirement: 重寄邀請換掉先前的連結

專案負責人 SHALL 能以 `POST /api/v1/tasks/{taskId}/task-member-invitations/{invitationId}/task-member-invitation-mails`（沒有 body）重寄還沒接受的邀請，不論有沒有過期。信寄到同一個 Email，寄出之後才記下，回 `201` 與那一列：識別碼、角色與 `joinedAt` 不變，`status` 是 `invited`，從新的信寄出起重新算 7 天，先前每一封的連結 SHALL 當下失效。信沒有寄出、邀請已不在、任務已封存或呼叫者不再是專案負責人時，MUST NOT 改變邀請。

來源：規格 03-03 §邀請的期限與重寄 第 3、4、6、7、9 條、Q104；Scenario 03-03-S401、S402、S406、S407、S408；api-contract §createTaskMemberInvitationMail；invitation-expiry clarification Q3、Q4、Q11、P4、R2。

#### Scenario: 重寄邀請寄出新的信

- **WHEN** 標記員的邀請在 3 天前寄出，專案負責人重寄
- **THEN** 回 `201`，那一列的 `id` 與 `joinedAt` 不變、`status` 是 `invited`；同一個 Email 多收到一封信，連結的代碼和第一封不同，回應本文沒有代碼與到期時間
- **AND** 成員清單仍是一列

#### Scenario: 重寄後先前的連結失效

- **WHEN** 重寄之後，受邀者以第一封信的代碼接受，再以第二封的代碼接受
- **THEN** 第一次回 `{ "accepted": false, "linkInvalid": true }`，第二次回 `accepted: true`

#### Scenario: 過期後重寄可以加入

- **WHEN** 邀請已過期，專案負責人重寄，6 天後受邀者以新的代碼接受
- **THEN** 回 `accepted: true`，成員清單上他是啟用、只有一列

#### Scenario: 重寄沒有寄出時邀請不變

- **WHEN** 邀請在 3 天前寄出，重寄時寄信服務回失敗
- **THEN** 回 `503 TASK_MEMBER_INVITATION_NOT_SENT`，那一列不變；之後以第一封的代碼接受回 `accepted: true`

#### Scenario: 寄信逾時而信其實送到

- **WHEN** 重寄時寄信服務逾時，但信還是送到了；受邀者以第一封的代碼加入之後，再以那封信的代碼接受邀請
- **THEN** 重寄回 `503 TASK_MEMBER_INVITATION_NOT_SENT`，那一筆邀請與第一封的連結不變
- **AND** 最後一次接受回 `{ "accepted": false, "linkInvalid": false }`；換成不在任務裡的人用同一個代碼，回 `{ "accepted": false, "linkInvalid": true }`

#### Scenario: 重寄時對方已經接受

- **WHEN** 受邀者已接受，或邀請已被移除，專案負責人以原本的識別碼重寄
- **THEN** 回 `404 NOT_FOUND`，沒有寄出信

#### Scenario: 舊連結在重寄的同時送出

- **WHEN** 重寄與以舊代碼接受同時送出，兩種先後各做一次
- **THEN** 重寄先成立時，接受回 `linkInvalid: true`，那一筆仍是邀請中；接受先成立時，重寄回 `404 NOT_FOUND`，新的信的連結不生效，已在任務裡的他以新代碼接受回 `{ "accepted": false, "linkInvalid": false }`

#### Scenario: 兩人同時重寄只有一封有效

- **WHEN** 兩位專案負責人同時重寄同一筆邀請，兩封信都寄出
- **THEN** 兩邊都回 `201`；第一封與先記下的那一封的代碼都失效，只有後記下的那一封可以接受

#### Scenario: 寄出之後任務被封存或失去角色

- **WHEN** 重寄的信寄出之後、記下之前，(1) 任務被封存；(2) 呼叫者不再是專案負責人
- **THEN** (1) 回 `404 NOT_FOUND`、(2) 回 `403 PERMISSION_DENIED`，邀請不變；新的信的連結不生效，已以那個角色在任務裡的人點它時 `linkInvalid` 是 `false`

#### Scenario: 只有專案負責人能重寄

- **WHEN** 沒有登入的人、同一個任務的審核員與標記員、不是成員的人、沒有任務角色的系統管理員，以及以別的任務的邀請識別碼呼叫的專案負責人，各重寄一次
- **THEN** 依序回 `401 AUTH_REQUIRED`、`403 PERMISSION_DENIED`、`403 PERMISSION_DENIED`、`404 NOT_FOUND`、`404 NOT_FOUND`、`404 NOT_FOUND`，沒有寄出任何信，邀請不變

### Requirement: 重寄邀請的畫面

還沒接受的邀請那一列 SHALL 有「重寄邀請」，不另外確認；報讀的名稱是「重寄邀請給{Email}（{角色}）」。寄送中那一顆不能再按、同一列的「移除」停用，其他列照常，好幾列可以同時寄送，換頁不影響寄送中的列。`invitationAvailable` 是 `false` 時 SHALL 停用「重寄邀請」並在那一列寫出原因，「移除」照常。結果的通知 MUST 依錯誤代碼取自語言檔。逾時、斷線與 `5xx` SHALL 重讀清單。

來源：規格 03-03 §邀請的期限與重寄 第 3、6、7 條、§成員管理 第 19、30 條；Scenario 03-03-S348、S401、S407、S408；ui-design §按下「重寄邀請」；invitation-expiry clarification P6。

#### Scenario: 重寄的結果各有一句

- **WHEN** 中文與英文介面各重寄一次，平台依序回 `201`、`503 TASK_MEMBER_INVITATION_NOT_SENT`、`404 NOT_FOUND`、`500`
- **THEN** 依序通知「邀請已重寄，先前的連結已失效」「邀請沒有寄出，請稍後再試。」「這位成員的狀態已經改變，清單已更新。」「操作失敗，請稍後再試。」；英文是 `Invitation resent. The previous link no longer works`、`The invitation was not sent. Please try again later.`、`This member's status has changed. The list has been refreshed.`、`The action failed. Please try again later.`
- **AND** 沒有確認視窗；除了 `503`，清單都重讀一次

#### Scenario: 沒有寄信服務時不能重寄

- **WHEN** `invitationAvailable` 是 `false`，清單有一列「邀請中」，專案負責人按「重寄邀請」
- **THEN** 沒有送出請求；那一列寫「這個平台沒有設定寄信服務，無法重寄邀請。」（英文 `This platform has no mail service set up, so invitations cannot be resent.`），「重寄邀請」以 `aria-describedby` 指向它，「移除」可以按

#### Scenario: 同時重寄兩列互不影響

- **WHEN** 專案負責人按第一列的「重寄邀請」，還沒回來時按第二列的，換到第 2 頁再換回第 1 頁，第二列先回來
- **THEN** 第一列仍是寄送中、不能再按，第二列恢復可按；兩列各只送出一次請求

### Requirement: 失效的邀請連結在儀表板說明一次

處理連結得到 `linkInvalid: true` 時，儀表板 SHALL 以錯誤通知顯示「邀請已失效，請聯絡專案負責人重寄。」（英文 `This invitation is no longer valid. Please ask the project leader to resend it.`），MUST NOT 寫任務、邀請人、Email 或原因；不自動消失，可以手動關掉。每處理一次連結只顯示一次，重新整理或切換頁籤 MUST NOT 再出現。已有別的通知時 SHALL 等它不見再顯示。由登入變成登出、或換成別的帳號時，這則通知與還沒顯示的 SHALL 一起清掉。

來源：規格 03-03 §邀請的期限與重寄 第 5 條、Q104、Q118；Scenario 03-03-S418、S439；ui-design §儀表板的通知；invitation-expiry clarification Q12、P1、P2、P3、P5。

#### Scenario: 點失效的邀請連結會說明

- **WHEN** 不在任務裡的受邀者點已過期的連結，用受邀的 Email 登入
- **THEN** 進入 `/dashboard/dashboard`，看到那一則通知，過了 10 秒還在，按關閉鈕後消失；重新整理後沒有再出現
- **AND** 網址、通知與頁面收到的回應都沒有任務名稱、邀請人或代碼

#### Scenario: 加入成功或連結是別人的時候沒有通知

- **WHEN** 接受邀請分別回 `{ "accepted": true, "linkInvalid": false }` 與 `{ "accepted": false, "linkInvalid": false }`
- **THEN** 儀表板都沒有任何與邀請有關的說明

#### Scenario: 已有別的通知時等它不見

- **WHEN** 到儀表板時正顯示一則警告的通知，而且有一個連結已失效
- **THEN** 警告先留著；它消失之後才出現「邀請已失效，請聯絡專案負責人重寄。」，只出現一次

#### Scenario: 登出之後下一個人看不到

- **WHEN** 儀表板正顯示這則通知，使用者登出，另一個人在同一個分頁登入
- **THEN** 第二個人的儀表板沒有這則通知

#### Scenario: 答案晚到而人已經登出

- **WHEN** 接受邀請的回應還沒回來，登入狀態已經結束，之後才收到 `linkInvalid: true`，另一個人在同一個分頁登入
- **THEN** 他的儀表板沒有這則通知

### Requirement: 沒有答案的邀請連結留到下次

處理連結時 SHALL 最多等 5 秒（含更新登入狀態），這段時間只畫頁面底色；滿 5 秒、連不上、`5xx`、`401` 或 `403` 都算沒有答案：照常開頁面、不說話，連結不算用掉，這個分頁下次重新載入或登入狀態結束後再登入時再處理一次；同一次載入 MUST NOT 重試。得到 `200` 或 `422` 就用掉。使用者自己登出、換成別的帳號，或送出之後改由另一個帳號登入時，還沒有答案的連結 SHALL 丟掉。代碼只留在這個分頁，MUST NOT 進落點網址、記錄或通知。

來源：規格 03-03 §成員管理 第 11 條；system-design §連結怎麼撐過登入；invitation-expiry clarification Q9、Q13、Q14、P1、R3。

#### Scenario: 平台沒有回答時先開頁面

- **WHEN** 已登入的受邀者點有效的連結，接受邀請的請求一直沒有回應
- **THEN** 5 秒後畫出儀表板，沒有任何邀請的說明；換頁沒有再送出；重新載入後再送出一次，這次成功就成為成員

#### Scenario: 登入狀態結束後再登入會再處理

- **WHEN** 處理連結時收到 `401`、登入狀態已結束，畫面回到登入頁，他在同一個分頁再登入
- **THEN** 再送出一次接受邀請，代碼相同

#### Scenario: 登入狀態結束，另一個人登入

- **WHEN** 甲的分頁送出接受邀請、沒有得到答案，之後甲的登入狀態結束，乙在同一個分頁登入
- **THEN** 沒有以那個代碼再送出接受邀請，乙的儀表板沒有邀請的說明；之後甲在這個分頁登入也不再送出，要重新點信裡的連結

#### Scenario: 下一個人在同一個分頁登入不會用到

- **WHEN** 處理連結沒有得到答案，使用者按「登出」，另一個人在同一個分頁登入
- **THEN** 沒有送出接受邀請，也沒有邀請的說明
