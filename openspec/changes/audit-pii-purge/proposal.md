# Proposal

## Why

共用稽核紀錄（`audit-log`，#757）把姓名與 Email 照原值寫進摘要，資料庫又無條件拒絕任何修改，所以這些個資目前會永久留在 `audit_events`，沒有任何方式去識別化。維護者 2026-12-05 裁定稽核紀錄本身一直保留、其中的個資只保留 13 個月（規格 06-02 Q14、06-01 Q13），本 change 把這條規則落地，並把只新增保護收窄成唯一的例外：清除個資。

## What Changes

- **每日清除稽核紀錄的個資**：新增一支每日工作，把寫下已滿 13 個月的稽核紀錄裡、登錄標為個資的值清除；紀錄本身與其他內容不動。分批執行、可重跑、由舊到新，當天沒清完的隔天接著清（system-design D3、D4、D6）
- **13 個月的算法與帳號資料保留相同**：從紀錄寫下的時刻起以日曆月回推，月底沒有同一天時取該月最後一天；兩套 13 個月共用同一個判斷，`account-retention` 的行為不變（system-design D5）
- **寫入時把個資值與其他內容分開存**：標為個資且有值的格另存，摘要上標明哪幾格是個資；清除只把另存的值移除，因此能逐值分辨「已清除」與「本來沒有值」（system-design D1）
- **只新增保護收窄**：SQLite 與 PostgreSQL 都只放行「把另存的個資值清空、其餘欄位逐字不變」的更新；改到其他內容、把值改回來、刪除整筆、PostgreSQL 清空整張表仍一律拒絕（system-design D2）
- **既有紀錄搬移**：新的資料庫版本把已寫下的「新增帳號」「編輯帳號」紀錄改成分開存的形狀；可降級，唯一無法還原的是升級後已被清除的值（system-design D8、§資料模型異動）
- **06-01 異動紀錄顯示「已清除」**：`listAccountChanges` 回應的 `changes[]` 每一項加 `beforeRemoved`、`afterRemoved`；面板依這兩個旗標在被清除的值的位置顯示「已清除」／`Removed`（次要文字色），其他四種異動與操作者名稱不受影響（api-contract §listAccountChanges；ui-design §渲染規則）。只加欄位，**不是破壞性變更**；路徑、授權、錯誤碼不變
- **規則與架構文件同步**：security-agent-rules S9、backend-agent-rules B8 寫明唯一例外；ADR-008 D6／D7、`architecture.mdx` §稽核與可追溯、資料表字典與 ER、`backend-modules.mdx`、`endpoint-authorization.mdx` 改成新規則（system-design D7）。`architecture.mdx`「任何封存或清除機制都要另外經過審核」那一句怎麼改，待維護者裁定（見待決問題）
- **不做**：依帳號清除的入口或端點（日後帳號刪除重用同一個「清除一組紀錄」的做法，system-design D3）；帳號刪除功能本身；稽核紀錄的匯出、封存與讀取權限變更；06-02 角色權限頁寫入稽核事件（#729）

## Capabilities

### New Capabilities

（無）

### Modified Capabilities

- `audit-log`：「寫入後的紀錄無法修改或刪除」改成只放行清除個資的更新；「登錄的每個欄位標明是否為個資」不再寫「本能力不做去識別化」，改成個資值與其他內容分開存、讀取時能分辨已清除；新增「個資自寫下起保留 13 個月、每天清除一次、最多晚一天、紀錄本身一直保留」與「清除只換掉個資」兩條需求
- `user-management`：異動紀錄 API 每一項變更多 `beforeRemoved`、`afterRemoved` 兩欄（鍵的集合由三個變五個）；面板在被清除的值的位置顯示「已清除」，其他異動不受影響

## 需求來源

| 來源                                                    | 章節                                                                                                                                                                                     |
| :------------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 規格 06-02 `docs/specs/06-admin/02-role-settings.mdx`   | §稽核事件與保存期限 第 4 條（四個子項）與第 6 條；§資料欄位「稽核紀錄」列；§卡控機制（三條保留與清除）；§邊界情況「稽核紀錄的保留與清除」；§驗收標準 06-02-S68～S74；§已確認決議 Q7、Q14 |
| 規格 06-01 `docs/specs/06-admin/01-user-management.mdx` | §規格 › 異動紀錄（第 207～209 行）；§邊界情況（第 281、282 行）；§驗收標準 06-01-S62、S63；§已確認決議 Q13                                                                               |
| 規格 01-05 `docs/specs/01-account/05-login-state.mdx`   | §登入狀態紀錄的保留與到期清理、Q17（13 個月的參照，不修改）                                                                                                                              |
| `docs/specs/00-prd.mdx`                                 | §權限矩陣「06 使用者管理」「06 角色設定」兩列與表下第 3 條                                                                                                                               |
| ADR-008                                                 | D6、D7、D11                                                                                                                                                                              |
| `docs/development/architecture.mdx`                     | §稽核與可追溯                                                                                                                                                                            |
| 規則文件                                                | security-agent-rules S9；backend-agent-rules B5、B7、B8、B9；api-agent-rules A5                                                                                                          |
| Issue #934                                              | §任務項目；認領檢查點（維護者 2026-12-05 裁定四題）；規格修訂檢查點                                                                                                                      |
| 已歸檔 change `2026-12-04-audit-log-core`               | clarification Q1、Q2、T3；design D1、D6                                                                                                                                                  |

## 驗收交接

- **06-02-S73「帳號刪除時一併清除個資」**：本次沒有可以觸發它的流程（PRD 沒有帳號刪除），列為交接項；最終處理依維護者對下方待決問題 1 的回答
- **06-02-S74「操作紀錄不受個資清除影響」**：交接給 #729，因為 06-02 角色權限頁目前不寫稽核事件。本次以 06-01-S63 的路徑驗證「清除不碰非個資的動作」
- 06-02-S59「稽核紀錄至少保留一個曆年」：紀錄一直保留，自然成立，本次不改

## 待決問題（交給 clarification）

1. PRD §權限矩陣 表下第 3 條寫「帳號沒有刪除，只有停用與啟用」，規格 06-02 Q14 與 06-02-S73 卻定了「帳號刪除時當下清除」。S73 本次怎麼處理、是否要先把帳號刪除補進 PRD？（system-analysis 待決問題 2、需求矛盾 1）
2. `architecture.mdx` §稽核與可追溯 要求「任何封存或清除機制都要另外經過審核」，什麼證據算審核完成（維護者 2026-12-05 的裁定、`design-reviewer` 規劃審閱、不同模型家族的程式審查，或另留一筆審核紀錄）？這一句在本次怎麼改寫？（system-analysis 待決問題 4）
3. 其餘 system-analysis 待決問題的狀態：3、5、7、9 已由主 session 決定並寫進 system-design D3、D4、D7、D5；6 依上方驗收交接交給 #729；1（06-02 補保留期清除的業務流程）與 8（Issue #934 任務清單補上 06-01 顯示與 S9／B8）不影響行為，由 clarification 確認處理方式

## Impact

- **後端**：`backend/app/core/audit.py`（寫入時分開存、讀摘要的唯一入口）、新檔 `backend/app/core/audit_retention.py`（每日清除）、`backend/app/core/clock.py`（移入共用的 13 個月判斷）、`backend/app/scheduler/tasks.py`、`backend/app/worker.py`（登記每日工作）、`backend/app/modules/account/schemas/users.py`、`service/user_directory.py`、`service/retention.py`
- **資料庫**：`audit_events` 加 `pii_values` 欄與部分索引 `ix_audit_events_pii_pending`、搬既有紀錄、換更新觸發器；新 Alembic revision（`down_revision = "5621efad6f67"`），兩層資料庫都要測（B7）
- **API**：`listAccountChanges` 回應的 `AccountChangeFieldData` 加兩個必有布林欄；`openapi.json`、文件站副本與 Orval 產物同一個 commit 重產。沒有新端點、沒有新錯誤碼
- **前端**：`frontend/src/features/admin/audit-log/audit-log-entry-list.tsx`（`ChangeLines` 改組字方式、新增內部元件 `ClearedValue`）、i18n key `audit.removed`、`frontend/src/test/user-fixtures.ts`、`audit-log-sheet.test.tsx`；沒有新路由與共用元件
- **文件**：`docs/development/rules/security-agent-rules.mdx` S9、`backend-agent-rules.mdx` B8、`docs/development/adr/008-deployment-and-operations.mdx` D6／D7、`docs/development/architecture.mdx` §稽核與可追溯、`docs/diagrams/architecture/` 的 `data-table-dictionary.mdx`、`database-schema.er.json`、`backend-modules.mdx`、`endpoint-authorization.mdx`；`error-codes.mdx`、`frontend-routes.mdx` 不變
- **營運**：排程啟動 log 的 `jobs=` 多一個 `purge_audit_personal_data`；排程停機超過一天時，部署者以 `run_daily_jobs --job purge_audit_personal_data` 立即補跑（system-design T3）
- **相依**：無新套件。`pytest-xdist`（#938）已合併歸檔，system-design T4 不再適用
