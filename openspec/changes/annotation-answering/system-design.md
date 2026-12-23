# System Design

本文件是 change `annotation-answering`（issue #778）的後端設計，脈絡基準是同目錄的 `system-analysis.md`，用詞也照它。九個待決問題照主 session 2026-12-23 的決定，下文寫「決定 n」。這是預先規劃，還沒有程式；欄位與錯誤的全文在 `api-contract.md`，畫面在 `ui-design.md`。

本單接在 #1279、#1159（與它要等的 #1200）之後，#1317 之前；不等 #1280，它排在 #1317 之後。#1279 的名稱已對過它的程式（`b6da58b72`），#1200 對過它的分支（`b3c9d8b08`）。

## 決定

| #   | 決定                                                                                                       | 沒選的做法                              | 這樣做的代價                                                                                         |
| :-- | :--------------------------------------------------------------------------------------------------------- | :-------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| A1  | **沒有新的端點**：設定加在外框 `getAnnotationWorkspace`，預填加在 `getAnnotationWorkspaceItem`             | 另開預填的端點                          | 題目的回應變大。換到授權、`404` 與預先讀都沿用 #1279，題目和預填一定是同一筆                         |
| A2  | 「每一筆都有值」與整欄的形狀在**匯入讀檔時**算好，存進 `dataset_import_batch` 的新欄 `public_column_facts` | 發布時掃描；第一次有人開啟時掃描再記住  | 多一個欄位與一次 migration，匯入多花一點時間。換到開一筆只多讀最多 10 列，而且結果隨資料集定版不再變 |
| A3  | 哪一欄對到哪一種輸出類型，**每次讀取由設定推得，不存**                                                     | 發布時算好存進設定                      | 每開一筆多跑一次小的純函式。換到同一件事只有一個來源；設定可以改，資料集的事實不必重算               |
| A4  | 平台把值整理成**固定的形狀**照給；位置、標籤、上限對不對由畫面判斷                                         | 平台判斷完只給合法的；或給原本的 JSON   | 標記員拿得到不合法的那幾筆的值（它本來就是公開的）。換到判斷的規則和新增任務共用一份，不必在後端再寫 |
| A5  | 設定只給**清單登錄的欄位**，連同互動種類；回應不為哪一種輸出類型另開欄位                                   | 為八種各定一個 schema；或整份設定交出去 | 設定的值在 API 上是一般的物件，畫面要依欄位的種類讀。換到加一種輸出類型不改後端                      |
| A6  | 設定缺少必要內容時，外框的 `outputTypes` 給**空陣列**，和 #1279 的「輸出類型是空的」同一條路               | 多一個旗標或錯誤碼                      | 回應看不出缺什麼，負責人要問平台管理者看 log。換到畫面只有一種判斷，#1279 的做法不必改               |
| A7  | 宣告的預填欄位存成 `config_payload.prefill_fields{}`，和 `field_role_map{}`、`thread_field_map` 放在一起   | 放進 `output_configs{}` 的片段          | 上傳設定檔時帶不進它。換到片段的檢查完全不用改；欄位名稱本來就都放在片段外面                         |
| A8  | 沒有預填時，那一種**不在清單裡**，不說原因                                                                 | 回 `null` 加原因代碼                    | 負責人在工作區查不出原因，要回新增任務的欄位預覽看（規格 04-02 §預填 第 13 條就是這樣寫）            |
| A9  | 新舊兩份對應規則（平台的 Python、新增任務的 TypeScript）由**同一份案例檔**約束                             | 只留一份                                | 規則寫兩次。新增任務在上傳前就要算，那時檔案還在瀏覽器；標記員則不能拿到整份資料集，所以少不了       |

## 分層與類別

### `backend/app/modules/dataset/`

| 層         | 檔案                                         | 狀態 | 做什麼                                                                                                                                                                                         |
| :--------- | :------------------------------------------- | :--- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 純函式     | `column_facts.py`                            | 新增 | `value_shape`：只判斷一個值的形狀，不建立整理過的內容，匯入用；`classify_value`：形狀加整理過的內容，只給 `read_prefill`；`ColumnFactsScan`：一個檔案的整欄事實；`merge_facts`：多個檔案怎麼合 |
| Service    | `service/column_facts.py`                    | 新增 | `version_column_facts(db, version_id)`、`read_prefill(value)`；從 `service/__init__.py` 匯出                                                                                                   |
| Repository | `repository/column_facts.py`                 | 新增 | **只選** `public_column_facts` 與 `item_count` 兩欄。不碰分類清單                                                                                                                              |
| 匯入       | `prepared_import.py`、`service/importing.py` | 修改 | 讀每一筆時順便累計，只看分類是可公開的欄位；`PreparedFile` 多 `column_facts`；`add_files` 一起寫                                                                                               |
| 草稿       | `repository/drafts.py`、`service/drafts.py`  | 修改 | 複製批次時一起複製（`_COPIED_BATCH_COLUMNS`）；`protect_column` 在同一個 `UPDATE` 拿掉那一欄                                                                                                   |
| 定版       | `service/sealing.py`                         | 修改 | 事實不是空值時，欄位名稱要和 `classification_manifest.public[]` 相同，否則是既有的 `classification`；沒有紀錄的檔案不比                                                                        |
| Model      | `models/import_batches.py`                   | 修改 | 多一欄                                                                                                                                                                                         |

### `backend/app/modules/task/`

| 層      | 檔案                                                                  | 狀態 | 做什麼                                                                                                                                                                                             |
| :------ | :-------------------------------------------------------------------- | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 純函式  | `prefill_sources.py`                                                  | 新增 | 每一種輸出類型由哪一欄預填，見[§哪一欄預填哪一種](#哪一欄預填哪一種)                                                                                                                               |
| 純函式  | `workspace_settings.py`                                               | 新增 | 凍結的設定變成畫面要的清單，並判斷有沒有缺少必要內容                                                                                                                                               |
| Service | `service/item_texts.py`（#1279）                                      | 修改 | `content` 改成 `answering`：在快照裡把題目與預填要的值一次讀回，還不整理；`prefills_of` 在快照之後整理成預填。仍是唯一能 import `dataset` 的地方（`BT/lint/test_annotation_list_readers.py` 會擋） |
| Service | `service/annotation_workspace.py`（#1279）                            | 修改 | 外框以 `workspace_outputs` 取代清單也用的 `output_types_of`；一筆題目改呼叫 `answering`，離開快照之後和 `item_fields` 在同一個執行緒做 `prefills_of`                                               |
| Schemas | `schemas/annotation_workspace.py`（#1279）                            | 修改 | 見[§瀏覽器多收到什麼](#瀏覽器多收到什麼)                                                                                                                                                           |
| 設定    | `task_settings_rules.py`、`service/task_create_payload.py`            | 修改 | `StoredSettings.prefill_fields`；`build_config_payload` 多一個選填的具名參數，有值才寫                                                                                                             |
| 設定    | `service/settings_update.py`，與 #1200 的 `service/dataset_update.py` | 修改 | 每一條會寫新設定版本的路都把存著的原樣帶過去（規格 03-02 §欄位預覽與欄位的用途 補充條）                                                                                                            |

**新增前搜過什麼**：`dataset` 沒有存整欄的事實。#1200 的 `column_profiles.py` 算型別與缺值，但每次現算、只給編輯草稿的負責人用，也不分預填的形狀。#1258 的 `is_public_in_every_record` 只回一欄有沒有缺，第一次要掃描，而且不知道形狀。開一筆要的資料集版本，`AnnotationTaskRow.dataset_version_id` 已經有。有沒有值的判斷沿用 `reading_rules.is_answer`；取值沿用 `public_values`；實體與關係是哪兩種沿用清單的 `entitySource`。`app/core/` 不加東西。

`ignore_imports` 不另加：沿用 #1258 登記的 `app.modules.task.service.item_texts -> app.modules.dataset.service`。兩個純函式不 import `dataset`，事實以 Protocol 收。

```mermaid
classDiagram
  direction LR
  class get_annotation_workspace {
    <<router，沿用 #1279>>
  }
  class get_annotation_workspace_item {
    <<router，沿用 #1279>>
  }
  class AnnotationWorkspaceService {
    <<service，修改>>
    +open(grant AccessGrant, run_type RunType, wanted str | None, locale str) AnnotationWorkspaceData
    +item(grant AccessGrant, run_type RunType, item_id str) AnnotationWorkspaceItemContentData
  }
  class ItemTextReader {
    <<service，修改>>
    +answering(config StoredSettings, version_id UUID, item_id UUID) AnsweringContent
    +prefills_of(content AnsweringContent) tuple~OutputPrefill~
  }
  class workspace_settings {
    <<純函式，新增>>
    +workspace_outputs(config StoredSettings, catalog WorkspaceCatalog, locale str) WorkspaceOutputs
  }
  class prefill_sources {
    <<純函式，新增>>
    +candidate_columns(config StoredSettings) tuple~str~
    +prefill_sources(config StoredSettings, facts Mapping~str, ColumnFacts~, declarations Mapping~str, OutputSettingsEntry~) Mapping~str, str~
  }
  class column_facts_service {
    <<dataset service，新增>>
    +version_column_facts(db AsyncSession, version_id UUID) Mapping~str, ColumnFacts~
    +read_prefill(value object) PrefillValue | None
  }
  class ColumnFactsRepository {
    <<repository，新增>>
    +of_version(version_id UUID) list~BatchFactsRow~
  }
  class column_facts {
    <<純函式，新增>>
    +classify_value(value object) ClassifiedValue | None
    +merge_facts(files Sequence~Mapping~) Mapping~str, ColumnFacts~
  }
  class ColumnFactsScan {
    <<純函式，新增>>
    +add(names Sequence~str~, values Sequence~object~) None
    +result() Mapping~str, ColumnFacts~
  }
  class prepare_import {
    <<匯入，修改>>
  }
  class public_values {
    <<dataset service，沿用 #1258>>
  }
  class ColumnFacts {
    <<value object>>
    +shape ColumnShape
    +complete bool
    +sound bool
    +objects bool
  }
  class AnsweringContent {
    <<value object>>
    +columns tuple~ContentColumn~
    +values Mapping~str, object~
    +sources Mapping~str, str~
  }
  class WorkspaceOutputs {
    <<value object>>
    +outputs tuple~WorkspaceOutput~
    +problem SettingsGap | None
  }
  class DatasetImportBatch {
    <<model>>
    +id UUID
    +item_count int
    +public_column_facts dict | None
  }
  get_annotation_workspace --> AnnotationWorkspaceService
  get_annotation_workspace_item --> AnnotationWorkspaceService
  AnnotationWorkspaceService ..> workspace_settings
  AnnotationWorkspaceService --> ItemTextReader
  workspace_settings ..> WorkspaceOutputs
  ItemTextReader ..> prefill_sources
  ItemTextReader --> column_facts_service
  ItemTextReader --> public_values
  ItemTextReader ..> AnsweringContent
  column_facts_service --> ColumnFactsRepository
  column_facts_service ..> column_facts
  ColumnFactsRepository --> DatasetImportBatch
  prepare_import --> ColumnFactsScan
  ColumnFactsScan ..> column_facts
  column_facts ..> ColumnFacts
```

## 瀏覽器多收到什麼

沒列的欄位不得出現。#1279 的欄位都不改意思，沒有 BREAKING。

### 外框：每一種輸出類型的設定

`outputTypes[]` 依凍結的設定的順序（04-02-S71）。既有的 `key`、`name`、`group` 之外加：

| 欄位                | 型別                           | 來源                                                                                                                                                              |
| :------------------ | :----------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `preview`           | 互動種類（既有的列舉）         | 清單登錄的。**用哪一種控制項只看它**                                                                                                                              |
| `showsPreviewTitle` | boolean                        | 清單既有的登錄：要不要顯示輸出類型的名稱（`output_settings.json` 的 `showsPreviewTitle`）                                                                         |
| `rendersInput`      | boolean                        | 清單登錄的：自己會不會呈現題目                                                                                                                                    |
| `rendersEvidence`   | boolean                        | 清單登錄的：自己會不會呈現背景參考                                                                                                                                |
| `entitySource`      | string，可空                   | 清單登錄的：實體從哪一種輸出類型來。整合區塊看它，不看名稱                                                                                                        |
| `fields[]`          | `{ key, kind, dimensionKeys }` | 清單登錄的設定欄位；不含「允許無法判定」，那一項看 `allowsBypass`。`dimensionKeys` 只有單一維度有，其他是 `null`。標題、提示與預設值不給                          |
| `settings`          | 物件                           | 凍結的片段裡，**鍵屬於 `fields[]` 的那些**。沒有登錄、不收、已淘汰的鍵與 `entitySource` 的紀錄都不給                                                              |
| `allowsBypass`      | boolean                        | 允許無法判定。固定允許的三種一律為真（#1159 的 `keep_always_on`；`frozen_settings` 直接拿存著的設定，所以這裡要自己呼叫它）；其他看凍結的設定，沒寫時照清單的預設 |

外框另加 `itemNames`：字串的清單，凍結的項目對名稱；不是項目對時是空的。空字串照給，畫面退回欄位的原始名稱（04-02-S76）。

不給：欄位的用途表、宣告的預填欄位、大分類、抽樣、筆數、門檻、設定檔檔名。欄位的用途只在題目裡以 `fields[].role` 出現，#1279 已經有。

### 題目：預填

`prefills[]`：有預填的輸出類型一項，依設定的順序；沒有就是空陣列。

| 欄位         | 型別                              | 說明                       |
| :----------- | :-------------------------------- | :------------------------- |
| `outputType` | string                            | 輸出類型的 `key`           |
| `value`      | 依 `shape` 分辨的八種形狀，見下表 | 這一筆在那一欄的值，整理過 |

| `shape`       | `value`                                                                                                     |
| :------------ | :---------------------------------------------------------------------------------------------------------- |
| `label`       | 字串。單選標籤與自由文本都用它                                                                              |
| `number`      | 數字                                                                                                        |
| `label_list`  | 字串的清單                                                                                                  |
| `label_paths` | 路徑的清單，每條路徑是字串的清單                                                                            |
| `number_map`  | `{ name, value }` 的清單。名稱是使用者取的，不當鍵                                                          |
| `spans`       | `{ segment, start, end, label }` 的清單                                                                     |
| `triples`     | `{ first, relation, second, relationType }` 的清單；前三個是 `{ text, position }`，`position` 沒有時 `null` |
| `empty`       | 空的清單。這一筆是空清單時一律用它，不管那一欄是哪一種形狀                                                  |

- **來源欄位的名稱不給**，值裡沒有列到的子欄位也不給
- `position` 是 `{ segment, start, end }`。來源沒帶位置就是 `null`，**不用文字回推**（04-02-S112、S300）
- `segment` 沒寫是 `null`；寫了但不是整數一律給 `-1`，畫面照「記的段落不存在」處理
- `start`、`end` 是字元的位置，原樣照給，超出、顛倒或不是整數都不改
- 分數原樣照給，9 不改成 5，3.4 不吸附（04-02-S89、S317）
- 字串裡寫不進 UTF-8 的字元，和題目用同一個函式各換成一個 `U+FFFD`，位置才對得上
- **這一筆是空清單**：那一種照樣在 `prefills` 裡，值是 `empty`。拿掉的話，每一筆的項目就不同，看起來像是那一筆有別的原因；它說的只是可公開的內容，和切分無關
- **每一筆的項目相同**：有沒有預填由整份資料集與設定決定，和是哪一筆無關

## 整份資料集的事實：在哪裡算、存在哪裡

| 問題           | 做法                                                                                                                                                                                                                                                                                                                                    |
| :------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 什麼時候算     | 匯入時。平台本來就要讀完每一筆，那時每一欄的值都已經解開                                                                                                                                                                                                                                                                                |
| 算什麼         | 每個**可公開**的欄位四項：形狀、每一筆都有值、清單的內容都讀得懂、有沒有含物件的清單                                                                                                                                                                                                                                                    |
| 存在哪裡       | `dataset_import_batch.public_column_facts`，一個檔案一份。一個版本最多 10 列                                                                                                                                                                                                                                                            |
| 怎麼合         | 讀取時合。**只有零筆紀錄的檔案略過**；其他檔案有任何一個的這一欄是空值（本單之前匯入的），整個版本就沒有事實、全部不預填，不是 `500`。每個檔案都要有那一欄而且都有值，才算有值；形狀不同就是混用                                                                                                                                        |
| 後來會不會變   | 不會。版本定版後由資料庫的觸發器擋住。草稿階段欄位只能從可公開改成受保護，那時拿掉那一項                                                                                                                                                                                                                                                |
| 空清單         | `[]` 算有值（維護者裁定 2026-12-23，04-02 Q74、03-02 Q54）：`complete` 仍然是真。它不是一種形狀，形狀只看其他筆；全部都是空清單時記 `shape` 是 `empty`、`complete` 是真，和「全部沒有值」（`complete` 是假）分得開。`is_missing` 不改，因為輸入與背景參考的空清單仍算缺值；`column_facts.py` 用現有的 `is_answer`，它就是「空清單除外」 |
| 換檔（#1200）  | 保留的檔案一起複製，新的檔案重算                                                                                                                                                                                                                                                                                                        |
| 兩種資料庫     | 計算在 Python，在寫進資料庫之前，所以結果相同。欄位型別是 `json`，和同一張表的其他 JSON 欄相同，收得下 `U+0000`                                                                                                                                                                                                                         |
| 數字           | 匯入時已經是浮點數，寫不進浮點數的在匯入就被拒絕；讀取時 `public_values` 給的是 `NumberText`，它是字串的一種。`read_prefill` 先變成浮點數再判斷形狀，兩邊才會相同；直接判斷會把每個分數當成標籤                                                                                                                                         |
| 以前匯入的檔案 | 是空值。版本裡只要有一個這樣的檔案，整個版本都不預填，新的檔案也一樣；全部重新上傳才有。見 O1                                                                                                                                                                                                                                           |
| 多花多少       | 在開發機以試寫的程式量過（2026-12-23，Python 3.12）：20 萬筆、20 個一般的欄位約 0.4 秒；20 萬筆、每筆 20 個範圍約 1.7 秒；2,000 萬格約 3 秒。匯入時只判斷形狀，不建立整理過的內容。記憶體的試驗與上限見 `design.md` D8                                                                                                                  |

形狀的規則照新增任務的 `prefill-shapes.ts` 與 `prefill-scan.ts`：缺值不算形狀，**空清單算有值但也不算形狀**，所以不會造成混用；`true`、`false` 不是分數；一層清單與路徑混用是 `mixed_lists`，其他混用是 `other`。存下來的紀錄沒有變，所以 `PREPROCESSING_VERSION` 不動。只有兩處不同，都寫進案例檔：

| 不同                                       | 平台                                           | 新增任務           | 為什麼                                                                                        |
| :----------------------------------------- | :--------------------------------------------- | :----------------- | :-------------------------------------------------------------------------------------------- |
| 三元組的主體、客體沒有位置，或只是一個字串 | 是 `triples`                                   | 認不得，整欄不帶入 | 決定 7                                                                                        |
| 同一個節點在不同上層之下、標籤種類太多     | 不另外記；到畫面一筆一筆和設定比，對不上就略過 | 資料錯誤，擋下一步 | 新增任務擋著，任務建立時不會有這種欄位；之後換資料集或改用途才可能有，那時照決定 3 略過並說明 |

**內容已刪除的版本**（`content_deleted`，規格 05-03 §保存與刪除的四級規則 第 6 條，由 #1295 落地）：批次連同這一欄一起刪掉。只有從來沒有回合用過的舊版本才會這樣，而工作區只讀回合凍結的版本，所以**永遠不會讀到它**。`version_column_facts` 只讀已定版的版本；拿到別的狀態是程式錯誤，和找不到版本相同，不當成「沒有預填」。換檔時保留的檔案在刪除之前就連同事實複製到新的版本。

## 哪一欄預填哪一種

`prefill_sources` 是純函式，依序做五步。它只看清單登錄的形狀與 `entitySource`，不看輸出類型的名稱。

1. 取用途是輸出的欄位，依設定的欄位順序；沒有事實的當作不存在
2. 每一欄依形狀找得到幾種選了的輸出類型。恰好一種才算對到；`mixed_lists` 對到收一層清單或路徑的那一種，`other` 與 `empty` 對不到。每一筆都是空清單的欄位是 `empty` 而且每一筆都有值：它對不到任何一種，也不會和別的欄位搶同一種
3. 同一種被兩欄對到，兩欄都不算
4. **宣告的蓋過對到的**：`prefill_fields{}` 有這一種時，只看宣告的那一欄。它的用途要是輸入或背景參考，而且形狀是這一種收的；不成立就沒有預填，也不退回第 3 步的結果。輸入的欄位有含物件的清單時，「實體的來源」與「由它取實體的那一種」就算沒有宣告，也不用第 3 步的結果
5. 剩下的欄位要每一筆都有值、內容都讀得懂，而且不是 `mixed_lists`

「實體的來源」與「由它取實體的那一種」就是清單的 `entitySource` 連起來的那兩種。其他輸出類型出現在 `prefill_fields{}` 時不理它，照第 3 步。

第 2、3 步先於第 5 步，和新增任務相同：有缺值的那一欄仍然佔著它對到的那一種，另一欄不會頂替。關係類型的選單**只來自凍結的設定**，不從預填的三元組加，所以沒通過守門的欄位帶不進任何類型（04-02-S137）。

新增任務在瀏覽器算、平台再算一次，是因為兩邊拿得到的東西不同（A9）。案例檔是 `backend/tests/contracts/prefill_source_cases.json`：一例給幾筆紀錄、欄位用途與選了哪些輸出類型，期望每一欄的形狀、有沒有缺，與每一種由哪一欄預填。兩邊各跑全部；兩邊不同的例子寫明另一邊的答案，做法同 `dataset_reading_cases.json`。

## 畫面用這些資料時要守的

後端不判斷值合不合法，所以下面幾條要在前端成立。元件怎麼切在 `ui-design.md`。

| 形狀                        | 和設定怎麼比                                             | 對不上時                                                                             |
| :-------------------------- | :------------------------------------------------------- | :----------------------------------------------------------------------------------- |
| `label`，單選               | 標籤在不在選項裡                                         | 不帶入，算一個「和任務設定不符」                                                     |
| `label`，自由文本           | 字元數有沒有超過上限                                     | 同上                                                                                 |
| `label_list`、`label_paths` | 節點或整條路徑在不在標籤樹裡；數量有沒有超過最多可選     | 那一條不帶入；帶得進的合起來仍超過上限時，整個輸出類型不帶入，不替他挑，算 1 個      |
| `number`                    | 在不在範圍內。不看級距                                   | **照原值顯示並擋送出**（04-02-S89），不算在「不符」裡                                |
| `number_map`                | 名稱是不是設定的維度；範圍同上                           | 多出來的不帶入，少的維度維持「尚未評分」；每多一個或每少一個都算一個「不符」         |
| `spans`                     | 先看段落與位置，再看標籤，最後看和前面已帶入的有沒有相交 | 位置與相交各有自己的句子；標籤不在設定裡算「不符」                                   |
| `triples`                   | 有位置的每一端看段落與位置；關係類型在不在設定裡         | 位置不合法整筆不帶入；類型不在設定裡時**只拿掉類型**，三元組照樣帶入，算一個「不符」 |

- 不符的合起來只說一次「有 {n} 個預標記和任務設定不符，未帶入」，不寫內容，也不擋送出（規格 04-02 §預填 第 14、15 條，由 #1294 寫入）
- **已帶入的**才是「已作答」；略過到一筆都不剩就不是
- 預填只在這一筆第一次讀到時帶入一次；重新讀取、切回頁籤都不再帶
- 整筆的答案放在頁面的一個地方，形狀照字典的五種，位置照字元。字元與 JavaScript 索引的換算只在一個共用的模組，由 #1159 建、本單搬到共用層（決定 8）
- 純關係識別時，既有的實體就是帶進來的三元組的主體與客體。一個都沒有時顯示決定 4 的句子：這一筆是空清單，或那一欄整欄沒有預填（後者每一筆都有這一句）。畫面自己看得出來，平台不另外給旗標
- `empty`（這一筆是空清單）：控制項空白，不列在說明裡，不算「不符」，不算已作答，也不自動勾「無法判定」

位置不合法的句子，項目對要寫出是哪一段的名稱（「{name}」的預標記…），名稱取自外框的 `itemNames`，空字串退回那個輸入欄位的 `fields[].name`；`segment` 說得出是哪一段，所以平台不必多給。

## 任務設定缺少必要內容

`workspace_outputs` 對凍結的每一種輸出類型檢查。**有一種不成立，整份就是空的**，不留下好的那幾種，也不補預設值。

| 檢查                                         | 不成立的例子                       | 原因代碼（只進 log）  |
| :------------------------------------------- | :--------------------------------- | :-------------------- |
| 至少一種輸出類型                             | `outputs[]` 是空的                 | `no_outputs`          |
| 清單登錄了這一種                             | 清單拿掉了它                       | `unknown_output_type` |
| 清單標為必填的每個設定都在                   | 沒有 `label_options`、沒有吸附單位 | `missing_setting`     |
| 標籤、實體類型、標籤樹至少一項有名稱         | 空清單                             | `empty_labels`        |
| 每個維度有名稱，最小值小於最大值，級距大於 0 | 一個維度都沒有；1 到 1；級距是 0   | `invalid_dimension`   |

- 選填的（關係類型、項目對名稱、最多可選數量、字數上限）缺了不算
- **不用** `validate_task_config` 整份重驗：檢查規則以後會變嚴（例如 #1159 的級距上限），已經發布的舊任務不能因此打不開
- 結果：外框照樣 `200`、`outputTypes` 是空陣列，左欄與指引照常；題目照給，`prefills` 是空的。畫面顯示 04-02-S05 的那一句，沒有任何控制項
- log 一行警告：設定版本的識別碼、輸出類型的鍵與原因代碼，沒有設定的內容。同一個版本每次讀外框都會記
- 沒有新的錯誤碼。預填讀到的值和存著的形狀不同（空清單除外），或那一筆沒有值，代表資料壞了：`500 INTERNAL_ERROR`，log 只有任務與資料集版本的識別碼，不當成沒有預填

## 關鍵情境

共同的前段（登入、作用角色、`404` 與 `403`、那一筆是不是自己的）照 #1279，不重畫；以下從授權通過、那一筆確認是自己的之後畫起。

### 哪些條目用得到平台

| 用到什麼                       | 條目（04-02-）                                                                                                                    |  數 |
| :----------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- | --: |
| 題目的 `prefills`              | S89、S106、S107、S112、S133、S134、S135、S136、S137、S145、S146、S147、S300、S301、S302、S310、S312、S317、S321、S323、S366、S385 |  22 |
| 外框的設定                     | S37、S71、S81、S82、S83、S85、S86、S91、S93、S94、S95、S99、S100、S104、S110、S111、S114、S115、S318、S319、S320                  |  21 |
| 題目的 `fields`（#1279 已有）  | S73、S74、S75、S76、S77、S78、S79、S80、S290、S298、S306、S322、S373；其中 S74、S76、S306 另用外框的 `itemNames`                  |  13 |
| **都在畫面上，平台沒有事要做** | S72、S84、S87、S88、S90、S92、S96、S97、S98、S101、S102、S103、S105、S108、S109、S113、S292、S307、S316                           |  19 |

另驗的 S01、S05 用外框；03-02-S254 的預填那一部分用 `prefills`。

### Scenario: 少一筆就整欄不預填

```mermaid
sequenceDiagram
  participant Leader as 專案負責人的請求
  participant I as prepare_import
  participant F as ColumnFactsScan
  participant DB
  participant Client as 標記員的請求
  participant T as ItemTextReader
  participant P as prefill_sources
  Leader->>I: 匯入資料集（既有的建立任務或換檔）
  loop 每一筆紀錄
    I->>F: add(只有可公開欄位的值)
    Note over F: 其中一筆沒有值：那一欄 complete 變成假
  end
  I->>DB: 批次與 public_column_facts 一起寫入，然後定版
  Client->>T: 讀自己的一筆，它在那一欄有值
  T->>DB: 這個版本每個檔案的事實（最多 10 列）
  T->>P: 設定、合併後的事實
  P-->>T: 沒有來源；用途是輸出或宣告的都一樣
  T->>DB: public_values：只點名題目的欄位
  T-->>Client: 200：prefills 是空陣列，沒有原因
```

### Scenario: 有預填就以實際值初始化

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWorkspaceService
  participant T as ItemTextReader
  participant P as prefill_sources
  participant D as dataset service
  participant DB
  Client->>S: GET …/annotation-workspace-items/{datasetItemId}
  S->>DB: 任務、凍結的設定與資料集版本；那一筆是自己的
  S->>T: answering(設定, 版本, 那一筆)
  T->>D: version_column_facts(版本)
  D->>DB: public_column_facts、item_count
  T->>P: prefill_sources(設定, 事實, 清單)
  P-->>T: 單選標籤由那一欄預填
  T->>D: public_values([那一筆], 題目的欄位加那一欄)
  D->>DB: dataset_item 一列
  Note over S,DB: 快照結束
  S->>T: prefills_of(讀回來的值)
  T->>D: read_prefill(值)
  D-->>T: 形狀與整理過的內容
  opt 值是空的，或形狀和事實不同
    T-->>Client: 500 INTERNAL_ERROR，不含欄位名稱與內容
  end
  T-->>S: 題目與預填
  S-->>Client: 200：prefills 有單選標籤一項
```

### Scenario: 有宣告預填欄位就不看輸出欄位

```mermaid
sequenceDiagram
  participant Client
  participant T as ItemTextReader
  participant P as prefill_sources
  participant D as dataset service
  participant DB
  Client->>T: 讀一筆（設定宣告了實體的預填欄位，用途是背景參考；另有用途是輸出的實體欄位）
  T->>D: version_column_facts(版本)
  T->>P: prefill_sources(設定, 事實, 清單)
  P->>P: 輸出欄位對到實體，被宣告的那一欄蓋過
  P-->>T: 實體由宣告的那一欄預填
  T->>D: public_values(題目的欄位，已含背景參考)
  D->>DB: 不點名用途是輸出的那一欄
  T-->>Client: 200：只有宣告那一欄的實體
```

04-02-S136 走同一條；資料裡沒有宣告的 `entities` 欄位從頭到尾不會被點名。

### Scenario: 宣告欄位用途是輸出就不預填

```mermaid
sequenceDiagram
  participant Client
  participant T as ItemTextReader
  participant P as prefill_sources
  participant D as dataset service
  Client->>T: 讀一筆
  T->>P: prefill_sources(設定, 事實, 清單)
  alt 宣告的欄位用途是輸出（S134）
    P-->>T: 沒有來源，不退回輸出欄位
  else 宣告的欄位沒有用途、不存在或不可公開（S135、S137）
    P-->>T: 沒有來源
  else 沒有宣告，輸入是物件陣列（S133）
    P-->>T: 實體與關係都沒有來源
  end
  T->>D: public_values：只點名題目的欄位
  T-->>Client: 200：prefills 沒有這一種；三種情況的回應相同
```

### Scenario: 非輸出用途的欄位被剝除

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWorkspaceService
  participant T as ItemTextReader
  participant D as dataset service
  participant DB
  Client->>S: 外框與一筆題目
  Note over S: 外框不含任何欄位名稱
  S->>T: answering(設定, 版本, 那一筆)
  Note over T: 設定只存有用途的欄位，所以沒有用途的那一欄連名稱都不會被點名
  T->>D: public_values(有用途而且用得到的欄位)
  D->>DB: 只讀 dataset_item，不讀受保護的表
  T-->>Client: 200：沒有那一欄的名稱、值或「有東西沒給」的記號
```

### Scenario: 不猜三元組的位置

```mermaid
sequenceDiagram
  participant Client
  participant T as ItemTextReader
  participant D as dataset service
  Client->>T: 讀一筆（三元組的主體只是一個字串）
  T->>D: read_prefill(值)
  Note over D: 沒有位置就是沒有，不和題目的文字比對
  D-->>T: triples：主體的 position 是空值，也沒有段落
  T-->>Client: 200：文字照給，position 是 null
```

### Scenario: 區塊依設定順序排

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWorkspaceService
  participant W as workspace_settings
  participant DB
  Client->>S: GET …/annotation-workspace
  S->>DB: 任務與凍結的設定（既有的那一句）
  S->>W: workspace_outputs(設定, 清單, locale)
  loop 依 outputs[] 的順序
    W->>W: 清單登錄的互動種類與欄位；片段只取登錄的鍵
  end
  W-->>S: 輸出類型的清單
  S-->>Client: 200：outputTypes 與 itemNames
```

### Scenario: 輸出類型是空的要擋

```mermaid
sequenceDiagram
  participant Client
  participant S as AnnotationWorkspaceService
  participant W as workspace_settings
  participant Log
  Client->>S: GET …/annotation-workspace
  S->>W: workspace_outputs(設定, 清單, locale)
  alt 沒有輸出類型、清單沒有登錄、缺必填的設定，或維度用不了
    W-->>S: 空的清單與原因代碼
    S->>Log: 警告：設定版本、輸出類型、原因代碼
    S-->>Client: 200：outputTypes 是空陣列，其他照常，不說缺什麼
  else 都有
    W-->>S: 完整的清單
    S-->>Client: 200
  end
```

「嘗試送出標記」那一半由 #1317 驗，它要在自己的寫入裡用同一個函式擋。

## 測試

後端整合測試用真的路由與兩種資料庫。宣告的預填欄位、缺少內容的設定都由測試直接準備，因為沒有畫面做得出來。

| 驗什麼                           | 測試                                                                                                                                                                                                                                                                                                                                                                |
| :------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 兩邊的對應規則相同               | `tests/unit/task/test_prefill_source_cases.py` 與前端的 `prefill-source-cases.test.ts` 跑同一份 `prefill_source_cases.json`：八種形狀、缺值的每一種寫法、`true`、混用、兩欄對一種、一欄對兩種、缺一筆的欄位仍佔著它的類型、空清單的四種（有幾筆是、全部是、和 `null` 一起、在字串欄位裡）、數字樣子的欄位名稱                                                       |
| 整欄的事實                       | `tests/unit/dataset/test_column_facts.py`：一個檔案、多個檔案、零筆的檔案略過、其中一個檔案沒有事實時整個版本沒有、某個檔案沒有那一欄、合併的順序不影響結果；`value_shape` 和 `classify_value` 對全部案例的形狀相同                                                                                                                                                 |
| 匯入、複製、改成受保護、定版     | `tests/integration/dataset/test_column_facts_stored.py`：存的欄位和可公開的清單相同；受保護欄位的名稱與值帶記號，新的一欄裡找不到；後繼版本保留的檔案有同樣的事實；草稿改成受保護後那一項不見；事實少一欄時不能定版；定版後改不動                                                                                                                                   |
| 內容已刪除的版本                 | 同一個檔案：直接以 `content_deleted` 的版本呼叫會丟程式錯誤；換檔之後舊版本的內容刪掉，新版本保留的檔案仍有事實（#1295 合併之後才加）                                                                                                                                                                                                                               |
| 空值                             | 同一個檔案：`public_column_facts` 是空值的批次，匯入舊的樣子，`prefills` 是空的，不是 `500`；一個舊檔案加一個新檔案的版本也一樣（`test_workspace_prefill.py` 再從端點驗一次）                                                                                                                                                                                       |
| **只差切分的兩份資料集逐字相同** | `tests/integration/task/test_workspace_prefill_isolation.py`：固定識別碼與發布的種子，公開內容相同，只有切分、答案與其他受保護的值不同；以 #1279 的 `annotation_world` 建；有預填、少一筆、宣告的欄位三種設定，兩個端點的每一筆、兩種語言，本文與標頭逐字相同，只先換掉時間與追蹤編號                                                                               |
| 比對真的抓得到                   | 同上的反例：把測試集的那幾筆改成多一個鍵、或把事實改成連受保護的欄位一起算，比對必須失敗                                                                                                                                                                                                                                                                            |
| 不說原因                         | 同上：`api-contract.md` §沒有預填時不說原因 的六種，每一種的每個變體都各讀一次，題目回應除了識別碼、時間與追蹤編號逐字相同                                                                                                                                                                                                                                          |
| 每一筆的項目相同                 | 同上：同一個任務裡的每一筆，`prefills` 的 `outputType` 清單相同，包含切分是測試的那幾筆                                                                                                                                                                                                                                                                             |
| 不該讀的沒有讀                   | `tests/integration/task/test_workspace_prefill.py` 以 SQL 監聽確認：沒有來源的輸出欄位、沒有用途的欄位，名稱不在參數裡；不讀 `dataset_item_private` 與 `classification_manifest`；開一筆比 #1279 最多多一句，和資料集大小無關                                                                                                                                       |
| 每一種形狀與宣告的欄位           | 同上：八種輸出類型各一例；S133–S137、S366、S385 各一例；沒有位置的三元組；段落是字串或小數時給 `-1`；大的整數、`1.10`、代理字元                                                                                                                                                                                                                                     |
| 設定只給登錄的                   | `tests/unit/task/test_workspace_settings.py`：片段與設定裡多放帶記號的鍵（含 `source_output`、已淘汰的鍵、`prefill_fields`、欄位用途表），回應找不到；鎖住回應的欄位名單                                                                                                                                                                                            |
| 缺少必要內容                     | 同上：清單的每一種，拿掉每一個必填的設定都是空的清單；選填的拿掉不受影響；兩種裡一種壞掉也是空的；log 有設定版本與原因代碼，沒有設定的內容；用更嚴的檢查規則不影響舊任務                                                                                                                                                                                            |
| **加一種輸出類型不改程式**       | `tests/integration/task/test_workspace_new_output_type.py`：清單多一種虛構的、用既有的互動種類與形狀，外框排得出來、帶得進預填。前端以同一份回應測畫得出來                                                                                                                                                                                                          |
| 沒有依名稱判斷                   | `tests/lint/test_answering_no_type_names.py`：本單新增的後端檔案、工作區與共用控制項的前端資料夾，字串常數不得等於任何一種輸出類型的鍵。`free_text` 同時是互動種類，所以只有查表的 `output-controls.tsx` 可以寫八種互動種類，而且只能當那張表的鍵；其他檔案一律禁止。反例都要失敗：別的檔案寫 `"free_text"`、任何檔案（含查表的那一個）拿 `key` 和 `"free_text"` 比 |
| 宣告的預填欄位原樣保留           | `tests/integration/task/test_prefill_fields_kept.py`：儲存基本資料、標記設定、換檔（#1200）之後仍在；沒有的不會多出這個鍵；`getTaskSettingsDetail` 不回它                                                                                                                                                                                                           |
| 新增任務的預覽不變               | 既有的單元與端對端測試一個都不改就通過                                                                                                                                                                                                                                                                                                                              |
| migration                        | 既有的升降版測試加這個 revision：有已定版的資料時升得上去，也降得下來，觸發器都還在                                                                                                                                                                                                                                                                                 |

`critical-coverage.json` 的「答案隔離」（#1279 建）加 `modules/dataset/` 的 `column_facts.py`、`service/column_facts.py`、`repository/column_facts.py`，與 `modules/task/` 的 `prefill_sources.py`、`workspace_settings.py`。#1279 的靜態檢查另外認得「讀 `public_column_facts` 的檔案要在清單裡」。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`、`docs/diagrams/architecture/endpoint-authorization.mdx`

| 文件                         | 節                                | 異動 | 摘要                                          |
| :--------------------------- | :-------------------------------- | :--- | :-------------------------------------------- |
| `backend-modules.mdx`        | §04-02 作答的設定與預填（規劃中） | 新增 | 規則、分層、類別圖與讀一筆的時序圖            |
| `backend-modules.mdx`        | §dataset                          | 修改 | 一條：匯入時記下整欄的事實（規劃中）          |
| `endpoint-authorization.mdx` | §標記工作區的作答內容（規劃中）   | 新增 | 兩個讀取多給什麼、遮蔽什麼；角色與 PRD 格不變 |
| 兩份                         | §決策紀錄                         | 新增 | 各一列，標為規劃                              |

- `error-codes.mdx` 不改：沒有新的碼，也沒有新的端點
- `frontend-routes.mdx` 由 `ui-design.md` 那一側改（`openspec/config.yaml` 的 `rules.ui-design`）
- #1279 規劃的測試「用途是輸出的欄位，名稱不在 SQL 參數裡」要改成「沒有拿來預填的輸出欄位」
- #1279 在同一份文件也有「規劃中」的節，還沒合併。合併後本單的兩節併到它的節底下

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`（`pnpm check:er` 通過）

| 表                     | 異動                      | 欄位／索引                                                                                             | 波及的表（依字典 FK 與被參照）      | Alembic migration 可逆                                                                                                                   | SQLite 與 PostgreSQL 的差異                                                                                                                                                                          |
| :--------------------- | :------------------------ | :----------------------------------------------------------------------------------------------------- | :---------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dataset_import_batch` | 加一欄                    | `public_column_facts`，`json`，可空；沒有索引                                                          | 無：`dataset_item` 指向它，結構不變 | 可以。降版拿掉這一欄，算好的事實就沒了，再升版也不會補回，要重新上傳檔案才有。有已定版的資料時兩個方向都能跑，因為改結構不觸發列的觸發器 | 兩邊都用原生的 `ALTER TABLE … ADD COLUMN`／`DROP COLUMN`。SQLite **不得**用重建資料表的 batch 模式，那會弄丟觸發器；2026-12-23 以 SQLite 3.45 試過，加減欄位後列與觸發器都在，已定版的列也仍然改不動 |
| `task_config_version`  | `config_payload` 多一個鍵 | `prefill_fields{}`：輸出類型的鍵對到一個欄位名。沒有宣告就沒有這個鍵                                   | 無                                  | 不需要 migration。退回舊程式時多的鍵沒有作用，但舊程式存設定時會丟掉它                                                                   | 物件的鍵順序沒有意義，`jsonb` 重排不影響。`content_digest` 包含它                                                                                                                                    |
| `annotation_record`    | 只改說明                  | 作答內容的五種形狀與「位置照字元」，從 #1258 的分支原樣搬來。它改排在 #1317 之後，而本單就要用這個形狀 | 無                                  | 不需要                                                                                                                                   | 無                                                                                                                                                                                                   |

沒有新的表。作答不存，由 #1317 做。

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。不在 `core`、但別的單會用的：

| 項目           | `version_column_facts`、`read_prefill`                                                                                   | `workspace_outputs`                                            |
| :------------- | :----------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------- |
| 例外歸哪一類   | 沒有使用者的拒絕。沒有這個版本、還沒定版或內容已刪除，都是程式錯誤，`500`。認不得的值 `read_prefill` 回 `None`，不丟例外 | 不丟例外；設定用不了時回空的清單與原因代碼，由呼叫端決定怎麼回 |
| 同步或 async   | 前者 async、只讀；後者是同步的純函式                                                                                     | 同步的純函式，不讀資料庫                                       |
| 失敗後誰負責   | 呼叫端的 `read_snapshot` 會 rollback，不重試                                                                             | —                                                              |
| 生命週期與邊界 | 回傳純值，只活在這個請求；背景工作要用時另以同步 session 讀同一欄                                                        | 同左                                                           |
| 下一個呼叫者   | #1228：審核員看到的控制項。初始值是受審的答案，不是預填                                                                  | #1317 送出時擋設定不完整；#1228 的外框                         |

## 權限檢查點

| 動作         | 誰                                     | 檢查                                                                               |
| :----------- | :------------------------------------- | :--------------------------------------------------------------------------------- |
| 讀外框的設定 | 作用角色是標記員，而且他有             | 完全照 #1279：`annotation.annotate` 的格、發布過、快照裡再確認。設定是凍結的那一版 |
| 讀題目與預填 | 同上，那一筆還要是自己受派、沒有被排除 | 同上                                                                               |

對到 PRD §權限矩陣「04 標記清單與標記工作區」的產出標記，標記員 `R/C/E (o)`，只用 `R`，沒有超出上限。兼任專案負責人的標記員拿到的完全相同。

**標記員能接觸到的地方看不到答案**：

- 預填的值只有一條路，`item_texts.py` 到 `public_values`，它只讀 `dataset_item`。受保護的半邊在另一張表，只有一個 repository 能 import（#1199 的契約）
- 整欄的事實只算可公開的欄位，計算時拿不到受保護欄位的名稱與值。所以少一筆時每個人的每一筆都沒有預填，看不出是哪一筆少，也看不出和測試集有沒有關係
- 平台在這條路上沒有任何分支看切分或答案，也不說為什麼沒有預填
- 建立者標成可公開又選成輸出的欄位，就是要給標記員看的（規格 05-03 §匯入前要把欄位分成可公開與受保護 第 11 條），平台不猜它是不是答案

## 誰先合併

| 需要的                                                         | 來自  | 還沒合併時                                             |
| :------------------------------------------------------------- | :---- | :----------------------------------------------------- |
| 三個端點、`public_values`、`item_texts.py`、「答案隔離」的清單 | #1279 | 不能開工                                               |
| 固定允許無法判定；位置照字元；新增任務「少一筆就整欄不帶入」   | #1159 | 不能開工（決定 8）。案例檔由本單建，兩邊從那時起一起跑 |
| `field_order[]`；換檔會寫新的設定版本                          | #1200 | 不能開工：#1159 要等它。換檔那一條由本單接             |
| 字典的五種形狀                                                 | #1258 | 不用等：本單已經原樣搬來。#1258 合併時同一段沒有差異   |

## 技術待決問題

沒有未決的題目。都由主 session 於 2026-12-23 依維護者的授權決定，維護者可覆核。

| #   | 問題                                             | 決定                                                                                                                                           |
| :-- | :----------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| O1  | 本單之前匯入的資料集要不要補算整欄的事實         | 不補，那些任務沒有預填，重新上傳檔案才有；實作時在 `CHANGELOG.md` 寫一句。補算要在升版時掃描每一份資料集，還要暫時拿掉「定版後不能改」的觸發器 |
| O2  | 預填的三元組，關係類型不在設定裡時略過什麼       | 只拿掉類型，三元組留著（規格 04-02 Q70，由 #1294 寫入）                                                                                        |
| O3  | `is_public_in_every_record` 要不要改讀整欄的事實 | 本單不改，留給 #1258                                                                                                                           |

`ui-design.md` 的七題（刪除實體時連同三元組、鍵盤圈選、手機停住 0.8 秒、過渡期那一句、共用控制項的外觀、再圈一次既有的實體、長標籤折行）也都已決定，全部只在畫面上，後端不變。
