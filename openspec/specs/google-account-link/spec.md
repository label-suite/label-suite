# google-account-link Specification

## Purpose

定義已登入者從個人設定把自己的帳號連結 Google 帳號的可觀察行為：區塊顯示的連結狀態與 Google Email、有本地密碼時連結前先確認現有密碼、開始與完成連結、各種失敗一律同一個回應與同一句說明、成功後清掉本地密碼並讓所有裝置重新登入，以及這一版不提供解除連結。

## Requirements

### Requirement: 連結 Google 區塊顯示目前的連結狀態

連結 Google 帳號區塊 SHALL 顯示帳號現在有沒有連結：還沒連結時顯示「尚未連結」、連結的後果說明與「連結 Google 帳號」按鈕；已連結時顯示「已連結」與連結的 Google 帳號 Email，平台還沒記下那個 Email 時只顯示「已連結」。區塊 MUST NOT 有解除連結的控制項，已連結時也沒有連結按鈕。

來源：規格 01-04 §連結 Google 帳號 第 1、2、5、6 條與說明、§卡控機制「使用者想解除 Google 帳號的連結」、§邊界情況「已連結 Google 帳號，但平台還沒有記下那個 Google 帳號的 Email」、§已確認決議 Q28；Scenario「沒有解除連結的入口」（01-04-S64）、「還沒記下 Google 帳號的 Email 時只顯示已連結」（01-04-S72）；`api-contract.md` §getCurrentProfile `googleLinked`、`googleEmail`。

#### Scenario: 還沒連結時顯示連結入口

- **WHEN** 這個部署有設定 Google 登入，還沒連結 Google 的使用者查看連結 Google 帳號區塊
- **THEN** 區塊顯示「尚未連結」與「連結之後，所有裝置都要重新登入，而且本地密碼會被清掉——之後只能用 Google 登入，除非你回到「密碼設定」重新設一組。」，有一個「連結 Google 帳號」按鈕

#### Scenario: 沒有解除連結的入口

- **WHEN** 帳號已連結 Google 帳號，`GET /api/v1/current-profile` 回覆 `data.googleLinked` 為 `true`、`data.googleEmail` 為 `"ming.chen@gmail.com"`，使用者查看這個區塊
- **THEN** 區塊顯示「已連結」與 `ming.chen@gmail.com`，以及「目前不提供解除連結。」
- **AND** 區塊沒有解除連結的控制項，也沒有「連結 Google 帳號」按鈕

#### Scenario: 還沒記下 Google 帳號的 Email 時只顯示已連結

- **WHEN** 帳號已連結 Google 帳號，`data.googleLinked` 為 `true`、`data.googleEmail` 為 `null`，使用者查看連結 Google 帳號區塊
- **THEN** 區塊只顯示「已連結」，沒有任何 Email，也沒有空白列或「無資料」字樣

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

`POST /api/v1/google-links` 在流程與呼叫者這一段登入狀態相符、Google 驗證通過、那個 Google 帳號沒有連到別的帳號時，SHALL 把它連到呼叫者並記下它的 Email、清掉本地密碼、讓這個帳號所有裝置（含這一台）的登入狀態失效，回 `204`、沒有 body，清掉這一台的登入 cookie 與流程 cookie。Google 的 Email 與平台不同或未驗證 MUST NOT 影響結果；還沒用過的一次性連結 MUST 維持可用。

來源：規格 01-04 §連結 Google 帳號 第 3、4、10 條、§卡控機制、§已確認決議 Q27、Q29、Q33；Scenario「連結 Google 帳號後所有裝置重新登入」（01-04-S63）、「Google 的 Email 不同或未驗證仍可連結」（01-04-S70）、「連結 Google 成功後這一台回到登入頁」（01-04-S77）、「連結 Google 不讓一次性連結失效」（01-04-S88）；`api-contract.md` §createGoogleLink。

#### Scenario: 連結 Google 帳號後所有裝置重新登入

- **WHEN** 有本地密碼的使用者在裝置 A、B 都登入著，在 A 從個人設定連結 Google 帳號，Google 通過驗證後 `POST /api/v1/google-links` 回覆 `204`
- **THEN** 回應沒有 body，清掉 `__Host-ls_at`、`__Host-ls_rt`、`__Host-ls_csrf` 與 `__Host-ls_oidc`
- **AND** A 原本的 cookie 與 B 下一次送出 `GET /api/v1/current-session` 都回覆 `401 AUTH_REQUIRED`
- **AND** 以這個帳號的 Email 與原本的密碼登入回覆 `401 ACCOUNT_INVALID_CREDENTIALS`，以剛連結的 Google 帳號登入回覆 `201`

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
