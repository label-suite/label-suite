# Clarification

## 檢查範圍

關卡模式：`system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md`。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。需求依據為規格 06-02 §稽核事件與保存期限（Q14、06-02-S68～S74）與規格 06-01 §異動紀錄（Q13、06-01-S62～S63），兩頁已在本分支 `dd16e3d6` 依維護者 2026-12-05 裁定修訂。

## 檢查結論

| 面向             | 結論                                  | 問題數 |
| :--------------- | :------------------------------------ | :----- |
| 規格完整性       | 待釐清（已決議）                      | 1      |
| API Contract     | 通過                                  | 0      |
| 邏輯一致性       | 待釐清（已決議）                      | 1      |
| 可行性           | 通過                                  | 0      |
| 邊界情況         | 通過                                  | 0      |
| 跨功能影響       | 問題（已修正）                        | 1      |
| 可測試性         | 通過；Scenario 與測試的對應屬後續產物 | 0      |
| 規格範圍         | 問題（已修正）                        | 1      |
| 任務設定驅動     | 通過                                  | 0      |
| 測試集答案不外露 | 通過                                  | 0      |

- **規格完整性**：06-02-S68～S72 與 06-01-S62～S63 都有對應的設計；S73 沒有可走的流程，見 Q1；S74 的前提本次不存在，移交 #729。
- **API Contract**：`listAccountChanges` 只新增 `beforeRemoved`、`afterRemoved` 兩個必填布林，不是 BREAKING；`operationId`、錯誤碼與權限不變；遮蔽與清除分開表示，「已清除」不與「原本沒有值」混用。
- **邏輯一致性**：PRD 寫「帳號沒有刪除」，規格 06-02 卻有「帳號刪除時當下清除」，見 Q1；`architecture.mdx`「任何封存或清除機制都要另外經過審核」見 Q2。
- **可行性**：排程（`scheduler` 容器、`DAILY_JOBS`）已存在；觸發器收窄在 SQLite 與 PostgreSQL 都只比對一欄由值變 SQL NULL、其他欄位不變，兩邊都寫得出來。
- **邊界情況**：待清量超過一次上限時隔天接續（system-design D4）；排程停擺超過一天時以 `run_daily_jobs --job purge_audit_personal_data` 補跑，寫進人工驗收步驟（system-design T3）。
- **跨功能影響**：`months_before` 移到 `app/core/clock.py`，account-retention 改為引用，行為不變；S9、B8、ADR-008 D6／D7、`architecture.mdx` 要同步，見 P2。
- **任務設定驅動**：觸發器不認識登錄，個資欄位由 `audit_registry` 的 `pii` 旗標決定；新增稽核動作不必改清除程式。資料搬移的 migration 依 #757 交付時的六種 `user.*` 動作寫死，屬一次性搬移，合併前要再核對登錄（system-design T5）。
- **測試集答案不外露**：本次只碰稽核紀錄與系統管理員的異動紀錄面板，標記員到不了，也不含標準答案。

## 決議（Q）

### Q1. PRD 沒有帳號刪除，規格 06-02-S73 怎麼處理？

- **來源**：`system-analysis.md` 需求矛盾 1、待決問題 2；`docs/specs/00-prd.mdx` §權限矩陣；規格 06-02 §稽核事件與保存期限 第 4 條、06-02-S73
- **問題**：PRD 與規格 06-01 §使用角色 都寫帳號只有停用與啟用；規格 06-02 依 2026-12-05 裁定定了「帳號被刪除時，稽核紀錄裡這個帳號的個資當下清除」，但沒有任何刪除流程可以驗收。
- **決議**：規則留在規格 06-02，PRD 暫不動；06-02-S73 本次不驗收，移交 #942（帳號刪除請求與就地匿名化），由該單先走 `prd-writing` 補 PRD。本次交付的 `clear_personal_data` 讓刪除流程日後直接重用。
- **理由**：ADR-008 D7 已預定刪除請求就地匿名化，規則先寫下可避免日後做刪除時漏掉稽核紀錄；PRD 等真的要做刪除時一起改，範圍才完整。
- **已回修**：`proposal.md` 驗收交接；本檔 §移出本次的驗收標準；`scenario-ledger.json` 新增 `06-02-S73`（moved → #942）
- **日期**：`2026-12-05`

### Q2. `architecture.mdx`「任何封存或清除機制都要另外經過審核」怎樣算完成？

- **來源**：`system-analysis.md` 需求矛盾 2、待決問題 4；`docs/development/architecture.mdx` §稽核與可追溯；Issue #934 任務項目第 2 項
- **問題**：這次正是一個自動清除機制，沒有寫出什麼證據算審核通過，Issue 第 2 項無從勾選。
- **決議**：三樣證據都留在 PR 上即算完成，照常由派工合併：維護者 2026-12-05 對保留期與清除範圍的裁定（Issue #934 檢查點）、`design-reviewer` 的規劃審閱、Codex 的程式審查。`architecture.mdx` 那一句改寫成這三樣證據。
- **理由**：清除範圍與保留期由維護者裁定，實作經兩道不同角色的獨立審查，已涵蓋「另外審核」的用意；合併授權沿用 Ready 卡的常設授權。
- **已回修**：本檔 §交給後續產出；`architecture.mdx` 的改寫列入 tasks
- **日期**：`2026-12-05`

## 已修正（P）

| 編號 | 位置                            | 問題                                                                            | 修正                                                                                   |
| :--- | :------------------------------ | :------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------- |
| P1   | Issue #934 任務項目             | 沒有列 06-01 面板顯示「已清除」與 S9、B8 寫明例外                               | 主 session 在 Issue 本文補上兩項                                                       |
| P2   | `system-design.md` 受影響檔案   | S9、B8、ADR-008 D6／D7、`architecture.mdx` 只列為「留到實作」，沒有指定負責角色 | 交給 tasks：由 `technical-writer` 一組完成，`architecture.mdx` 依 Q2 改寫              |
| P3   | `system-design.md` T4           | 稱 `pytest-xdist`（#938）仍在進行                                               | #938 已合併（PR #939），不再適用；`proposal.md` Impact 已註明                          |
| P4   | `system-analysis.md` 待決問題 1 | 問要不要替 06-02 補業務流程圖                                                   | 不補：規格已以條文、卡控與 Scenario 寫明，每日工作沒有使用者操作，流程圖不增加驗收依據 |

## 移出本次的驗收標準

| 規格頁         | Scenario 名稱            | 接手 issue |
| :------------- | :----------------------- | :--------- |
| 06-02 角色設定 | 帳號刪除時一併清除個資   | `#942`     |
| 06-02 角色設定 | 操作紀錄不受個資清除影響 | `#729`     |

## 交給後續產出

- specs 修改 `audit-log` 與 `user-management` 兩個 capability，不新增；Scenario 名稱沿用 06-02-S68～S72、06-01-S62～S63。
- 個資表示法照 system-design D1（`pii_values` 另存加 `payload_summary` 標記）；清除只把 `pii_values` 設為 SQL NULL。
- 觸發器照 D2：唯一放行的 UPDATE 是 `pii_values` 由值變 SQL NULL、其他欄位不變；DELETE 一律拒絕；SQLite 與 PostgreSQL 都要有測試。
- 每日工作照 D4／D6：每批 500、240 秒預算、由舊到新、冪等、沒做完隔天接續；遵守 B9。
- 13 個月沿用 `app/core/clock.py` 的 `months_before`（由 account-retention 搬過來），從紀錄寫入時間起算。
- `listAccountChanges` 加 `beforeRemoved`、`afterRemoved`，同一個 commit 跑 `pnpm run api:sync`；前端依旗標顯示「已清除」／`Removed`，不依 `null`。
- 文件同步一組（`technical-writer`）：S9、B8 寫明唯一例外；ADR-008 D6／D7 的保留與清除改成 13 個月；`architecture.mdx` §稽核與可追溯 依 Q2 改寫。ADR-008 D7 的標題不改，避免錨點失效。
- 驗收要量 10,000 筆到期紀錄在兩種資料庫的 `run()`（system-design T2），人工驗收步驟寫明補跑指令（T3）。
- 合併前核對 `audit_registry` 仍只有六種 `user.*` 動作（T5）。
