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

決議依 `clarification.md` Q1–Q5 與 P2，沒有待決問題。

- **補標籤**：既有測試已完整驗證的列補上 `[03-03-S<n>]`。S336 與 07-02-S85 共用同一條 e2e，標籤連寫 `"[07-02-S85][03-03-S336] …"`（P2，不需要 ledger 項目）；S337 補標籤並加一條「儲存」按鈕可見的斷言。
- **補測試後再貼標籤**（Q2）：S338、S339、S341、S342 把 Then 的每個子句補上斷言才貼標籤。
  - S338：e2e 補選擇留在頁面（dismiss）後欄位值仍在、「儲存」仍可見的斷言。
  - S339：單元測試斷言 `impact.requests()` 為 0 且沒有 `alertdialog`；e2e 補一條「改標籤 → 套用 → 儲存 → 直接回檢視」旅程。
  - S341（Q3，兩層都標）：後端不新增測試，把既有整合測試 `test_the_file_name_keeps_its_last_segment_and_null_keeps_it`（已鎖住 `configFileName: null` 保留已存檔名）的 docstring 改為以 `[03-03-S341] ` 開頭；e2e 旅程以 `storeConfigFileName` 存好檔名、手動改一個欄位、儲存後檢視仍是原檔名。兩處都標 `[03-03-S341]`，ledger 以 `owner: "e2e"` 指定 e2e 那一處。
  - S342（Q4）：單元測試在 `label-settings-view.test.tsx` 以兩種輸出類型（一含必填、一不含）斷言只有前者有 `*`；e2e 以既有 helper 寫入含 `required: true` 欄位的標記設定，不夠用時只擴充 `e2e/shared/`。e2e 建不出來就停下回報，不改成 `partial`。
- **S340 只驗得到的一半**（Q1）：存成「沒有」後再進編輯，不會自動打開也不預填。`scenario-ledger.json` 登記 `03-03-S340` 為 `partial`，`issue: 737`，note 寫明「資料看起來像對話串」的偵測與開關呈現由 #737 驗。不另開 Bug。
- **進度格**（Q5）：03-03 模組索引（`docs/specs/03-task-management/index.mdx`）「實作進度」格由 `ops` 在同一 PR 依 `.claude/agents/ops.md` §規格實作進度 更新；S340 算「部分」，`acceptance.md` 覆蓋表寫明接手的是 #737，`ops` 在 #737 本文補「從 #1114 移交的驗收」清單。

不改變任何產品行為、端點、資料表或畫面。若補測試時發現行為與規格 Then 不符，停下來回報，另開 issue，不在本 change 內修。

另記（不在本次範圍）：規格 03-03 §業務流程 缺「設定分頁編輯、儲存、離開」流程，補流程要改 `docs/specs/`，寫進 PR 的「待維護者確認」。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

無。這七列的行為要求已寫在既有的 `task-settings` capability（`openspec/specs/task-settings/spec.md`），本 change 不改任何 Requirement，只補測試證據，因此 `.openspec.yaml` 設 `skip_specs: true`，不產生 delta spec（clarification P1）。

## Impact

- 測試檔：`e2e/task-management/task-settings-edit.spec.ts`、`e2e/task-management/task-settings.spec.ts`、必要時 `e2e/shared/task-settings.ts`；`frontend/src/features/task-management/task-detail/settings/` 下的 `*.test.ts(x)`；`backend/tests/integration/task/test_task_label_config_update.py` 既有測試只改 docstring 貼 `[03-03-S341]`（不新增測試）。
- `scenario-ledger.json`：新增 `03-03-S339`、`03-03-S341`、`03-03-S342`（皆 `owner: e2e`）與 `03-03-S340`（`partial`，#737）。
- 文件：`docs/specs/03-task-management/index.mdx` 實作進度格（`ops`）。
- 不影響：產品程式、API 端點與 `openapi.json`、資料表與 migration、畫面與路由、常駐文件、`docs/specs/` 需求、`design/prototype/`、`design/system/tokens/`。無 BREAKING。
- 風險：補測試若發現行為與 Then 不符，會停下並另開 issue。
