# frontend-api-client Specification

## Purpose

定義前端唯一的 HTTP 邊界對外承諾的行為：請求帶什麼、成功時交出什麼、任何失敗如何轉成單一錯誤型別，以及伺服器資料快取不自動重試、認證錯誤只認 `401` 的預設，讓每個前端功能拿到一致的資料與錯誤形狀。

## Requirements

### Requirement: 唯一出口送出的請求帶憑證與介面語言

前端對後端的每一個請求 SHALL 只經唯一出口送出：網址為基底網址加上產生的呼叫層給的路徑（已含 `/api/v1`）；一律帶瀏覽器憑證（`credentials: include`）；`Accept-Language` 一律等於目前的介面語言（`zh-TW` 或 `en`）；JSON body 帶 `Content-Type: application/json`；multipart 傳原始檔案及文字，讓瀏覽器產生對應的 boundary；`POST`、`PUT`、`PATCH`、`DELETE` 在讀得到 `__Host-ls_csrf` cookie 時帶 `X-CSRF-Token`，值等於該 cookie；不送 `X-Correlation-ID`。

來源：ADR-003 D6；ADR-004 D1、D3；api-agent-rules A6、A8；security-agent-rules S2；clarification Q5；login-auth-guard PL2。

#### Scenario: 健康檢查請求帶憑證與語言偏好且不帶內容型別

- **WHEN** 介面語言為 `zh-TW`、基底網址為 `http://localhost:8000`，前端經產生的呼叫層發出健康檢查請求
- **THEN** 送出的請求為 `GET http://localhost:8000/api/v1/health`，憑證模式為 `include`
- **AND** 請求標頭 `Accept-Language` 為 `zh-TW`
- **AND** 請求沒有 `Content-Type` 標頭、沒有 `X-CSRF-Token` 標頭，也沒有 `X-Correlation-ID` 標頭

#### Scenario: 介面語言為英文時請求語言為英文

- **WHEN** 介面語言為 `en`，前端發出健康檢查請求
- **THEN** 請求標頭 `Accept-Language` 為 `en`

#### Scenario: 帶 body 的請求帶 JSON 內容型別

- **WHEN** 呼叫端經唯一出口送出方法為 `POST`、body 為 `{"name": "a"}` 的請求
- **THEN** 請求帶 `Content-Type: application/json`，body 為該物件的 JSON 字串

#### Scenario: 基底網址為空時以同源相對路徑送出

- **WHEN** 基底網址設定為空字串，組出健康檢查請求的網址
- **THEN** 網址正好是相對路徑 `/api/v1/health`，不含協定與主機，由瀏覽器以頁面的同源補齊

#### Scenario: 寫入請求帶 CSRF 標頭

- **WHEN** 瀏覽器有 `__Host-ls_csrf=abc123`，呼叫端經唯一出口送出 `DELETE` 請求
- **THEN** 請求帶 `X-CSRF-Token: abc123`

#### Scenario: 沒有 CSRF cookie 時不帶標頭

- **WHEN** 瀏覽器沒有 `__Host-ls_csrf` cookie，呼叫端送出 `POST` 請求
- **THEN** 請求沒有 `X-CSRF-Token` 標頭

#### Scenario: 檔案表單使用相符的分隔字串

- **WHEN** 呼叫端經唯一出口送出有檔案與空聯絡方式的頭像 PUT，或因需延續登入而重送
- **THEN** 每次請求都可按實際 Content-Type 的 boundary 解析出相同的檔案及文字，不重複欄位；沿用憑證、語言與寫入 CSRF，使用者取消時終止請求。

來源：01-04「上傳頭像後側欄立刻更新」，api-agent-rules A6。

### Requirement: 基底網址設定不合法時啟動失敗

前端的基底網址設定（`VITE_API_BASE_URL`）SHALL 只接受空值或以 `http://`、`https://` 開頭且不以 `/` 結尾的絕對網址；其他值 MUST 讓應用在啟動時丟出錯誤，錯誤訊息含設定名稱 `VITE_API_BASE_URL`，且不得因此送出任何請求。

來源：api-agent-rules A6；`AGENTS.md` Hard Rule 8、9；`system-design.md` §元件清單 `readApiConfig`。

#### Scenario: 基底網址缺少協定時啟動失敗

- **WHEN** 基底網址設定為 `localhost:8000`，應用啟動
- **THEN** 啟動丟出錯誤，訊息含 `VITE_API_BASE_URL`
- **AND** 沒有任何請求被送出

#### Scenario: 基底網址以斜線結尾時啟動失敗

- **WHEN** 基底網址設定為 `http://localhost:8000/`，應用啟動
- **THEN** 啟動丟出錯誤，訊息含 `VITE_API_BASE_URL`

### Requirement: 成功時交出資料與追蹤資訊

收到 `2xx` 且 body 符合成功外層（`success` 為 `true`，`code`、`message`、`timestamp`、`traceId` 為字串，並有 `data` 鍵）時，唯一出口 SHALL 回傳 `{ data, meta: { traceId, timestamp } }`。`data` 為外層的 `data`，`meta` 取自外層同名欄位。外層的 `success`、`code`、`message` 不交給呼叫端。讀取檔案的操作 SHALL 自己宣告要收哪些媒體型別：讀取本人圖片的操作只收 JPEG、PNG 與 WebP，只有讀取說明檔案的操作另外收 Markdown。200 且媒體型別在它宣告的範圍內時，唯一出口 SHALL 將原始位元組及媒體型別交給呼叫端。呼叫端可以要求只看標頭：200 且媒體型別是 PDF 時 SHALL 立刻停止接收、不交出內容，也 MUST NOT 當成使用者取消或逾時。`204` SHALL 回傳無值且不丟錯誤。

來源：api-agent-rules A6、A7、ADR-003 D5、既有 client 契約與 [#910](https://github.com/label-suite/label-suite/issues/910)；規格 04-02 §說明檔案的三種預覽；[#1280](https://github.com/label-suite/label-suite/issues/1280)。

#### Scenario: 唯一出口成功時回傳資料與追蹤資訊

- **WHEN** 後端以 `200` 回應 `{"success": true, "code": "OK", "message": "Success", "data": {"status": "ok", "database": "ok"}, "timestamp": "2026-11-20T08:15:30.123Z", "traceId": "3f2b8c1e-6a4d-4f0e-9b7a-2c5d1e8f9a01"}`
- **THEN** 呼叫端拿到 `{"data": {"status": "ok", "database": "ok"}, "meta": {"traceId": "3f2b8c1e-6a4d-4f0e-9b7a-2c5d1e8f9a01", "timestamp": "2026-11-20T08:15:30.123Z"}}`
- **AND** 回傳值沒有 `success`、`code`、`message` 鍵

#### Scenario: 204 回應不丟錯誤

- **WHEN** 後端以 `204` 回應且沒有 body
- **THEN** 唯一出口回傳無值，不丟出錯誤

#### Scenario: 本人圖片讀寫經同一個出口

- **WHEN** 介面以本人目前版本讀圖，收到 200 image/png
- **THEN** 使用設定的基底網址與同一組認證、語言、逾時及取消規則，呼叫端可顯示內容逐 byte 相等的圖片物件；登入過期、拒絕或找不到時沿用既有延續與錯誤分類。

來源：01-04「上傳頭像後側欄立刻更新」，api-agent-rules A6/A7。

#### Scenario: 讀 Markdown 說明檔案

- **WHEN** 讀說明檔案的操作收到 200 `text/markdown; charset=utf-8`；另一次收到 200 `text/html`；讀本人圖片的操作收到 200 `text/markdown`
- **THEN** 前者交出逐 byte 相等的內容；後兩者都是 `invalidResponse`，沒有交出內容

#### Scenario: 只看 PDF 的標頭

- **WHEN** 以只看標頭的方式讀說明檔案，分別收到 200 `application/pdf`、404 錯誤外層、第一次 401 而延續後 200，以及使用者先取消
- **THEN** 第一種與第三種成功而且沒有讀內容；第二種的錯誤帶追蹤碼；第四種是取消，不是成功

### Requirement: 錯誤外層轉成 http 類型的單一錯誤

收到非 `2xx` 且 body 符合錯誤外層（`success` 為 `false`；`code`、`message`、`timestamp`、`traceId` 為字串；`data` 為 `null`；`errors` 為陣列或 `null`，缺鍵視同 `null`）時，唯一出口 SHALL 丟出單一錯誤型別：`kind` 為 `http`，`status`、`code`、`message`、`traceId`、`timestamp` 取自回應；`fieldErrors` 在 `422` 時為外層的 `errors`，其他時候為 `null`。

來源：api-agent-rules A7、A8；`api-contract.md` §錯誤正規化契約、§外層的判定規則；clarification Q2、Q19（C4）。

#### Scenario: 503 錯誤外層轉成單一錯誤

- **WHEN** 後端以 `503` 回應 `{"success": false, "code": "DATABASE_UNAVAILABLE", "message": "資料庫暫時無法連線，請稍後再試", "data": null, "timestamp": "2026-11-20T08:15:35.456Z", "traceId": "9c1d7e2a-4b3f-4a8e-8d6c-0f5e2a1b3c47", "errors": null}`
- **THEN** 呼叫端收到的錯誤為 `{kind: "http", status: 503, code: "DATABASE_UNAVAILABLE", message: "資料庫暫時無法連線，請稍後再試", traceId: "9c1d7e2a-4b3f-4a8e-8d6c-0f5e2a1b3c47", timestamp: "2026-11-20T08:15:35.456Z", fieldErrors: null}`

#### Scenario: 404 錯誤外層轉成單一錯誤

- **WHEN** 後端以 `404` 回應 `code` 為 `NOT_FOUND`、`message` 為「找不到指定的資源」的錯誤外層
- **THEN** 呼叫端收到的錯誤 `kind` 為 `http`、`status` 為 `404`、`code` 為 `NOT_FOUND`、`message` 為「找不到指定的資源」

#### Scenario: 422 錯誤外層帶出逐欄位錯誤

- **WHEN** 後端以 `422` 回應 `code` 為 `VALIDATION_FAILED`、`errors` 為 `[{"location": "body", "field": "displayName", "code": "missing", "message": "Field required"}]` 的錯誤外層
- **THEN** 呼叫端收到的錯誤 `kind` 為 `http`、`status` 為 `422`，`fieldErrors` 等於該 `errors` 陣列

#### Scenario: 錯誤外層缺少 errors 鍵仍視為錯誤外層

- **WHEN** 後端以 `500` 回應的錯誤外層沒有 `errors` 鍵，其他欄位齊全
- **THEN** 呼叫端收到的錯誤 `kind` 為 `http`、`status` 為 `500`、`fieldErrors` 為 `null`

### Requirement: 非外層回應轉成 invalidResponse 錯誤

除了明確宣告的成功檔案回應（圖片、Markdown、只看標頭的 PDF）與 204，回應 body 不是 JSON、為空，或是 JSON 但不符合成功或錯誤外層時（含 `2xx`），唯一出口 SHALL 丟出 `kind` 為 `invalidResponse` 的單一錯誤：`status` 為實際狀態碼，`traceId` 取自回應標頭 `X-Correlation-ID`（沒有則 `null`），`code`、`timestamp`、`fieldErrors` 為 `null`；`message` 為英文診斷字串，MUST NOT 含回應 body 原文。

來源：api-agent-rules A7；`api-contract.md` §錯誤正規化契約、§外層的判定規則；`system-design.md` §唯一出口的處理順序。

#### Scenario: 唯一出口把非外層回應轉成單一錯誤型別

- **WHEN** 回應為 `200`、`Content-Type: text/html`、body 為 `<!doctype html><html>SECRET-BODY</html>`，沒有 `X-Correlation-ID` 標頭
- **THEN** 呼叫端收到的錯誤 `kind` 為 `invalidResponse`、`status` 為 `200`、`traceId` 為 `null`、`code` 為 `null`
- **AND** 錯誤的 `message` 不含 `SECRET-BODY`

#### Scenario: 非外層回應帶追蹤編號標頭時保留追蹤編號

- **WHEN** 回應為 `502`、body 為空、回應標頭 `X-Correlation-ID` 為 `abcd1234-ef56`
- **THEN** 呼叫端收到的錯誤 `kind` 為 `invalidResponse`、`status` 為 `502`、`traceId` 為 `abcd1234-ef56`

#### Scenario: 形狀不符的 JSON 不算成功

- **WHEN** 回應為 `200`、body 為 `{"success": "yes", "data": {}}`
- **THEN** 呼叫端收到的錯誤 `kind` 為 `invalidResponse`，不會拿到成功結果

#### Scenario: 代理未回 JSON 或圖片回應格式不合

- **WHEN** 檔案 PUT 收到 413 HTML，或讀圖期待指定媒體型別卻收到 200 text/html
- **THEN** 錯誤保留實際 HTTP 狀態，類型為 invalidResponse，不呈現原始 body。非成功 JSON 錯誤外層仍依既有規則解析。

### Requirement: 連線失敗、逾時與取消各有錯誤類型

唯一出口 SHALL 在連線失敗時丟出 `kind` 為 `network`、在請求送出滿 15 秒仍未收到回應時中止並丟出 `kind` 為 `timeout`、在呼叫端取消時丟出 `kind` 為 `aborted` 的單一錯誤；三者的 `status`、`code`、`traceId`、`timestamp`、`fieldErrors` 為 `null`，`message` 為英文診斷字串，MUST NOT 含原生錯誤的訊息或堆疊。

來源：api-agent-rules A6、A7；`api-contract.md` §`ApiErrorKind`；clarification Q4。

#### Scenario: 連線被拒時為 network 錯誤

- **WHEN** 請求的 `fetch` 因連線被拒而失敗，原生錯誤訊息為 `NATIVE-FAILURE-TEXT`
- **THEN** 呼叫端收到的錯誤 `kind` 為 `network`、`traceId` 為 `null`
- **AND** 錯誤的 `message` 不含 `NATIVE-FAILURE-TEXT`

#### Scenario: 超過 15 秒未回應時為 timeout 錯誤

- **WHEN** 後端一直不回應，時間從送出請求起推進 14,999 毫秒
- **THEN** 請求仍在等待，沒有錯誤
- **AND** 時間再推進 1 毫秒後，請求被中止，呼叫端收到的錯誤 `kind` 為 `timeout`

#### Scenario: 呼叫端取消時為 aborted 錯誤

- **WHEN** 請求送出後、回應抵達前，呼叫端取消請求
- **THEN** 呼叫端收到的錯誤 `kind` 為 `aborted`，不是 `timeout` 或 `network`

### Requirement: 呼叫端只會拿到單一錯誤型別

任何經唯一出口的失敗 SHALL 以單一錯誤型別呈現給呼叫端；呼叫端 MUST NOT 拿到原生的網路錯誤、中止錯誤、回應物件或未收窄的值。

來源：api-agent-rules A7；frontend-agent-rules F2；`api-contract.md` §錯誤正規化契約。

#### Scenario: 五種失敗都是單一錯誤型別

- **WHEN** 分別以錯誤外層、非外層回應、連線失敗、逾時、呼叫端取消五種情況呼叫唯一出口
- **THEN** 五次丟出的錯誤都通過單一錯誤型別的判定，`kind` 依序為 `http`、`invalidResponse`、`network`、`timeout`、`aborted`

### Requirement: 伺服器資料快取不自動重試

伺服器資料快取的預設 SHALL 不自動重試失敗的查詢，也不自動重送失敗的寫入；每次失敗只完成一次請求（開發模式下 React StrictMode 的雙重掛載會中止第一次請求，被中止的請求不計，見 design.md D6），由使用者或呼叫端決定是否再試。例外只有兩個：登入狀態過期時延續並重送原請求，延續與重送各至多兩次，見「`AUTH_REQUIRED` 時延續並重送原請求（各至多兩次）」；延續後仍不通時重新讀取一次登入狀態，不重送原請求，見「延續後仍不通就重新問登入狀態」。

來源：api-agent-rules A7、A9；clarification Q4；login-auth-guard PL2；session-expired clarification P9。

#### Scenario: 伺服器錯誤後不自動重試

- **WHEN** 健康檢查的查詢收到 `500` 錯誤外層
- **THEN** 查詢進入失敗狀態，整個過程完成的請求只有 1 次；開發模式下 StrictMode 雙重掛載而中止的請求不計，也不是重試

#### Scenario: 寫入失敗後不自動重送

- **WHEN** 以預設設定執行一次寫入，請求收到 `503` 錯誤外層
- **THEN** 寫入進入失敗狀態，整個過程只送出 1 次請求

### Requirement: 認證錯誤只認 401

認證錯誤的判定 SHALL 只在單一錯誤的 `kind` 為 `http` 且 `status` 為 `401` 時成立；`403` 與其他錯誤 MUST NOT 判定為認證錯誤。

來源：api-agent-rules A7；`api-contract.md` §`ApiErrorKind`；clarification Q4。

#### Scenario: 失敗後不自動重試且認證錯誤只認 401

- **WHEN** 查詢收到 `401`、`code` 不是 `AUTH_REQUIRED`（例如 `ACCOUNT_INVALID_CREDENTIALS`）的錯誤外層
- **THEN** 整個過程只送出 1 次請求，沒有送出延續
- **AND** 該錯誤被判定為認證錯誤

#### Scenario: 403 不是認證錯誤

- **WHEN** 查詢收到 `403` 錯誤外層
- **THEN** 該錯誤不被判定為認證錯誤，整個過程只送出 1 次請求

#### Scenario: 連線失敗不是認證錯誤

- **WHEN** 查詢因連線失敗收到 `kind` 為 `network` 的錯誤
- **THEN** 該錯誤不被判定為認證錯誤

### Requirement: `AUTH_REQUIRED` 時延續並重送原請求（各至多兩次）

請求收到 `401`、`code` 為 `AUTH_REQUIRED` 時，唯一出口 SHALL 先送出一次延續：延續成功就重送原請求一次；延續回 `409 ACCOUNT_REFRESH_CONFLICT` 就短暫等候後以目前的 cookie 重送原請求一次，重送仍收到 `401 AUTH_REQUIRED` 時最多再延續一次並在成功後再重送一次；延續回其他錯誤就把錯誤交給呼叫端。延續至多 2 次、重送至多 2 次。同時多個請求遇到時共用同一次延續；延續請求本身 MUST NOT 再觸發延續。需登入與 CSRF 的寫入 SHALL 綁定首次送出時的登入狀態。每次重送前若原登入狀態已消失或被另一段登入取代，MUST 中止該次寫入；即使檢查後瀏覽器才切換 cookie，仍只能使用原寫入的 CSRF 標頭。

來源：01-04「改姓名後側欄立刻更新」「上傳頭像後側欄立刻更新」、PRD §權限矩陣「本人」、規格 01-05 §多個分頁同時延續登入狀態 第 1–3 條、§登入狀態能撐多久；api-agent-rules A7；`ui-design.md` §進入、離開與返回 X7；login-auth-guard PL2（以規格 01-05 第 3 條為準，見 `design.md` D7）。

#### Scenario: 延續成功後重送原請求一次

- **WHEN** 查詢第一次收到 `401 AUTH_REQUIRED`，延續回覆 `201`，重送的原請求回覆 `200`
- **THEN** 查詢成功，整個過程送出原請求 2 次、延續 1 次

#### Scenario: 延續失敗時不再重送

- **WHEN** 查詢收到 `401 AUTH_REQUIRED`，延續回覆 `401 ACCOUNT_SESSION_EXPIRED`
- **THEN** 查詢失敗，呼叫端拿到 `code` 為 `ACCOUNT_SESSION_EXPIRED` 的錯誤，原請求只送出 1 次

#### Scenario: 延續衝突時等候後重送一次

- **WHEN** 查詢收到 `401 AUTH_REQUIRED`，延續回覆 `409 ACCOUNT_REFRESH_CONFLICT`，等候後重送的原請求回覆 `200`
- **THEN** 查詢成功，整個過程原請求送出 2 次、延續 1 次

#### Scenario: 衝突後重送仍不通時再延續一次

- **WHEN** 查詢收到 `401 AUTH_REQUIRED`，延續回覆 `409 ACCOUNT_REFRESH_CONFLICT`，等候後重送的原請求又收到 `401 AUTH_REQUIRED`，第二次延續回覆 `201`，第二次重送回覆 `200`
- **THEN** 查詢成功，整個過程原請求送出 3 次、延續 2 次

#### Scenario: 延續最多兩次

- **WHEN** 查詢收到 `401 AUTH_REQUIRED`，延續回覆 `409 ACCOUNT_REFRESH_CONFLICT`，重送又收到 `401 AUTH_REQUIRED`，第二次延續回覆 `401 ACCOUNT_SESSION_INVALID`
- **THEN** 查詢失敗，呼叫端拿到 `code` 為 `ACCOUNT_SESSION_INVALID` 的錯誤，延續恰好 2 次、原請求送出 2 次

#### Scenario: 多個請求同時遇到 401 只延續一次

- **WHEN** 三個查詢同時收到 `401 AUTH_REQUIRED`
- **THEN** 只送出 1 次延續，延續成功後三個查詢各重送 1 次

#### Scenario: 同一登入狀態續期仍能重送寫入

- **WHEN** 本人個人資料的 PATCH 或含真圖檔的 multipart PUT 需要延續，原登入狀態未改變
- **THEN** 延續成功後可重送，原始欄位、檔案位元組與發起時的 CSRF 標頭相同；409 等候後與其後續成功延續的重送也遵守同一規則。

#### Scenario: 不得將已發起的寫入重送到另一段登入

- **WHEN** 直接續期或 409 等候期間登出、換帳號或重新登入新的一段登入狀態，再輪到重送已發起的受保護寫入
- **THEN** 原操作中止，沒有向新登入狀態重送。若在檢查與實際傳送之間換了 cookie，原始標頭不能授權新登入狀態，資料仍維持原值。

### Requirement: 拒絕回應分成無權限、找不到與其他

拒絕回應的分類 SHALL 只讀單一錯誤的 `kind`、`status` 與 `code`：`kind` 為 `http`、`status` 為 `403` 且 `code` 為 `PERMISSION_DENIED` 時是無權限；`kind` 為 `http`、`status` 為 `404` 且 `code` 為 `NOT_FOUND` 時是找不到；其餘一律是其他，包括 `403 CSRF_FAILED`、`401`、`5xx`、連線失敗、逾時、取消與非外層回應。分類 MUST NOT 決定是否畫成整頁或去處，也不送出任何請求；不是單一錯誤型別的值同樣是其他。

來源：規格 07-03 §兩種畫面的分工 第 1～4 條、§不在本頁範圍 第 3、4 條；`api-contract.md` §為什麼要看 `code`，不能只看 status；api-agent-rules A7；frontend-agent-rules F8；denied-and-not-found clarification Q4。

#### Scenario: 403 PERMISSION_DENIED 分類為無權限

- **WHEN** 分類 `{kind: "http", status: 403, code: "PERMISSION_DENIED"}` 的單一錯誤
- **THEN** 結果是無權限

#### Scenario: 404 NOT_FOUND 分類為找不到

- **WHEN** 分類 `{kind: "http", status: 404, code: "NOT_FOUND"}` 的單一錯誤
- **THEN** 結果是找不到

#### Scenario: CSRF 失敗不算無權限

- **WHEN** 分類 `{kind: "http", status: 403, code: "CSRF_FAILED"}` 的單一錯誤
- **THEN** 結果是其他

#### Scenario: 其他錯誤都分類為其他

- **WHEN** 分別分類 `401 AUTH_REQUIRED`、`500 INTERNAL_ERROR`、`503 DATABASE_UNAVAILABLE` 的 `http` 錯誤，`kind` 為 `network`、`timeout`、`aborted` 的錯誤，`kind` 為 `invalidResponse`、`status` 為 `414`、`code` 為 `null` 的錯誤，以及一個不是單一錯誤型別的值
- **THEN** 每一個結果都是其他

#### Scenario: 狀態碼與錯誤碼不一致時是其他

- **WHEN** 分別分類 `{kind: "http", status: 404, code: "PERMISSION_DENIED"}` 與 `{kind: "http", status: 403, code: "NOT_FOUND"}` 的單一錯誤
- **THEN** 兩個結果都是其他

### Requirement: 伺服器資料快取不在回焦或恢復連線時重讀

伺服器資料快取的預設 SHALL 不在瀏覽器視窗重新取得焦點時重讀，也不在網路恢復連線時重讀，讀取失敗之後同樣不因這兩件事自動再讀；頁面重新掛載（進入頁面、切回頁籤）、使用者自己的操作與寫入成功後的失效照常讀取。離線時使用者自己發起、被暫停的讀取，恢復連線時送出的是原本那一次，不算重讀。唯一的例外是開發用健康檢查頁 `/dev/health` 的健康檢查，它明寫在這兩個時機重讀。

來源：規格 07-02 §權限或資料失效 第 4 條、§不支援的事 第 4 條、Q12；主規格 `workspace-tabs`「切回時權限或資料失效顯示攔阻畫面且不自動關閉」；本 change `clarification.md` D1、D2、D4。

#### Scenario: 視窗回焦時不重讀

- **WHEN** 以預設設定讀取健康檢查，讀到結果之後，瀏覽器視窗失去焦點再取得焦點
- **THEN** 整個過程完成的健康檢查請求只有 1 次

#### Scenario: 恢復連線時不重讀

- **WHEN** 以預設設定讀取健康檢查，讀到結果之後，瀏覽器先離線、再恢復連線
- **THEN** 整個過程完成的健康檢查請求只有 1 次

#### Scenario: 重新掛載時照常重讀

- **WHEN** 以預設設定讀取健康檢查，讀到結果之後，讀取它的畫面卸載，再以同一份快取重新掛載
- **THEN** 重新掛載時再送出 1 次健康檢查請求，整個過程共 2 次

#### Scenario: 離線時發起的讀取在恢復連線時送出一次

- **WHEN** 瀏覽器離線時以預設設定開始讀取健康檢查，之後恢復連線
- **THEN** 離線期間沒有送出請求；恢復連線之後送出 1 次健康檢查請求並讀到結果，整個過程只有這 1 次

#### Scenario: 開發用健康檢查頁照舊在回焦與恢復連線時重讀

- **WHEN** 開發用健康檢查頁顯示「正常」之後，瀏覽器視窗失去焦點再取得焦點，接著瀏覽器先離線、再恢復連線
- **THEN** 回焦之後多送出 1 次 `GET /api/v1/health`，恢復連線之後再多送出 1 次

### Requirement: 登入狀態換了就先問是誰

同一個瀏覽器的每個分頁共用 cookie，另一個分頁登入之後，這個分頁的下一個請求就會用新的登入狀態送出。唯一出口 SHALL 記住前端最後一次讀登入狀態時的 `__Host-ls_csrf`；送出請求前與收到回應後，cookie 的值不同就 MUST 先重新讀取登入狀態，同時等待的請求共用同一次。是同一個帳號時照常送出或交出回應；是別的帳號、沒有登入或讀不到時 MUST NOT 送出，也 MUST NOT 把回應交給呼叫端，以取消的錯誤結束。讀登入狀態與延續的請求本身不檢查；沒有這個 cookie 時不檢查，由平台拒絕；登入狀態結束而沒有換成另一段時，呼叫端得到原本的 `401`，不是取消的錯誤，見「延續後仍不通就重新問登入狀態」。這個比對 MUST NOT 用來判斷權限。

來源：規格 07-02 §切換頁籤與狀態還原 第 6 條、Q25；ADR-004 D3；api-agent-rules A6；security-agent-rules S2；dataset-classify design D17；session-expired clarification P9。

#### Scenario: 換了帳號之後不以新帳號送出寫入

- **WHEN** 分頁甲以帳號 A 登入，分頁乙改以帳號 B 登入，分頁甲送出一個寫入請求
- **THEN** 平台只收到讀登入狀態的請求，沒有收到那個寫入

#### Scenario: 同一個帳號重新登入時照常送出

- **WHEN** 帳號 A 在分頁乙重新登入，分頁甲同時送出兩個請求
- **THEN** 登入狀態只重新讀取一次，兩個請求都以新的 CSRF token 送出

#### Scenario: 回應前換了帳號就不交出結果

- **WHEN** 分頁甲的請求已送出，平台回應前分頁乙改以帳號 B 登入，平台之後回成功或失敗
- **THEN** 呼叫端兩種都收到取消的錯誤，沒有收到那個結果

### Requirement: 延續後仍不通就重新問登入狀態

讀取或寫入在延續之後仍以 `401`（`AUTH_REQUIRED`、`ACCOUNT_SESSION_EXPIRED`、`ACCOUNT_SESSION_INVALID`）或 `409 ACCOUNT_REFRESH_CONFLICT` 失敗時，唯一出口 SHALL 先重新讀取一次登入狀態，再把失敗交給呼叫端；同時失敗的請求共用同一次。已經結束時，畫面 SHALL 先換到登入頁，原頁面 MUST NOT 先顯示失敗、無權限或通知。還在時，呼叫端拿到原本的失敗，讀取照常顯示失敗與「重試」，MUST NOT 把 `401` 當成無權限。換成別的帳號時以取消的錯誤結束。

來源：規格 01-05 §業務流程「時間到了自然結束」「安全事件撤銷」、§多個分頁同時延續登入狀態 第 3 條；Scenario「達到絕對上限就要重新登入」「閒置超過限制就要重新登入」「重試仍失敗就帶回登入頁」；規格 03-03 §載入中、空的與載入失敗、Scenario「載入失敗顯示重試」；clarification Q2、Q4、Q12、P4。

#### Scenario: 任務詳情的讀取遇到登入狀態結束

- **WHEN** 任務詳情已載入，登入狀態被撤銷，使用者點「設定」，整頁、設定與選項三個讀取同時失敗
- **THEN** 登入狀態只因此重新讀取一次，畫面回到 `/account/login`
- **AND** 過程中沒有出現「任務詳情載入失敗」或「重試」

#### Scenario: 寫入遇到登入狀態結束時不先顯示失敗

- **WHEN** 任務詳情的成員分頁已載入，登入狀態被撤銷，專案負責人停用一位成員
- **THEN** 那個寫入沒有重送，畫面回到 `/account/login`；換到登入頁之前，成員分頁沒有重讀、沒有失敗畫面、沒有通知

#### Scenario: 分頁的讀取失敗不會反覆送出

- **WHEN** 任務詳情的整頁讀取成功，只有成員清單或概覽的讀取一直回覆 `401`，登入狀態還在
- **THEN** 那個分頁顯示讀取失敗與「重試」；使用者沒有按「重試」時，沒有再送出整頁或分頁的讀取

#### Scenario: 登入狀態還在時顯示原本的失敗

- **WHEN** 任務詳情的讀取在延續成功並重送之後仍收到 `401 AUTH_REQUIRED`，重新讀取登入狀態回覆 `200`、是同一個帳號
- **THEN** 畫面留在任務詳情，顯示現有的失敗與「重試」，登入狀態只重新讀取一次

### Requirement: 重新問不到答案時登入狀態不變

依「延續後仍不通就重新問登入狀態」重新讀取登入狀態時，平台沒有回應或這次讀取被取消，而且這個分頁不知道結束的原因時，SHALL 當作不知道：登入狀態、工作頁籤與沒送出的內容 MUST NOT 改變，呼叫端拿到原本的失敗。等候 SHALL 有上限，時間到了也當作不知道。問不到答案之後、得到答案之前，頁面自己再問的那一次與換頁時的檢查也相同。第一次開啟平台，以及沒有這種失敗在先的換頁檢查不適用，照 `auth-guard`「守門查詢失敗時當成未登入」與 `app-shell-sidebar`「側欄不顯示系統內部資訊」。

來源：規格 01-05 §不能通行的登入狀態不說明原因；規格 07-01 Scenario「錯誤訊息不出現系統內部資訊」；clarification Q11、P3、P5。

#### Scenario: 重新問時平台沒有回應就不把人帶走

- **WHEN** 新增任務或使用者管理的讀取在延續後仍收到 `401 AUTH_REQUIRED`，這個分頁不知道原因，重新讀取登入狀態回覆 `503`
- **THEN** 畫面留在原頁，工作頁籤與沒送出的內容都還在；沒有保留的內容可顯示時，顯示那一頁的讀取失敗與「重試」

#### Scenario: 問不到答案之後換頁也不把人帶走

- **WHEN** 讀取以 `401` 失敗後，重新讀取登入狀態回覆 `503`，使用者接著從側欄換頁，那一次檢查登入狀態仍回覆 `503`
- **THEN** 使用者到達新的頁面，沒有被帶到登入頁，工作頁籤還在

#### Scenario: 瀏覽器離線時失敗不會一直等

- **WHEN** 讀取以 `401` 失敗後瀏覽器離線，重新讀取登入狀態一直沒有送出
- **THEN** 等候上限到了之後，頁面顯示原本的讀取失敗與「重試」，登入狀態不變

#### Scenario: 切換頁面時的檢查照舊

- **WHEN** 沒有任何請求失敗，使用者從側欄換頁，那一次檢查登入狀態回覆 `500`
- **THEN** 畫面回到 `/account/login`，顯示「平台暫時沒有回應，請稍後再試。」

### Requirement: 只有屬於現在這段登入狀態的失敗才重新問

請求送出時的那段登入狀態已經結束、已換成另一段，或使用者正在登出時，它的失敗 MUST NOT 引起重新讀取，也 MUST NOT 改變前端對現在登入狀態的判斷。`403`、`404`、`5xx`、連線失敗、逾時、呼叫端取消，以及登入失敗的 `401`，MUST NOT 引起重新讀取。寫入在重送之前登入狀態的 cookie 已經不見時，SHALL 重新讀取並以原本的 `401` 失敗，MUST NOT 重送。

來源：規格 01-05 §業務流程「時間到了自然結束」、§從這一台登出；規格 07-02 §切換頁籤與狀態還原 第 6 條；clarification Q2、P6、P7。

#### Scenario: 別的失敗不重新問登入狀態

- **WHEN** 任務詳情的讀取分別收到 `403`、`404`、`503`，或連線失敗
- **THEN** 沒有送出 `GET /api/v1/current-session`，畫面與現在相同

#### Scenario: 重送之前 cookie 不見的寫入不會無聲消失

- **WHEN** 寫入收到 `401 AUTH_REQUIRED`，延續收到 `409 ACCOUNT_REFRESH_CONFLICT`，等候期間三個登入 cookie 被另一個分頁清掉
- **THEN** 寫入沒有重送，登入狀態重新讀取一次，呼叫端拿到 `401`，畫面回到 `/account/login`

#### Scenario: 上一段登入狀態的失敗太晚才到

- **WHEN** 使用者重新登入之後，前一段登入狀態送出的讀取才以 `401` 失敗
- **THEN** 前端沒有因此重新讀取登入狀態，也沒有記下原因；使用者留在目前的頁面
