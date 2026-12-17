# API Contract

本 change 在任務模組（tag `task`）新增五個任務範圍的端點，供設定分頁的「基本資料」與「標記設定」兩個區塊讀取與儲存。全部是新增，既有端點的路徑、欄位與 operationId 都不變（**BREAKING**：無）。唯一碰到既有行為的是 `TASK_NOT_DRAFT` 的訊息：它從「不允許刪除」改成通用的「已不是草稿」，碼、HTTP 狀態與 `deleteTask` 的觸發條件都不變，任務列表的刪除通知本來就顯示前端語言檔的字（見 §常駐文件異動 與 §待維護者確認 C4）。

前綴 `/api/v1`，成功回應包一層 envelope，五個端點都沒有 envelope 的例外（不回 `204`、檔案或串流）。後端的分層、授權落點、交易與取捨見 `system-design.md`；畫面的資料來源、狀態與錯誤對應見 `ui-design.md` §資料來源、§畫面狀態、§儲存的狀態。

**本契約的取捨都已由 clarification 定案**（維護者 2026-12-16 授權、2026-12-17 決議；Q1、Q2、Q3、Q4、Q6、Q8、Q9、Q11、Q13、Q17）：資料集的檔案清單、預覽、追加、移除與替換，以及任何讀資料列的功能移交 #737，所以請求與回應都沒有資料集內容；資料集的合計筆數沒有經過驗證的來源，回應不帶，畫面寫 `—`（ui-design U2，S93 的筆數那一半 partial 移交 #737）；清單標題與資料列來源本次不顯示、不可改（ui-design U3），回應只帶清單標題供前端檢查欄位用途。

## 共用契約

- **身分**：只認 httpOnly cookie（`get_current_principal`）；沒有登入、token 失效或帳號停用回 `401 AUTH_REQUIRED`。
- **CSRF**：三個寫入端點（`createTaskBasicInfoImpact`、`updateTaskBasicInfo`、`updateTaskLabelConfig`）不在 CSRF 放行清單，帶著 access cookie 時要帶 `X-CSRF-Token`，驗不過在路由之前回 `403 CSRF_FAILED`。兩個 `GET` 不經 CSRF。
- **語言**：依 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)：成功回應的 `message` 固定 `Success`、`Content-Language: en`；錯誤回應的 `message` 依 `Accept-Language` 選 `en` 或 `zh-TW`（缺少或空白時 `en`），`Content-Language` 標示實際選用的語言；語言協商失敗回 `406 NOT_ACCEPTABLE`。`errors[].message` 固定英文。只有 `getTaskSettingsOptions` 的 `data` 依請求語言而變（名稱、說明與範本的文字），所以只有它帶 `Vary: Accept-Language`；其餘四個的 `data` 是存著的值、key 與數字，不隨語言改變。
- **快取**：五個端點的成功回應都帶 `Cache-Control: private, no-store`（呼叫者的任務設定不得被 HTTP 快取留住）。
- **錯誤外層**：沿用共用的錯誤 envelope（`success: false`、`code`、`message`、`data: null`，`400` 與 `422` 另帶 `errors`）。訊息不含內部識別碼、堆疊、任務名稱、呼叫者的角色或權限鍵；`errors` 每一項只有 `location`、`field`（路徑）、`code`（規則代碼）與固定英文的 `message`，**不回送使用者送來的值、欄位名稱或檔名**。
- **欄位命名**：JSON 一律 camelCase；UUID 與時間以字串回傳，時間是 UTC 的 ISO 8601（`Z` 結尾）。**例外**：`config` 物件裡的鍵沿用 `createTask` 的 `config` 與 `task_config_version.config_payload` 的 snake_case（`input_type`、`item_names`、`outputs`、`type`、`config` 與各設定欄位的 key），因為那是設定宣告驅動的資料，不是 schema 欄位；前端與 03-02 共用同一套引擎讀寫它。
- **權限上限**：不超出 PRD §權限矩陣「03 任務詳情」列（專案負責人 `R/E`、審核員 `R`、標記員 `—`）；放行的角色與對到的格見 [`endpoint-authorization.mdx`](../../../docs/diagrams/architecture/endpoint-authorization.mdx) 的五列。每個請求都重新判定，沒有快取。
- **錯誤的判定順序**：`406` 與 `403 CSRF_FAILED` 在路由之前；進到路由後先執行授權依賴：第 1 步（`401`）→ 路徑 `taskId` 轉 UUID（不是 UUID 回 `404`）→ 第 2 步生效角色（沒有回 `404`）→ 第 3 步的格（不通過回 `403 PERMISSION_DENIED`）→ 寫入端點的第 4 步（不是草稿回 `409 TASK_NOT_DRAFT`）。**授權全部通過之後**，寫入端點才讀 body：超過上限回 `413`，不是 JSON 或不合 schema 回 `422`；接著比對 `revision`（`409 TASK_SETTINGS_CONFLICT`）、內容檢查（`400 TASK_SETTINGS_INVALID`）、重設確認（`409 TASK_SETTINGS_RESET_UNCONFIRMED`），最後是寫入那一刻的再確認。所以沒有編輯權的人不會從 `409`、`413`、`422` 或 `400` 得知任務的狀態或內容規則。
- **body 的讀取**：三個寫入端點都在授權依賴通過之後，由 router 以有上限的方式讀 body（宣告的 `Content-Length` 先比、讀到的位元組超過就停），上限 `TASK_SETTINGS_REQUEST_MAX_BYTES` = 2 MiB（2,097,152 位元組，與 `createTask` 的 `payload` 段相同），超過回 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`。請求模型以 `register_component_models` 登錄成 OpenAPI 元件、在 `requestBody` 以 `$ref` 指向，前端照常拿到型別（做法同 `createTask`，見 C3）。
- **未知欄位**：body 的模型都是 `extra="forbid"`，未宣告的欄位回 `422`（A2）。沒有任何端點接受 query 參數；未宣告的 query 參數被忽略。
- **`revision`**：讀取端點與成功的寫入端點都回 `revision`，是不透明字串，前端只原樣帶回、不解析、不比大小。寫入時帶回最近一次讀到的值；與伺服器目前的值不同（含格式不對的字串）一律回 `409 TASK_SETTINGS_CONFLICT`，不回 `422`。

成功回應範例（`getTaskSettingsDetail`，專案負責人，草稿任務）：

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "name": "客服對話意圖標記",
    "categories": ["classification"],
    "inputType": "single_item",
    "outputTypes": ["single_label"],
    "fieldRoles": { "message": "input", "channel": "evidence", "intent": "output" },
    "listTitle": null,
    "threadFields": null,
    "config": {
      "input_type": "single_item",
      "outputs": [
        {
          "type": "single_label",
          "config": {
            "label_options": [
              { "name": "退款", "color": "#10B981" },
              { "name": "物流", "color": "#F59E0B" }
            ],
            "allow_bypass": true
          }
        }
      ]
    },
    "configFileName": "labels.yaml",
    "createdBy": { "name": "陳小明", "deletedCode": null },
    "createdAt": "2026-12-16T02:10:04.512330Z",
    "updatedAt": "2026-12-17T03:15:42.123456Z",
    "revision": "2026-12-17T03:15:42.123456Z"
  },
  "timestamp": "2026-12-17T03:20:00.004Z",
  "traceId": "4d2a9c1e-6b7f-4e3a-8c25-1f0b9d7e6a33"
}
```

（回應標頭：`Content-Language: en`、`Cache-Control: private, no-store`。範例裡的大分類、輸入類型、輸出類型與設定欄位 key 只是示意，實際值以 `creation_options.json`、`output_settings.json` 為準。）

錯誤回應範例（`updateTaskLabelConfig`，`Accept-Language: zh-TW`，設定少了一個輸出類型）：

```json
{
  "success": false,
  "code": "TASK_SETTINGS_INVALID",
  "message": "設定內容沒有通過檢查。",
  "data": null,
  "errors": [
    {
      "location": "body",
      "field": "config.outputs",
      "code": "selection_mismatch",
      "message": "The task configuration does not pass the checks"
    }
  ],
  "timestamp": "2026-12-17T03:21:10.880Z",
  "traceId": "9e6b1d24-0c3a-4f57-b8e2-7a51c0d4f968"
}
```

（回應標頭：`Content-Language: zh-TW`。`selection_mismatch` 是 `validate_task_config` 的根層代碼（`ConfigProblemCode`）：設定的輸出類型集合和存著的選擇不同。）

### 介面文字的來源

五個端點只回存著的值、key、數字與布林；畫面上的文字分別來自下表。

| 文字                                                   | 來源                                                   | 說明                                                               |
| :----------------------------------------------------- | :----------------------------------------------------- | :----------------------------------------------------------------- |
| 任務名稱、標籤名稱、項目對名稱、設定檔檔名             | `getTaskSettingsDetail` 存著的值                       | 照存的值顯示，不分介面語言                                         |
| 大分類、輸入類型、輸出類型的名稱，設定欄位的標籤與說明 | `getTaskSettingsOptions`（依請求語言）                 | 與新增任務同一份宣告                                               |
| 建立者                                                 | `createdBy.name`；帳號已刪除時 `createdBy.deletedCode` | 已刪除時畫面寫「已刪除的使用者 #短碼」，文字在前端語言檔           |
| 資料集（合計筆數）                                     | 不在回應裡                                             | 畫面寫 `—` 與一句說明（ui-design U2）                              |
| 區塊標題、列名、按鈕、唯讀原因、對話框、通知           | 前端語言檔                                             | 見 ui-design §文案                                                 |
| 影響確認表的「設定」欄                                 | 前端語言檔，依 `resets[].setting`                      | `samplingValue` → 「每回合抽樣筆數」                               |
| 錯誤外層的 `message`                                   | 後端錯誤外層                                           | 依 A8；畫面依 `code` 分流（ui-design §儲存的狀態），不比對訊息文字 |

## 端點總覽

| Method | Path                                             | operationId                 | 模組（tag） | 角色                                                                                | 異動 |
| :----- | :----------------------------------------------- | :-------------------------- | :---------- | :---------------------------------------------------------------------------------- | :--- |
| GET    | `/api/v1/tasks/{taskId}/task-settings-detail`    | `getTaskSettingsDetail`     | `task`      | 在該任務有生效角色，`task.detail.view` 對生效角色的聯集通過：專案負責人、審核員     | 新增 |
| GET    | `/api/v1/tasks/{taskId}/task-settings-options`   | `getTaskSettingsOptions`    | `task`      | 同上                                                                                | 新增 |
| POST   | `/api/v1/tasks/{taskId}/task-basic-info-impacts` | `createTaskBasicInfoImpact` | `task`      | 在該任務有生效角色，`task.detail.edit` 通過：只有專案負責人（PRD 上限）；任務是草稿 | 新增 |
| PUT    | `/api/v1/tasks/{taskId}/task-basic-info`         | `updateTaskBasicInfo`       | `task`      | 同上                                                                                | 新增 |
| PUT    | `/api/v1/tasks/{taskId}/task-label-config`       | `updateTaskLabelConfig`     | `task`      | 同上                                                                                | 新增 |

operationId 由 `generate_operation_id` 依「動詞加資源」算出：資源是 `/api/v1` 之後最後一個非參數段轉成 PascalCase，最後一個字取單數（`singularize`）；`GET` 回單一物件是 `get`、`POST` 是 `create`、`PUT` 是 `update`。

| 路徑最後一段              | 單數化                       | operationId                 |
| :------------------------ | :--------------------------- | :-------------------------- |
| `task-settings-detail`    | `detail` 不變                | `getTaskSettingsDetail`     |
| `task-settings-options`   | `options` 在不規則表裡、不變 | `getTaskSettingsOptions`    |
| `task-basic-info-impacts` | `impacts` → `impact`         | `createTaskBasicInfoImpact` |
| `task-basic-info`         | `info` 不變                  | `updateTaskBasicInfo`       |
| `task-label-config`       | `config` 不變                | `updateTaskLabelConfig`     |

五個名字與既有的四十六個操作都不同名（既有的任務模組操作是 `listTasks`、`getTaskListAccess`、`getTaskOutputTypeCatalog`、`getTaskCreationOptions`、`getTask`、`deleteTask`、`createTask`）。

### 定案說明

| 項目                                    | 定案                                                                                          | 理由                                                                                                                                                                                                             |
| :-------------------------------------- | :-------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 讀取端點的路徑（system-design SD-6）    | `/task-settings-detail`，不用 `/task-settings`                                                | `/task-settings` 會被單數化成 `getTaskSetting`；要得到 `getTaskSettings` 得在 `app/core/openapi.py` 的不規則單數表加一筆，動到共用層會讓本單不能與其他產品單同一波平行（`AGENTS.md` Dispatch）。已決（Q17）      |
| 路徑形狀                                | 子資源 `/tasks/{taskId}/<resource>`，不帶模組段                                               | A1：資源直接接在 `/api/v1` 後；以 `task-` 開頭讓 operationId 帶出父資源、不與其他模組撞名                                                                                                                        |
| 一個讀取還是每區塊一個                  | 一個 `getTaskSettingsDetail` 回兩個區塊                                                       | 兩個區塊共用同一個 `revision`；設定分頁的「載入失敗」只有一個來源（S49）                                                                                                                                         |
| 設定選項另立端點（Q7）                  | `getTaskSettingsOptions` 看 `task.detail.view`，回應與 `getTaskCreationOptions` 同一個 schema | 新增任務那一格被關掉的專案負責人仍能編輯自己任務的設定；審核員檢視也需要名稱與宣告（ui-design U18）                                                                                                              |
| 影響確認的值（system-design SD-2）      | 另一個只試算的命令資源 `POST …/task-basic-info-impacts`，回 `200`                             | 錯誤外層的 `errors` 只有路徑與代碼，不適合放「目前／儲存後」的值；試算不建立任何東西，所以回 `200`、不帶 `Location`（不是 A1 的「建立回 `201`」那一種）；body 可能到 2 MiB，不能放進 `GET` 的 query。已決（Q17） |
| 寫入用 `PUT`                            | 兩個區塊各一個 `PUT`，body 是整個區塊                                                         | 規格第 19 條「全有或全無」：一次送出就是這個區塊的完整內容，不是部分更新                                                                                                                                         |
| 版本核對                                | body 的 `revision`，衝突回 `409 TASK_SETTINGS_CONFLICT`                                       | Q9；放 body 而不是 `If-Match`，讓產生的 client 有型別、與 `updateRoleMatrix` 的 `version` 同一種做法                                                                                                             |
| body 上限（system-design SD-7）         | 2 MiB，授權之後有上限地讀，超過 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`                         | 沒有全域上限；公開入口的 Nginx 對其他路徑沿用預設 1 MiB，三條寫入路徑要放寬到 3 MiB 才會讓後端回 envelope 的 `413`、而不是 Nginx 的 HTML 錯誤頁（實作要改 `frontend/nginx.conf`）。已決（Q17）                   |
| 設定檔檔名的規則（system-design SD-10） | 只取最後一段路徑、不得含控制字元、去空白後不得為空、至多 255 字                               | 規格沒寫上限；255 是常見檔案系統的檔名上限。已決（Q17）                                                                                                                                                          |
| 不帶資料集筆數（Q2）                    | 回應沒有這個欄位                                                                              | 與 `getTask` 不帶總筆數一致；#737 以新增欄位加入，不是破壞性變更                                                                                                                                                 |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                                                                                                              | 異動           | 摘要                                                                                                                                                                                                                                                                                                    |
| :--------------------------- | :-------------------------------------------------------------------------------------------------------------- | :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `error-codes.mdx`            | §通用碼 `NOT_FOUND`、`AUTH_REQUIRED`、`PERMISSION_DENIED`、`CSRF_FAILED`、`VALIDATION_FAILED`、`INTERNAL_ERROR` | 修改           | 端點欄加設定分頁的五個端點（`CSRF_FAILED` 只加三個寫入端點）與各自的觸發情形；`NOT_FOUND` 的產生位置加 `TaskDraftCondition` 與設定的讀寫服務                                                                                                                                                            |
| `error-codes.mdx`            | §模組專屬碼 › task                                                                                              | 修改、新增四列 | `TASK_NOT_DRAFT` 的訊息改成通用的「已不是草稿」，產生位置加 `TaskDraftCondition` 與寫入時的再確認，端點加三個寫入端點；新增 `TASK_SETTINGS_INVALID`（`400`）、`TASK_SETTINGS_CONFLICT`（`409`）、`TASK_SETTINGS_RESET_UNCONFIRMED`（`409`）、`TASK_SETTINGS_REQUEST_TOO_LARGE`（`413`）與兩種語言的訊息 |
| `error-codes.mdx`            | §已知限制                                                                                                       | 修改           | 「狀態轉換的 `409`」那一列改成：授權第 4 步「看得到但狀態不允許」的碼已有 `TASK_NOT_DRAFT`，狀態轉換本身的碼仍待 #768                                                                                                                                                                                   |
| `error-codes.mdx`            | §決策紀錄                                                                                                       | 新增一列       | 規劃列，待實作後依程式校正                                                                                                                                                                                                                                                                              |
| `endpoint-authorization.mdx` | §端點 開頭段                                                                                                    | 修改           | 端點總數 46 → 51、任務模組 7 → 12；設定分頁五個端點的掛法；CSRF 非放行的寫入端點加三個                                                                                                                                                                                                                  |
| `endpoint-authorization.mdx` | §端點 表                                                                                                        | 新增五列       | 五個端點的系統角色、任務成員身分的閘門、PRD「03 任務詳情」的格與第 4 步條件、遮蔽欄（答案：無）                                                                                                                                                                                                         |
| `endpoint-authorization.mdx` | §已知限制                                                                                                       | 修改           | 第 4 步業務條件已有 `TaskDraftCondition`，其餘種類待各模組                                                                                                                                                                                                                                              |
| `endpoint-authorization.mdx` | §決策紀錄                                                                                                       | 新增一列       | 規劃列，待實作後依程式校正                                                                                                                                                                                                                                                                              |

## 驗收標準與端點

| 驗收列                                                                                                | 端點                                                            | 契約要保證的事                                                                                                                                                                                               |
| :---------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S53、S85（S85 partial）                                                                               | `getTaskSettingsDetail`、`getTaskSettingsOptions`；三個寫入端點 | 審核員讀取 `200`、欄位集合與專案負責人相同；審核員呼叫寫入端點 `403 PERMISSION_DENIED`，什麼都沒寫；S85 另一半（標記說明、抽樣、審核設定的「編輯」入口）交 #766                                              |
| S86、S156（partial）                                                                                  | 三個寫入端點                                                    | 非草稿（含等待 IAA 確認）的任務，專案負責人呼叫 `409 TASK_NOT_DRAFT`；讀取照常 `200`。S156 其餘四個區塊看得到但不可用那一半交 #766（Q10）                                                                    |
| S49                                                                                                   | `getTaskSettingsDetail`、`getTaskSettingsOptions`               | 讀取失敗回 `500 INTERNAL_ERROR`（帶 `traceId`），不回部分內容                                                                                                                                                |
| S93（partial）、S94、S97、S98（完整）、S99（partial）、S101、S102、S103、S104、S105、S107、S149、S153 | `getTaskSettingsDetail`、`getTaskSettingsOptions`               | 回存著的三組選擇、欄位用途、對話串對應、整份設定（含項目對名稱）、設定檔檔名（沒上傳為 `null`）、建立者與兩個時間；不帶資料集筆數（S93 的「合計筆數」那一半、S99 的「資料裡偵測不到對話串」那一半移交 #737） |
| S91（partial）                                                                                        | `updateTaskBasicInfo`、`updateTaskLabelConfig`                  | 任何一處不通過（`400`、`409`、`413`、`422`、`500`）都什麼都沒寫入，`revision` 不變；以基本資料與標記設定驗，另一半交 #766（Q10）                                                                             |
| S92（partial）                                                                                        | `createTaskBasicInfoImpact`、`updateTaskBasicInfo`              | 試算回重設項；有重設項而沒有 `acknowledgeResets: true` 時 `409 TASK_SETTINGS_RESET_UNCONFIRMED`；確認後儲存，抽樣筆數改成試算的值；本單驗改類型那一半，換資料集那一半交 #737                                 |
| S100                                                                                                  | `updateTaskBasicInfo`                                           | `threadFields: null` 存成「沒有」，回應的 `threadFields` 為 `null`                                                                                                                                           |
| S103、S104、S111                                                                                      | `updateTaskLabelConfig`                                         | `configFileName` 為字串時寫入、為 `null` 時沿用；從沒寫過的讀到 `null`。S111 的阻擋在前端                                                                                                                    |
| S147                                                                                                  | `updateTaskLabelConfig`                                         | 設定的輸出類型集合和存著的不同時 `400 TASK_SETTINGS_INVALID`，`field` 為 `config.outputs`                                                                                                                    |
| S155（partial）                                                                                       | `updateTaskBasicInfo`                                           | 儲存後回應與存著的只有三組選擇，沒有單一的任務類型欄位；結果與匯出那一半移交 #770                                                                                                                            |
| S78–S84、S87–S90、S106、S108–S110、S112、S113、S146、S152                                             | 無                                                              | 純前端                                                                                                                                                                                                       |
| S95、S96、S114、S154（moved → #737）；S115（partial → #737）；S157（moved → #766）                    | 無                                                              | moved 整條交出；S115 本單驗範例文本不含 Output 欄位，讀資料的那一半交 #737；S157 的前提是標記說明的編輯狀態，整條交 #766（Q10）                                                                              |

## getTaskSettingsDetail

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-settings-detail`
- **模組（tag）**：`task`
- **角色**：在這個任務有生效角色（成員狀態 `active`、任務未封存）的人，而且 `task.detail.view` 對他所有生效角色取聯集後通過。依 PRD「03 任務詳情」：專案負責人 `R/E`、審核員 `R`、標記員 `—`。系統管理員（含 Seeder 管理員）沒有任務角色就回 `404`。第 4 步：無。
- **用途**：設定分頁第一次顯示、切回這個工作頁籤、頁面級「重試」、儲存成功之後；兩個區塊的檢視、進編輯時的初值與 `revision` 都來自它。
- **envelope 例外**：無。

### Request

| 位置   | 欄位              | 型別           | 必填 | 驗證                                                                                                                     |
| :----- | :---------------- | :------------- | :--- | :----------------------------------------------------------------------------------------------------------------------- |
| path   | `taskId`          | string（UUID） | 是   | 在授權依賴裡轉成 UUID；不是 UUID 回 `404 NOT_FOUND`，與任務不存在同一個回應。範例 `7f3c2a9e-5b1d-4c8e-9a62-0d4e1b7f3a55` |
| header | `Accept-Language` | string         | 否   | 只影響錯誤外層的 `message`（A8）                                                                                         |

沒有 query 參數，沒有 body。

### Response

`200`，包一層 envelope；下表是 `data` 的欄位。

| 欄位                    | 型別                                                  | nullable | 說明                                                                                                                                                                                                                                                                                                                                            |
| :---------------------- | :---------------------------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                  | string                                                | 否       | 任務名稱，1 到 100 字                                                                                                                                                                                                                                                                                                                           |
| `categories`            | array of string                                       | 否       | 已選的大分類 key，依選擇的順序；至少一個                                                                                                                                                                                                                                                                                                        |
| `inputType`             | string                                                | 否       | 已選的輸入類型 key                                                                                                                                                                                                                                                                                                                              |
| `outputTypes`           | array of string                                       | 否       | 已選的輸出類型 key，依任務的順序；每一項只含小寫字母與底線。規格允許「一個都還沒選」的呈現（S149），但目前每個任務建立時至少選一個，所以實際上不會是空陣列                                                                                                                                                                                      |
| `fieldRoles`            | object（string → enum `evidence`、`input`、`output`） | 否       | 已指定用途的欄位名稱與用途；用途是「不使用」的欄位不在裡面。只有欄位名稱，沒有資料值                                                                                                                                                                                                                                                            |
| `listTitle`             | string                                                | 是       | 清單標題使用的欄位名稱；`null` 是自動。本次畫面不顯示也不可改（ui-design U3），前端只用它擋下「把清單標題那一欄改成輸出或不使用」                                                                                                                                                                                                               |
| `threadFields`          | object                                                | 是       | 對話串對應；`null` 是「沒有」                                                                                                                                                                                                                                                                                                                   |
| `threadFields.column`   | string                                                | 否       | 對話串所在的欄位名稱                                                                                                                                                                                                                                                                                                                            |
| `threadFields.text`     | string                                                | 否       | 每則文字的欄位名稱                                                                                                                                                                                                                                                                                                                              |
| `threadFields.speaker`  | string                                                | 是       | 發言者欄位名稱                                                                                                                                                                                                                                                                                                                                  |
| `threadFields.turnId`   | string                                                | 是       | 發言編號欄位名稱                                                                                                                                                                                                                                                                                                                                |
| `threadFields.replyTo`  | string                                                | 是       | 回覆對象欄位名稱                                                                                                                                                                                                                                                                                                                                |
| `config`                | object                                                | 否       | 整份標記設定，形狀與 `createTask` 的 `config` 相同（鍵是 snake_case）：`input_type`（string）、`item_names`（array of string，只在輸入類型有項目對名稱的退回名稱時存在；空字串表示用退回名稱）、`outputs`（array，依 `outputTypes` 的順序，每一項是 `{ "type": string, "config": object }`，`config` 的鍵由 `output_settings.json` 的宣告決定） |
| `configFileName`        | string                                                | 是       | 上傳並儲存過的設定檔檔名；沒上傳過為 `null`（S104）                                                                                                                                                                                                                                                                                             |
| `createdBy`             | object                                                | 否       | 建立者目前的稱呼                                                                                                                                                                                                                                                                                                                                |
| `createdBy.name`        | string                                                | 是       | 建立者目前的姓名；帳號已刪除時 `null`                                                                                                                                                                                                                                                                                                           |
| `createdBy.deletedCode` | string                                                | 是       | 帳號已刪除時的 6 字元短碼；未刪除時 `null`。兩者恰好一個非 `null`；建立者帳號讀不到（理論上不會，FK 是 `RESTRICT`）時整個請求回 `500`                                                                                                                                                                                                           |
| `createdAt`             | string（date-time）                                   | 否       | 任務建立時間（UTC）                                                                                                                                                                                                                                                                                                                             |
| `updatedAt`             | string（date-time）                                   | 否       | 任務最近更新時間（UTC）；基本資料檢視的第六列                                                                                                                                                                                                                                                                                                   |
| `revision`              | string                                                | 否       | 不透明的版本字串，1 到 64 字；寫入時原樣帶回                                                                                                                                                                                                                                                                                                    |

**不在回應裡的欄位**：資料集的合計筆數與檔案（Q1、Q2）、資料列來源、抽樣筆數、目標門檻、最少標記者數、資料隔離、指引與附件、強制顯示、成員名單、封存資訊、設定版本號、設定版本與建立者的識別碼、建立者的 Email。

### 欄位遮蔽

| 欄位                   | 誰看不到                                                 | 遮蔽後的值                                                                   |
| :--------------------- | :------------------------------------------------------- | :--------------------------------------------------------------------------- |
| （無依角色遮蔽的欄位） | —                                                        | 專案負責人與審核員拿到相同的欄位集合（S85：內容都看得到）                    |
| 整個回應               | 只有標記員角色的人、`task.detail.view` 那一格被關掉的人  | 拿不到 `200`，回 `403 PERMISSION_DENIED`（`data: null`，不帶任務名稱或角色） |
| 整個回應               | 在這個任務沒有生效角色的人（含沒有任務角色的系統管理員） | 拿不到 `200`，回 `404 NOT_FOUND`，與任務不存在相同                           |

### 測試集答案隔離

**無風險**。標記員在授權第 3 步被擋下。回應的欄位用途只有欄位名稱與用途（含用途為輸出的欄位名稱，沒有它的值），設定片段不含參考答案的鍵（建立與儲存的檢查都擋下 `retired_key`），本端點不讀資料集、標記結果或標準答案。

### 錯誤

| HTTP | `code`              | 觸發條件                                                                                                           |
| :--- | :------------------ | :----------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`     | 沒有登入、token 失效或過期、帳號停用                                                                               |
| 403  | `PERMISSION_DENIED` | 有生效角色，但 `task.detail.view` 對生效角色的聯集不通過（只有標記員、格被關掉）                                   |
| 404  | `NOT_FOUND`         | `taskId` 不是 UUID、任務不存在或已封存、呼叫者在該任務沒有生效角色；授權通過之後任務才被封存也是它。全部同一個回應 |
| 406  | `NOT_ACCEPTABLE`    | 語言協商失敗                                                                                                       |
| 500  | `INTERNAL_ERROR`    | 讀任務、設定版本、建立者姓名或矩陣失敗；不回部分內容（S49）                                                        |

## getTaskSettingsOptions

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-settings-options`
- **模組（tag）**：`task`
- **角色**：同 `getTaskSettingsDetail`（`task.detail.view`）；**不看** `task.create`。第 4 步：無。
- **用途**：設定分頁的檢視（輸出類型與設定欄位的名稱、必填星號）與編輯（三組選擇的選項、設定欄位宣告、範本、上限）。
- **envelope 例外**：無。

### Request

| 位置   | 欄位              | 型別           | 必填 | 驗證                                                                 |
| :----- | :---------------- | :------------- | :--- | :------------------------------------------------------------------- |
| path   | `taskId`          | string（UUID） | 是   | 同 `getTaskSettingsDetail`                                           |
| header | `Accept-Language` | string         | 否   | 決定 `data` 裡名稱、說明與範本文字的語言，也決定錯誤外層的 `message` |

沒有 query 參數，沒有 body。

### Response

`200`，包一層 envelope；`data` 的 schema 是既有的 `TaskCreationOptionsData`，欄位與 `getTaskCreationOptions` 完全相同（大分類與它的試標比例、輸入類型與項目對名稱的退回名稱、自動猜測輸入欄位的線索詞、九個上限常數、每一個輸出類型的設定宣告、範本、帶入形狀與實體來源）。由同一個 `TaskCreationService.options` 組出，只換授權的格；不讀這個任務的任何資料，所以兩個任務拿到的內容相同。回應標頭另帶 `Vary: Accept-Language`。

### 欄位遮蔽

| 欄位                   | 誰看不到                   | 遮蔽後的值                                   |
| :--------------------- | :------------------------- | :------------------------------------------- |
| （無依角色遮蔽的欄位） | —                          | 只有平台設定，不含使用者、任務、資料集或答案 |
| 整個回應               | 同 `getTaskSettingsDetail` | `403` 或 `404`                               |

### 測試集答案隔離

**無風險**。只有平台寫的宣告與範本；範本載入時在每一種語言下都經 `validate_output_settings` 檢查，自由文字的「顯示參考答案給標記者」只以要移除的舊鍵出現。

### 錯誤

| HTTP | `code`              | 觸發條件                                                     |
| :--- | :------------------ | :----------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`     | 同 `getTaskSettingsDetail`                                   |
| 403  | `PERMISSION_DENIED` | 同 `getTaskSettingsDetail`                                   |
| 404  | `NOT_FOUND`         | 同 `getTaskSettingsDetail`（不讀任務，所以只有授權依賴會回） |
| 406  | `NOT_ACCEPTABLE`    | 語言協商失敗                                                 |
| 500  | `INTERNAL_ERROR`    | 讀成員身分或矩陣失敗                                         |

## createTaskBasicInfoImpact

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-basic-info-impacts`
- **模組（tag）**：`task`
- **角色**：在這個任務有生效角色，而且 `task.detail.edit` 對生效角色的聯集通過：依 PRD「03 任務詳情」的 `E`，上限內只有專案負責人；審核員與那一格被關掉的專案負責人 `403`。第 4 步：任務是草稿（`TaskDraftCondition`）。
- **用途**：基本資料改了三組選擇任一組後按「儲存」時，先算出會被重設的值，給影響確認（核准的畫面 4）的「目前／儲存後」兩欄。**不寫入、不 commit、不建立任何東西**。
- **envelope 例外**：無。成功是 `200`、不帶 `Location`（試算不建立資源，見 §定案說明）。

### Request

| 位置   | 欄位           | 型別                                                            | 必填                  | 驗證                                                                                                                                                                                                                                                                                                                                                                    |
| :----- | :------------- | :-------------------------------------------------------------- | :-------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| path   | `taskId`       | string（UUID）                                                  | 是                    | 同 `getTaskSettingsDetail`                                                                                                                                                                                                                                                                                                                                              |
| header | `X-CSRF-Token` | string                                                          | 帶 access cookie 時是 | CSRF 中介層驗證                                                                                                                                                                                                                                                                                                                                                         |
| body   | （整個 body）  | object（`TaskBasicInfoDraft`）                                  | 是                    | JSON、至多 2 MiB；未宣告欄位 `422`                                                                                                                                                                                                                                                                                                                                      |
| body   | `revision`     | string                                                          | 是                    | 1 到 64 字（schema）；與目前不同回 `409 TASK_SETTINGS_CONFLICT`                                                                                                                                                                                                                                                                                                         |
| body   | `name`         | string                                                          | 是                    | 規則（`400`）：去空白後不得為空（`blank`）、至多 100 字（`too_long`）。範例 `"客服對話意圖標記"`                                                                                                                                                                                                                                                                        |
| body   | `categories`   | array of string                                                 | 是                    | 規則（`400`）：不得為空（`blank`）、每一項在建立選項裡（`unknown_option`）、不重複（`duplicate`）                                                                                                                                                                                                                                                                       |
| body   | `inputType`    | string                                                          | 是                    | 規則（`400`）：在建立選項裡（`unknown_option`）                                                                                                                                                                                                                                                                                                                         |
| body   | `outputTypes`  | array of string                                                 | 是                    | 規則（`400`）：不得為空、在建立選項裡、不重複；屬於已選的大分類（`output_outside_category`）；單選大分類只選一個（`single_selection_exceeded`）。順序就是任務的輸出類型順序                                                                                                                                                                                             |
| body   | `fieldRoles`   | object（string → enum `unused`、`evidence`、`input`、`output`） | 是                    | schema：至多 1,000 個鍵。規則（`400`，`field` 一律是 `fieldRoles`、不帶欄位名稱）：鍵必須是已存的 `fieldRoles` 的鍵（`not_a_column`，只能在已存的欄位之間改用途，見 C6）；`input` 的個數等於輸入類型的 `inputFieldCount`（`input_count_mismatch`）；清單標題那一欄不得變成 `output` 或 `unused`（`list_title_column`）。改成 `unused` 的欄位之後不再出現在 `fieldRoles` |
| body   | `threadFields` | object 或 `null`                                                | 是                    | `null` 存成「沒有」（S100）；物件時五個鍵都要有（`column`、`text` 為 string，`speaker`、`turnId`、`replyTo` 為 string 或 `null`），規則（`400`）：每個非 `null` 的值都是請求 `fieldRoles` 裡用途不是 `unused` 的欄位（`not_a_column`，`field` 是 `threadFields.<鍵>`）                                                                                                  |

清單標題、資料列來源、資料集與宣告的總筆數不在請求裡，沿用存著的值。整份設定不在請求裡，由後端依新的三組選擇調整（保留仍選著的、移除取消的、新加的用預設設定，見 system-design §基本資料的內容與檢查）；調整後的設定不通過整份檢查時（理論上不會）回 `400`，`field` 在 `config` 之下。

範例：

```json
{
  "revision": "2026-12-17T03:15:42.123456Z",
  "name": "客服對話意圖標記",
  "categories": ["classification", "generation"],
  "inputType": "single_item",
  "outputTypes": ["single_label", "free_text"],
  "fieldRoles": { "message": "input", "channel": "evidence", "intent": "output" },
  "threadFields": null
}
```

### Response

`200`，包一層 envelope；下表是 `data` 的欄位。

| 欄位               | 型別                            | nullable | 說明                                                                                                                                        |
| :----------------- | :------------------------------ | :------- | :------------------------------------------------------------------------------------------------------------------------------------------ |
| `resets`           | array of object                 | 否       | 這次儲存會被重設的值，只列「儲存後」和「目前」不同的；沒有就是空陣列（空陣列時畫面照樣問一次，見 Q4）                                       |
| `resets[].setting` | string（enum：`samplingValue`） | 否       | 被重設的設定；#766 落地目標門檻後以新增列舉值加入                                                                                           |
| `resets[].current` | integer                         | 否       | 目前存著的值                                                                                                                                |
| `resets[].after`   | integer                         | 否       | 儲存後的值：已存的資料集總筆數乘新選大分類中最高的試標比例，四捨五入（0.5 進位），再夾在 1 與總筆數減 1 之間（system-design §要被重設的值） |

只改名稱、欄位用途或對話串時 `resets` 一定是空陣列。

```json
{ "resets": [{ "setting": "samplingValue", "current": 30, "after": 18 }] }
```

### 欄位遮蔽

| 欄位                   | 誰看不到                                            | 遮蔽後的值                 |
| :--------------------- | :-------------------------------------------------- | :------------------------- |
| （無依角色遮蔽的欄位） | —                                                   | 只有專案負責人拿得到 `200` |
| 整個回應               | 審核員、標記員、`task.detail.edit` 那一格被關掉的人 | `403 PERMISSION_DENIED`    |
| 整個回應               | 在該任務沒有生效角色的人                            | `404 NOT_FOUND`            |

### 測試集答案隔離

**無風險**。回應只有設定名稱與兩個整數。

### 錯誤

| HTTP | `code`                            | 觸發條件                                                                                                 |
| :--- | :-------------------------------- | :------------------------------------------------------------------------------------------------------- |
| 400  | `TASK_SETTINGS_INVALID`           | 內容不合規則；`errors` 每一項是路徑與代碼（見 Request 表）                                               |
| 401  | `AUTH_REQUIRED`                   | 同 `getTaskSettingsDetail`                                                                               |
| 403  | `CSRF_FAILED`                     | 帶 access cookie 而 CSRF 驗不過（路由之前）                                                              |
| 403  | `PERMISSION_DENIED`               | 有生效角色，`task.detail.edit` 不通過                                                                    |
| 404  | `NOT_FOUND`                       | 同 `getTaskSettingsDetail`；第 4 步或讀設定時任務已被封存也是它                                          |
| 406  | `NOT_ACCEPTABLE`                  | 語言協商失敗                                                                                             |
| 409  | `TASK_NOT_DRAFT`                  | 任務不是草稿（授權第 4 步）                                                                              |
| 409  | `TASK_SETTINGS_CONFLICT`          | `revision` 與目前不同（別的頁籤或別人先存了）                                                            |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE` | body 超過 2 MiB；讀到超過就停                                                                            |
| 422  | `VALIDATION_FAILED`               | body 不是 JSON、缺欄位、型別不對、有未宣告欄位、`fieldRoles` 超過 1,000 個鍵、`revision` 不是 1 到 64 字 |
| 500  | `INTERNAL_ERROR`                  | 讀取失敗                                                                                                 |

## updateTaskBasicInfo

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-basic-info`
- **模組（tag）**：`task`
- **角色**：同 `createTaskBasicInfoImpact`（`task.detail.edit`，只有專案負責人；第 4 步：草稿）。寫入那一刻再以一個條件式 `UPDATE` 確認草稿、未封存、`revision` 與呼叫者仍是有效專案負責人。
- **用途**：基本資料區塊的「儲存」；整個區塊一次存進去（規格第 19 條），三組選擇改變而會重設值時要先經影響確認。
- **envelope 例外**：無。

### Request

body 是 `TaskBasicInfoUpdate`：`createTaskBasicInfoImpact` 的全部欄位（同樣的型別與驗證），再加一個：

| 位置 | 欄位                | 型別    | 必填 | 驗證                                                                                                                                                                                |
| :--- | :------------------ | :------ | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| body | `acknowledgeResets` | boolean | 是   | 使用者在影響確認選了「儲存並重設」時為 `true`。後端在寫入前重算一次重設項；有重設項而它不是 `true` 時回 `409 TASK_SETTINGS_RESET_UNCONFIRMED`、不寫入。沒有重設項時它的值不影響結果 |

path、`X-CSRF-Token`、2 MiB 上限與未知欄位政策同 `createTaskBasicInfoImpact`。

### Response

`200`，包一層 envelope；`data` 與 `getTaskSettingsDetail` 的 `data` 相同（儲存後重讀），`revision` 與 `updatedAt` 是新的。後端在下列情況不寫入、`revision` 與 `updatedAt` 不變、照樣回 `200` 與目前的設定：名稱、整份設定與其他存著的值都和請求相同，而且沒有重設項（system-design SD-8，Q13）。

三組選擇改變時，`config` 依新選擇調整：仍選著的輸出類型保留原本的設定，取消的移除，新加的是預設設定（文字預設值取請求語言），輸入類型改變時 `item_names` 重設成空字串（或在新輸入類型沒有退回名稱時移除）。回應與存著的都只有三組選擇，沒有單一的任務類型（S155）。

### 欄位遮蔽

同 `createTaskBasicInfoImpact`。

### 測試集答案隔離

**無風險**。請求與回應只有名稱、選擇、欄位名稱與用途、對話串對應與設定；不讀資料集或標記結果。

### 錯誤

`createTaskBasicInfoImpact` 的全部錯誤，觸發條件相同，另加：

| HTTP | `code`                            | 觸發條件                                                                                                                           |
| :--- | :-------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| 403  | `PERMISSION_DENIED`               | 另含：授權之後、寫入之前，呼叫者的專案負責人身分被移除但仍有其他生效角色                                                           |
| 404  | `NOT_FOUND`                       | 另含：授權之後、寫入之前，任務被封存或呼叫者失去所有生效角色                                                                       |
| 409  | `TASK_NOT_DRAFT`                  | 另含：授權之後、寫入之前，任務被推進離開草稿（寫入時的條件式 `UPDATE`）                                                            |
| 409  | `TASK_SETTINGS_CONFLICT`          | 另含：比對之後、寫入之前，別的請求先存了（寫入時的條件式 `UPDATE`）                                                                |
| 409  | `TASK_SETTINGS_RESET_UNCONFIRMED` | 有重設項而 `acknowledgeResets` 不是 `true`；畫面的正常流程是先試算、確認後才送，所以只有試算之後有人改了抽樣、或前端漏送時才會出現 |
| 500  | `INTERNAL_ERROR`                  | 另含：寫入或 commit 失敗；任務與設定版本都維持原狀                                                                                 |

任何一個錯誤都什麼都沒寫入（S91）。

## updateTaskLabelConfig

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-label-config`
- **模組（tag）**：`task`
- **角色**：同 `updateTaskBasicInfo`。
- **用途**：標記設定區塊的「儲存」（唯一的送出入口；「套用」只在前端）。不改三組選擇、不重設任何值、不經影響確認（規格第 20 條）。
- **envelope 例外**：無。

### Request

| 位置   | 欄位             | 型別                              | 必填                  | 驗證                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| :----- | :--------------- | :-------------------------------- | :-------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| path   | `taskId`         | string（UUID）                    | 是                    | 同 `getTaskSettingsDetail`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| header | `X-CSRF-Token`   | string                            | 帶 access cookie 時是 | CSRF 中介層驗證                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| body   | （整個 body）    | object（`TaskLabelConfigUpdate`） | 是                    | JSON、至多 2 MiB；未宣告欄位 `422`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| body   | `revision`       | string                            | 是                    | 同 `createTaskBasicInfoImpact`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| body   | `config`         | object                            | 是                    | 整份標記設定，形狀同 `getTaskSettingsDetail` 的 `config`。規則（`400`）：以 `validate_task_config` 依**存著的**輸入類型與輸出類型檢查：根層缺鍵或多鍵、輸入類型或輸出類型集合和存著的不同（含少了某個輸出類型，S147）、`item_names` 個數或長度（至多 100 字）不對、每一項的 `type` 不在名單或重複、實體來源的鍵與選擇不符、各片段不合宣告（含標籤樹的深度、節點數與字數上限）。`field` 從 `config` 開始，例 `config.outputs.0.config.label_options.0.color`；`code` 是 `validate_task_config` 與 `validate_output_settings` 的規則代碼。存入時 `outputs` 依存著的輸出類型順序排列 |
| body   | `configFileName` | string 或 `null`                  | 是                    | `null`：沿用存著的檔名（從沒存過就維持 `null`）。字串：後端只取最後一段路徑（`/` 與 `\` 之後）；規則（`400`，`field` 為 `configFileName`）：去空白後為空（`blank`）、含控制字元（`invalid_characters`）、超過 255 字（`too_long`）。錯誤不回送檔名                                                                                                                                                                                                                                                                                                                                |

範例：

```json
{
  "revision": "2026-12-17T03:15:42.123456Z",
  "config": {
    "input_type": "single_item",
    "outputs": [
      {
        "type": "single_label",
        "config": {
          "label_options": [
            { "name": "退款", "color": "#10B981" },
            { "name": "物流", "color": "#F59E0B" },
            { "name": "其他", "color": "#EC4899" }
          ],
          "allow_bypass": true
        }
      }
    ]
  },
  "configFileName": "labels.yaml"
}
```

### Response

`200`，包一層 envelope；`data` 與 `getTaskSettingsDetail` 的 `data` 相同（儲存後重讀），`revision` 與 `updatedAt` 是新的。整份設定與檔名都和存著的相同時不寫入，照樣回 `200` 與目前的設定（SD-8）。

### 欄位遮蔽

同 `createTaskBasicInfoImpact`。

### 測試集答案隔離

**無風險**。設定片段不含參考答案的鍵：帶著要移除的舊鍵（自由文字的「顯示參考答案」）會被判 `retired_key` 而回 `400`；不讀資料集或標記結果。

### 錯誤

| HTTP | `code`                            | 觸發條件                                                                                                                            |
| :--- | :-------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| 400  | `TASK_SETTINGS_INVALID`           | `config` 或 `configFileName` 不合規則（見 Request 表）                                                                              |
| 401  | `AUTH_REQUIRED`                   | 同 `getTaskSettingsDetail`                                                                                                          |
| 403  | `CSRF_FAILED`                     | 帶 access cookie 而 CSRF 驗不過                                                                                                     |
| 403  | `PERMISSION_DENIED`               | `task.detail.edit` 不通過；或寫入前專案負責人身分被移除但仍有其他角色                                                               |
| 404  | `NOT_FOUND`                       | 同 `updateTaskBasicInfo`                                                                                                            |
| 406  | `NOT_ACCEPTABLE`                  | 語言協商失敗                                                                                                                        |
| 409  | `TASK_NOT_DRAFT`                  | 任務不是草稿（第 4 步或寫入時的再確認）                                                                                             |
| 409  | `TASK_SETTINGS_CONFLICT`          | `revision` 與目前不同（比對時或寫入時）                                                                                             |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE` | body 超過 2 MiB                                                                                                                     |
| 422  | `VALIDATION_FAILED`               | body 不是 JSON、缺欄位、型別不對（`config` 不是物件、`configFileName` 不是字串或 `null`）、有未宣告欄位、`revision` 不是 1 到 64 字 |
| 500  | `INTERNAL_ERROR`                  | 讀取、寫入或 commit 失敗；任務與設定版本都維持原狀                                                                                  |

任何一個錯誤都什麼都沒寫入（S91）。

## 錯誤碼與訊息

新的錯誤碼都在 `app/modules/task/errors.py`，訊息鍵的字串放 `app/i18n/zh-TW/messages.json` 與 `app/i18n/en/messages.json`。畫面依 `code` 分流（ui-design §儲存的狀態），訊息不含任務名稱、送來的值或檔名。

| `code`                             | HTTP  | 訊息鍵                            | zh-TW                                              | en                                                                              |
| :--------------------------------- | :---- | :-------------------------------- | :------------------------------------------------- | :------------------------------------------------------------------------------ |
| `TASK_SETTINGS_INVALID`            | `400` | `task.settings_invalid`           | 設定內容沒有通過檢查。                             | The settings didn't pass the checks.                                            |
| `TASK_SETTINGS_CONFLICT`           | `409` | `task.settings_conflict`          | 這個區塊在你編輯時已經被更新，這次的變更沒有儲存。 | This section was updated while you were editing, so your changes weren't saved. |
| `TASK_SETTINGS_RESET_UNCONFIRMED`  | `409` | `task.settings_reset_unconfirmed` | 這次儲存會重設其他設定，確認之後才能儲存。         | This save resets other settings, so it needs your confirmation first.           |
| `TASK_SETTINGS_REQUEST_TOO_LARGE`  | `413` | `task.settings_request_too_large` | 送出的設定超過大小上限。                           | The settings sent are larger than allowed.                                      |
| `TASK_NOT_DRAFT`（沿用，訊息改寫） | `409` | `task.not_draft`                  | 任務已不是草稿，無法進行這項操作。                 | This task is no longer a draft, so this can't be done.                          |

`TASK_NOT_DRAFT` 原本的訊息「此任務狀態不允許刪除」只說得通刪除；它現在也由設定分頁的寫入與之後 #766、#768 的草稿限定操作回傳，所以改成通用的句子。`deleteTask` 的觸發條件與碼不變，任務列表的刪除通知本來就顯示前端語言檔的「此任務狀態不允許刪除」，畫面不受影響（C4）。

## 待維護者確認

以下是本契約替維護者做的決定，已由 clarification 定案；維護者覆核時不同意，只改本契約與對應的常駐文件列，不影響其他端點。

| #   | 決定                                                                                                                                     | 替代做法                                                                                   | 來源                                                                  |
| :-- | :--------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------- | :-------------------------------------------------------------------- |
| C1  | 讀取路徑用 `/task-settings-detail`（`getTaskSettingsDetail`），不改 `app/core/openapi.py`                                                | 加不規則單數 `settings` 得到 `getTaskSettings`，代價是動到共用層、本單不能與其他產品單平行 | system-design SD-6；已決（clarification Q17）                         |
| C2  | 影響確認用試算端點 `createTaskBasicInfoImpact`（`POST`、`200`），儲存另要 `acknowledgeResets`                                            | 儲存端點在需要確認時回 `409` 並在外層帶值（要擴充錯誤外層）                                | system-design SD-2；已決（clarification Q17）                         |
| C3  | 三個寫入端點的 body 上限 2 MiB，授權之後才讀，超過回 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`；`frontend/nginx.conf` 對三條路徑放寬到 3 MiB | 不設後端上限、沿用 Nginx 預設 1 MiB（超過時使用者看到 Nginx 的 HTML 錯誤而不是錯誤外層）   | system-design SD-7；已決（clarification Q17）                         |
| C4  | `TASK_NOT_DRAFT` 的訊息改成通用句，設定分頁沿用這個碼                                                                                    | 另立 `TASK_SETTINGS_NOT_DRAFT`，保留刪除的訊息                                             | 待決 9 的傾向（「途中狀態改變」用自己的碼）；已決（clarification Q9） |
| C5  | `configFileName` 只取最後一段路徑、不得含控制字元、去空白後不得為空、至多 255 字                                                         | 規格沒寫；可改上限或改成不收檔名、由後端記                                                 | system-design SD-10；已決（clarification Q17）                        |
| C6  | 欄位用途只能在已存的欄位之間改；原本「不使用」的欄位沒有存，所以改不回輸入或背景                                                         | 在設定版本另存完整欄位名單，或把改欄位用途也移交 #737                                      | system-design SD-4、Q1；已決（clarification Q1）                      |
| C7  | 清單標題不在請求裡（沿用存著的值），只在回應裡供前端檢查                                                                                 | 讓基本資料可改清單標題（加 `listTitle` 到請求）                                            | ui-design U3、Q5；已決（clarification Q5）                            |
