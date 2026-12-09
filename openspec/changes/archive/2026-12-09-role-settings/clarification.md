# Clarification

## 檢查範圍

關卡模式：檢查 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md`。`specs`、`design`、`tasks` 尚未產生，相關檢查項標「後續產物」。

對照基準：規格 [06-02 角色設定](../../../docs/specs/06-admin/02-role-settings.mdx)（PR #981 合併後）、prototype `design/prototype/pages/admin/role-settings.html`（PR #984 合併後）、PRD §權限矩陣、`AGENTS.md`、`docs/development/rules/api-agent-rules.mdx`、ADR-003。

## 檢查結論

| 面向             | 結論                                                                                                           | 問題數 |
| :--------------- | :------------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 待釐清 → 已決議（Q1–Q5、Q14、Q16、Q17、Q19、Q20 回寫 06-02）                                                   | 10     |
| API Contract     | 問題 → 已修正（P1–P4；Q13 錯誤碼依 A7 改 `400`）                                                               | 5      |
| 邏輯一致性       | 待釐清 → 已決議（Q1 06-02 與 07-02 衝突、Q4 錯層徽章規格與 prototype 不一致）                                  | 2      |
| 可行性           | 待釐清 → 已決議（Q9、Q10 依授權順序；T8、T9 列為已知限制）                                                     | 2      |
| 邊界情況         | 待釐清 → 已決議（Q2、Q15、Q18、Q20）                                                                           | 4      |
| 跨功能影響       | 待釐清 → 已決議（Q8 另開單；Q11、Q12 首次跨模組呼叫）                                                          | 3      |
| 可測試性         | 待釐清 → 已決議（Q7 六列移交接手 issue；S34、S50、S20 字面回寫）                                               | 4      |
| 規格範圍         | 通過：不改 PRD 與 `design/prototype/`；Q8 另開單，不擴大本次範圍                                               | 0      |
| 任務設定驅動     | 通過：矩陣以 24 個鍵與 5 個角色描述，沒有任何任務類型特判；新增任務類型不需改本次程式                          | 0      |
| 測試集答案不外露 | 通過：三個端點只放行系統管理員，payload 只有角色、權限鍵、格子值、版本與操作紀錄，沒有標準答案或測試集辨識資訊 | 0      |

## 決議（Q）

維護者 2026-12-08 以問答逐題裁定 Q1–Q10、Q14–Q19、Q21、Q22；Q11–Q13、Q20 為技術決定，依維護者「技術題照建議並留痕」的常設授權由主 session 決定，記於此處。

### Q1. 編輯中離開本頁要不要攔

- **來源**：system-analysis 待決 1（C1、C5）；ui-design U-1
- **問題**：06-02 §目標寫「會攔」未儲存的修改，07-02 Q2 規定只有標記工作區與新增任務回報未儲存；prototype 另有瀏覽器原生 `beforeunload` 提醒。
- **決議**：照 07-02，不攔。離開本頁草稿即丟失，不加瀏覽器提醒。
- **理由**：07-02 是工作頁籤的單一規則來源，範圍最小。
- **已回修**：規格 06-02 §目標（spec-writing）；ui-design §離開保護；prototype 的 `beforeunload` 與規格不一致，屬 `design/prototype/`，本次不改，記入 PR
- **日期**：2026-12-08

### Q2. 改一格又改回原值算不算變更

- **來源**：system-analysis 待決 2（C4）；ui-design U-2；api-contract SA2
- **問題**：06-02 §邊界情況寫「實作前要定」。
- **決議**：不算。畫面逐格與已儲存值比對，全部相同就收起「有未儲存的變更」橫幅；伺服器同樣以已儲存的列比對，回 `changed: false`。
- **理由**：與 prototype 一致，也避免沒有實質變更的稽核紀錄。
- **已回修**：規格 06-02 §邊界情況；system-design §儲存；ui-design §草稿
- **日期**：2026-12-08

### Q3. 五個待啟用的鍵

- **來源**：system-analysis 待決 3；ui-design U-3；api-contract SA3
- **問題**：06-02 §資料欄位自承缺口：畫面要不要標示、能不能編輯。
- **決議**：不標示、可編輯。值照存，功能啟用後直接生效；回應仍帶 `enabled` 供後端判斷。
- **理由**：與 prototype 一致，不新增文案。
- **已回修**：規格 06-02 §資料欄位；ui-design §矩陣格
- **日期**：2026-12-08

### Q4. 平台層鍵 × 任務角色欄的錯層顯示

- **來源**：ui-design U-8
- **問題**：06-02 §適用格與 §預設矩陣字面說錯層的格兩個方向都顯示「需任務角色」徽章；prototype 的平台層 10 鍵 × 三個任務角色欄共 30 格顯示「—」，S29 只測另一個方向。
- **決議**：照 prototype：「需任務角色」只用在任務層鍵 × 系統角色欄；平台層鍵 × 任務角色欄顯示「—」。
- **理由**：「需任務角色」在平台層鍵這個方向語意不通。
- **已回修**：規格 06-02 §適用格、§預設矩陣、§資料欄位「錯層」（spec-writing）；ui-design §矩陣格
- **日期**：2026-12-08

### Q5. S34「被改過又重設」的「重設」

- **來源**：system-analysis 待決 4；ui-design U-4
- **問題**：規格沒有重設功能，Q5（規格）又禁止還原預設值。
- **決議**：解讀為「管理員手動把格子改回原值並儲存」；不做重設按鈕。
- **理由**：規格已排除還原預設值功能。
- **已回修**：規格 06-02 S34 字面（spec-writing）
- **日期**：2026-12-08

### Q6. 操作紀錄抽屜：操作者帳號已刪除

- **來源**：system-analysis 待決 5；ui-design U-5；api-contract SA5
- **決議**：沿用 06-01：顯示「已刪除的使用者 #短碼」；API 回 `actor.deletedCode`。
- **理由**：與使用者管理頁的異動紀錄一致。
- **已回修**：規格 06-02 §操作紀錄抽屜；api-contract `listRoleMatrixChanges`
- **日期**：2026-12-08

### Q7. 操作紀錄抽屜的列表規則

- **來源**：system-analysis 待決 6；ui-design U-6；api-contract SA6
- **決議**：由新到舊；時間以台北時間（UTC+8）`YYYY-MM-DD HH:mm` 顯示；一次 20 筆，捲到底再載入下一頁（API 依 A3 分頁，預設 20、上限 100，時間以 UTC 回傳，前端轉台北時間）。
- **理由**：與 #953 寄信時間的裁定一致；紀錄增長後不會一次讀完。
- **已回修**：規格 06-02 §操作紀錄抽屜；api-contract `listRoleMatrixChanges`；ui-design §抽屜
- **日期**：2026-12-08

### Q8. 平台成員個人設定等格被收窄後的畫面

- **來源**：system-analysis 待決 8（C2）
- **問題**：管理員可關掉平台成員的「檢視個人設定頁」「編輯個人資料與密碼」「檢視任務列表」「建立新任務」，01-04 沒有被收窄後的畫面規則，PRD §模組依賴未列帳號模組。
- **決議**：本次不動。另開 Docs 單用 spec-writing 補 01-04 與 PRD，再由實作單處理；期間關掉這幾格，個人設定頁照既有授權回無權限。
- **理由**：不擴大本次範圍。
- **已回修**：另開 #989；proposal §不在範圍
- **日期**：2026-12-08

### Q9. 矩陣版本資料不存在

- **來源**：system-design T3；api-contract T3
- **問題**：S50 要「提示衝突」，但授權第 3 步讀不到矩陣會先回 `403`。
- **決議**：照授權順序回無權限，並記 WARNING 日誌；S50 改寫為此情況一律拒絕（無權限）。
- **理由**：版本資料不存在是部署損壞，不是一般衝突；不在授權前開例外。（維護者 2026-12-08 裁定）
- **已回修**：規格 06-02 S50（spec-writing）；system-design §授權；api-contract
- **日期**：2026-12-08

### Q10. 系統管理員 × 角色設定兩格被改壞

- **來源**：system-design T4；api-contract T4
- **決議**：接受，列為已知限制：授權先回 `403`，看不到不合法橫幅；系統記 WARNING。S10 的測試改挑其他固定格；規格補一句例外。
- **理由**：只有直接改資料庫才會發生。（維護者 2026-12-08 裁定）
- **已回修**：規格 06-02 §讀回的矩陣不合法時（spec-writing）；system-design 已知限制
- **日期**：2026-12-08

### Q11. 跨模組回傳型別放哪裡（ADR-003 §待決 第 2 列）

- **來源**：system-design T1
- **決議**：`ActorName` 放在 `account` 的 service 層公開介面，`admin` 只依賴它。
- **理由**：型別跟著提供者走，`admin` 不碰 `account` 的 model 或 repository。技術決定，主 session 依常設授權決定。
- **已回修**：system-design 跨模組呼叫
- **日期**：2026-12-08

### Q12. `ignore_imports` 的粒度（ADR-003 §待決 第 1 列）

- **來源**：system-design T2
- **決議**：寫實際做 import 的子模組：`app.modules.admin.service.operation_log -> app.modules.account.service`。
- **理由**：放行範圍最小。技術決定。
- **已回修**：system-design；`pyproject.toml` 的 independence 契約（tasks）
- **日期**：2026-12-08

### Q13. 五個拒絕條件的狀態碼

- **來源**：system-design T7；api-contract T7
- **問題**：sd 採 `422` 帶 `errors`，但 `api-agent-rules.mdx` A7 規定「`400` 是語意或應用規則錯誤、`422` 是 schema 驗證失敗」。
- **決議**：依 A7 改回 `400 ADMIN_ROLE_MATRIX_INVALID`，並帶逐格 `errors[]`（依顯示順序）；`api-envelope` 的修改改為「`400` 的應用規則錯誤也能逐格帶 `errors`」。
- **理由**：A7 是已定案的規則，不另開例外。技術決定，依 AGENTS.md「Conflicts are not yours to settle」照既有定案。
- **已回修**：api-contract、system-design、proposal（`api-envelope` 那一項）
- **日期**：2026-12-08

### Q14. 抽屜讀取失敗的文案

- **來源**：ui-design U-7
- **決議**：沿用既有管理區載入失敗文案「平台暫時沒有回應，請稍後再試。」（`admin:state.unavailable`）、重試按鈕與追蹤碼，與 06-01 異動紀錄一致。
- **已回修**：規格 06-02 §操作紀錄抽屜（spec-writing，寫入逐字文案）；ui-design
- **日期**：2026-12-08

### Q15. 讀不到矩陣時重試又失敗

- **來源**：ui-design U-11
- **決議**：重試期間按鈕顯示載入中；失敗就回到同一個橫幅並更新追蹤碼，不另加通知。
- **已回修**：規格 06-02 §邊界情況「矩陣載入失敗」（spec-writing）；ui-design
- **日期**：2026-12-08

### Q16. S20 編輯模式的按鈕順序

- **來源**：ui-design U-12
- **決議**：照 prototype：閱覽模式「編輯、操作紀錄」；編輯模式「操作紀錄、取消、儲存」。
- **已回修**：規格 06-02 S20 與對應條文（spec-writing）；ui-design
- **日期**：2026-12-08

### Q17. 規格未寫、prototype 有的兩個行為

- **來源**：ui-design §待決問題末段
- **決議**：照 prototype 並補進規格：(1) 取消確認視窗按 Enter 等於「放棄變更」（UXC-10）；(2) 衝突後按「重新載入」留在編輯模式。
- **已回修**：規格 06-02 §儲存用樂觀鎖、§取消（spec-writing）；ui-design
- **日期**：2026-12-08

### Q18. 「有未儲存的變更」橫幅的英文

- **來源**：ui-design U-10
- **決議**：`Unsaved Changes`（取消確認視窗對同一句的既有英文）。prototype 不動，記入 PR。
- **已回修**：ui-design 文案表
- **日期**：2026-12-08

### Q19. S39、S42–S46 的驗收

- **來源**：system-analysis 待決 7
- **決議**：移交給 03／04 的實作單，本單標「部分驗證」；見下方「移出本次的驗收標準」。
- **理由**：真實操作尚未存在，#755 只在測試用操作上驗過。（維護者 2026-12-08 裁定）
- **已回修**：proposal §不在範圍；`scenario-ledger.json`（`status: "moved"`）
- **日期**：2026-12-08

### Q20. 讀回不合法時的恢復途徑

- **來源**：system-analysis 待決 9；api-contract SA9
- **決議**：不提供修復端點；列為已知限制（WARNING 日誌只記筆數）。
- **理由**：只有直接改資料庫才會發生；修復走資料庫維運。技術決定。
- **已回修**：system-design 已知限制
- **日期**：2026-12-08

### Q21. 儲存時才發現已儲存的矩陣不可信

- **來源**：ui-design U-13（回修時發現）
- **問題**：`updateRoleMatrix` 可能回 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`，06-02 只規定載入時的畫面，沒寫編輯中的草稿怎麼處理。
- **決議**：丟掉草稿，切到與載入時相同的「已儲存的權限設定有問題，整份無法顯示」橫幅與通知，不新增文案。
- **理由**：與既有規則一致。（維護者 2026-12-08 裁定）
- **已回修**：規格 06-02 §讀回的矩陣不合法時或 §儲存成功與失敗的回饋（spec-writing）；ui-design §互動與表單
- **日期**：2026-12-08

### Q22. 系統管理員自己被拒絕時的無權限畫面

- **來源**：design-reviewer 必須修正 1（規劃審閱時發現）
- **問題**：S10 第二種、S50 與 Q31 的儲存，系統管理員收到 `403` 時，守門只轉走非系統管理員，頁面會停在空白；06-02 寫「顯示沒有權限」但沒有文案與返回去處。
- **決議**：取代內容區顯示 07-03 的無權限畫面（`BlockedScreen kind="denied"`），文案逐字：標題「無法開啟角色權限設定」／`Can't open role settings`；說明「目前的權限設定讓你無法使用這一頁。請聯絡平台維運人員檢查權限設定。」／`Your current permissions don't allow access to this page. Contact your platform operator to check the permission settings.`；返回鈕「回儀表板」／`Back to Dashboard`，去處 `/dashboard/dashboard`。只有重查後已不是系統管理員的人才交給守門轉頁。
- **理由**：沿用 07-03 既有版型，不動 prototype。（維護者 2026-12-08 裁定）
- **已回修**：規格 06-02（spec-writing）；ui-design §畫面狀態「無權限」；specs 三個 Scenario；tasks 6.2、7.2、8.1
- **日期**：2026-12-08

其餘技術項由主 session 依常設授權決定：

- T5：讀回時缺適用列、多錯層列、角色認不得，一併整份拒絕（比規格列的兩種嚴）。
- T6：已儲存不可信回 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`。
- T8、T9：降級與儲存同時發生的時間差、SQLite 寫鎖等待 5 秒回 `409`，列為已知限制。
- 規劃審閱的技術決定（主 session 依常設授權，2026-12-08）：三個端點都同時要求 `admin.role_settings.view` 與 `.manage`，讓 Q31 兩格任一壞掉都先回 `403`（兩格對系統管理員固定開、對平台成員固定關，不放寬 PRD）；授權後版本列才消失也回 `403` 並記 WARNING，不回衝突（Q9）；衝突與已儲存不可信兩句只顯示 `409` 回應的 `message`，不進前端語系檔（A8）。
- C3：`ADMIN_ROLE_MATRIX_INVALID` 外層 `message` 依 `api-agent-rules.mdx` A8 隨 `Accept-Language` 本地化（中文「部分權限設定不合法。」、英文 `Some permission settings are invalid.`），畫面不直接顯示，改由 `errors` 組通知；最初定的「固定英文」與 A8 衝突，照既有定案改回。
- U-9：設計系統缺口（Checkbox、角色單選列、content-tabs 按鈕型、頁面規格缺的視圖）不在本次範圍，留給 design-system-setup。

## 已修正（P）

| 編號 | 位置                                  | 問題                                                        | 修正                                                                    |
| :--- | :------------------------------------ | :---------------------------------------------------------- | :---------------------------------------------------------------------- |
| P1   | ui-design §資料來源（約第 133 行）    | operationId 與契約不一致（`getRolePermissionMatrix` 等）    | ui-ux 改為 `getRoleMatrix`、`updateRoleMatrix`、`listRoleMatrixChanges` |
| P2   | ui-design §矩陣格                     | 要求「固定成的值」另外回傳，契約只回 `fixed` 與 `allowed`   | ui-ux 改為依 `allowed` 選固定開或固定關                                 |
| P3   | system-design 第 326、585 行          | 資料庫連不上寫 `503 DATABASE_UNAVAILABLE`，該碼只給健康檢查 | sd 改為 `500 INTERNAL_ERROR`                                            |
| P4   | api-contract、system-design、proposal | 五個拒絕條件用 `422`，違反 A7（Q13）                        | sd 改為 `400`；planner 改 proposal 的 `api-envelope` 項                 |

## 移出本次的驗收標準

| 規格頁 | Scenario 名稱                           | 接手 issue |
| :----- | :-------------------------------------- | :--------- |
| 06-02  | 待啟用的鍵按認不得的鍵拒絕（06-02-S39） | `#781`     |
| 06-02  | 授權要過資源條件（06-02-S42）           | `#763`     |
| 06-02  | 失效的成員身分被拒絕（06-02-S43）       | `#766`     |
| 06-02  | 任務頁面取聯集（06-02-S44）             | `#763`     |
| 06-02  | 工作區只依作用角色（06-02-S45）         | `#780`     |
| 06-02  | 網址參數不能建立身分（06-02-S46）       | `#777`     |

## 交給後續產出

- specs 的 Scenario 名稱沿用 06-02 驗收標準的名稱；S34、S50、S20、S29 依回寫後的規格字面。
- 規格回寫（spec-writing）在獨立分支與 PR 完成並合併後，specs、design、tasks 以合併後的 06-02 為準。
- 拒絕條件回 `400 ADMIN_ROLE_MATRIX_INVALID` 並帶依顯示順序排列的 `errors[]`；`409` 兩種（衝突、已儲存不可信）照 api-contract。
- 改回原值不算變更；待啟用鍵不標示、可編輯；平台層鍵 × 任務角色顯示「—」。
- 不攔離開本頁、不加 `beforeunload`；prototype 的 `beforeunload` 與規格不一致，記入 PR，不改 `design/prototype/`。
- 抽屜：由新到舊、台北時間、一次 20 筆捲動載入；已刪除操作者顯示「已刪除的使用者 #短碼」；讀取失敗沿用「平台暫時沒有回應，請稍後再試。」。
- 已知限制寫進 design：Q10（管理格被改壞）、Q20（無修復端點）、T8、T9。
- tasks 要包含：`pyproject.toml` independence 契約的第一條 `ignore_imports`（Q12）；`api-envelope` 對 `400` 帶 `errors` 的修改（Q13）；`scenario-ledger.json` 六筆 `moved`（Q19）；ops 在 #763、#766、#777、#780、#781 寫入移交清單。
- 移交接手的驗收：06-01-S02、06-02-S74、07-01-S12、07-01-S21（後兩條未登錄 ledger，acceptance-verifier 自行補入覆蓋表）。
- Q8 另開的 #989 不屬本次 change，本次程式不處理被收窄後的個人設定畫面。
