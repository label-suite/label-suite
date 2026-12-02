# account-profile Specification

## Purpose

定義已登入者在個人設定頁維護自己帳號的可觀察行為：頁面的區塊與進出、個人資料（姓名、聯絡方式、遮住一部分的唯讀 Email）的讀取與儲存、偏好設定與語言切換、不同螢幕寬度與平台沒有回應時的呈現；只能讀寫呼叫者自己的帳號。

## Requirements

### Requirement: 個人設定頁依序顯示區塊

已登入者開啟 `/account/profile` 時，畫面 SHALL 在登入後外殼內顯示主標題「個人設定」、副標題「管理你的個人資料與帳號安全」，並依序顯示個人資料、偏好設定、密碼設定、通知設定、連結 Google 帳號五個區塊。這個部署沒有設定 Google 登入時 MUST NOT 顯示「連結 Google 帳號」區塊，只有前四個。平台成員、系統管理員與 Seeder 管理員看到的區塊與控制項 MUST 相同。

來源：規格 01-04 §頁面的內容 第 1–3 條、§卡控機制「這個部署沒有設定 Google 登入」、§已確認決議 Q26；Scenario「頁面依序顯示五個區塊」（01-04-S01）、「沒有設定 Google 登入時不顯示連結區塊」（01-04-S68）；PRD §權限矩陣「01 帳號」。

#### Scenario: 頁面依序顯示五個區塊

- **WHEN** 這個部署有設定 Google 登入，介面語言為繁體中文，已登入的平台成員開啟 `/account/profile`
- **THEN** 頁面只有一個 `h1`，文字為「個人設定」，副標題為「管理你的個人資料與帳號安全」
- **AND** 五個區塊的標題依序是「個人資料」「偏好設定」「密碼設定」「通知設定」「連結 Google 帳號」

#### Scenario: 沒有設定 Google 登入時不顯示連結區塊

- **WHEN** 這個部署沒有設定 Google 登入（`GET /api/v1/auth-options` 的 `data.googleEnabled` 為 `false`），已登入的使用者開啟 `/account/profile`
- **THEN** 頁面依序只有「個人資料」「偏好設定」「密碼設定」「通知設定」四個區塊，畫面上找不到「連結 Google 帳號」區塊與連結 Google 的按鈕

#### Scenario: 三種系統角色看到同一個頁面

- **WHEN** 這個部署有設定 Google 登入，平台成員、系統管理員、Seeder 管理員分別開啟 `/account/profile`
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

`GET /api/v1/current-profile` SHALL 回 `200`，`data` 恰好含 `name`、`contactInfo`、`maskedEmail`、`hasPassword`、`googleLinked`、`googleEmail`、`pendingEmailChange`、`emailChangeAvailable` 八個欄位，內容都屬於呼叫者自己的帳號。回應 MUST NOT 含目前的完整 Email、密碼雜湊、Google 帳號的內部識別、憑證版本、系統角色、帳號狀態、換 Email 連結的權杖、雜湊或到期時間，或任何帳號、登入狀態識別碼。三種系統角色讀到的欄位相同。

來源：規格 01-04 §個人資料 第 1 條、§換 Email 第 10、14 條、§資料欄位、§資料欄位 的註「這一頁不顯示也不編輯系統角色、帳號狀態」、Q46；PRD §權限矩陣「01 帳號」`R (o)`；`api-contract.md` §getCurrentProfile Response、§欄位遮蔽；security-agent-rules S4。

#### Scenario: 個人資料的回應只含六個欄位

- **WHEN** Email 為 `ms.chen@gmail.com`、姓名「陳小明」、聯絡方式為空、有本地密碼、沒有連結 Google、沒有待驗證的 Email 變更的平台成員，在有設定寄信服務的部署送出 `GET /api/v1/current-profile`
- **THEN** 系統回覆 `200`，`data` 恰好是 `{"name": "陳小明", "contactInfo": "", "maskedEmail": "ms.***@gmail.com", "hasPassword": true, "googleLinked": false, "googleEmail": null, "pendingEmailChange": null, "emailChangeAvailable": true}`
- **AND** 回應 body 序列化後不含 `ms.chen@gmail.com`，也沒有 `email`、`hashedPassword`、`googleSubject`、`credentialVersion`、`role`、`isActive`、`isSeeder`、`id` 任何一個頂層鍵

#### Scenario: Email 遮住本地部分

- **WHEN** 帳號 Email 分別為 `ms.chen@gmail.com`、`abcd@example.org`、`abc@example.org`、`a@example.org`，各自送出 `GET /api/v1/current-profile`
- **THEN** `data.maskedEmail` 依序是 `ms.***@gmail.com`、`abc***@example.org`、`a***@example.org`、`a***@example.org`

#### Scenario: 系統管理員讀到相同形狀的個人資料

- **WHEN** 系統管理員與 Seeder 管理員各自送出 `GET /api/v1/current-profile`
- **THEN** 兩者的 `data` 都恰好含同樣八個鍵，內容是各自帳號的資料

#### Scenario: 個人設定頁的 Email 只顯示遮蔽字串

- **WHEN** Email 為 `ms.chen@gmail.com` 的使用者開啟 `/account/profile`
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

`PATCH /api/v1/current-profile` SHALL 以 body 的 `name` 與 `contactInfo` 更新呼叫者自己的帳號並回 `200`，`data` 是更新後的個人資料（欄位與遮蔽同讀取）。姓名存去掉前後空白後的值；聯絡方式照原樣存，可以是空字串。畫面儲存成功時顯示儲存成功、不跳頁，側欄的名稱與首字縮寫 MUST 不經重新整理就換成新的。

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
- **THEN** 回覆 `200`，`data` 恰好含八個鍵，`pendingEmailChange` 與讀取時相同
