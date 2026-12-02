## MODIFIED Requirements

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

### Requirement: 成功時交出資料與追蹤資訊

收到 `2xx` 且 body 符合成功外層（`success` 為 `true`，`code`、`message`、`timestamp`、`traceId` 為字串，並有 `data` 鍵）時，唯一出口 SHALL 回傳 `{ data, meta: { traceId, timestamp } }`。`data` 為外層的 `data`，`meta` 取自外層同名欄位。外層的 `success`、`code`、`message` 不交給呼叫端。對明確宣告讀取本人圖片的操作，200 且媒體型別為允許的 JPEG、PNG 或 WebP 時，唯一出口 SHALL 將原始位元組及媒體型別交給呼叫端。`204` SHALL 回傳無值且不丟錯誤。

來源：api-agent-rules A6、A7、ADR-003 D5、既有 client 契約與 [#910](https://github.com/label-suite/label-suite/issues/910)。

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

### Requirement: 非外層回應轉成 invalidResponse 錯誤

除了明確宣告的成功圖片回應與 204，回應 body 不是 JSON、為空，或是 JSON 但不符合成功或錯誤外層時（含 `2xx`），唯一出口 SHALL 丟出 `kind` 為 `invalidResponse` 的單一錯誤：`status` 為實際狀態碼，`traceId` 取自回應標頭 `X-Correlation-ID`（沒有則 `null`），`code`、`timestamp`、`fieldErrors` 為 `null`；`message` 為英文診斷字串，MUST NOT 含回應 body 原文。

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
