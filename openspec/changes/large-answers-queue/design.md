# Design

## Context

為什麼做見 `proposal.md`；做法見 `system-design.md`（sd）與 `ui-design.md`（ui）。`getReviewItem` 現在以 `CapacityLimiter` 一次算一筆，等待沒有期限，前端把補讀的任何失敗當成清單失敗。

## Goals / Non-Goals

**Goals:** 平台一定比瀏覽器先回答；一筆讀不到只影響那一筆；#1258 不必改這些檔案就能用。

**Non-Goals:** 一次算好幾筆、快取算好的結果、改統計的算法、清單本身的讀取。

## Decisions

### D1 一個期限，排隊算在內

sd §`ItemPlaces`。排隊 5 秒、共 25 秒；一筆自己的上限是 20 秒（#1478 量過），加起來剛好，瀏覽器的 30 秒留 5 秒給來回。

- **放棄**：把瀏覽器等的時間加長。隊伍多長就要等多久，沒有一個數字夠用
- **代價**：很擠的時候，排在後面的人會看到忙碌，要靠再試輪到

### D2 請求與計算是兩個工作，到期先回答

sd §`ItemPlaces`、`clarification.md` A6。計算的工作拿著名額與自己的連線，做完手上那一步才停。

- **放棄**：用 `asyncio.timeout` 包住整個讀取。到期時取消會打在資料庫的句子或執行緒上，兩者的收尾都要等，請求仍然可能超過期限；要另外處理 `rollback` 被卡住的情況
- **放棄**：只在每一批之間看時間。卡在一步裡就保證不了
- **代價**：多一個工作與它自己的連線；到期之後名額可能再占著一會兒，那時別人得到忙碌。關機要等進行中的那一筆停下

### D3 前端共用「再試」與兩種字，不共用 hook

ui §給兩頁共用的前端、`clarification.md` A7。`readWhenFree` 是一般的函式，包在 `useQuery` 的 `queryFn` 裡；`signal` 中止就停。6 次之後的拒絕由 hook 記成「沒讀到」，記錄跟著那一次清單的回應編號，清單重讀就清掉。TanStack Query 自己的重試在 `frontend/src/app/query-client.ts` 已經全站關著。

- **放棄**：讓 TanStack Query 的 `retry` 做。中間要告訴畫面「忙碌」，而且只有這一個碼要再試

### D4 位置放任務模組，不放 `app/core/`

用的人只有任務模組的兩個讀取。匯出下載也有一個自己的 limiter，但它沒有期限也不必有，這次不動它。

## 共用層

- 前端：`frontend/src/lib/busy-retry.ts`、`frontend/src/components/large-answer/`、`common.json`
- 後端 `app/core/` 不改；`backend/app/main.py` 換一個 `app.state` 的欄位
- 契約檔：`backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json`、`frontend/src/api/generated/`

所以不和其他產品程式單平行做。

## Risks / Trade-offs

- **代理沒有把「離開」傳到後端** → 平台會算到期限為止才停；用真的 Nginx 與 uvicorn 在量測裡驗一次
- **一直忙碌** → 6 次後給「重試」，每一次都只排 5 秒，隊伍不會愈排愈長
- **#1259 合併後的程式和這裡寫的不同** → 1.1 先核對，不同就停下
- **晚到的回應蓋掉新的清單**（#1259 學到的） → 記錄跟著清單那一次的回應、只有一處清（ui §畫面狀態），2.1 各有一則測試
- **列例外項的端點一次讀整頁的答案** → 不在本單，見 `clarification.md` A10

## Migration Plan

沒有 migration。前後端一起換；舊前端配新後端時，忙碌會照舊被當成清單讀取失敗，和現在相同，重新整理就好。回滾是一起換回。
