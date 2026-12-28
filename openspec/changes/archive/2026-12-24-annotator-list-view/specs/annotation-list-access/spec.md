# Spec Delta

## MODIFIED Requirements

### Requirement: 標記員的回應只有列出的欄位

三個回應 SHALL 恰好只有下列 Scenario 列出的欄位，數字與列都只算呼叫者自己受派、沒有被排除的作業。算不出來的是 `null`，不是 0。MUST NOT 有「被遮住」或「不提供的原因」這類欄位。

來源：規格 04-01 §卡控機制「標記員要看別人被指派的資料」；規格 05-03 §誰讀得到什麼；security-agent-rules S4；`api-contract.md`。

#### Scenario: 挑任務拿得到的

- **WHEN** 標記員讀 `listAnnotationTasks`
- **THEN** 每一筆恰好有 `taskId`、`taskName`、`actingRole`、`runType`、`outputTypes`、`workStats`；審核員那一筆的 `workStats` 是 `null`

#### Scenario: 任務資訊卡拿得到的

- **WHEN** 標記員讀試標第 1 輪 R2 的 `getAnnotationTask`，他分到 10 筆，整個回合有 30 筆
- **THEN** 恰好有上面六個欄位，加 `cycleNo` 1、`roundNo` 2、`itemCount` 10 與 `resumeDatasetItemId`；`workStats` 恰好有 `completionRate`、`submittedToday`、`averageMinutesPerItem`、`allSubmitted`；沒有任何一處是 30

#### Scenario: 清單的一列拿得到的

- **WHEN** 標記員讀 `listAnnotationItems`，他有已送出、草稿與待處理各一筆
- **THEN** 每一列恰好有 `datasetItemId`、`sampleId`、`status`、`submittedAt`、`summary`、`lastAction`、`lastActivityAt`，鍵與型別都相同；`status` 依序是 `submitted`、`saved`、`pending`，只有已送出的有 `submittedAt`，草稿的 `lastAction` 是 `draft_saved`；待處理的 `lastAction` 與 `lastActivityAt` 是 `null`。`summary` 永遠有字；沒有欄位說它取自哪一欄、搜尋在哪一欄找到，或有沒有略過內容

#### Scenario: 請求帶別人的身分

- **WHEN** 標記員甲在請求多帶 `annotatorId`、`annotator_id` 是乙
- **THEN** 三個回應和沒有帶時相同，都是甲自己的

#### Scenario: 篩選只在自己那一份裡

- **WHEN** 自己有 2 筆已送出、整個階段有 9 筆已送出，以 `status=submitted` 讀清單
- **THEN** `items` 是自己的 2 筆，`total` 是 2

#### Scenario: 標記員只看得到自己的

- **WHEN** 任務另有別人被指派的資料，標記員不帶條件、帶搜尋與帶篩選各讀一次
- **THEN** 三次的列與 `total` 都只算指派給他的

#### Scenario: 試標只顯示指定回合

- **WHEN** 第一回合 10 筆、第二回合另外 10 筆，都指派給他，任務在第二回合
- **THEN** 只有第二回合的 10 筆；搜尋第一回合才有的字沒有結果

#### Scenario: 正式標記是扣掉試標的剩餘

- **WHEN** 資料集 100 筆，這一輪的試標用掉 20 筆，只有一位標記員，任務在正式標記
- **THEN** `total` 是 80，沒有試標用過的任何一筆

### Requirement: 標記員的回應裡完全沒有的內容

標準答案、資料切分、測試集標記、受保護欄位的值與名稱、作答內容、別人的列與人數、整個階段或整個任務的筆數與進度、單筆耗時、來源檔名與順序、抽樣依據、修訂紀錄，MUST NOT 出現在三個端點的內容、標頭、錯誤或紀錄檔，也 MUST NOT 以空值或記號說它存在。哪幾筆屬於測試集，任何角色都 MUST NOT 看得出來：標記員、審核員都一樣，也不因為他同時是專案負責人而放寬。

來源：`AGENTS.md` Hard Rule 6；規格 04-01 §路由上下文與回退 第 13 條、§卡控機制；規格 05-03 §標記員碰不到答案、§誰讀得到什麼 第 7 條、Q29；04-01-S35、S195。

#### Scenario: 哪一個角色都看不出測試集

- **WHEN** 任務的資料裡有測試集題目；使用者在這個任務分三種：(1) 標記員；(2) 審核員；(3) 同時是專案負責人與標記員。另有一個公開內容相同、沒有測試集的任務，兩邊在發布前固定成同一顆種子，對應的樣本用同一組識別碼；各以自己的作用角色開啟標記清單，讀三個端點，並依每一種完成狀態篩選、以同一組字搜尋、翻每一頁
- **THEN** 三種都一樣：兩邊的回應逐字相同，只有任務代碼、時間與追蹤編號先換成固定值；比對前 MUST NOT 排序
- **AND** 每一頁的順序都等於發布時定下的清單位置；他在清單取得的所有內容都看不出哪幾筆是測試集題目，也不能用篩選、搜尋或排序分出來，也沒有遮蔽的記號
- **AND** 審核員在審核的列落地之前讀到空的一頁

#### Scenario: 每一種不提供的內容都帶記號

- **WHEN** 答案、切分、受保護欄位的名稱與值、作答、別人的姓名、來源檔名與整個階段的筆數都用認得出來的記號，標記員以每一種階段、狀態、頁次、語言讀三個端點，並觸發 `401`、`403`、`404`、`422`
- **THEN** 回應的本文與標頭、紀錄檔都找不到任何一個記號

#### Scenario: 沒有標記員人數的欄位

- **WHEN** 三位標記員輪流分到同一個階段的資料，甲讀三個端點
- **THEN** 回應沒有任何欄位寫出人數、別人是誰或別人分到幾筆；從自己的位置間隔可以推想的，是規格 04-01 Q35 選定共用列號時接受的

#### Scenario: 還沒開始的標記階段

- **WHEN** 任務在試標中，標記員以 `official_run` 讀任務資訊卡與清單
- **THEN** `cycleNo`、`roundNo`、`workStats`、`resumeDatasetItemId` 是 `null`，`itemCount` 是 0，清單是空的一頁；沒有正式標記會有幾筆或何時開始

#### Scenario: 較早的回合與已關閉的那一輪

- **WHEN** 任務在第 2 輪 R1，標記員在第 1 輪與它的兩個回合都做過
- **THEN** 三個回應只有第 2 輪 R1 的筆數與列；沒有參數可以指定別的回合

#### Scenario: 標記員看不到標準答案

- **WHEN** 標記員讀清單的每一頁與每一種搜尋、篩選，並查看畫面
- **THEN** 回應與畫面都沒有任何標準答案，也沒有它的欄位名稱

#### Scenario: 標記員與審核員拿不到受保護的資料

- **WHEN** 任務以三種受保護各一欄建立，個資審查附了證明文件，標記員讀清單的標題與摘要；審核員讀同一個端點
- **THEN** 標記員的 `sampleId` 與 `summary` 沒有受保護欄位的內容與名稱，也沒有審查結果、審查依據與證明文件；審核員讀到空的一頁

### Requirement: 請求的形狀不對時不猜

`runType` SHALL 必填；沒有帶、不認得的 `runType` 或 `status`、範圍外的 `limit`、`offset`，去掉前後空白後超過 200 個字的 `search`，以及有 `search` 卻沒有帶或不認得的 `timeZone` 都是 `422`、`VALIDATION_FAILED`。頁次超過最後一頁不是錯誤：`items` 是空的，`total` 照給。

來源：api-agent-rules A3；`api-contract.md` §Request。

#### Scenario: 形狀不對與超過最後一頁

- **WHEN** 分別不帶 `runType`、帶 `status=draft`、`limit=0`、`limit=101`、`offset=-1`；另一次 45 筆的清單帶 `offset=60`
- **THEN** 前五次是 `422`；最後一次是 `200`，`items` 是空的，`total` 是 45

#### Scenario: 看不到的任務先於形狀

- **WHEN** 沒有角色的人以不合法的 `status` 讀任務 T 的清單
- **THEN** 是 `404`，不是 `422`

#### Scenario: 搜尋的參數不對

- **WHEN** 分別帶 201 個字的 `search`、有 `search` 而沒有 `timeZone`、`timeZone=Mars/Base`；另一次沒有 `search` 而 `timeZone=Mars/Base`
- **THEN** 前三次是 `422`，`errors` 只指出參數，沒有送來的值；最後一次是 `200`
