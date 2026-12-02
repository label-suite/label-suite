# System Design

## 分層與類別

在 `backend/app/core/upload_storage.py` 提供本機檔案系統實作。查過 `app/core/config.py`、`paths.py`、`db.py`、`app/main.py` 和既有帳號模組。設定沿用 B10 的 `Settings`，`paths.py` 維持共用 URL 常數。共用儲存只有 Python 標準庫依賴，模組 service 可直接使用，符合 B1、B12 與 ADR-003 D12 的依賴方向。這次無 Router、跨業務模組匯入或權限鍵異動。

```mermaid
classDiagram
  class Settings {
    +Path upload_storage_root
  }
  class UploadStorage {
    +begin(scope: UploadScope) UploadBatch
    +open(scope: UploadScope, object_key: str) BinaryIO
  }
  class UploadScope {
    +str namespace
    +str owner_key
  }
  class UploadPolicy {
    +int max_bytes
    +Mapping media_types_by_extension
    +validate_content(content: BinaryIO, media_type: str) bool
  }
  class UploadBatch {
    +stage(content: BinaryIO, filename: str, policy: UploadPolicy) StoredUpload
    +publish() None
    +retain() None
    +rollback() None
  }
  class StoredUpload {
    +str object_key
    +str filename
    +str media_type
    +int byte_size
  }
  UploadStorage ..> Settings : 根目錄由組裝方傳入
  UploadStorage --> UploadBatch
  UploadStorage ..> UploadScope
  UploadBatch --> UploadScope
  UploadBatch ..> UploadPolicy
  UploadBatch ..> StoredUpload
```

- **依用途驗證。** `UploadScope` 來自呼叫 service 已授權的資源。命名空間、歸屬鍵和物件鍵採有界的路徑段格式，所有讀寫位置以共用程式生成。使用者檔名只作為資訊。驗證拒絕空值、`.`、`..`、路徑分隔字元、控制字元和磁碟機路徑格式。副檔名依服務傳入的白名單比對，檔名保留原先有效文字。儲存再以同一政策中的伺服器內容驗證器驗證對應媒體類型，瀏覽器聲明的 MIME 和長度只供呼叫方早期判斷。讀取既有檔案使用已授權範圍與受控物件鍵，不接受任意路徑或跟隨符號連結。
- **有界寫入。** 以固定大小區塊讀取（設計上限每次 64 KiB），逐段計算位元組數，超出 `max_bytes` 前停止寫入。內容驗證器取得唯讀檔案串流，必須同樣採有界讀取。每筆檔案先以排他方式在私有暫放區建立，驗證失敗便只移除當筆。合法同名或同內容檔案各有伺服器產生的不同鍵。部署必須有足夠磁碟空間，讀取、驗證或寫入故障以型別化儲存錯誤回到 service。
- **政策由使用方提供。** 頭像 JPG／PNG／WebP 與單檔 5 MB 來自 01-04。資料集單檔 200 MB 及 UTF-8 JSON／`.json` 一行一筆來自 03-02。PDF、圖片及 Markdown 附件沿用 03-02 第四步的政策。共用能力檢查呼叫方傳入的位元組上限和內容驗證規則，具體格式剖析、欄位和跨檔一致性在使用方完成。這個共用入口沒有按任務類型或副檔名分派業務處理。
- **資料庫交易由業務 service 擁有。** 每批在 `{root}/{namespace}/{owner_key}/{batch_id}/` 排他建立，同一檔案系統內將私有暫放目錄原子重新命名到定稿子目錄。物件鍵包含伺服器核發的批次與物件識別，並受已授權範圍限制。先驗證和定稿，service 再以原有 DB 交易寫入可引用的業務資料，縮短占用 DB 的時間。只有確定提交後才 `retain()`。確定失敗便回復，回復只移除本批，重複執行安全。取消時等讀寫或提交結果已知再回復或保留。提交結果不明時由擁有交易的 service 確認業務引用，確認前保留檔案，避免刪除已提交的資料。替換或移除舊檔在業務交易成功後由使用方處理。本能力不宣稱檔案系統與資料庫有跨行程原子交易。
- **持久部署。** `backend/app/core/config.py` 在 API `Settings` 管理 `UPLOAD_STORAGE_ROOT`，預設 `./data/uploads`。設定解析與物件初始化沒有檔案寫入，首次使用才建立工作目錄。`config.py` 已達 B11 上限，新增欄位及其說明時濃縮同檔的設定層級摘要，保留其語意並用既有檔案大小測試驗證。Lite 及正式 Compose 的 API 均將自己的 `label-suite-uploads` 具名 volume 掛載於 `/app/uploads`，用各自既有的 Compose 專案名稱隔離。後端映像建立可供 `app` 使用者寫入的私有掛載目錄。沒有公開路徑、外部服務、備援工作或其他容器掛載。需要共用同一 volume 的工作程序由實際使用方依權限與 ADR-008 D1 設計。

### 內部錯誤介面

| 類型                    | 條件                                           | 呼叫端行為                                                               |
| :---------------------- | :--------------------------------------------- | :----------------------------------------------------------------------- |
| `UploadValidationError` | 檔名不合法、超過實測位元組上限、媒體類型不合規 | 保留同批其他檔案，依用途在本功能回報可修正的範圍。                       |
| `UploadNotFoundError`   | 查無物件、物件不在指定範圍或位置不安全         | 向業務 service 回傳同一種結果，避免區分另一範圍的物件是否存在。          |
| `UploadStorageError`    | 開檔、讀寫、驗證器執行、定稿或回復無法完成     | 呼叫端得知操作失敗。回復失敗時保留可重試的批次，已確認提交的檔案不回復。 |

內部錯誤提供穩定的型別與原因，外部錯誤格式和授權依賴由將來的使用方各自依契約接入。本次不註冊 HTTP 錯誤碼、不新增 handler。既有 OpenAPI 產物維持相同。

## 關鍵情境

本次技術情境起訖於已授權的業務 service。下列標題作為 OpenSpec delta 與驗收的共同追溯名稱。

### Scenario: 伺服器驗證上傳檔案並逐檔拒絕

```mermaid
sequenceDiagram
  participant Service as 已授權的業務 Service
  participant Batch as UploadBatch
  participant Policy as UploadPolicy
  participant FS as 私有檔案系統
  Service->>Batch: stage(串流、檔名、政策)
  Batch->>Policy: 檢查名稱及允許的格式
  Batch->>FS: 排他建立暫放檔並逐段寫入
  Batch->>Policy: 對暫放檔串流作內容檢查
  alt 檔名、大小或內容不符
    Batch->>FS: 移除當筆暫放檔（若有）
    Batch-->>Service: 回傳可區分原因的型別化錯誤
  else 合格
    Batch-->>Service: 回傳不透明物件鍵與安全檔案資訊
  end
```

### Scenario: 業務操作失敗時回復當次寫入的檔案

```mermaid
sequenceDiagram
  participant Service as 業務 Service
  participant Batch as UploadBatch
  participant FS as 私有檔案系統
  participant DB as 既有資料庫
  Service->>Batch: publish()，檔案已逐筆驗證
  Batch->>FS: 同一 volume 內原子定稿一批檔案
  Service->>DB: 寫業務資料及引用後提交
  alt 確認提交成功
    DB-->>Service: 成功
    Service->>Batch: retain()
  else 確認操作未提交
    DB-->>Service: 失敗
    Service->>Batch: rollback()
    Batch->>FS: 移除本批新檔，保留其他批次
  end
```

### Scenario: 容器重建後保留已提交的檔案

```mermaid
sequenceDiagram
  participant API as 原 API 容器
  participant FS as API 私有具名 volume
  participant Next as 重建後的 API 容器
  API->>FS: 定稿已提交的檔案
  Next->>FS: 掛載同一專案的同一 volume
  Next->>FS: 以同一授權範圍及物件鍵讀取
  FS-->>Next: 既有檔案位元組
```

## 常駐文件異動

| 路徑                                                              | 異動                                                                                                 |
| :---------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| `docs/diagrams/architecture/backend-modules.mdx`                  | §後端基礎建設列出共用儲存入口、服務交易交界及私有 volume。規劃時已同步，實作驗收核對實際介面。       |
| `docs/product/roadmap.mdx`                                        | §排序依據與§決策紀錄補上檔案儲存與任務列表可並行，各自仍是新增任務基本資料的前置，頭像依賴檔案儲存。 |
| `.env.example`、`docs/development/workflow/local-development.mdx` | 同步本機根目錄、兩層私有 volume、容器重建和保留資料的操作方式。                                      |

## 資料模型異動

本次無資料模型異動。`account` 的 `avatar_url` 欄位已存在，#866 決定如何透過既有欄位交接。資料集、工作草稿、附件與紀錄的參照由各使用方依規格接入。這個能力對 SQLite 和 PostgreSQL 的交易一律採相同補償介面。

## 權限檢查點

- 目前的登入、角色與權限矩陣由使用方依 S1、S3、S4 和 PRD 檢查，並從授權資源推導 `UploadScope`。另一個範圍的參照不能讀到檔案。未提交或未正式授權的檔案沒有一般可讀取路徑，物件鍵的不可預測性不取代授權。原始檔名、內容、磁碟路徑和權限敏感識別資訊均不寫入診斷或通用回應。
- 05-03 的匯入前預覽、欄位分類、答案及切分資訊隔離由使用方依既有規格先處理。任何可能包含標準答案或測試集辨識資訊的原始輸入不交給這個共用儲存，包括它的暫放區。匯入後的受保護內容、期限及專用讀取流程沿用各使用方的規格，本次沒有公開原檔或通用下載能力。

## 驗證與技術界線

- Unit 驗證檔名、路徑段、政策邊界與禁止的輸入。不靠使用者提供的長度或 MIME 作成功依據。用固定長度的合成串流驗證 200 MB 級檔案與上限前後的行為，確認程式永遠使用有界讀取並在超限當下停止。
- Integration 以 `tmp_path` 的真實檔案系統驗證同名隔離、錯誤格式、當筆拒絕保留其他檔案、同批多檔回復、先前成功批次保留、隱藏暫放、跨 scope 與符號連結防護、讀寫／驗證故障和回復冪等。重試採新的批次，確認過去的檔案沒有被覆寫。同步檔案工作由 API service 在事件迴圈外執行，等待該工作結束後才處理取消或清理，避免背景寫入與回復同時動作。
- Compose 在 Lite 和正式層各驗證持久 volume、非 root 可寫性、私有檔案權限及同一 volume 上的容器重建讀回。既有 OpenAPI 及兩種資料庫整合測試繼續通過。檔案系統故障使補償失敗時，由呼叫方收到明確失敗，保留可安全重試的範圍。行程突然終止可能留下沒有業務引用的檔案，後續恢復須先確認引用，沒有自動全域刪除。
