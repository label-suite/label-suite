# Clarification

## 檢查範圍

關卡模式：檢查 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md` 五份；specs、design、tasks 尚未產生，相關檢查項標「後續產物」。本 change 為工具類，需求依據是 issue #820、#813 的 spike 結論與維護者 2026-11-28 裁定；技術追溯列 testing-agent-rules T1、T3 與 ADR-007 D1。

## 檢查結論

| 面向             | 結論                                                                                                                                 | 問題數 |
| :--------------- | :----------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 已決議（Q1–Q14）：`sa` 的 14 題全數定案；Q1、Q12 由維護者 2026-11-29 裁定，其餘依授權採用建議                                        | 14     |
| API Contract     | 通過：本次無 API 變更；GitHub issue 查詢屬 CI 工具，不屬本專案 API                                                                   | 0      |
| 邏輯一致性       | 已決議（Q9、Q10）：sa 與 sd 對報告放哪個 job 不同，採 sd 的獨立 job                                                                  | 1      |
| 可行性           | 通過：`check-specs`、`check-flows` 改依表頭找欄；只增不重排靠 `fetch-depth: 2` 與 `--base HEAD^1`                                    | 0      |
| 邊界情況         | 通過：新舊表頭並存、序號超過 99、迴圈與參數化測試、查不到 issue 狀態（無法判斷）都有處理                                             | 0      |
| 跨功能影響       | 已決議（Q11）：clarify、acceptance、ops 的移交流程要加寫 ledger；`ci-quality-gates` 需 MODIFIED delta 放行報告 job 的 `issues: read` | 1      |
| 可測試性         | 通過：檢查器與兩支既有檢查各有回歸測試，不連網路（後續產物）                                                                         | 0      |
| 規格範圍         | 已決議（Q12）：01-01 只加 ID 欄並回填號碼，條文一字不改，維護者確認在授權內；不改 `00-prd.mdx`、`design/prototype/`                  | 1      |
| 任務設定驅動     | 不適用：不碰任務類型或產品程式行為                                                                                                   | 0      |
| 測試集答案不外露 | 不適用：只改規格表格式、測試標題與 CI 工具，不碰任何回應內容                                                                         | 0      |

## 決議（Q）

Q1、Q12 由維護者 2026-11-29 以問答裁定；其餘 12 題為技術預設，依維護者 2026-11-25 授權（2026-11-27 再確認）採用主 session 建議並留痕，維護者可事後推翻。

### Q1. 本 change 的範圍與 #820 的追蹤方式

- **來源**：`system-analysis.md` 待決問題 1；`proposal.md` §待決問題 1
- **問題**：第二批推出與「是否改成擋 CI」都要等 01-01 試跑結果，放不進同一張 PR
- **決議**：本 change 只做 01-01 試跑、檢查器、ledger、`check-specs`／`check-flows` 的 ID 欄支援與只增不重排檢查、CI 接線、`spec-writing` 範本與 writing-guide、`testing-agent-rules.mdx` T3 與附錄、移交流程文件；PR 寫 `Refs #820`，不關單；#820 留著承接第二批與擋 CI 的決定
- **理由**：一張 PR 一個目的；第二批只是另一頁加欄與標測試，不必再改腳本
- **裁定者**：維護者
- **日期**：2026-11-29

### Q2. 試跑基準

- **決議**：採現況 01-01 共 51 條：涵蓋 50、部分 0、豁免 1（S46，移交 #726）；合併時更新 #820 本文的基準數字
- **理由**：spike 的 46／4／1 已過時，#723、#724 已補測試
- **日期**：2026-11-29（採用主 session 建議）

### Q3. 序號位數

- **決議**：`NN-NN-S<n>`，至少兩位、超過 99 自然進位；頁內以數值判斷重複（`S07` 與 `S007` 同號），`S00` 不合法
- **日期**：2026-11-29（採用主 session 建議）

### Q4. 只增不重排怎麼驗

- **決議**：照 sd 的 A0–A3：新頁一開始就帶 ID 欄；新號大於該頁發過的最高號（含 §變更紀錄 提到的號）；消失的號要寫進 §變更紀錄；名稱不變的 Scenario 不換號。CI 的 `specs` job 用 `fetch-depth: 2` 與 `--base HEAD^1`；沒給 `--base` 時明確印出「未檢查只增不重排」
- **日期**：2026-11-29（採用主 session 建議）

### Q5. 新舊表頭並存

- **決議**：兩種表頭都接受；有 ID 欄的頁每列都要有 ID；`spec-writing` 範本與 writing-guide 本次改成五欄，新頁一開始就帶 ID（由 A0 守住）；既有頁只在所屬推出批次才補
- **日期**：2026-11-29（採用主 session 建議）

### Q6. 補充層的測試要不要標 ID

- **決議**：只有完整驗證該條 Then 的測試標 ID；多層都完整驗證時都標，ledger 以 `owner` 記主責層
- **日期**：2026-11-29（採用主 session 建議）

### Q7. 前綴寫法與檢查器搜尋範圍

- **決議**：照 sd 細化版：`[NN-NN-Sn]` 緊接在字串開頭引號後、可並列 `[a][b]`；迴圈每次驗同一條時 ID 寫在標題字面部分，每次驗不同條時 ID 以字面值放進迭代資料列；pytest 參數化把全部 ID 並列在函式 docstring 開頭；ID 不得以運算組出；檢查器只搜 T1 的四個測試位置
- **日期**：2026-11-29（採用主 session 建議）

### Q8. ledger 位置與格式

- **決議**：repo 根目錄 `scenario-ledger.json`，欄位 `id`、`note`（必填）、`owner`（`unit`／`integration`／`e2e`）、`status`（`moved`／`partial`）與 `issue`（有 `status` 時必填）；未知欄位、重複 ID、型別錯誤算輸入壞掉
- **日期**：2026-11-29（採用主 session 建議）

### Q9、Q10. 報告在哪裡跑、權限與失敗條件

- **決議**：採 sd 版：報告放新的 `scenario-coverage` job（常駐、非必要檢查，直到維護者決定擋 CI），只有這個 job 宣告 `issues: read`，只在報告那一步提供內建 token，不用 secret；`specs` job 跑「只驗輸入」，讓輸入壞掉在必要 job 失敗；涵蓋上的發現一律以 0 結束，輸入壞掉以 2 結束；查不到 issue 狀態報「無法判斷」，不當豁免有效；回歸測試不連網路；本次不進 pre-commit
- **理由**：讀 issue 的權限只給需要的 job，比放進 `specs` job 窄
- **日期**：2026-11-29（採用主 session 建議）

### Q11. 移交時寫 ledger 的流程修改

- **決議**：本次就改 clarify skill、clarification 範本、`openspec/config.yaml` 的相關規則、`acceptance-verifier`、`ops`：移交驗收時，若該頁已有 ID 欄，在 ledger 寫一筆；補上測試的那張單移除那一筆
- **日期**：2026-11-29（採用主 session 建議）

### Q12. 01-01 加 ID 欄的授權與寫法

- **決議**：屬 #813 裁定第 2 項已授權的格式變更：只加 ID 欄並回填 S01–S51，Given／When／Then 一字不改；依 writing-guide 不加變更標示、保留既有徽章、更新 `updatedAt`、§變更紀錄 記一列「無新決議」；由 `technical-writer` 依 `spec-writing` 執行
- **裁定者**：維護者
- **日期**：2026-11-29

### Q13. spec delta 來源與覆蓋表要不要改用 ID

- **決議**：本次不改，維持用 Scenario 名稱
- **日期**：2026-11-29（採用主 session 建議）

### Q14. Scenario ID 流程寫回哪裡

- **決議**：主責層與前綴文法寫進 `testing-agent-rules.mdx` T3 與附錄；ID 編號規則寫進 `spec-writing` 的 writing-guide；不寫進 `docs/specs/` 的需求
- **日期**：2026-11-29（採用主 session 建議）

### Q15. Vitest 元件測試要不要標 ID（實作期補充）

- **來源**：tasks 7.1 實作時 `frontend-developer` 回報，`login-view.test.tsx` 有約 20 個測試在元件層看起來完整驗證了 Then，與 sa §現況盤點 把 Vitest 整欄列為補充不一致
- **決議**：照 sa：本試跑 Vitest 一律不標 ID；01-01 的主責層是 pytest 與 Playwright，Vitest 元件測試以假的網路回應驗畫面，不算端到端完整驗證 Then；ledger 維持約 6 筆 `owner` 加 1 筆豁免。日後某條只有 Vitest 涵蓋時再標
- **理由**：維持 #813 裁定的「薄 ledger」；照 (b) 會多約 20 筆 `owner`，等於把 Vitest 補充層全數列管
- **日期**：2026-11-29（採用主 session 建議）

## 已修正（P）

| 編號 | 位置                | 問題                                    | 修正                                 |
| :--- | :------------------ | :-------------------------------------- | :----------------------------------- |
| P1   | issue #820 附錄行號 | 寫「約第 256、323 行」，實際為 257、324 | 實作時以檔案實際位置為準，issue 不改 |

## 移出本次的驗收標準

無（本 change 不實作任何規格頁的產品行為）。

## 交給後續產出

- specs：新增 `scenario-coverage` capability（ID 欄驗證、只增不重排 A0–A3、前綴文法、ledger、檢查器報告與結束碼）；`ci-quality-gates` MODIFIED「CI 檢查只有讀取權限且不使用 secret」，寫明報告 job 為唯一 `issues: read` 例外；其餘既有 Requirement 照 proposal 的「不改」段
- 來源行寫 issue #820、#813 裁定與規則條號，不寫 clarification 題號
- design：照 sd 設計與 Q1–Q14；寫明第二批與擋 CI 留在 #820
- tasks：
  - `[@technical-writer]`：01-01 加 ID 欄（Q12，依 `spec-writing`）、`spec-writing` 範本與 writing-guide、`testing-agent-rules.mdx` T3 與附錄（附錄採用前重新查證 trendlink-portal，附 sha 與日期）、移交流程文件（Q11）
  - 腳本與 CI 的實作與回歸測試；三層測試回填 01-01 的 ID（含 `backend/`、`frontend/`、`e2e/` 的測試標題）、`scenario-ledger.json` 初版（約 6 筆 `owner`、1 筆豁免）
  - 驗證：`node --test scripts/tests/`、`pnpm check:specs`（含 `--base`）、`check-flows`、新檢查器在 01-01 印出 50／0／1、三層測試全過、CI 三步 semgrep；不跑本機 NoteCraft build
- PR 寫 `Refs #820`，不寫 `Closes`；合併後 #820 卡片不移 Done，留檢查點說明剩下的第二批與擋 CI 決定
- 不寫 `password:`／`token:`／`secret:` 加字串字面值的形狀，不用 `nosemgrep`
