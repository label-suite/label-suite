# System Design

後端多給一個數字，並把「能審核的人」收成一個地方判斷；前端照這些數字放連結。**不需要 migration**：要的資料都已經存在，全部是讀取。

待決問題照 `clarification.md` 的決議。

## 分層與類別

```mermaid
classDiagram
  class get_task_overview {
    <<router，不改>>
  }
  class create_task_publication {
    <<router，不改>>
  }
  class TaskOverviewService {
    <<service，修改>>
    +get(grant AccessGrant, locale str) TaskOverviewData
  }
  class TaskPublicationService {
    <<service，不改>>
    +publish(grant AccessGrant, key UUID, request TaskPublicationCreate) PublicationOutcome
  }
  class PublicationFactsReader {
    <<service，修改>>
    +read(task TaskSettingsRow, cycle CurrentCycle | None) PublicationFacts
  }
  class ready_roster {
    <<service 函式，新增>>
    +ready_reviewers(db AsyncSession, rows Sequence~RosterRow~) tuple~RosterRow~
  }
  class member_directory {
    <<service 函式，沿用>>
    +accounts(db AsyncSession, user_ids Collection~UUID~) Mapping~UUID, MemberAccount~
  }
  class account_service {
    <<account 模組，沿用>>
    +member_accounts(db AsyncSession, user_ids Collection~UUID~) Mapping~UUID, MemberAccount~
  }
  class ReviewRosterRepository {
    <<repository，沿用>>
    +effective(task_id UUID) list~RosterRow~
    +counts(task_id UUID) RosterCounts
  }
  class PublicationFacts {
    <<純資料，修改>>
    +reviewers int
    +arbiters int
    +arbiter_listed bool
    +unselected_reviewers int
  }
  class TaskPublicationOptionData {
    <<schema，修改>>
    +unselected_reviewer_count int
  }
  class TaskSettingsService {
    <<service，不改>>
  }
  get_task_overview --> TaskOverviewService
  create_task_publication --> TaskPublicationService
  TaskOverviewService --> PublicationFactsReader
  TaskPublicationService --> PublicationFactsReader
  PublicationFactsReader --> ready_roster
  PublicationFactsReader --> PublicationFacts
  PublicationFactsReader --> ReviewRosterRepository : effective
  ready_roster --> member_directory
  member_directory --> account_service
  TaskOverviewService --> TaskPublicationOptionData
  TaskSettingsService --> ReviewRosterRepository : counts
```

### 能審核的人：只在一個地方判斷

`backend/app/modules/task/service/ready_roster.py` 的 `ready_reviewers(db, rows)`：收任務裡啟用中的審核員（`ReviewRosterRepository.effective` 的結果，已勾選的在前、照名冊順序），照原順序留下平台帳號 `is_active` 的人。已刪除的帳號 `is_active` 一定是 `False`；查不到帳號的也不留。只讀，不 commit。

`PublicationFactsReader.read` 讀一次 `effective`，不再呼叫 `counts`；前三項從 `ready_reviewers` 的結果算，最後一項從過濾帳號之前的那一份算：

| 欄位                   | 怎麼算                                                           |
| :--------------------- | :--------------------------------------------------------------- |
| `reviewers`            | `selected` 的人數                                                |
| `arbiters`             | `selected` 而且 `arbiter` 的人數；只用來算「不是仲裁者的審核員」 |
| `unselected_reviewers` | 沒有 `selected` 的人數，就是 `{N}`                               |
| `arbiter_listed`       | 過濾之前有沒有 `selected` 而且 `arbiter` 的人，不看平台帳號      |

- **概覽與發布一起改**：兩邊都經過 `PublicationFactsReader.read`。`publication_checks.py` 的條件種類、順序、錯誤碼都不動；`unselected_reviewers` 只是事實，`conditions` 不讀它，所以按鈕能不能按、發布會不會被擋都不受它影響
- **沒有仲裁者的提醒不變**（clarification Q4）：`arbiter_missing` 改讀 `not arbiter_listed`，意思和今天一樣，任務裡沒有啟用中的仲裁者才提醒，平台帳號是什麼狀態都不影響。不能沿用 `arbiters == 0`：`arbiters` 現在會扣掉帳號不能用的人
- **標記員不變**：`annotator_ids` 照舊只看任務裡的成員狀態
- **設定分頁的摘要不變**：`TaskSettingsService` 繼續用 `ReviewRosterRepository.counts`，說的是名冊上有誰，帳號停用的人仍算。它之後是 `counts` 唯一的呼叫者；不要把帳號條件加進 repository
- **`reviewer_shortfall` 不改**：停用與移除成員的試算仍照現有的數法，由 #1327 換成同一個條件
- **#1327 接手的方式**：它規劃的 `ready_roster(db, task_id)` 就是 `effective` 經過 `ready_reviewers` 再取 `selected`，加在同一個檔案；3.2 裡概覽與發布的那一半本單已做，不再另寫條件

沿用 `task` 讀帳號的既定入口 `member_directory`，不新增 `ignore_imports`，不直接碰 `users`（ADR-003 D12）。搜過 `rosters`、`member_directory`、`member_reads`：沒有現成的「帳號也可用」條件。

### 句數與效能

| 讀取               | 現在          | 之後                                    |
| :----------------- | :------------ | :-------------------------------------- |
| 名冊               | `counts` 1 句 | `effective` 1 句                        |
| 平台帳號（以主鍵） | 無            | 每 100 位審核員 1 句；一位都沒有時 0 句 |

- 有審核員的任務多 1 句，不隨資料筆數或回合數增加。只有專案負責人在草稿與等待 IAA 確認讀概覽，以及發布時才會多；其他情況不讀名冊
- 既有的句數測試要跟著加 1：`test_task_overview.py` 的草稿 7 → 8、等待確認 6 → 7；`test_task_publication_volume.py` 的 `FIXED` 三個數各加 1。其他狀態不變，變了就是讀錯地方
- `test_publication_facts.py` 裡標記員帳號停用仍算的斷言不改

### 交易與失敗

- 概覽：兩句都在原本的 `read_snapshot` 裡，成員與帳號是同一個時間點
- 發布：在鎖住任務之後讀，一次讀完就用到底。停用平台帳號不鎖任務，所以在這一句之後才停用的人，這次照算；下一次讀就不算，不為此加鎖
- 讀取出錯原樣往上。發布整筆 rollback、什麼都不寫；不把讀不到帳號當成「不能審核」

## 關鍵情境

### Scenario: 不能審核的人不算進人數

03-03-S461；S460 的 (2) 到 (4) 與 S462 走同一條路，只有數字不同。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission
  participant Router as get_task_overview
  participant S as TaskOverviewService
  participant F as PublicationFactsReader
  participant R as ready_reviewers
  participant DB
  Client->>Auth: GET /api/v1/tasks/{taskId}/task-overview
  alt 未登入
    Auth-->>Client: 401
  else 沒有生效的任務角色
    Auth-->>Client: 404
  else 只有標記員角色
    Auth-->>Client: 403
  else 通過
    Auth->>Router: AccessGrant（含任務角色）
    Router->>S: get(grant, locale)
    Note over S,DB: read_snapshot
    S->>F: read(task, cycle)
    F->>DB: 任務裡啟用中的審核員與名冊（effective）
    F->>R: ready_reviewers(db, rows)
    R->>DB: 他們的平台帳號（member_directory）
    R-->>F: 帳號可用的人
    F-->>S: reviewers、arbiters、unselected_reviewers、arbiter_listed
    S-->>Router: publications[] 帶條件與 unselectedReviewerCount
    Router-->>Client: 200
  end
```

### Scenario: 帳號已停用的審核員不算在發布檢查裡

03-03-S423。這裡做出行為並附後端測試，驗收留在 #1327。

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_publication
  participant S as TaskPublicationService
  participant F as PublicationFactsReader
  participant R as ready_reviewers
  participant DB
  Client->>Router: POST /api/v1/tasks/{taskId}/task-publications
  Router->>S: publish(grant, key, request)
  S->>DB: 鎖住任務，確認狀態與回合
  S->>F: read(task, cycle)
  F->>DB: 啟用中的審核員與名冊（effective）
  F->>R: ready_reviewers(db, rows)
  R->>DB: 他們的平台帳號
  R-->>F: 帳號可用的人
  F-->>S: 事實
  alt 剩下的人都是仲裁者，或沒有人
    S->>DB: rollback
    S-->>Router: TaskPublicationInvalidError
    Router-->>Client: 400，代碼照舊，不提帳號
  else 條件都滿足
    S->>DB: 寫入並 commit
    Router-->>Client: 201
  end
```

### Scenario: 審核員看不到前往連結

03-03-S466。

```mermaid
sequenceDiagram
  participant Client as 只有審核員角色的人
  participant Router as get_task_overview
  participant S as TaskOverviewService
  participant DB
  Client->>Router: GET /api/v1/tasks/{taskId}/task-overview
  Router->>S: get(grant, locale)
  Note over S: 任務角色沒有 project_leader，不讀名冊與帳號
  S->>DB: 任務、回合、資料集筆數
  S-->>Router: publications 與 progress 都是 null
  Router-->>Client: 200，沒有條件，也沒有新的人數
```

## 前端：資料與元件交會的地方

版面、文字與焦點由 `ui-design.md` 定；這裡只定誰從哪裡拿什麼。

| 地方                                                  | 要做的                                                                                                                                                                                                                                                                                                                          |
| :---------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `next-step-conditions.ts`、`completion-conditions.ts` | 依條件的鍵與任務狀態決定連到哪裡，不看任務類型。`conditions` 裡 `reviewers` 沒滿足而且 `unselectedReviewerCount` 大於 0：草稿換成 `{N}` 位的說明、連到審核設定；等待 IAA 確認多一句、連到成員管理                                                                                                                               |
| `reviewerGap`                                         | 不改。發布被擋下的通知也用它，通知的文字維持原樣（Q3）；新的說明加在卡片自己的那一層                                                                                                                                                                                                                                            |
| `condition-list.tsx` 的 `ConditionItem`               | 多一個可省略的連結欄位，和 `action` 並列，畫在帶 `id` 的文字之外；停用按鈕的原因因此聽不到連結名稱。等待 IAA 確認多的那一句屬於目前值，留在文字裡                                                                                                                                                                               |
| `use-task-detail-params.ts`                           | `selectTab`、`tabHref` 多一個可省略的設定區塊參數，一次寫好 `tab` 與 `section`，只留一筆瀏覽歷史；`basic` 不寫 `section`。寫 `section` 的規則沿用 `use-settings-section.ts` 的 `withSection`，不另寫一份                                                                                                                        |
| `task-detail-view.tsx`                                | 現有的 `openMembers` 改成通用的「打開某個分頁與區塊」，照樣先經 `guardLeave` 再切換；它會丟掉沒改過的編輯，所以區塊停在檢視狀態。概覽與審核設定共用它                                                                                                                                                                           |
| `visible-tabs.ts`                                     | 新增「還沒開放的分頁」清單（`annotation-progress`、`annotation-results`、`work-log`）與查詢函式。`TabContent` 先查它才畫「這個分頁尚未開放」，其餘分支用型別檢查保證每個開放的分頁都有內容；標記進度的連結也查它。#1258 拿掉 `annotation-progress` 那一項，五種連結就一起出現（Q5）。是否開放以參數傳進條件函式，測試才能驗兩種 |

「審核員沒有滿足」只看 `conditions`，前端不自己從人數推算能不能發布。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

還沒改，由 `tasks.md` 2.2 在同一個 PR 改好。前端的 `frontend-routes.mdx` 見 `ui-design.md`。

| 節                        | 異動                  | 摘要                                                                                                                                                       |
| :------------------------ | :-------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §03-03 發布試標與正式標記 | 分層表、Class Diagram | 加上 `service/ready_roster.py`；「人數只看任務的成員狀態、不看平台帳號」改成只有標記員如此，審核員的兩項人數另要平台帳號可用；沒有仲裁者的提醒不看平台帳號 |
| §決策紀錄                 | 加一列                | 這次的依據與異動                                                                                                                                           |

`task-publication` 的既有需求寫「以當下的成員狀態檢查三件事」，要在本 change 的規格差異裡改。#1327 的規劃也改同一條，它動工前要以本單合併後的條文為底重寫。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動。

## 權限檢查點

| 檢查點                                 | 做什麼                                                                                           |
| :------------------------------------- | :----------------------------------------------------------------------------------------------- |
| `require_permission(task.detail.view)` | 不變：沒有任務角色 404，只有標記員角色 403                                                       |
| `TaskOverviewService`                  | 不變：任務角色含專案負責人才讀名冊與帳號、才給 `publications`；其他人是 `null`，新的人數跟著沒有 |
| 發布的 `TASK_LEADER_ONLY`              | 不變                                                                                             |

- 連結只是網址，不給任何權限；目的地各自再檢查
- 回應只有彙總的人數，不帶姓名、帳號、帳號狀態，也不說少掉的是誰。log 與 `400` 的 `errors` 照舊不帶人數
- 測試集答案：這次讀的只有成員、名冊與帳號，不碰資料集內容；標記員到不了這個端點。沒有新的外露面
