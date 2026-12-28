# Spec Delta

<!-- 以主規格為底；#778 與 #1317 都沒有改這兩條。2026-12-24 比過。 -->

## MODIFIED Requirements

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
