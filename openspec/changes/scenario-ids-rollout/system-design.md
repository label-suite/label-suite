# System Design

本 change 是工具與開發流程的變更，沒有後端模組、端點或資料表。範本的 Router → Service → Repository／Model 分層與 FastAPI 的類別圖、序列圖**不適用**；這裡沿用試跑 change（`openspec/changes/archive/2026-11-29-scenario-coverage/system-design.md`，以下稱「試跑 sd」）的改寫：類別圖畫 `scripts/` 底下的模組與匯出的函式，序列圖畫到命令列印出結果、以結束碼返回為止。需求依據是 #820 與 2026-11-30 維護者裁定（`system-analysis.md` §需求依據），沒有 `docs/specs/` 的規格可追溯；下面每個關鍵情境的名稱是建議給 planner 寫 spec delta 時沿用的 Scenario 名稱。

試跑已經把「依表頭找欄、ID 驗證、只增不重排 A0–A3、前綴掃描、薄 ledger、對照報告、CI 接線」做完，本設計只寫這一批**會動到什麼、不必動什麼**，以及 system-analysis 待決問題 3、4、7 的技術選項。凡是寫「沿用」的，細節以試跑 sd 與 `openspec/specs/scenario-coverage/spec.md` 為準，不重抄。

## 設計摘要

| 部分                     | 結論                                                                                                                                                                                                                     |
| :----------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 19 頁加 ID 欄            | **檢查器不必改**：`check-specs.mjs` 依表頭找欄、A1 的高水位在 base 沒有 ID 欄時只看 base 變更紀錄（19 頁目前一個本頁 ID 都沒提過，已以 grep 確認），所以第一次加欄任何回填都通過；`check-flows.mjs` 以名稱對列，不受影響 |
| 「條文一字不改」的驗證   | 試跑以人工 `git diff` 核對 51 列；2,002 列不適合人工。提兩個做法（見 §加欄不改條文的驗證），建議一次性的比對命令，不加常駐規則                                                                                           |
| 回填前綴                 | **檢查器不必改**：前綴文法、四個位置群組、`TAG_RE` 都已支援三位數序號與跨頁並列（`[01-01-S05][01-05-S03]`）；Vitest 在 `frontend/src` 群組已被掃描，待決問題 5 怎麼決定都不需要改程式，只影響要標哪些測試                |
| ledger                   | 格式沿用；待決問題 3 選 (b) 才需要擴充結構。待決問題 4 的補寫用「名稱 → ID」的對照流程，見 §歷次移交補寫的技術做法                                                                                                       |
| 報告可讀性（待決問題 3） | 列出 (a)–(e) 的實作方式、對現有 Requirement 的影響與成本；判定不變的只有 (a)、(d)、(e)                                                                                                                                   |
| 刪號重發（待決問題 7）   | 設計 (b)「改名要在這次新增的變更紀錄寫出 ID」與 (c)「固定寫法的刪除紀錄不得與表上的 ID 並存」，兩條都加在 `checkAppendOnly()`，只在給了 `--base` 時執行；承認兩者都分不出改名與重發，只是把它帶到審查看得到的地方        |
| CI                       | `ci.yml` 不必改：`specs` job 已跑 `check-specs.mjs docs --base HEAD^1` 與 `--check-input`，`scenario-coverage` job 已跑報告。待決問題 3 選 (d) 時，報告那一步要不要帶收合參數見 §CI 接線                                 |
| 結束碼與「只報告」       | 沿用：發現一律以 0 結束、輸入壞掉以 2 結束（2026-11-30 裁定維持只回報）                                                                                                                                                  |

## 分層與類別

FastAPI 的 Router → Service → Repository／Model 分層不適用（沒有後端程式異動）。以下是腳本模組的元件清單與類別圖。

### 元件清單

| 元件                                                                                                                                | 新增／修改／沿用                         | 職責與本次異動                                                                                                                                                                                                   |
| :---------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/specs/` 19 頁（01-02～07-04）                                                                                                 | 修改（格式）                             | §驗收標準 表頭改成 `\| ID \| Scenario \| Given \| When \| Then \|`，依現有列序回填；`updatedAt` 與 §變更紀錄 依試跑 Q12 的寫法。由 `technical-writer` 依 `spec-writing` 寫入                                     |
| `scripts/check-specs.mjs`                                                                                                           | 沿用；待決問題 7 選 (b)／(c) 時修改      | 依表頭找欄、ID 驗證、A0–A3 照舊。選 (b)／(c) 時新增 A4／A5（見 §刪號重發的補強），並新增內部函式 `addedChangelogRows()`；`acceptanceTable()` 不改                                                                |
| `scripts/check-flows.mjs`                                                                                                           | 沿用                                     | 已改用共用的 `scenarios()`，以名稱對列，加欄不影響                                                                                                                                                               |
| `scripts/check-citations.mjs`                                                                                                       | 沿用                                     | 只比對引文是否出現在整段文字裡，不取欄；加欄不改名稱，跨頁引用不受影響                                                                                                                                           |
| `scripts/check-scenario-coverage.mjs`                                                                                               | 沿用；待決問題 3 選 (b)／(c)／(d) 時修改 | 讀規格 ID、掃前綴、讀 ledger、查 issue、分類、印報告照舊。選 (d) 改 `parseArgs()` 與 `formatText()`；選 (b) 另改 `readLedger()` 與 `classify()`；選 (c) 改 `classify()` 與摘要列（見 §報告在大量沒對到時的呈現） |
| `scenario-ledger.json`                                                                                                              | 修改（資料）                             | 加多層完整驗證的 `owner`；待決問題 4、6 決定後加 `moved`／`partial`；選 3(b) 時才有頁面層級的紀錄                                                                                                                |
| `scripts/tests/check-specs.test.mjs`、`scripts/tests/check-scenario-coverage.test.mjs`、`scripts/tests/fixtures/scenario-coverage/` | 有改程式時修改                           | 每個新規則或新參數補正反例；不連網路的做法沿用（`--issues` 或注入 resolver）                                                                                                                                     |
| `.github/workflows/ci.yml`、`scripts/tests/ci-workflow.test.mjs`                                                                    | 沿用                                     | 見 §CI 接線                                                                                                                                                                                                      |
| 三層測試（`backend/tests/**`、`frontend/src/**/*.test.ts(x)`、`e2e/**/*.spec.ts`）                                                  | 修改（標題）                             | 只改 01-02、01-03、01-05、02-01、07-01、07-02、07-03（與 01-04、06-02 的零星）涵蓋測試的標題、`describe` 或 docstring，不改斷言                                                                                  |
| `.claude/skills/spec-writing/references/writing-guide.md`                                                                           | 待決問題 7 選 (b)／(c) 時修改            | 編號規則加「改名時變更紀錄寫出完整 ID」與「刪除紀錄的固定寫法」；交 `technical-writer`                                                                                                                           |

**搜過什麼（R1）**：本批要的能力在試跑都已有落點——表格解析只在 `check-specs.mjs` 的 `acceptanceTable()`（`check-flows.mjs`、`check-scenario-coverage.mjs` 都匯入它）；讀 base 版本只有 `readBaseText()`；取本頁 ID 的文字掃描只有 `idsMentioned()`；變更紀錄的範圍只有 `chapterRange(raw, CHANGELOG_CHAPTER)`。補強刪號重發要的「這次新增的變更紀錄列」目前沒有任何函式提供，`tableRows()` 已能切出表格列，所以只新增一個內部函式組合它們，不另立模組。ID 範圍壓縮（選 3(d) 時）在 `scripts/` 沒有前例（`grep -rn "range" scripts/*.mjs` 只有不相干的行號範圍），寫在 `check-scenario-coverage.mjs` 內、不抽共用（只有一個呼叫點，R4）。

### 類別圖

只畫本次可能新增或修改的成員；`<<conditional>>` 表示只在對應的待決問題選了那個選項時才加。

```mermaid
classDiagram
  class CheckSpecs {
    <<module scripts/check-specs.mjs, unchanged unless Q7 b/c>>
    +acceptanceTable(text: string) AcceptanceTable
    +checkAppendOnly(file: string, raw: string, baseRaw: string, page: string, report: Report) void
    -addedChangelogRows(raw: string, baseRaw: string) ChangelogRow[]
    -checkRenameRecorded(file: string, now: ParsedRow[], then: ParsedRow[], added: ChangelogRow[], report: Report) void
    -checkDeletionNotReused(file: string, now: ParsedRow[], added: ChangelogRow[], page: string, report: Report) void
  }
  class CheckScenarioCoverage {
    <<module scripts/check-scenario-coverage.mjs, unchanged unless Q3 b/c/d>>
    +parseArgs(argv: string[]) Options
    +readLedger(path: string) LedgerEntry[]
    +classify(pages: SpecPage[], scan: Scan, entries: LedgerEntry[], issues: Map~number, IssueState~) CoverageResult
    +formatText(result: CoverageResult, view: ReportView) string
    -compressIds(keys: string[]) string
  }
  class ReportView {
    <<conditional Q3 d>>
    +pages: Set~string~
    +kinds: Set~string~
    +expand: boolean
  }
  class ChangelogRow {
    <<conditional Q7 b/c>>
    +cells: string[]
    +line: number
    +text: string
  }
  class LedgerEntry {
    +id: string
    +owner: string
    +status: string
    +issue: number
    +note: string
  }
  class PageLedgerEntry {
    <<conditional Q3 b>>
    +page: string
    +from: string
    +to: string
    +status: string
    +issue: number
    +note: string
  }
  class PageSummary {
    +page: string
    +total: number
    +covered: number
    +partial: number
    +exempt: number
    +unmatched: number
    +undetermined: number
  }

  CheckScenarioCoverage ..> CheckSpecs : acceptanceTable(), parseScenarioId()
  CheckScenarioCoverage ..> ReportView : formatText()
  CheckScenarioCoverage ..> LedgerEntry
  CheckScenarioCoverage ..> PageLedgerEntry : readLedger()
  CheckScenarioCoverage ..> PageSummary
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
  AO --> A2["A2 base 沒有 ID → 不觸發"]
  AO --> A3["A3 base 沒有 ID → 不觸發"]
  P --> CF["check-flows.mjs<br/>以名稱對走查對應"]
  P --> CC["check-scenario-coverage.mjs --check-input<br/>20 頁 ID 都讀得懂"]
  P --> R["check-scenario-coverage.mjs<br/>20 頁摘要與發現"]
```

要點：

- **A1 的前提要守住**：高水位取 base 變更紀錄裡提到的本頁 ID。加欄那一列變更紀錄若寫成「`02-01-S01`～`02-01-S90`」，下一張 PR 的高水位就是 90，等於表格最大號，沒有副作用；但若誤寫了超過列數的號（例如打錯成 `02-01-S900`），之後新條目都得從 S901 起。建議加欄那一列照 01-01 的前例只寫「N 列依現有列序從 1 起填號」，不列 ID
- **序號超過 99**：03-02（214）、03-03（330）、04-01（193）、04-02（289）、05-02（188）會用到三位數；`SCENARIO_ID_RE` 是 `\d{2,}`、前綴的 `TAG_RE` 也是，`S100` 起自然進位（試跑 Q3），S01～S99 保持兩位，不補成三位
- **`--check-input` 在必要的 `specs` job**：20 頁任何一頁 ID 解析失敗都會讓它以 2 結束；`check-specs` 那一步排在它前面，會先以 1 結束並給出逐列訊息
- **跨頁引用與走查對應**：都以 Scenario 名稱比對，名稱不動就不受影響；條文誤改一字才會壞，這由下一節的驗證守

### 加欄不改條文的驗證

試跑以人工核對 `git diff`（試跑 tasks 5.1）；本批 2,002 列。兩個做法：

| 做法                                                                                                                                                                                                                                                                                                                                                                                | 成本                                                                                                                                                                                                                        | 風險                                                                                                   |
| :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| **(甲) 一次性比對命令（建議）**：在 tasks 與 acceptance 的驗證步驟寫一段 `node --input-type=module -e` 命令，匯入 `check-specs.mjs` 的 `acceptanceTable`、`stripIgnored`，對每頁以 `git show origin/main:<頁>` 取舊表、讀工作目錄取新表，斷言：列數相同、表頭去掉 `ID` 後相同、每一列去掉 ID 那一格後逐格相同（格內容先 trim，Prettier 重新對齊表格不影響）、ID 依列序為 S01 起連號 | 不進 repo、不加維護負擔；`acceptanceTable()` 的列目前只回 `{ id, name, line }`，命令要自己用同一套切法（以 `\|` 切、trim）取整列，或用 `stripIgnored` 後的文字自行切表——全部頁面都沒有跳脫的 `\|`（已 grep 確認），切法單純 | 只在這張 PR 驗一次；之後沒有新的「無 ID 欄 → 有 ID 欄」轉換（20 頁全部有欄，新頁由 A0 要求一開始就有） |
| (乙) 常駐規則 A4′：`checkAppendOnly()` 在「base 沒有 ID 欄、現在有」時做同樣的逐列比對，不合就 ERROR                                                                                                                                                                                                                                                                                | `acceptanceTable()` 的列要多回 `cells`；規則加一條、回歸測試加正反例                                                                                                                                                        | 推出完成後再也不會觸發，成為死碼（R4）；但若日後真有頁面被移除 ID 欄再加回，它會擋下改字               |

`specs/scenario-coverage` 的「01-01 加欄不改條文」那一類 Scenario，planner 可以照試跑的寫法為本批寫一條「19 頁加欄不改條文」，驗證方式指向 (甲) 的命令。

### 報告在大量沒對到時的呈現（待決問題 3）

現況（`formatText()`）：橫幅、每頁一行摘要、每個發現一行、總數。推出後約 1,500 條以上 `UNMATCHED` 會各占一行，把 `UNKNOWN_ID`、`MALFORMED`、`NO_OWNER`、`EXPIRED` 等真正要處理的發現淹沒。各選項的技術做法：

| 選項                     | 實作                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 改的 Requirement（`specs/scenario-coverage`）                                                                                                  | 成本                                                                                                                   | 會不會把未判斷當通過                                                                                                                                       |
| :----------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (a) 維持                 | 不改                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 無                                                                                                                                             | 零                                                                                                                     | 不會；但約 1,500 行的報告實際上沒人讀                                                                                                                      |
| (b) 頁面或範圍層級的豁免 | ledger 新增一種紀錄 `{ "page": "03-02", "from": "03-02-S01", "to": "03-02-S120", "status": "moved", "issue": 759, "note": … }`（`from`／`to` 可省略表示整頁）；`readLedger()` 驗證：`page` 與 `id` 互斥、範圍落在本頁、同頁範圍不重疊、與逐條紀錄不重疊；`classify()` 對落在範圍內、沒有標註的 ID 給 `exempt`，有標註的照舊算涵蓋並對每個範圍報一次 `EXEMPT_WITH_TESTS`；接手 issue 關閉時範圍整段失效，該段每條改回 `UNMATCHED`，另報一筆 `EXPIRED`（主體是頁碼與範圍） | 「ledger 只記例外且結構固定」MODIFIED；「豁免只在接手 issue 開著時有效」MODIFIED（多了範圍的主體）                                             | 中高：ledger 驗證規則多四條、分類多一個分支、回歸測試約十例；每張 Feature 開工或拆單時要維護範圍                       | 不會（豁免仍綁在開著的 issue 上）；拆成多張子單的頁（03-02、03-03、04-01、04-02、05-02）要先把驗收列分給子單才寫得出範圍，而子單本文是以 Scenario 名稱列的 |
| (c) 自動判定未開始的頁   | `classify()`：一頁沒有任何標註、也沒有任何 ledger 紀錄時，該頁每條狀態記為新的 `unstarted`，不逐條報 `UNMATCHED`，改報一筆 `PAGE_UNSTARTED`；摘要列多一個 `unstarted` 計數                                                                                                                                                                                                                                                                                               | 「對照報告列出每一種不一致」MODIFIED；摘要列的字面值改變，「01-01 試跑的摘要與基準一致」的 THEN 要跟著改（01-01 的計數多一欄 0）               | 低：一個分支、一種新 kind、摘要列多一欄                                                                                | **有風險**：一頁的前綴全數遺失（例如重構時改掉標題）會被當成「未開始」而只剩一行；01-05、02-01、06-02 這類部分實作的頁照樣逐條吵                           |
| (d) 只改輸出             | 判定與 `--json` 都不變。文字報告的 `UNMATCHED` 依頁收合成一行：`UNMATCHED          03-02  214 of 214  S01–S214`（連續號以數值壓成範圍，`compressIds()`）；其他種類照舊逐條。新增參數 `--expand`（`UNMATCHED` 逐條印，即現狀）、`--page <NN-NN[,NN-NN…]>`、`--kind <KIND[,KIND…]>`；有篩選時最後一行寫成 `N finding(s) shown of M`，總數永遠印出                                                                                                                          | 「對照報告列出每一種不一致」MODIFIED（文字報告的收合）；「對照報告只報告，輸入壞掉才失敗」補「未知的 `--kind`、格式不合的 `--page` 以 2 結束」 | 低：`parseArgs()` 多三個參數、`formatText()` 多一個收合分支、回歸測試約六例；ledger 與分類完全不動                     | 不會：只改排版，每條的狀態與摘要計數不變                                                                                                                   |
| (e) 逐條補 `moved`       | 不改程式；ledger 加約 1,500 筆，每筆一張接手 issue                                                                                                                                                                                                                                                                                                                                                                                                                       | 無                                                                                                                                             | 程式零；資料面極高，且 03-02 等大頁的子單以名稱列驗收，要逐條換成 ID；`gh` 查詢次數等於不重複的接手 issue 數，約 30 張 | 不會；但推翻「薄 ledger」                                                                                                                                  |

**sd 的看法（決定在維護者）**：技術上 (d) 風險最低，因為它不碰判定，不會讓任何一條「看起來像涵蓋」；它也和 (b) 相容，日後若要真正的頁面層級豁免，可在 (d) 之上再加。(c) 的自動判定在前綴遺失時會安靜，與 `agent-rule-enforcement`「無法判斷不得回報為通過」的精神有張力。

選 (d) 時的文字報告示意：

```text
check-scenario-coverage: report only, findings do not fail the run
01-01  51 scenarios  covered 50  partial 0  exempt 1  unmatched 0  undetermined 0
02-01  90 scenarios  covered 13  partial 10  exempt 0  unmatched 67  undetermined 0
03-02  214 scenarios  covered 0  partial 0  exempt 0  unmatched 214  undetermined 0
…
UNMATCHED          02-01  67 of 90  S14–S20, S25, S31–S90
UNMATCHED          03-02  214 of 214  S01–S214
NO_OWNER           01-02-S07  tagged in backend/tests/integration, e2e; name an owner
EXPIRED            07-01-S12  #725 is closed; add the test or rewrite the ledger entry
check-scenario-coverage: 1624 finding(s)
```

（數字是示意，不是預測。）發現總數仍以逐條計，收合只改行數，所以總數與 `--json` 的 `findings` 長度一致。

### 歷次移交補寫的技術做法（待決問題 4）

不論選 (a) 全補或 (c) 只補部分驗證，補寫都需要把歷次 change 以 **Scenario 名稱**記錄的移交轉成 **ID**：

```mermaid
flowchart TD
  S1[已歸檔 change 的<br/>clarification 移出表、acceptance 部分驗證列<br/>以 規格編號 加 Scenario 名稱 記錄] --> S2[在加完 ID 欄的頁上<br/>以名稱查 acceptanceTable 的列]
  S2 --> S3{查得到}
  S3 -- 是 --> S4[取得 ID]
  S3 -- 否：之後改過名 --> S5[查該頁 §變更紀錄 的新舊名稱<br/>人工對到 ID]
  S4 & S5 --> S6{接手 issue 開著}
  S6 -- 是 --> S7[寫一筆 moved 或 partial<br/>issue 與 note 寫明出自哪個 change]
  S6 -- 否：例 07-01 移給 #722、#725 --> S8[查接手 change 的測試<br/>有完整驗證：帶前綴，不寫 ledger<br/>沒有：照待決問題 6 的決議處理]
  S7 & S8 --> S9[pnpm check:scenarios 確認沒有<br/>EXPIRED、ISSUE_MISSING、LEDGER_UNKNOWN_ID]
```

- 「名稱 → ID」用一次性的命令做（同 §加欄不改條文的驗證 的 (甲)，匯入 `acceptanceTable()`），結果由實作角色寫進 ledger；不新增常駐腳本（只用一次，R4）
- 筆數估計（依 system-analysis §現況盤點）：(a) 約 02-01 移出 67 加部分 10、07-01 移出 32、01-03 移出 4（屬 06-01）、07-02 與 07-03 各 1～2，再加各接手 issue 的零星，合計一百出頭；(c) 約 10 筆
- 每筆的 `note` 以英文寫一句來由（例「Moved out by the archived sidebar-nav clarification; tracked in #730.」），與現有七筆一致
- 07-01 移給 #722、#725 的 6 列：補寫成 `moved` 會立刻 `EXPIRED`，所以流程圖把「接手 issue 已關」分到另一支，不寫 ledger
- 不論 3 選哪個，(a) 寫進的 `moved` 條目在報告裡是 `exempt`，不會出現在 `UNMATCHED` 的收合行裡；(b) 不補寫時這些條目就是 `UNMATCHED`

### 刪號重發的補強（待決問題 7）

system-analysis 已說明 A1–A3 在「同一張 PR 刪掉 `S05` 甲、把 `S05` 給新的乙」時與合法改名在比對上完全相同。(b)、(c) 的技術設計如下，兩條都放在 `checkAppendOnly()` 內、只在給了 `--base` 時執行（本機不帶 `--base` 時照舊印 `APPEND_ONLY_UNCHECKED`），也只對 base 與現在都有 ID 欄的頁執行——所以本批第一次加欄的 19 頁不會觸發。

**「這次新增的變更紀錄列」**：`addedChangelogRows(raw, baseRaw)` 以 `tableRows()` 取現在與 base 的 §變更紀錄 表格列，以整列 trim 後的文字當鍵做多重集合相減，剩下的就是這次新增或改寫的列。用「這次新增」而不是整段，是因為 base 的變更紀錄可能早就提過同一個號（例如上次改名時），用整段比對會讓這次的改名不寫紀錄也通過。

| 規則                                | 判斷                                                                                                                                                                                                                             | ERROR                                                                                                      |
| :---------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------- |
| A4 改名要寫出 ID（選項 (b)）        | 同一個 key 在 base 與現在都存在、名稱不同時，這次新增的變更紀錄列裡必須出現該完整 ID（以既有的 `ANY_SCENARIO_ID_RE` 掃描）                                                                                                       | `Scenario 02-01-S05 was renamed from "甲" to "乙"; record 02-01-S05 in a new row of ## 變更紀錄`           |
| A5 記了刪除就不得再出現（選項 (c)） | 這次新增的變更紀錄列裡，以固定寫法記為刪除的本頁 ID，不得出現在現在的表上。固定寫法建議為「刪除 `NN-NN-Snn`」（緊接一個空白或全形標點後接原名稱），檢查以 `/刪除\s*`?(\d{2}-\d{2}-S\d{2,})`?/g` 擷取；寫法的定案交 writing-guide | `ID 02-01-S05 is recorded as removed in ## 變更紀錄 but is still in the table; issue a new number instead` |

- **兩條互補但都不能證明**：A4 讓重發者至少留下一筆「改名」紀錄，審查看得到 ID 與新舊名稱；A5 抓得到「照規矩記了刪除、又順手重用號碼」，抓不到沒記刪除的人。兩者都分不出「真的改名」與「換了一條卻說是改名」；system-analysis 的 (d) 以相似度猜測會誤判，不採
- **A2 要不要一起收緊**：A2 現在只要求刪掉的 ID 出現在**現在整段**變更紀錄裡。若 base 早就提過該號（例如曾改名），刪除時不寫紀錄也通過。選 (c) 時可順便把 A2 改成「這次新增的列裡以固定寫法記錄刪除」，讓刪除紀錄只有一種寫法、A5 才有可靠的輸入；代價是既有的「刪除並記錄後的 ID 照樣通過」那條 Scenario 的寫法要跟著 MODIFIED。這是 (c) 的附帶選項，列在 §技術待決問題 T2
- **同一張 PR 內各 commit 的中間狀態**：CI 比的是合併結果對 base，看不到；兩條都不處理這一點，也無法處理
- **成本**：`check-specs.mjs` 約多 60 行（兩個比對、一個新增列的計算）；回歸測試每條各補「觸發」「改名有記 ID 通過」「base 變更紀錄已提過但這次沒記仍觸發」三例；writing-guide 的 §驗收標準 ID 欄編號規則與 §變更標示「新增一列表格」那條各改一句；`specs/scenario-coverage`「已發出的 ID 只增不重排」MODIFIED，加兩條 Scenario

### CI 接線

`ci.yml` 與 `ci-workflow.test.mjs` 不必改：`specs` job 的步驟（三支檢查器的回歸測試、`check-specs.mjs docs --base HEAD^1`、`check-flows.mjs`、`check-scenario-coverage.mjs --check-input`）與 `scenario-coverage` job 的權限、`GH_TOKEN` 都沿用。

- 選 3(d) 時：`scenario-coverage` job 的報告那一步維持不帶參數（即收合後的預設輸出）；需要逐條看的人本機加 `--expand`。`ci-workflow.test.mjs` 的斷言是「不帶 `--offline`、`--issues`、`--check-input`」，不因此要改
- 三層測試只改標題，會觸發 `backend`、`frontend`、`e2e` 各自的條件 job（依路徑），lint、型別檢查與測試照跑；前綴不改斷言，結果應與改前相同
- issue 查詢次數：`resolveIssues()` 每個不重複編號查一次。現況 ledger 只有 #726；本批若照 4(a) 補寫，約 25～30 張接手 issue，序列執行，正常情況下幾秒；網路卡住時每張最多等 15 秒逾時，最壞約七分鐘——仍在 job 的預設逾時內，但若在意，可在 §技術待決問題 T4 討論是否縮短逾時

## 關鍵情境

參與者由左到右：呼叫者（開發者、CI 步驟或驗收角色）→ 命令列進入點 → 模組函式 → 檔案系統、`git`、`gh`。畫到印出結果並以結束碼返回為止。標 `（條件）` 的情境只在對應待決問題選了那個選項時成立。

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
  CS->>CS: checkAppendOnly(): base 無 ID → A2、A3 不觸發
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
  FS-->>CLI: TagHit[]（01-01 與回填的 7 頁）、MALFORMED
  CLI->>FS: readLedger()
  CLI->>R: resolveIssues(不重複的接手 issue)
  loop 每張 issue 一次
    R->>GH: gh api repos/{owner}/{repo}/issues/N
    alt 查不到（沒有 gh、離線、403、逾時）
      R-->>CLI: unknown → UNDETERMINED，豁免不算有效
    else 404／410 或是 PR
      R-->>CLI: missing → ISSUE_MISSING
    else
      GH-->>R: open／closed
    end
  end
  CLI->>CLI: classify(): 每條一個狀態與發現
  CLI-->>Caller: 20 行摘要 + 發現 + N finding(s)（exit 0）
```

### Scenario: 對照報告依頁收合沒對到的條目（條件：待決問題 3 選 (d)）

```mermaid
sequenceDiagram
  participant Caller as 開發者或 CI
  participant CLI as check-scenario-coverage.mjs
  Caller->>CLI: pnpm check:scenarios [--expand] [--page 03-02] [--kind NO_OWNER]
  CLI->>CLI: parseArgs()
  alt 未知的 --kind、--page 不是 NN-NN、缺值
    CLI-->>Caller: check-scenario-coverage: 原因（exit 2）
  end
  CLI->>CLI: checkCoverage(): 判定與現在相同
  alt --json
    CLI-->>Caller: { pages, findings }（不收合；有篩選時只含選到的頁與種類）
  else 文字
    CLI->>CLI: formatText(): 依 --page 篩摘要列、依 --kind 篩發現
    opt 沒有 --expand
      CLI->>CLI: UNMATCHED 依頁收合：compressIds() 壓成 S01–S20, S25
    end
    CLI-->>Caller: 摘要 + 發現 + "N finding(s) shown of M"（exit 0）
  end
```

### Scenario: 同一個 ID 改名時變更紀錄要寫出該 ID（條件：待決問題 7 選 (b)）

```mermaid
sequenceDiagram
  participant Caller as CI specs job
  participant CS as check-specs.mjs
  participant Git as git
  Caller->>CS: node scripts/check-specs.mjs docs --base HEAD^1
  CS->>Git: show HEAD^1:<頁>
  CS->>CS: checkAppendOnly(): base 與現在都有 ID 欄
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

### Scenario: 記錄為刪除的 ID 又出現在表上（條件：待決問題 7 選 (c)）

```mermaid
sequenceDiagram
  participant Caller as CI specs job
  participant CS as check-specs.mjs
  Caller->>CS: node scripts/check-specs.mjs docs --base HEAD^1
  CS->>CS: addedChangelogRows()
  CS->>CS: 擷取新增列中「刪除 NN-NN-Snn」的本頁 ID
  loop 每個記為刪除的 ID
    alt 現在的表上仍有同一個 key
      CS->>CS: report.error(A5 recorded as removed but still in the table)
    end
  end
  opt 同時收緊 A2（T2 選是）
    CS->>CS: base 有、現在沒有的 ID 必須在新增列裡以固定寫法記錄
  end
  CS-->>Caller: 有 ERROR → exit 1；否則 docs OK（exit 0）
```

### Scenario: 多層都完整驗證的條目要求 ledger 指定主責層

沿用試跑 sd 的「同一條在兩層都有測試時要求 ledger 指定主責層」，判定不變；本批的差別只在資料量（01-02、01-03、01-05 的後端整合加 Playwright 粗估數十筆）。不另畫圖。

## 常駐文件異動

本次無常駐文件異動：沒有後端模組、`app/core/` 基礎建設、端點、錯誤碼或資料表的變更，`docs/diagrams/architecture/` 底下的 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx` 都不動。會改的是 `docs/specs/` 19 頁的表格格式（維護者已於 2026-11-30 裁定授權）、`scenario-ledger.json`，以及視待決問題而定的 `testing-agent-rules.mdx`、`spec-writing` 的 writing-guide，它們不屬於 `docs/diagrams/architecture/` 的常駐文件，由 planner 排進 `technical-writer` 的 task。

## 資料模型異動

本次無資料模型異動。`scenario-ledger.json` 是 repo 裡的設定檔，不是資料庫表，不經 Alembic；選 3(b) 擴充的是它的 JSON 結構，驗證在 `readLedger()`。

## 權限檢查點

- 產品的授權與欄位遮蔽：不涉及，沒有端點或回應欄位改變
- 測試集答案隔離（Hard Rule 6）：不適用。規格的驗收標準、測試標題與 ledger 都不是標註任務的標準答案，也不出現在標記員能到達的地方
- 任務設定驅動（Hard Rule 5）：不適用，不碰任務類型
- CI 權限：沿用；只有 `scenario-coverage` job 有 `issues: read`，只有報告那一步拿到內建的 `GH_TOKEN`，不使用 repo secret。本設計任何選項都不新增權限
- 規格頁的寫入權：`docs/specs/` 歸維護者；19 頁只加 ID 欄的授權來自 2026-11-30 裁定。檢查器只驗格式，不授權改條文；待決問題 7 的 A4／A5 只約束 ID 與變更紀錄，不碰 Given／When／Then

## 待決問題的處理

### 技術題（system-analysis 待決問題 3、4、7）

三題的選項都會改變 `specs/scenario-coverage` 的可測契約或流程寫法，所以本設計只列技術做法與成本，選擇留給 clarification。

| #              | 技術上的結論                                                                                                                                                                                                                              | 本設計的落點              |
| :------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------ |
| 3 報告可讀性   | (a)、(d)、(e) 不改判定；(b)、(c) 改判定與 ledger 或摘要列。(d) 成本最低、不會讓任何一條看起來像涵蓋、可與 (b) 疊加；(c) 在前綴遺失時會安靜。sd 的看法偏 (d)，決定在維護者                                                                 | §報告在大量沒對到時的呈現 |
| 4 歷次移交補寫 | 技術上三個選項都可行，差在筆數（約一百出頭、或約 10）與審查量；共同的前置是「名稱 → ID」的一次性對照；接手 issue 已關的 6 列不寫 ledger，改走待決問題 6 的路徑。與 3 的關係：選 3(b) 時，整條移出的條目也可以改用範圍紀錄，4 的筆數會再降 | §歷次移交補寫的技術做法   |
| 7 刪號重發     | (b) 為 A4、(c) 為 A5，都在 `checkAppendOnly()`，只在有 `--base` 且兩邊都有 ID 欄時執行；都只把問題帶到審查，分不出改名與重發。附帶 T2（是否同時收緊 A2）。同意 sa 建議 (b) 加 (c) 在技術上可行、成本小                                    | §刪號重發的補強           |

### 留給維護者的題目（system-analysis 待決問題 1、2、5、6、8）

| #                      | 技術面的補充                                                                                                                                                                                                                                                                                      |
| :--------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 切幾個 change／PR    | 技術上一張 PR 可行：19 頁加欄、前綴回填、ledger、檢查器改動彼此不衝突，依 tasks 分組各自提交即可；CI 只在 PR 頂端跑，分組提交的中間狀態不各自驗，所以每組的驗證命令要在 tasks 寫明並由實作角色本機跑。若檢查器有改（3(b)(c)(d) 或 7），建議那一組排在最前，讓後面加欄與回填的提交都在新檢查器下驗 |
| 2 是否擋 CI            | 本設計任何選項都不改結束碼。若日後要擋，`--json` 的 `findings` 已是完整清單，可在那時加一個讓發現以 1 結束的參數（試跑 sd 已記，本次不預做）。「誤報」能由工具量到的只有 `UNKNOWN_ID`／`MALFORMED` 這類解析問題；「缺口其實有測試」需要人工查證，工具量不到                                       |
| 5 Vitest 標不標        | 不需要改程式：`frontend/src` 群組已被掃描，`owner` 的 `unit`／`integration` 都對到它。決定只影響要改標題的測試數與 `owner` 筆數                                                                                                                                                                   |
| 6 找不到完整驗證的測試 | 不需要改程式；(a) 走 `partial` 加開著的接手 issue，報告的判定已支援；(c) 只影響要標哪些測試                                                                                                                                                                                                       |
| 8 來源與覆蓋表改用 ID  | 本設計不涉及；選 (b)／(c) 時目前沒有任何檢查器讀 spec delta 的「來源：」或 acceptance 覆蓋表，日後若要機器核對「ID 與名稱一致」需另開工作                                                                                                                                                         |

## 技術待決問題

| #   | 問題                                                                                | 建議                                                                                                                                                                                                                                         |
| :-- | :---------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | 19 頁「加欄不改條文」用什麼驗證                                                     | 採 (甲) 一次性比對命令，寫進 tasks 與 acceptance 的驗證步驟；不加常駐規則，因為推出後不會再有「無 ID 欄 → 有 ID 欄」的轉換（R4）。若 planner 或 design-reviewer 認為要留在 CI，改採 (乙)，成本是 `acceptanceTable()` 多回 `cells` 與一條規則 |
| T2  | 選 7(c) 時，A2 要不要同時收緊成「這次新增的變更紀錄列裡以固定寫法記錄刪除」         | 建議一起收緊：否則刪除紀錄有兩種寫法（任意提及與固定寫法），A5 的輸入不可靠；代價是「刪除並記錄後的 ID 照樣通過」MODIFIED。不選 7(c) 時此題不成立。屬 7 的附帶選項，clarification 問 7 時一併列出即可                                        |
| T3  | 加欄那一列 §變更紀錄 若列出 ID 範圍，會成為下一張 PR 的 A1 高水位                   | 照 01-01 前例只寫「N 列依現有列序從 1 起填號」，不列 ID；這是寫法約定，交 `technical-writer`，不需改檢查器                                                                                                                                   |
| T4  | 接手 issue 增加到約 25～30 張時，網路卡住的最壞耗時約七分鐘（每張 15 秒逾時、序列） | 接受：正常情況下幾秒，且失敗一律報 `UNDETERMINED` 不會誤判；不改逾時、不加並行（R4）。若選 4(b)，ledger 的 issue 數維持個位數，此題不成立                                                                                                    |
| T5  | 選 3(d) 時，`--page`／`--kind` 的篩選要不要也套用在 `--json`                        | 建議套用（兩種輸出看到同一組資料），但 `--json` 不收合；日後擋 CI 讀 `--json` 時不得帶篩選，這一點寫進那時的 change                                                                                                                          |
| T6  | 效能                                                                                | `check-specs --base` 對每頁 spec 已各跑一次 `git cat-file` 與 `git show`（20 頁約 40 個子行程），本批不增加；對照檢查器讀約 2,053 個 ID 與三個測試目錄，一次在數秒內                                                                         |
