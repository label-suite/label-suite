# System Design

本文件是 change `trial-rounds`（issue #1146）的後端設計。用詞沿用 `system-analysis.md`：輪（發布週期）、回合、來源、替身、指派名額。端點與欄位在 `api-contract.md`；#1147 的退回草稿、試標完成、重試與結案不在這裡。

**已定案、照做**（2026-12-22 #1146 留言）：每筆剛好給「最少標記者數」位、每人筆數最多差 1，試標在這個前提下讓組合變化（T4）；人數照任務的成員狀態算；修訂紀錄只保存；推進的權限鍵不啟用，看是不是專案負責人；沒有資料集時寫「這個任務還沒有資料集」；測試集缺答案只在來源介面留「能不能與原因」；兩種發布的條件後端全部檢查。

## 決定

| #   | 決定                                                                                               | 理由                                                                                                                     |
| :-- | :------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------- |
| D1  | 兩種發布走**同一個 service 方法**，以 `kind` 區分                                                  | 鎖、重送、檢查、全有或全無完全相同；分兩份遲早不一致                                                                     |
| D2  | 用成員異動那一把鎖：交易的第一個寫入是 `lock_task`                                                 | 已有的條件式 `UPDATE` 同時鎖列、確認任務未封存、確認呼叫者**此刻**仍是專案負責人                                         |
| D3  | 鎖住之後先查重送，再看狀態                                                                         | 成功後狀態已變，反過來會把重送擋掉（第 39 條）                                                                           |
| D4  | 請求帶畫面上看到的最新回合編號 `latestRoundNo`，不帶設定的 `revision`                              | 回合編號擋住「想發 R2 卻發成 R3」；`revision` 每次成員異動都會變，帶了會誤擋。發布一律用鎖住當下的設定                   |
| D5  | 抽樣是**由種子決定的固定排列**：依 `SHA-256(種子 ‖ 項目識別碼)` 排序，取前 n 筆還沒用過的          | 不依賴來源的順序、語言的亂數實作或任何項目內容；同一顆種子永遠重現                                                       |
| D6  | 清單位置就是抽樣排列的位置，不是來源的順序                                                         | 來源檔若把測試資料排在一起，照原順序就猜得出哪些是測試集                                                                 |
| D7  | 來源的型別只有識別碼、筆數與「能不能發布」，**沒有可以放受保護的值的欄位**                         | 拿不到就不會漏；不是拿到之後再過濾                                                                                       |
| D8  | 指標與生效門檻留存在既有的 `task_sample_snapshot.target_agreement_overrides`                       | 欄位裝得下（#1115 移交）；`task_trial_iaa_result` 不存第二份                                                             |
| D9  | 對帳用的清單就是 `task_run_item`，**不另外寫檔**；`selection_manifest_ref` 存 `run-items:sha256:…` | 多一份檔案就多一個會漏的地方，也要處理「檔寫了、交易沒成立」。T1                                                         |
| D10 | `task.current_run_cycle_id` 是單欄延後 FK，兩種資料庫相同                                          | SQLite 的 `ADD COLUMN` 加不了複合 FK；重建 `task` 會被指向它的 RESTRICT 擋下（已實測）。「同任務」由唯一的寫入者保證。T2 |
| D11 | 替身的識別碼用 UUID 第 5 版，由任務算出                                                            | 不加欄位就認得出、可以逐一核對的替身回合                                                                                 |

## 分層與類別

都在 `backend/app/modules/task/`；沒有新的跨模組呼叫，不加 `ignore_imports`。

| 層          | 檔案                                                                          | 狀態 | 做什麼                                                                                                                            |
| :---------- | :---------------------------------------------------------------------------- | :--- | :-------------------------------------------------------------------------------------------------------------------------------- |
| 純函式      | `run_selection.py`                                                            | 新增 | 種子、排列、取樣、試標指派、正式標記輪流、清單摘要                                                                                |
| 純函式      | `publication_checks.py`                                                       | 新增 | 兩種發布的條件清單、修訂紀錄的檢查、請求摘要；**概覽與發布用同一份**                                                              |
| 介面        | `dataset_items.py`                                                            | 新增 | `DatasetItemSource` 與兩個值型別                                                                                                  |
| Service     | `service/dataset_sources.py`                                                  | 新增 | `NoDatasetSource`、`StandInDatasetSource`，依設定選一個的 `get_dataset_item_source`                                               |
| Service     | `service/publication.py`                                                      | 新增 | `TaskPublicationService`，擁有發布的交易                                                                                          |
| Service     | `service/publication_facts.py`                                                | 新增 | 讀出條件需要的事實，發布與概覽共用                                                                                                |
| Service     | `service/publication_events.py`                                               | 新增 | commit 之後的接點 `after_run_published`；#740 在這裡接通知                                                                        |
| Service     | `service/status_changes.py`                                                   | 新增 | 轉換狀態並寫恰好一筆紀錄；#1147 沿用                                                                                              |
| Service     | `service/overview.py`                                                         | 新增 | 概覽的讀取                                                                                                                        |
| Service     | `service/conditions.py`                                                       | 修改 | 加第 4 步條件 `TASK_LEADER_ONLY`                                                                                                  |
| Service     | `service/detail.py`、`service/settings.py`                                    | 修改 | 標頭的回合數與能不能推進；抽樣設定的實際筆數                                                                                      |
| Repository  | `repository/publications.py`                                                  | 新增 | 發布的寫入與「這一輪用過的項目」                                                                                                  |
| Repository  | `repository/rounds.py`                                                        | 新增 | 目前這一輪、回合列表的讀取                                                                                                        |
| Repository  | `repository/memberships.py`                                                   | 修改 | `active_ids(task_id, task_role)`，順序同成員清單（加入時間、識別碼）                                                              |
| Model       | `models/tasks.py`                                                             | 修改 | `current_run_cycle_id`                                                                                                            |
| Schemas     | `schemas/publications.py`、`schemas/overview.py`                              | 新增 | 見 `api-contract.md`                                                                                                              |
| Router      | `router/publications.py`、`router/overview.py`                                | 新增 | 兩個端點                                                                                                                          |
| 錯誤        | `errors.py`、`service/problems.py`                                            | 修改 | 三個錯誤碼與規則代碼的固定訊息                                                                                                    |
| core        | `core/config.py`、`core/audit_registry.py`                                    | 修改 | 一個設定、一筆稽核登錄，見 §給使用者的介面說明                                                                                    |
| 沿用        | `TaskMemberWriteRepository.lock_task`、`explain_refusal`                      | 不改 | 鎖與拒絕的原因                                                                                                                    |
| 沿用        | `ReviewRosterRepository.counts`、`effective_targets`、`AsyncIaaJobRepository` | 不改 | 名冊人數、生效門檻、計算狀態                                                                                                      |
| 沿用 `core` | `require_permission`、`AuditRecorder`、`is_write_conflict`、`Clock`           | 不改 | 已搜過 `app/core/` 與 `app/modules/task/`：沒有既有的抽樣、指派或條件清單可沿用；`iaa_stand_in.py` 是算法替身，只比照它的開關規則 |

每個檔案都在 400 行內（`tests/unit/test_size_limits.py`）；`publication.py` 只留順序，判斷與寫入都在別的檔。

```mermaid
classDiagram
  direction LR
  class create_task_publication {
    <<router>>
  }
  class get_task_overview {
    <<router>>
  }
  class TaskPublicationService {
    <<service>>
    +publish(grant AccessGrant, key UUID, request TaskPublicationCreate) PublicationOutcome
  }
  class TaskOverviewService {
    <<service>>
    +get(grant AccessGrant) TaskOverviewData
  }
  class PublicationFactsReader {
    <<service>>
    +read(task TaskSettingsRow, cycle CurrentCycle | None) PublicationFacts
  }
  class StatusChangeWriter {
    <<service>>
    +move(task_id UUID, change StatusChange, actor AuditActor, now datetime) None
  }
  class DatasetItemSource {
    <<Protocol>>
    +binding(db AsyncSession, task_id UUID, version_id UUID | None) DatasetBinding | None
    +item_ids(db AsyncSession, task_id UUID, version_id UUID) Sequence~UUID~
  }
  class NoDatasetSource
  class StandInDatasetSource
  class DatasetBinding {
    <<frozen dataclass>>
    +version_id UUID
    +item_count int
    +block_reason DatasetBlockReason | None
  }
  class run_selection {
    <<純函式>>
    +new_seed() str
    +draw(item_ids, used, seed str, count int | None) tuple~UUID~
    +assign_trial(items, member_ids, per_item int) list~Slot~
    +rotate_official(items, member_ids) list~Slot~
    +digest(items) str
  }
  class publication_checks {
    <<純函式>>
    +conditions(kind PublicationKind, facts PublicationFacts) tuple~PublicationCondition~
    +note_problems(round_no int, notes) list~CreateProblem~
    +request_digest(request) str
  }
  class PublicationRepository {
    <<repository>>
    +find_by_key(task_id UUID, key UUID) PublishedRun | None
    +used_item_ids(cycle_id UUID) set~UUID~
    +open_cycle(values CycleValues) UUID
    +add_run(values RunValues) UUID
    +add_items(run_id UUID, cycle_id UUID, items) None
    +add_slots(run_id UUID, slots) None
  }
  class TrialRoundRepository {
    <<repository>>
    +current_cycle(task_id UUID) CurrentCycle | None
    +rounds(task_id UUID) list~TrialRoundRow~
  }
  class Task {
    <<model 修改>>
    +current_run_cycle_id UUID | None
  }
  create_task_publication --> TaskPublicationService
  get_task_overview --> TaskOverviewService
  TaskPublicationService --> PublicationFactsReader
  TaskPublicationService --> DatasetItemSource
  TaskPublicationService --> PublicationRepository
  TaskPublicationService --> StatusChangeWriter
  TaskPublicationService ..> run_selection
  TaskPublicationService ..> publication_checks
  TaskOverviewService --> PublicationFactsReader
  TaskOverviewService --> TrialRoundRepository
  TaskOverviewService ..> publication_checks
  PublicationFactsReader --> DatasetItemSource
  PublicationFactsReader --> TrialRoundRepository
  DatasetItemSource <|.. NoDatasetSource
  DatasetItemSource <|.. StandInDatasetSource
  DatasetItemSource ..> DatasetBinding
  PublicationRepository --> Task
```

## 發布的交易

`TaskPublicationService` 擁有交易：一個請求、一個交易，任何例外整筆 rollback。**交易裡沒有網路呼叫、沒有寄信、沒有寫檔。** 時間只讀一次。

| 順序 | 做什麼                                                                      | 不成立時                                       |
| ---: | :-------------------------------------------------------------------------- | :--------------------------------------------- |
|    1 | `lock_task`：條件式 `UPDATE task`                                           | `explain_refusal`：404 或 403                  |
|    2 | 以 `(任務, 重送鍵)` 找發布過的執行                                          | 摘要相同 → 回原結果；不同 → `409 …_CONFLICT`   |
|    3 | 讀任務、設定、指引、目前這一輪與最新回合                                    | —                                              |
|    4 | 狀態允許這種發布，而且 `latestRoundNo` 等於實際的最新回合                   | `409 …_STATE_CHANGED`                          |
|    5 | 修訂紀錄與全部條件，**一次列完**                                            | `400 TASK_PUBLICATION_INVALID`                 |
|    6 | 從來源取識別碼，扣掉這一輪用過的，取樣並算好全部指派                        | 筆數不等於要求 → 例外、整筆 rollback（不縮小） |
|    7 | R1：新增一輪（資料集版本、設定版本、新種子）；R2 起與正式標記沿用           | —                                              |
|    8 | 依序新增：抽樣快照 → 回合（試標才有）→ 執行 → 清單項目 → 指派名額           | —                                              |
|    9 | `UPDATE task` 的狀態與目前這一輪（`WHERE status = 原狀態`），寫一筆狀態紀錄 | 更新 0 列 → 例外、rollback                     |
|   10 | commit，之後才呼叫 `after_run_published`                                    | 見 §發布後的接點                               |

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> dry_run_in_progress: 試標 R1（本單）
  waiting_iaa_confirmation --> dry_run_in_progress: 試標 R2 起（本單）
  waiting_iaa_confirmation --> official_run_in_progress: 正式標記（本單）
  dry_run_in_progress --> waiting_iaa_confirmation: 系統自動（#1147）
  waiting_iaa_confirmation --> draft: 退回（#1147）
  official_run_in_progress --> completed: 標記完成（#1147）
```

### 並行

| 同時發生               | 誰先完成 | 結果                                                                                                       |
| :--------------------- | :------- | :--------------------------------------------------------------------------------------------------------- |
| 兩位負責人發布         | 任一     | 後到的等鎖，再讀到新狀態或新的回合編號 → `409 …_STATE_CHANGED`                                             |
| 同一個請求送兩次       | 任一     | 後到的在步驟 2 找到第一次的執行，回原結果                                                                  |
| 停用或移除成員         | 成員異動 | 發布讀到新名單；人數不足就 `400`                                                                           |
|                        | 發布     | 成員異動把他還沒提交的名額退回未指派（既有的交接處理器）                                                   |
| 儲存設定               | 儲存     | 發布用新值                                                                                                 |
|                        | 發布     | 那次儲存的條件式 `UPDATE` 比對 `updated_at` 與 `status = 'draft'`，更新 0 列 → 既有的 `409 TASK_NOT_DRAFT` |
| 等待確認時儲存標記說明 | 儲存     | 回合記下新版本                                                                                             |
|                        | 發布     | 那次儲存 → 既有的 `409 TASK_GUIDELINE_LOCKED`                                                              |

| 既有的 DB 限制（#772）                       | 保證                     | 沒有保證、由鎖補上                                                          |
| :------------------------------------------- | :----------------------- | :-------------------------------------------------------------------------- |
| `ix_task_run_cycle_task_id_open`             | 最多一輪沒關掉           | —                                                                           |
| `uq_task_trial_round_cycle_id_round_no`      | 同一輪的回合編號只發一次 | 「R3 被當成 R2」：看 `latestRoundNo`                                        |
| `uq_task_run_item_cycle_id_dataset_item_id`  | 同一輪不重複抽樣         | —                                                                           |
| `ix_task_run_task_id_official`               | 一個任務最多一次正式標記 | —                                                                           |
| `uq_task_run_trial_round_id_publication_key` | 同一回合同一個鍵一次     | **認不出跨回合的試標重送**（每次發布都是新回合），所以步驟 2 以任務為範圍查 |

| 衝突                            | PostgreSQL                                         | SQLite                         | 回應                                        |
| :------------------------------ | :------------------------------------------------- | :----------------------------- | :------------------------------------------ |
| 等鎖                            | 等列鎖；拿到後以新的內容重判條件（READ COMMITTED） | 等整個檔案的寫入鎖，最多 5 秒  | 等到就照上表                                |
| 等不到、死結、序列化失敗        | `40001`、`40P01`、`55P03`                          | `SQLITE_BUSY`、`SQLITE_LOCKED` | `is_write_conflict` → `409 …_STATE_CHANGED` |
| 撞上唯一限制                    | 持有鎖時不會發生；發生代表有人繞過這個 service     | 同左                           | 不遮掩：`500`，整筆 rollback                |
| commit 時斷線，不知道有沒有成立 | 例外原樣往上                                       | 同左                           | `500`；**用同一個鍵再送**就會得到正確的答案 |

- 鎖的順序沿用既有的：`task` → `task_membership` → `task_annotation_assignment`。發布只新增名額，不鎖別人的列。
- 最新回合的計算狀態只會從算失敗回到待算、從待算到算完；讀到「算完」之後不會倒退，所以不必鎖那一列。

### 發布後的接點

`after_run_published(published: RunPublished) -> None`（`service/publication_events.py`）在 commit 之後呼叫一次；重送不呼叫。`RunPublished` 帶任務、執行、種類、回合編號與**被指派的成員資格識別碼**，沒有項目識別碼。本單只寫一行 INFO log（任務、執行、種類、筆數）。#740 在這裡排入 `ANNOTATION_LIST_ASSIGNED`；那時它的失敗只能記錄，不得讓已經成立的發布回錯誤。

## 資料集項目來源

```python
DatasetBlockReason = Literal["not_sealed", "withdrawn", "incomplete_records"]

@dataclass(frozen=True, slots=True)
class DatasetBinding:
    version_id: uuid.UUID
    item_count: int
    block_reason: DatasetBlockReason | None  # None 才可以發布

class DatasetItemSource(Protocol):
    async def binding(self, db, task_id, version_id=None) -> DatasetBinding | None: ...
    async def item_ids(self, db, task_id, version_id) -> Sequence[uuid.UUID]: ...
```

| 項目       | 規則                                                                                                                 |
| :--------- | :------------------------------------------------------------------------------------------------------------------- |
| `binding`  | 不帶版本時是任務現在綁的那一份；帶版本時是這一輪凍結的那一份。`None` 是沒有資料集                                    |
| `item_ids` | 那個版本的全部項目。發布檢查每一個都是 `uuid.UUID`、沒有重複、個數等於 `item_count`；不符是程式錯誤，不發布          |
| 給不出的   | 答案、切分、受保護的值、來源參照、公開內容、逐筆的任何標記。單元測試鎖住兩個方法與三個欄位的名稱與型別，多一個就失敗 |
| 擋下的原因 | `incomplete_records` 只說「有紀錄不完整」，不說哪一筆、不說測試集。要不要讓負責人看到是哪幾筆由 #1199 決定           |

| 來源                   | 什麼時候用                                      | 行為                                                                                                                                                                            |
| :--------------------- | :---------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `NoDatasetSource`      | 預設（正式環境在 #1199 之前都是它）             | `binding` 一律 `None`：不能發布，**不會退回用宣告的筆數**                                                                                                                       |
| `StandInDatasetSource` | `DATASET_SOURCE_STAND_IN_ENABLED=true`，限 Lite | 筆數是設定裡宣告的 `dataset_record_count`，**沒有宣告時 `binding` 回 `None`**，和沒有資料集相同；版本是 `uuid5(固定命名空間, 任務)`，第 n 筆是 `uuid5(版本, n)`。不產生任何內容 |

- **啟動檢查**：有設 `DATABASE_URL` 又打開替身時，`Settings` 載入失敗，服務起不來（和 `IAA_STAND_IN_ENABLED` 同一處、同一種寫法）。打開時啟動記一行 WARNING。
- **沒有宣告筆數**：`StoredSettings.dataset_record_count` 在缺鍵時丟 `KeyError`，而 `e2e/shared/task_db.py add` 與 `backend/tests/factories/tasks.py` 建的任務沒有這個鍵。替身自己先看鍵在不在，不讓概覽變成 `500`；有單元測試。
- **認得出來**：`is_stand_in_version(task_id, version_id)` 重算比對；真的識別碼是第 4 版，不會相同。
- **#1199 怎麼換掉**：
  1. 新增 `DatasetServiceSource`，呼叫 `dataset` service 的公開函式（`ignore_imports` 加一條 `app.modules.task.service.dataset_sources -> app.modules.dataset.service`），`get_dataset_item_source` 改回它。發布、抽樣與概覽都不改。
  2. 替 `dataset_version_id`、`dataset_item_id` 補 FK 之前，先清掉替身產生的輪；它們只會在 Lite 層，用 `is_stand_in_version` 找。
  3. 刪掉替身與它的設定，或改成寫入假的資料集。

## 抽樣與指派

```text
key(item)   = SHA-256(seed ‖ item.bytes)
排列        = 全部項目依 key 由小到大
試標        = 排列裡前 n 筆「這一輪還沒用過」的
正式標記    = 排列裡全部「這一輪還沒用過」的
正式標記第 i 筆 = members[i mod m]                          m：啟用中的標記員
試標每一筆（依清單順序）重複 k 次，挑還沒選進這一筆的人：  k：每筆幾位
  1. 目前筆數最少的
  2. 同樣少時，和這一筆已選的人一起做過的次數最少的
  3. 再相同時，成員清單順序在前的
```

- **種子**：`secrets.token_hex(16)`，開新的一輪時產生一次，存在這一輪與每一份快照；演算法版本是 `sha256-order/1+balanced-pairs/1`（抽樣加試標指派）。種子不進任何回應與 log：知道種子和識別碼就能預測下一回合。
- **剛好 n 筆或沒有**：取樣少於 n 就丟例外。新的一輪有新種子，也不排除舊輪的項目（S328）。
- **為什麼試標不用單純輪流**：4 個人、每筆 2 位時，單純輪流永遠是第 1、2 位一組、第 3、4 位一組，一致性只量得到固定的兩組，而且發布之後補救不了。照上面的規則，前 6 筆就是 6 種組合各一次。
- **一定成立**：`k ≤ m`（條件已檢查），同一筆不會給同一個人兩次；在清單的任何一個位置停下來，每個人的筆數都最多差 1。
- **不保證**每一對都碰得到：人多而每筆只有 2 位時，挑法會先固定一部分組合。實算：10 人、每筆 2 位，200 筆時碰到 45 對中的 41 對，之後不再增加；但所有人已經由共同的樣本連成一組。每筆 3 位時 20 筆就碰到全部 45 對。
- **純函式**：輸入是清單、成員與 k，沒有亂數；在讀完名單之後、**第一個 `INSERT` 之前**全部算好（任務的鎖已經拿到，因為名單要在鎖住之後讀）。每次發布從零算起，不看前面回合的組合。
- **單元測試**：任何前綴的筆數差最多 1；4 人每筆 2 位，6 筆內出現全部 6 種組合；`k = m` 時每筆是全部的人；`k = m − 1`；同樣的輸入得到同樣的結果。
- **正式標記**每筆一位，單純輪流。

| 規模（m = 100）                  | 清單項目 | 指派名額 | 每人  | SQL 句數                                      |
| :------------------------------- | -------: | -------: | :---- | :-------------------------------------------- |
| 正式標記 10,000 筆               |   10,000 |   10,000 | 100   | 固定約 17 句，加項目 2 批、名額 2 批          |
| 試標 2,000 筆、每筆 3 位         |    2,000 |    6,000 | 60    | 固定約 17 句，加項目 1 批、名額 2 批          |
| 極端：試標 9,999 筆、每筆 100 位 |    9,999 |  999,900 | 9,999 | 固定約 17 句，加項目 2 批、名額 200 批，見 T3 |

- 項目與名額以 Core 的 `insert(...)` 每 5,000 列一批（executemany），名額先全部算好再分批送出。句數不隨成員數增加；整合測試鎖住前兩列的句數。
- **計算的代價**：抽樣排列 10,000 筆約 10 毫秒。試標指派是「筆數 × k × m」，10,000 筆、100 位標記員在本機的純 Python 實測如下；計算以 `anyio.to_thread` 執行，不卡住事件迴圈，但鎖會多占這段時間。

| 每筆幾位（k） |       2 |       3 |     10 |     50 |      99 |           100（全部的人） |
| :------------ | ------: | ------: | -----: | -----: | ------: | ------------------------: |
| 計算時間      | 0.24 秒 | 0.37 秒 | 1.3 秒 | 6.8 秒 | 13.3 秒 | 0.01 秒（直接給全部的人） |

## 每次發布的留存

| 留存什麼               | 放在哪裡                                                 | 說明                                                                                                                          |
| :--------------------- | :------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- |
| 指引版本               | `task_trial_round`、`task_run` 的 `guideline_version_id` | 鎖住當下的目前版本                                                                                                            |
| 實際筆數               | `task_trial_round.sampling_value`、`task_run.item_count` | 等於 `task_run_item` 的列數                                                                                                   |
| 每筆幾位               | `task_sample_snapshot.min_annotators`                    | 試標實際採用的 `k`；正式標記照存設定值，實際一筆一位由 `run_type` 決定                                                        |
| 指標與生效門檻         | `task_sample_snapshot.target_agreement_overrides`        | `{輸出類型: {"metric": {"zh-TW", "en"} 或 null, "threshold": 數字或 null}}`，每個輸出類型一個鍵，全部來自 `effective_targets` |
| 種子、演算法、清單摘要 | `task_sample_snapshot`                                   | 摘要是依清單順序、以換行連接的識別碼的 SHA-256                                                                                |

- 沒有門檻的輸出類型存 `threshold: null`，不補數字。程式不看輸出類型的名稱（Hard Rule 5）。
- `task_trial_iaa_result` **不存指標名稱與門檻**，字典原本規劃的 `metric_name`、`threshold` 兩個鍵拿掉；要用時從同一回合的快照讀。

## 狀態紀錄

`audit_events` 登錄一種新動作，由 `StatusChangeWriter` 在同一個交易寫入：

| 欄       | 值                                                                                          |
| :------- | :------------------------------------------------------------------------------------------ |
| 動作     | `task.status_changed`；種類 `change`、對象 `task`、一定帶任務                               |
| 前後     | `status`，只接受五個狀態鍵                                                                  |
| 原因碼   | `details.reason_code`，只接受 `dry_run_published`、`official_run_published`；#1147 加自己的 |
| 誰、何時 | 既有的操作者與時間欄                                                                        |

三個欄位都是固定值、都不是個資，**沒有任何自由文字**：修訂紀錄、筆數、種子與項目都不進去（S260）。一次發布恰好一筆，和狀態一起成立；重送與被拒絕都不寫。

## 讀取

| 端點                    | 多了什麼                                                                         | 給誰                                |
| :---------------------- | :------------------------------------------------------------------------------- | :---------------------------------- |
| `getTask`               | `currentRoundNo`；`viewer.canManageLifecycle` 改成「是不是這個任務的專案負責人」 | 專案負責人、審核員                  |
| `getTaskOverview`（新） | 筆數、樣本池、每一輪的回合與計算狀態                                             | 專案負責人、審核員                  |
|                         | `publications`：下一步能做什麼、條件清單                                         | **只給專案負責人**；其他人是 `null` |
| `getTaskSettingsDetail` | `sampling.latestRoundItemCount`                                                  | 專案負責人、審核員                  |

- 標頭與概覽的回合數來自同一個 repository 函式（`current_cycle`），經 `task.current_run_cycle_id` 讀，不會兩邊不一樣（S15）。
- 概覽的全部讀取看同一個時間點的資料（`core/db.py` 的 `read_snapshot`）：先結束授權留下的交易，PostgreSQL 另開 `REPEATABLE READ READ ONLY`，SQLite 以 `PRAGMA query_only` 加明確的 `BEGIN`；已經寫過的 session 不能進來。讀到一半有人發布時，回應整份是發布之前的樣子。不鎖任何列；SQLite 的發布要等這次讀完才能 commit，和其他讀取一樣。
- 概覽固定約 6 句 SQL，和回合數、項目數無關：筆數取自回合的 `sampling_value`，不去數清單。
- **不給任何人**：抽中哪幾筆、種子、清單摘要、快照編號、修訂紀錄、發布者、測試集的任何提示、擋下的資料集原因。
- 計算狀態有四個值加空值：還沒結束是 `null`；`pending`、`failed`；算完分 `computed`（至少一個輸出類型有數值）與 `uncomputable`。不給數值、失敗代碼與替身識別。

### 主規格 `iaa-calculation` 要改的地方

| 在哪裡                                          | 現在                                             | 改成                                                                                                                      |
| :---------------------------------------------- | :----------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ |
| Requirement「標記員取不到計算狀態與結果」       | 「本能力 MUST NOT 為任何角色新增端點或回應欄位」 | 計算狀態只能出現在概覽的回合列，只給專案負責人與審核員；數值、失敗代碼、演算法識別與計算工作仍不給任何角色                |
| Scenario「介面描述沒有新增路徑也沒有 iaa 欄位」 | 路徑集合相同；沒有任何名稱含 `iaa`               | 改名「介面描述裡只有回合列帶計算狀態」：名稱含 `iaa` 的**恰好**是 `TaskTrialRoundData.iaaStatus` 一個；路徑集合那一句拿掉 |
| Scenario「以標記員身分到不了計算狀態與結果」    | 只讀既有端點                                     | 保留，加上：標記員讀概覽得 403，非成員得 404                                                                              |

`backend/tests/integration/task/test_iaa_isolation.py` 跟著改成「恰好一個」，不是放寬成「可以有」。

## 關鍵情境

共同的前段：沒登入 `401`；看不到任務 `404`；只有標記員角色 `403`；不是專案負責人（第 4 步）`403`。以下從通過授權畫起。

### Scenario: 新增回合才建立清單

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_publication
  participant S as TaskPublicationService
  participant Src as DatasetItemSource
  participant Repo as Repository
  participant DB
  Client->>Router: POST …/task-publications（Idempotency-Key、kind=dry_run、latestRoundNo=null）
  Router->>S: publish(grant, key, request)
  S->>Repo: lock_task
  Repo->>DB: UPDATE task … WHERE 未封存 AND 仍是專案負責人
  S->>Repo: find_by_key → 沒有
  S->>Repo: 任務、設定、指引、目前這一輪、啟用中的標記員、名冊人數
  S->>Src: binding(task)
  S->>S: conditions(dry_run, facts)：全部成立
  S->>Src: item_ids(task, version)
  S->>S: draw(…, count=抽樣筆數)、assign_trial(…, k=最少標記者數)
  S->>Repo: 一輪、快照、回合 R1、執行、項目、名額
  Repo->>DB: INSERT（項目與名額每 5,000 列一批）
  S->>Repo: 狀態 draft → dry_run_in_progress、目前這一輪、一筆紀錄
  S->>DB: COMMIT
  S->>S: after_run_published
  S-->>Router: PublicationOutcome(replayed=False)
  Router-->>Client: 201（回合、筆數；沒有項目）
```

### Scenario: 第二回合起要填修訂紀錄

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_publication
  participant S as TaskPublicationService
  participant DB
  Client->>Router: POST（kind=dry_run、latestRoundNo=1、revisionNotes=null）
  Router->>S: publish
  S->>DB: 鎖、查重送、讀狀態與最新回合
  S->>S: note_problems(2, null) ＋ conditions(…)
  alt 有缺項
    S->>DB: ROLLBACK
    S-->>Client: 400 TASK_PUBLICATION_INVALID（errors 逐欄列出）
  else 都填了而且條件成立
    S->>DB: 沿用這一輪與種子，排除 R1 的項目後寫入 R2
    S-->>Client: 201
  end
```

### Scenario: 正式標記一筆一個人且輪流分派

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_publication
  participant S as TaskPublicationService
  participant DB
  Client->>Router: POST（kind=official_run、latestRoundNo=1）
  Router->>S: publish
  S->>DB: 鎖、查重送、讀狀態、最新回合的計算狀態、人數、用過的項目
  S->>S: draw(count=None)：這一輪剩下的全部 80 筆
  S->>S: rotate_official：3 位標記員得 27、27、26 筆
  S->>DB: 快照、執行（沒有回合）、80 個項目、80 個名額
  S->>DB: waiting_iaa_confirmation → official_run_in_progress、一筆紀錄、COMMIT
  S-->>Client: 201（roundNo=null、itemCount=80）
```

### Scenario: 繞過按鈕直接發布也失敗

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_publication
  participant S as TaskPublicationService
  participant DB
  Client->>Router: 直接 POST（kind=official_run）
  Router->>S: publish
  S->>DB: 鎖、查重送
  alt 狀態不允許，或 latestRoundNo 不是最新
    S-->>Client: 409 TASK_PUBLICATION_STATE_CHANGED
  else 剩餘的池是 0、人數不足、計算還沒算完
    S->>S: conditions(official_run, facts)
    S->>DB: ROLLBACK（狀態、清單、計算狀態都沒動）
    S-->>Client: 400 TASK_PUBLICATION_INVALID（每個沒成立的條件一項）
  end
```

### Scenario: 發布是全有或全無

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_publication
  participant S as TaskPublicationService
  participant DB
  Client->>Router: POST
  Router->>S: publish
  S->>DB: 鎖、檢查、寫入一輪、快照、回合、執行、項目
  S-xDB: 寫入名額、狀態、紀錄或 COMMIT 失敗
  S->>DB: ROLLBACK
  alt is_write_conflict
    S-->>Client: 409 TASK_PUBLICATION_STATE_CHANGED
  else 其他
    S-->>Client: 500 INTERNAL_ERROR
  end
  Note over Client,DB: 什麼都沒留下；用同一個鍵可以再試
```

故障注入要涵蓋步驟 7 到 10 的每一個寫入點，兩種資料庫都跑。

### Scenario: 重送發布回傳原結果

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_publication
  participant S as TaskPublicationService
  participant DB
  Client->>Router: POST（同一個 Idempotency-Key）
  Router->>S: publish
  S->>DB: 鎖住任務、以 (task_id, key) 找執行
  alt 摘要相同
    S->>DB: ROLLBACK（不動 updated_at）
    S-->>Client: 200（原本的回合與筆數，狀態後來變了也一樣）
  else 內容不同
    S->>DB: ROLLBACK
    S-->>Client: 409 TASK_PUBLICATION_CONFLICT
  end
```

### Scenario: 概覽顯示樣本池分配

```mermaid
sequenceDiagram
  participant Client
  participant Router as get_task_overview
  participant S as TaskOverviewService
  participant Src as DatasetItemSource
  participant DB
  Client->>Router: GET …/task-overview
  Router->>S: get(grant)
  S->>DB: 任務與設定、目前這一輪、全部回合與計算狀態
  S->>Src: binding(task, 這一輪凍結的版本；草稿是目前綁定的)
  opt 呼叫者是專案負責人，而且狀態是草稿或等待 IAA 確認
    S->>DB: 啟用中的標記員與名冊人數
    S->>S: conditions(…)
  end
  S-->>Client: 200（審核員的 publications 是 null）
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                  | 異動 | 摘要                                                                  |
| :---------------------------------- | :--- | :-------------------------------------------------------------------- |
| §03-03 發布試標與正式標記（規劃中） | 新增 | 分層表、類別圖、「新增回合才建立清單」一張 Sequence、交易與來源的規則 |
| §模組一覽、§預期的跨模組呼叫        | 修改 | 兩個端點（規劃中）；`task` → `dataset` 的抽樣經來源介面               |
| §`core/` 各模組、§設定              | 修改 | `task.status_changed` 與 `DATASET_SOURCE_STAND_IN_ENABLED`（規劃中）  |
| §決策紀錄                           | 新增 | 一列，標為規劃                                                        |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 的異動寫在 `api-contract.md`。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                      | 異動           | 欄位／索引                                                                                                                                     | 波及的表                             | Alembic migration 可逆                                                                                                                           | SQLite 與 PostgreSQL 的差異                                                               |
| :---------------------- | :------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------- |
| `task`                  | 第五批一欄     | `current_run_cycle_id` `uuid` 可空；`fk_task_current_run_cycle_id_task_run_cycle` → `task_run_cycle.id`，`DEFERRABLE INITIALLY DEFERRED`       | `task_run_cycle`（被參照，結構不變） | 可以。upgrade 補上既有的輪（沒關的那一輪；已完成的任務取最後一輪），現在一列都沒有。downgrade 只 `DROP COLUMN`；指標由輪推得回來，再升級不會遺失 | 兩邊同一句 `ADD COLUMN … REFERENCES …`，都不重建 `task`；SQLite 3.53 已實測加、檢查與刪除 |
| `task_sample_snapshot`  | 語意，不改結構 | `target_agreement_overrides` 存指標與生效門檻；`min_annotators` 是每筆實際幾位；`selection_manifest_ref` 是指向 `task_run_item` 的內容定址字串 | 無                                   | 不需要                                                                                                                                           | 無                                                                                        |
| `task_trial_iaa_result` | 語意，不改結構 | `result_payload` 不再規劃 `metric_name`、`threshold`                                                                                           | 讀的人改從同一回合的快照取           | 不需要                                                                                                                                           | 無                                                                                        |

- 其餘八張表沿用 #772 的結構，由本單第一次寫入；沒有新表、沒有新索引。
- 字典的欄位數 407 不變（這一欄本來就在目標結構裡）；單欄 FK 47 → 48，因為原本規劃的是複合 FK。
- 「發布前再確認資料隔離」兩處改正：字典 `task.isolation_enabled` 與 `data-field-inventory.mdx` 同一列，都改成關掉的當下確認（規格 03-03 Q72）。

## 給使用者的介面說明

`app/core/` 只加資料，不加函式。

| 項目           | `DATASET_SOURCE_STAND_IN_ENABLED`（`Settings`）              | `task.status_changed`（`AUDIT_ACTIONS`）                                                                     |
| :------------- | :----------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------- |
| 例外歸哪一類   | `ConfigError`：部署的人可以修正；服務起不來，不會到使用者    | `AuditEntryError`：程式錯誤（狀態或原因碼沒登錄），伺服器故障 `500`；沒有呼叫端的 callback                   |
| 同步或 async   | 啟動時同步讀一次                                             | `AuditRecorder.record` 同步、不做 I/O，只把一列加進 session                                                  |
| 失敗後誰負責   | 部署的人改設定後重啟                                         | 呼叫端 rollback；不重試                                                                                      |
| 生命週期與邊界 | 整個行程不變；只有 API 讀，worker、scheduler 與 Alembic 不讀 | 登錄表唯讀；紀錄活在呼叫端的交易裡                                                                           |
| 下一個呼叫者   | #1199 換成真實來源時刪掉它                                   | #1147：`StatusChangeWriter.move(...)` 加原因碼（退回、試標完成、結案），系統自動轉換用 `AuditActor.system()` |

`audit_registry.py` 不能 import `task` 的狀態常數（`core` 不依賴模組），五個值在那裡寫一次，由測試比對兩邊相同。

`DATASET_SOURCE_STAND_IN_ENABLED` 要動的檔案，做法和 `IAA_STAND_IN_ENABLED`（#767）相同；差別是只有 API 讀它，所以只傳給 `backend`：

| 檔案                                              | 改什麼                                                                                                                                          |
| :------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/app/core/config.py`                      | `Settings` 的欄位，以及和 `DATABASE_URL` 同時打開時拒絕啟動                                                                                     |
| `backend/tests/`                                  | 設定的單元測試；既有測試清掉環境變數的名單（`test_config.py`、`test_worker_assembly.py`、`test_run_daily_jobs.py`、`uvicorn_process.py`）加上它 |
| `.env.example`                                    | 列出，值是 `false`；註解寫明用途、只傳給 `backend`、不可和 `DATABASE_URL` 同時打開                                                              |
| `docker-compose.yml`                              | 只有 `backend`：`${DATASET_SOURCE_STAND_IN_ENABLED:-false}`。`docker-compose.prod.yml` 不改，任何服務都不傳                                     |
| `.github/workflows/ci.yml`                        | 編排檢查：Lite 層恰好 `backend` 拿到 `"false"`，值為空時再展開一次也一樣；正式層沒有任何服務拿到                                                |
| `scripts/tests/ci-workflow.test.mjs`              | 鎖住上一列的三個判斷                                                                                                                            |
| `e2e/playwright.config.ts`                        | 自起的後端帶 `"true"`，寫死在設定檔、不讀環境；`E2E_TARGET=compose` 時不傳。`e2e/static/e2e-static-checks.test.mjs` 加同樣的三個測試            |
| `docs/development/workflow/local-development.mdx` | 環境變數表加一列；寫明沒打開時草稿不能發布，以及設了 `DATABASE_URL` 時不可打開                                                                  |

## 權限檢查點

| 動作                 | 第 2、3 步                                           | 第 4 步與之後                                                                                  |
| :------------------- | :--------------------------------------------------- | :--------------------------------------------------------------------------------------------- |
| 發布                 | `task.detail.view`：不是成員 404；只有標記員角色 403 | `TASK_LEADER_ONLY`：不是專案負責人 403，**先於讀 body**；寫入時 `lock_task` 再確認一次         |
| 概覽、標頭、抽樣設定 | `task.detail.view`                                   | 不是專案負責人時 `publications` 是 `null`，由 service 依 `grant.task_roles` 決定，不是前端隱藏 |

- `task.lifecycle.manage` 仍未啟用：`canManageLifecycle` 只看角色。系統管理員在角色設定改那一格還沒有作用（規格 06-02 待啟用的鍵 第 4 條）。沒有超出 PRD §權限矩陣：專案負責人 `R/E`、審核員 `R`、標記員 `—`。
- **測試集答案**：

| 防線     | 怎麼成立                                                                        |
| :------- | :------------------------------------------------------------------------------ |
| 抽樣     | 來源的型別沒有答案、切分或標記；排列只用種子與識別碼；清單順序和來源順序無關    |
| 儲存     | 清單、名額、快照、紀錄與 log 都沒有項目內容；摘要由公開的識別碼算出             |
| 回應     | 發布與概覽只有編號、筆數、狀態與固定代碼；`400` 不列項目，也不說哪一筆不完整    |
| 修訂紀錄 | 可能被寫進答案：只存在回合上，不在任何回應、紀錄或 log；`errors` 只帶欄位與代碼 |

**負向測試**（真的路由、兩種資料庫）：

| 誰                                           | 概覽、標頭、設定                                         | 發布                        |
| :------------------------------------------- | :------------------------------------------------------- | :-------------------------- |
| 標記員（矩陣存成開也一樣）                   | 403，內文沒有回合數、筆數或狀態                          | 403，什麼都沒寫             |
| 沒有角色的人、已停用或移除的成員、系統管理員 | 404，和不存在的任務相同                                  | 404                         |
| 審核員；兼任標記員的審核員                   | 200，`publications` 是 `null`                            | 403                         |
| 等鎖時被停用的專案負責人                     | —                                                        | 404 或 403，什麼都沒寫      |
| 任何人                                       | 種子、清單摘要、項目識別碼、修訂紀錄裡的標記字串都找不到 | 同左，含 `400` 與重送的回應 |

## 技術待決問題

T1 到 T7 都已由主 session 依維護者 2026-12-22 的授權定案。

| #   | 問題                                                                    | 採用的做法與理由                                                                                                             | 狀態 |
| :-- | :---------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------- | :--- |
| T1  | 字典寫清單憑證是「私有、以內容定址」的位置，要不要真的存一份檔          | 不存（D9）。清單已在 `task_run_item`，可以重算摘要核對；之後真的要外部檔時，這一欄的前綴分得出來                             | 已定 |
| T2  | `current_run_cycle_id` 原本規劃複合 FK                                  | 改單欄（D10）。擋不住指到別的任務的輪，但只有發布與 #1147 會寫，而且輪是同一個交易裡為這個任務開的；讀取時一併比對任務       | 已定 |
| T3  | 最少標記者數與每回合筆數沒有上限，極端設定會在一個交易寫近一百萬列      | 不加上限：規格沒有寫，一般規模是幾千到兩萬列。寫入期間會占住這個任務的鎖，SQLite 會占住整個檔案。真的遇到時再由規格定上限    | 已定 |
| T4  | 試標怎麼分組：單純輪流會固定分組，4 個人、每筆 2 位時第 1、2 位永遠一起 | 改成先平衡筆數、再挑最少一起做過的人（見 §抽樣與指派）；正式標記維持單純輪流。否則一致性只量得到固定的幾組，發布之後補救不了 | 已定 |
| T5  | 重送的保證要不要期限（建立任務是 24 小時）                              | 不設。重送鍵本來就在執行上，執行永遠不刪                                                                                     | 已定 |
| T6  | `canManageLifecycle` 的意思從「那一格開著」變成「是專案負責人」         | 沿用同一個欄位。鍵啟用時（#1147 之後）改回讀格，前端不必改                                                                   | 已定 |
| T7  | 舊的輪的「已退回」與退回原因要不要一起給                                | 不給，只給 `cycleNo`；原因是自由文字，由 #1147 連同分隔列一起加                                                              | 已定 |
