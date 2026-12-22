# System Design

本文件是 change `annotation-workspace-open`（issue #1279）的後端設計，脈絡基準是同目錄的 `system-analysis.md`。規格以 `origin/docs/spec-workspace-open`（#1281，`23ba928d`，還沒合併）的 04-02、04-01、07-02、07-03 為準，本單 52 條：分析列的 47 條，加上 04-02-S374 到 S377、07-02-S86，另有 S378 的文字那一半（檔案在 #1280）。這是預先規劃，還沒有程式；欄位與錯誤的全文在 `api-contract.md`。

用詞沿用 #773 的 `system-design.md`：**名額**是 `task_annotation_assignment` 的一列；**自己那一份**是登入者在一次執行裡受派、沒有被排除的名額；**執行**是一次發布（`task_run`）；**佇列位置**是那一筆在自己那一份裡排第幾，從 1 起算，和整張清單的列號（`list_position`）不同。

本單排在 #773 之後。#1258、#774 先後都可以，見[§誰先合併](#誰先合併)。

## 決定

| #   | 決定                                                                                                      | 沒選的做法                                | 這樣做的代價                                                                                                                         |
| :-- | :-------------------------------------------------------------------------------------------------------- | :---------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| W1  | 三個讀取：外框一次、左欄一頁一頁、題目一筆一筆                                                            | 一個回應裝全部                            | 進來時要兩輪請求（外框，再同時讀題目與那一頁左欄）。裝成一個的話，2,000 筆的摘要與題目每換一筆都要重送                               |
| W2  | 讀不讀得到用 #773 的 `require_acting_permission`，但這一頁的對照表**只有標記員**；審核員在 #1228 前 `404` | 照 #773 給審核員 `200` 與 `null`          | #1228 要把審核員加進來。換到工作區沒有「看得到外框、沒有內容」的中間狀態                                                             |
| W3  | 網址那一筆不是自己的時，由**外框**換成自己的第一筆，並回實際用的那一筆                                    | 前端收到 `404` 再自己找第一筆             | 外框多一個選填參數。換到「不存在、別人的、別的回合、格式不對」只有一條路，結果一定相同                                               |
| W4  | 讀一筆題目只查那一個名額是不是自己的，**不算位置**                                                        | 題目的回應帶位置、總筆數、上一筆與下一筆  | 位置只從外框與左欄來。換到每次換筆的查詢量和自己那一份多大無關：20 萬筆的任務在 SQLite 上少掃一次整份清單                            |
| W5  | 題目的每一欄給成文字：`name`、`role`、`format`、`text` 四項，永遠都在                                     | 給原本的 JSON 值                          | #778、#779 要畫對話串與配對時再加自己的欄位。換到數字不會在瀏覽器裡失真，每一筆的形狀也固定                                          |
| W6  | 對話串欄位裡的每一則，只給任務設定點名的子欄位                                                            | 整個物件照給                              | 沒有點名的子欄位在畫面上看不到。它們沒有用途，和「可公開但沒有用途的欄位不顯示」是同一條（O2）                                       |
| W7  | 左欄的摘要截到 1,000 個碼位加「…」，和 #1258 的兩個端點用同一個常數                                       | 不截                                      | 左欄看不到超長文字的後段，全文在中欄。不截的話一頁最多 100 MB（O3）                                                                  |
| W8  | 欄位的順序另外存成清單 `field_order[]`，放在同一份設定裡                                                  | 靠 `field_role_map{}` 的鍵順序            | 設定多一個鍵，不改表。PostgreSQL 的 `jsonb` 不保留鍵的順序，配對任務的兩段會對調、「第一個輸入欄位」也會變，見[§欄位順序](#欄位順序) |
| W9  | 覆蓋率用既有的 `critical-coverage.json` 與 CI 的 `coverage` job，加第三項「答案隔離」                     | 另寫一支檢查；或在 pytest 設 `fail_under` | 那支腳本寫死「恰好兩項」，要連它的測試與主規格一起改                                                                                 |

放在 `task` 模組，理由同 #773 §放在哪個模組：讀的是成員資格、執行、名額與標記紀錄，全部是 `task` 的表。

## 分層與類別

除了標明的檔案，都在 `backend/app/modules/task/`。

| 層         | 檔案                                                                                                     | 狀態         | 做什麼                                                                                                  |
| :--------- | :------------------------------------------------------------------------------------------------------- | :----------- | :------------------------------------------------------------------------------------------------------ |
| Router     | `router/annotation_workspace.py`                                                                         | 新增         | 三個端點                                                                                                |
| Router     | `router/common.py`                                                                                       | 修改         | `WORKSPACE_GRANT`：只有標記員對 `annotation.annotate`。和 #773 的 `ACTING_GRANT` 分開，#1228 再加審核員 |
| Schemas    | `schemas/annotation_workspace.py`                                                                        | 新增         | 明列欄位，見[§瀏覽器收到什麼](#瀏覽器收到什麼)                                                          |
| Service    | `service/annotation_workspace.py`                                                                        | 新增         | `AnnotationWorkspaceService`：外框、左欄的一頁、一筆題目                                                |
| Service    | `service/item_texts.py`（#1258）                                                                         | 修改         | `ItemTextReader` 加 `queue_summaries` 與 `content`；仍是唯一呼叫 `dataset` 讀內容的地方                 |
| Service    | `service/annotator_work.py`（#773）                                                                      | 修改         | `AnnotatorWork` 加 `submitted_count`，取自同一組筆數                                                    |
| 純函式     | `item_summary.py`（#1258）                                                                               | 修改         | 對話串的則數與發言者人數（規格 04-01 第 36 條）；`allow_id` 參數                                        |
| 純函式     | `item_fields.py`                                                                                         | 新增         | 哪些欄位可以給、依什麼順序、值怎麼變成文字。不讀資料庫                                                  |
| 純函式     | `task_settings_rules.py`、`service/task_create_payload.py`                                               | 修改         | 寫入與讀出 `field_order[]`                                                                              |
| Repository | `repository/annotator_share.py`（#773）                                                                  | 修改         | 加 `position_of`、`first_item`、`holds`；都以自己的資格為條件                                           |
| Repository | `repository/annotation_workspace.py`                                                                     | 新增         | 那一次執行釘住的版本裡，標記員那一組的文字。**只選那一欄**                                              |
| 沿用 #773  | `core/authz_acting.py`、`TaskPublishedCondition`、`AnnotationTaskRepository.find`、`AnnotatorWorkReader` | 不改（除上） | 作用角色、從沒發布過、看哪一次執行與哪一份凍結的設定、自己的筆數                                        |
| 沿用 #1258 | `dataset` 的 `service/public_values.py`；`repository/slot_states.py`                                     | 不改         | 只回點名的公開欄位；名額的狀態                                                                          |
| 沿用       | `OutputTypeCatalog`、`read_snapshot`、`Clock`                                                            | 不改         | 輸出類型的名稱、一致的讀取、現在幾點                                                                    |

**新增前搜過什麼**：`task` 現在讀標記說明的只有 `repository/sections.py` 與 `getTaskGuidelineAttachment`，前者把兩組與檔案清單一起讀出來，後者由網址指定版本與組別，都不能給標記員用；沒有把題目的值變成文字的函式（#1258 只產生摘要）。`app/core/` 不加東西。

```mermaid
classDiagram
  direction LR
  class get_annotation_workspace {
    <<router>>
  }
  class list_annotation_workspace_items {
    <<router>>
  }
  class get_annotation_workspace_item {
    <<router>>
  }
  class require_acting_permission {
    <<core 依賴，沿用 #773>>
  }
  class AnnotationWorkspaceService {
    <<service，新增>>
    +open(grant AccessGrant, run_type RunType, wanted str | None, locale str) AnnotationWorkspaceData
    +items(grant AccessGrant, run_type RunType, limit int, offset int, locale str) PaginatedResponse~AnnotationWorkspaceItemData~
    +item(grant AccessGrant, run_type RunType, item_id str) AnnotationWorkspaceItemContentData
  }
  class ItemTextReader {
    <<service，沿用 #1258，加兩個方法>>
    +queue_summaries(config StoredSettings, item_ids Sequence~UUID~, locale str) Mapping~UUID, ItemSummary~
    +content(config StoredSettings, item_id UUID) tuple~ItemField~
  }
  class item_fields {
    <<純函式，新增>>
    +content_columns(config StoredSettings) tuple~ContentColumn~
    +item_field(column ContentColumn, value object) ItemField
  }
  class item_summary {
    <<純函式，沿用 #1258>>
    +summarise(config StoredSettings, values Mapping~str, object~, locale str, *, allow_id bool) ItemSummary
  }
  class AnnotatorWorkReader {
    <<service，沿用 #773>>
    +read(shares Collection~ShareKey~, *, now datetime) Mapping~ShareKey, AnnotatorWork~
  }
  class AnnotationTaskRepository {
    <<repository，沿用 #773>>
    +find(task_id UUID, user_id UUID, role TaskRole, run_type RunType) AnnotationTaskRow | None
  }
  class AnnotatorShareRepository {
    <<repository，沿用 #773，加三個方法>>
    +page(share ShareKey, status AnnotationItemStatus | None, limit int, offset int) list~ShareItemRow~
    +position_of(share ShareKey, item_id UUID) int | None
    +first_item(share ShareKey) UUID | None
    +holds(share ShareKey, item_id UUID) bool
  }
  class AnnotationWorkspaceRepository {
    <<repository，新增>>
    +annotator_guideline(run_id UUID) str
  }
  class public_values {
    <<dataset service，沿用 #1258>>
    +public_values(db AsyncSession, item_ids Sequence~UUID~, columns Sequence~str~) Mapping~UUID, Mapping~
  }
  class ItemField {
    <<value object>>
    +name str
    +role FieldRole
    +format ItemFieldFormat
    +text str
  }
  class ItemSummary {
    <<value object>>
    +text str | None
    +turn_count int | None
    +speaker_count int | None
  }
  class TaskGuidelineVersion {
    <<model>>
    +id UUID
    +annotator_guideline_text str
  }
  class TaskAnnotationAssignment {
    <<model>>
    +task_run_id UUID
    +dataset_item_id UUID
    +assignee_membership_id UUID | None
  }
  get_annotation_workspace --> require_acting_permission
  list_annotation_workspace_items --> require_acting_permission
  get_annotation_workspace_item --> require_acting_permission
  get_annotation_workspace --> AnnotationWorkspaceService
  list_annotation_workspace_items --> AnnotationWorkspaceService
  get_annotation_workspace_item --> AnnotationWorkspaceService
  AnnotationWorkspaceService --> AnnotationTaskRepository
  AnnotationWorkspaceService --> AnnotatorWorkReader : 筆數
  AnnotationWorkspaceService --> AnnotatorShareRepository
  AnnotationWorkspaceService --> AnnotationWorkspaceRepository
  AnnotationWorkspaceService --> ItemTextReader
  ItemTextReader --> public_values
  ItemTextReader ..> item_fields
  ItemTextReader ..> item_summary
  item_fields ..> ItemField
  item_summary ..> ItemSummary
  AnnotationWorkspaceRepository --> TaskGuidelineVersion
  AnnotatorShareRepository --> TaskAnnotationAssignment
```

`ignore_imports` 只用 #1258 登記的那一條 `app.modules.task.service.item_texts -> app.modules.dataset.service`，不另加。

## 誰進得來

順序、`404` 與 `403` 的分法照 #773 的 §作用角色，不重寫。這一頁不同的只有兩點：作用角色只認標記員；快照裡再確認一次之後，才決定是哪一次執行。

| 情況                                                      | 外框                                                     | 左欄、題目       | 使用者最後在哪                                                       |
| :-------------------------------------------------------- | :------------------------------------------------------- | :--------------- | :------------------------------------------------------------------- |
| 任務不存在、已封存、從沒發布過、沒有標記員身分            | `404`，除了追蹤編號逐字相同                              | `404`            | 剛進來：清單，由清單說找不到。已經開著：留在原地，「找不到這個任務」 |
| 作用角色是審核員（#1228 之前）、`project_leader` 或其他值 | `404`，同上                                              | `404`            | 清單，保留原本的角色。前端已先把不認得的值換成標記員                 |
| 有標記員身分、任務發布過，平台關掉那一格                  | `403`                                                    | `403`            | 無權限的畫面，同清單                                                 |
| 同時是專案負責人或審核員                                  | 只看標記員那一個角色，和只當標記員的人逐字相同           | 同左             | —                                                                    |
| 退回草稿、還沒開始的正式標記、沒有分到                    | `200`：`itemCount` 0、`currentItem` `null`、指引是空字串 | 空的一頁；`404`  | 清單，由清單顯示空的狀態                                             |
| 那一筆不存在、是別人的、是別的回合的、被排除、格式不對    | `200`：`currentItem` 是自己的第一筆                      | 題目 `404`       | 自己的第一筆，網址改成它，不說原因                                   |
| 試標已結束、任務已完成                                    | 照常：仍是那一份                                         | 照常             | 讀得到；能不能寫由 #779 決定                                         |
| 發布了新的試標回合                                        | 新回合的那一份                                           | 舊的那一筆 `404` | 新回合的第一筆                                                       |
| 網址帶 `annotator_id`、`reviewer_id`                      | 契約沒有這兩個參數                                       | 同左             | 內容不變；網址原樣保留                                               |

- **題目回 `404` 時前端不猜原因**，再讀一次外框：外框也 `404` 就是失去角色或任務看不到了；`itemCount` 是 0 就回清單；否則換到 `currentItem`。所以「看不到任務」與「不是自己的那一筆」在題目這個端點上是同一個回應
- 每個請求都重新授權並在快照裡確認；沒有任何東西記在伺服器上，所以角色被移除後，下一個請求就拿不到
- 讀取不寫任何東西，也不記「他打開了這一筆」。#779 的起算時間不得以這三個讀取為準，因為前端會預先讀下一筆

## 瀏覽器收到什麼

這三張表是測試的依據，全文在 `api-contract.md`。沒列的欄位不得出現。路徑前綴都是 `/api/v1/tasks/{taskId}/acting-roles/{actingRole}`，`runType` 必填。

### `getAnnotationWorkspace`：`GET …/annotation-workspace`

選填 `datasetItemId`：網址帶的那一筆，當字串收；轉不成識別碼和不是自己的走同一條路，不回 `422`。

| 欄位             | 型別                                | 來源                                                                                                 |
| :--------------- | :---------------------------------- | :--------------------------------------------------------------------------------------------------- |
| `taskName`       | string                              | `task.name`                                                                                          |
| `outputTypes`    | `OutputTypeOption[]`（既有）        | 那一輪凍結的 `outputs[]`，依設定的順序；名稱依請求語言。空的就是空陣列（04-02-S05）                  |
| `itemCount`      | integer                             | 自己那一份的筆數，取自 `AnnotatorWorkReader`，和清單那一頁同一個來源（04-02-S70）。沒有是 0          |
| `submittedCount` | integer                             | 同一組筆數裡已提交的                                                                                 |
| `guidelineText`  | string                              | 那一次執行釘住的版本，標記員那一組的說明內容；沒有填、或自己一筆都沒有，都是空字串。最多 10,000 個字 |
| `currentItem`    | `{ datasetItemId, position }`，可空 | 實際要開的那一筆與它的佇列位置                                                                       |

### `listAnnotationWorkspaceItems`：`GET …/annotation-workspace-items`

分頁照 A3，`limit` 上限 100；依清單順序，沒有篩選與排序。

| 欄位            | 型別                                      | 來源                                                                                                                            |
| :-------------- | :---------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| `datasetItemId` | string（UUID）                            | 網址的 `sample_id`，不顯示                                                                                                      |
| `position`      | integer                                   | 佇列位置，就是 `offset` 加這一頁的第幾列；**不給列號**                                                                          |
| `status`        | `"submitted"` \| `"saved"` \| `"pending"` | 和 #773 同一個運算式；字面由前端寫「待標記」                                                                                    |
| `summary`       | string，可空                              | 規格 04-01 第 26–29、34 條，讀凍結的設定；取不到文字、或清單標題指定的是 `id`，都是 `null`，前端顯示佇列位置。最多 1,000 個碼位 |
| `turnCount`     | integer，可空                             | 摘要取自對話串時的則數                                                                                                          |
| `speakerCount`  | integer，可空                             | 再加上設定點名了發言者、而且至少一位時的人數                                                                                    |

### `getAnnotationWorkspaceItem`：`GET …/annotation-workspace-items/{datasetItemId}`

| 欄位              | 型別                      | 來源                                                                                   |
| :---------------- | :------------------------ | :------------------------------------------------------------------------------------- |
| `datasetItemId`   | string（UUID）            | 同路徑                                                                                 |
| `fields[].name`   | string                    | 欄位名稱：凍結的設定裡用途是輸入或背景參考的那幾個，依設定的順序，每一筆都是同樣的幾項 |
| `fields[].role`   | `"input"` \| `"evidence"` | 用途                                                                                   |
| `fields[].format` | `"text"` \| `"json"`      | 字串、數字、布林與沒有值是 `text`；清單與物件是 `json`                                 |
| `fields[].text`   | string                    | 全文，不截。沒有值、`null`、那個檔案沒有這一欄，都是空字串                             |

`currentItem` 與左欄的狀態、位置不在這裡重複，題目只有一個來源。

### 值怎麼變成文字

`item_fields.py` 一個函式，`text` 與 `json` 的分法看值的形狀，不看任務或輸出類型的名稱（Hard Rule 5）。

| 值                   | `text`                                                                                                                             |
| :------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| 字串                 | 原樣，不修剪、不改換行                                                                                                             |
| 數字、布林           | 檔案裡寫的樣子；`true`、`false`                                                                                                    |
| 清單、物件           | JSON 文字，縮排兩格，非 ASCII 字元不跳脫，鍵依檔案的順序                                                                           |
| 設定點名的對話串欄位 | 清單裡是物件的每一則，只留設定點名的子欄位（文字、發言者、識別碼、回覆對象），其他形狀照上一列                                     |
| 單獨的代理字元       | 每一個換成 `U+FFFD`。它不能寫進 UTF-8，不換的話整個回應會失敗；一個換一個，碼位位置不變。#779 比對圈選的文字時要用同一個函式的結果 |

- **數字要保留檔案的寫法**：`public_values` 以一般的方式解析 JSON 時，`1.10` 會變 `1.1`，過大的數會變成不是 JSON 的值，幾千位的整數會解析失敗。`public_values` 要用 `parse_int`、`parse_float` 把數字留成文字型別，見[§和其他規劃的出入](#和其他規劃的出入) C2
- 內容是研究資料，不改寫、不清理；前端一律當純文字顯示，不當網頁標記

### 欄位順序

規格要「依欄位用途的宣告順序」（04-01 第 26 條），配對任務的項目名稱也是照輸入欄位的順序對上去的。設定現在把欄位與用途存成一個物件，而 PostgreSQL 的 `jsonb` 會依鍵的長度與位元組重排，SQLite 不會：同一個任務在兩種資料庫的順序不同，配對的兩個小標可能對到另一段。

- `build_config_payload`（建立與每一種儲存都經過它）多寫 `field_order[]`：有用途的欄位名稱，照建立時送來的順序。儲存基本資料不能加新欄位，所以沿用原本的順序，不看請求裡鍵的順序
- `StoredSettings.field_roles` 依 `field_order[]` 排；舊的設定沒有這個鍵時照物件的順序，不補寫，因為設定版本不可變
- 摘要的「第一個輸入欄位」（#1258）、題目的欄位（本單）、配對的兩段（#778）都經過 `field_roles`，改一處就全部一致
- 兩種資料庫的整合測試用一組「照長度排會對調」的欄位名稱驗

### 不提供的，怎麼成立

| 不提供                                     | 怎麼成立                                                                                                                                                                                                      |
| :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 標準答案、切分、測試集標記、受保護的值     | 內容只經 `public_values`，它只讀 `dataset_item`；受保護的半邊有自己的 model，只有一個 repository 能 import（#1199 的契約）                                                                                    |
| 受保護欄位的名稱                           | 欄位名稱只取自設定。建立與換檔案時，有用途的欄位在每個檔案都要可公開；儲存基本資料只能用原本有用途的欄位。讀取時不再查一次分類，由測試逐一走過每一種寫入設定的方式                                            |
| 用途是輸出的欄位、可公開但沒有用途的欄位   | `content_columns` 只列輸入與背景參考，`public_values` 只回點名的，所以連讀都不會讀                                                                                                                            |
| 資料原本的 `id`                            | `queue_summaries` 不呼叫判斷 `id` 的函式。`allow_id=False` 時，清單標題指定 `id` 就直接回 `null`，不去讀它，也不改取別的欄位（Q62、04-02-S377）。前端看到 `null` 顯示佇列位置。`id` 被指定成題目的欄位時見 O1 |
| 整份設定、其中的筆數與抽樣                 | 回應只由上面三張表的來源組成，schema 沒有收設定的欄位；設定多一個鍵，回應不變                                                                                                                                 |
| 審核員那一組、其他版本、檔案               | `annotator_guideline` 只選一欄，由那一次執行的 `guideline_version_id` 決定；沒有版本或組別的參數。檔案清單不讀，也不說有                                                                                      |
| 別人的列、筆數、進度、姓名；整個階段的筆數 | 每一句都以自己的資格為條件，沒有整次執行的合計；不呼叫 #1258 的六個端點、`AnswerReader` 或 `RunProgressReader`                                                                                                |
| 列號、來源順序、檔名、耗時、作答內容       | 不選這些欄位；自己的作答也不在這裡，由 #779 加                                                                                                                                                                |
| 遮蔽的記號                                 | 沒有這類欄位。空字串就是空字串，三種沒有值的情況不分                                                                                                                                                          |

## 左欄、換筆與預先讀

自己那一份可能有 2,000 筆，上限是 20 萬筆；一筆紀錄最多 1 MB（#1199 的 `MAX_RECORD_BYTES`），不是好幾 MB。

| 時機     | 讀什麼                                                                                           |
| :------- | :----------------------------------------------------------------------------------------------- |
| 進來     | 外框帶網址那一筆；網址的值像識別碼時，題目可以同時先讀。外框回來後讀 `position` 所在的那一頁左欄 |
| 換筆     | 只讀那一筆題目。**外框不因為換筆重讀**，網址變了也一樣，所以它的快取鍵不含 `datasetItemId`       |
| 顯示之後 | 往同一個方向預先讀**一筆**；左欄靠近那一頁的邊緣時預先讀下一頁                                   |
| 切回頁籤 | 外框（帶目前那一筆）、看得到的那幾頁左欄與目前的題目一起重讀                                     |

- **順序**：上一筆、下一筆只從左欄的列來，按鈕、快捷鍵與左欄用同一個來源。題目以識別碼當鍵，畫面只畫目前那一筆的鍵，所以先問的後到也不會蓋掉後問的。連續按時，跳過的那幾筆的請求取消
- **預先讀的只用來先畫**：換到那一筆時一定再讀一次。這一次是 `404` 就把剛畫的拿掉、再讀外框（04-02-S376），所以失去角色之後，最多只看得到失去之前就已經送達的那一筆，而且只有一瞬間
- **對得起來**：左欄在 `currentItem.position` 那一列必須是 `currentItem`；不是就代表中間換了回合或作業有異動，整組從外框重讀一次
- 一頁左欄建議 50 列。快取只留目前、前一筆與預先讀的那一筆題目，免得幾百筆大文字留在記憶體；失去角色時全部清掉
- 回應是既有的 `Cache-Control: private, no-store`，沒有 `ETag`

### 查詢數與資料量

授權之後的句數固定，和自己那一份多大無關，測試鎖住。每個端點都在一個 `read_snapshot` 裡；組文字在快照結束之後做，免得在 SQLite 上多擋住別人的寫入。

| 端點     | 句數                                                                                    | 隨什麼變大                         |
| :------- | :-------------------------------------------------------------------------------------- | :--------------------------------- |
| 外框     | 4：任務與執行、筆數、位置、指引。要換成第一筆時多一句；沒有執行時 1 句，沒有分到時 2 句 | 掃描量隨那次執行的名額數           |
| 左欄一頁 | 3 句（任務與執行、筆數、這一頁）加內容，內容每 20 筆一句：`limit` 50 是 3 句            | 同上；內容隨這一頁的大小           |
| 一筆題目 | 3：任務與執行、名額是不是自己的、內容                                                   | **不隨筆數**：走名額的唯一鍵與主鍵 |

- 不加索引。外框與左欄用到的和 #773 的卡片、清單相同，它量過 20 萬筆在 SQLite 約 0.2 到 3.6 秒；`position_of` 是同一種掃描
- **上限與量法**沿用 #1258 的 Q2（PostgreSQL 5 秒、SQLite 10 秒，閒置的 1 GB、2 CPU 容器，量整個請求）：200,000 與 600,000 個名額兩種大小，左欄量第一頁與最後一頁；另量 1 MB 的一筆題目、一頁 50 筆都是 1 MB 的左欄，並記回應的大小。超過就停下來回報。這是量測紀錄，不寫成有時限的測試
- 兩種資料庫的差別：`jsonb` 的鍵順序（已由 `field_order[]` 解決）；`dataset_item.public_payload` 是 `json`，兩邊都保留檔案的順序；`U+0000` 在 Python 挑欄位時沒有問題（#1258 的 P7）

## 關鍵情境

共同的前段：沒登入 `401`。以下從登入之後畫起。快速繼續開哪一筆（04-01-S37 到 S39、S213）的推導在 #773，這裡只收到那一筆。

### Scenario: 網址帶的那一筆就是作用中的那一筆

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_acting_permission
  participant S as AnnotationWorkspaceService
  participant W as AnnotatorWorkReader
  participant R as Repository
  participant DB
  Client->>Auth: GET …/annotation-workspace?runType=official_run&datasetItemId=…
  Auth->>DB: 生效的角色有標記員嗎、annotation.annotate 的格、發布過沒有
  Auth->>S: open(grant, official_run, 那一筆, locale)
  S->>R: read_snapshot 開始；find(…)
  R->>DB: 任務、資格、哪一次執行、那一輪凍結的設定
  S->>W: read({資格, 執行}, now)
  W->>DB: 自己的筆數，依狀態
  S->>R: position_of(自己那一份, 那一筆)
  R->>DB: 自己的、沒排除的，排到那一筆為止有幾筆
  S->>R: annotator_guideline(執行)
  R->>DB: 釘住的版本，只選標記員那一組的文字
  S-->>Client: 200：currentItem 是網址那一筆與它的位置
```

### Scenario: 查不到那一筆時網址正規化

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWorkspaceService
  participant R as Repository
  participant DB
  Client->>S: GET …/annotation-workspace?runType=dry_run&datasetItemId=…（授權已通過）
  alt 轉不成識別碼
    S->>S: 當成沒有這一筆
  else 是識別碼
    S->>R: position_of(自己那一份, 那一筆)
    R->>DB: 不存在、別人的、別的回合、被排除
    R-->>S: None，四種相同
  end
  S->>R: first_item(自己那一份)
  R->>DB: 清單順序最前面的一筆
  S-->>Client: 200：currentItem 是第一筆、位置 1；沒有原因的欄位
```

### Scenario: 任務設定查不到就不給進

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_acting_permission
  participant S as AnnotationWorkspaceService
  participant DB
  Client->>Auth: GET …/annotation-workspace
  Auth->>DB: 生效的角色、發布過沒有
  alt 不存在、已封存、從沒發布過、不是標記員、作用角色是審核員
    Auth-->>Client: 404 NOT_FOUND（除了追蹤編號，逐字相同）
  else 那一格關掉
    Auth-->>Client: 403 PERMISSION_DENIED
  end
  Auth->>S: AccessGrant
  S->>DB: 快照裡再確認一次資格與任務
  opt 這時已經沒有資格，或任務被封存
    S-->>Client: 404 NOT_FOUND
  end
```

### Scenario: 開著時失去角色就顯示找不到

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_acting_permission
  participant DB
  Note over Client: 工作區已經開著；標記員角色剛被移除，審核員角色還在
  Client->>Auth: GET …/acting-roles/annotator/annotation-workspace-items/{下一筆}
  Auth->>DB: 登入者在這個任務現在的角色：reviewer
  Note over Auth: 不換成他還有的角色，也不讀矩陣
  Auth-->>Client: 404 NOT_FOUND
  Client->>Auth: GET …/acting-roles/annotator/annotation-workspace
  Auth-->>Client: 404 NOT_FOUND（所以是看不到任務，不是那一筆改派）
```

切回頁籤時（07-02-S86）先重讀外框，結果相同。

### Scenario: 自己一筆都沒有就導回清單

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWorkspaceService
  participant W as AnnotatorWorkReader
  participant DB
  Client->>S: GET …/annotation-workspace?runType=dry_run&datasetItemId=…（別人的那一筆；授權已通過）
  S->>DB: read_snapshot：任務、資格、哪一次執行
  S->>W: read({資格, 執行}, now)
  W->>DB: 只數自己的名額
  W-->>S: 0
  Note over S: 不查那一筆、不讀指引，也不讀整個回合的筆數
  S-->>Client: 200：itemCount 0、currentItem null、guidelineText 空字串
```

### Scenario: 標記員的摘要不顯示 id

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWorkspaceService
  participant T as ItemTextReader
  participant DB
  Client->>S: GET …/annotation-workspace-items（授權已通過）
  S->>T: queue_summaries(凍結的設定, 這一頁, locale)
  alt 清單標題指定的是 id
    T-->>S: 每一筆都是 null，不讀內容
  else 用途是輸入的欄位都產不出文字
    T->>DB: 只點名輸入的欄位
    T-->>S: null，不退回 id 或列號
  end
  S-->>Client: 200：position 3、summary null
```

### Scenario: 列的三態標籤

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWorkspaceService
  participant R as AnnotatorShareRepository
  participant T as ItemTextReader
  participant D as dataset public_values
  participant DB
  Client->>S: GET …/annotation-workspace-items?runType=dry_run&limit=50&offset=0（授權已通過）
  S->>DB: 任務與執行；自己的筆數（total）
  S->>R: page(自己那一份, None, 50, 0)
  R->>DB: 樣本識別碼、狀態，依清單順序
  S->>T: queue_summaries(凍結的設定, 這一頁, locale)
  T->>D: 清單標題與輸入的欄位，每 20 筆一批
  D->>DB: 只讀 dataset_item
  T->>T: 摘要、則數、人數；取不到文字是 null，不退回 id
  S-->>Client: 200：位置、三種狀態、摘要
```

### Scenario: 翻筆同步網址

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_acting_permission
  participant S as AnnotationWorkspaceService
  participant R as Repository
  participant T as ItemTextReader
  participant DB
  Client->>Auth: GET …/annotation-workspace-items/{datasetItemId}?runType=dry_run
  Auth->>DB: 角色、格、發布過沒有
  Auth->>S: item(grant, dry_run, 那一筆)
  S->>R: find(…)
  R->>DB: 任務、資格、哪一次執行、凍結的設定
  S->>R: holds(自己那一份, 那一筆)
  R->>DB: 名額的唯一鍵：是自己的、沒排除
  opt 不是自己的、別的回合、不存在、格式不對
    S-->>Client: 404 NOT_FOUND，和看不到任務相同
  end
  S->>T: content(設定, 那一筆)
  T->>DB: 只點名輸入與背景參考的欄位
  S-->>Client: 200：每個欄位四項
```

### Scenario: 同時是負責人與標記員時看不出測試集

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_acting_permission
  participant S as AnnotationWorkspaceService
  participant T as ItemTextReader
  participant DB
  Client->>Auth: 三個端點，路徑上是 annotator（他也是專案負責人）
  Auth->>DB: 生效的角色有兩個，只檢查標記員那一格
  Auth->>S: AccessGrant：effective_roles 只有標記員
  S->>DB: 只以標記員的資格讀自己的名額
  S->>T: content(設定, 測試集的那一筆)
  Note over T: 沒有任何分支看切分或答案；欄位清單只由設定決定
  T->>DB: dataset_item 的公開部分
  S-->>Client: 200：形狀與別的樣本相同，只差題目本身
```

### Scenario: 網址參數不能建立身分

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_acting_permission
  participant S as AnnotationWorkspaceService
  participant DB
  Note over Client: 網址帶了別人的 annotator_id：前端不送
  Client->>Auth: GET …/annotation-workspace（就算送了多的參數也不讀）
  Auth->>DB: 登入者在這個任務現在的角色
  Auth->>S: AccessGrant
  S->>DB: 資格只由登入者找
  S-->>Client: 200：和沒帶參數時相同
```

## 測試

後端整合測試用真的路由與兩種資料庫；準備資料的工具沿用 #1147、#1258、#773 列的那一套，不另做。

| 驗什麼                     | 怎麼驗                                                                                                                                                                                                                                                                                                                  |
| :------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 兩個資料集逐字相同         | 照 #773 的 §測試怎麼守：固定識別碼與發布的種子，公開內容相同，差別只在受保護的部分（切分、答案、其他受保護的值與欄位名稱）。三個端點、每一筆、每一頁、兩種語言，加 `404` 與 `422`，本文與標頭逐字相同；只先換掉 `taskId`、時間與追蹤編號，不排序                                                                        |
| 同一個任務裡的兩筆         | 公開內容相同、只有一筆是測試集題目：兩個題目的回應除了自己的識別碼逐字相同；左欄兩列除了識別碼與位置相同                                                                                                                                                                                                                |
| 比對真的抓得到             | 反例：把回應改成多一個只有測試集題目才有的鍵、改成依切分排序，上面兩項都必須失敗                                                                                                                                                                                                                                        |
| 位置與摘要                 | 04-02-S16、S377：清單裡排第 7、自己排第 3 的那一筆，回應是 3；`id` 的值帶記號，清單標題指定 `id` 與輸入欄位都沒有文字兩種，三個回應都找不到記號，也沒有 7                                                                                                                                                               |
| 筆數不混用                 | 04-02-S08、S11、S374：整個回合、資料集與自己的筆數三個都不同，回應只有自己的那個                                                                                                                                                                                                                                        |
| 兼任                       | 同一個人先只當標記員讀一次，再加上專案負責人讀一次，三個端點逐字相同（04-02-S313）                                                                                                                                                                                                                                      |
| 掃描全部端點               | #1199 的 `tests/support/leak_calls.py`：三個 `operationId` 加進 `CALLS`，`Target.path` 加 `datasetItemId`（取呼叫的人自己的一筆，沒有就取任何一筆）與 #773 的 `actingRole`。另加 `ANNOTATOR_DOES`：發布之後，兩種標記員呼叫這三個必須成功，不然掃到的只是 `404`。`LEADER_DOES` 不加，因為只當專案負責人的本來就是 `404` |
| 欄位名單                   | 單元測試鎖住三個回應的欄位；加一個就要改名單                                                                                                                                                                                                                                                                            |
| 設定多了東西               | 設定裡放帶記號的抽樣、筆數、檔名、沒登錄的鍵、審核員那一組的說明與檔案清單：回應、log 與 `repr` 都找不到                                                                                                                                                                                                                |
| 沒有用途與用途是輸出的欄位 | 名稱與值都帶記號；SQL 與 `public_values` 的參數裡沒有它們的名稱                                                                                                                                                                                                                                                         |
| 沒有值                     | 沒有鍵、`null`、空字串：`fields` 一樣多、一樣的順序                                                                                                                                                                                                                                                                     |
| 四種「不是自己的」         | 外框四次的結果相同；題目四次的 `404` 逐字相同，也和看不到任務相同                                                                                                                                                                                                                                                       |
| 授權                       | S10 的八種情形乘三個端點；審核員、專案負責人各自 `404`；格關掉 `403`                                                                                                                                                                                                                                                    |
| 開著的時候變了             | 兩個請求之間：停用、移除、改派、排除、退回草稿、發布新回合、封存；讀到一半時同樣各一次，回應內部一致                                                                                                                                                                                                                    |
| 指引                       | 發布之後另存新版，仍是釘住的那一版；兩個回合釘不同版本各讀各的                                                                                                                                                                                                                                                          |
| 筆數                       | `itemCount`、左欄 `total` 與 `getAnnotationTask.itemCount` 相等；兩位標記員各算各的                                                                                                                                                                                                                                     |
| 句數                       | 自己那一份 10 筆與 2,000 筆，三個端點的句數相同                                                                                                                                                                                                                                                                         |
| 文字                       | 大整數、`1.10`、過大的數、幾千位的整數、`U+0000`、單獨的代理字元、表情符號、100 層巢狀、1 MB 的字串、對話串多了沒點名的子欄位                                                                                                                                                                                           |
| 靜態檢查                   | #773 的 `tests/lint/` 名單加上本單的檔案：不得 import `answer_access`、`annotation_progress`、`run_progress_reader`；`dataset` 只經 `item_texts.py`                                                                                                                                                                     |

## 答案隔離的覆蓋率門檻

本單的驗收條件之一（#111 拆出）。testing-agent-rules T10 已定 90% 分支覆蓋與五個項目，「認證」與「授權與權限檢查」已經在跑，本單加第三項。

- **工具與位置**：不加工具。`coverage.py`（分支）與 Vitest 的報告照現在的做法，由 CI 的 `coverage` job 執行 `scripts/check-critical-coverage.mjs`，讀 repo 根的 `critical-coverage.json`。後端是 SQLite、PostgreSQL、Redis 合併後的數字；沒有後端改動的 PR 照舊沿用、印 `SKIP`
- **清單**加 `{"id": "answer-isolation", "name": "答案隔離"}`：

| 層                       | 檔案                                                                                                                                                                                                                                                                                   |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 後端，`modules/dataset/` | `classification.py`、`repository/private_items.py`、`service/scoring_access.py`、`repository/answer_gaps.py`、`service/answer_gaps.py`、`repository/public_items.py`、`service/public_values.py`、`repository/public_columns.py`、`service/public_columns.py`                          |
| 後端，`modules/task/`    | `item_summary.py`、`item_fields.py`、`service/item_texts.py`、`service/annotation_workspace.py`、`repository/annotation_workspace.py`、`service/annotation_tasks.py`、`service/annotation_items.py`、`repository/annotator_share.py`、`service/annotation_work.py`（`current_record`） |
| 後端，合併了才加         | #1258 的 `service/answer_access.py`、`repository/annotation_answers.py`、`service/own_submission_first.py`、`repository/own_submissions.py`；#774 決定誰看得到歷程的檔案                                                                                                               |
| 前端                     | 工作區讀三個端點、決定失去角色時清掉什麼的那一個 hook，路徑由 `ui-design.md` 定。回應裡本來就沒有答案，前端這一側守的是「拿不到之後不再顯示」                                                                                                                                          |

- `core/authz_acting.py`、`core/authz_paths.py`（#773）加進既有的「授權與權限檢查」：它們的程式原本在清單裡的 `authz.py`，搬出去之後要跟著列
- **會讓 CI 失敗的**：後端或前端任一層加總低於 90.0%；清單列到不存在的檔案；項目不是恰好三個；下一條的測試
- **漏列也要抓得到**：`backend/tests/lint/test_answer_isolation_paths.py` 從程式找出 import `dataset_item_private` 的 model、呼叫 `public_values` 或 `is_public_in_every_record`、讀 `answer_payload` 的檔案，不在清單裡就失敗；附一個會失敗的反例。所以後到的單自己會被要求加，不靠人記
- **第一次**：先量。不到 90% 就補測試，不調低門檻，也不從清單拿掉檔案
- 一起改的：`scripts/check-critical-coverage.mjs` 的 `ITEMS` 與它的測試（加一個「答案隔離低於門檻時失敗」）、`docs/development/rules/testing-agent-rules.mdx` T10、`security-agent-rules.mdx` S5 的檢查方式、主規格 `ci-quality-gates`「認證與授權的關鍵路徑分支覆蓋率門檻」與「清單只有兩項」（由 specs 寫 delta）。評分與 IAA 仍留在 #111

## 誰先合併

| 本單需要的                                                 | 來自                                                | 已合併                                     | 還沒合併                                                                                     |
| :--------------------------------------------------------- | :-------------------------------------------------- | :----------------------------------------- | :------------------------------------------------------------------------------------------- |
| 作用角色、自己那一份、看哪一次執行、清單與網址             | #773                                                | 直接用                                     | 不能開工（它自己需要 #1199、#1147）                                                          |
| `item_summary.py` 的摘要、`public_values`、`item_texts.py` | #1258                                               | 加 `queue_summaries`、`content` 與兩個人數 | 本單照 #1258 登記的路徑與簽章先建 `public_values` 與摘要（編號那一半 #773 已建），#1258 沿用 |
| `field_order[]`                                            | #1200、#1258 或本單，先做的那一張（最可能是 #1200） | 直接用                                     | 本單加，並補字典                                                                             |
| 歷程                                                       | #774                                                | 沒有影響：本單不讀也不寫，頁籤在 #781 才有 | 同左                                                                                         |

- **#1258 先**：本單少建兩個檔；答案的出口已經在，覆蓋率清單第一次就列進去
- **本單先**：`answer_access.py` 還不存在，清單先不列；#1258 合併時由上面那個靜態檢查要求它加。#1258 要沿用本單建的函式，不另建
- **#774 先或後**：程式都不變，只差覆蓋率清單由誰加它的檔案
- 三種順序使用者看到的完全相同

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`、`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                           | 異動 | 摘要                                                       |
| :--------------------------- | :--------------------------- | :--- | :--------------------------------------------------------- |
| `backend-modules.mdx`        | §04-02 標記工作區（規劃中）  | 新增 | 三個讀取、題目怎麼挑欄位、分層、類別圖與讀一筆題目的時序圖 |
| `backend-modules.mdx`        | §模組一覽                    | 修改 | 三個端點（規劃中）                                         |
| `error-codes.mdx`            | §task 的標記工作區（規劃中） | 新增 | 沒有新的碼；哪些情況是同一個 `404`                         |
| `endpoint-authorization.mdx` | §標記工作區的端點（規劃中）  | 新增 | 三列：作用角色、對到的 PRD 格、遮蔽的欄位                  |
| 三份                         | §決策紀錄                    | 新增 | 各一列，標為規劃                                           |

`frontend-routes.mdx` 由 `ui-design.md` 那一側改（`openspec/config.yaml` 的 `rules.ui-design`）。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`（沒有變：表、欄、索引都不動）

| 表                    | 異動                      | 欄位／索引                                                                          | 波及的表                                      | Alembic migration 可逆                                               | SQLite 與 PostgreSQL 的差異                                                                                   |
| :-------------------- | :------------------------ | :---------------------------------------------------------------------------------- | :-------------------------------------------- | :------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ |
| `task_config_version` | `config_payload` 多一個鍵 | `field_order[]`：有用途的欄位名稱，照宣告的順序；和 `field_role_map{}` 的鍵恰好相同 | 無：`task_run_cycle` 仍指向同一張表，結構不變 | 不需要 migration。拿掉程式後，多的鍵留著沒有作用；舊的版本沒有這個鍵 | 這個鍵就是為了差異而加：`jsonb` 會重排物件的鍵，清單不會。`content_digest` 會包含它，第一次儲存可能多一個版本 |

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。不在 `core`、但別的單會用的：

| 項目           | `ItemTextReader.content`、`queue_summaries`                                                                       | `AnnotatorShareRepository.holds`、`position_of`               |
| :------------- | :---------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------ |
| 例外歸哪一類   | 沒有使用者的拒絕：呼叫端要先確認那一筆是登入者的。找不到那一筆是程式錯誤，`500`；例外與 `repr` 不含欄位名稱與內容 | 不丟例外；不是自己的回 `False`、`None`，由 service 決定 `404` |
| 同步或 async   | async，只讀                                                                                                       | async，只讀                                                   |
| 失敗後誰負責   | 呼叫端的 `read_snapshot` 會 rollback，不重試                                                                      | 同左                                                          |
| 生命週期與邊界 | 回傳純值，只活在這個請求                                                                                          | 只回答當下；寫入（#779）要自己鎖名額再確認，不得沿用這個結果  |
| 下一個呼叫者   | #778 的題目版面、#779 比對圈選的文字；#775 的摘要                                                                 | #1280 的說明檔案                                              |

## 權限檢查點

| 動作       | 第 2 步                            | 第 3 步                        | 第 4 步與之後                                          |
| :--------- | :--------------------------------- | :----------------------------- | :----------------------------------------------------- |
| 外框、左欄 | 路徑上的作用角色是標記員，而且他有 | 標記員的 `annotation.annotate` | 發布過；快照裡再確認；每一句都以自己的資格為條件       |
| 一筆題目   | 同上                               | 同上                           | 再加：那個名額現在是他的、沒有排除、屬於目前那一次執行 |

對到 PRD §權限矩陣「04 標記清單與標記工作區」的產出標記，標記員 `R/C/E (o)`，本單只用 `R`。沒有超出上限：專案負責人與系統管理員在這裡讀不到任何東西。

**標記員能接觸到的地方看不到答案**：三個回應只由[§瀏覽器收到什麼](#瀏覽器收到什麼)列出的來源組成，內容只有一條路（`item_texts.py` 到 `public_values`），那條路讀不到受保護的半邊。

## 和其他規劃的出入

| #   | 出入                                                                     | 處理                                                                              |
| :-- | :----------------------------------------------------------------------- | :-------------------------------------------------------------------------------- |
| C1  | #1258 的摘要依「宣告的順序」取第一個輸入欄位，但 PostgreSQL 上順序不保留 | `field_order[]`，由 #1200、#1258、本單之中先做的那一張加（已記在 #1200）          |
| C2  | #1258 的 `public_values` 沒有寫數字怎麼解析                              | 數字留成檔案裡的寫法，由建它的那一張做；它的摘要也受惠                            |
| C3  | #1258 的 `ItemTextReader.read` 會一併決定編號，也沒有則數與人數          | 本單另加 `queue_summaries`，不問編號；同一個 `summarise`，不寫第二份規則          |
| C4  | #773 把作用角色的檢查搬到新檔案，沒有提 `critical-coverage.json`         | #773 自己加最好；沒有加就由本單補                                                 |
| C5  | #773 沒有寫 #1199 的掃描怎麼呼叫它的三個端點                             | 合併時掃描會因為沒有登記而失敗；`actingRole` 與 `ANNOTATOR_DOES` 由先到的那一張加 |
| C6  | `system-analysis.md` 矛盾 8 要 sd 校正 `data-field-inventory.mdx`        | 不改：那份是凍結的歷史快照。讀得到什麼以規格 05-03、字典與本文為準                |

## 技術待決問題

沒有未決的題目。都由主 session 於 2026-12-23 依維護者 2026-12-22 的授權決定（[決定](https://github.com/label-suite/label-suite/issues/1279#issuecomment-7966332114)），維護者可覆核。

| #   | 問題                                                       | 決定                                                                                                |
| :-- | :--------------------------------------------------------- | :-------------------------------------------------------------------------------------------------- |
| O1  | 資料的 `id` 自己被指定成輸入或背景參考時，標記員看不看得到 | 出現在題目裡，因為負責人把它指定成題目的一部分；不當編號，也不當摘要，自動取摘要時跳過它            |
| O2  | 對話串的每一則裡，設定沒有點名的子欄位給不給               | 不給                                                                                                |
| O3  | 左欄的摘要要不要截                                         | 最多 1,000 個碼位，和 #1258 相同；截在端點組回應時，中欄有全文                                      |
| O4  | 非文字的內容在 #778、#779 之前怎麼顯示                     | 原始的 JSON 文字；之後只加欄位，不改 `fields[]` 的四項                                              |
| O5  | 04-02-S376「停在原本的網址」                               | 換筆時網址立刻改；外框回 `404` 時，前端把網址換回按之前的那一筆（`ui-design.md` §換一筆）。API 不變 |

O1、O2 的規格頁還沒有寫到這一層，回寫由主 session 併進規格單。

## 共用外殼的配合

`ui-design.md` §要共用外殼配合的 的五項。給 planner 排進 tasks；動到 `frontend/src/app/` 與 `features/app-shell/`，所以本單不能和另一張產品單並行。現在沒有頁面使用「以指定參數判斷同一性」（`identity: { params }`），規則只對它改，既有頁面的行為不變。

| #   | 現在為什麼這樣                                                                                                                       | 做法                                                                                                                                                                                                            |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | `use-workspace-tabs.ts` 的 `showPage` 要求作用中頁籤的網址等於目前的網址；網址剛換、還沒判斷完的那一次畫面不相等，頁面就被拿掉再掛回 | `identity` 是 `params`、而且新舊網址的 `identityKey` 相同時，`showPage` 維持是。換任務或模式時鍵不同，仍然重新掛載；換標記階段時鍵相同，頁面自己把它當成剛進來                                                  |
| S2  | `open-tab.ts` 的 `switchTo` 一律導回頁籤原本記的網址，所以已開著的工作區顯示的是舊的那一筆                                           | `identity` 是 `params` 時改用**剛到的網址**：更新那個頁籤的 `url`，不再導回。只有「完整檢視狀態相同」的頁籤兩個網址本來就等價，維持現狀。由頁籤列自己切過去時用記下的網址，不受影響。有沒存的作答時由 #779 決定 |
| S3  | 換到別的路徑一律算開新頁籤                                                                                                           | 導回時的導覽帶一個記號（取代目前頁籤）；`reconcileLocation` 看到它就先拿掉目前的頁籤，不放進最近關閉，再照開啟規則處理：清單已開著就切過去，沒有就開在原位                                                      |
| S4  | `identityKey` 比原始的參數值                                                                                                         | `params` 的一項除了名稱，還可以寫合法的值與預設；缺值與不認得的都當成預設。它存在頁籤裡，所以用資料表示，不用函式；讀回舊的頁籤時仍接受只有名稱的寫法                                                           |
| S5  | `handle.shortcutGroups` 已經支援                                                                                                     | 路由宣告加一組，不改外殼                                                                                                                                                                                        |

- 測試：S1 到 S4 各在既有的 `identity`、`open-tab`、`reconcile-location` 單元測試加案例，並確認 `viewState`、`single` 的案例一個都不用改。端對端用真的清單與工作區：工作區停在第 2 筆，從清單點第 5 筆，看到的是第 5 筆，只有一個頁籤
- S2 先於其他前端工作：沒有它，04-02-S02 與快速繼續的幾條在頁籤已經開著時不成立
