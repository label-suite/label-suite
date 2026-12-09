# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
