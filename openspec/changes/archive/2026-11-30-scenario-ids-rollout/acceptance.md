## 驗收：scenario-ids-rollout

結論：**通過**

- Issue：#820；PR：#856（本文寫 `Closes #820`，clarification Q2）
- 驗收的 commit：`1a00590cfdcda0652d4497962b9a1f0fffc1bcf2`（分支 `feat/scenario-ids-rollout`）。與 `origin/main` 的 merge-base 是 `7a7be108`；`origin/main` 之後多了 `0bf37032`（#855），只改 `AGENTS.md` 與 `.claude/skills/issue-dispatch/SKILL.md`，沒有碰 `docs/specs/`、`scripts/` 或任何測試，不影響下列比較
- 驗收日：2026-11-30；本機 Node v22.23.3；`gh` 已登入，#726 為 OPEN
- 本 change 沒有 API、資料表、畫面或部署變更：`backend/app`、`frontend/src` 的非測試檔對 `origin/main` 無差異（`git diff --name-only origin/main...HEAD -- backend frontend e2e` 只列出 `tests/`、`*.test.ts(x)`、`*.spec.ts`）。測試檔的差異只有標題、`describe` 標題、docstring 開頭的 `[NN-NN-Snn]`，迭代資料多一個字面值 `tag` 欄位，以及 Prettier 因標題變長而重排的行；斷言與測試行為未改。所以 **API 角色呼叫、遮蔽欄位、Playwright 畫面四態、cookie 與 storage 檢查都不適用**，以既有測試全綠確認沒有退步

### Scenario 結果

證據欄的檔名都在 `scripts/tests/` 下，引號內是 `node:test` 的測試名稱；全部在 `node --test scripts/tests/*.test.mjs`（813 pass／0 fail）中通過。「實地」是在本 worktree（或它的 `git clone --shared` 拋棄式複本，見下方「負向實測」）上對真實 repo 執行的結果。本 change 的 Scenario 是腳本、規格頁結構與文件的行為，不對應 `docs/specs/` 的驗收標準，「對應來源」一欄以 #820 任務項目與 clarification 決議代替。

#### 已定案的規格頁都帶 ID 欄（ADDED）

| Scenario                                | 對應來源        | 證據                                                                                                                                                                                                                                                                                                                                                          | 結果 |
| :-------------------------------------- | :-------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| 推出後已定案的規格頁都有 ID 欄          | #820 任務 2；Q1 | 實地腳本：讀 `docs/specs/*/index.mdx` 中徽章為「已定案」的列，共 **20 頁**；每頁以 `acceptanceTable()` 取表，表頭全是 `\| ID \| Scenario \| Given \| When \| Then \|`，第 k 列 ID 為 `NN-NN-S` 加 `padStart(2)` 的 k，**20 頁 0 頁不符**。例：03-03 第 9 列 `03-03-S09`、第 100 列 `03-03-S100`、末列 `03-03-S330`；03-02、04-01、04-02、05-02 同樣進到三位數 | 通過 |
| 19 頁加欄不改條文                       | #820 任務 2；T1 | tasks.md 共用指令的「加欄比對命令」以 19 頁（`git diff --name-only origin/main...HEAD -- docs/specs`，扣掉 01-01）為參數：`19 page(s) unchanged apart from the ID column`、exit 0。反例：同一命令對 01-01 跑 → `docs/specs/01-account/01-login.mdx: origin/main already has an ID column`、exit 1（命令會失敗，不是空跑）                                     | 通過 |
| 19 頁第一次加上 ID 欄時結構檢查照樣通過 | #820 任務 2；Q7 | 實地 `pnpm check:specs --base origin/main` → `check-specs: docs OK`、exit 0；回歸「the A2, A4 and A5 rules do not run when the base has no ID column」「adding the ID column for the first time accepts any backfill」；PR CI `specs`（`--base HEAD^1`）pass                                                                                                  | 通過 |
| 加欄的變更紀錄不列 ID 範圍              | T3              | 加欄比對命令對每頁斷言「表格以外只多一列 §變更紀錄，且不含 `NN-NN-S\d{2,}`」並通過；逐頁讀出新增的那一列：19 列都寫「表格最前面加一欄 ID，N 列依現有列序從 1 起填號」「Scenario、Given、When、Then 的文字一字未改」「**無新決議，條文一字未改**」，N 與該頁列數一致（71、53、67、47、90、68、214、330、193、289、39、188、48、61、67、73、84、11、9）         | 通過 |
| 推出後對照報告涵蓋全部 20 頁且不擋 CI   | #820 任務 4     | 實地 `pnpm check:scenarios`：20 行每頁摘要、exit 0；每頁的 Scenario 數與 `acceptanceTable()` 列數逐頁相等（上方腳本以 `--json` 的 `pages[].total` 比對，0 頁不符）；PR CI `scenario-coverage` pass，job log 有 20 行摘要                                                                                                                                      | 通過 |

#### 文字報告依頁收合沒對到的條目（ADDED）

| Scenario                           | 對應來源 | 證據                                                                                                                                                                                                                                                                                                        | 結果 |
| :--------------------------------- | :------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 同一頁的沒對到收合成一行           | Q3       | 「the unmatched rows of one page fold into a single line」（斷言恰為 `UNMATCHED          02-01  68 of 90  S14–S20, S25, S31–S90`）；實地預設輸出每頁一行收合，例 `UNMATCHED          01-02  10 of 71  S20–S21, S33, S41, S43, S51, S53–S54, S57–S58`，報告中沒有單獨的 `UNMATCHED 01-02-Snn` 行             | 通過 |
| 其他種類照舊逐則列出               | Q3       | 「other kinds are still listed one per line」                                                                                                                                                                                                                                                               | 通過 |
| 指定 expand 時逐則列出沒對到的條目 | Q3       | 「--expand lists every unmatched row with its scenario name」；實地 `--expand --page 01-02` → `UNMATCHED          01-02-S20  驗證連結不能用時的訊息` 等 10 行，沒有 `of 71` 收合行                                                                                                                          | 通過 |
| 收合不改變發現總數                 | Q3       | 「folding changes neither the finding count nor the summaries」；實地：預設與 `--expand` 最後一行都是 `check-scenario-coverage: 1811 finding(s)`，`--expand` 有 1811 行 `UNMATCHED`、預設 19 行收合；`--json` 的 `findings.length` 1811、`totalFindings` 1811；預設與 `--expand` 的 20 行摘要 `diff` 無差異 | 通過 |

#### 對照報告可依頁與種類篩選（ADDED）

| Scenario                         | 對應來源 | 證據                                                                                                                                                                                                                                                                           | 結果 |
| :------------------------------- | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 只看一頁                         | Q3       | 「--page keeps only that page's summary and findings」；實地 `--page 02-01` → 只有 02-01 摘要、一行 `UNMATCHED          02-01  79 of 90  …`、最後一行 `check-scenario-coverage: 79 finding(s) shown of 1811`、exit 0                                                           | 通過 |
| 只看某些種類                     | Q3       | 「--kind keeps every summary and only the findings of those kinds」；實地 `--kind NO_OWNER,EXPIRED` → 20 行摘要都在、0 則發現、`check-scenario-coverage: 0 finding(s) shown of 1811`                                                                                           | 通過 |
| JSON 輸出套用篩選且附總數        | T5       | 「--json applies the filters, does not fold, and carries the total」；實地 `--json --page 01-01` → `pages` 只有 `01-01`、`findings` 0、`totalFindings` 1811；`--json --page 02-01` → `findings` 79 則、全是 `UNMATCHED` 且 ID 都屬 02-01（逐則，不收合）、`totalFindings` 1811 | 通過 |
| 沒有 ID 的發現依標籤歸頁         | T5       | 「findings without an ID are placed by the page their tag or entry names」（斷言保留 `[02-01-S999]` 的 `UNKNOWN_ID` 與 `[1-1-S7]` 的 `MALFORMED`、不含 `01-01-S88`）                                                                                                           | 通過 |
| 讀得出頁碼的格式不合標籤依頁篩選 | T5       | 「a malformed tag whose page can be read is filtered by that page」                                                                                                                                                                                                            | 通過 |
| 沒有篩選時最後一行不變           | Q3       | 「without a filter the last line has no shown-of count」；實地預設最後一行 `check-scenario-coverage: 1811 finding(s)`，沒有 `shown of`                                                                                                                                         | 通過 |

#### 改名時這次新增的變更紀錄要寫出 ID（ADDED）

| Scenario                               | 對應來源        | 證據                                                                                                                                         | 結果 |
| :------------------------------------- | :-------------- | :------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 改名卻沒有在新增的變更紀錄寫出 ID      | #820 任務 8；Q7 | 「a rename without the ID in a new changelog row is reported」；負向實測 1                                                                   | 通過 |
| 改名並在新增的列寫出 ID 照樣通過       | Q7              | 「a rename with the ID in a new changelog row passes」「renaming a Scenario under the same ID passes when a new changelog row names the ID」 | 通過 |
| 只有舊的變更紀錄提過該 ID 時仍要求記錄 | Q7              | 「a rename that only an old changelog row mentions is still reported」「an old changelog row realigned with other spacing is not a new row」 | 通過 |
| 沒給基準時不執行改名檢查               | Q7、R7          | 「without --base a rename is not checked and the unchecked line is printed」；負向實測 1 的無 `--base` 那一次                                | 通過 |

#### 記為刪除的 ID 不得仍在表上（ADDED）

| Scenario               | 對應來源 | 證據                                                                                                          | 結果 |
| :--------------------- | :------- | :------------------------------------------------------------------------------------------------------------ | :--- |
| 記了刪除又重用同號     | Q7       | 「an ID recorded as removed but still in the table is reported」                                              | 通過 |
| 位數不同的同號也算重用 | Q7       | 「an ID recorded as removed is matched by value whatever its digit count」；負向實測 2（表上寫 `02-01-S005`） | 通過 |

#### 已發出的 ID 只增不重排（MODIFIED）

| Scenario                               | 對應來源    | 證據                                                                                                                                    | 結果 |
| :------------------------------------- | :---------- | :-------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 新 ID 小於已發出的最高號               | #820 任務 1 | 「a new ID below the highest issued number is reported」                                                                                | 通過 |
| 刪除的 ID 沒有寫進變更紀錄             | Q7、T2      | 「a removed ID that no new changelog row records is reported」；負向實測 3（輸出逐字含 ``record it as 刪除 `01-01-S12` in a new row``） | 通過 |
| 刪除並記錄後的 ID 照樣通過             | Q7          | 「a removed ID recorded as 刪除 in a new changelog row passes」                                                                         | 通過 |
| 只有舊的變更紀錄提過被刪的 ID 不算記錄 | Q7、T2      | 「a removed ID that only an old changelog row mentions is not recorded」                                                                | 通過 |
| 不是固定寫法的刪除紀錄不算記錄         | Q7、T2      | 「a removal written in another wording is not recorded」（另有「a removal outside the changelog table is not recorded」）               | 通過 |
| 刪掉的最高號不能再發給新條目           | #820 任務 1 | 「a deleted top number recorded in the changelog cannot be issued again」                                                               | 通過 |
| 同一個 Scenario 換了 ID                | #820 任務 1 | 「a Scenario that changes its ID is reported」                                                                                          | 通過 |
| 改名不換 ID 照樣通過                   | Q7          | 「renaming a Scenario under the same ID passes when a new changelog row names the ID」                                                  | 通過 |
| 第一次加上 ID 欄時任何回填都通過       | #820 任務 1 | 「adding the ID column for the first time accepts any backfill」；實地 19 頁首次加欄 `check:specs --base origin/main` exit 0            | 通過 |
| 既有頁沒有 ID 欄不觸發只增不重排       | #820 任務 1 | 「a page without an ID column in either version gets no append-only check」                                                             | 通過 |
| 新寫的規格頁沒有 ID 欄                 | #820 任務 1 | 「a new spec page without an ID column is reported」                                                                                    | 通過 |

#### 測試以 Scenario ID 前綴標出涵蓋的驗收標準（MODIFIED）

| Scenario                       | 對應來源    | 證據                                                                                                                                                                                                     | 結果 |
| :----------------------------- | :---------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 字串開頭的標籤計入涵蓋         | #820 任務 2 | 「a tag right after the opening quote counts as coverage」；實地負向實測 4（拿掉 `[01-01-S03] ` 就變成沒對到）                                                                                           | 通過 |
| 並列的標籤各自計入             | #820 任務 2 | 「tags written side by side each count」                                                                                                                                                                 | 通過 |
| 不在字串開頭的標籤不計入       | #820 任務 2 | 「a tag that is not at the start of the string does not count」                                                                                                                                          | 通過 |
| 格式不合的標籤被列出           | #820 任務 2 | 「a malformed tag is reported with its file, line and text」；實地全 repo 報告 0 則 `MALFORMED`                                                                                                          | 通過 |
| 四個測試位置以外的標籤不計入   | #820 任務 2 | 「a tag outside the four test locations does not count」                                                                                                                                                 | 通過 |
| 迭代資料列的字面值標籤各自計入 | #820 任務 2 | 「literal tags in the rows a loop iterates over each count」；實地：本 change 在 `forgot-password`、`register`、`reset-password` 等 spec 的迭代資料加 `tag` 欄位，報告把各列 ID 計為涵蓋、無 `MALFORMED` | 通過 |
| 位數不同的同一號視為同一條     | #820 任務 2 | 「the same number written with more digits is the same scenario」                                                                                                                                        | 通過 |

#### 對照報告列出每一種不一致（MODIFIED）

| Scenario                                     | 對應來源       | 證據                                                                                                                                                                             | 結果 |
| :------------------------------------------- | :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 對照報告列出沒對到的驗收標準且不擋 CI        | #820 任務 3、4 | 「a scenario with no tag and no exemption is UNMATCHED and does not fail the run」（帶 `--expand` 斷言 `UNMATCHED          01-01-S04  沒填 Email 就送出`）；實地 exit 0、1811 則 | 通過 |
| 測試標了規格中沒有的 ID                      | #820 任務 3    | 「a tag for an ID the spec does not have is UNKNOWN_ID with its file and line」；實地 0 則 `UNKNOWN_ID`                                                                          | 通過 |
| 同一條在兩層都有測試時要求 ledger 指定主責層 | #820 任務 3    | 「a scenario tagged in two locations without an owner is NO_OWNER」；實地 0 則 `NO_OWNER`（ledger 本次新增 13 筆 `owner`）                                                       | 通過 |
| 指定了主責層就沒有發現                       | #820 任務 3    | 「naming the owner settles a scenario tagged in two locations」                                                                                                                  | 通過 |
| 主責層沒有標註                               | #820 任務 3    | 「an owner whose layer carries no tag is OWNER_UNTAGGED」；實地 0 則                                                                                                             | 通過 |
| 只有一層卻寫了主責層                         | #820 任務 3    | 「an owner for a scenario tagged in only one location is OWNER_NOT_NEEDED」；實地 0 則                                                                                           | 通過 |
| ledger 指向規格中沒有的 ID                   | #820 任務 3    | 「a ledger entry for an ID the spec does not have is LEDGER_UNKNOWN_ID」；實地 0 則                                                                                              | 通過 |
| 豁免還有效卻已經有測試                       | #820 任務 3    | 「an open exemption whose scenario already has a test is covered and EXEMPT_WITH_TESTS」                                                                                         | 通過 |

#### 對照報告只報告，輸入壞掉才失敗（MODIFIED）

| Scenario                           | 對應來源    | 證據                                                                                                                                                                                  | 結果 |
| :--------------------------------- | :---------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| 有發現時照樣以 0 結束              | #820 任務 4 | 「findings leave the exit code at 0 between the report-only banner and the count」；實地 1811 則、exit 0，第一行 `check-scenario-coverage: report only, findings do not fail the run` | 通過 |
| 用法錯誤時以 2 結束                | #820 任務 4 | 「--offline together with --issues is a usage error」；實地 `--offline --issues <檔>` → `--issues and --offline cannot be used together`、exit 2                                      | 通過 |
| 未知的種類以 2 結束                | Q3          | 「an unknown kind exits 2 without a report」；實地 `--kind UNMATCHD` → `--kind: UNMATCHD is not a known kind (one of UNMATCHED, …)`、exit 2、沒有報告                                 | 通過 |
| 頁碼格式不合或缺值以 2 結束        | Q3          | 「a page that is not NN-NN or has no value exits 2」；實地 `--page 2-1` → `--page: "2-1" is not NN-NN`、exit 2；`--page`（無值）→ `--page needs a value`、exit 2                      | 通過 |
| 指定的頁沒有 ID 欄時以 2 結束      | Q3          | 「a page with no ID column exits 2 after the specs are read」；實地 `--page 08-01` → `--page: 08-01 is not a spec page with an ID column`、exit 2                                     | 通過 |
| 只驗輸入時篩選參數無作用           | Q3          | 「--check-input ignores well-formed filters」；實地 `--check-input --page 02-01 --kind NO_OWNER` → 只印 `check-scenario-coverage: inputs OK`、exit 0                                  | 通過 |
| 只驗輸入時格式不合的篩選仍是用法錯 | Q3          | 「--check-input still rejects a malformed filter」；實地 `--check-input --kind UNMATCHD` → exit 2、未印 `inputs OK`                                                                   | 通過 |
| ledger 讀不懂時檢查器以失敗結束    | #820 任務 4 | 「--check-input rejects an issue that is a string」                                                                                                                                   | 通過 |
| 只驗輸入通過                       | #820 任務 4 | 「--check-input prints one line and asks about no issue」；實地 `pnpm check:scenarios --check-input` → `check-scenario-coverage: inputs OK`、exit 0                                   | 通過 |
| 機器可讀的輸出                     | T5          | 「--json prints the pages and findings as one object」（斷言頂層鍵恰為 `findings`、`pages`、`totalFindings`）；實地 `--json` 頂層鍵 `pages`、`findings`、`totalFindings`              | 通過 |

#### 對照檢查在 CI 的位置（MODIFIED；CI 形狀以 `ci-workflow.test.mjs` 斷言驗證，本 change 未改 `.github/`）

| Scenario                            | 對應來源                | 證據                                                                                                                                                                                                                                             | 結果 |
| :---------------------------------- | :---------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 檢查器回歸測試失敗時 specs job 失敗 | #820 任務 4、T9         | `ci-workflow.test.mjs`「specs runs the checker's regression tests, then validates its inputs after the flows」＋「a moved entry without an issue exits 2」；`ci-wiring-tests.sh` OK                                                              | 通過 |
| 重排 ID 的 PR 在 specs job 失敗     | #820 任務 4             | `ci-workflow.test.mjs`「specs checks out two commits and compares the specs with HEAD^1」＋「a Scenario that changes its ID is reported」                                                                                                        | 通過 |
| ledger 壞掉的 PR 在 specs job 失敗  | #820 任務 4             | 同上一步的 `--check-input`＋「a ledger that is not valid JSON exits 2」                                                                                                                                                                          | 通過 |
| 有涵蓋缺口的 PR 不被擋              | #820 任務 4；ADR-007 D1 | 「scenario-coverage runs the report with the built-in token on that step only」（報告步驟是 `node scripts/check-scenario-coverage.mjs`，不帶 `--expand`，所以 job log 是收合格式）；負向實測 4：exit 0，`UNMATCHED          01-01  1 of 51  S03` | 通過 |
| 回歸測試不對外查詢                  | Hard Rule 8             | 「with no gh on PATH the default resolver makes every exemption undetermined」「the checker imports nothing but Node built-ins」                                                                                                                 | 通過 |

#### 01-01 是第一個帶 Scenario ID 的規格頁（MODIFIED）

| Scenario                   | 對應來源    | 證據                                                                                                                                                                                                                                                                                                                                                                         | 結果 |
| :------------------------- | :---------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 01-01 試跑的摘要與基準一致 | #820 任務 5 | 線上 `pnpm check:scenarios --page 01-01`（#726 OPEN）→ `01-01  51 scenarios  covered 50  partial 0  exempt 1  unmatched 0  undetermined 0`、`check-scenario-coverage: 0 finding(s) shown of 1811`、exit 0；離線以 `{"726":"open"}` 狀態檔 `--issues <檔> --page 01-01` 得到同樣兩行；回歸「the fixture repository is fully covered with one open exemption and no findings」 | 通過 |
| 01-01 加欄不改條文         | Q12         | 本 change 沒有改 `docs/specs/01-account/01-login.mdx`（不在 `git diff --name-only origin/main...HEAD` 中）；試跑歸檔已逐列驗過。上方腳本確認它仍是 51 列、`01-01-S01`～`01-01-S51` 依序                                                                                                                                                                                      | 通過 |

#### 撰寫規則與移交流程反映 Scenario ID（MODIFIED）

| Scenario                               | 對應來源    | 證據                                                                                                                                                                                                                                                                                                                                               | 結果 |
| :------------------------------------- | :---------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 新規格頁的範本帶 ID 欄                 | #820 任務 6 | `.claude/skills/spec-writing/templates/spec-page.mdx` 第 115–118 行：表頭 `\| ID \| Scenario \| Given \| When \| Then \|`，範例列 `NN-NN-S01`、`NN-NN-S02`                                                                                                                                                                                         | 通過 |
| writing-guide 寫明刪除與改名的固定寫法 | Q7          | `.claude/skills/spec-writing/references/writing-guide.md` 第 271 行（改名在新增的變更紀錄列寫完整 ID 與新舊名稱）、第 272 行（「刪除 `NN-NN-Snn`」加原名稱、記在這次新增的列、記為刪除的 ID 不得再出現）、第 273 行（分不出真改名與換條、看不到 PR 內各 commit 的中間狀態；改舊列會被算成新增列）；第 375 行只改名稱那一條也寫出完整 ID 與新舊名稱 | 通過 |
| Vitest 標 ID 的規則不再限於試跑        | Q5          | `docs/development/rules/testing-agent-rules.mdx` 第 97 行：「只在它是唯一完整驗證該條 Then 的測試時才標 ID」，T3 摺疊區塊沒有「試跑期間」字樣；第 98 行加了替身頁不算；決策紀錄第 390 行（2026-11-30）寫明改為一般規則，第 389 行（2026-11-29）保留為歷史                                                                                          | 通過 |
| 附錄改為採用輕量版                     | #820 任務 6 | 同檔第 353 行：「**採用輕量版：只借 owner layer 與 ledger 概念**」、查證版本 `main` `fed7ecd61a798690930302f0a35ce4b9de2362d2`、查證日 2026-11-29，該列不寫「不採用」（本 change 未改這一列）                                                                                                                                                      | 通過 |
| 移出本次的驗收標準要寫 ledger          | #820 任務 3 | `openspec/schemas/label-suite-sdd/templates/clarification.md` 第 48 行與 `.claude/skills/clarify/SKILL.md` 第 237 行：該規格頁已有 ID 欄時寫一筆 `status: "moved"`、`issue` 為接手 issue（本 change 未改，Q8）                                                                                                                                     | 通過 |
| 部分驗證要寫 ledger                    | #820 任務 3 | `.claude/agents/acceptance-verifier.md` 第 46 行：寫一筆 `status: "partial"`、`issue: N`（本 change 未改，Q8）                                                                                                                                                                                                                                     | 通過 |

合計 **70 個 Scenario**（12 個 Requirement），全部通過。

負向實測（在 scratchpad 的 `git clone --shared` 複本、`1a00590c` 上做，每次做完 `git checkout --` 還原；工作區未動）：

1. 把 02-01「審核員拿到審核員版面」改名為「審核員看到審核員版面」、不加變更紀錄，`node scripts/check-specs.mjs docs --base HEAD` → exit 1，`ERROR docs/specs/02-dashboard/01-dashboard.mdx:585: Scenario 02-01-S05 was renamed from "審核員拿到審核員版面" to "審核員看到審核員版面"; record 02-01-S05 in a new row of ## 變更紀錄`。同樣的改動不帶 `--base` → `check-specs: append-only rules not checked (no --base)`、`check-specs: docs OK`、exit 0
2. 在 02-01 §變更紀錄 新增一列「刪除 `02-01-S05` 審核員拿到審核員版面」，同時把表上那一列的 ID 寫成 `02-01-S005` → exit 1，`ID 02-01-S05 is recorded as removed in ## 變更紀錄 but is still in the table; issue a new number instead`
3. 刪掉 01-01 的 `01-01-S12` 那一列、不記錄 → exit 1，``ID "01-01-S12" was removed; record it as 刪除 `01-01-S12` in a new row of ## 變更紀錄``
4. 拿掉 `e2e/account/login-page.spec.ts` 的 `[01-01-S03] ` 前綴，`node scripts/check-scenario-coverage.mjs --issues <{"726":"open"}> --page 01-01` → exit 0，`covered 49 … unmatched 1`，`UNMATCHED          01-01  1 of 51  S03`，`1 finding(s) shown of 1812`

spec 沒描述、實作出現的額外行為：`check-specs.test.mjs`「a removal outside the changelog table is not recorded」（變更紀錄表以外的「刪除」字樣不算記錄）、「an old changelog row realigned with other spacing is not a new row」（舊列只改對齊不算新增列）；`check-scenario-coverage.test.mjs`「--expand, --page and --kind are parsed」。三者都收緊或確認 spec 已寫的行為，不擴張範圍。

### 規格頁驗收標準覆蓋

**本 change 不實作任何 `docs/specs/` 規格頁的驗收條目**（design D8、clarification §移出本次的驗收標準「無」）：它把 ID 欄推到 19 頁、為既有測試加前綴、補 ledger 的 `owner`，以及改檢查器。19 頁只加了 ID 欄（條文逐字未改，見上方「19 頁加欄不改條文」），那些條目的行為由各自已歸檔的 change 驗收，本次不重驗、不移出、不標部分驗證。所以：

- 本 change 沒有任何「已驗證／部分驗證 → #N／clarification 移出 → #N」的規格頁條目，**`ops` 歸檔時不需要在任何接手 issue 新增移交清單**
- **`scenario-ledger.json` 本次只新增 13 筆 `owner`**（e2e 9、integration 4；全檔 20 筆：`moved` 1（01-01-S46 → #726）、`owner: e2e` 13、`owner: integration` 6），沒有新的 `moved`／`partial`（Q4、Q6）

依 design D8 與 clarification Q6，下表列出**以替身頁驗收過**的條目——07-02 以開發夾具頁 `/dev/tabs`（change `workspace-tabs`）、07-03 以元件單元測試與元件展示頁（change `denied-and-not-found`）——在報告上維持「沒對到」，真實頁面的驗證留給原 change 移交清單上的接手 issue。另依 Q4 列出 07-01 移給已關閉 #722、#725 的 6 列。「去處」欄沿用歸檔 change 的判定（已驗證於替身頁或移出）加上報告現況，不是本 change 新給的去處。接手 issue 狀態於 2026-11-30 以 `gh issue view` 查得。

#### 07-03（11 列全部沒對到）

| 規格頁 | ID 與 Scenario                             | 去處（歸檔 change 的判定 → 現況）                         | 真實頁面接手                                              |
| :----- | :----------------------------------------- | :-------------------------------------------------------- | :-------------------------------------------------------- |
| 07-03  | S01 正向：那一筆不存在時顯示找不到         | 已驗證（元件 unit＋元件展示頁 e2e）→ 報告沒對到（Q6）     | #763、#773（OPEN；denied-and-not-found clarification Q1） |
| 07-03  | S02 正向：權限被撤銷時顯示無權限           | 同上                                                      | #763、#773（OPEN）                                        |
| 07-03  | S03 反向：不得用空白內容代替找不到         | 已驗證（元件 unit）→ 報告沒對到（Q6）                     | #763、#773（OPEN）                                        |
| 07-03  | S04 反向：兩種畫面不得互換                 | 已驗證（元件 unit＋元件展示頁 e2e）→ 報告沒對到           | #763、#773（OPEN）                                        |
| 07-03  | S05 邊界：網址沒帶識別碼                   | 已驗證（元件 unit）→ 報告沒對到                           | #763、#773（OPEN）                                        |
| 07-03  | S06 反向：本來就不該知道它存在時顯示找不到 | 已驗證（元件 unit）→ 報告沒對到                           | #763、#773（OPEN）                                        |
| 07-03  | S07 邊界：兩種條件同時成立                 | 已驗證（元件 unit）→ 報告沒對到                           | #763、#773（OPEN）                                        |
| 07-03  | S08 邊界：識別碼很長或帶著奇怪的字元       | 已驗證（元件 unit＋元件展示頁 e2e）→ 報告沒對到           | #763、#773（OPEN）                                        |
| 07-03  | S09 邊界：返回之後仍被擋下                 | clarification 移出 → #763 → 報告沒對到（Q4，未寫 ledger） | #763（OPEN）                                              |
| 07-03  | S10 邊界：被權限矩陣帶回的那一頁也擋下他   | clarification 移出 → #730 → 報告沒對到（Q4）              | #730（OPEN）                                              |
| 07-03  | S11 權限：每一種角色都看得到同一套結構     | 已驗證（元件 unit＋元件展示頁 e2e）→ 報告沒對到           | #763、#773（OPEN）                                        |

#### 07-02（84 列中 72 列沒對到；有真實頁面接手的 40 列）

真實頁面接手取自 `openspec/changes/archive/2026-11-29-workspace-tabs/acceptance.md` §移交清單（各 issue 本文「從 #725 移交的驗收」），以 Scenario 名稱比對。

| 規格頁 | ID 與 Scenario                             | 去處（歸檔判定 → 現況）            | 真實頁面接手       |
| :----- | :----------------------------------------- | :--------------------------------- | :----------------- |
| 07-02  | S01 每一頁都看得到頁籤列                   | 已驗證（夾具頁）→ 報告沒對到（Q6） | #730（OPEN）       |
| 07-02  | S03 同一頁再點一次切到既有頁籤             | 同上                               | #730（OPEN）       |
| 07-02  | S04 新頁籤插在作用中頁籤右邊               | 同上                               | #730（OPEN）       |
| 07-02  | S06 同一任務的標記與審核各一個頁籤         | 同上                               | #777（OPEN）       |
| 07-02  | S07 同一任務的例外處置是第三個頁籤         | 同上                               | #777（OPEN）       |
| 07-02  | S08 新增任務只能開一個                     | 同上                               | #759（OPEN）       |
| 07-02  | S09 同一任務不同階段各一個頁籤             | 同上                               | #763（OPEN）       |
| 07-02  | S10 頁內切換撞到已開的頁籤                 | 同上                               | #763（OPEN）       |
| 07-02  | S11 達上限時淘汰最久沒用的                 | 同上                               | #759（OPEN）       |
| 07-02  | S12 全部都有未儲存變更時擋下               | 同上                               | #777（OPEN）       |
| 07-02  | S13 有未儲存變更的頁籤不被淘汰             | 同上                               | #777（OPEN）       |
| 07-02  | S14 審核還沒送出也算未儲存                 | 同上                               | #777（OPEN）       |
| 07-02  | S15 例外處置還沒送出也算未儲存             | 同上                               | #777（OPEN）       |
| 07-02  | S16 關閉有未儲存變更的頁籤                 | 同上                               | #777（OPEN）       |
| 07-02  | S17 關閉有未儲存變更的非作用中頁籤先切過去 | 同上                               | #777（OPEN）       |
| 07-02  | S18 非作用中頁籤的確認對話取消就停在那裡   | 同上                               | #777（OPEN）       |
| 07-02  | S19 切回頁籤還原子分頁與捲動               | 同上                               | #730、#782（OPEN） |
| 07-02  | S20 已載入過的頁籤不顯示載入中             | 同上                               | #763（OPEN）       |
| 07-02  | S25 上一頁只在同一個頁籤內移動             | 同上                               | #730（OPEN）       |
| 07-02  | S26 切回時沒有權限                         | 同上                               | #763、#782（OPEN） |
| 07-02  | S27 切回時資料已不存在                     | 同上                               | #763（OPEN）       |
| 07-02  | S28 切回已載入過的頁籤時發現失去權限       | 同上                               | #763（OPEN）       |
| 07-02  | S29 不主動推播權限變更                     | 同上                               | #763（OPEN）       |
| 07-02  | S35 全部關閉跳過未儲存的                   | 同上                               | #777、#759（OPEN） |
| 07-02  | S44 總覽選單以頁面種類名稱篩選             | 同上                               | #738（OPEN）       |
| 07-02  | S55 試標與正式標記各一個頁籤比對           | 同上                               | #763（OPEN）       |
| 07-02  | S56 試標與正式的小標籤分得開               | 同上                               | #763（OPEN）       |
| 07-02  | S57 同種類不同任務分得開                   | 同上                               | #777（OPEN）       |
| 07-02  | S58 同任務的標記與審核分得開               | 同上                               | #777（OPEN）       |
| 07-02  | S59 同任務的例外處置小標籤分得開           | 同上                               | #777（OPEN）       |
| 07-02  | S60 任務詳情沒有階段時的小標籤             | 同上                               | #763（OPEN）       |
| 07-02  | S62 資料集分析的小標籤                     | 同上                               | #738、#782（OPEN） |
| 07-02  | S63 任務名稱查不到時退回                   | 同上                               | #763（OPEN）       |
| 07-02  | S65 英文介面的頁面名稱                     | 同上                               | #730、#738（OPEN） |
| 07-02  | S66 名稱太長時截斷                         | 同上                               | #763（OPEN）       |
| 07-02  | S79 不同模組的頁籤互不影響                 | 同上                               | #738、#782（OPEN） |
| 07-02  | S80 多個頁籤同時失效                       | 同上                               | #763（OPEN）       |
| 07-02  | S82 表格翻頁不受影響                       | 同上                               | #730（OPEN）       |
| 07-02  | S83 淘汰判定只看觸發那一刻                 | 同上                               | #777（OPEN）       |
| 07-02  | S84 沒寫進網址的狀態還原不回來             | 同上                               | #763（OPEN）       |

#### 07-02（沒對到、移交清單上沒有接手 issue 的 32 列）

這些條目在 `workspace-tabs` 驗收時判為「以夾具頁完整驗證」，所以沒有進任何真實頁面移交清單；依本 change 的 Q6，夾具頁上的 e2e 不算完整驗證，它們在報告上是「沒對到」，而目前**沒有任何還開著的 issue 負責以真實頁面補驗並加前綴**。這不是本 change 造成的缺口（它只是讓既有判定在報告上看得到），記入「待處理」交主 session 決定，不自行編號或開 issue：

S21 重新整理後頁籤還在、S22 另開瀏覽器分頁從空白開始、S23 登出後下一位從空白開始、S24 登入狀態失效後頁籤清空、S30 重開剛關閉的頁籤、S31 重開依後關的先出、S32 最近關閉的清單滿了丟最舊、S33 重開撞到已開的頁籤、S34 清單空時不能重開、S36 全部關閉後焦點落在被跳過的、S37 全部關閉後可以逐一重開、S38 全部關閉後沒有頁籤時顯示空狀態、S39 空狀態點回儀表板、S40 空狀態重新整理依網址重開、S43 總覽選單的篩選、S45 總覽選單不比對網址參數、S46 點總覽選單的項目切換頁籤、S47 總覽按鈕不隨頁籤列捲動、S48 Alt 加數字切換頁籤、S49 修飾鍵改變字元時仍能切換、S50 按 Alt+Shift+T 重開、S51 Alt+W 關閉作用中頁籤、S52 輸入框內不攔截數字鍵、S53 輸入框內不攔截關閉鍵、S54 輸入框內不攔截重開鍵、S61 資料匯入與版本沒有小標籤、S64 英文介面的小標籤、S68 小螢幕點選單切換頁籤、S69 小螢幕開滿頁籤不需左右滑動、S71 頁籤上按 Enter 才切換、S76 選單內 Enter 切換、S81 不提供分割畫面。

（S71、S76 原本有 Vitest 前綴，code review 後在 `1a00590c` 拿掉，因為那兩支元件測試只看到 activate callback，沒有驗到切換結果。）

#### 07-01 移給已關閉 issue 的 6 列（Q4）

| 規格頁 | ID 與 Scenario                       | 去處（歸檔判定 → 現況）                                                  | 接手           |
| :----- | :----------------------------------- | :----------------------------------------------------------------------- | :------------- |
| 07-01  | S15 從儀表板行動入口卡進入不被擋下   | sidebar-nav 移出 → #722 → 報告沒對到                                     | #722（CLOSED） |
| 07-01  | S60 關閉作用中的頁籤後焦點移動       | sidebar-nav 移出 → #725 → workspace-tabs 以夾具頁驗收 → 報告沒對到（Q6） | #725（CLOSED） |
| 07-01  | S61 關閉最右側的作用中頁籤後焦點移動 | 同上                                                                     | #725（CLOSED） |
| 07-01  | S62 關閉非作用中的頁籤不動焦點       | 同上                                                                     | #725（CLOSED） |
| 07-01  | S64 關閉後沒有任何工作頁籤           | 同上                                                                     | #725（CLOSED） |
| 07-01  | S53 快捷鍵總覽有頁籤那一組           | sidebar-nav 移出 → #725 → **報告為涵蓋**（有真實頁面測試帶前綴）         | #725（CLOSED） |

另外 07-01-S63「確認關閉非作用中的未儲存頁籤後回到原本的頁籤」在 workspace-tabs 移交清單上歸 #777（OPEN），報告沒對到。

#### 其餘沒對到（Q4，只列數量）

已實作的頁上，其他沒對到的條目是歷次 change 已移出或部分驗證、依 Q4 不補寫 ledger，或回填時找不到完整驗證那條 Then 的測試：01-02 10 列、01-03 5 列、01-05 26 列（含 S22，見「待處理」）、02-01 79 列、07-01 另 4 列（S09、S36、S48、S66）。未實作的 12 頁（01-04 只有 1 列涵蓋，03-01～06-02、07-04）全部沒對到。追蹤責任在各接手 issue 本文的「從 #N 移交的驗收」清單，本 change 不改。

### Decision Table

本 change 沒有系統角色、任務成員身分或資料狀態的維度（無 API、無畫面），改以檢查器的輸入條件組合表列：

| 檢查                       | 輸入條件                                                                                                                             | 預期                                                                        | 驗證方式                       | 結果 |
| :------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------- | :----------------------------- | :--- |
| 規格頁結構                 | 20 頁已定案頁：表頭、ID 連號、三位數（S100～S330）                                                                                   | 全合格                                                                      | 實地腳本                       | 通過 |
| 加欄比對                   | 19 頁 vs `origin/main`／01-01（base 已有 ID 欄）                                                                                     | 0「19 page(s) unchanged…」／1                                               | 實地                           | 通過 |
| check-specs `--base`（A2） | 刪除未記／記在新列「刪除 `ID`」／只有舊列提過／其他寫法「移除」／記在表外                                                            | 非0／0／非0／非0／非0                                                       | 自動＋實地（未記）             | 通過 |
| check-specs `--base`（A4） | 改名未記／新列寫 ID／只有舊列提過／舊列只改對齊／無 `--base`                                                                         | 非0／0／非0／仍非0／不檢查、印未檢查行                                      | 自動＋實地（未記、無 base）    | 通過 |
| check-specs `--base`（A5） | 記為刪除仍在表上（同位數）／位數不同（`S005`）                                                                                       | 非0／非0                                                                    | 自動＋實地（位數不同）         | 通過 |
| check-specs `--base`       | base 無 ID 欄（首次加欄）                                                                                                            | A2、A4、A5 不跑、0                                                          | 自動＋實地 19 頁               | 通過 |
| coverage 收合              | 無參數／`--expand`／`--json`                                                                                                         | 每頁一行／逐則／逐則；三者總數與摘要相同                                    | 自動＋實地（1811／1811／1811） | 通過 |
| coverage 篩選              | `--page 02-01`／`--page 01-01`／`--kind NO_OWNER,EXPIRED`／無篩選                                                                    | 一頁摘要＋`shown of M`／0 則 `shown of 1811`／20 行摘要 0 則／無 `shown of` | 自動＋實地                     | 通過 |
| coverage 篩選歸頁          | `UNKNOWN_ID [02-01-S999]`／`LEDGER_UNKNOWN_ID 01-01-S88`／`MALFORMED [1-1-S7]`／`MALFORMED [01-01-S7]`，各帶 `--page 02-01`、`01-01` | 留／去／留／依頁                                                            | 自動                           | 通過 |
| coverage 用法錯（邊界）    | `--kind UNMATCHD`／`--page 2-1`／`--page`（缺值）／`--page 08-01`／`--offline`+`--issues`／`--check-input --kind UNMATCHD`           | 皆 2、不印報告                                                              | 自動＋實地                     | 通過 |
| coverage 只驗輸入          | 合格＋格式正確篩選／`issue` 為字串                                                                                                   | 0 一行 `inputs OK`／2                                                       | 自動＋實地（合格）             | 通過 |
| coverage 全 repo           | 20 頁、ledger 20 筆、#726 OPEN                                                                                                       | 只有 `UNMATCHED`，0 則其他種類，01-01 基準不變，exit 0                      | 實地＋CI `scenario-coverage`   | 通過 |

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                                                                                                       | 結果                                 |
| :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------- |
| 5 任務設定驅動     | 不適用：本 change 不碰任何任務類型、`input_type` 或 `outputs[]` 的路徑；`backend/app`、`frontend/src` 的非測試檔對 `origin/main` 無差異。檢查器也沒有綁死某一頁：同一支程式讀 `docs/specs/**` 中任何有 ID 欄的頁，本次從 1 頁擴到 20 頁不需改頁碼相關的程式（`--page` 的合法值由讀到的規格頁決定，`08-01` 因沒有 ID 欄而被拒） | 通過（不適用，已確認無相關路徑變更） |
| 6 測試集答案不外露 | 不適用：本 change 沒有新增或修改任何標記員可到達的端點或畫面；後端、前端、e2e 測試只改標題／docstring 開頭，斷言不變（07-02「標記員的頁籤資料取不到作答內容」那支 e2e 未改）。既有防線以全綠確認沒有退步：本機後端 SQLite 1882 passed、前端 1501 passed；PR CI `backend-postgres`、`e2e` pass                                  | 通過（不適用，既有防線未退步）       |

### DoD

| 項目                             | 指令                                                                                          | 結果                                                                                                                                                                                                                                                                                                  |
| :------------------------------- | :-------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 腳本回歸                         | `node --test scripts/tests/*.test.mjs`（`pnpm test:scripts` 同結果）                          | 通過：`# tests 813`、`# suites 47`、`# pass 813`、`# fail 0`                                                                                                                                                                                                                                          |
| CI 接線                          | `bash scripts/tests/ci-wiring-tests.sh`                                                       | 通過：`ci-wiring-tests: OK (13 shell suite(s))`、exit 0                                                                                                                                                                                                                                               |
| 規格結構（無 base）              | `pnpm check:specs`                                                                            | 通過：`check-specs: append-only rules not checked (no --base)`、`check-specs: docs OK`、exit 0                                                                                                                                                                                                        |
| 規格結構（含只增不重排、A4、A5） | `git fetch origin main && pnpm check:specs --base origin/main`                                | 通過：`check-specs: docs OK`、exit 0，沒有 not-checked 行                                                                                                                                                                                                                                             |
| 流程圖                           | `pnpm check:flows`                                                                            | 通過：`check-flows: 18 components OK, 8 Logic Flow layouts OK`、exit 0。94 則 WARN 與 `origin/main`（`git archive` 完整匯出後執行）**逐行相同**，不是本 change 引入                                                                                                                                   |
| 引用                             | `node scripts/check-citations.mjs --strict`                                                   | 通過：`171 documents, 2635 citations: 2061 verified, 0 unverified (WARN) … 0 errors`、exit 0                                                                                                                                                                                                          |
| 對照輸入                         | `pnpm check:scenarios --check-input`                                                          | 通過：`check-scenario-coverage: inputs OK`、exit 0                                                                                                                                                                                                                                                    |
| 對照報告                         | `pnpm check:scenarios`                                                                        | 通過：20 行摘要、19 行 `UNMATCHED` 收合（01-01 無）、最後一行 `check-scenario-coverage: 1811 finding(s)`、exit 0；沒有 `MALFORMED`、`UNKNOWN_ID`、`NO_OWNER`、`OWNER_UNTAGGED`、`OWNER_NOT_NEEDED`、`LEDGER_UNKNOWN_ID`、`EXPIRED`、`EXEMPT_WITH_TESTS`                                               |
| 01-01 基準（線上）               | `pnpm check:scenarios --page 01-01`（`gh` 已登入、#726 OPEN）                                 | 通過：`01-01  51 scenarios  covered 50  partial 0  exempt 1  unmatched 0  undetermined 0`、`check-scenario-coverage: 0 finding(s) shown of 1811`、exit 0                                                                                                                                              |
| 01-01 基準（離線）               | `pnpm check:scenarios --issues <{"726":"open"} 檔> --page 01-01`                              | 通過：同上兩行                                                                                                                                                                                                                                                                                        |
| 19 頁加欄比對                    | tasks.md 共用指令的一次性命令（參數為 19 頁）                                                 | 通過：`19 page(s) unchanged apart from the ID column`、exit 0                                                                                                                                                                                                                                         |
| openspec                         | `pnpm exec openspec validate scenario-ids-rollout --strict`                                   | 通過：`Change 'scenario-ids-rollout' is valid`                                                                                                                                                                                                                                                        |
| Prettier                         | `pnpm format:check`                                                                           | 通過：`All matched files use Prettier code style!`                                                                                                                                                                                                                                                    |
| 前端 lint／型別                  | `pnpm --filter frontend lint`、`pnpm --filter frontend typecheck`                             | 通過：`eslint . --max-warnings 0` exit 0；`tsc -b` exit 0                                                                                                                                                                                                                                             |
| 前端測試                         | `pnpm --filter frontend test`                                                                 | 通過：`Test Files 106 passed (106)`、`Tests 1501 passed (1501)`                                                                                                                                                                                                                                       |
| 後端 lint／格式（含 tests）      | `cd backend && uv run ruff check . && uv run ruff format --check .`                           | 通過：`All checks passed!`、`206 files already formatted`                                                                                                                                                                                                                                             |
| 後端 SQLite                      | `cd backend && uv run pytest`                                                                 | 通過：`1882 passed, 5 skipped`（postgres 標記，照設計在 SQLite 輪跳過）                                                                                                                                                                                                                               |
| 後端 PostgreSQL                  | 本機未跑；以 PR #856 CI `backend-postgres`（head `1a00590c`）為證據                           | 通過：CI pass（6m17s）。本 change 對後端只改 docstring                                                                                                                                                                                                                                                |
| Alembic 雙層 upgrade／downgrade  | —                                                                                             | 不適用：本 change 沒有 migration；CI 兩輪 pytest 內含既有的 migration 測試且 pass                                                                                                                                                                                                                     |
| e2e                              | 本機未跑；以 PR #856 CI `e2e`（head `1a00590c`）為證據                                        | 通過：CI pass（7m33s）。本 change 對 e2e 只改標題與迭代資料的 `tag` 欄位                                                                                                                                                                                                                              |
| semgrep                          | 本機未跑；以 PR CI `semgrep` 為證據                                                           | 通過：CI pass                                                                                                                                                                                                                                                                                         |
| OpenAPI                          | —                                                                                             | 不適用：`backend/app` 無差異；CI `api-contract` pass                                                                                                                                                                                                                                                  |
| 文件站建置                       | 依規定**不在本機或 worktree 建置 NoteCraft**                                                  | 以 PR CI `docs-site` 為證據：pass（本 PR 動到 `docs/`，`changes` 的 `docs_site` 為 true，所以這個依路徑觸發的 job 有跑）                                                                                                                                                                              |
| PR CI                            | `gh pr checks 856`（head `1a00590c`）                                                         | 全部 20 項 pass：api-contract、backend-postgres、backend-sqlite、changes、commit-messages、compose、coverage、dependency-audit、docs-site、e2e、format、frontend、hooks ×3、scenario-coverage、scripts-tests、scripts-tests-windows、semgrep、specs；`scenario-coverage` job log 有 20 行摘要與收合行 |
| 文件同步                         | 讀 `testing-agent-rules.mdx` T3 與決策紀錄、writing-guide、範本、clarify、acceptance-verifier | 通過：見「撰寫規則與移交流程反映 Scenario ID」。主規格 `openspec/specs/scenario-coverage/spec.md` 的 Purpose 沒有 TBD                                                                                                                                                                                 |

### 殘留風險（非阻擋）

- **01-05-S22 規格與實作可能不一致（範圍外，交維護者）**：規格 `docs/specs/01-account/05-login-state.mdx` 第 458 行 S22「兩個分頁同時延續不會互相踢掉」的 Then 是「**只有一個取得新的**，另一個沒有被登出，其他裝置也沒被踢掉」；後端 `backend/tests/integration/test_session_refresh.py` 的 `test_two_tabs_refreshing_together_share_one_session` 斷言兩個分頁的延續都回 `201`（寬限期內兩者都拿到新的），所以本 change 沒有替它標前綴，報告上是 01-05 的沒對到。這是規格與實作的語意落差，不是本 change 的範圍（不改條文、不改測試），也不由驗收選邊；建議維護者決定要改規格還是改實作，再由 #726 或對應 issue 處理
- **依路徑觸發的 CI job 會跳過**：`docs-site`、`backend-*`、`frontend`、`e2e`、`api-contract` 等 job 以 `needs: changes` 加 job 層 `if` 依變更路徑決定要不要跑（被跳過的仍回報為通過）。本 PR 動到所有相關路徑，全部有跑；但之後只改 `docs/specs/` 的 PR，後端與 e2e job 會跳過，對照報告與規格結構檢查（`scenario-coverage`、`specs` 兩個 job 沒有 `if`，一律執行）才是那類 PR 的防線
- 改動舊的 §變更紀錄 列（例如修錯字）會讓那一列被算成新增列，可能被當成這次的改名或刪除記錄；writing-guide 第 273 行已寫明，由審查把關（code review 非阻擋意見，已在 `1a00590c` 補進文件）
- A4、A5 仍分不出真改名與換條，也看不到同一張 PR 內各 commit 的中間狀態（Q7 接受的取捨，writing-guide 已寫明）
- CI 預設輸出收合後，逐條清單不在 job log；需要時本機跑 `pnpm check:scenarios --expand` 或 `--json`

### 人工驗收步驟（留作紀錄）

1. **啟動**：本 change 不需要啟動後端或前端，也不需要資料庫或 `DATABASE_URL`；沒有網址或 port。只需 repo 根目錄、Node（版本見 `.nvmrc`）、`pnpm install` 過，以及已登入的 `gh`（線上報告要查 #726 等豁免的 issue 狀態）。
   ```bash
   git fetch origin
   git switch feat/scenario-ids-rollout   # 合併後改在 main
   ```
2. **用什麼身分登入**：不登入平台。`gh auth status` 要顯示一個能讀 `label-suite/label-suite` issue 的帳號；沒有 `gh` 時，第 3 步改用 `--issues <檔>`（內容 `{"726": "open"}`）或 `--offline`。
3. **要執行哪幾個指令**：
   - `pnpm check:scenarios`
   - `pnpm check:scenarios --page 01-01`
   - `pnpm check:scenarios --page 02-01`，再加 `--expand`
   - `pnpm check:scenarios --kind NO_OWNER,EXPIRED`
   - `pnpm check:scenarios --json --page 02-01`
   - `pnpm check:scenarios --check-input`
   - `pnpm check:specs --base origin/main`
   - 打開任一頁，例如 `docs/specs/03-task-management/03-task-detail.mdx` 的 §驗收標準 與 §變更紀錄 最後一列
4. **每一步預期看到什麼**：
   - `pnpm check:scenarios`：第一行 `check-scenario-coverage: report only, findings do not fail the run`；接著 **20 行**每頁摘要，從 `01-01  51 scenarios  covered 50 …` 到 `07-04  9 scenarios  covered 0 …`；然後每頁最多一行 `UNMATCHED`，格式像 `UNMATCHED          03-03  330 of 330  S01–S330`（頁碼、沒對到條數 of 總條數、壓成範圍的序號），**01-01 沒有這一行**；最後一行 `check-scenario-coverage: N finding(s)`（2026-11-30 是 1811）。不應出現 `MALFORMED`、`UNKNOWN_ID`、`NO_OWNER`、`OWNER_UNTAGGED`、`OWNER_NOT_NEEDED`、`LEDGER_UNKNOWN_ID`。結束碼 0
   - `--page 01-01`：只有 01-01 一行摘要 `covered 50  partial 0  exempt 1  unmatched 0  undetermined 0`，最後一行 `check-scenario-coverage: 0 finding(s) shown of N`。若 #726 已關閉，會改成一則 `EXPIRED 01-01-S46` 且 `unmatched 1`：那是豁免到期，要補測試或改 ledger，不是工具壞掉
   - `--page 02-01`：一行收合 `UNMATCHED          02-01  79 of 90  S01, S03–S07, …`，最後一行 `79 finding(s) shown of N`；加 `--expand` 後改成 79 行 `UNMATCHED          02-01-Snn  <Scenario 名稱>`，沒有 `of 90` 那一行
   - `--kind NO_OWNER,EXPIRED`：20 行摘要都在，0 則發現，最後一行 `0 finding(s) shown of N`
   - `--json --page 02-01`：一個 JSON 物件，`pages` 只有 02-01 一筆，`findings` 79 則逐則列出（不收合），`totalFindings` 等於 N
   - `--check-input`：只印 `check-scenario-coverage: inputs OK`
   - `check:specs --base origin/main`：`check-specs: docs OK`；不帶 `--base` 時多一行 `append-only rules not checked (no --base)`
   - 03-03 表頭 `| ID | Scenario | Given | When | Then |`，第 9 列 `03-03-S09`、第 100 列 `03-03-S100`、末列 `03-03-S330`；§變更紀錄 最後一列（#820、2026-11-30）寫「表格最前面加一欄 ID，330 列依現有列序從 1 起填號」與「無新決議，條文一字未改」，**不寫出任何 `03-03-Snn`**
5. **刻意要試的失敗路徑**（在拋棄式複本做，例如 `git clone --shared . <暫存目錄>`，不要改工作區）：
   - 把 02-01 `02-01-S05` 的名稱「審核員拿到審核員版面」改一個字、不加變更紀錄，執行 `node scripts/check-specs.mjs docs --base HEAD`：預期 exit 1，`Scenario 02-01-S05 was renamed from "…" to "…"; record 02-01-S05 in a new row of ## 變更紀錄`；不帶 `--base` 則不報這個錯
   - 在 02-01 §變更紀錄 加一列寫「刪除 `02-01-S05`」，但表上留著那一列：預期 exit 1，`ID 02-01-S05 is recorded as removed in ## 變更紀錄 but is still in the table; issue a new number instead`
   - 刪掉 01-01 的 `01-01-S12` 那一列、不記錄：預期 exit 1，``record it as 刪除 `01-01-S12` in a new row of ## 變更紀錄``
   - 拿掉 `e2e/account/login-page.spec.ts` 的 `[01-01-S03] ` 前綴，執行 `pnpm check:scenarios --page 01-01`：預期 exit 0，`covered 49 … unmatched 1`，收合行 `UNMATCHED          01-01  1 of 51  S03`
   - `pnpm check:scenarios --kind UNMATCHD`、`--page 2-1`、`--page`（不給值）、`--page 08-01`：預期都 exit 2，分別說不是已知種類、不是 `NN-NN`、缺值、不是有 ID 欄的規格頁，且不印報告
6. **收尾**：刪掉第 5 步的暫存複本即可；本 change 不寫資料庫、不起任何服務，沒有要關的東西。

### 缺陷

無。

### 待處理

1. **07-02 有 32 列以夾具頁驗收、報告上沒對到，卻沒有任何還開著的接手 issue 負責以真實頁面補驗**（列表見上方「07-02（沒對到、移交清單上沒有接手 issue 的 32 列）」）。`workspace-tabs` 驗收時把它們判為夾具頁已完整驗證，所以沒列進移交清單；本 change 的 Q6 改判「夾具頁上的 e2e 不算完整驗證」，並假設「真實頁面的驗證由接手 issue 的移交清單負責」，但這 32 列沒有清單可負責，報告上會一直沒對到。這不是本 change 的驗收條目（本 change 不實作規格頁條目），也不屬「部分驗證 → #N」，所以不影響結論；依規定不自行編號或開 issue，交主 session 決定要折進哪一張既有 issue（例如最早落地真實頁籤頁面的 #730 或 #763），或維持現狀。07-01-S60、S61、S62、S64（接手 #725 已關閉）屬同一類，Q4 已接受以沒對到呈現
2. **01-05-S22 規格與實作的語意落差**（詳見「殘留風險」第一點）：需要維護者決定以哪一邊為準，驗收不選邊
