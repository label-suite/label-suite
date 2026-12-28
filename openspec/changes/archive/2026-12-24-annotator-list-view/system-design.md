# System Design

本文件是 change `annotator-list-view`（issue #1338）的後端設計，脈絡基準是同目錄的 `system-analysis.md`，規則以 #1340（分支 `docs/spec-list-rules`）寫進規格頁的字為準。端點的欄位在 `api-contract.md`，畫面在 `ui-design.md`。這是預先規劃，還沒有程式。

接在 #773（清單外殼，實作中）、#774（最後動作）、#1279（摘要的規則）之後，在 #776 之前。用詞同 #773：**執行**是一次發布，**名額**是一筆資料派給一位標記員，**自己那一份**是登入者在一次執行裡沒有被排除的名額。

## 決定

| #   | 決定                                                                                             | 沒選的做法                                           | 這樣做的代價                                                                                                                                                  |
| :-- | :----------------------------------------------------------------------------------------------- | :--------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| L1  | **沒有新的端點**：`listAnnotationItems` 多兩個參數、一列多三個欄位                               | 另開搜尋的端點                                       | 沒有搜尋的人不多付什麼。換到筆數、篩選、分頁與授權都是同一條路                                                                                                |
| L2  | 搜尋比對的字**在鎖住任務之前整理好，存成一張新表** `task_item_search_text`，以設定版本加資料為鍵 | 每次搜尋時讀出每一筆、解開、再比；或在發布的交易裡寫 | 第一次發布一個設定版本時多等、多存一份公開內容、既有的要補一次。不存的話，400 MB 的資料每搜一次要約 17 秒 CPU；在交易裡寫的話，鎖住太久，見[§花多少](#花多少) |
| L3  | 資料庫只回答「這一筆的字裡有沒有」；狀態、時間、排序、分頁由平台的一個純函式合起來               | 全部寫成一句 SQL                                     | 有搜尋時要把自己那一份的輕量欄位都讀過一次。換到時區與介面語言只有一種算法，兩種資料庫結果必定相同                                                            |
| L4  | 整理一筆的摘要與搜尋文字是**同一個純函式**的兩個結果                                             | 各寫一份                                             | 沒有（04-01-S115 要求的就是這個）                                                                                                                             |
| L5  | 最後動作只呼叫 #774 的 `HistoryReader.activity`，只問這一頁                                      | 從紀錄的儲存時間推                                   | 每頁多三句固定的查詢                                                                                                                                          |
| L6  | 不建全文索引                                                                                     | PostgreSQL 的 `pg_trgm`、SQLite 的 FTS5              | 每次搜尋看過自己那一份的全部文字。索引在兩種資料庫的寫法與結果都不同，而且一兩個中文字本來就用不到三字元的索引                                                |

## 分層與類別

都在 `backend/app/modules/task/`。

| 層              | 檔案                                                              | 狀態       | 做什麼                                                                                                                               |
| :-------------- | :---------------------------------------------------------------- | :--------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| Router、Schemas | `router/annotation_list.py`、`schemas/annotation_list.py`（#773） | 修改       | 兩個參數；三個欄位；回應改成隨語言而變                                                                                               |
| Service         | `service/annotation_items.py`（#773）                             | 修改       | 沒有搜尋時照原本的路；有搜尋時走 `ItemSearch`；兩條路都補摘要與最後動作                                                              |
| Service         | `service/item_search.py`                                          | 新增       | `ItemSearch`：自己那一份裡符合的有哪些、共幾筆                                                                                       |
| Service         | `service/item_texts.py`（#773、#1279）                            | 修改       | 加 `list_summaries`：編號與摘要一次給                                                                                                |
| Service         | `service/publication.py`（既有）                                  | 修改       | 寫入之前確認這一版設定的字齊了；不齊就放開鎖、整理、再走一次                                                                         |
| Service         | `service/search_texts.py`                                         | 新增       | `SearchTextWriter`：補齊一個設定版本；同步的 `UnusedSearchTexts`：每日清理                                                           |
| 指令、Task      | `app/scripts/fill_search_texts.py`；`tasks.py` 與 `app/worker.py` | 新增；修改 | 補齊既有的；登記 `purge_unused_search_texts`                                                                                         |
| 純函式          | `item_summary.py`（#773、#1279）                                  | 修改       | 加 `search_entry`；和 `summarise` 共用選欄位、取文字的那一段                                                                         |
| 純函式          | `search_rules.py`                                                 | 新增       | 搜尋字串怎麼整理；狀態、時間符不符合；切出一頁                                                                                       |
| Repository      | `repository/annotator_share.py`（#773）                           | 修改       | 加 `light_rows`；`rows_of`；列多帶名額的識別碼，給 `activity` 用                                                                     |
| Repository      | `repository/search_texts.py`                                      | 新增       | `add_texts`、`items`、`delete_items`、`lock_if_current`、`named_by_id`、`matching`、`published`；同步的 `UnusedSearchTextRepository` |
| Models          | `models/item_search_texts.py`                                     | 新增       | `TaskItemSearchText`                                                                                                                 |

**沿用**：#773 的 `AnnotatorWorkReader`、`find_granted_task`、`sample_label`；`dataset` 的 `public_values`、`is_public_in_every_record`（只在備妥時問，答案和字存在一起，見下）；#774 的 `HistoryReader`；`DatasetItemSource`；既有的 i18n 目錄、`read_snapshot`、`Clock`。

**新增前搜過什麼**：`service/search.py` 是任務名稱與帳號的關鍵字比對，用 `LIKE` 與跳脫，比的是一個短欄位，不合用。沒有把時間照指定時區寫成文字的函式。`app/core/` 不改；不加 `ignore_imports`，向 `dataset` 要內容的仍只有 `item_texts.py`。

```mermaid
classDiagram
  direction LR
  class AnnotationItemService {
    <<service，#773，修改>>
    +list(grant AccessGrant, run_type RunType, query ItemQuery, limit int, offset int, locale str) PaginatedResponse~AnnotationItemData~
  }
  class ItemSearch {
    <<service，新增>>
    +find(share ShareKey, query ItemQuery, locale str, limit int, offset int) FoundPage
  }
  class ItemTextReader {
    <<service，加兩個方法>>
    +list_summaries(config StoredSettings, items Sequence~RunItem~, locale str, *, named bool) Mapping~UUID, ListText~
    +search_entries(config StoredSettings, version_id UUID, item_ids Sequence~UUID~) list~SearchEntry~
  }
  class SearchTextWriter {
    <<service，新增>>
    +is_complete(config_version_id UUID, record_count int) bool
    +fill(source SearchTextSource) FillOutcome
  }
  class item_summary {
    <<純函式，加 search_entry>>
    +summarise(config StoredSettings, values Mapping, locale str, *, allow_id bool) ItemSummary
    +search_entry(config StoredSettings, item_id UUID, values Mapping, *, named bool) SearchEntry
  }
  class search_rules {
    <<純函式，新增>>
    +needle(text str) str | None
    +row_matches(row LightRow, needle str, labels StateLabels, zone ZoneInfo) bool
    +cut_page(rows Iterable~LightRow~, limit int, offset int) FoundPage
  }
  class SearchTextRepository {
    <<repository，新增>>
    +missing(config_version_id UUID, item_ids Sequence~UUID~) set~UUID~
    +add(config_version_id UUID, entries Sequence~SearchEntry~) None
    +count(config_version_id UUID) int
    +matching(config_version_id UUID, share ShareKey, needle str, count_suffixes CountSuffixes) set~UUID~
  }
  class AnnotatorShareRepository {
    <<repository，#773，修改>>
    +light_rows(share ShareKey, state SlotState | None) AsyncIterator~LightRow~
    +page(share ShareKey, state SlotState | None, limit int, offset int) list~ShareItemRow~
    +rows_of(share ShareKey, assignment_ids Sequence~UUID~) list~ShareItemRow~
  }
  class HistoryReader {
    <<service，#774>>
    +activity(viewer HistoryViewer, assignment_ids Collection~UUID~) Mapping~UUID, UnitActivity~
  }
  class TaskItemSearchText {
    <<model>>
    +config_version_id UUID
    +dataset_item_id UUID
    +search_text str
    +named_by_id bool
    +summary_count int | None
    +summary_count_kind str | None
  }
  AnnotationItemService --> ItemSearch
  AnnotationItemService --> ItemTextReader
  AnnotationItemService --> HistoryReader
  AnnotationItemService --> AnnotatorShareRepository
  ItemSearch --> SearchTextRepository
  ItemSearch --> AnnotatorShareRepository
  ItemSearch ..> search_rules
  SearchTextWriter --> ItemTextReader
  SearchTextWriter --> SearchTextRepository
  ItemTextReader ..> item_summary
  SearchTextRepository --> TaskItemSearchText
```

## 摘要

`list_summaries` 對一頁至多 100 筆，一次給編號與摘要：

- 編號與摘要從同一次讀取得到：#1279 量過一頁 50 筆、每筆 1 MB 的數字清單約 2.1 秒，讀兩次會超過上限
- 規則全部在 #1279 的 `summarise`，這裡傳 `allow_id=True`：標題指定 `id` 時可以用它，但只在這張清單的編號就是 `id` 的時候（同一個判斷，一個版本只決定一次）
- 產不出文字時，平台直接給和 ID 欄相同的字，所以**摘要永遠有字**，畫面分不出是不是退路
- 最多 1,000 個碼位加「…」，發言者前綴照語言用全形或半形冒號；則數與發言者人數不給（S86）
- 用途是輸出的標題欄位連問都不問（S76）

新增任務的標題預覽（03-02-S271）在瀏覽器裡算。兩邊跑同一份案例檔 `backend/tests/contracts/list_title_cases.json`。

## 搜尋

### 存什麼

`search_entry` 一筆產生一段字，用控制字元 `U+001E` 隔開各段，免得跨欄位湊出一個詞：

1. 整張清單都用 `id` 時：完整的 `id`，不截。用列號的清單**不存列號**，它隨執行而變，搜尋時由清單的位置比對
2. 每一個用途是輸入的欄位
3. 清單標題指定的背景欄位。沒有指定就沒有任何背景欄位

| 欄位的值         | 存的字                                                                          |
| :--------------- | :------------------------------------------------------------------------------ |
| 字串、數字、布林 | 原樣；數字照檔案的寫法                                                          |
| 設定點名的對話串 | 每一則是「發言者＋文字」直接相連，沒有冒號；各則之間也隔開                      |
| 其他陣列、物件   | 沒有字。它是畫面上的摘要時，另記數字與種類，因為「5 筆資料」「5 items」隨語言變 |

- 存的時候把 `A` 到 `Z` 換成小寫，搜尋字串也一樣，所以不靠任何一種資料庫的大小寫規則
- `U+0000`、`U+001E` 與單獨的代理字元換成 `U+FFFD`；搜尋字串做同樣的替換
- 用途是輸出、沒有用途、受保護的欄位：`search_entry` 只向 `dataset` 要上面三種欄位的名稱，而 `dataset` 的公開讀取本來就沒有受保護的那一半。**不記「略過了幾欄」**

### 什麼時候寫

| 時候       | 怎麼做                                                                                                                                                                             |
| :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 發布       | 鎖住任務、檢查與抽選都過了，寫入第一列之前數一次這一版設定的字。不齊就放開鎖，以 `SearchTextWriter.fill` 補齊整份資料集，再從頭走一次，至多三次；細節與每一種意外在 `design.md` D3 |
| 既有的     | `migrate` 容器在升版之後跑 `fill_search_texts`，用同一個 `fill`（`design.md` D7）                                                                                                  |
| 匯入資料集 | **不做事，匯入不變慢**：那時欄位的用途還可以改                                                                                                                                     |
| 沒有人用了 | 每日工作 `purge_unused_search_texts` 刪掉（`design.md` D4）                                                                                                                        |

`fill`：照資料集項目的順序，開始時看一次哪些還沒有字，只讀缺的（`iter_public_values`，每 20 筆讀一次，一次解一筆），滿 500 筆或八百萬個字元寫一批並提交。別人剛寫好的列留著。途中不再逐批看哪些還缺：表剛開始長、沒有統計資料時，PostgreSQL 每一批都會掃過整張表

### 怎麼找

1. 搜尋字串去掉前後空白；空的就當沒有搜尋
2. 資料庫：這一輪凍結的設定版本、自己在這一次執行受派、而且字裡有（SQLite `instr`、PostgreSQL `strpos`）的那幾筆。兩個函式都把字串當字，`%`、`_`、反斜線沒有特別的意思。「N 筆資料」以數字接上目前語言的字再比
3. **第 2、3 步是同一句**（量過之後合併）：同一趟也比完成狀態與列號，並回「有沒有備妥」；只交出符合的、可能以時間符合的與沒有備妥的，依清單順序。一份 200,000 筆時，每一筆都交給程式比太慢。`matching` 與 `light_rows` 因此變成 `candidates`，這一頁的列另以 `rows_of` 讀
4. 有任何一筆沒有字就丟錯：紀錄檔寫出設定版本、缺幾筆與要跑的指令，不寫內容與搜尋字串。**寧可失敗，也不悄悄少搜一部分**（`design.md` D6）
5. 程式只剩完成時間要比：寫成 `YYYY-MM-DD HH:mm`（請求帶來的時區）裡有。時區的資料用 `tzdata` 套件補齊：Chrome 會回報舊名（`Asia/Calcutta`、`US/Pacific` 這一類），正式映像檔的系統資料沒有它們
6. 邊讀邊數，只留這一頁的；再去讀這一頁的摘要與最後動作

- **順序**永遠是清單的位置，不依相關程度，所以篩選與搜尋之下分頁都穩定；整個請求在同一個 `read_snapshot` 裡
- **每一步都從他自己的名額出發**，逐筆以資料在前的主鍵找文字，不掃過整個設定版本。先前的寫法從文字那張表出發，花的時間會隨別人有幾筆變（第一次審查）。筆數、篩選與這一頁也一樣，由 `own_slots()` 一處決定，測試比對別人筆數不同時看過的列數
- **清單用不用 `id` 當編號也在備妥時決定**，存成 `named_by_id`。原本請求第一次問到時會看過整份資料，時間就會隨資料集的大小變（第二次審查）。匯入時的整欄事實不夠用：同一欄有的是數字、有的是文字，或混了空清單時，它分不出能不能當編號
- **刪除舊檔案的字和發布用同一個鎖**：從舊資料開始的補齊等發布結束，看到任務已經換了資料集就不刪
- PostgreSQL 剛發布完還沒有統計資訊時，計畫可能很差（#773 今天量到）。第 2 步只有一張大表，外加每列一次唯一鍵的查找；第 3 步沿用 #773 改好的連接。實作時在有統計與沒有統計時各量一次
- 狀態的字用後端 i18n 目錄，測試和前端語言檔逐字比對；時間的寫法和前端的日期模組跑同一份案例檔

## 最後動作

以 `HistoryReader.viewer` 取得檢視者，再以這一頁的名額呼叫 `activity`（一次最多 100 個，等於一頁的上限；回傳沒有順序，照這一頁的順序取值），標記員只會得到自己的 `draft_saved` 或 `submitted`。沒有的給 `null`。#774 決定誰看得到什麼，這裡不判斷、不濾、不拿 `saved_at` 代替。完成時間是第一次送出，最後活動時間是最近一次，兩者可以不同（S92）。

## 看不出來的，怎麼成立

| 途徑                             | 為什麼看不出                                                |
| :------------------------------- | :---------------------------------------------------------- |
| 搜尋受保護、輸出或沒有用途的內容 | 沒有存進去，和不存在的詞走完全相同的路                      |
| 搜尋別人那幾筆的內容             | 條件是自己的名額；筆數也只數自己的                          |
| 順序、筆數、頁次                 | 只由清單位置、自己的狀態與公開的字決定                      |
| 錯誤                             | `422` 只說哪個參數不對；第 4 步的錯是固定的 `500`           |
| 花的時間                         | 只隨自己那次執行的公開內容大小變，和答案、切分無關          |
| 伺服器紀錄                       | 查詢字串本來就不記；`TaskItemSearchText` 的 `repr` 不帶文字 |

## 花多少

2026-12-23 在開發機上用 SQLite 與簡化的表試的。**當時機器很忙（負載 20 到 90），實際經過的時間偏長，所以另列 CPU 時間；PostgreSQL 與正式的容器都沒有量**：

| 200,000 筆，合計 400 MB，全部是自己的 |    CPU | 經過的時間 |
| :------------------------------------ | -----: | ---------: |
| 搜一次：存好的字，找不到              | 1.6 秒 |     5.8 秒 |
| 搜一次：存好的字，每一筆都符合        | 0.9 秒 |     1.3 秒 |
| 搜一次：不存，每次讀出來解開再比      |  17 秒 |      29 秒 |
| 發布時整理並寫入                      |  35 秒 |     138 秒 |

- 有搜尋時另外讀自己那一份的位置與狀態：200,000 筆經過 4 到 5 秒（同一台忙碌的機器，沒有 CPU 時間）
- 2,000 筆、每筆 1 KB：搜一次約 0.01 秒，整理約 0.2 秒

**2026-12-24 在 GitHub 的機器上量的**，以完成的程式與正式映像檔（1 GB、2 顆 CPU）；機器有 4 顆 CPU、15 GB，負載 1 到 1.5。量兩次，兩次的 CPU 型號不同。200,000 筆、合計 400 MB 的中文、三位標記員，全部是自己的。上限是 D1 的表：

| 發布一次（秒）                   | SQLite               | PostgreSQL           | 上限 |
| :------------------------------- | :------------------- | :------------------- | ---: |
| 鎖住任務，**沒有搜尋的字**，試標 | 28 到 32；一次 57    | 41；另一次 30        |   40 |
| 鎖住任務，沒有搜尋的字，正式標記 | 10                   | 21                   |   40 |
| 鎖住任務，有搜尋的字，試標       | 32 到 35；55、59、61 | 40 到 42；29 到 33   |   40 |
| 鎖住任務，有搜尋的字，正式標記   | 11 到 12             | 22 到 23             |   40 |
| 其中確認字是否備妥               | 0.7 到 1.0           | 0.5 到 1.0；一次 1.4 |    2 |
| 鎖住之前整理，文字               | 25 到 27             | 29 到 49             |  150 |
| 鎖住之前整理，每筆 85 個數字     | 70 到 71             | 74 到 76             |  150 |
| 整個請求                         | 59 到 118            | 64 到 106            |  240 |

- **鎖住 40 秒這一條，現在的發布自己就會超過**：SQLite 沒有搜尋的字時也量到 57 秒，都是同一個資料庫檔反覆寫入又刪除之後；PostgreSQL 在第一台機器上沒有搜尋的字就要 41 秒。搜尋的字在同一次量測裡多 1 到 4 秒。2026-12-24 主 session 裁定，維護者可覆核：這是現在的發布本來就有的事，搜尋的字最多讓它多 5 秒；確認備妥的上限由 1 秒改為 2 秒
- 每筆 85 個數字的整理原本在 PostgreSQL 要 175 秒，每個數字解了兩次；改掉之後是上表的 76 秒
- 整理期間另一個人每秒讀一次清單，最慢 0.7 秒；另一條連線每秒寫一次，SQLite 最慢 1.1 秒、PostgreSQL 0.7 秒，沒有失敗
- 補齊的指令一次補兩份（文字與數字，合計 800 MB）103 與 116 秒；沒有缺的時候 4 到 5 秒

| 讀清單（秒），最慢的一次                      | SQLite（上限 10） | PostgreSQL（上限 5） |
| :-------------------------------------------- | ----------------: | -------------------: |
| 搜尋，全部符合                                |               3.1 |                  3.3 |
| 搜尋，只有一筆或沒有                          |               3.1 |                  1.8 |
| 沒有搜尋                                      |               1.7 |                  1.9 |
| 整份備妥，他只有 20 筆                        |              0.04 |                 0.07 |
| 每筆 1 MB 的文字，搜尋或一頁 100 筆           |               0.7 |                  3.0 |
| 一頁 90 筆 1 MB 的數字清單，`id` 是文字或數字 |               0.8 |                  1.4 |

- **讀清單每一種都在上限內**，第一頁與最後一頁、有沒有人做過都量了
- 併入 #1312 之後，再以 `node scripts/measure-annotation-reads.mjs` 經公開的入口量一次，`docker-compose.yml` 與 `docker-compose.prod.yml` 都是「every limit holds」：清單最慢的是搜尋而且全部符合，SQLite 3.3 秒、PostgreSQL 2.5 秒；一頁 100 筆、每筆 1 MB 是 2.5 與 2.0 秒

- **發布多花的時間是最大的風險**：上表最後一列。所以整理移到鎖住任務之前，每批自己提交；鎖裡只多一次「有幾列」的計數。SQLite 上，鎖住任務的那個交易別的寫入最多等 60 秒，超過就失敗；**鎖住的時間上限定 40 秒，整理定 150 秒，整個請求定 240 秒**（`design.md` D1）
- **現在的底**：#1200 量到 200,000 筆、三位標記員，第一次試標整個請求 36 秒、正式標記 19 秒，都還沒有搜尋的字
- **等發布回來的上限是 300 秒**（Q1），只限發布這一個端點：瀏覽器原本 15 秒、nginx 原本 60 秒，兩邊都放寬，和新增任務相同
- **重送不整理**：同一個鍵已經發布過時，在數字之前就回原本的結果
- **多佔的空間**：一個設定版本一份，不超過公開內容的大小（上限 400 MB）；同一輪的每一個回合共用。每日清理之後，一個任務最多留兩份：這一輪凍結的，與現在的設定
- **上限與量法**同 #773：一個回應 PostgreSQL 5 秒、SQLite 10 秒，1 GB、2 CPU 的容器。量 2,000 筆與 200,000 筆、每筆 1 KB 與合計 400 MB、每筆 1 MB；找得到很多、只找到一筆、找不到，第一頁與最後一頁。**超過就停下來回報**，不改成只搜一部分

## 關鍵情境

### Scenario: 搜尋比對輸入欄位

S69、S70、S103、S223 走同一條路，差別只在備妥了哪些字。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_acting_permission
  participant S as AnnotationItemService
  participant F as ItemSearch
  participant T as SearchTextRepository
  participant Sh as AnnotatorShareRepository
  participant DB
  Client->>Auth: GET 清單，帶搜尋字串與時區
  alt 沒登入、不是這個角色、任務看不到、格關掉
    Auth-->>Client: 401、404 或 403
  end
  Auth->>S: list
  S->>F: find(自己那一份)
  F->>T: matching
  T->>DB: 自己的名額，而且字裡有
  F->>Sh: light_rows
  Sh->>DB: 自己那一份：位置、狀態、送出時間
  F->>F: 狀態、時間、文字三者之一符合；數筆數、切一頁
  F-->>S: 這一頁的名額與總筆數
  S->>DB: 這一頁的編號、摘要、最後動作
  S-->>Client: 200
```

### Scenario: 搜尋不比對輸出欄位

```mermaid
sequenceDiagram
  participant L as 專案負責人
  participant P as TaskPublicationService
  participant W as SearchTextWriter
  participant DS as dataset 的公開讀取
  participant DB
  L->>P: 發布
  P->>DB: 鎖住任務、檢查條件、抽選、數這一版設定的字
  alt 還不齊
    P->>DB: ROLLBACK，放開鎖
    P->>W: fill(設定版本、資料集版本)
    W->>DS: 只點名編號、輸入欄位、當標題的背景欄位
    Note over W,DS: 輸出、沒有用途的欄位沒有被點名；受保護的不在公開的那一半
    W->>DB: 每 500 筆一批，各自 COMMIT
    P->>DB: 再鎖一次，從頭檢查
  end
  P->>DB: 執行、項目、名額
  P->>DB: COMMIT
```

### Scenario: 用完成時間搜尋

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationItemService
  participant R as search_rules
  Client->>S: 搜尋 2026-12-23，時區 America/New_York
  alt 時區不認得，或有搜尋卻沒有時區
    S-->>Client: 422
  end
  S->>R: 每一筆的送出時間，換到那個時區再寫成字
  Note over R: 台北 12-23 07:30 是紐約 12-22 18:30
  R-->>S: 不符合
  S-->>Client: 200：沒有那一筆
```

### Scenario: 篩選後分頁回第一頁

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationItemService
  Client->>S: 狀態是已儲存，offset 0
  alt 沒有搜尋
    S->>S: #773 的合計與這一頁
  else 有搜尋
    S->>S: ItemSearch，只讀已儲存的
  end
  S-->>Client: 200：total 與 totalPages 是篩選之後的
```

### Scenario: 處理狀況由歷程推導

```mermaid
sequenceDiagram
  participant S as AnnotationItemService
  participant H as HistoryReader
  participant DB
  S->>H: viewer(任務, 帳號, 標記員)
  S->>H: activity(viewer, 這一頁的名額)
  H->>DB: 名額與回合、事件
  H-->>S: 只有自己的動作；審核、別人的都不在結果裡
  S->>S: 沒有的給 null
```

### Scenario: 哪一個角色都看不出測試集

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationItemService
  Client->>S: 同樣的搜尋、篩選與翻頁，對只差答案與切分的兩份資料集
  S-->>Client: 每一個回應逐字相同，總筆數也相同
  Client->>S: 搜尋只在答案裡的詞、不存在的詞
  S-->>Client: 兩個都是同樣的空的一頁
```

## 測試

整合測試兩種資料庫都跑，路徑在 `backend/tests/`。

| 驗什麼                                                                                                                                                                                                              | 檔案                                                                                                                |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------ |
| 摘要與搜尋的字是同一份規則：每一種形狀、發言者、`@名字`、`id`、數字的寫法、控制字元（S75–S87、S114、S115）                                                                                                          | `unit/task/test_item_summary.py`；案例檔 `contracts/list_title_cases.json` 前後端各跑一次（S271）                   |
| 搜尋字串、狀態、時間、切頁；跨日與日光節約                                                                                                                                                                          | `unit/task/test_search_rules.py`；案例檔 `contracts/list_time_cases.json`                                           |
| S68–S71、S87、S103、S104、S223；`%`、`_`、反斜線、引號、全形、表情符號；200 與 201 個字                                                                                                                             | `integration/task/test_annotation_item_search.py`                                                                   |
| S36、S63–S67、S72–S74、S194；搜尋加篩選翻完每一頁，不重複不遺漏                                                                                                                                                     | `integration/task/test_annotation_items.py`（#773）                                                                 |
| S91–S95、S105–S107、S111、S112；改派之後看不出前任                                                                                                                                                                  | `integration/task/test_annotation_item_activity.py`                                                                 |
| 整理與發布：重送與被擋下時不整理、整理後發布失敗再發布、整理時改設定、兩人同時、中斷後接著做、每日清理；少一列時搜尋失敗，不是少找到                                                                                | `integration/task/test_search_texts.py`                                                                             |
| migration：建一張空表、SQLite 中斷後再跑、降版；補齊的指令在 `integration/task/test_fill_search_texts.py`                                                                                                           | `integration/test_item_search_text_migration.py`                                                                    |
| **隔離**：只差受保護部分的兩份資料集，搜尋、篩選、翻頁與每一種錯誤逐字相同，另有一定要失敗的反例；輸出、沒有用途、受保護欄位的名稱與值都帶記號，新表、回應、SQL 參數與 log 都找不到；同一個人兼任專案負責人前後相同 | `integration/task/test_annotation_item_isolation.py`（S35、S69、S195）                                              |
| 狀態的字和前端語言檔相同；沒有任務、輸出類型或欄位的名稱                                                                                                                                                            | `contracts/test_list_labels.py`、`lint/` 既有的掃描加本單的檔案                                                     |
| 大量：查詢次數固定；文字那張表是照順序讀的那一種計畫                                                                                                                                                                | `integration/task/test_annotation_item_volume.py`；時間另以 #773 的 `measure-annotation-reads.mjs` 量，加搜尋的幾種 |

`search_texts.py` 兩個與 `item_search.py` 加進 `critical-coverage.json` 的答案隔離。會因此失敗的既有測試：直接寫入執行與項目的測試輔助要一起寫文字，由輔助函式統一做；清資料的名單多一張表。

截斷與「展開全文」、欄位順序、動作標籤與徽章只在畫面成立，見 `ui-design.md`。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                        | 異動 | 摘要                             |
| :---------------------------------------- | :--- | :------------------------------- |
| §04-01 標記清單的搜尋與處理狀況（規劃中） | 新增 | 規則、分層、類別圖、搜尋的時序圖 |
| §50 張表的歸屬                            | 修改 | 多一列                           |
| §決策紀錄                                 | 新增 | 一列                             |

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

| 表                         | 異動   | 欄位／索引                                                                                                                                 | 波及的表                              | Alembic migration 可逆                 | SQLite 與 PostgreSQL 的差異                           |
| :------------------------- | :----- | :----------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------ | :------------------------------------- | :---------------------------------------------------- |
| `task_item_search_text`    | 新增   | 六欄；複合主鍵 `(dataset_item_id, config_version_id)`；兩個單欄外鍵，都是 CASCADE；索引 `(config_version_id, dataset_item_id)`；一條 CHECK | `task_config_version`、`dataset_item` | 可以：刪表。沒有遺失，補齊的指令會重算 | 型別都是 `text`；`U+0000` 已換掉，PostgreSQL 才收得下 |
| `annotation_history_event` | 加索引 | `(assignment_id, actor_membership_id, event_no)`，最後動作只讀自己的事件（第三次審查；主 session 同意）                                    | —                                     | 可以：刪索引                           | 無                                                    |

- 接在當時的 head 之後。只建空的表，不寫資料；SQLite 的升版開頭先刪掉中斷時留下的同名表，降版用 `IF EXISTS`
- 既有的由 `python -m app.scripts.fill_search_texts` 補：任務目前指著的那一輪（含已完成的任務）凍結的版本。先前關閉的那幾輪沒有畫面打得開，不補
- 不放進 `task_run_item`：那張表被每一個清單、筆數與進度的查詢掃過，多了長文字會一起變慢
- 索引 `(config_version_id, dataset_item_id)` 讓「哪些已經備妥」不必讀文字

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。

## 權限檢查點

角色、權限鍵、`404` 與 `403` 的順序都不變（#773）：標記員，04 標記清單與標記工作區（產出標記）`R/C/E (o)`，只用到讀。多出來的三個欄位與搜尋都以自己的名額為條件。審核員照舊是空的一頁；送了搜尋字串也一樣，參數仍要合格。

## 給 #776

| 直接用                                                                                                                          | 自己做                                 |
| :------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------- |
| `task_item_search_text` 與 `SearchTextRepository`：`matching` 換一個「哪些是我的」條件，例如 #1228 的 `ReviewerShareRepository` | 審核員的列與欄位                       |
| `search_rules`：狀態的字換成審核單位的三態                                                                                      | 三態的字                               |
| `list_summaries`、`UnitActivity`                                                                                                | 只有已送出的單位、自己還沒送出時的遮蔽 |

搜尋只比公開的內容，所以審核員自己還沒送出的那幾筆，照搜也不會說出別人的答案（04-01 第 91 條）。

## 要請別的單改的

| 單                   | 要改什麼                                                               |
| :------------------- | :--------------------------------------------------------------------- |
| #1295                | 刪掉舊版本的項目時，這張表的列由外鍵一起刪，不必另外處理               |
| `ui-design.md`       | 網址帶超過 200 個字：規格 S224 (2) 是**當作沒有搜尋**，不是留前 200 個 |
| `system-analysis.md` | #1340 新增 S223、S224，條數 59 → 61；時區只在有搜尋時送                |

## 待決

沒有要維護者決定的，決議在 `clarification.md`。有兩個風險，都是接近 400 MB 時才有，所以在第一組 task 就量：發布的底已經要 36 秒，鎖住的上限是 40 秒；搜尋在正式容器上超過上限，那時的選擇是加資料庫各自的索引，或限制搜尋的頻率，要先回報。
