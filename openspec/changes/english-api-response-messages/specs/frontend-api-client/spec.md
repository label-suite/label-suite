# Spec Delta

## MODIFIED Requirements

### Requirement: 成功時交出資料與追蹤資訊

收到 `2xx` 且 body 符合成功外層（`success` 為 `true`，`code`、`message`、`timestamp`、`traceId` 為字串，並有 `data` 鍵）時，唯一出口 SHALL 回傳 `{ data, meta: { traceId, timestamp } }`。`data` 為外層的 `data`，`meta` 取自外層同名欄位。外層的 `success`、`code`、`message` 不交給呼叫端。`204` SHALL 回傳無值且不丟錯誤。

來源：api-agent-rules A6、A7、ADR-003 D5、既有 client 契約與 [#910](https://github.com/label-suite/label-suite/issues/910)。

#### Scenario: 唯一出口成功時回傳資料與追蹤資訊

- **WHEN** 後端以 `200` 回應 `{"success": true, "code": "OK", "message": "Success", "data": {"status": "ok", "database": "ok"}, "timestamp": "2026-11-20T08:15:30.123Z", "traceId": "3f2b8c1e-6a4d-4f0e-9b7a-2c5d1e8f9a01"}`
- **THEN** 呼叫端拿到 `{"data": {"status": "ok", "database": "ok"}, "meta": {"traceId": "3f2b8c1e-6a4d-4f0e-9b7a-2c5d1e8f9a01", "timestamp": "2026-11-20T08:15:30.123Z"}}`
- **AND** 回傳值沒有 `success`、`code`、`message` 鍵

#### Scenario: 204 回應不丟錯誤

- **WHEN** 後端以 `204` 回應且沒有 body
- **THEN** 唯一出口回傳無值，不丟出錯誤
