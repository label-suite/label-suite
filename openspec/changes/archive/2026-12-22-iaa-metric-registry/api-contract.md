# API Contract

沒有新端點，修改六個既有端點的欄位；路徑、operationId、角色與 HTTP 狀態都不變。`updateTaskGuideline`、`updateTaskLabelConfig`、`updateTaskReviewRoster` 的成功回應也是 `TaskSettingsDetailData`，跟著多同樣的欄位，請求不變。

**BREAKING**（唯一的用戶端是本專案的前端，同一個 PR 一起改）：

- `updateTaskSampling` 的 body 多一個**必填**欄 `agreementThresholds`；沒帶的舊前端得到 `422`，不會悄悄清掉門檻。
- `createTaskBasicInfoImpact` 的 `resets` 多一種項目。原本假設每一項都是抽樣筆數的程式要先看 `setting`（前端的 `impact-plan.ts`）。

其餘都是加欄位。

## 共用契約

- **沿用現況**：envelope、cookie 身分、CSRF、`Cache-Control: private, no-store`、body 上限 2 MiB、`revision`，以及錯誤的判定順序（授權全部通過才讀 body）。未宣告的欄位一律 `422`。
- **語言**：照 [api-agent-rules A8](../../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。只有兩個選項端點的 `data` 依語言而變（帶 `Vary: Accept-Language`）；設定的讀取與儲存只有鍵與數字，不隨語言改變。
- **輸出類型**以鍵表示（例 `entity_recognition`），顯示名稱從選項端點取。
- **門檻**是 JSON 數字，0 到 1（含），原樣存、原樣回，不四捨五入；兩位小數是畫面的格式。精度上限是雙精度浮點數，與瀏覽器的數字相同。
- **名稱不含 `iaa`**：主規格 `iaa-calculation` 的「介面描述沒有新增路徑也沒有 iaa 欄位」照舊成立。

## 端點總覽

| Method | Path                                             | operationId                 | 模組（tag） | 角色                 | 異動                                           |
| :----- | :----------------------------------------------- | :-------------------------- | :---------- | :------------------- | :--------------------------------------------- |
| GET    | `/api/v1/tasks/{taskId}/task-settings-detail`    | `getTaskSettingsDetail`     | `task`      | 專案負責人、審核員   | 修改：`sampling` 加欄位                        |
| PUT    | `/api/v1/tasks/{taskId}/task-sampling`           | `updateTaskSampling`        | `task`      | 專案負責人（草稿）   | 修改：請求加必填欄（**BREAKING**）、回應加欄位 |
| POST   | `/api/v1/tasks/{taskId}/task-basic-info-impacts` | `createTaskBasicInfoImpact` | `task`      | 專案負責人（草稿）   | 修改：`resets` 兩種項目（**BREAKING**）        |
| PUT    | `/api/v1/tasks/{taskId}/task-basic-info`         | `updateTaskBasicInfo`       | `task`      | 專案負責人（草稿）   | 修改：也重設目標門檻、回應加欄位；請求不變     |
| GET    | `/api/v1/tasks/{taskId}/task-settings-options`   | `getTaskSettingsOptions`    | `task`      | 專案負責人、審核員   | 修改：輸出類型加欄位                           |
| GET    | `/api/v1/task-creation-options`                  | `getTaskCreationOptions`    | `task`      | 平台成員、系統管理員 | 修改：同上（同一個 schema）                    |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節        | 異動 | 摘要                                                                                                                     |
| :--------------------------- | :-------- | :--- | :----------------------------------------------------------------------------------------------------------------------- |
| `error-codes.mdx`            | §task     | 修改 | `TASK_SETTINGS_INVALID` 多兩個規則代碼並沿用 `duplicate`；`TASK_SETTINGS_RESET_UNCONFIRMED` 涵蓋目標門檻。沒有新的錯誤碼 |
| `endpoint-authorization.mdx` | §端點     | 修改 | 四列的回應內容：設定讀取帶門檻（拿掉「不帶門檻」）、兩個選項端點帶指標與預設門檻、試算的重設項目。角色與格不變           |
| 兩份                         | §決策紀錄 | 新增 | 各一列，標為規劃                                                                                                         |

## getTaskSettingsDetail

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-settings-detail`
- **模組（tag）**：`task`
- **角色**：專案負責人、審核員（`task.detail.view`），任何任務狀態

### Request

| 位置 | 欄位     | 型別           | 必填 | 驗證             |
| :--- | :------- | :------------- | :--- | :--------------- |
| path | `taskId` | string（UUID） | 是   | 格式不對回 `404` |

### Response

只列新增的欄位，其餘不變。

| 欄位                           | 型別                           | nullable | 說明                                                                                                                                                            |
| :----------------------------- | :----------------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sampling.agreementThresholds` | `TaskAgreementThresholdData[]` | 否       | 任務的每個輸出類型恰好一項，順序同 `outputTypes`；沒有門檻的也有一項                                                                                            |
| `…[].outputType`               | string                         | 否       | 輸出類型的鍵                                                                                                                                                    |
| `…[].targetThreshold`          | number                         | 是       | 專案負責人填的值；`null` 是沒有填。編輯的初值                                                                                                                   |
| `…[].effectiveThreshold`       | number                         | 是       | 現在生效的門檻：有填取填的，沒有取預設門檻。`null` 是這個類型沒有登錄預設門檻，**不得補任何數字**；此時就算 `targetThreshold` 還留著舊值也是 `null`。檢視顯示它 |
| `…[].wasReset`                 | boolean                        | 否       | 被基本資料的儲存重設過，之後還沒有成功儲存抽樣設定                                                                                                              |

`resetSettings` 不變，仍然只表示抽樣筆數。

範例（其餘欄位省略）：

```jsonc
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    // 其餘欄位不變
    "outputTypes": ["entity_recognition", "relation_identification", "sequence_tagging"],
    "revision": "2026-12-22T03:20:00.004512Z",
    "sampling": {
      "samplingValue": 20,
      "minAnnotators": 3,
      "isolationEnabled": true,
      "isolationLastChange": null,
      "agreementThresholds": [
        {
          "outputType": "entity_recognition",
          "targetThreshold": 0.755,
          "effectiveThreshold": 0.755,
          "wasReset": false,
        },
        {
          "outputType": "relation_identification",
          "targetThreshold": null,
          "effectiveThreshold": 0.75,
          "wasReset": true,
        },
        {
          "outputType": "sequence_tagging",
          "targetThreshold": null,
          "effectiveThreshold": null,
          "wasReset": false,
        },
      ],
    },
    "resetSettings": ["samplingValue"],
  },
  "timestamp": "2026-12-22T03:20:00.010Z",
  "traceId": "4d2a9c1e-6b7f-4e3a-8c25-1f0b9d7e6a33",
}
```

### 欄位遮蔽

| 欄位 | 誰看不到                         | 遮蔽後的值 |
| :--- | :------------------------------- | :--------- |
| 無   | 專案負責人與審核員看到相同的欄位 | —          |

測試集答案隔離：無風險。標記員拿不到 `200`；新欄位只有輸出類型的鍵、設定的數字與布林，不含計算狀態、結果或答案。

### 錯誤

| HTTP | 觸發條件                                                                              |
| :--- | :------------------------------------------------------------------------------------ |
| 401  | `AUTH_REQUIRED`：未登入或登入失效                                                     |
| 403  | `PERMISSION_DENIED`：在這個任務只有標記員角色，或這一格被關掉                         |
| 404  | `NOT_FOUND`：任務不存在、已封存、`taskId` 不是 UUID，或在這個任務沒有生效角色；不區分 |

## updateTaskSampling

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-sampling`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.detail.edit`），而且任務是草稿

### Request

| 位置 | 欄位                                                                                    | 型別                            | 必填   | 驗證                                                                        |
| :--- | :-------------------------------------------------------------------------------------- | :------------------------------ | :----- | :-------------------------------------------------------------------------- |
| path | `taskId`                                                                                | string（UUID）                  | 是     | 格式不對回 `404`                                                            |
| body | `revision`、`samplingValue`、`minAnnotators`、`isolationEnabled`、`confirmIsolationOff` | 不變                            | 不變   | 不變                                                                        |
| body | `agreementThresholds`                                                                   | `TaskAgreementThresholdEntry[]` | **是** | 可以是空陣列；至多 100 項，超過 `422`。整份取代：沒列到的輸出類型就是沒有填 |
| body | `…[].outputType`                                                                        | string                          | 是     | 在任務已存的輸出類型裡，**而且**有登錄預設門檻；不得重複。不符是 `400`      |
| body | `…[].targetThreshold`                                                                   | number                          | 是     | 0 到 1（含），位數不限；不符是 `400`。`null`、字串、布林是 `422`            |

留空的類型**不要列**，不是送 `null`。順序不拘，不影響儲存結果。

```json
{
  "revision": "2026-12-22T03:20:00.004512Z",
  "samplingValue": 20,
  "minAnnotators": 3,
  "isolationEnabled": true,
  "confirmIsolationOff": false,
  "agreementThresholds": [{ "outputType": "entity_recognition", "targetThreshold": 0.755 }]
}
```

### Response

與 `getTaskSettingsDetail` 相同，是儲存後的設定與新的 `revision`；所有 `wasReset` 都是 `false`，`resetSettings` 是空的。

### 欄位遮蔽

同 `getTaskSettingsDetail`：無。測試集答案隔離：無風險，標記員在授權就被擋下。

### 錯誤

| HTTP | 觸發條件                                                                                                              |
| :--- | :-------------------------------------------------------------------------------------------------------------------- |
| 400  | `TASK_SETTINGS_INVALID`：任何一個值不合規則，見下表；什麼都沒存                                                       |
| 401  | `AUTH_REQUIRED`                                                                                                       |
| 403  | `PERMISSION_DENIED`：審核員、標記員，或這一格被關掉；`CSRF_FAILED`                                                    |
| 404  | `NOT_FOUND`：同 `getTaskSettingsDetail`                                                                               |
| 409  | `TASK_NOT_DRAFT`；`TASK_SETTINGS_CONFLICT`：`revision` 不是最新的；`TASK_ISOLATION_OFF_UNCONFIRMED`：關掉隔離沒有確認 |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE`：body 超過 2 MiB                                                                    |
| 422  | `VALIDATION_FAILED`：缺欄位（含沒帶 `agreementThresholds`）、型別不對、未宣告的欄位、超過 100 項                      |

`400` 的 `errors`，**一次列出全部問題**：

| `field`                                   | `code`                         | 觸發條件                                         | `message`                                           |
| :---------------------------------------- | :----------------------------- | :----------------------------------------------- | :-------------------------------------------------- |
| `samplingValue`                           | `out_of_range`                 | 不變                                             | 不變                                                |
| `minAnnotators`                           | `below_minimum`                | 不變                                             | 不變                                                |
| `agreementThresholds.<i>.outputType`      | `threshold_not_allowed`（新）  | 不在任務裡、沒有登錄預設門檻，或平台沒有這個類型 | `This output type does not take a target threshold` |
| `agreementThresholds.<i>.outputType`      | `duplicate`                    | 前面已經列過同一個輸出類型                       | `Is chosen more than once`                          |
| `agreementThresholds.<i>.targetThreshold` | `threshold_out_of_range`（新） | 小於 0 或大於 1                                  | `Must be between 0 and 1`                           |

- 順序是抽樣筆數、最少標記者數、各門檻依送來的順序。每一項門檻至多一個問題，由上而下先符合的那一個。
- **`<i>` 從 0 開始，是送出的 `agreementThresholds` 裡的位置，不是任務輸出類型的位置。** 留空的類型沒有送，兩者可能不同。前端要以**送出的那一份**對回：`sent.agreementThresholds[i].outputType` 就是欄位所屬的輸出類型。
- 回應不帶輸出類型的鍵或送來的數字。

範例：任務依序有實體辨識、關係識別、多維度，實體辨識留空，另外兩個填 1.5 與 2，並繞過畫面多送一個序列標註。

```json
{
  "agreementThresholds": [
    { "outputType": "relation_identification", "targetThreshold": 1.5 },
    { "outputType": "multi_dimension", "targetThreshold": 2 },
    { "outputType": "sequence_tagging", "targetThreshold": 0.8 }
  ]
}
```

（只列門檻。）回應（`Accept-Language: zh-TW`，標頭 `Content-Language: zh-TW`）：

```json
{
  "success": false,
  "code": "TASK_SETTINGS_INVALID",
  "message": "設定內容沒有通過檢查。",
  "data": null,
  "errors": [
    {
      "location": "body",
      "field": "agreementThresholds.0.targetThreshold",
      "code": "threshold_out_of_range",
      "message": "Must be between 0 and 1"
    },
    {
      "location": "body",
      "field": "agreementThresholds.1.targetThreshold",
      "code": "threshold_out_of_range",
      "message": "Must be between 0 and 1"
    },
    {
      "location": "body",
      "field": "agreementThresholds.2.outputType",
      "code": "threshold_not_allowed",
      "message": "This output type does not take a target threshold"
    }
  ],
  "timestamp": "2026-12-22T03:21:00.010Z",
  "traceId": "8a1b2c3d-4e5f-4a6b-9c7d-0e1f2a3b4c5d"
}
```

前兩項顯示在關係識別與多維度的輸入框下；第三項沒有對應的輸入框，用卡片底部的儲存失敗訊息。

## createTaskBasicInfoImpact

- **Method / Path**：`POST /api/v1/tasks/{taskId}/task-basic-info-impacts`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.detail.edit`），而且任務是草稿

### Request

不變（`TaskBasicInfoDraft`）。

### Response

| 欄位                                                                          | 型別                                             | nullable | 說明                                                                                     |
| :---------------------------------------------------------------------------- | :----------------------------------------------- | :------- | :--------------------------------------------------------------------------------------- |
| `resets`                                                                      | 以 `setting` 區分的項目陣列                      | 否       | 儲存後會變的值；空陣列是沒有值會被重設                                                   |
| 項目 `setting: "samplingValue"`（`TaskSettingResetData`，不變）               | `current`、`after`：integer                      | 否       | 每回合抽樣筆數；至多一項，排第一                                                         |
| 項目 `setting: "agreementThreshold"`（`TaskAgreementThresholdResetData`，新） | `outputType`：string；`current`、`after`：number | 否       | 一個輸出類型一項，依**新選擇**的順序。`current` 是填過的原值、不進位，`after` 是預設門檻 |

- 三組選擇有任一組改變時，**全部**目標門檻都會清掉。只列新選擇裡仍有、而且值真的會變的；被取消的類型，以及填的值剛好等於預設門檻的，不列。
- OpenAPI 是 `oneOf` 加 `discriminator: setting`；Orval 產出聯集，可用 `setting` 收窄。

```json
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    "resets": [
      { "setting": "samplingValue", "current": 20, "after": 18 },
      {
        "setting": "agreementThreshold",
        "outputType": "entity_recognition",
        "current": 0.798,
        "after": 0.8
      }
    ]
  },
  "timestamp": "2026-12-22T03:22:00.010Z",
  "traceId": "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f"
}
```

### 欄位遮蔽

無。測試集答案隔離：無風險，只有設定值，標記員在授權就被擋下。

### 錯誤

不變。

| HTTP | 觸發條件                                        |
| :--- | :---------------------------------------------- |
| 400  | `TASK_SETTINGS_INVALID`：基本資料的內容不合規則 |
| 401  | `AUTH_REQUIRED`                                 |
| 403  | `PERMISSION_DENIED`、`CSRF_FAILED`              |
| 404  | `NOT_FOUND`：同 `getTaskSettingsDetail`         |
| 409  | `TASK_NOT_DRAFT`、`TASK_SETTINGS_CONFLICT`      |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE`               |
| 422  | `VALIDATION_FAILED`                             |

## updateTaskBasicInfo

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/task-basic-info`
- **模組（tag）**：`task`
- **角色**：專案負責人（`task.detail.edit`），而且任務是草稿

### Request

不變（`TaskBasicInfoUpdate`，含 `acknowledgeResets`）。

### Response

與 `getTaskSettingsDetail` 相同。三組選擇有改變時，每個 `targetThreshold` 都是 `null`；`resets` 列過的類型 `wasReset` 是 `true`。

### 欄位遮蔽

同 `getTaskSettingsDetail`：無。測試集答案隔離：無風險。

### 錯誤

| HTTP                         | 觸發條件                                                                                                                                   |
| :--------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------- |
| 400、401、403、404、413、422 | 同 `createTaskBasicInfoImpact`                                                                                                             |
| 409                          | `TASK_NOT_DRAFT`、`TASK_SETTINGS_CONFLICT`；`TASK_SETTINGS_RESET_UNCONFIRMED`：這次會有任一項 `resets`，而 `acknowledgeResets` 不是 `true` |

只清掉**不列出**的門檻時 `resets` 是空的，不要求確認。

## getTaskSettingsOptions

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-settings-options`
- **模組（tag）**：`task`
- **角色**：專案負責人、審核員（`task.detail.view`），任何任務狀態

### Request

不變。

### Response

| 欄位                                         | 型別                        | nullable | 說明                                                  |
| :------------------------------------------- | :-------------------------- | :------- | :---------------------------------------------------- |
| `categories[].outputTypes[].agreementMetric` | `TaskAgreementMetricOption` | 是       | `null` 是**永久沒有自動指標**；文案由前端語言檔提供   |
| `….agreementMetric.name`                     | string                      | 否       | 指標名稱，依請求語言                                  |
| `….agreementMetric.defaultThreshold`         | number                      | 是       | 預設門檻；`null` 是**有指標、還沒有門檻**，不得補數字 |

只有 `defaultThreshold` 是數字的類型才能填目標門檻，提示值就是它。

範例（只列兩層新欄位，其餘省略；`Accept-Language: zh-TW`。成功的 `message` 固定英文，標頭 `Content-Language: en`，`data` 裡的名稱仍依請求語言）：

```jsonc
{
  "success": true,
  "code": "OK",
  "message": "Success",
  "data": {
    // 其餘欄位不變
    "categories": [
      {
        "key": "sequence",
        "outputTypes": [
          {
            "key": "sequence_tagging",
            "name": "序列標註",
            "agreementMetric": { "name": "Krippendorff 單位化 u-α", "defaultThreshold": null },
          },
          {
            "key": "entity_recognition",
            "name": "實體辨識",
            "agreementMetric": {
              "name": "Pairwise Entity-level F1（strict）",
              "defaultThreshold": 0.8,
            },
          },
        ],
      },
      {
        "key": "generation",
        "outputTypes": [{ "key": "free_text", "name": "自由文字", "agreementMetric": null }],
      },
    ],
  },
  "timestamp": "2026-12-22T03:23:00.010Z",
  "traceId": "6f7a8b9c-0d1e-4f2a-9b3c-4d5e6f7a8b9c",
}
```

### 欄位遮蔽

無。測試集答案隔離：無風險，只有平台設定。

### 錯誤

同 `getTaskSettingsDetail`：401、403、404。

## getTaskCreationOptions

- **Method / Path**：`GET /api/v1/task-creation-options`
- **模組（tag）**：`task`
- **角色**：平台成員、系統管理員（`task.create`）

### Request

不變。

### Response

與 `getTaskSettingsOptions` 同一個 schema，多同樣的 `agreementMetric`。新增任務頁不用它：建立時不收目標門檻。

### 欄位遮蔽

| 欄位 | 誰看不到 | 遮蔽後的值 |
| :--- | :------- | :--------- |
| 無   | —        | —          |

測試集答案隔離：**在別的任務是標記員的人也讀得到指標名稱與預設門檻，這是接受的。** 它們是全平台相同的設定，不帶任何任務資料、計算結果或答案。某個任務的目標門檻與生效門檻只在 `TaskSettingsDetailData`，標記員讀不到。

### 錯誤

不變。

| HTTP | 觸發條件                                  |
| :--- | :---------------------------------------- |
| 401  | `AUTH_REQUIRED`                           |
| 403  | `PERMISSION_DENIED`：新增任務那一格被關掉 |
