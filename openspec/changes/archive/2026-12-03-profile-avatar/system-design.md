# System Design

## 分層與類別

01-04 的「儲存」一次提交姓名、聯絡方式與本次頭像異動。文字編輯沿用 `PATCH /api/v1/current-profile`（`updateCurrentProfile`）；更換或移除頭像使用 `PUT /api/v1/current-profile-avatar`（`updateCurrentProfileAvatar`）。兩個操作回同一個 `ApiResponse[ProfileData]`。使用者選取圖片、預覽、點移除與放棄草稿均只在瀏覽器發生。

| 層                 | 沿用或修改的元件                                                                                                                              | 職責                                                                                                                                                |
| :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| Router             | `account/router/profile.py`、`REQUIRE_VIEW`、`REQUIRE_EDIT`                                                                                   | 新增 PUT 及同路徑 GET（`getCurrentProfileAvatar`）；取得登入者授權，解析有界的請求，將私有串流或 envelope 回給呼叫端。                              |
| Schema             | `ProfileUpdateRequest`、`ProfileData`、`SessionUserData`                                                                                      | 重用 `name` 和 `contactInfo` 的既有型別、正規化與允許空字串規則。Profile 回應與所有 session 回應的 `user` 新增可空的 `avatarUrl`。                  |
| Service            | `ProfileService`、`profile_data`、`session_data`；新增帳號內部 `service/avatar.py`                                                            | 決定可讀的本人參照，使用已驗證的 MIME，統一產生版本化網址；`ProfileService` 擁有資料庫提交與此批檔案的生命週期。                                    |
| Repository / Model | `UserRepository.lock`、`UserRepository.get_by_id`、`User`、`EmailChangeRequestRepository`                                                     | 本人帳號列與既有待驗證 Email 資料。個人設定沿用遮蔽投影。                                                                                           |
| Core               | `get_db`、`require_permission`、`UploadStorage`、`UploadScope`、`UploadPolicy`、`UploadBatch`、`StoredUpload`、`Settings.upload_storage_root` | 每請求的 async session、權限矩陣、有界的私有檔案儲存及部署持久卷。依賴工廠注入儲存；檔案與 CPU 工作在工作執行緒執行；不將 DB session 傳入該執行緒。 |
| 前端與部署         | 共用 `apiFetch`、兩種 Compose 共用的 `frontend/nginx.conf`                                                                                    | 讓產生的 multipart 操作沿用 CSRF、cookie 與 session refresh；公開入口容納完整 5 MiB 圖片與 multipart 開銷。                                         |

```mermaid
classDiagram
  class ProfileRouter {
    +update_current_profile_avatar(request Request, grant AccessGrant, service ProfileService) ApiResponse~ProfileData~
    +get_current_profile_avatar(v str, grant AccessGrant, service ProfileService) StreamingResponse
  }
  class ProfileService {
    +update(user_id UUID, name str, contact_info str, now datetime) ProfileData
    +update_avatar(user_id UUID, fields ProfileUpdateRequest, change AvatarChange, now datetime) ProfileData
    +open_avatar(user_id UUID, version str) AvatarContent
  }
  class UserRepository {
    +lock(user_id UUID) bool
    +get_by_id(user_id UUID) User
  }
  class User {
    UUID id
    str name
    str contact_info
    Optional~str~ avatar_url
  }
  class UploadStorage {
    +begin(scope UploadScope) UploadBatch
    +open(scope UploadScope, object_key str) BinaryIO
  }
  class UploadBatch {
    +stage(content BinaryIO, filename str, policy UploadPolicy) StoredUpload
    +publish() void
    +retain() void
    +rollback() void
  }
  ProfileRouter --> AccessGrant
  ProfileRouter --> ProfileService
  ProfileService --> UserRepository
  UserRepository --> User
  ProfileService --> UploadStorage
  UploadStorage --> UploadBatch
  ProfileService --> ProfileData
  SessionUserData ..> AvatarReference : 同一個網址投影
  ProfileData ..> AvatarReference : 同一個網址投影
```

### 表單、圖片與讀取位置

- PUT 只接受 `multipart/form-data`。每個文字欄各一次，`avatarAction=replace` 要求一個 `avatar` 檔案，`avatarAction=remove` 要求沒有檔案。未知、重複欄位及組合錯誤回 `422 VALIDATION_FAILED`。保留合法空字串 `contactInfo`。JSON PATCH 繼續拒絕未知欄位，每次僅更新姓名及聯絡方式；沿用既有呼叫端與型別簽章。
- API 在 multipart parser 暫存前限制此 PUT 的實際請求流為 6 MiB，含無 Content-Length 的分段傳輸；有宣告長度時可先拒絕，仍須按接收的位元組計數，超限即停止，關閉 parser 的暫存物件。限制最多一檔、三個文字欄及文字 part 大小，再以既有 schema 驗證字元數。解析與暫存不使用整包 `request.body()`。後端目前未宣告 multipart parser，實作在 `backend/` 用 `uv add python-multipart` 更新 `pyproject.toml` 與 `uv.lock`。FastAPI 匯出的 OpenAPI 須列出 multipart 欄位，讓 Orval 的 hook 可直接產生 `FormData`。
- 核可原型以 5 × 1024 × 1024 為上限。`UploadPolicy.max_bytes=5242880`、副檔名忽略大小寫（`.jpg`、`.jpeg`、`.png`、`.webp`），實際檔案以儲存層逐段計數，空檔、截斷、檔名不安全、格式互不相符都拒絕。帳號模組的內容驗證器須依 JPG、PNG、WebP 的實際容器結構確認格式與完整結尾，例如 JPEG 段與掃描資料、PNG 區塊長度與校驗、WebP RIFF 長度與影像區塊。MIME 宣告、檔頭魔數單獨皆不足以核准。沿用 `_ValidationReader` 的契約，每次讀取至多 64 KiB；依檔案長度驗證容器，用有界緩衝區處理，不按圖片宣告的像素數配置整張畫布。政策沒有寬度、高度、長寬比、裁切或重編碼條件。用真實三種圖檔、長條圖、假內容、截斷及上限兩側的圖檔驗證。
- 帳號內部保存正規字串 `<format>:<object_key>` 或 NULL。`format` 僅接受 `jpeg|png|webp`，鍵只由 `StoredUpload.object_key` 取得。公開網址只由 service 產生，形如 `/api/v1/current-profile-avatar?v=<64位小寫十六進位摘要>`；摘要為本人 UUID 與當前正規參照的 SHA-256（以固定分隔符串接），用途是區分版本。讀取時以 `grant.principal.user_id` 重讀 DB，核對版本後，使用 `UploadScope("profile-avatar", user_id.hex)` 及 DB 參照開啟檔案。錯誤版本、其他帳號的版本、空引用或已消失／不安全的檔案統一回 `404 NOT_FOUND`。資料庫舊值為 NULL 時回預設；無法辨識的既有表示投影為 NULL，禁止將舊字串當路徑、網址或重新導向。
- 成功讀取以確認的 `image/jpeg`、`image/png` 或 `image/webp` 分塊回傳，附 `Cache-Control: private, no-store` 與 `X-Content-Type-Options: nosniff`。圖片屬檔案回應例外；任何讀取中斷都要關閉描述符。全站獨立登入、延續及重新開頁時，`session_data` 與 `profile_data` 會得到同一版本。個人資料查詢的 key 包含取自 session 的表單所有者 ID，讀取、首次寫入及重送一律帶相同的所有者標頭。只有送出時的帳號仍登入且本次操作仍有效時，才以成功回應同步寫入 profile 與 session 快取。登出／換帳號取消舊身分的讀取，隔離／清除其圖片快取與 object URL；舊帳號的延遲讀寫回應都不能寫入任何一組快取。
- 共用 mutator 傳送 `FormData` 時保留原始 body、刪除預填 Content-Type，交給瀏覽器產生 multipart boundary；JSON 呼叫繼續序列化。讀取由 Orval 的 `getCurrentProfileAvatar` 經同一 mutator 使用 API base、credentials、語言、AbortSignal、timeout、session refresh 與統一錯誤。僅成功且為契約指定圖片類型的 binary 回應讀成 Blob；錯誤照既有 JSON 外層處理。圖片元素顯示 Blob 的 object URL，替換、卸載或登出時撤銷。兩份 Compose 使用相同前端映像及同一 `frontend/nginx.conf`；只在精確 `/api/v1/current-profile-avatar` 路徑設定 `client_max_body_size 6m`，沿用原有代理轉送與標頭。代理整包超過 6 MiB 回 413；直接呼叫 API 也以 413 停止。整包合規但圖檔多 1 byte 由應用程式回 422。用 Lite 與正式層的 Compose 公開入口各以登入 cookie、CSRF 儲存一張有效、恰好 5 MiB 的圖，再從返回網址讀回相同位元組；專測後端 ASGI 的無 Content-Length 超限請求與 multipart 暫存清理。前端測試檢查實際 part、boundary、二進位 Blob 與 JSON 錯誤分流，以及換帳號後的延遲回應不污染兩組快取。首頁維持原有的一筆登入身分查詢（沿用既有 401 延續）；只有自訂頭像且桌面使用者區可見時，才容許外殼額外讀本人版本圖片。

### 交易與並行

1. 通過 CSRF、授權及文字欄位驗證後，更換才建立專屬批次、`stage` 與 `publish`。移除只準備 NULL。舊檔及其參照在進入提交前保持可讀。
2. 本次以 `UserRepository.lock(user_id)` 的既有無值異動 UPDATE 鎖定本人帳號。SQLite 取得寫入鎖，PostgreSQL 取得帳號列鎖。鎖定後重新整理 ORM instance（包括授權查詢已載入的情形），才套用三個欄位；純文字路徑與頭像儲存共用這段更新，不回寫未變更的頭像。這樣兩次移除、替換和文字儲存競爭時，結果依成功提交的先後決定，舊 ORM 快照不會蓋掉其他欄位。重新整理也使「移除已是 NULL」可安全重送。若資料庫明確判定一筆因並行衝突未寫入，整筆回復並沿用 `409 ACCOUNT_UPDATE_CONFLICT`，依 Q40 顯示 Q9 的重試提示且保留草稿；未確認成功不得先更新側欄。
3. 確定寫入、flush 及建立回應投影成功後，由 service 進行唯一一次 commit。確認成功才 `retain` 本批並回應。若在進入 commit 前失敗或 DB 明確拒絕交易，rollback DB 並回復本次新批；舊頭像、姓名與聯絡方式仍是上次已提交值。若在 commit 中斷線或遭取消，提交結果可能未知，保留已 publish 的檔案；此時只回操作失敗，同一引用已提交時仍可被之後的讀取開啟，即使傳送回應或 retain 的後處理出錯也不得 rollback 該批。單靠目前資料列已換了別的參照無法證明較早交易未提交。
4. 確認失敗的批次以同一 handle 重試清理。替換或移除後，已提交的舊批次依「舊頭像回收裁定」處理。沒有同步 worker 或跨模組資料表呼叫，無須新增 `ignore_imports`。兩種 DB 均驗證並行儲存、已確認失敗、提交結果未知，以及重讀已提交內容。

## 關鍵情境

### Scenario: 上傳頭像後側欄立刻更新

```mermaid
sequenceDiagram
  participant C as Client
  participant A as Auth / CSRF
  participant R as ProfileRouter
  participant S as ProfileService
  participant U as UploadStorage / UploadBatch
  participant D as UserRepository / DB
  C->>A: PUT 個人資料及新圖
  alt 登入或授權未通過
    A-->>C: 401 或 403
  else 通過
    A->>R: 本人 grant
    R->>S: 欄位與圖片
    S->>U: stage、publish
    S->>D: 鎖定、寫三欄、提交
    alt 確認已提交
      S->>U: retain
      S-->>R: 遮蔽的 ProfileData
      R-->>C: 200 含新 avatarUrl
    else 明確未提交或結果未知
      Note over S,U: 僅明確未提交可回復本批
      R-->>C: 錯誤外層
    end
  end
```

### Scenario: 頭像格式不支援

```mermaid
sequenceDiagram
  participant C as Client
  participant R as ProfileRouter
  participant S as ProfileService / UploadStorage
  alt 一般選檔
    Note over C: 檢查格式失敗，沒有寫入請求
  else 直接提交不合格內容
    C->>R: 已授權 PUT
    R->>S: 驗證欄位及實際圖片格式
    S-->>R: 拒絕，回復本批
    R-->>C: 422 VALIDATION_FAILED
  end
```

### Scenario: 頭像超過大小上限

```mermaid
sequenceDiagram
  participant C as Client
  participant R as ProfileRouter
  participant U as ProfileService / UploadStorage
  alt 一般選檔
    Note over C: 讀取檔案大小，超限不送出
  else 直接提交，整包在傳輸上限內
    C->>R: 已授權 PUT
    R->>U: 有界讀取
    U-->>R: 實際大小大於 5242880，停止且回復本批
    R-->>C: 422 VALIDATION_FAILED
  end
```

### Scenario: 頭像沒儲存就離開

```mermaid
sequenceDiagram
  participant C as Client
  participant R as ProfileRouter
  participant S as ProfileService
  participant D as UserRepository / DB
  Note over C: 丟棄選圖草稿，沒有 PUT
  C->>R: 已授權 GET current-profile
  R->>S: 讀本人
  S->>D: 取已提交的頭像
  S-->>R: ProfileData
  R-->>C: 200 上次已存的 avatarUrl 或 null
```

### Scenario: 移除頭像後側欄立刻更新

```mermaid
sequenceDiagram
  participant C as Client
  participant R as ProfileRouter
  participant S as ProfileService
  participant D as UserRepository / DB
  C->>R: 已授權 PUT，avatarAction=remove
  R->>S: 姓名、聯絡方式、移除
  S->>D: 鎖定並將三欄同筆提交，頭像為 NULL
  alt 成功
    S-->>R: ProfileData
    R-->>C: 200 avatarUrl=null
  else 未提交
    R-->>C: 錯誤外層，舊圖可讀
  end
```

### Scenario: 移除頭像沒按儲存就離開

```mermaid
sequenceDiagram
  participant C as Client
  participant R as ProfileRouter
  participant S as ProfileService
  participant U as UploadStorage
  Note over C: 丟棄移除草稿，無寫入請求
  C->>R: 已授權 GET 既有頭像網址
  R->>S: 本人與版本
  S->>U: 用 DB 當前參照及本人 scope 開啟
  alt 版本、範圍與檔案相符
    R-->>C: 200 已存圖片
  else 無可見檔案
    R-->>C: 404 NOT_FOUND
  end
```

### Scenario: 頭像不限尺寸

```mermaid
sequenceDiagram
  participant C as Client
  participant R as ProfileRouter
  participant S as ProfileService
  participant U as UploadStorage
  participant D as UserRepository / DB
  C->>R: 已授權 PUT，合格長條圖
  R->>S: 個人資料與原圖
  S->>U: 驗證實際格式與位元組數，publish 原圖
  S->>D: 提交本人替換
  S->>U: retain
  R-->>C: 200 含新 avatarUrl
```

## 常駐文件異動

| 文件                                             | 章節                        | 摘要                                                                                     |
| :----------------------------------------------- | :-------------------------- | :--------------------------------------------------------------------------------------- |
| `docs/diagrams/architecture/backend-modules.mdx` | account、主要情境、決策紀錄 | 同步個人設定路由、服務、類別圖與儲存交易的時序；登入狀態與個人設定投影共用私有圖片網址。 |

## 資料模型異動

本次無資料模型異動。字典 account 模組既有 `users.avatar_url` 對應 ORM `User.avatar_url`、實體表 `users.avatar_url`（可空 TEXT），只有內容表示的約定；沒有新表、索引、關聯或 Alembic 升降版。SQLite 與 PostgreSQL 皆使用同一個欄位，由既有私有 volume 保存圖片。

## 權限檢查點

依 PRD §權限矩陣，平台成員及系統管理員（含 Seeder）皆限自己。登入與帳號狀態由 cookie session dependency 驗證，系統角色取自 DB；個人操作無任務成員條件。GET 依 `account.profile.view`，PUT/PATCH 依 `account.profile.edit` 及既有 CSRF 中介層。讀取個人資料、文字 PATCH 與頭像 PUT 的路由在存取個人資料或解析 multipart 前，將選用的 `X-Expected-Account-Id` UUID 與 `grant.principal.user_id` 比對。不符回既有 403，格式無效回 422，省略時維持既有行為。只有 grant 決定資源歸屬，圖片 GET 仍只依本人與已提交版本核對。路徑、表單、query 都不能指定 owner、帳號、storage key、外部網址或實體位置；版本僅用於比較。回應與錯誤不得夾帶儲存參照、檔名、內部路徑或圖檔內容的診斷。兩種角色均得到相同的本人資料投影。任務、資料集、標準答案與測試集辨識資訊不在這些投影或儲存範圍內。

## 舊頭像回收裁定

維護者於 2026-12-02 裁定 Q1 採方案一。#866 在替換或移除交易提交後立即撤銷舊版網址。已解除引用的圖片暫留私有儲存，後續由獨立工作安全回收。[#916](https://github.com/label-suite/label-suite/issues/916)
