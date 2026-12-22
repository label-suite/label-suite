# System Design

擴充現有的輸出類型目錄當登錄表，任務多存一欄目標門檻，抽樣設定的既有讀寫各多一組欄位。沒有新端點、新表、新權限項或跨模組呼叫。用詞沿用 `system-analysis.md`：預設門檻、目標門檻（覆寫值）、生效門檻。

**前提**：維護者正在回答 system-analysis 的待決 1 至 5，本文先照下列答案設計。答案不同時要改的地方：

| #   | 採用的答案                                                               | 換成別的答案時要改什麼                                                              |
| :-- | :----------------------------------------------------------------------- | :---------------------------------------------------------------------------------- |
| 1   | 達標判定用生效門檻                                                       | 只改 `effective_targets` 的說明與後續讀者；儲存與 API 不變                          |
| 2   | 只有目標門檻可覆寫                                                       | 其他風險數字要另加欄位、驗證與畫面，本設計沒有預留                                  |
| 3   | 三組選擇任一改變就清空全部覆寫；確認視窗只列仍在任務裡、值真的會變的門檻 | 只改 `plan_resets` 的篩選；要保留仍選著的覆寫時，寫回的物件從 `{}` 改成過濾後的物件 |
| 4   | 回合留存生效的指標與門檻，由 #1146 寫入                                  | 只留存覆寫時，#1146 改寫 `overrides`；本單不變                                      |
| 5   | 0 到 1 之間任意位數，原樣存、顯示兩位                                    | 限兩位時多一個錯誤碼與字面；四捨五入時在儲存前處理。欄位型別都不變                  |

## 決定

| #   | 決定                                                                                                                                        | 理由                                                                                                                                                   |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | 登錄表放在 `output_types.json` 每一項的**必填**欄 `iaa_metric`，由 `OutputTypeCatalog` 載入時檢查                                           | 同一份名單、同一種啟動檢查；另開檔案會有兩份輸出類型要對齊                                                                                             |
| D2  | 三種狀態用三種寫法：`null`、只有 `name`、`name` 加 `default_threshold`                                                                      | 「永久沒有」與「還沒有門檻」在資料上就分得開，程式不必認得輸出類型的名字（Hard Rule 5）                                                                |
| D3  | 目標門檻存在 `task.target_agreement_overrides`，JSON 物件 `{輸出類型: 數字}`，預設 `{}`                                                     | 字典已規劃這一欄，與 `task_sample_snapshot` 的同名欄同型；鍵隨設定增減，不必改 schema                                                                  |
| D4  | 0 到 1 由應用層檢查，不加 CHECK                                                                                                             | 要逐鍵檢查，而 SQLite 的 CHECK 不能含子查詢；只在 PostgreSQL 加，兩層的行為會不同。寫入值的地方只有抽樣設定儲存一處                                    |
| D5  | `effective_targets` 是算生效門檻的唯一一處                                                                                                  | 達標、留存、「下一步」與畫面讀到同一個數字                                                                                                             |
| D6  | 對外名稱用 `agreement`，不用 `iaa`；主規格 `iaa-calculation` 的情境與守門測試都不改                                                         | 那條規則保護的是計算狀態與結果，放寬後守門會變弱；`agreement` 也與既有欄位 `target_agreement_overrides` 同一個字                                       |
| D7  | 指標名稱與預設門檻放在既有的 `getTaskSettingsOptions`（與 `getTaskCreationOptions` 同一個 schema）；目標與生效門檻放在設定讀取的 `sampling` | 名稱依語言而變，選項端點本來就依語言回應、設定分頁也一併載入；放進設定讀取會讓一個讀取與五個儲存端點的回應都變成依語言，切換語言時還要重抓編輯中的資料 |
| D8  | 重設清單維持 `resets` 陣列，改成以 `setting` 區分的兩種項目                                                                                 | 抽樣筆數那一項形狀不變，「空陣列就是沒有重設」也不變；實際跑過 Orval 8.50.0，產出 `(A \| B)[]`，`setting` 是字面型別，能直接收窄                       |
| D9  | 請求以陣列送整份門檻（必填，可為空），沒列到的輸出類型就是沒有填                                                                            | 欄位設成選填時，漏送會悄悄清掉門檻；用陣列時錯誤以序號指出是哪一項，不必回送呼叫端的鍵（沿用審核名冊的做法）                                           |
| D10 | 門檻用嚴格的浮點數（`StrictFloat`），不用 `Decimal`                                                                                         | Pydantic 把 `Decimal` 輸出成字串；浮點數以最短表示寫成 JSON，兩種資料庫都原樣取回                                                                      |

登錄表的三種寫法（其餘照 system-analysis 的對照表；英文名稱取原型 `OUTPUT_TYPE_IAA_REGISTRY` 的 `en`，由 ui-design 定案）：

```json
{ "key": "single_dimension", "iaa_metric": { "name": { "zh-TW": "ICC（2,1）（Intraclass Correlation Coefficient）", "en": "ICC(2,1) (Intraclass Correlation Coefficient)" }, "default_threshold": 0.75 } }
{ "key": "sequence_tagging", "iaa_metric": { "name": { "zh-TW": "Krippendorff 單位化 u-α", "en": "Krippendorff's Unitizing u-α" } } }
{ "key": "free_text", "iaa_metric": null }
```

- **載入時擋下、服務起不來**：缺 `iaa_metric`；不是 `null` 也不是物件；缺任一語言的名稱；`default_threshold` 是 `null`、布林、字串、非有限數或不在 0 到 1；`iaa_metric` 裡有不認得的鍵（拼錯的 `default_treshold` 才不會被當成「還沒有門檻」）。
- **之後校準好**（S128）：替序列標註補上 `default_threshold` 並重新部署即可，不改程式、任務資料或 migration。
- 參考線與單維度、多維度的另一階門檻不登錄；需要它們的 #783、#784 在同一個物件上加欄位，並把鍵加進認得的名單。

## 分層與類別

都在 `backend/app/modules/task/`。

| 層         | 檔案                                                                 | 狀態 | 改什麼                                                                                                                              |
| :--------- | :------------------------------------------------------------------- | :--- | :---------------------------------------------------------------------------------------------------------------------------------- |
| 設定       | `output_types.json`、`output_types.py`                               | 修改 | `iaa_metric`、`IaaMetric`、`OutputTypeCatalog.iaa_metric(key)`；不認得的鍵回 `None`，與 `iaa_calculator` 相同                       |
| 規則       | `agreement_targets.py`                                               | 新增 | 生效門檻與門檻檢查，純函式                                                                                                          |
| 規則       | `task_settings_rules.py`                                             | 修改 | `StoredSettings.agreement_overrides`；`plan_resets` 多收 `catalog`，改回 `ResetPlan`                                                |
| Service    | `service/settings.py`、`section_update.py`、`settings_update.py`     | 修改 | 建構子多收 `catalog`，由既有依賴 `get_output_type_catalog` 供給，測試能換成替身                                                     |
| Service    | `service/creation.py`、`service/problems.py`                         | 修改 | 選項多帶 `agreementMetric`；兩個新規則代碼的固定訊息                                                                                |
| Repository | `repository/settings.py`、`sections.py`                              | 修改 | `TaskSettingsRow`、`TaskCurrentValues`、`SamplingValues` 多 `agreement_overrides`，讀寫都在原本那一句 `SELECT` 與條件式 `UPDATE` 裡 |
| Model      | `models/tasks.py`                                                    | 修改 | 多一欄                                                                                                                              |
| Schemas    | `schemas/settings.py`、`settings_sections.py`、`creation_options.py` | 修改 | 見類別圖                                                                                                                            |
| Router     | `router/settings.py`、`settings_sections.py`、`creation.py`          | 沿用 | 只有端點說明文字要更新                                                                                                              |

```mermaid
classDiagram
  direction LR
  class TaskSettingsSectionsRouter {
    <<沿用>>
    +update_task_sampling(request, response, _task_id UUID, grant AccessGrant, service TaskSectionUpdateService) ApiResponse~TaskSettingsDetailData~
  }
  class TaskSettingsRouter {
    <<沿用>>
  }
  class TaskSectionUpdateService {
    <<修改>>
    +update_sampling(grant AccessGrant, update TaskSamplingUpdate) TaskSettingsDetailData
  }
  class TaskSettingsUpdateService {
    <<修改>>
    +impact(grant AccessGrant, draft TaskBasicInfoDraft, locale str) TaskBasicInfoImpactData
    +update_basic_info(grant AccessGrant, update TaskBasicInfoUpdate, locale str) TaskSettingsDetailData
  }
  class TaskSettingsService {
    <<修改>>
    +detail(grant AccessGrant) TaskSettingsDetailData
  }
  class TaskCreationService {
    <<修改>>
    +options(locale str) TaskCreationOptionsData
  }
  class AgreementTargets {
    <<新增 functions agreement_targets.py>>
    +effective_targets(catalog OutputTypeCatalog, output_types Sequence~str~, overrides Mapping~str, float~) tuple~AgreementTarget~
    +check_agreement_thresholds(entries Sequence~TaskAgreementThresholdEntry~, targets Sequence~AgreementTarget~) list~CreateProblem~
  }
  class AgreementTarget {
    <<新增>>
    +output_type str
    +metric IaaMetric | None
    +override float | None
    +threshold float | None
  }
  class SettingsRules {
    <<修改 task_settings_rules.py>>
    +plan_resets(stored StoredSettings, selection SettingsSelection, options TaskCreationOptions, catalog OutputTypeCatalog) ResetPlan
  }
  class ResetPlan {
    <<新增>>
    +resets tuple~SettingReset | ThresholdReset~
    +sampling_value int
    +agreement_overrides dict~str, float~
  }
  class OutputTypeCatalog {
    <<修改>>
    +iaa_metric(key str) IaaMetric | None
  }
  class IaaMetric {
    <<新增>>
    +names Mapping~str, str~
    +default_threshold float | None
  }
  class TaskSectionRepository {
    <<修改>>
    +update_sampling(task_id UUID, expected_updated_at datetime, leader_user_id UUID, values SamplingValues, now datetime) bool
  }
  class TaskSettingsRepository {
    <<修改>>
    +find_settings(task_id UUID) TaskSettingsRow | None
    +update_current(task_id UUID, expected_updated_at datetime, leader_user_id UUID, values TaskCurrentValues, now datetime) bool
  }
  class Task {
    <<修改 model>>
    +target_agreement_overrides dict~str, float~
    +reset_setting_keys list~str~
  }
  class TaskSamplingUpdate {
    <<修改 request>>
    +agreement_thresholds list~TaskAgreementThresholdEntry~
  }
  class TaskAgreementThresholdEntry {
    <<新增 request>>
    +output_type StrictStr
    +target_threshold StrictFloat
  }
  class TaskSamplingData {
    <<修改 response>>
    +agreement_thresholds list~TaskAgreementThresholdData~
  }
  class TaskAgreementThresholdData {
    <<新增 response>>
    +output_type str
    +target_threshold float | None
    +effective_threshold float | None
    +was_reset bool
  }
  class TaskAgreementThresholdResetData {
    <<新增 response>>
    +setting Literal~agreementThreshold~
    +output_type str
    +current float
    +after float
  }
  class TaskAgreementMetricOption {
    <<新增 response>>
    +name str
    +default_threshold float | None
  }
  TaskSettingsSectionsRouter --> TaskSectionUpdateService
  TaskSettingsRouter --> TaskSettingsService
  TaskSettingsRouter --> TaskSettingsUpdateService
  TaskSettingsRouter --> TaskCreationService
  TaskSectionUpdateService --> TaskSectionRepository
  TaskSectionUpdateService --> TaskSettingsRepository
  TaskSectionUpdateService --> TaskSettingsService
  TaskSectionUpdateService ..> AgreementTargets
  TaskSettingsUpdateService --> TaskSettingsRepository
  TaskSettingsUpdateService --> TaskSettingsService
  TaskSettingsUpdateService ..> SettingsRules
  TaskSettingsService --> TaskSettingsRepository
  TaskSettingsService ..> AgreementTargets
  TaskCreationService --> OutputTypeCatalog
  SettingsRules ..> AgreementTargets
  SettingsRules ..> ResetPlan
  AgreementTargets --> OutputTypeCatalog
  AgreementTargets ..> AgreementTarget
  OutputTypeCatalog --> IaaMetric
  TaskSettingsRepository --> Task
  TaskSectionRepository --> Task
  TaskSamplingUpdate --> TaskAgreementThresholdEntry
  TaskSamplingData --> TaskAgreementThresholdData
```

### 生效門檻

`effective_targets` 依任務的輸出類型順序各回一筆。沒有登錄預設門檻時 `threshold` 是 `None`，**即使任務存著覆寫也一樣**；其餘有覆寫取覆寫，沒有取預設門檻。`None` 就是「沒有門檻」，呼叫端不得補數字。

`sampling.agreementThresholds` 每個輸出類型一項。前端以 `outputType` 對到選項的 `agreementMetric`：`null` 是永久沒有自動指標；有物件而 `defaultThreshold` 是 `null` 是還沒有門檻；其餘才有輸入框，提示值是 `defaultThreshold`。檢視顯示 `effectiveThreshold`，編輯初值是 `targetThreshold`。

**給 #1146**：回合留存在既有的 `task_sample_snapshot.target_agreement_overrides`（jsonb 物件、NOT NULL），裝得下，不需要 migration。建議每個輸出類型存 `{"metric": {"zh-TW": …, "en": …} | null, "threshold": 數字 | null}`，都取自 `effective_targets`；兩種語言的名稱一起凍結，登錄表之後改名也重現得出來。欄位名稱帶 `overrides` 但內容是生效值，由 #1146 在字典寫明。

### 門檻的檢查

順序照抽樣設定現有的骨架：比對 `revision`、檢查內容、確認關隔離、比較有沒有變、條件式 `UPDATE`、讀回、commit。門檻與抽樣筆數、最少標記者數的問題一次全部收齊，回同一個 `400 TASK_SETTINGS_INVALID`，什麼都不寫。

| 情況                                                   | `field`                                      | `code`                                                                            |
| :----------------------------------------------------- | :------------------------------------------- | :-------------------------------------------------------------------------------- |
| 輸出類型不在任務裡、沒有預設門檻，或名單上沒有（S127） | `agreementThresholds.<序號>.outputType`      | **新** `threshold_not_allowed`                                                    |
| 同一個輸出類型列了兩次                                 | `agreementThresholds.<序號>.outputType`      | 沿用 `duplicate`，標在後面那一項                                                  |
| 不在 0 到 1，含無限大與 NaN（S148）                    | `agreementThresholds.<序號>.targetThreshold` | **新** `threshold_out_of_range`；既有 `out_of_range` 的固定訊息寫的是抽樣筆數範圍 |

- 每一項至多回一個問題，先看輸出類型、再看範圍；不允許的有幾項就回幾筆。序號對應呼叫端送來的那一項，不回送鍵或值。
- 字串、布林、`null`、多出的欄位，或超過 100 項是 `422`。
- 外層的錯誤碼都沿用：`TASK_SETTINGS_INVALID`、`TASK_SETTINGS_CONFLICT`、`TASK_SETTINGS_RESET_UNCONFIRMED`、`TASK_NOT_DRAFT`。

### 精度

0.755 在請求、Python、資料庫與回應裡都是同一個浮點數，寫成 JSON 時是最短表示 `0.755`。SQLite 存 JSON 文字；PostgreSQL 的 jsonb 以十進位 numeric 存。實測 PostgreSQL 17（asyncpg）寫入再讀回 0.755、1e-7 與 5,000 個隨機值，全部相等，SQL 直接取出的也是 `0.755`；SQLite 以 0.755 與 1e-7 測過，也相等。

- 超過浮點數精度（約 17 位有效數字）的部分留不住；瀏覽器的數字型別本來就是同一個上限。
- `-0.0` 在儲存前正規化成 `0.0`：jsonb 沒有負零，不處理時兩種資料庫讀回的值會不同。
- 任何比較都用存著的值；兩位小數只是畫面的格式。

### 重設

- 三組選擇有任一組改變時，新的 `target_agreement_overrides` 一律是 `{}`。`resets` 只列新選擇裡仍有、而且生效門檻不等於預設門檻的輸出類型，依新選擇的順序，排在抽樣筆數之後。
- `resets` 有任一項才要求 `acknowledgeResets`；只有不列出的覆寫被清掉時不要求確認。
- 清空覆寫、重設標記、抽樣筆數與設定版本在同一個交易寫入。
- 標記沿用 `reset_setting_keys`：每個列出的門檻加一個 `target_agreement_overrides.<輸出類型>`，讀取回成那一項的 `wasReset`，既有的 `resetSettings` 不變。已離開任務的輸出類型的標記在同一次寫入拿掉。抽樣設定儲存成功就清掉這一區的全部標記。

### 並發

不新增機制。門檻與抽樣筆數在同一句條件式 `UPDATE`（草稿、未封存、`updated_at` 等於 `revision`、呼叫者仍是有效專案負責人）；0 列時由 `explain_refusal` 說明原因。基本資料與抽樣設定同時儲存時，後到的一方得到 `409`，不會把清空的覆寫寫回去。

## 關鍵情境

授權的拒絕（401、403、404、`409 TASK_NOT_DRAFT`）與 body 的 413、422 都沿用現況，圖上只畫一次。

### Scenario: 只有登錄過門檻的才有輸入框

S121、S125、S128、S151 走同一條讀取路徑；S128 以替身目錄多登錄一個門檻來驗。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.detail.view）
  participant Router
  participant Service as TaskCreationService／TaskSettingsService
  participant Rules as agreement_targets
  participant Repo as TaskSettingsRepository
  participant DB
  Client->>Auth: GET task-settings-options
  alt 沒有任務角色
    Auth-->>Client: 404 NOT_FOUND
  else 只有標記員角色
    Auth-->>Client: 403 PERMISSION_DENIED
  else 專案負責人或審核員
    Auth->>Router: AccessGrant
    Router->>Service: options(locale)
    Service-->>Router: 每個輸出類型的 agreementMetric（名稱、預設門檻或 null）
    Router-->>Client: 200 envelope
  end
  Client->>Auth: GET task-settings-detail（拒絕同上）
  Auth->>Router: AccessGrant
  Router->>Service: detail(grant)
  Service->>Repo: find_settings(task_id)
  Repo->>DB: SELECT（多 target_agreement_overrides）
  Service->>Rules: effective_targets(catalog, 輸出類型, 覆寫)
  Rules-->>Service: 每個輸出類型的覆寫與生效門檻（沒有登錄的都是 null）
  Router-->>Client: 200 envelope（sampling.agreementThresholds）
```

### Scenario: 門檻填到不允許的輸出類型會整筆拒絕

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.detail.edit）+ TASK_DRAFT_ONLY
  participant Router
  participant Service as TaskSectionUpdateService
  participant Rules as agreement_targets
  participant Repo as TaskSettingsRepository
  participant DB
  Client->>Auth: PUT task-sampling（agreementThresholds 有兩項不允許）
  Auth->>Router: AccessGrant
  Router->>Service: update_sampling(grant, update)
  Service->>Repo: find_settings(task_id)
  Repo->>DB: SELECT
  Service->>Rules: check_agreement_thresholds(entries, targets)
  Rules-->>Service: 兩個 threshold_not_allowed
  Service->>DB: ROLLBACK
  Service-->>Router: TaskSettingsInvalidError
  Router-->>Client: 400 TASK_SETTINGS_INVALID（errors 逐一指出兩項）
```

### Scenario: 一次儲存是全有或全無

S148 是同一個拒絕分支。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.detail.edit）+ TASK_DRAFT_ONLY
  participant Router
  participant Service as TaskSectionUpdateService
  participant Repo as Repository
  participant DB
  Client->>Auth: PUT task-sampling（revision、筆數、門檻）
  Auth->>Router: AccessGrant
  Router->>Service: update_sampling(grant, update)
  Service->>Repo: find_settings(task_id)
  Repo->>DB: SELECT
  alt revision 不同
    Service-->>Client: 409 TASK_SETTINGS_CONFLICT（rollback）
  else 筆數合法而門檻是 1.5
    Service-->>Client: 400 TASK_SETTINGS_INVALID（threshold_out_of_range，rollback，筆數也沒存）
  else 全部合法
    Service->>Repo: update_sampling(…, SamplingValues)
    Repo->>DB: 一句條件式 UPDATE（筆數、人數、隔離、門檻、重設標記）
    alt 0 列
      Service-->>Client: 404／403／409（explain_refusal，rollback）
    else 1 列
      Service->>Service: detail(grant)：同一個交易讀回
      Service->>DB: COMMIT
      Service-->>Router: TaskSettingsDetailData
      Router-->>Client: 200 envelope（新的 revision）
    end
  end
```

### Scenario: 改任務類型後儲存要先確認影響

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.detail.edit）+ TASK_DRAFT_ONLY
  participant Router
  participant Service as TaskSettingsUpdateService
  participant Rules as task_settings_rules
  participant Repo as TaskSettingsRepository
  participant DB
  Client->>Auth: POST task-basic-info-impacts
  Auth->>Router: AccessGrant
  Router->>Service: impact(grant, draft, locale)
  Service->>Repo: find_settings(task_id)
  Service->>Rules: plan_resets(stored, selection, options, catalog)
  Rules-->>Service: ResetPlan
  Service->>DB: ROLLBACK（只讀）
  Router-->>Client: 200 envelope（resets：抽樣筆數與門檻）
  Client->>Auth: PUT task-basic-info（acknowledgeResets）
  Auth->>Router: AccessGrant
  Router->>Service: update_basic_info(grant, update, locale)
  Service->>Repo: find_settings(task_id)
  Service->>Rules: plan_resets(…)
  alt 有重設項而沒有確認
    Service-->>Client: 409 TASK_SETTINGS_RESET_UNCONFIRMED（rollback）
  else 可以寫入
    Service->>Repo: update_current（覆寫清空、標記、抽樣筆數）；add_config_version
    Repo->>DB: 條件式 UPDATE；INSERT task_config_version
    Service->>DB: 讀回後 COMMIT
    Router-->>Client: 200 envelope
  end
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                  | 異動 | 摘要                                                                   |
| :---------------------------------- | :--- | :--------------------------------------------------------------------- |
| §03-01 任務列表                     | 修改 | 輸出類型目錄多登錄指標與預設門檻；類別圖加兩個方法                     |
| §03-02 新增任務                     | 修改 | 選項多帶 `agreementMetric`                                             |
| §03-03 調整任務設定                 | 修改 | 重設也清空目標門檻；重設清單有兩種項目                                 |
| §03-03 標記說明、抽樣設定與審核設定 | 修改 | 登錄的三種狀態、生效門檻、檢查、重設標記；分層表、類別圖與儲存的圖同步 |
| §決策紀錄                           | 新增 | 一列，標為規劃                                                         |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 隨 api-contract 改；後者 `getTaskSettingsDetail` 那一列現在寫「不帶門檻」，屆時要改。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表     | 異動     | 欄位／索引                                                                                | 波及的表（依字典 FK 與被參照） | Alembic migration 可逆                                                                                                     | SQLite 與 PostgreSQL 的差異                                                   |
| :----- | :------- | :---------------------------------------------------------------------------------------- | :----------------------------- | :------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------- |
| `task` | 加一欄   | `target_agreement_overrides`：NOT NULL、伺服器預設 `{}`、`none_as_null`；沒有索引或 CHECK | 無                             | 結構可逆，接在 `45b142204bb3` 之後。up 是 `ADD COLUMN`，既有任務得到 `{}`；down 是 `DROP COLUMN`，**已填的目標門檻會遺失** | JSON 文字／jsonb；都不重建 `task`，有資料列也能執行。值的讀回相同（見 §精度） |
| `task` | 值域增加 | `reset_setting_keys` 多 `target_agreement_overrides.<輸出類型>` 這種鍵                    | 無                             | 不需要 migration；down 不清這些鍵，舊版程式讀取時略過不認得的鍵                                                            | 無                                                                            |

## 給使用者的介面說明

本次無共用元件異動：`app/core/` 不改。已搜過 `app/core/` 與 `app/modules/task/`，沒有既有的門檻或指標登錄可沿用。

`task` 模組內的後續讀者（#1146、#1147）呼叫 `effective_targets(catalog, 輸出類型, row.target_agreement_overrides)`：同步、純函式、不讀資料庫。其他模組（#784、#785）要用時，由那張單在 `task` 的 service 加公開函式（ADR-003 D12），本單不預先開。

## 權限檢查點

| 動作                   | 檢查                                                                                                 |
| :--------------------- | :--------------------------------------------------------------------------------------------------- |
| 讀指標與門檻           | 路由依賴 `task.detail.view`：專案負責人與審核員看到相同欄位，沒有遮蔽                                |
| 改目標門檻、改任務類型 | 路由依賴 `task.detail.edit` 加 `TASK_DRAFT_ONLY`；寫入時的條件式 `UPDATE` 再確認狀態與專案負責人身分 |
| 登錄表                 | 沒有任何寫入端點                                                                                     |

- 都在 PRD §權限矩陣「03 任務詳情」之內：專案負責人 `R/E`、審核員 `R`、標記員 `—`。
- **測試集答案**：標記員讀不到任務的目標與生效門檻。指標名稱與預設門檻也會出現在 `getTaskCreationOptions`，能新增任務的人（可能在別的任務是標記員）讀得到；它們是全平台相同的設定，不含任何任務、樣本、計算結果或答案。既有的 `test_iaa_isolation.py` 原樣通過，不放寬。

## 技術待決問題

| #   | 問題                                                                                                                      | 建議                                                                     |
| :-- | :------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------- |
| T1  | 確認視窗以兩位小數顯示時，覆寫 0.798 重設為 0.80 會列成「0.80 → 0.80」                                                    | 確認視窗的目前值顯示完整位數；由 ui-design 定，後端回傳的是原值          |
| T2  | 字典規劃計算結果 `task_trial_iaa_result` 也存 `metric_name`、`threshold`，與答案 4 的回合留存重複，可能出現兩個不同的門檻 | 以回合留存為準；寫入真正數值的那張單從留存複製，或拿掉這兩個鍵。本單不動 |
