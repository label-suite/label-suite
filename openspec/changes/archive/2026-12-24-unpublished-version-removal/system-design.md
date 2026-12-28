# System Design

換檔成功之後，把沒有任何回合用過的舊版本的內容刪掉，只留版本紀錄。只有後端：沒有新的端點、回應欄位、錯誤代碼或畫面。

依據是 `system-analysis.md`，它的十二題都照建議 A 定案。本設計疊在 #778（`dataset_import_batch` 多一欄、匯入會寫它）與 #774（操作歷程的觸發器、測試共用的 `tests/support/protected_tables.py`）之後；兩張都合併了才實作。

## 決定

| #   | 決定                                                                                                  | 放棄的作法                                   | 理由                                                                                                 |
| :-- | :---------------------------------------------------------------------------------------------------- | :------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| R1  | 選版本只有一個查詢，換檔後的工作與每日清理共用。條件見 §哪些版本                                      | 換檔時順手記下一張待辦清單                   | 舊版本自己的狀態就是清單，不會漏也不必同步                                                           |
| R2  | 工作放在 `task`，刪除的邏輯放在 `dataset`。`task` 把「誰還在用」的兩個查詢交給 `dataset`，由它組進 R1 | `dataset` 直接讀任務與發布週期的表           | 模組之間只有 `task` 呼叫 `dataset` 這個方向（ADR-003 D12）                                           |
| R3  | 刪除在一個交易裡：先改狀態、刪資料列、寫稽核（都還沒 commit），再刪檔案，最後 commit                  | 先刪檔案再開交易；先 commit 再刪檔案         | 刪檔案之前，資料庫已經親自答應這個版本可以刪；任何一步失敗都回到「仍是已定版」（分析第 4 題 A）      |
| R4  | 觸發器的例外以**狀態**為鑰匙，沒有開關。`content_deleted` 的版本底下只准刪除                          | 連線變數、暫存表、暫時停用觸發器             | 開關可能被別的程式誤用；狀態是資料本身，而且改成這個狀態時資料庫自己查同樣的四個條件                 |
| R5  | SQLite 直接改資料表的定義文字，不重建資料表。見 §SQLite 怎麼放進新的狀態                              | 重建資料表；不加新的狀態值                   | 不搬資料、不拿掉外鍵，所有觸發器與索引都還在，而且和升級的其他步驟同一個交易                         |
| R6  | 「讀到一半版本被刪」只有一個檢查點：`dataset` 讀完內容之後，再確認版本仍是已定版                      | 整段讀取放進資料庫快照；每個讀取各自檢查     | 狀態只往前走，內容和狀態同時消失，所以讀完時仍是已定版，就證明讀到的是完整的。掃描很久，不該占著快照 |
| R7  | 不另外清除資料庫檔案裡騰出來的空間。見 §資料庫檔案裡騰出來的空間                                      | SQLite 開 `secure_delete`；刪除之後 `VACUUM` | 兩種資料庫做到一樣的程度；`secure_delete` 讓寫入鎖從 4.1 秒變 7.2 秒、WAL 從 44 MB 變 436 MB         |
| R8  | 一個版本在一個交易裡刪完，不拆批                                                                      | 分批刪除（搜尋文字例外，見 design D7）       | 實測 4.1 秒，遠低於匯入自己的 50 秒上限；分批會留下「一半的內容」                                    |

## 哪些版本

四個條件都成立才刪：

| 條件                                                     | 怎麼查                                                                               |
| :------------------------------------------------------- | :----------------------------------------------------------------------------------- |
| 已定版                                                   | `dataset_version.state = 'sealed'`                                                   |
| 被換掉了：同一個資料集有版本號更大的版本，而且有任務綁著 | join `dataset_version` 與任務的 `dataset_version_id`；任務的識別碼由此取得，給稽核用 |
| 沒有回合用過                                             | 版本不在 `task_run_cycle.dataset_version_id` 裡，不看週期開著或關閉                  |
| 沒有任務綁著它                                           | 版本不在 `task.dataset_version_id` 裡（空值先濾掉）                                  |

- 第二個條件讓「換檔失敗」「還沒綁定」的版本都選不到。任務封存了也算，因為它仍綁著新的版本。
- 查詢以版本識別碼排序，每日清理從一個識別碼之後接著取，每次 100 個。換檔後的工作用同一個查詢，只多一個「就是這個版本」。
- **版本很多時**：兩個「不在」是整張小表各讀一次（一個任務一列、一次發布一列），不是每個版本各查一次；找更大的版本走既有的唯一索引 `(dataset_id, version_no)`。刪完的版本不再是已定版，所以清單會變短。不為這個查詢加索引。
- 條件一旦成立就永遠成立：能被新回合使用的只有任務現在綁的那一版，而任務只往前綁。

### 同時有人在綁定或發布

| 誰           | 鎖的順序                                       |
| :----------- | :--------------------------------------------- |
| 換檔（既有） | 任務 → 資料集（`lock_dataset`）→ 新版本 → 綁定 |
| 發布（既有） | 任務 → 新的發布週期（外鍵鎖住綁著的版本）      |
| 刪除（本單） | 資料集（同一句 `UPDATE`）→ 舊版本；不鎖任務    |

順序一致，不會互相卡死。刪除拿到資料集的鎖之後才跑 R1 的查詢，所以第二個刪除等第一個做完，就查不到這個版本而什麼都不做。換檔也先鎖資料集，所以判斷「哪個檔案還有人用」時不會有另一個還沒 commit 的新版本。

發布在任務的鎖裡讀綁著的版本，換綁也要那個鎖，所以發布碰不到舊版本；鎖住任務之前的備妥搜尋文字見 §讀到一半，版本不見了。就算之後有程式弄錯，PostgreSQL 的觸發器也先以 `FOR UPDATE` 鎖住版本列、等正在引用它的交易結束，再查有沒有用過；實測會等，不會漏看。SQLite 一次只有一個寫入者。

## 狀態與資料庫的保護

| 狀態              | `content_digest`、`digest_salt` | `sealed_at` | `content_deleted_at` |
| :---------------- | :------------------------------ | :---------- | :------------------- |
| `draft`           | 空、有                          | 空          | 空                   |
| `sealed`          | 有、有                          | 有          | 空                   |
| `content_deleted` | 空、空                          | 有          | 有                   |

這張表就是 CHECK（沿用名稱 `ck_dataset_version_sealed_fields_together`）。`imported_by_user_id` 一律不得為空。

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> sealed: 定版
  draft --> [*]: 丟棄（既有）
  sealed --> content_deleted: 換掉而且沒有用過
  content_deleted --> [*]: 不會發生
```

兩種資料庫的觸發器相同，都在現有的上面改：

| 動作                                              | 規則                                                                                                                                                                                                                               |
| :------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 更新版本                                          | 只放行 `sealed` → `content_deleted`，而且其他欄（識別碼、資料集、版本號、父版本、建立時間、匯入的人、定版時間）都沒有變、而且 §哪些版本 的四個條件都成立：**已定版、已經被換掉、沒有回合用過、沒有任務綁著**。四項都由資料庫自己查 |
| 新增版本                                          | 只收草稿                                                                                                                                                                                                                           |
| 刪除版本                                          | 只收草稿                                                                                                                                                                                                                           |
| 刪除批次、項目、受保護紀錄                        | 版本是 `sealed` 時拒絕；`draft`、`content_deleted` 放行                                                                                                                                                                            |
| 新增或更新批次、項目、受保護紀錄                  | 版本不是 `draft` 就拒絕                                                                                                                                                                                                            |
| PostgreSQL 的 `TRUNCATE`、SQLite 的取代寫入、搬動 | 照舊一律拒絕；取代寫入的檢查從「已定版」改成「不是草稿」                                                                                                                                                                           |

- 只刪底下的列而不改狀態，會被擋；還沒被換掉、還綁著或有人用過而改狀態，也會被擋。所以沒有第二條路。
- `content_deleted` 底下還有列的樣子只存在於刪除的那個交易裡面，外面看不到。
- SQLite 更新觸發器裡「同一個版本號已經有已定版的版本」那一段要排除自己，否則放行的那一種也會被自己擋下。
- **不擋的一種**：資料庫不擋「之後才把任務或發布週期指到內容已刪除的版本」。草稿版本也只由程式擋；綁定只有 `bind_dataset` 一個入口，而且帶著已定版的條件；在 `task` 上加觸發器，會讓以後每一次改這張表的升級都更麻煩。S41 (2) 的測試證明程式擋得住。
- SQLite 的版本觸發器從此提到 `task` 與 `task_run_cycle`。之後在 SQLite 重建這兩張表的變更，要先拿掉、後加回這個觸發器；寫進 migration 的 docstring。

### 直接影響刪除時間的索引

指向被刪除的列的外鍵有四個，逐一看過：

| 外鍵                                                                                   | 索引                                                                           |
| :------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------- |
| `dataset_item_private` → `dataset_item`                                                | 主鍵                                                                           |
| `dataset_item` → `dataset_import_batch`                                                | 唯一索引，第一欄就是它                                                         |
| `task_run_item.dataset_item_id` → `dataset_item`                                       | 沒有以它開頭的索引，加 `ix_task_run_item_dataset_item_id`                      |
| `task_item_search_text.dataset_item_id` → `dataset_item`（#1338，`ON DELETE CASCADE`） | 主鍵，第一欄就是它。從來沒有發布過的版本也可能有：發布先備妥文字，之後才被拒絕 |

`dataset_version` 那一列不刪，識別碼也不改，所以指向它的外鍵不受影響。#774、#778、#1280 沒有新增指向這三張表的外鍵；#1338 新增的是上表最後一列。只有回合讓一個版本留著，搜尋文字不算。

## SQLite 怎麼放進新的狀態

SQLite 不能修改既有的 CHECK，也不能把「不得為空」拿掉；而 `dataset_version` 被批次、任務、發布週期與它自己指著。

| 作法                                                                                                             | 結果                                                                                                                                                     |
| :--------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) 重建資料表，外鍵在交易外關掉                                                                                 | 外鍵開著時實測直接失敗。要關掉就得先 commit 同一次升級裡前面的變更，中途停掉會留在半路；期間所有外鍵都不檢查，觸發器要全部重建，測試傳進來的連線也不適用 |
| (b) 只改資料表的定義文字（SQLite 官方文件 Making Other Kinds Of Table Schema Changes，用在不改變存放內容的限制） | **採用**。不搬任何一列，外鍵一直開著，索引與其他觸發器原封不動，和其他步驟在同一個交易裡，失敗整個退回                                                   |
| (c) 不加新的狀態值，只以刪除時間表示                                                                             | 省不掉：現在的 CHECK 要求已定版一定有摘要，而摘要要改成空的（S76），隨機值也不得為空，一樣要改這兩條。另外每個只看「已定版」的地方都會把它當成可用的版本 |

(b) 的風險是文字改錯會讓資料庫打不開，所以升版與降版都照同樣的步驟自己證明：

1. 先讀出目前的定義文字，要改的四處每一處都必須**恰好出現一次**；不是就在改動之前停下
2. 先以普通的 `ALTER TABLE … ADD COLUMN` 加兩欄、補值，再改文字：兩條 CHECK、`digest_salt` 可空、`imported_by_user_id` 不得為空
3. 同一個交易裡 `schema_version` 加一，其他連線會重讀定義
4. 整個資料庫 `integrity_check` 是 `ok`（它也會核對新的 CHECK 與不得為空）、`foreign_key_check` 沒有任何一列
5. 前後各列一次資料表、索引與觸發器的名稱，只多預定的那一個索引
6. 任何一項不成立就丟出錯誤，整個交易退回；`writable_schema` 在成功與失敗都關掉

已經以真的 Alembic 變更檔試過（SQLite，有兩個已定版的版本、一個是另一個的父版本，底下都有批次與項目）：升版、降版、再升版都成功；降版之後整份定義與每一列都和升版前完全相同；有「內容已刪除」時降版被拒絕。正式映像的 SQLite 3.46.1 與 PostgreSQL 16 也以同一份試作試過升、降、再升與拒絕降版，結果相同；SQLite 另試過中途失敗整個退回，以及 WAL 之下有其他連線開著。觸發器的四個條件在兩種資料庫都逐一試過：後繼版本沒有綁定、綁定的是另一個資料集、還綁著、只剩已關閉的週期、舊的綁著而要刪新的，都被拒絕；換掉而沒有用過的放行，任務封存了也一樣。

這是 backend-agent-rules B5 的例外 (1)、(2)；補值是例外 (3)，docstring 寫明影響的列數（每個版本一列）、可以重跑與怎麼回復。

## 先後與失敗

`remove(version_id)` 的步驟，都在 worker 的同步 session：

1. 鎖資料集（寫入，所以 SQLite 從這裡開始拿寫入鎖）
2. 跑 R1 的查詢，限定這個版本；查不到就 `ROLLBACK`，結果是 `kept`
3. 讀這個版本用到的檔案，扣掉同一個資料集其他版本用到的（草稿也算）
4. 狀態改成 `content_deleted`、清空兩個摘要欄、寫刪除時間；資料庫的觸發器在這裡再查一次
5. 依序刪受保護紀錄、項目、批次；不靠連帶刪除，只有一個例外：搜尋文字（`task_item_search_text`）在第 1 步之前已由 `task` 分批刪掉並各自提交（design D7），期間又被備妥的由資料庫跟著項目刪掉，因為 `dataset` 不能碰 `task` 的表，而它的外鍵就是為此寫成 `ON DELETE CASCADE`。#778 的那一欄在批次上，跟著走
6. 再數一次：這個版本底下的批次、項目與受保護紀錄都是 0 才往下走，不是就當成失敗，整個退回
7. 加一筆稽核紀錄並送進資料庫
8. 刪檔案；其中一個失敗也把其餘的試完，再當成失敗
9. `COMMIT`

第 6 步不能省：改成「內容已刪除」的版本不會再被選到，漏刪的列會一直留著而沒有人知道。

| 斷在哪裡                 | 留下什麼                                         | 下一次每日清理                   |
| :----------------------- | :----------------------------------------------- | :------------------------------- |
| 換檔 commit 之後、送出前 | 舊版本完整                                       | 選到它，整個做一次               |
| 佇列收不下               | 同上，使用者照樣得到 `200`                       | 同上                             |
| 第 1 到 7 步             | 資料列全部退回，檔案沒有動                       | 同上                             |
| 第 8 步，刪不掉某些檔案  | 資料列全部退回；有的檔案已經不在，版本仍是已定版 | 整個重做；已經不在的檔案也算刪好 |
| 第 8 步之後、commit 之前 | 同上                                             | 同上                             |
| commit 時斷線，結果不明  | 不是全部刪好，就是「檔案不在、版本仍是已定版」   | 前者選不到，後者重做             |

檔案不在、紀錄還在的舊版本不影響任何人：沒有請求會打開來源檔，也沒有任務或回合能用它。

- **共用的檔案（S75）**：保留的檔案在新版本的批次裡是同一個物件編號，第 3 步會扣掉。新的版本如果還沒 commit，它拿著資料集的鎖，第 1 步會等它。
- **既有的每日清檔**：它以「一次上傳」為單位，只要其中一個檔案還有人用就整批不動。所以第 3、8 步逐檔刪除，不留給它。兩支同時跑也沒有關係：commit 之前，它看到這些檔案仍有人用；commit 之後，剩下的空資料夾它可以清掉。不改它。
- **兩個刪除同時**：資料集的鎖讓後到的等，等到之後查不到而結束；刪除時間與稽核都只有一份。
- **不重試**：兩支工作都是 `max_retries=0`，補做的人是每日清理。

### 每日清理

`remove_replaced_datasets` 登記在 `DAILY_JOBS`，時間上限用預設（270／300 秒）。從一個隨機的識別碼之後開始，做到底再從頭繞回到起點，所以前面幾個每次都很慢地失敗，也不會讓後面的永遠輪不到；起點由外面傳入，工作給隨機的，測試給固定的。每個版本一個交易；開始下一個之前看有沒有超過 170 秒，超過就停：最後一個就算先等鎖 60 秒、再做滿上限 50 秒，也在 300 秒之內；碰到 270 秒的軟性上限時，那一個退回，隔天重做。一個版本失敗，記一次、接著做下一個，所以壞掉的那個不會擋住別人。升級後第一次執行就會刪掉以前留下來的（S74 (2)）；一天做不完，隔天接著做。

### 對其他人的影響

實測，200,000 筆、435 MB 的資料庫：

| 資料庫     | 一個版本 | 量的時候                                                  |
| :--------- | -------: | :-------------------------------------------------------- |
| SQLite     |   4.1 秒 | `task_run_item` 有 100,000 列，已有新的索引               |
| PostgreSQL |  12.8 秒 | `task_run_item` 有 100,000 列，已有新的索引；三次的最高值 |

- **Lite 層**：這幾秒只有「要寫入的人」等，最多等 `SQLITE_BUSY_TIMEOUT_SECONDS`（60 秒）；讀取因為 WAL 照常。上限沿用 dataset-import 設計 D9 給匯入的 50 秒（正式層 60 秒），4.1 秒在裡面，磁碟慢十倍也還在，所以不拆批（R8）。實作時在接近 400 MB 的資料集上再量；超過 50 秒就停下來回報，不自行拆批。
- **和一個大匯入撞在一起**時，刪除可能等超過 60 秒而失敗，記一次，隔天補。反過來，匯入最多多等這幾秒。
- **正式層**：只有同一個資料集的下一次換檔要等；發布、讀取與其他任務不受影響。
- **換檔的人**不等：訊息在 commit 之後送出，刪除在 worker。行程內執行背景工作時（本機開發與端對端測試）才會多等。

## 讀到一半，版本不見了

三處分工，每一種情況只有一個地方決定：

| 地方                                  | 做什麼                                                                                                                                                                                                                                            |
| :------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `dataset` 的 `whole_version`          | 包住每一個可能讀到草稿任務綁著的版本的公開函式，名單見下表。讀完之後版本不是已定版，就丟 `DatasetVersionGoneError`，不把讀到的東西交出去                                                                                                          |
| `task` 的 `reread_when_replaced`      | 給只讀的請求：`getTaskDataset`、`getTaskLabelPreview`、`getTaskDatasetLineage` 與建立任務的重送。收到上面的錯誤就**整個重讀**，從任務現在綁哪一版開始。同一個版本連續兩次不見，表示任務還綁著它，那是程式錯誤，丟出去。任務只往前綁，所以一定會停 |
| 儲存與試算                            | 改成既有的「內容已經被更新」：試算與基本資料的儲存是 `409 TASK_SETTINGS_CONFLICT`；檔案送完之後的檢查沿用 `TaskSettingsWriter.explain`，任務已經發布時是 `409 TASK_NOT_DRAFT`。不說成缺欄位、缺值或平台錯誤                                       |
| 發布的備妥（`SearchTextWriter.fill`） | 整段包在 `whole_version` 裡，讀或寫失敗時也看一次版本。版本不見了當成設定改過：`until_prepared` 再試，次數不變，用完是既有的 `409 TASK_PUBLICATION_STATE_CHANGED`                                                                                 |

- 標記設定的預覽因此不會在換檔的瞬間說「這個任務還沒有資料集」：它會讀到新版本的第 1 筆。進入編輯的讀取也不會變成 `5xx`。不需要新的文字。
- 這個檢查是一次主鍵查詢。它在讀完之後做，因為先檢查再讀，中間仍可能被刪。
- `version_facts` 一句就讀完狀態與筆數，不會讀到一半。`BoundDatasetSource.binding` 只有在呼叫的人沒有指定版本時，才在版本不是已定版時重看一次任務現在綁誰，不同就讀新的；指定了回合凍結的版本（`publication_facts.py`）就照現在的樣子回 `not_sealed`，不改讀別的版本。所以概覽、設定與發布條件不會在那一瞬間寫 0 筆。任務詳情本來就在一個快照裡讀。

### 哪些讀取函式要包

規則：只要可能讀到草稿任務綁著的版本，就包在 `whole_version` 裡；只讀回合凍結版本的不包，因為那些版本永遠不會刪。這張名單寫在 `whole_version` 的說明裡。

| `dataset.service` 的讀取函式                                                                                                                     | 包不包 | 理由                                                             |
| :----------------------------------------------------------------------------------------------------------------------------------------------- | :----- | :--------------------------------------------------------------- |
| `version_preview`、`first_public_record`、`kept_files`、`check_kept`、`check_version`、`usable_columns`、`version_lineage`、`version_item_count` | 包     | 讀任務現在綁著的版本                                             |
| `version_item_ids`、`version_answer_gaps`                                                                                                        | 包     | 發布草稿任務時讀它綁著的版本；發布拿著任務的鎖，正常不會遇到換檔 |
| `public_values`、`iter_public_values`、`from_public_values`、`is_public_in_every_record`、#778 的 `version_column_facts`                         | 不包   | 讀回合凍結的版本；發布的備妥也用前四個，由包住整段的 `fill` 負責 |
| `version_facts`                                                                                                                                  | 不包   | 一句就讀完狀態與筆數，狀態本身就是答案                           |

`tests/lint/test_dataset_version_readers.py` 讀 `dataset.service` 轉出的每一個讀取函式：不是真的用了 `whole_version`，就是在「不包」的名單裡，兩邊都不是或兩邊都是就失敗。之後新增讀取函式的人因此一定要選一邊。

### 內容已刪除的版本給誰用都被拒絕（S41 (2)、規則 8）

| 誰                                        | 擋在哪裡                                                               | 得到什麼                                                  |
| :---------------------------------------- | :--------------------------------------------------------------------- | :-------------------------------------------------------- |
| 綁給任務                                  | 既有的 `sealed_version` 條件                                           | 沒有綁成，整個交易退回                                    |
| 發布試標或正式標記                        | `version_facts` 的 `sealed` 是否，`BoundDatasetSource` 給 `not_sealed` | 既有的 `400 TASK_PUBLICATION_INVALID`（`datasetReady`）   |
| 開後繼版本；加檔案、改分類、丟棄、定版    | 既有的狀態條件                                                         | 既有的 `DatasetDraftError`、`LookupError`；沒有端點會走到 |
| 包在 `whole_version` 裡的函式             | `whole_version`                                                        | 見 §讀到一半，版本不見了                                  |
| 計分、標記清單、標記作業、#778 的欄位事實 | 只讀回合凍結的版本，那些版本永遠不會刪                                 | 碰不到；直接拿這種版本去問計分的讀取，沒有任何列          |
| 版本號往下編                              | `newest` 算全部的版本                                                  | 不改；S76 的第 3 版靠它                                   |

## 稽核與執行紀錄

| 項目         | 內容                                                                                                                                                                                                                      |
| :----------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 稽核         | 動作 `dataset_version.content_deleted`，對象 `dataset_version`，一定帶任務，操作者是系統；`details` 只有 `version_no`，不是個資。每個版本恰好一筆                                                                         |
| 換檔後的工作 | `datasetRemoval version=<uuid> outcome=deleted files=<數字>`；`outcome=kept`；失敗是 `outcome=failed reason=storage｜database｜leftover｜timeout excType=<類別>`；送不進佇列是 `outcome=queue_unavailable excType=<類別>` |
| 每日清理     | `datasetRemovalSweep deleted=<數字> kept=<數字> failed=<數字> complete=true｜false`，加上既有的 `dailyJob=` 行；`failed` 大於 0 時這一行是 `WARNING`，否則 `INFO`                                                         |

- 不寫檔名、欄位名稱、任何值、摘要、路徑、物件編號、筆數與哪幾筆是測試集。
- 失敗時在工作裡接住 `SQLAlchemyError`、`UploadStorageError` 與 `SoftTimeLimitExceeded`，只寫例外的類別名稱，不寫訊息也不帶 traceback；所以 Celery 自己也沒有東西可以印。
- 訊息只有版本的識別碼。刪除的每一句 SQL 都只以識別碼為參數，沒有內容進到資料庫的紀錄。

## 資料庫檔案裡騰出來的空間

「不在平台上」指沒有任何查詢、端點、工作或檔案路徑再讀得到。檔案本身：

| 資料庫     | 刪除之後                                                                                                                             | 本單做什麼 |
| :--------- | :----------------------------------------------------------------------------------------------------------------------------------- | :--------- |
| SQLite     | 資料頁回到可再使用的清單，檔案大小不變；之後寫入的資料會蓋掉。頁裡的舊位元組何時消失，看 SQLite 的編譯設定與之後的寫入，WAL 檔也一樣 | 不另外處理 |
| PostgreSQL | 舊的列由自動清理（autovacuum）標成可再使用，檔案通常不變小；舊位元組留到那一頁被重寫，WAL 檔依保留設定輪替                           | 不另外處理 |

需要連舊位元組都清掉的部署者，可以在停機時自己執行 `VACUUM`（SQLite）或 `VACUUM FULL`（PostgreSQL），兩者都要另一份資料庫大小的空間。上傳的檔案是直接刪除。備份照 ADR-008 D9 滾動；還原舊備份之後，每日清理會自己再刪一次。這一段寫進版本說明。

## 分層與類別

`(新)`、`(改)` 是本單的，其他是沿用的。

```mermaid
classDiagram
  direction LR
  class TaskDatasetUpdateService {
    <<task service, 改>>
    +replace(grant AccessGrant, revision str, form TaskDatasetForm, locale str) TaskSettingsDetailData
  }
  class DatasetRemovalSender {
    <<task service, 新>>
    +send(version_id UUID) None
  }
  class DatasetRemovalService {
    <<task service, 新, 同步 Session>>
    +remove(version_id UUID) RemovalOutcome
    +sweep(start UUID) RemovalSweepOutcome
  }
  class RereadWhenReplaced {
    <<task service 函式, 新>>
    +reread_when_replaced(read) T
  }
  class TaskDatasetReadingService {
    <<task service, 改>>
  }
  class TaskDatasetLineageService {
    <<task service, 改>>
  }
  class BoundDatasetSource {
    <<task service, 改>>
    +binding(db AsyncSession, task_id UUID, version_id UUID | None) DatasetBinding | None
  }
  class DatasetUsageQueries {
    <<task repository 函式, 新>>
    +dataset_usage() tuple~Select, Select~
  }
  class remove_replaced_dataset {
    <<task tasks.py, 新>>
    +remove_replaced_dataset(version_id str) None
  }
  class remove_replaced_datasets {
    <<task tasks.py 每日, 新>>
    +remove_replaced_datasets() None
  }
  class ReplacedVersionService {
    <<dataset service, 新, 同步 Session>>
    +candidates(after UUID | None, through UUID | None, limit int) list~UUID~
    +delete_content(version_id UUID, now datetime) DiscardedFiles | None
  }
  class VersionUsage {
    <<dataset service, 新>>
    +bound Select
    +published Select
  }
  class WholeVersion {
    <<dataset service 函式, 新>>
    +whole_version(db AsyncSession, version_id UUID) AsyncContextManager
  }
  class DiscardedFiles {
    <<dataset service, 沿用>>
    +delete(storage UploadStorage) None
  }
  class ReplacedVersionRepository {
    <<dataset repository, 新, 同步 Session>>
    +lock_dataset(version_id UUID) None
    +replaced(usage VersionUsage, only UUID | None, after UUID | None, through UUID | None, limit int) list~ReplacedVersion~
    +file_references(dataset_id UUID, version_id UUID, inside bool) list~FileReference~
    +mark_deleted(version_id UUID, now datetime) None
    +delete_public(version_id UUID) None
    +rows_left(version_id UUID) int
  }
  class PrivateItemEraser {
    <<dataset repository private_items.py, 新, 同步 Session>>
    +delete_all(version_id UUID) None
    +rows_left(version_id UUID) int
  }
  class DatasetVersion {
    <<model, 改>>
    +id UUID
    +dataset_id UUID
    +version_no int
    +parent_version_id UUID | None
    +state str
    +content_digest str | None
    +digest_salt str | None
    +created_at datetime
    +imported_by_user_id UUID
    +sealed_at datetime | None
    +content_deleted_at datetime | None
  }
  class AuditRecorder {
    <<core, 沿用>>
  }
  class UploadStorage {
    <<core, 沿用>>
  }
  TaskDatasetUpdateService --> DatasetRemovalSender : commit 之後
  DatasetRemovalSender ..> remove_replaced_dataset : 佇列 default
  remove_replaced_dataset --> DatasetRemovalService
  remove_replaced_datasets --> DatasetRemovalService
  DatasetRemovalService --> DatasetUsageQueries
  DatasetRemovalService --> ReplacedVersionService
  DatasetRemovalService ..> VersionUsage : 由兩個 Select 組成
  ReplacedVersionService --> ReplacedVersionRepository
  ReplacedVersionService --> PrivateItemEraser
  ReplacedVersionService --> AuditRecorder
  ReplacedVersionService ..> DiscardedFiles
  DatasetRemovalService --> UploadStorage : 刪檔案
  ReplacedVersionRepository --> DatasetVersion
  TaskDatasetReadingService --> RereadWhenReplaced
  TaskDatasetLineageService --> RereadWhenReplaced
  TaskDatasetReadingService --> WholeVersion : 經 dataset 的讀取函式
  TaskDatasetLineageService --> WholeVersion : 經 dataset 的讀取函式
  BoundDatasetSource --> DatasetVersion : 經 version_facts
```

| 檔案（`backend/app/`）                                                                                                                                        | 異動                                                                                                                                                                                                                     |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `modules/task/service/dataset_removal.py`                                                                                                                     | 新。`DatasetRemovalService`（擁有交易：第 1 到 9 步的 commit 與 rollback、時間預算）、`DatasetRemovalSender`。後者照 `IaaScheduleService.dispatch` 的寫法在執行緒裡送出，接住 `QUEUE_ERRORS`，永遠不讓已經成功的換檔失敗 |
| `modules/task/service/dataset_rereading.py`                                                                                                                   | 新。`reread_when_replaced`                                                                                                                                                                                               |
| `modules/task/repository/dataset_usage.py`                                                                                                                    | 新。兩個 `Select`：任務綁的版本（帶任務識別碼）、發布週期的版本                                                                                                                                                          |
| `modules/task/tasks.py`、`worker.py`                                                                                                                          | `remove_replaced_dataset`（佇列 `default`，270／300 秒）與每日的 `remove_replaced_datasets`；`DAILY_JOBS` 加 `remove_replaced_datasets`                                                                                  |
| `modules/task/service/` 的 `dataset_update`、`dataset_reading`、`dataset_lineage`、`dataset_sources`、`dataset_import_plan`、`settings_update`、`task_create` | 送出訊息；讀取與儲存遇到版本不見的處理                                                                                                                                                                                   |
| `modules/task/service/search_texts.py`                                                                                                                        | `fill` 包在 `whole_version` 裡；`until_prepared` 把版本不見了當成設定改過                                                                                                                                                |
| `modules/dataset/service/replaced_versions.py`、`repository/replaced_versions.py`                                                                             | 新。第 2 到 7 步，不 commit、不碰檔案                                                                                                                                                                                    |
| `modules/dataset/service/whole_version.py`、`errors.py`                                                                                                       | 新的檢查點與 `DatasetVersionGoneError`（只有版本識別碼）                                                                                                                                                                 |
| `modules/dataset/repository/private_items.py`                                                                                                                 | 加 `PrivateItemEraser`；刪除的語句與草稿的 `delete_all` 共用。它仍是唯一能 import 受保護 model 的檔案                                                                                                                    |
| `modules/dataset/service/drafts.py`、`repository/drafts.py`                                                                                                   | 「扣掉別的版本還在用的檔案」與檔案參照的語句抽成兩邊共用的函式；`DiscardedFiles.delete` 的說明改成也能在 commit 之前用                                                                                                   |
| `modules/dataset/repository/imports.py`、`service/importing.py`、`service/drafts.py`                                                                          | `add_draft` 多收匯入的人，值是 `ImportContext.account_id`                                                                                                                                                                |
| `modules/dataset/models/versions.py`、`value_sets.py`、`modules/task/models/run_items.py`                                                                     | 狀態、兩欄、CHECK、索引                                                                                                                                                                                                  |
| `core/audit_registry.py`                                                                                                                                      | 加一筆登錄                                                                                                                                                                                                               |

搜過的既有做法：上傳儲存的精確刪除、`DiscardedFiles`、稽核寫入、worker session、`QUEUE_ERRORS`、每日工作的登記與 `Pause` 測試工具都沿用；沒有現成的「讀完再確認」與「換了就重讀」。

**跨模組**：`task` 經 `app.modules.dataset.service` 的公開函式。`ignore_imports` 加兩條：`app.modules.task.service.dataset_removal -> app.modules.dataset.service`、`app.modules.task.service.dataset_rereading -> app.modules.dataset.service`。`VersionUsage` 只裝查詢，由 `DatasetRemovalService` 組裝；`task` 的 repository 回兩個普通的 `Select`，不 import `dataset`。

## 關鍵情境

### Scenario: 換檔時刪掉沒有回合用過的舊版本

05-03-S72。

```mermaid
sequenceDiagram
  participant Client
  participant R as update_task_dataset
  participant T as TaskDatasetUpdateService
  participant Q as 佇列 default
  participant W as remove_replaced_dataset
  participant D as ReplacedVersionService
  participant F as UploadStorage
  participant DB
  Client->>R: PUT /api/v1/tasks/{taskId}/task-dataset
  R->>T: replace(grant, revision, form)
  T->>DB: 既有的換檔交易：第 2 版定版並綁定；COMMIT
  alt 換檔失敗或結果不明
    T-->>Client: 既有的錯誤；不送訊息
  else 成功
    T->>Q: send(第 1 版的識別碼)
    opt 佇列收不下
      T->>T: 一行 WARNING，不影響結果
    end
    T-->>R: TaskSettingsDetailData
    R-->>Client: 200，回應不變
  end
  Q->>W: 第 1 版的識別碼
  W->>DB: 鎖資料集
  W->>D: delete_content(第 1 版)
  D->>DB: 查：已定版、已換掉、沒有回合用過、沒有任務綁著
  D->>DB: 讀檔案參照，扣掉第 2 版還在用的
  D->>DB: 狀態改成 content_deleted（觸發器再查一次）
  D->>DB: 刪受保護紀錄、項目、批次；再數一次都是 0；一筆稽核
  W->>F: 刪來源檔與證明文件
  W->>DB: COMMIT
```

### Scenario: 連換兩次只留用過的版本

05-03-S73。

```mermaid
sequenceDiagram
  participant Client
  participant R as update_task_dataset
  participant T as TaskDatasetUpdateService
  participant W as remove_replaced_dataset
  participant D as ReplacedVersionService
  participant DB
  Note over DB: 第 1 版有一個已關閉的發布週期
  Client->>R: PUT：第 1 版換成第 2 版
  R->>T: replace
  T->>DB: COMMIT
  R-->>Client: 200
  W->>D: delete_content(第 1 版)
  D->>DB: 查詢：發布週期指著它
  D-->>W: 沒有這個版本，結果是 kept；ROLLBACK
  Client->>R: PUT：第 2 版換成第 3 版
  R->>T: replace
  T->>DB: COMMIT
  R-->>Client: 200
  W->>D: delete_content(第 2 版)
  D->>DB: 查得到；刪內容、改狀態
  W->>DB: COMMIT；第 1 版一個位元組都沒有動
```

### Scenario: 沒刪成功的舊版本由每日清理補刪

05-03-S74，兩種都走這裡。

```mermaid
sequenceDiagram
  participant B as 每日排程
  participant J as remove_replaced_datasets
  participant S as DatasetRemovalService
  participant D as ReplacedVersionService
  participant F as UploadStorage
  participant DB
  B->>J: 每天一次，沒有參數
  J->>S: sweep(隨機的識別碼)
  loop 從起點做到底、再繞回起點，而且沒有超過 170 秒
    S->>D: candidates(after, through, 100)
    D->>DB: 同一個查詢，不限定版本；ROLLBACK
    S->>D: delete_content(版本)
    D->>DB: 鎖資料集、再查一次、改狀態、刪列、數到 0、稽核
    S->>F: 刪檔案
    alt 資料庫錯誤或檔案刪不掉
      S->>DB: ROLLBACK
      S->>S: failed 加一，接著下一個
    else 全部成功
      S->>DB: COMMIT
    end
  end
  S-->>J: 刪了幾個、留著幾個、失敗幾個、有沒有做完
```

### Scenario: 新版本還在用的檔案不刪

05-03-S75。

```mermaid
sequenceDiagram
  participant W as remove_replaced_dataset
  participant D as ReplacedVersionService
  participant F as UploadStorage
  participant DB
  Note over DB: 第 1 版：甲、乙；第 2 版：甲（同一個物件編號）、丙
  W->>D: delete_content(第 1 版)
  D->>DB: 鎖資料集
  D->>DB: 第 1 版的檔案：甲、乙；其他版本的：甲、丙
  D->>DB: 改狀態、刪第 1 版的列、數到 0、稽核
  D-->>W: 要刪的只有乙
  W->>F: delete(乙)；甲不碰，乙和甲同一次上傳也只刪乙
  W->>DB: COMMIT
```

### Scenario: 刪除舊版本留下不含內容的紀錄

05-03-S76。

```mermaid
sequenceDiagram
  participant Client
  participant R as get_task_dataset_lineage
  participant L as TaskDatasetLineageService
  participant D as dataset 的 version_lineage
  participant DB
  Note over DB: 第 1 版只剩識別碼、資料集、版本號、父版本、匯入的人與時間、定版時間、刪除時間
  Client->>R: GET /api/v1/tasks/{taskId}/task-dataset-lineage（既有端點）
  R->>L: get(grant)
  L->>DB: 任務現在綁第 2 版
  L->>D: version_lineage(第 2 版)
  D->>DB: 第 2 版，與父版本的版本號
  D->>DB: 來源；讀完再確認仍是已定版
  alt 第 2 版在這中間也被換掉並刪了
    D-->>L: DatasetVersionGoneError
    L->>DB: 重讀任務綁誰，整個再讀一次
  end
  L-->>R: 父版本是 1
  R-->>Client: 200，回應不變
```

再換一次檔時，`newest` 把內容已刪除的版本也算進去，所以得到的是第 3 版。

### Scenario: 任務只能綁已定版的版本

05-03-S41 的 (2)。正常流程到不了這裡，測試直接準備資料。

```mermaid
sequenceDiagram
  participant Client
  participant R as create_task_publication
  participant T as TaskPublicationService
  participant S as BoundDatasetSource
  participant DB
  Client->>R: POST /api/v1/tasks/{taskId}/task-publications（既有端點）
  R->>T: publish
  T->>DB: 鎖任務
  T->>S: binding(task)
  S->>DB: version_facts：狀態是 content_deleted
  S->>DB: 重看任務綁誰：同一個版本
  S-->>T: not_sealed
  T->>DB: ROLLBACK
  T-->>R: TaskPublicationInvalidError（datasetReady）
  R-->>Client: 400 TASK_PUBLICATION_INVALID
  Note over DB: 直接綁定時，sealed_version 的條件更新 0 列，也不成立
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節              | 異動 | 摘要                                                                 |
| :-------------- | :--- | :------------------------------------------------------------------- |
| §dataset        | 修改 | 加「換掉而且沒有用過的版本」與「讀完再確認」，分層表加三列（規劃中） |
| §03-03 換資料集 | 修改 | 加「成功之後刪掉舊版本」與「讀到一半被換掉」（規劃中）               |
| §每日排程       | 修改 | 加 `remove_replaced_datasets`（規劃中）                              |
| §決策紀錄       | 新增 | 一列                                                                 |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 沒有異動。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`

欄位、狀態與 CHECK 已經在字典裡；這次補上放行的條件、既有列的補值順序與 `task_run_item` 的索引。

| 表                | 異動                       | 欄位／索引                                                                                                                           | 波及的表（依字典 FK 與被參照）                                                       | Alembic migration 可逆                                                               | SQLite 與 PostgreSQL 的差異                                    |
| :---------------- | :------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------- | :------------------------------------------------------------- |
| `dataset_version` | 兩欄、兩條 CHECK、一欄可空 | `imported_by_user_id`（FK → `users.id`，RESTRICT，不得為空）、`content_deleted_at`；`state` 多 `content_deleted`；`digest_salt` 可空 | `users`（被指向）；`dataset_import_batch`、`task`、`task_run_cycle` 指向它，結構不變 | 可以，但有任何「內容已刪除」就拒絕並說明有幾個；匯入的人這一欄會遺失，再升版時重新補 | PostgreSQL 用 `ALTER TABLE`；SQLite 改定義文字（R5）           |
| 四張表的觸發器    | 改                         | 見 §狀態與資料庫的保護                                                                                                               | 觸發器讀 `task`、`task_run_cycle`                                                    | 可以，回到原本的內容                                                                 | PostgreSQL 換函式，並以 `FOR UPDATE` 鎖版本列；SQLite 刪掉再建 |
| `task_run_item`   | 加索引                     | `ix_task_run_item_dataset_item_id`                                                                                                   | 無                                                                                   | 可以                                                                                 | 相同                                                           |

**既有版本的匯入的人**：依序取 `dataset_version.sealed` 稽核的操作者、來源順序最後一批的審查人、資料集的建立者。稽核的對象識別碼是帶連字號的文字，SQLite 的 `uuid` 不帶，所以在程式裡比對，不用 SQL 的 join。補值前先拿掉版本的更新觸發器，同一個交易裡換成新的。

**步驟（兩種資料庫）**：先寫入一次（不改任何列）讓 SQLite 真的開啟交易 → 拿掉版本的觸發器 → 加兩欄 → 補值 → PostgreSQL 先跑完延後的檢查（和 `a7c3e5190b42` 相同） → 改限制 → 換觸發器 → 加索引 → 檢查。

**接在誰後面**：今晚有三個 revision 都從 `a7d3e5f1b208` 出發。本單最後合併，實作時把 `down_revision` 改成當時的 head，docstring 的 `Revises` 一起改，確認 `alembic heads` 只有一個。其他內容不必改：#774 只動操作歷程那張表，#778 只用 `ADD COLUMN` 在批次加一欄，都沒有碰 `dataset_version` 的定義文字；觸發器不列欄位名稱。#778 也改寫了主規格「後繼版本是自己的完整快照」那一條，本單的 delta 從它合併之後的條文開始。要跟著改的是測試：各個降版測試的步數與目標，以及降到 #774 之前要先用它的 `empty_history`。

## 給使用者的介面說明

`app/core/` 只有 `audit_registry.py` 多一筆登錄，沒有新增或修改元件的行為。

| 項目         | 說明                                                                                                                                             |
| :----------- | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外         | 不變：`AuditRecorder.record` 對沒有登錄的動作或欄位丟程式錯誤，不是使用者能修正的拒絕                                                            |
| 同步與否     | 不變：同步，只把一筆紀錄加進呼叫端的 session                                                                                                     |
| 失敗之後     | 呼叫端退回自己的交易；由每日清理重做                                                                                                             |
| 生命週期     | 登錄表在載入時建立、唯讀，可以跨 session 與行程使用                                                                                              |
| 下一個呼叫者 | `ReplacedVersionService`：`action="dataset_version.content_deleted"`、`actor=AuditActor.system()`、`task_id=<任務>`、`details={"version_no": 1}` |

## 權限檢查點

- 能觸發刪除的只有換檔成功這件事，它的授權不變：`task.detail.edit`、`dataset.ingestion.view`、`dataset.ingestion.create`、草稿，寫入前再看一次。沒有「刪除某一版」的入口。
- 工作收到的識別碼不被信任：每一次都重跑 R1 的四個條件，所以送錯或偽造的訊息最多得到 `kept`。
- **誰讀得到新的狀態與欄位**：沒有人。沒有端點回 `content_deleted`、`content_deleted_at` 或 `imported_by_user_id`；換掉的版本只露出父版本的號碼，和以前相同。
- **標記員碰不到答案**：受保護紀錄只刪不讀，刪除的語句留在唯一能碰那張表的檔案。刪除的筆數不進回應、稽核與紀錄，缺答案的位置跟著批次一起消失。沒有用過的版本不會有指派，所以標記員的路徑碰不到它。
- 外露掃描（`tests/integration/test_dataset_leak_scan.py`）加三段：刪除成功、刪檔案失敗、每日補刪；之後掃執行紀錄、稽核、背景訊息、暫存目錄，並確認所有資料表與上傳目錄裡都找不到舊版本獨有的記號。

## 測試

兩種資料庫都跑，除非另外寫明。每一列驗收由一個具名的測試證明；括號裡是把哪裡弄壞它會失敗。

| 驗收               | 測試（`backend/tests/`）                                                                                                                                                        |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 05-03-S72          | `integration/task/test_replaced_version_removal.py::test_an_unused_version_loses_its_content`（不送訊息；漏刪任何一張表或證明文件）                                             |
| 05-03-S73          | 同檔 `::test_only_the_version_a_round_used_stays`（查詢只看還開著的週期）                                                                                                       |
| 05-03-S74 (1)、(2) | `integration/task/test_replaced_version_sweep.py::test_the_daily_run_removes_what_was_left`，兩個參數：刪檔案失敗過一次的、升級前就換掉的（每日工作沒有登記或查詢漏掉其中一種） |
| 05-03-S75          | `test_replaced_version_removal.py::test_a_file_the_new_version_uses_stays`，甲、乙同一次上傳；之後每一筆與甲的檔案都讀得到（以整批刪除，或不扣掉共用的）                        |
| 05-03-S76          | 同檔 `::test_only_the_record_of_the_version_stays`，逐欄比對版本列，再換一次得到第 3 版（漏清任一個摘要欄；版本號跳過已刪除的）                                                 |
| 05-03-S78          | 同檔 `::test_the_old_task_settings_stay`：刪除之後，第一份存下的設定連同標籤與欄位名稱都沒有變，也沒有任何端點的回應帶著它們（刪除動到 `task_config_version`）                  |
| 05-03-S41 (2)      | `integration/task/test_deleted_version_refused.py::test_a_deleted_version_can_neither_be_bound_nor_published`（把任一處的條件放寬成「不是草稿」）                               |

| 主題           | 檔案                                                                                                                                                           | 看什麼                                                                                                                                                                                                                      |
| :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 資料庫的例外   | `integration/dataset/test_content_deleted_protection.py`                                                                                                       | 唯一放行的改變；多改任何一欄、四個條件各缺一個（還沒被換掉、綁定的是另一個資料集、還綁著、只剩已關閉的週期）、從草稿直接轉、直接新增、轉回去、刪版本列、`TRUNCATE`、取代寫入、只刪底下的列，全部拒絕                        |
| 等候中的引用   | `integration/dataset/test_content_deleted_races.py`（只有 PostgreSQL）                                                                                         | 另一個交易正要指向這個版本時，改狀態要等它，成立就拒絕                                                                                                                                                                      |
| 同時發生       | `integration/task/test_replaced_version_removal_races.py`                                                                                                      | 兩個刪除同時；刪除與下一次換檔同時，共用的檔案留著；刪除與發布同時                                                                                                                                                          |
| 失敗           | `integration/task/test_replaced_version_removal_failures.py`                                                                                                   | 每一個寫入點與 commit 各失敗一次、第二個檔案刪不掉、佇列收不下、故意漏刪一張表（`::test_a_forgotten_row_undoes_the_removal`）；每一次之後版本仍是已定版、換檔仍是 `200`，再跑一次就完成，稽核只有一筆                       |
| 讀到一半       | `integration/task/test_task_dataset_reading_races.py`                                                                                                          | 以 `Pause` 停在讀取中間，做完換檔與刪除再放行：`::test_the_label_preview_reads_the_new_version`、`::test_editing_reads_the_new_version`、`::test_the_lineage_reads_the_new_version` 都是 `200` 與新版本；試算與儲存是 `409` |
| 升級           | `integration/test_dataset_version_removal_migration.py`                                                                                                        | 有已定版的版本、批次、任務與週期指著它時，升、降、再升；定義與列和原本相同；補值的三個來源；有「內容已刪除」時拒絕降版；定義文字不是預期的樣子時停下且沒有改動；模型和資料庫沒有差異                                        |
| 外露           | `integration/test_dataset_leak_scan.py`                                                                                                                        | 見 §權限檢查點                                                                                                                                                                                                              |
| 讀取函式的名單 | `lint/test_dataset_version_readers.py`                                                                                                                         | 見 §哪些讀取函式要包                                                                                                                                                                                                        |
| 純邏輯         | `unit/task/test_dataset_removal.py`                                                                                                                            | 紀錄的固定格式與 `WARNING`、時間預算、固定起點時繞一圈而且每個版本只做一次、一個失敗接著做下一個、送出失敗只有一行                                                                                                          |
| 登記           | `unit/test_audit_registry.py`、`unit/test_worker_assembly.py`、`unit/test_check_constraints_match_migrations.py`、`unit/test_module_independence_exemption.py` | 新的動作、每日工作、CHECK 文字、兩條 `ignore_imports`                                                                                                                                                                       |
| 手動量         | 沿用 dataset-import D9 的方式                                                                                                                                  | 接近 400 MB、`task_run_item` 100,000 列：Lite 層不超過 50 秒、正式層不超過 60 秒；期間讀取照常                                                                                                                              |

直接寫 `dataset_version` 列的測試輔助（`integration/dataset_rows.py`、`tests/support/` 與 `tests/factories/` 裡的）要多帶匯入的人。換檔的測試會多送一則訊息，沿用既有攔截背景訊息的工具，不連 Redis。清資料用 #774 的 `triggers_lifted`。

### 和現有情境相反、要改寫的

| capability                  | 情境                                                          | 改成                                                       |
| :-------------------------- | :------------------------------------------------------------ | :--------------------------------------------------------- |
| `dataset-version`           | 「版本下架在定案前不得刪除」拿換掉的、沒發布過的第 1 版當例子 | 換成仍綁著的版本與有回合用過的版本；另加唯一的例外         |
| `dataset-version`           | 定版後不能原地改；刪掉的資料讀不到、任務只能綁已定版          | 加上例外與第三個狀態                                       |
| `task-dataset-replacement`  | 換檔後「第 1 版的項目、受保護內容與來源檔沒有改變」           | 只對有回合用過的版本成立；沒有用過的在換檔成功之後刪掉內容 |
| `dataset-protected-content` | 「稽核恰好每個成功的版本一筆」                                | 每個成功的版本一筆定版，刪掉內容時再一筆                   |
| `dataset-item-source`       | S41 現有的條文：只有已定版的版本能發布                        | 加上內容已刪除的那一種，一樣被拒絕                         |
| `backend-code-boundaries`   | 模組互相呼叫的放行條數寫成固定數字                            | 加上本單的兩條                                             |
| `database-migration`        | 只加新的情境                                                  | 有資料時的升降版、拒絕降版                                 |

測試檔裡對應的斷言（`test_discarding.py`、`test_task_dataset_update.py`、`test_task_dataset_update_leaks.py`）一起改。

## 技術待決問題

沒有。`CHANGELOG.md` 要寫明：升級後第一次每日清理就會刪掉既有的舊版本而且不能復原，升級前先備份。
