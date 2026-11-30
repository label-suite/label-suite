# Tasks

依 `clarification.md` Q1 的順序排列：檢查器（群組 1、2）→ 各模組加 ID 欄（群組 3～9）→ 各模組回填前綴與 `owner`（群組 10～13）→ 規則文件（群組 14）→ 整合驗證（群組 15）。每個群組單獨提交後，`pnpm check:specs --base origin/main`、`pnpm check:flows`、`pnpm check:scenarios --check-input` 與它動到那一層的檢查都要通過。某頁的前綴一定排在該頁加 ID 欄之後（design D7）。行為以 `specs/scenario-coverage/spec.md` 為準，做法以 `design.md` 與 `system-design.md`（sd）、`api-contract.md` 附錄「命令列介面」為準。測試與實作在同一個 task（TDD）：先寫對應 Scenario 的測試、看它失敗，再實作。

**角色**：照已歸檔試跑 tasks 的前例，`scripts/` 的實作與回歸測試、`backend/tests/**` 的前綴派 `[@backend-developer]`；`frontend/src/**` 測試檔與 `e2e/**` 的前綴派 `[@frontend-developer]`；規格頁、`spec-writing` 與規則文件派 `[@technical-writer]`（design D6）。同一個 worktree 一次只派一個角色，不讓兩個 agent 同時提交。

**每個 task 都適用**：

- 不用 `git stash`；不用 `--amend` 改已提交的 commit
- `backend/`、`frontend/src/`、`e2e/`、`scripts/` 不寫「名稱含 password／token／secret、值是字串字面值」的形狀；不以 `nosemgrep` 或任何忽略註解豁免檢查
- 回填前綴只改測試標題、`describe` 標題或 docstring 的開頭；不改斷言、不改測試行為、不搬動測試。迴圈每次驗不同條時，照試跑的做法在迭代資料加一個字面值 `tag` 欄位、讓標題讀那一列
- 「完整驗證」以 testing-agent-rules T3 為準：Vitest 只在它是唯一完整驗證該條 Then 的測試時才標（Q5）；夾具頁、元件展示頁上的 e2e 不算完整驗證，該條不補測試、不寫 ledger、不帶前綴（Q6）。無法確定是否完整驗證時停下回報主 session，不自行決定（design D6）
- 兩個以上位置都完整驗證同一條時，在 `scenario-ledger.json` 寫一筆 `owner`，`note` 用一句英文寫理由（照現有 01-01 那幾筆）。由寫到該條第二個位置的角色寫。不寫任何新的 `moved`／`partial`（Q4、Q6）
- 規格頁只動 §驗收標準 表頭與 ID 欄、`updatedAt`、§變更紀錄 一列；Scenario 名稱與 Given／When／Then 一字不改，不加 `<mark>`，保留既有徽章與標示，ID 那一格不包標示（試跑 Q12）

**不在本 change 範圍**（遇到了不順手做，停下回報主 session）：

- 改任何規格條文、Scenario 名稱、驗收標準內容或 §業務流程；改 `docs/specs/00-prd.mdx`、`design/prototype/`
- 讓對照報告擋 CI 的參數或設定；改 `.github/workflows/ci.yml`、`scripts/tests/ci-workflow.test.mjs`
- 為涵蓋而新寫或修改測試斷言（Q6）；補寫歷次移交的 `moved`／`partial`（Q4）
- 改 `openspec/config.yaml`、clarify 技能、clarification 範本、`acceptance-verifier`、`ops`（Q8）
- `docs/diagrams/architecture/` 的常駐文件（本次無異動，sd §常駐文件異動）

**共用指令**（在 repo 根目錄執行）：

- 腳本回歸：`pnpm test:scripts`，以及 `bash scripts/tests/ci-wiring-tests.sh`
- 規格：`pnpm check:specs`、`git fetch origin main && pnpm check:specs --base origin/main`、`pnpm check:flows`
- 對照檢查器：`pnpm check:scenarios --check-input`；`pnpm check:scenarios --offline --page <NN-NN[,…]> --expand`（`--offline` 會把每筆豁免判為無法判斷，只用來看標註，不用來比 01-01 基準）
- **01-01 基準檢查**：`gh` 已登入且 #726 開著時執行 `pnpm check:scenarios --page 01-01`；不連網路時，在 scratchpad 寫一份 `{"726": "open"}` 的狀態檔，執行 `pnpm check:scenarios --issues <該檔路徑> --page 01-01`。兩種都要印出 `01-01  51 scenarios  covered 50  partial 0  exempt 1  unmatched 0  undetermined 0`，最後一行以 `check-scenario-coverage: 0 finding(s) shown of` 開頭
- 後端：`cd backend && uv run ruff check . && uv run ruff format --check . && uv run pytest`（回報附 skipped 數）；PostgreSQL 一輪：`cd backend && TEST_DATABASE_URL=postgresql+asyncpg://... uv run pytest`（本機 `docker run postgres:16`，應為 0 skipped）
- 前端：`pnpm --filter frontend lint && pnpm --filter frontend typecheck && pnpm --filter frontend test && pnpm --filter frontend build`
- e2e：`pnpm --filter e2e test`
- semgrep（以 docker `semgrep/semgrep:1.186.0`）：`semgrep --test .semgrep/`；`semgrep scan --error --config .semgrep/label-suite.yml backend/ frontend/ e2e/`；`semgrep scan --error --x-ignore-semgrepignore-files --config .semgrep/test-boundaries.yml backend/`
- 動到 `docs/` 時：**不在本機或 worktree 執行 NoteCraft 建置**（會污染共用快取），以本 PR 的 CI `docs-site` job 為證據
- 不得用 `npm install` 或 `pip install`；本 change 不新增任何套件
- **加欄比對命令**（design D5、T1；不進 repo）：先 `git fetch origin main`，再把要比對的頁當參數傳入。斷言：§驗收標準 列數相同、表頭去掉 `ID` 後相同、每列去掉 ID 格後逐格相同、ID 依列序連號；表格以外，和 `origin/main` 相比只多了一列 §變更紀錄，且那一列不含本頁 ID（T3）；`updatedAt` 最多改一次（新增與移除的 `updatedAt` 行數相等且不超過 1，`origin/main` 上已是當天日期時為 0），其他行都不得增減。全部相符時印 `N page(s) unchanged apart from the ID column`、以 0 結束；任何不符印出頁與差異並以 1 結束。這段命令已驗過三種情況：試跑 PR #850 前後的 01-01（以 `63a1959e^1` 為比較基準）、`updatedAt` 會改的 02-01、`updatedAt` 在 `origin/main` 上已是 2026-11-30 而不變的 01-02，三者都通過；變更紀錄列出 ID 時會失敗

```sh
node --input-type=module -e '
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { acceptanceTable, stripIgnored } from "./scripts/check-specs.mjs";
const base = "origin/main";
const cellsAt = (raw, line) => raw.split("\n")[line - 1].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
const outside = (raw, t) => raw.split("\n").filter((_, i) => i + 1 < t.headerLine || i + 1 > t.rows.at(-1).line);
const minus = (a, b) => { const left = [...b]; return a.filter((l) => { const k = left.indexOf(l); if (k < 0) return true; left.splice(k, 1); return false; }); };
let bad = 0;
const fail = (p, msg) => { bad++; console.error(`${p}: ${msg}`); };
for (const p of process.argv.slice(1)) {
  const page = p.match(/specs\/(\d{2})-[^/]+\/(\d{2})-/).slice(1).join("-");
  const oldRaw = execFileSync("git", ["show", `${base}:${p}`], { encoding: "utf8" });
  const newRaw = readFileSync(p, "utf8");
  const o = acceptanceTable(stripIgnored(oldRaw));
  const n = acceptanceTable(stripIgnored(newRaw));
  if (o.idColumn !== -1) { fail(p, `${base} already has an ID column`); continue; }
  if (n.idColumn !== 0) { fail(p, "ID is not the first column"); continue; }
  if (JSON.stringify(n.header.slice(1)) !== JSON.stringify(o.header)) fail(p, "header changed apart from ID");
  if (n.rows.length !== o.rows.length) fail(p, `row count ${o.rows.length} -> ${n.rows.length}`);
  o.rows.forEach((row, i) => {
    const before = cellsAt(oldRaw, row.line);
    const after = n.rows[i] ? cellsAt(newRaw, n.rows[i].line) : [];
    if (JSON.stringify(after.slice(1)) !== JSON.stringify(before)) fail(p, `row ${i + 1} (line ${n.rows[i]?.line}) changed`);
    const want = `${page}-S${String(i + 1).padStart(2, "0")}`;
    if (n.rows[i] && n.rows[i].id !== want) fail(p, `row ${i + 1} has ${n.rows[i].id}, expected ${want}`);
  });
  const added = minus(outside(newRaw, n), outside(oldRaw, o));
  const removed = minus(outside(oldRaw, o), outside(newRaw, n));
  const isDate = (l) => /^updatedAt:/.test(l);
  const addedDates = added.filter(isDate);
  const removedDates = removed.filter(isDate);
  const addedRows = added.filter((l) => !isDate(l));
  if (addedDates.length !== removedDates.length || addedDates.length > 1) fail(p, `outside the table, updatedAt may change at most once; added ${JSON.stringify(addedDates)}, removed ${JSON.stringify(removedDates)}`);
  if (removed.some((l) => !isDate(l))) fail(p, `outside the table, only the updatedAt line may change; removed: ${JSON.stringify(removed.filter((l) => !isDate(l)))}`);
  if (addedRows.length !== 1 || !/^\s*\|/.test(addedRows[0])) fail(p, `outside the table, expected exactly one new changelog row; added: ${JSON.stringify(addedRows)}`);
  if (addedRows[0] && new RegExp(`${page}-S\\d{2,}`).test(addedRows[0])) fail(p, "the changelog row lists IDs");
}
if (bad) process.exit(1);
console.log(`${process.argv.length - 1} page(s) unchanged apart from the ID column`);
' <頁面路徑…>
```

## 1. 檢查器：只增不重排的補強

- [x] 1.1 `scripts/check-specs.mjs`：在 `checkAppendOnly()` 新增內部函式 `addedChangelogRows()`（以 `tableRows()` 取現在與 base 的 §變更紀錄 列，以每列 trim 後的格用 `|` 接起來當鍵（`cells.join("|")`）做多重集合相減，對齊空白的差異不影響）與固定寫法擷取 `REMOVAL_RE`；把 A2 收緊為「base 有、現在沒有的 ID 必須以『刪除 `NN-NN-Snn`』記在這次新增的列」，新增 A4（同一個 key 名稱不同時，新增列要出現該完整 ID）與 A5（新增列記為刪除的本頁 ID 以 key 比對不得仍在表上）；三條只在帶 `--base`、且該頁在 base 與現在都有 ID 欄時執行；ERROR 訊息逐字照 `api-contract.md` 附錄 `check-specs.mjs` 一節的表（design D3；sd §只增不重排的補強）。先在 `scripts/tests/check-specs.test.mjs` 以暫存 git repo 寫 `specs/scenario-coverage` 的 Scenario：「已發出的 ID 只增不重排」中改過與新增的四個（「刪除的 ID 沒有寫進變更紀錄」「刪除並記錄後的 ID 照樣通過」「只有舊的變更紀錄提過被刪的 ID 不算記錄」「不是固定寫法的刪除紀錄不算記錄」）與改過的「改名不換 ID 照樣通過」；「改名時這次新增的變更紀錄要寫出 ID」四個；「記為刪除的 ID 不得仍在表上」兩個。驗證：`node --test scripts/tests/check-specs.test.mjs` 通過；`pnpm check:specs` 與 `git fetch origin main && pnpm check:specs --base origin/main` 以 0 結束（現有 01-01 沒有已刪除或改名的 ID，不應有新錯誤） [@backend-developer]

## 2. 檢查器：對照報告的收合與篩選

- [x] 2.1 `scripts/check-scenario-coverage.mjs` 的 `parseArgs()`：加 `--expand`、`--page <NN-NN[,NN-NN…]>`（每個符合 `^\d{2}-\d{2}$`）、`--kind <KIND[,KIND…]>`（試跑的 11 種之一）；缺值、格式不合、未知種類一律在 `parseArgs()` 以 2 結束，不論是否帶 `--check-input`；`--page` 的頁格式正確但不是有 ID 欄的頁時，在讀完規格頁之後以 2 結束；`--check-input` 與格式正確的篩選同時給時，篩選無作用（design D2；sd §報告的收合與篩選 的參數表；api-contract 附錄）。先在 `scripts/tests/check-scenario-coverage.test.mjs` 與 `scripts/tests/fixtures/scenario-coverage/` 寫「對照報告只報告，輸入壞掉才失敗」新增的五個 Scenario（「未知的種類以 2 結束」「頁碼格式不合或缺值以 2 結束」「指定的頁沒有 ID 欄時以 2 結束」「只驗輸入時篩選參數無作用」「只驗輸入時格式不合的篩選仍是用法錯」）。驗證：`node --test scripts/tests/check-scenario-coverage.test.mjs` 通過 [@backend-developer]
- [x] 2.2 新增 `filterResult()`（文字與 `--json` 共用：`--page` 篩摘要與發現，`--kind` 只篩發現）與內部函式 `compressIds()`；`formatText()` 在沒有 `--expand` 時把同一頁的 `UNMATCHED` 收合成 `UNMATCHED <頁>  <n> of <total>  S01–S20, S25`，其他種類逐條；有篩選時最後一行為 `check-scenario-coverage: N finding(s) shown of M`；`--json` 不收合、套用篩選，頂層加 `totalFindings`；`classify()`、`readLedger()`、issue 查詢與結束碼不改（design D2；sd §報告的收合與篩選）。先寫「文字報告依頁收合沒對到的條目」四個、「對照報告可依頁與種類篩選」六個 Scenario（含「沒有 ID 的發現依標籤歸頁」「讀得出頁碼的格式不合標籤依頁篩選」）。需要大量沒對到條目的案例（例如 90 列的 02-01）放在新的 fixture 根目錄或測試內建立的暫存目錄，不改共用的 `scripts/tests/fixtures/scenario-coverage/`，讓既有「全部涵蓋、沒有發現」的測試照樣成立。既有測試中斷言逐條 `UNMATCHED` 文字行的，改為斷言 `--expand` 或 `--json`，對應 MODIFIED 後的「對照報告列出沒對到的驗收標準且不擋 CI」「機器可讀的輸出」；「有涵蓋缺口的 PR 不被擋」與「01-01 試跑的摘要與基準一致」是在真實 repo 上驗的，不寫成 fixture 測試，留給 15.1 與 acceptance。驗證：`pnpm test:scripts` 與 `bash scripts/tests/ci-wiring-tests.sh` 通過；`pnpm check:scenarios --offline` 以 0 結束，最後一行是 `N finding(s)`；共用指令的「01-01 基準檢查」通過 [@backend-developer]

## 3. 加 ID 欄：01 帳號（01-02～01-05）

- [x] 3.1 依 `spec-writing` 改 `docs/specs/01-account/02-register.mdx`、`03-reset-password.mdx`、`04-profile.mdx`、`05-login-state.mdx`：§驗收標準 表頭改成 `| ID | Scenario | Given | When | Then |`，依現有列序回填 `NN-NN-S01` 起；更新 `updatedAt`；§變更紀錄 加一列，照 01-01 的 #820 那一列寫「表格最前面加一欄 ID，N 列依現有列序從 1 起填號；只增不重排……Scenario、Given、When、Then 的文字一字未改」、依據「無新決議，條文一字未改」，不列任何 ID 或 ID 範圍（T3；design D5）。驗證：加欄比對命令對這四頁印 `4 page(s) unchanged apart from the ID column`；`pnpm check:specs`、`pnpm check:specs --base origin/main`、`pnpm check:flows`、`pnpm check:scenarios --check-input` 以 0 結束 [@technical-writer]

## 4. 加 ID 欄：02 儀表板（02-01）

- [x] 4.1 依 `spec-writing` 改 `docs/specs/02-dashboard/01-dashboard.mdx`，做法同 3.1。驗證：加欄比對命令對這一頁以 0 結束；`pnpm check:specs`、`pnpm check:specs --base origin/main`、`pnpm check:flows`、`pnpm check:scenarios --check-input` 以 0 結束 [@technical-writer]

## 5. 加 ID 欄：03 任務管理（03-01～03-03）

- [ ] 5.1 依 `spec-writing` 改 `docs/specs/03-task-management/01-task-list.mdx`、`02-task-new.mdx`、`03-task-detail.mdx`，做法同 3.1；03-02、03-03 超過 99 列，`S99` 之後接 `S100`，`S01`～`S99` 維持兩位。驗證：加欄比對命令對這三頁以 0 結束；`pnpm check:specs`、`pnpm check:specs --base origin/main`、`pnpm check:flows`、`pnpm check:scenarios --check-input` 以 0 結束 [@technical-writer]

## 6. 加 ID 欄：04 標記（04-01、04-02）

- [ ] 6.1 依 `spec-writing` 改 `docs/specs/04-annotation/01-annotation-list.mdx`、`02-annotation-workspace.mdx`，做法同 3.1；兩頁都會用到三位數序號。驗證：加欄比對命令對這兩頁以 0 結束；`pnpm check:specs`、`pnpm check:specs --base origin/main`、`pnpm check:flows`、`pnpm check:scenarios --check-input` 以 0 結束 [@technical-writer]

## 7. 加 ID 欄：05 資料集（05-01～05-03）

- [x] 7.1 依 `spec-writing` 改 `docs/specs/05-dataset/01-analysis-list.mdx`、`02-analysis-detail.mdx`、`03-ingestion-lineage.mdx`，做法同 3.1；05-02 會用到三位數序號。驗證：加欄比對命令對這三頁以 0 結束；`pnpm check:specs`、`pnpm check:specs --base origin/main`、`pnpm check:flows`、`pnpm check:scenarios --check-input` 以 0 結束 [@technical-writer]

## 8. 加 ID 欄：06 管理（06-01、06-02）

- [x] 8.1 依 `spec-writing` 改 `docs/specs/06-admin/01-user-management.mdx`、`02-role-settings.mdx`，做法同 3.1。驗證：加欄比對命令對這兩頁以 0 結束；`pnpm check:specs`、`pnpm check:specs --base origin/main`、`pnpm check:flows`、`pnpm check:scenarios --check-input` 以 0 結束 [@technical-writer]

## 9. 加 ID 欄：07 共用（07-01～07-04）

- [ ] 9.1 依 `spec-writing` 改 `docs/specs/07-shared/01-sidebar.mdx`、`02-workspace-tabs.mdx`、`03-denied-and-not-found.mdx`、`04-notification-events.mdx`，做法同 3.1。驗證：加欄比對命令對這四頁以 0 結束；`pnpm check:specs`、`pnpm check:specs --base origin/main`、`pnpm check:flows`、`pnpm check:scenarios --check-input` 以 0 結束；`pnpm check:scenarios --offline` 有 20 行摘要（`specs/scenario-coverage`「推出後已定案的規格頁都有 ID 欄」「推出後對照報告涵蓋全部 20 頁且不擋 CI」） [@technical-writer]

## 10. 回填前綴：01 帳號（01-02、01-03、01-05，加 01-04 的零星）

- [ ] 10.1 在 `backend/tests/unit/**`、`backend/tests/integration/**` 中，對完整驗證 01-02、01-03、01-05（與 01-04）某條 Then 的 pytest 測試函式，在 docstring 開頭加 `[NN-NN-Snn]`（沒有 docstring 就新增一行；參數化函式把涵蓋的 ID 全部並列在開頭，不放進 `pytest.param(id=…)`）；主要範圍是註冊、密碼連結、登入狀態與登出相關的測試檔（例 `test_registration_*.py`、`test_password_*.py`、`test_session_refresh.py`、`test_sign_out.py`、`test_current_session.py`、`test_concurrent_refresh.py`）。同一條在 unit 與 integration 都完整驗證時寫 `owner`（design D6）。驗證：後端 lint、格式與 SQLite、PostgreSQL 兩輪測試通過（附 skipped 數，PostgreSQL 為 0）；semgrep 三步通過；`pnpm check:scenarios --check-input` 通過；`pnpm check:scenarios --offline --page 01-02,01-03,01-04,01-05 --kind MALFORMED,UNKNOWN_ID` 顯示 0 則 [@backend-developer]
- [ ] 10.2 在 `e2e/account/`（`register.spec.ts`、`verify-email.spec.ts`、`reset-password.spec.ts`、`forgot-password.spec.ts`、`session-guard.spec.ts` 等）、`e2e/app-shell/appearance.spec.ts`，以及與這幾頁行為相關的 `frontend/src/**/*.test.ts(x)` Vitest（只在唯一完整驗證時，Q5）中，對完整驗證 01-02、01-03、01-05（與 01-04）某條 Then 的測試，在標題開頭加前綴；Vitest 至少要逐一檢查 `frontend/src/features/auth/**`、`frontend/src/pages/account-*/**`、`frontend/src/api/session-refresh.test.ts`（01-05）、`frontend/src/components/theme-toggle.test.tsx` 與 `language-toggle.test.tsx`（01-04）。已有 01-01 前綴的測試在原前綴後並列。後端已標、前端或 e2e 也完整驗證的條目在 `scenario-ledger.json` 寫 `owner`（design D6）。驗證：前端 lint、typecheck、test、build 通過；`pnpm --filter e2e test` 通過；semgrep 三步通過；`pnpm check:scenarios --offline --page 01-02,01-03,01-04,01-05 --kind NO_OWNER,OWNER_UNTAGGED,OWNER_NOT_NEEDED,MALFORMED,UNKNOWN_ID` 顯示 0 則；共用指令的「01-01 基準檢查」仍通過 [@frontend-developer]

## 11. 回填前綴：02 儀表板（02-01）

- [ ] 11.1 在 `e2e/dashboard/dashboard.spec.ts` 與 `frontend/src/features/dashboard/**`、`frontend/src/pages/dashboard/**` 的 Vitest（只在唯一完整驗證時，Q5）中，對完整驗證 02-01 某條 Then 的測試加前綴；後端若有完整驗證 02-01 的 pytest 測試，停下回報主 session 改派 `backend-developer`，不自行改 `backend/`。多個位置都完整驗證時寫 `owner`。已歸檔 `dashboard-shell` 標「部分驗證」與移出的條目照 Q4、Q6 不標、不寫 ledger。驗證：前端 lint、typecheck、test、build 與 `pnpm --filter e2e test` 通過；semgrep 三步通過；`pnpm check:scenarios --offline --page 02-01 --kind NO_OWNER,OWNER_UNTAGGED,OWNER_NOT_NEEDED,MALFORMED,UNKNOWN_ID` 顯示 0 則 [@frontend-developer]

## 12. 回填前綴：06 管理（06-02 的零星）

- [ ] 12.1 檢查 `backend/tests/unit/test_authorizer_*.py`、`test_permission_registry.py`、`backend/tests/integration/test_authz_*.py`、`test_admin_*.py`、`test_matrix_*.py` 中是否有測試完整驗證 06-02 某條 Then（角色設定頁與端點尚未實作，只有權限判斷的基礎建設，sa §現況盤點）；有的照 10.1 的寫法加前綴，沒有就不改任何檔案，並在提交訊息或回報中列出檢查過的檔案與「無完整驗證」的結論。驗證：有改時，後端 lint、格式與兩輪測試通過、semgrep 三步通過；`pnpm check:scenarios --offline --page 06-02 --kind MALFORMED,UNKNOWN_ID,NO_OWNER` 顯示 0 則 [@backend-developer]

## 13. 回填前綴：07 共用（07-01～07-03）

- [ ] 13.1 在 `e2e/app-shell/sidebar.spec.ts`、`appearance.spec.ts`、`workspace-tabs.spec.ts`，以及與 07-01、07-02、07-03 行為相關的 `frontend/src/**/*.test.ts(x)` Vitest（只在唯一完整驗證時，Q5）中，對完整驗證某條 Then 的測試加前綴；Vitest 至少要逐一檢查 `frontend/src/features/app-shell/**`、`frontend/src/components/app-shell/**`、`frontend/src/components/blocked-screen.test.tsx`、`frontend/src/components/theme-toggle.test.tsx`、`language-toggle.test.tsx`（07-01）、`frontend/src/app/app-shell-layout.tabs.test.tsx`、`app-shell-layout.test.tsx`、`app-root.tabs.test.tsx`、`router.test.tsx`（07-02）。替身頁不算完整驗證、不帶前綴、不寫 ledger（Q6）：排除 `frontend/src/pages/dev-gallery/**`、`frontend/src/pages/dev-tab-fixtures/**`、`frontend/src/app/dev-tab-fixtures.test.tsx`、`e2e/system-health/dev-gallery.spec.ts`，以及 `workspace-tabs.spec.ts` 中跑在夾具頁上的測試。Vitest 是否為唯一完整驗證，以「真實頁面」的 Then 判斷，無法確定就停下回報。後端若有完整驗證 07 頁的 pytest 測試，停下回報主 session 改派。多個位置都完整驗證時寫 `owner`。驗證：前端 lint、typecheck、test、build 與 `pnpm --filter e2e test` 通過；semgrep 三步通過；`pnpm check:scenarios --offline --page 07-01,07-02,07-03 --kind NO_OWNER,OWNER_UNTAGGED,OWNER_NOT_NEEDED,MALFORMED,UNKNOWN_ID` 顯示 0 則 [@frontend-developer]

## 14. 規則文件

- [ ] 14.1 `docs/development/rules/testing-agent-rules.mdx`：T3 摺疊區塊「Scenario ID 前綴與 ledger」的 Vitest 那條改成一般規則（Vitest 只在它是唯一完整驗證該條 Then 的測試時才標 ID），補一句「夾具頁、元件展示頁上的驗證不算完整驗證」；決策紀錄保留 2026-11-29 那一列作為歷史，另加一列，寫明拿掉「01-01 試跑期間」的限定、改為一般規則、第二批推出到 20 頁、對照報告只回報視為定案（日後要擋合併時另開 issue）（Q2、Q5、Q6）。驗證：`specs/scenario-coverage`「Vitest 標 ID 的規則不再限於試跑」成立，T3 摺疊區塊不再有「試跑期間」，決策紀錄有一列寫明改為一般規則；`pnpm check:specs` 通過 [@technical-writer]
- [ ] 14.2 `.claude/skills/spec-writing/references/writing-guide.md`：§驗收標準「ID 欄的編號規則」把刪除那條改成固定寫法「刪除 `NN-NN-Snn`」加原名稱、記在這次新增的 §變更紀錄 列，一次刪多列時每個 ID 各寫一次「刪除 `ID`」（不寫成範圍或共用一個「刪除」）；改名不換號那條補「這次新增的變更紀錄列要寫出完整 ID 與新舊名稱」；既有頁補 ID 欄那條補「變更紀錄不列 ID 範圍」；加一句寫明這兩條檢查分不出真改名與換了一條，也看不到同一張 PR 內各 commit 的中間狀態。§變更標示「只改名稱、不新增列」那一條（約第 374 行）同步寫出要寫完整 ID（Q7、T3）。驗證：`specs/scenario-coverage`「writing-guide 寫明刪除與改名的固定寫法」成立；寫法與 `api-contract.md` 附錄 A2、A4 的錯誤訊息一致 [@technical-writer]

## 15. 整合驗證

- [ ] 15.1 在 PR 頂端整體驗證，不改任何檔案：加欄比對命令以 19 頁全部為參數，印 `19 page(s) unchanged apart from the ID column`；`pnpm test:scripts`、`bash scripts/tests/ci-wiring-tests.sh`、`pnpm check:specs`、`pnpm check:specs --base origin/main`、`pnpm check:flows`、`pnpm check:scenarios --check-input` 以 0 結束；`pnpm check:scenarios` 有 20 行摘要、`UNMATCHED` 依頁收合、以 0 結束，且沒有 `MALFORMED`、`UNKNOWN_ID`、`NO_OWNER`、`OWNER_UNTAGGED`、`OWNER_NOT_NEEDED`、`LEDGER_UNKNOWN_ID`；共用指令的「01-01 基準檢查」通過（`gh` 已登入時用 `pnpm check:scenarios --page 01-01`）。結果附在 PR 描述的 Test Plan [@backend-developer]

## Workflow follow-up

- tasks 定稿後先提交規劃產出物，再交 design-reviewer 審閱
- 全部群組完成後交 code-reviewer 依群組審查，再由 acceptance-verifier 寫 `acceptance.md`：覆蓋表依 design D8 列出 Q6 的替身頁條目與接手 issue
- ops 執行 `/opsx:archive`，與程式同一張 PR；PR 寫 `Closes #820`，合併前勾掉 #820 第 2、7、8 項
