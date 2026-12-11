# Spec Delta

## ADDED Requirements

### Requirement: 重新寄送時帳號剛被停用或刪除就不寄

`POST /api/v1/email-change-resends` 讀過待驗證變更之後、換掉連結之前，呼叫者的帳號被停用或刪除（含帳號列已不存在）時，系統 SHALL 回 `401 AUTH_REQUIRED`，MUST NOT 換掉連結、MUST NOT 寄信、MUST NOT 計入每小時五次；結果與請求開始時帳號就已停用相同，不再回 `404 ACCOUNT_EMAIL_CHANGE_NOT_FOUND` 或 `429 ACCOUNT_EMAIL_CHANGE_COOLDOWN`。

來源：規格 01-04 §換 Email 條下註「重新寄送有冷卻時間」、§卡控機制；規格 01-05 §卡控機制「帳號已停用 → 拒絕任何操作」、§帳號被改動時登入狀態失效；issue #1017 §預期調整；維護者決議 1、2、5（clarification Q1、Q2、Q5）；本 change `api-contract.md` §createEmailChangeResend 錯誤 `401`；backend-agent-rules B16（新）。

#### Scenario: 重新寄送驗證信時帳號剛被停用

- **WHEN** 使用者有一筆待驗證的變更且冷卻已過，送出 `POST /api/v1/email-change-resends`，讀過待驗證變更之後、換掉連結之前，系統管理員停用這個帳號並完成
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，`data` 為 `null`
- **AND** 沒有寄出任何信、沒有排進寄送佇列，這一小時的送出加重新寄送次數沒有增加，前一封信的連結沒有被這次請求換掉

#### Scenario: 重新寄送驗證信時帳號剛被刪除

- **WHEN** 使用者有一筆待驗證的變更且冷卻已過，送出 `POST /api/v1/email-change-resends`，讀過待驗證變更之後、換掉連結之前，系統管理員刪除這個帳號並完成
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，`data` 為 `null`，沒有寄出任何信，次數沒有增加

### Requirement: 寄不出驗證信時的還原不寫回已刪除的帳號

送出新 Email 或重新寄送的驗證信排不進寄送、要把待驗證變更還原時，系統 SHALL 先鎖住並重讀帳號，確認帳號列仍存在，才還原。帳號在寄信與還原之間被刪除時，刪除是匿名化、帳號列仍在，但刪除已取消這次寫入的待驗證變更；還原 MUST NOT 寫回任何待驗證變更。回應維持原本的 `503 ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE` 或 `409 ACCOUNT_EMAIL_CHANGE_UNAVAILABLE`。

來源：規格 01-04 §邊界情況「已設定寄信服務，但這一次寄不出換 Email 的驗證信」、Q23；規格 06-01 §刪除帳號、Q18；issue #1017 §預期調整；維護者決議 1（clarification Q1）；本 change `api-contract.md` §createEmailChangeResend 錯誤 `503`；backend-agent-rules B16（新）。

#### Scenario: 寄不出驗證信時的還原也先鎖住帳號

- **WHEN** 使用者送出合法的新 Email，寫入待驗證變更之後驗證信排不進寄送，還原之前系統管理員刪除這個帳號並完成
- **THEN** `POST /api/v1/email-changes` 回覆 `503`，`code` 為 `"ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE"`
- **AND** 帳號仍是匿名化後的樣子，刪除取消的那一筆待驗證變更沒有被寫回，這個帳號沒有任何待驗證的變更，回應沒有其他錯誤

#### Scenario: 寄不出驗證信時帳號仍在就照常還原

- **WHEN** 使用者已有一筆待驗證的變更，再送出另一個新 Email 時驗證信排不進寄送，帳號在這段期間沒有被刪除
- **THEN** 回覆 `503`，`code` 為 `"ACCOUNT_EMAIL_CHANGE_QUEUE_UNAVAILABLE"`；`pendingEmailChange.email` 仍是原本那一個，原本那封信的連結點開後照常換成原本的新 Email

### Requirement: 點換 Email 連結時同一帳號的其他改動先完成就依結果判斷

`POST /api/v1/email-change-verifications` 讀到連結之後，同一帳號的另一筆改動先完成時，系統 SHALL 等那一筆結束，以結束後的帳號狀態判斷連結能不能用：連結因此不能用時回 `400 ACCOUNT_LINK_UNUSABLE`、什麼都不改；仍能用時照常完成並回 `204`。這個端點 MUST NOT 回 `409`，API 文件也不宣告 `409`。

來源：規格 01-04 §換 Email 第 6–8 條、§卡控機制、§邊界情況「系統管理員改 Email 時使用者有待驗證的變更」；issue #1017 §預期調整；維護者決議 10（clarification Q10）；本 change `api-contract.md` §createEmailChangeVerification；backend-agent-rules B16（新）。

#### Scenario: 驗證時同一帳號的另一筆改動先完成

- **WHEN** 點連結的請求讀到連結之後、改 Email 之前，另一筆改動同一個帳號的交易先 commit：分別為系統管理員把這個帳號的 Email 改成另一個值、本人只改了姓名
- **THEN** 驗證等那一筆結束後才判斷：Email 被系統管理員改掉時回覆 `400`，`code` 為 `"ACCOUNT_LINK_UNUSABLE"`，帳號的 Email 仍是系統管理員改的值；只改了姓名時回覆 `204`，Email 換成待驗證的新 Email
- **AND** 兩種情況都不回覆 `409`，`POST /api/v1/email-change-verifications` 的 API 文件也不宣告 `409`

## MODIFIED Requirements

### Requirement: 落地頁檢查連結沒有回應時可以重試

檢查連結時連不上平台、逾時或收到 `5xx` 時，落地頁 SHALL 顯示副標「連結尚未確認」、「平台暫時沒有回應，請稍後再試。」與「重試」，什麼都沒改、連結仍可用。點「重試」SHALL 以同一個連結值再送一次，送出中「重試」停用；重新整理 MUST NOT 再送同一個連結。

來源：規格 01-04 §換 Email 第 17 條與條下註、§邊界情況「檢查驗證連結時平台沒有回應」、Q44、Q49；規格 01-02 §註冊成功 第 7–9 條；Scenario 01-04-S127–S131；issue #1017 維護者決議 10（clarification Q10：點換 Email 連結先鎖帳號再讀，`409 ACCOUNT_UPDATE_CONFLICT` 不再發生）；本 change `api-contract.md` §createEmailChangeVerification。

#### Scenario: 換 Email 落地頁平台沒有回應時可以重試

- **WHEN** 使用者點了還可用的換 Email 驗證連結，`POST /api/v1/email-change-verifications` 回覆 `503`
- **THEN** 卡片標題「變更電子郵件」、副標「連結尚未確認」，顯示「平台暫時沒有回應，請稍後再試。」與「重試」，Email 沒有換掉

#### Scenario: 換 Email 落地頁點重試再檢查一次

- **WHEN** 落地頁顯示「重試」，平台已恢復、連結還可用，使用者點「重試」
- **THEN** 以同一個連結值送出 1 次驗證請求，回覆 `204`，Email 換成新的，所有裝置的登入狀態全部失效

#### Scenario: 換 Email 落地頁重試中按鈕停用

- **WHEN** 落地頁顯示「重試」，使用者點「重試」後在回應前再連點三次
- **THEN** 「重試」已停用，只送出 1 次驗證請求

#### Scenario: 換 Email 落地頁重試後仍沒有回應

- **WHEN** 落地頁顯示「重試」，平台仍然沒有回應，使用者點「重試」
- **THEN** 畫面停在副標「連結尚未確認」與同一句說明，「重試」恢復可按

#### Scenario: 換 Email 落地頁重新整理不會重試

- **WHEN** 落地頁因平台沒有回應而顯示「重試」，使用者重新整理這一頁
- **THEN** 沒有送出任何驗證請求，Email 沒有換掉

#### Scenario: 驗證時帳號剛被改過

- **WHEN** 使用者點了換 Email 驗證連結，驗證請求讀到連結之後，系統管理員先把這個帳號的 Email 改成另一個值並完成
- **THEN** 落地頁顯示連結無法使用的面板（與「驗證連結過期」同一個面板），不顯示副標「連結尚未確認」與「重試」
- **AND** 另一筆改動只改了姓名時，Email 換成新的，畫面前往登入頁；兩種情況都不出現「重試」
