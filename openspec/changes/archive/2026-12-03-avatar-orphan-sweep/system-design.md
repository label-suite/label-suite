# System Design

## 分層與類別

本次沒有 Router、Request schema 或 Response schema 異動。唯一入口仍是 `app.modules.account.tasks.reclaim_avatar_files`；worker 使用一個 task 一個同步 session，API 的 async session 不跨進 worker。`account` 內部新增掃描 service、repository 與 cursor model，並擴充既有 `app/core/upload_storage.py` 的同步列舉介面。

搜尋過 `backend/app/core/upload_storage.py`、`upload_paths.py`、`backend/app/modules/account/service/avatar_reclaim.py`、`repository/avatar_reclaims.py`、`models/avatar_reclaims.py` 與 `tasks.py`。既有 `UploadScope` 只能表達單一 owner，沒有命名空間層級的有界列舉；因此新增 `UploadNamespace`、`UploadListCursor`、`StoredUploadObject` 與 `UploadListPage`，不另建第二套儲存服務。

```mermaid
classDiagram
  class AccountRetentionTasks {
    <<Celery task>>
    +reclaim_avatar_files() None
  }
  class AvatarReclaimService {
    <<既有同步 service>>
    +reclaim(deadline datetime) AvatarReclaimOutcome
  }
  class AvatarOrphanSweepService {
    <<新增同步 service>>
    +__init__(db Session, storage UploadStorage, policy AvatarOrphanSweepPolicy, clock Clock)
    +sweep(deadline datetime) AvatarOrphanSweepOutcome
  }
  class AvatarOrphanSweepPolicy {
    <<新增 value object>>
    +retention timedelta
    +page_size int
    +max_objects int
  }
  class AvatarOrphanSweepRepository {
    <<新增同步 repository>>
    +load_cursor(scope str) AccountAvatarOrphanScanCursor optional
    +start_cycle(started_at datetime) AccountAvatarOrphanScanCursor
    +lock_owner_and_get_avatar(owner_key str) OwnedAvatar optional
    +insert_candidate_if_absent(user_id UUID, object_key str, confirmed_at datetime, eligible_at datetime) bool
    +advance_cursor(cursor UploadListCursor, updated_at datetime) None
    +complete_cycle(completed_at datetime) None
  }
  class AccountAvatarOrphanScanCursor {
    <<新增 model>>
    +scope str
    +owner_key str optional
    +object_key str optional
    +cycle_started_at datetime
    +last_completed_at datetime optional
    +updated_at datetime
  }
  class AccountAvatarReclaimCandidate {
    <<既有 model>>
    +user_id UUID
    +object_key str
    +detached_at datetime
    +eligible_at datetime
  }
  class UploadStorage {
    <<既有 core，修改>>
    +list_page(namespace UploadNamespace, after UploadListCursor optional, limit int) UploadListPage
    +delete(scope UploadScope, object_key str) UploadDeleteOutcome
  }
  class UploadNamespace {
    <<新增 core value object>>
    +namespace str
  }
  class UploadListCursor {
    <<新增 core value object>>
    +owner_key str
    +object_key str
  }
  class StoredUploadObject {
    <<新增 core value object>>
    +owner_key str
    +object_key str
  }
  class UploadListPage {
    <<新增 core value object>>
    +items tuple~StoredUploadObject~
    +next_cursor UploadListCursor optional
    +complete bool
  }
  AccountRetentionTasks --> AvatarReclaimService
  AccountRetentionTasks --> AvatarOrphanSweepService
  AvatarOrphanSweepService --> AvatarOrphanSweepPolicy
  AvatarOrphanSweepService --> AvatarOrphanSweepRepository
  AvatarOrphanSweepService --> UploadStorage
  AvatarOrphanSweepRepository --> AccountAvatarOrphanScanCursor
  AvatarOrphanSweepRepository --> AccountAvatarReclaimCandidate
  UploadStorage ..> UploadNamespace
  UploadStorage ..> UploadListCursor
  UploadStorage ..> UploadListPage
  UploadListPage o-- StoredUploadObject
```

交易邊界如下：到期候選仍以每個候選一筆短交易處理；掃描也以每個列舉物件一筆短交易，先鎖定並重讀 owner 的 `users` 列，再決定是否 insert-if-absent 建立候選，最後在同一筆交易推進持久游標。檔案列舉發生在交易外，不持有資料庫鎖；游標只有在該物件的判斷提交後才前進。這避免整頁長交易阻塞並行個人設定，又讓中止後至多重做一個物件。

本次沒有跨業務模組呼叫，不新增 `ignore_imports`。`account` service 只用同模組 repository 與 `app.core.upload_storage`；不直接使用其他模組的 repository 或 model。

## 關鍵情境

### Scenario: 分頁列舉與持久游標在每日工作上限內續跑

```mermaid
sequenceDiagram
  participant Beat as 每日排程
  participant Task as reclaim_avatar_files
  participant Reclaim as AvatarReclaimService
  participant Sweep as AvatarOrphanSweepService
  participant Store as UploadStorage
  participant Repo as AvatarOrphanSweepRepository
  participant DB as SQLite 或 PostgreSQL
  Beat->>Task: 觸發，soft 270 秒，hard 300 秒
  Task->>Reclaim: reclaim(shared_deadline)
  Reclaim-->>Task: 到期候選結果
  Task->>Sweep: sweep(shared_deadline)
  Sweep->>Repo: load_cursor(profile-avatar)
  Repo->>DB: 讀單列持久游標
  alt 沒有進行中的輪次
    Sweep->>Repo: start_cycle(now)
    Repo->>DB: insert 或更新輪次後 commit
  end
  loop 未達 deadline、max_objects 且尚未完成
    Sweep->>Store: list_page(profile-avatar, cursor, page_size)
    Store-->>Sweep: 穩定排序頁面
    loop 頁內每個物件
      Sweep->>Repo: 鎖定 owner、分類物件、推進游標
      Repo->>DB: 每個物件一筆短交易 commit
    end
  end
  alt 走到尾端
    Sweep->>Repo: complete_cycle(now)
    Repo->>DB: 清空位置、寫完成時間並 commit
  else 時間或總量用盡
    Note over Sweep,DB: 保留最後已提交游標
  end
  Sweep-->>Task: 固定計數與 complete
```

`page_size` 限制單次檔案系統列舉回傳量，`max_objects` 限制整次工作實際分類量，兩者與共享 `deadline` 同時生效。每次 task 完成一輪就停止，不在同一次執行立即重開下一輪；下一次觸發才建立新輪次。新物件若排序在目前游標之前，最晚在下一輪被發現。

### Scenario: 首次確認後保留二十四小時並刪前重查

```mermaid
sequenceDiagram
  participant Task as reclaim_avatar_files
  participant Sweep as AvatarOrphanSweepService
  participant Store as UploadStorage
  participant Repo as AvatarOrphanSweepRepository
  participant DB as 資料庫
  participant Reclaim as AvatarReclaimService
  Task->>Sweep: sweep(shared_deadline)
  Sweep->>Store: list_page(profile-avatar, cursor, limit)
  Store-->>Sweep: owner_key、object_key
  Sweep->>Repo: lock_owner_and_get_avatar(owner_key)
  Repo->>DB: 鎖定並重讀 users.avatar_url
  alt 物件是目前引用
    Sweep->>Repo: 只推進游標
    Repo->>DB: commit，不建候選
  else 目前沒有引用
    Sweep->>Repo: insert_candidate_if_absent(now, now + 24h)
    Sweep->>Repo: advance_cursor(this_object, now)
    Repo->>DB: 候選與游標同交易 commit
    Note over Repo,DB: 已有候選時不更新首次確認時間
  end
  Note over Task,Reclaim: 不在掃描當下刪檔
  Task->>Reclaim: 後續執行處理已到期候選
  Reclaim->>DB: 鎖定 owner 並重讀目前引用
  alt 又成為目前頭像
    Reclaim->>DB: 只刪候選並 commit
  else 仍無引用
    Reclaim->>Store: delete(精確 owner scope, object_key)
    Reclaim->>DB: 確認刪除或已不存在後刪候選並 commit
  end
```

掃描候選使用 insert-if-absent，重跑不改寫 `detached_at` 或 `eligible_at`；既有本人替換或移除流程仍可用現行原子 upsert 把真正再次解除引用的期限往後延。兩種來源共用同一張候選表，但保留各自需要的冪等語意。

### Scenario: 並行替換、移除與掃描維持目前頭像可讀

```mermaid
sequenceDiagram
  participant Profile as ProfileService
  participant Sweep as AvatarOrphanSweepService
  participant Repo as AvatarOrphanSweepRepository
  participant DB as 資料庫
  participant Store as UploadStorage
  participant Reclaim as AvatarReclaimService
  par 使用者替換或移除
    Profile->>DB: 更新 users.avatar_url 與舊物件候選，同交易 commit
  and 每日掃描
    Sweep->>Store: 只列 profile-avatar 已定稿物件
    Sweep->>Repo: lock_owner_and_get_avatar(owner_key)
    Repo->>DB: 鎖定後讀最後已提交的 avatar_url
    Sweep->>DB: 只建候選與推進游標，不刪檔
  end
  Note over Sweep,Reclaim: 最早 24 小時後才可能進入精確刪除
  Reclaim->>DB: 再次鎖定同 owner 並重讀 avatar_url
  alt 候選物件現在被引用
    Reclaim->>DB: 只刪候選
  else 仍未被引用
    Reclaim->>Store: 只刪該 owner 的精確 object_key
  end
```

列舉游標跨 owner，但實體刪除仍使用既有完整 `UploadScope(namespace='profile-avatar', owner_key=...)`，所以不會跨帳號刪除。掃描不開啟或改寫檔案，也不改 `users.avatar_url`；讀取目前頭像仍只依最後提交的業務引用。

### Scenario: SQLite 與 PostgreSQL 行為可重跑

```mermaid
sequenceDiagram
  participant Test as 雙資料庫整合測試
  participant Task as reclaim_avatar_files
  participant Repo as AvatarOrphanSweepRepository
  participant DB as SQLite 或 PostgreSQL
  participant FS as 暫存私有儲存
  Test->>FS: 建 current、orphan、unknown-owner 與 cursor 前後物件
  Test->>DB: 建目前引用、既有候選與中途游標
  Test->>Task: 第一次執行，注入時鐘與小總量
  Task->>Repo: insert-if-absent 與逐物件游標
  Repo->>DB: commit 到限制後停止
  Test->>Task: 相同資料與時間再次執行
  Task->>Repo: 從持久游標續跑
  Repo->>DB: 既有候選不重設首次確認
  Test->>Task: 推進時間超過 24 小時後再執行
  Task->>FS: 只刪仍無引用的精確物件
  Task-->>Test: 兩種資料庫得到相同固定計數與最終檔案集合
```

測試 fixture 每次建立自己的暫存儲存根目錄與資料庫交易，不依賴上次執行殘留；同一 fixture 內明確重跑 task，證明游標、候選與刪除都是冪等。PostgreSQL 驗證列鎖下的並行替換，SQLite 驗證單一 writer 與條件式寫入下相同的可觀察結果。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                    | 異動 | 摘要                                                                       |
| :------------------------------------ | :--- | :------------------------------------------------------------------------- |
| `account`                             | 修改 | 加入掃描 service、repository、cursor model、同一每日工作共享預算與固定計數 |
| `account` 分層與主要 Sequence Diagram | 修改 | 加入掃描類別、依賴與分頁續跑情境                                           |
| 後端基礎建設的共用上傳儲存            | 修改 | `UploadStorage` 增加命名空間內的有界穩定列舉介面                           |
| 決策紀錄                              | 修改 | 記錄孤兒掃描沿用候選生命週期與持久游標方案                                 |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                                  | 異動                                                                    | 欄位／索引                                                                                                                         | 波及的表（依字典 FK 與被參照） | Alembic migration 可逆                                 | SQLite 與 PostgreSQL 的差異                                                |
| :---------------------------------- | :---------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- | :----------------------------- | :----------------------------------------------------- | :------------------------------------------------------------------------- |
| `account_avatar_orphan_scan_cursor` | 新增單列游標表                                                          | `scope` 主鍵；`owner_key`、`object_key`；`cycle_started_at`、`last_completed_at`、`updated_at`；scope 固定值與時間、成對空值 CHECK | 無 FK，不波及其他表            | 可；downgrade 只刪本表，會失去續跑位置但不刪候選或檔案 | 時間欄沿用專案 UTC 型別；CHECK、主鍵與字典序比較兩種資料庫同義             |
| `account_avatar_reclaim_candidate`  | 不改欄位，擴充 `detached_at` 為已提交解除引用或掃描首次確認無引用的時間 | 掃描走 insert-if-absent，保留首次確認；既有 profile upsert 仍保留較晚解除時間                                                      | `users` 外鍵與既有回收流程不變 | 不需修改既有表的 migration                             | SQLite 與 PostgreSQL 各用方言原生 `ON CONFLICT DO NOTHING`，可觀察結果相同 |

游標不對 `users` 加 FK，因為它代表檔案系統掃描位置，不是業務歸屬；owner 在每個物件交易中重新解析成 UUID 並查 `users`。這也避免未知 legacy owner 讓 migration 或 cursor 寫入違反 FK。`scope` 是固定主鍵，因此並行誤觸發兩次工作時會在同一列競爭；正常排程只有一個觸發者，repository 仍以資料庫寫入衝突為失敗，不讓兩個執行各自前進。

## 給使用者的介面說明

本節描述新增的 `UploadStorage.list_page(namespace, after, limit)`；它是後端內部介面，這裡的「使用者」是呼叫它的業務 service。

| 欄位               | 說明                                                                                                                                                                                                                                                                                                                     |
| :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外分類           | `UploadValidationError` 只用於呼叫端可修正的 namespace、cursor 或 limit 不合法；`UploadStorageError` 代表儲存根目錄以外的結構不安全、非正規 owner／batch／object、權限、I/O 或列舉結果不明等伺服器故障。根目錄或命名空間尚不存在是完整空頁，不是故障。介面不收 callback 或驗證器，因此沒有呼叫端 callback 例外的歸類問題 |
| 同步或 async       | 同步阻塞；只由 Celery worker 直接呼叫，不在 async API event loop 執行                                                                                                                                                                                                                                                    |
| 重試或清理責任     | 列舉是唯讀，不建立需要清理的檔案狀態。失敗時 core 不回部分成功游標；掃描 service rollback 目前物件交易、保留上一個持久游標並由下一次每日工作重試。core 不決定候選、24 小時或刪除                                                                                                                                         |
| 物件與狀態生命週期 | `UploadNamespace`、`UploadListCursor`、`StoredUploadObject`、`UploadListPage` 都是不可變值物件，只活在單次 worker task 記憶體；可跨日的只有 account 模組自己持久化的 owner key 與 object key。回傳不含路徑或開啟的 descriptor，不能跨行程攜帶檔案控制代碼                                                                |
| 下一個已知呼叫者   | `AvatarOrphanSweepService` 以程式固定的 `profile-avatar` namespace、資料庫持久游標與政策限制呼叫；逐物件鎖定 owner 後排除目前引用，只有提交候選判斷後才持久推進游標                                                                                                                                                      |

列舉排序固定為 `owner_key ASC, object_key ASC`。只回正規 owner 目錄下、正規 batch 的 `objects` 目錄中的一般檔案；`.staged`、路徑、原檔名、媒體型別與位元組內容都不回傳。`limit` 同時受介面上限與 service policy 約束，空頁以 `items` 為空且 `complete=true` 表示命名空間已走完。

## 權限檢查點

- 本次沒有 API、畫面或使用者可呼叫入口，不新增系統角色、任務角色、permission key 或欄位遮蔽。
- 每日工作只能用程式固定的 `profile-avatar` namespace；不能由 task 參數、HTTP request 或資料庫內容指定其他用途。
- 掃描 repository 只讀 `users.id` 與 `users.avatar_url`，log 只輸出固定計數，不輸出 owner、物件鍵或路徑。
- 檔案的開啟權限仍由本人頭像讀取端點依目前業務引用授權；掃描候選與游標都沒有 response schema，也不會出現在 OpenAPI。
- 本流程不讀任務、資料集、標記或答案資料；測試集答案隔離無新增風險，標記員能接觸到的任何地方仍看不到答案。

## 技術待決問題與建議

以下延續 `system-analysis.md` 的八題，狀態都仍是待決；此處只提供可實作的建議方案，留待 clarification 關卡拍板。

| #   | 建議答案                                                                                                               | 技術理由與影響                                                                                            |
| :-- | :--------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------- |
| 1   | 掃描只建立既有 `account_avatar_reclaim_candidate`，不自行刪檔                                                          | 24 小時、刪前鎖定重查、精確刪除與失敗重試維持一套真實來源                                                 |
| 2   | 由 core 在固定 `profile-avatar` namespace 內以 `owner_key`、`object_key` 兩段 keyset 游標列舉，不先以 DB 帳號清單限縮  | 能發現帳號列之外的 legacy owner，同時不跨到其他 upload namespace；游標也直接對應檔案系統排序              |
| 3   | 第一次掃描確認直接 insert-if-absent 到既有候選；重跑不改時間，profile 真正再次解除引用仍沿用既有 max upsert 延後期限   | 掃描證據不因每日重跑永遠延後，新的已確認 detachment 又不會沿用過早期限                                    |
| 4   | 已定稿但交易進行中或結果未知的物件可以先記首次確認，但不得立即刪除；24 小時後由既有回收流程鎖定並重查                  | 即使掃描與提交交錯，目前引用一旦成立，刪前重查會只移除候選、不刪檔；未知結果孤兒也能進入 reconciliation   |
| 5   | 匿名化但帳號列仍存在者照常處理；找不到帳號列或 owner 格式不明者永久保留、固定計數並讓游標前進，不建立帶假 owner 的候選 | 沒有可鎖定的業務 owner 就無法安全證明無引用；保留比跨帳號或無主刪除安全，且不讓單一 legacy owner 阻塞整輪 |
| 6   | 併入既有 `reclaim_avatar_files`，共享同一個 240 秒內部 deadline；先處理到期候選，再把剩餘時間給掃描                    | 不新增第七支排程或第二個 300 秒工作；已到期刪除不被掃描飢餓，掃描靠持久游標跨日推進                       |
| 7   | 一輪內不回頭；游標之前的新檔等下一輪。完成一輪後本次 task 停止，同日手動再跑可開始新輪                                 | 穩定 keyset 不需要昂貴回掃；insert-if-absent 與刪前重查使同日重跑安全且可重現                             |
| 8   | 根目錄或 namespace 不存在視為空；非正規或不安全結構、權限與 I/O 故障讓本次掃描停止且不推游標，僅記固定失敗計數         | 不跳過無法安全判定的儲存區段，也不把路徑寫進 log；故障會明確重試而非被誤報完成                            |

若 clarification 對第 1、2 或 5 題採不同答案，資料表與 core listing 邊界會實質改變，必須先回修本文件、字典、ER 與 `backend-modules.mdx`，不能直接進 implementation。
