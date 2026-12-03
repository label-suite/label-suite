# System Design

## 分層與類別

本次沒有新端點。既有 `ProfileRouter` 繼續只呼叫 `ProfileService`；本人頭像替換或移除在 API 的 async session 中，將舊參照與新參照的切換、回收候選寫入放進同一筆交易。實體檔回收由 worker 的 sync session 執行，`AvatarReclaimService` 每批重新鎖定本人 `users` 列並核對目前參照，Repository 不碰檔案系統也不 commit。

`UploadStorage.delete` 是搜尋既有 `begin`、`open`、`UploadBatch.rollback` 與帳號頭像呼叫路徑後，擴充原有 `backend/app/core/upload_storage.py` 的共用介面；不另建第二套私有儲存元件。`app/scheduler/` 不 import 業務模組，只由 `app/worker.py` 以字串登記 `account` 的每日工作。

```mermaid
classDiagram
  direction LR
  class ProfileRouter {
    <<既有 router>>
    +update_current_profile_avatar(...) ApiResponse~ProfileData~
  }
  class ProfileService {
    <<修改 service，async>>
    +update_avatar(user_id UUID, fields ProfileUpdateRequest, upload Optional~tuple~, now datetime) ProfileData
  }
  class UserRepository {
    <<修改 repository，async 與 sync>>
    +lock(user_id UUID) bool
    +get_by_id(user_id UUID, fresh bool) User optional
  }
  class AvatarReclaimRepository {
    <<新增 repository，async 與 sync>>
    +add(candidate AccountAvatarReclaimCandidate) None
    +due_batch(now datetime, limit int) list~AccountAvatarReclaimCandidate~
    +delete(user_id UUID, object_key str) int
  }
  class AccountAvatarReclaimCandidate {
    <<新增 model>>
    +user_id UUID
    +object_key str
    +detached_at datetime
    +eligible_at datetime
  }
  class AvatarReclaimTask {
    <<新增 Celery task>>
    +reclaim_avatar_files() None
  }
  class AvatarReclaimService {
    <<新增 service，sync>>
    +reclaim() AvatarReclaimOutcome
  }
  class AvatarReclaimPolicy {
    <<新增 value object>>
    +retention timedelta
    +batch_size int
    +time_budget timedelta
    +eligible_at(detached_at datetime) datetime
  }
  class UploadStorage {
    <<修改 app/core，同步阻塞>>
    +delete(scope UploadScope, object_key str) UploadDeleteOutcome
  }
  class UploadDeleteOutcome {
    <<新增 enum>>
    DELETED
    NOT_FOUND
  }
  ProfileRouter --> ProfileService
  ProfileService --> UserRepository
  ProfileService --> AvatarReclaimRepository
  AvatarReclaimRepository --> AccountAvatarReclaimCandidate
  AvatarReclaimTask --> AvatarReclaimService
  AvatarReclaimService --> AvatarReclaimRepository
  AvatarReclaimService --> UserRepository
  AvatarReclaimService --> AvatarReclaimPolicy
  AvatarReclaimService --> UploadStorage
  UploadStorage --> UploadDeleteOutcome
```

API 與 worker 不共用 session 或 ORM instance。API 只在既有 async request session 中寫引用與候選；worker 只經 `worker_session` 取得 sync session，每批自行 commit。`ProfileService` 與 `AvatarReclaimService` 都以相同的 `UserRepository.lock` 鎖本人列，使 SQLite 的條件式 `UPDATE` 寫鎖與 PostgreSQL 的列鎖沿用現有順序，不新增跨模組 import 或 `ignore_imports`。

## 關鍵情境

### Scenario: 替換或移除頭像只建立本人舊檔的回收候選

```mermaid
sequenceDiagram
  participant C as Client
  participant A as require_permission
  participant R as ProfileRouter
  participant S as ProfileService
  participant U as UploadStorage
  participant UR as UserRepository
  participant QR as AvatarReclaimRepository
  participant DB as DB
  C->>A: PUT /api/v1/current-profile-avatar
  A-->>R: 本人 AccessGrant
  R->>S: update_avatar(user_id, fields, upload, now)
  opt 選取新檔
    S->>U: begin、stage、publish，本人 profile-avatar scope
  end
  S->>UR: lock(user_id) 並 fresh read
  UR->>DB: 鎖定本人 users 列並讀舊 avatar_url
  S->>DB: 寫姓名、聯絡方式及新參照或 NULL
  opt 舊參照格式有效且物件鍵與新參照不同
    S->>QR: add(user_id, old_object_key, detached_at, eligible_at)
    QR->>DB: INSERT 候選，與 users 更新同交易
  end
  alt commit 確認成功
    S->>DB: commit
    S->>U: 新批次 retain
    S-->>R: ProfileData
    R-->>C: 200 成功外層
  else commit 確認失敗
    S->>DB: rollback，引用與候選一起還原
    S->>U: 新批次 rollback
    R-->>C: 既有錯誤外層
  else commit 結果不明
    Note over S,U: 不刪新檔或舊檔，也不假定候選已提交
    R-->>C: 既有錯誤外層
  end
```

同一個舊物件重試寫候選時，以複合主鍵衝突視為候選已存在，不把 `eligible_at` 提早。文字 PATCH 不改 `avatar_url`，不建立候選。舊值是 `NULL`、legacy 字串，或與新參照相同時也不建立候選。

### Scenario: 到期候選只回收已解除引用的本人私有檔案

```mermaid
sequenceDiagram
  participant W as reclaim_avatar_files
  participant S as AvatarReclaimService
  participant QR as AvatarReclaimRepository
  participant UR as UserRepository
  participant DB as DB
  participant U as UploadStorage
  W->>S: reclaim()
  loop 穩定排序的每批候選
    S->>QR: due_batch(now, 500)
    QR->>DB: SELECT eligible_at 不晚於 now
    loop 每個候選
      S->>UR: lock(user_id) 並 fresh read
      UR->>DB: 鎖定本人 users 列並讀 avatar_url
      alt 帳號目前仍引用同一 object_key
        S->>QR: delete(candidate)
        Note over S,U: 不刪實體檔
      else 帳號不存在
        Note over S,QR: users 不實體刪除；若資料損壞則整批失敗，不猜測 owner
      else 已確認沒有目前引用
        S->>U: delete(avatar_scope(user_id), object_key)
        alt DELETED 或 NOT_FOUND
          S->>QR: delete(candidate)
        else UploadStorageError
          Note over S,DB: rollback 本批，候選保留供下次重試
        end
      end
    end
    S->>DB: commit 本批
  end
  S-->>W: AvatarReclaimOutcome，只含數量與 complete
```

物件定址只能由候選的 `user_id` 建出 `UploadScope("profile-avatar", user_id.hex)`，再搭配通過共用層格式驗證的完整 `object_key`。不得接受檔案路徑、namespace、owner 或萬用字元輸入；因此同一帳號的現用頭像與其他帳號的物件都不在刪除目標內。

### Scenario: 並行替換、移除與回收仍保留現用頭像

```mermaid
sequenceDiagram
  participant C1 as Client A
  participant P as ProfileService
  participant W as AvatarReclaimService
  participant UR as UserRepository
  participant DB as SQLite 或 PostgreSQL
  participant U as UploadStorage
  par 回收工作先取得本人鎖
    W->>UR: lock(user_id)
    UR->>DB: 鎖本人 users 列
    W->>DB: fresh read avatar_url
    alt 候選是現用參照
      W->>DB: 刪候選後 commit，不刪檔
    else 候選不是現用參照
      W->>U: 精確 delete 舊 object_key
      W->>DB: 刪候選後 commit
    end
  and 使用者同時儲存替換或移除
    C1->>P: update_avatar(...)
    P->>UR: lock(user_id)，等待同一把鎖
    UR->>DB: 鎖定後 fresh read
    P->>DB: 依鎖定後讀到的現值寫引用與候選並 commit
    P-->>C1: 200 或既有衝突錯誤
  end
```

每日工作可能被 scheduler 補送、手動重跑或前一日未完成後再跑；`delete` 的 `NOT_FOUND`、候選複合主鍵及每批完成後才刪候選，使重試冪等。PostgreSQL 可讓兩個工作同時讀到候選，但兩者都在刪檔前鎖同一本人列並重新核對；第二個精確刪除只會得到 `NOT_FOUND`。SQLite 由既有 5 秒 busy timeout 與同一寫鎖序列化；寫入衝突不得略過，整批 rollback 後由下次工作重試。

### Scenario: 提交結果不明時不刪除任何可能仍被引用的檔案

```mermaid
sequenceDiagram
  participant C as Client
  participant P as ProfileService
  participant DB as DB
  participant U as UploadStorage
  C->>P: 儲存新頭像
  P->>U: publish 新物件
  P->>DB: 寫新參照與舊物件候選後 commit
  DB--xP: 連線中斷，commit 結果不明
  Note over P,U: 例外本身不是證據，不呼叫 rollback 刪新批次，也不刪舊檔
  P-->>C: 錯誤外層
  Note over DB,U: 每日工作只處理資料庫中已提交的候選，且刪除前重查目前 avatar_url
```

未知提交本身不是可刪除證據。本次不掃描結果不明時留下的新檔，也不掃描歷史孤兒；這些檔案安全滯留，完整掃描、列舉介面與持久游標交由 #930。

### Scenario: SQLite 與 PostgreSQL 留下可重跑的回收證據

兩種資料庫使用同一個 Alembic schema、同一組 service 與 repository 契約。整合驗收固定時間，建立兩個帳號及現用、舊用物件，逐一重跑替換、移除、候選到期、並行、儲存刪除故障與 commit 結果不明情境；每次重跑後核對資料庫候選、本人現用檔及另一帳號檔案。SQLite 使用暫存資料庫與私有目錄，PostgreSQL 使用隔離測試資料庫與另一個私有目錄；證據記錄命令、資料庫種類、案例名稱、候選與檔案結果，不記物件內容或帳號識別碼。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                           | 異動 | 摘要                                                                                                        |
| :--------------------------- | :--- | :---------------------------------------------------------------------------------------------------------- |
| §預定模組與資料表歸屬        | 修改 | `account` 增為 10 張，加入回收候選表                                                                        |
| §account                     | 修改 | 加入候選寫入、每日回收分層、類別與主要情境                                                                  |
| §後端基礎建設／§共用上傳儲存 | 修改 | `UploadStorage` 增加精確、冪等的單物件刪除介面                                                              |
| §設定、§每日排程             | 修改 | `UPLOAD_STORAGE_ROOT` 下移至 `WorkerSettings`，API 與 worker 共用私有 volume；登記第六支 `account` 每日工作 |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`
- 一致性檢查：`pnpm check:er` 已通過。

| 表                                 | 異動 | 欄位／索引                                                                                                            | 波及的表（依字典 FK 與被參照）                              | Alembic migration 可逆                                                                                   | SQLite 與 PostgreSQL 的差異                                                                                                   |
| :--------------------------------- | :--- | :-------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| `account_avatar_reclaim_candidate` | 新增 | 複合 PK `user_id`、`object_key`；`detached_at`；有索引的 `eligible_at`；CHECK 保證 `eligible_at` 不早於 `detached_at` | `user_id` 以 CASCADE FK 指向 `users.id`；沒有其他表參照候選 | `upgrade` 建表與索引；`downgrade` 可完整刪表，但會失去尚未處理的回收候選，回滾前不得把它解讀成已刪實體檔 | 共用 `UtcDateTime`、命名慣例、複合 PK、FK、CHECK 與 B-tree 索引；不使用 PostgreSQL 專屬型別、部分索引、`SKIP LOCKED` 或 JSONB |

表數由 44 增為 45、欄位由 380 增為 384、單欄 FK 由 42 增為 43。`object_key` 固定為 65 個 ASCII 十六進位與連字號字元，不保存可控路徑。`eligible_at` 固定為 `detached_at` 加 24 小時，重試不得把期限提早。

本次不做全量孤兒掃描，不新增掃描游標表；完整掃描與持久續跑設計交由 #930。

## 給使用者的介面說明

| 面向               | `UploadStorage.delete` 契約                                                                                                                                                                                                                                                                                                              |
| :----------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外分類           | `UploadDeleteOutcome.DELETED` 與 `NOT_FOUND` 都是已確認結果；格式不合法、scope 不可用或檔案不存在對外統一為 `NOT_FOUND`，避免洩漏路徑。符號連結、權限、I/O、身分變動或無法確認刪除結果是伺服器故障，丟不帶路徑的 `UploadStorageError`。本介面沒有 callback 或外部驗證器；若未來加入，callback 例外必須原樣視為呼叫端故障，不得轉成已刪除 |
| 同步或 async       | 與既有 `begin`、`open` 一樣是同步阻塞介面。API 若極少量呼叫須經 `anyio.to_thread.run_sync`；本次已知呼叫者是 Celery worker 的同步 service，直接呼叫                                                                                                                                                                                      |
| 重試與清理責任     | 共用層只精確刪除目標物件並清掉該物件空出的 batch 目錄，不清 owner 或 namespace。`UploadStorageError` 時由 `AvatarReclaimService` rollback 當批資料庫交易、保留候選並在下次每日工作重試；共用層不自行重試，不移除候選                                                                                                                     |
| 生命週期與執行邊界 | `UploadStorage` 無跨呼叫狀態；`UploadDeleteOutcome` 只描述這一次刪除。它可在 API thread 或 worker process 內建立，但物件、檔案描述符與 path 驗證結果不得跨 process、task 或交易保存。資料庫候選才是可持久的重試狀態                                                                                                                      |
| 下一個已知呼叫者   | 既有每日維護工作呼叫 `AvatarReclaimService`；service 只讀取已提交且到期的候選，先由候選 `user_id` 建 `avatar_scope`，鎖定並重讀目前 `users.avatar_url`，確認 `object_key` 不再被本人引用後才呼叫；它不接受 HTTP body、task 參數或使用者提供的 path                                                                                       |

這個 core 變更不新增使用者可見端點、回應欄位或錯誤碼。使用者仍只看到既有儲存成功或錯誤外層，舊網址在業務引用更新時立即失效；存檔交易只記錄候選，實體刪除只由每日維護工作執行，不延長使用者請求。

## 權限檢查點

| 檢查點         | 層                                           | 規則                                                                                                                                                   |
| :------------- | :------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 儲存替換或移除 | 既有 `require_permission` 與 `ProfileRouter` | 只接受已驗證 session 的 `account.profile.edit`，`user_id` 只取自 `AccessGrant.principal`；路徑、body、multipart 與 Celery 參數都不能指定帳號或回收物件 |
| 候選建立       | `ProfileService`                             | 只使用鎖定後 fresh read 的本人舊 `avatar_url`；不接受前端送入舊參照，legacy 或不合法參照不轉成檔案路徑                                                 |
| 實體刪除       | `AvatarReclaimService`                       | 無使用者角色入口；候選的 FK owner、固定 `profile-avatar` namespace 與完整 `object_key` 共同限制刪除範圍，刪除前重新核對本人現用參照                    |
| 欄位遮蔽       | Router response 與 task log                  | API 回應不新增候選、物件鍵、保留期限或刪除結果欄位；每日工作 log 只有計數與 `complete`，不得寫帳號、物件鍵、路徑或檔案內容                             |
| 測試集答案隔離 | 全部                                         | 只處理 01 帳號的本人頭像與私有儲存 metadata，不讀 task、dataset、標記、審核或答案資料；標記員可到達的端點 payload 沒有新增任何標準答案或測試集標記     |

## 技術待決問題

| #     | 問題                                                                                     | 影響                                                                           | 建議答案                                                                                                                                    |
| :---- | :--------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------ |
| SD-Q1 | 實體回收在業務交易確認後立即執行、每日工作執行，或兩者並用？對應 system-analysis 第 1 題 | 決定 API 延遲、失敗重試位置、worker 與 volume 接線，以及 Scenario 的時間界線   | 已決：依 `clarification.md` Q1，存檔交易只原子記錄候選；實體刪除只由既有每日維護工作執行                                                    |
| SD-Q2 | 保留期限與起算點為何？對應 system-analysis 第 2 題                                       | 決定 `eligible_at`、測試時鐘與實際最長磁碟滯留時間                             | 已決：依 `clarification.md` Q2，從同交易的 `detached_at` 起保留 24 小時；每日工作使實際刪除落在 24 至 48 小時之間，任何重試不得把期限提早   |
| SD-Q3 | commit 結果不明的檔案，什麼證據足以進入候選？對應 system-analysis 第 3 題                | 決定未知提交的新檔能否回收，以及是否需要 reconciliation                        | 已決：依 `clarification.md` Q3，例外本身不算證據；只有已提交候選可被處理，且刪除前再以目前 `users.avatar_url` 核對。沒有候選的新檔交由 #930 |
| SD-Q4 | 是否掃描過去 crash、補償失敗或舊版本留下的孤兒檔？對應 system-analysis 第 4 題           | 決定是否擴充儲存列舉介面、增加持久游標與上線盤點，亦決定 #916 是否清掉既有存量 | 已決：依 `clarification.md` Q4，本次不做全量掃描、不新增掃描游標表，也不新增 `UploadStorage` 列舉介面；交由 #930                            |
