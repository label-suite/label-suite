# System Design

本單有兩部分：間距的規則（下面 §分層與類別 到 §關鍵情境），與接手的八條（§接手的八條）。沒有新端點、新表、新類別。Router、Repository、Model 都不動，下面只畫被改的函式。

本次無共用元件異動（`app/core/` 不動），也沒有用到別的模組，不加 `ignore_imports`。

## 分層與類別

```mermaid
classDiagram
  class TaskCreateService {
    +create(...)
  }
  class TaskSettingsUpdateService {
    +update_label_config(...)
  }
  class task_settings_rules {
    +check_label_config(document, ...) list~CreateProblem~
  }
  class output_settings_rules {
    +validate_output_settings(entry, common, settings) list~SettingsProblem~
    -_dimension(path, values, keys) _Found  «改»
    -_scaled(low, high, step) tuple|None  «新，模組內私有»
  }
  TaskCreateService --> task_create_rules
  TaskSettingsUpdateService --> task_settings_rules
  task_create_rules --> task_config_rules
  task_settings_rules --> task_config_rules
  task_config_rules --> output_settings_rules
  output_settings --> output_settings_rules : 啟動時檢查預設與範本
```

- 沿用：整條路徑（service → `check_*` → `validate_task_config` → `validate_output_settings`）都已存在；`app/core/` 沒有異動。
- 規則掛在欄位種類 `dimension` 與 `dimension_list` 共用的 `_dimension`，不看任務類型或輸出類型（Hard Rule 5）。這個函式已被建立任務、儲存任務設定、啟動時檢查預設與範本三條路共用。
- 新增的 `_scaled` 是 `output_settings_rules.py` 內的私有函式。搜過 `backend/app/`，沒有現成的十進位換算（`Decimal` 只用在別處的計分，與設定檢查無關），所以不抽成共用元件。
- 測試集答案：這條規則只看設定的最小值、最大值、間距，沒有答案或測試集資訊，不涉及隔離。

### 規則定義（前後端同一份）

1. 取三個數的十進位文字（Python `Decimal(repr(float(x)))`；前端 `String(x)`，兩邊都是最短來回可還原的文字，含指數寫法一併解析），找出最長的小數位數，三個數都乘成整數（Python `int`、TS `BigInt`）再比較。
2. `min_not_below_max`：換算後 `min >= max`，改用這個比較；`step_not_positive` 維持 `step <= 0`（與換算無關）。
3. 新代碼 `step_exceeds_range`：只在 `max > min` 且 `step > 0` 時檢查，條件是 `step > max - min`。剛好相等、除不盡都不觸發。路徑是該維度的 `step`；沒有參數，後端訊息固定英文、不帶數值，前端自己算差並格式化。
4. 代碼順序：`step_not_positive` 之後、`too_few_items` 之前；後端 `ProblemCode` 與前端 `settingsProblemCodes` 同名同序。
5. 最小值不小於最大值時只報 `min_not_below_max`；`step <= 0` 與 `step_exceeds_range` 不會同時成立。
6. 小數位數超過 20 時，兩端都退回直接的浮點數比較。不會讓兩端不一致的原因：是否退回只取決於最短來回文字的小數位數，兩端的最短文字相同；退回後兩端比的是同一組 IEEE 754 雙精度數，同一個減法與比較，答案相同。20 位足夠涵蓋人會輸入的小數，更多位數只會是惡意或誤貼，那時兩端同樣不精準但同樣一致（案例清單放一個極長小數固定這一點）。
   退回時，訊息顯示的差（前端格式化）四捨五入到 15 位有效數字，因為雙精度數只有這麼多有效位，後面都是雜訊；案例清單加一個超過 20 位小數、驗證顯示的差不帶長串尾數的案例（前端單元測試斷言）。
   案例（浮點會誤擋，整數比較才答對）：0.1 到 0.3 配 0.2 通過（浮點差是 0.19999999999999998）、配 0.21 擋下且顯示的差是 0.2；0.2 到 0.7 配 0.5 通過（浮點差 0.49999999999999994）。0.1 到 0.4 配 0.3 只用來驗顯示的差沒有雜訊（浮點也會通過，證明不了比較）。已用 Python 與 Node 驗過這些浮點值。
7. 只有 `is_number` 為真的值才進換算（有限的 JSON 數字，布林不是），其他維持原有 `wrong_type`。

## 關鍵情境

### Scenario: 03-02-S226 間距大於最大值與最小值的差（建立任務）

```mermaid
sequenceDiagram
  participant Client
  participant Auth as 認證與授權依賴
  participant Router
  participant Service as TaskCreateService
  participant Rules as check_task_create / validate_output_settings
  Client->>Auth: POST /api/v1/tasks（cookie）
  alt 401 / 403
    Auth-->>Client: 既有錯誤
  end
  Auth->>Router: 通過
  Router->>Service: create(...)
  Service->>Rules: 檢查整份設定
  Note over Rules: _dimension：max>min 且 step>0 且 step>max-min<br/>回 (dimensions, i, step, step_exceeds_range)
  alt 有問題
    Rules-->>Service: problems
    Service-->>Router: TaskCreateInvalidError
    Router-->>Client: 400 TASK_CREATE_INVALID，errors 含 step_exceeds_range
  end
```

### Scenario: 03-03 設定分頁儲存間距過大的設定

```mermaid
sequenceDiagram
  participant Client
  participant Auth as 認證與授權依賴
  participant Router
  participant Service as TaskSettingsUpdateService
  participant Rules as check_label_config
  participant Repo as Repository
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-label-config
  alt 401 / 403 / 404
    Auth-->>Client: 既有錯誤
  end
  Router->>Service: update_label_config(...)
  Service->>Repo: 讀已存設定
  alt 不是草稿
    Service-->>Client: 409 TASK_NOT_DRAFT（既有，不重新檢查）
  end
  Service->>Rules: check_label_config
  alt 有問題（含 step_exceeds_range）
    Service-->>Router: TaskSettingsInvalidError
    Router-->>Client: 400 TASK_SETTINGS_INVALID，什麼都沒寫入
  end
```

### Scenario: 03-02-S228、S229 除不盡與剛好等於範圍可前進

同上兩張圖的成功分支：規則不觸發，行為與現況相同。

## 接手的八條

開工前 #1200 已合併，它把標記設定變成第三步。A 動到平台；B 的規則在瀏覽器，平台只多給一個筆數；C 全在瀏覽器。B 另含 #1320 的三條（03-02-S276 到 S278）。三個待決問題照主 session 2026-12-23 的決定：

| 待決問題 | 決定                                                                          | 寫在哪裡 |
| :------- | :---------------------------------------------------------------------------- | :------- |
| 9        | 固定開啟的類型送來 `false` 時存成 `true`，不報錯；以前存的讀成 `true`，不遷移 | A        |
| 10       | 缺值那一句跟著覆蓋率走：#1200 之後任務詳情也有覆蓋率，兩頁都有它              | B        |
| 11       | 有缺值的欄位照樣帶入設定，「最多可選數量」照用；不列它的預填資料錯誤          | B        |

### A. 無法判定固定開啟（03-02-S273、S274；03-03-S391 到 S393）

**宣告**：`output_settings.json` 的每一種輸出類型多一個 `alwaysOnKeys`，和 `rejectedKeys`、`retiredKeys` 並列，都必填。序列標註、實體辨識、關係識別寫 `["allow_bypass"]`，其他五種寫 `[]`。程式裡沒有任何類型名稱（Hard Rule 5），以後哪一種要固定只改這個檔案。

- 載入時多檢查三件事，不成立就起不來：每個鍵都是這一種自己的或共通的 `boolean` 欄位；不重複；預設值與範本裡那個鍵都是 `true`。
- 給畫面的方式：`boolean` 欄位的宣告多一個 `alwaysOn`。`TaskCreationService` 組欄位時，鍵在 `alwaysOnKeys` 裡就是 `true`。新增任務（`getTaskCreationOptions`）與任務詳情（`getTaskSettingsOptions`）用同一份回應，所以兩頁同時拿到。
- 開關下方那一句與套用後的提示寫在前端的語言檔，不放進清單：它們是畫面的字，三種都相同。

**整理**：只有一個函式 `OutputSettingsCatalog.keep_always_on(output_configs)`。它收「輸出類型 → 設定片段」，把每一種 `alwaysOnKeys` 的鍵設成 `true` 後回一份新的；清單沒有的類型原樣留著，不丟例外。

| 時機 | 在哪裡呼叫                                            | 效果                                                                        |
| :--- | :---------------------------------------------------- | :-------------------------------------------------------------------------- |
| 寫入 | `build_config_payload`，`config_payload` 唯一的組出處 | 建立任務、儲存標記設定、儲存基本資料、換資料集四條路都經過它                |
| 讀取 | `stored_settings_of`                                  | 任務詳情、編輯、重新組設定都讀到 `true`，草稿與已發布相同；資料庫裡的列不改 |

- **先檢查，後整理。** `validate_output_settings` 不改：`false` 是合法的布林，所以通過；`null`、文字、數字照舊是 `wrong_type`。不多規則代碼。
- 重送的摘要仍以送來的內容計算，不受整理影響。
- 「有沒有改變」要用整理過的比：儲存時拿新的 `payload` 和 `row.config_payload` 比（`service/settings_write.py` 的 `new_values`；儲存基本資料、標記設定與換資料集都用它），改成和 `stored_settings_of(row).payload` 比。否則舊草稿只改名稱時，會因為 `false` 變 `true` 多寫一個設定版本。代價是資料庫裡那個 `false` 會留到設定真的改了那一次。
- 所以**直接讀 `config_payload.output_configs` 的程式不能自己解釋 `allow_bypass`**。今天只有 IAA 計算直接讀片段，它不看這個鍵。#778 讀凍結的設定時用同一個 `keep_always_on`。

```mermaid
classDiagram
  class TaskCreationService {
    <<service creation.py>>
    +options(locale str) TaskCreationOptionsData  «boolean 欄位多 alwaysOn»
  }
  class OutputSettingsCatalog {
    <<config output_settings.py>>
    +declaration(key str) OutputSettingsEntry
    +keep_always_on(output_configs Mapping~str, Any~) dict~str, Any~  «新»
  }
  class OutputSettingsEntry {
    <<config output_settings_rules.py>>
    +always_on_keys tuple~str~  «新»
  }
  class build_config_payload {
    <<function service/task_create_payload.py>>
    +build_config_payload(...) dict~str, Any~  «寫入時整理»
  }
  class stored_settings_of {
    <<function service/settings.py>>
    +stored_settings_of(row TaskSettingsRow) StoredSettings  «讀取時整理»
  }
  class new_values {
    <<function service/settings_write.py>>
    +new_values(...) TaskCurrentValues  «改：和整理過的比»
  }
  class TaskSettingsUpdateService {
    <<service settings_update.py>>
  }
  OutputSettingsCatalog *-- OutputSettingsEntry
  TaskCreationService --> OutputSettingsCatalog
  build_config_payload ..> OutputSettingsCatalog : keep_always_on
  stored_settings_of ..> OutputSettingsCatalog : keep_always_on
  TaskSettingsUpdateService ..> build_config_payload
  TaskSettingsUpdateService ..> new_values
  new_values ..> stored_settings_of
```

搜過 `backend/app/`，沒有現成的「依宣告改寫設定片段」；`compose_config` 只加減實體來源的鍵，所以新增這一個方法。兩個呼叫處用模組載入時驗過的 `OUTPUT_SETTINGS_CATALOG`，函式的參數都不變。宣告的讀取與檢查放 `output_settings_parts.py`，和其他宣告一起；`output_settings_rules.py` 已近 400 行。

**設定檔的「套用」只在瀏覽器**，平台沒有匯入設定檔的端點：

- `output-config.ts` 新增 `keepAlwaysOn(declaration, settings)`：`alwaysOn` 的欄位是 `false` 時改成 `true`，其他值不動，所以 `"no"`、`null` 仍由檢查器報錯。`normalizeLoadedSettings` 最後呼叫它，兩頁的套用都經過這裡。
- `config-document.ts` 新增 `keptOnTypes(document, outputTypeKeys, catalog)`：看**整理之前**的內容，回哪幾種把固定的鍵寫成 `false`，依選擇的順序。沒寫那個鍵不算。
- `saveEditor`（新增任務）與 `checkConfigText`（任務詳情）在通過時多回 `keptOn`，畫面用它組提示。沒通過時不回，也沒有提示。`saveConfigText` 由回布林改成回 `keptOn` 的清單，沒存成是 `null`。
- 新增任務的設定內容本來就在存成後由設定重新產生，所以自動改寫成開啟。任務詳情的「套用」走同一種重新產生。
- 瀏覽器暫存的舊草稿：`syncEditor` 每次變更都會執行而且拿得到選項，在它開頭對每一種已選的類型呼叫 `keepAlwaysOn`，沒有變就回同一個物件。暫存可能比選項先還原，所以 `setTaskNewOptions` 第一次拿到選項時也走一次 `update`。`draft-restore.ts`、`draft-restore-parse.ts` 不改。暫存還原**不經過** `normalizeLoadedSettings`，所以要這一步。
- 任務詳情讀回的設定已由平台整理，畫面不再整理一次。

#### Scenario: 03-02-S274 設定檔關掉也維持開啟（送到平台的那一段）

```mermaid
sequenceDiagram
  participant Client
  participant Auth as 認證與授權依賴
  participant Router
  participant Service as TaskCreateService
  participant Rules as check_task_create
  participant Payload as build_config_payload
  participant Repo as TaskCreationRepository
  participant DB
  Client->>Auth: POST /api/v1/tasks（固定的類型是 true，或直接送 false）
  alt 401 / 403
    Auth-->>Client: 既有錯誤
  end
  Auth->>Router: 通過
  Router->>Service: 建立（摘要用送來的內容）
  Service->>Rules: 檢查整份設定
  alt 不是布林，或有其他問題
    Rules-->>Service: problems
    Service-->>Router: TaskCreateInvalidError
    Router-->>Client: 400 TASK_CREATE_INVALID
  end
  Service->>Payload: 組 config_payload
  Note over Payload: keep_always_on：固定的鍵一律 true
  Service->>Repo: 寫入任務與第一個設定版本
  Repo->>DB: INSERT
  Service-->>Router: 結果
  Router-->>Client: 201（沒有提示欄位）
```

03-03-S392 儲存時相同：`updateTaskLabelConfig` 走同一個 `build_config_payload`，回應是整理過的設定。

#### Scenario: 03-03-S393 舊草稿存著的關閉當成開啟

```mermaid
sequenceDiagram
  participant Client
  participant Auth as 認證與授權依賴
  participant Router
  participant Service as TaskSettingsService
  participant Repo as TaskSettingsRepository
  participant DB
  Client->>Auth: GET /api/v1/tasks/{taskId}/task-settings-detail
  alt 401 / 403 / 404
    Auth-->>Client: 既有錯誤
  end
  Auth->>Router: 通過
  Router->>Service: detail(grant)
  Service->>Repo: find_settings(task_id)
  Repo->>DB: SELECT
  DB-->>Repo: 片段裡 allow_bypass 是 false
  Repo-->>Service: TaskSettingsRow
  Note over Service: stored_settings_of 經 keep_always_on 變成 true，不寫回
  Service-->>Router: TaskSettingsDetailData
  Router-->>Client: 200，config 裡是 true
```

03-02-S273、03-03-S391 讀選項的流程與 `backend-modules.mdx` 現有的圖相同，只是欄位多 `alwaysOn`，不重畫。

### B. 缺值整欄不預填（03-02-S29、S275 到 S278）

**先數清楚空清單。** 輸出欄位的空清單 `[]` 算有值，輸入與背景算缺值（規格 03-02 Q54）。讀檔時還不知道用途，所以不改「缺值」的定義，只多數一個數字，用的時候再依用途換算：

| 在哪裡                                                     | 改什麼                                                                                                                                                                                                                                                    |
| :--------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 背景讀檔：`dataset/field-profile.ts` 的 `summarizeRecords` | 同一趟走訪裡，值是長度 0 的陣列時，`ColumnSummary.emptyLists` 加一；`missing` 照舊也加一。型別與缺值紀錄的清單不變                                                                                                                                        |
| Worker 訊息的檢查：`dataset/worker-messages.ts`            | 認得 `emptyLists`：是筆數，而且不大於 `missing`                                                                                                                                                                                                           |
| 合併：`mergeSummaries`                                     | 各檔案的 `emptyLists` 相加，放進 `FieldProfile.emptyLists`；某個檔案沒有這一欄時加 0                                                                                                                                                                      |
| 換算：`field-profile.ts` 新增 `outputCounts(profile)`      | 回 `{ present: present + emptyLists, missing: missing − emptyLists }`。覆蓋率、缺值那一句、整欄要不要預填**都只呼叫它**                                                                                                                                   |
| 平台：`app/modules/dataset/column_profiles.py`（#1200）    | `ColumnProfiler` 同一趟多數一次，`ColumnProfile.empty_list_count` 與 `MissingRecord.is_empty_list`；判斷用現有的 `is_answer`（缺值而 `is_answer` 是真，就是空清單），`is_missing` 不改                                                                    |
| 平台的回應                                                 | `getTaskDataset` 的 `columns[]` 多 `emptyListCount`，`missingRecords[]` 多 `isEmptyList`；`imported-dataset.ts` 的 `columnSummary` 放進 `ColumnSummary.emptyLists`：檔案都留著時用筆數，移除過檔案時數留下的那幾筆。之後和新檔案走同一個 `mergeSummaries` |

- 輸入與背景繼續讀 `missing`，所以第一步的擋下與平台儲存時的檢查都不改。用途一改，畫面重畫時就用新的算法，不必重讀檔案。
- 兩邊要相同：共用的 `backend/tests/contracts/dataset_reading_cases.json` 在 `profile` 多一個 `emptyLists`（欄位 → 筆數；沒寫的欄位是 0，既有案例不必改），加一個案例含 `[]`、`[ ]`、`[[]]`、`{}`、`null`、空字串與每一筆都是 `[]` 的欄位。平台的 `test_reading_cases.py` 與瀏覽器的 `reading-cases.test.ts` 都比對。
- 不選「平台依存著的用途直接算好」：使用者在任務詳情會改用途，那時數字要立刻變。
- 任務詳情有時算不出每一筆（`FieldProfile.partial`：移除了檔案而缺值紀錄沒有全列，或新檔案少了那一欄）。那時沒有覆蓋率，也就沒有缺值那一句；沿用 #1200 的做法，不改。
- 認形狀與建設定不改：`classifyValue` 本來就略過空清單，也不會因此變成混用兩種形狀。第一筆是空清單時 `firstValues` 的值是 `null`，預覽是空的，沒有錯誤。每一筆都是空清單時形狀是 `empty`，不對應任何類型，設定維持預設。
- #778 的平台端判斷「整欄有沒有值」時用同樣的換算：`missing_count - empty_list_count == 0`。

**再決定預填。** 在 `label-config/prefill/plan-prefill.ts` 的同一個迴圈裡分開兩件事：

| 這一欄               | 從欄位帶入設定 | 用欄位預填 | 列資料錯誤       |
| :------------------- | :------------- | :--------- | :--------------- |
| 每一筆都有值         | 照舊           | 照舊       | 照舊，會擋下一步 |
| 有缺值，讀得懂       | 照舊           | 不做       | 不列、不擋       |
| 有缺值，也有資料錯誤 | 不做，留預設值 | 不做       | 不列、不擋       |

- `planPrefill` 多收一個參數 `completeColumns: ReadonlySet<string>`。`draft-prefill.ts` 的 `finish` 從 `draft.dataset.profile` 取 `outputCounts` 的 `missing` 是 0 的欄位傳進去。這份統計涵蓋全部檔案，和覆蓋率是同一份，不必再讀一次。
- 不在集合裡的欄位，`firstValues`、`selectionCounts`、`errors` 都不加；`seeded` 與 `sources` 照舊。預覽的值與被拒絕的位置都以 `firstValues` 為準，所以 `draft-preview.ts`、`checkPrefillPositions` 與各預覽元件不改。唯一的例外是自由文字：`free-text-preview.tsx` 另外看 `sources` 給的欄位，第一筆放不下時顯示「無法預覽」。所以 `label-preview-panel.tsx` 的 `typePrefill` 對不在 `firstValues` 裡的類型，`column` 給 `null`。
- 配對先於缺值的判斷：有缺值的欄位仍占著它對到的類型，另一欄不會頂替。#778 的平台端規則相同。
- 最後一列的理由：讀不懂的欄位建不出可靠的標籤樹，規格 03-02 §從資料集帶入預設值 第 4 條說「不猜也不截斷」。它不預填，所以也沒有要列的錯誤。
- **「最多可選數量」不是從資料算出來的**（system-analysis 待決問題 11 的說法與程式不同）：程式只拿選取數量去查有沒有超過上限。所以沒有東西要另外帶入，上限照建立者填的值；有缺值的欄位不預填，不再查「選了超過上限」。
- 缺值那一句放在 `field-preview/field-role-note.tsx` 顯示覆蓋率的同一個分支，兩個數字都來自 `outputCounts(profile)`。#1200 之後任務詳情共用這個元件，數字來自 `getTaskDataset` 的 `presentCount`、`missingCount` 與 `emptyListCount`，所以兩頁都有這一句，不必分辨是哪一頁。

### C. 位置以字元計（03-02-S272）

**單位**：所有存起來、傳來傳去、顯示出來的位置都是**字元**（Unicode 碼位），和資料檔、Python 相同。只有碰到 JavaScript 字串的那一刻換成索引，用完就丟。不選「一進來就換成索引」：那樣清單、三元組、錯誤句子顯示時都要換回去，#778 的答案也要存字元。

**模組**：新增 `label-config/text-positions.ts`，三個純函式。它不 import 任何東西，不讀設定，也不認得預覽的型別，所以 #778 能原樣搬到 `frontend/src/components/answer-controls/`。

| 函式                              | 做什麼                                                                                        |
| :-------------------------------- | :-------------------------------------------------------------------------------------------- |
| `textLength(text)`                | 字元數                                                                                        |
| `positionToIndex(text, position)` | 第幾個字元 → 字串索引。小於 0 當 0，超過結尾當結尾                                            |
| `indexToPosition(text, index)`    | 字串索引 → 第幾個字元。索引落在一個字元中間時，算到那個字元之後（瀏覽器圈選不會產生這種索引） |

以 `for…of` 走訪字串即可，不用 `Intl.Segmenter`：它數的是看起來的個數。

**兩個邊界**：

| 邊界     | 要改的函式                                          | 改成                                                                                      |
| :------- | :-------------------------------------------------- | :---------------------------------------------------------------------------------------- |
| 資料進來 | `dataset/record-views.ts` 的 `firstRecordCell`      | 文字格的 `length` 用 `textLength(value)`，在 Worker 裡以整段文字算，早於 500 個索引的截斷 |
| 資料進來 | `dataset/first-record-check.ts` 的 `isPreviewText`  | 比 `textLength(value) <= length`。不改的話，有表情符號的短文字會被當成壞資料拒收          |
| 畫出來   | `preview/span-text.tsx` 的 `SpanText`               | 標記與圈選的範圍先換成索引，再切字                                                        |
| 畫出來   | `preview/preview-source.ts` 的 `textAt`             | 兩端換成索引再 `slice`                                                                    |
| 圈下來   | `preview/span-text.tsx` 的 `offsetIn`               | 回 `textLength(before.toString())`                                                        |
| 圈下來   | `label-config/snap-selection.ts` 的 `snapSelection` | 進來換成索引、比詞界，出去換回字元；參數與回傳不變                                        |

- 資料檔的 `start`、`end` 本來就是字元，**不轉換**。`check-prefill-positions.ts`、`span-rules.ts`、三元組、已標記清單、錯誤清單與 `data-start` 等屬性都只比較或顯示位置，邏輯不改；`prefill-shapes.ts` 等處寫「JavaScript string index」的註解要改。
- 截斷不會切開一個字元，所以截斷後的文字是原文的開頭，位置仍然對得上；超出截斷處的標記照舊只列在清單。`raw` 格的 `length` 不和位置比，不改。
- 字數上限那幾處 `Array.from(text).length` 算的是同一種數，但不是位置，本單不動。

**特殊的字**（已用 Python 與 Node 對過）：

| 文字                               | 字元數 | 起點、終點 | 標起來的 |
| :--------------------------------- | -----: | :--------- | :------- |
| `👍🏽今天天氣很好`                   |      8 | 4、6       | 天氣     |
| `😀好`（代理對）                   |      2 | 0、1；1、2 | 😀；好   |
| `👨‍👩‍👧家`（以連接符組合）             |      6 | 5、6       | 家       |
| `🇹🇼台灣`                           |      4 | 2、4       | 台灣     |
| `❤️愛`（帶變體選擇符）             |      3 | 2、3       | 愛       |
| `e`、U+0301、`a`                   |      3 | 2、3       | a        |
| `a`、U+D83D、`b`（單獨的代理字元） |      3 | 2、3       | b        |

- 範圍切在組合的中間（例如 👍 與 🏽 之間）是合法的，照位置切成兩段，不擴大也不報錯。
- 平台目前沒有計算位置的程式，#778 的平台也只原樣照給，所以**沒有前後端共用的案例檔**。上表寫進 `text-positions.test.ts`，期望值來自 Python。
- 每次轉換走一遍文字。這裡的文字最多 500 個索引，夠快；#778 用整段原文時要自己量，15 萬個索引走一遍約 7 毫秒。

### 測試（接手的八條）

| 件  | 測什麼                                                                                                                                                                                     | 在哪裡                                                                                                                                                                                           |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | 載入檢查：鍵不存在、不是布林、重複、預設或範本是 `false` 都起不來；`keep_always_on` 不改輸入、不動其他類型、不認得的類型原樣留著                                                           | 新檔 `backend/tests/unit/task/test_output_settings_always_on.py`                                                                                                                                 |
| A   | `false` 沒有問題、`null` 與文字是 `wrong_type`，前後端相同                                                                                                                                 | 共用的 `output_settings_cases.json`                                                                                                                                                              |
| A   | 建立與儲存送 `false` 存成 `true`，可關的類型照存 `false`；存著 `false` 的草稿與已發布任務都讀到 `true`，資料列不變；舊草稿只改名稱不多設定版本                                             | `backend/tests/integration/task/` 的新檔 `test_task_create_always_on.py`，與 `test_task_label_config_update.py`、`test_task_settings_read.py`、`test_task_basic_info_update.py`                  |
| A   | 套用後的值、改寫的文字與 `keptOn` 的順序；沒寫那個鍵不提示；暫存先還原、選項後到                                                                                                           | `output-config.test.ts`、`config-document.test.ts`、`label-settings-form.ts` 的測試、`task-new-draft-store.test.ts`                                                                              |
| B   | 空清單的筆數：單一檔案、兩個檔案合併、任務詳情移除一個檔案（`imported-dataset.test.ts`）、訊息的檢查、`outputCounts`；平台與瀏覽器對共用案例答案相同；`getTaskDataset` 的 `emptyListCount` | `field-profile.test.ts`、`worker-messages.test.ts`、`reading-cases.test.ts`；`backend/tests/unit/dataset/` 的 `test_column_profiles.py`、`test_reading_cases.py`；`test_task_dataset_reading.py` |
| B   | 上表三列、兩個檔案只有一個缺欄位、選太多不擋                                                                                                                                               | `plan-prefill.test.ts`、`draft-prefill.test.ts`                                                                                                                                                  |
| C   | 上表每一列來回轉換；畫、圈、吸附、`textAt`、長度與 Worker 訊息的檢查                                                                                                                       | `text-positions.test.ts` 與各檔案同名的測試                                                                                                                                                      |

## 資料模型異動

無。不新增表、欄位、索引，沒有 Alembic migration（SQLite 與 PostgreSQL 都不受影響）。已存任務的設定不遷移：草稿重新送出時才被新規則擋下；已發布任務設定凍結，後端不重新檢查（儲存端點在檢查之前就以 `TASK_NOT_DRAFT` 拒絕）。

接手的八條也沒有：`config_payload` 的形狀不變，以前存的 `allow_bypass: false` 留在資料庫裡，由讀取時整理（§接手的八條 A）。

## 技術待決問題

無。交易、session 沿用既有；規則是純函式，無 I/O。

## 常駐文件異動

- `docs/diagrams/architecture/backend-modules.mdx`：§03-02 新增任務 的設定宣告、「設定」兩列、設定的存法與 Class 圖，§03-03 調整任務設定 的「全有或全無」，加上 `alwaysOnKeys`、`alwaysOn` 與 `keep_always_on`，標「規劃中」；決策紀錄一列。
- `data-table-dictionary.mdx`、`database-schema.er.json`：不改。間距的規則也不動任何常駐文件。
