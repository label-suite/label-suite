# System Design

本文件是 change `annotation-answer-lock`（issue #1319）的後端設計，脈絡基準是同目錄的 `system-analysis.md`，用詞也照它；它的六題待決都已決定（見[§待決](#待決)）。端點的欄位在 `api-contract.md`，畫面在 `ui-design.md`。這是預先規劃，還沒有程式。

接在 #1317（真的送出）與 #1327（單位與審核的次數、定稿）之後，不等 #1228。兩張實作後改了名稱就跟著改。

## 決定

| #   | 決定                                                                     | 沒選的做法                                   | 這樣做的代價                                                |
| :-- | :----------------------------------------------------------------------- | :------------------------------------------- | :---------------------------------------------------------- |
| K1  | 兩種新的原因加進 #1317 的 `AnswerLockReader`，寫入與打開一筆問**同一個** | 讀取另寫一份判斷                             | 它的方法多兩個參數                                          |
| K2  | 平台把事實合成**一個原因**才給出去；試標已定稿給的就是「審核中」         | 回「審過沒有」「定稿沒有」兩個是非，由畫面合 | 沒有。給兩個的話，試標的人從收到的資料就看得出已經定稿      |
| K3  | 拿到名額的鎖**之後**，另一句 SQL 才問有沒有審核                          | 多鎖單位那一列                               | 沒有。送出審核也要先拿同一個名額，所以多鎖沒有用處          |
| K4  | 兩個新的錯誤碼，各對一種提示                                             | 一個碼加原因欄位                             | 多一個碼。換到和 #1317 的四個 `409` 同一種讀法              |
| K5  | 打開一筆時多一個欄位 `answer.lock`；`changeableAfterSubmission` 不動     | 併成一個欄位                                 | 畫面要先看 `lock`。後者只說他自己的角色，併進去會變成兩件事 |

## 分層與類別

都在 `backend/app/modules/task/`。沒有新的檔案、端點、表或權限。

| 層      | 檔案                                              | 狀態 | 做什麼                                                         |
| :------ | :------------------------------------------------ | :--- | :------------------------------------------------------------- |
| Service | `service/answer_lock.py`（#1317）                 | 修改 | `AnswerLockReader` 多問審核；純函式 `answer_lock` 排先後       |
| Service | `service/annotation_writes.py`（#1317）           | 修改 | 把執行的種類交給它；兩個原因轉成錯誤                           |
| Service | `service/annotation_workspace.py`（#1279、#1317） | 修改 | 打開一筆時問同一個，放進 `answer.lock`                         |
| Schemas | `schemas/annotation_workspace.py`                 | 修改 | `answer` 多 `lock`                                             |
| 錯誤    | `errors.py`                                       | 修改 | `AnnotationInReviewError`、`AnnotationFinalizedError` 與訊息鍵 |

**沿用**：#1327 的 `review_lock(db, assignment_id)`，只回「有沒有人送出過審核」「是不是已定稿」；#1147 的 `running_run`；#1317 的 `final_by_role`。**搜過**：#1317、#1327 已經替這件事各留了一個位置，不必新增元件。`app/core/` 不改，不加 `ignore_imports`。

```mermaid
classDiagram
  direction LR
  class AnnotationWriteService {
    <<service，#1317>>
    +write(grant, run_type, item_id, body, action) WriteOutcome
  }
  class AnnotationWorkspaceService {
    <<service，#1279>>
    +item(grant, run_type, item_id) AnnotationWorkspaceItemContentData
  }
  class AnswerLockReader {
    <<service，#1317，修改>>
    +reason(run_type RunType, slot_id UUID, run_id UUID, running RunningRun | None, record AnnotationRecordRow | None, others Sequence~OtherRole~) AnswerLock | None
  }
  class answer_lock {
    <<純函式，新增>>
    +answer_lock(facts LockFacts) AnswerLock | None
  }
  class LockFacts {
    <<value object，新增>>
    +official bool
    +running bool
    +reviewed bool
    +finalized bool
    +final_by_role bool
  }
  class review_lock {
    <<service，#1327>>
    +review_lock(db AsyncSession, assignment_id UUID) ReviewLock
  }
  AnnotationWriteService --> AnswerLockReader
  AnnotationWorkspaceService --> AnswerLockReader
  AnswerLockReader ..> answer_lock
  AnswerLockReader ..> review_lock
  answer_lock ..> LockFacts
```

## 原因與先後

`answer_lock` 回第一個成立的：

| 順序 | 值                 | 條件                                   | 寫入時的碼                    | 誰做的 |
| ---: | :----------------- | :------------------------------------- | :---------------------------- | :----- |
|    1 | `finalized`        | 正式標記，而且已定稿                   | `ANNOTATION_FINALIZED`        | 本單   |
|    2 | `round_closed`     | 這一次執行不再進行                     | `ANNOTATION_ROUND_CLOSED`     | #1317  |
|    3 | `in_review`        | 有人送出過審核。試標已定稿也是這一種   | `ANNOTATION_IN_REVIEW`        | 本單   |
|    4 | `submission_final` | 已送出，而他在這個任務也負責審核或管理 | `ANNOTATION_SUBMISSION_FINAL` | #1317  |

- 規格 04-02 §作答被鎖住的兩種情況：第 1 列是第 3、14 條，第 2 列先於第 3 列是第 14 條，第 3 列先於第 4 列是第 16 條
- 都不成立才輪到 #1317 的「已送出不能存成草稿」與「記號過期」。所以被鎖住的人不會聽到「請重新載入再合併」
- 還沒有送出過的那一筆**不問審核**：沒有單位，兩個都是否。同一筆的別的標記員審到哪裡，不在任何一個條件裡（S152）
- 以名額查，所以另一個回合、另一輪的鎖碰不到這一筆（S159）
- 問審核失敗就是 `500`，不當成沒有鎖

## 寫入時

#1317 §交易裡 的步驟只有第 9、9a 步改，合成一步：

|     順序 | 做什麼                                              | 不成立時     |
| -------: | :-------------------------------------------------- | :----------- |
| 6、6a、7 | 鎖住名額、確認沒有被排除、記號屬於這個名額（#1317） | `404`        |
|        8 | 讀紀錄。內容相同而且要的狀態已經成立（#1317）       | 直接 `200`   |
|    **9** | **`review_lock`**，再由 `answer_lock` 排先後        | 上表的 `409` |
|    10–14 | 不變                                                | —            |

第 8 步在前面，所以：

- **回應遺失後再送一次**：上一次已經存入、內容相同，仍是 `200` 與下一筆，就算中間已經被鎖住
- **沒改過就按「送出標記」**：沒有寫入，照樣到下一筆（待決 3 的決定）
- 存草稿不同：那一筆已經送出，「要的狀態」不成立，得到鎖的原因

### 兩邊同時動

| 誰先拿到名額   | 後面那一個                                               | 結果                                  |
| :------------- | :------------------------------------------------------- | :------------------------------------ |
| 標記員改過再送 | 送出審核在名額上等；拿到後讀到的版本不是審核員看的那一版 | 標記員成立，審核不寫入（S409，#1229） |
| 送出審核       | 標記員在第 6 步等；拿到後第 9 步讀到剛成立的審核         | 審核成立，標記員得到鎖的原因（S329）  |

- **PostgreSQL**：每一句 SQL 各看當下已經確認的資料。`review_lock` 是拿到鎖之後的另一句，所以看得到等待期間成立的審核。寫進第 6 步那一句，或放在它之前，就會看不到
- **SQLite**：第 5 步是寫入，整筆在同一個寫入鎖裡，之後讀到的就是最新的。送出審核也要以寫入開頭，見[§要請 #1229 守住的](#要請-1229-守住的)
- **不會死結**：本單不多拿任何鎖。先後是成員資格 → 名額，`review_lock` 只是讀
- 仲裁或裁定讓單位定稿時不拿名額的鎖。標記員剛好在那之前或之後讀到，得到「審核中」或「已定稿」，兩種都不能寫，不會有第三種

## 打開一筆時

`getAnnotationWorkspaceItem` 在同一個 `read_snapshot` 裡以同樣的事實算一次，不鎖。值是 `finalized`、`round_closed`、`in_review` 或 `null`；第 4 列不放進來，它已經由 `changeableAfterSubmission` 說。

- 已送出的那一筆多一句以主鍵找的查詢；還沒送出的不多
- 只是給畫面看的。真的能不能寫永遠由寫入時的第 9 步決定
- 外框、左欄與標記清單都不加任何東西

## 標記員看得出什麼

| 不得看出               | 怎麼成立                                                                       |
| :--------------------- | :----------------------------------------------------------------------------- |
| 是誰、什麼時候、第幾次 | `review_lock` 只給兩個是非；`answer_lock` 只給一個值。沒有欄位，訊息是固定的字 |
| 試標的結果             | 全部通過、有爭議、仲裁中、已定稿都是 `in_review`，同一個碼、同一句             |
| 有沒有人在審           | 決策草稿、指派與換人不在條件裡                                                 |
| 從別的欄位推出來       | 審核不改標記紀錄，所以修訂記號、`savedAt` 與作答都不變                         |

正式標記看到「審核中」就推得出有一項沒通過：維護者接受（待決 1）。

## 關鍵情境

### Scenario: 開著頁面時被鎖住會說明

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWriteService
  participant L as AnswerLockReader
  participant RL as review_lock
  participant DB
  participant V as 送出審核（#1229）
  V->>DB: 鎖住名額；寫入審核
  Client->>S: 送出改過的作答
  S->>DB: 自己的成員資格；鎖住名額
  Note over S,DB: 在這裡等
  V->>DB: COMMIT
  DB-->>S: 名額
  S->>DB: 讀紀錄：內容不同
  S->>L: reason
  L->>RL: 有沒有送出過審核、定稿沒有
  RL->>DB: 另一句 SELECT，看得到剛確認的
  L-->>S: in_review，正式標記已定稿時是 finalized
  S->>DB: ROLLBACK
  S-->>Client: 409 ANNOTATION_IN_REVIEW
  Client->>S: 重讀那一筆
  S-->>Client: 200：已送出的那一份，lock 是 in_review
```

### Scenario: 審核中會鎖住

S148、S155 只差 `lock` 的值是 `finalized`；S402 是 `round_closed`。

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWorkspaceService
  participant L as AnswerLockReader
  participant DB
  Client->>S: GET 那一筆
  S->>DB: 名額、自己的紀錄、執行還在不在進行
  alt 自己還沒送出過
    S->>L: reason，不問審核
  else 已送出
    S->>L: reason
    L->>DB: 兩個是非
  end
  S-->>Client: 200：answer.lock
```

### Scenario: 打開審核不會鎖住標記員

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWriteService
  participant L as AnswerLockReader
  participant DB
  Note over DB: 單位待審，審核員存了決策草稿
  Client->>S: 改過再送
  S->>L: reason
  L->>DB: 沒有人送出過審核
  Note over L,DB: 沒有讀決策草稿
  L-->>S: null
  S->>DB: 寫入，COMMIT
  S-->>Client: 200，和沒有決策草稿時相同
```

## 測試

整合測試用真的路由與兩種資料庫，路徑在 `backend/tests/`。審核以 #1327 的 `tests/support/review_units.py` 準備。

| 驗什麼                                                                                                                                                                                                                      | 檔案                                                        |
| :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------- |
| 先後：五個是非的每一種組合，恰好一個結果；試標永遠不會得到 `finalized`                                                                                                                                                      | `unit/task/test_answer_lock.py`（#1317）                    |
| 打開與寫入：S148、S150（兩種）、S151、S152、S153、S155、S159、S402、S411；存草稿與送出、記號新與舊都是同一個碼；另加「退回草稿後同一筆又派給他」與「兼任的人之後被審」                                                      | `integration/task/test_annotation_answer_lock.py`           |
| 什麼都不留：每一種拒絕之後，紀錄、歷程、單位與最後活動逐欄不變（第 9 條）                                                                                                                                                   | 同上                                                        |
| 重送：存入後丟掉回應、接著被鎖住，再送同一份是 `200`；沒改過就送也是；內容不同是 `409`                                                                                                                                      | 同上                                                        |
| 同時：S329 與上面那張表的兩種先後。PostgreSQL 兩條真的連線；SQLite 用磁碟上的檔案。把 `review_lock` 移到鎖住名額之前時要失敗                                                                                                | `integration/task/test_annotation_answer_lock_race.py`      |
| **不外洩**（S156）：一組試標單位只差審核員、時間、次數、決策、理由、修正值與定稿沒有，讀題目、外框、左欄、清單與每一種拒絕，除了識別碼、時間與追蹤編號逐字相同；內容帶記號，本文、標頭與 log 都找不到；另有一定要失敗的反例 | `integration/task/test_annotation_answer_lock_isolation.py` |
| 有沒有決策草稿、歸誰、換過人，標記員收到的逐字相同                                                                                                                                                                          | 同上                                                        |
| `answer.lock` 的值與欄位名單鎖住                                                                                                                                                                                            | `unit/task/test_annotation_workspace_schemas.py`（#1279）   |

S149、S154、S157、S158、S289 只在畫面成立，見 `ui-design.md`。`service/answer_lock.py` 加進 `critical-coverage.json` 的答案隔離。

## 要請 #1229 守住的

1. **先鎖名額，再碰單位**：任務 → 自己的成員資格 → 名額（`FOR UPDATE`）→ 單位。跳過名額，兩邊就可能都成立
2. 拿到名額之後，**另一句**讀紀錄，識別碼與版本和審核員看到的相同才寫
3. SQLite 上第一句要是寫入（既有的 `lock_task` 就是），不能先讀再鎖
4. `review_version` 與修訂、通過時的 `settled_at` 在**同一個交易**。先寫一半的話，正式標記會先看到「審核中」再跳成「已定稿」
5. **不改 `annotation_record`**：不動版本、時間與狀態，否則標記員看得出審核的時刻
6. 換成真的送出審核之後，重跑 S148、S150、S152、S153、S155、S156、S329、S402、S411

#781、#1259 讓單位定稿時只要寫 `settled_at`，不必呼叫本單的任何東西。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                              | 異動 | 摘要                               |
| :------------------------------ | :--- | :--------------------------------- |
| §審核開始後的作答鎖定（規劃中） | 新增 | 四種原因的先後、什麼時候問、時序圖 |
| §決策紀錄                       | 新增 | 一列                               |

`error-codes.mdx`、`endpoint-authorization.mdx` 的異動見 `api-contract.md`。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。

## 權限檢查點

角色、權限鍵與 `404`、`403` 的順序都不變（#1317）：標記員，只限自己的那一筆，PRD「04 標記清單與標記工作區（產出標記）」`R/C/E (o)`。本單只讓能寫的時候變少。

## 待決

沒有未決的。分析的六題照決定：正式標記的推論可以接受（維護者）；沒有存入的修改不留，改看已送出的那一份並說明（維護者）；沒改過就送出時照樣前進；「如有問題請聯絡專案負責人。」；只等 #1317 與 #1327；顏色照建議，回合結束不跳說明，不定時去問。字面由 #1352 寫進規格頁。
