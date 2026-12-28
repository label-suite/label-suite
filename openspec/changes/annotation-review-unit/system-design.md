# System Design

本文件是 change `annotation-review-unit`（issue #1228）的後端設計，脈絡基準是同目錄的 `system-analysis.md`，用詞也照它。端點的欄位與錯誤全文在 `api-contract.md`，畫面在 `ui-design.md`。2026-12-28 依 `main`（`ea02d6192`）的程式重寫：檔案、類別與函式都是現在真的名稱，前面的單已經做好的不再列。

## 決定

| #   | 決定                                                                                                                             | 沒選的做法                     | 這樣做的代價                                                                                                        |
| :-- | :------------------------------------------------------------------------------------------------------------------------------- | :----------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| V1  | 審核員用**自己的五個端點**：外框、左欄、一個單位、存決策草稿、說明檔案                                                           | 替 #1279、#1280 的端點加審核員 | 多五個路由。換到標記員的回應形狀完全不動，審核員多的欄位不可能出現在裡面                                            |
| V2  | 每一個決策記下它**看的是哪一份答案**：該輸出類型的答案指紋，由讀取給、存草稿時原樣送回。讀回時和現在的指紋不同，那一個決策就不給 | 只記整份答案的版本             | 請求多一個字串。只有版本分不出是哪一種變了，而規則是「答案有變的那幾種才重來」                                      |
| V3  | 存草稿**不和標記員的送出搶鎖**，也不比對答案是不是最新的                                                                         | 鎖名額，答案變了就拒絕         | 審核員可能存下對著舊答案的決策；指紋不同，它不會被還原。送出審核時由 #1229 比對                                     |
| V4  | 六個分支由平台的一個純函式判斷，回應直接給**落在哪一個**                                                                         | 把條件給畫面自己判斷           | 換人之後要重讀才知道。換到畫面、快捷鍵、存草稿只問一個答案                                                          |
| V5  | 自己還沒送出同一筆時，外框、讀單位、存草稿都回**同一個 `409`**，先於六個分支                                                     | 用 `404`                       | 多一個錯誤碼。`404` 會被當成「回到第一個單位」，說不出要先做什麼。它只說他自己的事                                  |
| V6  | 差異比對是**一份規則、一份案例檔、兩個實作**：平台的 `answer_diff.py`、畫面的 `answer-diff.ts`                                   | 只留平台那一份                 | 規則寫兩次。畫面要在按鍵當下知道改了沒有，少不了                                                                    |
| V7  | 純關係任務的實體清單由**平台合好**再給                                                                                           | 三處各給，畫面自己合           | 回應多一份清單。換到宣告欄位的守門與它的欄位名稱都不出後端                                                          |
| V8  | 存決策草稿**不更新最後活動時間**，不寫歷程、不寫稽核                                                                             | 和標記員存草稿相同，更新它     | 專案負責人看到的最後活動不含審核中的動作。更新的話，成員清單就說出了「這個人已經有動作」（04-02 §盲審隔離 第 4 條） |
| V9  | 樣本編號用**發布時準備好的結果**（`SearchTextRepository.named_by_id`），和標記清單同一個                                         | 讀資料集的分類清單             | 沒有準備好的筆顯示列號並記一行 log，和標記清單相同。換到這五個端點完全不讀分類，也不必看整份資料集                  |
| V10 | 受審答案的 `answer.revision` 是**雜湊**，不是 `answer_revision.encode` 的原文                                                    | 直接給標記員那一種記號         | #1229 要用同一個函式重算來比。原文裡有版本號，審核員會看出標記員存過幾次                                            |
| V11 | 審核員的說明、讀受審的答案、外框各有**自己的檔案**，不加進標記員的 service                                                       | 替現有的 service 加分支        | 多幾個檔案。換到「標記員的讀取碰不到審核員那一組說明與作答」的靜態檢查一條都不放寬                                  |

## 分層與類別

除了標明的檔案，都在 `backend/app/modules/task/`。單一檔案不得超過 400 行（`tests/unit/test_size_limits.py`）；`service/annotation_workspace.py` 已有 380 行，不再加東西。

| 層         | 檔案                              | 狀態 | 做什麼                                                                                                                |
| :--------- | :-------------------------------- | :--- | :-------------------------------------------------------------------------------------------------------------------- |
| Router     | `router/review_workspace.py`      | 新增 | 五個端點；說明檔案沿用 `router/guideline_files.py` 的 `GuidelineFileResponse`、`FILE_RESPONSES`                       |
| Router     | `router/common.py`                | 修改 | `REVIEW_GRANT`、`ReviewGrant`：只有審核員對 `annotation.review`；改 `WORKSPACE_GRANT` 說「由 #1228 決定」的那一句     |
| Schemas    | `schemas/review_workspace.py`     | 新增 | 明列欄位，不繼承標記員的 schema；共用的只有題目欄位、輸出類型設定、說明檔案與一筆作答（`AnnotationOutputData`）的形狀 |
| Service    | `service/review_workspace.py`     | 新增 | `ReviewWorkspaceService`：外框、左欄、一個單位；只讀                                                                  |
| Service    | `service/reviewed_answer.py`      | 新增 | 讀受審的答案，**審核讀作答的唯一一處**；只讀已送出的                                                                  |
| Service    | `service/review_unit_reader.py`   | 新增 | `ReviewUnitReader`：一個單位讀什麼、組成什麼；從 `review_workspace.py` 分出，不超過 400 行                            |
| Service    | `service/review_drafts.py`        | 新增 | `ReviewDraftService.save`，擁有交易                                                                                   |
| Service    | `service/review_viewer.py`        | 新增 | `ReviewViewerReader`：在不在名冊、是不是仲裁者、自己還沒送出的那幾筆；一個單位落在哪一個分支                          |
| Service    | `service/review_guideline.py`     | 新增 | 兩組說明的文字與檔案；開檔案用現有的 `GuidelineFileOpener`                                                            |
| Service    | `service/workspace_parts.py`      | 新增 | 從 `service/annotation_workspace.py` 搬出輸出類型設定與題目欄位的組裝，兩種角色共用；標記員的回應不變                 |
| Service    | `service/item_texts.py`           | 修改 | 加 `unit_headers`（編號、摘要、則數、人數，一次讀）與 `declared_values`。仍是唯一向 `dataset` 要內容的地方            |
| Service    | `service/member_directory.py`     | 修改 | `annotator_names`：姓名、刪除短碼、同名時的短碼                                                                       |
| `account`  | `service/member_accounts.py`      | 修改 | `MemberAccount` 多一個算出來的 `code`，見[§標記員怎麼稱呼](#標記員怎麼稱呼)                                           |
| `account`  | `service/account_codes.py`        | 新增 | 兩種短碼共用的字元與長度：刪除時隨機、使用中由識別碼算出；`user_deletion.py` 改用它                                   |
| 純函式     | `review_branch.py`                | 新增 | 六個分支                                                                                                              |
| 純函式     | `answer_diff.py`                  | 新增 | 差異項、差異項的文字、答案指紋；合併鍵用 `answer_values.py` 現有的 `merge_key` 與 `answer_entries`                    |
| 純函式     | `answer_revision.py`              | 修改 | 加 `review_revision`：V10 的雜湊                                                                                      |
| 純函式     | `review_entities.py`              | 新增 | 純關係任務的實體清單與它們的位置                                                                                      |
| 純函式     | `decision_payload.py`             | 新增 | 決策草稿內容的形狀：組、讀、和現在的答案對                                                                            |
| Repository | `repository/reviewer_share.py`    | 新增 | 他那一份單位：一頁、位置、第一個能開的、筆數；#776 之後用同一個                                                       |
| Repository | `repository/review_viewers.py`    | 新增 | 自己還沒送出的那幾筆；一筆資料已送出的標記員                                                                          |
| Repository | `repository/review_guidelines.py` | 新增 | 一次執行釘住的兩組說明                                                                                                |
| Repository | `repository/annotation_work.py`   | 修改 | 加 `submitted_record`；只由 `service/reviewed_answer.py` 用                                                           |
| Repository | `repository/review_drafts.py`     | 修改 | 加 `find`、`add`、`update`，第一個必填參數都是 `reviewer_membership_id`（`tests/support/review_draft_check.py` 會擋） |

**沿用、不改**：`core/authz_acting.py` 的 `require_acting_permission`、`TASK_PUBLISHED`、`find_granted_task`、`frozen_settings`、`read_snapshot`、`workspace_outputs`、`item_fields`、`review_units`、`find_unit`、`lock_unit`、`reviewed_by`、`ReviewRosterRepository`、`read_json_body`。

**已經做好、不再做**：`merge_key`（#774、#1419 都在用）；`REVIEW_STANDINGS` 已由 #1327 換成 `RecordedStandings`，知道「這個單位指派給他」，本單只補一則測試證明存草稿不改變它；決策草稿的表、換人時失效與擋別處讀草稿的檢查。

`app/core/` 不改。`ignore_imports` 不加：帳號經 `member_directory`、資料集經 `item_texts`，都是已經登記的。

```mermaid
classDiagram
  direction LR
  class review_workspace_router {
    <<router，新增>>
    +get_review_workspace()
    +list_review_workspace_units()
    +get_review_workspace_unit()
    +update_review_draft()
    +get_review_guideline_file()
  }
  class ReviewWorkspaceService {
    <<service，新增>>
    +open(grant AccessGrant, run_type RunType, wanted WantedUnit, locale str) ReviewWorkspaceData
    +units(grant AccessGrant, run_type RunType, limit int, offset int, locale str) PaginatedResponse~ReviewWorkspaceUnitData~
    +unit(grant AccessGrant, run_type RunType, unit_id str) ReviewWorkspaceUnitContentData
  }
  class ReviewDraftService {
    <<service，新增>>
    +save(grant AccessGrant, run_type RunType, unit_id str, request ReviewDraftRequest) ReviewDraftSavedData
  }
  class ReviewGuidelineService {
    <<service，新增>>
    +file(grant AccessGrant, run_type RunType, guideline_id str, group str, index int | None) GuidelineAttachmentFile
  }
  class reviewed_answer {
    <<service 模組層函式，新增>>
    +reviewed_answer(db AsyncSession, unit ReviewUnitRow) AnnotationRecordRow
  }
  class ReviewViewerReader {
    <<service，新增>>
    +viewer(task_id UUID, user_id UUID, membership_id UUID) ReviewViewer
    +own_open_items(run_id UUID, user_id UUID, item_ids Collection~UUID~) frozenset~UUID~
    +branch(viewer ReviewViewer, unit ReviewUnitRow | None) ReviewBranch
  }
  class ReviewViewer {
    <<value object>>
    +user_id UUID
    +membership_id UUID
    +membership_ids frozenset~UUID~
    +on_roster bool
    +can_arbitrate bool
  }
  class review_branch {
    <<純函式，新增>>
    +review_branch(facts BranchFacts) ReviewBranch
  }
  class answer_diff {
    <<純函式，新增>>
    +compare(annotator Output, reviewer Output, form AnswerFormat) OutputDiff
    +mark_text(mark Mark, texts Sequence~str~) str
    +answer_mark(output Output, form AnswerFormat) str
  }
  class review_entities {
    <<純函式，新增>>
    +selectable_entities(shown Sequence~Mark~, submitted Sequence~Mark~, declared Sequence~Named~, item AnsweredItem) tuple~Mark~
  }
  class decision_payload {
    <<純函式，新增>>
    +build(decisions Sequence~DraftDecision~) dict
    +restorable(payload Mapping, marks Mapping~str, str~) RestoredDecisions
  }
  class ReviewerShareRepository {
    <<repository，新增>>
    +page(viewer ReviewViewer, task_id UUID, run_id UUID, limit int, offset int) list~ShareUnitRow~
    +position_of(viewer ReviewViewer, run_id UUID, assignment_id UUID) int | None
    +first_open(viewer ReviewViewer, run_id UUID, item_id UUID | None) UUID | None
    +counts(viewer ReviewViewer, run_id UUID) ShareCounts
    +units_per_item(viewer ReviewViewer, run_id UUID, item_ids Collection~UUID~) dict~UUID, int~
  }
  class ReviewDraftRepository {
    <<repository，加三個方法>>
    +find(reviewer_membership_id UUID, assignment_id UUID) DraftRow | None
    +add(reviewer_membership_id UUID, task_id UUID, run_id UUID, assignment_id UUID, payload dict, at datetime) DraftRow
    +update(reviewer_membership_id UUID, stored DraftRow, payload dict, at datetime) DraftRow
  }
  class AnnotationReviewDraft {
    <<model，既有>>
    +decision_payload dict
    +version int
    +invalidated_at datetime | None
  }
  review_workspace_router --> ReviewWorkspaceService
  review_workspace_router --> ReviewDraftService
  review_workspace_router --> ReviewGuidelineService
  ReviewWorkspaceService --> ReviewViewerReader
  ReviewWorkspaceService --> ReviewerShareRepository
  ReviewWorkspaceService --> ReviewDraftRepository
  ReviewWorkspaceService --> reviewed_answer
  ReviewWorkspaceService ..> review_entities
  ReviewWorkspaceService ..> answer_diff
  ReviewWorkspaceService ..> decision_payload
  ReviewDraftService --> ReviewViewerReader
  ReviewDraftService --> ReviewDraftRepository
  ReviewDraftService ..> decision_payload
  ReviewViewerReader ..> review_branch
  ReviewDraftRepository --> AnnotationReviewDraft
```

## 開哪一個單位

網址帶資料筆與標記員（任務成員的識別碼，不是帳號或 Email）。外框依序：

1. 看哪一次執行，和 #1279 相同
2. 那一筆不在這一次執行裡，或被排除：當作沒有帶，跳到第 5 步
3. 自己也被指派標記那一筆、還沒送出：`409`。**先於找標記員**，所以帶哪一位都一樣
4. 帶了標記員而且他有這一筆的名額：就是那一個，不管歸誰、有沒有送出。沒帶標記員：那一筆一個單位都沒有時，是沒有標記員的空單位（從「查看 {ID}」進來）；有的話，是自己在那一筆的第一個。都不是：第 5 步
5. 自己那一份裡，依左欄順序第一個能開的。一個單位都沒有：`current` 是 `null`，畫面導回清單。有單位但每一個都要先送出自己的：`409`

第 5 步不說為什麼換了。不是指派給他的單位可以從網址開，但不在左欄，位置是 `null`。

### 六個分支

`review_branch(facts)` 依規格的順序，回第一個成立的；一個都不成立就是 `reviewable`：

| 順序 | 值             | 條件                                                       |
| ---: | :------------- | :--------------------------------------------------------- |
|    1 | `arbitration`  | 爭議中；在名冊上而且是仲裁者；他的**帳號**沒有審過這個單位 |
|    2 | `own_dispute`  | 爭議中；他的帳號審過；在名冊上；單位歸他                   |
|    3 | `finalized`    | 已定稿                                                     |
|    4 | `off_roster`   | 不在名冊上                                                 |
|    5 | `empty`        | 沒有單位                                                   |
|    6 | `not_assigned` | 單位不歸他                                                 |

被移除之後重新加入的審核員，以前審過、還在爭議中的單位落在 `not_assigned`：單位不再歸他，他的帳號又審過，所以也不是 `arbitration`（04-02 Q92、S332 (2)）。

`reviewable` 另外斷言狀態是待審，不是就丟錯：指派與狀態對不上是程式錯誤，不可以給出能動的審核卡。

自己還沒送出的那一筆不在這個函式裡，在它之前就擋下，三種狀態都一樣（S386）。

### 左欄有哪些

四種單位（維護者 2026-12-28 裁定），條件只寫在 `ReviewerShareRepository` 一處，一頁、位置、筆數與每一筆的人數都用它：

1. 現在歸他的
2. 他的**帳號**送出過審核的，包含被移除之後重新加入的人（規格 04-01 §審核員視圖的清單 第 15 條；和 `ReviewUnitRepository.reviewed_or_held` 同一個意思）
3. 爭議中，而他在名冊上是仲裁者、帳號沒有審過的（規格 04-02 §審核員的導覽單位 第 11 條）
4. 他的**帳號**裁定過的，只能看。現在還沒有地方存誰裁定：`annotation_arbitration_vote` 只在字典裡、沒有建表，歷程也不得當成判斷的依據。由 #1350 建表時補進同一個條件，本單沒有這一種的資料

第 1、2 種以他在這個任務的每一份審核員成員資格去查，用得到 `ix_annotation_review_unit_run_reviewer_version_item`。第 3 種只在他是仲裁者時才查，另起一段：從名冊與審過的成員資格出發，只走 `review_version > 0` 的那一截，不掃待審的。順序與欄位只用 `review_units`，不另寫排序；被排除的名額不算。第 4 種由 #1350 加成同一處的另一段，筆數、位置、分頁與進度的分母就一起跟著變。

- **先送出自己的只問一件事**：三個地方（外框、讀一個單位、存草稿）都先由路徑或網址找出是哪一筆資料，問他自己那一筆送出了沒有；還沒送出就回同一個 `409`，**不看那個單位在不在、歸誰、什麼狀態**。所以空的、待審、爭議中、已定稿的單位，回應逐字相同。條件和歷程的 `UnitRow.open_work` 相同（狀態是草稿或還沒開始、沒有被排除、受派者是這個帳號），用同一個 `slot_state`，並以同一組案例鎖住兩邊
- **樣本編號**：外框的 `sampleId` 與左欄的 `sample.sampleId` 照標記清單的規則，整張清單只用一種；用 `id` 還是列號取自 `SearchTextRepository.named_by_id`（V9）
- 分組是連續的：同一筆的單位一定相鄰。一組可能跨兩頁，所以每一列都帶那一筆的編號、摘要與**這一組在左欄共幾列**
- 自己還沒送出的那幾筆照列，`blocked` 是真的；筆數與分母不變，上一筆、下一筆由畫面跳過它們
- 進度的分子是這一份裡由他的帳號送出過審核的

### 標記員怎麼稱呼

| 情況                             | 給什麼                         |
| :------------------------------- | :----------------------------- |
| 一般                             | 姓名                           |
| 同一筆有另一位已送出的標記員同名 | 姓名加短碼                     |
| 帳號已刪除                       | 沒有姓名，只有刪除短碼（既有） |

- 同名看那一筆**全部**已送出的標記員，不只他左欄裡的，所以左欄、麵包屑與關頁籤的清單寫法一致
- 現在只有刪除的帳號有短碼（`users.anonymized_code`，`account/service/user_deletion.py` 的 31 個字元取 6 碼）。使用中的短碼由帳號識別碼的 SHA-256 換成同一組字元的 6 碼，寫成 `MemberAccount.code` 屬性，不改它的建構，**不存、不加欄位**，同一個帳號固定。撞號的機會約九億分之一，不處理
- 帳號刪除後會換成刪除短碼，和之前的不同。這樣看過舊短碼的人，也不能把「已刪除的使用者」對回原來的姓名

## 誰收到什麼

| 分支                                                                    | 題目與受審的答案                 | 實體清單、答案指紋、決策草稿 |
| :---------------------------------------------------------------------- | :------------------------------- | :--------------------------- |
| `reviewable`                                                            | 有                               | 有                           |
| `arbitration`、`own_dispute`、`finalized`、`off_roster`、`not_assigned` | 有                               | 沒有                         |
| `empty`                                                                 | 沒有，也不說標記員有沒有存過草稿 | 沒有                         |
| 自己還沒送出                                                            | `409`，什麼都沒有                | 沒有，但草稿留著             |

- 受審的答案只讀狀態是已送出的那一份紀錄。標記員改到一半的內容本來就只在他的瀏覽器裡
- 別的審核員有沒有動作：沒有任何欄位，也不影響任何欄位。`not_assigned` 不說歸誰
- 本單不讀 `annotation_review_submission_revision`，所以別人的決策、理由與修正值不可能出現；由 #1229、#1350 開

## 決策草稿

### 內容的形狀

`annotation_review_draft.decision_payload`：

```json
{
  "decisions": [
    {
      "output_key": "single_label",
      "decision": "modify",
      "reason": "",
      "edited": true,
      "answer_mark": "9f2c…"
    }
  ]
}
```

- 只放選了決策的輸出類型。取消就是那一項不在裡面，所以取消也存得下來
- `edited`：這一種的修正內容和受審的答案不同。修正內容本身不存。重新整理之後畫面沒有那份內容，看到 `edited` 就不還原並提示
- `answer_mark`：答案指紋。由合併鍵、值、「無法判定」與它的理由算出，和筆的順序無關。所以標記員只是重新排列不算改過；**改了「無法判定」的理由算改過**，因為審核員是看著那段理由決定的
- 讀回時只給指紋相符的，另給不相符的有幾種（`outdatedCount`），讓畫面說要重新決定；不說是哪幾種、改了什麼。它們留在那一列裡，下一次存就不在了

### 存一次

先讀完 body（上限 256 KiB）。**拒絕在拿任何鎖之前決定**：不然不能審的人從等了多久，就看得出那個單位正有人在動。

**第一段，只讀**：一個 `read_snapshot`，照下面的順序，一個不成立就回，不寫也不等。

| 順序 | 檢查                                                             | 不成立時                                              |
| ---: | :--------------------------------------------------------------- | :---------------------------------------------------- |
|    1 | 路徑上的名額屬於現在看的那一次執行，沒有被排除；取得是哪一筆資料 | `404`                                                 |
|    2 | 自己已送出同一筆，或沒有被指派標記它；還不看單位                 | `409 REVIEW_OWN_ITEM_PENDING`                         |
|    3 | 有單位，而且分支是 `reviewable`                                  | 沒有單位 `404`；其他 `409 REVIEW_UNIT_NOT_REVIEWABLE` |
|    4 | 每一項都是設定裡的輸出類型，沒有重複                             | `422`                                                 |

**第二段，寫入**：結束那個讀取，開一個新的交易，因為 SQLite 不能從讀取升級成寫入。每一步是新的一句 SQL：

| 順序 | 做什麼                                                                | 不成立時                    |
| ---: | :-------------------------------------------------------------------- | :-------------------------- |
|    1 | `lock_unit`：鎖住那一個單位，是這個交易的**第一句**                   | 結果到下一步才看            |
|    2 | 以同一組函式再查一次第一段的 1 到 3：中間可能剛被指派標記，或剛換了人 | 同第一段，整筆退回          |
|    3 | 找他有效的那一份草稿。內容相同：rollback，回現在的                    | 直接 `200`                  |
|    4 | 送來的修訂記號就是現在的                                              | `409 REVIEW_DRAFT_CONFLICT` |
|    5 | 新增，或更新並把 `version` 加一；commit                               | 整筆退回                    |

- 會去排隊等鎖的，只有剛剛還可以審這個單位的本人
- **修訂記號**是草稿的識別碼加版本，沒有草稿時是固定的一個值。只用版本號的話，單位換人又換回來之後，舊視窗的「第 1 版」會撞上新的第 1 版
- **草稿指向單位、不指向名額**（既有的外鍵）。這裡拿著單位時不得新增指向名額的列，不然會和送出審核互等
- **換人**（`hand_over`）先改單位、再讓草稿失效，兩邊搶的是同一列單位，所以不會在別人的單位上留下有效的草稿
- **標記員送出**不碰已經有的單位，兩邊互不等待
- `lock_unit` 把同一個值寫回那一列：SQLite 沒有列鎖，只讀的話兩個視窗會同時通過寫入的第 4 步
- 停用、移除與離開名冊不另外鎖：離開的那個動作要先拿到同一列單位才換得了人，所以鎖住之後看歸誰就夠了

## 差異比對

`compare(標記員, 審核員, form)` 回「是否相同」與差異項。`form` 是輸出類型登錄的 `AnswerFormat`（形狀與「最多幾條路徑」），看不到輸出類型的名稱。

| 形狀                         | 怎麼比           | 一個差異項是       |
| :--------------------------- | :--------------- | :----------------- |
| 標籤，最多一條               | 單值             | 整個值             |
| 標籤，可以多條；範圍；關係   | 合併鍵的集合     | 只在一邊的那一筆   |
| 評分                         | 逐維度，嚴格相等 | 那一個維度         |
| 文字                         | 單值，逐字相同   | 整個值             |
| 一邊「無法判定」，另一邊不是 | —                | 整個輸出類型，一項 |

- 兩邊都「無法判定」就是相同，不看理由
- 合併鍵用現有的 `merge_key`：段落或第幾則只要記了就在鍵裡；兩端的實體類型不在。評分的鍵只有維度，所以另外比值
- `mark_text`：有位置時從它那一段或那一則的原文取，沒有位置時用記下的文字
- **誰用**：畫面判斷「改過了沒有」（本單）；#1229 的後果提示、「通過但改過答案」與定稿；#1350 的爭議項；一致性計算（#1419）已經直接用 `merge_key`，容差是它自己的
- 瀏覽器那一份比的是**送出的形狀**（`submission/sent-answer.ts` 的 `StoredOutput`），不是控制項裡的樣子
- 案例檔 `backend/tests/contracts/answer_diff_cases.json`：形狀、兩份作答、各段文字、期望的差異項。兩邊各跑全部

## 純關係任務的實體

什麼時候要：設定裡有一種輸出類型，它登錄的 `entitySource` 指向另一種，而那一種**不在**這個任務裡。其他任務一律是空的清單，而且**不讀任何宣告欄位**：有實體辨識時，實體就是受審的答案。

依序合起來：

1. 標記員看得到的：這一筆預填的三元組的主體與客體
2. 他送出的三元組的主體與客體
3. `prefill_fields{}` 裡替那個 `entitySource` 宣告的欄位。用途要是輸入或背景參考、不是對話串那一欄，而且整份資料集每一筆都有值；用 `prefill_sources.py` 現有的守門。不成立就沒有第 3 處，不說原因

宣告的欄位裡，一項可以是字串，或有 `text` 的物件（有 `label` 就帶著）；只有起訖沒有文字的，用起訖取出文字。**起訖取完就丟**，位置一律重新找。其他形狀略過。

位置與去重：

- 有位置的先放：段落、起點、終點都相同才算同一個
- 沒有位置的，每一段各找一次：那一段已經有同樣文字的實體就不加；否則取第一個不和已有實體相交的出現處
- 對話串不照上一條：文字在整份對話裡**恰好出現一次**才放上位置，出現好幾次或找不到就沒有位置也沒有第幾則，不猜（規格 04-02 §對話串資料的整合預覽 第 13 條、Q101）。它和標記員看到的預填同一套
- 都沒有：清單裡還沒有同樣的文字時，以沒有位置的樣子放進去，不高亮
- 只影響清單，**不動受審的三元組**：沒有位置的那一端仍然沒有，差異才不會自己跑出來

## 花多少

「份量」是他自己那一份單位的個數，不是整次執行的個數。

| 動作                     | 查什麼                                                                                               | 跟什麼一起變大                                           |
| :----------------------- | :--------------------------------------------------------------------------------------------------- | :------------------------------------------------------- |
| **開一個單位**           | 設定、那一個名額與單位、自己還沒送出的、名冊、已送出的紀錄、題目、草稿，每一種一句，都以完整的鍵去查 | **都不會**：和執行有幾筆、有幾位成員、他有幾個單位都無關 |
| 存草稿                   | 上面的前四種查兩次，加鎖住單位、找草稿、寫草稿                                                       | 都不會                                                   |
| 外框（進到工作區時一次） | 加上筆數（只讀索引）與要開的那一個排第幾                                                             | 他的份量。換單位時不重讀                                 |
| 左欄一頁                 | 一頁單位、那幾筆的列數、名字、摘要、自己還沒送出的，句數固定                                         | 他的份量（排序）；仲裁者另外加上審過的單位               |

- 每一個回應都在同一個 `read_snapshot` 裡，查詢的句數固定，由測試鎖住
- **排第幾**要數他前面有幾個，不存就省不掉；一個人 20,000 個時由量測決定可不可以接受，不先加欄位
- 仲裁者那一段在 #1229 之前永遠是空的。真的有很多審過的單位之後，可能需要一個只收爭議中的部分索引；那要 migration，留給 #1229、#1350 照量測決定
- 量測：一次執行 200,000 筆、50 位成員（40 位標記員、10 位審核員），一筆一位標記員，全部送出，所以每位審核員 20,000 個單位；另一種是其中 100,000 個已定稿、1,000 個爭議中，由仲裁者讀。兩種資料庫、磁碟上的 SQLite 與剛建好還沒統計過的 PostgreSQL 都量

量到的秒數（2026-12-28，GitHub 的 4 核主機、平均負載 2 以下，後端限 2 CPU 與 1 GB；PostgreSQL 取統計前後較高的那一個。每一種讀取量三次取最高；只有新行程的第一次外框，每種情況只量一次）：

| 讀取                     | 上限                    | SQLite：審核員 | SQLite：仲裁者 | PostgreSQL：審核員 | PostgreSQL：仲裁者 |
| :----------------------- | :---------------------- | -------------: | -------------: | -----------------: | -----------------: |
| 開一個單位               | 0.5                     |           0.03 |           0.03 |               0.03 |               0.03 |
| 存草稿                   | 0.5                     |           0.03 |         不適用 |               0.02 |             不適用 |
| 外框（含新行程的第一次） | SQLite 10、PostgreSQL 5 |           0.70 |           1.24 |               0.83 |               1.18 |
| 外框，開最後一個單位     | 同上                    |           0.19 |           0.62 |               0.16 |               0.35 |
| 左欄第一頁               | 同上                    |           0.43 |           0.82 |               0.41 |               0.62 |
| 左欄最後一頁             | 同上                    |           0.52 |           0.88 |               0.48 |               0.61 |

- 「外框（含新行程的第一次）」那一列，是新行程的一次與之後三次裡最高的；新行程的那一次沒有重複量，不是三次的最高值
- 排第幾不必存：20,000 個單位時在上限內
- **統計還不認得這次執行**時，PostgreSQL 會把合併做成每一個單位走一遍整次執行，外框因此回不來。查詢改成逐列以完整的鍵查，沒有加索引；同一批資料走過的列，開一個單位由 262,364 變 11，外框是 260,030。`test_review_volume.py` 用統計之後才加的執行守住

## 關鍵情境

### Scenario: 自己沒送出就開不了審核單位

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_acting_permission
  participant R as Router
  participant S as ReviewWorkspaceService
  participant V as ReviewViewerReader
  participant DB
  Client->>Auth: GET 外框，帶那一筆與標記員
  Auth->>DB: 審核員身分、任務發布過、平台開著這一格
  alt 不成立
    Auth-->>Client: 401、403 或 404
  end
  R->>S: open
  S->>DB: 那一筆在不在這一次執行
  S->>V: own_open_items
  V->>DB: 他的帳號有沒有還沒送出的名額
  alt 有
    S-->>R: ReviewOwnItemPendingError
    R-->>Client: 409 REVIEW_OWN_ITEM_PENDING，沒有題目、答案或姓名
  end
```

待審、爭議中、已定稿走到這裡都一樣，因為還沒讀單位的狀態。

### Scenario: 空單位先於未指派

```mermaid
sequenceDiagram
  participant Client
  participant S as ReviewWorkspaceService
  participant V as ReviewViewerReader
  participant DB
  Client->>S: GET 外框，帶還沒送出的那一位
  S->>DB: 名額在，沒有單位
  S->>V: branch(viewer, None)
  V-->>S: empty
  S-->>Client: 200：current.unitId 是 null、branch 是 empty
  Note over S: 不讀紀錄，所以不知道也不說他存過草稿
```

### Scenario: 不能互動的單位按快捷鍵不寫草稿

第 (2) 種：開著的時候換了人。

```mermaid
sequenceDiagram
  participant Client
  participant R as Router
  participant S as ReviewDraftService
  participant DB
  Client->>R: PUT 決策草稿
  R->>S: save
  S->>DB: 只讀：自己送出了沒有、單位歸誰
  Note over S,DB: 停用審核員的那個動作已經完成，單位歸別人
  S->>S: 分支是 not_assigned，沒有拿任何鎖
  S-->>Client: 409 REVIEW_UNIT_NOT_REVIEWABLE
  Client->>R: GET 那一個單位
  R-->>Client: 200：branch 是 not_assigned，沒有草稿
```

換人剛好發生在檢查與鎖住之間時，鎖住之後的重查得到同一個結果。

### Scenario: 決策草稿能還原

```mermaid
sequenceDiagram
  participant Client
  participant S as ReviewWorkspaceService
  participant DB
  Client->>S: GET 那一個單位
  S->>DB: 單位、名冊、自己還沒送出的
  alt 分支是 reviewable
    S->>DB: 題目、已送出的紀錄、本人有效的草稿
    S->>S: 每一種答案的指紋；只留指紋相符的決策，數不相符的
    S-->>Client: 200：答案、實體、還原得回來的決策、要重新決定的有幾種與修訂記號
  else 其他分支
    S->>DB: 題目、已送出的紀錄
    S-->>Client: 200：draft 是 null
  end
```

標記員改過其中一種再送時，只有那一種的指紋不同，其他的決策照樣回來。「草稿不外溢」（S222）也是這一條路：查詢必填本人的成員資格。

### Scenario: 決策沒存下來會說明

第 (3) 種：另一個視窗存過較新的。

```mermaid
sequenceDiagram
  participant A as 視窗甲
  participant B as 視窗乙
  participant S as ReviewDraftService
  participant DB
  B->>S: PUT，記號是第 1 版
  S->>DB: 鎖單位；寫第 2 版；COMMIT
  A->>S: PUT，記號也是第 1 版，內容不同
  S->>DB: 鎖單位；現在是第 2 版
  S->>DB: ROLLBACK
  S-->>A: 409 REVIEW_DRAFT_CONFLICT，不附另一份的內容
```

第 (1)、(2) 種是連線中斷，平台沒有參與；畫面重試的規則在 `api-contract.md`。

### Scenario: 修正區的實體從三處來

```mermaid
sequenceDiagram
  participant S as ReviewWorkspaceService
  participant T as ItemTextReader
  participant E as review_entities
  participant DS as dataset
  S->>S: 實體的來源不在這個任務裡
  S->>T: answering：題目與標記員看得到的預填
  S->>S: 送出的三元組的兩端
  alt 宣告的欄位用途是輸入或背景參考，而且每一筆都有值
    S->>T: declared_values
    T->>DS: 公開的那一欄
  else 用途是輸出、沒有用途、沒有宣告
    Note over S: 不讀，也不說有這一欄
  end
  S->>E: 三處合起來、找位置、去重
```

初始實體在兩段、一段或都找不到（S308、S311、S309）只差 `review_entities` 的結果。

### Scenario: 翻筆跳過還不能審的單位

```mermaid
sequenceDiagram
  participant Client
  participant S as ReviewWorkspaceService
  participant Share as ReviewerShareRepository
  participant V as ReviewViewerReader
  participant DB
  Client->>S: GET 左欄的一頁
  S->>Share: page、counts、units_per_item
  Share->>DB: 他那一份，照清單順序、名額順序
  S->>V: own_open_items(這一頁的資料筆)
  S-->>Client: 200：三列都在，乙的 blocked 是真的，total 是 3
```

### Scenario: 哪一個角色都看不出測試集

```mermaid
sequenceDiagram
  participant Client
  participant S as ReviewWorkspaceService
  participant T as ItemTextReader
  participant DS as dataset 的公開讀取
  Client->>S: 外框、左欄、一個單位、存草稿
  S->>T: 用途是輸入或背景參考的欄位，與通過守門的宣告欄位
  T->>DS: public_values
  Note over DS: 沒有讀受保護內容的路，也不讀切分與分類清單
  S-->>Client: 只差切分與答案的兩份資料集，每一個回應逐字相同
```

## 測試

整合測試兩種資料庫都跑，路徑在 `backend/tests/`。`RV/` 是 `frontend/src/features/annotation/annotation-workspace/review/`。準備資料用現有的 `support/review_floor.py`（真的送出與分派）、`support/review_units.py`（爭議中與已定稿）、`support/annotation_world.py`（只差受保護部分的兩份資料集）。

| 驗什麼                                                                                                                                                                                                                                                                                                                                      | 檔案                                                                                       |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------- |
| 六個分支：每一種事實的組合恰好一個結果；順序（S331、S332、S236）                                                                                                                                                                                                                                                                            | `unit/task/test_review_branch.py`                                                          |
| 差異：S218、S219、S294–S296、S305、S333–S336、S352、S353；指紋和順序無關、改理由會變；虛構的輸出類型                                                                                                                                                                                                                                        | `unit/task/test_answer_diff.py`、`RV/answer-diff.test.ts`，同一份案例檔                    |
| 實體：S308、S309、S311、S419；對話串恰好出現一次才放位置；有實體辨識時不讀宣告欄位                                                                                                                                                                                                                                                          | `unit/task/test_review_entities.py`、`integration/task/test_review_entities_sources.py`    |
| 外框與開哪一個：網址的每一種、S15、S204、S379、S386、沒有單位、全部都要先送出自己的                                                                                                                                                                                                                                                         | `integration/task/test_review_workspace_open.py`                                           |
| 左欄：分組跨頁、S239 的人數、S240 的名字、S387、三種單位都在、重新加入的人                                                                                                                                                                                                                                                                  | `integration/task/test_review_workspace_units.py`                                          |
| 一個單位：每個分支給什麼、不給什麼；S206、S332、S337 (1)                                                                                                                                                                                                                                                                                    | `integration/task/test_review_workspace_unit.py`                                           |
| 草稿：S220、S222、S337 (2)、S418 (3)、取消、只改一種時其他照舊而且 `outdatedCount` 是 1、換人再換回來、500 與 501 個字、body 太大                                                                                                                                                                                                           | `integration/task/test_review_drafts.py`                                                   |
| 同時：兩個視窗第一次存只有一個成立；換人與存草稿；標記員送出不等存草稿；三種拒絕不等別人拿著的鎖，剛被指派標記時鎖住之後擋下                                                                                                                                                                                                                | `integration/task/test_review_draft_race.py`，兩種資料庫都用真的連線                       |
| **看不出有動作**：存草稿前後，別的審核員、仲裁者、專案負責人、標記員的每一個端點逐字相同，含成員清單的最後活動；`HistoryReader.timeline` 與 `activity` 也相同；沒有歷程與稽核                                                                                                                                                               | `integration/task/test_review_draft_blind.py`                                              |
| **誰拿得到什麼**：五個端點乘每一種人（沒登入、標記員、只當專案負責人、別的審核員、離冊、移除、自己還沒送出、受派）逐格列出拿到的欄位                                                                                                                                                                                                        | `integration/task/test_review_access_matrix.py`                                            |
| **答案隔離**：只差受保護部分的兩份資料集，五個端點與每一種拒絕逐字相同，另有一定要失敗的反例；宣告欄位用途是輸出時名稱與值都帶記號，回應、SQL 參數與 log 都找不到                                                                                                                                                                           | `integration/task/test_review_isolation.py`（S313 的審核員、03-02-S254）                   |
| **外洩掃描**：五個 `operationId` 都登記進 `support/leak_calls.py`，由受派的審核員呼叫，路徑的作用角色依操作換成 `reviewer`。`support/leak_scan.py` 的 `MAY_SELECT` 只替 `getReviewWorkspaceUnit`、`updateReviewDraft` 放行**草稿的** `decision_payload`；反例：另外三個取它、這兩個取送出過的審核內容，都要被抓到。沒有一個放行資料集的分類 | `integration/test_dataset_leak_scan.py`、`unit/test_leak_scan_rules.py`                    |
| **靜態檢查**：審核讀作答只經 `reviewed_answer`、資料集只經 `item_texts`、草稿只經 `ReviewDraftRepository`；沿著匯入找，做法和 `tests/lint/test_annotation_list_readers.py` 相同，找檔案的那一段搬到 `support/reader_reach.py` 共用                                                                                                          | `lint/test_review_readers.py`                                                              |
| 標記員的回應沒有多欄位；審核員打標記員的端點、標記員打這五個，都是 `404`                                                                                                                                                                                                                                                                    | `unit/task/test_review_schemas.py`、`integration/task/test_review_authorization.py`        |
| 沒有輸出類型的名稱                                                                                                                                                                                                                                                                                                                          | `lint/test_answering_no_type_names.py` 的 `BACKEND` 加本單的檔案；`RV/` 已在掃描的資料夾裡 |
| 大量：20 萬筆、50 位成員；開一個單位的句數與走過的列不隨執行變大，查詢計畫沒有掃整張表                                                                                                                                                                                                                                                      | `integration/task/test_review_volume.py`                                                   |

讀內容的檔案都列進 `critical-coverage.json` 的 `answer-isolation`，漏列時 `lint/test_answer_isolation_paths.py` 會失敗。

只在畫面成立的條目（版面、快捷鍵、橫幅、狀態軌、說明、翻筆與關頁籤）由前端的測試驗，見 `ui-design.md`。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                  | 異動 | 摘要                               |
| :---------------------------------- | :--- | :--------------------------------- |
| §04-02 開啟與審核一個單位（規劃中） | 新增 | 規則、分層、類別圖、存草稿的時序圖 |
| §決策紀錄                           | 新增 | 一列                               |

2026-12-28 依現在的程式改寫過。`error-codes.mdx`、`endpoint-authorization.mdx` 的異動見 `api-contract.md`。

## 資料模型異動

沒有新的表、欄位、索引或 migration：三張審核的表已在 `main`（Alembic revision `e5a8c1d74f20`），本單不動 `alembic heads`。

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`，只在 `annotation_review_draft` 補 `decision_payload` 的結構
- ER：`docs/diagrams/architecture/database-schema.er.json`，沒有異動

| 表                        | 異動     | 欄位／索引                | 波及的表 | Alembic migration 可逆 | SQLite 與 PostgreSQL 的差異 |
| :------------------------ | :------- | :------------------------ | :------- | :--------------------- | :-------------------------- |
| `annotation_review_draft` | 只改說明 | `decision_payload` 的結構 | 無       | 不需要                 | 無                          |

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。給後面幾張單的函式在 `api-contract.md` §給後面的單。

## 權限檢查點

| 規則                                                                           | 在哪裡成立                                                                                           |
| :----------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| 只看路徑上的作用角色；PRD「04 標記清單與標記工作區（審核與仲裁）」審核員 `R/E` | `require_acting_permission(REVIEW_GRANT)`；專案負責人在 PRD 也有這一格，但只用在例外池，這裡回 `404` |
| 讀資料的那個時間點還是審核員                                                   | 同 #1279：和讀任務同一句再確認                                                                       |
| 先送出自己的                                                                   | `own_open_items`，三個端點在讀內容與拿任何鎖之前；以帳號判斷，和歷程的 `own_work_settled` 同一條規則 |
| 只有單位歸他、待審、在名冊上才寫得進去                                         | 拿鎖之前先查，鎖住之後再查                                                                           |
| 草稿只有本人                                                                   | repository 的方法必填成員資格；`tests/lint/test_review_draft_access.py`                              |
| 不說別人有沒有動作                                                             | 沒有欄位；不更新最後活動（V8）                                                                       |
| 不碰答案與切分                                                                 | 題目與宣告欄位只經 `public_values`；欄位用途要是輸入或背景參考；不讀分類清單                         |

## 給別的單

| 單    | 要知道的事                                                                                                                                                                                                                                                       |
| :---- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #776  | 清單的列用 `ReviewerShareRepository`，筆數才會和左欄相同；`annotatorId` 是任務成員的識別碼                                                                                                                                                                       |
| #1229 | 拒絕（自己還沒送出、不能審）同樣先以只讀決定，再依任務、成員資格、名額、單位的順序拿鎖並重查；送出時以 `review_revision` 重算來比 `answer.revision`；共用 `ReviewViewerReader.branch`、`compare`；給審核員看自己先前送出的內容（S332）；已定稿的單位走過哪一條路 |
| #1319 | 不碰：它只問 `review_lock` 的兩個是非                                                                                                                                                                                                                            |
| #1350 | 仲裁的版面接在 `arbitration` 分支；左欄的第 4 種「他裁定過的」補進 `repository/reviewer_share.py` 那一個條件，看帳號、只能看（維護者 2026-12-28 裁定）；爭議中的單位多了之後，先量左欄再決定要不要部分索引                                                       |
| #1406 | 一個人又標又審時不需要特例：送出之後就看得到自己的那一份                                                                                                                                                                                                         |

## 待決

沒有。理由誰會讀到由畫面依標記階段寫（04-02 Q91）；使用中帳號的短碼由帳號識別碼算出、不存（`clarification.md` Q3）。
