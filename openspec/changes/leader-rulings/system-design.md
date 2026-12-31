# System Design

change `leader-rulings`（issue #1259）的系統設計。需求見 `system-analysis.md`，端點見 `api-contract.md`。沒有寫到的照 `annotation-arbitration/system-design.md`（下稱「#1350 sd」）與 `final-exceptions/system-design.md`（下稱「#1517 sd」）。`T` 是 `backend/app/modules/task/`。

## 決定

| #   | 決定                                                                                                                       | 理由                                                                                          | 沒選的                               |
| :-- | :------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------- | :----------------------------------- |
| L1  | **同一種票、同一個寫入器**，多記一欄 `ruled_as`：`arbiter`、`leader_no_arbiter`、`leader_arbiters_involved`                | 規格：選項與規則相同；來源要在名冊變了之後仍說得出當時是哪一種                                | 另一張表；讀的時候才從現在的名冊推   |
| L2  | **誰能裁仍只有 `arbitration_rules.py` 說**，加一個「開放給專案負責人」的條件                                               | 仲裁者與負責人是同一條規則的兩面，分開寫會有兩邊都能裁或都不能裁的單位                        | 在新的 service 裡判斷                |
| L3  | **最多比兩位仲裁者**：能用的仲裁者三位以上時直接是不開，零位時直接是開                                                     | 一個單位只有標記與審核兩個當事帳號，三位不可能都是；條件不隨名冊變大                          | 每個單位對每一位仲裁者各查一次       |
| L4  | **最後的答案裡的依據照舊存 `arbitration_*`**，讀的時候依 `ruled_as` 換成負責人裁定；**`route` 不加值**，另給一個 `ruledAs` | 前一版的程式讀得了；S496 要在還沒定稿與例外池收尾之後都說得出是誰裁的，一個路線值說不了兩件事 | 存新的值；`route` 加 `leader_ruling` |
| L5  | **清單只列單位，內容一個一個讀**                                                                                           | 一份答案可以有 5 MiB，一頁 20 個不能一次給                                                    | 一次給整頁的兩邊答案                 |
| L6  | **自己還沒送出的單位也讀得到，但內容是遮過的**，不是 `409`                                                                 | 規格要那幾項照樣列出、寫「送出後顯示」（S400）                                                | 和工作區一樣拒絕，畫面猜有幾項       |
| L7  | **例外池的表是自己的端點**，不擴充 #1517 的左欄清單                                                                        | 左欄不該有審核員、理由與時間；條件仍是同一個 `open_exceptions(run_id)`                        | 一個端點兩種用途                     |
| L8  | **兩塊都放在標記功能裡，由頁面組進任務詳情**                                                                               | 答案、姓名、來源與理由怎麼寫都在標記功能；功能之間不准互相匯入，頁面可以用兩邊                | 把一整串元件搬到共用層               |
| L9  | **沿用 #1517 的讀取者與授權**：`ExceptionViewerReader.stage`、`ExceptionGrant`、`LeaderRolePath`、`read_json_body`         | 看的人、階段與拒絕的樣子完全相同                                                              | 另寫一份                             |

## 分層與類別

```mermaid
classDiagram
  class LeaderRulingService {
    +page(grant, run_type, limit, offset)
    +unit(grant, run_type, unit_id)
    +rule(grant, run_type, unit_id, request)
  }
  class FinalExceptionService {
    +page(grant, run_type, limit, offset)
  }
  class LeaderRulingRepository {
    +page(run_id, arbiters, limit, offset)
    +totals(run_id, arbiters)
    +standing(assignment_id, user_id)
  }
  class arbitration_rules {
    +can_rule(viewer)
    +open_to_leader(arbiters)
    +open_among(task_id, arbiters, assignment_ids)
  }
  class RulingWriter {
    +write(locked, unit, ruling, by)
  }
  class RuledBy {
    task_role
    ruled_as
  }
  LeaderRulingService --> ClosingActionRunner
  LeaderRulingService --> LeaderRulingRepository
  LeaderRulingService --> UnitRulingReader
  LeaderRulingService --> RulingWriter
  LeaderRulingRepository --> arbitration_rules
  RulingWriter --> RuledBy
  FinalExceptionService --> ExceptionRepository
```

| 檔案                                                                                              | 做什麼                                                                                                                                                                                            |
| :------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `T/repository/leader_rulings.py`                                                                  | 開放給專案負責人的單位：清單、項數、一個單位還開不開                                                                                                                                              |
| `T/service/leader_rulings.py`                                                                     | 三個端點；讀與寫                                                                                                                                                                                  |
| `T/service/final_exceptions.py`                                                                   | 例外池的表：`ExceptionRepository.page` 的列，加上三個人的姓名（新的 `ExceptionRepository.people_of(exception_ids)`，再用既有的 `submitters`、`annotator_names`）、`RulingRepository` 的理由與身分 |
| 修改 `T/repository/exceptions.py`、`T/repository/rulings.py`                                      | 新增 `people_of`，一頁的三個人一次讀（現在的 `people` 一次只讀一項）；一批票的理由、時間與 `ruled_as`                                                                                             |
| `T/router/leader_rulings.py`、`T/schemas/leader_rulings.py`                                       | 端點與欄位                                                                                                                                                                                        |
| 修改 `T/repository/arbitration_rules.py`                                                          | `Arbiters`（能用的仲裁者與他們在這個任務的全部成員資格）、`open_to_leader`、`open_among`（幾個單位裡開放的是哪些；歷程也問它）                                                                    |
| 新增 `T/service/ruling_request.py`                                                                | 把 `arbitration.py` 的 `_Order`、`_prepared`、`ArbitrationItemsError` 搬出來，兩個 service 同一份；行為不變                                                                                       |
| 新增 `T/service/ready_arbiters.py`                                                                | 由 `ready_roster` 讀出 `Arbiters`；不放進 `ready_roster.py`，因為標記員的送出也走得到那個檔案（實作時校正）                                                                                       |
| 修改 `T/service/arbitration.py`                                                                   | 等鎖時不再是審核員：`ClosingActionRunner` 丟的 `PermissionDeniedError` 換成 `NotFoundError`，做法同 `exception_resolution.py`                                                                     |
| 修改 `T/service/ruling_writer.py`、`T/repository/rulings.py`、`T/models/rulings.py`               | `ruled_as`                                                                                                                                                                                        |
| 修改 `T/service/ruling_data.py`、`sent_review.py`、`review_unit_reader.py`、`T/conflict_chain.py` | 依據、決定者、`ruledAs` 與責任鏈的負責人裁定。`_step` 現在把每一筆 `adjudicated` 都寫成仲裁者，改看事件的角色                                                                                     |
| 修改 `T/service/exception_items.py`（#1517）                                                      | `ExceptionRulerData` 現在只有 `role: "arbiter"`；加 `project_leader` 與 `ruledAs`                                                                                                                 |
| 修改 `T/service/review_facts.py`                                                                  | `RecordedStandings` 對專案負責人已經用 `left_to_the_leader`；再加上開放給他裁定的單位                                                                                                             |

## 開放給專案負責人的條件

```text
能用的仲裁者 = ready_roster(任務) 裡 arbiter 的那幾位，以帳號去重；各帶他在這個任務有過的全部成員資格
0 位          → 爭議中、還沒裁定                                     來源 leader_no_arbiter
1 或 2 位     → 再加：每一位都標記過或審過這個單位                   來源 leader_arbiters_involved
3 位以上      → 沒有
```

- 「標記過、審過」用 `_annotated_by`、`_reviewed_by` 同一個條件，以帳號為準，重新加入的人算同一個人
- 名冊、成員資格都在任務的鎖底下改，所以鎖住任務之後再讀一次就是定的。平台帳號停用或刪除不拿任務的鎖，以讀到的那一刻為準；兩種結果都是合規的一個時間點
- 對每一種名冊與當事人的組合，「有能裁的仲裁者」與「開放給負責人」**恰好一個成立**，只要單位爭議中、還沒裁定（以整個組合表驗）。這是**通道**：名冊、啟用、帳號與當事人。輪到的那一位現在送不送得出去是另一件事：自己還欠同一筆標記、平台把那一格關著時，他照樣被拒絕，而通道不換人（另外驗）

## 讀

- **清單**：開放的單位，順序是資料、名額；`total` 是單位數，`itemCount` 是項數，用最後一次審核的 `dispute_count` 相加（`annotation_review_submission_revision`，`items_to_rule_on` 已經這樣數），不讀答案
- **一個單位**：`UnitRulingReader` 讀兩邊，離開事件迴圈算；題目、答案、`arbitration` 和仲裁者拿到的同一個函式。不開放的、裁定過的、不存在的都是 `404`，分不出來
- **自己還沒送出**：只給每一種輸出類型有幾項（規格要那幾項照列、數字不變，所以項數不是秘密）；題目照給（他自己要標的那一題），兩邊、理由、鍵都是 `null`
- **例外池**：`open_exceptions(run_id)` 的一頁，總數用 `RulingCounts.open_exceptions([run_id])`，加上審核員、`ruled_as`、裁定者姓名、理由、裁定的時間（就是落入的時間）；自己還沒送出的那幾列理由是 `null`

## 確認裁定

### 一、只讀

| 順序 | 查什麼                                                 | 不過                          |
| :--- | :----------------------------------------------------- | :---------------------------- |
| 1    | 任務、專案負責人、階段、單位屬於這一次執行而沒有被排除 | `404`                         |
| 2    | 自己還沒送出同一筆                                     | `REVIEW_OWN_ITEM_PENDING`     |
| 3    | 這個單位是他自己以相同內容裁定的                       | `200`，不寫；回應由那幾張票算 |
| 4    | 還沒有人裁定                                           | `ARBITRATION_ALREADY_RULED`   |
| 5    | 爭議中，而且他看的是最後一次審核                       | `ARBITRATION_REVIEW_CHANGED`  |
| 6    | 開放給專案負責人                                       | `LEADER_RULING_NOT_OPEN`      |
| 7    | 項目齊全、都選了、合得起來                             | `422`；`ARBITRATION_INVALID`  |

第 4 項先於第 6 項：裁定過的單位名冊再怎麼變，要說的都是已經有人裁定。第 5 項先於第 6 項：審核員改判為全部通過時，單位已經不在爭議中。

### 二、寫入的交易

照 #1350 sd §送出仲裁，`ClosingActionRunner.run` 的角色是 `project_leader`：鎖任務 → `replay` 接點再問第 2 到 6 項（問執行還在不在進行之前）→ 成員資格、名額、單位 → 再問第 2、5 項 → `RulingWriter.write`，`ruled_as` 是鎖住之後算出來的那一種。重送比內容：一個單位只裁一次，不需要摘要。**回應一律從那幾張票算**，用 #1517 做好的 `ruled_state(choices)`（`T/ruled_state.py`，不分是誰裁的）：有兩者皆非就是 `disputed`，沒有就是 `finalized`，不讀單位現在的狀態；例外項之後全部收尾、單位已定稿，重送得到的仍是第一次的結果。

### 三、歷程

`adjudicated`，角色 `project_leader`；快照照 #1350（每種輸出類型最後一筆改變答案的）。他能讀歷程的時候：那一筆有開放給他裁定的單位、或有開著的例外項（#1517），自己不欠標記。

### 四、等鎖的時候身分變了

`ClosingActionRunner.run` 在任務的鎖底下再讀一次成員資格，不符時丟 `PermissionDeniedError`。只有路徑上的作用角色算數，所以兩個 service 都換成 `404`：#1350 的仲裁現在在「還有別的角色」時回 `403`，本單一起改。平台關掉那一格仍是請求一開始的 `403`。

## 看來源、路線或角色的地方

負責人裁定讓三種東西多了值：`SettledBy`（`T/schemas/arbitration.py`）、依據，與「角色是專案負責人的 `adjudicated` 事件」。用「不是仲裁者就是例外池」這種寫法的地方都會說錯，全部列在這裡：

| 位置                                                                                                | 現在                                                          | 改成                                     | task     |
| :-------------------------------------------------------------------------------------------------- | :------------------------------------------------------------ | :--------------------------------------- | :------- |
| `T/service/ruling_data.py` `ruling_data` 的 `by`                                                    | 不是例外池就是 `arbiter`                                      | 由票的 `ruled_as`                        | 4.4      |
| `T/conflict_chain.py` `_step`                                                                       | `adjudicated` 一律是仲裁者                                    | 看事件的角色；另給 `is_ruling`           | 4.4      |
| `T/service/sent_review.py` 的依據                                                                   | 存下的 `arbitration_*` 直接給                                 | 由 `ruled_as` 換成四種                   | 4.4      |
| `T/service/exception_items.py` 的 `ruler`                                                           | `role="arbiter"` 寫死                                         | 由 `ruled_as`                            | 3.3      |
| `AW/review/arbitration/ruling-results.tsx` `basisOf`                                                | 不是 `arbiter` 就是例外池採用                                 | 逐一對，沒有「其他」；認不得的不寫依據   | 7.6      |
| `AW/review/conflict-chain.tsx` `useStepWords`                                                       | `neither` 一律「仲裁」；採 A、採 B 不是仲裁者就是「例外收尾」 | 看 `isRuling` 與角色                     | 7.6      |
| 同檔 `stepWithout` 的 `isRuled`                                                                     | 只認仲裁者                                                    | 看 `isRuling`                            | 7.6      |
| `AW/review/review-status-track.tsx`、`review-flow-sheet.tsx`、`unit-context.tsx`、`review-unit.tsx` | 只有 `route`                                                  | 多傳 `ruledAs`                           | 7.6      |
| `AW/exception/dispute-sides.tsx`                                                                    | 一律「仲裁者：姓名」                                          | 三種來源                                 | 7.6      |
| `RL/ruled-rows.tsx` 的 `RulingBasis`、`final-card.tsx` 的 `Basis`                                   | 五種依據直接當語言檔的鍵                                      | 加四種與兩種語言的字；型別從產生的列舉來 | 1.5、7.6 |

**看過、不必改**，因為 `route` 不加值、事件的種類不變：`_route`、`review-snapshot.ts` 與 `send-arbitration.ts` 判斷裁定過沒有、`review_unit_reader.py` 與 `review_list.py` 看的是分支、`history_types.acting_as`（專案負責人的事件本來就回專案負責人）、`history_writer` 允許的角色、`repository/history.py` 的來源欄位、`history-actions.ts`。`history_visibility.py` 看事件角色的三處由 5.2 以負責人裁定的事件各驗一次。

這幾個前端的對照都寫成逐一列出的 `switch` 或 `satisfies Record<…>`，少一種時型別檢查就失敗；1.5 產生新的型別時會先在這裡紅。

## 同時發生

| 同時                                     | 結果                                                                           |
| :--------------------------------------- | :----------------------------------------------------------------------------- |
| 兩位專案負責人裁同一個單位               | 一個成立，另一個 `ARBITRATION_ALREADY_RULED`                                   |
| 名冊加了一位能裁的仲裁者，同時他在確認   | 加入先：`LEADER_RULING_NOT_OPEN`；確認先：成立，之後仲裁者看到的是裁定過的單位 |
| 仲裁者送出仲裁，同時他被停用、負責人確認 | 依任務的鎖排隊，恰好一份裁定                                                   |
| 審核員改判，同時負責人確認               | 恰好一個成立（#1350 的觸發器仍擋著）                                           |
| 最後兩個單位                             | 回合恰好結束一次                                                               |

## 花多少

寫法照 #1479、#1350、#1517：不用 `NOT EXISTS`、四種時候都看計畫。#1517 第一次量，SQLite 數一次要 10 秒：**子查詢的結果在 SQLite 沒有索引，和它合併就是每一列走一遍**。所以每一個計數都要在兩種資料庫量過，用 `union_all` 加分組代替合併兩個子查詢；測試用 `counted_by_hand`、`scanned_per_row`、`whole_tables`、`rows_visited`。

| 動作                                     | 跟什麼一起變大         | 上限                                |
| :--------------------------------------- | :--------------------- | :---------------------------------- |
| 清單的第一頁與最後一頁、項數；沒有仲裁者 | 這次執行爭議中的單位   | 2 秒                                |
| 同上，兩位仲裁者都比                     | 同上                   | 2 秒                                |
| 讀一個 500 項的單位                      | 這個單位               | 2 秒                                |
| 確認裁定，正式標記；試標                 | 這個單位；再加完成檢查 | 2 秒；PostgreSQL 5 秒、SQLite 10 秒 |
| 例外池的第一頁與最後一頁                 | 兩者皆非的票           | 2 秒                                |

**瀏覽器也量**：一頁 100 個單位、兩邊的答案各 5 MiB、題目很長，依序打開 100 個、各選一項並寫 500 字理由，再打開第一個。分頁的 JavaScript 記憶體（強制回收之後）最多 300 MB，沒有超過 1 秒的長工作，每一份選的與理由都還在。上限與量法同 #1258 V23。

很長的文字答案整份都在頁面上，分塊排版：約兩萬字一塊，只切在答案自己的換行之後，每一格畫面排兩塊，直到全部排完。顯示與複製和寫的一樣，螢幕報讀也讀得到整份。仲裁者、審核員與例外處置的畫面用同一個元件。量測用普通的換行：一行一段，一段 180 字。

**已知限制**：兩邊各 5 MiB、從頭到尾沒有一個換行的答案不分塊，打開那一個單位時頁面會停住一次。開發用的電腦 0.7 秒；GitHub 的主機上，分塊之前同樣大小的答案是 1.26 與 1.42 秒，超過 1 秒。這種答案很難用打的，多半是匯入的，所以不處理。

量測加一個案例「負責人」：二十萬個單位、沒有仲裁者、兩萬個爭議中；**只在 GitHub 的主機上量**，超過就停下回報。

**2026-12-31 量到的**，都在上限內。四個案例各在三種資料庫設定上量三次，共 36 組；500 項的裁定原來每次只量一個單位，改成三個不同的單位、取最慢，另補量 9 組。數字是全部之中最高的秒數，PostgreSQL 含有與沒有統計。最高的 1.62 秒是試標裁定 500 項。

| 動作                               | SQLite | PostgreSQL | PostgreSQL，留用的計畫 | 上限                    |
| :--------------------------------- | -----: | ---------: | ---------------------: | :---------------------- |
| 清單的第一頁與最後一頁，沒有仲裁者 |   0.68 |       0.64 |                   0.75 | 2                       |
| 同上，兩位仲裁者都比               |   0.72 |       0.75 |                   0.80 | 2                       |
| 讀一個單位，含 500 項的            |   0.04 |       0.04 |                   0.04 | 2                       |
| 正式標記的裁定，含 500 項的        |   0.28 |       0.21 |                   0.22 | 2                       |
| 試標的裁定，含 500 項的            |   1.62 |       1.36 |                   1.19 | PostgreSQL 5、SQLite 10 |
| 例外池的第一頁與最後一頁           |   0.52 |       0.55 |                   0.60 | 2                       |
| 任務概覽，正式標記                 |   1.23 |       1.18 |                   1.31 | 2                       |
| 任務概覽，試標                     |   1.29 |       1.24 |                   1.06 | PostgreSQL 5、SQLite 10 |

## 誰看得到什麼

| 誰               | 收到什麼                                                                           |
| :--------------- | :--------------------------------------------------------------------------------- |
| 專案負責人       | 開放給他的單位：題目、兩邊、審核員的理由、姓名。沒有還沒送出的審核、標準答案與切分 |
| 自己還沒送出的   | 樣本、標記員、審核員、每一項的輸出類型；沒有答案、鍵與理由                         |
| 只有審核員角色的 | 四個端點都是 `404`；裁定之後在只能看的卡與定稿卡看到依據與決定者的角色，沒有理由   |
| 標記員           | 沒有新欄位                                                                         |

log 只有識別碼、`ruled_as` 與項數。

## 關鍵情境

### Scenario: 名冊為空才開放負責人裁定

```mermaid
sequenceDiagram
  participant Client
  participant R as leader_rulings router
  participant S as LeaderRulingService
  participant A as arbitration_rules
  participant C as ClosingActionRunner
  participant W as RulingWriter
  participant DB
  Client->>R: PUT 確認裁定：每一項的選擇與理由、看到第幾次審核
  R->>S: rule
  S->>DB: 只讀：單位、自己欠不欠標記、能用的仲裁者
  S->>A: 開放給專案負責人嗎
  alt 不能寫
    S-->>R: 409 或 400，沒有拿任何鎖
  end
  S->>C: run(write, replay)
  C->>DB: 鎖任務；再問一次；執行仍在進行
  C->>DB: 鎖成員資格、名額、單位
  S->>W: write(ruled_as)
  W->>DB: 票、單位、最後的答案、歷程
  opt 試標而且沒有剩下的
    C->>DB: 回合結束
  end
  C->>DB: 提交
  R-->>Client: 200：單位的狀態
```

## 測試

| 守什麼                 | 怎麼驗                                                                                             |
| :--------------------- | :------------------------------------------------------------------------------------------------- |
| 恰好一條通道           | 名冊、停用、帳號、重新加入、當事人的整個組合表，恰好一個成立                                       |
| 通道開著也可能還不能送 | 輪到的仲裁者或負責人欠同一筆標記、那一格關著：被拒絕，另一條通道仍關著                             |
| 和仲裁相同             | 同一個單位由仲裁者與由負責人各裁一次，票、最後的答案、歷程的快照只差 `ruled_as` 與角色             |
| 恰好一次               | `assert_two_last_actions_complete_once`、`assert_last_action_replays`、`assert_review_counts_hold` |
| 看不出來               | 欄位逐一列出；標記員與審核員的回應；`leak_scan` 預設拒絕，只放行列出的整句                         |
| 整條走完               | 一個人兼三種角色，試標到標記完成，中間一項兩者皆非經例外池收尾（S455）                             |

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

由 `tasks.md` 1.3 先改成規劃。

| 節                   | 異動 | 摘要                                           |
| :------------------- | :--- | :--------------------------------------------- |
| 仲裁、最終例外那兩節 | 修改 | 開放給專案負責人的條件、`ruled_as`、例外池的表 |
| §標記歷程            | 修改 | 專案負責人什麼時候讀得到                       |

## 資料模型異動

- `docs/diagrams/architecture/data-table-dictionary.mdx`、`docs/diagrams/architecture/database-schema.er.json`：由 `tasks.md` 1.2 先改；`pnpm check:er` 要通過

| 表                            | 異動                                                                                                                                            |
| :---------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------- |
| `annotation_arbitration_vote` | 加 `ruled_as`，不可為空、預設 `arbiter`，CHECK 三種。兩種資料庫都用加欄位，不重建表，只能追加的觸發器不動；既有的票都是仲裁者裁的，預設就是對的 |

- 一個 migration，接在 `b7d2c9e4f135`（#1483）之後
- **降版**：有任何負責人裁定的票時拒絕，否則來源會不見

## 給使用者的介面說明

本次無共用元件異動（`app/core/` 不改）。

## 權限檢查點

| 動作               | 角色       | PRD 的格                                  | 另外的條件             |
| :----------------- | :--------- | :---------------------------------------- | :--------------------- |
| 兩份清單、一個單位 | 專案負責人 | 「04 標記清單與標記工作區（審核與仲裁）」 | 一個單位：開放給他     |
| 確認裁定           | 專案負責人 | 同一列的 `E`                              | 開放給他、自己不欠標記 |

## 和 #1258 的交界

| 誰先做     | 做什麼                                                                                                                           |
| :--------- | :------------------------------------------------------------------------------------------------------------------------------- |
| 本單       | `progress-tab.tsx` 的外框、兩塊、沒有目前這一輪時的空狀態；分頁對專案負責人打開                                                  |
| #1258 之後 | 摘要、未指派、成員表插在上面，細項在下面；回合切換選了別的回合時，裁定那一塊不出現、例外池寫已清空；對審核員打開；五種條件的連結 |

## 待決

沒有。Q1 到 Q6 已裁定，見 `clarification.md`。
