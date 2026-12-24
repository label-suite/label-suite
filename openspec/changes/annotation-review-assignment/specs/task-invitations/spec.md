# Spec Delta

## MODIFIED Requirements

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
