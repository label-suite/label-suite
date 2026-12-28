# System Design

輸入是對話串時，平台把題目整理成**一則一則的文字**交給畫面，位置記「第幾則＋那一則裡的起訖」，送出時對照那一則檢查。沒有新端點、沒有新的表或欄、沒有 migration。端點欄位見 `api-contract.md`，畫面見 `ui-design.md`，十題的裁定見 `clarification.md`。

原則：

- **是不是對話串只有平台判斷一次**，寫在題目欄位的 `format`；瀏覽器照著用，不再自己解 JSON 猜
- **在瀏覽器裡，一則發言就是一段文字**，和配對任務的一段走同一套圈選、相交與檢查；只有讀進來與存出去時換成 `utterance`
- 不看任務類型、輸出類型或欄位的名稱（Hard Rule 5）；沒有指到的子欄位不離開平台（Hard Rule 6）

## 題目怎麼交給畫面

輸入欄位依設定與那一筆的值，分成四種 `format`：

| 那一筆的值                       | 設定了對話串欄位 | `format`    | 給什麼                 | 能不能圈選                           |
| :------------------------------- | :--------------- | :---------- | :--------------------- | :----------------------------------- |
| 字串、數字、布林                 | 都一樣           | `text`      | 全文                   | 能，照一般文字，不記所屬發言         |
| 清單，至少有一則有文字           | 有               | `turns`     | 每一個元素一則         | 能，位置記第幾則                     |
| 不是空的清單，**一則文字都沒有** | 有               | `turns`     | **空的清單**，不逐則給 | 沒有字可圈；畫面只寫一次「沒有內容」 |
| 空清單、`null`、物件、沒有值     | 有               | `text`      | 空字串，和沒有值相同   | 沒有字可圈                           |
| 清單，裡面至少有一個物件         | 沒有             | `raw_turns` | 整欄縮排的 JSON        | **不能**，畫面寫「還沒設定……」       |
| 其他清單或物件                   | 沒有             | `json`      | 整欄縮排的 JSON        | 能，照那段 JSON 文字，不記所屬發言   |

- 「有文字」是那一則的 `text` 不是空字串。只有清單裡的清單、都是字串、都是空物件，或文字子欄位都沒有值，都是第三列
- 第三列由 `item_turns` 決定，和編號同一個函式：先看有沒有任何一則有文字，沒有就回空的 `turns`，不建立每一則，所以 1 MiB、約 524,000 個元素的那一筆回應不到 1 KB。它和「沒有值」分得開：沒有值是 `text` 加空字串
- 第三列的作答：可以勾「無法判定」；沒有起訖的實體照收，但不記所屬發言，因為沒有一則對得到；帶了 `utterance` 就是 `segment_missing`。已經存著的照原樣讀回，`utterance` 仍是檔案裡的第幾則，意思不變
- 沒有設定、清單裡只有清單時是 `json`，不是 `raw_turns`：新增任務對這種資料不提供對話串欄位，叫人去設定做不到。**這是改變**：清單裡的清單現在一律不能圈選，改成和物件一樣可以在 JSON 文字上圈選。案例寫進 `answer_check_cases.json`
- 用途是背景參考的欄位只有 `text` 與 `json`，照舊在背景參考卡
- 對話串只用在單一項目（規格 03-02）。配對的一邊是 `raw_turns` 時，整筆不能圈選。經 API 替配對設了對話串欄位的，照舊只給點名的子欄位，清單裡有物件時格式是 `raw_turns`，不另寫畫面

一則（`ItemTurn`）只有四個值，依檔案順序。只要有一則有文字，**一則都不少**，沒有文字的那幾則也在：

| 值         | 怎麼來                                                                                                                                                                             |
| :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`     | 文字子欄位的值。數字與布林照檔案的寫法當成文字，可以圈選；沒有值、是清單或物件，或那一則根本不是物件時是空字串                                                                     |
| `speaker`  | 發言者的值；沒有、空的或只有空白時是空值                                                                                                                                           |
| `number`   | 畫面上的編號：編號子欄位的值；沒有設定、沒有值或只有空白時是第幾則，從 1 起算。一律是字串，`1` 與 `"1"` 相同                                                                       |
| `reply_to` | 這一則回應的編號，**平台已經判斷過**：等於自己的編號、是空的，或找不到另一則符合時是空值。編號重複時，等於自己的就不算；其他情況有一則符合就算。只看這個子欄位，不看內文的 `@名字` |

**「只有空白」只有一個意思**：JavaScript `trim()` 會去掉的那些字元，含 `U+FEFF`，發言者、編號與回覆對象都用它。不能用 Python 的 `strip()`，兩者的字元不同，會留下只有空頭像的發言者。`task` 的純函式不能匯入 `dataset` 內部，所以 `item_turns.py` 自己放一份字元清單，單元測試比對它和 `dataset/reading_rules.py` 的 `JS_WHITESPACE` 相同，`item_turn_cases.json` 另有 `U+FEFF` 的案例。左欄的人數照舊，不在本單改。

不給：沒有指到的子欄位、它的名稱、有沒有它。子欄位是物件時和沒有值相同，不分辨。

左欄的摘要不改：它有自己的規則（有一則沒有文字就只寫個數），繼續用 `thread_value`。所以新的 `item_turns` 另寫，兩者共用取值的 `scalar_text`。

## 位置怎麼存、怎麼檢查、怎麼比

存的形狀不變，照資料表字典 `annotation_record` 的 `answer_payload`：`utterance` 是第幾則（從 1 起算），`start`、`end` 從那一則文字開頭算，單位是 Unicode 碼位，`end` 不含在內。

| 情況                               | 接受嗎                                                                                |
| :--------------------------------- | :------------------------------------------------------------------------------------ |
| 有起訖                             | 一定要有 `utterance`，那一則要存在，`end` 不超過那一則的長度，`text` 要逐字等於那一段 |
| 沒有起訖                           | 這一種的 `positions_required` 是否時接受；`utterance` 可有可無，有的話那一則要存在    |
| 帶了 `segment`                     | 拒絕：一段文字不會同時是配對的一段與發言的一則                                        |
| 三元組的三個部分                   | 各自照上面檢查，可以在不同的發言                                                      |
| 兩筆相交                           | 只在同一則裡比；`overlap_setting` 是空值或那個開關關著時拒絕                          |
| 不同則、起訖相同                   | 是兩筆。合併鍵本來就含 `utterance`                                                    |
| 同一種標籤、同一段文字、都沒有起訖 | 合併鍵相同，只能有一筆                                                                |

- **不替作答修位置**：文字對不上就拒絕，不改成找得到的地方；沒有起訖的照存，也不在送出時去找
- 拒絕沿用 `segment_missing`、`out_of_text`、`text_mismatch`、`overlap`，不另立代碼
- 每一則的長度只算一次；相交先依（第幾則、起點）排序再走一遍，幾千則、幾萬筆都是線性的量級

`raw_turns` 的題目，要圈選的那幾種：沒有內容時照一般的「還沒作答」；勾了「無法判定」並寫理由就收；有任何內容就拒絕，代碼 `not_markable`。原本的 `not_answerable_yet` 與它前面那一步拿掉。

### 畫面靠哪一條規則知道

不加新的規則。三件事合起來就夠，都不是類型的名稱：

| 要知道什麼                 | 看哪裡                                       |
| :------------------------- | :------------------------------------------- |
| 位置算在哪裡、能不能圈     | 題目的 `format`                              |
| 沒有起訖的收不收           | `answerRules.positionsRequired`              |
| 能不能相交、有哪些標籤可選 | `answerRules.overlapSetting`、`labelSetting` |

所以沒有人出貨過的輸出類型，只要登錄了形狀與規則，在對話串上就能用。用 `madeUpTypes` 證明。

## 預填

### 哪一欄

| 輸出類型                       | 來源                                                         |
| :----------------------------- | :----------------------------------------------------------- |
| 實體、關係（有實體來源的那對） | 只看設定宣告的欄位；用途要是輸入或背景參考。沒宣告就沒有預填 |
| 序列標註與其他                 | 用途是輸出的欄位，照舊                                       |

**認得沒有起訖的實體**：匯入時整欄的形狀照舊記成 `other`，另加一個記號 `unplaced: true`，意思是「整欄都是實體的清單，至少有一個只有標籤與文字」。不加新的形狀，舊程式才讀得懂。

- 沒有這個鍵就是否；只有成立時才寫
- 和 `spans` 或空清單混在同一欄、同一版本的不同檔案，合起來仍是 `other` 加記號；混到其他東西就沒有記號

- 只有四個條件都成立時才拿來預填：那一欄是**宣告**的、不是對話串欄位自己、任務設定了對話串欄位、那一種的 `positions_required` 是否。所以一般文字的任務與「由輸出欄位預填」都不變
- **宣告的欄位就是對話串欄位時，一律不能用**，有沒有起訖、實體或三元組都一樣：每一則裡的 `label` 可能是沒有指到的子欄位，拿來預填就外露了（Hard Rule 6）。和其他不能用的宣告相同：不改用別的欄位，不說原因
- 判斷需要的「哪些輸出類型可以沒有位置」由呼叫端從輸出類型目錄讀出來交給 `prefill_sources`
- **以前匯入的資料集不會變**：這種欄位當時沒有記號，仍然不預填、不說原因；重新匯入就會。已經有起訖的欄位不必重新匯入。不寫資料遷移

### 屬於哪一則

資料檔以 `utterance` 寫**畫面上的編號**。平台對照 `number` 換成第幾則再給畫面；編號重複、找不到，或值不是文字、數字、布林，都當作沒有寫。送來的原字不進回應。比對用檔案的寫法，所以讀預填時這個鍵不能先轉成浮點數。

### 帶不帶得進去

由畫面判斷，和現在一樣。那一筆是 `turns` 時，一筆一筆依資料的順序：

| 資料給的             | 屬於哪一則 | 結果                                                                       |
| :------------------- | :--------- | :------------------------------------------------------------------------- |
| 有起訖               | 知道       | 對照那一則檢查；不合法的不帶入，列在錯誤清單                               |
| 有起訖               | 不知道     | 不帶入，列在錯誤清單，原因是「沒有記是哪一則發言」。實體、範圍、三元組都是 |
| 沒有起訖的實體       | 都一樣     | 在整份對話找。**恰好一次**就定位在那裡；否則留在清單，保留寫著的那一則     |
| 三元組沒有起訖的部分 | 都一樣     | 照原樣留著，不去找                                                         |
| 沒有起訖、文字是空的 | —          | 不帶入，算進「和任務設定不符」的個數，因為存不進作答                       |

- 找的時候只算完整落在一則裡的，不跨則；重疊的出現各算一次（`哈哈哈` 裡的 `哈哈` 是兩次）
- **那一筆是 `text`**（對話串任務裡，某一筆整欄是一段文字）時就是一般文字：有起訖的直接對照那段文字，沒有所屬發言照樣帶入，資料寫了也不看；沒有起訖的實體在那段文字裡用同一個規則找。和平台檢查作答的做法相同
- **那一筆是 `raw_turns`** 時，要圈選的那幾種都不帶入，錯誤清單與兩個個數也都沒有，等於沒有預填；勾了「無法判定」再取消也一樣。平台照舊給 `prefills`，每一筆的輸出類型才會相同，由畫面略過。其他輸出類型的預填不受影響
- 先定位，再比相交。任務不允許重疊時，後來的那一筆不帶入（Q32）；允許時都留著
- 標籤不在設定裡的，不去找位置，直接計數
- 找法：先收集要找的字，再把整份對話走一遍建立開頭三個字元的索引，同一個字只找一次。試過 32 萬字、5,000 個不同的字：逐個搜尋 1.5 秒，用索引 0.05 秒

### 提示要的個數

兩個數字都**從作答現在的內容算**，不是從預填算，所以重新打開草稿、刪掉一筆之後仍然對：

| 提示             | 數什麼                                                                                                                                        |
| :--------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| 無法定位         | 清單裡沒有起訖的實體，題目是 `turns` 或 `text` 都數。同標籤同文字的兩筆已經合成一筆，所以和清單的列數相同                                     |
| 因重疊而沒有標示 | 同一則裡依（起點、清單順序）走過，和**已經畫出來的**相交的那些。前面那個刪掉後，後面那個就畫得出來。只有 `turns` 這樣數；一般文字照舊兩個都畫 |

沒有起訖的實體和其他標記放在**同一個清單、順序不動**。現在的 `withPlaced` 會把它們移到最前面，標了又刪掉會被當成有變更，要一起改。

## 兩邊同一個結果

| 事情                                    | 誰做                 | 怎麼證明                                                                                                                                                                                                                |
| :-------------------------------------- | :------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 值怎麼變成題目（四種 `format`、每一則） | 只有平台             | 新的 `item_turn_cases.json`：設定＋值 → 欄位。平台跑全部；瀏覽器拿同一份的欄位當輸入，驗每一則的文字與能不能圈                                                                                                          |
| 作答對不對                              | 兩邊                 | `answer_check_cases.json`：`items` 改成題目欄位的樣子，兩邊都從 `format` 判斷。加：每則的頭尾、超出、文字不符、沒有則、則不存在、沒有起訖、跨則三元組、同起訖不同則、相交、emoji、數字當文字、`raw_turns`、造出來的類型 |
| 是不是同一筆                            | 兩邊                 | `answer_value_cases.json` 的 `sameEntry` 加對話串                                                                                                                                                                       |
| 預填帶進來的樣子                        | 只有瀏覽器           | 新的 `dialogue_prefill_cases.json`：欄位＋預填＋規則 → 作答、錯誤清單、兩個個數。平台把同一份的作答送進 `check_answer`，不得有任何位置錯誤                                                                              |
| 哪一欄預填                              | 平台；新增任務頁各算 | `prefill_source_cases.json` 加 `other` 與記號；新增任務頁仍認不得，寫在既有的 `browser` 差異裡                                                                                                                          |

瀏覽器內部：

- `AnswerItem` 的 `isPair`、`isTalk` 改成一個 `places`：`text`、`segment`、`utterance`、`none`。`sourcesOf` 對話串時回每則一個 `SourceItem`，`segment` 是從 0 起算的第幾則
- `toStored` 依 `places` 把 `segment` 寫成 `segment` 或 `utterance`（加 1），`fromStored` 反過來；沒有起訖的部分才另外帶著自己的則。文字一律從那一則切，不再信任存著的字
- 相交、同一個位置、刪實體時連帶的三元組、實體類型的對照都比 `segment`，不必改規則
- 整合區塊在對話串上也合成一塊

## 分層與類別

都在 `app/modules/task/` 與 `app/modules/dataset/`。沒有動 `app/core/`，沒有新的 `ignore_imports`：`task` 照舊只呼叫 `dataset.service` 的 `public_values`、`version_column_facts`、`read_prefill`。

| 檔案                                                             | 異動                                                                                                                            |
| :--------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------ |
| `task/item_turns.py`                                             | **新增**，純函式：值變成每一則、編號對到第幾則。搜過 `item_summary.Turn`（只有發言者與文字、缺一則就整串不算）與 `thread_value` |
| `task/item_fields.py`                                            | `ItemField` 多 `turns`；`format` 多兩種；輸入是對話串時呼叫 `item_turns`                                                        |
| `task/answer_check.py`                                           | `AnsweredItem` 的 `is_conversation` 換成 `places`；新增 `answered_item`；拿掉 `not_answerable_yet`；位置與相交認得第幾則        |
| `task/prefill_sources.py`                                        | 多一個參數：哪些輸出類型可以沒有位置                                                                                            |
| `task/service/item_texts.py`                                     | `prefills_of` 把編號換成第幾則；有記號的欄位，值是實體的清單就收                                                                |
| `task/service/annotation_workspace.py`、`annotation_writes.py`   | 接上；`_is_conversation` 拿掉                                                                                                   |
| `task/service/problems.py`                                       | 代碼的英文                                                                                                                      |
| `task/schemas/annotation_workspace.py`、`annotation_prefills.py` | 回應的新欄位                                                                                                                    |
| `dataset/column_facts.py`、`dataset/service/column_facts.py`     | `ColumnFacts.unplaced`；讀預填時帶出文字與 `utterance`                                                                          |

```mermaid
classDiagram
  direction LR
  class AnnotationWorkspaceService {
    <<service 修改>>
    +item(grant AccessGrant, run_type RunType, item_id str) AnnotationWorkspaceItemContentData
  }
  class AnnotationWriteService {
    <<service 修改>>
    +write(grant AccessGrant, run_type RunType, item_id str, body AnnotationWriteRequest, action WriteAction) WriteOutcome
  }
  class ItemTextReader {
    <<service 沿用>>
    +answering(config StoredSettings, version_id UUID, item_id UUID, declarations, unplaced frozenset~str~) AnsweringContent
  }
  class item_texts {
    <<service 的函式 修改>>
    +prefills_of(content AnsweringContent, fields Sequence~ItemField~) tuple~OutputPrefill~
  }
  class item_turns {
    <<純函式 新增>>
    +item_turns(thread Mapping, value object) tuple~ItemTurn~ | None
    +turn_places(turns Sequence~ItemTurn~) Mapping~str, int~
  }
  class ItemTurn {
    <<值 新增>>
    +text str
    +speaker str | None
    +number str
    +reply_to str | None
  }
  class item_fields {
    <<純函式 修改>>
    +content_columns(config StoredSettings) tuple~ContentColumn~
    +item_fields(columns, values) tuple~ItemField~
  }
  class answer_check {
    <<純函式 修改>>
    +answered_item(fields Sequence~ItemField~, is_pair bool) AnsweredItem
    +check_answer(sent, rules AnswerRules, item AnsweredItem, draft bool) CheckedAnswer
  }
  class prefill_sources {
    <<純函式 修改>>
    +prefill_sources(config, facts, declarations, unplaced frozenset~str~) Mapping~str, str~
  }
  AnnotationWorkspaceService --> ItemTextReader
  AnnotationWriteService --> ItemTextReader
  AnnotationWorkspaceService ..> item_texts
  AnnotationWorkspaceService ..> item_fields
  AnnotationWriteService ..> item_fields
  AnnotationWriteService ..> answer_check
  item_fields ..> item_turns
  item_turns ..> ItemTurn
  item_texts ..> item_turns
  ItemTextReader ..> prefill_sources
```

`item_turns.py` 讀題目的內容，要列進 `critical-coverage.json` 的「答案隔離」，也列進 `tests/lint/test_annotation_list_readers.py` 確認查得到的檔案，和 `item_fields.py`、`item_summary.py` 相同。

`turn_places` 只回沒有重複的編號。`ItemTurn.number` 依序排出來就是「第幾則 → 編號」，之後要寫 `#編號` 的功能都從這裡取。

## 關鍵情境

其餘 Scenario 是畫面的事，或只換了題目的內容，走法和既有的讀題目相同。

### Scenario: 定位不到就不猜

```mermaid
sequenceDiagram
  participant C as Client
  participant A as 認證與授權依賴
  participant R as Router
  participant S as AnnotationWorkspaceService
  participant T as ItemTextReader
  participant D as DB
  C->>R: GET …/annotation-workspace-items/{datasetItemId}
  R->>A: 登入者、標記員身分、權限的格
  alt 未登入／看不到任務或不是標記員／格關著
    A-->>C: 401／404／403
  end
  R->>S: item(grant, run_type, item_id)
  S->>D: 快照：那一筆是不是自己的
  alt 不是
    S-->>C: 404，不說原因
  end
  S->>T: answering(…)
  T->>D: 整欄的事實；只點名題目與預填的欄位
  T-->>S: 值
  Note over S: 快照之後、另一個執行緒：<br/>item_turns 只留點名的四個值；<br/>預填的編號換成第幾則，換不到是空值
  S-->>R: fields（turns）、prefills（沒有起訖的只有標籤與文字）、answer
  R-->>C: 200
```

平台不找位置。出現三次的文字由畫面照 §預填 留在清單、計數。

### Scenario: 對話串內的座標

```mermaid
sequenceDiagram
  participant C as Client
  participant R as Router
  participant S as AnnotationWriteService
  participant K as answer_check
  participant D as DB
  C->>R: PUT …/annotation-draft 或 …/annotation-submission（utterance 3、start、end、text）
  Note over R: 認證、CSRF、授權與 body 上限照舊：401／403／404／413／422
  R->>S: write(…)
  S->>D: 快照：自己的那一筆、凍結的設定、題目
  S->>K: answered_item(fields) 與 check_answer
  Note over K: 用標記員看到的同一份每一則的文字
  alt 那一則不存在、超出、文字不符、相交、raw_turns 上有標記
    K-->>S: 每一個錯誤的位置與代碼
    S-->>C: 400 ANNOTATION_INVALID，不含文字、編號或則數
  end
  S->>D: 上鎖、再確認、寫紀錄與歷程、commit（不變）
  S-->>R: 狀態、時間、記號
  R-->>C: 200
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                           | 異動 | 摘要                                                         |
| :------------------------------------------- | :--- | :----------------------------------------------------------- |
| §04-02 標記工作區 › 對話串上的作答（規劃中） | 新增 | 四種格式、每一則、編號怎麼換、整欄的新記號、檢查；改到的檔案 |
| §決策紀錄                                    | 新增 | 一列，標為規劃                                               |

錯誤碼與端點授權兩份見 `api-contract.md`。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`（不變：兩處都是 JSON 欄位裡的內容，ER 沒有寫到這一層）

| 表                     | 異動                              | 欄位／索引                                                                | 波及的表                                                   | Alembic migration 可逆 | SQLite 與 PostgreSQL 的差異 |
| :--------------------- | :-------------------------------- | :------------------------------------------------------------------------ | :--------------------------------------------------------- | :--------------------- | :-------------------------- |
| `annotation_record`    | 說明（規劃）                      | `answer_payload` 的 `utterance`：有起訖時一定有；沒有起訖時，來源記了才有 | 歷程的快照、審核與仲裁的值用同一份形狀，跟著適用；資料不改 | 沒有 migration         | 無                          |
| `dataset_import_batch` | JSON 裡多一個可有可無的鍵（規劃） | `public_column_facts` 的每一欄可多 `unplaced: true`，形狀的值不變         | 無                                                         | 沒有 migration         | 無                          |

不需要 migration 的理由：沒有欄、限制或索引改變；`answer_payload` 已經有 `utterance`；沒有 `unplaced` 就是否，舊的列不必補。

**退回舊版**：舊程式略過不認得的鍵，看到的是 `other`，和今天一樣不預填；題目照常讀得到，不必重新匯入。

### #1317 到本單之間存的作答

- 對話串上要圈選的那幾種只可能是空的，或是草稿裡勾了「無法判定」；兩種都照樣讀得回來，不換算
- 有存過就照存的，不再帶入預填；取消「無法判定」才從預填重新開始（Q79）
- 同一份作答裡別的輸出類型不受影響
- 更新時還開著的舊頁面認不得新的 `format`，要重新整理

## 效能

不截斷。**全部的發言都在頁面裡**，看不到的只略過繪製（CSS `content-visibility: auto` 加預估高度），所以瀏覽器的搜尋、讀螢幕與跨很遠的捲動都照舊。不採用只放看得到的那幾列的做法，它會讓這三件事失效。

一筆的內容不超過 1 MiB；20,000 則那一份約 50 個位元組一則，另有 5,000 個標記，來自存著的草稿，因為同一筆紀錄放不下。

| 動作                                     | 25 則   | 500 則 | 20,000 則 |
| :--------------------------------------- | :------ | :----- | :-------- |
| 平台回完一筆題目（兩種資料庫）           | 0.3 秒  | 0.3 秒 | 2 秒      |
| 收到回應到可以圈選（含找沒有起訖的實體） | 0.2 秒  | 0.5 秒 | 4 秒      |
| 放開滑鼠到標記畫好                       | 0.05 秒 | 0.1 秒 | 0.3 秒    |
| 切換兩種顯示                             | 0.05 秒 | 0.1 秒 | 1 秒      |
| 平台檢查一次送出                         | —       | 0.3 秒 | 2 秒      |

- **怎麼量**：正式建置、Chromium、不限速；平台在兩種資料庫各量一次。用 `performance.mark` 記動作到下一次畫完，同一個動作 5 次取中位數，另記最長的一次。數字、機器與指令寫進 `acceptance.md`，不放進 CI 當門檻
- **CI 守的是次數不是秒數**：500 則時圈選一次，只有那一則（與取代掉標記的那一則）重畫；切換顯示只重畫有標記的那幾則
- 要避開的寫法：每一則都從整份標記裡篩自己的（則數乘標記數），先依則分好一次；每次變更都重算每一則的長度
- 20,000 則時另驗：捲到最後一則、`Ctrl+F` 找最後一則的字、在最後一則圈選
- 量不到就先改做法；仍不到就停下來回報，不截斷。上限以一個要圈選的塊為準；每多一塊就多畫一份，兩塊的情況另外量、另外記
- **接受的風險**：1 MiB 的紀錄裡只有一則有文字、其他都是很短的元素時，約 524,000 則、回應約 30 MiB，瀏覽器分頁可能沒有反應。資料合法，照樣給全部、不截斷，也不保證時間。這種紀錄在平台與瀏覽器各量一次並記下

## 給使用者的介面說明

本次無共用元件異動。

## 權限檢查點

角色、權限的格與那一筆是不是自己的，都和現在的讀寫相同，沒有放寬。

| 不能離開平台的                       | 在哪裡擋                                                                                   |
| :----------------------------------- | :----------------------------------------------------------------------------------------- |
| 沒有指到的子欄位（名稱、值、有沒有） | `item_turns` 只取點名的四個；它的輸出沒有放其他東西的地方                                  |
| 輸出、沒有用途、受保護的欄位         | 查詢只點名題目與真的拿來預填的欄位；宣告的欄位不能用時和沒宣告逐字相同                     |
| 預填的 `utterance` 原字              | 只給換好的第幾則或空值；重複、找不到、格式不對都是同一個空值                               |
| 沒有起訖的實體的文字                 | 只來自宣告的欄位；對話串欄位自己不能宣告，因為標記員只看得到它的一部分；輸出欄位的不會用到 |
| 錯誤與個數                           | 錯誤只有位置與代碼；兩個提示的個數由瀏覽器從他自己看得到的作答算，平台不給任何個數         |

測試集答案：受保護的內容不在查詢裡，形狀的判斷也只看可公開的欄位，所以是不是測試集題目，回應都一樣。防洩漏的測試擴到對話串：

- 記號同時放在沒有指到的子欄位的**名稱與值**、巢狀的物件、不是物件的元素、輸出欄位、宣告成預填來源的對話串欄位裡的 `label`、背景參考以外沒有用途的欄位、受保護的欄位、找不到的 `utterance`
- 看外框、左欄、題目、兩個寫入的成功與每一種拒絕、標頭與 log
- 兩份只差受保護內容的資料集，每個回應逐字相同；另留一個一定會失敗的反例
- 畫面上再驗一次：收到的資料、DOM、錯誤清單與提示

## 留給後面的單

| issue        | 拿什麼                                                                                                                                                           |
| :----------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| #1228 審核   | 同一種題目欄位；別人的作答照 `utterance` 放回對話串；沒有起訖的實體可能沒有所屬發言。送出審核的檢查用同一個 `check_answer`。配對的「兩段各建一個」不是這裡的找法 |
| #1319 鎖定   | 題目與檢查都不因鎖定改變；鎖住時照樣能讀、能切換顯示                                                                                                             |
| #1339、#1351 | 位置寫成 `#編號` 加起訖；編號以 `item_turns` 從那一輪凍結的資料換回來，不存進作答或歷程                                                                          |
| #1258 結果   | 存的是第幾則；匯出要不要另給編號由它決定。沒有所屬發言的實體是合法的                                                                                             |
| #784 一致性  | 合併鍵已含所屬發言；相交只在同一則裡比；沒有起訖的用文字比                                                                                                       |

## 待決與提醒

沒有新的待決問題。提醒 planner：

- 第 5、7、11、15、16 條各寫一個 Scenario；另要有：沒有起訖的實體存得進去、`raw_turns` 只能勾無法判定、編號重複、以前匯入的資料集
- 錯誤清單多一句「沒有記是哪一則發言」，字由 `ui-design.md` 定
- 規格 03-02 要補 `utterance` 寫的是編號、04-02 要補裁定，另開文件單
