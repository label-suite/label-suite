# System Design

`TK/` 是 `backend/app/modules/task/`。名稱 2026-12-31 對過 `origin/main`（`417a17961`）與 #1259 合併前的 `feat/leader-rulings`（`258fd523b`）。

- **沒有變**：`review_list_answers.py`、`router/review_list.py`、`router/exports.py`、`main.py` 的 `review_item_limiter`、`use-deferred-results.ts`。`review_list.py` 只有 `page` 多回 `run_id`，`item` 不變；`router/common.py` 與 `errors.py` 只多了別的名稱
- **`review_item_limiter` 仍只有 `getReviewItem` 用**。別的讀取要不要一起排隊見 `clarification.md` A10

## 分層與類別

| 層      | 檔案                                                        | 異動 | 做什麼                                                                                                           |
| :------ | :---------------------------------------------------------- | :--- | :--------------------------------------------------------------------------------------------------------------- |
| Service | `TK/service/item_places.py`                                 | 新增 | `ItemPlaces`、`ItemPlace`、`ReaderLeftError`；不認得哪一頁，#1258 直接用                                         |
| Service | `TK/service/review_item.py`                                 | 新增 | `ReviewItemReader`：由 `ReviewListService.item` 搬出「在快照裡讀一筆」的那一段，條件與順序不變                   |
| Service | `TK/service/review_list.py`                                 | 修改 | `item` 只剩：看識別碼、放掉自己的連線、把工作交給 `ItemPlaces.run`；`MAX_CONCURRENT_ITEMS` 搬到 `item_places.py` |
| Service | `TK/service/review_list_answers.py`                         | 修改 | `ReviewAnswerReader.item` 收一個可省略的 `check`，要下一份作答之前叫一次，兩輪都是；`page` 不收                  |
| Router  | `TK/router/review_list.py`、`TK/router/common.py`           | 修改 | 給 `still_wanted`；人走了回 `499`。常數由 `router/exports.py` 的 `_CLIENT_LEFT` 搬到 `common.py`，兩邊共用       |
| 錯誤    | `TK/errors.py`、`backend/app/i18n/{zh-TW,en}/messages.json` | 修改 | `TaskAnnotationAnswersBusyError`                                                                                 |
| 組裝    | `backend/app/main.py`                                       | 修改 | `app.state.review_item_limiter`（`CapacityLimiter`）換成 `app.state.item_places`（`ItemPlaces`），每個行程一個   |

```mermaid
classDiagram
  class get_review_item {
    <<router>>
  }
  class ReviewListService {
    <<service>>
    +item(grant, run_type, item_id, started, still_wanted) ReviewListItemData
  }
  class ItemPlaces {
    <<service，每個行程一個>>
    +run(work, started, still_wanted) T
    +close() None
  }
  class ItemPlace {
    <<service，一個工作一個>>
    +check() None
  }
  class ReviewItemReader {
    <<service，用工作自己的連線>>
    +read(grant, run_type, item_id, place ItemPlace) ReviewListItemData
  }
  class ReviewAnswerReader {
    <<service>>
    +item(run_id, config, slots, shown, check) ItemAnswers
  }
  get_review_item --> ReviewListService
  ReviewListService --> ItemPlaces
  ItemPlaces --> ItemPlace
  ReviewListService --> ReviewItemReader
  ReviewItemReader --> ReviewAnswerReader
```

### `ItemPlaces`

**請求和計算分成兩個 asyncio 工作。** 執行緒裡的解析取消不了，取消正在跑的資料庫句子又會讓收尾也要等，所以不讓請求等它們收尾：請求只看時間與人還在不在，到期就先回答；計算的那一個自己走到下一個檢查點停下，**名額由它拿著，到它真的結束才還**。

- `run(work, started, still_wanted)`：
  - 開一個工作：最多等 5 秒拿名額（`CapacityLimiter`，先到先得），拿到才叫 `work(place)`；等不到就是忙碌
  - 請求這一側每 0.5 秒看一次：工作做完了，回它的結果或例外；`still_wanted()` 是 `False`（人走了），叫工作停下、丟 `ReaderLeftError`；從 `started` 起滿 25 秒，叫工作停下、丟 `TaskAnnotationAnswersBusyError`。到期的那一次等待只等剩下的時間，不會多等 0.5 秒
  - 請求自己被取消時，同樣叫工作停下，取消照常往上
- `ItemPlace.check()`：被叫停了就丟內部的例外，工作離開快照、還名額。沒有 I/O
- **在哪裡看**：拿到名額之後；要下一份作答**之前**（一句最多一份長的，或 16 份短的），第一輪與回頭讀關係名稱的那一輪都是；數完、要查名稱之前。人走了之後不會再送出讀作答的句子
- **逾期後會怎樣**：還在算的那一步算完之前，名額還占著，別人等 5 秒得到忙碌；所以不會有兩筆同時在算。那一步卡多久名額就占多久，這是刻意的：放行第二筆會多用一份記憶體
- **工作用自己的連線**：拿到名額之後才由 `app.state.sessionmaker` 開，結束時自己關。請求的連線在 `run` 之前 `rollback` 放掉，所以等的人不占連線
- 請求已經回答之後，工作若自己出錯，只記一行錯誤的類別，不寫內容。`ItemPlaces` 留著進行中的工作的參考；關機時 `close()` 叫它們停下、等它們結束，再關資料庫引擎
- 預設 5、25、0.5 秒，由建構子收，測試用短的。時間用事件迴圈的時鐘
- `ReaderLeftError` 不是 `AppError`：沒有人收得到回應。router 接住它，回沒有內容的 `499`，不寫錯誤紀錄

`still_wanted` 由 router 給，內容是 `not await request.is_disconnected()`，和匯出下載同一種：**還在是 `True`，走了是 `False`**。

**承諾的是哪一段**：授權通過之後，在「從收到請求起 25 秒」剩下的時間內一定回答；`rollback` 自己卡住時例外。

- `started` 由 `get_review_item` 的第一個相依項目（`TK/router/common.py` 的 `RequestStart`，兩頁共用）記下，排在登入與授權之前。登入、授權與 `rollback` 花的時間都算在內；進到 `run` 時已經過期就直接回忙碌
- **這三步自己不會被打斷**。登入與授權是每個端點共用的，不為這一筆改。`rollback` 也不搬到計算的那個工作裡：它用的是請求的連線，請求先回答時會去關同一條連線，兩邊同時用會出錯
- 光是這三步就超過時，畫面等 30 秒後放棄，只有那一筆寫「這一筆還沒有讀到。」；那時還沒拿名額，不影響別人

## 關鍵情境

### Scenario: 排不到時先說忙碌

```mermaid
sequenceDiagram
  participant Client
  participant Router as get_review_item
  participant Service as ReviewListService
  participant Places as ItemPlaces
  participant Work as 計算的工作
  participant DB
  Client->>Router: GET …/review-items/{datasetItemId}
  Router->>Service: item(grant, run_type, item_id, started, still_wanted)
  Service->>DB: rollback（放掉請求的連線）
  Service->>Places: run(work, started, still_wanted)
  Places->>Work: 開始，等名額
  alt 5 秒內輪不到
    Work-->>Places: 忙碌
    Places-->>Client: 503 TASK_ANNOTATION_ANSWERS_BUSY
  else 做完了
    Work->>DB: 自己的連線，read_snapshot，check() 之後才要下一份
    Work-->>Places: 結果，還名額
    Places-->>Client: 200
  else 滿 25 秒
    Places->>Work: 停下
    Places-->>Client: 503 TASK_ANNOTATION_ANSWERS_BUSY
    Note over Work,DB: 這一步算完才停、才還名額
  else 人走了
    Places->>Work: 停下
    Places-->>Router: ReaderLeftError
    Router-->>Client: 499，沒有內容
  end
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                               | 異動 | 摘要                                                                                                                     |
| :----------------------------------------------- | :--- | :----------------------------------------------------------------------------------------------------------------------- |
| 審核員清單「作答只有一個出口」那一條與它的檔案表 | 修改 | 一次只算一筆的位置在 `service/item_places.py`、`app.state.item_places`；等待與總時間的期限、讀的人離開、計算是另一個工作 |

由實作的 task 改，規劃時不先改。

## 資料模型異動

本次無資料模型異動，也沒有 migration；最後一個仍是 #1259 的 `e4c8b1f7a92d`。

## 給使用者的介面說明

`app/core/` 無異動。`ItemPlaces` 在任務模組內，下一個呼叫者是 #1258 的 `getTaskAnnotationResult`：

| 項目           | `ItemPlaces.run`                                                                                                                                       |
| :------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外歸哪一類   | `TaskAnnotationAnswersBusyError` 是使用者等一下就好的拒絕（`503`）；`ReaderLeftError` 沒有人收，router 要接；`work` 與 `still_wanted` 自己丟的原樣往上 |
| 同步或 async   | async；`work` 在另一個工作裡跑，要自己開連線，並在每一段之前叫 `place.check()`                                                                         |
| 失敗後誰負責   | 平台不重試；畫面再送一次。名額由工作還                                                                                                                 |
| 生命週期與邊界 | `ItemPlaces` 每個行程一個，放 `app.state`，關機時 `close()`；`ItemPlace` 只在 `work` 裡有效                                                            |

## 權限檢查點

不變：`getReviewItem` 仍由 `ReviewGrant` 只放審核員進來，在快照裡再確認一次。忙碌的回應先於查那一筆，所以不說那一筆存不存在、他有沒有單位、自己送出了沒。沒有任何答案、標準答案或測試集標記。

## 測試

標「兩種」的在 SQLite 與 PostgreSQL 都跑，因為停在一句資料庫查詢裡的收尾兩邊不同。

| 測試                     | 層                  | 驗什麼                                                                                                                                                                                                     |
| :----------------------- | :------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 三個同時讀               | integration，兩種   | 第一個被擋在算的途中；第二、三個得到 `503`；放開之後再送都是 `200`、內容正確；等的時候沒有多占連線                                                                                                         |
| 授權之後每一段各卡住一次 | integration，兩種   | 刻意卡住：等名額、快照裡的第一句、讀一份作答的句子、執行緒裡的解析、數關係、第二輪讀名稱。每一種請求都在剩下的時間內得到 `503`；卡住時再來一個得到忙碌、沒有開始算；放開之後名額恰好還一次，下一個是 `200` |
| 授權花掉的時間           | integration         | 授權慢但沒過期：剩多少就等多少；已經過期：馬上 `503`，一句作答都沒有讀                                                                                                                                     |
| 真的取消                 | integration，兩種   | 工作拿著名額，分別停在執行緒與一句資料庫查詢時：(1) 取消請求的那一個；(2) 直接取消計算的那一個。兩種都沒有第二筆同時在算、名額恰好還一次、下一個請求與清單正常                                             |
| 人還在與人走了           | unit 與 integration | `still_wanted` 是 `True` 時照常做完；是 `False` 時 `499`；在第一輪與第二輪各離開一次，數讀作答的句子：離開之後一句都沒有再送                                                                               |
| 名額本身                 | unit                | 先到先得、`work` 丟例外、`still_wanted` 丟例外、`close()` 等到工作結束                                                                                                                                     |
