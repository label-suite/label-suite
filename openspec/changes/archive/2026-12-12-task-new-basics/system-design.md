# System Design

本 change 實作規格 03-02 新增任務的第一步「基本資料」（03-02-S01–S60、S179、S180、S181、S184），另承接 #725 的工作頁籤與 #730 的 03-01-S54、07-03-S10。範圍與邊界以 `system-analysis.md` 為準；它的 11 題已於 2026-12-12 全部決議（#759 留言「決議（2026-12-12 夜間，依維護者授權採建議答案）」），下文照決議寫。

結論先講：**第一步只需要一個新的後端端點**，`GET /api/v1/task-creation-options`（`getTaskCreationOptions`），放在既有的 `task` 模組。資料集的上傳、檢查、剖析與預覽全部在瀏覽器完成，建立任務之前不送到後端；沒有新表、沒有 migration、沒有暫存上傳，也沒有回收工作。下一節逐項說明為什麼。

## 第一步要後端做什麼

| #   | 需求                                                                                                         | 設計                                                                                                                                                               | 依據                                                                                                                                                         |
| :-- | :----------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | 進頁時判斷能不能建立任務，被關掉就帶回任務列表或在頁籤內顯示無法開啟                                         | 新端點 `getTaskCreationOptions` 掛 `require_permission(task.create)`；格關掉回 `403 PERMISSION_DENIED`，前端依它處理。頁面每次掛載（含切回頁籤）都重打一次，不快取 | S03、§卡控機制 第 1、2 列、Q18；決議 6；07-02-S26、S28；§卡控機制「權限每一次請求都重新看一次」                                                              |
| 2   | 三組選擇的內容（大分類與它底下的輸出類型、各大分類單選或多選、輸入類型與它要幾個輸入欄位）、自動猜測的線索詞 | 同一個端點回傳，內容來自 `task` 模組的新設定檔 `creation_options.json`；輸出類型的名稱取自既有的輸出類型名單                                                       | Hard Rule 5；§目標 第 2 條；§選這個任務要產出什麼 第 1–4、13 條；§自動猜測輸入欄位 第 1、2 條；S51–S60；capability `task-list`「輸出類型名單由後端設定提供」 |
| 3   | 檔案上限、最少筆數、名稱字數                                                                                 | 同一個端點回傳三個常數，前端與之後建立任務的重驗用同一份值                                                                                                         | §上傳資料集 第 2 條、Q9、Q12；§任務名稱 第 2 條                                                                                                              |
| 4   | 上傳資料集、只收 JSON、200 MB、UTF-8、一行一筆、資料列來源、欄位剖析、缺值、至少 2 筆、單檔預覽              | **不經後端**，在瀏覽器完成                                                                                                                                         | 見下方「為什麼資料集不送到後端」                                                                                                                             |
| 5   | 沒建成任務的上傳檔案不保留                                                                                   | 後端從沒收到檔案，沒有東西要清；前端在確認離開、關掉頁籤、登入狀態結束時清掉本頁保留的內容                                                                         | 決議 10；§四個步驟 補充條                                                                                                                                    |
| 6   | 切頁籤後還原第一步                                                                                           | 不在後端存草稿；本頁自己在前端保留內容，頁籤層只記網址與未儲存旗標                                                                                                 | 決議 4、5；07-02 §切換頁籤與狀態還原；capability `workspace-tabs`                                                                                            |

### 為什麼資料集不送到後端

候選做法有兩個：上傳到後端暫存、由後端剖析並回預覽；或在瀏覽器讀檔、剖析與檢查，到建立任務時才上傳。選後者，理由如下：

- **規格要求的回饋是即時的**。欄位預覽「立刻」出現（§欄位預覽與欄位的用途 第 1 條），改用途、換資料列來源、移除檔案後，缺值、清單標題、對話串都要立刻重算（第 8、11、12 條，§清單標題 第 8 條）；缺值要看全部紀錄（第 8 條）。後端剖析的話，每次改用途都要回傳全部紀錄的統計或來回一次，前端仍然要握有全部紀錄才能即時重算。
- **建立之前不寫入正式任務資料，也不保留沒建成的上傳**（§四個步驟 補充條、決議 10）。後端暫存就要有暫存的歸屬、過期與回收；關頁籤與關瀏覽器時無法保證送得出清除請求，必須另做逾時回收工作。檔案不離開瀏覽器，這兩條自然成立。
- **不開出「匯入前預覽」的讀取管道**（05-03 §匯入前的預覽只屬於匯入前 第 1、3 條）。後端暫存加預覽端點，就是一條在匯入之前讀原始資料的一般管道；資料留在建立者自己的瀏覽器，沒有這條管道。
- **頻寬**。每個檔案最多 200 MB，建立之前上傳，等於使用者每次追加或換檔都要先傳一次，建立時還要再傳或再綁一次。

代價與處理：

- 規則在前端與後端各有一份。建立任務的端點（#762）**必須**以同一套規則重驗（Hard Rule 9，不信任前端），前端的檢查只是即時回饋。兩邊以同一份案例清單各自組出測試樣本，見「技術待決問題與風險」第 1 列。
- 大檔案在瀏覽器剖析會吃記憶體與主執行緒，見同節第 2 列。

### 前端檢查的順序與規則

這一段是給 ui-design、design 與前端實作的技術約束，畫面與文案以 ui-design 為準。

1. **逐檔**依序檢查，前一項不過就停，只擋那一個檔案（§上傳資料集 補充條、決議 11）：
   1. 副檔名是 `.json`（不分大小寫），不是就「不支援此格式」
   2. `File.size` 不大於 `datasetFileMaxBytes`（`200 * 1024 * 1024`）；在讀檔之前就判斷，超過的檔案不讀進記憶體
   3. 以嚴格 UTF-8 串流解碼（`TextDecoder("utf-8", { fatal: true })`，每段 `stream: true`，邊讀邊解碼、不拼接整份位元組），遇到不合法的位元組序列就擋下，指名那個檔案是編碼問題；開頭的 UTF-8 BOM 去掉後照常處理
   4. 先當整份 JSON 解析；失敗時改成一行一筆，略過空白行，任一非空行解析失敗就當成不是 JSON
   5. 追加的檔案：在目前的資料列來源下取得出紀錄，而且第一層鍵的集合與已上傳的完全一致；不符就擋下並說明（決議 2 的兩句）
2. **整個資料集**的條件不是逐檔擋，而是讓「下一步」不能點並即時說明（Q22）：找不到可用的資料列來源、合併後少於 `datasetMinRecords`（2）筆、輸入類型、輸入欄位數量、缺值。
3. 缺值的定義照 Q13：沒有這個鍵、`null`、空字串或只有空白、空陣列、空物件；`0` 與 `false` 算有值。
4. 自動猜測只用回應裡的線索詞與上限，只猜輸入，不覆寫已指定的用途（§自動猜測輸入欄位、Q15）。

## 元件清單

全部在 `backend/app/modules/task/`；不新增模組、不動 `app/core/`。

| 層                | 元件                                                                                                                                                                                                               | 職責                                                                                                                                                                                              | 新增或沿用              |
| :---------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------- |
| Router            | `router.py` 的 `get_task_creation_options`                                                                                                                                                                         | `GET /task-creation-options`；授權依賴 `require_permission(task.create)`；取請求已解析的語言交給 service；設 `Cache-Control: private, no-store` 與 `Vary: Accept-Language`；以 `ok()` 包 envelope | 新增（加在既有 router） |
| Service           | `service/creation.py` 的 `TaskCreationService`、依賴工廠 `get_task_creation_service`                                                                                                                               | 把建立選項與輸出類型名單組成回應；同步、不讀資料庫、不 commit                                                                                                                                     | 新增                    |
| 設定              | `creation_options.py` 的 `TaskCreationOptions`、`TASK_CREATION_OPTIONS`、`get_task_creation_options`、`TaskCreationOptionsError`、上限常數 `TASK_NAME_MAX_LENGTH`、`DATASET_FILE_MAX_BYTES`、`DATASET_MIN_RECORDS` | 讀 `creation_options.json`，載入時對照輸出類型名單驗證，不合就讓服務起不來                                                                                                                        | 新增                    |
| 設定資料          | `creation_options.json`                                                                                                                                                                                            | 四個大分類（key、兩種語言的名稱、`selection`、依序的輸出類型 key）、兩個輸入類型（key、兩種語言的名稱、`inputFieldCount`）、線索詞與還沒選輸入類型時的上限                                        | 新增                    |
| Schemas           | `schemas.py` 的 `TaskCreationOptionsData`、`TaskCategoryOption`、`TaskCreationOutputType`、`TaskInputTypeOption`、`TaskAutoInputGuess`、`TaskCreationLimits`                                                       | 回應；以 `ResponseModel` 為基底，JSON 用 camelCase                                                                                                                                                | 新增                    |
| Repository／Model | —                                                                                                                                                                                                                  | 不讀也不寫任何表                                                                                                                                                                                  | 無                      |
| 沿用              | `app/core/authz.py` 的 `require_permission`、`AccessGrant`                                                                                                                                                         | 授權第 1–3 步；`task.create` 已在 `app/core/permissions.py` 登錄並啟用，PRD 上限兩個系統角色都是開                                                                                                | 沿用                    |
| 沿用              | `app/core/envelope.py` 的 `ok`、`app/core/schemas.py` 的 `ApiResponse`、`ErrorResponse`、`ResponseModel`                                                                                                           | 回應外層與錯誤外層                                                                                                                                                                                | 沿用                    |
| 沿用              | `app/core/i18n.py` 的 `MessageCatalog.effective_locale`、`SUPPORTED_LOCALES`                                                                                                                                       | 請求語言；設定檔每一種語言都要有名稱                                                                                                                                                              | 沿用                    |
| 沿用              | `task/output_types.py` 的 `OutputTypeCatalog`、`get_output_type_catalog`                                                                                                                                           | 輸出類型的 key 與兩種語言的名稱；新設定只引用 key，不另存名稱                                                                                                                                     | 沿用                    |

搜過的既有元件與為什麼不直接用（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：

- **`getTaskOutputTypeCatalog`**：掛的是 `task.list.view`，「檢視任務列表」被關掉、「建立新任務」開著的人會被擋；它的 `group`（`single`、`scoring`、`sequence`、`relation`、`pairs`）是任務列表的標籤分組，不是 03-02 的大分類（例如關係識別在序列底下、自由文字在生成底下）。所以不沿用這個端點，也不讀 `group`。
- **`OutputTypeOption`**：帶 `group`，放進建立選項會讓前端拿錯的分組去畫大分類，所以另立只有 `key`、`name` 的 `TaskCreationOutputType`。
- **`getTaskListAccess`、`getDashboardEntryAccess`**：都回 `canCreateTask` 布林，但各自掛 `task.list.view`、`dashboard.view`，而且回 `false` 而不拒絕。新增任務頁要的是「這一格關掉就被拒絕」，同一個請求順便拿到三組選擇，不必多打一次。
- **`app/core/upload_storage.py`**：第一步不上傳，不用它。建立任務（#762）要保存資料集時再用它的 `begin`／`publish`／`retain`／`rollback`。
- **`output_types.json` 加欄位**：把大分類寫進每一筆輸出類型也可以，但大分類有自己的名稱與單選或多選，放在另一份檔案、以 key 引用名單，03-01 讀的檔案不必改。

## 分層與類別

```mermaid
classDiagram
  direction LR
  class TaskRouter {
    <<router 既有，新增方法>>
    +get_task_creation_options(request Request, response Response, grant AccessGrant, service TaskCreationService) ApiResponse~TaskCreationOptionsData~
  }
  class TaskCreationService {
    <<service creation.py 新增>>
    +__init__(*, options TaskCreationOptions, catalog OutputTypeCatalog)
    +options(locale str) TaskCreationOptionsData
  }
  class TaskCreationOptions {
    <<config creation_options.py 新增>>
    +load(path Path, catalog OutputTypeCatalog) TaskCreationOptions$
    +from_data(data Any, catalog OutputTypeCatalog) TaskCreationOptions$
    +categories() tuple~CategoryEntry~
    +input_types() tuple~InputTypeEntry~
    +auto_input_guess() AutoInputGuessEntry
  }
  class OutputTypeCatalog {
    <<config output_types.py 沿用>>
    +keys() tuple~str~
    +is_known(key str) bool
    +name(key str, locale str) str
  }
  class TaskCreationOptionsData {
    <<schema 新增>>
    +categories list~TaskCategoryOption~
    +input_types list~TaskInputTypeOption~
    +auto_input_guess TaskAutoInputGuess
    +limits TaskCreationLimits
  }
  class TaskCategoryOption {
    <<schema 新增>>
    +key str
    +name str
    +selection Literal~single, multiple~
    +output_types list~TaskCreationOutputType~
  }
  class TaskCreationOutputType {
    <<schema 新增>>
    +key str
    +name str
  }
  class TaskInputTypeOption {
    <<schema 新增>>
    +key str
    +name str
    +input_field_count int
  }
  class TaskAutoInputGuess {
    <<schema 新增>>
    +cues list~str~
    +limit_without_input_type int
  }
  class TaskCreationLimits {
    <<schema 新增>>
    +task_name_max_length int
    +dataset_file_max_bytes int
    +dataset_min_records int
  }
  class require_permission {
    <<core.authz 沿用>>
    +require_permission(key PermissionKey) Callable
  }
  TaskRouter ..> require_permission : task.create
  TaskRouter --> TaskCreationService
  TaskCreationService --> TaskCreationOptions
  TaskCreationService --> OutputTypeCatalog
  TaskCreationOptions ..> OutputTypeCatalog : 載入時驗證 key
  TaskCreationService ..> TaskCreationOptionsData : 組出
  TaskCreationOptionsData *-- TaskCategoryOption
  TaskCreationOptionsData *-- TaskInputTypeOption
  TaskCreationOptionsData *-- TaskAutoInputGuess
  TaskCreationOptionsData *-- TaskCreationLimits
  TaskCategoryOption *-- TaskCreationOutputType
```

沒有 Repository 與 Model：這個端點只讀設定。授權依賴本身讀權限矩陣，走 `admin` 經 `app.state` 提供的 `PermissionMatrixProvider`，與 03-01 相同。

`creation_options.json` 的形狀（名稱照規格與決議 3，英文照原型）：

```json
{
  "categories": [
    {
      "key": "classification",
      "name": { "zh-TW": "分類", "en": "Classification" },
      "selection": "single",
      "outputTypes": ["single_label", "multi_label"]
    },
    {
      "key": "regression",
      "name": { "zh-TW": "回歸", "en": "Regression" },
      "selection": "single",
      "outputTypes": ["single_dimension", "multi_dimension"]
    },
    {
      "key": "sequence",
      "name": { "zh-TW": "序列", "en": "Sequence" },
      "selection": "multiple",
      "outputTypes": ["sequence_tagging", "entity_recognition", "relation_identification"]
    },
    {
      "key": "generation",
      "name": { "zh-TW": "生成", "en": "Generation" },
      "selection": "multiple",
      "outputTypes": ["free_text"]
    }
  ],
  "inputTypes": [
    {
      "key": "single_item",
      "name": { "zh-TW": "單一項目", "en": "Single item" },
      "inputFieldCount": 1
    },
    { "key": "item_pair", "name": { "zh-TW": "項目對", "en": "Item pair" }, "inputFieldCount": 2 }
  ],
  "autoInputGuess": {
    "cues": ["text", "content", "sentence", "passage", "document", "body", "context"],
    "limitWithoutInputType": 1
  }
}
```

- 輸入類型的 key 與 `architecture.mdx` §任務設定 的 `input_type`（`single_item`、`item_pair`）一致，建立任務時直接寫進設定
- 大分類只決定輸出類型的過濾，不依輸入類型再過濾（Ready gate 落差第 9 條，原型的「選項目對時隱藏序列與生成」不實作）
- 退役的輸出類型不在名單裡；設定只能引用名單裡的 key，所以不可能出現在任何大分類（S57）

## 關鍵情境

後端只參與「進頁」與「三組選擇的內容」。其餘第一步的 Scenario（S02、S04–S56、S58、S179–S181、S184）在瀏覽器完成，不發任何請求，不畫 Sequence Diagram；它們依賴的設定值都來自下面幾張圖的同一個回應。03-01-S54「點新增任務」只是前端導覽，到達後就是 S01 這張圖。

### Scenario: 四個步驟依序顯示

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(task.create)
  participant Router as TaskRouter
  participant Service as TaskCreationService
  participant DB

  Client->>Auth: GET /api/v1/task-creation-options（cookie，Accept-Language）
  alt 沒有有效登入狀態或帳號已停用
    Auth-->>Client: 401 AUTH_REQUIRED
  else 登入有效
    Auth->>Perm: Principal（角色取自資料庫）
    Perm->>DB: 讀矩陣版本與這個系統角色的 task.create 格（只讀，不快取）
    Perm->>Router: AccessGrant（格開啟）
    Router->>Router: locale = MessageCatalog.effective_locale(request.state.locale)
    Router->>Service: options(locale)
    Service->>Service: 大分類、輸入類型、線索詞、上限取自 TaskCreationOptions；輸出類型名稱取自 OutputTypeCatalog.name(key, locale)
    Service-->>Router: TaskCreationOptionsData
    Router-->>Client: 200 envelope，Cache-Control private, no-store，Vary Accept-Language
  end
  Note over Client: 前端拿到 200 才顯示四步進度、停在第一步；資料集一個位元組都沒有送出
```

### Scenario: 沒有權限的人進不來

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(task.create)
  participant Matrix as PermissionMatrixProvider（admin 經 app.state）
  participant DB

  Client->>Auth: GET /api/v1/task-creation-options（cookie）
  Auth->>Perm: Principal
  Perm->>Matrix: lookup(db, system, task.create, 這個系統角色)
  Matrix->>DB: 讀版本列與那一格
  alt 格關閉、格缺漏或版本列缺漏（與 PRD 上限取交集後為關）
    Perm-->>Client: 403 PERMISSION_DENIED（錯誤外層，訊息不含權限鍵或角色）
    Note over Client: 這次才到達：移除頁籤，帶回任務列表並顯示「無權限建立任務」；任務列表也擋下時再轉儀表板（07-03-S10）
  else 格開啟
    Perm-->>Client: 交給 Router，同上一張圖的 200
  end
```

### Scenario: 切回時沒有權限

07-02-S26 套在新增任務頁籤上（決議 6）。頁籤層只記網址，切回時本頁重新掛載，掛載時一律重打這個端點，不用快取的結果。

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(task.create)
  participant Router as TaskRouter
  participant DB

  Note over Client: 新增任務頁籤已開著，閒置期間「建立新任務」那一格被關掉
  Client->>Perm: GET /api/v1/task-creation-options（切回頁籤，重新掛載）
  Perm->>DB: 讀 task.create 格（每次請求都重讀）
  alt 格已關閉
    Perm-->>Client: 403 PERMISSION_DENIED
    Note over Client: 頁籤內顯示「無法開啟新增任務」，不自動關閉；關掉時不再確認，本頁保留的內容一併捨棄
  else 格仍開啟
    Perm->>Router: AccessGrant
    Router-->>Client: 200 envelope
    Note over Client: 由本頁還原第一步已填的內容
  end
```

### Scenario: 切換語言時選項文字跟著換

```mermaid
sequenceDiagram
  participant Client
  participant Perm as require_permission(task.create)
  participant Router as TaskRouter
  participant Service as TaskCreationService

  Client->>Perm: GET /api/v1/task-creation-options（Accept-Language: en）
  Perm->>Router: AccessGrant
  Router->>Router: locale = en（語言由 LocaleMiddleware 依 A8 協商；協商失敗在進 Router 之前就回 406 NOT_ACCEPTABLE）
  Router->>Service: options("en")
  Service-->>Router: 名稱換成英文；key、順序、selection、inputFieldCount、線索詞與上限都不變
  Router-->>Client: 200 envelope（外層 message 與 Content-Language 依 A8 固定為 Success、en；data 裡的名稱隨請求語言），Vary Accept-Language
  Note over Client: 已選的狀態以 key 保存，換語言只換顯示文字（S60）
```

### Scenario: 退役的輸出類型不出現

S57 由「設定只能引用名單裡的 key」保證，檢查發生在服務啟動時，不在請求裡。

```mermaid
sequenceDiagram
  participant Boot as app 匯入 task 模組
  participant Catalog as OutputTypeCatalog
  participant Options as TaskCreationOptions

  Boot->>Catalog: OutputTypeCatalog.load()（八種，驗證 key 與名稱）
  Boot->>Options: TaskCreationOptions.load(CREATION_OPTIONS_FILE, catalog)
  alt 引用了不在名單裡的 key、名單裡有 key 沒有歸到大分類或歸到兩個、名稱缺語言、selection 不是兩種之一、數量不是正整數、線索詞重複或不是小寫
    Options-->>Boot: TaskCreationOptionsError（列出所有問題）
    Note over Boot: 服務起不來，不會在請求時才發現
  else 全部通過
    Options-->>Boot: TASK_CREATION_OPTIONS（不可變）
  end
```

## 權限檢查點

| 檢查點         | 做法                                                                                                                                           | 依據                                                                                  |
| :------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------ |
| 第 1、2 步     | `get_current_principal`：只認 httpOnly cookie，角色與帳號狀態取自資料庫                                                                        | security-agent-rules S1、S3                                                           |
| 第 3 步        | `require_permission(PermissionKey.TASK_CREATE)`：平台層的鍵，呼叫者的系統角色那一格與 PRD 上限取交集；不讀任務角色（這一頁在任務存在之前使用） | PRD §權限矩陣「03 新增任務」平台成員 `C`、系統管理員 `C`；03-02 §使用角色；ADR-004 D6 |
| 第 4 步        | 沒有附加條件：沒有任務、沒有歸屬、沒有資料集可言                                                                                               | —                                                                                     |
| 每次請求都重看 | 不快取權限，也不快取回應（`no-store`）；前端每次掛載重打                                                                                       | §卡控機制「權限每一次請求都重新看一次」；07-02-S28                                    |
| 遮蔽           | 無：回應只有設定與常數，沒有任何使用者、任務或資料集的資料                                                                                     | —                                                                                     |
| 測試集答案隔離 | 無風險：這個端點不讀資料集、不讀答案；標記員能不能到達只看他的系統角色那一格，到達了也只拿到設定。資料集內容在建立之前不送到後端               | Hard Rule 6；05-03 §匯入前的預覽只屬於匯入前                                          |

權限沒有超出 PRD §權限矩陣：只用「03 新增任務」那一列，兩個系統角色在 PRD 都是 `C`，系統管理員可以在 06-02 收窄。

跨模組取用：無。`task` 不 import 其他業務模組，沒有新增的 `ignore_imports`；權限矩陣經 `app/core/` 的 Protocol 由 `admin` 提供（ADR-004 D6）；不寫稽核（只讀設定）。

## 狀態

第一步沒有後端狀態。任務要到「建立任務」才寫入，狀態是草稿（§建立任務 第 8 條，#762）；本單不建立任何狀態轉換。

前端保留的頁面內容有三種結局，都只在瀏覽器：

```mermaid
stateDiagram-v2
  [*] --> 空白: 新增任務的頁籤不在時進入
  空白 --> 已改過: 任何欄位和空白的第一步不一樣
  已改過 --> 已改過: 切到別的頁籤再切回（本頁還原）
  已改過 --> 已清除: 確認離開、關掉頁籤、登入狀態結束、權限被關掉後關掉頁籤
  已改過 --> 交給建立任務: 第四步按「建立任務」（#762）
  空白 --> 已清除: 關掉頁籤
  已清除 --> [*]
  交給建立任務 --> [*]
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                               | 異動     | 摘要                                                                                                                              |
| :------------------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| §模組一覽                        | 修改     | `task` 列加上規劃中的 `getTaskCreationOptions`                                                                                    |
| §預定模組與資料表歸屬            | 修改     | `task` 列的現況加「03-02 新增任務第一步的建立選項端點規劃中」                                                                     |
| §task                            | 修改     | 開頭一段與分層表加規劃中的 03-02 端點與 `creation_options.py`、`creation_options.json`                                            |
| §task › 03-02 新增任務（規劃中） | 新增     | 端點、授權、資料集不經後端、設定檔與載入時驗證、三個上限、分層表、Class Diagram 與「進入新增任務時讀建立選項」的 Sequence Diagram |
| §決策紀錄                        | 新增一列 | 2026-12-12，規劃，待實作後依程式校正                                                                                              |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 由 api-contract 那一步改。

## 資料模型異動

本次無資料模型異動。不建表、不加欄位、沒有 Alembic migration；字典與 ER 不動，`pnpm check:er` 不受影響。任務、設定版本、資料集與匯入批次的寫入都在「建立任務」（#762）。

## 給使用者的介面說明

本次無共用元件異動。

## 技術待決問題與風險

都不是要維護者裁定的業務問題；第 3 列交 clarification 確認一個用字，其餘是交給下游的技術約束。

| #   | 問題                                                                         | 影響                                                                                      | 提案                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | 交給                |
| :-- | :--------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------ |
| 1   | 資料集規則在前端（TypeScript）與建立任務時的後端（Python）各有一份           | 兩邊判斷不同時，使用者在第一步過了、建立時被擋，或反過來後端放行了前端擋的檔案            | 本單把規則寫成單元測試，案例清單（一行一筆、BOM、非 UTF-8、空陣列、`0`、`false`、多候選來源、欄位集合不同）以 TypeScript 在測試裡組出位元組，不提交樣本檔（e2e `shared/fixtures/` 只能放 TypeScript，unit 不碰檔案）；#762 的後端重驗以 pytest parametrize 照同一份案例清單重建位元組。上限三個常數只有後端一份，前端從回應讀                                                                                                                                                                                                      | design、tasks；#762 |
| 2   | 每檔最多 200 MB、檔數沒有上限，全部在瀏覽器剖析                              | 主執行緒卡住、分頁記憶體用盡                                                              | 剖析放 Web Worker；超過上限的檔案在讀檔之前就擋；Worker 只回傳有上限的摘要與依用途的檢視（表格前 2 列、清單標題前 3 列、對話串偵測前 20 列只帶結構；各項字數、欄數與來源數的上限見 clarification Q20、Q21），主執行緒只留 `File` 參照與摘要，不留任何紀錄或解碼後的整段文字；換到沒摘要過的資料列來源時以新的 Worker 重讀；單檔預覽分頁，每頁以新的 Worker 重讀並回傳第一筆紀錄序列化後的一頁（每頁最多 1,000,000 字）；每個工作帶 `requestId`，訊息精確驗證（design.md 決策 2）。檔數或合計大小要不要設上限，規格沒有寫，本單不設 | ui-design、design   |
| 3   | Q6 的選項寫「解碼後偵測到替代字元就擋下」                                    | 照字面做，內容本來就含 U+FFFD 的合法 UTF-8 檔會被誤擋；用嚴格解碼則只擋真正不合法的位元組 | 用嚴格解碼（`fatal: true`），開頭的 UTF-8 BOM 去掉後照常處理。Q6 的理由段寫「怎麼偵測不寫」，判斷這是做法而不是需求，請 clarification 確認                                                                                                                                                                                                                                                                                                                                                                                         | clarification       |
| 4   | F5 要還原「資料集檔案列表與欄位預覽」（§離開這一頁與重新整理 第 4 條，#762） | 檔案只在記憶體，重新整理就沒了                                                            | #762 決定：在瀏覽器以 IndexedDB 保留 `File`（確認離開、關掉頁籤、登入狀態結束、建立成功時清掉），或改成後端暫存並補回收工作。本單的保留方式要讓 #762 接得上，不另做第二套（決議 5）                                                                                                                                                                                                                                                                                                                                                | #762                |
| 5   | 建立任務時要一次上傳多個 200 MB 的檔案                                       | 反向代理與後端的請求大小上限、逾時、上傳中途失敗的回復                                    | #762 規劃：每檔分開上傳或串流、`client_max_body_size` 與後端上限一致；保存走 `UploadStorage.begin`／`publish`，資料庫提交成功才 `retain()`，失敗 `rollback()`，沒建成任務就不留檔（決議 10）                                                                                                                                                                                                                                                                                                                                       | #762                |
| 6   | 停在第一步期間「建立新任務」那一格被關掉                                     | 第一步沒有其他請求，要到切回頁籤、重新整理或按「建立任務」才會發現                        | 照規格：權限在每一次請求時重看，第一步本身不輪詢；#762 的建立端點再判一次（§建立任務 第 7 條）。07-02-S29 也規定不主動推播權限變更                                                                                                                                                                                                                                                                                                                                                                                                 | 無須處理            |
| 7   | 05-03 要求的「欄位可公開／受保護」分類步驟（決議 9）                         | 那一步若放進 03-02，可能要在建立之前讓後端看到欄位清單                                    | 不在本單；本單不送資料集到後端，不預設那一步的做法                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | #762                |

session 生命週期與交易：這個端點不開交易、不寫資料庫，只有授權依賴經 `get_db` 讀矩陣（API 的 async session）；沒有 worker 工作。效能：回應是固定大小的設定，每次請求只多一次讀矩陣。
