# account-profile Specification

## Purpose

定義已登入者在個人設定頁維護自己帳號的可觀察行為：頁面的區塊與進出、個人資料（姓名、聯絡方式、遮住一部分的唯讀 Email）的讀取與儲存、偏好設定與語言切換、不同螢幕寬度與平台沒有回應時的呈現；只能讀寫呼叫者自己的帳號。

## Requirements

### Requirement: 個人設定頁依序顯示區塊

「檢視個人設定頁」開著的已登入者開啟 `/account/profile` 時，畫面 SHALL 在登入後外殼內顯示主標題「個人設定」、副標題「管理你的個人資料與帳號安全」，並依序顯示個人資料、偏好設定、密碼設定、通知設定、連結 Google 帳號五個區塊。這個部署沒有設定 Google 登入時 MUST NOT 顯示「連結 Google 帳號」區塊，只有前四個。權限設定沒有收窄這一頁時，平台成員、系統管理員與 Seeder 管理員看到的區塊與控制項 MUST 相同。

來源：規格 01-04 §頁面的內容 摘要句與第 1–3 條、§權限設定收窄這一頁時、§卡控機制「這個部署沒有設定 Google 登入」、§已確認決議 Q26；Scenario「頁面依序顯示五個區塊」（01-04-S01）、「沒有設定 Google 登入時不顯示連結區塊」（01-04-S68）；PRD §權限矩陣「01 帳號」。

#### Scenario: 頁面依序顯示五個區塊

- **WHEN** 這個部署有設定 Google 登入，介面語言為繁體中文，已登入的平台成員開啟 `/account/profile`
- **THEN** 頁面只有一個 `h1`，文字為「個人設定」，副標題為「管理你的個人資料與帳號安全」
- **AND** 五個區塊的標題依序是「個人資料」「偏好設定」「密碼設定」「通知設定」「連結 Google 帳號」

#### Scenario: 沒有設定 Google 登入時不顯示連結區塊

- **WHEN** 這個部署沒有設定 Google 登入（`GET /api/v1/auth-options` 的 `data.googleEnabled` 為 `false`），已登入的使用者開啟 `/account/profile`
- **THEN** 頁面依序只有「個人資料」「偏好設定」「密碼設定」「通知設定」四個區塊，畫面上找不到「連結 Google 帳號」區塊與連結 Google 的按鈕

#### Scenario: 三種系統角色看到同一個頁面

- **WHEN** 這個部署有設定 Google 登入，權限設定為初始狀態，平台成員、系統管理員、Seeder 管理員分別開啟 `/account/profile`
- **THEN** 三者看到的區塊標題、欄位與按鈕的名稱與數量都相同

### Requirement: 未登入的人開個人設定頁被帶到登入頁

沒有可通行登入狀態的人開啟 `/account/profile` 時，畫面 SHALL 以取代歷史紀錄的方式前往 `/account/login`；個人設定的讀取端點在沒有可通行登入狀態時 SHALL 回 `401 AUTH_REQUIRED`，`data` 與 `errors` 為 `null`。

來源：規格 01-04 §頁面的內容 第 4 條、§卡控機制「未登入的人開這一頁」；Scenario「未登入的人被帶到登入頁」（01-04-S02）；`api-contract.md` §getCurrentProfile 錯誤。

#### Scenario: 未登入的人被帶到登入頁

- **WHEN** 沒有登入 cookie 的訪客直接開啟 `/account/profile`
- **THEN** 網址變成 `/account/login`，沒有 query string，瀏覽器上一頁不會回到 `/account/profile`
- **AND** 畫面沒有出現任何個人設定的區塊

#### Scenario: 未登入讀取個人資料回 401

- **WHEN** 沒有任何 cookie 的呼叫端送出 `GET /api/v1/current-profile`
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，`data` 與 `errors` 為 `null`

### Requirement: 資料載入中顯示五個區塊的骨架

個人設定頁的資料還沒回來時，畫面 SHALL 顯示各區塊的灰色佔位骨架，資料到了才換成內容；骨架期間 MUST NOT 出現空白的輸入欄位或任何帳號資料。部署能力還沒回來時連結 Google 區塊同樣顯示骨架。

來源：規格 01-04 §邊界情況「開這一頁、資料還沒載好」；Scenario「資料載入中顯示骨架」（01-04-S03）；`ui-design.md` §畫面狀態。

#### Scenario: 資料載入中顯示骨架

- **WHEN** 已登入的使用者開啟 `/account/profile`，`GET /api/v1/current-profile`、`GET /api/v1/notification-preferences` 與 `GET /api/v1/auth-options` 都還沒回應
- **THEN** 頁面容器標示為忙碌中，顯示五個區塊的灰色佔位骨架
- **AND** 畫面沒有任何可輸入的姓名、聯絡方式或密碼欄位，也沒有任何名稱或 Email

### Requirement: 個人資料只回本人可見且遮蔽過的欄位

`GET /api/v1/current-profile` SHALL 回 `200`，`data` 恰好含 `name`、`contactInfo`、`maskedEmail`、`hasPassword`、`googleLinked`、`googleEmail`、`pendingEmailChange`、`emailChangeAvailable`、`avatarUrl`、`canEdit` 十個欄位，內容都屬於呼叫者自己的帳號。回應 MUST NOT 含目前的完整 Email、密碼雜湊、Google 帳號的內部識別、憑證版本、系統角色、帳號狀態、換 Email 連結的權杖、雜湊或到期時間，或任何帳號、登入狀態識別碼。三種系統角色讀到的欄位相同。`avatarUrl` 為本人當前私有版本的相對網址，無自訂圖或舊資料無法辨認時為 JSON null。

來源：規格 01-04 §個人資料 第 1 條、§換 Email 第 10、14 條、§資料欄位、§資料欄位 的註「這一頁不顯示也不編輯系統角色、帳號狀態」、Q46；PRD §權限矩陣「01 帳號」`R (o)`；`api-contract.md` §getCurrentProfile Response、§欄位遮蔽；本 change `api-contract.md` §getCurrentProfile（`canEdit`）；security-agent-rules S4。

#### Scenario: 個人資料的回應只含六個欄位

- **WHEN** Email 為 `ms.chen@gmail.com`、姓名「陳小明」、聯絡方式為空、有本地密碼、沒有自訂頭像、沒有連結 Google、沒有待驗證的 Email 變更的平台成員，在有設定寄信服務、權限設定為初始狀態的部署送出 `GET /api/v1/current-profile`
- **THEN** 系統回覆 `200`，`data` 恰好是 `{"name": "陳小明", "contactInfo": "", "maskedEmail": "ms.***@gmail.com", "hasPassword": true, "googleLinked": false, "googleEmail": null, "pendingEmailChange": null, "emailChangeAvailable": true, "avatarUrl": null, "canEdit": true}`
- **AND** 回應 body 序列化後不含 `ms.chen@gmail.com`，也沒有 `email`、`hashedPassword`、`googleSubject`、`credentialVersion`、`role`、`isActive`、`isSeeder`、`id` 任何一個頂層鍵

#### Scenario: Email 遮住本地部分

- **WHEN** 帳號 Email 分別為 `ms.chen@gmail.com`、`abcd@example.org`、`abc@example.org`、`a@example.org`，各自送出 `GET /api/v1/current-profile`
- **THEN** `data.maskedEmail` 依序是 `ms.***@gmail.com`、`abc***@example.org`、`a***@example.org`、`a***@example.org`

#### Scenario: 系統管理員讀到相同形狀的個人資料

- **WHEN** 系統管理員與 Seeder 管理員各自送出 `GET /api/v1/current-profile`
- **THEN** 兩者的 `data` 都恰好含同樣十個鍵，內容是各自帳號的資料

#### Scenario: 個人設定頁的 Email 只顯示遮蔽字串

- **WHEN** Email 為 `ms.chen@gmail.com`、`canEdit` 為 `true` 的使用者開啟 `/account/profile`
- **THEN** 個人資料區塊的 Email 列顯示 `ms.***@gmail.com`，值是唯讀的，可存取名稱為「電子郵件（已遮蔽）」，同一列右側有「變更」按鈕（可存取名稱「變更電子郵件」）
- **AND** 整個頁面找不到 `ms.chen@gmail.com` 這個字串

#### Scenario: 讀取權限被關掉時回 403

- **WHEN** 角色權限設定把平台成員的 `account.profile.view` 關掉，平台成員送出 `GET /api/v1/current-profile`
- **THEN** 系統回覆 `403`，`code` 為 `"PERMISSION_DENIED"`，`data` 為 `null`

### Requirement: 沒有改自己角色、停用自己或動別人帳號的操作

個人設定頁 MUST NOT 提供改自己系統角色、帳號狀態或停用自己的控制項。個人設定的端點 MUST NOT 在路徑、query 或 body 接受帳號識別碼；改個人資料的請求帶未宣告的欄位（例如 `email`、`role`、`isActive`）時 SHALL 回 `422`，什麼都不改。

來源：規格 01-04 §卡控機制「使用者想在這一頁改自己的系統角色或停用自己」、§資料欄位 的註；Scenario「這一頁沒有改自己角色或停用自己的操作」（01-04-S04）；PRD §權限矩陣「01 帳號」`(o)`；`api-contract.md` §共用約定。

#### Scenario: 這一頁沒有改自己角色或停用自己的操作

- **WHEN** 已登入的系統管理員在 `/account/profile` 查看整頁
- **THEN** 畫面找不到任何改系統角色、改帳號狀態或停用帳號的控制項

#### Scenario: 帶角色或狀態欄位的改動被拒

- **WHEN** 平台成員送出 `PATCH /api/v1/current-profile`，body 為 `{"name": "新名字", "contactInfo": "", "role": "super_admin", "isActive": false, "email": "other@example.com"}`
- **THEN** 系統回覆 `422`，`code` 為 `"VALIDATION_FAILED"`
- **AND** 之後 `GET /api/v1/current-session` 的 `data.user` 姓名、Email 與 `role` 都與送出前相同

#### Scenario: 個人設定的端點不接受帳號識別碼

- **WHEN** 讀取 `openapi.json` 中 `getCurrentProfile`、`updateCurrentProfile`、`updateCurrentPassword`、`getNotificationPreferences`、`updateNotificationPreferences`、`createGoogleLinkAuthorization`、`createGoogleLink` 七個操作
- **THEN** 七個操作都沒有 path 參數與 query 參數，request body 的欄位都不是帳號或登入狀態的識別碼

### Requirement: 儲存姓名與聯絡方式

`PATCH /api/v1/current-profile` SHALL 以 body 的 `name` 與 `contactInfo` 更新呼叫者自己的帳號並回 `200`，`data` 是更新後的個人資料（欄位與遮蔽同讀取）。姓名存去掉前後空白後的值；聯絡方式照原樣存，可以是空字串。畫面儲存成功時顯示儲存成功、不跳頁，側欄的名稱與預設頭像的姓名縮寫 MUST 不經重新整理就換成新的。純文字 PATCH 保留目前的自訂頭像，送入頭像欄位時回 422。

來源：規格 01-04 §個人資料 第 2、5 條與說明、§邊界情況「聯絡方式留空」、§已確認決議 Q4；Scenario「改姓名後側欄立刻更新」（01-04-S05）、「改聯絡方式」（01-04-S07）、「聯絡方式可以留空」（01-04-S08）；`api-contract.md` §updateCurrentProfile。

#### Scenario: 改姓名後側欄立刻更新

- **WHEN** 姓名為「王小明」的使用者在 `/account/profile` 把姓名改成「王大明」並點「儲存」
- **THEN** 畫面顯示「儲存成功」，網址仍是 `/account/profile`，頁面沒有重新載入
- **AND** 側欄使用者區的名稱變成「王大明」，之後 `GET /api/v1/current-session` 的 `data.user.name` 為 `"王大明"`

#### Scenario: 改聯絡方式

- **WHEN** 使用者把聯絡方式改成 `LINE: ming0101` 並點「儲存」
- **THEN** `PATCH /api/v1/current-profile` 回覆 `200`，`data.contactInfo` 為 `"LINE: ming0101"`，畫面顯示「儲存成功」

#### Scenario: 聯絡方式可以留空

- **WHEN** 聯絡方式原本有值，使用者把它清空並點「儲存」
- **THEN** 系統回覆 `200`，`data.contactInfo` 為 `""`，畫面顯示「儲存成功」、沒有任何錯誤說明

#### Scenario: 姓名去掉前後空白後存

- **WHEN** 呼叫端送出 `PATCH /api/v1/current-profile`，body 為 `{"name": "  王大明  ", "contactInfo": "  手機 0912  "}`
- **THEN** 系統回覆 `200`，`data.name` 為 `"王大明"`，`data.contactInfo` 為 `"  手機 0912  "`

### Requirement: 姓名與聯絡方式不合規則時不送出

畫面 SHALL 在送出前擋下空白的姓名、超過 100 字的姓名與超過 255 字的聯絡方式，在該欄旁以 `role="alert"` 顯示說明、沒有送出請求；聯絡方式欄旁 SHALL 即時顯示「已用 / 255」。後端收到同樣不合規則的 body 時 SHALL 回 `422 VALIDATION_FAILED`，什麼都不寫。

來源：規格 01-04 §個人資料 第 3、4 條與說明、§卡控機制「姓名為空」「姓名超過 100 字」「聯絡方式超過 255 字」、§已確認決議 Q3；Scenario「姓名清空不送出」（01-04-S06）、「聯絡方式顯示字數」（01-04-S09）、「聯絡方式超過上限」（01-04-S10）、「姓名超過一百字」（01-04-S60）；規格 01-02 §已確認決議 Q4；規格 06-01 §資料欄位 姓名。

#### Scenario: 姓名清空不送出

- **WHEN** 使用者把姓名欄清空（或只留空白）並點「儲存」
- **THEN** 姓名欄旁顯示「姓名為必填欄位」，焦點移到姓名欄，沒有送出 `PATCH /api/v1/current-profile`

#### Scenario: 聯絡方式顯示字數

- **WHEN** 聯絡方式欄是空的，使用者依序輸入 12 個字
- **THEN** 每輸入一個字，欄位旁的字數就更新，最後顯示「12 / 255」

#### Scenario: 聯絡方式超過上限

- **WHEN** 聯絡方式填了 256 個字，使用者點「儲存」
- **THEN** 聯絡方式欄旁顯示「聯絡方式不能超過 255 個字元」，沒有送出 `PATCH /api/v1/current-profile`

#### Scenario: 姓名超過一百字

- **WHEN** 姓名填了 101 個字，使用者點「儲存」
- **THEN** 姓名欄旁顯示「姓名最多 100 字」，沒有送出 `PATCH /api/v1/current-profile`

#### Scenario: 後端拒收不合規則的個人資料

- **WHEN** 呼叫端分別以 `name` 為 `"   "`、`name` 為 101 個字、`contactInfo` 為 256 個字、缺少 `contactInfo` 送出 `PATCH /api/v1/current-profile`
- **THEN** 四次都回覆 `422`，`code` 為 `"VALIDATION_FAILED"`
- **AND** 之後 `GET /api/v1/current-profile` 的 `name` 與 `contactInfo` 都與送出前相同

#### Scenario: 寫入沒帶 CSRF 標頭被拒

- **WHEN** 已登入的呼叫端帶著登入 cookie、不帶 `X-CSRF-Token` 送出 `PATCH /api/v1/current-profile`
- **THEN** 系統回覆 `403`，`code` 為 `"CSRF_FAILED"`，個人資料沒有改變

#### Scenario: 編輯權限被關掉時回 403

- **WHEN** 角色權限設定把平台成員的 `account.profile.edit` 關掉，平台成員以合法的 body 送出 `PATCH /api/v1/current-profile`
- **THEN** 系統回覆 `403`，`code` 為 `"PERMISSION_DENIED"`，個人資料沒有改變

### Requirement: 偏好設定選外觀模式

偏好設定區塊 SHALL 依序提供「跟隨系統」「淺色」「深色」三個外觀選項，選了立刻套用到整站；選擇只記在這台瀏覽器，重新整理或換頁後維持，載入時 MUST NOT 先閃一下另一種外觀。沒選過時以「跟隨系統」為選取，跟著作業系統的設定呈現。這個區塊與側欄的外觀切換讀寫同一份偏好。

來源：規格 01-04 §偏好設定 第 1–4 條與說明、§已確認決議 Q7、Q18；Scenario「選外觀模式立刻生效」（01-04-S46）、「外觀模式重新整理後保持」（01-04-S47）、「外觀模式換裝置要重選」（01-04-S48）、「跟隨系統依作業系統呈現」（01-04-S61）；規格 07-01 §外觀切換。

#### Scenario: 選外觀模式立刻生效

- **WHEN** 目前是淺色，使用者在偏好設定點「深色」
- **THEN** 整站立刻呈現深色，「深色」標示為已選取，沒有重新載入頁面

#### Scenario: 外觀模式重新整理後保持

- **WHEN** 使用者已選「深色」，重新整理 `/account/profile`
- **THEN** 第一次繪製就是深色，沒有先出現淺色，「深色」仍標示為已選取

#### Scenario: 外觀模式換裝置要重選

- **WHEN** 使用者在一台瀏覽器選了「深色」，之後在另一個沒有外觀偏好的瀏覽器開啟 `/account/profile`
- **THEN** 那個瀏覽器以「跟隨系統」為選取，外觀依作業系統呈現，不是因為前一台的選擇而變成深色

#### Scenario: 跟隨系統依作業系統呈現

- **WHEN** 外觀設為「跟隨系統」，作業系統的外觀偏好是深色
- **THEN** 整站呈現深色；作業系統改為淺色後，不重新整理就換成淺色

### Requirement: 個人設定頁的語言切換

使用者以側欄的語言切換換語言時，個人設定頁 SHALL 不重新整理就把所有區塊的標題、副標題、欄位標籤、按鈕文字、通知事件名稱與觸發說明換成另一種語言；使用者輸入的值與姓名不翻譯。切到其他頁再回來，語言 MUST 維持不變。

來源：規格 01-04 §語言切換 第 1、2 條；Scenario「切換語言整頁即時更新」（01-04-S54）、「切換語言後換頁再回來仍一致」（01-04-S55）；規格 02-01 §導覽、語言與登出不在這一頁 第 2 條、Scenario「換頁再回來語言不變」（02-01-S83）；規格 07-01 §語言切換。

#### Scenario: 切換語言整頁即時更新

- **WHEN** 介面是繁體中文，這個部署有設定 Google 登入，使用者在 `/account/profile` 點語言切換
- **THEN** 五個區塊的標題依序變成 `Profile`、`Preferences`、`Password`、`Notification settings`、`Link Google account`，欄位標籤、按鈕與六個通知事件的名稱都變成英文
- **AND** 頁面沒有重新載入，使用者已輸入但還沒儲存的值仍在

#### Scenario: 切換語言後換頁再回來仍一致

- **WHEN** 使用者在 `/account/profile` 切換為英文，從側欄前往儀表板，再從側欄使用者區回到個人設定
- **THEN** 儀表板與個人設定都是英文

#### Scenario: 換頁再回來語言不變

- **WHEN** 使用者在儀表板切換為英文，從側欄使用者區前往個人設定，再從側欄回到儀表板，之後重新整理
- **THEN** 個人設定、回到的儀表板與重新整理後的儀表板都是英文

### Requirement: 個人設定頁在不同螢幕寬度都能完整操作

個人設定頁 SHALL 在桌機與手機寬度都能看完並點到每一個控制項，不重疊、不遮擋、不需要左右滑動；手機寬度時各區塊單欄由上而下堆疊。錯誤說明與儲存成功的提示在任何寬度都 MUST NOT 被截斷，按鈕 MUST NOT 被遮住。

來源：規格 01-04 §不同螢幕寬度的呈現 第 1、2 條；Scenario「桌機能完整操作」（01-04-S56）、「手機單欄堆疊」（01-04-S57）、「手機的提示不被截斷」（01-04-S58）；`ui-design.md` §響應式與 a11y。

#### Scenario: 桌機能完整操作

- **WHEN** 使用者在寬 1280 像素的視窗開啟 `/account/profile`，依序操作五個區塊的每一個控制項
- **THEN** 每一個控制項都能被點到，彼此沒有重疊或遮擋，頁面沒有水平捲軸

#### Scenario: 手機單欄堆疊

- **WHEN** 使用者在寬 375 像素的視窗開啟 `/account/profile`
- **THEN** 五個區塊由上而下單欄排列，每一個控制項都能被點到，頁面沒有水平捲軸

#### Scenario: 手機的提示不被截斷

- **WHEN** 使用者在寬 375 像素的視窗觸發「現有密碼錯誤」與「儲存成功」
- **THEN** 兩段文字完整顯示沒有被截斷，送出按鈕沒有被提示蓋住

### Requirement: 平台沒有回應時顯示可重試的說明

任一區塊送出後連線失敗、逾時或收到 `5xx` 時，畫面 SHALL 在該區塊顯示「平台暫時沒有回應，請稍後再試。」，已填的內容與切過的開關 MUST 都還在，送出鈕恢復可點。頁面載入個人資料時平台沒有回應，SHALL 在頁首下方顯示同一句與「重試」。

來源：規格 01-04 §邊界情況「送出後平台沒有回應」、§已確認決議 Q9；Scenario「送出後平台沒有回應」（01-04-S59）；`ui-design.md` §畫面狀態；`api-contract.md` §共用約定 沒有回應。

#### Scenario: 送出後平台沒有回應

- **WHEN** 使用者在個人資料區塊改了姓名與聯絡方式後點「儲存」，`PATCH /api/v1/current-profile` 回覆 `503`
- **THEN** 區塊內以 `role="alert"` 顯示「平台暫時沒有回應，請稍後再試。」，姓名與聯絡方式欄仍是剛填的值，「儲存」可以再點
- **AND** 在密碼設定區塊與通知設定區塊送出後連線失敗時，同樣顯示這一句，三個密碼欄與切過的開關都保留

#### Scenario: 載入時平台沒有回應

- **WHEN** 已登入的使用者開啟 `/account/profile`，`GET /api/v1/current-profile` 連線失敗
- **THEN** 頁首下方顯示「平台暫時沒有回應，請稍後再試。」與「重試」；點「重試」且讀取回覆 `200` 後顯示各區塊

### Requirement: 同時送出造成的寫入失敗顯示可重試的說明

同一個帳號從兩處同時送出改動、其中一筆因帳號剛被另一筆改過而沒有寫入時，那一筆 SHALL 什麼都不改：改密碼（含補設密碼）回 `409 ACCOUNT_UPDATE_CONFLICT`，密碼、一次性連結與登入狀態都不變；完成連結 Google 回 `409 ACCOUNT_UPDATE_CONFLICT`，帳號沒有連結、本地密碼與登入狀態都不變，只清掉流程 cookie。畫面 SHALL 顯示「平台暫時沒有回應，請稍後再試。」，已填的內容都還在，不被帶到登入頁。

來源：規格 01-04 §邊界情況「同一個帳號同時從兩處送出改動，其中一筆因帳號剛被另一筆改過而沒有寫入」、§已確認決議 Q9、Q40；Scenario「同時送出造成的寫入失敗」（01-04-S104）；`api-contract.md` §共用約定 同時寫入衝突、§updateCurrentPassword 錯誤、§createGoogleLink 錯誤、§createGoogleLinkAuthorization 回程頁的分流；`system-design.md` D12。

#### Scenario: 同時送出造成的寫入失敗

- **WHEN** 使用者在裝置 A、B 同時對同一個帳號送出改密碼，B 的那一筆在 A 寫入之後才寫，`PUT /api/v1/current-password` 回覆 `409`
- **THEN** 回應的 `code` 為 `"ACCOUNT_UPDATE_CONFLICT"`，`data` 為 `null`；B 送出的新密碼沒有生效（以 B 送出的新密碼登入回覆 `401 ACCOUNT_INVALID_CREDENTIALS`），以 A 送出的新密碼登入回覆 `201`
- **AND** B 的密碼設定區塊以 `role="alert"` 顯示「平台暫時沒有回應，請稍後再試。」，三個密碼欄仍是剛填的值，網址仍是 `/account/profile`

#### Scenario: 完成連結 Google 時帳號剛被改過

- **WHEN** 回程頁送出 `POST /api/v1/google-links`，這一筆讀到帳號之後、寫入之前，同一個帳號被另一筆改動先寫入（例如另一個分頁的連結先完成），`POST /api/v1/google-links` 回覆 `409`
- **THEN** 回應的 `code` 為 `"ACCOUNT_UPDATE_CONFLICT"`，`data` 為 `null`；回應只清掉 `__Host-ls_oidc`，沒有清掉三個登入 cookie；這一筆的 Google 帳號沒有連到這個帳號
- **AND** 畫面以取代歷史紀錄的方式回到 `/account/profile`，Google 區塊仍顯示「尚未連結」，區塊最上方顯示「平台暫時沒有回應，請稍後再試。」

### Requirement: 個人設定頁接上工作頁籤且不回報未儲存

個人設定頁 SHALL 是工作頁籤的一種頁面種類，開啟時工作頁籤列有作用中的「個人設定」頁籤；它 MUST 一律回報沒有未儲存的變更，切走頁籤或換頁時不攔截，未儲存的欄位值直接消失。

來源：規格 07-02 §頁籤的標題 第 2 條、§未儲存保護 的註、§已確認決議 Q2；`ui-design.md` §頁面與路由、§狀態管理。

#### Scenario: 開啟個人設定頁有對應的頁籤

- **WHEN** 已登入的使用者從側欄使用者區開啟個人設定
- **THEN** 工作頁籤列有作用中的「個人設定」頁籤，網址是 `/account/profile`

#### Scenario: 未儲存的欄位不攔截換頁

- **WHEN** 使用者在個人設定改了姓名但沒按「儲存」，接著從側欄前往儀表板
- **THEN** 畫面直接前往儀表板，沒有出現任何未儲存的提示；回到個人設定時姓名欄是上次存好的值

### Requirement: 個人資料帶出待驗證的 Email 變更

`GET /api/v1/current-profile` 與 `PATCH /api/v1/current-profile` 的 `data.pendingEmailChange` SHALL 在這個帳號有沒過期的待驗證 Email 變更時為 `{"email": <完整、正規化後的新 Email>, "resendAvailableInSeconds": <0–60 的整數>}`，以平台當下時間算，`0` 表示可以重新寄送；沒有、已過期、已用掉或已被取消時為 `null`。`data.emailChangeAvailable` SHALL 表示這個部署有沒有設定寄信服務，為 `false` 時 `pendingEmailChange` 照常回。

來源：規格 01-04 §換 Email 第 3、10、14 條、§資料欄位「待驗證的 Email」、§邊界情況「有待驗證的 Email 變更時重新整理，或換一台裝置開這一頁」、Q22、Q46；`api-contract.md` §getCurrentProfile（修改）、§與 ui-design 的對齊。

#### Scenario: 有待驗證變更時個人資料帶出新 Email 與剩餘秒數

- **WHEN** 帳號在 20 秒前送出新 Email `new@example.com`，同一帳號在另一台裝置送出 `GET /api/v1/current-profile`
- **THEN** `data.pendingEmailChange` 恰好是 `{"email": "new@example.com", "resendAvailableInSeconds": 40}`，`data.maskedEmail` 仍是目前 Email 的遮蔽字串

#### Scenario: 待驗證變更過期或被取消後回 null

- **WHEN** 帳號的待驗證變更分別已超過 30 分鐘、已因改密碼被取消，各自送出 `GET /api/v1/current-profile`
- **THEN** 兩者的 `data.pendingEmailChange` 都為 `null`

#### Scenario: 沒有寄信服務時能不能換 Email 為否

- **WHEN** 這個部署沒有設定寄信服務，有一筆待驗證變更的帳號送出 `GET /api/v1/current-profile`
- **THEN** `data.emailChangeAvailable` 為 `false`，`data.pendingEmailChange` 仍是那一筆的內容

#### Scenario: 儲存姓名的回應也帶兩個欄位

- **WHEN** 有一筆待驗證變更的使用者送出 `PATCH /api/v1/current-profile` 改姓名
- **THEN** 回覆 `200`，`data` 恰好含與讀取相同的十個鍵，`pendingEmailChange` 與讀取時相同，`canEdit` 為 `true`

### Requirement: 頭像草稿與正式儲存

個人資料表單 SHALL 提供可用鍵盤操作的單檔選取、預覽與移除，檔案及草稿只屬於編輯中的頁面。JPG、PNG、WebP 單檔上限為 5,242,880 bytes（含），不限尺寸、長寬比，按「儲存」成功才持久保存。只有預覽為自訂圖時顯示「移除頭像」。選擇無效檔時 MUST 停用儲存並阻止整張表單送出。

來源：01-04 §個人資料 › 頭像、§卡控機制、§邊界情況、§已確認決議 Q5/Q8/Q10，S11–S16、S62；#866 Ready gate。

#### Scenario: 上傳頭像後側欄立刻更新

- **WHEN** 已登入者以鍵盤選取一張合法圖片、一併編輯姓名與聯絡方式，再按「儲存」
- **THEN** 選好時只有個人設定顯示預覽；成功後留在原頁、提示「儲存成功」，個人設定與展開側欄同時顯示新圖與新姓名。換頁、重新整理與再次登入仍讀到新圖。

#### Scenario: 頭像格式不支援

- **WHEN** 使用者選一張不在允許清單內的圖片
- **THEN** 保留之前能顯示的預覽，顯示「檔案格式或大小不符：請選擇 JPG、PNG 或 WebP，且不超過 5 MB」，停用「儲存」，按 Enter 也不送出；換選合格圖後清除錯誤。

#### Scenario: 頭像超過大小上限

- **WHEN** 使用者選取 6 MB 的 JPG 或超過上限一個 byte 的 JPG
- **THEN** 顯示與格式錯誤相同的限制說明並停用儲存；姓名、聯絡方式及圖片均沒有送出。

#### Scenario: 頭像沒儲存就離開

- **WHEN** 選了合格圖、沒有按儲存就離開、切換工作頁籤或重新整理
- **THEN** 再開啟時只見上次已存的結果，側欄從未顯示草稿。

#### Scenario: 移除頭像後側欄立刻更新

- **WHEN** 已有自訂頭像的使用者點「移除頭像」後按「儲存」
- **THEN** 移除時預覽先換成本人縮寫，儲存成功後展開側欄立即顯示相同縮寫；再開啟時沒有自訂圖或移除按鈕。

#### Scenario: 移除頭像沒按儲存就離開

- **WHEN** 已有自訂圖的使用者點移除後沒有儲存，離開或重新整理
- **THEN** 側欄保留原圖，再進入設定時也顯示原圖。

#### Scenario: 頭像不限尺寸

- **WHEN** 使用者選取很長的長條圖且格式、大小合格，按儲存
- **THEN** 圖片持久保存，兩處圓框中等比例縮放並置中覆蓋，不要求裁切原圖。

### Requirement: 姓名、聯絡方式與頭像一次生效

有頭像異動時同一個儲存動作 SHALL 以一個 `PUT /api/v1/current-profile-avatar` 送出 multipart；必填文字 `name`、`contactInfo` 使用既有驗證，`avatarAction=replace` 要求一個 `avatar` 檔，`remove` 不附檔案。成功回 200 及十欄本人資料（`canEdit` 為 `true`）。三項變更 SHALL 一起生效。只有確認成功且送出的帳號仍有效才可更新個人設定及登入者資料。

來源：01-04 §業務流程「改個人資料」、§卡控機制、S11–S16、S62、Q9/Q40，07-01 §資料欄位；clarification P2。

#### Scenario: 部署入口接受剛好達上限的合格圖

- **WHEN** 分別從正式版與 Lite 對外入口送出合法 JPEG、PNG 或 WebP，圖檔恰好 5,242,880 bytes，含表單的整份請求未超過 6 MiB
- **THEN** 更新回 200；以該版本讀回的內容逐 byte 等於送入的圖檔。個人資料及登入狀態回相同的版本網址。

#### Scenario: 圖檔內容或表單無效時整筆維持原值

- **WHEN** 替換時缺檔、移除時附檔、未知或重複欄位、偽裝或截斷圖片、空檔、不安全的檔名、圖檔多一 byte，或姓名／聯絡方式驗證失敗
- **THEN** 整包在限制內時回 422 VALIDATION_FAILED，圖片欄錯誤指向 body/avatar；沒有改動任何欄位，畫面保留草稿、顯示核可提示，側欄維持已存值。

#### Scenario: 整份請求超額

- **WHEN** 傳送超過 6 MiB 的 multipart，含未預告長度的請求
- **THEN** 直接呼叫 API 得到 413 ACCOUNT_AVATAR_REQUEST_TOO_LARGE；部署入口可能先回 413。沒有更改個人資料，畫面可辨識代理非 JSON 的失敗。

#### Scenario: 並行儲存或結果未確認

- **WHEN** 姓名更新、移除或取代同時進行
- **THEN** 已成功的變更依提交次序反映；純文字更新保留當前頭像。明確未寫入的並行衝突回 409 ACCOUNT_UPDATE_CONFLICT；確認提交前失敗時回復本次新檔，三個欄位仍是之前的值。
- **AND** 提交結果未知時回 500 INTERNAL_ERROR，保留可能已生效的圖檔，畫面保留可重試的草稿及原側欄；重新讀取可看到最後確實已提交的完整個人資料。

#### Scenario: 切換登入狀態不能改到下一個帳號

- **WHEN** A 發起個人資料 PATCH 或替換／移除頭像的 PUT 後需延續登入，在重送前登出或切換至 B
- **THEN** 原寫入不得套用至 B；由 B 重新向伺服器讀取的姓名、聯絡方式、頭像版本與圖片均仍是 B 原有的值。

#### Scenario: 換帳號或登出時忽略延遲結果

- **WHEN** A 等待個人資料、儲存或讀圖回應時登出或切換至 B，之後 A 的回應才到
- **THEN** A 的草稿、圖片與遲到資料均無法更新畫面、B 的個人資料或登入狀態；B 在設定與側欄只見自己的資料。

### Requirement: 個人資料請求綁定表單所屬帳號

個人資料 GET、文字 PATCH 與頭像 PUT SHALL 接受選用的 `X-Expected-Account-Id`（UUID）。資源歸屬一律取自已授權的登入帳號。舊客戶端可省略標頭，依既有本人權限讀寫。個人設定表單的查詢、首次儲存及後續每次重送 MUST 帶入表單所屬帳號的識別碼。帳號不符造成的 `403` 不代表權限被關掉：畫面 SHALL 重查登入狀態後改讀新帳號的個人設定。前端發現這個瀏覽器已改用別的帳號登入時，MUST NOT 送出原本帳號的表單，個人設定重新開始，見規格 07-02 §切換頁籤與狀態還原 第 6 條。

來源：01-04 §使用角色、§業務流程「改個人資料」；PRD §權限矩陣「01 帳號」；`api-contract.md` §個人資料表單的帳號標頭；本 change `system-design.md` §前端落點（`useAccessLoss` 的 `reset()`）、§個人設定頁的存取狀態；dataset-classify design D17。

#### Scenario: 相符或省略標頭均可依本人權限讀寫

- **WHEN** 已取得對應權限，個人資料 GET、文字 PATCH 或頭像 PUT 帶有相符的帳號 UUID，或舊客戶端省略該標頭
- **THEN** 合法請求回 200 且僅回本人十欄資料，寫入只作用於本人；寫入仍須通過既有 CSRF 檢查。

#### Scenario: 帳號條件不符或格式無效時拒絕請求

- **WHEN** 已取得對應權限，但上述任一請求的帳號條件不符或 UUID 格式無效
- **THEN** 帳號不符回 403 `PERMISSION_DENIED`，在讀寫個人資料或解析 multipart 前拒絕；格式無效回 422 `VALIDATION_FAILED`，欄位錯誤指向 header。錯誤回應的 `data` 為 null，且不含帳號識別值。姓名、聯絡方式及已儲存的圖片都維持原值。

#### Scenario: 帳號被換掉時顯示新帳號的個人設定而不是無權限畫面

- **WHEN** 個人設定頁開著帳號甲的資料，這個瀏覽器在別處改登入成帳號乙，頁面接著送出的讀取因帳號不符回覆 `403 PERMISSION_DENIED`
- **THEN** 頁面重查登入狀態後顯示帳號乙的個人設定，畫面上沒有「無法開啟個人設定」，也沒有帳號甲的姓名或聯絡方式

#### Scenario: 換帳號之前開始的重查晚回來時不影響新帳號

- **WHEN** 帳號甲的個人設定頁因帳號不符的 `403` 開始重查，那一次重查還沒回來時頁面已改讀帳號乙並畫出帳號乙的個人設定，之後帳號甲那一次重查才回覆 `403`
- **THEN** 畫面仍是帳號乙的個人設定，沒有換成「無法開啟個人設定」

#### Scenario: 原本帳號的表單不送進新的帳號

- **WHEN** 個人設定頁開著帳號甲改過的姓名、聯絡方式或新選的頭像，這個瀏覽器在別處改登入成帳號乙，使用者按「儲存」
- **THEN** 沒有送出儲存；頁面以帳號乙重新開始，姓名、聯絡方式與頭像是乙存著的，通知一次「已改用另一個帳號登入。上一個帳號還沒送出的內容已經清掉。」
- **AND** 直接以乙的登入帶甲的 `X-Expected-Account-Id` 呼叫儲存時，平台回 `403 PERMISSION_DENIED`，乙的個人資料不變

### Requirement: 當前私人圖片僅本人可讀

已登入者 SHALL 能以 `GET /api/v1/current-profile-avatar?v=<版本>` 讀自己的當前圖片，版本為 64 個小寫十六進位字元。回應只傳原始圖片，有正確的 image/jpeg、image/png 或 image/webp、`Cache-Control: private, no-store` 與 `X-Content-Type-Options: nosniff`。圖片與表單不得暴露檔名、儲存鍵、內部路徑、任務、答案或測試集資訊。

來源：01-04 §頭像 S11、S15；PRD §權限矩陣；security-agent-rules S3、S6；clarification Q1。

#### Scenario: 舊網址或他人版本讀不到圖片

- **WHEN** 合法格式的版本屬於另一個帳號、已被替換或移除，或指向不存在／不安全的檔案
- **THEN** 平台成員、管理員、Seeder 管理員均收到相同的 404 NOT_FOUND；缺少版本或格式無效回 422，錯誤指向 query/v。替換或移除一經提交，舊網址立即失效。

#### Scenario: 讀寫權限與特殊身分

- **WHEN** 未登入者嘗試讀寫圖片，或有效登入者在讀／寫權限被關閉時呼叫對應操作，或寫入缺少有效 CSRF
- **THEN** 未登入且寫入具有效 CSRF 的請求與未登入讀取回 401 AUTH_REQUIRED；已登入但權限格關閉回 403 PERMISSION_DENIED，寫入 CSRF 無效回 403 CSRF_FAILED。所有錯誤均無圖片或他人資料。
- **AND** 一般平台成員即使擔任標記員，也只取得十欄本人資料和本人當前圖片；管理員具同一資料邊界，均無標準答案與測試集識別。

### Requirement: 頭像引用解除與回收候選同時提交

本人替換或移除頭像時，系統 SHALL 在更新目前頭像參照的同一筆業務交易中，為先前已儲存且不再被引用的本人私有物件建立回收候選。候選的解除引用時間 SHALL 是該筆交易的時間，最早可刪除時間 SHALL 為解除引用時間加 24 小時。交易未提交時 MUST NOT 留下候選，儲存請求 MUST NOT 直接刪除實體檔。

來源：規格 01-04 §業務流程「改個人資料」、§個人資料 › 頭像、Scenario「上傳頭像後側欄立刻更新」（01-04-S11）與「移除頭像後側欄立刻更新」（01-04-S15）；Issue #916 驗收條件第 1 項；`clarification.md` Q1、Q2。

#### Scenario: 替換頭像提交時建立舊檔候選

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：本人以新物件替換已儲存頭像，交易於固定時間確認提交
- **THEN** 目前頭像參照與新物件一致，舊物件有一筆同屬本人的已提交候選
- **AND** 候選的解除引用時間等於固定交易時間，最早可刪除時間等於該時間加 24 小時，舊實體檔仍存在

#### Scenario: 移除頭像提交時建立舊檔候選

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：本人移除已儲存頭像，交易於固定時間確認提交
- **THEN** 目前頭像參照為空，舊物件有一筆同屬本人的已提交候選
- **AND** 候選的解除引用時間等於固定交易時間，最早可刪除時間等於該時間加 24 小時，舊實體檔仍存在

#### Scenario: 交易未提交時沒有回收候選

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：替換或移除頭像的交易確認未提交
- **THEN** 頭像參照維持交易前的值，沒有本次舊物件的已提交候選，舊實體檔仍存在

#### Scenario: 提交結果不明不構成刪除證據

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：替換頭像的提交結果不明，呼叫端只取得例外而無法確認提交結果
- **THEN** 系統不因該例外建立額外候選，也不刪除新物件或舊物件
- **AND** 後續回收只可能處理資料庫中確實已提交的候選

### Requirement: 重複解除同一物件只延後回收期限

同一帳號與同一私有物件已有回收候選時，再次解除引用 SHALL 把解除引用時間與最早可刪除時間各自保留為新舊較晚值，最早可刪除時間仍為解除引用時間加 24 小時。重試或重複寫入 MUST NOT 把期限提早。純文字個人資料更新、沒有舊頭像及新舊物件相同時 MUST NOT 建立回收候選。

來源：規格 01-04 §業務流程「改個人資料」、§邊界情況「同一個帳號同時從兩處送出改動，其中一筆因帳號剛被另一筆改過而沒有寫入」、Scenario「並行儲存或結果未確認」；Issue #916 驗收條件第 2 項；`clarification.md` Q2。

#### Scenario: 再次解除同一物件採較晚期限

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：同一帳號與物件已有候選，之後該物件再次成為目前頭像並於較晚時間再次解除引用
- **THEN** 仍只有一筆候選，解除引用時間更新為較晚的交易時間，最早可刪除時間更新為該時間加 24 小時
- **AND** 較早或相同時間的重試不會把任何時間往前更新

#### Scenario: 沒有解除有效引用時不建立候選

- **WHEN** 在 SQLite 與 PostgreSQL 各執行一次：本人只更新姓名與聯絡方式、原本沒有頭像，或儲存的新物件與目前物件相同
- **THEN** 這次交易不建立任何頭像回收候選，也不刪除任何實體檔

### Requirement: 個人資料以 canEdit 回報能不能編輯

`GET /api/v1/current-profile` 的 `data.canEdit` SHALL 是呼叫者自己的系統角色在「編輯個人資料與密碼」（`account.profile.edit`）那一格是否開著；那一格關掉時讀取照常回 `200`、`canEdit` 為 `false`，其餘九個欄位不變。`PATCH /api/v1/current-profile` 與 `PUT /api/v1/current-profile-avatar` 成功時 `canEdit` 固定為 `true`。`canEdit` MUST NOT 帶出其他格、其他角色或矩陣版本；畫面以它決定要不要鎖住，MUST NOT 以它取代後端的拒絕。

來源：規格 01-04 §權限設定收窄這一頁時 第 6、7、16 條、Q62；本 change `api-contract.md` §getCurrentProfile；`clarification.md` 待決 2、3；Scenario 01-04-S182、S206 的後端部分。

#### Scenario: 編輯權限關掉時讀取照常並回報不能編輯

- **WHEN** 權限設定把平台成員的 `account.profile.edit` 關掉、`account.profile.view` 開著；Email 為 `ms.chen@gmail.com`、姓名「陳小明」、聯絡方式為空、有本地密碼、沒有自訂頭像、沒有連結 Google、沒有待驗證變更的平台成員，在有設定寄信服務的部署送出 `GET /api/v1/current-profile`
- **THEN** 系統回覆 `200`，`data` 恰好是 `{"name": "陳小明", "contactInfo": "", "maskedEmail": "ms.***@gmail.com", "hasPassword": true, "googleLinked": false, "googleEmail": null, "pendingEmailChange": null, "emailChangeAvailable": true, "avatarUrl": null, "canEdit": false}`
- **AND** 回應 body 序列化後不含 `account.profile.edit`、`account.profile.view`、`role`、`version` 這些字串

#### Scenario: 管理員的編輯格關掉時兩種管理員都回報不能編輯

- **WHEN** 權限設定把系統管理員（`super_admin`）的 `account.profile.edit` 關掉，系統管理員、Seeder 管理員與平台成員各送出一次 `GET /api/v1/current-profile`
- **THEN** 三次都回覆 `200`；兩位管理員的 `data.canEdit` 都是 `false`，平台成員的 `data.canEdit` 是 `true`

#### Scenario: 儲存成功的回應回報可以編輯

- **WHEN** 兩格都開著的平台成員以合法的 body 送出 `PATCH /api/v1/current-profile`
- **THEN** 系統回覆 `200`，`data.canEdit` 為 `true`

### Requirement: 檢視個人設定頁被關掉時從側欄或網址進入被帶回儀表板

「檢視個人設定頁」被關掉、這一頁還沒有開著的頁籤時，使用者從側欄的「個人設定」、網址、換 Email 失效面板的「回個人設定」或「重開剛關閉的」進入，畫面 SHALL 以取代歷史紀錄的方式回到 `/dashboard/dashboard`，在頁首下方、版面內容之上顯示一次「無權限檢視個人設定」（英文 `No permission to view profile settings`）；從進入到回到儀表板之間 MUST NOT 顯示任何個人資料或個人設定的區塊，稍早讀過的內容也不例外。說明不進網址，重新整理後不再出現。兩格都關掉時同樣處理，三種系統角色相同。

來源：規格 01-04 §權限設定收窄這一頁時 第 1、15、16 條、§卡控機制、§邊界情況「換 Email 的驗證連結失效、使用者已登入…」、Q61、Q67；規格 07-01 §進入模組的條件 第 3 條；規格 07-02 §關閉與重開 第 3 條；規格 02-01 §這一頁顯示哪一種版面 第 6 條；Scenario 01-04-S174–S176、S180、S187–S189。

#### Scenario: 檢視權限關掉時從側欄進入被帶回儀表板

- **WHEN** 平台成員稍早開過個人設定、讀到自己的資料後關掉了那個頁籤；之後權限設定把他的 `account.profile.view` 關掉，沒有開著的個人設定頁籤，他停在 `/dashboard/dashboard` 點側欄的「個人設定」
- **THEN** 網址是 `/dashboard/dashboard`，頁首（主標題「儀表板」與副標題）之後、版面內容之前顯示一次「無權限檢視個人設定」
- **AND** 從點下去到回到儀表板，畫面上一直沒有出現任何個人資料（例如他的姓名或遮蔽過的 Email）或個人設定的區塊

#### Scenario: 檢視權限關掉時直接開網址被帶回儀表板

- **WHEN** 權限設定把平台成員的 `account.profile.view` 關掉，沒有開著的個人設定頁籤，平台成員在網址列直接開 `/account/profile`
- **THEN** 網址以取代歷史紀錄的方式變成 `/dashboard/dashboard`，頁首下方顯示「無權限檢視個人設定」
- **AND** 畫面上沒有出現任何個人資料或個人設定的區塊

#### Scenario: 無權限檢視個人設定的說明只出現一次

- **WHEN** 使用者因為「檢視個人設定頁」被關掉而被帶回儀表板，頁首下方顯示「無權限檢視個人設定」，接著重新整理儀表板
- **THEN** 那句說明不再出現，網址仍是 `/dashboard/dashboard`，沒有 query string

#### Scenario: 英文介面的無權限檢視個人設定

- **WHEN** 介面是英文，權限設定把平台成員的 `account.profile.view` 關掉，沒有開著的個人設定頁籤，使用者點側欄的 `Profile`
- **THEN** 回到 `/dashboard/dashboard`，頁首下方顯示 `No permission to view profile settings`

#### Scenario: 兩格都關掉時進不了這一頁

- **WHEN** 權限設定把平台成員的 `account.profile.view` 與 `account.profile.edit` 都關掉，沒有開著的個人設定頁籤，使用者點側欄的「個人設定」
- **THEN** 回到 `/dashboard/dashboard` 並顯示「無權限檢視個人設定」
- **AND** 畫面上沒有出現鎖住的個人設定頁，也沒有「目前的權限設定讓你無法修改個人資料與密碼。請聯絡平台維運人員檢查權限設定。」

#### Scenario: 系統管理員與 Seeder 管理員的檢視權限也會被關掉

- **WHEN** 權限設定把系統管理員（`super_admin`）的 `account.profile.view` 關掉，沒有開著的個人設定頁籤，系統管理員與 Seeder 管理員各自點側欄的「個人設定」
- **THEN** 兩人都回到 `/dashboard/dashboard`，頁首下方顯示「無權限檢視個人設定」

#### Scenario: 檢視權限關掉時失效連結面板的回個人設定

- **WHEN** 權限設定把平台成員的 `account.profile.view` 關掉，沒有開著的個人設定頁籤；已登入的平台成員點開已失效的換 Email 驗證連結，正看著「連結無法使用，請重新申請」的面板
- **THEN** 面板上的按鈕仍是「回個人設定」
- **AND** 點了之後回到 `/dashboard/dashboard`，頁首下方顯示「無權限檢視個人設定」

### Requirement: 已開著的個人設定頁籤在檢視被關掉後換成無權限畫面

「檢視個人設定頁」被關掉後，使用者切回已開著的個人設定頁籤，或點側欄的「個人設定」切到那個頁籤時，畫面 SHALL 留在那個頁籤、不回到儀表板、不關閉頁籤，內容區換成無權限畫面：標題「無法開啟個人設定」、說明「目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。」、返回連結「回儀表板」前往 `/dashboard/dashboard`。個人設定的頁首與五個區塊 MUST NOT 顯示，先前讀到的個人資料也不再出現。

來源：規格 01-04 §權限設定收窄這一頁時 第 2 條、§卡控機制、Q61、Q67；規格 07-02 §開啟頁籤與去重、§權限或資料失效 第 1 條；規格 07-03 §無權限的畫面、§返回操作的去處 第 1、2 條；規格 06-02 §怎麼進來、誰進得來 第 9 條；Scenario 01-04-S177–S179、S194。

#### Scenario: 切回已開著的頁籤時顯示無權限畫面

- **WHEN** 個人設定頁開在一個頁籤，使用者停在「儀表板」頁籤時，權限設定把他系統角色的 `account.profile.view` 關掉，接著他切回「個人設定」頁籤
- **THEN** 網址是 `/account/profile`，「個人設定」頁籤仍在且是作用中的；內容區只有一個無權限畫面：標題「無法開啟個人設定」、說明「目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。」與一個連結「回儀表板」
- **AND** 內容區沒有主標題「個人設定」、五個區塊或任何個人資料，也沒有「平台暫時沒有回應，請稍後再試。」與「重試」

#### Scenario: 個人設定的無權限畫面回儀表板

- **WHEN** 頁籤內顯示「無法開啟個人設定」的無權限畫面，使用者點「回儀表板」
- **THEN** 畫面前往 `/dashboard/dashboard`，儀表板照常顯示

#### Scenario: 英文介面的個人設定無權限畫面

- **WHEN** 介面是英文，個人設定頁開在一個頁籤，使用者在別的頁籤時 `account.profile.view` 被關掉，他切回個人設定的頁籤
- **THEN** 標題是 `Can't open profile settings`，說明是 `Your current permissions don't allow access to this page. Contact your platform operator to check the permission settings.`，連結是 `Back to Dashboard`

#### Scenario: 已開著頁籤時點側欄切到無權限畫面

- **WHEN** 個人設定頁開在一個頁籤、使用者停在別的頁籤，之後 `account.profile.view` 被關掉，他點側欄的「個人設定」
- **THEN** 切到既有的「個人設定」頁籤，頁籤數不變，頁籤內顯示「無法開啟個人設定」的無權限畫面
- **AND** 網址是 `/account/profile`，沒有被帶回儀表板，畫面上沒有「無權限檢視個人設定」

### Requirement: 個人設定的無權限畫面不會自己變回去

個人設定的無權限畫面出現之後，「檢視個人設定頁」又被打開時，畫面 MUST NOT 自己變回個人設定頁，視窗重新取得焦點也 MUST NOT 重新檢查；使用者下一次切回那個頁籤時 SHALL 重新讀取，通過就照常顯示個人設定頁。切回時第一個畫面 SHALL 是上次的無權限畫面，重新讀取期間 MUST NOT 出現整頁的骨架或任何個人資料；「檢視個人設定頁」仍關著時就留在無權限畫面。重新讀取時平台沒有回應，畫面 SHALL 從無權限畫面換成頁首下方的「平台暫時沒有回應，請稍後再試。」與「重試」。

來源：規格 01-04 §邊界情況「「檢視個人設定頁」被關掉之後又打開…」；規格 07-03 §無權限的畫面 第 3 條；規格 07-02 §切換頁籤與狀態還原 第 3 條、§權限或資料失效 第 4、5 條、Q12、Q18；主規格 `workspace-tabs`「切換頁籤時由網址還原檢視狀態與捲動位置」；主規格 `account-profile`「平台沒有回應時顯示可重試的說明」；Scenario 01-04-S191、S192。

#### Scenario: 檢視權限恢復後無權限畫面不自動變回去

- **WHEN** 頁籤內顯示「無法開啟個人設定」，之後 `account.profile.view` 又被打開，使用者一直停在那個頁籤，期間瀏覽器視窗失去焦點再取得焦點
- **THEN** 那個頁籤仍是無權限畫面，沒有自動變回個人設定頁

#### Scenario: 檢視權限恢復後切回頁籤照常顯示

- **WHEN** 頁籤內顯示「無法開啟個人設定」，之後 `account.profile.view` 又被打開；使用者切到別的頁籤，再切回個人設定的頁籤
- **THEN** 重新讀取之後照常顯示主標題「個人設定」與五個區塊
- **AND** 從切回到換成個人設定頁之前，畫面一直是「無法開啟個人設定」的無權限畫面，沒有出現整頁的骨架

#### Scenario: 檢視權限仍關著時切回仍先顯示無權限畫面

- **WHEN** 頁籤內顯示「無法開啟個人設定」，`account.profile.view` 仍關著；使用者切到別的頁籤，再切回個人設定的頁籤
- **THEN** 從切回起畫面一直是「無法開啟個人設定」的無權限畫面，沒有出現整頁的骨架或任何個人資料
- **AND** 切回之後 `GET /api/v1/current-profile` 一共只送出兩次：切回時的重新讀取與被拒絕後的那一次重查

#### Scenario: 切回時重新讀取沒有回應換成可重試的說明

- **WHEN** 頁籤內顯示「無法開啟個人設定」，使用者切到別的頁籤再切回，重新讀取的 `GET /api/v1/current-profile` 回覆 `503`
- **THEN** 畫面從無權限畫面換成頁首下方的「平台暫時沒有回應，請稍後再試。」與「重試」
- **AND** 點「重試」會再送出一次 `GET /api/v1/current-profile`

### Requirement: 停在個人設定頁時檢視被關掉，讀寫一律被擋並換成無權限畫面

使用者停在個人設定頁（作用中的頁籤）時「檢視個人設定頁」被關掉，他接著做的任何讀取或儲存 SHALL 被拒絕、什麼都不改，這個頁籤的內容區換成與切回時相同的無權限畫面，頁籤不自動關閉。被拒絕 MUST NOT 顯示成「平台暫時沒有回應，請稍後再試。」或可重試的錯誤。側欄的淺色／深色切換只記在這台瀏覽器，照常可用。

來源：規格 01-04 §權限設定收窄這一頁時 第 3、5 條、§卡控機制、§邊界情況「「檢視個人設定頁」被關掉的使用者要改外觀…」、Q61、Q64；規格 07-02 §權限或資料失效 第 1 條；`clarification.md` 待決 3；Scenario 01-04-S195、S196。

#### Scenario: 停在頁面時檢視權限被關掉後送出被擋

- **WHEN** 使用者停在個人設定頁、已經切了一個通知開關，這時權限設定把他系統角色的 `account.profile.view` 關掉，他沒有切換頁籤、點「儲存設定」
- **THEN** `PUT /api/v1/notification-preferences` 回覆 `403 PERMISSION_DENIED`，通知偏好沒有存起來（那一格重新打開後讀到的仍是送出前的值）
- **AND** 這個頁籤的內容區換成「無法開啟個人設定」的無權限畫面，頁籤仍在，網址仍是 `/account/profile`

#### Scenario: 停在頁面時檢視權限被關掉側欄外觀切換照常

- **WHEN** 使用者停在個人設定頁（目前是淺色），之後 `account.profile.view` 被關掉，他沒有切換頁籤，點側欄的淺色／深色切換
- **THEN** 整站外觀立刻變成深色（根元素的 `data-theme` 為 `dark`），沒有被擋下

#### Scenario: 無權限不顯示成平台暫時沒有回應

- **WHEN** 個人設定頁開在作用中的頁籤，`account.profile.view` 被關掉之後，頁面的下一次讀取 `GET /api/v1/current-profile` 回覆 `403 PERMISSION_DENIED`
- **THEN** 內容區是「無法開啟個人設定」的無權限畫面
- **AND** 畫面上沒有「平台暫時沒有回應，請稍後再試。」、沒有「重試」，也沒有任何個人資料

#### Scenario: 鎖住之後檢視也被關掉，下一次儲存換成無權限畫面

- **WHEN** 個人設定頁已是鎖住的樣子（`account.profile.edit` 關掉），使用者停在頁面時 `account.profile.view` 也被關掉，他切了一個通知開關並點「儲存設定」
- **THEN** `PUT /api/v1/notification-preferences` 回覆 `403 PERMISSION_DENIED`，通知偏好沒有存起來
- **AND** 這個頁籤的內容區從鎖住的樣子換成「無法開啟個人設定」的無權限畫面
- **AND** 從送出到換成無權限畫面之前，畫面一直是鎖住的樣子，沒有出現整頁的骨架

### Requirement: 個人設定頁只在進入、切回與被擋下後的重查時讀取

個人設定頁的個人資料與通知設定，在可編輯、鎖住與無權限三種狀態下都 MUST NOT 因瀏覽器視窗重新取得焦點或網路恢復連線而重讀，畫面維持原樣；權限的變化只在進入頁面、切回頁籤或被擋下之後的那一次重查時反映。讀取或寫入被拒絕之後，這兩個讀取 SHALL 暫停，只在重查結果是仍可進入時恢復，不反覆送出會被拒絕的請求。重查時平台沒有回應，畫面 SHALL 在頁首下方顯示「平台暫時沒有回應，請稍後再試。」與「重試」，MUST NOT 當成無權限；使用者點「重試」時再重查一次。

來源：規格 07-02 §權限或資料失效 第 4、5 條、Q12；主規格 `workspace-tabs`「切回時權限或資料失效顯示攔阻畫面且不自動關閉」；規格 01-04 §權限設定收窄這一頁時 第 2、3 條、Q9；主規格 `account-profile`「平台沒有回應時顯示可重試的說明」；本 change `system-design.md` §前端落點（`lib/use-access-loss.ts`、`use-profile-data.ts` 兩列）。

#### Scenario: 可編輯時視窗回焦不重讀

- **WHEN** 個人設定頁是可編輯的樣子，使用者在姓名欄改了字還沒儲存，這時 `account.profile.edit` 被關掉，瀏覽器視窗失去焦點再取得焦點
- **THEN** 沒有送出 `GET /api/v1/current-profile` 或 `GET /api/v1/notification-preferences`；畫面仍是可編輯的樣子，剛改的姓名還在

#### Scenario: 鎖住時視窗回焦不重讀

- **WHEN** 個人設定頁是鎖住的樣子，之後 `account.profile.edit` 又被打開，瀏覽器視窗失去焦點再取得焦點
- **THEN** 沒有送出這兩個讀取，畫面仍是鎖住的樣子

#### Scenario: 恢復連線時不重讀

- **WHEN** 個人設定頁是可編輯的樣子，瀏覽器先離線、再恢復連線
- **THEN** 沒有送出 `GET /api/v1/current-profile` 或 `GET /api/v1/notification-preferences`，畫面維持原樣

#### Scenario: 被擋下後只重查一次

- **WHEN** 個人設定頁開在一個頁籤，`account.profile.view` 被關掉之後使用者切回那個頁籤，個人資料的讀取回覆 `403 PERMISSION_DENIED`
- **THEN** 等到沒有請求在途時，`GET /api/v1/current-profile` 一共只送出兩次：切回時的讀取與被拒絕後的那一次重查
- **AND** 畫面停在無權限畫面，之後視窗回焦也沒有再送出這兩個讀取

#### Scenario: 重查時平台沒有回應可以重試

- **WHEN** 個人設定頁開在一個頁籤，`account.profile.view` 被關掉之後使用者切回那個頁籤，個人資料的讀取回覆 `403 PERMISSION_DENIED`，接著重查的 `GET /api/v1/current-profile` 連線失敗
- **THEN** 頁首下方顯示「平台暫時沒有回應，請稍後再試。」與「重試」，內容區不是「無法開啟個人設定」的無權限畫面
- **AND** 使用者點「重試」後再送出一次 `GET /api/v1/current-profile`，這次回覆 `403 PERMISSION_DENIED`，內容區換成「無法開啟個人設定」的無權限畫面

### Requirement: 編輯個人資料與密碼被關掉時個人設定頁鎖住四個區段

`canEdit` 為 `false` 時，個人設定頁 SHALL 在頁首下方、五個區塊之上顯示資訊樣式的說明「目前的權限設定讓你無法修改個人資料與密碼。請聯絡平台維運人員檢查權限設定。」；個人資料、換 Email、連結 Google 帳號三區只以純文字顯示目前的值（聯絡方式沒填顯示「—」），密碼設定只留區段標題、留在原位。這四個區段 MUST NOT 有任何輸入欄位（含停用的）、按鈕、區段說明或操作提示。偏好設定與通知設定照常可改。

來源：規格 01-04 §權限設定收窄這一頁時 第 6–9、16 條、§資料欄位 的註、§卡控機制、§邊界情況（切回頁籤、關掉又打開）、Q62、Q66；Ready gate 核可的 artifact（#1004）；`clarification.md` U1、U2；Scenario 01-04-S182–S184、S190、S193、S203、S206。

#### Scenario: 編輯權限關掉時四個區段被鎖住

- **WHEN** 這個部署有設定 Google 登入與寄信服務，權限設定把平台成員的 `account.profile.edit` 關掉、`account.profile.view` 開著；姓名「陳小明」、聯絡方式為空、Email 為 `ms.chen@gmail.com`、有本地密碼、已連結 Google（`googleEmail` 為 `ming.chen@gmail.com`）的平台成員開啟 `/account/profile`
- **THEN** 頁首之後、第一個區塊之前顯示「目前的權限設定讓你無法修改個人資料與密碼。請聯絡平台維運人員檢查權限設定。」
- **AND** 個人資料區塊只以文字顯示「陳小明」、聯絡方式「—」與 `ms.***@gmail.com`（可存取名稱「電子郵件（已遮蔽）」）；連結 Google 帳號區塊只顯示「已連結」與 `ming.chen@gmail.com`；密碼設定區塊只有標題「密碼設定」
- **AND** 這四個區塊裡沒有任何輸入欄位（含停用的），沒有「儲存」「變更」「修改密碼」「更換 Google 帳號」等按鈕，頭像不在 Tab 順序；五個區塊的順序與可編輯時相同

#### Scenario: 英文介面的鎖住說明

- **WHEN** 介面是英文，`account.profile.edit` 關掉、`account.profile.view` 開著，使用者開啟 `/account/profile`
- **THEN** 頁首下方顯示 `Your current permissions don't allow you to change your profile or password. Contact your platform operator to check the permission settings.`

#### Scenario: 編輯權限關掉時照常改外觀模式

- **WHEN** `account.profile.edit` 關掉，使用者在個人設定頁（目前是淺色）的偏好設定點「深色」
- **THEN** 整站外觀立刻變成深色，「深色」標示為已選取

#### Scenario: 切回頁籤時換成鎖住的呈現

- **WHEN** 個人設定頁開在一個頁籤、四個區段可以編輯，使用者在別的頁籤時 `account.profile.edit` 被關掉，他切回個人設定的頁籤
- **THEN** 重新讀取之後，頁首下方出現「目前的權限設定讓你無法修改個人資料與密碼。請聯絡平台維運人員檢查權限設定。」，個人資料、換 Email、連結 Google 帳號只顯示目前的值，密碼設定只留區段標題，沒有編輯、儲存、變更、連結等按鈕

#### Scenario: 編輯權限恢復後四個區段恢復可以改

- **WHEN** `account.profile.edit` 被關掉之後又被打開，使用者重新開啟個人設定頁
- **THEN** 個人資料有姓名與聯絡方式的輸入欄與「儲存」，Email 列有「變更」，密碼設定有密碼欄與按鈕
- **AND** 頁首下方沒有「目前的權限設定讓你無法修改個人資料與密碼。請聯絡平台維運人員檢查權限設定。」，使用者不需要重新登入

#### Scenario: 鎖住時不顯示三句提示

- **WHEN** 權限設定關掉 `account.profile.edit`；這個部署沒有設定寄信服務；帳號已連結 Google 帳號、沒有本地密碼；使用者開啟個人設定頁
- **THEN** 畫面上沒有「這個 Label Suite 還沒有設定寄信服務…」那一行說明、沒有密碼設定區塊的「設定密碼後即可同時使用 Email / Password 登入」，也沒有「設定密碼後才能更換 Google 帳號」
- **AND** 連結 Google 帳號區塊沒有「目前不提供解除連結。」

#### Scenario: 系統管理員與 Seeder 管理員的編輯權限也會被關掉

- **WHEN** 權限設定把系統管理員的 `account.profile.edit` 關掉、`account.profile.view` 開著，系統管理員與 Seeder 管理員分別開啟 `/account/profile`
- **THEN** 兩人都看到鎖住的樣子：頁首下方顯示「目前的權限設定讓你無法修改個人資料與密碼。請聯絡平台維運人員檢查權限設定。」，個人資料、換 Email、連結 Google 帳號只顯示目前的值，密碼設定只留區段標題，沒有編輯、儲存、變更、連結等按鈕

#### Scenario: 讀到能不能編輯之前不畫可編輯的表單

- **WHEN** `account.profile.edit` 關掉，使用者開啟個人設定頁，`GET /api/v1/current-profile` 還沒回應
- **THEN** 畫面只有骨架，沒有任何輸入欄位或「儲存」按鈕
- **AND** 回應到了之後直接顯示鎖住的樣子，過程中沒有出現過可編輯的表單

### Requirement: 停在個人設定頁時編輯被關掉，送出被鎖區段後換成鎖住的樣子

使用者停在個人設定頁時「編輯個人資料與密碼」被關掉，他在個人資料、換 Email（含重新寄送驗證信）、密碼設定或連結 Google 帳號送出時，這次送出 SHALL 不生效、什麼都不改；頁面直接換成鎖住的樣子，已填的內容丟掉（含換 Email 的輸入狀態），MUST NOT 顯示錯誤橫幅、Toast 或其他說明，焦點移到頁首主標題。「檢視個人設定頁」也已被關掉時，改換成無權限畫面。

來源：規格 01-04 §權限設定收窄這一頁時 第 3、10、15 條、§卡控機制、Q63、Q64；`clarification.md` 待決 3；`ui-design.md` §畫面狀態（從「可編輯」變成鎖住）；Scenario 01-04-S197。

#### Scenario: 停在頁面時編輯權限被關掉後送出被鎖區段

- **WHEN** 使用者在個人設定頁把姓名「陳小明」改成「陳大明」還沒儲存，這時 `account.profile.edit` 被關掉，他點個人資料區塊的「儲存」
- **THEN** `PATCH /api/v1/current-profile` 回覆 `403 PERMISSION_DENIED`，之後 `GET /api/v1/current-profile` 的 `data.name` 仍是「陳小明」
- **AND** 頁面換成鎖住的樣子：頁首下方出現「目前的權限設定讓你無法修改個人資料與密碼。請聯絡平台維運人員檢查權限設定。」，個人資料、換 Email、連結 Google 帳號只顯示目前的值，密碼設定只留區段標題
- **AND** 畫面上沒有「陳大明」，沒有錯誤橫幅、Toast 或其他說明，焦點在頁首主標題「個人設定」上
- **AND** 從送出到換成鎖住的樣子之間，畫面一直保留上次的內容，沒有出現整頁的骨架或無權限畫面

#### Scenario: 停在換 Email 輸入狀態時編輯權限被關掉

- **WHEN** 有本地密碼的使用者在「變更電子郵件」輸入狀態填了新 Email 與現有密碼，這時 `account.profile.edit` 被關掉，他點「下一步」
- **THEN** `POST /api/v1/email-changes` 回覆 `403 PERMISSION_DENIED`，沒有寄信，`GET /api/v1/current-profile` 的 `data.pendingEmailChange` 為 `null`
- **AND** 畫面回到五個區塊並換成鎖住的樣子，沒有輸入狀態、沒有剛填的新 Email，也沒有其他說明

#### Scenario: 停在頁面時兩格都被關掉後送出

- **WHEN** 使用者在個人設定頁改了姓名還沒儲存，這時 `account.profile.edit` 與 `account.profile.view` 都被關掉，他點「儲存」
- **THEN** 姓名沒有改變；這個頁籤的內容區換成「無法開啟個人設定」的無權限畫面，不是鎖住的樣子

#### Scenario: 鎖住之後通知設定照常可存

- **WHEN** Scenario「停在頁面時編輯權限被關掉後送出被鎖區段」之後頁面已是鎖住的樣子，使用者切了一個通知開關並點「儲存設定」
- **THEN** `PUT /api/v1/notification-preferences` 回覆 `200`，畫面顯示與 Scenario「儲存通知設定」相同的儲存成功提示，頁面仍是鎖住的樣子

### Requirement: 個人設定的寫入要兩格都開著才放行

個人資料（`PATCH /api/v1/current-profile`、`PUT /api/v1/current-profile-avatar`）、密碼、換 Email（送出與重新寄送）以及連結、更換 Google 帳號（開始與完成）的寫入，SHALL 要呼叫者系統角色的「檢視個人設定頁」與「編輯個人資料與密碼」兩格都開著；任一格關掉一律回 `403 PERMISSION_DENIED`、什麼都不改，回應不說是哪一格。通知設定的儲存只看「檢視個人設定頁」，見 `notification-preferences`。

來源：規格 01-04 §權限設定收窄這一頁時 第 3、5、12 條、§卡控機制（繞過畫面送出、停在頁面時檢視被關掉）、Q62、Q64；`system-design.md` §關鍵情境（S177、S194、S195 那一張的「任一讀寫」）；Scenario 01-04-S186。

#### Scenario: 編輯權限關掉時繞過畫面送出被拒

- **WHEN** 權限設定把平台成員的 `account.profile.edit` 關掉，平台成員繞過畫面以 body `{"name": "新名字", "contactInfo": ""}` 送出 `PATCH /api/v1/current-profile`
- **THEN** 系統回覆 `403`，`code` 為 `"PERMISSION_DENIED"`，`data` 為 `null`；之後 `GET /api/v1/current-profile` 的 `data.name` 沒有改變

#### Scenario: 編輯權限關掉時四個區段的寫入都被拒

- **WHEN** 權限設定把平台成員的 `account.profile.edit` 關掉、`account.profile.view` 開著，平台成員帶著登入 cookie 與 `X-CSRF-Token`、以合法的 body 分別送出 `PATCH /api/v1/current-profile`、`PUT /api/v1/current-profile-avatar`、`PUT /api/v1/current-password`、`POST /api/v1/email-changes`、`POST /api/v1/email-change-resends`、`POST /api/v1/google-link-authorizations`、`POST /api/v1/google-links`、`POST /api/v1/google-link-change-authorizations`、`POST /api/v1/google-link-changes`
- **THEN** 九次都回覆 `403 PERMISSION_DENIED`，`code` 與 `message` 都相同
- **AND** 姓名、頭像、密碼、待驗證的 Email 變更與連結的 Google 帳號都沒有改變，沒有寄信，沒有設定 `__Host-ls_oidc`

#### Scenario: 檢視權限關掉時寫入也被拒

- **WHEN** 權限設定把平台成員的 `account.profile.view` 關掉、`account.profile.edit` 開著，平台成員以合法的 body 送出上一個 Scenario 的九個寫入
- **THEN** 九次都回覆 `403 PERMISSION_DENIED`，什麼都沒有改變

### Requirement: 編輯個人資料與密碼只管個人設定頁上的操作

「編輯個人資料與密碼」被關掉 MUST NOT 影響未登入時的流程：用忘記密碼信的連結設定新密碼，以及在登入頁用 Google 帳號登入時的自動連結，都 SHALL 照常完成。這一格管的只有個人設定頁上的操作與點信裡的換 Email 驗證連結。

來源：規格 01-04 §權限設定收窄這一頁時 第 13、14 條、§邊界情況（忘了密碼或用 Google 登入、帳號外洩）、Q62、Q68；規格 01-03 §申請重設密碼；規格 01-01 §用 Google 帳號登入；Scenario 01-04-S204、S205。

#### Scenario: 編輯權限關掉時忘記密碼重設照常

- **WHEN** 帳號所屬系統角色的 `account.profile.edit` 被關掉，這個部署有設定寄信服務；使用者沒有登入，用忘記密碼重設信裡還有效的連結設定一組合規則的新密碼
- **THEN** `POST /api/v1/password-link-redemptions` 回覆 `200`，之後以這個帳號的 Email 與新密碼送出 `POST /api/v1/sessions` 回覆 `201`

#### Scenario: 編輯權限關掉時 Google 登入照常自動連結

- **WHEN** 平台上有一個還沒連結 Google 帳號的帳號，它所屬系統角色的 `account.profile.edit` 被關掉；某個 Google 帳號的 Email 與它相同、Google 回報已驗證，在登入頁用這個 Google 帳號登入
- **THEN** `POST /api/v1/google-sessions` 回覆 `201`，`data.user.id` 是那個帳號，畫面進入平台
- **AND** 以這一段登入狀態送出 `GET /api/v1/current-profile`，`data.googleLinked` 為 `true`、`data.canEdit` 為 `false`
