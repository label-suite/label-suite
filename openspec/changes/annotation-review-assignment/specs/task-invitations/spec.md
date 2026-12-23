# Spec Delta

## MODIFIED Requirements

### Requirement: 接受邀請只認登入者目前的 Email 且不透露任務

`POST /api/v1/task-invitation-acceptances` SHALL 只要求登入，以 body 的 `token`（1 到 128 字）找邀請。登入者目前的 Email 等於受邀的 Email、邀請還在、任務未封存時，成員資格變啟用、邀請結清，回 `200` 與 `{ "accepted": true }`；其餘情況回 `200` 與 `{ "accepted": false }`，MUST NOT 改變任何資料。回應 MUST NOT 含任務識別碼、名稱或角色。他已持有那個角色時不另加一列。以審核員身分接受、而任務已離開草稿時，SHALL 在同一個動作裡排進審核員名冊並接手沒有人接手的審核，規則見 `review-assignment`；回應 MUST NOT 因此不同。任何登入方式都算。

來源：規格 03-03 §成員管理 第 11、29 條、§卡控機制「用不是受邀 Email 的帳號登入」、Q50、Q51；Scenario 03-03-S170、S171、S347；api-contract §createTaskInvitationAcceptance；clarification Q6。本次修改來源：規格 03-03 §審核設定 第 17 條；issue #1327。

#### Scenario: 用受邀的 Email 接受

- **WHEN** `new@example.com` 在任務 T 以標記員身分是邀請中，以 `new@example.com` 登入的人帶那封信的代碼呼叫接受邀請
- **THEN** 回 `200`，`data` 恰為 `{ "accepted": true }`；專案負責人的成員清單上那一列變成 `kind: "membership"`、`status: "active"`、`taskRole: "annotator"`

#### Scenario: 用別的 Email 登入不算接受邀請

- **WHEN** 以 `other@example.com` 登入的人帶 `new@example.com` 那封信的代碼呼叫接受邀請
- **THEN** 回 `200`，`data` 恰為 `{ "accepted": false }`；他在任務 T 沒有任何角色，那一筆邀請仍是邀請中

#### Scenario: 代碼不對或任務已封存

- **WHEN** 登入者帶一個不存在的代碼呼叫接受邀請；另一次，受邀的任務已封存，受邀者帶正確的代碼呼叫
- **THEN** 兩次都回 `200`、`{ "accepted": false }`，回應本文沒有任務識別碼、名稱或角色

#### Scenario: 沒有登入不能接受

- **WHEN** 沒有登入的人呼叫接受邀請
- **THEN** 回 `401 AUTH_REQUIRED`，邀請仍是邀請中

#### Scenario: 代碼太長

- **WHEN** 登入者以 129 個字的 `token` 呼叫接受邀請
- **THEN** 回 `422`，`errors` 沒有送出的值

#### Scenario: 接手審核時回應仍然相同

- **WHEN** 受邀當審核員的人分別在草稿任務、試標中沒有待接手的任務、試標中有 6 個沒有人接手的任務接受邀請
- **THEN** 三次都回 `200`、`data` 恰為 `{ "accepted": true }`；第三個任務的 6 個單位都是他的
