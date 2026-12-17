# Design

## Context

本 change（#1114）不改任何產品程式：行為已由 #764 實作，這裡只補 03-03-S336–S342 的測試標籤與缺的測試。沒有新端點、資料表、畫面（`system-design.md`、`api-contract.md`、`ui-design.md` 皆為「無變更」）。標籤格式與掃描位置依 `scripts/check-scenario-coverage.mjs`：標籤寫在測試名稱字串（Python 為 docstring）開頭，可連寫；同一 ID 出現在兩處時 `scenario-ledger.json` 要以 `owner` 指定一處。逐列盤點見 `system-analysis.md` §逐列盤點，決議見 `clarification.md`。

## Goals / Non-Goals

**Goals:**

- `node scripts/check-scenario-coverage.mjs --offline --page 03-03` 不再把 S336–S342 列為 UNMATCHED。
- Then 的每個子句都有斷言後才貼標籤；唯一例外 S340 登記 `partial`（#737）。

**Non-Goals:**

- 任何產品程式、`openapi.json`、migration、常駐文件、`docs/specs/`、`design/prototype/`、`design/system/tokens/` 的變更。
- 補寫規格 03-03 §業務流程（寫進 PR「待維護者確認」）。
- 補測試時若發現行為與 Then 不符，不在本 change 修，停下回報。

## Decisions

### D1. S340 只驗得到的一半，登記 `partial`（Q1）

存成「沒有」後再進編輯，不自動打開、不預填。現有 e2e `[03-03-S100]`（`e2e/task-management/task-settings-edit.spec.ts:310`）已走這條路，名稱改連寫 `[03-03-S100][03-03-S340]`，並補斷言「進編輯後沒有預填的對應欄位」。ledger 登記 `03-03-S340` `status: partial`、`issue: 737`；note 寫明「資料看起來像對話串」的偵測與開關呈現由 #737 驗。替代方案「等 #737 登記 `moved`」與「視為實作缺漏另開 Bug」被 Q1 否決（與 #764 對 S99 的處理一致）。

### D2. 部分覆蓋的列先補斷言再貼標籤（Q2）

S338、S339、S341、S342 補到 Then 每個子句有斷言才貼標籤；`partial` 只用在前提屬於別張 issue（S340）。

### D3. S341 兩層都補，ledger 以 `owner: e2e` 指定（Q3）

編輯起點前端一律送 `configFileName: null`，保留完全靠後端（`system-design.md` §S341；`api-contract.md` §測試要鎖住的既有契約）。後端不新增測試：`backend/tests/integration/task/test_task_label_config_update.py` 既有的 `test_the_file_name_keeps_its_last_segment_and_null_keeps_it` 已先存 `configs/labels.yaml`、再送 `null`，並以讀取端點比對檔名仍為 `labels.yaml`，所以只把它的 docstring 改成以 `"""[03-03-S341] ` 開頭（掃描器的 TAG_RE 要求標籤緊接在開頭引號之後），原有的 `Scenarios: …` 文字接在標籤後。e2e 在 `task-settings-edit.spec.ts` 的標記設定編輯群組加一條旅程。兩處都標 `[03-03-S341]`，主要證據放 e2e，ledger `owner: "e2e"`。

### D4. S342 單元與 e2e 兩層都補（Q4）

單元在 `label-settings-view.test.tsx` 用兩種輸出類型（一含必填、一不含）斷言只有前者那一列有 `*`；e2e 在 `task-settings.spec.ts` 的標記設定檢視群組，用既有 helper（`createConfiguredTask`、`e2e/shared/task-settings.ts`）建出含 `required: true` 欄位的標記設定。helper 不夠用時只能擴充 `e2e/shared/` 的寫設定函式，不得改產品程式。e2e 確實建不出來就停下回報，不改登記 `partial`。

### D5. S336 與 07-02-S85 共用一條 e2e（P2）

名稱連寫 `"[07-02-S85][03-03-S336] …"`，不需要 ledger 項目。S337 補標籤並加「儲存」按鈕可見斷言；S338 的 e2e 補 dismiss 分支。

### D6. 03-03 進度格交給 `ops`（Q5）

照 `.claude/agents/ops.md` §規格實作進度更新 03-03 數字；S340 算「部分」，`acceptance.md` 覆蓋表寫明接手 #737，`ops` 在 #737 本文補「從 #1114 移交的驗收」。

### 逐列測試計畫

| ID   | 目標檔案                                                                                                            | 層   | 要加的斷言／標籤                                                                                                                                                                                  |
| :--- | :------------------------------------------------------------------------------------------------------------------ | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| S336 | `e2e/task-management/task-settings-edit.spec.ts`（:228 既有測試）                                                   | e2e  | 名稱改 `[07-02-S85][03-03-S336]`；斷言不變（對話框、取消後頁籤與名稱仍在）                                                                                                                        |
| S337 | `e2e/task-management/task-settings-edit.spec.ts`（:198）                                                            | e2e  | 標 `[03-03-S337]`；切回後加「儲存」按鈕可見                                                                                                                                                       |
| S338 | `e2e/task-management/task-settings-edit.spec.ts`（:212）                                                            | e2e  | 標 `[03-03-S338]`；新增 dismiss 變體的對話框處理（不改既有 `answerUnload`，:93），新增 dismiss 分支：`beforeunload` 選留在頁面後名稱欄位仍是改過的值、「儲存」可見                                |
| S339 | `frontend/src/features/task-management/task-detail/settings/label-settings/label-settings-section.test.tsx`（:102） | 單元 | 標 `[03-03-S339]`；從 `settings-fixtures.test-helper.ts` 匯入 `impactHandler`，`server.use(write.handler, impact.handler)`；斷言 `impact.requests()` 長度 0、`queryByRole("alertdialog")` 為 null |
| S339 | `e2e/task-management/task-settings-edit.spec.ts`（標記設定編輯群組）                                                | e2e  | 新旅程：改標籤 → 套用 → 儲存 → 直接回檢視；無 `alertdialog`、通知「標記設定已更新」；名稱開頭標 `[03-03-S339]`（與單元同 ID，ledger 補 `owner`）                                                  |
| S340 | `e2e/task-management/task-settings-edit.spec.ts`（:310）                                                            | e2e  | 名稱連寫 `[03-03-S100][03-03-S340]`；補斷言：進編輯後 `dialogue-fields-block` 不存在（count 0），且 `dialogue-fields-toggle` 不存在，即沒有開關也沒有預填對應                                     |
| S341 | `backend/tests/integration/task/test_task_label_config_update.py`（:47 既有測試）                                   | 整合 | 不新增測試；docstring 改為以 `[03-03-S341] ` 開頭（斷言不變：送 `null` 後讀取端點的 `configFileName` 仍為已存檔名）                                                                               |
| S341 | `e2e/task-management/task-settings-edit.spec.ts`                                                                    | e2e  | 新旅程：`storeConfigFileName` 存 `labels.yaml` → 改一個視覺欄位 → 儲存 → 「設定檔」列仍為 `labels.yaml`                                                                                           |
| S342 | `frontend/src/features/task-management/task-detail/settings/label-settings/label-settings-view.test.tsx`            | 單元 | 新測試 `[03-03-S342]`：兩種輸出類型，只有含必填那列有 `*`                                                                                                                                         |
| S342 | `e2e/task-management/task-settings.spec.ts`（標記設定檢視群組）；必要時 `e2e/shared/task-settings.ts`               | e2e  | 新測試：含 `required: true` 欄位的類型那一列有 `*`，另一列沒有                                                                                                                                    |

S339 同時出現在單元與 e2e：兩處都標 `[03-03-S339]`，ledger 以 `owner: "e2e"` 指定（Then 是使用者看到的結果）。

### Ledger 項目（`scenario-ledger.json`）

| ID           | 項目                                                                                                                |
| :----------- | :------------------------------------------------------------------------------------------------------------------ |
| `03-03-S339` | `owner: "e2e"`，note：兩層都完整驗證 Then；e2e 為主，因為「沒有影響確認」是使用者在畫面上看到的結果                 |
| `03-03-S340` | `status: "partial"`、`issue: 737`，note：本 change 驗存成「沒有」後不自動打開、不預填；資料偵測與開關呈現由 #737 驗 |
| `03-03-S341` | `owner: "e2e"`，note：後端整合測試鎖住 `null` 沿用檔名，e2e 驗畫面上的「設定檔」列，Then 是畫面所見故以 e2e 為主    |

| `03-03-S342` | `owner: "e2e"`，note：單元斷言兩種輸出類型的 `*` 差異，e2e 驗畫面上含必填欄位的那一列有紅星，Then 是畫面所見故以 e2e 為主 |

ledger 欄位只有 `id`、`owner`（`unit`｜`integration`｜`e2e`）、`status`（`moved`｜`partial`，需附 `issue`）、`issue`、`note`。實作者以 `check-scenario-coverage.mjs` 的輸出為準增補遺漏的 `owner`。

## Risks / Trade-offs

- **補測試發現行為與 Then 不符**：停下回報、另開 issue，不改產品程式（clarification「交給後續產出」）。
- **S342 e2e 建不出含必填欄位的類型**：Q4 要求停下回報，不降為 `partial`。
- **S338 原生對話框無文案可斷言**：只驗觸發次數與 dismiss 後欄位值，視為完整（Q2）。
- **e2e 與他 session 搶埠**：一律設 `E2E_BASE_URL`、`E2E_API_URL` 指到空閒的埠。
- **遷移與回滾**：無 migration、無產品程式變更；回滾即 revert 測試與 ledger 的提交。
