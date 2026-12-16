# API Contract

本次無 API 變更：沒有新增或修改端點、欄位、錯誤碼、權限或遮蔽規則，沒有 BREAKING。`backend/openapi.json` 與前端的 generated client 都不需重新產生。

變動只在前端：網址由記 `offset` 改記 `page`（使用者管理）並把 `page`↔`offset` 的換算收進共用處理點。送出的請求仍是 `limit`／`offset`（api-agent-rules A3），下表記錄本次受影響的既有操作與它們收到的衍生參數。

## 端點總覽

| Method | Path            | operationId | 模組（tag） | 角色 | 異動                                                                                                    |
| :----- | :-------------- | :---------- | :---------- | :--- | :------------------------------------------------------------------------------------------------------ |
| GET    | `/api/v1/tasks` | `listTasks` | `task`      | 不變 | 無（呼叫端改由共用處理點衍生 `limit`／`offset`）                                                        |
| GET    | `/api/v1/users` | `listUsers` | `account`   | 不變 | 無（呼叫端改由共用處理點衍生 `limit`／`offset`；使用者管理的網址由 `offset` 改 `page`，不影響請求形狀） |

### 衍生參數對照

| 網址（前端）                                | 請求（送給 API）              | 換算位置                                        |
| :------------------------------------------ | :---------------------------- | :---------------------------------------------- |
| `limit`（20／50／100，預設 20，預設值省略） | `limit`，值相同               | 共用處理點 `toApiRange`                         |
| `page`（1 起算，第 1 頁省略）               | `offset = (page - 1) * limit` | 共用處理點 `toApiRange`；頁面與查詢 hook 不自寫 |

- `listTasks`、`listUsers` 的 `limit` 上限、`offset` 下限、排序穩定性、空頁與 `total_pages` 等分頁契約不變，仍以 `backend/openapi.json` 與 A3 為準。
- 網址無效或超出的頁次由前端整理後才送請求，所以 API 不會因此多出 422；若頁次超出總頁數，API 照舊回空 `items` 與正確的 `total`／`total_pages`，由前端決定怎麼修正。

## 常駐文件異動

本次無常駐文件異動（`error-codes.mdx`、`endpoint-authorization.mdx` 都不動）。

## 錯誤

無新增或變更。

## 欄位遮蔽與測試集答案隔離

無變更；`listTasks`、`listUsers` 的回應欄位、各角色遮蔽與「測試集答案隔離：無」維持現狀。
