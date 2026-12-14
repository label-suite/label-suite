# Clarification

## 檢查範圍

關卡模式：檢查 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md` 五份。specs、design、tasks 尚未產生，相關檢查項標「後續產物」。

本 change 沒有 `docs/specs/` 規格頁可追溯（技術 change，見 spec-migration D4），需求依據改為 issue #1049、#1017 的決議 12 與 13、ADR-003 D3、backend-agent-rules B1／B15／B16、testing-agent-rules T1／T3／T4／T6／T9／T10、agent-rules R2／R4／R8，以及主規格 `backend-code-boundaries`、`worker-database`、`ci-quality-gates`。

決議方式：維護者 2026-11-25 起授權「決策照主 session 的建議走並留痕」，2026-12-13 裁定 #1049 三條一起在同一張 PR 處理、不拆單。以下 Q1–Q8 依此授權採 `sd` 的建議案，2026-12-14 主 session 在對話中先向維護者列出 Q3、Q6 兩題的建議，維護者未提出異議。全部記為「依授權採建議案」，維護者可事後推翻。

## 檢查結論

| 面向             | 結論                                                                                                                                                                                                                                      | 問題數 |
| :--------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 通過。三條發現都有對應的分析、候選設計與提議方向；`sa` 的 8 題待決問題逐題轉成 Q1–Q8。specs、design、tasks 為後續產物                                                                                                                     | 0      |
| API Contract     | 通過。本次無 API 變更，`sd` 實際跑 `export_openapi` 確認 `openapi.json` 與文件站副本無差異；error-codes、endpoint-authorization 不動                                                                                                      | 0      |
| 邏輯一致性       | 待釐清 → 已決議。需求矛盾 5 條：可信標記與 #1017 D12 衝突（Q1）、主規格 worker session 型別子句（Q1）、帳號寫入範圍三種說法（Q4）、T3 與 B16 對架構檢查位置的說法（Q2、Q3）、`mypy` 不檢查 `tests/`（Q6）                                 | 5      |
| 可行性           | 通過。都在既有技術棧內；`mypy --strict tests/support` 實測 6 個既有錯誤，可在本次修完（Q6）                                                                                                                                               | 0      |
| 邊界情況         | 通過。#1017 決議 12（執行時保證）與 13（反射信任邊界）列為不得變弱的條件，Q1、Q7、Q8 逐題對照                                                                                                                                             | 0      |
| 跨功能影響       | 待釐清 → 已決議。動到共用層 `backend/app/core/` 與 CI（`ci.yml`、`check.mjs`、`openspec/config.yaml` 的指令文字）；`pytest-xdist` change 尚未歸檔，它的 delta 也改 `ci-quality-gates`，見「交給後續產出」。無資料模型異動，字典與 ER 不動 | 1      |
| 可測試性         | 通過。拒絕代理與拒絕子類別的既有測試保留；lint 入口與 G6 新規則都有 R8 樣本；覆蓋率依 T10 由 CI `coverage` 確認不下降                                                                                                                     | 0      |
| 規格範圍         | 通過。Q3 不擴到其他同類掃描（`test_password_parameters_boundary.py` 等）；不改 `docs/specs/`、PRD、`design/`                                                                                                                              | 0      |
| 任務設定驅動     | 通過。不涉及任務類型或 `input_type`／`outputs[]`                                                                                                                                                                                          | 0      |
| 測試集答案不外露 | 通過。不涉及標記員可到達的端點、畫面或資料                                                                                                                                                                                                | 0      |

## 決議（Q）

### Q1. core 的 worker session 與帳號列鎖的依賴方向（發現一）

- **來源**：`system-analysis.md` 待決 1、需求矛盾 1–2；`system-design.md` §待決 1
- **問題**：`worker_db.py` 為配合 `account_lock.py` 的確切型別檢查而直接建 `Session`，形成 core → account 的語意依賴。審查建議的「可信標記」正是 #1017 D12 否決的做法。
- **決議**：採 A。`app/core/db.py` 新增 `is_core_session(session, kind)`，判斷式仍是確切型別（`type(...) is ...`）；account 的 `_trusted` 改呼叫它，錯誤碼 `account_lock_untrusted_session` 仍由 account 丟出；`worker_db.py` 的說明改寫成 core 自己的契約。不採可信標記（`session.info`），也不改回 `sessionmaker`。
- **理由**：依賴方向回到 core 自己宣告契約、account 使用它；判斷式強度不變，決議 12、13 都不變弱，而可信標記會重新打開 #1017 否決過的冒用接縫。
- **已回修**：無需回修上游（`proposal.md` 已以 A 為提議方向）。主規格 `backend-code-boundaries` 的 Scenario「列鎖拒絕不是確切資料庫 session 型別的 session」與 `worker-database` 的 delta 交給 specs。
- **日期**：2026-12-14（依授權採建議案）

### Q2. 架構檢查的 lint 入口形狀（發現二之一）

- **來源**：`system-analysis.md` 待決 2、需求矛盾 4；`system-design.md` §待決 2
- **問題**：T3 要求架構靜態檢查放在獨立 lint 工作，B16 的檢查方式寫的是 pytest。
- **決議**：採甲。新建 `backend/tests/lint/`，由 conftest 加 `lint` 標記；`backend-sqlite` 在 `lint-imports` 之後加一步 `uv run pytest -m lint -p no:xdist tests/lint`，受後端通過紀錄控制；兩個資料庫 job 的 pytest 改為 `-m "not redis and not lint"`。`check.mjs` 與 `openspec/config.yaml` 的指令文字逐字同步。本機 hook 不加。T9 不新增列，歸在第 3 列；T1 補一句 lint 的位置。
- **理由**：一次執行、不佔兩個資料庫 job，又不新增 CI job，分支保護的必過清單不用改。
- **已回修**：無需回修上游。`ci-quality-gates` 的 delta 交給 specs。
- **日期**：2026-12-14（依授權採建議案）

### Q3. 搬到 lint 入口的範圍

- **來源**：`system-analysis.md` 待決 3；`system-design.md` §待決 3
- **決議**：採 (b)。帳號寫入入口的三個測試檔整組搬到 `tests/lint/`，檢查器本體留在 `tests/support/`。不連同 `test_password_parameters_boundary.py` 等其他同類掃描一起搬。
- **理由**：(a) 只搬一部分，留在 unit 的樣本測試仍違反 T1；(c) 超出 #1049 的工作項範圍。其他同類掃描的位置另議。
- **已回修**：無需回修上游。
- **日期**：2026-12-14（依授權採建議案；對話中先列給維護者，未提出異議）

### Q4. 帳號寫入範圍以哪一份為準

- **來源**：`system-analysis.md` 待決 4、需求矛盾 3；`system-design.md` §待決 4
- **問題**：主規格與 B16 列 6 類資料（7 個 model）、寫入順序檢查列 9 張表；刪除申請只在 G1 範圍內，不在 G2。
- **決議**：採甲：一份來源、兩個視圖。`ACCOUNT_OWNED_MODELS`（7 個）推導 G2 的欄名；加上 `LOCK_ORDERED_EXTRA_MODELS`（刪除申請、稽核事件）推導寫入順序要看的 9 張表。兩邊範圍都不變，本次不出範圍的 delta。
- **理由**：消除兩份手抄清單（R4），又不改變已驗證過的範圍。刪除申請要不要納入 G2，屬範圍變更，不在本次做。
- **已回修**：無需回修上游。
- **日期**：2026-12-14（依授權採建議案）

### Q5. 單一清單放在哪一層

- **來源**：`system-analysis.md` 待決 5；`system-design.md` §待決 5
- **決議**：採甲：新檔 `backend/tests/support/account_scope.py`。schema 測試裡兩份描述「遷移建了哪些表」的同名 `ACCOUNT_TABLES` 不納入本次收斂。
- **理由**：清單只給檢查用，放進 `app/` 等於在正式程式加一個只供測試的公開常數。
- **已回修**：無需回修上游。
- **日期**：2026-12-14（依授權採建議案）

### Q6. 介面漂移時靠什麼讓檢查失敗

- **來源**：`system-analysis.md` 待決 6、需求矛盾 5；`system-design.md` §待決 6
- **問題**：CI 與 hook 的 `mypy --strict` 只檢查 `backend/app`，只在測試端加 Protocol，漂移時沒有工具會失敗。
- **決議**：採甲。型別檢查範圍改為 `mypy --strict app tests/support`，修掉 `tests/support/` 既有的 6 個錯誤；測試替身明示繼承 Protocol。`check-changed.sh` 只改 `PY_APP` 的過濾，路由文字不變。
- **理由**：讓 Protocol 真的有工具把關；範圍只到 `tests/support/`，不擴到整個 `tests/`（130 個錯誤）。修型別錯誤時不得改動測試斷言。
- **已回修**：無需回修上游。`ci-quality-gates` 的 delta 交給 specs。
- **日期**：2026-12-14（依授權採建議案；對話中先列給維護者，未提出異議）

### Q7. Protocol 的範圍

- **來源**：`system-analysis.md` 待決 7；`system-design.md` §待決 7
- **決議**：採甲。新增 `SessionRevocation`（`revoke_all`、`revoke_others`）與在它之上加 `start` 的 `GoogleSignInSessions`。EmailChangeVerification、GoogleAccountChange、GoogleLink、PasswordLink、PasswordChange、UserAdmin 六個 service 改收 `SessionRevocation`；`GoogleLoginService` 改收 `GoogleSignInSessions`；UserDeletion、PasswordLogin、Registration 維持收 `SessionService`。`SessionService` 以結構相容滿足兩個 Protocol，類別定義不動。測試替身改寫成明示的方法，刪掉 `__getattr__`、`Any` 與 `cast`。
- **理由**：Google 登入同時用 `start` 與撤銷，單一「只含撤銷」的介面涵蓋不了；依消費端各定一個又太碎。
- **已回修**：無需回修上游。
- **日期**：2026-12-14（依授權採建議案）

### Q8. 收 Protocol 之後算不算決議 12 要擋的接縫

- **來源**：`system-analysis.md` 待決 8；`system-design.md` §待決 8
- **決議**：採丙。G6 加一項：`app/` 裡除了 `SessionService` 與 Protocol 類別本身，不得定義 `revoke_all` 或 `revoke_others`；補兩個 R8 樣本。
- **理由**：建構子改收 Protocol 後，靜態保證以這條檢查回到現況的強度；決議 13 的反射信任邊界不變。
- **已回修**：無需回修上游。`backend-code-boundaries` 的 Scenario「傳替換協作者的參數或事後改入口時檢查失敗」的 delta 交給 specs。
- **日期**：2026-12-14（依授權採建議案）

## 已修正（P）

| 編號 | 位置           | 問題                                                                                                                                                                                            | 修正                                              |
| :--- | :------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------ |
| P1   | `ui-design.md` | `openspec/config.yaml` 的 `rules.ui-design` 要求沒有 UI 變更時整份只寫單行；本份保留了範本各節標題並逐節寫「不適用」（主 session 派工指示所致）。規則因同檔 YAML 錯誤當時未被讀到，修正在 #1061 | 交回 `ui-ux` 縮成單行「本次無 UI 變更」加一句理由 |

## 移出本次的驗收標準

無。本 change 沒有 `docs/specs/` 規格頁的驗收標準。

## 交給後續產出

- specs：
  - `backend-code-boundaries`：依 Q1 調整 Scenario「列鎖拒絕不是確切資料庫 session 型別的 session」；依 Q8 修改 Scenario「傳替換協作者的參數或事後改入口時檢查失敗」並加 G6 新規則的 Scenario；依 Q2、Q3 寫明入口檢查在 lint 入口執行。
  - `worker-database`：依 Q1 加「core 自己宣告 worker session 的可信契約」的 Requirement。
  - `ci-quality-gates`：依 Q2 寫 lint 步驟與兩個資料庫 job 排除 `lint` 標記；依 Q6 寫型別檢查範圍。
  - 每條 Requirement 標「來源：ADR-003 D3、backend-agent-rules B16」這類 ADR 與規則條號（D4）。
- design：
  - 寫明決議 12、13 為什麼不變弱（Q1、Q7、Q8），以及拒絕代理、拒絕子類別兩個既有測試保留。
  - 確認「覆蓋率的量測範圍」Requirement 是否因 lint 測試移出資料庫 job 而受影響；T10 以 CI `coverage` 確認不下降。
  - 修 `tests/support/` 型別錯誤時不得改動測試斷言。
- tasks：
  - 實作分組：core 契約（Q1）→ 單一清單（Q4、Q5）→ lint 入口與搬移（Q2、Q3）→ Protocol 與 G6（Q6–Q8）→ CI 與指令文字同步 → 常駐文件。
  - 常駐文件：`backend-modules.mdx` 依 `system-design.md` §常駐文件異動，在程式定案後由實作角色校正；testing-agent-rules T1 補一句 lint 位置。
  - CI 驗證要確認兩個資料庫 job 的測試數只少掉搬走的 lint 測試、`backend-sqlite` 的 lint 步驟確實執行。
- 歸檔順序：`openspec/changes/pytest-xdist/`（#938 已合併關閉、未歸檔）的 delta 也改 `ci-quality-gates`。主 session 在本 change 歸檔前先另以 #1039 的小 PR 把它歸檔，`ops` 歸檔本 change 時以合併後的主規格為基準。
