# API Contract

沒有新的端點，沒有 BREAKING。`listAnnotationItems`（#773）多兩個參數、一列多三個欄位；這裡**只寫不同的地方**，其他在 `annotation-list-shell/api-contract.md`。設計與理由見 `system-design.md`，畫面見 `ui-design.md`。

## 端點總覽

| Method | Path                                                                | operationId           | 模組（tag） | 角色                 | 異動                                                                      |
| :----- | :------------------------------------------------------------------ | :-------------------- | :---------- | :------------------- | :------------------------------------------------------------------------ |
| GET    | `/api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-items` | `listAnnotationItems` | `task`      | 不變：標記員、審核員 | 多 `search`、`timeZone`；一列多 `summary`、`lastAction`、`lastActivityAt` |

`getAnnotationTask` 不變：筆數與完成率不隨篩選與搜尋變。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                                  | 異動 | 摘要                                              |
| :--------------------------- | :---------------------------------- | :--- | :------------------------------------------------ |
| `endpoint-authorization.mdx` | §標記清單的搜尋與處理狀況（規劃中） | 新增 | 多給什麼、遮蔽什麼；角色與 PRD 的格不變；答案：無 |
| `endpoint-authorization.mdx` | §決策紀錄                           | 新增 | 一列，標為規劃                                    |

沒有新的錯誤碼，也沒有新的端點會回既有的碼，所以 `error-codes.mdx` 不改。

## listAnnotationItems

- **Method / Path**：`GET /api/v1/tasks/{taskId}/acting-roles/{actingRole}/annotation-items`
- **模組（tag）**：`task`
- **角色**：不變

語言照 [api-agent-rules A8](../../../docs/development/rules/api-agent-rules.mdx#a8-i18n-的兩層分工)。摘要的「N 筆資料」與狀態的搜尋依 `Accept-Language`，所以**這個端點開始帶 `Vary: Accept-Language`**，前端的快取鍵要加語言。

### Request

其他參數不變。

| 位置  | 欄位       | 型別   | 必填               | 驗證                                                                                    |
| :---- | :--------- | :----- | :----------------- | :-------------------------------------------------------------------------------------- |
| query | `search`   | string | 否                 | 先去掉前後空白，再算至多 200 個字元（Unicode 碼位），超過 `422`。去掉之後是空的等於沒有 |
| query | `timeZone` | string | 有 `search` 時必填 | IANA 名稱，例如 `Asia/Taipei`；至多 64 個字元。不認得的 `422`。沒有 `search` 時忽略     |

- `search` 與 `status` 都要符合；順序不變
- 比對自己那一份的**全部**，不只這一頁。比對什麼照規格 04-01 第 17 到 21 條：編號（完整的 `id` 或列號）、完成狀態在目前語言的字、完成時間在 `timeZone` 裡的 `YYYY-MM-DD HH:mm`、摘要的全文、每一個用途是輸入的欄位，與指定成清單標題的那個背景欄位
- 英文字母不分大小寫，其餘照字面；`%`、`_`、`*` 沒有特別的意思

### Response

`total` 是篩選與搜尋之後自己的筆數。一列多三個欄位：

| 欄位             | 型別                     | nullable | 說明                                                                                                                                                                                                 |
| :--------------- | :----------------------- | :------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `summary`        | string                   | 否       | 文本摘要，最多 1,000 個字元（Unicode 碼位），超過時截斷加「…」。對話串有發言者時是「〈發言者〉：〈文字〉」（英文 `{speaker}: {text}`）。產不出文字時就是 `sampleId` 的值，不說明。純文字，沒有清理過 |
| `lastAction`     | string                   | 是       | 他自己最後一個動作。標記員只會是 `draft_saved` 或 `submitted`；型別是字串，因為審核員的清單會有別的，畫面對不認得的值照原樣顯示                                                                      |
| `lastActivityAt` | string（date-time，UTC） | 是       | 那個動作的時間。和 `lastAction` 一起有或一起是 `null`                                                                                                                                                |

`submittedAt` 是第一次送出，改過再送時不變；`lastActivityAt` 會變。

```json
{
  "items": [
    {
      "datasetItemId": "1d7b0f3e-6a52-4c1d-8e0f-52b9f7c4a610",
      "sampleId": "ASP-012",
      "status": "submitted",
      "submittedAt": "2026-12-22T02:00:00.000Z",
      "summary": "湯頭很濃，但等了四十分鐘。",
      "lastAction": "submitted",
      "lastActivityAt": "2026-12-23T01:00:00.000Z"
    },
    {
      "datasetItemId": "c25f8d90-3b1e-47a6-9d04-e6f2a81b7c35",
      "sampleId": "ASP-003",
      "status": "pending",
      "submittedAt": null,
      "summary": "5 筆資料",
      "lastAction": null,
      "lastActivityAt": null
    }
  ],
  "total": 2,
  "limit": 20,
  "offset": 0,
  "hasMore": false,
  "totalPages": 1,
  "nextOffset": null
}
```

找不到時是既有的空的一頁，`200`。

### 欄位遮蔽

| 欄位                                                     | 誰看不到 | 遮蔽後的值                                                            |
| :------------------------------------------------------- | :------- | :-------------------------------------------------------------------- |
| 用途是輸出、沒有用途、受保護的欄位（**答案**），名稱與值 | 每個人   | 不當摘要，也搜不到；和搜尋不存在的詞逐字相同                          |
| 沒有拿來當標題的背景欄位                                 | 標記員   | 搜不到，不說明                                                        |
| 受保護或不是每一筆都有的 `id`                            | 每個人   | 編號與摘要都是列號；搜它的值找不到                                    |
| 摘要取自哪一欄、搜尋是在哪一欄找到的                     | 每個人   | 不在回應裡                                                            |
| 被審核、被修正、已定稿，以及別人的動作                   | 標記員   | `lastAction`、`lastActivityAt` 只算他自己的；揭露前後與正式標記都一樣 |
| 累計耗時                                                 | 標記員   | 不在回應裡                                                            |

測試集答案隔離：搜尋、篩選、筆數、順序、錯誤與花的時間都不隨答案或切分變。只差那兩樣的兩份資料集，每一個回應逐字相同。

### 錯誤

不變。`422` 另含 `search` 太長、`timeZone` 不合格或漏帶；`errors` 只指出參數，不帶送來的值。

`500 INTERNAL_ERROR` 另含一種資料壞掉的情況：這一次執行的搜尋文字不齊。不會改成少回幾筆。

## 畫面怎麼處理

| 情況                                      | 畫面                                    |
| :---------------------------------------- | :-------------------------------------- |
| 網址的搜尋字串去掉前後空白後超過 200 個字 | 不送出，當作沒有搜尋（規格 04-01-S224） |
| 改了搜尋或狀態                            | `offset` 回 0                           |
| 裝置讀不到時區                            | 送 `UTC`，畫面上的時間也用同一個        |
