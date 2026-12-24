# API Contract

本次無 API 變更。

- 沒有新增或修改端點，`openapi.json` 與前端產生的 client 不變。
- 為什麼沒有：本單是共用的底座，還沒有任何畫面讀或寫歷程。讀的端點屬於 #775、#776、#1351、#1259，寫的屬於 #1317、#1229、#781、#1259，各自訂契約、角色與錯誤碼。先開一個通用的「讀歷程」端點，就要替還沒設計的畫面決定形狀，也多一個標記員到得了的出口。
- 既有回應不加欄位，標記員到得了的端點沒有新的答案風險。

## 常駐文件異動

本次無常駐文件異動（`error-codes.mdx`、`endpoint-authorization.mdx` 都不變）。

## 給後面的單

這一節不是 HTTP 契約，是後面的單拿得到的 Python 介面，全部由 `app.modules.task.service` 匯出。端點自己決定 JSON 的形狀，但**看不到的欄位必須不在 JSON 裡，不得放 `null`、空字串或「已遮蔽」的記號**。

### 寫入

```python
async def record_history(db: AsyncSession, write: HistoryWrite) -> tuple[UUID, ...]: ...
```

`HistoryWrite`：一個人的一次動作。

| 欄位                  | 型別                      | 說明                                                                                                                                    |
| :-------------------- | :------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------- |
| `task_id`             | `UUID`                    | 任務                                                                                                                                    |
| `actor_membership_id` | `UUID`                    | 真正動手的人在這個任務的成員資格                                                                                                        |
| `actor_task_role`     | `TaskRole`                | 他當時的任務角色，必須和那一列成員資格的角色相同；仲裁者填 `reviewer`，讀的時候由動作認出是仲裁者                                       |
| `account_session_id`  | `UUID \| None`            | 這次請求的登入紀錄；不確定就 `None`，不猜                                                                                               |
| `at`                  | `datetime`                | 完成時間；用和自己的結果同一個時間                                                                                                      |
| `timing`              | `WorkTiming`              | 二選一：`measured(started_at, lead_time_ms)`、`unknown(started_at)`。**每一個角色都必帶起算時間**，專案負責人也一樣；沒有「不給」的選項 |
| `items`               | `tuple[HistoryItem, ...]` | 至少一筆，依這個順序編號；耗時只寫進第一筆，其餘由函式留空                                                                              |

`HistoryItem`：

| 欄位             | 型別                        | 說明                                                                                                                                                                                                                                                                                                            |
| :--------------- | :-------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `assignment_id`  | `UUID`                      | 哪一個名額                                                                                                                                                                                                                                                                                                      |
| `action`         | `HistoryAction`             | 八種之一                                                                                                                                                                                                                                                                                                        |
| `output_key`     | `str \| None`               | `draft_saved`、`submitted` 給 `None`；其他六種必填，而且必須在輸出類型目錄裡                                                                                                                                                                                                                                    |
| `reason`         | `str`                       | 沒有理由給空字串，不可省略                                                                                                                                                                                                                                                                                      |
| `answer_changed` | `bool`                      | 沒有預設值；`accepted`、`bypassed`、`exception_resolved` 改過答案時一定要附快照                                                                                                                                                                                                                                 |
| `snapshot`       | `Mapping[str, Any] \| None` | 動作之後的完整作答，形狀照字典 `annotation_record` §`answer_payload` 的結構（五種形狀）。標記員提交時照提交的規則；其他動作的「無法判定」可以沒有理由，清單可以是空的。**一律是整份**：評分的維度要和那一輪凍結的設定一樣多，只裁定一個爭議項時也要把那一項放回整份作答再交。維度名稱由函式自己從設定讀，不必傳 |
| `source_id`      | `UUID \| None`              | 產生這筆事件的紀錄；存進哪一欄由動作決定                                                                                                                                                                                                                                                                        |

| 項目     | 約定                                                                                                                                                                                                                                                                                               |
| :------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 交易     | 用呼叫端的 Session，會 flush，不 commit、不 rollback。放在自己的結果寫完之後、commit 之前                                                                                                                                                                                                          |
| 鎖       | 呼叫端先鎖好：`task` → 自己的成員資格 → 名額 → 作答紀錄，可以跳過、不可以倒過來。存草稿與提交不鎖 `task`，也不經過 `ClosingActionRunner.run`                                                                                                                                                       |
| 例外     | `HistoryEntryError(reason, action, key)`：呼叫端的程式錯誤，**不要接住、不要轉成 `4xx`**，讓它成為 `500`。`key` 只在鍵名屬於固定名單（受保護鍵名與字典的固定鍵名）時才有，其他一律 `None`：那可能是使用者打的字，會進紀錄檔。資料庫例外原樣往上；只有 `is_write_conflict` 的那一種可以整個動作重試 |
| 不要做的 | 審核草稿不呼叫；同內容的提交重送、同內容的草稿都不呼叫（函式不判斷重複，由呼叫端鎖到名額之後比對保證）；審核員送出之前改過再送、而且規格准他改時，**要**再呼叫一次，多一筆「已送出」；不要在 Celery 工作裡呼叫（只有非同步版本）                                                                   |

`HistoryEntryError.reason`：`empty_write`、`action_role`、`actor_role`（角色和成員資格不符）、`snapshot_required`、`snapshot_forbidden`、`snapshot_shape`、`protected_key`、`output_key`、`reason_not_allowed`、`timing_range`、`nul_text`、`unknown_unit`。

**呼叫之前要自己擋成 `422` 的**，不然使用者會看到 `500`：

| 請求裡的什麼             | 規則                                                                                                                                                                                                             |
| :----------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 起算時間                 | 必填；#1317、#1229、#781、#1259 都是                                                                                                                                                                             |
| 耗時                     | 可以沒有。範圍是 0 到 2147483647 的整數（毫秒），資料庫欄位是 32 位元；超出時回 `422`，**或改記成 `unknown(started_at)`**。存草稿與提交（#1317）選後者：量不到、負的、過大、比經過的時間還長都記成未知，不擋作答 |
| 理由、作答裡的每一個字串 | 不含 NUL（`\u0000`），也不含不成對的代理字元                                                                                                                                                                     |
| 輸出類型                 | 在這次釘住的設定裡，也就一定在目錄裡                                                                                                                                                                             |
| 作答                     | 形狀用 `check_answer_payload` 驗過，見[§檢查作答的形狀](#檢查作答的形狀)；標籤、分數範圍、位置再對照設定與原文                                                                                                   |

### 檢查作答的形狀

`app.modules.task.answer_values` 的純函式，`record_history` 與 #1317、#781、#1258 用同一個：

```python
def check_answer_payload(
    payload: object,
    catalog: OutputTypeCatalog,
    *,
    draft: bool,
    bypass_reason_required: bool,
    empty_lists_allowed: bool,
    expected_dimensions: Mapping[str, tuple[str, ...]] | None,
    expected_outputs: tuple[str, ...] | None,
) -> tuple[AnswerProblem, ...]: ...

def dimension_names(config: Mapping[str, Any]) -> Mapping[str, tuple[str, ...]]: ...

@dataclass(frozen=True, slots=True)
class AnswerProblem:
    code: AnswerProblemCode
    position: str
```

- `payload` 是整份作答 `{"outputs": [...]}`，型別還沒驗過；只有一個爭議項的定案值也包成一筆的 `outputs` 再給。五個參數都沒有預設值。`expected_outputs` 是凍結設定的 `outputs`，依原順序；只有一個爭議項的定案值給 `None`，其他（含草稿）一定要給：

| 誰在檢查                 | `draft` | `bypass_reason_required` | `empty_lists_allowed` | `expected_dimensions`     |
| :----------------------- | :------ | :----------------------- | :-------------------- | :------------------------ |
| 存草稿                   | `True`  | `False`                  | `True`                | `dimension_names(config)` |
| 標記員提交，與它的快照   | `False` | `True`                   | `False`               | `dimension_names(config)` |
| 其他動作的快照、整份定案 | `False` | `False`                  | `True`                | `dimension_names(config)` |
| 只有一個爭議項的定案值   | `False` | `False`                  | `True`                | `None`                    |

- **沒有錯誤回空的 tuple；有錯誤時一次全部回**，不遇到第一個就停，依 `outputs` 與裡面各筆的順序。某一筆的形狀不對時，那一筆不再往下查，其他筆照查。
- `position` 是第幾種輸出、第幾筆，從 0 起算，用存放的鍵名：`outputs`、`outputs.1`、`outputs.1.bypass_reason`、`outputs.1.value.spans.0`。多出來的鍵只指到放它的那一層，**不寫出那個鍵名**；標籤、維度、文字與分數一律不出現。端點要用 camelCase 時自己換。

| `code`                   | 意思                                                                                                                        | `position` 指到 |
| :----------------------- | :-------------------------------------------------------------------------------------------------------------------------- | :-------------- |
| `invalid_shape`          | 多或少一個鍵、型別不對、不認得的輸出類型、位置不成對或 `start >= end`、必填的位置沒有、超過 `max_paths`、空的 `scores`      | 出錯的那一層    |
| `duplicate`              | 同一種輸出類型裡兩筆的合併鍵相同                                                                                            | 後面的那一筆    |
| `unknown_option`         | 設定沒有的輸出類型或維度                                                                                                    | 那一種或那一筆  |
| `required`               | 還沒作答：`value` 是 `null` 又沒勾無法判定、缺維度、文字去掉前後空白後沒有字、`empty_lists_allowed` 是 `False` 時清單是空的 | 那一種輸出類型  |
| `bypass_reason_required` | 勾了無法判定卻沒有理由；空字串與只有空白都算沒有                                                                            | 那一段理由      |

- `required` 在 `draft` 是 `True` 時不會出現；`bypass_reason_required` 只在同名的參數是 `True` 時出現。
- 給了 `expected_outputs` 時，每一種恰好一筆而且順序相同，草稿也一樣：還沒作答的那一種照樣放一筆，`value` 是 `null`。少了是 `invalid_shape`，位置 `outputs`；設定沒有的是 `unknown_option`，位置 `outputs.1.kind`；順序不對是 `invalid_shape`，位置是排錯的那一筆。
- 設定裡登錄成評分的輸出類型不在 `expected_dimensions` 的鍵裡，是呼叫端的程式錯誤，丟 `ValueError`。
- 任何文字（標籤、維度、範圍的文字、自由文字、無法判定的理由）含不成對的代理字元（例如 JSON 的 `"\ud800"`）都是 `invalid_shape`：PostgreSQL 存不進去，存進 SQLite 之後也送不出來。歷程的理由與快照含它時，`record_history` 和 NUL 一樣以 `nul_text` 拒絕。
- 不丟使用者造成的例外。`record_history` 拿到任何一個錯誤就丟 `HistoryEntryError("snapshot_shape", …)`；端點把整份清單轉成自己的錯誤回應。
- 這裡不查的（標籤在不在設定裡、分數範圍、字數、相交、位置有沒有超出原文、NUL）由呼叫端另外查，錯誤代碼也由它定。

### 讀取

```python
reader = HistoryReader(db)
viewer = await reader.viewer(task_id, user_id, acting_role)   # HistoryViewer | None
rows = await reader.timeline(viewer, assignment_id)           # tuple[HistoryRow, ...]，最新在前，順序固定
page = await reader.activity(viewer, assignment_ids)          # Mapping[UUID, UnitActivity]，至多 100 個
```

`viewer` 是 `None` 表示他沒有這個角色的有效成員資格，端點照「看不到的資源」回 `404`。`acting_role` 用授權依賴得到的作用角色，不用請求自稱的角色。

`timeline` 回三種型別之一，後一種包含前一種的欄位：

| 型別                                 | 欄位                                                                                                                                  | 誰會拿到                                   |
| :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------- |
| `HistoryRow`                         | `id: UUID`、`assignment_id: UUID`、`actor: HistoryActor`、`action`、`occurred_at`                                                     | 看得到有這件事的人                         |
| `HistoryContentRow(HistoryRow)`      | 加 `output_key: str \| None`、`reason: str`、`snapshot: Mapping \| None`，以及**不輸出**的 `source_id: UUID \| None`、`actor_no: int` | 標記員看自己的；專案負責人處置例外或裁定時 |
| `HistoryTimedRow(HistoryContentRow)` | 加 `timing: ShownTiming`                                                                                                              | 看得到內容的審核員與仲裁者                 |

- `HistoryActor`：`acting_as`（`annotator`、`reviewer`、`arbiter`、`project_leader`）、`name: str | None`、`deleted_code: str | None`。姓名與短碼恰好一個有值；沒有 Email，也沒有帳號或成員資格的識別碼。
- `source_id` 是產生這筆事件的紀錄，種類由動作決定（`adjudicated` 是仲裁票、`exception_resolved` 與 `excluded` 是例外收尾、審核三種是審核修訂、標記員兩種是標記紀錄）。#1351 用它去自己的資料表認出「兩者皆非」與屬於哪一個爭議項。
- `actor_no` 是操作者在**這一次回應**裡的序號，從 1 起，只在看得到內容的事件裡編；以帳號為準：同一個人用兩個角色留下的事件也同號，同名的兩個人不同號。用來找「同一操作者的前一筆」。下一次呼叫可能換號，不得保存或拿來跨呼叫比對。
- **端點不得輸出 `source_id` 與 `actor_no`**，回應 schema 不宣告這兩個欄位，測試斷言它們不在 JSON 裡。
- `snapshot` 是 `None` 表示這筆事件本來就沒有快照，不是被遮住。看不到內容的人拿到的是沒有這個欄位的 `HistoryRow`。
- `ShownTiming`：`state`（`measured`、`unknown`、`not_recorded`）與 `lead_time_ms: int | None`。不含起算時間。`unknown` 顯示「未知」，`not_recorded` 不顯示。
- 作答摘要與前後差異由端點從 `snapshot` 產生，所以拿到 `HistoryRow` 的人自然沒有摘要。
- `value` 裡的鍵是字典列的固定鍵；標籤、維度這些使用者自訂的名稱只在值裡。位置的單位是 Unicode 碼位，`HistoryReader` 不換算。
- 看不到的事件**不在結果裡**，沒有筆數、沒有序號。端點不得自己加「另有 N 筆」。

`activity` 的值：

| 型別                              | 欄位                                                                                                 | 誰會拿到               |
| :-------------------------------- | :--------------------------------------------------------------------------------------------------- | :--------------------- |
| `UnitActivity`                    | `last_action: HistoryAction`、`last_at: datetime`                                                    | 看得到至少一筆事件的人 |
| `TimedUnitActivity(UnitActivity)` | 加 `total: TotalTime`：`state`（`measured`、`unknown`、`not_recorded`）、`lead_time_ms: int \| None` | 這個單位自己的審核員   |

一筆都看不到的名額不在 mapping 裡，端點顯示空狀態，不是 0。

`activity` 和 `timeline` 不同的兩處，端點不必、也不得自己處理：

| 誰                                       | `timeline`                                      | `activity`                                                                    |
| :--------------------------------------- | :---------------------------------------------- | :---------------------------------------------------------------------------- |
| 標記員                                   | 揭露後與正式標記，別的角色的動作有 `HistoryRow` | **只算自己的動作**，所以只會是 `draft_saved` 或 `submitted`（規格 04-01 Q47） |
| 審核員，自己也被指派標記同一筆、還沒送出 | 空的                                            | `UnitActivity`：最後動作與時間，沒有 `total`（規格 04-01 第 91 條）           |

處置例外的專案負責人自己還沒送出標記時，兩個都是空的。「先送出自己的標記」那一句與按鈕停用由端點自己的事實決定，不從空的結果推論。

| 項目         | 約定                                                                                                                                            |
| :----------- | :---------------------------------------------------------------------------------------------------------------------------------------------- |
| 交易         | 只讀，不 commit；`HistoryReader` 跟著一個請求的 Session 走，不跨請求                                                                            |
| 例外         | `activity` 超過 100 個丟 `ValueError`，是呼叫端的程式錯誤；資料庫例外原樣往上                                                                   |
| 檢視者       | 只能由 `HistoryReader.viewer` 取得，不得自己建立 `HistoryViewer`；`app/` 裡不得給 `HistoryReader` 傳 `standings=`，那是測試用的。兩條都有掃描擋 |
| 兩個讀法一致 | `activity` 已把同一筆資料的其他名額算進去，用的事實和 `timeline` 一樣；呼叫端不必補傳其他名額。結論只有兩處不同，見下方                         |
| 端點形狀     | 三種型別各寫一個 Pydantic schema 的聯集，不寫一個全部可空的 schema；標記員的端點只宣告前兩種                                                    |

形狀示意，標記員看一筆已揭露的試標（端點包 envelope，欄位名依 #775、#1351 的契約）：

```json
[
  {
    "id": "5b0c…",
    "assignmentId": "9f21…",
    "actor": { "actingAs": "reviewer", "name": "Reviewer One" },
    "action": "modified",
    "occurredAt": "2026-12-23T03:00:00Z"
  },
  {
    "id": "1a7e…",
    "assignmentId": "9f21…",
    "actor": { "actingAs": "annotator", "name": "Annotator One" },
    "action": "submitted",
    "occurredAt": "2026-12-22T09:00:00Z",
    "outputKey": null,
    "reason": "",
    "snapshot": {
      "outputs": [
        {
          "kind": "single_label",
          "value": { "paths": [["Example"]] },
          "bypassed": false,
          "bypass_reason": ""
        }
      ]
    }
  }
]
```

### 標記結果的審核歷程（#1259）

規格 03-03 §標記結果 要的比操作紀錄寬。#1259 在 `level_for` 的 `use` 加一個值「標記結果」，由 `HistoryReader` 的新方法給，只給審核員與專案負責人；標記員用它什麼都拿不到，沒有指定用途時的結果不變。本單沒有這個參數，在它加上之前，審核員與專案負責人從這裡拿不到那一頁要的內容。不得另外直接讀審核的資料表來拼歷程。

### 審核那一側的事實

```python
class ReviewStandingSource(Protocol):
    async def standings(
        self, db: AsyncSession, viewer: HistoryViewer, assignment_ids: Collection[UUID]
    ) -> Mapping[UUID, ReviewStanding]: ...
```

換掉 `service/history_reader.py` 的 `REVIEW_STANDINGS`；四個布林預設都是 `False`，沒有出現在結果裡的名額當成全部是否。

| 欄位         | 什麼時候是 `True`                                      | 哪張單       |
| :----------- | :----------------------------------------------------- | :----------- |
| `reviews`    | 這個單位指派給他，或他送出過它的審核（包含已離開名冊） | #1228、#1229 |
| `arbitrates` | 單位爭議中，而且他有這個單位的仲裁資格                 | #781         |
| `arbitrated` | 他仲裁過，而且單位已定稿                               | #781         |
| `rules`      | 他是專案負責人，而且單位正等他處置例外，或可以由他裁定 | #781、#1259  |

約定：不確定就給 `False`；一次查完整批名額，不逐筆查；只讀。第一張接上的單建立這個實作，後面的單在同一個實作裡加，不另開接點。

### 揭露

```python
def is_round_revealed(run_type: RunType | None, completed_at: datetime | None) -> bool: ...
```

#775 的試標歷史回饋用它決定某一回合開不開放。定案結果與審核的理由由那個功能自己取，只給標記員他自己那一筆的；`timeline` 不會給他。

### 登入紀錄的引用

#771 的工時落地時，寫一個有 `referenced(db: Session, session_ids: Sequence[UUID]) -> set[UUID]` 的類別（同步、只讀、不接受參數就能建立），把它的路徑加進 `app/worker.py` 的 `SESSION_REFERENCE_SOURCES`。例外不要接住：查不到就不該刪。
