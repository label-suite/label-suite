# account-password-change Specification

## Purpose

定義已登入者在個人設定的密碼設定區塊改自己的密碼、或帳號沒有本地密碼時補設一組的可觀察行為：欄位呈現、現有密碼驗證且不計入登入鎖定、同一段登入狀態輸錯現有密碼太多次時暫停（與連結 Google 前的確認合計）、密碼組成規則，以及成功後保留目前這一台並讓這個帳號還沒用過的一次性連結失效。

## Requirements

### Requirement: 密碼區塊依有無本地密碼顯示欄位

「編輯個人資料與密碼」開著時，帳號有本地密碼的密碼設定區塊 SHALL 顯示現有密碼、新密碼、確認新密碼三欄與「修改密碼」按鈕；帳號沒有本地密碼時 SHALL 不顯示現有密碼欄，只有新密碼與確認新密碼兩欄，顯示資訊橫幅「設定密碼後即可同時使用 Email / Password 登入」，按鈕為「設定密碼」。那一格被關掉（`canEdit` 為 `false`）時，不論有沒有本地密碼，區塊 SHALL 只留標題「密碼設定」、留在原位，MUST NOT 顯示任何密碼欄、按鈕或那則資訊橫幅。

來源：規格 01-04 §密碼設定 第 1、5、7 條、§權限設定收窄這一頁時 第 7、8、14 條、§卡控機制「帳號還沒有密碼（已連結 Google 的）」、Q14、Q62、Q66；Scenario 01-04-S42、S202、S203；橫幅字面照 01-04-S42、S203 逐字（PR #1009 的 `2957fbe5` 修正）；`api-contract.md` §getCurrentProfile `hasPassword`。

#### Scenario: 有本地密碼時顯示三欄

- **WHEN** 有本地密碼、`canEdit` 為 `true` 的使用者開啟 `/account/profile`
- **THEN** 密碼設定區塊有「現有密碼」「新密碼」「確認新密碼」三欄與「修改密碼」按鈕，沒有資訊橫幅

#### Scenario: Google 帳號不顯示現有密碼欄

- **WHEN** 帳號已連結 Google、沒有本地密碼（`GET /api/v1/current-profile` 的 `data.hasPassword` 為 `false`）的使用者查看密碼設定區塊
- **THEN** 只有「新密碼」與「確認新密碼」兩欄，沒有「現有密碼」欄
- **AND** 區塊顯示「設定密碼後即可同時使用 Email / Password 登入」，按鈕文字是「設定密碼」

#### Scenario: 鎖住時密碼設定只留標題

- **WHEN** 權限設定關掉 `account.profile.edit`、`account.profile.view` 開著，有本地密碼的使用者查看密碼設定區塊
- **THEN** 區塊只有標題「密碼設定」，仍在「偏好設定」之後、「通知設定」之前
- **AND** 區塊裡沒有三個密碼欄，也沒有任何按鈕

#### Scenario: 鎖住時沒有本地密碼也只留標題

- **WHEN** `account.profile.edit` 被關掉，已連結 Google、沒有本地密碼的使用者查看密碼設定區塊
- **THEN** 區塊只有標題「密碼設定」，沒有密碼欄、「設定密碼」按鈕與「設定密碼後即可同時使用 Email / Password 登入」

### Requirement: 密碼欄預設遮住且可個別切換顯示

密碼設定區塊的每個密碼欄 SHALL 預設遮住內容，各自右側有一個切換顯示的按鈕；點了只有那一欄變成看得見，再點一次變回遮住。按鈕的可存取名稱 MUST 隨目前狀態在「顯示密碼」與「隱藏密碼」之間改變並帶出欄名。

來源：規格 01-04 §密碼設定 第 8–10 條、§已確認決議 Q6；Scenario「密碼欄預設都遮住」（01-04-S44）、「切換單一密碼欄的顯示」（01-04-S45）。

#### Scenario: 密碼欄預設都遮住

- **WHEN** 有本地密碼的使用者在密碼設定區塊查看三個密碼欄
- **THEN** 三個輸入框的類型都是遮住內容的密碼欄

#### Scenario: 切換單一密碼欄的顯示

- **WHEN** 使用者點新密碼欄右側的切換顯示按鈕
- **THEN** 只有新密碼欄的內容看得見，現有密碼與確認新密碼兩欄仍遮住，那個按鈕的可存取名稱變成含「隱藏密碼」與欄名
- **AND** 再點一次，新密碼欄變回遮住，按鈕名稱變回含「顯示密碼」

### Requirement: 改密碼成功後保留目前這一台

`PUT /api/v1/current-password` 在帳號有本地密碼、`currentPassword` 正確、`newPassword` 合規則時 SHALL 換成新密碼並回 `204`、沒有 body，回應 MUST NOT 發出或清除任何 cookie；送出的這一台照常可通行，同一帳號其他裝置的登入狀態全部失效。畫面清空三欄並顯示「密碼修改成功」，留在個人設定頁。

來源：規格 01-04 §密碼設定 第 2、6 條與說明表、§已確認決議 Q2、Q13；Scenario「改密碼成功只踢掉其他裝置」（01-04-S37）；規格 01-05 §帳號被改動時登入狀態失效；`api-contract.md` §updateCurrentPassword。

#### Scenario: 改密碼成功只踢掉其他裝置

- **WHEN** 使用者在裝置 A、B 都登入著，在 A 的 `/account/profile` 填入正確的現有密碼與合規則且兩次一致的新密碼，點「修改密碼」
- **THEN** `PUT /api/v1/current-password` 回覆 `204`、沒有 body、沒有 `Set-Cookie`；A 的畫面顯示「密碼修改成功」，三個密碼欄被清空，網址仍是 `/account/profile`
- **AND** A 下一次送出 `GET /api/v1/current-session` 回覆 `200`；B 下一次送出 `GET /api/v1/current-session` 回覆 `401 AUTH_REQUIRED`
- **AND** 之後以舊密碼登入回覆 `401 ACCOUNT_INVALID_CREDENTIALS`，以新密碼登入回覆 `201`

### Requirement: 現有密碼錯誤時不換密碼且不鎖定

帳號有本地密碼而 `currentPassword` 不相符、省略或為 `null` 時，系統 SHALL 回 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`，不換密碼、不讓任何一次性連結或登入狀態失效。這種失敗 MUST NOT 計入登入失敗次數、MUST NOT 鎖定帳號；同一段登入狀態的前 10 次錯誤回應都相同，之後的處理見「同一段登入狀態輸錯現有密碼十次後暫停三十分鐘」。畫面在現有密碼欄下顯示「現有密碼錯誤」，不清空其他欄。

來源：規格 01-04 §密碼設定 第 3 條與說明、§卡控機制「現有密碼錯誤」、§邊界情況「現有密碼連續輸入錯誤很多次」、§已確認決議 Q15（部分由 Q38 取代）；Scenario「現有密碼錯誤」（01-04-S38）、「現有密碼連錯不鎖定」（01-04-S39）；`api-contract.md` §updateCurrentPassword 錯誤。

#### Scenario: 現有密碼錯誤

- **WHEN** 使用者在現有密碼欄填了錯的密碼、新密碼兩欄填合規則且一致的值，點「修改密碼」
- **THEN** `PUT /api/v1/current-password` 回覆 `400`，`code` 為 `"ACCOUNT_CURRENT_PASSWORD_INVALID"`
- **AND** 現有密碼欄下以 `role="alert"` 顯示「現有密碼錯誤」，新密碼與確認新密碼兩欄仍是剛填的值，使用者仍在個人設定頁、仍是登入狀態
- **AND** 之後以原本的密碼登入回覆 `201`

#### Scenario: 現有密碼連錯不鎖定

- **WHEN** 使用者連續五次以錯的現有密碼送出 `PUT /api/v1/current-password`
- **THEN** 五次都回覆 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`，五個回應的 `code` 與 `message` 都相同，畫面每次都只顯示「現有密碼錯誤」
- **AND** 之後以這個帳號的 Email 與正確密碼送出 `POST /api/v1/sessions` 回覆 `201`，不是 `429 ACCOUNT_LOGIN_LOCKED`

#### Scenario: 有本地密碼卻沒送現有密碼

- **WHEN** 有本地密碼的帳號送出 `PUT /api/v1/current-password`，body 為 `{"newPassword": "NewPass456"}`
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_CURRENT_PASSWORD_INVALID"`，密碼沒有換掉

### Requirement: 同一段登入狀態輸錯現有密碼十次後暫停三十分鐘

同一段登入狀態在改密碼、開始連結 Google 與送出新 Email 三處合計輸錯現有密碼 10 次後的 30 分鐘內，這一段登入狀態的 `PUT /api/v1/current-password` SHALL 回 `429 ACCOUNT_REAUTH_LIMITED`，即使現有密碼正確也不換密碼；回應 MUST NOT 帶 `Retry-After`、次數或剩餘時間。畫面在現有密碼欄下顯示「嘗試次數過多，請 30 分鐘後再試」，已填的內容保留。

來源：規格 01-04 §密碼設定 第 11 條、§換 Email 第 13 條、§卡控機制、Q15、Q38、Q45；Scenario「現有密碼合計輸錯十次被擋下」（01-04-S97）、「英文介面被擋下」（S103）；`api-contract.md` §共用約定。S98 見 `google-account-link`，S115 見 `account-email-change`。

#### Scenario: 現有密碼合計輸錯十次被擋下

- **WHEN** 有本地密碼的使用者在同一段登入狀態以錯的現有密碼送出 `PUT /api/v1/current-password` 6 次、以錯的現有密碼送出 `POST /api/v1/google-link-authorizations` 4 次（10 次都回覆 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`），接著在密碼設定區塊填正確的現有密碼與合規則且一致的新密碼，點「修改密碼」
- **THEN** `PUT /api/v1/current-password` 回覆 `429`，`code` 為 `"ACCOUNT_REAUTH_LIMITED"`，回應沒有 `Retry-After` 標頭，`data` 為 `null`
- **AND** 現有密碼欄下以 `role="alert"` 顯示「嘗試次數過多，請 30 分鐘後再試」，三個密碼欄仍是剛填的值，網址仍是 `/account/profile`
- **AND** 之後以原本的密碼送出 `POST /api/v1/sessions` 回覆 `201`，密碼沒有換掉

#### Scenario: 英文介面被擋下

- **WHEN** 介面語言為英文，同一段登入狀態因現有密碼輸錯 10 次被擋下，使用者在密碼設定區塊送出改密碼，`PUT /api/v1/current-password` 回覆 `429 ACCOUNT_REAUTH_LIMITED`
- **THEN** 現有密碼欄下顯示 `Too many attempts. Try again in 30 minutes.`

#### Scenario: 換 Email 輸錯的次數也讓改密碼被擋

- **WHEN** 同一段登入狀態以錯的現有密碼送出 `POST /api/v1/email-changes` 10 次，接著以正確的現有密碼與合規則的新密碼送出 `PUT /api/v1/current-password`
- **THEN** 系統回覆 `429 ACCOUNT_REAUTH_LIMITED`，密碼沒有換掉

### Requirement: 暫停只限這一段登入狀態

現有密碼輸錯太多次的暫停 SHALL 只影響輸錯的那一段登入狀態：帳號 MUST NOT 被鎖定，同一帳號其他裝置的登入狀態、登出後重新登入取得的新登入狀態，以及以 Email 與密碼登入，都 MUST NOT 受影響。

來源：規格 01-04 §業務流程「改密碼」E3、§密碼設定 第 11 條與說明、§已確認決議 Q15、Q38；§邊界情況「一段登入狀態被擋下時，換一台裝置或重新登入」；Scenario「被擋下不影響其他裝置」（01-04-S99）、「重新登入後不受擋下影響」（01-04-S100）；`api-contract.md` §共用約定 現有密碼的嘗試次數。

#### Scenario: 被擋下不影響其他裝置

- **WHEN** 使用者在裝置 A、B 都登入著，A 的登入狀態因現有密碼輸錯 10 次被擋下，使用者在 B 以正確的現有密碼與合規則的新密碼送出 `PUT /api/v1/current-password`
- **THEN** B 的請求回覆 `204`
- **AND** 之後以這個帳號的 Email 與新密碼送出 `POST /api/v1/sessions` 回覆 `201`，不是 `429 ACCOUNT_LOGIN_LOCKED`

#### Scenario: 重新登入後不受擋下影響

- **WHEN** 這一台的登入狀態因現有密碼輸錯 10 次被擋下，使用者登出（`DELETE /api/v1/current-session`）後以 Email 與正確密碼重新登入，再以正確的現有密碼與合規則的新密碼送出 `PUT /api/v1/current-password`
- **THEN** 重新登入回覆 `201`，改密碼回覆 `204`

### Requirement: 現有密碼的輸錯次數在輸對或暫停結束後重新計算

還沒到 10 次時輸對一次現有密碼，這一段登入狀態的輸錯次數 SHALL 歸零；暫停的 30 分鐘過後，次數 SHALL 從 0 重新算，輸錯時又只回 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`。沒有本地密碼的帳號補設密碼不計次（Q39）。

來源：規格 01-04 §業務流程「改密碼」E3、§密碼設定 第 11 條與說明、§已確認決議 Q15、Q38、Q39；§邊界情況「還沒到 10 次時輸對一次現有密碼」「擋下的 30 分鐘過後」；Scenario「輸對一次就歸零」（01-04-S101）、「擋下三十分鐘後重新計算」（01-04-S102）；`api-contract.md` §共用約定 現有密碼的嘗試次數。

#### Scenario: 輸對一次就歸零

- **WHEN** 同一段登入狀態已以錯的現有密碼送出 9 次（都回覆 `400`），接著以正確的現有密碼改密碼回覆 `204`，再以錯的現有密碼送出一次 `PUT /api/v1/current-password`
- **THEN** 最後一次回覆 `400`，`code` 為 `"ACCOUNT_CURRENT_PASSWORD_INVALID"`，不是 `429`；畫面只顯示「現有密碼錯誤」

#### Scenario: 擋下三十分鐘後重新計算

- **WHEN** 同一段登入狀態因現有密碼輸錯 10 次被擋下，擋下之後過了 30 分鐘，使用者以錯的現有密碼送出 `PUT /api/v1/current-password`
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_CURRENT_PASSWORD_INVALID"`，不是 `429`；畫面只顯示「現有密碼錯誤」，沒有顯示「嘗試次數過多」

### Requirement: 新密碼送出前檢查一致與組成規則

畫面 SHALL 在送出前擋下兩次不一致的新密碼，與不到 8 個字元或缺大寫英文、小寫英文、數字其中一種的新密碼，在對應欄位下顯示說明、沒有送出請求。後端收到不合組成規則的 `newPassword`、帶 `confirmPassword` 或其他未宣告欄位時 SHALL 回 `422 VALIDATION_FAILED`，不換密碼。

來源：規格 01-04 §密碼設定 第 4 條與說明、§卡控機制「兩次新密碼不一致」；Scenario「兩次新密碼不一致」（01-04-S40）、「新密碼不合組成規則」（01-04-S41）；規格 01-02 §填寫與送出（密碼組成規則）；`api-contract.md` §updateCurrentPassword Request。

#### Scenario: 兩次新密碼不一致

- **WHEN** 新密碼填 `NewPass456`、確認新密碼填 `NewPass457`，使用者點「修改密碼」
- **THEN** 確認新密碼欄下顯示「密碼不一致，請重新輸入」，沒有送出 `PUT /api/v1/current-password`

#### Scenario: 新密碼不合組成規則

- **WHEN** 新密碼與確認新密碼都填 6 個字元的 `Abc123`，使用者點「修改密碼」
- **THEN** 新密碼欄下顯示「密碼須至少 8 個字元，含大寫英文、小寫英文與數字」，沒有送出 `PUT /api/v1/current-password`

#### Scenario: 後端拒收不合規則的新密碼

- **WHEN** 呼叫端以正確的 `currentPassword` 分別送出 `newPassword` 為 `"Abc123"`、`"alllowercase1"`、`"NoDigitsHere"`，以及多帶 `"confirmPassword"` 欄位的 body
- **THEN** 四次都回覆 `422`，`code` 為 `"VALIDATION_FAILED"`，前三次的 `errors[].code` 含 `"password_policy"`
- **AND** 之後以原本的密碼登入回覆 `201`

### Requirement: 沒有本地密碼的帳號補設一組密碼

帳號沒有本地密碼時，`PUT /api/v1/current-password` SHALL 不看 `currentPassword`，以合規則的 `newPassword` 設定本地密碼並回 `204`；之後這個帳號也能用 Email 與密碼登入，讀取個人資料的 `hasPassword` 變成 `true`。畫面顯示「密碼設定成功」，下一次開啟密碼區塊時顯示三欄。補設密碼不另確認身分，也不計入現有密碼的嘗試次數。

來源：規格 01-04 §密碼設定 第 5 條與已知限制的註、§邊界情況「已連結 Google 的人設好密碼之後」、§已確認決議 Q14、Q39；Scenario「Google 帳號設定密碼」（01-04-S43）；規格 01-05 §沒有本地密碼的帳號；`api-contract.md` §updateCurrentPassword。

#### Scenario: Google 帳號設定密碼

- **WHEN** 帳號已連結 Google、沒有本地密碼，使用者在密碼設定區塊填入合規則且一致的新密碼，點「設定密碼」
- **THEN** `PUT /api/v1/current-password`（body 不含 `currentPassword`）回覆 `204`，畫面顯示「密碼設定成功」
- **AND** 之後 `GET /api/v1/current-profile` 的 `data.hasPassword` 為 `true`，密碼設定區塊顯示三欄
- **AND** 以這個帳號的 Email 與新密碼送出 `POST /api/v1/sessions` 回覆 `201`

### Requirement: 改密碼與補設密碼讓還沒用過的一次性連結失效

改密碼或第一次補設密碼成功時，這個帳號所有還沒用過的一次性連結（重設密碼、設定密碼的連結）SHALL 在同一件事裡全部失效；之後點開那些連結 MUST 顯示「連結無法使用，請重新申請」。改密碼失敗時連結 MUST 維持可用。

來源：規格 01-04 §密碼設定 第 6 條、§卡控機制「在這一頁改密碼成功、第一次設密碼成功」、§已確認決議 Q33；Scenario「改密碼讓沒用過的一次性連結失效」（01-04-S85）、「第一次設密碼讓沒用過的一次性連結失效」（01-04-S86）；規格 01-03 §連結無法使用 第 5 條、§已確認決議 Q7、Q10。

#### Scenario: 改密碼讓沒用過的一次性連結失效

- **WHEN** 使用者申請了重設密碼信還沒用，之後在個人設定改密碼成功，再點開那封信的連結
- **THEN** 開頁檢查 `POST /api/v1/password-link-checks` 回覆 `400 ACCOUNT_LINK_UNUSABLE`，畫面顯示「連結無法使用，請重新申請」

#### Scenario: 第一次設密碼讓沒用過的一次性連結失效

- **WHEN** 帳號已連結 Google、沒有本地密碼，申請了重設密碼信還沒用，之後在個人設定補設密碼成功，再點開那封信的連結
- **THEN** 開頁檢查回覆 `400 ACCOUNT_LINK_UNUSABLE`，畫面顯示「連結無法使用，請重新申請」

#### Scenario: 現有密碼錯誤時連結仍可用

- **WHEN** 使用者申請了重設密碼信還沒用，之後在個人設定以錯的現有密碼送出改密碼（回覆 `400`），再點開那封信的連結
- **THEN** 開頁檢查回覆 `200`，畫面顯示兩個密碼欄

### Requirement: 改密碼只限已登入的本人

`PUT /api/v1/current-password` SHALL 只改呼叫者自己的密碼：沒有可通行登入狀態時回 `401 AUTH_REQUIRED`；帶著登入 cookie 卻沒有正確的 `X-CSRF-Token` 時回 `403 CSRF_FAILED`；角色的個人設定編輯權限被關掉時回 `403 PERMISSION_DENIED`。三種情況都不換密碼。

來源：PRD §權限矩陣「01 帳號」`E (o)`；規格 01-04 §頁面的內容 第 4 條；`api-contract.md` §共用約定 拒絕順序、§updateCurrentPassword 錯誤；security-agent-rules S3。

#### Scenario: 未登入改密碼回 401

- **WHEN** 沒有任何 cookie 的呼叫端送出 `PUT /api/v1/current-password`
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`

#### Scenario: 改密碼沒帶 CSRF 標頭被拒

- **WHEN** 已登入的呼叫端帶著登入 cookie、不帶 `X-CSRF-Token`，以正確的現有密碼送出 `PUT /api/v1/current-password`
- **THEN** 系統回覆 `403`，`code` 為 `"CSRF_FAILED"`，之後以原本的密碼登入回覆 `201`

#### Scenario: 編輯權限被關掉時不能改密碼

- **WHEN** 角色權限設定把平台成員的 `account.profile.edit` 關掉，平台成員以正確的現有密碼送出 `PUT /api/v1/current-password`
- **THEN** 系統回覆 `403`，`code` 為 `"PERMISSION_DENIED"`，之後以原本的密碼登入回覆 `201`

### Requirement: 改密碼與補設密碼取消待驗證的 Email 變更

在個人設定改密碼或第一次補設密碼成功時，系統 SHALL 在同一件事裡取消這個帳號待驗證的 Email 變更；之後點那封驗證信的連結 MUST 顯示連結無法使用的面板、Email 沒有換掉。改密碼失敗時，待驗證的變更 MUST 維持可用。

來源：規格 01-04 §換 Email 第 16 條、§卡控機制「有待驗證的 Email 變更時，使用者改密碼、第一次設密碼……成功」、Q48；Scenario 01-04-S123、S124；`api-contract.md` §updateCurrentPassword（修改行為）。

#### Scenario: 改密碼取消待驗證的換 Email

- **WHEN** 使用者有一筆待驗證的 Email 變更，之後在這一頁改密碼成功（`PUT /api/v1/current-password` 回覆 `204`），再點開那封驗證信的連結
- **THEN** `POST /api/v1/email-change-verifications` 回覆 `400 ACCOUNT_LINK_UNUSABLE`，顯示連結無法使用的面板，Email 沒有換掉

#### Scenario: 第一次設密碼取消待驗證的換 Email

- **WHEN** 帳號已連結 Google、還沒有密碼，有一筆待驗證的 Email 變更，之後在這一頁設好密碼，再點開那封驗證信的連結
- **THEN** 顯示連結無法使用的面板，Email 沒有換掉

#### Scenario: 改密碼失敗時待驗證的變更還在

- **WHEN** 使用者有一筆待驗證的 Email 變更，以錯的現有密碼送出 `PUT /api/v1/current-password` 回覆 `400`
- **THEN** `GET /api/v1/current-profile` 的 `data.pendingEmailChange` 仍是那一筆，點開那封驗證信的連結照常換成新的 Email
