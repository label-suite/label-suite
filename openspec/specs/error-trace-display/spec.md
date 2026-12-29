# error-trace-display Specification

## Purpose

規定畫面上的通用錯誤（例如「平台暫時沒有回應，請稍後再試。」）在那次失敗帶有追蹤碼時，怎麼在說明下方附上追蹤碼那一行與「複製」按鈕，讓使用者能把追蹤碼交給系統管理員，在伺服器紀錄裡找到那一次失敗。

## Requirements

### Requirement: 通用錯誤附上追蹤碼

畫面顯示原規格定義的通用錯誤說明、而那次失敗帶有追蹤碼時，說明下方 SHALL 多一行次要文字色的「追蹤碼：{追蹤碼}」（英文介面為 `Trace ID: {追蹤碼}`），旁邊有一個「複製」按鈕（英文 `Copy`）。追蹤碼 MUST 完整顯示，不截短、不加刪節號、不改大小寫；這一行 MUST NOT 帶出錯誤外層的 `code`、`message`、`timestamp`、HTTP 狀態碼、API 路徑或堆疊。追蹤碼取自那次失敗回應的錯誤外層 `traceId`；回應不是錯誤外層時取回應標頭 `X-Correlation-ID`。說明句的字面、出現與消失時機都照原規格。

來源：規格 07-01 §卡控機制「系統要向使用者顯示錯誤」「畫面顯示『平台暫時沒有回應』這類通用錯誤，而這次失敗帶有追蹤碼」；Scenario 07-01-S74「通用錯誤附上追蹤碼」；§已確認決議 Q25、Q26；api-agent-rules A7 §正例「`5xx`」、A7 §禁止。

#### Scenario: 通用錯誤附上追蹤碼

- **WHEN** 介面語言為 `zh-TW`，未登入者在 `/account/forgot-password` 送出 Email，`POST /api/v1/password-reset-requests` 回覆 `500`，body 為 `{"success": false, "code": "INTERNAL_ERROR", "message": "系統發生錯誤", "data": null, "timestamp": "2026-12-06T08:00:00.000Z", "traceId": "9c1d7e2a", "errors": null}`
- **THEN** 錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，正下方一行以次要文字色顯示「追蹤碼：9c1d7e2a」，旁邊有一個可見字為「複製」的按鈕
- **AND** 畫面上任何位置都沒有 `INTERNAL_ERROR`、「系統發生錯誤」、`500`、`2026-12-06T08:00:00.000Z` 或 `/api/v1/password-reset-requests`

#### Scenario: 英文介面的追蹤碼那一行

- **WHEN** 介面語言為 `en`，同上一個 Scenario 的失敗
- **THEN** 錯誤橫幅顯示 `The platform is not responding. Please try again later.`，正下方一行為 `Trace ID: 9c1d7e2a`，旁邊按鈕的可見字為 `Copy`

#### Scenario: 長追蹤碼完整顯示且不撐破版面

- **WHEN** 視窗寬度分別為 390px 與 1470px，同上一個 Scenario 的失敗，但 `traceId` 為 64 個字元
- **THEN** 那一行包含完整的 64 個字元，沒有刪節號
- **AND** 錯誤橫幅與頁面的 `scrollWidth` 都不大於各自的 `clientWidth`

#### Scenario: 非外層回應以回應標頭的追蹤碼為準

- **WHEN** `POST /api/v1/password-reset-requests` 回覆 `502`、body 是 HTML、回應標頭帶 `X-Correlation-ID: 3f2e1d0c-aaaa-4bbb-8ccc-0123456789ab`
- **THEN** 錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，下方一行為「追蹤碼：3f2e1d0c-aaaa-4bbb-8ccc-0123456789ab」
- **AND** 畫面上沒有任何那份 HTML 的內容

### Requirement: 沒有追蹤碼時不顯示那一行

通用錯誤的那次失敗沒有追蹤碼時，畫面 SHALL 只顯示原規格的說明句，MUST NOT 出現「追蹤碼」字樣、「複製」按鈕、空白列或「無」之類的替代字。沒有追蹤碼的情況包括：請求沒有送達（斷線）、逾時、回應既不是錯誤外層也沒有 `X-Correlation-ID` 標頭，以及取得的值不完全符合 `^[A-Za-z0-9-]{8,64}$`。

來源：規格 07-01 §卡控機制「通用錯誤的這次失敗沒有追蹤碼（請求沒有送達，例如斷線或逾時）」；Scenario 07-01-S75「沒有追蹤碼時不顯示那一行」；§已確認決議 Q26；`AGENTS.md` Hard Rule 9。

#### Scenario: 沒有追蹤碼時不顯示那一行

- **WHEN** 未登入者在 `/account/login` 送出 Email 與密碼，`POST /api/v1/sessions` 因斷線沒有收到任何回應
- **THEN** 錯誤橫幅只顯示「平台暫時沒有回應，請稍後再試。」，橫幅內沒有「追蹤碼」字樣，也沒有可存取名稱為「複製追蹤碼」的按鈕
- **AND** 橫幅在說明句之下沒有多出的空白列

#### Scenario: 逾時沒有追蹤碼

- **WHEN** 同上，`POST /api/v1/sessions` 逾時
- **THEN** 錯誤橫幅只顯示「平台暫時沒有回應，請稍後再試。」，沒有「追蹤碼」字樣與「複製」按鈕

#### Scenario: 代理自己回的錯誤頁沒有追蹤碼

- **WHEN** `POST /api/v1/sessions` 回覆 `502`、body 是 HTML，回應沒有 `X-Correlation-ID` 標頭
- **THEN** 錯誤橫幅只顯示「平台暫時沒有回應，請稍後再試。」，沒有「追蹤碼」字樣與「複製」按鈕

#### Scenario: 追蹤碼格式不合時當作沒有

- **WHEN** `POST /api/v1/sessions` 回覆 `502`、body 是 HTML，回應標頭 `X-Correlation-ID` 的值分別為 `abc1234`（7 個字元）、`<b>9c1d7e2a</b>` 與 65 個字元的英數字
- **THEN** 三種情況的錯誤橫幅都只顯示「平台暫時沒有回應，請稍後再試。」，沒有「追蹤碼」字樣與「複製」按鈕，畫面上也沒有那個標頭值

### Requirement: 只有通用錯誤說明附上追蹤碼

是否附上追蹤碼那一行 SHALL 只看兩件事：畫面顯示的是原規格的通用錯誤說明，且那次失敗帶有追蹤碼；MUST NOT 以 HTTP 狀態碼判斷，所以非 `5xx` 的失敗只要原規格讓畫面顯示通用說明，也照樣附上。原規格自己定義的其他說明（欄位錯誤、帳號或密碼錯誤、太頻繁、Email 已存在、寫入衝突、找不到帳號、Google 帳號沒有通過等）MUST NOT 附上這一行；無權限與找不到的整頁畫面也 MUST NOT 附上。例外只有規格逐一指定的，見 Requirement「規格指定的非通用說明也附上追蹤碼」。

來源：規格 07-01 §卡控機制「畫面顯示『平台暫時沒有回應』這類通用錯誤，而這次失敗帶有追蹤碼」；§已確認決議 Q26；規格 01-04 §已確認決議 Q9、Scenario 01-04-S104「同時送出造成的寫入失敗」；proposal §What Changes「觸發條件不限 5xx」（T1）。

#### Scenario: 帳號或密碼錯誤不附追蹤碼

- **WHEN** `POST /api/v1/sessions` 回覆 `401`，`code` 為 `ACCOUNT_INVALID_CREDENTIALS`、`traceId` 為 `9c1d7e2a`
- **THEN** 畫面顯示「帳號或密碼錯誤，請再試一次」，畫面上沒有「追蹤碼」字樣、`9c1d7e2a` 與「複製」按鈕

#### Scenario: 非 5xx 的失敗顯示通用說明時也附上追蹤碼

- **WHEN** 已登入的使用者在 `/account/profile` 的密碼設定區塊送出，`PUT /api/v1/current-password` 回覆 `409`，`code` 為 `ACCOUNT_UPDATE_CONFLICT`、`traceId` 為 `9c1d7e2a`
- **THEN** 密碼設定區塊顯示「平台暫時沒有回應，請稍後再試。」，下方一行為「追蹤碼：9c1d7e2a」與「複製」按鈕

#### Scenario: 欄位錯誤不附追蹤碼

- **WHEN** 已登入的使用者在 `/account/profile` 儲存個人資料，`PATCH /api/v1/current-profile` 回覆 `422`，`errors` 指出姓名欄有誤、`traceId` 為 `9c1d7e2a`
- **THEN** 姓名欄下方顯示該欄的錯誤，區塊內與欄位下方都沒有「追蹤碼」字樣與「複製」按鈕

#### Scenario: 使用者管理頁原規格自己的提示不附追蹤碼

- **WHEN** 系統管理員在 `/admin/user-management` 停用一個帳號，`PUT /api/v1/users/{userId}/account-status` 回覆 `409`，`code` 為 `ACCOUNT_UPDATE_CONFLICT`、`traceId` 為 `9c1d7e2a`
- **THEN** 跳出的提示顯示「這次的變更沒有儲存」與「同一時間有其他變更正在進行。列表已重新整理，請確認後再試一次。」，提示內沒有「追蹤碼」字樣與「複製」按鈕

#### Scenario: 無權限與找不到的畫面不附追蹤碼

- **WHEN** 頁面讀取一筆資料回覆 `404`，body 為 `{"success": false, "code": "NOT_FOUND", "message": "找不到指定的資源", "data": null, "timestamp": "2026-12-06T08:00:00.000Z", "traceId": "9c1d7e2a", "errors": null}`，頁面畫出找不到的畫面；另一次回覆 `403` 畫出無權限的畫面
- **THEN** 兩種畫面上都沒有「追蹤碼」字樣、`9c1d7e2a` 與「複製」按鈕

### Requirement: 四種錯誤呈現用同一行

表單錯誤橫幅、區塊載入失敗與區塊提示、區段內錯誤訊息、錯誤提示這四種呈現，附上的追蹤碼那一行 SHALL 是同一個樣子：同樣的字面、次要文字色、完整顯示與「複製」按鈕，位置在通用說明之下。有「重試」的呈現，「重試」 MUST 照原規格可按；錯誤提示附上這一行時 MUST 照原規格不自動消失。

來源：規格 07-01 §卡控機制「畫面顯示『平台暫時沒有回應』這類通用錯誤，而這次失敗帶有追蹤碼」（表單錯誤、區塊載入失敗、區段錯誤訊息與錯誤提示都用同一行）；Scenario 07-01-S78「表單錯誤附上追蹤碼」、07-01-S79「區塊載入失敗附上追蹤碼」、07-01-S80「區段錯誤訊息附上追蹤碼」、07-01-S81「錯誤提示附上追蹤碼」；§已確認決議 Q26。

#### Scenario: 表單錯誤附上追蹤碼

- **WHEN** 未登入者在 `/account/login` 送出 Email 與密碼，`POST /api/v1/sessions` 回覆 `500` 錯誤外層，`traceId` 為 `9c1d7e2a`
- **THEN** 登入表單上方的錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，下方一行為「追蹤碼：9c1d7e2a」與「複製」按鈕
- **AND** Email 與密碼兩欄仍是剛填的值

#### Scenario: 區塊載入失敗附上追蹤碼

- **WHEN** 系統管理員開啟 `/admin/user-management`，`GET /api/v1/users` 回覆 `503` 錯誤外層，`traceId` 為 `9c1d7e2a`
- **THEN** 列表位置的錯誤說明顯示「平台暫時沒有回應，請稍後再試。」，下方一行為「追蹤碼：9c1d7e2a」與「複製」按鈕
- **AND** 「重試」可以點；點下後再送出一次 `GET /api/v1/users`

#### Scenario: 區段錯誤訊息附上追蹤碼

- **WHEN** 已登入的使用者在 `/account/profile` 儲存個人資料，`PATCH /api/v1/current-profile` 回覆 `500` 錯誤外層，`traceId` 為 `9c1d7e2a`
- **THEN** 個人資料區塊以 `role="alert"` 顯示「平台暫時沒有回應，請稍後再試。」，下方一行為「追蹤碼：9c1d7e2a」與「複製」按鈕
- **AND** 姓名與聯絡方式欄仍是剛填的值，「儲存」可以再點；欄位的 `aria-describedby` 指到的說明只有那一句，不含追蹤碼

#### Scenario: 錯誤提示附上追蹤碼

- **WHEN** 系統管理員在 `/admin/user-management` 停用一個帳號，`PUT /api/v1/users/{userId}/account-status` 回覆 `500` 錯誤外層，`traceId` 為 `9c1d7e2a`
- **THEN** 跳出的錯誤提示顯示「這次的變更沒有儲存」與「平台暫時沒有回應，帳號維持原狀。請稍後再試。」，提示內最後一列為「追蹤碼：9c1d7e2a」與「複製」按鈕
- **AND** 時間前進 60 秒後提示仍在畫面上，按提示的關閉鈕才消失

### Requirement: 複製追蹤碼

按下「複製」 SHALL 把追蹤碼本身（不含「追蹤碼：」）寫進剪貼簿，按鈕可見字變成「已複製」（英文 `Copied`）約 2 秒後變回「複製」；期間再按一次 SHALL 重新寫入並重新計時。同一位置換成另一次失敗的追蹤碼時，按鈕 MUST 回到「複製」。「複製」 MUST NOT 送出它所在的表單，按下後焦點 MUST 留在按鈕上。

來源：規格 07-01 §卡控機制「畫面顯示『平台暫時沒有回應』這類通用錯誤，而這次失敗帶有追蹤碼」（按下後按鈕字變「已複製」約 2 秒）；Scenario 07-01-S76「複製追蹤碼」；§已確認決議 Q26；api-agent-rules A7 附註「A7 的 single-flight 與 correlation id」（追蹤碼不送第三方）。

#### Scenario: 複製追蹤碼

- **WHEN** 畫面顯示「追蹤碼：9c1d7e2a」，瀏覽器允許寫入剪貼簿，使用者點擊「複製」
- **THEN** 剪貼簿內容是 `9c1d7e2a`，按鈕可見字變成「已複製」
- **AND** 時間前進 2000 毫秒後按鈕可見字變回「複製」

#### Scenario: 複製不送出所在的表單

- **WHEN** 登入頁的錯誤橫幅顯示「追蹤碼：9c1d7e2a」，使用者點擊「複製」
- **THEN** 沒有送出新的 `POST /api/v1/sessions`，焦點在「複製」按鈕上

#### Scenario: 換成另一次失敗時按鈕回到複製

- **WHEN** `/account/verify-email` 的橫幅顯示「追蹤碼：9c1d7e2a」，使用者按「複製」後按鈕為「已複製」，接著按「重試」，`POST /api/v1/registration-verifications` 又回覆 `503` 錯誤外層，`traceId` 為 `7b6a5c4d`
- **THEN** 橫幅下方那一行變成「追蹤碼：7b6a5c4d」，旁邊按鈕的可見字為「複製」

### Requirement: 剪貼簿不允許寫入時改為選取追蹤碼

瀏覽器不允許寫入剪貼簿、或沒有提供剪貼簿功能時，按「複製」 SHALL 改為選取追蹤碼那段文字（只有追蹤碼，不含「追蹤碼：」），讓使用者自己複製；按鈕可見字 MUST 維持「複製」，畫面 MUST NOT 出現其他錯誤訊息，也不另外朗讀任何訊息。

來源：規格 07-01 §邊界情況「按『複製』時瀏覽器不允許寫入剪貼簿」；Scenario 07-01-S77「剪貼簿不允許寫入」；§已確認決議 Q26；proposal §What Changes「剪貼簿不允許寫入」（T2）。

#### Scenario: 剪貼簿不允許寫入

- **WHEN** 畫面顯示「追蹤碼：9c1d7e2a」，瀏覽器拒絕寫入剪貼簿，使用者點擊「複製」
- **THEN** 目前的文字選取範圍恰好是 `9c1d7e2a`，按鈕可見字維持「複製」
- **AND** 時間前進 2000 毫秒期間按鈕可見字一直是「複製」，畫面上沒有新增任何訊息

#### Scenario: 瀏覽器沒有剪貼簿功能

- **WHEN** 頁面在沒有剪貼簿功能的環境開啟，畫面顯示「追蹤碼：9c1d7e2a」，使用者點擊「複製」
- **THEN** 目前的文字選取範圍恰好是 `9c1d7e2a`，按鈕可見字維持「複製」，焦點在按鈕上

### Requirement: 複製按鈕的無障礙名稱

「複製」按鈕的可存取名稱 SHALL 固定為「複製追蹤碼」（英文 `Copy trace ID`），不隨可見字「複製」與「已複製」改變；複製成功時 SHALL 對螢幕閱讀器朗讀一次「已複製」（英文 `Copied`）。追蹤碼那一行出現時隨所在的錯誤說明一起被朗讀，MUST NOT 搶走焦點。

來源：規格 07-01 §卡控機制「畫面顯示『平台暫時沒有回應』這類通用錯誤，而這次失敗帶有追蹤碼」（無障礙名稱「複製追蹤碼」）；Scenario 07-01-S82「螢幕閱讀器讀出複製按鈕」；§已確認決議 Q26；「已複製」的朗讀與不搶焦點依 error-trace-id `ui-design.md` §無障礙。

#### Scenario: 螢幕閱讀器讀出複製按鈕

- **WHEN** 介面語言為 `zh-TW`，畫面顯示追蹤碼，使用者以鍵盤移到「複製」按鈕
- **THEN** 該按鈕的可存取名稱為「複製追蹤碼」
- **AND** 介面語言為 `en` 時，可存取名稱為 `Copy trace ID`

#### Scenario: 複製成功時朗讀已複製

- **WHEN** 使用者按下「複製」且寫入剪貼簿成功
- **THEN** 那一行內的狀態朗讀區域內容為「已複製」，按鈕的可存取名稱仍為「複製追蹤碼」
- **AND** 時間前進 2000 毫秒後朗讀區域為空

#### Scenario: 那一行出現時不搶焦點

- **WHEN** 登入送出失敗，錯誤橫幅帶著追蹤碼那一行出現
- **THEN** 焦點不在「複製」按鈕上

### Requirement: 追蹤碼隨說明一起出現與消失

追蹤碼那一行 SHALL 只在通用說明顯示時存在：說明依原規格消失（改欄位、換語言、再次送出等）時，那一行 MUST 同時消失；畫面 MUST NOT 出現只剩追蹤碼、沒有說明的狀態。重試後再失敗時，那一行 SHALL 換成新一次失敗的追蹤碼。

來源：規格 07-01 §卡控機制「畫面顯示『平台暫時沒有回應』這類通用錯誤，而這次失敗帶有追蹤碼」；規格 01-01 §用 Email 與密碼登入 第 16 條；Scenario 07-01-S74「通用錯誤附上追蹤碼」。

#### Scenario: 重新輸入時說明與追蹤碼一起消失

- **WHEN** 登入頁的錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」與「追蹤碼：9c1d7e2a」，使用者在 Email 欄輸入一個字
- **THEN** 錯誤橫幅不在畫面上，畫面上也沒有「追蹤碼」字樣與「複製」按鈕

#### Scenario: 再次失敗換成新的追蹤碼

- **WHEN** 忘記密碼頁顯示「追蹤碼：9c1d7e2a」，使用者再送出一次，`POST /api/v1/password-reset-requests` 回覆 `503` 錯誤外層，`traceId` 為 `7b6a5c4d`
- **THEN** 錯誤橫幅下方那一行為「追蹤碼：7b6a5c4d」，畫面上沒有 `9c1d7e2a`

### Requirement: 跨畫面帶過去的追蹤碼

失敗發生在一個畫面、說明在下一個畫面顯示時（檢查登入狀態失敗後被帶回登入頁、從 Google 回到登入頁、從 Google 回到個人設定頁），追蹤碼 SHALL 跟著說明一起帶到下一個畫面顯示。下一個畫面只有在帶來的說明本身是通用說明時（登入頁為「平台暫時沒有回應」那一種，個人設定頁為 Google 連結的通用說明）才讀追蹤碼，其他說明一併帶來的追蹤碼 MUST 當作沒有；讀到的值也 MUST 完全符合 `^[A-Za-z0-9-]{8,64}$`，不符合時當作沒有追蹤碼，只顯示說明。

來源：規格 07-01 §卡控機制「畫面顯示『平台暫時沒有回應』這類通用錯誤，而這次失敗帶有追蹤碼」；§已確認決議 Q25；規格 01-01 §用 Google 帳號登入；規格 01-05 §業務流程；規格 01-04 §已確認決議 Q9；`AGENTS.md` Hard Rule 9。

#### Scenario: 檢查登入狀態失敗後被帶回登入頁

- **WHEN** 未登入者開啟 `/dashboard/dashboard`，`GET /api/v1/current-session` 回覆 `503` 錯誤外層，`code` 為 `DATABASE_UNAVAILABLE`、`traceId` 為 `9c1d7e2a`
- **THEN** 網址變成 `/account/login`，錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，下方一行為「追蹤碼：9c1d7e2a」
- **AND** 畫面上沒有 `DATABASE_UNAVAILABLE` 或 `/api/v1/current-session`

#### Scenario: 從 Google 回到登入頁

- **WHEN** 使用者從 Google 回到 `/account/google/callback`，`POST /api/v1/google-sessions` 回覆 `500` 錯誤外層，`traceId` 為 `9c1d7e2a`
- **THEN** 網址變成 `/account/login`，錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，下方一行為「追蹤碼：9c1d7e2a」

#### Scenario: 從 Google 回到個人設定頁

- **WHEN** 已登入的使用者連結 Google 後回到 `/account/google/callback`，`POST /api/v1/google-links` 回覆 `500` 錯誤外層，`traceId` 為 `9c1d7e2a`
- **THEN** 網址變成 `/account/profile`，Google 區塊顯示「平台暫時沒有回應，請稍後再試。」，下方一行為「追蹤碼：9c1d7e2a」

#### Scenario: 帶過去的追蹤碼格式不合時當作沒有

- **WHEN** 登入頁與個人設定頁各自以瀏覽紀錄狀態收到通用說明，所附的追蹤碼分別為 `<img src=x>`、`abc1234`（7 個字元）與數字 `12345678`
- **THEN** 兩個畫面都顯示「平台暫時沒有回應，請稍後再試。」，沒有「追蹤碼」字樣與「複製」按鈕，畫面上也沒有那個值，頁面沒有插入任何 `img` 元素

#### Scenario: 非通用說明帶來的追蹤碼不顯示

- **WHEN** 登入頁的瀏覽紀錄狀態是「Google 帳號沒有通過」那一種說明，同時被改成附上格式合格的追蹤碼 `9c1d7e2a`；個人設定頁的瀏覽紀錄狀態是 Google 連結沒有通過那一種說明，同時附上 `9c1d7e2a`
- **THEN** 登入頁只顯示「無法用這個 Google 帳號登入。需要帳號的話，請聯絡系統管理員邀請你。」，個人設定頁的 Google 區塊只顯示「沒有連結 Google 帳號，請再試一次」
- **AND** 兩個畫面都沒有「追蹤碼」字樣、`9c1d7e2a` 與「複製」按鈕

#### Scenario: 帶過去的說明沒有追蹤碼

- **WHEN** 未登入者開啟 `/dashboard/dashboard`，`GET /api/v1/current-session` 因斷線沒有收到回應
- **THEN** 網址變成 `/account/login`，錯誤橫幅只顯示「平台暫時沒有回應，請稍後再試。」，沒有「追蹤碼」字樣與「複製」按鈕

### Requirement: 同一畫面只顯示一個追蹤碼

同一個錯誤說明對應兩個以上同時失敗的請求時，畫面 SHALL 只顯示讓畫面進入錯誤狀態的那一個請求的追蹤碼，MUST NOT 並列多個追蹤碼。個人設定頁整頁載入失敗時，顯示的是讀取個人資料那一個請求的追蹤碼。

來源：規格 07-01 §已確認決議 Q26（每個錯誤呈現一行）；規格 01-04 Scenario 01-04-S03；proposal §What Changes「同一畫面兩個請求一起失敗時只顯示一個」（T3）。

#### Scenario: 個人設定頁整頁載入失敗只顯示個人資料請求的追蹤碼

- **WHEN** 已登入的使用者開啟 `/account/profile`，`GET /api/v1/current-profile` 回覆 `500` 錯誤外層、`traceId` 為 `9c1d7e2a`，`GET /api/v1/notification-preferences` 回覆 `500` 錯誤外層、`traceId` 為 `7b6a5c4d`
- **THEN** 頁首下方顯示「平台暫時沒有回應，請稍後再試。」與「重試」，下方恰有一行「追蹤碼：9c1d7e2a」
- **AND** 畫面上沒有 `7b6a5c4d`，可存取名稱為「複製追蹤碼」的按鈕恰有一個

### Requirement: 附上追蹤碼的範圍

下列 23 處的通用錯誤 SHALL 依本 capability 附上追蹤碼那一行：登入頁（送出、開始 Google 登入、檢查登入狀態、從 Google 回來）、註冊頁送出（含無法受理寄信）、註冊與換 Email 的驗證連結落地頁、忘記密碼頁送出、設定新密碼頁（檢查連結、送出）、個人設定頁（整頁載入、通知設定載入與儲存、個人資料、改密碼、送出新 Email、重新寄送、連結 Google、從 Google 回來）、使用者管理頁（帳號列表、異動紀錄面板、寫入失敗的通用提示、設定密碼信寄送失敗的提示）。儀表板載入失敗與開發用健康檢查頁 MUST NOT 依本 capability 改變。

來源：規格 07-01 §已確認決議 Q26（全站各種錯誤呈現都用同一行）；規格 01-01、01-02、01-03、01-04、01-05、06-01 各頁通用錯誤的條文（見 proposal §需求來源）；Issue #941 2026-12-06 檢查點（維護者核可的 23 處範圍）；Scenario 07-01-S74「通用錯誤附上追蹤碼」。

#### Scenario: 23 處各自附上追蹤碼

- **WHEN** 依序在以下 23 處觸發會顯示通用說明的失敗，每次回應的錯誤外層 `traceId` 都是 `9c1d7e2a`：`POST /api/v1/sessions`、`GET /api/v1/google-authorization`、`GET /api/v1/current-session`、`POST /api/v1/google-sessions`、`POST /api/v1/registrations`、`POST /api/v1/registration-verifications`、`POST /api/v1/email-change-verifications`、`POST /api/v1/password-reset-requests`、`POST /api/v1/password-link-checks`、`POST /api/v1/password-link-redemptions`、`GET /api/v1/current-profile`、`GET /api/v1/notification-preferences`、`PUT /api/v1/notification-preferences`、`PATCH /api/v1/current-profile`、`PUT /api/v1/current-password`、`POST /api/v1/email-changes`、`POST /api/v1/email-change-resends`、`POST /api/v1/google-link-authorizations`、`POST /api/v1/google-links`、`GET /api/v1/users`、`GET /api/v1/users/{userId}/account-changes`、`PUT /api/v1/users/{userId}/account-status`、`POST /api/v1/users/{userId}/password-setup-mails`（回 `503 ACCOUNT_SETUP_MAIL_FAILED`）
- **THEN** 每一處原規格的錯誤說明下方都有一行「追蹤碼：9c1d7e2a」與一個可存取名稱為「複製追蹤碼」的按鈕

#### Scenario: 設定密碼信寄送失敗的提示附上追蹤碼

- **WHEN** 系統管理員在 `/admin/user-management` 新增帳號，`POST /api/v1/users` 回覆 `503`，`code` 為 `ACCOUNT_SETUP_MAIL_FAILED`、`message` 為「設定密碼信寄送失敗」、`traceId` 為 `9c1d7e2a`
- **THEN** 跳出的錯誤提示顯示「設定密碼信寄送失敗」，提示內最後一列為「追蹤碼：9c1d7e2a」與「複製」按鈕
- **AND** 對話框保留已填內容，列表沒有該帳號

#### Scenario: 開發用健康檢查頁不變

- **WHEN** 開啟 `/dev/health`，健康檢查回覆錯誤外層，`traceId` 為 `9c1d7e2a`
- **THEN** 頁面照原樣顯示追蹤碼欄位，沒有可存取名稱為「複製追蹤碼」的按鈕

### Requirement: 規格指定的非通用說明也附上追蹤碼

下列說明不是通用說明，但規格指定要有追蹤碼，那次失敗帶有追蹤碼時 SHALL 照樣附上那一行：使用者管理頁「設定密碼信寄送失敗」的提示（`ACCOUNT_SETUP_MAIL_FAILED`）；標記工作區存草稿或送出而不確定有沒有存入時的那一句（規格 04-02 §儲存草稿與提交 第 13 條）；標記工作區說明檔案打不開、說明彈窗裡一份說明載入失敗，以及確認沒有記下。其他非通用說明 MUST NOT 依此比照。彈窗裡同時有幾份說明讀不到時，每一份的說明各有自己的那一行。

來源：Issue #941 2026-12-06 檢查點（維護者核可的範圍含設定密碼信寄送失敗）；規格 06-01 驗收 06-01-S27、S47；規格 07-01 §已確認決議 Q26；規格 04-02 §儲存草稿與提交 第 13 條、§右欄 第 10 條、§指引閘門 第 9、10 條、Q73；04-02-S315、S393。

#### Scenario: 設定密碼信寄送失敗附上追蹤碼

- **WHEN** 系統管理員在 `/admin/user-management` 重發設定密碼信，`POST /api/v1/users/{userId}/password-setup-mails` 回覆 `503`，`code` 為 `ACCOUNT_SETUP_MAIL_FAILED`、`message` 為「設定密碼信寄送失敗」、`traceId` 為 `9c1d7e2a`
- **THEN** 錯誤提示的標題是「設定密碼信寄送失敗」（不是通用說明），提示內最後一列仍是「追蹤碼：9c1d7e2a」與「複製」按鈕

#### Scenario: 不確定有沒有存入時附上追蹤碼

- **WHEN** 標記員在標記工作區按「儲存草稿」，中文與英文介面各做一次：(1) `PUT …/annotation-draft` 回覆 `500`、`traceId` 為 `9c1d7e2a`；(2) 沒有收到任何回應。按「送出標記」時也各做一次
- **THEN** 每一次的通知都是「沒有收到回應，不確定有沒有存入。你填的內容還在，請再按一次。」（英文 `No response, so it may not have been saved. Your input is still here. Please try again.`），不自動消失，內容還在
- **AND** (1) 那一句下方是「追蹤碼：9c1d7e2a」（英文 `Trace ID: 9c1d7e2a`）與「複製」（英文 `Copy`），句子裡沒有追蹤碼；(2) 沒有那一行，也沒有「複製」

#### Scenario: 說明檔案的三句錯誤附上追蹤碼

- **WHEN** 標記員在標記工作區依序遇到：點 `guide.pdf` 而回覆 `404`、彈窗裡的 `b.md` 回覆 `500`、按確認而回覆 `500`，`traceId` 都是 `9c1d7e2a`；再各做一次沒有收到回應的
- **THEN** 有回應的三次，那一句下方都有「追蹤碼：9c1d7e2a」與「複製」，句子裡沒有追蹤碼；沒有回應的三次都沒有那一行
