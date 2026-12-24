# API Contract

本 change 只有一個端點：下載一筆匯出的原檔。開始匯出與讀記錄表的端點屬於 #1260。撤銷是每次下載時的判斷，沒有端點。2026-12-24 依規格 03-03 §匯出 第 48 到 59 條修訂。

## 端點總覽

| Method | Path                                                  | operationId         | 模組（tag） | 角色                                   | 異動 |
| :----- | :---------------------------------------------------- | :------------------ | :---------- | :------------------------------------- | :--- |
| `GET`  | `/api/v1/tasks/{taskId}/task-export-files/{exportId}` | `getTaskExportFile` | `task`      | 專案負責人，而且「匯出資料」目前是開的 | 新增 |

沒有破壞性變更。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/error-codes.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                      | 異動 | 摘要                                                                                  |
| :--------------------------- | :---------------------- | :--- | :------------------------------------------------------------------------------------ |
| `error-codes.mdx`            | §匯出檔的下載（規劃中） | 新增 | 八個 `TASK_EXPORT_*`，都是 `409`，附兩種語言的訊息                                    |
| `endpoint-authorization.mdx` | §規劃中的匯出檔下載     | 新增 | `getTaskExportFile` 一列，對到「03 匯出標記結果」，沒有超出上限；寫明已封存任務的例外 |
| 兩份                         | §決策紀錄               | 新增 | 各一列                                                                                |

## getTaskExportFile

- **Method / Path**：`GET /api/v1/tasks/{taskId}/task-export-files/{exportId}`
- **模組（tag）**：`task`
- **角色**：在這個任務有生效的專案負責人角色，權限鍵 `dataset.export`（任務層，固定只有專案負責人能開）。下載的人不必是當初匯出的人；系統角色不算任務角色
- **CSRF**：不需要，`GET` 不改業務資料。每次成功會多一筆稽核

### Request

| 位置   | 欄位              | 型別          | 必填 | 驗證                                                      |
| :----- | :---------------- | :------------ | :--- | :-------------------------------------------------------- |
| path   | `taskId`          | string (uuid) | 是   | 格式不對回 `404`                                          |
| path   | `exportId`        | string        | 是   | 授權之後才轉成 UUID；格式不對回 `404`，和不存在的記錄相同 |
| header | `Accept-Language` | string        | 否   | 只影響錯誤的 `message`，見 api-agent-rules A8             |

沒有 query 與 body。沒有宣告的 query 參數會被忽略，不影響結果：下載不套用畫面上的篩選。不支援 `Range`，帶了也回整個檔案。

### Response

`200`，body 是**檔案本身，不包 envelope**。理由：檔案與串流是 A1 的明文例外；包起來就不是當初那個檔案，也得把整個檔案放進記憶體。

| 標頭                                   | 值                                                 | 說明                                                                                                       |
| :------------------------------------- | :------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| `Content-Type`                         | `application/octet-stream`                         | OpenAPI 宣告成 `string`／`binary`，產生的前端程式會當成檔案                                                |
| `Content-Disposition`                  | `attachment; filename*=UTF-8''<original_filename>` | 匯出當時的檔名，由 #1260 決定；平台只保證字元是英數字、`.`、`_`、`-`。檔名不放姓名與 Email 是 #1260 的義務 |
| `Content-Length`                       | 檔案的位元組數                                     | 最大 `1073741824`。收到的比它少就是沒收完，瀏覽器會當成失敗                                                |
| `Cache-Control`                        | `private, no-store`                                | 不留在任何快取，下一次按會重新檢查                                                                         |
| `X-Content-Type-Options`               | `nosniff`                                          | —                                                                                                          |
| `Content-Language`、`X-Correlation-ID` | 照全站的規則                                       | —                                                                                                          |

```http
HTTP/1.1 200 OK
Content-Type: application/octet-stream
Content-Disposition: attachment; filename*=UTF-8''T-001-json-2026-12-23-08-30-00.json
Content-Length: 48213
Cache-Control: private, no-store
X-Content-Type-Options: nosniff
```

第一個位元組要等整個檔案核對完：1 GB 約 1 秒，四個人同時下載時約 5 秒。

同時最多核對兩個檔案，其他的排隊，沒有另外的錯誤碼。等超過 60 秒時由 Nginx 結束，回的是 Nginx 自己的 `504` 頁面，**不是** envelope；使用者可以再按一次。排隊中離開的請求不會核對，也不留稽核。

### 欄位遮蔽

| 欄位 | 誰看不到                                                                                     | 遮蔽後的值 |
| :--- | :------------------------------------------------------------------------------------------- | :--------- |
| 無   | 檔案不依角色改變。儲存位置、物件鍵、摘要、條件快照與請求摘要對任何人都不回，成功與拒絕都一樣 | —          |

**測試集答案隔離**：無。只有標記員角色的人在第 3 步就得到 `403`，拿不到檔案。兼任標記員的專案負責人拿得到，所以檔案本身不得含標準答案、資料切分與測試集標記，由 #1260 保證；底座不解讀內容。拒絕的回應、紀錄檔與稽核都不提這些。

### 角色 × 狀態 × 結果

檢查由左到右、由上到下；上面的先成立就停，不說下面的狀況。

| 誰                                                                                                 | 這筆匯出                                                           | 結果                                                                                                   |
| :------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| 沒有登入、登入失效、帳號停用                                                                       | 任何                                                               | `401 AUTH_REQUIRED`                                                                                    |
| **任務已封存**，成員資格仍是啟用中的專案負責人；「匯出資料」被關掉，或矩陣沒有那一格               | 任何，含不存在                                                     | `403 PERMISSION_DENIED`                                                                                |
| 同上的人；「匯出資料」開著                                                                         | 屬於這個任務、沒有滿一年，不管狀態                                 | `409 TASK_EXPORT_REVOKED`                                                                              |
| 同上的人；「匯出資料」開著                                                                         | 不存在、屬於別的任務、滿一年、格式不對                             | `404 NOT_FOUND`                                                                                        |
| 其他在這個任務沒有生效的角色的人（系統管理員、停用或移除的成員，以及已封存任務裡的審核員與標記員） | 任何，含不存在                                                     | `404 NOT_FOUND`，和任務不存在相同                                                                      |
| 只有審核員或標記員角色                                                                             | 任何，含不存在                                                     | `403 PERMISSION_DENIED`                                                                                |
| 專案負責人，「匯出資料」被關掉（含當初匯出的人）                                                   | 任何，含不存在                                                     | `403 PERMISSION_DENIED`                                                                                |
| 專案負責人，「匯出資料」開著                                                                       | 不存在、屬於別的任務、滿一年、格式不對                             | `404 NOT_FOUND`                                                                                        |
| 同上                                                                                               | **被撤銷**：匯出人在這個任務已沒有生效中的專案負責人角色           | `409 TASK_EXPORT_REVOKED`，不管是否也到期、失敗或處理中                                                |
| 同上                                                                                               | 來源已刪除                                                         | `409 TASK_EXPORT_SOURCE_DELETED`                                                                       |
| 同上                                                                                               | 滿 30 日，不管檔案清掉了沒有                                       | `409 TASK_EXPORT_EXPIRED`                                                                              |
| 同上                                                                                               | 處理中，未滿一小時                                                 | `409 TASK_EXPORT_NOT_READY`                                                                            |
| 同上                                                                                               | 因為超過 1 GB 而失敗                                               | `409 TASK_EXPORT_TOO_LARGE`                                                                            |
| 同上                                                                                               | 其他原因失敗，或處理中滿一小時                                     | `409 TASK_EXPORT_FAILED`                                                                               |
| 同上                                                                                               | 可下載，但檔案不見或和當初不同；儲存本身正常                       | `409 TASK_EXPORT_DAMAGED`                                                                              |
| 同上                                                                                               | 可下載，但儲存不能用（根目錄不見或不安全、讀取錯誤），或稽核寫不成 | `500 INTERNAL_ERROR`，什麼都沒交付，記錄不變，可以再試                                                 |
| 同上，不必是當初匯出的人                                                                           | 可下載，而且匯出人自己仍是專案負責人                               | `200`，原檔                                                                                            |
| 排隊或核對期間登出、帳號停用、失去角色，或「匯出資料」被關掉                                       | 任何，含檔案不見、到期、被撤銷                                     | 依序 `401 AUTH_REQUIRED`、`404 NOT_FOUND`、`403 PERMISSION_DENIED`，先於任何 `409`；沒有交付、沒有稽核 |
| 已經開始收檔案的人                                                                                 | 途中到期、被撤銷、被清理，或失去權限                               | 收完那一次；下一次照上面                                                                               |

- **被撤銷在每一次下載時算**，不存記號：匯出人恢復成專案負責人之後，同一筆又能下載，直到到期。匯出人的平台帳號被停用或刪除不算撤銷。
- 交付第一個位元組之前，登入、角色、權限與記錄的狀態全部再檢查一次。排隊或核對時到期或被撤銷，回對應的 `409`，不交付。
- 檔案損壞時也先再檢查一次，失去權限的人不會知道檔案壞了。
- 滿一年的界線一到就不再出現，2 月 29 日當天也不會倒退。
- 「不存在」和「看不到」的 `404` 除了追蹤編號與時間，逐字相同。
- 被拒絕不留下任何改變；檔案驗證未通過也不改記錄。

### 錯誤

| HTTP | `code`                       | 觸發條件                                                                       | 訊息（`en`）                                                                                                     | 訊息（`zh-TW`）                                                   |
| :--- | :--------------------------- | :----------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------- |
| 401  | `AUTH_REQUIRED`              | 未登入，或登入狀態已失效；含排隊期間才失效的                                   | `Please sign in first.`                                                                                          | 既有                                                              |
| 403  | `PERMISSION_DENIED`          | 有任務角色，但「匯出資料」沒有開；含排隊期間才關掉的，與已封存任務的專案負責人 | `You do not have permission to perform this action.`                                                             | 既有                                                              |
| 404  | `NOT_FOUND`                  | 見上表                                                                         | `The requested resource was not found.`                                                                          | 既有                                                              |
| 409  | `TASK_EXPORT_REVOKED`        | 匯出人已沒有生效中的專案負責人角色，或任務已封存而下載的人有權限（見上表）     | `This export has been revoked and cannot be downloaded`                                                          | 這筆匯出已被撤銷，無法下載                                        |
| 409  | `TASK_EXPORT_SOURCE_DELETED` | 來源已刪除                                                                     | `The source data of this export has been deleted, so it cannot be downloaded`                                    | 這筆匯出的來源資料已刪除，無法下載                                |
| 409  | `TASK_EXPORT_EXPIRED`        | 匯出時間起滿 30 個 24 小時；剛好滿就算                                         | `The file is past its 30-day retention period and cannot be downloaded. Please export again`                     | 檔案已超過 30 日保存期限，無法下載，請重新匯出                    |
| 409  | `TASK_EXPORT_NOT_READY`      | 還在處理中                                                                     | `The file is still being prepared and cannot be downloaded yet`                                                  | 檔案還在處理中，目前無法下載                                      |
| 409  | `TASK_EXPORT_TOO_LARGE`      | 因為超過 1 GB 而沒有做成                                                       | `The export is over 1 GB, so no file was created. Select fewer rounds or narrow the filters, then export again.` | 匯出檔超過 1 GB，沒有產生檔案。請減少回合或縮小篩選範圍後再匯出。 |
| 409  | `TASK_EXPORT_FAILED`         | 沒有做成（含存檔失敗），或處理滿一小時                                         | `This export did not finish, so it cannot be downloaded. Please export again`                                    | 這筆匯出沒有完成，無法下載，請重新匯出                            |
| 409  | `TASK_EXPORT_DAMAGED`        | 儲存正常，但檔案不見，或大小、摘要不同；不說是哪一種                           | `The file did not pass verification and cannot be downloaded. Please export again`                               | 檔案驗證未通過，無法下載，請重新匯出                              |
| 500  | `INTERNAL_ERROR`             | 儲存不能用，或資料庫故障；不說是哪一種                                         | `Something went wrong. Please try again later.`                                                                  | 既有                                                              |

- 這個端點不會回 `400` 與 `422`：沒有 body，`taskId` 與 `exportId` 格式不對一律 `404`。`405`、`406` 照全站的規則。
- `openapi.json` 仍替它列出 `422`。FastAPI 替每一個有路徑參數的操作自動加上，全站都一樣；只拿掉這一個要改共用的 `app/core/openapi.py`，所以照留。使用方不必處理它。
- 句子逐字照規格 03-03 §匯出 第 49、54、55、59 條；規格沒有逐字的三句（到期、來源已刪除、驗證未通過）照原型 `task-detail.html` 的下載說明，和 #1260 G10 相同。
- 規格第 49 條的「你目前沒有這個任務的匯出權限，無法下載」對到 `PERMISSION_DENIED`。這個碼的訊息全站共用，不改；由 #1260 在前端依錯誤碼顯示。

```json
{
  "success": false,
  "code": "TASK_EXPORT_EXPIRED",
  "message": "The file is past its 30-day retention period and cannot be downloaded. Please export again",
  "data": null,
  "timestamp": "2027-01-22T08:30:00Z",
  "traceId": "6f1c2b7e-6a55-4a39-9c1f-0f6f4c0f1a11"
}
```

## 留給 #1260 端點的錯誤

`TaskExportService.begin` 會丟這一個，本單沒有端點會回它。碼與訊息先定在這裡，#1260 開始匯出的端點直接用。

| HTTP | `code`                 | 觸發條件                                           | 訊息（`en`）                                                                                       | 訊息（`zh-TW`）                                                |
| :--- | :--------------------- | :------------------------------------------------- | :------------------------------------------------------------------------------------------------- | :------------------------------------------------------------- |
| 409  | `TASK_EXPORT_CONFLICT` | 同一個任務、同一個人、同一個重試鍵，這次的內容不同 | `This request doesn't match the one sent earlier, so nothing was exported again. Reload to check.` | 這次送出的內容和先前的不同，沒有再匯出一次。請重新載入後確認。 |

## 前端受影響處

本單只重產 `frontend/src/api/generated/`，沒有畫面使用它。#1260 使用之前要做兩件事，都在 `frontend/src/api/mutator.ts`：

- 目前只接受圖片的檔案回應，要放行 `application/octet-stream`。
- 預設 15 秒逾時含收完整個檔案，下載要給自己的時間。

讓瀏覽器直接開這個網址雖然不必改前端程式，但登入剛好過期或被拒絕時，使用者會看到一頁 JSON，不要用。
