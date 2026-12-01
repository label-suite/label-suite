# developer-note-guides Specification

## Purpose

開發者可在 NoteCraft 的技術文件中直接選擇情境，沿著圖解查找啟動步驟、變更產物與應用程式的程式入口，並理解任務設定和授權規則如何影響結果。

## Requirements

### Requirement: 本機開發路徑比較

本機開發筆記 SHALL 提供 Compose Lite、Compose 正式層、前後端分開啟動的可切換比較，包含資料庫、入口、migration、初始管理員、背景服務與每日工作。來源為本機開發 §選一種跑法及各模式說明。

#### Scenario: 切換三種本機跑法

- **WHEN** 讀者依序選擇三種跑法
- **THEN** 分別看見 SQLite、PostgreSQL 與預設本機 SQLite 的差異，Compose 兩層顯示 scheduler 自動觸發，分開啟動顯示可手動觸發與接入真佇列的選項

### Requirement: 開發流程逐步走查

OpenSpec 流程筆記 SHALL 支援從 Issue、Ready、認領、規劃、實作、審查、驗收到歸檔及合併的走查，並顯示階段角色、產物和分支。來源為 `AGENTS.md` §Project Board and Dispatch、§SDD Workflow，以及 OpenSpec 筆記 §流程。

#### Scenario: 瀏覽規劃分支與合併前順序

- **WHEN** 讀者沿著各階段前進並返回前一階段
- **THEN** 看見系統設計與介面設計可並行，待維護者決定的 Q 暫停、明確缺陷 P 交回修正，並看到驗收通過後先歸檔再合併

### Requirement: 前端路由到 API 的追蹤

前端路由與骨架筆記 SHALL 讓讀者選擇已落地的路由，查看頁面、功能元件、生成的用戶端、HTTP 邊界、端點和對應測試，並能前往現有後端請求管線。來源為前端路由與骨架 §路由、§前端骨架及後端模組與基礎建設 §請求管線。

#### Scenario: 切換實際路由並追到端點

- **WHEN** 讀者切換不同路由並選擇流程節點
- **THEN** 所選路由的程式位置、角色與對應測試更新，且後端請求管線連結可開啟

### Requirement: 任務設定與產物對照

技術架構筆記 SHALL 對照有效的任務設定、標記控制項、輸出及分析指標，並顯示複合輸出的先後依賴。來源為技術架構 §任務設定與 ADR-006 D1、D2。

#### Scenario: 查看有先後依賴的複合輸出

- **WHEN** 讀者從單一輸出切換為實體辨識加關係識別
- **THEN** 看見關係輸出依賴已完成的實體輸出，兩種輸出的資料形狀與各自的指標可分別辨識

### Requirement: API 變更影響走查

API 契約日常流程筆記 SHALL 比較新增端點、修改回應欄位、修改 `operationId` 各自影響的契約產物、前端引用與 CI 檢查。來源為 API 契約日常流程 §改了 API 之後、§operationId 改名、§CI 的漂移檢查失敗。

#### Scenario: 比較欄位變更與 operationId 改名

- **WHEN** 讀者在欄位變更與 `operationId` 改名情境之間切換
- **THEN** 看見兩種情境共用契約重產步驟，以及欄位型別影響和前端符號引用影響的差異

### Requirement: 授權與答案隔離走查

授權與答案隔離規範筆記 SHALL 用合成情境呈現四段授權，以及允許、拒絕、隱藏存在和回應欄位遮蔽的差異。圖解載入的內容不得包含測試集原始答案或識別資訊。來源為授權與答案隔離規範 S3–S6、ADR-006 D4、規格 07-03 §兩種畫面的分工及 `AGENTS.md` Hard Rule 6。

#### Scenario: 比較拒絕、隱藏與欄位遮蔽

- **WHEN** 讀者切換至合成的無權限、禁止知道資源存在及允許部分欄位的情境
- **THEN** 圖解指出各情境對應的授權階段，分別展示拒絕、找不到及概念性的後端欄位遮蔽結果

#### Scenario: 讀者看見答案隔離邊界

- **WHEN** 讀者開啟圖解或走到回應出口
- **THEN** 讀者可辨認受控儲存、worker 與回應端的邊界，且頁面與圖解資產均無測試集原始答案或識別資訊

### Requirement: 文件圖解的放大檢視可直接關閉

共用放大檢視 SHALL 讓讀者在 390 px 與 1440 px 寬度看見完整的關閉及 PNG 匯出按鈕，並可點擊關閉或以 Escape 回到筆記。來源為 [Issue #870](https://github.com/label-suite/label-suite/issues/870)。

#### Scenario: 在 390 px 視窗點擊關閉

- **WHEN** 讀者在 390 px 寬的視窗開啟文件圖解的放大檢視
- **THEN** 關閉及 PNG 匯出按鈕完整位於視窗內，點擊關閉按鈕後覆蓋層消失，圖解回到筆記內

#### Scenario: 在桌面視窗點擊關閉

- **WHEN** 讀者在 1440 px 寬的視窗開啟文件圖解的放大檢視
- **THEN** 可見檔名、拖曳與縮放提示、PNG 匯出及關閉按鈕，點擊關閉按鈕後圖解回到筆記內

#### Scenario: 在兩種視窗以 Escape 關閉

- **WHEN** 讀者在 390 px 或 1440 px 寬的視窗開啟放大檢視後按 Escape
- **THEN** 覆蓋層消失，圖解回到筆記內
