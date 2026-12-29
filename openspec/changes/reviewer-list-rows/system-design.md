# System Design

`TK/` 是 `backend/app/modules/task/`，`BT/` 是 `backend/tests/`，`IT/` 是 `BT/integration/task/`。以 #1228 合併後的程式為底。

## 決定

| #   | 決定                                                                                                                        | 沒有選的做法                                                                             |
| :-- | :-------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------- |
| S1  | 審核員的列有自己的端點、schema、router 與 service；`listAnnotationItems` 不變，審核員讀它照舊是空的一頁                     | 在同一個端點依角色回兩種列：標記員那一側的靜態檢查（碰不到作答與審核）就得放寬           |
| S2  | 「哪些是我的」只用 `ReviewerShareRepository` 的 `_parts`；篩選、筆數與搜尋都從它出發                                        | 在新的 repository 再寫一次條件：#1350 加第四種時會漏改                                   |
| S3  | 自己還沒送出的那幾筆，**先扣掉再去讀作答**；回應裡裝答案的那一格 `review` 整個是 `null`                                     | 讀出來再遮：內容會離開資料庫，讀取的時間也說得出別人的答案有多大                         |
| S4  | 分布統計用 #1258 規劃的 `answer_statistics.py`、`answer_names.py`，位置與規則相同；著色另成 `answer_tones.py`，因為門檻不同 | 沿用標記結果的 `band_of`：規格 04-01 第 73 條下方寫明不要互相套用                        |
| S5  | 平台把答案寫成最多 40 個字元再送；「（無）」「無法判定」與統計的句子由前端依語言組                                          | 送整份作答：一份可以到 5 MiB，一頁 100 列                                                |
| S6  | 一頁送來的作答滿 8 MiB 就不再讀；沒有讀完的**樣本**標 `answersDeferred`，由第二個端點一次補一筆                             | 不設上限：一頁最壞是幾 GB。截斷統計：數字會是錯的                                        |
| S7  | 每一句都以完整的鍵去查，不寫成合併；沒有新的索引與 migration                                                                | 合併：統計還不認得新的執行時，PostgreSQL 會每一個單位走一遍整次執行（#1228 `ca43506e7`） |

## 分層與類別

| 層         | 檔案                                                                                                                                                                                                                                                          | 狀態       | 做什麼                                                                                                               |
| :--------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--------- | :------------------------------------------------------------------------------------------------------------------- |
| Router     | `TK/router/review_list.py`                                                                                                                                                                                                                                    | 新增       | `list_review_units`、`get_review_item`；用既有的 `ReviewGrant`                                                       |
| Schema     | `TK/schemas/review_list.py`                                                                                                                                                                                                                                   | 新增       | 見 `api-contract.md`；欄位逐一列出                                                                                   |
| Service    | `TK/service/review_list.py`                                                                                                                                                                                                                                   | 新增       | `ReviewListService`：一個 `read_snapshot` 組出一頁，與補一筆                                                         |
| Service    | `TK/service/review_list_search.py`                                                                                                                                                                                                                            | 新增       | `ReviewUnitSearch`：姓名、短碼、狀態的字與時間的比對、切頁                                                           |
| Service    | `TK/service/review_list_answers.py`                                                                                                                                                                                                                           | 新增       | `ReviewAnswerReader`：一份一份讀、累加、上限；審核清單讀作答的唯一出口                                               |
| Service    | `TK/service/review_viewer.py`                                                                                                                                                                                                                                 | 修改       | 加 `branches(viewer, units)`：一句 `reviewed_by`，其餘照 `review_branch`；`branch` 改呼叫它，行為不變                |
| 純函式     | `TK/answer_names.py`、`TK/answer_statistics.py`                                                                                                                                                                                                               | 新增或沿用 | #1258 先做就用它的，見 [§標記分布統計](#標記分布統計)                                                                |
| 純函式     | `TK/answer_excerpt.py`                                                                                                                                                                                                                                        | 新增       | 一份作答在清單上寫成什麼，最多 40 個字元                                                                             |
| 純函式     | `TK/answer_tones.py`                                                                                                                                                                                                                                          | 新增       | 偏差幾個標準差                                                                                                       |
| 純函式     | `TK/search_rules.py`                                                                                                                                                                                                                                          | 修改       | 加 `unit_state_names(locale)`、`annotator_words(...)`；`RowRule.of` 多收狀態的字，標記員的結果不變                   |
| Repository | `TK/repository/reviewer_share.py`                                                                                                                                                                                                                             | 修改       | `page` 多 `state`；加 `count(viewer, run_id, state)`；加函式 `within_share(viewer, statement)`，給搜尋套上同一份條件 |
| Repository | `TK/repository/reviewer_search.py`                                                                                                                                                                                                                            | 新增       | 一位審核員的單位裡符合搜尋的，照清單順序                                                                             |
| Repository | `TK/repository/review_list_answers.py`                                                                                                                                                                                                                        | 新增       | 一頁樣本已送出的名額（人、時間、序號，沒有內容）；作答的原文，串流                                                   |
| Repository | `TK/repository/search_texts.py`                                                                                                                                                                                                                               | 修改       | 比對一段文字的兩個私有方法改成模組函式，兩種搜尋共用；標記員的句子不變                                               |
| 沿用，不改 | `review_units`、`unit_state`、`ReviewViewerReader`、`own_open_items`、`annotator_names`、`ItemTextReader.list_summaries`、`SearchTextRepository.named_by_id`、`HistoryReader`、`review_branch`、`answer_formats.py`、`answer_settings.py`、`answer_values.py` | —          | 搜過 `app/core/` 與 `app/modules/task/`                                                                              |

```mermaid
classDiagram
  direction LR
  class review_list_router {
    <<router>>
  }
  class ReviewListService {
    <<service>>
    +list(grant AccessGrant, run_type RunType, query ReviewQuery, limit int, offset int, locale str) ReviewUnitPageData
    +item(grant AccessGrant, run_type RunType, item_id str) ReviewListItemData
  }
  class ReviewUnitSearch {
    <<service>>
    +find(viewer ReviewViewer, run_id UUID, config_version_id UUID, wanted WantedUnits, limit int, offset int) FoundUnits
  }
  class ReviewAnswerReader {
    <<service>>
    +page(config StoredSettings, slots Sequence~SubmittedSlot~, shown Collection~UUID~) AnswerPage
    +item(config StoredSettings, slots Sequence~SubmittedSlot~, shown Collection~UUID~) ItemAnswers
  }
  class ReviewViewerReader {
    <<service #1228>>
    +viewer(task_id UUID, user_id UUID, membership_id UUID) ReviewViewer
    +own_open_items(run_id UUID, user_id UUID, item_ids Collection~UUID~) frozenset~UUID~
    +branches(viewer ReviewViewer, units Sequence~ReviewUnitRow~) Mapping~UUID, ReviewBranch~
  }
  class HistoryReader {
    <<service #774>>
    +activity(viewer HistoryViewer, assignment_ids Collection~UUID~) Mapping~UUID, UnitActivity~
  }
  class ReviewerShareRepository {
    <<repository #1228>>
    +page(viewer ReviewViewer, task_id UUID, run_id UUID, limit int, offset int, state ReviewUnitState | None) list~ReviewUnitRow~
    +count(viewer ReviewViewer, run_id UUID, state ReviewUnitState | None) int
  }
  class ReviewerSearchRepository {
    <<repository>>
    +candidates(viewer ReviewViewer, run_id UUID, config_version_id UUID, asked AskedUnits) Sequence~UnitCandidate~
    +authors(viewer ReviewViewer, run_id UUID) Mapping~UUID, UUID~
    +co_submitters(viewer ReviewViewer, run_id UUID, authors Collection~UUID~) Mapping~UUID, UUID~
  }
  class ReviewListAnswerRepository {
    <<repository>>
    +slots(run_id UUID, item_ids Collection~UUID~) list~SubmittedSlot~
    +submitted(run_id UUID, slot_ids Sequence~UUID~) AsyncIterator~StoredText~
  }
  class AnnotationRecord {
    <<model>>
    +assignment_id UUID
    +author_membership_id UUID
    +answer_payload dict
    +status str
    +submitted_at datetime | None
  }
  review_list_router --> ReviewListService
  ReviewListService --> ReviewerShareRepository
  ReviewListService --> ReviewUnitSearch
  ReviewListService --> ReviewAnswerReader
  ReviewListService --> ReviewViewerReader
  ReviewListService --> HistoryReader
  ReviewListService --> ReviewListAnswerRepository
  ReviewUnitSearch --> ReviewerSearchRepository
  ReviewerSearchRepository ..> ReviewerShareRepository : within_share
  ReviewAnswerReader --> ReviewListAnswerRepository
  ReviewListAnswerRepository --> AnnotationRecord
```

## 一頁怎麼組

都在同一個 `read_snapshot`，句數只隨頁的大小，不隨執行：

1. `find_granted_task` 再查一次任務與角色；這個階段沒有執行時是空的一頁
2. `ReviewViewerReader.viewer`：現在與以前的審核員資格、在不在名冊、能不能仲裁
3. `count(viewer, run, None)` 是 `unitCount`，不看篩選，畫面靠它分兩種空的；有狀態時另外數一次當 `total`
4. 那一頁的單位：沒有搜尋用 `page`，有搜尋用 `ReviewUnitSearch`
5. `own_open_items`：這一頁哪幾筆他自己還沒送出
6. `slots`：這一頁樣本已送出而沒有排除的名額，只有識別碼、序號、作者與第一次送出的時間
7. 姓名與短碼（`annotator_names`）、編號與摘要（`named_by_id`、`list_summaries`）、動作（`branches`，`arbitration` 就是「仲裁」，其餘是「編輯」）、最後動作與耗時（`HistoryReader.activity`，照自己那一頁的順序取值）
8. **最後**才讀作答，只讀第 5 步扣掉之後的樣本

累計耗時只在 `activity` 給 `TimedUnitActivity` 時才有。可仲裁而不歸他的、自己還沒送出的，出口本來就不給；**他裁定過而不歸他的也不給**，所以 A-2 的建議不必寫任何程式。

## 誰看得到答案

- 靜態檢查 `BT/lint/test_review_list_readers.py`：從 `router/review_list.py` 與 `service/review_list.py` 追 import，`ReviewListAnswerRepository` 只有 `service/review_list_answers.py` 用得到，`answer_payload` 只在那一個 repository；沒有任何檔案讀決策草稿、送出過的審核、`current_record`、`own_answer`。`test_annotation_list_readers.py` 的 `REVIEW` 加本單的檔案，標記員那一側碰到就失敗
- `ReviewAnswerReader` 收「可以給的樣本」，不自己判斷；`ReviewListService` 只有一處算它：這一頁的樣本減掉 `own_open_items`
- 作答固定查 `status = 'submitted'`，別人的草稿不會離開資料庫
- `getReviewItem` 的順序同 #1228：先找那一筆在不在這次執行，再看自己有沒有還沒送出的（`409`），最後才看他有沒有那一筆的單位（沒有是 `404`）
- 紀錄檔只有任務、標了幾筆，不寫內容、樣本、人與搜尋字串

## 搜尋

`task_item_search_text` 的字和人無關，標記員與審核員比同一份。一個單位符合，是下面任何一項含有搜尋字串：

| 比對什麼                                          | 在哪裡比                                     |
| :------------------------------------------------ | :------------------------------------------- |
| 編號、摘要全文、每一個輸入欄位、列號              | 資料庫，同標記員                             |
| 審核狀態那個標籤的整句字，例如「爭議中 · 未定稿」 | 先在程式裡看哪幾種狀態的字含有它，再以狀態比 |
| 完成時間，照裝置的時區                            | 程式，同標記員                               |
| 標記員那一格的字：姓名，和**那一列有顯示**的短碼  | 見下                                         |

**姓名**：`authors` 先以 `within_share` 取**他這次執行那一份單位**不重複的作者，再經 `member_directory` 拿這幾位的姓名與短碼，在程式裡比。不讀任務的成員名單：以前的成員會一直累積，和這次執行無關的人也不該被讀到。得到兩組資格：

1. 姓名本身符合的：作者是他的單位都算
2. 只有整格的字（`{姓名} #{短碼}`）符合的：那一列要真的顯示短碼才算。已刪除的帳號一定顯示；有同名的，要同一筆樣本另有一位同名的人也送出過，用一句相關子查詢看。那位同名的人可能不在他的單位裡，所以只在有這一組時多問一句 `co_submitters`：這幾位作者的單位所在的樣本還有誰送出過，同樣從他那一份出發

寫成整格的字只有一個函式 `search_rules.annotator_words(name, code, locale, *, with_code)`，已刪除的帳號寫「已刪除的使用者」。**A-1 改成不比對短碼時，只把呼叫端的 `with_code` 改成 `False`，第 2 組就是空的**，已刪除的帳號也搜不到。前端與平台的字由 `BT/contracts/test_list_labels.py` 比對。

自己還沒送出的那幾筆照樣搜得到，因為上面每一項都看得到；標記結果與統計從來不比對，沒有那條路。

查詢從 `within_share` 的單位出發，字、時間、作者、位置都以完整的鍵逐個查；SQLite 先由主鍵取得那幾筆字的位置再照存放順序讀，做法同標記員。任何一筆還沒有備妥的字，回 `500` 並照既有的方式記一行。

## 標記結果怎麼寫

`answer_excerpt.py` 只看 `answer_formats.py` 登錄的呈現方式，不看輸出類型的名稱（Hard Rule 5）：

| 呈現方式    | 寫法                                                                                   | 沒作答 |
| :---------- | :------------------------------------------------------------------------------------- | :----- |
| `labels`    | 名稱以 `, ` 隔開；階層標籤寫完整路徑 `上層 / 下層`                                     | `null` |
| `scores`    | 一個維度寫數字；好幾個照設定的順序寫 `[4, 5.5]`                                        | `null` |
| `spans`     | 一個實體一行：`文字`、`(類型)` 兩段，沒有逗號                                          | `null` |
| `relations` | 一筆關係一行，同一種形式：`主體→`、`客體`、`(關係)` 三段；沒有關係類型時用觸發詞的文字 | `null` |
| `text`      | 原文                                                                                   | `null` |

回應是 `lines`：一行一個陣列，裡面是依序相連的幾段，**先在段與段之間換行**，單獨一段就比格子寬時才在段內斷開；`text`、`labels`、`scores` 是一行一段，照一般的文字換行。40 個碼位算全部各段的總和，不算換行；超過的在第 40 個之後接「…」，後面的行不列。寫滿就停，不先組出整段。

## 標記分布統計

照 #1258 `system-design.md` §標記分布統計 與 §答案 寫，檔名、位置、規則都相同；先做的那一張建。介面在這裡定名，#1258 後做時直接用：

```python
class LabelNames:                      # answer_names.py
    def path(self, stored: Sequence[str]) -> tuple[str, ...]: ...   # 找不到是 LookupError
    def place(self, stored: Sequence[str]) -> int: ...               # 設定的順序

class OutputTally:                     # answer_statistics.py；一份一份加，不留原文
    def add(self, value: Mapping[str, Any] | None, *, bypassed: bool) -> None: ...
    def result(self) -> OutputStatistics: ...

@dataclass(frozen=True, slots=True)
class OutputStatistics:
    bypassed: int
    labels: tuple[LabelCount, ...]           # 路徑、次數；labels 與 spans
    dimensions: tuple[DimensionStatistics, ...]  # 名稱、mean、std、lower、upper，不四捨五入
    relations: tuple[RelationCount, ...]     # 摘要、第一次出現的位置、次數；沒有文字
```

- 母體標準差；上下界是平均 ± 1.5 倍；同次數依設定的順序，關係依第一次出現的位置
- 只有計算：不 import `service/`、`repository/`、`schemas/` 與資料庫；`BT/lint/test_answer_reader_only.py` 先建這一半的檢查
- **本單不寫 `band_of`**，那是標記結果的著色，由 #1258 加
- **這一頁的關係以關係的名稱合計**（`causes×6`）；同一份算法換一個鍵，結果等於把標記結果每一種關係的次數依名稱加起來。寫法各自照自己的頁（規格 04-01 第 71 條）
- **計數的記憶體很小，但會隨關係的筆數變大**：每一筆關係只留 10 位元組的摘要，一份接一份排在一起，位置就是它在裡面的順序；讀完、作答都不在記憶體之後才數，超過 200,000 筆時依摘要分成幾份、一份一份數，不必重讀。20 份各 5 MiB、每一筆都不同時約 140 萬筆，摘要共 14 MB。**原本規劃的是 16 位元組、放在字典裡、超過 500,000 種就重讀**，實測做不到規格的 20 MB：只算計數，20 份比 2 份多約 230 MB，改成每份 100,000 種仍多約 90 MB，而且要讀 16 遍。改了之後整條讀取在 Linux 上多 11 MB、只讀一遍。10 位元組在 140 萬種時碰撞的機率約 10⁻¹²
- 這一頁以關係的名稱當鍵（`OutputTally` 的參數 `relations_by`，`relation` 或 `name`），用同一個計數器，不同時數兩種。每一份各取最多的 10 個再合起來，同一個名稱一定在同一份裡。只有要列出的那幾個，才依第一次出現的位置去找文字：一頁用還留著的原文，不再讀一次；`getReviewItem` 不留原文，回去讀那幾份
- 回應裡每一種輸出類型最多列出現次數最多的 **10** 個，同次數照上面的順序，其餘以 `hasMore` 說還有；名稱最多 40 個碼位加「…」。完整的統計在任務詳情的標記結果

## 著色

`answer_tones.py`：輸入每一份的分數與 `DimensionStatistics`，每個維度算 `|值 − 平均|`，和 `1.5 × std`、`1 × std` 比；`math.isclose`（相對與絕對都是 `1e-9`）視為沒有超過。取最嚴重的維度：`over_one_and_half`、`over_one`、`within`。`std` 是 0、標了無法判定、不是評分的，依序是 `within`、`null`、`null`。

## 放不下的作答

- 一頁：照清單順序，每 16 個名額一句；不超過 65,536 個字元的作答和那一句一起送來，更長的只送來一個記號，輪到它時才單獨讀一份。**不用資料庫的串流**：驅動程式的轉接層固定一次向游標要 50 列，實測 20 份各 5 MiB 在數第一份之前就全部送來。每一份在執行緒解析、加進那一筆樣本的 `OutputTally`、寫出自己那幾列的 40 個字元
- 送來的原文滿 8 MiB 就不再送出下一句。一句送來多少，收到時就全部計入，不等輪到那一份；所以一頁最多是 8 MiB 加上**最後一句**：一份長的（最多約 5 MiB），或 16 份短的。沒有讀完的樣本不給半份的統計，標 `answersDeferred`。排在很大那一筆**後面**的樣本，除了已經跟著同一句送來的，也標，再逐筆補
- 一筆：`getReviewItem` 讀完那一筆的全部作答。同一個行程一次只算一筆，等的人還沒開快照
- 一般的任務一個請求就畫完
- 自己還沒送出的樣本不讀、不計入 8 MiB，`review` 是 `null`，所以從標記看不出別人的作答有多大
- 存著的作答形狀不對時丟例外、回 `500`，log 只有名額識別碼

## 花多少

| 動作                       | 跟什麼一起變大                                                          |
| :------------------------- | :---------------------------------------------------------------------- |
| 一頁，有沒有狀態篩選都一樣 | 他自己的單位數（排序與計數）；仲裁者另外加上審過的單位，同 #1228 的左欄 |
| 搜尋                       | 他自己的單位數，每一個讀一次備妥的字                                    |
| 作答                       | 這一頁樣本的已送出份數，滿 8 MiB 就停，最多再加最後一句                 |

- 上限：每一次讀取 PostgreSQL 5 秒、SQLite 10 秒；`getReviewItem` 20 秒。1 GB、2 顆 CPU 的容器，三次取最高
- 資料：200,000 筆、50 位成員（40 位標記員、10 位審核員）。沿用 `review`、`review-arbiter` 的資料，另加一種試標：每筆 3 位標記員、600,000 個單位、每位審核員 60,000 個
- PostgreSQL 量兩種狀態：剛寫好還沒有統計、統計之後。`IT/test_review_list_volume.py` 照 `test_review_volume.py`：20 筆與 200,000 筆的句數相同；統計之後才加的一次執行，沒有任何一句走過的列超過整次執行的三倍；讀作答與名額的句子不隨執行變大
- partial index 的條件直接寫進句子（`app.core.db.constant`），不當參數送：PostgreSQL 可能替一句的所有值共用一份計畫，那份計畫用不到條件是參數的索引，改成每一個單位讀完整張作答。實測搜尋姓名那一句曾經跑了 17 分鐘；三個頁面的測試都以 `plan_cache_mode = force_generic_plan` 再量一次走過的列
- 以前的成員：另一份資料多 5,000 位離開的標記員，搜尋的時間與讀到的帳號數不得變多
- 最大的作答：一頁裡的前幾筆各 20 份、每份 5 MiB，後端的記憶體最多 700 MB；另有一筆 20 份各 5 MiB、**每一筆關係都不同**的，在限制記憶體的行程裡讀，2 份與 20 份的高點相差不到 20 MB。量的是整條讀取：資料庫送來的、解析、計數與補讀名稱，不是只量計數
- 超過任何一個上限就停下回報，不自己調上限、改成只搜一部分或加索引。最可能要的是只收爭議中的部分索引，那要 migration，由維護者決定

**量到的**（2026-12-29，提交 `285d38195`）：在 GitHub 的機器（`ubuntu-latest`）上量，不是開發者的電腦；後端容器 1 GB、2 顆 CPU，每種資料庫三輪、每一輪每一個讀取三次，表裡是九次的最高（秒）。平均負載最高 2.7。之後只改了一頁的作答怎麼計入額度，送來的只會更少，沒有重量。

| 資料                                 | 讀取                                          | SQLite | PostgreSQL，還沒有統計 | PostgreSQL，有統計 |
| :----------------------------------- | :-------------------------------------------- | -----: | ---------------------: | -----------------: |
| 20,000 個單位                        | 清單的頭尾、每一種狀態                        |   0.67 |                   0.64 |               0.76 |
| 同上                                 | 搜尋：全部、一個、零個、一位標記員、短碼      |   1.15 |                   0.84 |               1.00 |
| 仲裁者，20,900 個                    | 清單的頭尾、每一種狀態                        |   1.15 |                   0.78 |               0.99 |
| 同上                                 | 搜尋                                          |   1.71 |                   1.02 |               1.56 |
| 試標每筆三位，60,000 個              | 清單的頭尾、每一種狀態                        |   1.99 |                   1.71 |               1.60 |
| 同上                                 | 搜尋                                          |   3.67 |                   3.47 |               2.97 |
| 20,000 個，另有 5,000 位離開的標記員 | 搜尋一位標記員（沒有他們時 1.11、0.84、1.00） |   1.14 |                   0.85 |               1.03 |
| 前三筆各 20 份、每份 5 MiB           | 一頁                                          |   0.87 |                   0.55 |               0.50 |
| 同上                                 | 補一筆（上限 20 秒）                          |   7.16 |                   8.18 |               7.89 |

後端的記憶體最多 305 MB（補最大的那一筆時），其他讀取最多 175 MB。清單那幾列含新行程的第一次讀取。

## 關鍵情境

### Scenario: 自己沒送出就先不能審那一筆

```mermaid
sequenceDiagram
  participant Client
  participant Router
  participant Service as ReviewListService
  participant Repository
  participant DB
  Client->>Router: GET review-units
  Router->>Service: list(grant, runType, query, limit, offset, locale)
  Service->>Repository: 這一頁的單位（within_share）
  Repository->>DB: 歸他的、審過的、可仲裁的，照清單順序
  Service->>Repository: own_open_items(這一頁的樣本)
  Repository->>DB: 他自己還沒送出的
  Note over Service: 可以給的樣本 = 這一頁 − 還沒送出的
  Service->>Repository: submitted(可以給的樣本的名額)
  Repository->>DB: 已送出的作答；還沒送出的那幾筆不在句子裡
  Service-->>Router: 那幾列 review 是 null
  Router-->>Client: 200
```

### Scenario: 審核員搜得到姓名與狀態的註記

```mermaid
sequenceDiagram
  participant Client
  participant Router
  participant Search as ReviewUnitSearch
  participant Repository
  participant DB
  Client->>Router: GET review-units?search=王小明&timeZone=Asia/Taipei
  Router->>Search: find(...)
  Search->>Repository: 他這一份單位的作者
  Repository->>DB: 不重複的作者，從 within_share 出發
  Search->>Search: 姓名、短碼、狀態的字先在程式裡比
  Search->>Repository: candidates(作者、狀態、備妥的字)
  Repository->>DB: 他的單位裡符合的，照清單順序
  Search->>Search: 時間比對、總筆數、切頁
  Search-->>Router: 這一頁的單位
  Router-->>Client: 200
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                            | 異動 | 摘要                                         |
| :---------------------------- | :--- | :------------------------------------------- |
| §04-01 審核員的清單（規劃中） | 新增 | 兩個端點、分層、作答只有一個出口、搜尋與上限 |
| §決策紀錄                     | 新增 | 一列，標為規劃                               |

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動。

## 權限檢查點

| 位置                                  | 檢查                                                                                                   |
| :------------------------------------ | :----------------------------------------------------------------------------------------------------- |
| `ReviewGrant`（Router，先於參數檢查） | 登入；路徑上的作用角色是審核員而且他現在有這個身分；任務發布過、沒有封存；平台開著 `annotation.review` |
| `find_granted_task`（快照裡）         | 授權之後才被移除或封存的，是 `404`                                                                     |
| `within_share`                        | 只有他的單位                                                                                           |
| `own_open_items`                      | 自己還沒送出的那幾筆，作答不讀                                                                         |
| `HistoryReader`                       | 最後動作與累計耗時給到哪裡                                                                             |

標記員到不了這兩個端點（`404`）；審核員的回應裡也沒有標準答案、切分與測試集的任何記號：樣本的文字只經 `ItemTextReader`，它只點名用途是輸入、編號與指定成標題的背景欄位。`BT/support/leak_calls.py` 登記兩個端點，掃描沿用既有的。
