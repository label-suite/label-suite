# Design

## Context

動機見 [proposal.md](./proposal.md)，行為見 `specs/`，裁定見 [clarification.md](./clarification.md)。類別、交易順序與事件內容在 [system-design.md](./system-design.md)（下稱 sd），契約在 [api-contract.md](./api-contract.md)（沒有變動）。這裡只寫為什麼這樣選。

現況（讀自程式）：封存服務與成員服務、邀請接受服務都已經「鎖住任務、寫入、自己 commit、失敗就 rollback」；共用稽核的寫入（`AuditRecorder`）與動作登錄已存在，已有十三個登錄動作。本單是把五個動作接上去，沒有新端點、新表、migration。

## Goals / Non-Goals

**Goals:**

- 封存與五種成員異動各寫一筆事件，和異動同一個交易、同一個時間點
- 事件寫不成，整筆不成立，回既有的 `500 INTERNAL_ERROR`
- 讀取端不會讀到新事件；事件沒有個資與作業內容

**Non-Goals:**

- 讀取事件的端點或畫面、補寫歷史資料
- 邀請的期限與重寄（#1312）
- 改 `app/core/` 的寫入規則、改任何契約或畫面

## Decisions

### D1 五個動作只在登錄加資料，不改 core

對應 sd §登錄。新動作都是 `event` 種類、`task_scope = required`、沒有欄位標個資；對象是成員資格那一列（`task_membership`），帳號識別碼與任務角色放 `details`（clarification Q1、Q2、Q3）。替代案：對象用帳號。不選，因為同一個人被移除再加入是兩個成員資格，而且 `target_type = user` 會與使用者異動的紀錄混在一起。`task_role` 的允許值寫死在登錄，單元測試與 `TASK_ROLES` 比對，兩邊不一致就失敗（`core` 不能 import `task`）。

### D2 事件在鎖住任務、影響 1 列之後、commit 之前記

對應 sd §寫在哪裡、怎麼回復。`AuditRecorder.record` 同步、不 flush、不 commit，所以事件和異動走同一個既有的 `try … except BaseException: rollback; raise`；不新增 try、不接住、不轉成 `4xx`、不重試。事件時間用那一次異動讀一次的 `now`，封存的 `archived_at` 與事件時間因此相同（03-01 §資料欄位）。必須在 `lock_task` 之後，因為 `record` 不判斷並發：兩個人同時停用同一人，只有先拿到鎖的看到狀態改變、寫一筆。

### D3 「真的改到一列」才寫，影響 0 列視為故障

封存、`set_status`、`mark_removed` 本來就回「有沒有影響 1 列」，服務現在才使用這個回傳值。狀態相同時維持現況（rollback 後回那一列）；已鎖任務下影響 0 列不可能發生，丟 `LookupError`、rollback，不靜默略過。受邀者接受時，事件只掛在 `add_active` 真的執行之後；本來就有那個角色時只消耗邀請、不寫（clarification Q6）。

### D4 `MemberEventWriter` 只放在 `task` 模組

對應 sd §元件。新檔 `service/membership_events.py`，把「動作、操作者、成員資格」組成 `AuditEntry`；建構時可注入 `AuditRecorder`（測試用的故障注入，比照 `build_task_section_update_service`）。搜過 `AuditRecorder` 的呼叫者，沒有哪一個處理任務成員；也沒有放進 `status_changes.py`，那裡只處理任務狀態轉換。封存只有一筆事件，直接在 `archiving.py` 寫，不經它。

### D5 讀取端不改，用測試固定

對應 sd §讀取端不會讀到新事件。三個讀取端都用動作或對象種類挑列，新動作不在清單裡。S413 以回應內容比對，加一個靜態斷言固定三個篩選不含新動作，之後有人加新讀者時測試會提醒。

### D6 前端只補測試

對應 ui-design §驗收檢查。後端 500 時前端現有的句子與規格相同，不改畫面與語言檔；補封存失敗的英文句，與停用、移除打到 500 的案例（句子、成員仍在、焦點回按鈕）。用搜尋加入的句子維持「加入失敗，請稍後再試。」（clarification Q8）。

### D7 測試做法與 fixture

對應 sd §測試。整合測試在 SQLite 與 PostgreSQL 都跑；會刪帳號的成員與封存測試要改用 `audit_db`／`audit_client`（它們重設時會清稽核表，否則帳號被稽核的外鍵擋下）；列出「這次請求寫了哪些表」的測試要加 `audit_events`。並發用 `tests/support/task_lock.py` 的 `held_task`、`start_waiting`；失敗注入用 `AuditRecorder` 的替身與 `tests/support/failing_writes.py` 的 `failing_commit`。

### D8 文件由寫程式的人校正

`backend-modules.mdx` 與 `data-table-dictionary.mdx` 在規劃階段已改，凡沒實作的句子標「規劃中」。實作後由寫那段程式的後端開發者依程式校正，不另拆文件 task；`archiving.py` 與 `audit_registry.py` 開頭的說明一起改。

## 給 #1312 的約束

- 接受邀請的事件掛在「成員成為啟用」那一刻（`add_active` 真的執行之後），不是「邀請被消耗」那一刻；新增成員與寫事件必須同一個交易。
- 重寄、過期、移除未接受的邀請不寫事件；過期而接受失敗的路徑不得留下事件。
- 本單先合併，#1312 以本單的寫入點為基準。

## Risks / Trade-offs

- **事件寫不成就整筆失敗**：寫稽核的問題會擋住封存與成員管理。取捨是接受的：規格 03-01 第 8 條、03-03 第 3 條要求一起成立；使用者重試即可。
- **舊測試的 fixture**：用不會清稽核表的 fixture 的測試會因外鍵失敗；改 fixture 是機械工作，失敗時才改。
- **前端句子只讀程式、沒在瀏覽器驗**：三個新測試就是證據；仍不符時另開 UI 單，不在本單改畫面。
- **接受邀請的順序**：#1312 會碰同一段；上面的約束寫在這裡，也寫在 `member_invitations.py` 的說明裡。

## Migration Plan

沒有 migration，沒有資料遷移：`audit_events` 的欄位、約束、索引與只新增的觸發器沿用。不補寫歷史（clarification Q7）。回滾是還原程式，已寫下的事件留在表裡（稽核紀錄只能新增，也不影響任何讀取端）。部署沒有新設定。

## Open Questions

沒有。
