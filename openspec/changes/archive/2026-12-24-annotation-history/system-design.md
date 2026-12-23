# System Design

本文件是 change `annotation-history`（issue #774）的後端設計，脈絡基準是同目錄的 `system-analysis.md`；它的 19 題已由主 session 定案（[#774 留言](https://github.com/label-suite/label-suite/issues/774#issuecomment-7962163974)），本文照做，不再列為待決。2026-12-23 併入 `main`（#1147、#1199、#1287、#1294、#1309）之後逐一對過引用的名稱，也對過正在做的 #773；改了什麼在 `clarification.md` §對齊已合併的程式。寫完本文之後的決定（D1 到 D5、Q1、Q2）與修正在 `clarification.md`。文中 A1、R1、J1、L1、G1 這類代號指 `system-analysis.md` §誰看得到什麼 的列。

用詞：**名額**是一筆指派（`task_annotation_assignment` 的一列），也就是一個審核單位的位置。**級別**是一個檢視者對一筆事件看得到多少：看不到、只有事件列、加上內容、再加上耗時。

沒有新端點，`openapi.json` 與前端產生的 client 不變。

## 決定

| #   | 決定                                                                                                        | 沒選的做法                                                                | 這樣做的代價                                                                                                                                       |
| :-- | :---------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1  | 放在既有的 `task` 模組，不另開 `annotation` 模組，見[§放在哪個模組](#放在哪個模組)                          | 新的 `annotation` 模組                                                    | `task` 再多幾個檔案；同一個模組的單不能並行（恢復原並行規則之後）                                                                                  |
| H2  | 一個寫入函式 `record_history`，收「一個人的一次動作」，裡面可以有好幾筆事件                                 | 一次一筆的函式                                                            | 呼叫端要先把整次動作組好；換到「耗時只在第一筆」由結構保證，不靠每張單記得                                                                         |
| H3  | 一個純函式 `level_for` 決定級別；讀取只經 `HistoryReader`；有測試掃描程式，擋下繞過它的讀取                 | 每個端點自己過濾；或把規則寫成 SQL 條件                                   | 規則在 Python，不能在 SQL 裡依「最後動作」排序或篩選。04-01 沒有排序控制項（Q4），篩選看的是完成狀態與審核狀態，所以現在用不到                     |
| H4  | 審核那一側的事實由一個接點 `REVIEW_STANDINGS` 提供，現在回空的結果；缺了就是看得到最少                      | 讓每個端點自己傳布林進來                                                  | 後面的單要換掉這個接點的實作，不能自己另傳。換到同一個人在清單與工作區看到的一定一樣                                                               |
| H5  | 看不到的欄位在回傳型別上就不存在，分三層型別                                                                | 一個型別，看不到的填 `None`                                               | 端點的回應 schema 要寫成三種形狀；換到「漏遮」會變成型別錯誤                                                                                       |
| H6  | 揭露＝試標回合的 `completed_at` 有值，不加欄位                                                              | 新增「已揭露」欄；或看任務狀態                                            | 依賴這個時間寫下之後不清空。#1147 已經在回合結束的交易裡寫它（`RunProgressRepository.end_round`）                                                  |
| H7  | 拿掉「起算時間與耗時成對」的 CHECK，用兩欄的組合分辨三種狀態                                                | 加一欄 `timing_state`                                                     | 四種組合資料庫都收，意義只由寫入函式與字典守住。加欄可以讓資料庫擋住，但會多一份可能互相矛盾的說法，而且 04-01-S150 要的「只有耗時」仍要另開一個值 |
| H8  | 修改與刪除由兩種資料庫的觸發器擋                                                                            | 只靠寫入函式                                                              | 測試要拆掉觸發器才清得了資料；之後在 SQLite 重建這張表要記得補回觸發器                                                                             |
| H9  | 登入紀錄的引用來源由 `app/worker.py` 以字串登記，`account` 的每日工作載入；沒登記就失敗，不當成「沒有引用」 | `account` 直接 import `task`；把清除工作搬到 `task`；在 import 時自動登記 | import-linter 看不到這條依賴，由 `test_worker_assembly.py` 檢查字串對得到實作。理由見[§登入紀錄的清除](#登入紀錄的清除)                            |
| H10 | 累計耗時只給這個單位自己的審核員（指派給他或他審過）；仲裁者看得到單筆耗時，不給累計                        | 仲裁者也給累計                                                            | 仲裁者看不到草稿那幾筆，替他加總會得到比審核員小的數字，違反 04-01 第 64 條「不得靜默少計」（D1）                                                  |

### 放在哪個模組

|                 | `task` 模組內（採用）                                                                                                                                                                            | 新的 `annotation` 模組                                                                                                                               |
| :-------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| 既有的決定      | [ADR-003 D14](../../../../docs/development/adr/003-backend-architecture.mdx#d14-後端業務模組的切分) 與 `backend-modules.mdx` §預定模組與資料表歸屬 都把 `annotation`、`review` 兩組的表歸 `task` | 要改 ADR 與歸屬表                                                                                                                                    |
| 依賴方向        | 名額、回合、成員資格都在同一個模組，直接查                                                                                                                                                       | `annotation` 要讀名額與回合（→ `task`），`task` 的概覽與結案要讀審核狀態（→ `annotation`），形成循環；independence 契約每一處都要加 `ignore_imports` |
| 一個交易        | 寫作答、寫審核、寫歷程、檢查回合完成都在同一個模組的 service                                                                                                                                     | 跨模組的交易，Session 傳來傳去                                                                                                                       |
| #773 與後面的單 | #773（清單外殼）只需要任務與名額；#775、#1317、#1228、#1229、#781、#1259 都已規劃在 `task`                                                                                                       | 每一張都要重新決定放哪                                                                                                                               |
| 代價            | 模組已經很大，靠檔名分組（`history_*`）                                                                                                                                                          | 模組比較小，但邊界切在資料最密的地方                                                                                                                 |

## 分層與類別

### 元件清單

除了標明的檔案，都在 `backend/app/modules/task/`。

| 層         | 元件                                                                        | 異動 | 職責                                                                                                                                                               |
| :--------- | :-------------------------------------------------------------------------- | :--- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Router     | —                                                                           | 無   | 本單沒有端點                                                                                                                                                       |
| 型別       | `history_types.py`                                                          | 新增 | 寫入的輸入、讀取的回傳、`HistoryEntryError`；欄位在 `api-contract.md`                                                                                              |
| 規則       | `history_visibility.py`                                                     | 新增 | 純函式 `level_for`；`HistoryViewer`、`UnitFacts`、`EventFacts`、`ReviewStanding`、`HistoryLevel`。`HistoryViewer` 在 `app/` 裡只有 `HistoryReader.viewer` 可以建立 |
| 規則       | `history_activity.py`                                                       | 新增 | 純函式：由看得到的事件算最後動作、最後活動時間、累計耗時                                                                                                           |
| 規則       | `round_reveal.py`                                                           | 新增 | `is_round_revealed(run_type, completed_at)`；#775 共用                                                                                                             |
| Service    | `service/history_writer.py`                                                 | 新增 | `record_history`                                                                                                                                                   |
| Service    | `service/history_reader.py`                                                 | 新增 | `HistoryReader`；Protocol `ReviewStandingSource`、`NoReviewStandings`、接點 `REVIEW_STANDINGS`                                                                     |
| 規則       | `answer_values.py`、`output_types.json` 的 `presentation` 與 `answer_rules` | 新增 | 作答五種形狀的檢查，連同案例檔，見[§作答的形狀從哪裡來](#作答的形狀從哪裡來)                                                                                       |
| Service    | `service/history_session_references.py`                                     | 新增 | `HistorySessionReferences`，給每日清除用（同步）                                                                                                                   |
| Repository | `repository/history.py`                                                     | 新增 | `HistoryRepository`（非同步）與模組層函式 `referenced_sessions`（同步）；不從 `repository/__init__.py` 匯出                                                        |
| Repository | `repository/memberships.py`                                                 | 沿用 | `TaskMembershipRepository.active_id(task_id, user_id, task_role)`（#1147 已寫好），不另寫                                                                          |
| Repository | `repository/slot_states.py` 的 `slot_state`、`join_slot_state`              | 沿用 | 名額現在的狀態（#773 已合併），用來知道「已送出了嗎」，不另寫一份判斷                                                                                              |
| Model      | `models/history_events.py`                                                  | 修改 | 拿掉成對的 CHECK，加索引                                                                                                                                           |
| Service    | `account` 的 `service/session_references.py`                                | 新增 | Protocol `SessionReferenceChecker`（由 `retention.py` 移來）、合成多個來源的 `CombinedSessionReferences`、`load_session_references(app)`                           |
| Service    | `account` 的 `service/retention.py`                                         | 修改 | 拿掉 `NoSessionReferences` 與建構參數 `references`；`purge_login_sessions(references)` 改成必填參數                                                                |
| Task       | `account` 的 `tasks.py`                                                     | 修改 | `purge_login_sessions` 以 `load_session_references(self.app)` 取得 checker 再交給 service                                                                          |
| 組裝       | `app/worker.py`                                                             | 修改 | `SESSION_REFERENCE_SOURCES`，寫進 `celery_app.conf.session_reference_sources`                                                                                      |

**沿用**：`core` 的 `Base`、`UtcDateTime`、`TaskRole`；`task` 的 `HISTORY_ACTIONS`、`ANSWER_CHANGING_ACTIONS`、`OutputTypeCatalog`；`service/member_directory.py`（姓名與短碼，`task` → `account` 已有的那一條 `ignore_imports`）。

**新增前搜過什麼**：全後端沒有讀寫 `annotation_history_event` 的程式；`AuditRecorder` 的做法（呼叫端的交易、程式錯誤的例外、不含值的訊息）照抄，但不共用：兩張表的欄位與保留規則不同，字典寫明不可合併。`SessionReferenceChecker` 只有 `account` 一處定義。

### 類別圖

```mermaid
classDiagram
  direction LR
  class record_history {
    <<新增 service 模組層函式>>
    +record_history(db AsyncSession, write HistoryWrite) tuple~UUID~
  }
  class HistoryReader {
    <<新增 service>>
    +__init__(db AsyncSession, *, standings ReviewStandingSource = REVIEW_STANDINGS)
    +viewer(task_id UUID, user_id UUID, acting_role TaskRole) HistoryViewer | None
    +timeline(viewer HistoryViewer, assignment_id UUID) tuple~HistoryRow~
    +activity(viewer HistoryViewer, assignment_ids Collection~UUID~) Mapping~UUID, UnitActivity~
  }
  class ReviewStandingSource {
    <<新增 Protocol>>
    +standings(db AsyncSession, viewer HistoryViewer, assignment_ids Collection~UUID~) Mapping~UUID, ReviewStanding~
  }
  class NoReviewStandings
  class ReviewStanding {
    <<新增 value object，預設全為 False>>
    +reviews bool
    +arbitrates bool
    +arbitrated bool
    +rules bool
  }
  class history_visibility {
    <<新增 純函式>>
    +level_for(viewer HistoryViewer, unit UnitFacts, event EventFacts, *, use HistoryUse) HistoryLevel
  }
  class HistoryViewer {
    <<新增 value object，只由 HistoryReader.viewer 建立>>
    +task_id UUID
    +user_id UUID
    +membership_id UUID
    +role TaskRole
  }
  class answer_values {
    <<新增 純函式>>
  }
  class round_reveal {
    <<新增 純函式>>
    +is_round_revealed(run_type RunType | None, completed_at datetime | None) bool
  }
  class history_activity {
    <<新增 純函式>>
    +latest(events) EventHeader | None
    +total_time(events) TotalTime
  }
  class HistoryRepository {
    <<新增 repository>>
    +lock_units(task_id UUID, assignment_ids Collection~UUID~) dict~UUID, UUID~
    +member_role(task_id UUID, membership_id UUID) TaskRole | None
    +frozen_configs(units) dict~UUID, dict~
    +last_event_nos(units) dict~UUID, int~
    +units_of_items(task_id UUID, assignment_ids Collection~UUID~) list~UnitRow~
    +headers(units) list~EventHeader~
    +contents(event_ids Collection~UUID~) dict~UUID, EventContent~
  }
  class referenced_sessions {
    <<新增 repository 模組層函式，同步>>
    +referenced_sessions(db Session, session_ids Sequence~UUID~) set~UUID~
  }
  class HistorySessionReferences {
    <<新增 service，同步>>
    +referenced(db Session, session_ids Sequence~UUID~) set~UUID~
  }
  class SessionReferenceChecker {
    <<Protocol，account>>
    +referenced(db Session, session_ids Sequence~UUID~) set~UUID~
  }
  class CombinedSessionReferences {
    <<新增 account service>>
    +referenced(db Session, session_ids Sequence~UUID~) set~UUID~
  }
  class AccountRetentionService {
    <<修改 account service>>
    +purge_login_sessions(references SessionReferenceChecker) RetentionOutcome
  }
  class AnnotationHistoryEvent {
    <<model>>
    +id UUID
    +task_id UUID
    +run_id UUID
    +assignment_id UUID
    +event_no int
    +actor_membership_id UUID
    +actor_task_role str
    +account_session_id UUID | None
    +action str
    +output_key str | None
    +reason str
    +result_snapshot dict | None
    +started_at datetime | None
    +lead_time_ms int | None
    +occurred_at datetime
    +annotation_record_id UUID | None
    +review_revision_id UUID | None
    +arbitration_vote_id UUID | None
    +exception_resolution_id UUID | None
  }
  record_history --> HistoryRepository
  HistoryReader --> HistoryRepository
  HistoryReader --> ReviewStandingSource
  HistoryReader ..> history_visibility
  HistoryReader ..> history_activity
  HistoryReader ..> round_reveal
  HistoryReader ..> HistoryViewer : 唯一的建立者
  record_history ..> answer_values : 快照的形狀
  NoReviewStandings ..|> ReviewStandingSource
  ReviewStandingSource ..> ReviewStanding
  HistoryRepository --> AnnotationHistoryEvent
  referenced_sessions --> AnnotationHistoryEvent
  HistorySessionReferences --> referenced_sessions
  HistorySessionReferences ..|> SessionReferenceChecker : 結構相符，不 import
  CombinedSessionReferences ..|> SessionReferenceChecker
  AccountRetentionService --> SessionReferenceChecker
```

## 寫入

`record_history(db, write)` 是唯一會新增事件的函式。`HistoryWrite` 是一個人的一次動作：誰、當時的任務角色、登入紀錄、完成時間、耗時，加上一筆以上的 `HistoryItem`。欄位見 `api-contract.md`。

依序做：

1. 檢查輸入（下表，快照的形狀除外）。不過就丟 `HistoryEntryError`，還沒碰資料庫
2. 鎖住所有相關名額：`SELECT … FOR UPDATE`，依 `id` 遞增；SQLite 不產生子句，寫入的人在檔案的寫入鎖上排隊（WAL，最多等 60 秒），讀取不受影響。少了任何一個（不存在或不屬於這個任務）也丟 `HistoryEntryError`。同一步讀操作者那一列成員資格的任務角色（只讀不鎖），不是這個任務的成員，或和 `actor_task_role` 不同，就拒絕（`actor_role`）
3. 有快照時，讀這些名額那一輪凍結的設定（執行 → 發布週期 → 設定版本，一句查詢），取出預期的維度名稱，再檢查快照的形狀。不過同樣丟 `HistoryEntryError`，還沒寫任何東西
4. 讀每個名額目前最大的 `event_no`，照 `items` 的順序往下編
5. 新增、flush。**不 commit、不 rollback**：呼叫端回復，事件就一起消失

第 2 步在呼叫端已經鎖過時沒有代價。呼叫端仍**必須**自己先鎖好，順序是 `task` → 自己的 `task_membership` → 名額 → `annotation_record`，**可以跳過某一層，不可以倒過來**：

- 存草稿與提交**不鎖 `task`**，從自己的成員資格開始（#1147 依此設計）
- 收尾動作（審核、仲裁、負責人裁定、例外）由既有的 `ClosingActionRunner.run`（`service/closing_actions.py`）先鎖 `task`，再在 `write` 裡鎖名額

歷程一定最後寫。沒先鎖而靠這一步補鎖，編號仍然對，但順序倒過來，可能和成員交接互相等待。唯一鍵 `(run_id, assignment_id, event_no)` 是最後一道。

| 檢查           | 規則                                                                                                                                                                                                                                                                                                                                                                             |
| :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 動作與角色     | 八種之一；`draft_saved`、`submitted` 只有標記員；`modified`、`accepted`、`bypassed` 只有審核員；`adjudicated` 是審核員（即仲裁者）或專案負責人；`exception_resolved`、`excluded` 只有專案負責人。角色要和成員資格那一列的角色相同                                                                                                                                                |
| 快照           | `submitted`、`modified`、`adjudicated` 一定要有；`accepted`、`bypassed`、`exception_resolved` 由呼叫端以**沒有預設值**的 `answer_changed` 說明，改過就一定要有；`draft_saved`、`excluded` 一定不能有                                                                                                                                                                             |
| 快照的形狀     | 完全照字典 §`annotation_record` 的「`answer_payload` 的結構」，用 `answer_values.py` 檢查，**快照不等於提交**，寬嚴依動作而定，見[下面](#快照用哪一種寬嚴)：頂層只有 `outputs`，每一筆恰好四個鍵，`kind` 在輸出類型目錄裡，`value` 是它登錄的那一種形狀。多一個或少一個鍵就拒絕，所以原文、資料集欄位、項目識別與切分沒有地方放                                                  |
| `value` 裡的鍵 | 任何深度都不得出現受保護的鍵名：標準答案（`gold`、`goldAnswer`、`groundTruth`、`expected`）、測試集標記（`isTest`、`testSet`、`split`）、原文與欄位（`sourceText`、`datasetItemId`、`fields`、`metadata`）、`email`；比對前去掉底線與大小寫。只比鍵、不比值。使用者取的名稱（標籤、維度）只在值裡（D5），所以維度叫 `split` 不受影響。形狀檢查已經擋住多出來的鍵，這一條是第二道 |
| 輸出類型       | 有給就必須在輸出類型目錄裡。`draft_saved`、`submitted` 是整筆，留空；其他六種都必填：審核、仲裁、例外收尾與排除都是針對某一種輸出類型做的                                                                                                                                                                                                                                        |
| 理由           | 一定要給字串，沒有就是空字串；`draft_saved`、`submitted` 一律空字串（「無法判定」的理由在快照裡）                                                                                                                                                                                                                                                                                |
| 來源           | 一個 `source_id`，放進哪一欄由動作決定，不由呼叫端選                                                                                                                                                                                                                                                                                                                             |
| 耗時           | 每一個人的每一次動作都要帶「量到」或「未知」，兩種都有起算時間，專案負責人也一樣（Q1）；只寫進第一筆，後面幾筆由函式留空，呼叫端選不到「沒有」。數字在 0 到 2147483647 毫秒，超出就拒絕。**耗時不合理不該擋下作答**：存草稿與提交由呼叫端先把量不到、負的、過大或比經過的時間還長的改成「未知」再交進來（#1321）                                                                 |
| 文字           | 理由與快照裡任何字串都不得含 NUL（`\u0000`）或不成對的代理字元：PostgreSQL 存不進去，SQLite 存得進去，在這裡擋下兩邊才一樣                                                                                                                                                                                                                                                       |

- 沒有姓名與 Email 的欄位：只收成員資格的識別碼，外鍵保證是同一個任務的成員。登入紀錄不確定就給 `None`，不由函式去猜。
- **擋不住的**：程式分不出一段文字是不是抄自原文。寫入端必須把**已通過作答驗證的內容**交進來；要看設定或原文才知道的（標籤在不在設定裡、位置有沒有超出原文）由 #1317 查，本單擋的是形狀與鍵名。
- **錯誤不帶使用者的文字**：訊息只有原因代碼、動作，與**固定名單裡**的鍵名（受保護鍵名與字典的固定鍵名）。其他鍵名可能是使用者打的字，一律不帶，只說形狀不對。
- 這些檢查是最後一道，不過就是 `500`。使用者造得出來的情況（NUL、不在目錄裡的輸出類型、缺起算時間）**由呼叫端在請求檢查時先擋成 `422`**；耗時超出範圍由呼叫端改成「未知」或擋成 `422`，見 `api-contract.md`。
- 「兩者皆非」用 `adjudicated`，快照是裁定前的樣子；它是不是兩者皆非由仲裁票決定（#781），歷程不加欄位。

### 快照用哪一種寬嚴

`answer_values.py` 的檢查有五個參數，都沒有預設值，由 `record_history` 決定，呼叫端不選也不傳：

| 參數                                                                                       | `submitted`          | 其他有快照的動作     | 為什麼                                                                                                                       |
| :----------------------------------------------------------------------------------------- | :------------------- | :------------------- | :--------------------------------------------------------------------------------------------------------------------------- |
| `bypass_reason_required`：勾了「無法判定」時，理由是不是必填                               | `True`               | `False`              | 只有標記員提交時規格要求理由。仲裁採用審核員的「無法裁決」，或例外收尾定為無法判定時，那一份作答是裁定的結果，沒有人寫過理由 |
| `empty_lists_allowed`：清單（標籤、範圍、關係）可不可以是空的                              | `False`              | `True`               | 逐項採用之後，每一項都可能不留，結果就是空清單。`scores` 不在此列，一律至少一筆                                              |
| `draft`：還沒作答算不算對                                                                  | `False`              | `False`              | 已存草稿沒有快照，所以歷程用不到 `True`                                                                                      |
| `expected_dimensions`：每一種評分輸出該有哪些維度，`Mapping[str, tuple[str, ...]] \| None` | 凍結設定的名稱       | 凍結設定的名稱       | 快照是動作之後的**完整作答**，缺一個或多一個維度都拒絕；只比名稱，不比順序                                                   |
| `expected_outputs`：該有哪些輸出類型、依什麼順序，`tuple[str, ...] \| None`                | 凍結設定的 `outputs` | 凍結設定的 `outputs` | 少一種、多一種或順序不同都拒絕；草稿也一樣，還沒作答的那一種 `value` 是 `null`                                               |

- **歷程沒有任何動作給 `None`**。`None` 是給「只有一個爭議項的定案值」用的，那是 #781 自己檢查那一票或那一筆收尾時的事；仲裁定案與例外收尾交給歷程的快照，仍是把那一項放回去之後的整份作答，其他維度照原樣。「兩者皆非」也是整份
- **由函式自己讀設定**，不請呼叫端傳：四張單各傳一次，有一張傳成 `None`，缺維度就安靜地存進去了，而事件不能改。代價是有快照的動作多一次查詢
- 從設定取名稱的純函式 `dimension_names(config)` 也放在 `answer_values.py`，#1258 讀作答時用同一個；它看 `output_settings.json` 宣告的 `dimension`、`dimension_list` 欄位，不看輸出類型的名稱
- 不論哪種動作都不放寬的：四個鍵都要在、`value` 只有在 `bypassed` 時是 `null`、每一筆的鍵與位置、同一份作答裡合併鍵不重複
- 案例檔兩種寬嚴都要有會成立的例子：「無法判定、沒有理由」（空字串與只有空白各一例）與「空清單」提交時拒絕、裁定時接受；兩個維度只有一個，給了名稱就拒絕、給 `None` 時接受；維度順序不同仍接受

### 作答的形狀從哪裡來

形狀、鍵名、位置單位與合併鍵的本體在資料表字典 `annotation_record` §`answer_payload` 的結構，已經從 #1258（change `task-progress-results`）的規劃帶進本分支，只多寫明「只有空白的理由也算沒填」；本文不重抄。**檢查它的程式由本單建**，#1258 之後沿用（`clarification.md` M11）。

| 檔案                                              | 異動 | 做什麼                                                                                                                                                                                                                           |
| :------------------------------------------------ | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/app/modules/task/answer_values.py`       | 新增 | `check_answer_payload`（上面五個參數，錯誤一次全部回）、五種形狀（標籤、評分、範圍、關係、文字）讀出的型別與 `dimension_names(config)`；介面在 `api-contract.md` §檢查作答的形狀。只收形狀與規則，不看輸出類型的名稱，不讀資料庫 |
| `output_types.json`、`output_types.py`            | 修改 | 每種輸出類型加 `presentation` 與 `answer_rules`；沒有寫、不認得或不屬於那種形狀的項目，服務起不來。`getTaskOutputTypeCatalog` 的回應不變                                                                                         |
| `output_settings.py`                              | 修改 | 載入時檢查（檢查的函式在 `output_settings_parts.py`，因為這個檔案快到行數上限）`answer_rules` 裡「值是設定欄位名」的項目指得到欄位，現在是 `overlap_setting`                                                                     |
| `backend/tests/contracts/answer_value_cases.json` | 新增 | 三組案例：整筆作答、兩筆算不算同一筆、碼位與 UTF-16 位置的對照。快照的測試直接讀它，不另寫一份正確的作答                                                                                                                         |
| `backend/tests/unit/task/test_answer_values.py`   | 新增 | 跑案例檔全部，加 `dimension_names`                                                                                                                                                                                               |

- `answer_rules` 第一版的三個項目（`max_paths`、`positions_required`、`overlap_setting`）與留給 #1317 的位置，在 `design.md` D7
- 使用者取的名稱不當鍵；`start`、`end` 是 Unicode 碼位，歷程原樣存、不換算，比對差異的 #1351 用同一個單位
- 要看設定或原文才查得到的不在這裡：標籤在不在設定裡、單一標籤只有一層、分數範圍、選取數上限、能不能相交、位置有沒有超出原文，由 #1317 查

### 後面的單怎麼呼叫

`ClosingActionRunner`、`LockedRun`（`closing.py`）與 `replay` 已在 `main`。在 `write` 裡呼叫時，`task_id`、`actor_membership_id` 與 `at` 取自 `LockedRun` 的 `task_id`、`membership_id` 與 `now`，Session 是同一個請求的。`run` 在 `write` 之後檢查交易還開著，所以 `record_history` 不得 commit；它本來就不會。存草稿與提交**不是收尾動作，不經過 `run`**。

| 單    | 什麼時候                                                                                                                           | 給什麼                                                                                                            |
| :---- | :--------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------- |
| #1317 | 在存草稿、提交**自己的交易**裡：更新並鎖住自己的成員資格 → 鎖名額並確認受派者仍是自己 → 讀並寫作答紀錄 → `record_history` → commit | 一次動作一筆；提交帶整筆作答的快照。改過再送是同一個名額的**第二筆「已送出」**                                    |
| #1228 | **不呼叫**：審核草稿不留事件                                                                                                       | —                                                                                                                 |
| #1229 | 送出審核，在 `write` 裡                                                                                                            | 逐輸出類型一筆，`items` 有幾種就幾筆                                                                              |
| #781  | 送出仲裁、例外收尾、排除，在 `write` 裡                                                                                            | 每個爭議項一筆；自訂答案連帶收尾與被取代的各一筆，可以跨名額；每一筆都帶輸出類型；「排除於資料集」只寫 `excluded` |
| #1259 | 負責人裁定，在 `write` 裡                                                                                                          | `adjudicated`，角色 `project_leader`；請求同樣必帶起算時間（Q1）                                                  |

**重送不會多寫一筆**，由每個動作自己保證，`record_history` 不判斷重複：

- **提交**：鎖到名額之後才讀作答紀錄。
  - 內容和已送出的相同：回原結果，不寫紀錄、也不呼叫 `record_history`。兩個相同的請求同時到，後到的等到鎖之後走同一條路；一個名額至多一份未放棄紀錄的部分唯一索引是第二道。#1317 以兩條真的連線測「同內容只有一筆已送出」
  - 內容不同、版本相符、審核員還沒送出審核：更新同一份紀錄、版本加一，**再寫一筆「已送出」**，時間與快照都是這一次的（維護者 2026-12-23，[#1321](https://github.com/label-suite/label-suite/issues/1321)）。`record_history` 不必改：它本來就不判斷重複，同一個名額可以有好幾筆「已送出」
  - 內容不同，而版本不符、審核員已經送出審核，或他現在在同一個任務也是啟用中的審核員或專案負責人：拒絕，三種都不寫。最後一種是維護者 2026-12-23 的裁定（04-02 Q83，在分支 `docs/spec-save-and-submit`）：他送出就定下來，因為送出之後看得到別人的答案
- **存草稿**：版本號對不上就拒絕，不寫事件；內容和存著的相同也不寫事件（04-02 Q80），還沒有任何紀錄時第一次一定寫
- **收尾動作**：`replay` 查到已經成立就回原結果，不經過 `write`

## 讀取

### 級別

`level_for(viewer, unit, event, *, use)` 是唯一的判斷，純函式、不碰資料庫。`use` 是這次要拿來做什麼：`"timeline"`（工作區的操作紀錄與由它推導的畫面）或 `"activity"`（清單的處理狀況），由 `HistoryReader` 的方法給，端點不選。四級依序包含：

| 級別      | 給什麼                                                                                         |
| :-------- | :--------------------------------------------------------------------------------------------- |
| `hidden`  | 整筆不在輸出裡，沒有記號，也不計數                                                             |
| `row`     | 角色、姓名、時間、動作                                                                         |
| `content` | 加上輸出類型、理由、快照（作答摘要由快照產生），以及兩項只給端點內部用的：來源識別與操作者序號 |
| `timed`   | 加上耗時                                                                                       |

輸入：

| 輸入                              | 內容                                                                                                                                               | 從哪裡來                                                  |
| :-------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------- |
| `HistoryViewer`                   | 任務、帳號、成員資格識別碼、**目前的作用角色**                                                                                                     | `HistoryReader.viewer` 自己查有效的成員資格；別處不得建立 |
| `UnitFacts` 的名額部分            | 受派者、執行類型、回合是否已揭露、名額是否已送出（`slot_state`）                                                                                   | `HistoryReader` 自己查，現在就是真的                      |
| `UnitFacts` 的 `own_work_settled` | 檢視者這個**帳號**在同一筆、同一次執行裡，沒有「指派給他標記而且還沒送出」的名額。只存草稿算還沒送出；沒有預設值，不知道就是否                     | 同上，由同一句名額查詢得到                                |
| `ReviewStanding`                  | `reviews`：指派給他或由他送出過審核；`arbitrates`：爭議中而且他有仲裁資格；`arbitrated`：他仲裁過而且已定稿；`rules`：在他的例外處置或負責人裁定裡 | `REVIEW_STANDINGS`，同一筆資料的每個名額各一份            |
| `EventFacts`                      | 動作、操作者的成員資格與當時的角色                                                                                                                 | 事件本身                                                  |

規則由上往下，先中先贏；**沒有任何一條中就是 `hidden`**：

| 檢視者             | 條件                                                       | 級別                                    | 對應       |
| :----------------- | :--------------------------------------------------------- | :-------------------------------------- | :--------- |
| 標記員             | 名額目前不是他的                                           | `hidden`                                | A2、A7、G5 |
| 標記員             | 事件是他以標記員身分做的                                   | `content`                               | A1         |
| 標記員             | 事件是別的標記員做的                                       | `hidden`                                | A2         |
| 標記員             | 正式標記，或試標回合已揭露                                 | `row`                                   | A4、A5     |
| 標記員             | 其他（未揭露、看不出是哪一次執行或哪一回合）               | `hidden`                                | A3、A6     |
| 審核員、專案負責人 | `own_work_settled` 不成立                                  | `timeline` 是 `hidden`；`activity` 見下 | O1、O2     |
| 審核員             | 名額還沒送出                                               | `hidden`                                | 第 14 題   |
| 審核員             | `reviews`                                                  | `timed`                                 | R1、R3     |
| 審核員             | 事件是「已存草稿」                                         | `hidden`                                | 第 14 題   |
| 審核員             | 這個名額 `arbitrates` 或 `arbitrated`                      | `timed`                                 | J1、J2、J4 |
| 審核員             | 同一筆資料有名額 `arbitrates`，而且事件是標記員做的        | `timed`                                 | J1         |
| 審核員             | 其他                                                       | `row`                                   | R2、R4、J3 |
| 專案負責人         | 名額已送出、事件不是「已存草稿」、同一筆資料有名額 `rules` | `content`                               | L1、L2     |
| 專案負責人         | 其他                                                       | `hidden`                                | L3         |

- G1、G2：`viewer()` 查不到有效成員資格就回 `None`，沒有檢視者就沒有東西可讀。系統管理員沒有任務角色，走同一條。
- G3：只看交進來的作用角色；同一人的另一個角色是另一個成員資格，不會混進來。
- G4：審核草稿沒有事件可給。
- **O1、O2：先交自己的標記**（規格 04-02 §歷程的分層遮蔽 第 9 條、04-01 §自己還沒送出標記的那幾筆，維護者 2026-12-23）。審核員、仲裁者或處置例外的專案負責人，自己也被指派標記同一筆、還沒送出時，那一筆的**每一個**名額都看不到：歷程是空的，內容、理由與耗時都沒有。送出之後照上表。看的是帳號，不是成員資格：標記員與審核員是兩列成員資格，同一個人。
- R4 的檢視者仍要是這個任務的有效審核員。
- 仲裁者定稿後仍看不到「已存草稿」：第 10 題與第 14 題各說一半，採較嚴的那一邊（J4）。
- 做事的人被停用不影響他的事件；只有檢視者的資格會。

### 清單和操作紀錄不同的兩處

`activity` 用同一張表，只有兩處不同，都寫在 `level_for` 裡：

| 檢視者                            | 在 `timeline`                      | 在 `activity`                                                            | 規格                                     |
| :-------------------------------- | :--------------------------------- | :----------------------------------------------------------------------- | :--------------------------------------- |
| 標記員，事件不是自己的            | 揭露後與正式標記是 `row`（A4、A5） | **一律 `hidden`**：清單只看得到自己的動作，揭露之後也一樣（A8）          | 04-01 §處理狀況 第 49 條、Q47            |
| 審核員，`own_work_settled` 不成立 | `hidden`（O1）                     | 照上表算出的級別，**至多 `row`**：最後動作與時間照給，沒有累計耗時（O3） | 04-01 §自己還沒送出標記的那幾筆 第 91 條 |

專案負責人沒有審核員那種清單，`own_work_settled` 不成立時兩種用途都是 `hidden`。

### 之後再加的用途：標記結果

規格 03-03 §標記結果 讓審核員與專案負責人看得到每一個條目的審核歷程，比上表寬（R4、L3）。**本單不做**，只定規則，由 #1259 實作（Q2）：

- `use` 多一個值「標記結果」，由 `HistoryReader` 的新方法給；`timeline` 與 `activity` 的結果一格都不變
- 這個用途只給審核員與專案負責人。標記員指定它時什麼都拿不到
- G1 到 G5 與 O1、O2 照舊：要有有效的成員資格、只看目前的作用角色、不跨回合、還沒送出的審核判斷沒有事件可給
- 不得另外直接讀審核的資料表來拼歷程，也不得另開一個讀歷程表的函式；下面的掃描照擋

### 只有一個出口

- `HistoryRepository` 只給 `history_writer.py` 與 `history_reader.py` 用；`EventHeader`、`EventContent` 不從 `service/__init__.py` 匯出。
- `backend/tests/lint/test_history_access.py`（目錄自動標 `lint`）用 `ast` 掃描整個 `app/`，每一條各附一個會失敗的反例：

| 規則                                                                                                                                   | 擋什麼                               |
| :------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------- |
| `AnnotationHistoryEvent` 只准出現在 `models/` 與 `repository/history.py`；docstring 以外的字串 `annotation_history_event` 只准在 model | 直接查表                             |
| `repository.history` 只准被三個 `history_*` service import                                                                             | 繞過 service                         |
| `HistoryViewer(…)`、`dataclasses.replace` 出來的檢視者只准在 `service/history_reader.py`                                               | 自己組一個檢視者，跳過成員資格的檢查 |
| `app/` 裡任何呼叫都不得給 `HistoryReader` 傳 `standings=`；這個參數只能以名稱傳                                                        | 自己帶一份比較寬的審核事實           |

- 傳 `standings` 只留給測試。正式的事實只能換 `history_reader.py` 裡的 `REVIEW_STANDINGS`。
- #1258 讀作答的 `AnswerViewer` 是同一種規則，由它自己的掃描守。
- 掃描擋不住刻意拼出表名或改掉屬性的寫法；那一種由審查擋。

### `timeline`

順序是固定的：完成時間由新到舊；時間相同時依名額識別碼分開，同一個名額內 `event_no` 大的在前，最後依事件識別碼。讀法：

1. 讀這個名額所在的那一筆資料、**同一次執行**的所有名額，連同受派者與他的帳號、名額的狀態、執行類型與回合的 `completed_at`。別的回合在這一步就不在範圍裡（G5）。標記員只留下自己受派的
2. 問 `REVIEW_STANDINGS`
3. 讀這些名額的事件，**只選不含內容的欄位**，逐筆判級別
4. 只為 `content` 以上的事件讀輸出類型、快照、理由與來源識別，並給操作者序號：同一次回應裡同一個**帳號**同一個號碼（同一人以兩個角色留下的事件也同號，不看成員資格），從 1 起，**只在看得到內容的事件裡編**，所以不會跳號
5. 經 `member_directory` 取姓名；已刪除的給短碼，不給 Email

來源識別讓 #1351 認出「兩者皆非」（去查那一張仲裁票，04-02-S360）與哪幾筆屬於同一個爭議項；操作者序號讓它分得出同名的兩個人，才能照「同一操作者相鄰兩筆」算差異。兩項都**不得放進端點的輸出**。

看不到的內容因此不會離開資料庫。`event_no` 不放進回傳：編號跳號會讓標記員看出中間少了幾筆。

### `activity`：清單一頁的最後動作

給至多 100 個名額，超過丟 `ValueError`。查詢次數固定，不隨筆數增加：名額與回合一次、審核事實一次（現在不查）、事件一次；空集合不查。回傳只含看得到至少一筆事件的名額。

- **和 `timeline` 用同一組事實**：「同一筆資料有名額在爭議中」「有名額輪到他裁定」「他自己還有沒送出的標記」要看同一筆的全部名額，所以名額那一次查詢連同一筆、同一次執行的其他名額一起讀，審核事實也問全部；事件只讀這一頁要的名額。兩個方法用同一個組出 `UnitFacts` 的函式。測試對每一種檢視者斷言：`activity` 的最後動作與時間，等於 `timeline` 裡那個名額最新的一筆；**例外只有[上面那兩處](#清單和操作紀錄不同的兩處)**，各有自己的測試。標記員仍只留自己受派的

- **最後動作、最後活動時間**取這個檢視者看得到的最新一筆，算在那個名額上；看不到的事件不影響它，所以時間也不會洩漏「有人動過」。
- **累計耗時**只給 `reviews` 而且這一次每一筆都是 `timed` 的人（H10）：同一個帳號、同一個起算時間取最大；不同的相加；只有耗時沒有起算時間的各自加；有任何一筆「未知」，整個就是「未知」；全部都沒有耗時，就是「沒有紀錄」，不是 0。04-01-S150 的例子得到 145 秒。

二十萬筆資料、每筆三個名額時，事件有數百萬列。一頁的事件用既有唯一鍵 `(run_id, assignment_id, event_no)` 的前兩欄找，讀到的列數只和這一頁有關，兩種資料庫都一樣，不必為讀取加索引。它有大量資料的測試：斷言查詢次數不變，並以 `EXPLAIN` 確認沒有整張掃描。

### 揭露

`is_round_revealed(run_type, completed_at)`：試標而且 `completed_at` 有值。

- 這個時間在回合轉入「等待 IAA 確認」的同一個交易寫下（#1147 已落地），之後不清空，所以開下一回合、退回草稿、進正式標記都不會收回。
- 不看 `iaa_computation_status`（和 IAA 算完沒有無關），也不看任務狀態。
- 退回草稿時還沒結束的回合沒有這個時間，永遠不揭露。
- #775 的試標歷史回饋用同一個函式，以回合（輪次加回合編號）為單位判斷，不自己讀 `completed_at` 下結論。

## 耗時的三種狀態

| 狀態                             | `started_at` | `lead_time_ms` | 誰會寫                                               | 呈現               |
| :------------------------------- | :----------- | :------------- | :--------------------------------------------------- | :----------------- |
| 量到                             | 有           | 有             | 每次動作的第一筆                                     | 數字               |
| 未知                             | 有           | 空             | 每次動作的第一筆，頁面沒有可信的數                   | 「未知」           |
| 沒有                             | 空           | 空             | 同一次動作的第二筆起；不分角色，第一筆一定不是這一種 | 不顯示             |
| 量到但沒有起算時間（只有舊資料） | 空           | 有             | 寫入函式不產生；測試用準備資料                       | 數字，各自加進累計 |

四種組合都合法，所以那條 CHECK 是**拿掉**，不是改寫；`lead_time_ms >= 0` 留著。耗時從不由登入紀錄或事件時間推算。

## 關鍵情境

本單不擁有規格頁的驗收標準；下面的名稱供 `specs` 沿用。Client 端由後面的單提供，圖從呼叫端的 service 畫起。

### Scenario: 一次送出的多筆事件一起成立或一起退回

```mermaid
sequenceDiagram
  participant Caller as 呼叫端 service（#1229 等）
  participant W as record_history
  participant Repo as HistoryRepository
  participant DB
  Caller->>DB: 鎖定、寫自己的結果（同一個交易）
  Caller->>W: record_history(db, HistoryWrite)
  W->>W: 檢查動作、角色、鍵名、文字、耗時
  alt 檢查不過
    W-->>Caller: HistoryEntryError（只有代碼與固定名單的鍵名）
    Caller->>DB: rollback，自己的結果也不成立
  else 通過
    W->>Repo: lock_units（依 id 遞增）、member_role；有快照時 frozen_configs，再檢查快照形狀
    Repo->>DB: SELECT … FOR UPDATE（SQLite 無子句）
    W->>Repo: last_event_nos
    W->>DB: INSERT 每筆事件，耗時只在第一筆；flush
    W-->>Caller: 事件識別碼
    Caller->>DB: commit；失敗時事件與結果一起消失
  end
```

### Scenario: 回合還沒揭露時標記員只看得到自己的事件

```mermaid
sequenceDiagram
  participant Caller as 呼叫端 service（#775、#1351）
  participant R as HistoryReader
  participant S as REVIEW_STANDINGS
  participant V as level_for
  participant Repo as HistoryRepository
  participant DB
  Caller->>R: viewer(task_id, user_id, "annotator")
  R->>DB: 有效的成員資格
  alt 沒有有效資格
    R-->>Caller: None（端點回 404）
  end
  Caller->>R: timeline(viewer, assignment_id)
  R->>Repo: units_of_items
  Repo->>DB: 名額、執行類型、回合 completed_at
  opt 名額不是他的，或不存在
    R-->>Caller: 空的結果
  end
  R->>S: standings（標記員用不到，仍走同一條）
  R->>Repo: headers（不含快照、理由）
  R->>V: 逐筆判級別
  Note over R,V: completed_at 為空：審核、仲裁與例外的事件都是 hidden
  R->>Repo: contents（只有 content 以上的識別碼）
  Repo->>DB: SELECT 輸出類型、快照、理由、來源識別
  R-->>Caller: 只有自己的事件，型別上沒有耗時
```

### Scenario: 清單一頁的最後動作用固定次數的查詢

```mermaid
sequenceDiagram
  participant Caller as 呼叫端 service（#775、#776）
  participant R as HistoryReader
  participant S as REVIEW_STANDINGS
  participant Repo as HistoryRepository
  participant DB
  Caller->>R: activity(viewer, 一頁的名額)
  alt 超過 100 個
    R-->>Caller: ValueError（呼叫端的程式錯誤）
  end
  R->>Repo: units_of_items
  Repo->>DB: 一次查詢，含同一筆資料的其他名額
  R->>S: standings
  R->>Repo: headers
  Repo->>DB: 一次查詢，走 (run_id, assignment_id, event_no)
  R->>R: 判級別，再算最後動作；reviews 才算累計耗時
  R-->>Caller: 名額 → UnitActivity，看不到任何事件的名額不在裡面
```

### Scenario: 每日清除對被引用與沒被引用的登入紀錄各走各的

```mermaid
sequenceDiagram
  participant T as purge_login_sessions（task）
  participant L as load_session_references(self.app)
  participant Svc as AccountRetentionService
  participant C as CombinedSessionReferences
  participant H as HistorySessionReferences
  participant DB
  T->>L: 讀 conf.session_reference_sources
  alt 沒有登記任何來源，或字串對不到實作
    L-->>T: 例外，工作記為失敗，什麼都沒刪
  end
  T->>Svc: purge_login_sessions(references)
  loop 每一批至多 500 筆
    Svc->>DB: 選出到期的登入紀錄
    Svc->>C: referenced(db, ids)
    C->>H: 每個來源各問一次，取聯集
    H->>DB: SELECT DISTINCT account_session_id … IN (ids)
    alt 任何一個來源出錯
      C-->>Svc: 原樣丟出，這一批 rollback，不刪也不清
    end
    Svc->>DB: 沒被引用的刪除，被引用的只清 source_info
    Svc->>DB: commit
  end
```

## 登入紀錄的清除

- **只查是不是被引用**：`SELECT DISTINCT account_session_id … WHERE account_session_id IN (…)`，不讀事件的其他欄位，所以不經過 `HistoryReader`。
- **先查、後刪**，查詢失敗時那一批還沒有任何刪除。外鍵的 `RESTRICT` 仍是第二道。
- **接在真的會跑的那一條路上**：`app/worker.py` 加

  ```python
  SESSION_REFERENCE_SOURCES: tuple[str, ...] = (
      "app.modules.task.service.history_session_references:HistorySessionReferences",
  )
  celery_app.conf.session_reference_sources = SESSION_REFERENCE_SOURCES
  ```

  beat、worker 與 `run_daily_jobs` 指令用的都是這一個 app。自訂的 `conf` 鍵已實際試過可以存取。

- **為什麼用字串**：`tests/unit/test_worker_assembly.py` 規定 import `app.worker` 時不得載入任何業務模組，`DAILY_JOBS` 與 `TASK_MODULES` 也因此都是字串。

| 沒選的做法                        | 為什麼不選                                                                                  |
| :-------------------------------- | :------------------------------------------------------------------------------------------ |
| `account` 直接 import `task`      | `task` 已經 import `account`，會變成兩個模組互相依賴                                        |
| 把清除工作搬到 `task`             | 方向是對的，但帳號的保留規則會有一支落在別的模組，工作名稱與 `account-retention` 契約也要改 |
| `task` 的 task 模組載入時自動登記 | 漏載入時沒有人會知道，會安靜地回到「沒有引用」                                              |

- **#771 加工時**：在 `SESSION_REFERENCE_SOURCES` 加一個字串，`account` 不動。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                    | 異動 | 摘要                                                                     |
| :------------------------------------ | :--- | :----------------------------------------------------------------------- |
| §標記歷程                             | 新增 | 寫入、級別、讀取、接點、之後的「標記結果」用途、分層與類別圖；標明是規劃 |
| §標記作業資料                         | 修改 | 「還沒有的」指到新的一節                                                 |
| §account 的 `retention.py` 與清除流程 | 修改 | checker 改成必填參數、由登記的來源載入；查詢失敗時不刪                   |
| §每日排程                             | 修改 | 組裝點多一個登記清單                                                     |
| §已知限制                             | 修改 | 「引用登入狀態的判定」指到規劃                                           |
| §決策紀錄                             | 新增 | 一列                                                                     |

實作時另要改：

| 檔案                                                      | 改什麼                                                                                                                                                                                          |
| :-------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `openspec/specs/account-retention/spec.md`（spec delta）  | 「尚未有標記作業時視為沒有任何引用」改掉；加上查詢失敗、沒有登記來源時什麼都不刪                                                                                                                |
| `openspec/specs/database-migration/spec.md`（spec delta） | 九張表的約束名稱那一條：`annotation_history_event` 拿掉 `ck_annotation_history_event_lead_time_pair`、加 `ix_annotation_history_event_account_session_id`；新的 revision 的升版、降版與拒絕降版 |
| `docs/deployment/privacy-policy-template.mdx` 第 79 行    | 引用檢查已接上                                                                                                                                                                                  |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                         | 異動                                                    | 欄位／索引                   | 波及的表                                  | Alembic migration 可逆 | SQLite 與 PostgreSQL 的差異                                                                        |
| :------------------------- | :------------------------------------------------------ | :--------------------------- | :---------------------------------------- | :--------------------- | :------------------------------------------------------------------------------------------------- |
| `annotation_history_event` | 拿掉 CHECK `ck_annotation_history_event_lead_time_pair` | `started_at`、`lead_time_ms` | 沒有表參照它                              | 可以，有條件，見下     | PostgreSQL 是一句 `DROP CONSTRAINT`；SQLite 以 batch 重建整張表                                    |
| `annotation_history_event` | 加索引 `ix_annotation_history_event_account_session_id` | `account_session_id`         | `account_session`：刪除時的外鍵檢查也用它 | 可以                   | 相同                                                                                               |
| `annotation_history_event` | 加只能追加的觸發器                                      | —                            | 無                                        | 可以                   | PostgreSQL：一個函式加擋 `UPDATE`／`DELETE` 的列觸發器與擋 `TRUNCATE` 的；SQLite：三個觸發器，見下 |
| `task_trial_round`         | 沒有改結構，只寫明 `completed_at` 就是揭露的依據        | —                            | 無                                        | —                      | —                                                                                                  |

`annotation_record` 只改 `answer_payload` 的說明（五種形狀、鍵名與碼位單位），不進這次的 revision。表、欄與單欄 FK 的數目不變。

### Migration

一個 revision，接在 `a7d3e5f1b208`（`add_task_annotation_exclusion`，`main` 現在唯一的 head）後面。#773、#1200 都沒有 revision。別張單先合併了新的 revision 時，改接它。

**升版**，順序固定：

1. **收拾殘留**（SQLite，升版與降版共用同一個函式）：上次中斷可能留下 `_alembic_tmp_annotation_history_event`。原表還在就刪掉暫存表；**原表不在就把暫存表改名回來**，不能刪，資料在它裡面。沒有暫存表就什麼都不做
2. 拿掉 CHECK。SQLite 用 `batch_alter_table(copy_from=<寫死的完整表定義>, recreate="always")`：反射拿不到完整的 CHECK，靠反射會安靜地少掉其他限制。有資料也會照搬
3. 加索引。SQLite 用 `IF NOT EXISTS`
4. **最後**建觸發器：重建表會把觸發器丟掉

重跑時第 2 步一律再做一次，不因為看起來做過了就跳過：改名回來的暫存表可能還沒有索引，重建會把寫死定義裡的全部補齊。

**觸發器**，錯誤都是 `IntegrityError`，文字 `annotation_history_event is append-only`：

| 資料庫     | 觸發器                                                                                                                                                                                                                                                                               |
| :--------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL | `BEFORE UPDATE OR DELETE FOR EACH ROW`、`BEFORE TRUNCATE FOR EACH STATEMENT`；`ON CONFLICT DO UPDATE` 會觸發前者                                                                                                                                                                     |
| SQLite     | `BEFORE UPDATE`、`BEFORE DELETE`，以及 `BEFORE INSERT`：`id`、`(run_id, assignment_id, event_no)` 或隱藏的 `rowid` 已存在就拒絕（條件含 `rowid = NEW.rowid`，和資料集的 revision `a7c3e5190b42` 相同）。`INSERT OR REPLACE` 會刪掉舊列而**不觸發** `DELETE` 的觸發器，所以需要第三個 |

**降版**：

1. 收拾殘留，同上面第 1 步
2. **檢查**有沒有起算時間與耗時不成對的事件；有就丟錯停下，觸發器與限制都還沒動。不替它們填值，也不刪：那是改寫歷史
3. 拿掉觸發器與索引，都用 `IF EXISTS`
4. 把 CHECK 加回去（SQLite 同樣重建，一律重做）

SQLite 的 DDL 不會跟著交易退回，所以每一步都要能重跑：在任何一步中斷，再降一次都從頭走完，事件一筆不少。中斷之後觸發器可能已經不在，只靠程式不去改；降完的版本本來就沒有觸發器，再升回來才恢復。

檢查一定要在拿掉觸發器與重建之前：試做時，重建到一半才被 CHECK 擋下會留下暫存表，而觸發器已經不在。

指定既有 `rowid`、其他鍵都是新的 `INSERT OR REPLACE` 也會換掉舊事件，少了 `rowid` 那個條件時沒有觸發器擋得住（3.45.3 試過）。沒有指定 `rowid` 的新增，觸發器看到的是 `-1`，不會誤擋；只有先用原始 SQL 寫進一筆 `rowid` 是 `-1` 的列，之後的新增才會全部被拒絕——不會掉資料，程式也不會這樣寫。

以 SQLite 3.53 試做過：重建後其他限制都在；修改、刪除、`UPDATE OR REPLACE` 與三種 `INSERT OR REPLACE`（沿用 `id`、沿用單位與順序、沿用 `rowid`）都要被擋；外鍵檢查與引用查詢都走新索引。PostgreSQL 沿用稽核紀錄已落地的同一種寫法，由遷移測試在兩種資料庫驗。

### 測試怎麼清資料

`tests/integration/conftest.py` 已經有 `_triggers_lifted(conn, *tables)`：在清除的那個交易裡暫時拿掉幾張表的觸發器，`users`、`audit_events` 與資料集四張表都用它（#1199、#1200）。**沿用它，不另寫一份**，搬到 `tests/support/protected_tables.py` 改名 `triggers_lifted`，給 `tests/integration/task/conftest.py` 也用：

- `TASK_MODELS` 裡的 `AnnotationHistoryEvent` 清除時包在它裡面；表還沒有觸發器（退到較舊的 revision）時照樣能用
- **補一個缺口**：SQLite 的驅動程式只在第一句寫入資料之前才送 `BEGIN`，`DROP TRIGGER` 不算。它若是交易裡的第一句，刪掉就立刻生效，rollback 救不回來。現在的三個使用處前面都已經有寫入或刪除，所以沒有出事；`task/conftest.py` 的 `_reset` 會先清歷程，就會碰到。連線的 `in_transaction` 是否時，先明白送出一句 `BEGIN`（以 aiosqlite 試過：不送時觸發器消失，送了之後會回來）
- 它有自己的測試：拿掉觸發器是交易裡的**第一個動作**，中途丟例外，之後觸發器與資料都還在

`app/` 裡不提供任何關掉觸發器的函式。

### 會因此失敗的既有測試

都在 `backend/tests/`，要和造成它的改動放在同一個工作裡改：

| 檔案                                                                                                                                                                 | 為什麼會失敗                                                                                                   | 怎麼改                                                                  |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------- |
| `integration/conftest.py` 的 `_delete_tasks_and_datasets`、`integration/task/conftest.py` 的 `_reset`                                                                | 觸發器擋下刪除                                                                                                 | 歷程那一張包在 `triggers_lifted` 裡                                     |
| `integration/account/test_account_retention.py`                                                                                                                      | `references` 從建構參數移到方法；沒給的測試原本得到「沒有引用」                                                | 改傳法；預設用 `ReferencedSessions([])`                                 |
| `integration/account/test_account_retention_tasks.py`                                                                                                                | 自己建的 Celery app 沒有登記來源，清除會丟 `RuntimeError`                                                      | fixture 設好 `session_reference_sources`                                |
| `integration/task/conftest.py` 與 `integration/test_annotation_work_migration.py` 的 `work_engine`；`integration/test_trial_iaa_result_migration.py` 的 `iaa_engine` | 一開始就 `downgrade base`：前一個測試在 PostgreSQL 留下不成對的事件時，降版會拒絕                              | 降版前先清掉歷程                                                        |
| `integration/test_annotation_exclusion_migration.py`                                                                                                                 | **唯一**寫死「head 就是我」的檔案：`get_heads() == [EXCLUSION_REVISION]`；它從 head 往下降的步驟也要多經過一版 | 改成和其他檔案相同的 `len(get_heads()) == 1`，並指名降到 `a7c3e5190b42` |
| `integration/test_task_creation_migration.py` 的 `chain`                                                                                                             | 列出每一版接在誰後面                                                                                           | 加一列新的 revision                                                     |
| `unit/task/test_annotation_work_models.py`、`integration/task/test_annotation_work_schema.py`                                                                        | 列出舊限制的名稱                                                                                               | 拿掉它，加新的索引                                                      |
| `unit/test_check_constraints_match_migrations.py`                                                                                                                    | `ANNOTATION_WORK_TABLES` 逐條拿 model 和建表那個 revision 的字面比對                                           | 歷程表那一條改成已移除                                                  |

其他遷移測試（`test_annotation_work_migration.py`、`test_dataset_migration.py`、`test_task_target_agreement_migration.py`、`test_trial_iaa_result_migration.py`）只斷言 head 只有一個，不必改。`tests/unit/import_tree.py` 不必改：沒有新的契約，也沒有新的 `ignore_imports`。`tests/support/leak_calls.py` 不必登記：沒有新的端點；`test_dataset_leak_scan.py` 照跑。

## 給使用者的介面說明

本次無共用元件異動（沒有新增或修改 `app/core/`）。`record_history` 與 `HistoryReader` 不在 `core`，但後面七張單都會用，它們的例外、交易與生命週期寫在 `api-contract.md` §給後面的單。

## 權限檢查點

| 檢查                         | 在哪裡                                                                              |
| :--------------------------- | :---------------------------------------------------------------------------------- |
| 登入、任務角色、權限鍵       | 後面每個端點的授權依賴，照既有四段順序。本單不新增權限鍵                            |
| 作用角色是不是有效的成員資格 | `HistoryReader.viewer` 再查一次，不信任呼叫端給的識別碼；別處建立檢視者會被掃描擋下 |
| 看得到哪些事件、哪些欄位     | `level_for`，只有這一處                                                             |
| 能不能做這個動作             | 呼叫 `record_history` 的 service；寫入函式只核對動作與角色的組合                    |

**答案隔離怎麼成立**：

- 事件裡沒有標準答案、測試集標記與切分的位置：寫入時的鍵名單、本模組不查 `dataset_item_private`，負向測試以準備資料驗。
- 標記員的輸出不含別的標記員的任何痕跡，也不含未揭露回合裡別人的動作；最後活動時間、筆數與編號都不會透露有東西被拿掉。
- 標記員的回傳型別沒有耗時欄，也沒有「有沒有耗時」的記號。
- 來源識別與操作者序號只在看得到內容的級別，端點不輸出；每個端點的測試斷言這兩個名稱不在 JSON 裡。
- `HistoryEntryError` 與 log 不帶快照、理由、值，也不帶名單以外的鍵名。

## 測試

全部用準備好的事件，因為還沒有功能會寫。每一列都驗兩件事：該有的有；不該有的**整個不在輸出裡**。後者把結果序列化成 JSON，搜尋預先放進去的記號（別人的快照、理由、姓名、時間、耗時數字）與鍵名。

| 對象               | 測試                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 級別（單元）       | A1–A7、R1–R4、J1–J4、L1–L3 每列一組以上，O1–O3、A8，加上 G1–G5；四個布林、`own_work_settled` 與兩種用途、執行類型、揭露、送出、動作、操作者的**全部組合**跑一遍，斷言：標記員永遠到不了 `timed`；`ReviewStanding` 全為否時審核員至多 `row`、負責人一律 `hidden`；多知道一件事不會看到更少                                                                                                                                                                                                    |
| 讀取（兩種資料庫） | 同樣的每一列，經 `HistoryReader` 從資料庫讀，審核事實由建構子的 `standings=` 傳入測試的實作，不替換模組裡的 `REVIEW_STANDINGS`；不傳、用正式的接點時，審核員與負責人得到最少的結果；別的回合、接手前的上一位、停用的檢視者、同一人兩個角色                                                                                                                                                                                                                                                   |
| 內容不離開資料庫   | 記下送出的 SQL：讀快照與理由的那一句，參數裡沒有看不到的事件                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| 只有一個出口       | `backend/tests/lint/test_history_access.py`，四條規則各有一個會失敗的反例                                                                                                                                                                                                                                                                                                                                                                                                                    |
| 順序               | 不同名額同一時間的事件，重讀多次、兩種資料庫順序都相同                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 兩個讀法一致       | 每一種檢視者，`activity` 的最後動作與時間等於 `timeline` 裡那個名額最新的一筆；含「只有同一筆的另一個名額在爭議中或輪到負責人裁定」，而那個名額不在這一頁                                                                                                                                                                                                                                                                                                                                    |
| 清單的兩處例外     | 標記員在揭露後與正式標記，清單仍是自己的已送出與它的時間；自己還沒送出標記的審核員，歷程是空的、清單有最後動作與時間而沒有累計；送出之後兩邊恢復；標記員資格與審核員資格是兩列時也一樣                                                                                                                                                                                                                                                                                                       |
| 改過再送           | 同一個名額兩筆「已送出」：順序、各自的快照與時間、累計耗時（同一次開啟取最大）                                                                                                                                                                                                                                                                                                                                                                                                               |
| 來源識別與序號     | 看得到內容才有；同名的兩個人序號不同；同一人以兩個角色留下的事件同號；有看不到的人時序號不跳號                                                                                                                                                                                                                                                                                                                                                                                               |
| 寫入               | 上面檢查表每一列的拒絕；理由一定寫入；多筆時耗時只在第一筆；跨名額編號；呼叫端 rollback 後一筆都不剩；兩條真的連線同時寫同一名額，編號不重複（PostgreSQL）；錯誤訊息不含值，鍵名放一個使用者的字時也不出現；耗時 2147483647 收、2147483648 拒絕；理由與快照深處的 NUL 在兩種資料庫都拒絕；專案負責人不給起算時間時拒絕；角色和成員資格不符時拒絕；例外收尾與已排除沒給輸出類型時拒絕；「無法判定、沒有理由」與空清單在仲裁定案時接受；多維度的快照缺一個或多一個維度時，提交與仲裁定案都拒絕 |
| 不該有的內容       | 每一個受保護鍵名放在頂層、輸出裡與 `value` 深處各一次，都被拒絕；案例檔裡每一種輸出類型的正確作答都收，維度叫 `split`、標籤叫 `gold` 也收；理由與實體文字裡出現這些字不受影響                                                                                                                                                                                                                                                                                                                |
| 只能追加           | 兩種資料庫各自的每一種改法與刪法，含 ORM、原始 SQL、取代式新增、`TRUNCATE`                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 耗時               | 三種狀態分得開；04-01-S150 的 145 秒；一筆未知整個未知；全部沒有不是 0                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 大量資料           | 一頁 100 個名額與 20 個名額的查詢次數相同；`EXPLAIN` 沒有整張掃描                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 遷移               | 升降各一次、有資料的升版、不成對時降版被拒而且觸發器還在、SQLite 中斷後重跑，升版三個時點（新舊兩份表都在、只剩新的一份、已改名但還沒加觸發器）、降版三個時點（觸發器已拿掉、新舊兩份表都在、只剩新的一份），事件一筆不少、索引與限制齊全                                                                                                                                                                                                                                                    |
| 登入紀錄           | 被引用只清來源、沒被引用刪除、同一批兩種都有；查詢失敗什麼都不動；兩個來源取聯集；經**真正的** `app.worker` 執行一次；沒登記來源時失敗                                                                                                                                                                                                                                                                                                                                                       |

現在用準備資料代替、之後由誰接上：

| 事實                         | 現在                                                                            | 接上的單                                       |
| :--------------------------- | :------------------------------------------------------------------------------ | :--------------------------------------------- |
| 回合已結束（`completed_at`） | 真的：#1147 已寫下，測試用既有的 `tests/support/publications.py` 的 `end_round` | —                                              |
| `reviews`                    | `NoReviewStandings` 回空的結果                                                  | #1228（指派），#1229（自己送出過、已離開名冊） |
| `arbitrates`、`arbitrated`   | 同上                                                                            | #781                                           |
| `rules`                      | 同上                                                                            | #781（例外處置），#1259（負責人裁定）          |
| 真的事件                     | 測試直接寫或呼叫寫入函式                                                        | #1317、#1229、#781、#1259，各自驗自己的動作    |
| 真的輸出                     | 序列化回傳的型別                                                                | #775、#776、#1351 對自己的端點再驗一次         |
| 「標記結果」用途             | 不存在                                                                          | #1259                                          |

## 風險

| 風險                                                                | 怎麼處理                                                                           |
| :------------------------------------------------------------------ | :--------------------------------------------------------------------------------- |
| `REVIEW_STANDINGS` 換成真的之後給得太寬，一次放寬所有頁面           | 換掉它的單必須以自己的資料重跑級別的整組測試；Protocol 的說明寫明「不確定就給否」  |
| 後面的單忘了寫事件                                                  | 寫入函式管不到；每張單以自己的動作斷言事件存在，審查核對                           |
| 快照混進原文                                                        | 結構與鍵名擋得住欄位，擋不住被抄進作答值的文字；#1317 對照設定與原文的檢查是另一半 |
| 觸發器在之後的 SQLite 重建中遺失                                    | 字典寫明；schema 測試在 head 檢查觸發器都在                                        |
| 級別規則和資料庫查詢分開，兩次查詢之間狀態可能改變                  | 先讀回合狀態、後讀事件，所以只會少給不會多給                                       |
| 文件與 #773、#1258 都改 `backend-modules.mdx`、字典與測試的準備資料 | 後合併的那張整合                                                                   |

## 已決定

寫本文時留下的五題，加上提案時發現的兩題，都已決定；理由與回修位置見 `clarification.md`。

| #   | 決定                                                                                | 寫在哪裡                  |
| :-- | :---------------------------------------------------------------------------------- | :------------------------ |
| D1  | 仲裁者看得到單筆耗時，沒有累計                                                      | H10、§`activity`          |
| D2  | #1317、#1229、#781 的請求必帶起算時間，缺了是 `422`；只有耗時可以沒有，伺服器不補猜 | §寫入、`api-contract.md`  |
| D3  | 引用來源以字串登記，不算違反 ADR-003 D12                                            | §登入紀錄的清除           |
| D4  | 輸出類型算內容，只看得到事件列的人拿不到                                            | §級別                     |
| D5  | 使用者取的名稱不當鍵，形狀照字典的五種                                              | §作答的形狀從哪裡來       |
| Q1  | 每一個人的第一筆都必帶起算時間，專案負責人也一樣                                    | §寫入、§耗時的三種狀態    |
| Q2  | 03-03 的審核歷程是同一個出口再加的一個用途，由 #1259 加                             | §之後再加的用途：標記結果 |
