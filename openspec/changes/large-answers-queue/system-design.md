# System Design

`TK/` 是 `backend/app/modules/task/`。名稱照本分支對過（#1478、#1229 在內；#1479 只有規劃）。

## 分層與類別

| 層      | 檔案                                                        | 異動 | 做什麼                                                                                                         |
| :------ | :---------------------------------------------------------- | :--- | :------------------------------------------------------------------------------------------------------------- |
| Service | `TK/service/item_places.py`                                 | 新增 | `ItemPlaces`、`ItemPlace`、`ReaderLeftError`；不認得哪一頁，#1258 直接用                                       |
| Service | `TK/service/review_list.py`                                 | 修改 | `item` 經 `ItemPlaces.take`；`MAX_CONCURRENT_ITEMS` 搬到 `item_places.py`                                      |
| Service | `TK/service/review_list_answers.py`                         | 修改 | `ReviewAnswerReader.item` 收一個可省略的 `checkpoint`，每一批之間叫一次；`page` 不收                           |
| Router  | `TK/router/review_list.py`、`TK/router/common.py`           | 修改 | 給 `still_wanted`；人走了回 `499`。常數由 `router/exports.py` 的 `_CLIENT_LEFT` 搬到 `common.py`，兩邊共用     |
| 錯誤    | `TK/errors.py`、`backend/app/i18n/{zh-TW,en}/messages.json` | 修改 | `TaskAnnotationAnswersBusyError`                                                                               |
| 組裝    | `backend/app/main.py`                                       | 修改 | `app.state.review_item_limiter`（`CapacityLimiter`）換成 `app.state.item_places`（`ItemPlaces`），每個行程一個 |

```mermaid
classDiagram
  class get_review_item {
    <<router>>
  }
  class ReviewListService {
    <<service>>
    +item(grant AccessGrant, run_type RunType, item_id str, still_wanted StillWanted) ReviewListItemData
  }
  class ItemPlaces {
    <<service，每個行程一個>>
    +wait_seconds float
    +total_seconds float
    +take(still_wanted StillWanted) AsyncContextManager~ItemPlace~
  }
  class ItemPlace {
    <<service，一次讀取一個>>
    +checkpoint() None
  }
  class ReviewAnswerReader {
    <<service>>
    +item(run_id, config, slots, shown, checkpoint) ItemAnswers
  }
  get_review_item --> ReviewListService
  ReviewListService --> ItemPlaces
  ItemPlaces --> ItemPlace
  ReviewListService --> ReviewAnswerReader
```

### `ItemPlaces`

- `take` 是 async context manager。進去時記下時間，以 `anyio.move_on_after(wait_seconds)` 等 `CapacityLimiter`；等不到丟 `TaskAnnotationAnswersBusyError`。等到之後先叫一次 `checkpoint`。離開時（正常、例外、取消）一定還位置
- `ItemPlace.checkpoint` 依序問兩件事：`still_wanted()` 是否，是就丟 `ReaderLeftError`；從進到 `take` 起過了 `total_seconds`，就丟 `TaskAnnotationAnswersBusyError`
- 預設 5 秒與 25 秒，由建構子收，測試用短的時間。時間用 `anyio.current_time`，不受系統時鐘調整影響
- **在哪裡叫**：拿到位置之後、每一批作答（1 MiB，或一份長的）解析之前、全部數完要查關係名稱之前。一批算到一半不打斷，所以最多晚一批的時間；瀏覽器等 30 秒，留了 5 秒
- **不用取消的方式打斷**：取消正在跑的資料庫句子會讓連線不能再用，執行緒裡的解析也取消不了
- **等的人不占連線**：和現在相同，`item` 在 `take` 之前 `rollback`，拿到位置才開快照。`ReaderLeftError` 與忙碌都離開快照，連線照常還回去
- `ReaderLeftError` 不是 `AppError`：沒有人收得到回應。router 接住它，回沒有內容的 `499`，不寫錯誤紀錄

`still_wanted` 由 router 給，內容是 `not await request.is_disconnected()`，和匯出下載同一種。

## 關鍵情境

### Scenario: 排不到時先說忙碌

```mermaid
sequenceDiagram
  participant Client
  participant Router as get_review_item
  participant Service as ReviewListService
  participant Places as ItemPlaces
  participant DB
  Client->>Router: GET …/review-items/{datasetItemId}
  Router->>Service: item(grant, run_type, item_id, still_wanted)
  Service->>DB: rollback（放掉連線）
  Service->>Places: take(still_wanted)
  alt 5 秒內輪不到
    Places-->>Client: 503 TASK_ANNOTATION_ANSWERS_BUSY
  else 輪到了，人已經走了
    Places-->>Router: ReaderLeftError，還位置
    Router-->>Client: 499，沒有內容
  else 輪到了
    Service->>DB: read_snapshot，逐批讀
    loop 每一批之間
      Service->>Places: checkpoint()
    end
    Service-->>Client: 200
  end
```

「離開的人讓出位置」走同一張圖：`checkpoint` 發現人走了，後面和第二個分支相同。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                               | 異動 | 摘要                                                                                                   |
| :----------------------------------------------- | :--- | :----------------------------------------------------------------------------------------------------- |
| 審核員清單「作答只有一個出口」那一條與它的檔案表 | 修改 | 一次只算一筆的位置在 `service/item_places.py`、`app.state.item_places`；等待與總時間的期限、讀的人離開 |

由實作的 task 改，規劃時不先改。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

`app/core/` 無異動。`ItemPlaces` 在任務模組內，下一個呼叫者是 #1258 的 `getTaskAnnotationResult`：

| 項目           | `ItemPlaces.take`                                                                                                                            |
| :------------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外歸哪一類   | `TaskAnnotationAnswersBusyError` 是使用者等一下就好的拒絕（`503`）；`ReaderLeftError` 沒有人收，router 要接；`still_wanted` 自己丟的原樣往上 |
| 同步或 async   | async；等待時不占執行緒與連線，前提是呼叫端先 `rollback`                                                                                     |
| 失敗後誰負責   | 平台不重試；畫面再送一次。位置由 context manager 還                                                                                          |
| 生命週期與邊界 | `ItemPlaces` 每個行程一個，放 `app.state`；`ItemPlace` 只在 `async with` 裡有效                                                              |

## 權限檢查點

不變：`getReviewItem` 仍由 `ReviewGrant` 只放審核員進來，在快照裡再確認一次。忙碌的回應先於查那一筆，所以不說那一筆存不存在、他有沒有單位、自己送出了沒。沒有任何答案、標準答案或測試集標記。

## 測試

兩種資料庫都跑：位置本身不碰資料庫，但「等的人不占連線」與「停下來之後連線還能用」兩種資料庫不同。

| 測試       | 層          | 驗什麼                                                                                                               |
| :--------- | :---------- | :------------------------------------------------------------------------------------------------------------------- |
| 三個同時讀 | integration | 第一個被擋在算的途中；第二、三個在期限內得到 `503`；放開之後再送都是 `200`、內容正確                                 |
| 讀的人離開 | integration | 排隊時離開：輪到時一句作答都沒有讀。算到一半離開：下一批之前停、位置還了、下一個人馬上輪到；之後同一個連線池照常能讀 |
| 總時間到了 | integration | 過了期限的 `checkpoint` 得到 `503`，位置還了                                                                         |
| 位置本身   | unit        | 先到先得、例外與取消都還位置、`still_wanted` 丟例外也還                                                              |
