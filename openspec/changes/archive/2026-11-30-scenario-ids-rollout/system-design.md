# System Design

本 change 是工具與開發流程的變更，沒有後端模組、端點或資料表。範本的 Router → Service → Repository／Model 分層與 FastAPI 的類別圖、序列圖**不適用**；這裡沿用試跑 change（`openspec/changes/archive/2026-11-29-scenario-coverage/system-design.md`，以下稱「試跑 sd」）的改寫：類別圖畫 `scripts/` 底下的模組與匯出的函式，序列圖畫到命令列印出結果、以結束碼返回為止。需求依據是 #820、2026-11-30 維護者裁定與本 change 的 `clarification.md` Q1–Q8、T1–T6，沒有 `docs/specs/` 的規格可追溯；下面每個關鍵情境的名稱是建議給 planner 寫 spec delta 時沿用的 Scenario 名稱。

試跑已經把「依表頭找欄、ID 驗證、只增不重排 A0–A3、前綴掃描、薄 ledger、對照報告、CI 接線」做完，本設計只寫這一批**會動到什麼、不必動什麼**。凡是寫「沿用」的，細節以試跑 sd 與 `openspec/specs/scenario-coverage/spec.md` 為準，不重抄。

## 設計摘要

| 部分                   | 設計                                                                                                                                                                                                                                                                                |
| :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 19 頁加 ID 欄          | **檢查器不必為加欄而改**：`check-specs.mjs` 依表頭找欄；base 沒有 ID 欄時 A1 的高水位只看 base 變更紀錄，19 頁目前一個本頁 ID 都沒提過（已以 grep 確認），所以第一次加欄任何回填都通過；A2、A4、A5 只在 base 與現在都有 ID 欄時執行，不觸發。`check-flows.mjs` 以名稱對列，不受影響 |
| 「條文一字不改」的驗證 | 一次性比對命令，對照 `origin/main` 逐頁逐列比對去掉 ID 那一格後的每一列；寫進 tasks 與 acceptance，不加常駐規則（clarification T1）                                                                                                                                                 |
| 加欄那一列變更紀錄     | 照 01-01 前例寫「N 列依現有列序從 1 起填號」，不列 ID 範圍，免得成為下一張 PR 的 A1 高水位（T3）                                                                                                                                                                                    |
| 回填前綴               | **檢查器不必改**：前綴文法、四個位置群組、`TAG_RE` 都已支援三位數序號與跨頁並列；Vitest 在 `frontend/src` 群組已被掃描。Vitest 只在唯一完整驗證時帶 ID（Q5）；夾具頁與元件展示頁的 e2e 不算完整驗證、不帶前綴（Q6）                                                                 |
| ledger                 | 格式不變；本批只加多層完整驗證的 `owner`。歷次 change 的移出與部分驗證不補寫（Q4）                                                                                                                                                                                                  |
| 報告呈現               | 判定與 ledger 不變，只改輸出：`UNMATCHED` 依頁收合成條數與連號範圍；新增 `--expand`、`--page`、`--kind`；篩選同樣套用到 `--json`，`--json` 不收合；有篩選時最後一行印 `N finding(s) shown of M`（Q3、T5）                                                                           |
| 只增不重排的補強       | `checkAppendOnly()` 收緊 A2（刪除以固定寫法記在這次新增的變更紀錄列）、新增 A4（改名要在新增列寫出 ID）、A5（記為刪除的 ID 不得仍在表上）；三條只在帶 `--base` 且 base 與現在都有 ID 欄時執行（Q7）                                                                                 |
| CI                     | `ci.yml` 與 `ci-workflow.test.mjs` 不改                                                                                                                                                                                                                                             |
| 結束碼與「只報告」     | 沿用：對照報告的發現一律以 0 結束、用法錯或輸入壞掉以 2 結束（Q2：維持只回報視為定案）                                                                                                                                                                                              |

## 分層與類別

FastAPI 的 Router → Service → Repository／Model 分層不適用（沒有後端程式異動）。以下是腳本模組的元件清單與類別圖。

### 元件清單

| 元件                                                                                                                                | 新增／修改／沿用 | 職責與本次異動                                                                                                                                                                     |
| :---------------------------------------------------------------------------------------------------------------------------------- | :--------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/specs/` 19 頁（01-02～07-04）                                                                                                 | 修改（格式）     | §驗收標準 表頭改成 `\| ID \| Scenario \| Given \| When \| Then \|`，依現有列序回填；`updatedAt` 與 §變更紀錄 依試跑 Q12 與 T3 的寫法。由 `technical-writer` 依 `spec-writing` 寫入 |
| `scripts/check-specs.mjs`                                                                                                           | 修改             | `checkAppendOnly()` 的 A2 收緊、新增 A4、A5；新增內部函式 `addedChangelogRows()` 與固定寫法的刪除擷取 `REMOVAL_RE`；`acceptanceTable()`、ID 驗證、A0、A1、A3 不改                  |
| `scripts/check-flows.mjs`、`scripts/check-citations.mjs`                                                                            | 沿用             | 以名稱對列或比對整段引文，加欄不影響                                                                                                                                               |
| `scripts/check-scenario-coverage.mjs`                                                                                               | 修改             | `parseArgs()` 加 `--expand`、`--page`、`--kind`；新增 `filterResult()` 與內部函式 `compressIds()`；`formatText()` 收合 `UNMATCHED`；`classify()`、`readLedger()`、issue 查詢不改   |
| `scenario-ledger.json`                                                                                                              | 修改（資料）     | 只加多層完整驗證的 `owner`                                                                                                                                                         |
| `scripts/tests/check-specs.test.mjs`、`scripts/tests/check-scenario-coverage.test.mjs`、`scripts/tests/fixtures/scenario-coverage/` | 修改             | A2 收緊、A4、A5 與三個新參數的正反例；不連網路的做法沿用（`--issues` 或注入 resolver）                                                                                             |
| `.github/workflows/ci.yml`、`scripts/tests/ci-workflow.test.mjs`                                                                    | 沿用             | 見 §CI 接線                                                                                                                                                                        |
| 三層測試（`backend/tests/**`、`frontend/src/**/*.test.ts(x)`、`e2e/**/*.spec.ts`）                                                  | 修改（標題）     | 只改 01-02、01-03、01-05、02-01、07-01、07-02、07-03（與 01-04、06-02 的零星）完整驗證測試的標題、`describe` 或 docstring，不改斷言                                                |
| `.claude/skills/spec-writing/references/writing-guide.md`                                                                           | 修改             | 編號規則寫入「改名時在新增的變更紀錄列寫出完整 ID」與「刪除以 `刪除 \`NN-NN-Snn\``加原名稱記錄」；交`technical-writer`                                                             |
| `docs/development/rules/testing-agent-rules.mdx`                                                                                    | 修改             | T3 摺疊區塊與決策紀錄：Vitest 只在唯一完整驗證時帶 ID，拿掉「01-01 試跑期間」的限定（Q5）；交 `technical-writer`                                                                   |

**搜過什麼（R1）**：表格解析只在 `check-specs.mjs` 的 `acceptanceTable()`；讀 base 版本只有 `readBaseText()`；取本頁 ID 的文字掃描只有 `idsMentioned()`；變更紀錄範圍只有 `chapterRange(raw, CHANGELOG_CHAPTER)`；切表格列只有 `tableRows()`。「這次新增的變更紀錄列」目前沒有函式提供，以 `tableRows()` 組出 `addedChangelogRows()`，不另立模組。ID 範圍壓縮在 `scripts/` 沒有前例，寫在 `check-scenario-coverage.mjs` 內、不抽共用（只有一個呼叫點，R4）。

### 類別圖

只畫本次新增或修改的成員。

```mermaid
classDiagram
  class CheckSpecs {
    <<module scripts/check-specs.mjs, modified>>
    +REMOVAL_RE: RegExp
    +acceptanceTable(text: string) AcceptanceTable
    +checkAppendOnly(file: string, raw: string, baseRaw: string, page: string, report: Report) void
    -addedChangelogRows(raw: string, baseRaw: string) ChangelogRow[]
    -removalsIn(rows: ChangelogRow[], page: string) Map~string, ScenarioIdParts~
  }
  class CheckScenarioCoverage {
    <<module scripts/check-scenario-coverage.mjs, modified>>
    +parseArgs(argv: string[]) Options
    +classify(pages: SpecPage[], scan: Scan, entries: LedgerEntry[], issues: Map~number, IssueState~) CoverageResult
    +filterResult(result: CoverageResult, view: ReportView) FilteredResult
    +formatText(result: FilteredResult, view: ReportView) string
    -compressIds(keys: string[]) string
  }
  class Options {
    +root: string
    +ledger: string
    +issues: string
    +offline: boolean
    +json: boolean
    +checkInput: boolean
    +expand: boolean
    +pages: string[]
    +kinds: string[]
  }
  class ReportView {
    +pages: Set~string~
    +kinds: Set~string~
    +expand: boolean
  }
  class FilteredResult {
    +pages: PageSummary[]
    +findings: Finding[]
    +totalFindings: number
  }
  class ChangelogRow {
    +cells: string[]
    +line: number
    +text: string
  }

  CheckScenarioCoverage ..> CheckSpecs : acceptanceTable(), parseScenarioId()
  CheckScenarioCoverage ..> Options : parseArgs()
  CheckScenarioCoverage ..> ReportView
  CheckScenarioCoverage ..> FilteredResult : filterResult()
  CheckSpecs ..> ChangelogRow : addedChangelogRows()
```

依賴方向不變：`check-scenario-coverage.mjs` 與 `check-flows.mjs` 依賴 `check-specs.mjs`，反向沒有；三支都只用 Node 內建模組，因為 `specs` job 不安裝相依套件。

### 19 頁加 ID 欄時檢查器的資料流

```mermaid
flowchart LR
  P[19 頁規格<br/>加 ID 欄] --> CS["check-specs.mjs docs --base HEAD^1"]
  CS --> T["acceptanceTable()<br/>依表頭：ID=0, Scenario=1"]
  T --> V["checkScenarioIds()<br/>格式、頁碼、S00、數值唯一"]
  T --> AO["checkAppendOnly()"]
  B["git show HEAD^1:頁面<br/>base 沒有 ID 欄"] --> AO
  AO --> A1["A1 高水位 = base 變更紀錄中本頁 ID 的最大號<br/>19 頁目前皆無 → 任何回填通過"]
  AO --> A2["A2、A3、A4、A5<br/>base 沒有 ID → 不執行"]
  P --> CF["check-flows.mjs<br/>以名稱對走查對應"]
  P --> CC["check-scenario-coverage.mjs --check-input<br/>20 頁 ID 都讀得懂"]
  P --> R["check-scenario-coverage.mjs<br/>20 頁摘要與發現"]
```

- **序號超過 99**：03-02（214）、03-03（330）、04-01（193）、04-02（289）、05-02（188）會用到三位數；`SCENARIO_ID_RE` 與 `TAG_RE` 都是 `\d{2,}`，`S100` 起自然進位（試跑 Q3），S01～S99 保持兩位
- **`--check-input` 在必要的 `specs` job**：任何一頁 ID 解析失敗都以 2 結束；`check-specs` 那一步排在它前面，會先以 1 結束並給出逐列訊息
- **跨頁引用與走查對應**：都以 Scenario 名稱比對，名稱不動就不受影響；條文誤改一字才會壞，這由下一節的比對命令守

### 加欄不改條文的驗證

tasks 與 acceptance 的驗證步驟寫一段 `node --input-type=module -e` 命令，不進 repo：

1. 匯入 `check-specs.mjs` 的 `stripIgnored`、`acceptanceTable`
2. 對 19 頁的每一頁，以 `git show origin/main:<頁>` 取舊表、讀工作目錄取新表；`acceptanceTable()` 只回 `{ id, name, line }`，整列的格由命令依 `headerLine` 與各列 `line` 取原始行、以 `|` 切開並 trim（19 頁都沒有跳脫的 `\|`，已 grep 確認）
3. 斷言：列數相同；表頭去掉 `ID` 後相同；每一列去掉 ID 那一格後逐格相同（trim 後比，Prettier 重新對齊表格不影響）；ID 依列序為 `NN-NN-S01` 起連號
4. 任一項不符時印出頁、列號與差異並以 1 結束；全部相同時印一行並以 0 結束

不加常駐規則：推出後 20 頁都有 ID 欄，新頁由 A0 要求一開始就有，不會再有「無 ID 欄 → 有 ID 欄」的轉換（R4）。

### 報告的收合與篩選

判定（`classify()`）、ledger 與摘要列都不變，只改輸出。

**參數**（`parseArgs()`）：

| 參數                      | 值                                           | 用法錯（結束碼 2）                                       |
| :------------------------ | :------------------------------------------- | :------------------------------------------------------- |
| `--expand`                | 無                                           | —                                                        |
| `--page <NN-NN[,NN-NN…]>` | 逗號分隔的規格編號，每個符合 `^\d{2}-\d{2}$` | 缺值、格式不合；編號格式正確但不是有 ID 欄的頁也算用法錯 |
| `--kind <KIND[,KIND…]>`   | 逗號分隔，每個是試跑的 11 種 kind 之一       | 缺值、未知的 kind                                        |

`--page`、`--kind` 與 `--check-input` 同時給時，`--check-input` 只驗輸入，格式正確的篩選無作用、不算錯（沿用「`--check-input` 不分類、不印報告」）；缺值、格式不合或未知種類在 `parseArgs()` 就是用法錯，不分模式一律以 2 結束。

**篩選**（`filterResult()`，文字與 `--json` 共用）：

- `--page`：只留這些頁的 `PageSummary`；發現只留 `id` 屬於這些頁的，以及 `id` 為 `null`、`file` 在測試位置的發現（`UNKNOWN_ID`、`MALFORMED`）中標籤屬於這些頁的（`UNKNOWN_ID` 依標籤的頁碼，`MALFORMED` 讀得出 `NN-NN` 頁碼時依該頁碼）；讀不出頁碼的 `MALFORMED` 一律保留；`LEDGER_UNKNOWN_ID` 依其 `id` 的頁碼判斷
- `--kind`：只留這些種類的發現；摘要列不受 `--kind` 影響
- `totalFindings` 永遠是篩選前的發現總數

**文字輸出**（`formatText()`）：

- 摘要列照舊，每頁一行（受 `--page` 篩選）
- 沒有 `--expand` 時，`UNMATCHED` 依頁收合成一行：`UNMATCHED          <頁>  <n> of <total>  S01–S20, S25, S31–S90`。`compressIds()` 以數值排序、連續號壓成範圍；收合行排在該種類原本的位置，頁的順序依摘要列
- 有 `--expand` 時，`UNMATCHED` 逐條印（即現行輸出）
- 其他種類一律逐條印
- 最後一行：沒有篩選時 `check-scenario-coverage: N finding(s)`（N 逐條計，與現行相同）；有篩選時 `check-scenario-coverage: N finding(s) shown of M`

**`--json`**：不收合，`findings` 逐條；套用同一組篩選；頂層多一個 `totalFindings`（篩選前總數），其餘欄位不變。

```text
check-scenario-coverage: report only, findings do not fail the run
01-01  51 scenarios  covered 50  partial 0  exempt 1  unmatched 0  undetermined 0
02-01  90 scenarios  covered 12  partial 10  exempt 0  unmatched 68  undetermined 0
03-02  214 scenarios  covered 0  partial 0  exempt 0  unmatched 214  undetermined 0
…
UNMATCHED          02-01  68 of 90  S14–S20, S25, S31–S90
UNMATCHED          03-02  214 of 214  S01–S214
NO_OWNER           01-02-S07  tagged in backend/tests/integration, e2e; name an owner
check-scenario-coverage: 1624 finding(s)
```

（數字是示意，不是預測。）

**未採用**：ledger 的頁面或範圍層級豁免、自動判定「未開始」的頁、逐條補 `moved`（clarification Q3）。

### 只增不重排的補強

A0、A1、A3 不變。A2 收緊，新增 A4、A5；三條都在 `checkAppendOnly()` 內，只在給了 `--base`、且該頁在 base 與現在都有 ID 欄時執行（本機不帶 `--base` 時照舊印 `APPEND_ONLY_UNCHECKED`），所以本批第一次加欄的 19 頁不會觸發。

**這次新增的變更紀錄列**：`addedChangelogRows(raw, baseRaw)` 以 `tableRows()` 取現在與 base 的 §變更紀錄 表格列，以整列 trim 後的文字當鍵做多重集合相減，剩下的就是這次新增或改寫的列。用「這次新增」而不是整段，是因為 base 的變更紀錄可能早就提過同一個號，用整段比對會讓這次不寫紀錄也通過。

**固定寫法**：`REMOVAL_RE = /刪除\s*`?(\d{2}-\d{2}-S\d{2,})`?/g`，對應 writing-guide 的「刪除 `NN-NN-Snn`」加原名稱。`removalsIn(rows, page)` 只取本頁的 ID，以 `key` 比對（`S07` 與 `S007` 同號）。

| 規則                    | 判斷                                                                                                                       | ERROR                                                                                                      |
| :---------------------- | :------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| A2 刪除要以固定寫法記錄 | base 有、現在沒有的 ID，必須出現在這次新增的變更紀錄列的 `REMOVAL_RE` 擷取結果裡                                           | `ID "02-01-S12" was removed; record it as 刪除 \`02-01-S12\` in a new row of ## 變更紀錄`                  |
| A4 改名要寫出 ID        | 同一個 key 在 base 與現在都存在、名稱不同時，這次新增的變更紀錄列裡必須出現該完整 ID（以既有的 `ANY_SCENARIO_ID_RE` 掃描） | `Scenario 02-01-S05 was renamed from "甲" to "乙"; record 02-01-S05 in a new row of ## 變更紀錄`           |
| A5 記了刪除就不得再出現 | 這次新增的變更紀錄列以固定寫法記為刪除的本頁 ID，不得仍在現在的表上                                                        | `ID 02-01-S05 is recorded as removed in ## 變更紀錄 but is still in the table; issue a new number instead` |

- **跨 PR 的重用仍由 A1 擋**：上一張 PR 記了刪除的號留在 base 變更紀錄裡，成為高水位，下一張 PR 再發同號會被 A1 擋下；A5 補的是同一張 PR 內的情況
- **限制**：A4 讓重發者至少留下一筆寫出 ID 的「改名」紀錄，A5 抓「記了刪除又重用」；兩者都分不出真的改名與換了一條卻說是改名，只把問題帶到審查看得到的地方。同一張 PR 內各 commit 的中間狀態 CI 看不到，這三條也不處理
- **A2 的行為改變**：試跑的 A2 接受「現在整段變更紀錄任意提到該 ID」；收緊後必須是這次新增的列、固定寫法。`specs/scenario-coverage`「刪除並記錄後的 ID 照樣通過」要 MODIFIED。現在 01-01 沒有任何已刪除的 ID，收緊不會讓既有頁失敗
- **未採用**：以 Given／When／Then 的相似度猜測換條（會誤判）、刪除列保留在表上標「已刪除」（試跑 Q4 已否決）

### CI 接線

`ci.yml` 與 `ci-workflow.test.mjs` 不改：`specs` job 的步驟（三支檢查器的回歸測試、`check-specs.mjs docs --base HEAD^1`、`check-flows.mjs`、`check-scenario-coverage.mjs --check-input`）與 `scenario-coverage` job 的權限、`GH_TOKEN` 都沿用。

- `scenario-coverage` job 的報告那一步維持不帶參數，即收合後的預設輸出；需要逐條看的人本機加 `--expand`。`ci-workflow.test.mjs` 斷言的是「不帶 `--offline`、`--issues`、`--check-input`」，不受影響
- 三層測試只改標題，會觸發 `backend`、`frontend`、`e2e` 各自的條件 job，lint、型別檢查與測試照跑；前綴不改斷言，結果應與改前相同
- issue 查詢：Q4 不補寫，ledger 的接手 issue 仍只有個位數，`resolveIssues()` 每個不重複編號查一次，逾時與序列執行照舊（T4）

## 關鍵情境

參與者由左到右：呼叫者（開發者、CI 步驟或驗收角色）→ 命令列進入點 → 模組函式 → 檔案系統、`git`、`gh`。畫到印出結果並以結束碼返回為止。

### Scenario: 19 頁第一次加上 ID 欄時結構檢查照樣通過

```mermaid
sequenceDiagram
  participant Caller as CI specs job
  participant CS as check-specs.mjs
  participant Git as git
  participant FS as docs/specs/02-dashboard/01-dashboard.mdx
  Caller->>CS: node scripts/check-specs.mjs docs --base HEAD^1
  CS->>Git: rev-parse --verify --quiet HEAD^1^{commit}
  CS->>FS: 讀現在的版本
  CS->>CS: acceptanceTable(): ID=0, Scenario=1
  CS->>CS: checkScenarioIds(): 02-01-S01…S90 格式、頁碼、唯一
  alt 某列沒有 ID、頁碼不是 02-01、或數值重複
    CS-->>Caller: ERROR 檔名:行號: 訊息（exit 1）
  end
  CS->>Git: show HEAD^1:./docs/specs/02-dashboard/01-dashboard.mdx
  Git-->>CS: base 版本（四欄、沒有 ID 欄）
  CS->>CS: checkAppendOnly(): base 無 ID → A2、A3、A4、A5 不執行
  CS->>CS: A1 高水位 = base 變更紀錄中的 02-01 ID（無）→ 任何回填通過
  CS-->>Caller: check-specs: docs OK（exit 0）
```

### Scenario: 19 頁加欄不改條文

```mermaid
sequenceDiagram
  participant Caller as technical-writer 或 acceptance-verifier
  participant Cmd as 一次性比對命令（node -e）
  participant CS as check-specs.mjs
  participant Git as git
  participant FS as 工作目錄的 19 頁
  Caller->>Cmd: 執行 tasks 寫明的比對命令
  loop 每一頁
    Cmd->>Git: git show origin/main:<頁>
    Cmd->>FS: 讀現在的版本
    Cmd->>CS: stripIgnored()、acceptanceTable()（定位表格）
    Cmd->>Cmd: 列數相同、表頭去掉 ID 後相同
    Cmd->>Cmd: 每列去掉 ID 那一格後逐格相同（trim 後比）
    Cmd->>Cmd: ID 依列序為 S01 起連號
    alt 任一項不符
      Cmd-->>Caller: 印出頁、列號與差異（exit 1）
    end
  end
  Cmd-->>Caller: 19 pages unchanged apart from the ID column（exit 0）
```

### Scenario: 推出後對照報告涵蓋全部 20 頁且不擋 CI

```mermaid
sequenceDiagram
  participant Caller as CI scenario-coverage job
  participant CLI as check-scenario-coverage.mjs main()
  participant CS as check-specs.mjs
  participant FS as 檔案系統
  participant R as GhIssueResolver
  participant GH as gh api
  Caller->>CLI: node scripts/check-scenario-coverage.mjs（GH_TOKEN、GH_REPO）
  CLI->>FS: readSpecIds(): 20 頁都有 ID 欄
  CLI->>CS: acceptanceTable()、parseScenarioId()
  CLI->>FS: scanTestTags(): 四個位置群組
  FS-->>CLI: TagHit[]（01-01 與回填的頁）、MALFORMED
  CLI->>FS: readLedger()
  CLI->>R: resolveIssues(不重複的接手 issue)
  R->>GH: gh api repos/{owner}/{repo}/issues/N
  alt 查不到（沒有 gh、離線、403、逾時）
    R-->>CLI: unknown → UNDETERMINED，豁免不算有效
  else
    GH-->>R: open／closed／missing
  end
  CLI->>CLI: classify(): 每條一個狀態與發現
  CLI->>CLI: formatText(): UNMATCHED 依頁收合
  CLI-->>Caller: 20 行摘要 + 發現 + N finding(s)（exit 0）
```

### Scenario: 對照報告依頁收合沒對到的條目

```mermaid
sequenceDiagram
  participant Caller as 開發者或 CI
  participant CLI as check-scenario-coverage.mjs
  Caller->>CLI: pnpm check:scenarios
  CLI->>CLI: parseArgs()、checkCoverage()（判定與現行相同）
  CLI->>CLI: formatText(): 每頁 UNMATCHED 以 compressIds() 壓成一行
  CLI-->>Caller: 摘要 + "UNMATCHED 03-02 214 of 214 S01–S214" + 其他逐條 + N finding(s)（exit 0）
```

### Scenario: 展開參數逐條列出沒對到的條目

```mermaid
sequenceDiagram
  participant Caller as 開發者
  participant CLI as check-scenario-coverage.mjs
  Caller->>CLI: pnpm check:scenarios --expand
  CLI->>CLI: checkCoverage()
  CLI->>CLI: formatText(): UNMATCHED 逐條
  CLI-->>Caller: 與收合前的現行輸出相同（exit 0）
```

### Scenario: 依頁或種類篩選時仍印出發現總數

```mermaid
sequenceDiagram
  participant Caller as 開發者
  participant CLI as check-scenario-coverage.mjs
  Caller->>CLI: pnpm check:scenarios --page 02-01 --kind UNMATCHED,NO_OWNER [--json]
  CLI->>CLI: parseArgs()
  CLI->>CLI: checkCoverage()
  CLI->>CLI: filterResult(): 只留 02-01 的摘要、只留兩種發現；totalFindings = 篩選前總數
  alt --json
    CLI-->>Caller: { pages, findings, totalFindings }（不收合）（exit 0）
  else 文字
    CLI-->>Caller: 02-01 摘要 + 篩選後的發現 + "N finding(s) shown of M"（exit 0）
  end
```

### Scenario: 篩選參數不合格時以 2 結束

```mermaid
sequenceDiagram
  participant Caller as 開發者
  participant CLI as check-scenario-coverage.mjs
  Caller->>CLI: pnpm check:scenarios --kind UNMATCHD
  CLI->>CLI: parseArgs()
  alt 未知的 kind、--page 不是 NN-NN、不是有 ID 欄的頁、或缺值
    CLI-->>Caller: check-scenario-coverage: 原因（exit 2）
  end
```

「不是有 ID 欄的頁」要讀過規格才知道，所以在 `readSpecIds()` 之後檢查，同樣以 `InputError` 結束為 2。

### Scenario: 刪除的 ID 沒有以固定寫法記在這次的變更紀錄

```mermaid
sequenceDiagram
  participant Caller as CI specs job
  participant CS as check-specs.mjs
  participant Git as git
  Caller->>CS: node scripts/check-specs.mjs docs --base HEAD^1
  CS->>Git: show HEAD^1:<頁>
  CS->>CS: checkAppendOnly(): base 與現在都有 ID 欄
  CS->>CS: addedChangelogRows()、removalsIn()
  loop base 有、現在沒有的每個 ID
    alt 新增列裡沒有「刪除 `NN-NN-Snn`」
      CS->>CS: report.error(A2 … record it as 刪除 …)
    end
  end
  CS-->>Caller: 有 ERROR → exit 1；否則 docs OK（exit 0）
```

### Scenario: 同一個 ID 改名時變更紀錄要寫出該 ID

```mermaid
sequenceDiagram
  participant Caller as CI specs job
  participant CS as check-specs.mjs
  participant Git as git
  Caller->>CS: node scripts/check-specs.mjs docs --base HEAD^1
  CS->>Git: show HEAD^1:<頁>
  CS->>CS: addedChangelogRows(): 現在的變更紀錄列減去 base 的
  loop 每個 base 與現在都有的 key
    opt 名稱不同
      alt 新增的列裡沒有該完整 ID
        CS->>CS: report.error(A4 renamed …; record 02-01-S05 …)
      end
    end
  end
  CS-->>Caller: 有 ERROR → exit 1；否則 docs OK（exit 0）
```

### Scenario: 記錄為刪除的 ID 又出現在表上

```mermaid
sequenceDiagram
  participant Caller as CI specs job
  participant CS as check-specs.mjs
  Caller->>CS: node scripts/check-specs.mjs docs --base HEAD^1
  CS->>CS: addedChangelogRows()、removalsIn()
  loop 每個記為刪除的本頁 ID
    alt 現在的表上仍有同一個 key
      CS->>CS: report.error(A5 recorded as removed but still in the table)
    end
  end
  CS-->>Caller: 有 ERROR → exit 1；否則 docs OK（exit 0）
```

### Scenario: 多層都完整驗證的條目要求 ledger 指定主責層

沿用試跑 sd 的「同一條在兩層都有測試時要求 ledger 指定主責層」，判定不變；本批的差別只在資料量（01-02、01-03、01-05 的後端整合加 Playwright 粗估數十筆）。不另畫圖。

## 常駐文件異動

本次無常駐文件異動：沒有後端模組、`app/core/` 基礎建設、端點、錯誤碼或資料表的變更，`docs/diagrams/architecture/` 底下的 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 都不動。會改的是 `docs/specs/` 19 頁的表格格式（維護者已於 2026-11-30 裁定授權）、`scenario-ledger.json`、`testing-agent-rules.mdx` T3 與 `spec-writing` 的 writing-guide，它們不屬於 `docs/diagrams/architecture/` 的常駐文件，由 planner 排進 `technical-writer` 的 task。

## 資料模型異動

本次無資料模型異動。`scenario-ledger.json` 是 repo 裡的設定檔，不是資料庫表，不經 Alembic；本批格式不變。

## 權限檢查點

- 產品的授權與欄位遮蔽：不涉及，沒有端點或回應欄位改變
- 測試集答案隔離（Hard Rule 6）：不適用。規格的驗收標準、測試標題與 ledger 都不是標註任務的標準答案，也不出現在標記員能到達的地方
- 任務設定驅動（Hard Rule 5）：不適用，不碰任務類型
- CI 權限：沿用；只有 `scenario-coverage` job 有 `issues: read`，只有報告那一步拿到內建的 `GH_TOKEN`，不使用 repo secret。本設計不新增權限
- 規格頁的寫入權：`docs/specs/` 歸維護者；19 頁只加 ID 欄的授權來自 2026-11-30 裁定。檢查器只驗格式，不授權改條文；A2、A4、A5 只約束 ID 與變更紀錄，不碰 Given／When／Then

## 待決問題的處理

全部已於 `clarification.md` 定案，本設計照決議寫：

| 題目                    | 決議                                                       | 本設計的落點                        |
| :---------------------- | :--------------------------------------------------------- | :---------------------------------- |
| Q1 切法                 | 一個 change、一張 PR；改檢查器的那一組排最前               | 交 planner 排 tasks                 |
| Q2 是否擋 CI            | 維持只回報視為定案                                         | §設計摘要「結束碼與只報告」         |
| Q3 報告呈現             | 只改輸出：收合加 `--expand`、`--page`、`--kind`            | §報告的收合與篩選                   |
| Q4 歷次移交補寫         | 不補寫                                                     | §設計摘要「ledger」                 |
| Q5 Vitest               | 唯一完整驗證時才帶 ID，T3 改成一般規則                     | §元件清單 `testing-agent-rules.mdx` |
| Q6 找不到完整驗證的測試 | 不補測試、不寫 ledger、不帶前綴，替身頁的 e2e 不算完整驗證 | §設計摘要「回填前綴」               |
| Q7 刪號重發             | A4、A5，並收緊 A2                                          | §只增不重排的補強                   |
| Q8 來源改用 ID          | 維持名稱                                                   | 不在本設計範圍                      |
| T1、T3、T4、T5、T6      | 照 sd 建議（T2 併入 Q7）                                   | 各對應段落                          |

## 技術待決問題

無。T1–T6 已於 `clarification.md` 定案。
