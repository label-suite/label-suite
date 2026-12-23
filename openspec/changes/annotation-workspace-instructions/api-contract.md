# API Contract

兩個新的操作，加上 #1279 的外框多三個欄位。沒有 BREAKING。設計與理由見 `system-design.md`，畫面見 `ui-design.md`。規格以 `main` 為準。

接在 #1279（change `annotation-workspace-open`，已歸檔）的 `api-contract.md`、#778 與 #1317 之後：路徑、`runType`、授權順序與外框的其他欄位都沿用它，這裡不重寫。**釘住的版本**是那一次執行在發布時記下的指引版本。

## 端點總覽

| Method | Path                                                                                  | operationId                             | 模組（tag） | 角色                         | 異動                                    |
| :----- | :------------------------------------------------------------------------------------ | :-------------------------------------- | :---------- | :--------------------------- | :-------------------------------------- |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace`               | `getAnnotationWorkspace`                | `task`      | 路徑上的作用角色：只有標記員 | 修改：多三個欄位                        |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-guideline-files/{index}` | `getAnnotationGuidelineFile`            | `task`      | 同上                         | 新增                                    |
| PUT    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-guideline-confirmation`  | `updateAnnotationGuidelineConfirmation` | `task`      | 同上                         | 新增                                    |
| GET    | `/api/v1/tasks/{taskId}/task-guideline-attachments/{versionNo}/{group}/{index}`       | `getTaskGuidelineAttachment`            | `task`      | 不變：專案負責人、審核員     | 修改：檔案不在儲存裡由 `500` 改成 `404` |

operationId 由方法、路徑最後一段與回應的形狀算出，不和既有的重複。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                               | 異動 | 摘要                                                                       |
| :--------------------------- | :------------------------------- | :--- | :------------------------------------------------------------------------- |
| `error-codes.mdx`            | §task 的說明檔案與確認（規劃中） | 新增 | 沒有新的碼；看不到的與不在的是同一個 `NOT_FOUND`；檔案不在儲存裡改成 `404` |
| `endpoint-authorization.mdx` | §說明檔案與確認的端點（規劃中）  | 新增 | 兩列，與外框多的三個欄位；答案：無                                         |
| 兩份                         | §決策紀錄                        | 新增 | 各一列，標為規劃                                                           |

## 共用契約

- **語言**：照 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。成功的 `message` 固定是 `Success`、`Content-Language: en`；錯誤的 `message` 依 `Accept-Language`。畫面只看 `code` 與 `traceId`。
- **標頭**：都帶 `Cache-Control: private, no-store`，沒有 `ETag`。
- **CSRF**：`PUT` 由既有的 middleware 檢查，端點不另外處理。
- **組別與版本不由請求指定**：給標記員那一組、釘住的那一版。`guidelineId` 是前端從外框讀到的那一個，只用來比對「畫面上的還是不是這一版」，不同就是 `404`，不會因此換成別的版本。沒有組別與版本號的參數，沒宣告的 query 會被忽略。

### 錯誤

| HTTP | `code`                            | 檔案 | 確認 | 觸發條件                                                                                                                                                                                                    |
| :--- | :-------------------------------- | :--- | :--- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`                   | 有   | 有   | 未登入或登入失效                                                                                                                                                                                            |
| 403  | `PERMISSION_DENIED`               | 有   | 有   | 有標記員身分、任務發布過，但平台關掉那一格                                                                                                                                                                  |
| 403  | CSRF 既有的碼                     | —    | 有   | 沒帶或帶錯 CSRF                                                                                                                                                                                             |
| 404  | `NOT_FOUND`                       | 有   | 有   | 任務不存在、已封存、從沒發布過、作用角色不是標記員、他沒有標記員身分；自己一筆都沒有；`guidelineId` 不是釘住的那一版。檔案另含：`index` 沒有那一個或不是數字、`guidelineId` 沒帶或不是 UUID、檔案不在儲存裡 |
| 413  | `TASK_SETTINGS_REQUEST_TOO_LARGE` | —    | 有   | 本文超過 2 MiB，由既有的 `read_json_body` 回；畫面不會遇到                                                                                                                                                  |
| 422  | `VALIDATION_FAILED`               | 有   | 有   | `runType` 沒帶或不是兩個值之一；確認的內文少欄位、多欄位或 `guidelineId` 不是 UUID                                                                                                                          |
| 500  | `INTERNAL_ERROR`                  | 有   | 有   | 儲存或資料庫故障                                                                                                                                                                                            |

所有的 `404` 除了追蹤編號與時間逐字相同，不說是哪一種，也不提有另一組說明或另一版。形狀在授權之後才檢查。

## getAnnotationWorkspace

- **Method / Path**：`GET /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-workspace`
- **模組（tag）**：`task`
- **角色**：標記員

### Request

同 #1279，不變。

### Response

`AnnotationWorkspaceData` 多三個欄位，其他七個（#1279 的六個與 #778 的 `itemNames`）不變：

| 欄位                            | 型別                                                                                                                          | nullable | 說明                                                                                                                        |
| :------------------------------ | :---------------------------------------------------------------------------------------------------------------------------- | :------- | :-------------------------------------------------------------------------------------------------------------------------- |
| `guidelineId`                   | string（UUID）                                                                                                                | 是       | 釘住的版本的識別碼，隨機產生，看不出是第幾版。`null` 只在 `itemCount` 是 0 時出現。讀檔案與確認時原樣帶回                   |
| `guidelineFiles`                | `GuidelineFileData[]`                                                                                                         | 否       | 標記員那一組的檔案，依上傳的順序，最多 10 個。沒有、或 `itemCount` 是 0 時是空陣列                                          |
| `guidelineFiles[].index`        | integer                                                                                                                       | 否       | 開檔案用的位置，從 0 起算。不顯示                                                                                           |
| `guidelineFiles[].fileName`     | string                                                                                                                        | 否       | 原檔名，只供顯示                                                                                                            |
| `guidelineFiles[].mediaType`    | `"application/pdf"` \| `"image/png"` \| `"image/jpeg"` \| `"image/webp"` \| `"text/markdown"` \| `"application/octet-stream"` | 否       | 決定圖示與怎麼預覽；不看副檔名。存著的類型不在前五種裡時是最後一種：照常列出，但打不開                                      |
| `guidelineConfirmationRequired` | boolean                                                                                                                       | 否       | 進場要不要先顯示說明彈窗。後端已經看過開關、有沒有說明與本人確認過這一版沒有，前端不自己判斷。`itemCount` 是 0 時是 `false` |

```json
{
  "taskName": "餐廳評論面向情緒",
  "outputTypes": [],
  "itemNames": [],
  "itemCount": 10,
  "submittedCount": 4,
  "guidelineText": "先讀完整則評論，再判斷。",
  "currentItem": {
    "datasetItemId": "e3f0c2a7-94d1-4b6e-a7f8-10c5d2b86f43",
    "position": 10
  },
  "guidelineId": "7a1d9e44-3c0b-4f7e-9d52-b8e6f1c02a93",
  "guidelineFiles": [
    { "index": 0, "fileName": "標記準則.md", "mediaType": "text/markdown" },
    { "index": 1, "fileName": "examples.pdf", "mediaType": "application/pdf" }
  ],
  "guidelineConfirmationRequired": true
}
```

例子把 `outputTypes` 省略成空的；每一項的形狀照 #778。

### 欄位遮蔽

| 欄位                                                     | 誰看不到 | 遮蔽後的值           |
| :------------------------------------------------------- | :------- | :------------------- |
| 審核員那一組的檔案、檔名與個數                           | 標記員   | 不在回應裡，也不說有 |
| 版本號、有沒有新版、檔案大小、上傳的人與時間、存放的位置 | 標記員   | 不在回應裡           |
| 別人有沒有確認過                                         | 每個人   | 不在任何回應裡       |

測試集答案隔離：說明是專案負責人寫給標記員的文字與檔案，三個欄位不碰資料集，也不隨目前是哪一筆而變。

### 錯誤

同 #1279。

## getAnnotationGuidelineFile

- **Method / Path**：`GET /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-guideline-files/{index}`
- **模組（tag）**：`task`
- **角色**：標記員，而且自己在那一次執行有資料

### Request

| 位置  | 欄位                   | 型別                            | 必填 | 驗證                                                      |
| :---- | :--------------------- | :------------------------------ | :--- | :-------------------------------------------------------- |
| path  | `taskId`、`actingRole` | 同 #1279                        | 是   | 不合法回 `404`                                            |
| path  | `index`                | string                          | 是   | 0 以上的整數、沒有多餘的 0；其他值與超出範圍都是 `404`    |
| query | `runType`              | `"dry_run"` \| `"official_run"` | 是   | 不合法回 `422`                                            |
| query | `guidelineId`          | string                          | 是   | 外框的那一個；沒帶、不是 UUID、不是釘住的那一版都是 `404` |

### Response

`200`，本文是**檔案本身**，不包 envelope：檔案下載是 A1 明文的例外，內容要原封不動，而且 PDF 由瀏覽器直接載入。本文是上傳時的位元組，以 64 KB 一塊串流，最大 20 MB。不支援分段。

| `guidelineFiles[].mediaType`                         | `Content-Type`                 | `Content-Disposition`                 |
| :--------------------------------------------------- | :----------------------------- | :------------------------------------ |
| `application/pdf`                                    | `application/pdf`              | `inline; filename*=UTF-8''{檔名}`     |
| `image/png`、`image/jpeg`、`image/webp`              | 同左                           | `attachment; filename*=UTF-8''{檔名}` |
| `text/markdown`                                      | `text/markdown; charset=utf-8` | `attachment; filename*=UTF-8''{檔名}` |
| `application/octet-stream`：存著的類型不在上面五種裡 | `application/octet-stream`     | `attachment; …`                       |

每一種都另外帶 `Content-Length`、`Cache-Control: private, no-store`、`X-Content-Type-Options: nosniff`；`{檔名}` 以百分比編碼。經公開入口時再加上 `security-headers` 的整組，每個標頭恰好一行。

- 會內嵌的只有 PDF。能執行程式的類型（例如 SVG、HTML）上傳不了，也不在名單裡。
- 沒有 `HEAD`，也沒有「只問狀態」的參數；怎麼先看狀態見[§打開一份 PDF](#打開一份-pdf)。

### 欄位遮蔽

| 欄位                         | 誰看不到 | 遮蔽後的值                |
| :--------------------------- | :------- | :------------------------ |
| 審核員那一組、其他版本的檔案 | 標記員   | `404`，和沒有那個檔案相同 |

測試集答案隔離：只給專案負責人放在標記員那一組的檔案；不讀資料集。檔名與內容不進 log。

### 錯誤

[§錯誤](#錯誤)。

## updateAnnotationGuidelineConfirmation

- **Method / Path**：`PUT /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-guideline-confirmation`
- **模組（tag）**：`task`
- **角色**：標記員，而且自己在那一次執行有資料；只記登入者自己的

記下「我讀過這一版說明」。重送結果相同：不多一筆，也不改第一次的時間。

### Request

`application/json`，不收其他欄位。

| 位置 | 欄位                   | 型別                            | 必填 | 驗證                                                                       |
| :--- | :--------------------- | :------------------------------ | :--- | :------------------------------------------------------------------------- |
| path | `taskId`、`actingRole` | 同 #1279                        | 是   | 不合法回 `404`                                                             |
| body | `runType`              | `"dry_run"` \| `"official_run"` | 是   | 不合法回 `422`                                                             |
| body | `guidelineId`          | string（UUID）                  | 是   | 彈窗顯示的那一版。不是 UUID 回 `422`；不是釘住的那一版回 `404`，什麼都不記 |

帳號與時間不收：帳號取自登入，時間由系統填。

```json
{
  "runType": "dry_run",
  "guidelineId": "7a1d9e44-3c0b-4f7e-9d52-b8e6f1c02a93"
}
```

### Response

`200`，`GuidelineConfirmationData`：

| 欄位                            | 型別    | nullable | 說明                                                                                                     |
| :------------------------------ | :------ | :------- | :------------------------------------------------------------------------------------------------------- |
| `guidelineConfirmationRequired` | boolean | 否       | 固定是 `false`，和外框同名，前端直接寫回外框的快取，見[§畫面怎麼處理每一種回應](#畫面怎麼處理每一種回應) |

```json
{ "guidelineConfirmationRequired": false }
```

本來就不必確認時（已經確認過、開關沒開、沒有任何說明）也是同一個 `200`，不記。

### 欄位遮蔽

無。只有自己的一個布林；沒有時間、帳號與版本號。測試集答案隔離：無，不讀也不寫資料集與題目。

沒有確認過的人仍然讀得到題目，之後送出標記也不因此被拒絕：這是進場時的提醒，不是授權。

### 錯誤

[§錯誤](#錯誤)。

## getTaskGuidelineAttachment

只改一件事：檔案不在儲存裡時，由 `500 INTERNAL_ERROR` 改成 `404 NOT_FOUND`，和不存在的版本、組別、序號逐字相同；儲存故障仍是 `500`。路徑、角色與成功時的標頭都不變，仍然一律 `attachment`。前端的下載連結在新分頁打開它，不判斷狀態，所以不必改。

## 一定不會出現的

| 內容                                                 | 怎麼證明                                                                                                      |
| :--------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ |
| 審核員那一組的文字、檔案、檔名與個數，或「有另一組」 | 04-02-S378：帶記號的審核員那一組，外框、每一個 `index`、`404` 與 log 都找不到；那一組有沒有東西，回應逐字相同 |
| 其他版本，或有沒有新版                               | 另存新版之後，外框與檔案逐字不變；舊版、新版與別的任務的 `guidelineId` 是同一個 `404`                         |
| 別人的確認                                           | 別人確認前後，自己的外框逐字不變                                                                              |
| 存放的位置、大小、上傳的人與時間                     | 單元測試鎖住欄位名單                                                                                          |
| 標準答案、切分、測試集的任何資訊                     | 只差受保護內容的兩個任務，兩個操作與外框逐字相同；全部端點的掃描找不到記號                                    |
| 說明內容、檔名與檔案內容出現在 log                   | 帶記號的內容與檔名，掃 log                                                                                    |

## 畫面怎麼處理每一種回應

| 回應                                      | 點檔案                                                                            | 進場彈窗裡的一份 Markdown                      | 按「我已閱讀，開始標記」                                           |
| :---------------------------------------- | :-------------------------------------------------------------------------------- | :--------------------------------------------- | :----------------------------------------------------------------- |
| `200`                                     | 打開預覽                                                                          | 接在說明內容後面                               | 彈窗關掉，外框的快取改成已確認，見下方                             |
| `404`，重讀外框也是 `404`                 | 失去角色：關掉預覽與彈窗，清掉快取，照 #1279 顯示「找不到這個任務」               | 同左                                           | 同左                                                               |
| `404`，外框是 `200` 而 `guidelineId` 換了 | 換成新的檔案清單                                                                  | 彈窗換成新的一版                               | 彈窗換成新的一版，寫「任務說明已經更新，請重新閱讀。」，要再按一次 |
| `404`，外框是 `200` 而且沒換              | 檔案真的不見了：規格 04-02 §右欄 第 10 條的那一句，下方是**讀檔案那一次**的追蹤碼 | 那一份的位置寫同一句與它的追蹤碼，**可以確認** | 說明還在，卻記不下來：當成沒有記下，留著彈窗                       |
| `403`                                     | 無權限的畫面                                                                      | 同左                                           | 同左                                                               |
| `401`                                     | 全站既有的做法                                                                    | 同左                                           | 同左                                                               |
| `422`、`5xx`、逾時、連不上                | 同一句；沒有收到回應就沒有追蹤碼那一行                                            | 那一份的位置寫載入失敗與「重試」，**不能確認** | 沒有記下，留著彈窗，可以再按                                       |

- 重讀外框每次只有一次。
- 點檔案失敗的通知經 `AW/workspace-notice.ts`（#1317）送出，在畫面上方置中。
- 讀檔案與確認都經既有的 `guardedRead` 的登入檢查；換了帳號時照全站的做法，結果不顯示。
- **追蹤碼不寫進句子**：有 `traceId` 時用全站共用的那一行（規格 07-01 Q26），沒有就沒有那一行。
- **記下確認之後**：先取消還沒回來的外框讀取（取消了就重送一次，不然等著那一次外框的重讀會一直等），再把同一個 `guidelineId` 的每一份外框快取（每一種語言）的 `guidelineConfirmationRequired` 都寫成 `false`。不然較早送出、較晚回來的回應，或換語言時的另一份快取，會讓彈窗又出現。
- **`mediaType` 是 `application/octet-stream` 的檔案**：不送請求，直接顯示「無法開啟「{檔名}」。標記可以照常進行。」；進場彈窗只在要列檔名時列出它。
- 檔案的快取鍵：任務、作用角色、`runType`、`guidelineId`、`index`。同一版不會變，讀過就不重讀；失去角色時和 #1279 的一起清掉。
- Markdown 超過 1 MB（1,048,576 位元組，看收到的大小）不排版，以純文字顯示全文。**排版套件載不進來，或那一份內容讓排版出錯，也是這樣**：檔案已經讀到了，所以仍然可以確認。

### 打開一份 PDF

內嵌框載入失敗時，頁面拿不到狀態碼與追蹤碼，所以先問一次：

1. 以同一個網址、同一個 operationId 發 `GET`，經唯一的 HTTP 出口 `frontend/src/api/mutator.ts`，用新的選項 `headersOnly`：收到 `200` 而且 `Content-Type` 是 `application/pdf` 時，立刻中止這個請求，不讀本文
2. 不是 `200` 就照上表處理，追蹤碼在錯誤的 envelope 裡
3. 是 `200`，而且 `navigator.pdfViewerEnabled` 是 `true`，才放內嵌框並把同一個網址交給它，由瀏覽器自己下載

**檔案不會下載兩次**：第一次在標頭到了就中止，已經在路上的一小段除外；後端發現連線斷了就停止讀檔並關檔。登入過期也在第 1 步由出口更新，內嵌框自己不會更新。兩步之間檔案剛好不見的話，內嵌框裡會是錯誤內容，關掉再點就回到第 2 步。

瀏覽器不能內嵌 PDF 時不走第 3 步，也不放框：沒有檢視器時一設 `src` 就自動下載。改成說明原因，並給一個帶 `download` 屬性的同源連結下載同一個網址。有框的時候，框下方也有同一個連結。
