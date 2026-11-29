# System Design

本 change 是工具與開發流程的變更，沒有後端模組、端點或資料表。範本的 Router → Service → Repository／Model 分層不適用，這裡依 `openspec/config.yaml` 對非後端 change 的慣例改寫成「腳本模組 → 函式 → 輸入檔」的分層：類別圖畫的是 `scripts/` 底下的模組與它們匯出的函式，序列圖畫到命令列印出結果、以結束碼返回為止。需求依據是 #820 與 #813 的維護者裁定（`system-analysis.md` §需求依據），沒有 `docs/specs/` 的規格可追溯；下面每個關鍵情境的名稱是建議給 planner 寫 spec delta 時沿用的 Scenario 名稱。

## 設計摘要

| 部分       | 決定                                                                                                                                                                                                                                                            |
| :--------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ID 欄      | §驗收標準 表改成 `                                                                                                                                                                                                                                              | ID  | Scenario | Given | When | Then | `。`check-specs.mjs`與`check-flows.mjs` 都依**表頭**找欄，兩種表頭都接受；有 ID 欄的頁每列都要有 ID |
| ID 格式    | `NN-NN-S<n>`，`<n>` 至少兩位、超過 99 自然進位（`S07`、`S100`），頁碼前綴等於本頁編號，頁內以**數值**判斷重複（`S07` 與 `S007` 視為同一號），`S00` 不合法                                                                                                       |
| 只增不重排 | `check-specs.mjs` 加 `--base <git-ref>`，和 base 版本比三件事：新 ID 必須大於本頁的歷史最大號、消失的 ID 必須寫進本頁 §變更紀錄、同一個 Scenario 名稱不得換 ID；`specs` job 的 checkout 改成 `fetch-depth: 2`，以合併 commit 的第一個父 commit `HEAD^1` 當 base |
| 測試前綴   | `[NN-NN-S<n>]`，可並列成 `[a][b]`，緊接在字串引號之後、後面接一個空白；三層都寫在**原始碼的字串字面值**開頭，不得用變數組出 ID                                                                                                                                  |
| ledger     | repo 根目錄 `scenario-ledger.json`，只記例外；每筆 `id`、`owner`（`unit`／`integration`／`e2e`）、`status`（`moved`／`partial`）加 `issue`、`note`                                                                                                              |
| issue 狀態 | 以 `gh api` 查；CI 由新的 `scenario-coverage` job 執行，job 層權限 `contents: read` 加 `issues: read`，token 用內建的 `github.token`；查不到時報「無法判斷」，豁免不算有效                                                                                      |
| 對照檢查器 | `scripts/check-scenario-coverage.mjs`：有發現以 0 結束（只報告），輸入壞掉或用法錯以 2 結束；回歸測試 `scripts/tests/check-scenario-coverage.test.mjs` 在 `specs` job 跑，一律不連網路                                                                          |

## 分層與類別

### 元件清單

| 元件                                                                                          | 新增／修改／沿用 | 職責                                                                                                                                                                                      |
| :-------------------------------------------------------------------------------------------- | :--------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/check-specs.mjs`                                                                     | 修改             | `scenarios()` 改成依表頭找 `Scenario` 欄；新增匯出 `acceptanceTable()`、`parseScenarioId()`、`SCENARIO_ID_RE`；`checkScenarios()` 加 ID 欄驗證；新增 `checkAppendOnly()` 與 `--base` 參數 |
| `scripts/check-flows.mjs`                                                                     | 修改             | `readPage()` 不再自己讀 §驗收標準 的第一格，改呼叫 `check-specs.mjs` 匯出的 `scenarios()`                                                                                                 |
| `scripts/check-scenario-coverage.mjs`                                                         | 新增             | 讀規格 ID、掃三層測試前綴、讀 ledger、查接手 issue 狀態、分類並印出報告                                                                                                                   |
| `scenario-ledger.json`                                                                        | 新增             | 薄 ledger，只記例外                                                                                                                                                                       |
| `scripts/tests/check-scenario-coverage.test.mjs`、`scripts/tests/fixtures/scenario-coverage/` | 新增             | 檢查器的回歸測試與假規格、假測試、假 ledger、假 issue 狀態                                                                                                                                |
| `scripts/tests/check-specs.test.mjs`、`scripts/tests/check-flows.test.mjs`                    | 修改             | 補 ID 欄與五欄表頭的正反例、`--base` 的三條規則                                                                                                                                           |
| `scripts/tests/ci-workflow.test.mjs`                                                          | 修改             | `scenario-coverage` 進 `ALWAYS_RUN_JOBS`；C10 改成「只有這一個 job 可以宣告 `contents: read` 加 `issues: read`」；`specs` job 的 `fetch-depth: 2` 與 `--base HEAD^1`                      |
| `.github/workflows/ci.yml`                                                                    | 修改             | `specs` job 加兩步並改 checkout 深度；新增 `scenario-coverage` job                                                                                                                        |
| `package.json`                                                                                | 修改             | 加 `check:scenarios` 指令                                                                                                                                                                 |
| `scripts/tests/ci-wiring-tests.sh`                                                            | 沿用             | 新 `*.test.mjs` 在 `ci.yml` 點名後自動滿足，不必改                                                                                                                                        |
| `scripts/check-critical-coverage.mjs`                                                         | 沿用其寫法       | 根目錄 JSON 清單、`parseArgs` 加 `UsageError`、結束碼 2 表示用法錯或讀不到輸入；新檢查器照抄這套慣例，不另立                                                                              |
| 三層測試（`backend/tests/**`、`frontend/src/**/*.test.ts(x)`、`e2e/**/*.spec.ts`）            | 修改             | 只改 01-01 涵蓋測試的標題、`describe` 或 docstring，不改斷言                                                                                                                              |

**搜過什麼（R1）**：讀 §驗收標準 的程式有三處——`check-specs.mjs` 的 `scenarios()`、`check-flows.mjs` 的 `readPage()`、`check-citations.mjs`（只比對引文是否出現在整段文字裡，不取欄，不受影響）。前兩處各寫一套表格解析、都取第一格；本設計把解析收斂到 `check-specs.mjs` 一處，`check-flows.mjs` 改匯入，前例是 `gen-site-map-data.mjs` 已經從 `check-specs.mjs` 匯入 `slug`、`stripIgnored`。呼叫 `git` 的前例是 `ci-changed-paths.mjs`（`execFileSync("git", …)`）；呼叫 `gh` 的前例只有 shell 的 `dispatch-scan.sh`，`.mjs` 沒有，所以 `gh` 的呼叫寫在新檢查器內，不抽共用模組（只有一個呼叫點，R4）。根目錄 JSON 清單的前例是 `critical-coverage.json`、`coverage-baseline.json`。

### 類別圖

```mermaid
classDiagram
  class CheckSpecs {
    <<module scripts/check-specs.mjs, modified>>
    +SCENARIO_ID_RE: RegExp
    +acceptanceTable(text: string) AcceptanceTable
    +scenarios(text: string) ScenarioRow[]
    +parseScenarioId(id: string) ScenarioIdParts
    +checkScenarios(file: string, text: string, page: string, report: Report) Set~string~
    +checkAppendOnly(file: string, current: ScenarioRow[], base: ScenarioRow[], changelog: string, page: string, report: Report) void
    +readBaseText(ref: string, repoPath: string) string
    +checkDocs(docsDir: string, repoRoot: string, base: string) string[]
  }
  class CheckFlows {
    <<module scripts/check-flows.mjs, modified>>
    +readPage(path: string, rel: string) Page
  }
  class CheckScenarioCoverage {
    <<module scripts/check-scenario-coverage.mjs, new>>
    +TAG_RE: RegExp
    +LOOSE_TAG_RE: RegExp
    +LOCATIONS: Location[]
    +parseArgs(argv: string[]) Options
    +readSpecIds(docsDir: string) SpecPage[]
    +scanTestTags(root: string) TagHit[]
    +readLedger(path: string) LedgerEntry[]
    +resolveIssues(numbers: number[], resolver: IssueResolver) Map~number, IssueState~
    +classify(pages: SpecPage[], tags: TagHit[], ledger: LedgerEntry[], issues: Map~number, IssueState~) CoverageResult
    +formatText(result: CoverageResult) string
    +checkCoverage(options: Options) CoverageResult
    +main(argv: string[], io: IO) number
  }
  class IssueResolver {
    <<interface>>
    +state(number: number) IssueState
  }
  class GhIssueResolver {
    +state(number: number) IssueState
  }
  class FileIssueResolver {
    +path: string
    +state(number: number) IssueState
  }
  class OfflineIssueResolver {
    +state(number: number) IssueState
  }
  class AcceptanceTable {
    +idColumn: number
    +scenarioColumn: number
    +header: string[]
    +rows: ScenarioRow[]
  }
  class ScenarioRow {
    +id: string
    +name: string
    +line: number
  }
  class ScenarioIdParts {
    +page: string
    +number: number
    +key: string
  }
  class TagHit {
    +key: string
    +written: string
    +file: string
    +line: number
    +location: string
  }
  class LedgerEntry {
    +id: string
    +owner: string
    +status: string
    +issue: number
    +note: string
  }
  class IssueState {
    +kind: string
    +reason: string
  }
  class CoverageResult {
    +pages: PageSummary[]
    +findings: Finding[]
  }
  class Finding {
    +kind: string
    +id: string
    +file: string
    +line: number
    +issue: number
    +detail: string
  }
  class ScenarioLedgerFile {
    <<data scenario-ledger.json, new>>
    +$comment: string
    +entries: LedgerEntry[]
  }

  CheckFlows ..> CheckSpecs : scenarios()
  CheckScenarioCoverage ..> CheckSpecs : acceptanceTable(), parseScenarioId()
  CheckScenarioCoverage ..> IssueResolver
  IssueResolver <|.. GhIssueResolver
  IssueResolver <|.. FileIssueResolver
  IssueResolver <|.. OfflineIssueResolver
  CheckScenarioCoverage ..> ScenarioLedgerFile : readLedger()
  CheckSpecs ..> AcceptanceTable
  AcceptanceTable *-- ScenarioRow
  CheckScenarioCoverage ..> TagHit
  CheckScenarioCoverage ..> CoverageResult
  CoverageResult *-- Finding
```

依賴方向：`check-flows.mjs` 與 `check-scenario-coverage.mjs` 都依賴 `check-specs.mjs`，`check-specs.mjs` 不依賴它們。三支都只用 Node 內建模組（`node:fs`、`node:path`、`node:child_process`、`node:url`），因為 `specs` job 不安裝相依套件。

### ID 欄：表格形狀與依表頭找欄

```text
## 驗收標準

| ID | Scenario | Given | When | Then |
| :--- | :--- | :--- | :--- | :--- |
| 01-01-S01 | 登入頁顯示完整的登入入口 | … | … | … |
| 01-01-S02 | 語言切換鈕只顯示代號 | … | … | … |
```

`acceptanceTable(text)` 的規則：

1. 取 `## 驗收標準` 章節（沿用 `chapterRange()`，文字先經 `stripIgnored()`）內的第一張表；表頭是第一個 `|` 開頭的列，分隔列跳過（沿用 `tableRows()`）
2. 表頭的格去掉頭尾空白後比對：值等於 `Scenario` 的那一格是 `scenarioColumn`，等於 `ID` 的是 `idColumn`（沒有就是 `-1`）。表頭沒有 `Scenario` 欄是 ERROR「the acceptance table has no Scenario column」——今天 20 頁都有，這條只防日後寫錯，不讓檢查默默退回讀第一格
3. 每一列依欄號取值，所以舊的四欄表與新的五欄表都讀得到正確的名稱

`scenarios(text)` 改成回傳 `{ id, name, line }`，`id` 在沒有 ID 欄的頁是 `null`。`checkMapping()` 只用名稱，不受影響。`check-flows.mjs` 的 `readPage()` 改成：

```js
import { scenarios, stripIgnored } from "./check-specs.mjs";
// ...
const names = new Set(
  scenarios(stripIgnored(text))
    .map((row) => row.name)
    .filter(Boolean),
);
```

取代原本 `l.split("|")[1]` 與 `!l.includes("Scenario |")` 的寫法。表頭沒有 `Scenario` 欄時，`check-flows.mjs` 也必須失敗，不得退回讀第一格或回傳空集合：共用的 `scenarios()` 在這種表上丟出錯誤（訊息同 `check-specs` 的「the acceptance table has no Scenario column」），`readPage()` 不攔截，由 `check-flows.mjs` 的錯誤回報印出檔名並以非 0 結束；`check-specs.mjs` 的 `checkScenarios()` 則捕捉同一個錯誤，改成一筆 `report.error`。回歸測試兩支各補一例。另一處行為差異：原本會連 MDX 註解裡的表格列一起讀，改用 `stripIgnored()` 後不會，這和 `check-specs.mjs` 一致，回歸測試補一例。

### ID 的驗證（`checkScenarios`，一律執行，是 gate）

```js
export const SCENARIO_ID_RE = /^(\d{2}-\d{2})-S(\d{2,})$/;
// parseScenarioId("01-01-S07") -> { page: "01-01", number: 7, key: "01-01-S7" }
```

頁面有 ID 欄時，每一列依序驗：

| 規則                                                 | ERROR 訊息的要點                                              |
| :--------------------------------------------------- | :------------------------------------------------------------ |
| ID 格非空                                            | `a Scenario row has no ID`                                    |
| 符合 `SCENARIO_ID_RE`                                | `ID "1-01-S7" is not NN-NN-S<n> with at least two digits`     |
| 數字 ≥ 1                                             | `ID "01-01-S00" must be numbered from 1`                      |
| 頁碼前綴等於本頁編號（`specParts()` 算出的 `NN-NN`） | `ID "01-02-S03" belongs to 01-02, this page is 01-01`         |
| 以 `key`（頁碼加數值）判斷唯一                       | `ID "01-01-S007" is the same number as "01-01-S07" on line N` |

Scenario 名稱的既有檢查（非空、頁內不重複）不變。ID 格裡只能有 ID 本身；`<mark>` 或任何其他字都會在格式那一條被擋下，所以 writing-guide「Scenario 名稱那一格不包標示」自然延伸到 ID 那一格，不必另寫規則。

頁面沒有 ID 欄時不驗 ID（推出期間其他 19 頁）。

### 只增不重排（`checkAppendOnly`，只在給了 `--base` 時執行）

只看當下的檔案驗不出重排，必須和改動前的版本比。設計：

```text
node scripts/check-specs.mjs [docs-dir] [--base <git-ref>]
```

- `readBaseText(ref, repoPath)` 執行 `git show <ref>:<repoPath>`。檔案在 base 不存在時（新頁）回傳 `null`；`<ref>` 本身無效時（先以 `git rev-parse --verify --quiet <ref>^{commit}` 確認一次）印出原因並以結束碼 2 結束——那是工具或 CI 設定的故障，不得當成「沒有 base 所以通過」
- 對每個有 ID 欄的頁，取 base 版本的 `scenarios()` 當 `base`，現在的當 `current`，本頁 §變更紀錄 的文字當 `changelog`

| 規則            | 判斷                                                                                                                                   | ERROR                                                                                     |
| :-------------- | :------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------- |
| A1 新號只往上加 | `current` 有、`base` 沒有的 ID，其數值必須大於**高水位**：`base` 表格內的最大號，與本頁 §變更紀錄 中出現過的本頁 ID 的最大號，兩者取大 | `ID "01-01-S30" is new but not above 01-01-S51, the highest number this page has issued`  |
| A2 刪除要留紀錄 | `base` 有、`current` 沒有的 ID，必須出現在 `current` 的 §變更紀錄 文字裡                                                               | `ID "01-01-S12" was removed; record its removal in ## 變更紀錄`                           |
| A3 不換號       | 同一個 Scenario 名稱在 `base` 與 `current` 都存在、但 ID 不同                                                                          | `Scenario "沒填密碼就送出" moved from 01-01-S04 to 01-01-S05; an issued ID never changes` |
| A0 新頁帶 ID    | 頁面在 `base` 不存在（新寫的規格頁），`current` 卻沒有 ID 欄                                                                           | `a new spec page starts with the ID column`                                               |

高水位把 §變更紀錄 算進去，是為了擋「上一張 PR 刪掉最大號、下一張 PR 又把同一號發給新條目」：A2 要求刪除寫進變更紀錄，那一號就永遠留在高水位裡。改名（同一個 ID、名稱不同）不違反任何一條，符合「改名不換 ID」。頁面第一次加上 ID 欄時 `base` 沒有 ID，A1 的高水位是 0，任何回填都通過。

沒有給 `--base` 時這四條不執行；只要有任何一頁有 ID 欄，就在最後多印一行 `check-specs: append-only rules not checked (no --base)`，不讓本機的通過被讀成「只增不重排也驗過了」（agent-rule-enforcement「無法判斷不得回報為通過」）。

**淺層 checkout 的處理（建議）**：`specs` job 的 `actions/checkout` 加 `fetch-depth: 2`，`check-specs` 那一步改成 `node scripts/check-specs.mjs docs --base HEAD^1`。

| 做法                                                                    | 取捨                                                                                                                                                                                                    |
| :---------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **`fetch-depth: 2` 加 `--base HEAD^1`（建議）**                         | `pull_request` 事件 checkout 的是 `refs/pull/N/merge`，它的第一個父 commit 就是要合進去的那個 base 頂端，深度 2 就拿得到；比對的對象正好是「合併後會變成什麼」相對於「現在的 main」，最準確；只多抓一層 |
| `fetch-depth: 0`                                                        | 也可行（`commit-messages`、`hooks`、`changes`、`coverage` 都這樣做），但為了一個父 commit 抓全部歷史沒有必要                                                                                            |
| 另加一步 `git fetch --depth=1 origin <base.sha>` 再 `--base <base.sha>` | 多一步；事件裡的 `base.sha` 可能比合併 ref 的父 commit 舊，比較基準不如 `HEAD^1` 精確                                                                                                                   |
| 不比 base，只做靜態檢查                                                 | 驗不到重排，「只增不重排」只剩審查守，與 system-analysis 待決問題 4 的建議 (b) 不符                                                                                                                     |

本機：pre-commit 路由（`check-changed.sh`）照舊執行不帶 `--base` 的 `check-specs.mjs docs`，不改 hook。需要時手動跑 `pnpm check:specs --base origin/main`（pnpm 會把 `--` 原樣傳給腳本，所以命令裡不寫 `--`）。`check-specs.mjs` 的參數解析在最前面遇到單獨的 `--` 時跳過它，作為防護，避免 `--` 被當成 docs 目錄。

### 測試前綴的文法

```text
prefix  = tag { tag } SP title
tag     = "[" page "-S" number "]"
page    = 2DIGIT "-" 2DIGIT          ; 規格編號，例 01-01
number  = 2*DIGIT                    ; 至少兩位，例 07、100
```

- 並列：`[01-01-S16][01-01-S17][01-01-S18] 密碼可切換顯示 / …`，標籤之間不留空白
- 位置：緊接在字串的開頭引號之後——`"`、`'`、`` ` ``，或 pytest docstring 的 `"""`
- 寫法：**每個 ID 都以完整字面值出現在原始碼裡**；不得用 `` `01-01-S${n}` `` 之類的運算組出來，否則檢查器搜不到

| 層         | 放哪裡                                                                                                          | 例                                                                     |
| :--------- | :-------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------- |
| Playwright | `test()` 標題開頭；整組都驗同一條時可放 `test.describe()` 標題                                                  | `test("[01-01-S03] 沒填 Email 就送出", …)`                             |
| Vitest     | `it()` 或 `describe()` 標題開頭                                                                                 | `it("[01-01-S30] closes the banner when either field is typed in", …)` |
| pytest     | 測試函式 docstring 的開頭（`backend/pyproject.toml` 對 `tests/**` 關掉了 `D` 規則，加 docstring 不會觸發 lint） | `"""[01-01-S45] Sign-in does not check password composition."""`       |

**迴圈與參數化**：

| 情形               | 寫法                                                                                                               | 01-01 的例子                                                                                                                      |
| :----------------- | :----------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------- |
| 每次迭代都驗同一條 | ID 寫在迴圈內標題的**字面部分**開頭                                                                                | ``test(`[01-01-S38] 記住的語言值無效時用繁體中文 (${JSON.stringify(stored)})`, …)``                                               |
| 每次迭代驗不同的條 | 把每次迭代的 ID 以字面值放進迭代的資料列，標題以 `${row.tag} …` 開頭；資料表是該 spec 檔自己的常數，不放共用檔     | `L` 的寬度迴圈：`{ name: "desktop", …, tag: "[01-01-S49]" }`，S50、S51 同理（`VIEWPORTS` 是 `login.spec.ts` 自己的常數）          |
| pytest 參數化      | 函式 docstring 開頭並列這個函式涵蓋的全部 ID；不放進 `pytest.param(id=…)`，以免節點 ID 出現巢狀方括號、`-k` 選不到 | `test_every_rejection_is_the_same_401_and_creates_no_account` 的 docstring 以 `[01-01-S21][01-01-S22][01-01-S27][01-01-S28]` 開頭 |

參數化時「哪一組參數驗哪一條」的精度只到函式層，檢查器不需要更細；需要時在 `pytest.param` 旁加註解，註解裡不寫方括號 ID（見下一節，免得被當成格式不符）。

**哪些測試要標**（system-analysis 待決問題 6 的建議 (a)）：只有完整驗證該條 Then 的測試帶 ID；只驗一部分的補充測試不帶。判斷靠實作角色與 `code-reviewer`。

### 檢查器怎麼找前綴

掃描範圍依 T1 的位置欄，排除 `node_modules/`：

| 位置群組                    | 檔案                                      | 對應的層                                                     |
| :-------------------------- | :---------------------------------------- | :----------------------------------------------------------- |
| `backend/tests/unit`        | `backend/tests/unit/**/test_*.py`         | `unit`                                                       |
| `backend/tests/integration` | `backend/tests/integration/**/test_*.py`  | `integration`                                                |
| `frontend/src`              | `frontend/src/**/*.test.ts`、`*.test.tsx` | `unit` 或 `integration`（T1 把兩層放在同一處，位置分不出來） |
| `e2e`                       | `e2e/**/*.spec.ts`                        | `e2e`                                                        |

```js
// A run of one or more tags right after an opening quote, followed by whitespace or a quote.
const TAG_RE = /(?:"""|'''|["'`])((?:\[\d{2}-\d{2}-S\d{2,}\])+)(?=[\s"'`])/g;
// Anything that looks like an attempt at a tag, to report the malformed ones.
const LOOSE_TAG_RE = /\[\d+-\d+-[Ss]\d+\]/g;
```

- `TAG_RE` 命中的每一段拆成個別標籤，各記一筆 `TagHit`（檔案、行號、位置群組、`key`）
- `LOOSE_TAG_RE` 命中、但不是合格標籤（例如 `[01-01-S7]`、`[1-01-S07]`、`[01-01-s07]`）的，記一筆 `MALFORMED`
- 合格的標籤出現在其他位置（標題中段、註解）不計入涵蓋、也不報；結果會以「沒對到」浮現，不另外製造雜訊
- 用 regex 掃文字，不解析各語言的語法——這是裁定第 3 項「檢查器只要 grep」的取捨，代價是寫在其他字串開頭的標籤也會被算進去，靠審查

### 薄 ledger

**位置與格式**：repo 根目錄 `scenario-ledger.json`。用 JSON 而不是 YAML：Node 內建 `JSON.parse`，不需要第三方套件，`specs` 與 `scenario-coverage` 兩個 job 都不安裝相依套件就能讀；根目錄已有 `critical-coverage.json`、`coverage-baseline.json` 的前例；Prettier 經 lint-staged 自動排版。JSON 沒有註解，以頂層 `$comment` 說明檔案用途，每筆以 `note` 寫一句來由。

```json
{
  "$comment": "Exceptions to the spec-scenario-to-test mapping (issue #820). One entry per scenario ID that needs one: owner when two or more test locations carry the ID, status moved|partial with the issue that takes it over. Read by scripts/check-scenario-coverage.mjs.",
  "entries": [
    {
      "id": "01-01-S46",
      "status": "moved",
      "issue": 726,
      "note": "login-auth-guard clarification moved the ten-failure lockout out of that change."
    },
    {
      "id": "01-01-S08",
      "owner": "e2e",
      "note": "pytest checks the response fields; the journey to the landing page is proved only in e2e."
    }
  ]
}
```

| 欄位     | 型別                                   | 規則                                  |
| :------- | :------------------------------------- | :------------------------------------ |
| `id`     | string                                 | 必填；符合 `SCENARIO_ID_RE`           |
| `owner`  | `"unit"` \| `"integration"` \| `"e2e"` | 選填；T1 的三個名詞，不另立第四種     |
| `status` | `"moved"` \| `"partial"`               | 選填                                  |
| `issue`  | 正整數                                 | `status` 存在時必填，不存在時不得出現 |
| `note`   | 非空 string                            | 必填                                  |

每筆至少要有 `owner` 或 `status` 其中之一；同一個 `id` 只能有一筆（`owner` 與 `status` 可以寫在同一筆）。頂層只允許 `$comment` 與 `entries`，每筆只允許上表五個鍵。違反任一條是**輸入壞掉**（結束碼 2），不是涵蓋上的發現。

`owner` 用層名而不用位置：T3 說的是「主責層」。檢查時 `e2e` 對到 `e2e` 群組、`integration` 對到 `backend/tests/integration` 或 `frontend/src`、`unit` 對到 `backend/tests/unit` 或 `frontend/src`。

### 接手 issue 的狀態

```mermaid
stateDiagram-v2
  [*] --> 有效: ledger 寫入 moved／partial 加 issue
  有效 --> 已失效: 接手 issue 關閉
  有效 --> 無法判斷: 查詢失敗（離線、沒有 gh、未登入、權限不足、逾時、5xx）
  無法判斷 --> 有效: 下次查到 open
  無法判斷 --> 已失效: 下次查到 closed
  有效 --> 無效: 查到 404、410，或編號是 PR
  已失效 --> [*]: 補上測試並刪掉那一筆
  無效 --> [*]: 改正 issue 編號或刪掉那一筆
```

`IssueState.kind` 是 `open`、`closed`、`missing`、`unknown` 四種之一，`reason` 寫一句來由。三種 resolver：

| resolver                  | 何時用                      | 行為                                                                                                                                                                                                                                                                                                                                                                                           |
| :------------------------ | :-------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GhIssueResolver`（預設） | 本機與 CI                   | 對每個不重複的編號執行一次 `gh api repos/{owner}/{repo}/issues/<n> --jq '{state: .state, pr: (.pull_request != null)}'`，`execFileSync` 設 15 秒逾時。`state` 為 `open`／`closed` 照填；`pr` 為真時 `missing`（「#N 是 PR，不是 issue」）；結束碼非 0 且 stderr 含 `HTTP 404` 或 `HTTP 410` 時 `missing`；其他任何失敗（找不到 `gh` 執行檔、未登入、403、逾時、網路錯）一律 `unknown` 並帶原因 |
| `FileIssueResolver`       | `--issues <file>`；回歸測試 | 讀 `{ "726": "open", "723": "closed" }`；檔案沒列到的編號為 `unknown`                                                                                                                                                                                                                                                                                                                          |
| `OfflineIssueResolver`    | `--offline`                 | 全部 `unknown`（「offline」）                                                                                                                                                                                                                                                                                                                                                                  |

`{owner}/{repo}` 由 `gh` 依 `GH_REPO` 環境變數或 git remote 解析；CI 設 `GH_REPO: ${{ github.repository }}`、`GH_TOKEN: ${{ github.token }}`。選 `gh` 而不是 Node 的 `fetch`：GitHub 主機已預裝 `gh`，本機的人與 agent 本來就用它登入，不必在腳本裡處理 token 來源；`gh` 不存在時落到 `unknown`，不會讓工具崩潰。

**權限**：只有新的 `scenario-coverage` job 在 job 層宣告

```yaml
permissions:
  contents: read
  issues: read
```

（job 層的 `permissions` 會整組取代工作流程層的設定，所以 `contents: read` 要一起寫。）工作流程層維持 `contents: read`，其他 job 不得宣告 `permissions`。`github.token` 是 Actions 每次執行時發的內建 token，不是 repo secret，`ci.yml` 裡不會出現 `secrets.`；權限仍只有讀。fork 來的 PR 拿到的內建 token 一律唯讀，讀公開 repo 的 issue 不受影響。這和 `openspec/specs/ci-quality-gates/spec.md` Requirement「CI 檢查只有讀取權限且不使用 secret」的 Scenario「job 的權限只有 `contents: read`」字面上衝突，需要 planner 在 spec delta 以 MODIFIED 把這個 job 寫成唯一的例外（見 §技術待決問題 T1）。

**回歸測試不連網路**：測試直接呼叫 `checkCoverage({ …, resolver })` 注入假 resolver；從命令列跑的案例一律帶 `--issues <fixture>` 或 `--offline`；另有一例不帶這兩個參數、但把子行程的 `PATH` 設成空目錄，斷言找不到 `gh` 時每個豁免都是「無法判斷」——這同時驗了預設 resolver 的失敗路徑，且保證不會真的發出請求。

### `scripts/check-scenario-coverage.mjs`

```text
node scripts/check-scenario-coverage.mjs
  [--root <repository root, default: the current directory>]
  [--ledger <file, default: scenario-ledger.json under the root>]
  [--issues <file> | --offline]
  [--json]
  [--check-input]
```

**輸入**：`<root>/docs/specs/**` 中有 ID 欄的規格頁（自動找，不必指定頁；推出期間只有 01-01）、上一節四個位置群組的測試檔、ledger、接手 issue 的狀態。

**分類**（每個規格 ID 一個狀態，用於摘要）：

```mermaid
flowchart TD
  A[規格 ID] --> B{有效豁免<br/>status 且 issue open}
  B -- partial --> P[部分]
  B -- moved 且沒有標註 --> X[豁免]
  B -- moved 且有標註 --> C[涵蓋<br/>另報 EXEMPT_WITH_TESTS]
  B -- 沒有、或已失效、或無效 --> D{三層有標註}
  B -- issue 無法判斷 --> E{三層有標註}
  D -- 有 --> C2[涵蓋]
  D -- 沒有 --> U[沒對到]
  E -- 有 --> C3[涵蓋]
  E -- 沒有 --> N[無法判斷]
```

**發現**（印在報告裡，都不影響結束碼）：

| kind                | 條件                                                                        |
| :------------------ | :-------------------------------------------------------------------------- |
| `UNMATCHED`         | 規格有 ID，沒有任何測試標註，也沒有有效豁免                                 |
| `UNKNOWN_ID`        | 測試標了合格的 ID，但規格裡沒有（打錯、規格刪了那一條、或該頁還沒有 ID 欄） |
| `MALFORMED`         | 測試裡有看起來像標籤、但格式不合的字樣                                      |
| `NO_OWNER`          | 同一個 ID 在兩個以上位置群組有標註，ledger 沒寫 `owner`                     |
| `OWNER_UNTAGGED`    | ledger 的 `owner` 對應的位置群組沒有這個 ID 的標註                          |
| `OWNER_NOT_NEEDED`  | ledger 寫了 `owner`，但只有一個位置群組有標註（保持 ledger 薄）             |
| `EXPIRED`           | `moved`／`partial` 的 issue 已關閉：「豁免已失效，請補測試或改寫 ledger」   |
| `ISSUE_MISSING`     | `moved`／`partial` 的 issue 不存在或是 PR                                   |
| `UNDETERMINED`      | issue 狀態查不到；這筆豁免不算有效                                          |
| `LEDGER_UNKNOWN_ID` | ledger 的 `id` 在規格裡找不到                                               |
| `EXEMPT_WITH_TESTS` | `moved` 的 issue 還開著，但已經有測試標了這個 ID（ledger 那一筆可能該刪了） |

**報告格式**（預設文字，寫到 stdout）：

```text
check-scenario-coverage: report only, findings do not fail the run
01-01  51 scenarios  covered 50  partial 0  exempt 1  unmatched 0  undetermined 0
UNMATCHED          01-01-S12  送出中點語言切換沒反應
UNKNOWN_ID         e2e/account/login.spec.ts:42  [01-01-S99]
EXPIRED            01-01-S46  #726 is closed; add the test or rewrite the ledger entry
UNDETERMINED       01-01-S46  #726: gh not found
check-scenario-coverage: 4 finding(s)
```

訊息用英文，和 `check-specs.mjs`、`check-critical-coverage.mjs` 一致；Scenario 名稱是資料，照規格原文印出。`--json` 改印 `{ "pages": [...], "findings": [...] }`，欄位同類別圖的 `CoverageResult`，供日後要擋 CI 時直接讀。

**`--check-input`**：只讀並驗證全部輸入（規格 ID 欄解析得出來、ledger 的結構、四個位置群組的測試目錄都存在且讀得到），不分類、不查 issue、不印報告；通過印一行 `check-scenario-coverage: inputs OK`。給 `specs` job 用，讓「輸入壞掉」在必要的 job 裡就失敗，而不必給那個 job 讀 issue 的權限。

**結束碼**：

| 碼  | 何時                                                                                                                                                                                                                           |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0   | 報告印出（不論有沒有發現）；或 `--check-input` 通過                                                                                                                                                                            |
| 2   | 用法錯（未知參數、缺值、`--issues` 與 `--offline` 同時給）；`docs/specs` 或任一測試位置不存在；ledger 讀不到、不是合法 JSON、或違反上面的結構規則；`--issues` 檔讀不懂；有 ID 欄的頁 ID 解析失敗（訊息要求先跑 `check-specs`） |

結束碼 1 不使用。維護者日後決定擋 CI 時，在那一個 change 加一個讓發現以 1 結束的參數，本次不預先做（R4）。「只報告」靠有發現時照樣以 0 結束達成，不靠 `continue-on-error`——`ci-workflow.test.mjs` 禁止任何 job 或步驟設它。

### CI 接線

```mermaid
flowchart LR
  subgraph specs["specs job（必要、一律執行、contents: read、fetch-depth: 2）"]
    s1[check-specs 回歸測試] --> s2[check-flows 回歸測試]
    s2 --> s3[check-scenario-coverage 回歸測試]
    s3 --> s4["check-specs.mjs docs --base HEAD^1"]
    s4 --> s5[check-flows.mjs]
    s5 --> s6["check-scenario-coverage.mjs --check-input"]
  end
  subgraph cov["scenario-coverage job（一律執行、contents: read + issues: read）"]
    c1["check-scenario-coverage.mjs<br/>GH_TOKEN=github.token, GH_REPO=github.repository"]
  end
```

- 回歸測試 `node --test scripts/tests/check-scenario-coverage.test.mjs` 放在 `specs` job：那裡不裝相依套件，正好驗證檢查器沒有偷用第三方套件；在 `ci.yml` 點名後 `ci-wiring-tests.sh` 自然通過。它是 gate——擋的是檢查器自己的回歸，不是涵蓋報告
- `scenario-coverage` 是新的一律執行的 job（不進 `CONDITIONAL_JOBS`）：issue 是在 PR 之外關掉的，任何一張 PR 都可能是第一個看到豁免失效的地方；它只花幾秒、不裝套件。它只有一步會用到 token，`GH_TOKEN` 只設在那一步的 `env`，job 層的 `env` 不設
- 本機：`package.json` 加 `"check:scenarios": "node scripts/check-scenario-coverage.mjs"`；不進 pre-commit 路由，也不進 `scripts/check.mjs` 的固定步驟

`ci-workflow.test.mjs` 的修改：

1. `ALWAYS_RUN_JOBS` 加 `scenario-coverage`
2. C10 的權限斷言改成走**全部** job（`Object.keys(workflow.jobs)`），不再只看新 job：只有 `ISSUE_READ_JOBS = { "scenario-coverage": { contents: "read", issues: "read" } }` 裡的 job 可以宣告 `permissions`，且必須 `deepEqual` 那組值；其他任何 job（含 `specs` 這類既有 job）出現 `permissions` 就失敗；工作流程層仍是 `{ contents: "read" }`。`secrets.` 與 `hashFiles(` 兩項維持只檢查新 job（`github.token` 不會命中 `/secrets\./`）。補一個反例：把 `issues: read` 加到 `specs` job 的工作流程物件上，斷言權限檢查失敗——檢查函式抽成接受 workflow 物件的純函式，反例以複製後修改的物件呼叫，不改 `ci.yml`
3. `scenario-coverage` job 有一步執行 `check-scenario-coverage.mjs`，不帶 `--offline`、`--issues`、`--check-input`，該步的 `env.GH_TOKEN` 等於 `${{ github.token }}`；job 層的 `env` 不得含 `GH_TOKEN`（token 只給報告那一步），其他步驟的 `env` 也不得含它
4. `specs` job 的 checkout 有 `fetch-depth: 2`；執行 `check-specs.mjs` 的那一步帶 `--base HEAD^1`；`check-scenario-coverage` 的回歸測試步驟在 `--check-input` 步驟之前

## 關鍵情境

參與者由左到右：呼叫者（開發者或 CI 步驟）→ 命令列進入點 → 模組函式 → 檔案系統、`git`、`gh`。畫到印出結果並以結束碼返回為止。

### Scenario: 規格頁加上 ID 欄後結構檢查與流程圖檢查照樣通過

```mermaid
sequenceDiagram
  participant Caller as CI specs job
  participant CS as check-specs.mjs
  participant CF as check-flows.mjs
  participant FS as docs/specs/01-account/01-login.mdx
  Caller->>CS: node scripts/check-specs.mjs docs
  CS->>FS: 讀檔、stripIgnored
  CS->>CS: acceptanceTable(): 表頭 ID=0, Scenario=1
  alt 表頭沒有 Scenario 欄
    CS-->>Caller: ERROR the acceptance table has no Scenario column（exit 1）
  end
  CS->>CS: checkScenarios(): 名稱取第 1 欄，ID 取第 0 欄並逐列驗證
  CS-->>Caller: check-specs: docs OK（exit 0）
  Caller->>CF: node scripts/check-flows.mjs
  CF->>FS: readPage()
  CF->>CS: scenarios(stripIgnored(text))
  alt 表頭沒有 Scenario 欄
    CS-->>CF: throw no Scenario column
    CF-->>Caller: ERROR 檔名: the acceptance table has no Scenario column（exit 1）
  end
  CS-->>CF: [{ id: "01-01-S01", name: "登入頁顯示完整的登入入口" }, …]
  CF->>CF: checkAgainstSpec(): 走查對應的名稱都在集合裡
  CF-->>Caller: OK（exit 0）
```

### Scenario: 沒有 ID 欄的規格頁照舊通過

```mermaid
sequenceDiagram
  participant Caller as CI specs job
  participant CS as check-specs.mjs
  participant FS as docs/specs/01-account/02-register.mdx
  Caller->>CS: node scripts/check-specs.mjs docs
  CS->>FS: 讀檔
  CS->>CS: acceptanceTable(): Scenario=0, idColumn=-1
  CS->>CS: checkScenarios(): 只驗名稱，不驗 ID
  CS-->>Caller: check-specs: docs OK（exit 0）
```

### Scenario: ID 格式、頁碼或重複不合格時結構檢查失敗

```mermaid
sequenceDiagram
  participant Caller as 開發者或 CI
  participant CS as check-specs.mjs
  participant FS as 規格頁
  Caller->>CS: node scripts/check-specs.mjs docs
  CS->>FS: 讀檔
  CS->>CS: acceptanceTable(): 有 ID 欄
  loop 每一列
    alt ID 格空白
      CS->>CS: report.error(a Scenario row has no ID)
    else 不符 NN-NN-S<n>（至少兩位）或為 S00
      CS->>CS: report.error(ID "…" is not NN-NN-S<n> …)
    else 頁碼前綴不是本頁編號
      CS->>CS: report.error(ID "…" belongs to …)
    else 數值與前面某列相同（S07 對 S007）
      CS->>CS: report.error(ID "…" is the same number as … on line N)
    end
  end
  CS-->>Caller: ERROR 檔名:行號: 訊息（exit 1）
```

### Scenario: 重排或重用已發出的 ID 時結構檢查失敗

```mermaid
sequenceDiagram
  participant Caller as CI specs job
  participant CS as check-specs.mjs
  participant Git as git
  participant FS as 規格頁（工作目錄）
  Caller->>CS: node scripts/check-specs.mjs docs --base HEAD^1
  CS->>Git: git rev-parse --verify --quiet HEAD^1^{commit}
  alt ref 無效（例如 checkout 深度不夠）
    CS-->>Caller: base ref HEAD^1 is not a commit（exit 2）
  end
  CS->>FS: 讀現在的版本 → current、§變更紀錄
  CS->>Git: git show HEAD^1:docs/specs/01-account/01-login.mdx
  alt 檔案在 base 不存在（新頁）
    Git-->>CS: 失敗 → base = null
    opt 現在的版本沒有 ID 欄
      CS->>CS: report.error(A0 a new spec page starts with the ID column)
    end
  else 檔案存在
    Git-->>CS: base 版本文字 → base rows
    CS->>CS: checkAppendOnly(current, base, changelog)
    opt 新 ID 不大於高水位（base 最大號與變更紀錄中出現過的本頁 ID 取大）
      CS->>CS: report.error(A1 …)
    end
    opt base 的 ID 消失且未寫進 §變更紀錄
      CS->>CS: report.error(A2 …)
    end
    opt 同名 Scenario 換了 ID
      CS->>CS: report.error(A3 …)
    end
  end
  CS-->>Caller: 有 ERROR → exit 1；否則 check-specs: docs OK（exit 0）
```

### Scenario: 沒有給 base 時不宣稱驗過只增不重排

```mermaid
sequenceDiagram
  participant Caller as 本機 pre-commit 或 pnpm check:specs
  participant CS as check-specs.mjs
  Caller->>CS: node scripts/check-specs.mjs docs
  CS->>CS: 結構檢查（含 ID 格式、頁碼、唯一）
  opt 有任何一頁有 ID 欄
    CS-->>Caller: check-specs: append-only rules not checked (no --base)
  end
  CS-->>Caller: check-specs: docs OK（exit 0）
```

### Scenario: 對照報告列出沒對到的驗收標準且不擋 CI

```mermaid
sequenceDiagram
  participant Caller as CI scenario-coverage job
  participant CLI as check-scenario-coverage.mjs main()
  participant CS as check-specs.mjs
  participant FS as 檔案系統
  participant R as GhIssueResolver
  participant GH as gh api
  Caller->>CLI: node scripts/check-scenario-coverage.mjs（GH_TOKEN、GH_REPO）
  CLI->>CLI: parseArgs()
  CLI->>FS: readSpecIds(docs): 找出有 ID 欄的頁
  FS-->>CLI: 規格頁文字
  CLI->>CS: acceptanceTable()、parseScenarioId()
  CLI->>FS: scanTestTags(): backend/tests、frontend/src、e2e
  FS-->>CLI: TagHit[]、MALFORMED
  CLI->>FS: readLedger(scenario-ledger.json)
  CLI->>R: resolveIssues([726])
  R->>GH: gh api repos/{owner}/{repo}/issues/726
  GH-->>R: { state: "open", pr: false }
  R-->>CLI: 726 → open
  CLI->>CLI: classify(): 每個 ID 一個狀態與發現
  CLI-->>Caller: 每頁摘要 + UNMATCHED 01-01-S12 … + N finding(s)（exit 0）
```

### Scenario: 同一條在兩層都有測試時要求 ledger 指定主責層

```mermaid
sequenceDiagram
  participant Caller as 開發者
  participant CLI as check-scenario-coverage.mjs
  Caller->>CLI: pnpm check:scenarios
  CLI->>CLI: scanTestTags(): 01-01-S08 出現在 backend/tests/integration 與 e2e
  CLI->>CLI: readLedger()
  alt ledger 沒有 01-01-S08 的 owner
    CLI->>CLI: finding NO_OWNER 01-01-S08
  else owner 是 e2e，而 e2e 群組確有標註
    CLI->>CLI: 無發現
  else owner 對應的群組沒有標註
    CLI->>CLI: finding OWNER_UNTAGGED 01-01-S08
  end
  opt 某 ID 只有一個群組有標註，ledger 卻寫了 owner
    CLI->>CLI: finding OWNER_NOT_NEEDED
  end
  CLI-->>Caller: 報告（exit 0）
```

### Scenario: 接手 issue 關閉後豁免失效

```mermaid
sequenceDiagram
  participant Caller as CI scenario-coverage job
  participant CLI as check-scenario-coverage.mjs
  participant R as GhIssueResolver
  participant GH as gh api
  Caller->>CLI: node scripts/check-scenario-coverage.mjs
  CLI->>R: resolveIssues([726])
  R->>GH: gh api repos/{owner}/{repo}/issues/726
  alt state closed
    GH-->>R: { state: "closed", pr: false }
    R-->>CLI: closed
    CLI->>CLI: finding EXPIRED 01-01-S46；沒有標註時狀態為「沒對到」
  else HTTP 404／410，或 pr 為真
    GH-->>R: 失敗或 pr: true
    R-->>CLI: missing
    CLI->>CLI: finding ISSUE_MISSING 01-01-S46；沒有標註時狀態為「沒對到」
  end
  CLI-->>Caller: 報告（exit 0）
```

### Scenario: 查不到 issue 狀態時報無法判斷

```mermaid
sequenceDiagram
  participant Caller as 本機（沒有 gh 或離線）
  participant CLI as check-scenario-coverage.mjs
  participant R as GhIssueResolver 或 OfflineIssueResolver
  Caller->>CLI: pnpm check:scenarios（或加 --offline）
  CLI->>R: resolveIssues([726])
  alt --offline
    R-->>CLI: unknown（offline）
  else 找不到 gh、未登入、403、逾時、網路錯
    R-->>CLI: unknown（原因）
  end
  CLI->>CLI: finding UNDETERMINED 01-01-S46；豁免不算有效；沒有標註時狀態為「無法判斷」
  CLI-->>Caller: 摘要 undetermined 1（exit 0）
```

### Scenario: ledger 讀不懂時檢查器以失敗結束

```mermaid
sequenceDiagram
  participant Caller as CI specs job
  participant CLI as check-scenario-coverage.mjs
  participant FS as scenario-ledger.json
  Caller->>CLI: node scripts/check-scenario-coverage.mjs --check-input
  CLI->>FS: readLedger()
  alt 檔案不存在或不是合法 JSON
    CLI-->>Caller: ledger: 原因（exit 2）
  else 未知的鍵、owner 不在三層名詞內、status 缺 issue、issue 不是正整數、同一 id 兩筆、id 格式不合
    CLI-->>Caller: ledger entry N: 原因（exit 2）
  else 合格
    CLI-->>Caller: check-scenario-coverage: inputs OK（exit 0）
  end
```

### Scenario: 01-01 試跑的摘要與基準一致

```mermaid
sequenceDiagram
  participant Caller as acceptance-verifier
  participant CLI as check-scenario-coverage.mjs
  Caller->>CLI: pnpm check:scenarios
  CLI->>CLI: readSpecIds(): 只有 01-01 有 ID 欄，51 條
  CLI->>CLI: scanTestTags()、readLedger()（S46 moved #726，加約 6 筆 owner）
  CLI->>CLI: resolveIssues([726]) → open
  CLI-->>Caller: 01-01  51 scenarios  covered 50  partial 0  exempt 1  unmatched 0  undetermined 0；0 finding(s)（exit 0）
```

基準數字待 system-analysis 待決問題 2 定案（建議 50／0／1）。

## 常駐文件異動

本次無常駐文件異動：沒有後端模組、`app/core/` 基礎建設、端點或資料表的變更，`docs/diagrams/architecture/backend-modules.mdx` 不動。會改的規則與流程文件（`docs/development/rules/testing-agent-rules.mdx`、`.claude/skills/spec-writing/` 的範本與 writing-guide、clarification 與 acceptance 的流程文件）不屬於 `docs/diagrams/architecture/` 的常駐文件，由 planner 排進 technical-writer 的 task。

## 資料模型異動

本次無資料模型異動。`scenario-ledger.json` 是 repo 裡的設定檔，不是資料庫表，不經 Alembic。

## 權限檢查點

- 產品的授權與欄位遮蔽：不涉及，沒有端點或回應欄位改變
- 測試集答案隔離（Hard Rule 6）：不適用。規格的驗收標準、測試標題與 ledger 都不是標註任務的標準答案，也不出現在標記員能到達的任何地方
- CI 權限：工作流程層維持 `contents: read`；只有 `scenario-coverage` job 在 job 層宣告 `contents: read` 加 `issues: read`，只有它的報告那一步拿到 `GH_TOKEN`；不使用任何 repo secret（Hard Rule 8）。`ci-workflow.test.mjs` 的 C10 釘死這組權限
- 規格頁的寫入權：`docs/specs/` 歸維護者；`check-specs` 只驗格式，不授權任何人改條文（授權範圍見待決問題 12）

## 待決問題的處理

### 技術題的建議（system-analysis 待決問題 3～10、13、14）

| #                                         | 建議                                                                                                                                                                                                                                                                                                                                                                                                                                               | 本設計的落點                       |
| :---------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------- |
| 3 序號位數                                | 採 (a)：至少兩位、超過 99 自然進位，頁內以數值判斷重複；規格與測試兩邊都以 `key`（頁碼加數值）比對，`S07` 與 `S007` 視為同一號                                                                                                                                                                                                                                                                                                                     | §ID 的驗證；檢查器以 `key` 對照    |
| 4 只增不重排                              | 採 (b)：`check-specs.mjs --base <ref>` 的 A0～A3 四條；高水位含 §變更紀錄 中出現過的 ID，擋住刪除後重用；CI 以 `fetch-depth: 2` 加 `--base HEAD^1` 解決淺層 checkout，不改成全歷史                                                                                                                                                                                                                                                                 | §只增不重排                        |
| 5 新舊表頭並存                            | 兩種表頭都接受；有 ID 欄的頁每列都要有 ID；`spec-writing` 範本與 writing-guide 在本 change 改成五欄；新寫的頁從一開始就帶 ID，並由 A0 在 CI 機械地守住；既有頁只在所屬的推出批次才補                                                                                                                                                                                                                                                               | §依表頭找欄、A0                    |
| 6 補充層要不要標                          | 採 (a)：只有完整驗證該條 Then 的測試帶 ID；兩個以上位置群組都有時 ledger 記 `owner`；01-01 預估約 6 筆 `owner` 加 1 筆 `moved`                                                                                                                                                                                                                                                                                                                     | §哪些測試要標、§薄 ledger          |
| 7 多條、迴圈、參數化                      | 並列 `[a][b]`；每次迭代同一條時 ID 寫在標題字面部分；每次迭代不同條時 ID 以字面值放進迭代資料列；pytest 參數化把全部 ID 並列在函式 docstring；ID 不得用運算組出；檢查器只認引號後緊接的標籤                                                                                                                                                                                                                                                        | §測試前綴的文法、§檢查器怎麼找前綴 |
| 8 ledger 位置與格式                       | repo 根目錄 `scenario-ledger.json`，JSON；欄位 `id`、`owner`、`status`、`issue`、`note`                                                                                                                                                                                                                                                                                                                                                            | §薄 ledger                         |
| 9 CI 查 issue 的權限                      | 採 (a)，但放在**獨立的** `scenario-coverage` job，而不是 `specs` job：只有它宣告 `issues: read`，token 用 `github.token`；查不到一律「無法判斷」；回歸測試不連網路                                                                                                                                                                                                                                                                                 | §接手 issue 的狀態、§CI 接線       |
| 10 在哪裡跑、輸入壞掉算不算失敗           | 和 system-analysis 的建議差一處：報告不放 `specs` job，改放新的 `scenario-coverage` job，理由是 `issues: read` 只給需要它的 job；同時在 `specs` job 跑 `--check-input`，讓輸入壞掉在必要的 job 裡就以 2 失敗。有發現一律 0；本次只進 CI 與 `pnpm check:scenarios`，不進 pre-commit 與 `scripts/check.mjs`。`scenario-coverage` 要不要設成分支保護的必要檢查不影響行為（它只在輸入壞掉時失敗，而那已由 `specs` job 擋下），建議擋 CI 之前維持非必要 | §結束碼、§CI 接線                  |
| 13 spec delta 與 acceptance 覆蓋表改用 ID | 同意本次不改，維持名稱                                                                                                                                                                                                                                                                                                                                                                                                                             | 不在本設計範圍                     |
| 14 完整流程寫回哪裡                       | 同意寫進 `testing-agent-rules.mdx`：T3 補「主責層由 `scenario-ledger.json` 的 `owner` 記錄」與前綴文法，附錄改為採用輕量版；ID 的編號規則（只增不重排、刪除寫變更紀錄、新頁帶 ID）寫進 `spec-writing` 的 writing-guide；不寫進 `docs/specs/`                                                                                                                                                                                                       | 交 technical-writer                |

### 留給維護者的題目（system-analysis 待決問題 1、2、11、12）

| #                             | 題目                                                                                                                                                                                                                                                    | 我的看法 |
| :---------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------- |
| 1 本 change 與 #820 的範圍    | 同意 sa 的 (a)：本 change 做檢查器、ledger、兩支既有檢查的 ID 欄支援、CI 接線、01-01 試跑與規則及流程文件；PR 寫 `Refs #820`。技術上第二批只是「另一頁加 ID 欄、再標測試」，不需要再改任何腳本，所以拆開不會有重工                                      |
| 2 試跑基準                    | 同意採 50／0／1。檢查器的摘要列就是那三個數字加「沒對到」與「無法判斷」，驗收可以逐字比對                                                                                                                                                               |
| 11 流程文件是否在本 change 改 | 同意本 change 就改，寫成「該頁已有 ID 欄時，在 `scenario-ledger.json` 寫一筆」。技術上檢查器已經會在 `moved` 的 issue 開著卻已有測試時報 `EXEMPT_WITH_TESTS`、在 issue 關閉時報 `EXPIRED`，所以「補測試時刪掉那一筆」有機械的提醒，流程文件只要寫誰寫入 |
| 12 01-01 加 ID 欄的授權       | 同意 sa 的看法：裁定第 2 項是對「加欄並回填號碼、條文一字不改」這個格式變更的授權。技術上 A0～A3 只約束 ID 欄，不碰 Given／When／Then；格式變更是否越過 `docs/specs/` 的授權界線仍是維護者的決定                                                        |

## 技術待決問題

| #   | 問題                                                                                                                                                                                      | 建議                                                                                                                                                                                                                                                                   |
| :-- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | `openspec/specs/ci-quality-gates/spec.md` Requirement「CI 檢查只有讀取權限且不使用 secret」的 Scenario 寫「job 的權限只有 `contents: read`」，`scenario-coverage` job 多了 `issues: read` | planner 在 spec delta 以 MODIFIED 改寫：新增的 job 只有讀取權限、不使用 repo secret；唯一可以多宣告 `issues: read` 的是執行對照報告的那個 job，token 是內建的 `github.token`。這是 openspec 層的契約，不是維護者的頁面，屬於 system-analysis 待決問題 9 的延伸，不另問 |
| T2  | 規格結構檢查目前沒有 capability 描述它（system-analysis §跨模組依賴）                                                                                                                     | planner 決定新增 capability（例如 `scenario-coverage`）放 ID 欄驗證、只增不重排與對照報告三組 Requirement，或併入 `ci-quality-gates`；本設計兩種都相容                                                                                                                 |
| T3  | `check-flows.mjs` 改用 `stripIgnored()` 後，MDX 註解裡的表格列不再被讀進 Scenario 集合                                                                                                    | 今天沒有任何一頁在註解裡放驗收表格列（`check-specs` 本來就不讀它們），視為修正而非行為改變；回歸測試補一例                                                                                                                                                             |
| T4  | 掃描以 regex 進行，寫在其他字串開頭的標籤也會被計入                                                                                                                                       | 接受；這是裁定第 3 項選擇文字前綴而非框架 marker 的代價，由 code-reviewer 把關                                                                                                                                                                                         |
| T5  | 效能                                                                                                                                                                                      | 掃描三個測試目錄的文字檔與 20 頁規格，一次執行在一秒內；issue 查詢次數等於 ledger 中不重複的 issue 數（01-01 試跑為 1），遠低於內建 token 的流量上限                                                                                                                   |
