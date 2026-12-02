# System Design

## 分層與類別

回應語言由既有 `app/core/` 共用元件負責。所有 JSON 成功操作沿用 `ok(data, request)`，由 `success` 固定以英文目錄取 `common.ok`。成功組裝可移除個別訊息鍵與請求語系參數，避免讓路由覆寫共用成功訊息。

| 沿用元件                                         | 職責                                                                                                                                                                  |
| :----------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `envelope.py`                                    | 組成功與錯誤外層。成功讀英文的 `common.ok`。錯誤依請求狀態挑語系，並在建立回應時設定實際的 `Content-Language`。                                                       |
| `i18n.py`                                        | 語系預設改為 `en`，萬用範圍 `*` 依支援順序先考慮英文。維持原有權重排序、映射及明確拒絕規則。                                                                          |
| `LocaleMiddleware`                               | 在 `/api/v1` 入口協商並保存錯誤語系。若無可接受語系，明確指定 `zh-TW` 組 `406`，不經一般預設。於真正送出 JSON 成功回應時寫 `Content-Language: en`，錯誤由建構器標示。 |
| `UnhandledExceptionMiddleware`                   | 回應開始前的未處理例外，包括 response schema 驗證失敗，由其委託 `error_response` 組 `500`，依請求原始協商結果取字。                                                   |
| `ApiResponse[T]`、`ErrorResponse`、`ErrorDetail` | 沿用現有欄位、型別及封裝結構。                                                                                                                                        |

`ok()` 在請求狀態標記成功外層，原先協商的語系供錯誤外層使用。中介層在 `http.response.start` 同時檢查成功外層標記、實際 HTTP 狀態和媒體型別。帶標記的 `2xx application/json` 回應設定為英文，`204` 與 `205` 除外。其餘回應優先使用自身提供的 `Content-Language`，包含錯誤、檔案與串流。語言協商與 `406` 只作用在 `/api/v1`。

```mermaid
classDiagram
  class LocaleMiddleware {
    +__call__(scope, receive, send) None
  }
  class Envelope {
    +ok(data, request) ApiResponse
    +success(data, catalog) ApiResponse
    +error_response(status_code, code, message_key, catalog, state) JSONResponse
  }
  class I18n {
    +resolve_locale(accept_language) str
  }
  class MessageCatalog {
    +effective_locale(locale) str
    +translate(key, locale, params) str
  }
  LocaleMiddleware --> I18n
  LocaleMiddleware --> Router
  LocaleMiddleware --> Envelope
  Router --> Envelope
  Router --> Service
  Service --> Repository
  Repository --> Model
  Envelope --> MessageCatalog
  UnhandledExceptionMiddleware --> LocaleMiddleware
  UnhandledExceptionMiddleware --> Envelope
```

## 關鍵情境

### Scenario: 中文介面讀取個人資料仍收到英文成功訊息

```mermaid
sequenceDiagram
  participant C as Client
  participant L as LocaleMiddleware
  participant A as 認證與授權依賴
  participant R as Router
  participant S as Service
  participant DB as Repository／DB
  C->>L: GET /api/v1/current-profile，Accept-Language zh-TW
  L->>L: 保存錯誤語系 zh-TW
  L->>A: 依現有 cookie 與權限矩陣驗證
  A->>R: 放行既有授權的本人
  R->>S: 讀取個人資料
  S->>DB: 查詢
  DB-->>S: 原有資料
  S-->>R: 原有允許欄位，電子郵件已遮蔽
  R-->>L: 200 JSON，ok() 固定取 Success
  L-->>C: Content-Language en
```

### Scenario: 一般錯誤依偏好或英文預設呈現

```mermaid
sequenceDiagram
  participant C as Client
  participant L as LocaleMiddleware
  participant R as Router／Exception handler
  participant E as error_response
  C->>L: API 請求
  alt 沒帶或空白，或選中允許英文的星號
    L->>L: 保存 en
  else 協商到繁中
    L->>L: 保存 zh-TW
  end
  L->>R: 交付原請求
  R->>E: 既有錯誤狀態與錯誤碼
  E-->>R: 以已選語系組外層 message 及 Content-Language
  R-->>C: 送出錯誤，422 的逐欄位訊息仍為英文
```

### Scenario: 成功外層驗證失敗時仍使用協商語系

```mermaid
sequenceDiagram
  participant C as Client
  participant U as UnhandledExceptionMiddleware
  participant L as LocaleMiddleware
  participant R as Router／FastAPI
  C->>U: API 請求，Accept-Language zh-TW
  U->>L: 轉交請求
  L->>R: 保存 zh-TW 並交付請求
  R-->>U: ResponseValidationError，尚未送出回應
  U-->>C: 500 INTERNAL_ERROR，繁中外層訊息，Content-Language zh-TW
```

### Scenario: 沒有可接受的語言時 406 維持繁中

```mermaid
sequenceDiagram
  participant C as Client
  participant L as LocaleMiddleware
  participant E as error_response
  C->>L: API 請求，所有語言均不可用
  L->>E: 406 NOT_ACCEPTABLE，明確指定 zh-TW
  E-->>L: 繁中錯誤外層，Content-Language zh-TW
  L-->>C: 回應，流程止於語言中介層
```

### Scenario: 無內容操作仍回 204

```mermaid
sequenceDiagram
  participant C as Client
  participant L as LocaleMiddleware
  participant R as Router
  participant S as Service
  C->>L: 以支援語言提出登出請求
  L->>R: 交付請求
  R->>S: 執行既有登出流程
  S-->>R: 完成
  R-->>C: 204，無 body
```

## 常駐文件異動

| 路徑                                             | 章節         | 摘要                                                           |
| :----------------------------------------------- | :----------- | :------------------------------------------------------------- |
| `docs/diagrams/architecture/backend-modules.mdx` | 後端基礎建設 | 請求管線、外層建構與 i18n 範例對齊新契約，依文件 PR 範圍同步。 |

## 資料模型異動

本次無資料模型異動。

## 權限檢查點

先有的語言協商、CSRF、認證、授權、身分關係及欄位遮蔽維持原順序。語言規則涵蓋 `health` 與 `account`，不引入資源存取、新欄位或測試集資料。
