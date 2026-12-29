# Proposal

## Why

審核員打開標記清單，現在只看到「目前尚無資料。」：他有哪些審核單位、哪一個還沒審、標記員彼此差多少，都要進工作區一個一個翻。指派、單位狀態、工作區與歷程都已經有了（#1327、#1228、#774），這一頁是審核員開始工作的地方，補上之後才挑得到要審的那一個。

## What Changes

- 審核員的清單一列是一個審核單位，有九欄、分組與分頁；兩種標記階段是同一張清單
- 清單列出「我的」單位，和工作區左欄用同一份條件
- 審核狀態的篩選與搜尋；搜尋另外比對標記員姓名與狀態的註記，不比對答案
- 每一列看得到那位標記員的標記結果（評分依偏差著色）、那一筆樣本的標記分布統計、最後動作、時間與累計耗時
- 每一列一顆「編輯」或「仲裁」，去同一個工作區網址
- 自己還沒送出標記的那幾筆留在清單裡，但答案、統計與耗時都不提供，按鈕停用並說明原因
- 標記分布統計成為任務模組裡一份共用的算法，任務詳情的「標記結果」（#1258）用同一份
- 沒有破壞性變更：既有的端點不變

不做：任務資訊卡的審核員摘要、尚未送出的說明列、「快速審核」的推導（#1479）；工作區、操作紀錄與儀表板。

## Capabilities

### New Capabilities

- `review-unit-list`: 審核員在標記清單上看到哪些審核單位、每一列有什麼、怎麼篩選與搜尋、哪些內容要等他送出自己的標記才給

### Modified Capabilities

- `annotation-list`: 拿掉「審核員在審核清單上線前看到的」；篩選列兩種角色都有；摘要的最小寬度依角色
- `annotation-list-search`: 審核員的清單改由自己的讀取搜尋
- `annotation-list-access`: 測試集看不出來的比對涵蓋審核員的清單
- `backend-code-boundaries`: 審核清單讀作答只有一個出口

## Impact

- 後端：`backend/app/modules/task/` 新增一組 router、schema、service、repository 與四個純函式；修改 `reviewer_share.py`、`search_texts.py`、`search_rules.py`、`review_viewer.py`。沒有 migration
- 前端：`frontend/src/features/annotation/annotation-list/`；共用層只有 `frontend/src/lib/annotation-address.ts`（審核員的三個狀態），`components/` 與 `app/` 的程式不改
- API：新增 `listReviewUnits`、`getReviewItem`
- 依賴：#1228 要先合併

## 引用的需求來源

- 規格 04-01 §審核員視圖的清單（第 1–33、55–74、89–91、94 條）、§篩選與搜尋、§處理狀況、§文本摘要的截斷與展開、§分頁、§空的與找不到、§不同螢幕寬度的呈現、§卡控機制、§邊界情況；§已確認決議 Q14–Q16、Q28、Q30、Q32、Q47–Q49、Q54、Q56、Q57、Q59、Q60、Q63、Q64–Q68
- 規格 04-02 §審核員的導覽單位、§審核員視角的左欄 第 17 條、Q89、Q111
- 規格 03-03 §標記結果 第 14–19 條；規格 05-03 §誰讀得到什麼；PRD §權限矩陣；`AGENTS.md` Hard Rule 5、6
- 待決問題：`system-analysis.md` 第 1、2 題（#1477 的留言）
