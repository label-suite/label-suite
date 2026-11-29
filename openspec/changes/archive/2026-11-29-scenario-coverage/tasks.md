# Tasks

依相依順序排列：表格解析與 ID 驗證 → 只增不重排 → 對照檢查器與 ledger 骨架 → CI 接線 → 01-01 加 ID 欄與 `spec-writing` → 三層測試回填 → ledger 與試跑 → 規則文件 → 移交流程文件 → 整合驗證。每個群組單獨提交後都能通過它動到那一層的檢查，`specs` job 也不會因這個群組失敗：腳本先接受新表頭（群組 1），01-01 才加欄（群組 5）；新的 `*.test.mjs` 在同一個群組就寫進 `ci.yml`，否則 `scripts/tests/ci-wiring-tests.sh` 會失敗。測試與實作在同一個 task（TDD，`docs/development/architecture.mdx` §測試分層）：先寫對應 Scenario 的測試、看它失敗，再實作。行為以 `specs/` 為準，做法以 `design.md` 與 `system-design.md`（sd）為準；本 change 沒有 API、資料表或畫面變更。

**角色**：`openspec/config.yaml` 的 `rules.tasks` 只列 `[@backend-developer]`、`[@frontend-developer]`、`[@dba]`、`[@technical-writer]` 四個實作角色，沒有把 `scripts/` 與 `.github/workflows/` 對應到哪一個角色。本份照已歸檔 change 的前例：`scripts/` 與 CI 的實作與回歸測試派 `[@backend-developer]`（歸檔 tasks 中動到 `ci.yml`、`scripts/check-*`、`scripts/tests` 的 task 以它最多），`e2e/` 的測試派 `[@frontend-developer]`（歸檔 tasks 中 `e2e/` 的 task 以它最多）。規格頁、`spec-writing`、規則與流程文件派 `[@technical-writer]`（clarification §交給後續產出）。同一個 worktree 一次只派一個角色，不讓兩個 agent 同時提交。

**#723、#724 的教訓（每個 task 都適用）**：

- `backend/`、`frontend/src/`（含 `*.test.ts`、`*.test.tsx`）、`e2e/` 與 `scripts/` 不寫 `password: "..."`、`token: "..."`、`secret: "..."` 這類「名稱含 password／token／secret、值是字串字面值」的形狀；需要時以名稱不含這些字的常數或執行時產生的值帶入。回歸測試的 fixture 與 CI 設定也一樣（`GH_TOKEN` 只取 `${{ github.token }}`，不寫字面值）
- 不以 `nosemgrep` 或任何忽略註解豁免檢查；規則擋下就改寫程式
- 回填 ID 只改測試標題、`describe` 標題或 docstring 的開頭，以及迴圈每次驗不同條時在迭代資料列加一個字面值 `tag` 欄位、讓標題讀那一列（7.2）；不改斷言、不改測試行為、不搬動測試

**不在本 change 範圍**（遇到不得順手做，要做就停下回報主 session）：

- 01-01 以外規格頁的 ID 欄與測試前綴（第二批），以及讓對照報告擋 CI 的參數或設定；兩者留在 #820（clarification Q1）
- 改 01-01 的任何條文、Scenario 名稱或 Given／When／Then；改 `docs/specs/` 其他頁、`docs/specs/00-prd.mdx`、`design/prototype/`
- 把對照檢查器加進 pre-commit 路由（`scripts/check-changed.sh`）或 `scripts/check.mjs`；把 `scenario-coverage` 設為分支保護的必要檢查
- 改 openspec 的「來源：」或 acceptance 覆蓋表為用 ID（clarification Q13）
- `docs/diagrams/architecture/` 的常駐文件（本次無異動，sd §常駐文件異動）

共用指令（在 repo 根目錄執行）：

- 腳本回歸：`node --test scripts/tests/`，以及 `bash scripts/tests/ci-wiring-tests.sh`
- 規格結構與流程圖：`pnpm check:specs`、`pnpm check:specs --base origin/main`（先 `git fetch origin main`）、`pnpm check:flows`
- 對照檢查器：`pnpm check:scenarios`（群組 3 起才有）
- 後端：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run pytest`（回報附 skipped 數）；PostgreSQL 一輪：`cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest`（本機 `docker run postgres:16`，應為 0 skipped）
- 前端：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- e2e：`pnpm --filter e2e test`
- semgrep（CI `semgrep` job 的三個步驟，以 docker `semgrep/semgrep:1.186.0`）：`semgrep --test .semgrep/`；`semgrep scan --error --config .semgrep/label-suite.yml backend/ frontend/ e2e/`；`semgrep scan --error --x-ignore-semgrepignore-files --config .semgrep/test-boundaries.yml backend/`
- 動到 `docs/` 時：`pnpm check:specs`；**不在本機或 worktree 執行 NoteCraft 建置**（會污染共用快取），以本 PR 的 CI `docs-site` job 為證據
- 不得用 `npm install` 或 `pip install`；本 change 不新增任何套件（design D5、D7）

## 1. 驗收標準表依表頭讀取與 ID 欄驗證

- [x] 1.1 `scripts/check-specs.mjs`：新增依表頭找 `Scenario` 欄與 `ID` 欄的表格解析（沿用 `chapterRange()`、`tableRows()`、`stripIgnored()`），`scenarios()` 改回傳每列的 ID、名稱與行號；表頭沒有 `Scenario` 欄報錯；有 ID 欄時逐列驗證格式 `NN-NN-S<n>`（至少兩位、從 1 起）、頁碼前綴等於本頁編號、以頁碼加數值判斷唯一；匯出 ID 的格式與解析供其他腳本使用（design D2、D3；sd §ID 欄：表格形狀與依表頭找欄、§ID 的驗證）。先在 `scripts/tests/check-specs.test.mjs` 寫 `specs/scenario-coverage`「驗收標準表依表頭讀取 Scenario 欄」的「規格頁加上 ID 欄後結構檢查與流程圖檢查照樣通過」（結構檢查部分）、「沒有 ID 欄的規格頁照舊通過」、「表頭沒有 Scenario 欄時結構檢查失敗」，以及「Scenario ID 的格式與唯一」全部七個 Scenario。驗證：`node --test scripts/tests/check-specs.test.mjs` 與 `pnpm check:specs` 通過（現有 20 頁都是四欄，應無新錯誤） [@backend-developer]
- [x] 1.2 `scripts/check-flows.mjs`：`readPage()` 不再自己讀 §驗收標準 的第一格，改匯入 `check-specs.mjs` 的 `scenarios()` 與 `stripIgnored()` 取名稱集合；表頭沒有 `Scenario` 欄時，經共用的 `scenarios()` 一樣以錯誤失敗，不退回讀第一格（design D2；sd §ID 欄 的 `readPage()` 片段）。先在 `scripts/tests/check-flows.test.mjs` 寫五欄表頭的正例（「規格頁加上 ID 欄後結構檢查與流程圖檢查照樣通過」的流程圖部分）、「表頭沒有 Scenario 欄時流程圖檢查也失敗」與「註解裡的表格列不算進流程圖對應」。驗證：`node --test scripts/tests/check-flows.test.mjs` 與 `pnpm check:flows` 通過 [@backend-developer]

## 2. 只增不重排

- [x] 2.1 `scripts/check-specs.mjs` 加 `--base <git-ref>`：先以 `git rev-parse --verify --quiet <ref>^{commit}` 確認，無效時以 2 結束；參數解析略過開頭的 `--`（`pnpm check:specs --base origin/main` 經 pnpm 傳進來時可能帶這一個），其他未知參數仍是用法錯；對**每一頁**規格以 `git show <ref>:<path>` 取基準版本：A0 對每一頁都執行（基準中不存在、且現在沒有 ID 欄的頁是錯誤），A1～A3 只對現在有 ID 欄的頁執行——A1（新號大於高水位：基準表中最大號與本頁 §變更紀錄 提到的本頁 ID 最大號取大）、A2（消失的 ID 要出現在 §變更紀錄）、A3（同名 Scenario 不換號）；沒給 `--base` 且有任何一頁有 ID 欄時多印 `check-specs: append-only rules not checked (no --base)`（design D4；sd §只增不重排）。git 以 `execFileSync` 呼叫，前例 `scripts/ci-changed-paths.mjs`。先在 `scripts/tests/check-specs.test.mjs` 以暫存 git repo 寫 `specs/scenario-coverage`「已發出的 ID 只增不重排」全部九個 Scenario（含「既有頁沒有 ID 欄不觸發只增不重排」）與「沒有比較基準時不宣稱驗過只增不重排」三個 Scenario（含「參數前多一個 -- 照樣接受」）。驗證：`node --test scripts/tests/check-specs.test.mjs`、`pnpm check:specs`、`git fetch origin main && pnpm check:specs --base origin/main` 都以 0 結束 [@backend-developer]

## 3. 對照檢查器與 ledger 骨架

- [x] 3.1 新增 `scripts/check-scenario-coverage.mjs`（只用 Node 內建模組）：參數 `--root`、`--ledger`、`--issues <file>`／`--offline`（互斥）、`--json`、`--check-input`，用法錯以 2 結束（照 `scripts/check-critical-coverage.mjs` 的 `parseArgs` 與 `UsageError` 慣例，design D9）；從 `docs/specs/**` 找出有 ID 欄的頁（匯入 `check-specs.mjs` 的表格解析與 ID 解析）；在 `backend/tests/unit`、`backend/tests/integration`、`frontend/src` 的 `*.test.ts(x)`、`e2e` 的 `*.spec.ts` 掃字串開頭的標籤與格式不合的字樣（排除 `node_modules/`，sd §檢查器怎麼找前綴）；讀並驗證 ledger 結構（sd §薄 ledger 的欄位表）；分類並印每頁摘要與 `UNMATCHED`、`UNKNOWN_ID`、`MALFORMED`、`NO_OWNER`、`OWNER_UNTAGGED`、`OWNER_NOT_NEEDED`、`LEDGER_UNKNOWN_ID`、`EXEMPT_WITH_TESTS`（sd §`scripts/check-scenario-coverage.mjs` 的分類與報告格式）。issue 狀態先只接 `--issues` 與 `--offline` 兩種，預設查詢在 3.2 補。先在新檔 `scripts/tests/check-scenario-coverage.test.mjs` 與 `scripts/tests/fixtures/scenario-coverage/`（假規格頁、假三層測試檔、假 ledger、假 issue 狀態檔）寫 `specs/scenario-coverage`「測試以 Scenario ID 前綴標出涵蓋的驗收標準」七個（含「迭代資料列的字面值標籤各自計入」）、「ledger 只記例外且結構固定」五個、「對照報告列出每一種不一致」八個、「對照報告只報告，輸入壞掉才失敗」五個 Scenario，以及「豁免只在接手 issue 開著時有效」中以狀態檔或離線模式可驗的四個（開著、關閉、不是 issue、由檔案提供；離線部分屬「查不到 issue 狀態時報無法判斷」）。同一步在 `.github/workflows/ci.yml` 的 `specs` job、`Flow checker regression tests` 之後加一步 `node --test scripts/tests/check-scenario-coverage.test.mjs`，讓 `ci-wiring-tests.sh` 通過（design D10）。驗證：`node --test scripts/tests/`、`bash scripts/tests/ci-wiring-tests.sh` 通過 [@backend-developer]
- [x] 3.2 預設的 issue 查詢：每個不重複的編號執行一次 `gh api repos/{owner}/{repo}/issues/<n> --jq '{state: .state, pr: (.pull_request != null)}'`，15 秒逾時；`open`／`closed` 照填，PR 編號或 stderr 含 `HTTP 404`／`HTTP 410` 判為 `missing`，其他任何失敗（找不到 `gh`、未登入、403、逾時、網路錯）判為 `unknown` 並帶原因（design D8；sd §接手 issue 的狀態）。先寫「查不到 issue 狀態時報無法判斷」（離線與找不到 `gh` 兩種）與「回歸測試不對外查詢」：以子行程把 `PATH` 設成空目錄、不帶 `--issues`／`--offline`，斷言每筆豁免都是 `UNDETERMINED`。驗證：`node --test scripts/tests/check-scenario-coverage.test.mjs` 在斷網環境通過 [@backend-developer]
- [x] 3.3 新增 repo 根目錄 `scenario-ledger.json`：頂層 `$comment`（照 sd §薄 ledger 的範例句）與空的 `entries`；`package.json` 加 `"check:scenarios": "node scripts/check-scenario-coverage.mjs"`，不改 `scripts/check-changed.sh`、`scripts/check.mjs`（design D9、D10）。驗證：`node scripts/check-scenario-coverage.mjs --check-input` 印 `check-scenario-coverage: inputs OK` 並以 0 結束；`pnpm check:scenarios --offline` 以 0 結束（此時沒有任何頁有 ID 欄） [@backend-developer]

## 4. CI 接線

- [x] 4.1 `.github/workflows/ci.yml`：`specs` job 的 `actions/checkout` 加 `fetch-depth: 2`；`Check PRD and module specs` 那一步改成 `node scripts/check-specs.mjs docs --base HEAD^1`；在 `Check the business flow diagrams` 之後加一步 `node scripts/check-scenario-coverage.mjs --check-input`。新增一律執行的 `scenario-coverage` job（不進 `changes` 的條件、不裝相依套件）：job 層 `permissions` 恰好 `contents: read` 與 `issues: read`，job 層不設 `env`（尤其不得有 `GH_TOKEN`）；checkout、`setup-node`（`node-version-file: .nvmrc`、`package-manager-cache: false`），再一步執行 `node scripts/check-scenario-coverage.mjs`，只在這一步的 `env` 設 `GH_TOKEN: ${{ github.token }}` 與 `GH_REPO: ${{ github.repository }}`（design D10；sd §CI 接線）。`scripts/tests/ci-workflow.test.mjs` 同步改：(1) `ALWAYS_RUN_JOBS` 加 `scenario-coverage`；(2) 權限斷言改為走過**全部** job（含 `EXISTING_JOBS`）：宣告 `permissions` 的 job 只能是 `scenario-coverage`，其值必須 `deepEqual` `{ contents: "read", issues: "read" }`，工作流程層仍是 `{ contents: "read" }`；`secrets.` 與 `hashFiles(` 兩項維持只檢查新 job；(3) `scenario-coverage` 的 job 層 `env` 不含 `GH_TOKEN`；報告步驟不帶 `--offline`、`--issues`、`--check-input` 且該步 `env.GH_TOKEN` 等於 `${{ github.token }}`，其他步驟都沒有 `GH_TOKEN`；(4) `specs` 的 `fetch-depth: 2`、`--base HEAD^1`、回歸測試步驟在 `--check-input` 之前。另加負向案例：以記憶體中改過的 workflow 物件（不改檔）給 `specs` job 加 `permissions: { contents: read, issues: read }`、給 `scenario-coverage` 多加 `pull-requests: write`、在 `scenario-coverage` 的 job 層 `env` 放 `GH_TOKEN`，三種都要被同一組斷言判為失敗。先寫這些斷言並看它們失敗，包含 `specs/ci-quality-gates` MODIFIED 的五個 Scenario 與 `specs/scenario-coverage`「對照檢查在 CI 的位置」中以設定可驗的部分。驗證：`node --test scripts/tests/ci-workflow.test.mjs`、`bash scripts/tests/ci-wiring-tests.sh` 通過；PR 推上後 `specs` 與 `scenario-coverage` 兩個 job 都 success [@backend-developer]

## 5. 01-01 加 ID 欄與 `spec-writing`

- [x] 5.1 依 `spec-writing` 改 `docs/specs/01-account/01-login.mdx`：§驗收標準 表頭改成 `| ID | Scenario | Given | When | Then |`，51 列依現有列序回填 `01-01-S01`～`01-01-S51`；Scenario 名稱與 Given／When／Then 一字不改；不加 `<mark>`，保留頁首既有徽章與第 48 列原有的 #720 標示，ID 那一格不包標示；更新 `updatedAt`；§變更紀錄 加一列，寫明只加 ID 欄、無新決議、條文一字未改（前例 #415、#260）（design D11；clarification Q12）。驗證：`pnpm check:specs`、`git fetch origin main && pnpm check:specs --base origin/main`、`pnpm check:flows` 都以 0 結束；`git diff` 中 §驗收標準 每一列去掉 ID 那一格後與 `main` 相同（`specs/scenario-coverage`「01-01 加欄不改條文」） [@technical-writer]
- [x] 5.2 `.claude/skills/spec-writing/templates/spec-page.mdx` 的 §驗收標準 範本表頭改成五欄，範例列 ID 寫 `NN-NN-S01` 的形式；`.claude/skills/spec-writing/references/writing-guide.md` §驗收標準 補 ID 的編號規則（格式、從 1 起、只增不重排、刪除記入 §變更紀錄、新頁從 ID 欄開始、改名不換號），§變更標示「新增一列表格」那一格把「Scenario 名稱那一格不包標示」的理由改成「檢查依表頭找 Scenario 欄逐字比對」，並寫明 ID 那一格同樣不包標示；writing-guide §驗收標準 的四欄範例表（現約第 251 行）改成五欄、範例列帶 ID；`.claude/skills/spec-writing/SKILL.md` 自我檢查中「§驗收標準 的 Scenario 名稱那一格不包標示」那一句（現約第 205 行）補「ID 那一格也不包標示」（design D12；clarification Q5、Q14）。驗證：`specs/scenario-coverage`「新規格頁的範本帶 ID 欄」成立；全文搜尋 writing-guide 與 `SKILL.md` 不再有「讀第一格」的說法，也沒有四欄的 §驗收標準 範例表 [@technical-writer]

## 6. 後端測試回填 ID

- [x] 6.1 在 `backend/tests/integration/test_account_login.py`、`backend/tests/integration/test_google_login.py` 中，對完整驗證 01-01 某條 Then 的測試函式，在 docstring 開頭加 `[01-01-Snn]`（沒有 docstring 就新增一行；參數化函式把涵蓋的全部 ID 並列在開頭，例如 `test_every_rejection_is_the_same_401_and_creates_no_account` 以 `[01-01-S21][01-01-S22][01-01-S27][01-01-S28]` 開頭；不放進 `pytest.param(id=…)`）。預期結果以 sa §現況盤點 的判斷為準：pytest 欄的 S08、S09、S10、S19、S21、S22、S24、S26、S27、S28、S45 都標；其中只有 pytest 涵蓋的 S10、S22、S27、S28、S45，以及經 GL 參數化測試涵蓋的 S21，一律視為完整驗證並標上（design D5、D6；sd §測試前綴的文法、§迴圈與參數化）。讀測試時若判斷某條只驗了一部分、與 sa 的判斷不同，停下回報主 session，不自行少標。驗證：後端 lint、格式與 SQLite、PostgreSQL 兩輪測試通過（附 skipped 數，PostgreSQL 為 0）；semgrep 三步通過；`pnpm check:scenarios --offline` 沒有 `MALFORMED` 或 `UNKNOWN_ID` [@backend-developer]

## 7. 前端與 e2e 測試回填 ID

- [x] 7.1 依 clarification Q15，本試跑 Vitest 元件測試一律不標 ID：確認 `frontend/src/features/auth/login-view.test.tsx` 沒有任何測試帶 `[01-01-Snn]`，01-01 的主責層是 pytest 與 Playwright，ledger 維持約 6 筆 `owner` 加 1 筆豁免；日後某條只有 Vitest 涵蓋時再標。跨頁同名的 `register-view.test.tsx`、`reset-password-view.test.tsx`、`forgot-password-view.test.tsx` 同樣不標（sa §現況盤點 計數第 4 點）（design D6）。驗證：`grep -n '\[01-01-S' frontend/src/features/auth/login-view.test.tsx` 沒有輸出；`frontend/` 無差異 [@frontend-developer]
- [x] 7.2 在 `e2e/account/login-page.spec.ts`、`e2e/account/login.spec.ts`、`e2e/account/google-callback.spec.ts`、`e2e/account/session-guard.spec.ts`、`e2e/account/forgot-password.spec.ts`、`e2e/app-shell/appearance.spec.ts` 中，對完整驗證 01-01 某條 Then 的 `test`／`test.describe`，在標題開頭加 `[01-01-Snn]`：合併標題並列（如 `[01-01-S16][01-01-S17][01-01-S18]`）；迴圈每次驗同一條時 ID 寫在模板字串的字面開頭（如 S38）；每次驗不同條時，在該檔自己的迭代資料加一個字面值 `tag` 欄位、標題以 `${row.tag} ` 開頭，迴圈改讀那一列，斷言不變：`login.spec.ts` 的寬度迴圈對 S49～S51；`e2e/account/google-callback.spec.ts`（現約第 68 行）的 `for (const mail of [false, true])` 改成 `for (const { mail, tag } of [{ mail: false, tag: "[01-01-S23]" }, { mail: true, tag: "[01-01-S21]" }])`，迴圈內照舊用 `mail`；ID 不得以運算組出（design D5；sd §迴圈與參數化）。對照 sa §現況盤點 的 Playwright 欄，依 clarification Q6 只標完整驗證的；`e2e/account/register.spec.ts` 的跨頁同名測試不標。驗證：`pnpm --filter e2e test` 通過；semgrep 三步通過；`pnpm check:scenarios --offline` 沒有 `MALFORMED` 或 `UNKNOWN_ID` [@frontend-developer]

## 8. ledger 與 01-01 試跑

- [x] 8.1 執行 `pnpm check:scenarios --offline`，依報告把 ledger 補齊：S46 一筆 `{ "id": "01-01-S46", "status": "moved", "issue": 726, "note": "…" }`（來由：歸檔的 login-auth-guard clarification 移出本次）；每個 `NO_OWNER` 的 ID 一筆 `owner`（主責層依 testing-agent-rules T3 判斷，`note` 寫一句理由，預估約 6 筆）；不為只有一層標註的 ID 寫 `owner`（design D6、D7）。若報告有 `UNMATCHED`：屬群組 6、7 漏標，停下回報主 session 派回原角色，不在本 task 改測試；若判斷某條確實只有補充測試，代表 clarification Q2 的基準（涵蓋 50）不成立，屬故障——停下回報主 session，不改 ledger、不改基準、不以豁免或 `partial` 補洞。驗證：`node scripts/check-scenario-coverage.mjs --check-input` 通過；`pnpm check:scenarios`（#726 開著、`gh` 已登入）輸出含 `01-01  51 scenarios  covered 50  partial 0  exempt 1  unmatched 0  undetermined 0` 且 `0 finding(s)`，以 0 結束（`specs/scenario-coverage`「01-01 試跑的摘要與基準一致」） [@backend-developer]

## 9. `testing-agent-rules.mdx`

- [x] 9.1 先以有權限的 `gh` 帳號重新讀 trendlink-portal（私有）`main` 的最新 commit，確認 `testing-ledger.yaml`、`tools/testing/ledger.ts` 的現況，記下 40 位 sha 與查證日期；讀不到就停下回報主 session，不沿用 sa 2026-11-29 的探查結果。再改 `docs/development/rules/testing-agent-rules.mdx`：附錄「刻意不採用的來源條文」表與 trendlink-portal 來源對照表中 `testing-ledger.yaml` 的那兩列（現為第 257、324 行，以檔案實際位置為準）由「不採用」改為「採用輕量版：只借 owner layer 與 ledger 概念」，ID 格式改為本專案的 `NN-NN-S<n>`，骨架產生器與 `@signature` 仍不採用，附 sha 與日期；T3 補「主責層由 `scenario-ledger.json` 的 `owner` 記錄」與前綴寫法（三層同一種、字串開頭、可並列、不得以運算組出）；文首 CI 檢查清單加對照報告，寫明它只報告、不是 gate；文件結尾決策紀錄加一列（design D12；clarification Q14）。驗證：`specs/scenario-coverage`「附錄改為採用輕量版」成立；`pnpm check:specs` 通過；不在本機建置 NoteCraft，以 CI `docs-site` job 為證據 [@technical-writer]

## 10. 移交流程文件

- [x] 10.1 在 `.claude/skills/clarify/SKILL.md`「移出本次的驗收標準」那一條、`openspec/schemas/label-suite-sdd/templates/clarification.md` 的「移出本次的驗收標準」段、`openspec/schemas/label-suite-sdd/schema.yaml` 的 clarification 指示，加「該規格頁已有 ID 欄時，每條移出的驗收標準在 `scenario-ledger.json` 寫一筆 `status: "moved"`、`issue` 為接手 issue」；在 `.claude/agents/acceptance-verifier.md` 的覆蓋表那一條與 `openspec/config.yaml` `operations.apply.guidance` 的覆蓋表那一條，加「標『部分驗證 → #N』且該頁已有 ID 欄時，寫一筆 `status: "partial"`、`issue: N`」；在 `.claude/agents/ops.md` 的移交清單說明與 `openspec/config.yaml` `operations.archive.guidance` 的移交那一條，加「補上測試的那張單移除 ledger 中對應的那一筆」（design D12；clarification Q11）。只加這幾句，不改其他流程。驗證：`specs/scenario-coverage`「移出本次的驗收標準要寫 ledger」「部分驗證要寫 ledger」成立；`pnpm exec openspec validate scenario-coverage --strict` 仍通過；`node --test scripts/tests/` 通過 [@technical-writer]

## 11. 整合驗證

- [x] 11.1 在工作區乾淨的分支頂端依序執行並記錄每一項的輸出摘要：`node --test scripts/tests/`；`bash scripts/tests/ci-wiring-tests.sh`；`git fetch origin main && pnpm check:specs --base origin/main`（以 0 結束，且沒有「not checked」那一行）；`pnpm check:flows`；`pnpm check:scenarios`（01-01 摘要為 51／涵蓋 50／部分 0／豁免 1／沒對到 0／無法判斷 0、`0 finding(s)`）；後端 lint、格式、SQLite 與 PostgreSQL 兩輪測試（附 skipped 數）；前端 lint、typecheck、test、build；`pnpm --filter e2e test`；CI `semgrep` job 的三個步驟。**不在本機或 worktree 執行 NoteCraft 建置**，`docs/` 的建置以 PR 的 CI `docs-site` job 為證據。驗證：每一項都通過；PR 上 `specs`、`scenario-coverage`、`semgrep`、`docs-site` 與其他 job 都 completed 且 success [@backend-developer]

## Workflow follow-up

- PR 本文寫 `Refs #820`，不寫 `Closes #820`（clarification Q1）
- 合併後勾掉 #820 已完成的項目，把 #820 本文的試跑基準改為涵蓋 50、部分 0、豁免 1（clarification Q2）；卡片不移 Done，留檢查點說明剩下第二批與擋 CI 的決定
- 歸檔時新 capability `scenario-coverage` 的 Purpose 取自 delta 的 `## Purpose`
