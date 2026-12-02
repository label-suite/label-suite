# Spec Delta

## ADDED Requirements

### Requirement: JSON 成功外層固定用英文

系統 SHALL 對 `/api/v1` 的所有 JSON 成功外層回覆 `message: "Success"` 與 `Content-Language: en`。只要語言協商允許請求進入操作，成功訊息 MUST 用英文，無論呼叫端送來的語言偏好為何。

來源：[#910](https://github.com/label-suite/label-suite/issues/910) §驗收條件。

#### Scenario: 中文介面讀取個人資料仍收到英文成功訊息

- **WHEN** 有瀏覽本人個人資料權限的呼叫端帶 `Accept-Language: zh-TW` 送出 `GET /api/v1/current-profile`
- **THEN** 系統回覆 `200` 與原有資料，外層 `message` 為 `"Success"`
- **AND** `Content-Language` 為 `en`

#### Scenario: 共用 JSON 成功外層不因語言偏好改變

- **WHEN** 呼叫端的 `/api/v1` 操作成功且應回 JSON，語言偏好為未帶、`en`、`zh-TW` 或仍允許繁中但明確拒絕英文
- **THEN** 外層 `message` 為 `"Success"`，`Content-Language` 為 `en`

## MODIFIED Requirements

### Requirement: 外層訊息依語言偏好挑選語言

系統 SHALL 依 `Accept-Language` 的 q 值由高到低、同值按標頭順序，挑第一個未被拒絕的支援語言（`en`、`zh-TW`）作為一般錯誤的外層 `message` 語言。未帶或空白時用 `en`。選中 `*` 時依 `en`、`zh-TW` 的順序選擇未被 `q=0` 拒絕的語言。不支援或格式錯誤的項目略過，比對不區分大小寫，`zh` 與 `zh-Hant` 對到 `zh-TW`。外層 `message` MUST 是實際使用語言的字串，MUST NOT 回傳訊息鍵。

來源：api-agent-rules A8、ADR-003 D11、[#910](https://github.com/label-suite/label-suite/issues/910) §驗收條件。

#### Scenario: 回應訊息依語言偏好本地化

- **WHEN** 呼叫端帶 `Accept-Language: en` 送出 `GET /api/v1/no-such-resource`
- **THEN** 回覆 `404 NOT_FOUND`，外層 `message` 為 `"The requested resource was not found."`

#### Scenario: 指定 zh-TW 時回中文訊息

- **WHEN** 呼叫端帶 `Accept-Language: zh-TW` 送出 `GET /api/v1/no-such-resource`
- **THEN** 外層 `message` 為 `"找不到指定的資源"`

#### Scenario: 未帶語言偏好時預設 zh-TW

<!-- 保留既有情境名供 OpenSpec 歸檔比對，正文為變更後的契約。 -->

- **WHEN** 呼叫端未帶 `Accept-Language`，並送出 `GET /api/v1/no-such-resource`
- **THEN** 回覆 `404 NOT_FOUND`，外層 `message` 為 `"The requested resource was not found."`，`Content-Language` 為 `en`

#### Scenario: 一般錯誤依偏好或英文預設呈現

- **WHEN** 呼叫端送出空白 `Accept-Language`，並送出 `GET /api/v1/no-such-resource`
- **THEN** 回覆 `404 NOT_FOUND`，外層 `message` 為 `"The requested resource was not found."`，`Content-Language` 為 `en`

#### Scenario: 依 q 值排序挑語言

- **WHEN** 呼叫端帶 `Accept-Language: en;q=0.5, zh-TW;q=0.9` 送出 `GET /api/v1/no-such-resource`
- **THEN** 外層 `message` 為 `"找不到指定的資源"`

#### Scenario: 略過不支援的語言

- **WHEN** 呼叫端帶 `Accept-Language: fr, en;q=0.5` 送出 `GET /api/v1/no-such-resource`
- **THEN** 外層 `message` 為 `"The requested resource was not found."`

#### Scenario: 星號視為接受預設語言

- **WHEN** 呼叫端帶 `Accept-Language: fr, *;q=0.1` 送出 `GET /api/v1/no-such-resource`
- **THEN** 外層 `message` 為 `"The requested resource was not found."`，`Content-Language` 為 `en`

#### Scenario: 星號不選已明確拒絕的英文

- **WHEN** 呼叫端帶 `Accept-Language: en;q=0, *;q=0.5` 送出 `GET /api/v1/no-such-resource`
- **THEN** 外層 `message` 為 `"找不到指定的資源"`，`Content-Language` 為 `zh-TW`

#### Scenario: 中文變體與大小寫對到 zh-TW

- **WHEN** 呼叫端分別帶 `Accept-Language` 為 `zh`、`zh-Hant`、`ZH-tw`、`EN` 送出 `GET /api/v1/no-such-resource`
- **THEN** 前三者的 `message` 為 `"找不到指定的資源"`，`EN` 的 `message` 為 `"The requested resource was not found."`

#### Scenario: 錯誤外層的訊息同樣本地化

- **WHEN** 呼叫端分別指定 `en` 與 `zh-TW` 並觸發 `422 VALIDATION_FAILED`
- **THEN** 錯誤外層的 `message` 分別以英文與繁中呈現
- **AND** 兩次的 `errors[].message` 都為英文

### Requirement: 回應標出實際使用的語言

系統 SHALL 在每個帶外層 `message` 的回應加上 `Content-Language` 標頭，值為 `message` 實際使用的語言（`zh-TW` 或 `en`）。

來源：api-agent-rules A8、[#910](https://github.com/label-suite/label-suite/issues/910) §驗收條件。

#### Scenario: 成功與錯誤回應都帶 Content-Language

- **WHEN** 呼叫端帶 `Accept-Language: zh-TW` 分別送出 `GET /api/v1/health` 與 `GET /api/v1/no-such-resource`，健康檢查成功
- **THEN** 成功回應的 `Content-Language` 為 `en`，錯誤回應的 `Content-Language` 為 `zh-TW`

#### Scenario: 406 回應的 Content-Language 為 zh-TW

- **WHEN** 呼叫端帶 `Accept-Language: fr` 送出 `GET /api/v1/health`
- **THEN** 回覆 `406 NOT_ACCEPTABLE`，外層 `message` 為 `"不支援所要求的語言"`，`Content-Language` 為 `zh-TW`

#### Scenario: 沒有可接受的語言時 406 維持繁中

- **WHEN** 呼叫端帶 `Accept-Language: zh-TW;q=0, en;q=0, *;q=0` 送出 `GET /api/v1/health`
- **THEN** 回覆 `406 NOT_ACCEPTABLE`，外層 `message` 為 `"不支援所要求的語言"`，`Content-Language` 為 `zh-TW`

#### Scenario: 成功外層驗證失敗時仍使用協商語系

- **WHEN** 呼叫端帶 `Accept-Language: zh-TW` 送出請求，且操作產出的回應不符合宣告的成功外層 schema
- **THEN** 回覆 `500 INTERNAL_ERROR`，外層 `message` 為 `"系統發生錯誤，請稍後再試"`，`Content-Language` 為 `zh-TW`
