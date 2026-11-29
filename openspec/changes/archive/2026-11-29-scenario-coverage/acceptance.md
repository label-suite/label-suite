## 驗收：scenario-coverage

結論：**通過**

- Issue：#820；PR：#850（本文寫 `Refs #820`，不關單）。第二批規格頁的 ID 欄與測試前綴、以及「對照報告要不要擋 CI」的決定都留在 #820（clarification Q1）
- 驗收的 commit：`8bb21861160d44f2be7b9736a6b96053cd987354`（分支 `feat/scenario-coverage`，已包含 `origin/main` `0e786315`）
- 驗收日：2026-11-29；本機 Node v22.23.3
- 本 change 沒有 API、資料表或畫面變更：`backend/app`、`frontend/src` 對 `origin/main` 無差異；`backend/tests`、`e2e/` 的差異只有測試標題／docstring 開頭的 `[01-01-Snn]`、`google-callback.spec.ts` 迭代資料多一個字面值 `tag` 欄位，以及 Prettier 因標題變長而重排的行，斷言與測試行為未改

### Scenario 結果

證據欄的檔名都在 `scripts/tests/` 下，引號內是 `node:test` 的測試名稱；全部在 `node --test scripts/tests/*.test.mjs`（786 pass / 0 fail）中通過。本 change 的 Scenario 是腳本與文件的行為，不對應 `docs/specs/` 的驗收標準，「對應的規格書驗收標準」一欄以來源 issue 條目代替。

#### specs/scenario-coverage — 驗收標準表依表頭讀取 Scenario 欄（#820 任務 1）

| Scenario                                       | 對應來源    | 證據                                                                                                                                                                                                                                                                                                                                                                        | 結果 |
| :--------------------------------------------- | :---------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 規格頁加上 ID 欄後結構檢查與流程圖檢查照樣通過 | #820 任務 1 | `check-specs.test.mjs`「a spec page with an ID column passes and its Scenario names come from the second column」「…resolves a legacy mapping by the Scenario column」；`check-flows.test.mjs`「a spec page with an ID column passes the flow check, which reads the Scenario column」；實地：01-01 加欄後 `pnpm check:specs` 與 `node scripts/check-flows.mjs` 都以 0 結束 | 通過 |
| 沒有 ID 欄的規格頁照舊通過                     | #820 任務 1 | `check-specs.test.mjs`「a spec page without an ID column passes and gets no ID checks」；實地：其餘 19 頁四欄表照常通過                                                                                                                                                                                                                                                     | 通過 |
| 表頭沒有 Scenario 欄時結構檢查失敗             | #820 任務 1 | `check-specs.test.mjs`「an acceptance table whose header has no Scenario column fails the structure check」                                                                                                                                                                                                                                                                 | 通過 |
| 表頭沒有 Scenario 欄時流程圖檢查也失敗         | #820 任務 1 | `check-flows.test.mjs`「an acceptance table with no Scenario column fails the flow check and names the file」                                                                                                                                                                                                                                                               | 通過 |
| 註解裡的表格列不算進流程圖對應                 | #820 任務 1 | `check-flows.test.mjs`「a table row inside an MDX comment does not count for the flow mapping」                                                                                                                                                                                                                                                                             | 通過 |

#### Scenario ID 的格式與唯一

| Scenario                   | 對應來源    | 證據                                                                              | 結果 |
| :------------------------- | :---------- | :-------------------------------------------------------------------------------- | :--- |
| 有 ID 欄的頁某一列沒有 ID  | #820 任務 1 | `check-specs.test.mjs`「a row with an empty ID cell is reported with its line」   | 通過 |
| ID 位數不足或格式不合      | #820 任務 1 | 「an ID with too few digits or a malformed page prefix is reported once per row」 | 通過 |
| ID 從 S00 起號             | #820 任務 1 | 「an ID numbered S00 is reported」                                                | 通過 |
| ID 的頁碼不是本頁          | #820 任務 1 | 「an ID carrying another page's number is reported」                              | 通過 |
| 數值相同的兩個 ID 視為重複 | #820 任務 1 | 「two IDs with the same number are duplicates whatever their digit count」        | 通過 |
| 序號超過 99 照樣合格       | #820 任務 1 | 「IDs past 99 grow a digit and still pass」                                       | 通過 |
| ID 那一格帶變更標示        | #820 任務 1 | 「an ID cell wrapped in a change mark is not a valid ID」                         | 通過 |

#### 已發出的 ID 只增不重排

| Scenario                         | 對應來源    | 證據                                                                                                                                     | 結果 |
| :------------------------------- | :---------- | :--------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 新 ID 小於已發出的最高號         | #820 任務 1 | `check-specs.test.mjs`「a new ID below the highest issued number is reported」                                                           | 通過 |
| 刪除的 ID 沒有寫進變更紀錄       | #820 任務 1 | 「a removed ID that the changelog does not mention is reported」；實地見下方「換號實測」                                                 | 通過 |
| 刪除並記錄後的 ID 照樣通過       | #820 任務 1 | 「a removed ID recorded in the changelog passes」                                                                                        | 通過 |
| 刪掉的最高號不能再發給新條目     | #820 任務 1 | 「a deleted top number recorded in the changelog cannot be issued again」                                                                | 通過 |
| 同一個 Scenario 換了 ID          | #820 任務 1 | 「a Scenario that changes its ID is reported」；實地見下方「換號實測」                                                                   | 通過 |
| 改名不換 ID 照樣通過             | #820 任務 1 | 「renaming a Scenario under the same ID passes」                                                                                         | 通過 |
| 第一次加上 ID 欄時任何回填都通過 | #820 任務 1 | 「adding the ID column for the first time accepts any backfill」；實地：`pnpm check:specs --base origin/main` 對 01-01 首次加欄以 0 結束 | 通過 |
| 既有頁沒有 ID 欄不觸發只增不重排 | #820 任務 1 | 「a page without an ID column in either version gets no append-only check」                                                              | 通過 |
| 新寫的規格頁沒有 ID 欄           | #820 任務 1 | 「a new spec page without an ID column is reported」（正例另有「a new spec page with an ID column passes」）                             | 通過 |

換號實測（在 scratchpad 的 `git clone --shared` 複本、`8bb21861` 上，把 01-01「沒填密碼就送出」的 ID 由 `01-01-S04` 改成 `01-01-S99`，`node scripts/check-specs.mjs docs --base HEAD`）：exit 1，輸出 `ID "01-01-S04" was removed; record its removal in ## 變更紀錄` 與 `Scenario "沒填密碼就送出" moved from 01-01-S04 to 01-01-S99; an issued ID never changes`。

#### 沒有比較基準時不宣稱驗過只增不重排

| Scenario                 | 對應來源        | 證據                                                                                                                                                                                                          | 結果 |
| :----------------------- | :-------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| 沒有給基準時印出未檢查   | #820 任務 1、R7 | `check-specs.test.mjs`「without --base the append-only rules are said to be unchecked」「without --base and without any ID column nothing extra is printed」「with --base the unchecked line is not printed」 | 通過 |
| 基準不是有效的 commit    | #820 任務 1、R7 | 「a base that is not a commit exits 2 and says so」；實地 `node scripts/check-specs.mjs docs --base nonexistent-ref` → exit 2                                                                                 | 通過 |
| 參數前多一個 -- 照樣接受 | #820 任務 1     | 「a stray -- before --base is skipped and the base is still used」「other unknown arguments are still usage errors」；實地 `pnpm -s check:specs -- --base origin/main` → `check-specs: docs OK`、exit 0       | 通過 |

#### 測試以 Scenario ID 前綴標出涵蓋的驗收標準

| Scenario                       | 對應來源    | 證據                                                                                                                                       | 結果 |
| :----------------------------- | :---------- | :----------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 字串開頭的標籤計入涵蓋         | #820 任務 2 | `check-scenario-coverage.test.mjs`「a tag right after the opening quote counts as coverage」                                               | 通過 |
| 並列的標籤各自計入             | #820 任務 2 | 「tags written side by side each count」                                                                                                   | 通過 |
| 不在字串開頭的標籤不計入       | #820 任務 2 | 「a tag that is not at the start of the string does not count」                                                                            | 通過 |
| 格式不合的標籤被列出           | #820 任務 2 | 「a malformed tag is reported with its file, line and text」                                                                               | 通過 |
| 四個測試位置以外的標籤不計入   | #820 任務 2 | 「a tag outside the four test locations does not count」                                                                                   | 通過 |
| 迭代資料列的字面值標籤各自計入 | #820 任務 2 | 「literal tags in the rows a loop iterates over each count」；實地：`e2e/account/google-callback.spec.ts` 的 S21／S23 在線上報告中計為涵蓋 | 通過 |
| 位數不同的同一號視為同一條     | #820 任務 2 | 「the same number written with more digits is the same scenario」                                                                          | 通過 |

#### ledger 只記例外且結構固定

| Scenario               | 對應來源    | 證據                                                                                                                                                    | 結果 |
| :--------------------- | :---------- | :------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| ledger 不是合法 JSON   | #820 任務 3 | 「a ledger that is not valid JSON exits 2」；實地：把 `scenario-ledger.json` 去掉最後一行後 `--check-input --ledger <檔>` → exit 2，`is not valid JSON` | 通過 |
| moved 沒有接手 issue   | #820 任務 3 | 「a moved entry without an issue exits 2」                                                                                                              | 通過 |
| owner 不是三層名詞之一 | #820 任務 3 | 「an owner that is not one of the three layers exits 2」                                                                                                | 通過 |
| 同一個 ID 有兩筆       | #820 任務 3 | 「two entries for the same ID exit 2」                                                                                                                  | 通過 |
| 未知的欄位             | #820 任務 3 | 「an unknown field exits 2」（其餘結構規則：「the other structural rules of the ledger exit 2 as well」「a missing ledger exits 2」）                   | 通過 |

#### 對照報告列出每一種不一致

| Scenario                                     | 對應來源       | 證據                                                                                                       | 結果 |
| :------------------------------------------- | :------------- | :--------------------------------------------------------------------------------------------------------- | :--- |
| 對照報告列出沒對到的驗收標準且不擋 CI        | #820 任務 3、4 | 「a scenario with no tag and no exemption is UNMATCHED and does not fail the run」；實地見下方「缺口實測」 | 通過 |
| 測試標了規格中沒有的 ID                      | #820 任務 3    | 「a tag for an ID the spec does not have is UNKNOWN_ID with its file and line」                            | 通過 |
| 同一條在兩層都有測試時要求 ledger 指定主責層 | #820 任務 3    | 「a scenario tagged in two locations without an owner is NO_OWNER」                                        | 通過 |
| 指定了主責層就沒有發現                       | #820 任務 3    | 「naming the owner settles a scenario tagged in two locations」                                            | 通過 |
| 主責層沒有標註                               | #820 任務 3    | 「an owner whose layer carries no tag is OWNER_UNTAGGED」                                                  | 通過 |
| 只有一層卻寫了主責層                         | #820 任務 3    | 「an owner for a scenario tagged in only one location is OWNER_NOT_NEEDED」                                | 通過 |
| ledger 指向規格中沒有的 ID                   | #820 任務 3    | 「a ledger entry for an ID the spec does not have is LEDGER_UNKNOWN_ID」                                   | 通過 |
| 豁免還有效卻已經有測試                       | #820 任務 3    | 「an open exemption whose scenario already has a test is covered and EXEMPT_WITH_TESTS」                   | 通過 |

缺口實測（同一份 scratchpad 複本，把 `e2e/account/login-page.spec.ts` 的 `[01-01-S03] ` 前綴拿掉，`node scripts/check-scenario-coverage.mjs --offline`）：exit 0，摘要 `covered 49 … unmatched 1`，發現 `UNMATCHED 01-01-S03  沒填 Email 就送出`。

#### 豁免只在接手 issue 開著時有效

| Scenario                      | 對應來源        | 證據                                                                                                                                                                                                                                                            | 結果 |
| :---------------------------- | :-------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 接手 issue 開著時算豁免       | #820 任務 3     | 「an exemption whose issue is open is exempt with no finding」；實地：#726 為 OPEN，線上報告 `exempt 1`、0 finding                                                                                                                                              | 通過 |
| 接手 issue 關閉後豁免失效     | #820 任務 3     | 「an exemption whose issue is closed is EXPIRED and counts as unmatched」                                                                                                                                                                                       | 通過 |
| 接手編號不是 issue            | #820 任務 3     | 「an exemption whose number is not an issue is ISSUE_MISSING and counts as unmatched」「the gh resolver maps open, closed and a pull request」「the gh resolver treats 404 and 410 as missing and every other failure as unknown」                              | 通過 |
| 查不到 issue 狀態時報無法判斷 | #820 任務 3、R7 | 「offline, an exemption is UNDETERMINED, not exempt, and the run still exits 0」「with no gh on PATH the default resolver makes every exemption undetermined」；實地 `--offline` → `exempt 0 … undetermined 1`、`UNDETERMINED 01-01-S46  #726: offline`、exit 0 | 通過 |
| 由檔案提供 issue 狀態         | #820 任務 3     | 「an issue-state file supplies the state and an unlisted number is undetermined」「an issue-state file that cannot be read exits 2」                                                                                                                            | 通過 |

#### 對照報告只報告，輸入壞掉才失敗

| Scenario                        | 對應來源    | 證據                                                                                                                                                                                                                 | 結果 |
| :------------------------------ | :---------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 有發現時照樣以 0 結束           | #820 任務 4 | 「findings leave the exit code at 0 between the report-only banner and the count」                                                                                                                                   | 通過 |
| 用法錯誤時以 2 結束             | #820 任務 4 | 「--offline together with --issues is a usage error」「unknown options and missing values are usage errors」；實地 `--offline --issues x.json` → exit 2，`--issues and --offline cannot be used together`            | 通過 |
| ledger 讀不懂時檢查器以失敗結束 | #820 任務 4 | 「--check-input rejects an issue that is a string」（另有「--check-input fails when a test location is missing」「…when docs/specs is missing」「a page whose IDs do not parse exits 2 and points at check-specs」） | 通過 |
| 只驗輸入通過                    | #820 任務 4 | 「--check-input prints one line and asks about no issue」；實地 `node scripts/check-scenario-coverage.mjs --check-input` → `check-scenario-coverage: inputs OK`、exit 0                                              | 通過 |
| 機器可讀的輸出                  | #820 任務 4 | 「--json prints the pages and findings as one object」                                                                                                                                                               | 通過 |

#### 對照檢查在 CI 的位置（CI 形狀以 `ci-workflow.test.mjs` 斷言驗證）

| Scenario                            | 對應來源                 | 證據                                                                                                                                                                                                                                                                                                      | 結果 |
| :---------------------------------- | :----------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 檢查器回歸測試失敗時 specs job 失敗 | #820 任務 4、T9          | `ci-workflow.test.mjs`「specs runs the checker's regression tests, then validates its inputs after the flows」（`specs` 有 `node --test scripts/tests/check-scenario-coverage.test.mjs` 一步）＋ 回歸測試「a moved entry without an issue exits 2」；`ci-wiring-tests.sh` 確認每個 `*.test.mjs` 都接進 CI | 通過 |
| 重排 ID 的 PR 在 specs job 失敗     | #820 任務 4              | `ci-workflow.test.mjs`「specs checks out two commits and compares the specs with HEAD^1」＋「a Scenario that changes its ID is reported」＋上方換號實測                                                                                                                                                   | 通過 |
| ledger 壞掉的 PR 在 specs job 失敗  | #820 任務 4              | `ci-workflow.test.mjs`「specs runs the checker's regression tests, then validates its inputs after the flows」（`--check-input` 一步）＋「a ledger that is not valid JSON exits 2」＋上方實測                                                                                                             | 通過 |
| 有涵蓋缺口的 PR 不被擋              | #820 任務 4、ADR-007 D1  | `ci-workflow.test.mjs`「scenario-coverage runs the report with the built-in token on that step only」（報告步驟不帶 `--check-input`）＋「a scenario with no tag and no exemption is UNMATCHED and does not fail the run」＋上方缺口實測                                                                   | 通過 |
| 回歸測試不對外查詢                  | #820 任務 4、Hard Rule 8 | 「with no gh on PATH the default resolver makes every exemption undetermined」「the checker imports nothing but Node built-ins」；回歸測試全部以 `--issues` 檔、`--offline` 或空 `PATH` 執行                                                                                                              | 通過 |

#### 01-01 是第一個帶 Scenario ID 的規格頁

| Scenario                   | 對應來源         | 證據                                                                                                                                                                                                                                                                                                                                                                                     | 結果 |
| :------------------------- | :--------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 01-01 試跑的摘要與基準一致 | #820 任務 5      | 線上 `node scripts/check-scenario-coverage.mjs`（`gh` 已登入、`gh issue view 726` → OPEN）：`01-01  51 scenarios  covered 50  partial 0  exempt 1  unmatched 0  undetermined 0`、`check-scenario-coverage: 0 finding(s)`、exit 0；PR #850 的 CI `scenario-coverage` job 也 pass。回歸測試的對應形狀：「the fixture repository is fully covered with one open exemption and no findings」 | 通過 |
| 01-01 加欄不改條文         | #820 任務 1、Q12 | 以腳本逐列比對 `origin/main` 與 `HEAD` 的 `docs/specs/01-account/01-login.mdx` §驗收標準：兩邊都是 52 列（表頭 + 51 列），`HEAD` 每列去掉第一格後與 `origin/main` 逐字相同（0 筆差異），ID 依列序為 `01-01-S01`～`01-01-S51`；表格以外的差異只有 `updatedAt` 與 §變更紀錄 新增一列                                                                                                       | 通過 |

#### 撰寫規則與移交流程反映 Scenario ID

| Scenario                      | 對應來源    | 證據                                                                                                                                                                                                                                                  | 結果 |
| :---------------------------- | :---------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 新規格頁的範本帶 ID 欄        | #820 任務 6 | `.claude/skills/spec-writing/templates/spec-page.mdx` 第 115–117 行：表頭 `\| ID \| Scenario \| Given \| When \| Then \|`，範例列 `NN-NN-S01`、`NN-NN-S02`；writing-guide 第 270–273 行寫明只增不重排、刪除以完整 ID 記入 §變更紀錄、新頁從 ID 欄開始 | 通過 |
| 附錄改為採用輕量版            | #820 任務 6 | `docs/development/rules/testing-agent-rules.mdx` 第 352 行：「採用輕量版：只借 owner layer 與 ledger 概念」、查證版本 `main` `fed7ecd61a798690930302f0a35ce4b9de2362d2`、查證日 2026-11-29；該列不再寫「不採用」                                      | 通過 |
| 移出本次的驗收標準要寫 ledger | #820 任務 3 | `openspec/schemas/label-suite-sdd/templates/clarification.md` 第 48 行與 `.claude/skills/clarify/SKILL.md` 第 237 行都寫明：規格頁已有 ID 欄時寫一筆 `status: "moved"`、`issue` 為接手 issue                                                          | 通過 |
| 部分驗證要寫 ledger           | #820 任務 3 | `.claude/agents/acceptance-verifier.md` 第 46 行：標「部分驗證 → #N」且該頁已有 ID 欄時寫一筆 `status: "partial"`、`issue: N`                                                                                                                         | 通過 |

#### specs/ci-quality-gates — MODIFIED「CI 檢查只有讀取權限且不使用 secret」

| Scenario                      | 對應來源        | 證據                                                                                                                                                       | 結果 |
| :---------------------------- | :-------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 新 job 不引用 secret          | Hard Rule 8、S9 | `ci-workflow.test.mjs`「no new job references secrets.」「only scenario-coverage declares permissions, exactly contents and issues read」                  | 通過 |
| 只有對照報告的 job 能讀 issue | ADR-008 D3      | 「only scenario-coverage declares permissions, exactly contents and issues read」（走過全部 job，含既有 job；工作流程層 `deepEqual { contents: "read" }`） | 通過 |
| 內建 token 只給印報告的那一步 | S9              | 「scenario-coverage runs the report with the built-in token on that step only」                                                                            | 通過 |
| 其他 job 擴權時 CI 失敗       | S9              | 「an existing job that gains issues: read is caught」「scenario-coverage asking for a write permission is caught」                                         | 通過 |
| token 放在 job 層時 CI 失敗   | S9              | 「GH_TOKEN moved to the job env of scenario-coverage is caught」                                                                                           | 通過 |

合計 70 個 Scenario（scenario-coverage 65、ci-quality-gates 5），全部通過。

spec 沒描述、實作出現的額外行為：`check-scenario-coverage.test.mjs`「the gh resolver asks once per issue number」（同一編號只查一次，design D8 有寫）、「a partial entry with an open issue counts as partial」、`check-specs.test.mjs`「a new ID that this change also writes into the changelog passes」（0f71a107 修正：本 PR 自己在 §變更紀錄 提到的新 ID 不被高水位擋下）、「an acceptance section with no table at all yields no scenarios and does not throw」。四者都與 spec 一致、不擴張範圍。

### 規格頁驗收標準覆蓋

**不適用。** 本 change 不實作任何 `docs/specs/` 規格頁的行為：它新增的是規格與測試之間的對照工具（腳本、ledger、CI job 與撰寫規則）。唯一動到的規格頁 `docs/specs/01-account/01-login.mdx` 只加了 ID 欄（條文逐字未改，見上方「01-01 加欄不改條文」），它 51 條驗收標準的行為由已歸檔的 login 相關 change 驗收，本次不重驗、也不移交。01-01-S46 的豁免沿用歸檔的 login-auth-guard clarification 既有的移出（#726，OPEN），本次只是把它寫進 `scenario-ledger.json`，不是新的移交，`ops` 不需要為它在 #726 加移交清單。

| 規格頁 | 驗收標準（Scenario 名稱） | 去處 | 本次驗到哪裡／說明         |
| :----- | :------------------------ | :--- | :------------------------- |
| （無） | —                         | —    | 本 change 不實作規格頁行為 |

### Decision Table

本 change 沒有系統角色、任務成員身分或資料狀態的維度（無 API、無畫面）。改以檢查器的輸入條件組合表列：

| 檢查                 | 輸入條件                                                                                                                      | 預期                                                                                                            | 驗證方式                             | 結果 |
| :------------------- | :---------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------- | :----------------------------------- | :--- |
| check-specs          | 四欄表頭                                                                                                                      | 0，不做 ID 檢查                                                                                                 | 自動（回歸）＋實地 19 頁             | 通過 |
| check-specs          | 五欄表頭、ID 全合格                                                                                                           | 0                                                                                                               | 自動＋實地 01-01                     | 通過 |
| check-specs          | 表頭無 Scenario 欄                                                                                                            | 非 0                                                                                                            | 自動                                 | 通過 |
| check-specs          | ID 空白／`S7`／`1-01-`／`S00`／他頁頁碼／`S07`+`S007`／`<mark>`                                                               | 各一則錯誤、非 0                                                                                                | 自動                                 | 通過 |
| check-specs          | ID `S99`→`S100`→`S101`（邊界）                                                                                                | 0                                                                                                               | 自動                                 | 通過 |
| check-specs `--base` | 新號 ≤ 高水位／刪除未記／刪除已記／重發刪掉的最高號／同名換號／改名同號／首次加欄／兩版都無 ID 欄／新頁無 ID 欄／新頁有 ID 欄 | 非0／非0／0／非0／非0／0／0／不報／非0／0                                                                       | 自動＋換號實地                       | 通過 |
| check-specs          | 無 `--base` 且有 ID 欄／無 ID 欄                                                                                              | 印未檢查行／不印                                                                                                | 自動                                 | 通過 |
| check-specs          | `--base` 無效 ref／多一個 `--`／其他未知參數                                                                                  | 2／照常／用法錯                                                                                                 | 自動＋實地                           | 通過 |
| check-flows          | 五欄表頭／無 Scenario 欄／名稱只在註解中                                                                                      | 0／非 0／非 0                                                                                                   | 自動                                 | 通過 |
| coverage 標籤        | 開頭／並列／非開頭／格式不合／四位置以外／迭代字面值／多位數同號                                                              | 計／各計／不計／MALFORMED／不計／各計／同一條                                                                   | 自動                                 | 通過 |
| coverage ledger      | 非 JSON／缺 issue／owner 非三層／重複 id／未知欄位／issue 是字串／檔案不存在                                                  | 皆 2                                                                                                            | 自動＋實地（非 JSON）                | 通過 |
| coverage 分類        | 無標註無豁免／未知 ID／兩層無 owner／兩層有 owner／owner 層無標註／一層有 owner／ledger 未知 ID／豁免仍開但已有測試           | UNMATCHED／UNKNOWN_ID／NO_OWNER／無發現／OWNER_UNTAGGED／OWNER_NOT_NEEDED／LEDGER_UNKNOWN_ID／EXEMPT_WITH_TESTS | 自動＋缺口實地                       | 通過 |
| coverage issue 狀態  | open／closed／PR 或 404／410／其他失敗／離線／無 gh／狀態檔（含未列編號、讀不懂）                                             | 豁免／EXPIRED／ISSUE_MISSING／UNDETERMINED／UNDETERMINED／UNDETERMINED／依檔、未列 UNDETERMINED、2              | 自動＋實地（open、offline）          | 通過 |
| coverage 模式        | 有發現／`--offline`+`--issues`／未知參數／`--check-input` 合格／`--json`                                                      | 0／2／2／0 一行／JSON 物件                                                                                      | 自動＋實地                           | 通過 |
| CI 設定              | 既有 job 加 `issues: read`／`scenario-coverage` 加寫入權限／`GH_TOKEN` 移到 job 層                                            | 斷言失敗                                                                                                        | 自動（記憶體中改過的 workflow 物件） | 通過 |

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                                                                                                   | 結果                                 |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------- |
| 5 任務設定驅動     | 不適用：本 change 不碰任何任務類型、`input_type` 或 `outputs[]` 的路徑；`backend/app`、`frontend/src` 對 `origin/main` 無差異。檢查器也沒有綁死某一頁：它讀 `docs/specs/**` 中任何有 ID 欄的頁，回歸測試以假規格頁（`scripts/tests/fixtures/scenario-coverage/docs/specs/01-account/01-login.mdx`、`02-register.mdx`）驗證 | 通過（不適用，已確認無相關路徑變更） |
| 6 測試集答案不外露 | 不適用：本 change 沒有新增或修改任何標記員可到達的端點或畫面；後端與 e2e 測試只改標題／docstring 開頭，斷言不變。完整 e2e（223 passed）與後端兩輪測試（SQLite 1882 passed、PostgreSQL 1887 passed）全綠，既有測試未退步                                                                                                    | 通過（不適用，既有防線未退步）       |

### DoD

| 項目                                 | 指令                                                                                                                                                                                                               | 結果                                                                                                                                              |
| :----------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ |
| 腳本回歸                             | `node --test scripts/tests/*.test.mjs`                                                                                                                                                                             | 通過：786 tests、47 suites、786 pass、0 fail                                                                                                      |
| CI 接線                              | `scripts/tests/ci-wiring-tests.sh`                                                                                                                                                                                 | 通過：`ci-wiring-tests: OK (13 shell suite(s))`                                                                                                   |
| 規格結構（含只增不重排）             | `git fetch origin && pnpm check:specs --base origin/main`                                                                                                                                                          | 通過：`check-specs: docs OK`、exit 0，沒有 not-checked 行                                                                                         |
| 流程圖                               | `node scripts/check-flows.mjs`                                                                                                                                                                                     | 通過：`18 components OK, 8 Logic Flow layouts OK`、exit 0（2 則 WARN 屬 07-02，`origin/main` 既有，非本 change）                                  |
| 對照輸入                             | `node scripts/check-scenario-coverage.mjs --check-input`                                                                                                                                                           | 通過：`check-scenario-coverage: inputs OK`、exit 0                                                                                                |
| 01-01 試跑（線上）                   | `node scripts/check-scenario-coverage.mjs`                                                                                                                                                                         | 通過：`01-01  51 scenarios  covered 50  partial 0  exempt 1  unmatched 0  undetermined 0`、`0 finding(s)`、exit 0                                 |
| openspec                             | `pnpm exec openspec validate scenario-coverage --strict`                                                                                                                                                           | 通過：`Change 'scenario-coverage' is valid`                                                                                                       |
| 後端 lint／格式／型別                | `uv run ruff check .`、`uv run ruff format --check .`、`uv run mypy --strict app`                                                                                                                                  | 通過：All checks passed／206 files already formatted／no issues in 67 source files                                                                |
| 後端 SQLite                          | `cd backend && uv run pytest`                                                                                                                                                                                      | 通過：1882 passed、5 skipped（postgres 標記，照設計在 SQLite 輪跳過）                                                                             |
| 後端 PostgreSQL                      | 一次性容器 `postgres:16`（port 55433），`TEST_DATABASE_URL=postgresql+asyncpg://postgres:…@localhost:55433/postgres uv run pytest`                                                                                 | 通過：1887 passed、0 skipped；容器已 `docker rm -f`，確認無殘留                                                                                   |
| Alembic 雙層 upgrade／downgrade      | —                                                                                                                                                                                                                  | 不適用：本 change 沒有 migration；兩輪 pytest 內含既有的 migration 測試且全綠                                                                     |
| 前端                                 | `pnpm --filter frontend lint`、`typecheck`、`test`、`build`                                                                                                                                                        | 通過：eslint 0 warning；`tsc -b` 無錯；106 files／1501 tests passed；build 成功                                                                   |
| e2e                                  | `E2E_BASE_URL=http://localhost:5183 E2E_API_URL=http://localhost:8010 pnpm --filter e2e test`（主 repo 的 dev server 佔用 5173／8000，改用其他 port）                                                              | 通過：223 passed（3.6m），0 failed、0 flaky                                                                                                       |
| semgrep（`semgrep/semgrep:1.186.0`） | `semgrep --test .semgrep/`；`semgrep scan --error --config .semgrep/label-suite.yml backend/ frontend/ e2e/`；`semgrep scan --error --x-ignore-semgrepignore-files --config .semgrep/test-boundaries.yml backend/` | 通過：7/7 tests passed；0 findings；0 findings（三步 exit 0）                                                                                     |
| Prettier                             | `pnpm format:check`                                                                                                                                                                                                | 通過                                                                                                                                              |
| OpenAPI                              | `cd backend && uv run python -m app.scripts.export_openapi` 後 `git status --porcelain`                                                                                                                            | 通過：無差異（本 change 無 API）                                                                                                                  |
| 文件站建置                           | 依指示**不在本機或 worktree 建置 NoteCraft**                                                                                                                                                                       | 以 PR #850 的 CI `docs-site` job 為證據：pass                                                                                                     |
| PR CI                                | `gh pr checks 850`（head `8bb21861`）                                                                                                                                                                              | 全部 19 項 pass（含 `specs`、`scenario-coverage`、`semgrep`、`docs-site`、`e2e`、`backend-sqlite`、`backend-postgres`、`frontend`、三個 `hooks`） |
| 文件同步                             | 讀過 `testing-agent-rules.mdx`、writing-guide、範本、clarify、acceptance-verifier、ops、config、schema 的對應段                                                                                                    | 通過：見上方「撰寫規則與移交流程反映 Scenario ID」                                                                                                |

### 殘留風險（非阻擋）

- **同一張 PR 內刪掉一個 ID、又把同一號發給新條目，機械檢查擋不下來**（code review 的非阻擋意見）。只增不重排以基準版本比對：若 PR 在 §變更紀錄 記下刪除 `01-01-S12`，又在同一 PR 把 `01-01-S12` 發給另一條，從工具看它與「改名不換號」無法區分（兩者都是同一 ID 在兩版都存在、名稱不同）。這一點由 code review 與 docs review 人工把關；writing-guide 第 272 行已寫明刪除的 ID 不再使用。
- 對照報告目前只報告、不擋 CI；要不要改成 gate 留在 #820 由維護者決定。
- 第二批規格頁的 ID 欄與測試前綴留在 #820；在那之前，對照報告只涵蓋 01-01。

### 人工驗收步驟（留作紀錄）

1. **啟動**：本 change 不需要啟動後端或前端，也不需要資料庫或 `DATABASE_URL`。只需 repo 根目錄、Node（版本見 `.nvmrc`）與已登入的 `gh`（線上報告要查 #726 的狀態）。
   ```bash
   git fetch origin
   git switch feat/scenario-coverage   # 合併後改在 main
   ```
2. **用什麼身分登入**：不登入平台。`gh auth status` 要顯示一個能讀 `label-suite/label-suite` issue 的帳號；沒有 `gh` 也可以做第 3 步的離線版本。
3. **要執行哪幾個指令**：
   - `pnpm check:scenarios`
   - `pnpm check:scenarios --offline`
   - `node scripts/check-scenario-coverage.mjs --check-input`
   - `pnpm check:specs --base origin/main`
   - 打開 `docs/specs/01-account/01-login.mdx` 的 §驗收標準 與 repo 根目錄的 `scenario-ledger.json`
4. **每一步預期看到什麼**：
   - `pnpm check:scenarios`：第一行 `check-scenario-coverage: report only, findings do not fail the run`；接著 `01-01  51 scenarios  covered 50  partial 0  exempt 1  unmatched 0  undetermined 0`；最後 `check-scenario-coverage: 0 finding(s)`。若 #726 已關閉，會改成一則 `EXPIRED 01-01-S46`，而且 `unmatched 1`：那是豁免到期，要補測試或改寫 ledger，不是本工具壞掉
   - `--offline`：`exempt 0 … undetermined 1`，外加一則 `UNDETERMINED 01-01-S46  #726: offline`，結束碼仍是 0
   - `--check-input`：只印 `check-scenario-coverage: inputs OK`
   - `check:specs --base origin/main`：`check-specs: docs OK`，**不會**出現 `append-only rules not checked (no --base)`；不帶 `--base` 時才會出現那一行
   - 01-01 表頭是 `| ID | Scenario | Given | When | Then |`，第一列 `01-01-S01 登入頁顯示完整的登入入口`、最後一列 `01-01-S51`；ledger 共 7 筆（S46 `moved` #726，S08／S09／S19／S21 `owner: e2e`，S24／S26 `owner: integration`）
5. **刻意要試的失敗路徑**（在拋棄式複本做，例如 `git clone --shared . <暫存目錄>`，不要改工作區）：
   - 把 01-01「沒填密碼就送出」那一列的 ID 由 `01-01-S04` 改成 `01-01-S99`，執行 `node scripts/check-specs.mjs docs --base HEAD`：預期 exit 1，兩則錯誤，分別說 `01-01-S04` 被刪掉卻沒記在 §變更紀錄，以及 `moved from 01-01-S04 to 01-01-S99; an issued ID never changes`
   - 把 `e2e/account/login-page.spec.ts` 中標題開頭的 `[01-01-S03] ` 刪掉，執行 `node scripts/check-scenario-coverage.mjs --offline`：預期 exit 0，但摘要變成 `covered 49 … unmatched 1`，並有 `UNMATCHED 01-01-S03  沒填 Email 就送出`
   - 刪掉 `scenario-ledger.json` 的最後一行，執行 `node scripts/check-scenario-coverage.mjs --check-input`：預期 exit 2，訊息寫 ledger `is not valid JSON`
   - `node scripts/check-scenario-coverage.mjs --offline --issues x.json`：預期 exit 2，`--issues and --offline cannot be used together`
6. **收尾**：刪掉第 5 步的暫存複本即可；本 change 不寫資料庫、不起任何服務，沒有要關的東西。

### 缺陷

無。

### 待處理

無。
