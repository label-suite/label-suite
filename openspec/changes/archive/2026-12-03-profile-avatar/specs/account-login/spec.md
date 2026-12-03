## MODIFIED Requirements

### Requirement: Email 與密碼對得上就開始一段登入狀態

Email 正規化後對到一個啟用中、未匿名化、有本地密碼的帳號，且密碼相符時，系統 SHALL 回 `201`、`Location: /api/v1/current-session`，設定登入憑證的 cookie，`data.user` 恰好含 `id`、`name`、`email`、`role`、`avatarUrl` 五欄；登入 MUST NOT 檢查密碼組成規則。畫面 SHALL 隨後前往落點 `/dashboard/dashboard`。

來源：規格 01-01 §用 Email 與密碼登入 第 11 條、§登入頁 第 8 條；§已確認決議 Q7、Q8；規格 01-05 §Email 的識別規則；Scenario「登入成功進入儀表板」「登入不檢查密碼組成規則」「用大寫寫自己的 Email 登入」。

#### Scenario: 登入成功進入儀表板

- **WHEN** 啟用中的帳號 `user@example.com`（名稱「王小明」、系統角色平台成員、沒有自訂頭像）在登入頁填入正確的 Email 與密碼並點「登入」
- **THEN** 登入請求回覆 `201`，`data` 恰好是 `{"user": {"id": <字串>, "name": "王小明", "email": "user@example.com", "role": "user", "avatarUrl": null}}`
- **AND** 回應設定 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf` 三個 cookie，body 中沒有任何 token
- **AND** 畫面以取代歷史紀錄的方式前往 `/dashboard/dashboard`

#### Scenario: 登入不檢查密碼組成規則

- **WHEN** 帳號的密碼只有 6 個小寫字元，使用者填對帳號與那個密碼並送出
- **THEN** 登入成功，沒有因為密碼不合註冊的組成規則被擋

#### Scenario: 用大寫寫自己的 Email 登入

- **WHEN** 帳號以 `user@example.com` 建立，使用者以 `USER@EXAMPLE.COM` 與正確密碼登入
- **THEN** 登入成功，`data.user.email` 為 `"user@example.com"`

### Requirement: Google 登入只登入或連結既有帳號

完成 Google 登入時，系統 SHALL 先找已連結這個 Google 帳號的帳號，不看 Email 是否相同；沒有時，若 Google 回報 Email 已驗證且有 Email 相同、啟用中、未匿名化的既有帳號，SHALL 自動連結並登入（停用或已匿名化的不連結），不另外通知。成功回 `201`，`data` 欄位同 Email 與密碼登入，`user.avatarUrl` 只屬於登入者。Google 登入 MUST NOT 建立帳號。

來源：規格 01-01 §用 Google 帳號登入 第 2、5 條；§已確認決議 Q11；規格 01-05 §沒有本地密碼的帳號 第 1、4 條、§四種改動讓所有裝置重新登入、§已確認決議 Q18；ADR-004 D5；Scenario「已連結 Google 的帳號 Email 不同仍能登入」「Google 登入自動連結既有帳號」。

#### Scenario: 已連結 Google 的帳號 Email 不同仍能登入

- **WHEN** 某個帳號已連結這個 Google 帳號，平台上的 Email 與 Google 回報的 Email 不同，使用者以這個 Google 帳號完成登入
- **THEN** 系統回覆 `201`，`data.user.email` 是平台上的 Email，畫面前往落點

#### Scenario: Google 登入自動連結既有帳號

- **WHEN** 平台上有 Email 相同、還沒連結過 Google 的啟用帳號，Google 回報這個 Email 已驗證，使用者以這個 Google 帳號完成登入
- **THEN** 系統回覆 `201`，畫面前往落點，沒有顯示任何連結的通知
- **AND** 之後以這個帳號原本的 Email 與密碼送出登入，回覆 `401 ACCOUNT_INVALID_CREDENTIALS`

#### Scenario: 自動連結讓這個帳號其他裝置的登入狀態失效

- **WHEN** 上一個 Scenario 的帳號在另一台裝置 B 已登入著，這一台以 Google 自動連結並登入
- **THEN** B 下一次送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`，B 延續登入狀態回覆 `401 ACCOUNT_SESSION_INVALID`
- **AND** 這一台剛開始的登入狀態可以通行

#### Scenario: 停用的同 Email 帳號不會被自動連結

- **WHEN** 平台上有 Email 相同、還沒連結過 Google、但已停用的帳號，Google 回報這個 Email 已驗證，使用者以這個 Google 帳號完成登入
- **THEN** 系統回覆 `401 ACCOUNT_GOOGLE_REJECTED`
- **AND** 該帳號的 Google 連結仍為空，本地密碼沒有被清掉

#### Scenario: Google 登入不建立帳號

- **WHEN** 任一次 Google 登入完成（成功或被拒）
- **THEN** 帳號總數與完成前相同

#### Scenario: 兩種登入取得同一張已儲存的頭像

- **WHEN** 有自訂頭像、可用本地密碼或已連結 Google 登入的同一帳號，分別由兩條路徑成功登入
- **THEN** 兩者的 `data.user` 恰好為 id、name、email、role、avatarUrl 五欄，最後一欄為此人的同一個目前版本網址；沒有檔名、檔案儲存鍵或任務資料。

來源：01-04「上傳頭像後側欄立刻更新」、01-01 §用 Google 帳號登入。
