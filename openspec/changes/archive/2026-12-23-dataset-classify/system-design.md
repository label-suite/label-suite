# System Design

本文件是 change `dataset-classify`（issue #1200）的後端設計。用詞沿用 `system-analysis.md`；十九題照 #1200 2026-12-23 的決定留言，下文寫「決定 n」。端點、錯誤與欄位在 `api-contract.md`。

本 change 建在 #1199 之上。「#1199 已有」指 `feat/dataset-import` 到 `5dc0da219` 的程式，2026-12-23 逐項核對過；用到哪些、名稱是什麼，列在 §#1199 交付了什麼。

## 決定

| #   | 決定                                                                                                                | 理由                                                                                                                                                    |
| :-- | :------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | 換檔是一個新的端點 `updateTaskDataset`，一次存下**整個基本資料區塊**加上資料集                                      | 規格 03-03 §編輯 第 19 條全有或全無。分成「先換檔、再存設定」兩次，中間會有新資料配舊用途的任務                                                         |
| D2  | 沒有動到檔案時仍走既有的 `updateTaskBasicInfo`（JSON，2 MB）                                                        | 兩者的權限、大小與時間上限都不同；同一個端點收兩種 body，就得讀了內容才知道要查哪一個權限                                                               |
| D3  | 換檔的 `revision` 放在標頭 `X-Expected-Revision`，不放在 `payload`                                                  | 決定 9 要在收檔案之前先看一次；`payload` 是 multipart 的一段，要先開始收內容才讀得到                                                                    |
| D4  | 影響確認是獨立的 `createTaskDatasetImpact`，瀏覽器在上傳前一定先呼叫                                                | 它也是上傳前的檢查：權限、狀態、版本或內容不合時，一個位元組都還沒傳                                                                                    |
| D5  | 已匯入內容的讀取分成兩個端點，都沒有查詢參數：編輯基本資料用 `getTaskDataset`，編輯標記設定用 `getTaskLabelPreview` | 決定 1：可公開的欄位、不翻頁；沒有參數，就沒有第二頁可以要。分開是因為檔名與大小只能在編輯基本資料時到瀏覽器（規格 05-03 Q26、S68），標記預覽用不到它們 |
| D6  | 欄位的型別與缺值在讀取時現算，不存                                                                                  | 不加欄位、沒有 migration，也不必替 #1199 已匯入的批次補值。代價是大資料集每次進編輯要掃一遍，見 §量測                                                   |
| D7  | 同一個 `revision` 至多成功一次，換檔不另做重送紀錄                                                                  | 條件式 `UPDATE` 已經保證不會多一個版本；結果不明時重新讀取就分得出來（決定 9）                                                                          |
| D8  | **沒有新的表、欄位、限制或索引**                                                                                    | 後繼版本、來源檔大小、分類清單、綁定欄 #1199 都已備妥                                                                                                   |
| D9  | 已匯入的檔案裡「不存在的欄位」與「受保護的欄位」回**同一個代碼、同一個位置**                                        | 分開回答，就能拿錯誤逐欄問出哪一欄受保護                                                                                                                |

## 換檔：一次操作

### 順序與失敗時留下什麼

`TaskDatasetUpdateService` 擁有交易。`dataset` 的函式收它的 session、不 commit。

| 順序 | 做什麼                                                                                                                                                                                                             | 不合時                                           | 留下什麼                             |
| ---: | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------- | :----------------------------------- |
|    1 | 登入、CSRF；`task.detail.edit`、`dataset.ingestion.view`、`dataset.ingestion.create` 三格；任務是草稿                                                                                                              | 401、403、404、409                               | 沒有讀 body                          |
|    2 | `precheck`：標頭的 `revision` 等於任務目前的；然後 rollback，放開連線                                                                                                                                              | 422（沒帶）、409                                 | 沒有讀 body                          |
|    3 | 收 multipart 到不具名的暫存檔                                                                                                                                                                                      | 413、422；斷線就結束                             | 沒有。暫存檔沒有名字，請求結束就消失 |
|    4 | 重讀任務、再比一次 `revision`；檢查不必讀檔的部分：名稱、三組選擇、`acknowledgeResets`、保留的來源、分類、審查、證明文件的格式、大小；讀出保留檔案的事實。要掃描時先 rollback、拿到掃描的名額才查。結束時 rollback | 400（一次列完）、409                             | 沒有                                 |
|    5 | `prepare`：逐檔讀、檢查、算摘要、寫 `RowSpool`；沒有新檔案就略過。**沒有開著的交易**                                                                                                                               | 400                                              | 沒有                                 |
|    6 | 以平台數的總筆數（保留的加新的）算 `plan_resets`，組出新的 `config_payload`                                                                                                                                        | 400（少於 2 筆）                                 | 沒有                                 |
|    7 | 存放來源檔與證明文件，兩批都定稿                                                                                                                                                                                   | 400（證明文件的內容不符）、500                   | 刪掉這次的兩批                       |
|    8 | **開交易，第一句就是**條件式 `UPDATE task`：仍是草稿、未封存、`updated_at` 沒變、呼叫者仍是有效專案負責人                                                                                                          | 0 列：重讀說明原因，404、403、409                | rollback、刪兩批。還沒寫任何資料列   |
|    9 | 同一個交易裡重看第 1 步的三格                                                                                                                                                                                      | 403                                              | 同上                                 |
|   10 | 新增設定版本                                                                                                                                                                                                       | 500                                              | 同上                                 |
|   11 | `replace`：開後繼版本（或第 1 版）、以 `INSERT … SELECT` 複製保留的批次、寫新的批次、定版、一筆 `dataset_version.sealed`                                                                                           | 500                                              | 同上；**沒有草稿版本**               |
|   12 | 綁定，條件是「新版本已定版」而且「任務仍綁著第 4 步讀到的那一版」；在交易裡讀回設定                                                                                                                                | 0 列是程式錯誤，500                              | 同上                                 |
|   13 | commit；成功才 `retain()` 兩批                                                                                                                                                                                     | 確定沒成立：同上。**不知道有沒有成立**：檔案留著 | 沒有參照的由 #1199 的每日工作刪掉    |

- 第 8 步放在最前面：晚到的人在複製 20 萬筆之前就知道自己輸了。PostgreSQL 等在任務那一列；SQLite 等另一個寫入者，最多 60 秒，讀的請求不必等（WAL）。
- 第 3 到第 7 步可能要幾分鐘，所以第 2、4、8 步各比一次版本。前兩次只是讓人早點知道，**擋得住的是第 8 步**。
- 第 9 步在寫入之後才讀，因為 SQLite 的交易若先讀再寫，升級鎖時會直接失敗。
- **`bulk_write` 只在沒有保留任何檔案時用**（第一次補上、整批換掉）：第 8 到第 12 步整段包在 `core/db.py` 的 `bulk_write` 裡，commit 之前離開，和建立任務相同。有保留的檔案時**整個交易都不用**：它把復原日誌放在記憶體，只給一句寫一列的敘述用，而 `INSERT … SELECT` 一句就複製整份資料；它又必須在第一次寫入之前進入，所以也不能複製完再進去寫新的檔案。
- `now` 在第 8 步前讀一次，給 `updated_at`、版本、定版與稽核共用。
- `DatasetDraftService.discard` 仍沒有呼叫者：失敗時整個交易消失，不必丟棄草稿。這是決定 8 要的，#1249 正在改規格 05-03 §卡控。
- `DatasetDraftError`、`DatasetNotSealableError` 在這條路上都是程式錯誤，回 `500`，不轉成使用者可修正的錯誤。

### 同時發生時

| 情況                                 | 結果                                                                                                                                                                                                                                |
| :----------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 兩個人（或同一人的兩個分頁）同時換檔 | 先過第 8 步的成立；另一個在第 2、4 或 8 步得到 `409 TASK_SETTINGS_CONFLICT`，檔案刪掉，沒有多一個版本                                                                                                                               |
| 上傳期間，別的區塊先存了             | `revision` 是整個任務一個，所以換檔被拒。編輯的內容、檔案與分類留在畫面上，直到使用者按「取消」；重新編輯時拿到新的設定，檔案要重選、分類與審查要重做。**不得**自動換成新的 `revision` 把同樣的內容再送一次，那會蓋掉別人剛存的東西 |
| 換檔寫入期間，別的區塊要存           | 等到換檔 commit，然後得到同一個 `409`                                                                                                                                                                                               |
| 發布與換檔同時                       | 兩邊都先鎖任務那一列。發布先：換檔第 8 步看到已離開草稿，`409 TASK_NOT_DRAFT`。換檔先：發布鎖到之後才讀綁定，用新版本。**不會出現回合用舊版、任務綁新版**                                                                           |
| 送出後斷線、逾時，或收到 `5xx`       | 平台不受影響，會做完或整個退回。瀏覽器**不自動重送**，照下一節重新讀取                                                                                                                                                              |
| 斷線後平台還在做，使用者又按一次     | 兩次帶同一個 `revision`，至多一次成立（D7）                                                                                                                                                                                         |

### 結果不明時怎麼判斷

瀏覽器重讀 `getTaskSettingsDetail` 與 `getTaskDataset`：

| 讀到                                                                                                  | 意思             | 畫面                                   |
| :---------------------------------------------------------------------------------------------------- | :--------------- | :------------------------------------- |
| `revision` 和送出時相同                                                                               | 還沒換，或還在做 | 留在編輯，讓他再按一次                 |
| `revision` 變了；`versionNo` 是原本的加一（原本沒有資料集就是 1）；來源的檔名、大小與順序和送出的相同 | 這次已經成立     | 回到檢視狀態並說明                     |
| `revision` 變了，其他不符                                                                             | 別的儲存先成立   | 既有的「這個區塊在你編輯時已經被更新」 |

這兩次重讀，或結果不明之後再按的那一次，也可能被拒絕：

| 哪一次                   | 回應                                       | 意思                                                | 畫面                                                                                                                                         |
| :----------------------- | :----------------------------------------- | :-------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- |
| `getTaskDataset`，或再按 | `409 TASK_NOT_DRAFT`                       | 任務在這之間離開了草稿                              | 離開編輯，說明任務狀態已改變；檢視狀態照重讀到的設定顯示，它就是發布時用的那一份                                                             |
| `getTaskSettingsDetail`  | `403`、`404`                               | 失去這個任務的權限，或任務不在了                    | 任務詳情既有的無權限或找不到畫面                                                                                                             |
| `getTaskDataset`，或再按 | `403`，而 `getTaskSettingsDetail` 是 `200` | 「05 資料匯入與版本」的格被關掉，或不再是專案負責人 | 重讀 `getTask`：看不到或不能編輯任務就照上一列；還能編輯就離開編輯、回到檢視狀態，寫沒有權限的那一句。不猜這次有沒有成立，筆數照重讀到的顯示 |
| 任一個                   | 連不上、`5xx`                              | 還是不知道                                          | 留在編輯，內容都在，請他稍後再試                                                                                                             |

三種離開編輯的情況都丟掉瀏覽器裡的新檔案、分類與審查：已經沒有地方可以送。

結果不明之後再按而得到 `409 TASK_SETTINGS_CONFLICT` 時，也用同一張表判斷，否則會把自己剛存好的當成別人改的。唯一分不出的是同一個人在兩個分頁換上同一批檔案，而那時結果相同。

## 哪些設定跟著新資料集

### 誰算什麼

| 設定                                   | 瀏覽器                                                         | 平台                                                                                   | 為什麼兩邊相同                                                                          |
| :------------------------------------- | :------------------------------------------------------------- | :------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------- |
| 欄位的用途                             | 移除檔案時重設並再猜一次輸入；補上時保留新檔案裡有的（決定 6） | **只驗，不改**：欄位存在、在每個有紀錄的檔案都可公開、輸入與背景沒有缺值、輸入數量符合 | 平台只收最後的結果，不重做瀏覽器的步驟；不合就拒絕，不默默改掉                          |
| 清單標題                               | 不再合法時退回自動並說明                                       | 只驗：是輸入或背景；或名稱叫 `id` 而用途不是輸出                                       | 同上                                                                                    |
| 對話串對應                             | 重新偵測、預填，使用者確認                                     | 只驗：那一欄用途是輸入；四個子欄位至少在一則發言裡出現過                               | 偵測只有瀏覽器一份，已匯入的部分由平台給前 20 筆的「形狀」，見 §編輯時讀得到什麼        |
| 每回合抽樣筆數                         | **不算預設值**，只給筆數                                       | `plan_resets` 算，影響確認與儲存呼叫**同一個函式**                                     | 差別只可能來自筆數；兩邊的讀檔規則跑同一份案例檔。仍不同時以平台的為準、照存（決定 10） |
| 目標門檻                               | —                                                              | 只有三組選擇也改了才重設（既有規則）                                                   | 同一個函式                                                                              |
| 項目對名稱                             | 名稱是空字串時顯示輸入欄位的名稱（既有）                       | 重設成空字串；條件見下                                                                 | 平台不存欄位名稱，沒有舊名稱可以殘留（03-03-S154）                                      |
| 標記設定、標記說明、審核設定、資料隔離 | 不動                                                           | 不動（決定 7）                                                                         | —                                                                                       |
| 資料列來源、宣告的總筆數               | 全部是新檔案時可選；有保留的檔案時不能改（決定 4）             | 有保留的檔案而 `rowSource` 不同就拒絕；總筆數一律存平台數的                            | —                                                                                       |

- **抽樣筆數**：`plan_resets(..., record_count)`。沒給 `record_count` 是今天的行為。給了就一律重算 `suggested_sampling(總筆數, 大分類的比例)`，不管三組選擇有沒有改；值真的不同才列出並標明已重設。
- **項目對名稱重設的條件**，任一成立：輸入類型改了（既有）；移除了已匯入的檔案；用途是輸入的欄位**集合**改了。只追加欄位相同的檔案時不變。比集合就夠：順序來自資料集（§欄位的順序），資料集沒換就不變，移除檔案時本來就會重設，只追加時沿用原本第一個檔案的順序。第三個條件也用在 `updateTaskBasicInfo`：沒有用途的欄位現在可以改成輸入，不重設就會留下舊名稱（規格 03-02 §項目對名稱 第 7 條）。
- **欄位的順序**另存一份清單，見 §欄位的順序。
- **確認**：換檔一律先問（03-03 §編輯 第 20 條），所以 `updateTaskDataset` 一律要 `acknowledgeResets: true`，在第 4 步就檢查。不等平台數完才說「要確認」：那時幾百 MB 已經傳完了。
- 影響確認的筆數是「保留的檔案由平台從資料庫加總」加「瀏覽器數的新檔案筆數」。

### 檢查已匯入的檔案

新檔案由 `prepare` 檢查；保留的檔案由 `bound_files` 檢查，**不重開來源檔**。

| 檢查                             | 怎麼做                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| :------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 用途、清單標題、對話串那一欄     | 在保留的、有紀錄的每一批都屬於「可公開」；不是就 `not_a_column`（D9）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 新改成輸入或背景的欄位有沒有缺值 | 只查**這次才變成**輸入或背景的欄位。以既有的 `public_pages` 逐頁讀公開的部分，在執行緒裡解析；滿 20 筆就停。原本就是輸入或背景的在存入時驗過，已定版的內容不會變，不重掃。`updateTaskBasicInfo` 要掃時也先 rollback 再等名額，寫入仍由條件式 `UPDATE` 擋                                                                                                                                                                                                                                                                                                                                                          |
| 對話串的子欄位                   | **對應有改，或移除了已匯入的檔案**，就掃保留的檔案（同一趟掃描），找到的才算。**兩者都沒有**（只追加檔案）就不掃，把存著的子欄位當成已找到，因為它們在匯入時驗過、檔案也都還在。結果放進 `KeptFiles.nested_found` 交給 `prepare`，和新檔案找到的合起來判斷；沒有新檔案時由 `check_kept` 自己判斷。都沒有才是 `not_a_column`，位置是 `threadFields.text`、`.speaker`、`.turnId` 或 `.replyTo`，和建立任務相同（換檔時前面有 `payload.`）。`updateTaskBasicInfo` 今天只核對第一層的那一欄，本單補上；影響試算不掃，所以不查。#1199 到本單之間改過對應的草稿，存著的子欄位可能沒驗過，下次改對應或移除檔案時才會查到 |
| 新檔案的欄位和已匯入的一致       | 比 `content_digests.columns`（#1199 已有，全部欄位名稱的摘要），不必把受保護的名稱讀出來。不同就 `columns_differ`，不說差在哪裡                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 檔案數、合計大小、總筆數         | 保留的加新的一起算：10 個、400 MB、200,000 筆                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

版本已定版，所以第 4 步讀到的結果到第 8 步仍然成立；綁定換了的話 `updated_at` 會不同，第 8 步擋下。

### 沒有動到檔案的儲存

`updateTaskBasicInfo` 與 `createTaskBasicInfoImpact` 的改變：

| 今天                                           | 之後                                                                               |
| :--------------------------------------------- | :--------------------------------------------------------------------------------- |
| 欄位只能是存著的                               | 可以是綁定版本裡**每個檔案都可公開**的欄位，所以沒有用途的能改回輸入或背景         |
| 清單標題沿用存著的；那一欄改成輸出或不使用就擋 | 送來的 `listTitle` 一起存；規則同上表                                              |
| 沒有檢查缺值                                   | 新改成輸入或背景的欄位要全部有值，由平台看全部紀錄。影響試算**不掃**，只在儲存時掃 |
| 沒有資料集也能存                               | `400 dataset_required`（決定 5）。其他四個區塊不變                                 |

`listTitle` 是新的必填欄位：沒有更新的舊分頁送來會是 `422`，內容留著。選填的話，舊分頁會在不知情下把清單標題清掉或留錯。

建立任務的 `_list_title` 今天收「不使用」的任何欄位當清單標題，規格只准 `id`；三條路改用同一個函式，一起修。

## 欄位的順序

`config_payload.field_role_map{}` 是物件，PostgreSQL 的 `jsonb` 會重排它的鍵，瀏覽器也會把整數樣子的鍵（`"2"`、`"1"`）排到最前面。「第一個輸入欄位」與項目對的先後因此在兩種資料庫可能不同。

- **存法**：`config_payload` 多一個鍵 `field_order[]`：有用途的欄位名稱，照宣告的順序，和 `field_role_map{}` 的鍵恰好相同。`build_config_payload` 多一個必填的具名參數 `field_order`。
- **順序從哪裡來**：可公開欄位的清單，也就是畫面上欄位表由上到下的順序。依序找：**第一個有紀錄的保留檔案**存著的那一份；沒有這種檔案時（沒有保留任何檔案，或保留的都是零筆），用 `PreparedImport.public_columns`，也就是這次第一個有紀錄的新檔案送來的 `classification.public`。有用途的欄位在每個有紀錄的檔案都要可公開，所以這份清單一定包含它們。**請求不多欄位**：清單已經在請求裡，再收一份就要多檢查兩份是否一致。
- **沒有新資料集時**：工作 10.1 之前還能不帶資料集建立任務，那時照 `fieldRoles` 送來的鍵順序存。只存基本資料、沒有換檔時，存著的順序不變；這次才有用途的欄位，插在它於可公開清單裡的位置。
- **誰寫**：建立任務、`updateTaskDataset`、`updateTaskBasicInfo` 每次都寫。`updateTaskLabelConfig` 原樣帶過去，原本沒有就不加。
- **誰讀**：`StoredSettings.field_roles` 依它排；沒有這個鍵的舊版本照物件的順序，不補寫，因為設定版本不可變。#1258 的摘要、#1279 的題目與 #778 的兩段都經過它，不必各自排。
- **給畫面**：`getTaskSettingsDetail` 多 `fieldOrder`，因為回應的 `fieldRoles` 是物件，到了瀏覽器順序照樣會變。檢視狀態與審核員讀不到 `getTaskDataset`，只能靠它。
- 舊草稿第一次儲存基本資料時，設定會因為多了這個鍵而多一個版本，即使使用者什麼都沒改。

測試在兩種資料庫各跑一次：欄位名稱用 `"2"`、`"1"`，以及依長度重排會對調的兩個名稱；另一例的設定沒有這個鍵。

## 編輯時讀得到什麼

兩個端點都只給**現在能編輯這個任務**的專案負責人：依序看 `task.detail.edit`、`dataset.ingestion.view`、任務是草稿。規格 05-03 Q26 只准在編輯草稿的基本資料時讀檔名與大小；不能編輯的人直接呼叫端點也讀不到。

**編輯「基本資料」時**，`getTaskDataset`：

| 給什麼                                                    | 範圍                                                                   | 用在哪裡                       |
| :-------------------------------------------------------- | :--------------------------------------------------------------------- | :----------------------------- |
| 版本號、總筆數、資料列來源                                | 綁定的那一版                                                           | 斷線後的判斷；資料列來源只顯示 |
| 每個來源檔的順序、檔名、大小、筆數                        | 至多 10 個                                                             | 檔案清單（S96）                |
| 欄位：名稱、出現過的型別、有值與缺值的筆數、缺值的前 3 筆 | **每一個有紀錄的檔案都可公開**的欄位；依分類清單的順序                 | 欄位表、用途的回饋             |
| 前 3 筆紀錄                                               | 同一組欄位的完整值                                                     | 欄位表顯示 2 筆、清單標題 3 筆 |
| 前 20 筆的對話串形狀                                      | 同一組欄位裡是「物件的清單」的；只有子欄位的名稱與四個是非，**沒有值** | 對話串偵測（S99、S340）        |

**編輯「標記設定」時**，`getTaskLabelPreview`：

| 給什麼                         | 範圍                                 | 用在哪裡                                       |
| :----------------------------- | :----------------------------------- | :--------------------------------------------- |
| 第 1 筆紀錄                    | 只有**存著的**用途是輸入或背景的欄位 | 標記預覽（S114、S115）                         |
| 那些欄位的名稱，輸入與背景分開 | 依分類清單的順序                     | 哪一欄是主文、哪一欄是背景；項目對名稱的退回值 |

- **沒有**檔名、大小、來源、筆數、版本號，也沒有用途是輸出或沒有用途的欄位。S115 由平台保證，不靠畫面略過。
- 查詢只取一列，不掃全部紀錄，也不選來源檔的檔名與大小。
- 用途在「標記設定」改不了，所以用存著的就夠。

兩者共同的規則：

- 偵測要看前 20 筆，決定 1 只准給 3 筆內容，所以另給形狀。格式和瀏覽器自己的 `ShapeRow` 相同，兩邊接起來跑同一個 `detectDialogue`。上限也相同：每個欄位至多 100 個子欄位，名稱超過 200 個 UTF-16 單位的不列。
- 第 3 筆也給完整的公開欄位，因為清單標題可以換成任何一個合法的欄位；欄位表仍只畫 2 筆。
- 單筆至多 1 MB，所以 3 筆至多約 3 MB。
- 紀錄以**一段 JSON 文字**回傳，由存著的原文切出可公開的欄位（和 #1199 改分類時同一種切法），瀏覽器自己解析。若由平台解開再組回去，`1.10`、很大的整數會變樣，單獨的代理字元會讓整個回應變成 `500`；給原文，結果就和瀏覽器自己讀那個檔案相同。
- 名稱含單獨代理字元或 NUL 的欄位不列：它本來就存不進任務設定。
- 缺值的那幾筆帶來源順序與來源行序；`id` 是可公開的欄位時另帶它的值，否則是 `null`，不說原因。
- **兩個都不給**：原始檔、第 4 筆以後的內容、受保護欄位的名稱與欄數、「還有幾欄沒列出來」、分類、審查、證明文件、切分、缺答案的筆數、舊版本。
- 欄位在甲檔可公開、在乙檔受保護時，整欄不列，甲檔的值也不給。
- 只選前 1、3 與 20 筆的查詢帶 `LIMIT`，走既有的唯一索引 `(dataset_import_batch_id, source_row_no)`。
- 審核員打開設定分頁時兩個都不呼叫；呼叫了是 `403`。

**權限那一格被關掉**（決定 14）：

| 哪一格                        | 讀取                    | 換檔與影響確認 | 其他基本資料與四個區塊               |
| :---------------------------- | :---------------------- | :------------- | :----------------------------------- |
| `dataset.ingestion.create` 關 | 照常                    | `403`          | 照常                                 |
| `dataset.ingestion.view` 關   | `403`；總筆數仍在設定裡 | `403`          | 照常，但畫面拿不到沒有用途的欄位名稱 |
| `task.detail.edit` 關         | `403`                   | `403`          | 都不能改（既有）；檢視照常           |

換檔也要 `view`：看不到現在有哪些檔案，就沒辦法確認要換掉什麼。`getTask` 的 `viewer` 多兩個布林，畫面不必靠試錯知道。沒有資料集的舊草稿遇到這兩格關掉時，基本資料整塊不能存，因為一定要先補上資料集（決定 5 的後果）。

## 分層與類別

### `backend/app/modules/dataset/`

| 層         | 檔案                                              | 狀態 | 做什麼                                                                                                                                                                                                           |
| :--------- | :------------------------------------------------ | :--- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Service    | `service/replacing.py`                            | 新增 | `DatasetReplacementService.replace_files`：沒有舊版本就 `write`，有就 `open_successor` 加 `seal`，回同一個 `SealedVersion`                                                                                       |
| Service    | `service/bound_files.py`                          | 新增 | `kept_files`、`check_kept`、`usable_columns`                                                                                                                                                                     |
| Service    | `service/version_preview.py`                      | 新增 | `version_preview`；`first_public_record`：第 1 筆裡指定的欄位                                                                                                                                                    |
| 純函式     | `column_profiles.py`                              | 新增 | 型別、缺值、對話串形狀；和瀏覽器的 `field-profile.ts`、`record-views.ts` 同一套規則                                                                                                                              |
| Repository | `repository/public_contents.py`                   | 新增 | 來源檔的四個欄位、可公開欄位的交集、前幾筆、`public_pages`（由 `repository/drafts.py` 搬來，兩邊共用）                                                                                                           |
| 匯入       | `import_plan.py`、`prepared_import.py`            | 修改 | `ImportPlan` 多 `kept: KeptFiles`，預設是空的：筆數預算、合計大小、檔案數、欄位摘要與對話串子欄位都從它開始算。`createTask` 不帶，行為不變。`PreparedImport` 多 `public_columns`：第一個有紀錄的檔案的可公開清單 |
| Service    | `service/drafts.py`、`importing.py`、`sealing.py` | 沿用 | 簽章與行為不改                                                                                                                                                                                                   |

`public_contents` 只取分類清單裡 `public` 那一份（`classification_manifest -> 'public'`），再算交集，所以**受保護的名稱不離開資料庫**。比對新檔案的欄位時同樣只取 `content_digests` 的 `columns`。兩個鍵都寫成 SQL 裡的字面值，不用綁定參數，洩漏掃描才認得出只取了這兩個。

### `backend/app/modules/task/`

| 檔案                                                                        | 狀態 | 改什麼                                                                                                      |
| :-------------------------------------------------------------------------- | :--- | :---------------------------------------------------------------------------------------------------------- |
| `router/dataset.py`                                                         | 新增 | 四個端點；`require_dataset_replacement` 依序取三個 grant                                                    |
| `dataset_form.py`                                                           | 新增 | 換檔的 multipart：`payload`、`datasetFiles`、`reviewEvidence`；段的定義由 `creation_form.py` 抽出共用       |
| `schemas/dataset.py`                                                        | 新增 | 讀取、影響與換檔的模型；每檔的宣告沿用 `TaskCreateDatasetFileFields`                                        |
| `service/dataset_update.py`                                                 | 新增 | `TaskDatasetUpdateService`                                                                                  |
| `service/dataset_reading.py`                                                | 新增 | `TaskDatasetReadingService`                                                                                 |
| `service/dataset_import_plan.py`                                            | 新增 | 由 `service/task_create.py` 搬出 `_plan`、`_uploads`、`_dataset_problems`，兩條路共用                       |
| `task_dataset_rules.py`                                                     | 修改 | `used_columns` 改收用途、清單標題、對話串三項，不綁建立的請求模型；沒有資料集的建立回 `incomplete_dataset`  |
| `task_settings_rules.py`、`task_settings_resets.py`、`task_create_rules.py` | 修改 | §哪些設定跟著新資料集；`StoredSettings.field_roles` 依 `field_order[]` 排                                   |
| `service/settings_update.py`                                                | 修改 | §沒有動到檔案的儲存；條件式寫入的 `_write` 拆到 `service/settings_write.py` 給換檔共用（這個檔案已 434 行） |
| `repository/settings.py`                                                    | 修改 | 讀 `dataset_version_id`；`bind_dataset` 由 `repository/creation.py` 搬來，多一個 `expected`                 |
| `service/task_create.py`、`task_create_payload.py`、`task_create_rows.py`   | 修改 | 先找重送紀錄，再擋沒有資料集的請求，所以部署前建好的任務重送仍認得出來；三個檔一起寫 `field_order[]`        |
| `service/detail.py`、`schemas/detail.py`                                    | 修改 | `viewer` 多兩個布林                                                                                         |
| `service/settings.py`、`schemas/settings.py`                                | 修改 | 回應多 `fieldOrder`                                                                                         |
| `service/problems.py`                                                       | 修改 | 五個新的規則代碼                                                                                            |

### 共用

| 項目                    | 處理                                                                                                                                                                                                                                          |
| :---------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 沿用 `core`             | `require_permission`、`Authorizer.task_cells`、`UploadStorage`、`AuditRecorder`（經 `seal`）、`Clock`、`get_db`、`bulk_write`（沒有保留的檔案時）                                                                                             |
| 沿用 `task`             | `multipart_form`（帶 `too_large=TaskSettingsRequestTooLargeError`、`invalid=TaskSettingsInvalidError`）、`validated_body`（含 `U+0000` 的檢查）、`TASK_DRAFT_ONLY`、`explain_refusal`、`commit_outcome_unknown`、`TaskSettingsService.detail` |
| `app/main.py`           | CORS 允許的標頭加 `X-Expected-Revision`；`app.state` 多 `dataset_replacement_service`，和既有的 `dataset_import_service` 共用同一個，所以建立與換檔**合起來**同時至多兩個在讀檔；另有 `dataset_scan_limiter` 給掃描用                         |
| `ignore_imports` 加四條 | `app.modules.task.service.{dataset_update, dataset_reading, dataset_import_plan, settings_update} -> app.modules.dataset.service`                                                                                                             |
| 匯入契約                | 兩條受保護內容的契約不動，沒有新的例外                                                                                                                                                                                                        |
| 新的共用元件            | 沒有。搜過 `app/core/` 與 `task`：`EXPECTED_ACCOUNT_HEADER` 是同類的標頭，但比對的是帳號，不能共用                                                                                                                                            |

```mermaid
classDiagram
  direction LR
  class update_task_dataset {
    <<router, 新增>>
  }
  class create_task_dataset_impact {
    <<router, 新增>>
  }
  class get_task_dataset {
    <<router, 新增>>
  }
  class get_task_label_preview {
    <<router, 新增>>
  }
  class TaskDatasetUpdateService {
    <<task service, 新增>>
    +precheck(grant AccessGrant, revision str) None
    +impact(grant AccessGrant, draft TaskDatasetImpactDraft, locale str) TaskBasicInfoImpactData
    +replace(grant AccessGrant, revision str, form TaskDatasetForm, locale str) TaskSettingsDetailData
  }
  class TaskDatasetReadingService {
    <<task service, 新增>>
    +get(grant AccessGrant) TaskDatasetData
    +label_preview(grant AccessGrant) TaskLabelPreviewData
  }
  class TaskSettingsUpdateService {
    <<task service, 修改>>
    +impact(grant, draft, locale) TaskBasicInfoImpactData
    +update_basic_info(grant, update, locale) TaskSettingsDetailData
  }
  class DatasetReplacementService {
    <<dataset service, 新增>>
    +replace_files(db AsyncSession, kept KeptFiles, prepared PreparedImport | None, stored StoredFiles | None, context ImportContext) SealedVersion
  }
  class BoundFiles {
    <<dataset service 函式, 新增>>
    +kept_files(db, version_id UUID | None, ordinals) KeptFiles
    +check_kept(db, kept KeptFiles, needs ColumnNeeds, scan KeptScan) KeptCheck
    +usable_columns(db, version_id UUID) tuple~str~
  }
  class VersionPreviewReader {
    <<dataset service 函式, 新增>>
    +version_preview(db, version_id UUID) VersionPreview
    +first_public_record(db, version_id UUID, columns) PublicRecord | None
  }
  class DatasetImportService {
    <<dataset service, 沿用>>
    +check(files, evidence, plan) list~DatasetProblem~
    +prepare(files, plan) PreparedImport
    +store(prepared, evidence, dataset_id) StoredFiles
  }
  class DatasetDraftService {
    <<dataset service, 沿用>>
    +open_successor(db, base_version_id, kept_ordinals, prepared, stored, context) UUID
  }
  class DatasetSealingService {
    <<dataset service, 沿用>>
    +seal(db, version_id, context) SealedVersion
  }
  class PublicContentRepository {
    <<repository, 新增>>
    +sources(version_id UUID) list~SourceFacts~
    +public_columns(version_id UUID, ordinals) tuple~str~
    +first_items(version_id UUID, limit int) list~PublicRow~
    +public_pages(batch_id UUID, max_rows int, max_length int) AsyncIterator~list~
  }
  class TaskSettingsRepository {
    <<repository, 修改>>
    +find_settings(task_id UUID) TaskSettingsRow | None
    +update_current(task_id, expected_updated_at, leader_user_id, values, now) bool
    +bind_dataset(task_id, version_id, expected UUID | None, condition) bool
  }
  class Task {
    <<model>>
    +id UUID
    +status str
    +dataset_version_id UUID | None
    +updated_at datetime
  }
  class DatasetImportBatch {
    <<model>>
    +dataset_version_id UUID
    +source_ordinal int
    +source_name str
    +source_byte_size int
    +item_count int
  }
  update_task_dataset --> TaskDatasetUpdateService
  create_task_dataset_impact --> TaskDatasetUpdateService
  get_task_dataset --> TaskDatasetReadingService
  get_task_label_preview --> TaskDatasetReadingService
  TaskDatasetUpdateService --> DatasetImportService
  TaskDatasetUpdateService --> DatasetReplacementService
  TaskDatasetUpdateService --> BoundFiles
  TaskDatasetUpdateService --> TaskSettingsRepository
  TaskSettingsUpdateService --> BoundFiles
  TaskSettingsUpdateService --> TaskSettingsRepository
  TaskDatasetReadingService --> VersionPreviewReader
  TaskDatasetReadingService --> TaskSettingsRepository
  DatasetReplacementService --> DatasetDraftService
  DatasetReplacementService --> DatasetSealingService
  DatasetReplacementService --> DatasetImportService
  BoundFiles --> PublicContentRepository
  VersionPreviewReader --> PublicContentRepository
  PublicContentRepository --> DatasetImportBatch
  TaskSettingsRepository --> Task
```

`KeptFiles` 有資料集與版本的識別碼、保留的順序、筆數、大小、欄位摘要，以及 `nested_found`：已找到的對話串子欄位。它沒有受保護的名稱，也沒有檔名：`kept_files` 的查詢只取順序、筆數、`source_byte_size` 與 `content_digests -> 'columns'`，不取 `source_name`；子欄位屬於可公開的欄位，也不進 `repr`。`KeptScan` 說這次要掃什麼：剛變成輸入或背景的欄位，以及 `known_nested`（存著的子欄位；要掃時是 `None`）。`KeptCheck` 是補上 `nested_found` 的 `KeptFiles` 加上問題清單。沒有資料集時識別碼是新產生的、其餘是空的，所以補上與換檔走同一條路。

## 關鍵情境

共同的前段（每張圖省略）：沒登入 `401`；在任務沒有生效角色 `404`；有角色而格不通過 `403`；不是草稿 `409`。四者都先於讀 body。

### Scenario: 換檔案就是後繼版本

05-03-S67。

```mermaid
sequenceDiagram
  participant Client
  participant Router as update_task_dataset
  participant T as TaskDatasetUpdateService
  participant D as dataset service
  participant F as UploadStorage
  participant DB
  Client->>Router: PUT …/task-dataset（X-Expected-Revision）
  Router->>T: precheck(grant, revision)
  T->>DB: 讀任務；ROLLBACK
  alt revision 不同
    T-->>Client: 409 TASK_SETTINGS_CONFLICT（沒有讀 body）
  end
  Router->>Router: 收 payload、datasetFiles、reviewEvidence
  Router->>T: replace(grant, revision, form)
  T->>DB: 重讀任務；保留檔案的事實；ROLLBACK
  T->>D: prepare：逐檔讀、檢查、算摘要
  D-->>T: 平台數的筆數
  T->>T: plan_resets、新的 config_payload
  T->>F: 來源檔、證明文件：stage、publish
  T->>DB: BEGIN；UPDATE task（草稿、updated_at 沒變、仍是負責人）
  alt 0 列
    T->>DB: 重讀原因；ROLLBACK
    T->>F: 刪掉這次的兩批
    T-->>Client: 404／403／409
  else 1 列
    T->>DB: 重看三格；新增設定版本
    T->>D: replace(kept, prepared, stored)
    D->>DB: 鎖資料集、開第 2 版、複製保留的、寫新的、定版、一筆稽核
    T->>DB: 綁定（已定版、仍綁著第 1 版）；讀回設定；COMMIT
    T->>F: retain
    T-->>Router: TaskSettingsDetailData
    Router-->>Client: 200
  end
```

### Scenario: 沒有資料集的草稿可以補上

03-03-S368。同上一張，差別只有：`kept_files` 得到空的，`replace` 走 `write`（新的資料集、第 1 版），綁定的條件是「仍沒有綁定」。用途與清單標題由瀏覽器保留（決定 6），平台照常驗。

```mermaid
sequenceDiagram
  participant Client
  participant Router as update_task_dataset
  participant T as TaskDatasetUpdateService
  participant D as dataset service
  participant DB
  Client->>Router: PUT …/task-dataset（keptSources 是空的）
  Router->>T: replace
  T->>D: kept_files(None, []) → 空的，新的資料集識別碼
  T->>D: prepare、store
  T->>DB: BEGIN；UPDATE task（同一個條件）
  T->>D: replace → write：資料集、第 1 版、批次、項目、定版
  T->>DB: 綁定（dataset_version_id IS NULL）；COMMIT
  Router-->>Client: 200（totalItemCount）
```

### Scenario: 只改資料集不動目標門檻

03-03-S365。

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task_dataset_impact
  participant T as TaskDatasetUpdateService
  participant D as dataset service
  participant DB
  Client->>Router: POST …/task-dataset-impacts（keptSources、newRecordCount）
  Router->>T: impact(grant, draft)
  T->>DB: 讀任務，比對 revision
  T->>D: kept_files：保留檔案的筆數
  T->>T: plan_resets(record_count = 保留的 + newRecordCount)
  T->>DB: ROLLBACK（只讀）
  Router-->>Client: 200：只有會變的 samplingValue，沒有目標門檻
  Client->>Router: 使用者確認後 PUT …/task-dataset
  Note over T: 同一個 plan_resets，筆數改成平台數的
```

### Scenario: 資料集至少要留一個

03-03-S95。`keptSources` 與 `datasetFiles` 都是空的，或沒有資料集的任務只存基本資料。

```mermaid
sequenceDiagram
  participant Client
  participant Router as update_task_dataset／update_task_basic_info
  participant T as service
  participant DB
  Client->>Router: 沒有任何檔案的儲存
  Router->>T: 儲存
  T->>DB: 讀任務；ROLLBACK
  T-->>Client: 400 TASK_SETTINGS_INVALID（dataset_required）；綁定不變
```

### Scenario: 換上的檔案要分類與審查才能儲存

03-03-S367，平台那一半：繞過畫面直接送。

```mermaid
sequenceDiagram
  participant Client
  participant Router as update_task_dataset
  participant T as TaskDatasetUpdateService
  participant D as dataset service
  Client->>Router: PUT，新檔案少一欄分類，或審查沒填
  Router->>T: replace
  alt 不必讀檔就看得出來（審查、重複、宣告的個數）
    T-->>Client: 400（檔案序號與代碼）
  else 讀完才知道（有欄位沒分類、受保護卻有用途、切分值不合法）
    T->>D: prepare
    D-->>T: 問題（只有序號、行序、代碼）
    T-->>Client: 400
  end
  Note over T: 沒有存檔案、沒有開交易；綁定不變
```

### Scenario: 已上傳的檔案一檔一列

03-03-S96、S99、S340 與 05-03-S68 用同一次讀取。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as task.detail.edit → dataset.ingestion.view → 草稿
  participant Router as get_task_dataset
  participant S as TaskDatasetReadingService
  participant P as version_preview
  participant DB
  Client->>Auth: GET …/task-dataset
  alt 審核員、只有標記員身分，或兩格之一被關掉
    Auth-->>Client: 403
  else 專案負責人（兼任標記員也相同）
    Auth->>Router: grant
    Router->>S: get(grant)
    S->>DB: 任務綁定的版本
    alt 沒有資料集
      S-->>Client: 200（dataset 是 null）
    else
      S->>P: version_preview(version_id)
      P->>DB: 來源檔四欄；可公開欄位的交集
      P->>DB: 逐頁讀公開的部分；前 3 筆、前 20 筆的形狀、每欄的型別與缺值
      P-->>S: 只含可公開欄位的結果
      S-->>Client: 200
    end
  end
```

### Scenario: 預覽不取 Output 欄位

03-03-S115；S114 用同一次讀取。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as task.detail.edit → dataset.ingestion.view → 草稿
  participant Router as get_task_label_preview
  participant S as TaskDatasetReadingService
  participant P as first_public_record
  participant DB
  Client->>Auth: GET …/task-label-preview
  alt 審核員、只有標記員身分，或兩格之一被關掉
    Auth-->>Client: 403
  else 專案負責人（兼任標記員也相同）
    Auth->>Router: grant
    Router->>S: label_preview(grant)
    S->>DB: 任務綁定的版本、存著的用途
    alt 沒有資料集
      S-->>Client: 200（record 是 null）
    else
      S->>P: 只帶輸入與背景的欄位
      P->>DB: 可公開欄位的交集；最前面一列（LIMIT 1）
      P-->>S: 只含那些欄位的文字
      S-->>Client: 200
    end
  end
```

### Scenario: 繞過畫面也擋得住

03-02-S253。少一欄分類、把輸入欄位標成受保護，#1199 已擋。本單補第三種：完全不帶資料集。

```mermaid
sequenceDiagram
  participant Client
  participant Router as create_task
  participant T as TaskCreateService
  participant DB
  Client->>Router: POST /tasks（沒有 payload.dataset，也沒有檔案）
  Router->>T: create
  T->>DB: 找重送紀錄；ROLLBACK
  alt 24 小時內、內容相同的重送
    T-->>Client: 200，原本的任務
  else
    T-->>Client: 400 TASK_CREATE_INVALID（incomplete_dataset），什麼都沒留下
  end
```

### Scenario: 缺答案時告訴負責人是哪幾筆

05-03-S60、S61。平台端由 #1199 的工作 8.3 做，本單只加畫面。序列圖見 `openspec/changes/dataset-import/system-design.md` §測試集沒答案就擋下發布，不重畫。

| 誰按下發布                       | 得到                                                               |
| :------------------------------- | :----------------------------------------------------------------- |
| 專案負責人，在這個任務不是標記員 | 總筆數，加前 50 筆的來源檔順序與來源行序；沒有檔名、欄位名稱與內容 |
| 專案負責人，也是標記員           | 只有總筆數                                                         |
| 其他人                           | 不能發布，`403` 或 `404`，不說原因                                 |

位置只出現在那一次的 `400`，不進 log、稽核與概覽。畫面照平台的編號寫，**不得用 `getTaskDataset` 的來源清單把順序換成檔名**，因為規格 05-03 §誰讀得到什麼 第 6 條不准。

## 上限、時間與量測

| 項目                                           | 值                                                                                                                                                                                                                                                                                               | 在哪裡                                                           |
| :--------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------- |
| 換檔的請求內容                                 | 602 MB：`payload` 2、來源檔 400、證明文件 200                                                                                                                                                                                                                                                    | `dataset_form.py`；`413 TASK_SETTINGS_REQUEST_TOO_LARGE`         |
| nginx                                          | 新增 `^/api/v1/tasks/[^/]+/task-dataset$`：`client_max_body_size 610m`、不緩衝請求、收與等各 300 秒；`task-dataset-impacts` 加進既有的 3m 那一段                                                                                                                                                 | `frontend/nginx.conf`，不放寬其他路徑                            |
| 瀏覽器的等待                                   | 建立與換檔都改成 15 分鐘                                                                                                                                                                                                                                                                         | 400 MB 在 10 Mbps 光上傳就要五分半                               |
| 瀏覽器等掃描                                   | `getTaskDataset` 與 `updateTaskBasicInfo` 等 60 秒；瀏覽器現在一般的請求只等 15 秒                                                                                                                                                                                                               | 等名額加掃描可能超過 15 秒。nginx 對基本資料的儲存是預設的 60 秒 |
| Lite 層上別人的寫入                            | SQLite 整個資料庫同時只有一個寫入者，所以複製時不只別人的儲存，登入、更新登入狀態與背景工作的寫入都要等它 commit，最久約 50 秒；連續兩個接近 50 秒的寫入，會讓第三個等滿 60 秒而失敗。瀏覽器一般的請求只等 15 秒，會先逾時。#1199 的匯入也有同樣的情況。換檔本身結果不明時照 §結果不明時怎麼判斷 | 不改；讀取不等。PostgreSQL 只鎖任務那一列                        |
| 磁碟                                           | 換檔期間 Lite 層另要約一份新版本大小的空間（`-wal` 檔），加上 SQLite 自己的暫存檔；之後 `-wal` 縮回 64 MB                                                                                                                                                                                        | 寫進部署文件                                                     |
| 登入權杖                                       | 只在開始時看一次，上傳到一半過期不影響這次                                                                                                                                                                                                                                                       | 第 8、9 步重看的是任務角色與權限                                 |
| 同時讀檔                                       | 建立加換檔合起來至多 2 個                                                                                                                                                                                                                                                                        | 既有的 `CapacityLimiter`                                         |
| 掃描已匯入的內容（`getTaskLabelPreview` 不掃） | **自己的名額，同時至多 2 個**（`MAX_CONCURRENT_SCANS`，每個行程一個 `app.state.dataset_scan_limiter`），不和匯入共用。先 rollback 放開連線，拿到名額才開始查詢；每一頁在預設的執行緒池裡解析                                                                                                     | 不占事件迴圈；等待時沒有占住連線                                 |

掃描指 `getTaskDataset`，以及儲存時對缺值與對話串子欄位的檢查。名額是 2 個的理由：

- 不和匯入共用：一次匯入可能占住名額一分鐘，兩個匯入進行時，別人按「編輯」會等到逾時。
- 不是 1 個：一個大資料集的掃描會讓所有人等它。
- 不再多：解析是純 CPU，在同一個 Python 行程裡輪流跑，更多名額只會讓每一個都變慢；每一個還占一條連線與約 8 MB 的一頁。

複製先量過一次：20 萬筆、353 MB，在開發機上合計 19 到 27 秒。**容器裡還沒有量過**，驗收時以 #1199 的 `scripts/measure-dataset-import.mjs` 加四種情況量（2 顆 CPU、1 GB、兩種編排）：

| 情況                                                              | 為什麼                                                                                                                                                                                                                     | 不過的話                                       |
| :---------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------- |
| 20 萬筆 370 MB 的版本追加一個小檔案                               | 兩句 `INSERT … SELECT` 複製兩張表加觸發器，而且不能用 `bulk_write`；寫入的時間 Lite 層 50 秒、正式層 60 秒內，和 #1199 的匯入相同（Lite 層別人的儲存要等它，最多等 60 秒；讀取不等）。期間的任務列表與健康檢查都要是 `200` | 停下來回報；不調低上限、不自行改設計           |
| 同一個版本的 `getTaskDataset`                                     | 每次編輯基本資料都掃全部公開內容；目標 15 秒內                                                                                                                                                                             | 改成匯入時算好存在批次，那就要一欄加 migration |
| 同一個版本，把一個沒有用途的欄位改成輸入再儲存                    | 同樣掃一遍                                                                                                                                                                                                                 | 同上                                           |
| 兩個接近上限的匯入正在讀檔，同時對同一個版本呼叫 `getTaskDataset` | 名額分開了，但仍共用 CPU；目標 30 秒內                                                                                                                                                                                     | 停下來回報；改成匯入時算好存在批次             |

每換一次檔，保留的資料列都會再複製一份，舊版本不刪（決定 19），磁碟只增不減。

## 測試怎麼接

不替換自己的程式（testing-agent-rules T4）。integration 走真的路由、授權與兩種資料庫。

| 要驗的                                     | 接在哪裡                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| :----------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 每一個資料庫寫入點失敗                     | SQLAlchemy engine 的 `before_cursor_execute` 與 `commit` 事件在第 n 句丟錯（驅動邊界）。每一次都比對：任務列、設定版本數、資料集五張表、稽核、兩個命名空間都和送出前相同                                                                                                                                                                                                                                                                                       |
| 儲存失敗                                   | 真的 `UploadStorage` 開在 `tmp_path`，把 `dataset-source` 或 `dataset-review` 目錄設成不可寫。**不沿用** #1199 替換 `UploadStorage` 方法的寫法                                                                                                                                                                                                                                                                                                                 |
| commit 的結果不明                          | PostgreSQL：另一條連線在 commit 前以 `pg_terminate_backend` 切斷；檢查檔案留著、每日工作之後清掉                                                                                                                                                                                                                                                                                                                                                               |
| 兩人同時換檔、換檔對發布、換檔對別的區塊   | PostgreSQL 用兩個真的連線與任務列的鎖排先後，兩種順序各一次；SQLite 依序。另在 SQLite 驗：換檔寫到一半時，任務列表與 `getTaskDataset` 不必等就回 `200`                                                                                                                                                                                                                                                                                                         |
| 收檔期間版本變了、權限那一格被關、離開草稿 | 送 body 用非同步產生器：先送 `payload`，測試改資料庫，再送檔案                                                                                                                                                                                                                                                                                                                                                                                                 |
| 收檔前就拒絕                               | 同一種產生器：斷言回應來時一段都沒被讀                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 時間                                       | 既有的 `clock` 參數                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| 兩邊的規則相同                             | `backend/tests/contracts/dataset_reading_cases.json` 每個案例補預期的型別與對話串形狀，後端與前端讀同一份；影響確認與儲存以同一組案例比對抽樣筆數                                                                                                                                                                                                                                                                                                              |
| 舊草稿                                     | `backend/tests/factories/` 與 `e2e/shared/task_db.py` 直接準備一個沒有資料集的草稿；路由不再建得出來。帶資料集的任務沿用 #1199 的 `task_create_dataset.send_dataset`、`factories/datasets.py`、`createDatasetTask` 與 `task_db.py add-dataset`                                                                                                                                                                                                                 |
| 筆數不同（03-02-S268、03-03-S383、S384）   | 兩邊用同一套讀檔規則，從畫面走不出不同的筆數，所以分兩半。**平台**：真的檔案加上不符的宣告。S268 送 50 筆的檔案、`datasetRecordCount` 100；S383 先以 `newRecordCount` 100 試算，再送 50 筆的檔案，確認總筆數 50、抽樣筆數以 50 換算；S384 以 `newRecordCount` 3 試算通過，再送 1 筆的檔案，得到 `too_few_records`、綁定不變。**畫面**：在網路邊界（MSW）回 `totalItemCount` 或 `datasetRecordCount` 是 50、或 `too_few_records` 的回應，確認那句話與停留的狀態 |
| 對話串的子欄位                             | 甲檔有 `speaker`、乙檔沒有，兩檔的第一層欄位相同，對應存著 `speaker`。**追加**：已匯入甲、對應不變、追加乙 → 成功，SQL 監聽確認沒有掃甲。**移除**：已匯入甲與乙、對應不變、移除甲 → `payload.threadFields.speaker`、`not_a_column`；對應拿掉 `speaker` 再送就成功。**兩樣一起**：移除甲、追加另一個有 `speaker` 的檔案 → 成功                                                                                                                                  |
| 掃描的名額                                 | 測試把匯入的名額占滿：讀取照樣完成。把掃描的名額占滿：第三個讀取在等的時候，連線池借出的連線數不增加，名額放開之後完成                                                                                                                                                                                                                                                                                                                                         |
| 失敗之後可以再來一次（05-03-S70、S71）     | 上面每一個失敗點之後，拿掉故障、以同一個 `revision` 再送一次，要成功：換檔得到後繼版本，補上得到新資料集的第 1 版                                                                                                                                                                                                                                                                                                                                              |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                        | 異動 | 摘要                                                                                        |
| :------------------------ | :--- | :------------------------------------------------------------------------------------------ |
| §03-03 換資料集（規劃中） | 新增 | 四個端點、分層表、類別圖、「換檔案就是後繼版本」一張 Sequence、交易與失敗的規則、欄位的順序 |
| §預期的跨模組呼叫         | 修改 | `task` → `dataset` 加上換檔、編輯時的讀取與基本資料的欄位檢查                               |
| §決策紀錄                 | 新增 | 一列，標為規劃                                                                              |

既有的 §03-02 新增任務、§03-03 調整任務設定、§dataset 正文只記已合併的程式，由實作後校正；新節寫出它們會怎麼變。`error-codes.mdx` 與 `endpoint-authorization.mdx` 寫在 `api-contract.md`。

## 資料模型異動

- 欄位字典：`docs/diagrams/architecture/data-table-dictionary.mdx`

| 表                    | 欄位             | 異動                     | 可逆性與兩種資料庫                                                                                                                                          |
| :-------------------- | :--------------- | :----------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task_config_version` | `config_payload` | 多一個鍵 `field_order[]` | 沒有 migration。退回舊程式時多的鍵沒有作用；舊的版本沒有這個鍵。`jsonb` 會重排物件的鍵，不會動清單，所以兩種資料庫讀到的順序相同。`content_digest` 會包含它 |

這個鍵的說明 #1279 已在它的分支寫進字典，標為規劃中。兩張單先合併的那一張帶進 `main`，另一張核對文字；「由請求以清單送來」那一句要改成本文件 §欄位的順序 的來源。ER 不畫 JSON 裡的鍵，不改。

其他都不動：Alembic 的 head 仍是 #1199 的那一個。查過的：來源檔大小（`source_byte_size`）、父版本、同一資料集一個草稿的部分唯一、一個版本至多綁一個任務（`uq_task_dataset_version_id`）、依批次與行序讀取的唯一索引，都已由 `a7c3e5190b42` 建立。

## 給使用者的介面說明

本次無共用元件異動。`app/core/` 的程式不改；CORS 的標頭清單在 `app/main.py`。本單是 `bulk_write` 的第二個呼叫者，它的限制怎麼守見 §順序與失敗時留下什麼。

## 權限檢查點

| 動作             | 檢查                                                                                                                                                 |
| :--------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------- |
| 換檔、影響確認   | `task.detail.edit` → `dataset.ingestion.view` → `dataset.ingestion.create` → `TASK_DRAFT_ONLY`。換檔在寫入的交易裡再看一次三格、狀態、有效專案負責人 |
| 編輯時的兩個讀取 | `task.detail.edit` → `dataset.ingestion.view` → `TASK_DRAFT_ONLY`                                                                                    |
| 不動檔案的儲存   | 不變：`task.detail.edit` → `TASK_DRAFT_ONLY`                                                                                                         |
| 建立             | 不變：`task.create`                                                                                                                                  |

對到 PRD §權限矩陣「05 資料匯入與版本」專案負責人 `R/C`、其他 `—`，與「03 任務詳情」`R/E`；沒有超出。審核員與標記員在上限外，角色設定也打不開。

**Hard Rule 5**：換檔、讀取與檢查只看欄位、用途與分類，不看任務要產出什麼。抽樣比例、輸入欄位數與項目名稱個數都來自既有的設定檔。測試以一個虛構的輸出類型與輸入類型走完換檔。

**Hard Rule 6**：標記員碰不到答案，靠三件事同時成立。

1. 平台只從可公開的交集取值，受保護的值沒有查詢選它；不是送到瀏覽器再藏。
2. 兼任標記員的專案負責人和其他專案負責人拿到**同樣少**的東西，所以不必靠角色遮蔽。唯一依角色不同的是發布被擋的位置。
3. 錯誤不能拿來試：已匯入的欄位只有「不是可用的欄位」一種答案（D9）；欄位不同只說不同。

負向測試（真的路由、兩種資料庫）。資料集帶記號：答案、切分、個資的值，三個受保護欄位的名稱，審查依據，證明文件的內容與檔名：

| 誰                                                       | 打什麼                                                                                          | 預期                                                                                                                                                                                                         |
| :------------------------------------------------------- | :---------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 專案負責人；**兼任標記員的專案負責人**                   | `openapi.json` 每一個操作（#1199 的 `test_dataset_leak_scan.py`，怎麼接見下方），含會失敗的換檔 | 本文與標頭找不到任何記號；同一個人加上標記員身分的前後，`getTaskDataset` 與 `getTaskLabelPreview` 的 `data` 完全相同                                                                                         |
| 同上兩個人                                               | 把受保護的欄名、不存在的欄名各當成用途、清單標題、對話串欄位送出；三個寫入端點都試              | 兩種欄名的狀態、代碼、位置、項數與文字完全相同                                                                                                                                                               |
| 同上                                                     | 追加一個少一欄、多一欄、改一個欄名的檔案                                                        | 都只有 `columns_differ`                                                                                                                                                                                      |
| 同上                                                     | 兩個檔案，同一欄在甲可公開、在乙受保護                                                          | 欄位、紀錄、形狀都沒有那一欄                                                                                                                                                                                 |
| 同上                                                     | `?page=2`、`?limit=100`、`Range` 標頭                                                           | 回應和不帶時相同                                                                                                                                                                                             |
| 審核員、只有標記員身分的人、沒有任務角色的人、系統管理員 | 四個新端點                                                                                      | 403、403、404、404，沒有記號、沒有檔名                                                                                                                                                                       |
| 審核員                                                   | `getTask`、`getTaskSettingsDetail`                                                              | 沒有檔名、大小、沒有用途的欄位名稱                                                                                                                                                                           |
| 專案負責人，只關掉「編輯任務設定」那一格                 | `getTaskDataset`、`getTaskLabelPreview`，草稿與非草稿各一次                                     | 都是 `403 PERMISSION_DENIED`，沒有檔名、大小與記號                                                                                                                                                           |
| 專案負責人                                               | `getTaskLabelPreview`；`getTaskDataset` 以外的每一個端點                                        | 找不到檔名與大小（05-03-S68）；預覽沒有用途是輸出、沒有用途的欄位名稱與值；除了換檔複製批次的 `INSERT … SELECT`，SQL 沒有取 `source_name`；`source_byte_size` 只有換檔與它的影響確認讀，用來算合計，不進回應 |
| —                                                        | SQL 監聽：四個新端點與 `updateTaskBasicInfo`                                                    | 沒有查詢取到 `hidden_answer`、`protected_payload`、`declared_split`、`missing_answer_rows`；只有寫入新檔案的 `INSERT` 與複製的 `INSERT … SELECT` 例外，後者的值不經過程式                                    |
| —                                                        | 成功、被拒與每一種失敗之後的應用程式 log、稽核表、背景佇列、PostgreSQL 的 log、暫存目錄         | 沒有記號                                                                                                                                                                                                     |
| —                                                        | 回應的 `Cache-Control`；瀏覽器離開編輯後的查詢快取、`sessionStorage`、IndexedDB                 | `private, no-store`；快取裡沒有已匯入的內容，其他兩處沒有任何記號（05-03-S23、S57）；檔名只在編輯基本資料時出現（S58、S68）                                                                                  |

**接上洩漏掃描。** 掃描讀 `openapi.json`，沒有登記的操作會讓它失敗。新增端點的同一個工作就要：

- 在 `support/leak_calls.py` 的 `CALLS` 與 `LEADER_DOES` 登記四個端點，寫入的兩個排在 `createTaskPublication` 之前；基本資料兩個端點的請求補 `listTitle`。
- 換檔的呼叫也帶有記號的檔案，而且要成功。

掃描目前只替建立任務與發布被擋開例外，和本單合法的行為有六處對不上。**每一處只放行寫出來的那一種**，並各加一則反例證明放寬之後照樣抓得到：

| 掃描會報的                                 | 為什麼合法                                                                                                         | 只放行什麼                                                                                                                                                                                                                                                              |
| :----------------------------------------- | :----------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getTaskDataset` 的回應與查詢有檔名、大小  | 規格 05-03-S68                                                                                                     | 只有這一個操作的 `200`，只有檔名這一個記號；查詢只多 `source_name`、`source_byte_size`。其他記號照查                                                                                                                                                                    |
| 換檔寫入受保護的紀錄，並複製保留的批次     | 和建立任務相同，值不經過程式                                                                                       | 只有 `updateTaskDataset`，只有 `INSERT`、計數與定版既有的敘述；單獨讀取受保護內容的 `SELECT` 照樣報                                                                                                                                                                     |
| 讀分類清單的 `public`                      | 要知道哪些欄位可公開                                                                                               | `updateTaskDataset`、`getTaskDataset`、`getTaskLabelPreview`、`updateTaskBasicInfo`、`createTaskBasicInfoImpact`，只有取這個字面鍵的敘述；讀整份 `classification_manifest` 照樣報。`createTaskDatasetImpact` 不查欄位可不可公開，不在其中                               |
| 讀內容摘要的 `columns`                     | 要知道新檔案的欄位同不同                                                                                           | `updateTaskDataset`，以及共用 `kept_files` 的 `createTaskDatasetImpact`，只有取這個字面鍵的敘述；讀整份 `content_digests` 照樣報                                                                                                                                        |
| 讀保留檔案的 `source_byte_size`            | 保留的加新的不得超過 400 MB                                                                                        | 只有 `createTaskDatasetImpact`、`updateTaskDataset`，只有這一欄。反例：兩者之一多讀 `source_name`，要抓得到                                                                                                                                                             |
| 被拒絕的儲存在錯誤位置寫 `dataset.files.…` | 新檔案的宣告在 `payload.dataset.files.<n>`；已匯入的**可公開**欄位缺值在 `dataset.files.<來源順序>.records.<行序>` | `updateTaskDataset` 的 `400`：`payload.dataset.files.<數字>` 開頭的位置。`updateTaskDataset`、`updateTaskBasicInfo` 的 `400`：沒有 `payload.` 的位置，而且代碼是 `missing_value`。反例：沒有 `payload.` 而代碼是別的，要抓得到；`missing_answer` 仍只有發布被擋時能出現 |

## #1199 交付了什麼

2026-12-23 對著 `5dc0da219` 逐項核對，本單要的都有了；剩封存與合併。

| 本單要它的什麼                           | 在哪裡                                                                                                                                                                                                           |
| :--------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 匯入、後繼版本、定版                     | `DatasetImportService` 的 `check`、`prepare`、`store`、`write`；`DatasetDraftService.open_successor`；`DatasetSealingService.seal`。簽章和 §分層與類別 相同                                                      |
| 共用的搬移來源                           | `service/task_create.py` 的 `_plan`、`_uploads`、`_dataset_problems`；`repository/drafts.py` 的 `public_pages`；`repository/creation.py` 的 `bind_dataset`                                                       |
| 收檔時就擋大小                           | `multipart_form.py` 的 `FileGroups`：每檔與每組各有上限，超過就停，回呼叫端給的錯誤                                                                                                                              |
| 含 `U+0000` 的文字                       | `request_body.py` 的 `validated_body`。它照欄位的名字找，新模型沿用 `field_roles`、`list_title`、`thread_fields`、`row_source` 這些名字就會檢查到                                                                |
| 發布讀真的綁定、缺答案的位置、回合的外鍵 | `BoundDatasetSource`、`answer_gap_problems`、`a7c3e5190b42`                                                                                                                                                      |
| 總筆數                                   | `getTask`、`getTaskSettingsDetail` 的 `totalItemCount`                                                                                                                                                           |
| 來源資訊不回檔名                         | `getTaskDatasetLineage` 沒有 `sources[].name`                                                                                                                                                                    |
| 入口                                     | nginx 的 `location = /api/v1/tasks` 是 1010m；本單另加一段                                                                                                                                                       |
| 測試與工具                               | `test_dataset_leak_scan.py` 與 `support/leak_calls.py`、`leak_scan.py`；`scripts/measure-dataset-import.mjs`；`task_db.py add-dataset`；`e2e/shared/task-settings.ts` 的 `createDatasetTask`；範例任務已帶資料集 |

`ImportPlan.kept` 與上表的搬移都在本單做，因為只有本單有第二個呼叫者。

## 做不到或要知道的

| #   | 事情                                                                                                                                                                     |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | 決定 9「後到的在上傳之前就拒絕」只能做到**收檔案之前**看得出來的。兩個人都已開始上傳時，後到的要傳完才知道。要完全避免得先鎖住任務幾分鐘，而斷線的人會把鎖留著           |
| R2  | 專案負責人追加檔案時，平台會說欄位相同或不同；用途給了不能用的欄位時，平台只說不能用。平台不解讀使用者取的欄名，兩種回答都不寫出名稱，也不說原因；值從任何回答都推不出來 |
| R3  | 平台不解讀使用者取的檔名。檔名與大小照規格 05-03 Q26：只有專案負責人在編輯草稿的基本資料時讀得到，兼任標記員的也相同；其他端點都沒有                                     |
| R4  | 影響確認寫的抽樣筆數可能和存下的差幾筆（決定 10）。存好後畫面用回應的 `totalItemCount` 和自己算的比較，不同就說明                                                        |
| R5  | 沒有 `field_order[]` 的舊設定，在 PostgreSQL 上讀到的欄位順序不一定是宣告的；存一次基本資料之後才準                                                                      |
| R6  | 誤標成可公開的個資，換檔後仍留在舊版本裡（決定 19，等維護者決定）。本單沒有任何出口讀得到舊版本                                                                          |

## 我自己決定的

| #   | 決定                                                                | 另一個選擇                                                                       |
| :-- | :------------------------------------------------------------------ | :------------------------------------------------------------------------------- |
| T1  | `revision` 放標頭                                                   | 規定 `payload` 是第一段，收到就先檢查；要改共用的 multipart 讀法                 |
| T2  | 換檔同時要 `view` 與 `create` 兩格                                  | 只看 `create`；那時畫面沒有檔案清單，無從選要保留哪些                            |
| T3  | 換檔一律要確認，沒有值會變也要                                      | 有值會變才要；平台數的筆數不同時，會在上傳完之後才被拒                           |
| T4  | 補上資料集時，抽樣筆數也回到預設                                    | 保留建立時填的；那個數字是用當時宣告、沒有驗證過的筆數算的                       |
| T5  | 沒有任何改變的換檔（保留全部、沒有新檔案）拒絕，`dataset_unchanged` | 照做；會多一個相同的版本                                                         |
| T6  | 保留的來源只能照原本的順序                                          | 可以重排；畫面沒有這個功能                                                       |
| T7  | 沒有資料集的建立請求回 `400`，不改成 schema 必填的 `422`            | `422` 較一致，但部署前建好的任務重送時就認不出來                                 |
| T8  | 標記預覽有自己的讀取，只回輸入與背景                                | 和 `getTaskDataset` 共用並加參數去掉來源；忘了帶就會多給                         |
| T9  | 欄位的順序取自可公開欄位的清單，不在請求另外收一份                  | 請求多一個 `fieldOrder`；要多驗它和 `fieldRoles` 恰好相同，而且又是一個 BREAKING |
| T10 | 寫入鎖的上限跟著 #1199 改成 Lite 層 50 秒、正式層 60 秒             | 維持 30 秒；那是等鎖上限還是 30 秒、讀取也會被擋時訂的                           |
