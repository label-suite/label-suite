## ADDED Requirements

### Requirement: 帶任務邀請參數的登入成功後先送出接受邀請

登入頁的網址帶 `taskInvitation` 參數時，以 Email 與密碼登入成功，或以 Google 登入回到平台而登入成功之後，畫面 SHALL 先以那個參數值送出一次接受邀請，再照規格 01-01 §登入頁 第 8 條前往 `/dashboard/dashboard`；不論接受是否成立、接受的請求是否失敗，都 MUST 前往同一個落點。登入頁與落點頁 MUST NOT 顯示任何與邀請有關的文字，`taskInvitation` 的值 MUST NOT 出現在落點頁的網址。網址沒有 `taskInvitation` 時登入的行為與請求都不變。登入失敗時不送出接受邀請，參數留在網址上供下一次登入使用。

來源：規格 01-01 §登入頁 第 8、9 條；規格 03-03 §成員管理 第 11、29 條、Q50、Q51；Scenario 03-03-S169、S170、S347；ui-design §元件樹「任務角色來源與登入頁（非畫面）」；clarification Q6。

#### Scenario: 密碼登入成功後先接受邀請

- **WHEN** 沒有登入的人打開 `/account/login?taskInvitation=abc123`，以 Email 與密碼登入成功
- **THEN** 送出了一次 `POST /api/v1/task-invitation-acceptances`，body 是 `{ "token": "abc123" }`，之後網址是 `/dashboard/dashboard`，沒有 `taskInvitation`

#### Scenario: Google 登入回來後先接受邀請

- **WHEN** 沒有登入的人打開 `/account/login?taskInvitation=abc123`，按「使用 Google 帳號繼續登入」並在 Google 完成登入
- **THEN** 回到平台後送出了一次 body 為 `{ "token": "abc123" }` 的接受邀請，之後網址是 `/dashboard/dashboard`

#### Scenario: 登入失敗不送接受邀請

- **WHEN** 沒有登入的人打開 `/account/login?taskInvitation=abc123`，輸入錯的密碼送出
- **THEN** 顯示登入失敗的那一句，沒有送出接受邀請，網址仍帶 `taskInvitation=abc123`

#### Scenario: 登入頁不顯示邀請說明

- **WHEN** 沒有登入的人打開 `/account/login?taskInvitation=abc123`
- **THEN** 登入卡的文字與打開 `/account/login` 時相同

#### Scenario: 沒有邀請參數時行為不變

- **WHEN** 沒有登入的人打開 `/account/login` 並登入成功
- **THEN** 沒有送出接受邀請，網址是 `/dashboard/dashboard`
