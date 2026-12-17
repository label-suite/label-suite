# Proposal

## Why

規格 03-03 在 2026-12-16（#1092）新增 S336–S342 七條驗收列。對應行為已由 #764（歸檔於 `openspec/changes/archive/2026-12-17-task-settings-edit/`，PR #1113）實作並合併，但 `e2e/`、`frontend/src/`、`backend/tests/` 與 `scenario-ledger.json` 裡沒有任何測試帶這七個 ID，`node scripts/check-scenario-coverage.mjs --offline --page 03-03` 把它們列為 UNMATCHED。驗收列沒有測試標籤，就無法客觀判定這七個行為是否有回歸保護（issue #1114）。

system-analysis 逐列盤點的結果是：S336、S337 既有測試已完整驗證 Then；S338、S339、S340、S342 只驗到一部分；S341 沒有任何測試走完「已存檔名、手動改設定、儲存、檔名仍在」。因此只補標籤不夠，還要補缺的測試。

### 需求來源

- 規格 03-03（`docs/specs/03-task-management/03-task-detail.mdx`）§驗收標準 S336–S342；§調整任務設定 › 設定分頁的區塊導覽與編輯 第 14、20、22 條；§基本資料 第 10、11 條；§標記設定 第 1、6 條；§已確認決議 Q63、Q65、Q66、Q69、Q70
- 規格 07-02（`docs/specs/07-shared/02-workspace-tabs.mdx`）§驗收標準 S85（與 S336 同一行為）
- `scenario-ledger.json`、`scripts/check-scenario-coverage.mjs`、`docs/development/rules/testing-agent-rules.mdx` T1、T3
- 已歸檔 change `2026-12-17-task-settings-edit` 的 `design.md` ledger 表（`partial`／`moved` 做法）
- `AGENTS.md` §Spec delivery progress、Size gate（本 change 共 7 條，在 75 條門檻內）
- issue #1114 驗收條件三項

## What Changes

- **補標籤**：既有測試已完整驗證的列補上 `[03-03-S<n>]`（盤點判定 S336、S337；S337 另可加一條「儲存」按鈕可見的斷言讓「編輯狀態」更直接）。
- **補測試**：判定為部分或無的列，補缺的斷言或測試後再貼標籤。
  - S338：補選擇留在頁面（dismiss）後內容仍在的 e2e。
  - S339：補標記設定儲存「沒有影響確認、沒有呼叫影響檢查」的單元測試與一條 e2e 旅程。
  - S340：只能驗到「存成沒有後再進編輯不自動打開、不預填」；驗證範圍待決（見下）。
  - S341：補 e2e（已存檔名、手動改一個欄位、儲存、檢視仍是原檔名）與後端整合測試鎖住 `configFileName: null` 沿用存著的檔名。
  - S342：補標記設定檢視在兩種輸出類型下只有含必填欄位那一列有 `*` 的單元測試與 e2e。
- **登記例外**：仍無法完整驗證的列，在 `scenario-ledger.json` 登記 `partial`／`moved` 與 issue 編號，沿用 #764 的做法；是否需要、登記哪幾列，待決。
- **進度格**：03-03 模組索引（`docs/specs/03-task-management/index.mdx`）「實作進度」格補上這七條，由 `ops` 在同一 PR 依 AGENTS.md §Spec delivery progress 更新。

不改變任何產品行為、端點、資料表或畫面。若補測試時發現行為與規格 Then 不符，依「故障照樣停下」處理，另開 issue，不在本 change 內修。

### 待決問題（尚未決定，交 clarification）

以下沿用 system-analysis 與 ui-design 的編號，本 proposal 不替維護者決定：

1. S340 驗到什麼程度：(a) 只驗「不自動打開、不預填」並登記 `partial` → #737；(b) 等 #737，登記 `moved` 且不貼標籤；(c) 認定實作缺漏另開 Bug（Then 的「開關是關的」在現行畫面不可觀察，實作是整區不出現）。
2. 「完整驗證」的門檻：S338、S339 補測試後以新測試為準貼標籤，還是只補標籤並登記 `partial`；原生 `beforeunload` 對話框沒有可斷言的文案，只能驗觸發次數與 dismiss 後的欄位值，這樣算不算完整。
3. S336 與 07-02-S85 由同一條 e2e 驗證：同一測試帶兩個標籤，或分成兩條獨立測試並在 ledger 記 `owner`。
4. S341 的補測試放哪一層：只補 e2e，或加 `backend/tests/integration/task/` 的整合測試（涉及 `backend-developer` 與雙資料庫驗證）。
5. S342 的 e2e 需要「一種輸出類型含必填欄位、另一種不含」的任務；現有 e2e helper 能否建出，不足時是否擴充 helper 或只靠單元測試。
6. 規格 03-03 §業務流程沒有設定分頁編輯、離開、儲存的流程；是否另開 `spec-writing` 補回（不影響本 change）。
7. 進度格對仍為「部分」的列怎麼寫（「已驗」或「部分，待 #737」）。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

無。這七列的行為要求已寫在既有的 `task-settings` capability（`openspec/specs/task-settings/spec.md`，例如「一次只編一個區塊且有未儲存變更時先在頁內問」「儲存標記設定以存著的選擇檢查整份設定並保留設定檔檔名」「標記設定的檢視固定兩列加每個輸出類型一列」），本 change 不改任何 Requirement 的內容，只補測試證據，因此不產生 delta spec。若 clarification 認定要在該 capability 補寫 Scenario（例如 S340 的驗證範圍），再改列為 `task-settings` 的 Modified Capability；否則 `.openspec.yaml` 須設 `skip_specs: true`。

## Impact

- 測試檔：`e2e/task-management/task-settings-edit.spec.ts`、`e2e/task-management/task-settings.spec.ts`、必要時 `e2e/shared/task-settings.ts`；`frontend/src/features/task-management/task-detail/settings/` 下的 `*.test.ts(x)`；可能新增 `backend/tests/integration/task/` 的整合測試（待問題 4）。
- `scenario-ledger.json`：視待決問題 1、2 新增 `partial`／`moved` 項目。
- 文件：`docs/specs/03-task-management/index.mdx` 實作進度格（`ops`）。
- 不影響：產品程式、API 端點與 `openapi.json`、資料表與 migration、畫面與路由、常駐文件、`docs/specs/` 需求、`design/prototype/`、`design/system/tokens/`。無 BREAKING。
- 風險：補測試若發現行為與 Then 不符，會停下並另開 issue。
