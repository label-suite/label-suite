## MODIFIED Requirements

### Requirement: 個人資料只回本人可見且遮蔽過的欄位

`GET /api/v1/current-profile` SHALL 回 `200`，`data` 恰好含 `name`、`contactInfo`、`maskedEmail`、`hasPassword`、`googleLinked`、`googleEmail`、`pendingEmailChange`、`emailChangeAvailable`、`avatarUrl` 九個欄位，內容都屬於呼叫者自己的帳號。回應 MUST NOT 含目前的完整 Email、密碼雜湊、Google 帳號的內部識別、憑證版本、系統角色、帳號狀態、換 Email 連結的權杖、雜湊或到期時間，或任何帳號、登入狀態識別碼。三種系統角色讀到的欄位相同。`avatarUrl` 為本人當前私有版本的相對網址，無自訂圖或舊資料無法辨認時為 JSON null。

來源：規格 01-04 §個人資料 第 1 條、§換 Email 第 10、14 條、§資料欄位、§資料欄位 的註「這一頁不顯示也不編輯系統角色、帳號狀態」、Q46；PRD §權限矩陣「01 帳號」`R (o)`；`api-contract.md` §getCurrentProfile Response、§欄位遮蔽；security-agent-rules S4。

#### Scenario: 個人資料的回應只含六個欄位

- **WHEN** Email 為 `ms.chen@gmail.com`、姓名「陳小明」、聯絡方式為空、有本地密碼、沒有自訂頭像、沒有連結 Google、沒有待驗證的 Email 變更的平台成員，在有設定寄信服務的部署送出 `GET /api/v1/current-profile`
- **THEN** 系統回覆 `200`，`data` 恰好是 `{"name": "陳小明", "contactInfo": "", "maskedEmail": "ms.***@gmail.com", "hasPassword": true, "googleLinked": false, "googleEmail": null, "pendingEmailChange": null, "emailChangeAvailable": true, "avatarUrl": null}`
- **AND** 回應 body 序列化後不含 `ms.chen@gmail.com`，也沒有 `email`、`hashedPassword`、`googleSubject`、`credentialVersion`、`role`、`isActive`、`isSeeder`、`id` 任何一個頂層鍵

#### Scenario: Email 遮住本地部分

- **WHEN** 帳號 Email 分別為 `ms.chen@gmail.com`、`abcd@example.org`、`abc@example.org`、`a@example.org`，各自送出 `GET /api/v1/current-profile`
- **THEN** `data.maskedEmail` 依序是 `ms.***@gmail.com`、`abc***@example.org`、`a***@example.org`、`a***@example.org`

#### Scenario: 系統管理員讀到相同形狀的個人資料

- **WHEN** 系統管理員與 Seeder 管理員各自送出 `GET /api/v1/current-profile`
- **THEN** 兩者的 `data` 都恰好含同樣九個鍵，內容是各自帳號的資料

#### Scenario: 個人設定頁的 Email 只顯示遮蔽字串

- **WHEN** Email 為 `ms.chen@gmail.com` 的使用者開啟 `/account/profile`
- **THEN** 個人資料區塊的 Email 列顯示 `ms.***@gmail.com`，值是唯讀的，可存取名稱為「電子郵件（已遮蔽）」，同一列右側有「變更」按鈕（可存取名稱「變更電子郵件」）
- **AND** 整個頁面找不到 `ms.chen@gmail.com` 這個字串

#### Scenario: 讀取權限被關掉時回 403

- **WHEN** 角色權限設定把平台成員的 `account.profile.view` 關掉，平台成員送出 `GET /api/v1/current-profile`
- **THEN** 系統回覆 `403`，`code` 為 `"PERMISSION_DENIED"`，`data` 為 `null`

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

## ADDED Requirements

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

有頭像異動時同一個儲存動作 SHALL 以一個 `PUT /api/v1/current-profile-avatar` 送出 multipart；必填文字 `name`、`contactInfo` 使用既有驗證，`avatarAction=replace` 要求一個 `avatar` 檔，`remove` 不附檔案。成功回 200 及九欄本人資料。三項變更 SHALL 一起生效。只有確認成功且送出的帳號仍有效才可更新個人設定及登入者資料。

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

個人資料 GET、文字 PATCH 與頭像 PUT SHALL 接受選用的 `X-Expected-Account-Id`（UUID）。資源歸屬一律取自已授權的登入帳號。舊客戶端可省略標頭，依既有本人權限讀寫。個人設定表單的查詢、首次儲存及後續每次重送 MUST 帶入表單所屬帳號的識別碼。

來源：01-04 §使用角色、§業務流程「改個人資料」；PRD §權限矩陣「01 帳號」；`api-contract.md` §個人資料表單的帳號標頭。

#### Scenario: 相符或省略標頭均可依本人權限讀寫

- **WHEN** 已取得對應權限，個人資料 GET、文字 PATCH 或頭像 PUT 帶有相符的帳號 UUID，或舊客戶端省略該標頭
- **THEN** 合法請求回 200 且僅回本人九欄資料，寫入只作用於本人；寫入仍須通過既有 CSRF 檢查。

#### Scenario: 帳號條件不符或格式無效時拒絕請求

- **WHEN** 已取得對應權限，但上述任一請求的帳號條件不符或 UUID 格式無效
- **THEN** 帳號不符回 403 `PERMISSION_DENIED`，在讀寫個人資料或解析 multipart 前拒絕；格式無效回 422 `VALIDATION_FAILED`，欄位錯誤指向 header。錯誤回應的 `data` 為 null，且不含帳號識別值。姓名、聯絡方式及已儲存的圖片都維持原值。

### Requirement: 當前私人圖片僅本人可讀

已登入者 SHALL 能以 `GET /api/v1/current-profile-avatar?v=<版本>` 讀自己的當前圖片，版本為 64 個小寫十六進位字元。回應只傳原始圖片，有正確的 image/jpeg、image/png 或 image/webp、`Cache-Control: private, no-store` 與 `X-Content-Type-Options: nosniff`。圖片與表單不得暴露檔名、儲存鍵、內部路徑、任務、答案或測試集資訊。

來源：01-04 §頭像 S11、S15；PRD §權限矩陣；security-agent-rules S3、S6；clarification Q1。

#### Scenario: 舊網址或他人版本讀不到圖片

- **WHEN** 合法格式的版本屬於另一個帳號、已被替換或移除，或指向不存在／不安全的檔案
- **THEN** 平台成員、管理員、Seeder 管理員均收到相同的 404 NOT_FOUND；缺少版本或格式無效回 422，錯誤指向 query/v。替換或移除一經提交，舊網址立即失效。

#### Scenario: 讀寫權限與特殊身分

- **WHEN** 未登入者嘗試讀寫圖片，或有效登入者在讀／寫權限被關閉時呼叫對應操作，或寫入缺少有效 CSRF
- **THEN** 未登入且寫入具有效 CSRF 的請求與未登入讀取回 401 AUTH_REQUIRED；已登入但權限格關閉回 403 PERMISSION_DENIED，寫入 CSRF 無效回 403 CSRF_FAILED。所有錯誤均無圖片或他人資料。
- **AND** 一般平台成員即使擔任標記員，也只取得九欄本人資料和本人當前圖片；管理員具同一資料邊界，均無標準答案與測試集識別。
