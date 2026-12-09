# google-account-link Specification

## Purpose

定義已登入者從個人設定把自己的帳號連結 Google 帳號的可觀察行為：區塊顯示的連結狀態與 Google Email、有本地密碼時連結前先確認現有密碼、開始與完成連結、各種失敗一律同一個回應與同一句說明、成功後清掉本地密碼並讓所有裝置重新登入，以及這一版不提供解除連結。

## Requirements

### Requirement: 連結 Google 區塊顯示目前的連結狀態

「編輯個人資料與密碼」開著時，連結 Google 帳號區塊 SHALL 顯示帳號現在有沒有連結：還沒連結時顯示「尚未連結」、連結的後果說明與「連結 Google 帳號」按鈕；已連結時顯示「已連結」與連結的 Google 帳號 Email，平台還沒記下那個 Email 時只顯示「已連結」。已連結而且有本地密碼時 SHALL 在 Email 旁（只顯示「已連結」時在「已連結」旁）顯示「更換 Google 帳號」；沒有本地密碼時 MUST NOT 顯示這個按鈕，改在 Email 下方（只顯示「已連結」時在「已連結」下方）顯示「設定密碼後才能更換 Google 帳號」。區塊 MUST NOT 有只解除連結的控制項，已連結時也沒有連結按鈕。

來源：規格 01-04 §連結 Google 帳號 第 1、2、5、6、11、12 條、§卡控機制「帳號已連結 Google 帳號、有本地密碼」「帳號已連結 Google 帳號、沒有本地密碼」、§邊界情況「已連結 Google 帳號，但平台還沒有記下那個 Google 帳號的 Email」、§已確認決議 Q28、Q52；Scenario 01-04-S64、S72、S137、S138、S139、S141、S172、S173；`api-contract.md` §端點總覽 BREAKING（`getCurrentProfile` 不加欄位）。

#### Scenario: 還沒連結時顯示連結入口

- **WHEN** 這個部署有設定 Google 登入，還沒連結 Google 的使用者查看連結 Google 帳號區塊
- **THEN** 區塊顯示「尚未連結」與「連結之後，所有裝置都要重新登入，而且本地密碼會被清掉——之後只能用 Google 登入，除非你回到「密碼設定」重新設一組。」，有一個「連結 Google 帳號」按鈕

#### Scenario: 沒有解除連結的入口

- **WHEN** 帳號已連結 Google 帳號而且有本地密碼，`GET /api/v1/current-profile` 回覆 `data.googleLinked` 為 `true`、`data.googleEmail` 為 `"ming.chen@gmail.com"`、`data.hasPassword` 為 `true`，使用者查看這個區塊
- **THEN** 區塊顯示「已連結」與 `ming.chen@gmail.com`，同一列有「更換 Google 帳號」按鈕，以及「目前不提供解除連結。」
- **AND** 區塊沒有只解除連結的控制項，也沒有「連結 Google 帳號」按鈕

#### Scenario: 還沒記下 Google 帳號的 Email 時只顯示已連結

- **WHEN** 帳號已連結 Google 帳號，`data.googleLinked` 為 `true`、`data.googleEmail` 為 `null`，使用者查看連結 Google 帳號區塊
- **THEN** 區塊只顯示「已連結」，沒有任何 Email，也沒有空白列或「無資料」字樣

#### Scenario: 英文介面的更換入口

- **WHEN** 介面語言為英文，帳號已連結 Google 帳號（`data.googleEmail` 為 `"ming.chen@gmail.com"`）、`data.hasPassword` 為 `true`，使用者查看連結 Google 帳號區塊
- **THEN** 連結的 Email 旁的按鈕文字是 `Change Google account`

#### Scenario: 沒有本地密碼時不能更換 Google 帳號

- **WHEN** 帳號已連結 Google 帳號，`data.googleEmail` 為 `"ming.chen@gmail.com"`、`data.hasPassword` 為 `false`，使用者查看連結 Google 帳號區塊
- **THEN** 區塊顯示 `ming.chen@gmail.com`，其下方一行顯示「設定密碼後才能更換 Google 帳號」
- **AND** 區塊沒有「更換 Google 帳號」按鈕，那行提示不是連結、不在 Tab 順序

#### Scenario: 英文介面沒有本地密碼時的更換提示

- **WHEN** 介面語言為英文，帳號已連結 Google 帳號、`data.hasPassword` 為 `false`，使用者查看連結 Google 帳號區塊
- **THEN** 連結的 Email 下方顯示 `Set a password to change your Google account`，沒有 `Change Google account` 按鈕

#### Scenario: 補設密碼後出現更換入口

- **WHEN** 帳號已連結 Google 帳號、沒有本地密碼，使用者在密碼設定區塊設好一組合規則的密碼（`PUT /api/v1/current-password` 回覆成功），個人資料重新讀取後 `data.hasPassword` 為 `true`
- **THEN** Google 區塊出現「更換 Google 帳號」按鈕，「設定密碼後才能更換 Google 帳號」不再顯示

#### Scenario: 只顯示已連結時更換入口在已連結旁

- **WHEN** 帳號已連結 Google 帳號、有本地密碼，`data.googleEmail` 為 `null`，使用者查看連結 Google 帳號區塊
- **THEN** 「更換 Google 帳號」按鈕與「已連結」在同一列，區塊沒有任何 Email、空白列或「無資料」字樣

#### Scenario: 只顯示已連結時設定密碼提示在已連結下方

- **WHEN** 帳號已連結 Google 帳號、沒有本地密碼，`data.googleEmail` 為 `null`，使用者查看連結 Google 帳號區塊
- **THEN** 區塊沒有「更換 Google 帳號」按鈕，「已連結」的下一行顯示「設定密碼後才能更換 Google 帳號」

### Requirement: 開始連結 Google 帳號

已登入、還沒連結 Google 的呼叫者送出 `POST /api/v1/google-link-authorizations`，且通過現有密碼的確認（見「開始連結時驗證現有密碼」）時，系統 SHALL 回 `200`，`data` 恰好含 `authorizationUrl`，網址的 `state` 以 `link.` 開頭，並設定 10 分鐘的 `__Host-ls_oidc`。部署沒有設定 Google 時 SHALL 回 `409 ACCOUNT_GOOGLE_UNAVAILABLE`；已連結時 SHALL 回 `400 ACCOUNT_GOOGLE_LINK_FAILED`；這兩項 SHALL 先於現有密碼的確認，都不設 cookie。

來源：規格 01-04 §連結 Google 帳號 第 2 條、§業務流程「連結 Google 帳號」；規格 01-01 §已確認決議 Q4；`api-contract.md` §createGoogleLinkAuthorization（判斷順序）；`system-design.md` D9、D11。

#### Scenario: 開始連結回 Google 的授權網址

- **WHEN** 這個部署有設定 Google 登入，有本地密碼、還沒連結 Google 的使用者帶著登入 cookie 與 `X-CSRF-Token` 送出 `POST /api/v1/google-link-authorizations`，body 為 `{"currentPassword": "<正確的現有密碼>"}`
- **THEN** 系統回覆 `200`，`data` 恰好含 `authorizationUrl` 一個欄位，網址指向 Google 的授權端點並帶 `state`、`nonce` 與 `code_challenge_method=S256`，`state` 以 `link.` 開頭
- **AND** 回應設定 `__Host-ls_oidc` cookie，`Max-Age` 為 600，登入的三個 cookie 沒有被改動

#### Scenario: 已經連結的帳號不能再開始連結

- **WHEN** 已連結 Google 的使用者送出 `POST /api/v1/google-link-authorizations`，body 為 `{}`
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_LINK_FAILED"`（不是 `ACCOUNT_CURRENT_PASSWORD_INVALID`），沒有設定 `__Host-ls_oidc`

#### Scenario: 沒有設定 Google 時不能開始連結

- **WHEN** 這個部署沒有設定 Google 登入，已登入的使用者以正確的現有密碼送出 `POST /api/v1/google-link-authorizations`
- **THEN** 系統回覆 `409`，`code` 為 `"ACCOUNT_GOOGLE_UNAVAILABLE"`，沒有設定 `__Host-ls_oidc`

#### Scenario: 開始連結需要登入與 CSRF

- **WHEN** 沒有任何 cookie 的呼叫端送出 `POST /api/v1/google-link-authorizations`；另一次已登入的呼叫端帶著登入 cookie、不帶 `X-CSRF-Token` 送出同一個請求
- **THEN** 前者回覆 `401 AUTH_REQUIRED`，後者回覆 `403 CSRF_FAILED`，兩者都沒有設定 `__Host-ls_oidc`

#### Scenario: 編輯權限被關掉時不能連結 Google

- **WHEN** 角色權限設定把平台成員的 `account.profile.edit` 關掉，還沒連結 Google 的平台成員分別送出 `POST /api/v1/google-link-authorizations` 與 `POST /api/v1/google-links`
- **THEN** 兩次都回覆 `403`，`code` 為 `"PERMISSION_DENIED"`，沒有設定 `__Host-ls_oidc`，帳號沒有連結 Google

### Requirement: 連結 Google 前先在區塊內輸入現有密碼

帳號有本地密碼、還沒連結 Google 時，使用者點「連結 Google 帳號」SHALL 在區塊內展開「現有密碼」欄、說明「為了確認是你本人，連結前請輸入現有密碼」與「確認並前往 Google」「取消」兩個按鈕，此時 MUST NOT 送出任何請求或前往 Google。點「取消」SHALL 收起欄位，區塊回到「尚未連結」與連結入口。

來源：規格 01-04 §業務流程「連結 Google 帳號」A1、§連結 Google 帳號 第 2 條、§卡控機制「帳號有本地密碼，點「連結 Google 帳號」」、§邊界情況「連結 Google 前展開了現有密碼欄，使用者點「取消」」、§已確認決議 Q37；Scenario「連結 Google 前要先輸入現有密碼」（01-04-S92）、「取消連結前的密碼確認」（01-04-S95）、「英文介面的連結前確認」（01-04-S96）。

#### Scenario: 連結 Google 前要先輸入現有密碼

- **WHEN** 帳號有本地密碼、還沒連結 Google，使用者在個人設定頁點「連結 Google 帳號」
- **THEN** 區塊內展開標籤為「現有密碼」的密碼欄與說明「為了確認是你本人，連結前請輸入現有密碼」，下方有「確認並前往 Google」與「取消」兩個按鈕
- **AND** 沒有送出 `POST /api/v1/google-link-authorizations`，網址仍是 `/account/profile`

#### Scenario: 取消連結前的密碼確認

- **WHEN** 現有密碼欄已展開，使用者點「取消」
- **THEN** 現有密碼欄、說明與兩個按鈕都收起，區塊顯示「尚未連結」與「連結 Google 帳號」按鈕
- **AND** 沒有送出 `POST /api/v1/google-link-authorizations`，網址仍是 `/account/profile`

#### Scenario: 英文介面的連結前確認

- **WHEN** 介面語言為英文，帳號有本地密碼、還沒連結 Google，使用者點連結入口
- **THEN** 欄位標籤是 `Current password`，說明是 `To confirm it's you, enter your current password before linking`，兩個按鈕是 `Confirm and continue to Google` 與 `Cancel`

### Requirement: 開始連結時驗證現有密碼

帳號有本地密碼時，`POST /api/v1/google-link-authorizations` SHALL 以 body 的 `currentPassword` 驗證現有密碼，正確才建立連結流程。錯誤或省略 SHALL 回 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`，畫面在欄位下方顯示「現有密碼錯誤」；這一段登入狀態被暫停時 SHALL 回 `429 ACCOUNT_REAUTH_LIMITED`，即使密碼正確也一樣；兩者都不設流程 cookie、停在確認步驟，輸錯次數與改密碼、送出新 Email 三處合計。帳號沒有本地密碼時 MUST NOT 要求現有密碼。

來源：規格 01-04 §連結 Google 帳號 第 2 條、§密碼設定 第 11 條、§換 Email 第 13 條、Q37、Q38、Q45；Scenario 01-04-S93、S94、S98；`api-contract.md` §createGoogleLinkAuthorization。

#### Scenario: 現有密碼正確才前往 Google

- **WHEN** 現有密碼欄已展開，使用者輸入正確的現有密碼，點「確認並前往 Google」
- **THEN** 只送出 1 次 `POST /api/v1/google-link-authorizations`，body 的 `currentPassword` 是剛輸入的值，回覆 `200` 並設定 `__Host-ls_oidc`
- **AND** 畫面顯示「正在前往 Google 驗證…」，「確認並前往 Google」在離開頁面前維持停用，瀏覽器以整頁導覽前往 `data.authorizationUrl`

#### Scenario: 連結前現有密碼錯誤

- **WHEN** 現有密碼欄已展開，使用者輸入錯的現有密碼，點「確認並前往 Google」
- **THEN** `POST /api/v1/google-link-authorizations` 回覆 `400`，`code` 為 `"ACCOUNT_CURRENT_PASSWORD_INVALID"`，回應沒有設定 `__Host-ls_oidc`，`data` 為 `null`
- **AND** 欄位下方以 `role="alert"` 顯示「現有密碼錯誤」，畫面沒有前往 Google，仍停在確認步驟
- **AND** `GET /api/v1/current-profile` 的 `data.googleLinked` 仍為 `false`、`data.hasPassword` 仍為 `true`

#### Scenario: 有本地密碼卻沒送現有密碼就開始連結

- **WHEN** 有本地密碼、還沒連結 Google 的呼叫端送出 `POST /api/v1/google-link-authorizations`，body 為 `{}`
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_CURRENT_PASSWORD_INVALID"`，沒有設定 `__Host-ls_oidc`

#### Scenario: 被擋下時連結 Google 也擋

- **WHEN** 同一段登入狀態因現有密碼輸錯 10 次被擋下、還不到 30 分鐘，使用者在連結 Google 的確認步驟輸入正確的現有密碼，點「確認並前往 Google」
- **THEN** `POST /api/v1/google-link-authorizations` 回覆 `429`，`code` 為 `"ACCOUNT_REAUTH_LIMITED"`，回應沒有 `Retry-After` 標頭，也沒有設定 `__Host-ls_oidc`
- **AND** 欄位下方顯示「嘗試次數過多，請 30 分鐘後再試」，畫面沒有前往 Google

#### Scenario: 沒有本地密碼的帳號開始連結不需現有密碼

- **WHEN** 這個部署有設定 Google 登入，沒有本地密碼、還沒連結 Google 的帳號送出 `POST /api/v1/google-link-authorizations`，body 為 `{}`
- **THEN** 系統回覆 `200`，`data.authorizationUrl` 的 `state` 以 `link.` 開頭，並設定 `__Host-ls_oidc`

### Requirement: 連結 Google 成功後清掉本地密碼並讓所有裝置重新登入

`POST /api/v1/google-links` 在流程與呼叫者這一段登入狀態相符、Google 驗證通過、那個 Google 帳號沒有連到別的帳號、呼叫者還沒連結過 Google 時，SHALL 把它連到呼叫者並記下它的 Email、清掉本地密碼、讓這個帳號所有裝置（含這一台）的登入狀態失效，回 `204`、沒有 body，清掉這一台的登入 cookie 與流程 cookie。只有這種第一次連結清本地密碼；更換連結的 Google 帳號 MUST NOT 清本地密碼（見「更換 Google 帳號成功後保留本地密碼並讓所有裝置重新登入」）。Google 的 Email 與平台不同或未驗證 MUST NOT 影響結果；還沒用過的一次性連結 MUST 維持可用。

來源：規格 01-04 §連結 Google 帳號 第 3、4、10 條、§卡控機制、§已確認決議 Q27、Q29、Q33、Q53；規格 01-05 §四種改動讓所有裝置重新登入 第 3 條、§沒有本地密碼的帳號 第 4 條、Q24；Scenario「連結 Google 帳號後所有裝置重新登入」（01-04-S63）、「Google 的 Email 不同或未驗證仍可連結」（01-04-S70）、「連結 Google 成功後這一台回到登入頁」（01-04-S77）、「連結 Google 不讓一次性連結失效」（01-04-S88）、「連結 Google 後不能再用密碼登入」（01-05-S20）；`api-contract.md` §createGoogleLink（修改行為）。

#### Scenario: 連結 Google 帳號後所有裝置重新登入

- **WHEN** 有本地密碼的使用者在裝置 A、B 都登入著，在 A 從個人設定連結 Google 帳號，Google 通過驗證後 `POST /api/v1/google-links` 回覆 `204`
- **THEN** 回應沒有 body，清掉 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf` 與 `__Host-ls_oidc`
- **AND** A 原本的 cookie 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `401 AUTH_REQUIRED`
- **AND** 以這個帳號的 Email 與原本的密碼登入回覆 `401 ACCOUNT_INVALID_CREDENTIALS`，以剛連結的 Google 帳號登入回覆 `201`

#### Scenario: 連結 Google 後不能再用密碼登入

- **WHEN** 帳號原本有本地密碼、還沒連結過 Google 帳號，使用者在個人設定成功連結 Google 帳號（`POST /api/v1/google-links` 回覆 `204`）
- **THEN** 以這個帳號的 Email 與原本的密碼送出 `POST /api/v1/sessions` 回覆 `401 ACCOUNT_INVALID_CREDENTIALS`
- **AND** 以剛連結的 Google 帳號完成登入回覆 `201`，之後 `GET /api/v1/current-profile` 的 `data.hasPassword` 為 `false`

#### Scenario: 連結 Google 成功後這一台回到登入頁

- **WHEN** 使用者在這一台已登入、帳號還沒連結 Google，點連結入口、確認現有密碼後在 Google 那一側通過驗證，回程頁收到 `POST /api/v1/google-links` 的 `204`
- **THEN** 畫面以取代歷史紀錄的方式前往 `/account/login`，登入頁沒有錯誤橫幅，也沒有任何說明文字

#### Scenario: Google 的 Email 不同或未驗證仍可連結

- **WHEN** 平台 Email 為 `amy@example.com` 的帳號還沒連結 Google，要連結的 Google 帳號 Email 為 `amy.work@gmail.com` 且 `email_verified` 為 `false`，使用者完成連結
- **THEN** `POST /api/v1/google-links` 回覆 `204`
- **AND** 以那個 Google 帳號登入後 `GET /api/v1/current-profile` 的 `data.googleLinked` 為 `true`、`data.googleEmail` 為 `"amy.work@gmail.com"`

#### Scenario: 連結 Google 不讓一次性連結失效

- **WHEN** 使用者申請了重設密碼信還沒用，之後在個人設定連結 Google 帳號成功，再用那封信的連結設定一組合規則的密碼
- **THEN** 開頁檢查回覆 `200`，設定回覆 `200`
- **AND** 之後以這個帳號的 Email 與新密碼登入回覆 `201`

### Requirement: 連結 Google 失敗一律同一個回應且什麼都不改

完成連結沒有成功時（流程 cookie 或 `state` 不成立、綁定的不是呼叫者這一段登入狀態、Google 驗證不通過、那個 Google 帳號已連到別的帳號、呼叫者已連結），系統 SHALL 一律回 `400 ACCOUNT_GOOGLE_LINK_FAILED`、同一句 `message`，只清掉流程 cookie；兩個帳號與所有登入狀態 MUST 不變，回應 MUST NOT 說明原因或透露那個 Google 帳號屬於誰。帳號在完成連結的途中剛被另一筆改動寫入時的處理不屬這一條，見 `account-profile`「同時送出造成的寫入失敗顯示可重試的說明」。

來源：規格 01-04 §連結 Google 帳號 第 7、9 條、§卡控機制、§邊界情況、§已確認決議 Q20、Q27；Scenario「Google 驗證不通過後回到個人設定」（01-04-S66）、「Google 連結失敗不影響登入狀態」（01-04-S67）、「Google 帳號已連在另一個帳號」（01-04-S69）；`api-contract.md` §createGoogleLink 錯誤。

#### Scenario: Google 驗證不通過後回到個人設定

- **WHEN** 還沒連結 Google 的使用者在個人設定點連結入口，Google 帶著 `code` 與以 `link.` 開頭的 `state` 回到回程頁，但授權碼換不到有效的身分，`POST /api/v1/google-links` 回覆 `400 ACCOUNT_GOOGLE_LINK_FAILED`
- **THEN** 畫面以取代歷史紀錄的方式回到 `/account/profile`，Google 區塊仍顯示「尚未連結」，區塊最上方以 `role="alert"` 的錯誤橫幅顯示「沒有連結 Google 帳號，請再試一次」，與取消時是同一句
- **AND** 使用者仍是登入狀態

#### Scenario: Google 連結失敗不影響登入狀態

- **WHEN** 使用者在裝置 A、B 都登入著，在 A 連結 Google 時 `POST /api/v1/google-links` 回覆 `400`
- **THEN** 回應只清掉 `__Host-ls_oidc`，沒有清掉三個登入 cookie
- **AND** A 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `200`，帳號的本地密碼仍可登入

#### Scenario: Google 帳號已連在另一個帳號

- **WHEN** 帳號甲還沒連結 Google，要連結的 Google 帳號已連結到帳號乙，甲點連結入口、確認現有密碼後在 Google 那一側通過驗證
- **THEN** `POST /api/v1/google-links` 回覆 `400 ACCOUNT_GOOGLE_LINK_FAILED`，回應 body 不含帳號乙的姓名、Email 或識別碼
- **AND** 甲回到 `/account/profile`，Google 區塊仍顯示「尚未連結」並顯示「沒有連結 Google 帳號，請再試一次」；甲仍未連結、仍有本地密碼，乙仍連結那個 Google 帳號，兩人的登入狀態都不變

#### Scenario: 各種連結失敗的回應相同

- **WHEN** 分別以沒有流程 cookie、竄改簽章的流程 cookie、登入用途的流程 cookie、`state` 與流程 cookie 不同、另一段登入狀態開始的流程 cookie、Google 驗證不通過、Google 帳號已連到別的帳號送出 `POST /api/v1/google-links`，取得七個回應
- **THEN** 七個回應都是 `400`，`code` 與 `message` 都相同，`data` 與 `errors` 為 `null`，都只清掉 `__Host-ls_oidc`

#### Scenario: 完成連結需要登入與 CSRF

- **WHEN** 沒有任何 cookie 的呼叫端送出 `POST /api/v1/google-links`；另一次已登入的呼叫端帶著登入 cookie、不帶 `X-CSRF-Token` 送出同一個請求
- **THEN** 前者回覆 `401 AUTH_REQUIRED`，後者回覆 `403 CSRF_FAILED`，兩者都沒有連結任何 Google 帳號

### Requirement: 在 Google 那一側取消時回到個人設定

Google 帶著 `error`、或沒有帶 `code` 回到回程頁，且 `state` 以 `link.` 開頭時，畫面 SHALL 不送出任何完成連結的請求，以取代歷史紀錄的方式回到 `/account/profile`，在 Google 區塊最上方顯示「沒有連結 Google 帳號，請再試一次」；登入狀態不變。

來源：規格 01-04 §連結 Google 帳號 第 7 條、§已確認決議 Q20；Scenario「Google 那一側取消後回到個人設定」（01-04-S65）；`api-contract.md` §createGoogleLinkAuthorization 回程頁的分流。

#### Scenario: Google 那一側取消後回到個人設定

- **WHEN** 使用者在個人設定頁、帳號還沒連結 Google，點連結入口，在 Google 那一側取消，Google 帶著 `error=access_denied` 與以 `link.` 開頭的 `state` 回到 `/account/google/callback`
- **THEN** 沒有送出 `POST /api/v1/google-links` 或 `POST /api/v1/google-sessions`
- **AND** 網址變成 `/account/profile`，Google 區塊仍顯示「尚未連結」，並在區塊最上方以錯誤橫幅顯示「沒有連結 Google 帳號，請再試一次」

#### Scenario: 英文介面的連結失敗說明

- **WHEN** 介面語言為英文，使用者在 Google 那一側取消後回到個人設定
- **THEN** Google 區塊最上方的錯誤橫幅顯示 `Your Google account was not linked. Please try again.`

### Requirement: 沒有連結的說明只顯示一次

連結失敗或取消的錯誤橫幅 SHALL 在使用者再點一次「連結 Google 帳號」時收起，離開個人設定頁再回來、或重新整理時 MUST NOT 再顯示；切換語言時不收起，只換成另一種語言。

來源：規格 01-04 §連結 Google 帳號 第 8 條、§邊界情況「「沒有連結 Google 帳號，請再試一次」顯示著，使用者再點一次連結入口或離開這一頁」、§已確認決議 Q25；Scenario「再點連結入口時收起沒有連結的說明」（01-04-S74）、「離開再回來不再顯示沒有連結的說明」（01-04-S75）；`ui-design.md` §狀態管理。

#### Scenario: 再點連結入口時收起沒有連結的說明

- **WHEN** Google 區塊顯示「沒有連結 Google 帳號，請再試一次」，帳號有本地密碼的使用者再點一次「連結 Google 帳號」
- **THEN** 那句說明收起，區塊內展開現有密碼欄與「確認並前往 Google」「取消」

#### Scenario: 離開再回來不再顯示沒有連結的說明

- **WHEN** Google 區塊顯示「沒有連結 Google 帳號，請再試一次」，使用者從側欄前往儀表板，再從側欄使用者區回到個人設定
- **THEN** Google 區塊仍是「尚未連結」，沒有那句說明
- **AND** 在顯示說明時直接重新整理 `/account/profile`，那句說明同樣不再顯示

### Requirement: 連結 Google 成功取消待驗證的 Email 變更

從個人設定完成連結 Google 成功時，系統 SHALL 在同一件事裡取消這個帳號待驗證的 Email 變更；之後點那封驗證信的連結 MUST 顯示連結無法使用的面板、Email 沒有換掉。完成連結失敗時待驗證的變更 MUST 維持可用。

來源：規格 01-04 §換 Email 第 16 條、§卡控機制、Q48；Scenario 01-04-S125；`api-contract.md` §createGoogleLink（修改行為）。

#### Scenario: 連結 Google 取消待驗證的換 Email

- **WHEN** 使用者有一筆待驗證的 Email 變更，之後在這一頁連結 Google 帳號成功（`POST /api/v1/google-links` 回覆 `204`），重新登入前先點開那封驗證信的連結
- **THEN** `POST /api/v1/email-change-verifications` 回覆 `400 ACCOUNT_LINK_UNUSABLE`，顯示連結無法使用的面板，Email 沒有換掉

#### Scenario: 完成連結失敗時待驗證的變更還在

- **WHEN** 使用者有一筆待驗證的 Email 變更，完成連結回覆 `400 ACCOUNT_GOOGLE_LINK_FAILED`
- **THEN** `GET /api/v1/current-profile` 的 `data.pendingEmailChange` 仍是那一筆

### Requirement: 更換 Google 帳號前先在區塊內輸入現有密碼

已連結而且有本地密碼時，使用者點「更換 Google 帳號」SHALL 在區塊內展開「現有密碼」欄、說明「為了確認是你本人，更換前請輸入現有密碼」與「確認並前往 Google」「取消」兩個按鈕，「更換 Google 帳號」按鈕收起；此時 MUST NOT 送出任何請求或前往 Google。點「取消」SHALL 收起欄位，區塊回到連結的 Email 與「更換 Google 帳號」。

來源：規格 01-04 §連結 Google 帳號 第 11 條、§卡控機制「帳號已連結 Google 帳號、有本地密碼」、§已確認決議 Q54；Scenario「更換 Google 帳號前要先輸入現有密碼」（01-04-S136）、「取消更換前的密碼確認」（01-04-S144）、「英文介面的更換前確認」（01-04-S167）；`ui-design.md` §元件樹、§版面與控制項對照「展開的更換確認」。

#### Scenario: 更換 Google 帳號前要先輸入現有密碼

- **WHEN** 帳號已連結 Google 帳號、有本地密碼，使用者在個人設定頁點「更換 Google 帳號」
- **THEN** 區塊內展開標籤為「現有密碼」的密碼欄與說明「為了確認是你本人，更換前請輸入現有密碼」，下方有「確認並前往 Google」與「取消」兩個按鈕，「更換 Google 帳號」按鈕不再顯示
- **AND** 現有密碼欄空白時「確認並前往 Google」停用；沒有送出 `POST /api/v1/google-link-change-authorizations`，網址仍是 `/account/profile`

#### Scenario: 取消更換前的密碼確認

- **WHEN** 按下「更換 Google 帳號」後現有密碼欄已展開，使用者點「取消」
- **THEN** 現有密碼欄、說明與兩個按鈕都收起，區塊顯示連結的 Google 帳號 Email 與「更換 Google 帳號」
- **AND** 沒有送出 `POST /api/v1/google-link-change-authorizations`，網址仍是 `/account/profile`

#### Scenario: 英文介面的更換前確認

- **WHEN** 介面語言為英文，帳號已連結 Google 帳號、有本地密碼，使用者點 `Change Google account`
- **THEN** 欄位標籤是 `Current password`，說明是 `To confirm it's you, enter your current password before changing`，兩個按鈕是 `Confirm and continue to Google` 與 `Cancel`

### Requirement: 開始更換 Google 帳號

已登入、已連結 Google 而且有本地密碼的呼叫者送出 `POST /api/v1/google-link-change-authorizations`，且通過現有密碼的確認時，系統 SHALL 回 `200`，`data` 恰好含 `authorizationUrl`，網址的 `state` 以 `change.` 開頭，並設定 10 分鐘的 `__Host-ls_oidc`。帳號沒有連結 Google 或沒有本地密碼時 SHALL 回 `400 ACCOUNT_GOOGLE_CHANGE_FAILED`，不驗密碼、不計嘗試次數、不設 cookie。請求 MUST NOT 能指定別的帳號。

來源：規格 01-04 §連結 Google 帳號 第 11、12 條、§卡控機制、Q52、Q54；PRD §權限矩陣「01 帳號」`E (o)`；Scenario 01-04-S140；`api-contract.md` §createGoogleLinkChangeAuthorization。

#### Scenario: 開始更換回 Google 的授權網址

- **WHEN** 這個部署有設定 Google 登入，已連結 Google、有本地密碼的使用者帶著登入 cookie 與 `X-CSRF-Token` 送出 `POST /api/v1/google-link-change-authorizations`，body 為 `{"currentPassword": "<正確的現有密碼>"}`
- **THEN** 系統回覆 `200`，`data` 恰好含 `authorizationUrl` 一個欄位，網址指向 Google 的授權端點並帶 `state`、`nonce` 與 `code_challenge_method=S256`，`state` 以 `change.` 開頭
- **AND** 回應設定 `__Host-ls_oidc` cookie，`Max-Age` 為 600，登入的三個 cookie 沒有被改動

#### Scenario: 沒有本地密碼時繞過畫面要求更換被拒

- **WHEN** 帳號已連結 Google 帳號、沒有本地密碼，呼叫端不經過畫面送出 `POST /api/v1/google-link-change-authorizations`，body 為 `{"currentPassword": "anything"}`
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_CHANGE_FAILED"`，`data` 與 `errors` 為 `null`，沒有設定 `__Host-ls_oidc`
- **AND** 之後 `GET /api/v1/current-profile` 的 `data.googleLinked` 為 `true`、`data.googleEmail` 不變，這一段登入狀態的現有密碼嘗試次數沒有增加

#### Scenario: 還沒連結 Google 的帳號不能開始更換

- **WHEN** 有本地密碼、還沒連結 Google 的使用者以正確的現有密碼送出 `POST /api/v1/google-link-change-authorizations`
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_CHANGE_FAILED"`，沒有設定 `__Host-ls_oidc`

#### Scenario: 沒有設定 Google 時不能開始更換

- **WHEN** 這個部署沒有設定 Google 登入，已登入的使用者以正確的現有密碼送出 `POST /api/v1/google-link-change-authorizations`
- **THEN** 系統回覆 `409`，`code` 為 `"ACCOUNT_GOOGLE_UNAVAILABLE"`，沒有設定 `__Host-ls_oidc`

#### Scenario: 開始更換需要登入與 CSRF

- **WHEN** 沒有任何 cookie 的呼叫端送出 `POST /api/v1/google-link-change-authorizations`；另一次已登入的呼叫端帶著登入 cookie、不帶 `X-CSRF-Token` 送出同一個請求
- **THEN** 前者回覆 `401 AUTH_REQUIRED`，後者回覆 `403 CSRF_FAILED`，兩者都沒有設定 `__Host-ls_oidc`

#### Scenario: 編輯權限被關掉時不能更換 Google 帳號

- **WHEN** 角色權限設定把平台成員的 `account.profile.edit` 關掉，已連結 Google、有本地密碼的平台成員分別送出 `POST /api/v1/google-link-change-authorizations` 與 `POST /api/v1/google-link-changes`
- **THEN** 兩次都回覆 `403`，`code` 為 `"PERMISSION_DENIED"`，沒有設定 `__Host-ls_oidc`，帳號連結的 Google 帳號沒有變

#### Scenario: 開始更換的欄位驗證

- **WHEN** 已連結 Google、有本地密碼的使用者分別以 body `{}`、`{"currentPassword": null}`、`{"currentPassword": ""}`、1025 字元的 `currentPassword`、`{"currentPassword": "x", "userId": "<另一個帳號的 id>"}` 送出 `POST /api/v1/google-link-change-authorizations`
- **THEN** 五次都回覆 `422`，`code` 為 `"VALIDATION_FAILED"`，沒有設定 `__Host-ls_oidc`，回應不含送出的密碼

#### Scenario: 標記員能到達更換端點但回應不含任何答案

- **WHEN** 被指派為某個任務標記員的平台成員，帳號已連結 Google、有本地密碼，以正確的現有密碼送出 `POST /api/v1/google-link-change-authorizations`
- **THEN** 回應 `data` 恰好只有 `authorizationUrl`，回應 body 不含任何任務、資料集、標記、標準答案或測試集辨識資訊

### Requirement: 開始更換時驗證現有密碼

`POST /api/v1/google-link-change-authorizations` SHALL 以 body 的 `currentPassword` 驗證現有密碼，正確才建立更換流程。錯誤時 SHALL 回 `400 ACCOUNT_CURRENT_PASSWORD_INVALID`，畫面在欄位下方顯示「現有密碼錯誤」；這一段登入狀態被暫停時 SHALL 回 `429 ACCOUNT_REAUTH_LIMITED`，即使密碼正確也一樣；兩者都不設流程 cookie、停在確認步驟、連結不變。輸錯次數 SHALL 與改密碼、連結 Google、送出新 Email 合計。

來源：規格 01-04 §連結 Google 帳號 第 11 條、§密碼設定 第 11 條、§卡控機制「更換前輸入的現有密碼錯誤」、Q54；Scenario 01-04-S142、S143；`api-contract.md` §createGoogleLinkChangeAuthorization。

#### Scenario: 更換前現有密碼正確才前往 Google

- **WHEN** 更換的現有密碼欄已展開，使用者輸入正確的現有密碼，點「確認並前往 Google」
- **THEN** 只送出 1 次 `POST /api/v1/google-link-change-authorizations`，body 的 `currentPassword` 是剛輸入的值，回覆 `200` 並設定 `__Host-ls_oidc`
- **AND** 畫面顯示「正在前往 Google 驗證…」，欄位與兩個按鈕在離開頁面前維持停用，瀏覽器以整頁導覽前往 `data.authorizationUrl`

#### Scenario: 更換前現有密碼錯誤

- **WHEN** 按下「更換 Google 帳號」後現有密碼欄已展開，使用者輸入錯的現有密碼，點「確認並前往 Google」
- **THEN** `POST /api/v1/google-link-change-authorizations` 回覆 `400`，`code` 為 `"ACCOUNT_CURRENT_PASSWORD_INVALID"`，回應沒有設定 `__Host-ls_oidc`，`data` 為 `null`
- **AND** 欄位下方以 `role="alert"` 顯示「現有密碼錯誤」，已輸入的值保留，畫面沒有前往 Google，仍停在確認步驟
- **AND** `GET /api/v1/current-profile` 的 `data.googleEmail` 與 `data.hasPassword` 都和送出前相同

#### Scenario: 被擋下時更換 Google 帳號也擋

- **WHEN** 同一段登入狀態在改密碼輸錯現有密碼 6 次、在換 Email 輸錯 4 次，還不到 30 分鐘，使用者在更換 Google 帳號輸入正確的現有密碼並點「確認並前往 Google」
- **THEN** `POST /api/v1/google-link-change-authorizations` 回覆 `429`，`code` 為 `"ACCOUNT_REAUTH_LIMITED"`，回應沒有 `Retry-After` 標頭，也沒有設定 `__Host-ls_oidc`
- **AND** 欄位下方顯示「嘗試次數過多，請 30 分鐘後再試」，畫面沒有前往 Google

#### Scenario: 更換輸錯的次數算進合計

- **WHEN** 同一段登入狀態在更換 Google 帳號輸錯現有密碼 10 次，還不到 30 分鐘，使用者在改密碼輸入正確的現有密碼送出
- **THEN** 改密碼回覆 `429 ACCOUNT_REAUTH_LIMITED`；同一帳號另一段登入狀態以正確的現有密碼開始更換回覆 `200`

### Requirement: 更換 Google 帳號成功後保留本地密碼並讓所有裝置重新登入

`POST /api/v1/google-link-changes` 在更換流程成立、Google 驗證通過、新的 Google 帳號不是目前連結的那一個也沒連到別的帳號、呼叫者仍連結 Google 而且有本地密碼時，SHALL 在同一件事裡改連新的 Google 帳號並記下它的 Email、保留本地密碼、讓所有裝置（含這一台）的登入狀態失效，回 `204`、沒有 body，清掉三個登入 cookie 與流程 cookie。舊的 Google 帳號 MUST NOT 再登入這個帳號；新的 Google Email 與平台不同或未驗證 MUST NOT 影響結果；還沒用過的一次性連結 MUST 維持可用。

來源：規格 01-04 §連結 Google 帳號 第 10、13 條、§卡控機制、§邊界情況、Q53；Scenario 01-04-S146、S147、S148、S150、S163；`api-contract.md` §createGoogleLinkChange。

#### Scenario: 更換 Google 帳號後所有裝置重新登入

- **WHEN** 帳號已連結 Google 帳號甲、有本地密碼，使用者在裝置 A、B 都登入著，在 A 更換成 Google 帳號乙，Google 通過驗證後 `POST /api/v1/google-link-changes` 回覆 `204`
- **THEN** 回應沒有 body，清掉 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf` 與 `__Host-ls_oidc`
- **AND** A 原本的 cookie 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `401 AUTH_REQUIRED`
- **AND** A 的畫面以取代歷史紀錄的方式前往 `/account/login`，登入頁沒有錯誤橫幅，也沒有任何說明文字

#### Scenario: 更換 Google 帳號後新的能登入

- **WHEN** 帳號已從 Google 帳號甲更換成 Google 帳號乙，使用者以 Google 帳號乙完成 Google 登入
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，`data.user.id` 是這個帳號，畫面前往儀表板
- **AND** 之後 `GET /api/v1/current-profile` 的 `data.googleLinked` 為 `true`、`data.googleEmail` 為乙的 Email

#### Scenario: 更換 Google 帳號後本地密碼保留

- **WHEN** 帳號有本地密碼，已更換 Google 帳號成功
- **THEN** 以這個帳號的 Email 與原本的密碼送出 `POST /api/v1/sessions` 回覆 `201`
- **AND** 之後 `GET /api/v1/current-profile` 的 `data.hasPassword` 為 `true`

#### Scenario: 更換 Google 帳號不讓一次性連結失效

- **WHEN** 使用者申請了重設密碼信還沒用，之後在個人設定更換 Google 帳號成功，再用那封信的連結設定一組合規則的密碼
- **THEN** 開頁檢查回覆 `200`，設定回覆 `200`
- **AND** 之後以這個帳號的 Email 與新密碼登入回覆 `201`

#### Scenario: 更換時 Google 的 Email 不同或未驗證仍可更換

- **WHEN** 平台 Email 為 `amy@example.com` 的帳號已連結 Google 帳號甲、有本地密碼，要換成的 Google 帳號乙回報 Email 為 `amy.work@gmail.com` 且 `email_verified` 為 `false`，使用者完成更換
- **THEN** `POST /api/v1/google-link-changes` 回覆 `204`
- **AND** 以乙登入後 `GET /api/v1/current-profile` 的 `data.googleEmail` 為 `"amy.work@gmail.com"`

#### Scenario: 新的 Google Email 太長時只顯示已連結

- **WHEN** 要換成的 Google 帳號回報的 Email 正規化後超過 254 字，使用者完成更換並以那個 Google 帳號登入
- **THEN** `POST /api/v1/google-link-changes` 回覆 `204`，之後 `GET /api/v1/current-profile` 的 `data.googleLinked` 為 `true`、`data.googleEmail` 為 `null`

### Requirement: 更換 Google 帳號取消待驗證的 Email 變更

更換 Google 帳號成功時，系統 SHALL 在同一件事裡取消這個帳號待驗證的 Email 變更；之後點那封驗證信的連結 MUST 顯示連結無法使用的面板、Email 沒有換掉。更換沒有成功或選到目前連結的那一個時，待驗證的變更 MUST 維持可用。

來源：規格 01-04 §連結 Google 帳號 第 13 條、§換 Email 第 16 條、§卡控機制「有待驗證的 Email 變更時，使用者改密碼、第一次設密碼、重設密碼或連結或更換 Google 帳號成功」、Q48；Scenario「更換 Google 帳號取消待驗證的換 Email」（01-04-S149）；`api-contract.md` §createGoogleLinkChange Response。

#### Scenario: 更換 Google 帳號取消待驗證的換 Email

- **WHEN** 使用者有一筆待驗證的 Email 變更，之後在個人設定更換 Google 帳號成功（`POST /api/v1/google-link-changes` 回覆 `204`），重新登入前先點開那封驗證信的連結
- **THEN** `POST /api/v1/email-change-verifications` 回覆 `400 ACCOUNT_LINK_UNUSABLE`，顯示連結無法使用的面板，Email 沒有換掉

#### Scenario: 更換沒有成功時待驗證的變更還在

- **WHEN** 使用者有一筆待驗證的 Email 變更，完成更換分別回覆 `400 ACCOUNT_GOOGLE_CHANGE_FAILED` 與 `409 ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED`
- **THEN** 兩次之後 `GET /api/v1/current-profile` 的 `data.pendingEmailChange` 仍是那一筆

### Requirement: 更換成功後寄通知信到平台登入用的 Email

這個部署有設定寄信服務時，更換成功後系統 SHALL 寄一封通知信到這個帳號平台登入用的 Email（不寄到任何 Google 帳號），中英雙語、中文在前、附純文字版本、不放連結；內容只有主旨、更換時間（台北時間到分鐘、標「UTC+8」）與遮住一部分的新 Google Email、提醒三樣。沒有設定寄信服務時 SHALL 照常更換、不寄信；信寄不出去時更換 MUST 照樣生效、畫面與寄出時相同、MUST NOT 另外補寄。

來源：規格 01-04 §連結 Google 帳號 第 14 條、§卡控機制「這個部署沒有設定寄信服務時更換 Google 帳號」、§邊界情況「已設定寄信服務，但更換成功後通知信這一次寄不出去」、§已確認決議 Q55、Q56、Q59；規格 01-05 §這些改動要麼全部生效、要麼全部不生效 第 4 條；Scenario 01-04-S151、S152、S153；`api-contract.md` §createGoogleLinkChange 通知信內容。

#### Scenario: 更換 Google 帳號寄出通知信

- **WHEN** 這個部署有設定寄信服務，介面是英文，平台登入用的 Email 為 `amy@example.com` 的帳號在 UTC `2026-12-07T06:32:41Z` 更換成回報 Email 為 `new.name@gmail.com` 的 Google 帳號成功
- **THEN** 寄信佇列只多一封寄給 `amy@example.com` 的信，主旨為「你的 Label Suite 帳號已更換連結的 Google 帳號 / The Google account linked to your Label Suite account was changed」
- **AND** 純文字與 HTML 內文都依序含「你的 Label Suite 帳號在 2026-12-07 14:32（UTC+8）更換了連結的 Google 帳號，現在連結的是 new***@gmail.com。」「如果不是你本人操作，請立即重設密碼並聯絡系統管理員。」，之後是 `The Google account linked to your Label Suite account was changed at 2026-12-07 14:32 (UTC+8). It is now new***@gmail.com.` 與 `If this wasn't you, reset your password right away and contact your system administrator.`
- **AND** 信裡沒有任何網址或連結，也不含 `new.name@gmail.com` 原文

#### Scenario: 沒有寄信服務時仍可更換 Google 帳號

- **WHEN** 這個部署沒有設定寄信服務，帳號已連結 Google 帳號、有本地密碼，使用者完成更換
- **THEN** `POST /api/v1/google-link-changes` 回覆 `204`，帳號改連結新的 Google 帳號，所有裝置的登入狀態都失效
- **AND** 沒有任何信排進寄信佇列

#### Scenario: 通知信寄不出去時更換照樣生效

- **WHEN** 這個部署有設定寄信服務，但這一次通知信排不進寄信佇列，使用者完成更換
- **THEN** `POST /api/v1/google-link-changes` 仍回覆 `204`，帳號改連結新的 Google 帳號，以舊的 Google 帳號登入這個帳號回覆 `401 ACCOUNT_GOOGLE_REJECTED`，所有裝置的登入狀態都失效
- **AND** 這次更換的稽核紀錄照樣寫下，之後沒有再次排入這封通知信

### Requirement: 選到目前連結的 Google 帳號時當作沒有更換

完成更換時 Google 驗證通過的就是目前連結的那一個 Google 帳號，系統 SHALL 回 `409 ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED`、只清流程 cookie，連結、本地密碼、登入狀態與待驗證的 Email 變更都 MUST 不變，不寄信、不寫稽核紀錄。畫面 SHALL 回到個人設定，在 Google 區塊最上方以提示橫幅（不是錯誤橫幅）顯示「沒有更換 Google 帳號，你選的是目前連結的帳號」。

來源：規格 01-04 §連結 Google 帳號 第 15 條、§卡控機制「更換時選的是目前連結的那一個 Google 帳號」、§已確認決議 Q58；Scenario「選了目前連結的 Google 帳號」（01-04-S154）、「英文介面選了目前連結的 Google 帳號」（01-04-S155）；`api-contract.md` §createGoogleLinkChange 錯誤 409、§回程頁的分流。

#### Scenario: 選了目前連結的 Google 帳號

- **WHEN** 帳號已連結 Google 帳號甲、有本地密碼，使用者在裝置 A、B 都登入著，在 A 按「更換 Google 帳號」並在 Google 那一側選 Google 帳號甲通過驗證
- **THEN** `POST /api/v1/google-link-changes` 回覆 `409`，`code` 為 `"ACCOUNT_GOOGLE_ACCOUNT_UNCHANGED"`，`data` 為 `null`，回應只清掉 `__Host-ls_oidc`
- **AND** 畫面以取代歷史紀錄的方式回到 `/account/profile`，Google 區塊最上方以 `role="status"` 的提示橫幅顯示「沒有更換 Google 帳號，你選的是目前連結的帳號」，區塊仍顯示甲的 Email
- **AND** A 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `200`；沒有寫任何連結或更換的稽核紀錄，沒有信排進寄信佇列

#### Scenario: 英文介面選了目前連結的 Google 帳號

- **WHEN** 介面是英文，帳號已連結 Google 帳號甲，使用者按「更換 Google 帳號」並在 Google 那一側選 Google 帳號甲通過驗證
- **THEN** Google 區塊最上方的提示橫幅顯示 `Your Google account was not changed. You chose the account that's already linked.`

### Requirement: 更換失敗一律同一個回應且什麼都不改

完成更換沒有成功時（流程不成立或不是更換用途、綁定的不是呼叫者這一段登入狀態、Google 驗證不通過、新的 Google 帳號已連到別的帳號、呼叫者已沒有連結或沒有本地密碼），系統 SHALL 一律回 `400 ACCOUNT_GOOGLE_CHANGE_FAILED`、同一句 `message`，只清流程 cookie；兩個帳號與所有登入狀態 MUST 不變，回應 MUST NOT 說明原因或透露那個 Google 帳號屬於誰。畫面 SHALL 回到個人設定並以錯誤橫幅顯示「沒有更換 Google 帳號，請再試一次」。

來源：規格 01-04 §連結 Google 帳號 第 16 條、§卡控機制、Q58；Scenario 01-04-S157、S158；`api-contract.md` §createGoogleLinkChange 錯誤。

#### Scenario: 更換時 Google 驗證不通過

- **WHEN** 帳號已連結 Google 帳號甲、有本地密碼，使用者按「更換 Google 帳號」，Google 帶著 `code` 與以 `change.` 開頭的 `state` 回到回程頁，但授權碼換不到有效的身分
- **THEN** `POST /api/v1/google-link-changes` 回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_CHANGE_FAILED"`，回應只清掉 `__Host-ls_oidc`
- **AND** 畫面以取代歷史紀錄的方式回到 `/account/profile`，Google 區塊最上方以 `role="alert"` 的錯誤橫幅顯示「沒有更換 Google 帳號，請再試一次」，與在 Google 那一側取消時是同一句；區塊仍顯示甲的 Email

#### Scenario: 更換時新的 Google 帳號已連在另一個帳號

- **WHEN** 帳號甲已連結 Google 帳號 G1、有本地密碼，要換成的 Google 帳號 G2 已連結到帳號乙，甲在裝置 A、B 都登入著，甲按「更換 Google 帳號」並在 Google 那一側用 G2 通過驗證
- **THEN** `POST /api/v1/google-link-changes` 回覆 `400 ACCOUNT_GOOGLE_CHANGE_FAILED`，回應 body 不含帳號乙的姓名、Email 或識別碼
- **AND** 甲回到 `/account/profile`，Google 區塊最上方顯示「沒有更換 Google 帳號，請再試一次」；甲仍連結 G1、仍有本地密碼，乙仍連結 G2，甲的 A、B 與乙的登入狀態都仍可通行

#### Scenario: 完成更換被拒時登入狀態不變

- **WHEN** 使用者在裝置 A、B 都登入著，在 A 完成更換時 `POST /api/v1/google-link-changes` 回覆 `400`
- **THEN** 回應只清掉 `__Host-ls_oidc`，沒有清掉三個登入 cookie
- **AND** A 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `200`，以原本的 Google 帳號與本地密碼都仍可登入

#### Scenario: 各種更換失敗的回應相同

- **WHEN** 分別以沒有流程 cookie、竄改簽章的流程 cookie、過期的流程 cookie、登入用途的流程 cookie、連結用途的流程 cookie、`state` 與流程 cookie 不同、另一段登入狀態開始的流程 cookie、Google 驗證不通過、新的 Google 帳號已連到別的帳號、帳號在開始之後已沒有本地密碼送出 `POST /api/v1/google-link-changes`，取得十個回應
- **THEN** 十個回應都是 `400`，`code` 與 `message` 都相同，`data` 與 `errors` 為 `null`，都只清掉 `__Host-ls_oidc`，帳號的連結與本地密碼都沒有變

#### Scenario: 完成更換需要登入、CSRF 與合格的欄位

- **WHEN** 沒有任何 cookie 的呼叫端送出 `POST /api/v1/google-link-changes`；另一次已登入的呼叫端不帶 `X-CSRF-Token` 送出；再一次以缺 `code`、空 `state`、超過 512 字元的 `state` 或多一個未宣告的欄位送出
- **THEN** 依序回覆 `401 AUTH_REQUIRED`、`403 CSRF_FAILED` 與 `422 VALIDATION_FAILED`，三種都沒有清掉任何 cookie，帳號連結的 Google 帳號沒有變

#### Scenario: 更換時帳號剛被改過、停用或刪除

- **WHEN** 完成更換通過授權、讀到帳號之後、寫入之前，同一個帳號分別被另一筆改動先寫入（同一帳號在另一台改了密碼）、被系統管理員停用、被系統管理員停用後刪除
- **THEN** 三次 `POST /api/v1/google-link-changes` 都回覆 `409`，`code` 為 `"ACCOUNT_UPDATE_CONFLICT"`，`data` 為 `null`，只清掉 `__Host-ls_oidc`
- **AND** 三次都沒有改寫帳號的 Google 連結、本地密碼與登入狀態，沒有寫 `user.google_changed`，沒有信排進寄信佇列；已刪除的帳號仍沒有 Google 連結、Google Email 與任何未撤銷的登入狀態
- **AND** 第一種情況畫面以取代歷史紀錄的方式回到 `/account/profile`，Google 區塊最上方顯示「平台暫時沒有回應，請稍後再試。」與追蹤碼

### Requirement: 在 Google 那一側取消更換時回到個人設定

Google 帶著 `error`、或沒有帶 `code` 回到回程頁，且 `state` 以 `change.` 開頭時，畫面 SHALL 不送出任何完成請求，以取代歷史紀錄的方式回到 `/account/profile`，在 Google 區塊最上方以錯誤橫幅顯示「沒有更換 Google 帳號，請再試一次」；連結與登入狀態不變。

來源：規格 01-04 §連結 Google 帳號 第 16 條、§已確認決議 Q58；Scenario「更換時在 Google 那一側取消」（01-04-S156）、「英文介面的更換失敗說明」（01-04-S159）、「更換失敗不影響登入狀態」（01-04-S160）；`api-contract.md` §回程頁的分流。

#### Scenario: 更換時在 Google 那一側取消

- **WHEN** 帳號已連結 Google 帳號甲、有本地密碼，使用者按「更換 Google 帳號」，在 Google 那一側取消，Google 帶著 `error=access_denied` 與以 `change.` 開頭的 `state` 回到 `/account/google/callback`
- **THEN** 沒有送出 `POST /api/v1/google-link-changes`、`POST /api/v1/google-links` 或 `POST /api/v1/google-sessions`
- **AND** 網址變成 `/account/profile`，Google 區塊仍顯示甲的 Email，並在區塊最上方以錯誤橫幅顯示「沒有更換 Google 帳號，請再試一次」
- **AND** 之後以 Google 帳號甲登入回覆 `201`

#### Scenario: 英文介面的更換失敗說明

- **WHEN** 介面語言為英文，使用者更換時在 Google 那一側取消後回到個人設定
- **THEN** Google 區塊最上方的錯誤橫幅顯示 `Your Google account was not changed. Please try again.`

#### Scenario: 更換失敗不影響登入狀態

- **WHEN** 使用者在裝置 A、B 都登入著，在 A 更換 Google 帳號時在 Google 那一側取消
- **THEN** A 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `200`，沒有人被要求重新登入

### Requirement: 沒有更換的說明只顯示一次

「沒有更換 Google 帳號，請再試一次」與「沒有更換 Google 帳號，你選的是目前連結的帳號」兩種橫幅 SHALL 一次只顯示一種，並在使用者再點一次「更換 Google 帳號」時收起；離開個人設定頁再回來、或重新整理時 MUST NOT 再顯示。

來源：規格 01-04 §連結 Google 帳號 第 15、16 條下的說明、第 8 條；Scenario「再點更換入口時收起沒有更換的說明」（01-04-S161）、「離開再回來不再顯示沒有更換的說明」（01-04-S162）；`ui-design.md` §橫幅規則。

#### Scenario: 再點更換入口時收起沒有更換的說明

- **WHEN** Google 區塊最上方顯示「沒有更換 Google 帳號，請再試一次」，使用者再點一次「更換 Google 帳號」
- **THEN** 那句說明收起，區塊內展開現有密碼欄與「確認並前往 Google」「取消」

#### Scenario: 離開再回來不再顯示沒有更換的說明

- **WHEN** Google 區塊最上方顯示「沒有更換 Google 帳號，你選的是目前連結的帳號」，使用者從側欄前往儀表板，再從側欄使用者區回到個人設定
- **THEN** Google 區塊沒有那句說明
- **AND** 在顯示說明時直接重新整理 `/account/profile`，那句說明同樣不再顯示

### Requirement: 連結、更換與登入的 Google 流程不能互相通用

從個人設定開始的更換流程 SHALL 只能用來完成更換：拿它的流程 cookie 與 `state` 完成連結時 SHALL 回 `400 ACCOUNT_GOOGLE_LINK_FAILED`；拿連結或登入的流程完成更換時 SHALL 回 `400 ACCOUNT_GOOGLE_CHANGE_FAILED`。兩種情況都只清流程 cookie，帳號的連結與本地密碼都不變。

來源：規格 01-04 §連結 Google 帳號 第 2、11、16 條；`api-contract.md` §共用約定 `state` 的形狀、§createGoogleLink（修改行為）Request；`system-design.md` §技術決定 D1。

#### Scenario: 更換用途的流程不能拿來完成連結

- **WHEN** 已連結 Google、有本地密碼的使用者開始更換取得流程 cookie 與以 `change.` 開頭的 `state`，呼叫端以同一組 cookie、`state` 與 Google 回傳的 `code` 送出 `POST /api/v1/google-links`
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_LINK_FAILED"`，回應只清掉 `__Host-ls_oidc`，帳號連結的 Google 帳號與本地密碼都沒有變

#### Scenario: 連結用途的流程不能拿來完成更換

- **WHEN** 已登入的使用者以連結流程的流程 cookie 與以 `link.` 開頭的 `state` 送出 `POST /api/v1/google-link-changes`
- **THEN** 系統回覆 `400`，`code` 為 `"ACCOUNT_GOOGLE_CHANGE_FAILED"`，回應只清掉 `__Host-ls_oidc`

### Requirement: 連結與更換成功各寫一筆稽核紀錄

從個人設定第一次連結成功時 SHALL 寫一筆動作為 `user.google_linked`、更換成功時 SHALL 寫一筆 `user.google_changed` 的稽核紀錄，與業務異動同進同退：操作者與對象都是這個帳號、時間是完成的時刻、之前與之後連結的 Google Email（第一次連結或平台沒記下目前的 Email 時「之前」為空；「之後」一定有值）。兩個 Email 都 MUST 標為個資。沒有成功、選到目前連結的那一個、現有密碼錯誤或被擋下 MUST NOT 寫。

來源：規格 01-04 §連結 Google 帳號 第 17 條、§資料欄位「Google 帳號的連結紀錄」、§卡控機制「第一次連結（含登入時的自動連結）或更換 Google 帳號成功」、§邊界情況「平台還沒記下目前連結的 Google 帳號 Email 時更換成功」、§已確認決議 Q57；規格 06-02 §稽核事件與保存期限 第 4、6 條；Scenario 01-04-S164、S165、S166、S171；`api-contract.md` §共用約定 稽核紀錄。

#### Scenario: 第一次連結 Google 帳號寫稽核紀錄

- **WHEN** 帳號還沒連結 Google 帳號，使用者在個人設定連結回報 Email 為 `amy.work@gmail.com` 的 Google 帳號成功
- **THEN** 稽核紀錄恰好多一筆：動作 `user.google_linked`、操作者是這個帳號與它當下的系統角色、對象類型 `user` 與這個帳號的 id、時間等於完成連結的時刻
- **AND** 之前的 Google 帳號 Email 為空，之後為 `amy.work@gmail.com`，兩者都標為個資

#### Scenario: 更換 Google 帳號寫稽核紀錄

- **WHEN** 帳號已連結 Google 帳號甲（平台記下的 Email 為 `old.name@gmail.com`），使用者在個人設定更換成回報 Email 為 `new.name@gmail.com` 的 Google 帳號乙成功
- **THEN** 稽核紀錄恰好多一筆：動作 `user.google_changed`、操作者與對象都是這個帳號、時間等於完成更換的時刻
- **AND** 之前的 Google 帳號 Email 為 `old.name@gmail.com`，之後為 `new.name@gmail.com`，兩者都標為個資

#### Scenario: 還沒記下 Google 帳號 Email 時更換的稽核紀錄

- **WHEN** 帳號已連結 Google 帳號、有本地密碼，`GET /api/v1/current-profile` 的 `data.googleEmail` 為 `null`，使用者更換成回報 Email 為 `new.name@gmail.com` 的 Google 帳號乙成功
- **THEN** 留下一筆 `user.google_changed`：之前的 Google 帳號 Email 為空，之後為 `new.name@gmail.com`

#### Scenario: 兩個 Google 帳號回報相同 Email 時更換仍寫紀錄

- **WHEN** 帳號連結的 Google 帳號甲記下的 Email 為 `amy@example.com`，使用者更換成同樣回報 `amy@example.com`、但不是同一個 Google 帳號的乙成功
- **THEN** 仍留下一筆 `user.google_changed`，之前與之後的 Google 帳號 Email 都是 `amy@example.com`

#### Scenario: 連結或更換沒有成功時不寫稽核紀錄

- **WHEN** 帳號已連結 Google 帳號、有本地密碼，使用者分別在更換時於 Google 那一側取消、更換時現有密碼錯誤、更換時被擋下、更換時 Google 驗證不通過、更換時新的 Google 帳號已連在另一個帳號、更換時選了目前連結的那一個，另一個還沒連結的帳號連結時 Google 驗證不通過
- **THEN** 七次之後動作為 `user.google_linked` 或 `user.google_changed` 的稽核紀錄筆數都和開始前相同

#### Scenario: 稽核紀錄寫不進去時更換整件事不生效

- **WHEN** 使用者完成更換時，這筆 `user.google_changed` 寫不進去
- **THEN** `POST /api/v1/google-link-changes` 回覆 `500 INTERNAL_ERROR`，帳號仍連結原本的 Google 帳號，所有登入狀態與待驗證的 Email 變更都不變，沒有信排進寄信佇列

### Requirement: 連結與更換的稽核紀錄不在任何畫面或端點出現

`user.google_linked` 與 `user.google_changed` 兩種紀錄 SHALL 只存下：使用者管理的異動紀錄 MUST NOT 列出它們，個人設定與任何端點的回應 MUST NOT 含它們的內容。這些紀錄的保存、個資在 13 個月後的清除、帳號刪除時的當下清除 SHALL 依共用稽核紀錄的規則。

來源：規格 01-04 §資料欄位「Google 帳號的連結紀錄」、§連結 Google 帳號 第 17 條、§已確認決議 Q57；規格 06-01 §異動紀錄；規格 06-02 §稽核事件與保存期限 第 4、6 條；Scenario「使用者管理的異動紀錄不顯示連結與更換」（01-04-S168）、「個人設定不顯示連結與更換的紀錄」（01-04-S169）。

#### Scenario: 使用者管理的異動紀錄不顯示連結與更換

- **WHEN** 使用者在個人設定第一次連結、之後更換 Google 帳號都成功，兩筆稽核紀錄已寫下，系統管理員送出 `GET /api/v1/users/{這個帳號的 id}/account-changes`
- **THEN** 回應的每一筆 `action` 都不是連結或更換，回應 body 不含 `google_linked`、`google_changed` 與兩個 Google 帳號的 Email
- **AND** 系統管理員在使用者管理開啟這個帳號的異動紀錄，畫面看不到連結或更換 Google 帳號的紀錄

#### Scenario: 個人設定不顯示連結與更換的紀錄

- **WHEN** 使用者連結再更換 Google 帳號成功、稽核紀錄已寫下，重新登入後開啟個人設定頁
- **THEN** `GET /api/v1/current-profile` 的 `data` 仍恰好是十個欄位，`data.googleEmail` 是目前連結的 Google 帳號 Email，回應不含之前的 Google 帳號 Email
- **AND** 頁面上沒有任何連結或更換的紀錄，Google 區塊只顯示目前連結的 Google 帳號 Email

#### Scenario: 帳號刪除時連結與更換紀錄的 Email 一併清除

- **WHEN** 帳號 B 有一筆 `user.google_linked` 與一筆 `user.google_changed`，系統管理員停用後刪除 B
- **THEN** 兩筆紀錄仍在，但其中之前與之後的 Google 帳號 Email 都已清除；其他帳號的連結與更換紀錄不變

### Requirement: 鎖住時連結 Google 區塊只留標題與目前的值

「編輯個人資料與密碼」被關掉（`canEdit` 為 `false`）時，連結 Google 帳號區塊 SHALL 只顯示標題與目前的值：已連結時是「已連結」與記下的 Google 帳號 Email（沒記下時只有「已連結」），還沒連結時是「尚未連結」。區塊 MUST NOT 顯示「連結 Google 帳號」「更換 Google 帳號」、連結的後果說明、「目前不提供解除連結。」或「設定密碼後才能更換 Google 帳號」。這個部署沒有設定 Google 登入時，整個區塊照舊不顯示。

來源：規格 01-04 §權限設定收窄這一頁時 第 7、8 條、Q62、Q66；Ready gate 核可的 artifact（#1004）；`clarification.md` U2；Scenario 01-04-S182、S203 的連結 Google 帳號部分。

#### Scenario: 鎖住時已連結的 Google 區塊只顯示目前的值

- **WHEN** 帳號已連結 Google（`googleEmail` 為 `ming.chen@gmail.com`）、有本地密碼，`account.profile.edit` 被關掉，使用者查看連結 Google 帳號區塊
- **THEN** 區塊只有標題「連結 Google 帳號」、「已連結」與 `ming.chen@gmail.com`
- **AND** 區塊裡沒有任何按鈕，沒有「更換 Google 帳號」，也沒有「目前不提供解除連結。」

#### Scenario: 鎖住時還沒連結的 Google 區塊只顯示尚未連結

- **WHEN** 帳號還沒連結 Google，`account.profile.edit` 被關掉，使用者查看連結 Google 帳號區塊
- **THEN** 區塊只有標題「連結 Google 帳號」與「尚未連結」，沒有「連結 Google 帳號」按鈕，也沒有連結的後果說明

### Requirement: 前往 Google 時編輯權限被關掉，回到鎖住的個人設定

使用者已經前往 Google 連結或更換帳號，回到平台時「編輯個人資料與密碼」已被關掉：完成連結或更換的請求 SHALL 被拒絕，連結的 Google 帳號、本地密碼與登入狀態都不變；回程頁 SHALL 以取代歷史紀錄的方式回到 `/account/profile`，MUST NOT 帶連結或更換沒有成功的說明，個人設定頁顯示鎖住的樣子。

來源：規格 01-04 §權限設定收窄這一頁時 第 10 條、§邊界情況「連結或更換 Google 帳號時已經前往 Google…」、Q63；`clarification.md` 待決 6；Scenario 01-04-S198。

#### Scenario: 前往 Google 時編輯權限被關掉

- **WHEN** 帳號還沒連結 Google，使用者確認現有密碼後已前往 Google，這時 `account.profile.edit` 被關掉，他在 Google 那一側通過驗證回到 `/account/google/callback`
- **THEN** `POST /api/v1/google-links` 回覆 `403 PERMISSION_DENIED`；帳號仍未連結 Google，本地密碼與所有登入狀態都不變
- **AND** 網址以取代歷史紀錄的方式變成 `/account/profile`，頁面是鎖住的樣子，Google 區塊顯示「尚未連結」；畫面上沒有「沒有連結 Google 帳號，請再試一次」或其他說明

#### Scenario: 前往 Google 更換時編輯權限被關掉

- **WHEN** 已連結 Google、有本地密碼的使用者確認現有密碼後前往 Google 更換，這時 `account.profile.edit` 被關掉，他在 Google 那一側選了另一個帳號並通過驗證
- **THEN** `POST /api/v1/google-link-changes` 回覆 `403 PERMISSION_DENIED`，連結的 Google 帳號沒有變
- **AND** 回到 `/account/profile`，頁面是鎖住的樣子；畫面上沒有「沒有更換 Google 帳號，請再試一次」或其他說明
