# Clarification

## 檢查範圍

關卡模式：`system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md`。`specs/`、`design.md`、`tasks.md` 尚未產生，相關檢查項標「後續產物」。

對照基準：`AGENTS.md`（Size gate「Shared infrastructure first」、Dependencies、Hard Rule 5、6）、issue #857、ADR-003（D7、D8、D15）、ADR-008（D2、D4、D7、D9、D10）、`backend-agent-rules.mdx` B9、B10、B12、B13、`docs/development/architecture.mdx`（§容器視圖、§待決、§決策紀錄）、規格 01-05 第 6 條與 S39～S44（第一個用到的功能，#726）。`architecture.mdx` §待決 兩列與本 change 無關。

## 檢查結論

| 面向             | 結論                                                                                                  | 問題數 |
| :--------------- | :---------------------------------------------------------------------------------------------------- | :----- |
| 規格完整性       | 通過：issue 五個驗收條件都有對應；規格 01-05 S44「最多多留一天」由 Q2 的補觸發保證                    | 0      |
| API Contract     | 通過：無 HTTP 變更；命令列、設定、log 行與容器健康檢查四種介面已定義                                  | 0      |
| 邏輯一致性       | 通過（Q1～Q4 決議後）；需求矛盾 C1～C3 已收斂                                                         | 0      |
| 可行性           | 通過：sd 已在 Celery 5.7.0 確認 `nowfun` 可接假時鐘，beat 狀態檔路徑與 volume 已設計                  | 0      |
| 邊界情況         | 通過：停機補觸發、行程內執行、設定值不合法、名稱不合法都有定義                                        | 0      |
| 跨功能影響       | 通過：容器數六改七、B9 例外、ADR-008 D11、roadmap 同步都列入 Impact                                   | 0      |
| 可測試性         | 通過：單元層假時鐘逐次 tick；CI `compose` 以 `run_daily_jobs` 觸發一次並查 worker log                 | 0      |
| 規格範圍         | 通過：不含任何清除邏輯、不動 ADR-008 D9 備份；資料表字典 §待決 見 Q5                                  | 0      |
| 任務設定驅動     | 通過：不碰任務類型（Hard Rule 5 不適用）                                                              | 0      |
| 測試集答案不外露 | 通過：新增 import 契約讓排程在 import 圖上到不了業務模組；排程容器不拿資料庫設定與祕密（Hard Rule 6） | 0      |

## 決議（Q）

Q1～Q4、Q6 由維護者 2026-11-30 在對話中以問答拍板。Q5 與技術題 T1～T9 屬技術取捨，依維護者 2026-11-25 起「技術決策照主 session 建議、留痕」的授權採用，日期同為 2026-11-30。

### Q1. 觸發者放哪裡

- **來源**：`system-analysis.md` 待決 #1；需求矛盾 C3
- **決議**：獨立的 `scheduler` 服務，兩層 Compose 各一個，是每個部署的第七個容器；ADR-008 新增 D11 記下這個決定；`architecture.mdx` §容器視圖 由六個改為七個並重生互動圖
- **理由**：一個部署只有一個 beat，worker 擴充時不會重複觸發
- **已回修**：`system-design.md` §Compose、§裁定紀錄；`proposal.md`
- **日期**：2026-11-30（維護者拍板）

### Q2. 停機跨過觸發時刻要不要補觸發

- **來源**：`system-analysis.md` 待決 #3；規格 01-05 第 6 條、S44
- **決議**：以 Celery beat 的持久化狀態檔補觸發一次，不論錯過幾天；`beat_cron_starting_deadline` 維持 `None`
- **理由**：讓 #726 的「最多多留一天」能完整驗證，又不必新增資料表
- **已回修**：`system-design.md`；`proposal.md`
- **日期**：2026-11-30（維護者拍板）

### Q3. 沒有觸發者時怎麼表現

- **來源**：`system-analysis.md` 待決 #4；需求矛盾 C1；B10
- **決議**：背景工作在行程內執行時（本機開發、e2e），啟動寫一行 `WARNING` 說明每日工作不會自動觸發，並提供 `run_daily_jobs` 指令手動執行；B10 的降級做法由此確認。C1 確認：issue 說的「Lite 層」指 Lite 那份 Compose，它有 Redis 與 worker，照常每日觸發
- **已回修**：`system-design.md`、`api-contract.md` §命令列；`proposal.md`
- **日期**：2026-11-30（維護者拍板）

### Q4. 每次執行要不要留紀錄、失敗怎麼讓部署者知道

- **來源**：`system-analysis.md` 待決 #5、#15；B9
- **決議**：只留固定欄位的 log，加上每天一行 `daily_heartbeat`；B9 補一條比照寄信 task 的例外；容器健康檢查只代表 beat 活著，不反映工作成敗，API `/health` 不變
- **理由**：不新增資料表；讓健康檢查反映工作成敗等於開始做監控，超出本期範圍
- **已回修**：`system-design.md`（執行紀錄表標為未採用）、`api-contract.md` §log 行；`proposal.md`
- **日期**：2026-11-30（維護者拍板）

### Q5. 資料表字典 §待決 第 1、4、5 列

- **來源**：`proposal.md` §待決問題；`system-analysis.md` 待決 #11
- **決議**：本 change 只改那三列裡「目前沒有每日排程」這類已不成立的前提文字；三列的決定本身（延續憑證、註冊申請、重設申請的全域清除）不動，留給 #726
- **理由**：前提在本 change 合併後就不成立，留著是錯的現況描述；決定本身屬於清除邏輯，不在本 change 範圍
- **日期**：2026-11-30（依授權採用建議）

### Q6. PRD 簡報的容器數標題

- **來源**：design-reviewer 第一輪（`.notecraft/components/00-prd.deck.tsx` 引用 `ArchitectureContainerView`，標題寫死「六個容器」）
- **決議**：本 PR 一併把簡報元件那一行標題改為「七個容器」；不動 `docs/specs/00-prd.mdx` 正文
- **理由**：容器圖改為七個後，簡報的圖與標題要一致
- **已回修**：`tasks.md` 3.3
- **日期**：2026-11-30（維護者拍板）

### 技術題 T1～T9

依授權採用 sd 建議，2026-11-30：預設觸發時刻 `18:00` UTC（台灣時間 02:00）；每日工作走 `default` 佇列，單支 soft 270／hard 300 秒，配合 worker 330 秒停機寬限，不設 `expires`；防重複觸發靠「一個部署只有一個 beat」加工作冪等，不另做 Redis 鎖；worker 的同步資料庫 session 留給 #726；備份不經每日排程（ADR-008 D9 不在範圍）；業務流程由 `backend-modules.mdx` 的常駐說明承接，不補進 `docs/specs/`；roadmap 同步在本 change 的 PR（§排序依據 第 7 條的例子加「每日排程」、§決策紀錄 一列）。

## 已修正（P）

| 編號 | 位置                                  | 問題                                 | 修正                                                 |
| :--- | :------------------------------------ | :----------------------------------- | :--------------------------------------------------- |
| P1   | `system-design.md`、`api-contract.md` | 決議前保留多種寫法與「若選 (x)」措辭 | sd 已依 Q1～Q4 改成單一定案設計（commit `a4993d01`） |

## 交給後續產出

- specs：新增 `daily-scheduler`；修改 `container-runtime`、`runtime-config`、`backend-code-boundaries`、`ci-quality-gates`、`server-logging`（依 `proposal.md` §Capabilities）
- design：記錄 Q1～Q5 與 T1～T9；假時鐘測試做法；`app/scheduler/` 不是 B12 入口但列進三條入口契約的檢查來源
- tasks：後端程式與測試、Compose 與 Dockerfile、CI `compose` job、常駐文件（`backend-modules.mdx` 由 `[@backend-developer]`；ADR-008 D11、B9 例外、`architecture.mdx`、`local-development.mdx`、`.env.example`、資料表字典前提文字、roadmap 由 `[@technical-writer]`）
- acceptance：以 `run_daily_jobs` 與假時鐘測試證明觸發；Compose 兩層 `scheduler` 健康；記錄「健康檢查不代表工作成功」

## 移出本次的驗收標準

無。本 change 不實作任何規格頁的驗收條目；規格 01-05 S39～S44 仍由 #726 實作與驗收。
