# System Design

本文件是 change `annotation-list-shell`（issue #773）的後端設計，脈絡基準是同目錄的 `system-analysis.md`，畫面要的資料在 `ui-design.md` §資料來源。規格以 `docs/spec-annotation-entry`（#1267，PR #1272，未合併）的 04-01 為準。欄位與錯誤的全文在 `api-contract.md`。

用詞：**名額**是一份標記作業（`task_annotation_assignment` 的一列）；**自己那一份**是登入者在一個標記階段的清單裡受派、沒有被排除的名額；**執行**是一次發布（`task_run`）；**列號**是那一筆在這次執行的清單裡排第幾筆（`task_run_item.list_position`）。

本單接在 #1199 與 #1147 後面，兩張都已合併。#1258 在它之後，兩張共用的部分由本單先建，見[§共用部分由本單建](#共用部分由本單建)。和實際程式的出入記在最後一節。

## 決定

| #   | 決定                                                                                                                              | 沒選的做法                                          | 這樣做的代價                                                                                                      |
| :-- | :-------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- |
| T1  | 三個讀取都放在既有的 `task` 模組，見[§放在哪個模組](#放在哪個模組)                                                                | 另開 `annotation` 模組                              | `task` 更大；同模組的單不能並行（恢復原並行規則之後）                                                             |
| T2  | 作用角色寫在 API 的**路徑**：`/tasks/{taskId}/acting-roles/{actingRole}/…`                                                        | 放在 query                                          | 路徑較長。換到沿用 `core` 既有的規則「任務與作用角色只從路徑讀」，漏帶角色的請求根本對不到路由                    |
| T3  | 一個共用依賴 `require_acting_permission`：每個作用角色對到自己的權限鍵                                                            | 每種角色一組端點；或每個端點自己呼叫 `Authorizer`   | `app/core/` 多一個檔。#775 到 #781 的端點都要同一件事，寫在各處遲早漏一處                                         |
| T4  | 看不看得到任務在快照裡**再確認一次**，和讀資料同一個時間點                                                                        | 只靠授權那一次                                      | 每次讀取多檢查一次，併在原本就要讀任務的那一句，不多一趟                                                          |
| T5  | 標記員的數字只有一個來源 `AnnotatorWorkReader`，一次收很多份「成員資格加執行」；卡片、挑任務、清單的總筆數都用它，#736 之後也用它 | 卡片與儀表板各寫一句                                | 儀表板要跨模組呼叫，#736 加一條 `ignore_imports`                                                                  |
| T6  | 快速繼續開哪一筆由同一句算出：每種狀態各取最大的列號                                                                              | 另寫一句找目標；或讓前端從清單找                    | 沒有。清單有分頁，前端本來就找不到                                                                                |
| T7  | 顯示的 ID 照 #1258 登記的規則與函式；整個資料集版本只決定一次，同一張清單只用一種                                                 | 逐筆判斷，沒有值的那一筆自己用列號                  | 少一個值，或一個檔案的 `id` 受保護，整張清單都看不到 `id`。換到每一列長得一樣                                     |
| T8  | 任務的設定讀**最近一輪凍結的版本**，不讀目前的設定                                                                                | 讀 `task.current_config_version_id`                 | 退回草稿後負責人改了輸出類型，標記員在重新發布之前看到的仍是舊的。這正是規格說的「已經發布的那一份」              |
| T9  | 不加欄位、不加索引                                                                                                                | 名額加 `(assignee_membership_id, task_run_id)` 索引 | SQLite 上只有 1% 名額的人也要掃過整次執行：20 萬筆約 0.3 秒的 CPU。索引會讓每次發布多寫一份，見[§資料量](#資料量) |
| T10 | 審核員在 #776 之前，算不出來的一律 `null`，清單是空的一頁                                                                         | 回 0                                                | 前端要分得出 `null` 與 0。回 0 會變成「沒有要審的」，那是編出來的                                                 |
| T11 | 回應只給兩種徽章要用的布林 `allSubmitted`，不給任務的五個狀態                                                                     | 給 `task.status`                                    | #736 若要顯示五個狀態要自己加。換到這一頁不會兩處各自推                                                           |

### 放在哪個模組

和 #774 相同，**同一個理由在這裡也成立**，而且本單更明顯：三個讀取要的是任務、成員資格、輪、執行、名額與標記紀錄，全部是 `task` 的表。

- 另開 `annotation` 模組時，它要讀名額與執行（→ `task`），而 `task` 的概覽、成員管理與結案要讀標記紀錄（→ `annotation`），兩邊互相依賴
- [ADR-003 D14](../../../../docs/development/adr/003-backend-architecture.mdx#d14-後端業務模組的切分) 與 `backend-modules.mdx` §預定模組與資料表歸屬 已把 04-01、04-02 歸 `task`
- 方向：`task` → `dataset`（讀 `id`，經 `service/item_texts.py`，加一條 `ignore_imports`）；#736 的 `dashboard` → `task`（那張單加）。沒有別的

## 分層與類別

除了標明的檔案，都在 `backend/app/modules/task/`。

| 層         | 檔案                                                                                     | 狀態 | 做什麼                                                                                                           |
| :--------- | :--------------------------------------------------------------------------------------- | :--- | :--------------------------------------------------------------------------------------------------------------- |
| core       | `app/core/authz_acting.py`                                                               | 新增 | `require_acting_permission`                                                                                      |
| core       | `app/core/authz_paths.py`                                                                | 新增 | 從路徑讀任務與作用角色的兩個函式，由 `authz.py` 搬來，兩個依賴共用；行為不變                                     |
| Router     | `router/annotation_list.py`                                                              | 新增 | 三個端點                                                                                                         |
| Router     | `router/common.py`                                                                       | 修改 | `ACTING_GRANT`：標記員對 `annotation.annotate`、審核員對 `annotation.review`；#775 到 #781 共用                  |
| Schemas    | `schemas/annotation_list.py`                                                             | 新增 | 明列欄位，見 `api-contract.md`                                                                                   |
| Service    | `service/annotation_tasks.py`                                                            | 新增 | `AnnotationTaskService`：挑任務、任務資訊卡                                                                      |
| Service    | `service/annotation_items.py`                                                            | 新增 | `AnnotationItemService`：清單的一頁                                                                              |
| Service    | `service/annotator_work.py`                                                              | 新增 | `AnnotatorWorkReader`：標記員數字的唯一來源，由 `service/__init__.py` 匯出給 #736                                |
| Service    | `service/conditions.py`                                                                  | 修改 | `TaskPublishedCondition`：從沒發布過就是找不到                                                                   |
| 純函式     | `annotator_work_rules.py`                                                                | 新增 | 完成率、今日的起點、快速繼續的優先序。不讀資料庫                                                                 |
| Repository | `repository/annotation_tasks.py`                                                         | 新增 | `AnnotationTaskRepository`：看得到的任務、最近一輪凍結的設定、所看階段是哪一次執行。挑任務與單一任務是**同一句** |
| Repository | `repository/annotator_share.py`                                                          | 新增 | `AnnotatorShareRepository`：每種狀態的筆數、今日筆數與最大列號；清單的一頁；列號對到樣本                         |
| 共用部分   | `repository/slot_states.py`、`item_summary.py`、`service/item_texts.py`                  | 新增 | 名額狀態的運算式；樣本編號。#1258 之後沿用，見[§共用部分由本單建](#共用部分由本單建)                             |
| 共用部分   | `dataset` 的 `service/public_values.py`、`service/public_columns.py` 與各自的 repository | 新增 | 只由 `item_texts.py` 呼叫：一頁樣本的 `id`；整個版本能不能用 `id`                                                |
| 沿用       | `OutputTypeCatalog`、`Authorizer`、`TaskCells`、`read_snapshot`、`Clock`                 | 不改 | 輸出類型的名稱與色組、判格、一致的讀取、現在幾點                                                                 |

**新增前搜過什麼**：`app/core/` 的 `require_permission` 只收一個權限鍵；`acting_role` 的參數與條件種類已經有，全後端沒有正式端點用過。`task` 裡沒有「某一位標記員在某一次執行」的合計：`open_annotation_counts` 數的是整輪還沒交的，#1147 的 `slot_counts` 是一次執行的全部名額，都不能直接給標記員用。台北時間只有 `account` 的寄信用過，是那個檔案的私有常數。

```mermaid
classDiagram
  direction LR
  class list_annotation_tasks {
    <<router>>
  }
  class get_annotation_task {
    <<router>>
  }
  class list_annotation_items {
    <<router>>
  }
  class require_acting_permission {
    <<core 依賴，新增>>
    +require_acting_permission(keys Mapping~TaskRole, PermissionKey~, *, task_id_param str, acting_role_param str, visible AccessCondition) Callable
  }
  class TaskPublishedCondition {
    <<service，新增>>
    +kind ConditionKind
    +check(context AccessContext, db AsyncSession) None
  }
  class AnnotationTaskService {
    <<service，新增>>
    +list(principal Principal, limit int, offset int, locale str) PaginatedResponse~AnnotationTaskOptionData~
    +get(grant AccessGrant, run_type RunType, locale str) AnnotationTaskData
  }
  class AnnotationItemService {
    <<service，新增>>
    +list(grant AccessGrant, run_type RunType, status AnnotationItemStatus | None, limit int, offset int) PaginatedResponse~AnnotationItemData~
  }
  class AnnotatorWorkReader {
    <<service，新增>>
    +read(shares Collection~ShareKey~, *, now datetime) Mapping~ShareKey, AnnotatorWork~
    +resume_items(work Mapping~ShareKey, AnnotatorWork~) Mapping~ShareKey, UUID~
  }
  class annotator_work_rules {
    <<純函式，新增>>
    +completion_rate(submitted int, total int) Decimal
    +taipei_day_start(now datetime) datetime
    +resume_position(share ShareCounts) int | None
  }
  class AnnotationTaskRepository {
    <<repository，新增>>
    +page(user_id UUID, roles Collection~TaskRole~, limit int, offset int) AnnotationTaskPage
    +find(task_id UUID, user_id UUID, role TaskRole, run_type RunType) AnnotationTaskRow | None
    +is_published(task_id UUID) bool
  }
  class AnnotatorShareRepository {
    <<repository，新增>>
    +counts(shares Collection~ShareKey~, today_from datetime) Mapping~ShareKey, ShareCounts~
    +page(share ShareKey, status AnnotationItemStatus | None, limit int, offset int) list~ShareItemRow~
    +items_at(positions Collection~RunPosition~) Mapping~RunPosition, UUID~
  }
  class ItemTextReader {
    <<service，新增>>
    +labels(config StoredSettings, version_id UUID, items Sequence~RunItem~) Mapping~UUID, str~
  }
  class RunItem {
    <<value object，新增，item_summary.py>>
    +item_id UUID
    +position int
  }
  class ShareKey {
    <<value object>>
    +membership_id UUID
    +run_id UUID
  }
  class AnnotatorWork {
    <<value object>>
    +item_count int
    +stats WorkStats | None
    +resume_position int | None
  }
  class TaskRun {
    <<model>>
    +id UUID
    +task_id UUID
    +task_run_cycle_id UUID
    +run_type str
    +trial_round_id UUID | None
  }
  class TaskRunItem {
    <<model>>
    +task_run_id UUID
    +dataset_item_id UUID
    +list_position int
  }
  class TaskAnnotationAssignment {
    <<model>>
    +id UUID
    +task_run_id UUID
    +dataset_item_id UUID
    +assignee_membership_id UUID | None
  }
  class AnnotationRecord {
    <<model，不選 answer_payload>>
    +assignment_id UUID
    +status str
    +submitted_at datetime | None
  }
  list_annotation_tasks --> AnnotationTaskService
  get_annotation_task --> require_acting_permission
  get_annotation_task --> AnnotationTaskService
  list_annotation_items --> require_acting_permission
  list_annotation_items --> AnnotationItemService
  require_acting_permission --> TaskPublishedCondition : visible
  TaskPublishedCondition --> AnnotationTaskRepository
  AnnotationTaskService --> AnnotationTaskRepository
  AnnotationTaskService --> AnnotatorWorkReader
  AnnotationItemService --> AnnotationTaskRepository
  AnnotationItemService --> AnnotatorWorkReader : 總筆數
  AnnotationItemService --> AnnotatorShareRepository : 一頁
  AnnotationItemService --> ItemTextReader
  AnnotatorWorkReader --> AnnotatorShareRepository
  AnnotatorWorkReader ..> annotator_work_rules
  ItemTextReader ..> RunItem
  AnnotatorWorkReader ..> ShareKey
  AnnotatorWorkReader ..> AnnotatorWork
  AnnotationTaskRepository --> TaskRun
  AnnotatorShareRepository --> TaskRunItem
  AnnotatorShareRepository --> TaskAnnotationAssignment
  AnnotatorShareRepository --> AnnotationRecord
```

## 作用角色

一個人在同一個任務可以有好幾種角色。這一頁**只看路徑上的那一個**，不取聯集。

| 順序 | 檢查                                                                                                                                  | 不成立時                |
| ---: | :------------------------------------------------------------------------------------------------------------------------------------ | :---------------------- |
|    1 | 登入                                                                                                                                  | `401 AUTH_REQUIRED`     |
|    2 | `taskId` 是 UUID；`actingRole` 是 `annotator` 或 `reviewer`；登入者在這個任務**現在**有那個角色（已封存的任務沒有任何人有生效的角色） | `404 NOT_FOUND`         |
|    3 | 那個角色自己的格：標記員 `annotation.annotate`，審核員 `annotation.review`                                                            | 先看第 4 步，再決定 403 |
|    4 | 任務至少發布過一次（有任何一次執行）                                                                                                  | `404 NOT_FOUND`         |
|    5 | 在讀資料的快照裡再確認第 2、4 步（格不再讀）                                                                                          | `404 NOT_FOUND`         |

- **四種情況是同一個 `404`**：不存在、已封存、從沒發布過、沒有這個角色。用同一個 `NotFoundError`，沒有參數，回應本文除了追蹤編號與回答的時間之外逐字相同
- **`403` 只有一種**：有這個角色、任務發布過，而平台把那一格關掉。第 3 步被拒時，依賴先跑第 4 步的條件再回 `403`，所以從沒發布過的任務在格關掉時仍是 `404`。沒有選「把第 4 步搬到格之前」：那會改變 S3 四段順序與所有既有端點
- `project_leader` 是合法的任務角色，但不在這個依賴的對照表裡，所以也是 `404`
- 兩個格不能互相代替：標記員的格開著，不會讓人以審核員的身分讀到任何東西
- 挑任務不指名任務，沒有 `403`：先讀兩格，關掉的那種角色的任務不列；兩格都關就是空的一頁

### 網址上有、但不能相信的

| 網址                          | 後端怎麼處理                                                                                                         |
| :---------------------------- | :------------------------------------------------------------------------------------------------------------------- |
| 任務、作用角色                | 只當成「想看哪一個」，每次都以資料庫的成員資格判定                                                                   |
| `annotator_id`、`reviewer_id` | **契約裡沒有這兩個參數**。自己那一份永遠由登入者的帳號找到他在這個任務生效的標記員資格；有測試送出別人的值，回應不變 |
| 標記階段、完成狀態、頁次      | 前端先把不認得的值整理成預設；後端收到不合法的值回 `422`，不猜                                                       |
| `entry`、`q`、其他            | 不送後端                                                                                                             |

回退只在前端做一次：`runType` 在 API 是必填，後端不另有一份預設。

## 讀什麼

### 看的是哪一次執行

`AnnotationTaskRepository` 一句 SQL 決定，挑任務與單一任務共用：

| 任務現在                     | `runType=dry_run`                          | `runType=official_run`     |
| :--------------------------- | :----------------------------------------- | :------------------------- |
| 試標中、等待 IAA 確認        | 目前這一輪最新的回合                       | 沒有執行：空的             |
| 正式標記中、已完成           | 同上（結束的回合照樣看得到自己做過的）     | 目前這一輪的那一次正式標記 |
| 退回草稿，新的一輪還沒有回合 | 沒有執行：空的；輪次是最近一輪加 1、回合 1 | 沒有執行：空的             |
| 從沒發布過                   | `404`                                      | `404`                      |

- 「目前這一輪」是 `task.current_run_cycle_id`，和 `TrialRoundRepository.current_cycle` 同一條規則：試標的執行是它的 `latest_round.run_id`，正式標記是 `official_run_id`。有一個測試對同一份資料比對兩邊指的是同一次執行。**不用 `running_run`**：它只說進行中的那一次，等待 IAA 確認、正式標記中回頭看試標、已完成時都沒有答案
- 同一輪較早的回合、已關閉的那幾輪不在清單裡，也沒有參數可以指定
- 沒有執行時不說原因、不說正式標記總共有幾筆或何時開始
- 設定讀最近一輪的 `task_run_cycle.config_version_id`；進行中時它就是目前這一輪
- 挑任務的卡片用任務現在的階段，草稿算試標

### 自己那一份

`ShareKey` 是「標記員資格加執行」。條件只有三個：名額屬於這次執行、受派者是這一列資格、沒有被排除。

- **資格由登入者決定**，只取生效中的那一列。移除後又加回來的人是新的一列，舊資格交過的不算在新的那一份裡；這和 #1258 的成員進度表、`current_record` 相同（O2）
- 名額的狀態用 `slot_states` 運算式，本頁只會遇到三種：已提交、草稿中、已指派待處理。整合測試在同一份準備資料上比對：每一位標記員的筆數加起來，等於 #1147 `slot_counts` 的已提交加未送出
- 查詢**永遠以受派者為條件**，沒有「整次執行」的合計可以帶出來；別人的筆數不會離開資料庫

## 標記員的數字

`AnnotatorWorkReader.read(shares, now=…)` 是完成率、今日完成、平均速度、清單筆數與全數送出的唯一來源。

一句 `GROUP BY` 資格、執行與狀態，每一組給三個值：筆數、`submitted_at >= 今日起點` 的筆數、最大的列號。最多 `3 × 份數` 列，之後全部在 Python 算。

| 數字         | 規則                                                                                                                                 |
| :----------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| 清單筆數     | 三種狀態的筆數相加；沒有執行或沒有名額是 0                                                                                           |
| 完成率       | 已提交除以清單筆數，以十進位算、四捨五入到小數一位。**還沒全部送出時最多 99.9**，免得 2,999／3,000 寫成 100.0%（O1，規格 04-01 Q44） |
| 今日完成     | 今天台北時間 00:00 起**送出**的筆數；台灣沒有夏令時間，固定 UTC+8。只算所看的這一份，不加總別的回合或任務（O3）                      |
| 平均速度     | 一律 `null`，直到 #771 在這裡接上來源。不另做空的接點                                                                                |
| 全數送出     | 清單筆數大於 0 而且全部已提交                                                                                                        |
| 沒有工作統計 | 清單筆數是 0 → 整組是 `null`，不是 0%                                                                                                |

**快速繼續開哪一筆**照 04-01 §兩種入口並存 第 5、10 條：待處理的最大列號；沒有就草稿的最大列號；再沒有就是已提交的最大列號；一筆都沒有是 `null`。同一句已經算出三個最大列號，只要再查一次「這次執行的第幾筆是哪一筆樣本」。所以它不受篩選與頁次影響，也不會開到別的回合。

#736 用法：`dashboard` 的 service 呼叫 `task.service` 匯出的 `AnnotatorWorkReader`，一次給他全部任務的份數，拿到同樣的數字與 `resume_items`；它不自己數。#771 只改這個檔案。

## 清單的一頁

1. 總筆數取自 `AnnotatorWorkReader` 同一組筆數：沒有篩選是相加，有篩選就是那一種狀態的筆數。所以分頁列與卡片不會各算各的
2. 一頁的查詢只選名額的樣本識別碼、列號、狀態與提交時間，依列號由小到大。列號在一次執行裡唯一，本身就是尾鍵
3. 顯示的 ID 用 `ItemTextReader.labels`，一次問這一頁的樣本，只點名 `id` 這一欄

順序就是發布時定下的清單順序；沒有排序參數。草稿的列沒有提交時間：`submittedAt` 只有已提交才有值。

**顯示的 ID**：照規格 04-01 Q45 與 #1258 登記的規則（它的 `design.md` D11），由 `ItemTextReader.labels` 一處決定。同一張清單只用一種：

| 條件（三個都要成立，看整個資料集版本）                                                | 整張清單顯示                              |
| :------------------------------------------------------------------------------------ | :---------------------------------------- |
| 每一個檔案的 `id` 都可公開；`id` 的用途不是輸出；**每一筆紀錄的 `id` 都有不是空的值** | 資料的 `id`，最多 200 個碼位，超過加「…」 |
| 少一個                                                                                | 每一筆都是列號（十進位字串）              |

- 沒有「只有那一筆改用列號」的例外（clarification Q1）
- 有值是指數字、布林，或去掉前後空白後還有字的字串
- 定版的版本不會再變，所以每個行程對每個版本只算一次，記在行程裡，最多 1,024 個
- 回應沒有「這是列號」的旗標，也不說原因

## 標記員的回應裡有什麼

**沒有任何角色**看得出哪幾筆屬於測試集（規格 04-01 §路由上下文與回退 第 13 條、05-03 Q29）：標記員、審核員都一樣，也不因為他同時是專案負責人而放寬。三個端點對誰都沒有這種欄位、篩選、排序、訊息或遮蔽的記號，所以 #776 填審核員的列時同一條規則照用。

這張表是測試的依據。沒列的欄位不得出現。

| 回應        | 欄位                                                                        | 為什麼說不出別的事                                                  |
| :---------- | :-------------------------------------------------------------------------- | :------------------------------------------------------------------ |
| 挑任務      | `taskId`、`taskName`、`actingRole`、`runType`、`outputTypes`、`workStats`   | 只有他自己的任務與數字                                              |
| 任務資訊卡  | 上面六個，加 `cycleNo`、`roundNo`、`itemCount`、`resumeDatasetItemId`       | 筆數是自己那一份；目標是自己的一筆                                  |
| `workStats` | `completionRate`、`submittedToday`、`averageMinutesPerItem`、`allSubmitted` | 都由自己的名額算                                                    |
| 清單的一列  | `datasetItemId`、`sampleId`、`status`、`submittedAt`                        | 識別碼是隨機產生的；ID 欄整張清單同一種來源；每一列的鍵與型別都一樣 |

| 不提供                                                 | 怎麼成立                                                                                                                                               |
| :----------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 標準答案、切分、測試集標記、受保護欄位的值與名稱       | 查詢只碰 `task` 的表與 `dataset_item` 的 `id` 一欄。**唯一讀欄位分類的地方**是 `is_public_in_every_record`：只取公開名單，不選另外三類，結果只有是或否 |
| 別人的列、筆數、進度、姓名；整個任務的完成率、未指派數 | 每一句都以自己的資格為條件；沒有呼叫 `RunProgressReader`、`slot_counts`；#1258 之後的端點與 `AnswerReader` 也不得用                                    |
| 作答內容，包含自己的                                   | 不選 `answer_payload`，也不整列讀取 `AnnotationRecord`；本單的靜態檢查擋                                                                               |
| 來源檔名、來源順序、抽樣依據、修訂紀錄、耗時           | 沒有查詢讀它們                                                                                                                                         |
| 遮蔽的記號                                             | 回應沒有「已遮蔽」「不提供的原因」這類欄位；同樣形狀的 `404`、`422` 也不帶                                                                             |

### 測試怎麼守

- **掃描**（`tests/integration/task/test_annotation_list_isolation.py`）：以 #1199 的真實匯入做資料，受保護欄位的名稱與值、切分、答案、別人的姓名與識別碼、整次執行的筆數都用認得出來的記號。以標記員身分跑三個端點，組合每一種階段、狀態、頁次、語言與四種錯誤，整個回應（含標頭）與 log 都找不到任何記號
- **形狀，逐字比對**：同一份公開內容做兩個資料集，一個有測試集題目、一個沒有，三個回應的本文要逐字相同。清單的順序是 `sha256(種子 + 樣本識別碼)`，種子由 `new_seed()`、識別碼由匯入時的 `uuid4` 隨機產生，所以要先把兩者固定，而且**只在準備資料時固定**：
  1. 兩份先後在同一個測試資料庫做，中間用既有的 `clear_accounts` 清空，所以可以用相同的識別碼
  2. 用 #1199 的真實匯入做成**草稿**版本（`tests/support/bound_dataset.py` 的 `write_dataset(sealed=False)`）。定版之前，測試的準備函式把每個項目的公開與受保護兩半刪掉，再經 `dataset` 的兩個 repository 以固定的識別碼原樣寫回；識別碼由檔案順序與行序推出，兩份相同。定版之後觸發器會擋，所以一定在定版前
  3. 發布時直接建 `TaskPublicationService`，`seeds` 給固定的值。它本來就是建構參數，不替換任何 `app` 的東西
  4. 讀取走真的路由、真的登入與授權。發布只是準備資料，它自己的路由測試在 #1146，所以不違反 T4；沒有 `monkeypatch`、`dependency_overrides` 或 mock，不碰 T6
  5. 發布試標回合，兩位啟用中的標記員、每筆兩位：任務至少要兩位才能發布（`MIN_ANNOTATORS_FLOOR`，資料庫也擋），而人數等於每筆人數時，這一回合的每一筆都有他的名額。以其中一位的身分讀；兩份以同一組識別碼寫入草稿與提交，提交時間都是固定的過去日期，所以今日完成是 0、不受測試執行的時刻影響。規格 S195 的三種人都跑：標記員、審核員、同時是專案負責人與標記員的人（標記員與兼任的那一位讀到自己的列；審核員在 #776 之前是空的一頁）。比對前只把 `taskId` 與追蹤編號換成固定值
  6. **比對前不得排序**，也不得把樣本識別碼換掉或把列做成集合
- **順序**：把清單每一頁接起來，樣本的順序必須等於資料庫裡這次執行依 `list_position` 讀出的順序。固定的種子之下，測試集題目要散在清單各處；測試先斷言這個前提，再跑一個反例：同樣的列改成先依切分排，上面兩個比對都必須失敗
- **一律列號**：另外三份各差一處：一個檔案的 `id` 受保護、一筆沒有 `id`、一筆的 `id` 是空字串。三份的每一列 `sampleId` 都等於自己的列號
- **欄位名稱不外流**：上面的資料替每一類欄位取認得出來的名稱，跑完三個端點與 `is_public_in_every_record`（包含分類讀不出來時的例外），回應、相關物件的 `repr` 與 log 都找不到任何一個欄位名稱
- **兼任**：同一個標記員先讀一次，再把他加成專案負責人、讀第二次，兩次的本文除了追蹤編號與回答的時間逐字相同，同樣不得先排序
- **欄位名單**：單元測試鎖住四個 schema 的欄位名稱；加一個欄位就要改這份名單，那是審查的時機
- **靜態檢查**（`tests/lint/`，附會失敗的反例）：`annotation_tasks.py`、`annotation_items.py`、`annotator_work.py` 與它們的 repository 不得 import `answer_access`、`annotation_progress`、`run_progress_reader`；`dataset` 只能經 `item_texts.py`
- 前端的 mock 用同一個形狀，不帶上面任何記號

## 各種情況

| 情況                       | 挑任務                   | 任務資訊卡                                                | 清單                |
| :------------------------- | :----------------------- | :-------------------------------------------------------- | :------------------ |
| 自己有資料                 | 有工作統計               | 筆數、統計、目標                                          | 自己的列            |
| 自己一筆都沒有             | 列出，`workStats` `null` | `itemCount` 0、`workStats` `null`、目標 `null`            | 空的，`total` 0     |
| 全部送出                   | `allSubmitted` 是        | 100.0、是；目標是最後一筆                                 | 照常                |
| 退回草稿                   | 列出，試標               | 下一輪、第 1 回合、0 筆                                   | 空的                |
| 看還沒開始的正式標記       | —                        | `cycleNo`、`roundNo` `null`，0 筆                         | 空的                |
| 第 2 輪                    | 第 2 輪的數字            | 第 2 輪、那一輪的最新回合                                 | 只有第 2 輪那一回合 |
| 停用後重新啟用             | 又列出                   | 只剩已提交的與之後重新派給他的                            | 同左                |
| 打開之後被停用、任務被封存 | 不再列出                 | `404`                                                     | `404`               |
| 審核員（#776 之前）        | 列出，`workStats` `null` | `itemCount`、`workStats`、目標都是 `null`；輪次與回合照常 | 空的，`total` 0     |

審核員的 `itemCount` 是 `null`、標記員沒有資料是 0：前者是「還沒有這個數字」。審核員的目標是 `null` 也是還沒有推導，不是沒有資料，按鈕不停用。#776 填審核員那一側時，把審核的統計加成**另一個欄位**，不塞進 `workStats`；清單要另開回應型別還是另開端點由它決定。本單的契約也沒有承諾審核員看得到別人的作答或打得開審核：兼任這一筆標記員而自己還沒送出的人，照維護者 2026-12-23 的裁定只看到「送出後顯示」、開不了審核，由 #776、#1228、#781 做。標記員的「最後動作」只有自己的動作（規格 04-01 Q47），由 #774、#775 做，本單沒有這個欄位。

## 資料量

一次讀取的句數固定，和筆數、任務數無關，測試鎖住。

| 端點                  | 授權之後的句數（標記員）                                                                                                                                              |
| :-------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `listAnnotationTasks` | 5：兩格各一句、總數、一頁任務、全部份數的合計。沒有任務時少一句                                                                                                       |
| `getAnnotationTask`   | 3：任務與執行、合計、目標是哪一筆。沒有資料時少一句                                                                                                                   |
| `listAnnotationItems` | 4：任務與執行、合計、一頁、這一頁的 `id`。沒有列時少兩句；用列號時少最後一句。一個行程**第一次**被問某個版本能不能用 `id` 時，另加 `is_public_in_every_record` 的句數 |

審核員都停在「任務與執行」。每個回應的讀取都在同一個 `read_snapshot`。

先量過一次 SQLite 3.45（記憶體資料庫、手寫的 SQL、20 萬筆的一次執行，每份紀錄 600 位元組）。**主機平均負載約 50**，牆鐘時間不可信，所以列 CPU 時間；PostgreSQL 沒有量，都不能當驗收數字。

| 讀取                 | 自己有 2,000 筆 | 自己有 198,000 筆 |
| :------------------- | --------------: | ----------------: |
| 合計                 |          0.3 秒 |            1.5 秒 |
| 第一頁               |          0.2 秒 |            2.0 秒 |
| 翻到很後面           |          0.2 秒 |            3.6 秒 |
| 第一頁，篩「已儲存」 |          0.2 秒 |            0.7 秒 |

- SQLite 選「任務加執行」的索引，再篩受派者，所以只有 2,000 筆的人也要走過整次執行。加 `(assignee_membership_id, task_run_id, dataset_item_id)` 之後他剩 0.02 到 0.05 秒，幾乎全部是自己的人沒有差別。0.3 秒可以接受，**先不加**；代價是每次發布與重新指派多寫一個索引
- 用到的既有索引：名額的 `(task_id, task_run_id, id)` 與 `(task_id, assignee_membership_id)`；清單的 `(task_run_id, dataset_item_id)` 主鍵與 `(task_run_id, list_position)`；標記紀錄的部分唯一索引。#1258 規劃的涵蓋索引會讓 SQLite 數筆數時不必讀進整份答案；本單不先加，量測超過上限才回來決定
- **上限**沿用 #1258 的 Q2：每次讀取 PostgreSQL 5 秒、SQLite 10 秒，在閒置的 1 GB、2 CPU 容器裡量下表的三種大小；量整個請求，第一頁與最後一頁、有篩選與沒有篩選都量。任何一個超過就停下來回報，不自己調上限

  | 大小           | 資料                                                                                                 | 量哪些                    |
  | :------------- | :--------------------------------------------------------------------------------------------------- | :------------------------ |
  | 200,000 個名額 | 正式標記，200,000 筆各 1 位，全部是他的                                                              | 任務資訊卡、清單          |
  | 600,000 個名額 | 試標，200,000 筆各 3 位，他有其中 200,000 個                                                         | 任務資訊卡、清單          |
  | 100 個任務     | 每個任務 2,000 筆各 3 位，也就是 6,000 個名額，他各有 2,000 個；合計 600,000 個名額，他有 200,000 個 | 挑任務，`limit` 20 與 100 |

- PostgreSQL 的每一種量兩個狀態：剛發布（還沒有標記紀錄，也還沒有統計資訊）與做過一半（有統計資訊）
- 前兩種另外量「行程剛啟動，這個版本第一次被問能不能用 `id`」的那一次請求，同樣要在上限內
- `read_snapshot` 不鎖任何列，兩種資料庫都**不擋別人的寫入**：Lite 層是 WAL，等鎖的上限 60 秒只用在兩個寫入之間。代價是快照結束之前，被改掉的舊內容要留著，所以裡面不放慢的事
- SQLite 與 PostgreSQL 的差別只有時間比較與 `GROUP BY` 的列順序：時間一律用 `UtcDateTime` 綁定參數，順序在 Python 決定。兩種資料庫跑同一組測試

## 關鍵情境

共同的前段：沒登入 `401`。以下從登入之後畫起。

### Scenario: 側欄沒帶任務時列出可挑的任務

```mermaid
sequenceDiagram
  participant Client
  participant Router as list_annotation_tasks
  participant S as AnnotationTaskService
  participant W as AnnotatorWorkReader
  participant R as Repository
  participant DB
  Client->>Router: GET /api/v1/annotation-tasks?limit=20&offset=0
  Router->>S: list(principal, limit, offset, locale)
  S->>DB: 標記員與審核員各自那一格
  opt 兩格都關
    S-->>Client: 200，空的一頁
  end
  S->>R: read_snapshot 開始；page(user_id, 開著的角色, …)
  R->>DB: 生效的成員資格、沒封存、發布過；一種角色一列
  Note over R,DB: 依任務的更新時間新到舊、任務識別碼；同一個任務標記員在前
  S->>W: read(標記員那幾列的份數, now)
  W->>DB: 一句 GROUP BY，只有自己的名額
  S-->>Client: 200（審核員的列 workStats 是 null）
```

### Scenario: 進度摘要的兩段

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_acting_permission
  participant Router as get_annotation_task
  participant S as AnnotationTaskService
  participant W as AnnotatorWorkReader
  participant R as Repository
  participant DB
  Client->>Auth: GET …/acting-roles/annotator/annotation-task?runType=official_run
  Auth->>DB: 這個任務生效的角色、annotation.annotate 的格、發布過沒有
  alt 沒有這個角色，或從沒發布過
    Auth-->>Client: 404 NOT_FOUND
  else 格關掉
    Auth-->>Client: 403 PERMISSION_DENIED
  end
  Auth->>Router: AccessGrant（acting_role = annotator）
  Router->>S: get(grant, official_run, locale)
  S->>R: find(…)
  R->>DB: read_snapshot 裡一句：任務、資格、最近一輪的設定、哪一次執行
  opt 這時已經沒有資格，或任務被封存
    S-->>Client: 404 NOT_FOUND
  end
  S->>W: read({資格, 執行}, now)
  W->>DB: 每種狀態的筆數、今日筆數、最大列號
  W->>W: 40.0%、今日 3 筆、速度 null、80 筆
  S->>W: resume_items
  W->>DB: 那個列號是哪一筆樣本
  S-->>Client: 200
```

### Scenario: 身分缺值當成登入者本人

```mermaid
sequenceDiagram
  participant Client
  participant Router as list_annotation_items
  participant S as AnnotationItemService
  participant W as AnnotatorWorkReader
  participant R as Repository
  participant T as ItemTextReader
  participant DB
  Note over Client: 網址沒帶 annotator_id，或帶了別人的：前端都不送
  Client->>Router: GET …/acting-roles/annotator/annotation-items?runType=dry_run&limit=20&offset=0
  Router->>S: list(grant, dry_run, None, 20, 0)
  S->>R: find(…)，資格只由登入者找
  R->>DB: 任務、資格、哪一次執行
  opt 沒有執行
    S-->>Client: 200，空的一頁
  end
  S->>W: read({資格, 執行}, now)
  W->>DB: 筆數（總筆數的來源）
  S->>R: page(份, 狀態, limit, offset)
  R->>DB: 自己的一頁，依列號
  S->>T: labels(設定, 版本, 這一頁)
  T->>DB: 整個版本能不能用 id（每個行程、每個版本只算一次）；能才讀這一頁的 id
  S-->>Client: 200
```

### Scenario: 哪一個角色都看不出測試集

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_acting_permission
  participant S as AnnotationItemService
  participant T as ItemTextReader
  participant D as dataset service
  participant DB
  Client->>Auth: GET …/acting-roles/{標記員或審核員}/annotation-items
  Auth->>DB: 生效的角色；兼任專案負責人時也只檢查路徑上那一格
  Auth->>S: AccessGrant：effective_roles 只有那一個
  opt 審核員（#776 之前）
    S-->>Client: 200，空的一頁
  end
  S->>DB: 自己的名額、列號、狀態、提交時間
  S->>T: labels(…)
  T->>D: 整個版本能不能用 id
  Note over D: 只看公開名單，與每一筆有沒有值；每個行程、每個版本只算一次
  D-->>T: 是或否
  alt 是，而且用途不是輸出
    T->>D: public_values(這一頁, ["id"])
    D->>DB: 只讀 dataset_item
    T-->>S: 每一筆都是 id
  else 否
    T-->>S: 每一筆都是列號，不讀內容
  end
  S-->>Client: 200：四個欄位，每一列的形狀相同
```

### Scenario: 沒有那個角色就顯示找不到

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_acting_permission
  participant DB
  Client->>Auth: GET …/acting-roles/annotator/annotation-task（他只是審核員）
  Auth->>DB: 這個任務生效的角色：reviewer
  Note over Auth: 不換成他有的角色，也不讀矩陣
  Auth-->>Client: 404 NOT_FOUND
  Client->>Auth: 同一個請求，任務不存在、已封存或從沒發布過
  Auth-->>Client: 404 NOT_FOUND（除了追蹤編號與回答的時間，逐字相同）
```

### Scenario: 退回草稿的任務打得開

```mermaid
sequenceDiagram
  participant Client
  participant Router as get_annotation_task
  participant S as AnnotationTaskService
  participant R as Repository
  participant DB
  Client->>Router: GET …/annotation-task?runType=dry_run
  Router->>S: get(grant, dry_run, locale)
  S->>R: find(…)
  R->>DB: 沒有目前這一輪；最近一輪是第 1 輪（已關閉），設定取它凍結的版本
  R-->>S: 沒有執行
  S-->>Client: 200：cycleNo 2、roundNo 1、itemCount 0、workStats null、目標 null
```

### Scenario: 試標的快速繼續只看指定回合

```mermaid
sequenceDiagram
  participant S as AnnotationTaskService
  participant W as AnnotatorWorkReader
  participant DB
  Note over S: 執行是第 2 回合；第 1 回合沒有進到任何條件
  S->>W: read({資格, 第 2 回合}, now)
  W->>DB: GROUP BY 狀態
  DB-->>W: 只有「已提交」一組：10 筆，最大列號 48
  W->>W: 沒有待處理、沒有草稿 → 取已提交的最大列號
  S->>W: resume_items
  W->>DB: 第 2 回合的第 48 筆是哪一筆樣本
  W-->>S: 那一筆的識別碼
```

## 測試

後端整合測試用真的路由、兩種資料庫。「產品」是用產品的操作做出資料；「準備」是把提交或草稿直接寫進既有的表，#779 之後要用真的提交再跑一次。

| 列                                                                        | 資料                                                                 |
| :------------------------------------------------------------------------ | :------------------------------------------------------------------- |
| S07–S17、S19、S25–S32、S34、S43、S49、S50、S53、S54、S59、S99、S113、S216 | 產品：匯入、發布、指派。S27 用網址帶「已送出」，一筆都沒送時就篩不到 |
| S56、S208                                                                 | 產品：45 筆的試標回合，兩位標記員、每筆兩位，所以他有全部 45 筆      |
| S195                                                                      | 產品：有測試集題目的資料集，經 #1199 的真實匯入                      |
| S205、S209、S210、S215                                                    | 產品                                                                 |
| S20、S41                                                                  | **準備**：要有第 2 回合，第 1 回合得先完成                           |
| S37–S40、S44、S45、S48、S55、S212 的對照、S213、S214                      | **準備**：草稿、已提交與提交的時間                                   |
| S42、S47、S211                                                            | **準備**第 1 回合的完成，再用 #1147 真的退回草稿、真的重新發布       |
| S40 的速度 2.46                                                           | 只在前端用給定的值驗寫法；後端在 #771 之前一律 `null`                |

**準備的工具沿用 #1147 與 #1199，不另做一套**：

- 後端 `tests/support/annotation_work.py`：`add_record` 加提交時間的參數（現在固定是 `WHEN`），`add_run` 加正式標記（現在只寫一個回合的試標）；`add_slot` 已經用真的資料集項目
- **作答的內容**：本單不讀作答，所以不需要合法的答案。沿用 #1147 `submit-work` 寫的假答案（`{"made_up": true}`），不自己建答案的形狀
- e2e `task_db.py submit-work`：現在只有 `--task` 與 `--count`，把目前這一次執行的前幾個名額各以自己的受派者、現在的時間寫成已提交。本單加三個選項：哪一位成員、已提交或草稿、提交時間。只寫目前這一次執行，三道防線不變
- S214 在後端以固定的 `Clock` 驗兩個邊界：台北 23:59:59.999 與 00:00:00.000

另外要有：四種 `404` 的回應逐字比對；格關掉時 `403`，而從沒發布過仍是 `404`；S10 的八種情形乘兩個帶任務的端點；讀到一半有人提交、停用、發布或封存，回應內部仍一致；句數鎖定；本頁與 `slot_counts`、`current_cycle` 的一致比對；重新指派之後前任的草稿作廢，新的人看到的是待處理。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                        | 異動 | 摘要                                                                      |
| :------------------------ | :--- | :------------------------------------------------------------------------ |
| §04-01 標記清單（規劃中） | 新增 | 分層、作用角色、標記員數字的唯一來源、顯示的 ID、類別圖與清單一頁的時序圖 |
| §模組一覽                 | 修改 | 三個端點（規劃中）                                                        |
| §02-01 儀表板怎麼取資料   | 修改 | 標記員任務列呼叫 `AnnotatorWorkReader`                                    |
| §`core/` 各模組           | 修改 | `authz_acting.py`、`authz_paths.py`（規劃中）                             |
| §決策紀錄                 | 新增 | 一列，標為規劃                                                            |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 的異動寫在 `api-contract.md`。

## 資料模型異動

本次沒有新的表、欄位、索引或 migration，ER 不變。字典 `docs/diagrams/architecture/data-table-dictionary.mdx` 只改說明：`task_run.item_count` 是整次執行的項目數，標記員的清單筆數不讀它；`run` 組不進表的推導值補上完成率與今日完成的算法出處。`pnpm check:er` 通過。

## 給使用者的介面說明

`app/core/authz_acting.py` 的 `require_acting_permission(keys, *, task_id_param, acting_role_param, visible)`，回傳 FastAPI 依賴，結果是既有的 `AccessGrant`。

| 項目           | 說明                                                                                                                                                                                                                                                                                                     |
| :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外歸哪一類   | 使用者的拒絕：`NotFoundError`（路徑的值轉不了、`keys` 沒有那個角色、沒有這個角色、`visible` 說看不到）、`PermissionDeniedError`。伺服器故障：`RuntimeError`（路由沒有宣告那個路徑參數、沒有接上成員資格的讀取）、`ValueError`（`keys` 是空的，載入時就失敗）；`visible` 丟出的其他例外原樣往上，是 `500` |
| 同步或 async   | 依賴與 `visible` 都是 async，只讀                                                                                                                                                                                                                                                                        |
| 失敗後誰負責   | 沒有寫入，不必清理、不重試                                                                                                                                                                                                                                                                               |
| 生命週期與邊界 | `keys` 與 `visible` 在載入時固定、沒有狀態；`AccessGrant` 只活在這個請求，不進回應、不跨請求或交給背景工作                                                                                                                                                                                               |
| 下一個呼叫者   | #775、#776 的清單與 #1279 起的工作區，直接用 `router/common.py` 的 `ACTING_GRANT`；寫入的動作另外自己加指派與狀態的條件                                                                                                                                                                                  |

`visible` 只在格不通過、要回 `403` 之前，以及格通過之後各有一次機會說「看不到」；它只能丟 `NotFoundError`。

不在 `core`、但別的單會用的：

| 項目           | `AnnotatorWorkReader`                                                          |
| :------------- | :----------------------------------------------------------------------------- |
| 例外歸哪一類   | 沒有使用者的拒絕：呼叫端要先確認份數屬於登入者。資料庫錯誤原樣往上，不得當成 0 |
| 同步或 async   | async，只讀                                                                    |
| 失敗後誰負責   | 呼叫端的 `read_snapshot` 會 rollback                                           |
| 生命週期與邊界 | 每個請求一個，`now` 由呼叫端給                                                 |
| 下一個呼叫者   | #736 的標記員任務列；#771 填速度                                               |

樣本編號與它在 `dataset` 的兩個函式都是 async、只讀，由呼叫端的 `read_snapshot` rollback。沒有那個版本、一次超過 100 筆或欄位清單是空的是程式錯誤，`500`；沒有使用者的拒絕。下一個呼叫者是 #775 與 #1258。

## 頁籤

#1287 讓每個工作頁籤有自己的頁面實例：切到別的頁籤一定重新掛載，同一個頁籤才可能留著。標記清單不是它的「參數頁面」，配合如下。

| 規則             | 標記清單怎麼做                                                                                                                             |
| :--------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| 怎麼算同一個頁籤 | 完整檢視狀態，宣告 `identity: "viewState"`；不用 `{ params: […] }`，那是工作區的（`task_id` 加 `role`）                                    |
| 網址改了         | 同一個頁籤裡換任務、頁次、篩選都重新掛載一次，和現在相同；內容一律由網址算出，焦點與上一次的總筆數不放元件的 state                         |
| 離開再回來       | 頁面重新掛載。內容靠查詢快取留著：先畫上次的再重讀，頁籤關閉才釋放                                                                         |
| 看不到了         | 畫找不到或無權限，留在原地、不移除頁籤，剛開啟的也一樣；`reportBlocked(true)`，內容回來時改回 `false`；重新讀取**結束**後才 `consumeFresh` |
| 登入的檢查       | 讀取跟著開始時的那次登入（`lib/session-signal.ts`）：登入結束或換了帳號之後到的回應不進快取、不顯示                                        |
| 進工作區         | 連結帶著清單的篩選。同一筆而篩選不同時，工作區的網址不同，外殼當成換了內容、從最上面開始；#1279 照這個前提做                               |

要登記的地方：`frontend/src/app/router.tsx` 的 `handle.workspaceTab`（`kind: "annotationList"`、`title: "workspaceTabs.pageName.annotationList"`、`reportsUnsaved: false`，沒有小標籤）；`frontend/src/app/workspace-tabs/use-tab-cache-release.ts` 的 `RELEASES`；頁籤的記號放 `frontend/src/pages/annotation-annotation-list/use-annotation-list-tab-marks.ts`，寫法同任務列表的那一份，但不導走。`appShell.json` 的頁籤名稱已經有了。

## 權限檢查點

| 動作             | 第 2 步                      | 第 3 步                                                  | 之後                                                                     |
| :--------------- | :--------------------------- | :------------------------------------------------------- | :----------------------------------------------------------------------- |
| 挑任務           | 只看登入；列出生效的成員資格 | 讀兩格，關掉的角色不列，沒有 `403`                       | 只列發布過、沒封存的                                                     |
| 任務資訊卡、清單 | 路徑上的作用角色必須是他有的 | 標記員 `annotation.annotate`；審核員 `annotation.review` | 發布過；快照裡再確認；標記員只讀自己那一份，審核員在 #776 之前沒有任何列 |

對到 PRD §權限矩陣「04 標記清單與標記工作區」：產出標記給標記員 `R/C/E (o)`，審核與仲裁給審核員 `R/E`，都只用到 `R`。專案負責人在上限內有審核那一格，但規格 04-01 Q1 不讓他進這一頁，所以他的角色不在對照表裡。系統管理員沒有任務角色時看不到任何東西。

**標記員能接觸到的地方看不到答案**：這三個端點不讀答案，也不讀受保護的表；欄位分類只有一處讀，結果只有是或否；見[§標記員的回應裡有什麼](#標記員的回應裡有什麼)。

## 共用部分由本單建

#1199（`270ba3be`）與 #1147（`06061165`）都在 `main`。#1258 排在 #779 之後，**沒有合併**，所以下面這些由本單照它登記的路徑與簽章先建，只建本頁要的；它之後沿用。

| 本單建的                                                                 | 簽章                                                                                        | 規則                                                                   |
| :----------------------------------------------------------------------- | :------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------- |
| `task` 的 `repository/slot_states.py`                                    | `SlotState`、`slot_state() -> ColumnElement[str]`、`join_slot_state(statement) -> Select`   | 見下方「名額狀態」。不改 #1147 的 `RunProgressRepository.slot_counts`  |
| `task` 的 `item_summary.py`                                              | `RunItem(item_id: UUID, position: int)`；`sample_label`                                     | `position` 從 1 起算。只建編號，不建摘要；最多 200 個碼位，超過加「…」 |
| `task` 的 `service/item_texts.py`                                        | `ItemTextReader.labels(config, version_id, items) -> Mapping[UUID, str]`                    | 唯一呼叫下面兩個函式的地方                                             |
| `dataset` 的 `service/public_values.py`、`repository/public_items.py`    | `public_values(db, item_ids, columns) -> Mapping[UUID, Mapping[str, object]]`；`NumberText` | 見下方「公開欄位的值」                                                 |
| `dataset` 的 `service/public_columns.py`、`repository/public_columns.py` | `is_public_in_every_record(db, version_id, column) -> bool`                                 | 見下方                                                                 |

`is_public_in_every_record`：

- 先只取各檔案分類裡的公開名單，有一個有紀錄的檔案沒有列它就回否，不看紀錄；全部檔案都零筆時也回否
- **取公開名單只用 #1200 的寫法**：`dataset` 的 `repository/json_text.py` 的 `json_member_as_text(DatasetImportBatch.classification_manifest, "public", dialect)`，讀回來由 `read_member_text` 還原。不得直接用 `classification_manifest -> 'public'`：PostgreSQL 會解開整份清單，只要任何一個欄位名稱（**受保護的也算**）含 `U+0000` 或單獨的代理字元就失敗，清單回 `500`，資料庫的錯誤還引用那些名稱
- 都公開才找「有沒有一筆沒有值」，找到第一筆就停。字串去掉前後空白後還有字、數字、布林算有值；空字串、只有空白、`null`、沒有這個鍵、陣列與物件算沒有
- 看 `public_payload` 有沒有值時也有同一個限制：先把 `U+0000` 與單獨的代理字元的跳脫換成普通字元，再取值。只用來判斷空不空，換掉的內容不離開資料庫
- **已定版**的版本把 `(version_id, column)` 的答案記在行程裡，最多 1,024 個；草稿照算、不記，查詢失敗不記
- 結果只有是或否。欄位名稱不進例外、`repr` 與 log

**`json_text.py` 從哪裡來**：開工時 #1200 已在 `main` 就直接用它的 `PublicContentRepository.batches(version_id)`，它已經只給有紀錄的檔案與公開名單。還沒有就把 commit `5e06d0037` 的 `json_member_as_text`、`read_member_text`、`MemberKey` **原樣**帶進來，連同測它們的部分（`test_public_contents.py` 的 `AWKWARD` 名稱與「只取 `public`」那一則，改由 `repository/public_columns.py` 呼叫）。不改寫、不另寫第二種；之後 #1200 合併時以它的檔案為準。

**洩漏掃描要一起改**：#1199 的 `forbidden_statement` 看到 `classification_manifest` 就算洩漏，所以 `listAnnotationItems` 一讀分類就會失敗。照 #1200 同一個 commit 的做法，在 `tests/support/leak_scan.py` 的 `MAY_SELECT` 只替 `listAnnotationItems` 登記 `_PUBLIC_LIST`，它只認得這一種寫法，換一個鍵或讀整欄都不算；`MAY_SELECT` 還不在 `main` 時連同 `test_leak_scan_rules.py` 的反例原樣帶進來。這放行的是那一句 SQL，回應與 log 要找的內容一項都不少。

**名額狀態**：

- `SlotState` 是五個值，依判定的順序：`excluded`、`submitted`、`unassigned`、`draft`、`pending`
- `join_slot_state(statement)` 替選了 `TaskAnnotationAssignment` 的查詢加兩個 `LEFT JOIN`：`task_annotation_exclusion`（`assignment_id` 等於名額）；`annotation_record`（`run_id`、`assignment_id` 相同，而且 `status <> 'abandoned'`；不比 `task_id`：外鍵已保證相同，多比這一欄，PostgreSQL 在新資料還沒有統計資訊時會為每個名額掃過整個任務）。兩個都有唯一限制，一個名額只有一列；沒作廢的紀錄可以在同一句取 `submitted_at`
- `slot_state()` 是一個 `CASE`：有排除 → `excluded`；紀錄是 `submitted` → `submitted`；沒有受派者 → `unassigned`；紀錄是 `saved` → `draft`；其他 → `pending`
- `GROUP BY` 用標籤名稱，不重複寫整個 `CASE`：帶綁定參數的兩個 `CASE`，PostgreSQL 當成不同的運算式（#1147 的 `slot_counts` 已經這樣寫）
- 本頁把 `draft` 對成回應的 `saved`；`excluded` 與 `unassigned` 不會出現在自己那一份

**公開欄位的值**：

- 只讀 `dataset_item.public_payload` 的原文（`json_as_text`），在 Python 解析後只留點名的欄位，不在 SQL 用 `->`。一次最多 100 筆；沒有那一欄的樣本，結果裡就沒有那個鍵
- **數字留成檔案裡的寫法**：解析時以 `parse_int`、`parse_float` 把數字留成 `NumberText`（`str` 的子類別），巢狀裡的也一樣。`1.10` 還是 `1.10`；5,000 位的整數不會讓清單失敗。一般的解析會把前者變成 `1.1`，後者直接丟例外
- `sample_label` 直接用那段文字，再照 200 個碼位截斷

**測試**（兩種資料庫）：

- 受保護欄位的**名稱**含 `U+0000`、另一個含單獨的代理字元，名稱都帶記號，其餘名稱照 `AWKWARD`：清單照常回 `200`；讓那一句失敗一次時，例外、回應與 log 都沒有任何一個名稱
- `id` 是 `1.10` 的顯示 `1.10`；`id` 是 5,000 位整數的顯示前 200 位加「…」，清單回 `200`
- 名額狀態的全部組合各一例，合計和 `slot_counts` 相等

放行：`app.modules.task.service.item_texts -> app.modules.dataset.service`。independence 契約由六條變七條，全部豁免由七條變八條；`tests/unit/import_tree.py` 的樣本樹跟著加。主規格 `backend-code-boundaries` 寫死這兩個數字，delta 要補。

- 作答的形狀 `answer_values.py` 與標記紀錄的涵蓋索引不建：本單不讀作答；索引等量測超過上限才提前
- 作用角色的檢查留在本單（clarification Q5）
- #774 不用這裡的任何一個檔案，兩張不互相需要；本單的資格由自己那一句帶出，不加新方法。#1147 已有的 `TaskMembershipRepository.active_id` 只給收尾動作用

## 風險

| 風險                                                                                                                                       | 處理                                                                                                                                                                    |
| :----------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 列號是整個階段共用的，標記員從自己的列號推得出別的事：最大的列號說出清單至少有幾筆；正式標記輪流分派，列號是 2、6、10 就看得出有四位標記員 | **已接受的代價**：規格 04-01 Q35 選定每個人看到同一個列號，好討論同一筆。推不出誰分到哪一筆、別人的進度或哪幾筆是測試集；分派與切分無關。`id` 可公開時清單顯示的是 `id` |
| 資料的 `id` 本身寫著切分，例如檔案裡就叫某某切分的第幾筆                                                                                   | 平台不從值猜。由匯入時的分類決定（05-03），標成受保護之後整張清單改用列號                                                                                               |
| 卡片與清單是兩個請求，中間他在別的頁籤送出一筆，差一次                                                                                     | 每個回應自己內部一致；切回頁籤時前端兩個一起重讀                                                                                                                        |
| #1287（每個工作頁籤有自己的頁面）還沒合併                                                                                                  | 它先合併。本頁的配合見[§頁籤](#頁籤)，已對過它的分支 `77deee297`                                                                                                        |
| 大任務在 SQLite 上讀得慢                                                                                                                   | 照[§資料量](#資料量)的上限量，超過就停下來回報                                                                                                                          |

## 和其他規劃的出入

| #   | 出入                                                                 | 處理                                                                                                                                                                                                                    |
| :-- | :------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | 同一張清單可能混用兩種編號                                           | 已決定（規格 04-01 Q45）：整張清單只用一種，每一筆都有值才用 `id`                                                                                                                                                       |
| C2  | `sampleId` 的長度                                                    | 已決定（規格 04-01 Q45）：200 個碼位                                                                                                                                                                                    |
| C3  | 規格 04-01 第 11 條與 S212 原本寫「快速繼續」可按，畫面決定寫停用    | 已由 #1267 改成停用（規格 04-01 Q43），**只限標記員**。審核員的「快速審核」不停用：沒有可處理的單位時留在清單並顯示第 82 條的說明（clarification Q2）；#776 之前一律是這個結果。後端兩者都給 `null`，前端依作用角色區分 |
| C4  | 規格 05-03 §誰讀得到什麼 第 5 條原本只讓 `id` 在被選為清單標題時例外 | 已由 #1267 補上標記清單的 ID 欄                                                                                                                                                                                         |
| C5  | 草稿的名稱：#1258 的 `status` 是 `draft`，本頁是 `saved`             | 不改。本頁照規格與網址的 `status=saved`；兩個端點的讀者不同                                                                                                                                                             |
| C6  | 字典寫 04-01 的「清單筆數」讀 `task_run.item_count`                  | 規格 Q39 之後標記員的不是。字典已改；同一個檔案 #1147、#1199、#1258、#774 也在改，合併時逐列看                                                                                                                          |

## 技術待決問題

沒有未決的題目。四題都由主 session 於 2026-12-23 依維護者 2026-12-22 的授權決定（[決定](https://github.com/label-suite/label-suite/issues/773#issuecomment-7963896426)），維護者可覆核。

| #   | 問題                                                     | 決定                                                            |
| :-- | :------------------------------------------------------- | :-------------------------------------------------------------- |
| O1  | 還差幾筆沒送，但四捨五入到小數一位已經是 100.0% 時怎麼寫 | 最多 99.9，全部送出才是 100.0（規格 04-01 Q44）                 |
| O2  | 移除標記員身分之後又加回來，他以前交過的算不算           | 不算在新的那一份裡，和 #1258 相同。代價是他看不到以前交的那幾筆 |
| O3  | 「今日完成」的範圍                                       | 只算所看的這一份，和完成率相同                                  |
| O4  | 資料的 `id` 太長時                                       | 截到 200 個碼位加「…」，在 #1258 的同一個函式                   |

## 和已合併的程式核對

2026-12-23 以合併後的 `0210ff1fe` 核對 #1199、#1147，另對過 #1287 的分支。

| 規劃原本寫的                                      | 實際                                                                                      | 改了哪裡                                               |
| :------------------------------------------------ | :---------------------------------------------------------------------------------------- | :----------------------------------------------------- |
| 哪一次執行由本單自己判斷，和 `current_cycle` 比對 | `current_cycle` 帶 `latest_round.run_id` 與 `official_run_id`；`running_run` 只說進行中的 | §看的是哪一次執行                                      |
| SQLite 讀快照時擋住寫入，等 30 秒                 | WAL，讀取不擋寫入；寫入之間等 60 秒                                                       | §資料量                                                |
| #1258 合併或沒合併兩條路                          | 沒合併，由本單建                                                                          | §共用部分由本單建；`tasks.md` 群組 1、2、4 到 6、9、11 |
| 跨模組放行的條數照當時的主規格                    | 現在六條與七條豁免，本單變七條與八條                                                      | §共用部分由本單建；delta 還要補                        |
| 和 #1258 的成員進度表比對筆數                     | 還沒有那張表                                                                              | 改和 `slot_counts` 比對                                |
| `submit-work` 依設定寫答案                        | 只有 `--task`、`--count`，寫假答案                                                        | §測試                                                  |
| `LockedRun`、鎖的順序、`getTaskOverview`          | 都在；本單只讀、不拿鎖，三個都不用                                                        | 沒有改                                                 |
| 前端沿用的元件                                    | 都在原本的路徑；`list-focus.ts` 沒有任何地方有                                            | `tasks.md` 6.1、6.3                                    |
| S195 只談兼任的人                                 | 規格改成三種人、換了名稱                                                                  | §關鍵情境、§測試怎麼守、契約、畫面、delta              |
| 直接從分類清單取 `public`                         | PostgreSQL 遇到特殊的欄位名稱會失敗，錯誤還引用受保護的名稱；掃描也擋這一欄               | §共用部分由本單建                                      |
