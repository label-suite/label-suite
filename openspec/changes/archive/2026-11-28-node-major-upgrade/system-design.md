# System Design

本 change 是工具鏈變更，沒有後端模組、資料表或端點的異動。下面先說明為什麼三張後端圖不適用，再把 system-analysis 的待決問題 1 到 10 與技術待決 11 到 15 設計成具體改動。**所有待決問題已解決**，每題的決議依據見下方「決議對照」，各節只保留採用的選項，被捨棄的選項以一行說明。

## 決議對照

| #       | 原題                                     | 解決依據                                                    | 採用結果                                                                                                                                       |
| :------ | :--------------------------------------- | :---------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| 待決 1  | 目標 Node 主版本                         | 澄清 Q1                                                     | Node 26；`@types/node` 維持 `^26`                                                                                                              |
| 待決 2  | 前端映像的 pnpm 安裝方式與 Hard Rule 3   | 澄清 Q2；技術預設「前端映像的 pnpm 安裝」                   | `npm install -g "pnpm@<packageManager 版本>"`；Hard Rule 3 裁定為建置工具的全域安裝不屬於該規則，寫入 `architecture.mdx` 決策紀錄              |
| 待決 3  | 是否同時升 pnpm                          | 澄清 Q5                                                     | 不升，維持 `pnpm@10.18.3`                                                                                                                      |
| 待決 4  | `engines` 與 `.nvmrc`、`.node-version`   | 澄清 Q3；技術預設「`.nvmrc` 或 `.node-version`（技術 12）」 | 新增 `.nvmrc`（內容 `26`）與三處 `engines.node`，不設 `engine-strict`                                                                          |
| 待決 5  | CI 的兩個 `node-version: 20` job         | 技術預設「CI 的兩個 Node 20 job（待決 5）」                 | 一起升到 26，全 CI 只剩一個版本                                                                                                                |
| 待決 6  | `@types/node` 是否對齊目標主版本         | 澄清 Q1（`@types/node` 維持 `^26`）                         | 不動                                                                                                                                           |
| 待決 7  | 釘版與摘要                               | 技術預設「釘版（待決 7）」                                  | Dockerfile 釘主版本加 `@sha256`；CI 只釘主版本；不用 `lts/*`                                                                                   |
| 待決 8  | Node 版本說明寫在哪                      | 技術預設「版本寫在哪（待決 8）」                            | `architecture.mdx` §技術選型與決策紀錄各新增一列；散落的「Node 22 以上」不改                                                                   |
| 待決 9  | 主版本升級的追蹤機制                     | 澄清 Q4                                                     | `dependency-policy.mdx` 新增「Node 主版本」一節：由維護者在 Node 26 轉入 Maintenance（2027-10-20）前整體評估，Dependabot 不處理，#817 據此結案 |
| 待決 10 | 驗證失敗的處置與驗收範圍                 | 澄清 Q6                                                     | 不用 `pnpm.overrides`；能在本 change 修就修，否則整體退回 24 並另開 issue；驗證以 CI 全綠為準                                                  |
| 技術 11 | `engines.node` 是否設 `engine-strict`    | 技術預設「engine-strict（技術 11）」                        | 不設                                                                                                                                           |
| 技術 12 | `.nvmrc` 或 `.node-version`              | 技術預設「`.nvmrc` 或 `.node-version`（技術 12）」          | `.nvmrc`                                                                                                                                       |
| 技術 13 | `node:26-alpine` 是否內建 npm            | 技術預設「前端映像的 pnpm 安裝（待決 2、技術 13、14）」     | 已定案為實作第一步以 `docker run node:26-alpine node -v && npm -v` 驗證；缺 npm 即停（驗證動作交 tasks，尚未執行）                             |
| 技術 14 | `packageManager` 帶 `+sha512` 後綴的切法 | 技術預設「前端映像的 pnpm 安裝（待決 2、技術 13、14）」     | 目前沒有後綴；測試斷言 `packageManager` 的格式                                                                                                 |
| 技術 15 | Windows 本機驗證是否列為必要項           | 澄清 Q6                                                     | 建議抽查，寫進 `acceptance.md` 人工步驟，不擋合併；CI 全綠為準                                                                                 |

## 分層與類別

不適用。沒有新增或修改 Router、Service、Repository、Model 或 Pydantic schema；後端 Python 版本與 `backend/Dockerfile` 都在範圍外（system-analysis §範圍）。Node 只在建置、CI 與本機工具使用，不進任何執行期映像（ADR-005、ADR-008 D1），所以沒有類別可畫。受影響的只有下面的建置構件：

```mermaid
flowchart LR
  NVMRC[".nvmrc（26）"] --> CI["ci.yml 各 job 的 setup-node"]
  NVMRC -.斷言一致.-> TEST["scripts/tests/ci-workflow.test.mjs"]
  DF["frontend/Dockerfile 的 FROM node:26-alpine@sha256"] -.斷言主版本一致.-> TEST
  PKG["package.json 的 packageManager（pnpm 版本單一來源）"] --> DF
  PKG --> PA["pnpm/action-setup"]
  ENG["三份 package.json 的 engines.node"] -.斷言主版本一致.-> TEST
```

## 關鍵情境

不適用。沒有 `docs/specs/` 規格書的驗收標準可對應，也沒有 Client → Router 的請求流程；Sequence Diagram 不畫。可驗證的行為在下面「驗證設計」以 CI job 與本機步驟描述，之後由 specs 寫成 Scenario。

## 設計：逐題的具體改動

### Q1 目標版本：Node 26

依 澄清 Q1 決議為 Node 26。

- CI 全部 `setup-node` 指向 `.nvmrc`（內容 `26`），見「單一來源與 CI 設計」。
- `frontend/Dockerfile` 改為 `node:26-alpine@sha256:…`，移除 corepack 兩行（見 Q2）。
- `@types/node` 維持 `^26.6.6`（`frontend/`、`e2e/`），不動 `package.json` 與鎖檔。
- 退路（澄清 Q6）：任一工具在 26 失敗且不能在本 change 內修，整體退到 24 並另開 issue，不混用版本。

被捨棄：24（Maintenance 自 2026-10-20，EOL 2028-04-30，且 v25 起 corepack 不再發行，下次升版仍得處理 Q2）。

### Q2 前端映像不經 corepack 安裝 pnpm

依 澄清 Q2 與技術預設「前端映像的 pnpm 安裝」採用 `npm install -g`，版本在建置時從 `packageManager` 讀出：

```dockerfile
RUN npm install -g "pnpm@$(node -p "require('./package.json').packageManager.split('@')[1]")"
```

- 順序：`COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./` 之後、`pnpm install --frozen-lockfile` 之前插入安裝步驟；快取層不變。
- `COREPACK_ENABLE_DOWNLOAD_PROMPT` 移除，`CI=true` 保留。
- 驗證（技術 13）：實作第一步 `docker run node:26-alpine node -v && npm -v`，缺 npm 即停。
- 格式（技術 14）：目前 `packageManager` 沒有 `+sha512` 後綴，測試斷言其格式（見測試設計）。
- Hard Rule 3 裁定（澄清 Q2）：建置工具的全域安裝不屬於 Hard Rule 3，理由是版本單一來源、不寫入任何 `package.json` 或鎖檔；寫入 `architecture.mdx` 決策紀錄。

被捨棄：(b) `curl … | sh` 下載外部腳本（供應鏈與可重現性最差）；(c) `npx get-pnpm`（建置時抓外部內容，腳本版本不由我們釘）；(d) 靠 `packageManager` 自切（映像裡沒有第一個 pnpm，雞生蛋問題）。

> 注意：澄清 Q2 的裁定範圍寫的是「前端建置映像」。本機開發者以 `npm install -g pnpm@10.18.3` 安裝 pnpm（見「常駐文件異動」的 `local-development.mdx`）套用的是同一個讀法，屬於此裁定的延伸；若維護者認為本機安裝不在同一範圍，需回到 clarification 另行裁定。

### Q3 是否同時升 pnpm

依 澄清 Q5 不升，維持 `pnpm@10.18.3`。唯一連動：Q2 讓 Dockerfile 與 `pnpm/action-setup` 都讀同一個 `packageManager`，之後升 pnpm 只改一處。

被捨棄：升到 10 線最新或 12（會牽動鎖檔格式與 `onlyBuiltDependencies`，一張 PR 一個目的，另開 issue）。

### Q4 `engines` 與 `.nvmrc`

依 澄清 Q3 採用新增，issue 的「`engines` 一起升」前提不成立（三處都沒有）。

- `.nvmrc`：內容 `26`（只寫主版本），是 CI 版本的單一來源。
- `engines.node`：在根、`frontend/`、`e2e/` 三份 `package.json` 加 `"node": ">=26.0.0"`。不碰 `version` 欄位（Hard Rule 4），PR 說明要寫明。
- 不設 `engine-strict`（技術 11）：pnpm 對不符的 Node 只警告，擋人的責任留給 pre-commit 與 CI。
- pre-commit 訊息（`scripts/git-hooks/pre-commit` 第 37 行）由 `22.22.1` 改為 `Node 26 or later`；`scripts/build-design-artifact-tokens.mjs` 檔頭的 `Node 22 built-ins only` 改為與下限一致（依 技術預設「版本寫在哪（待決 8）」，隨版本更新）。

被捨棄：`engine-strict`（會讓舊 Node 的 `pnpm install` 直接失敗，影響 Windows 與本機）；`.node-version`（技術 12 採 `.nvmrc`，setup-node、nvm、fnm 都讀，nvm-windows 兩者都不讀，對 Windows 沒有差別）。

### Q5 `hooks`、`specs` 兩個 `node-version: 20`

依 技術預設「CI 的兩個 Node 20 job（待決 5）」一起升到 26。Node 20 已 EOL，且這兩個 job 只跑 Node 內建模組的檢查，沒有升版風險。結果是全 CI 只有一個 Node 版本，可以寫成斷言（見測試設計）。

被捨棄：保留 20 作「最低支援版本」驗證（留下 EOL 版本，也與 `engines >=26` 矛盾）。

### Q6 `@types/node`

依 澄清 Q1 維持 `^26`，不動 `frontend/package.json`、`e2e/package.json` 與鎖檔。Dependabot 的 `ignore` 不改（#817 另案）。

### Q7 釘版與摘要

依 技術預設「釘版（待決 7）」：

- **Dockerfile**：`node:26-alpine@sha256:…`，維持摘要釘死。Dependabot docker 生態系仍會更新摘要，只擋主版本。
- **CI**：只釘主版本（`.nvmrc` 為 `26`），吃到每次 setup-node 解析出的最新 26.x，安全修補自動取得。

被捨棄：完整小版本（需要人定期升）；`lts/*` 與 `26.x`（`lts/*` 會在 Node 27 成為 LTS 時無聲升主版本，與「主版本整體評估」的決議相反）。

### Q8、Q9 常駐文件與追蹤機制

- Q8（寫在哪）：依 技術預設「版本寫在哪（待決 8）」，見下「常駐文件異動」。
- Q9（追蹤）：依 澄清 Q4，在 `dependency-policy.mdx` 新增「Node 主版本」一節。追蹤機制屬於 tasks 排入的文件工作，不是程式實作。

### 單一來源與 CI 設計

- 15 處 `setup-node` 全改成 `node-version-file: .nvmrc`，刪除 `node-version`。兩個原本是 20 的 job 一併改（Q5）。
- `.nvmrc` 在 repo 根，所有 job 都在 checkout 之後才呼叫 `setup-node`；實作時要確認每個 job 的 `setup-node` 步驟前有 checkout（`changes` 之類的 job 若沒有 checkout 要補，技術預設「CI 的兩個 Node 20 job」列為實作檢查項）。
- `ci.yml` 第 212 行的註解「notecraftapp needs Node 22 or newer」仍為真（目標 ≥ 22），保留。
- `frontend/Dockerfile` 不能讀 `.nvmrc`（`FROM` 在建置前解析），所以映像標籤主版本是第二個來源，由測試斷言與 `.nvmrc` 一致，而不是用 `ARG` 去串。

### `scripts/tests/ci-workflow.test.mjs` 的釘法

依 澄清 Q6 與「一致性斷言」（技術預設），新增一個 `describe`，以步驟內容找而不靠步驟名稱（沿用 R10）：

1. 每個 `uses` 以 `actions/setup-node@` 開頭的步驟，`with["node-version-file"]` 等於 `.nvmrc`，且沒有 `node-version`。
2. `.nvmrc` 存在，內容符合 `^\d+$`。
3. `frontend/Dockerfile` 的 `FROM node:<N>-alpine@sha256:` 之 `<N>` 等於 `.nvmrc`，且檔內沒有 `corepack`。
4. 三份 `package.json` 的 `engines.node` 下限主版本等於 `.nvmrc`。
5. `pre-commit` 訊息的主版本等於 `.nvmrc`。
6. `packageManager` 符合 `pnpm@<semver>` 格式（技術 14，沒有 `+sha512` 後綴）。

斷言 1 同時防止有人新增 job 又寫死版本。這些斷言只靠檔案內容，Windows 的 `scripts-tests-windows` 也跑得過。

### 驗證設計（含 Windows 本機）

依 澄清 Q6：CI 是唯一的權威驗證，`docs-site`（NoteCraft）、`frontend`、`e2e`、`compose`、`scripts-tests`、`scripts-tests-windows`、`dependency-audit` 全綠才算通過（另含 `hooks (windows-latest)`）。失敗處置見決議對照待決 10。

Windows 本機實測是建議抽查（技術 15），寫進 `acceptance.md` 人工步驟，不擋合併，也不取代 CI：

1. 裝 Node 26：以 nvm-windows 或 fnm（`.nvmrc` 的 `26` 在 nvm-windows 要手動 `nvm use 26`，它不讀檔），或 winget。
2. pnpm：Node 26 沒有 corepack，Windows 本機同樣沒有。`packageManager` 欄位不會自動裝 pnpm，需先 `npm install -g pnpm@10.18.3`（或獨立安裝程式；Windows Defender 可能擋獨立執行檔，見 pnpm 文件）。這點寫進 `local-development.mdx`。
3. 在 Git Bash 跑 `pnpm run bootstrap`、`pnpm test`、`pnpm run dev`（hook 與 `scripts/*.sh` 都在 Git Bash 下跑，與 `scripts-tests-windows` 一致）。
4. `docker build -f frontend/Dockerfile .` 以 Docker Desktop 的 Linux 引擎跑 builder 階段；它與 Windows 的 Node 無關，驗的是 alpine（musl）下的 esbuild 與 pnpm 安裝。
5. 預期不會有 Windows 特有的失敗，但 esbuild 平台二進位與 Git Bash 下 `pnpm` 的 shim 是最可能出問題的兩處，要實測。

## 常駐文件異動

不動 `backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、字典與 ER（沒有後端模組、錯誤碼、端點或資料表異動）。工具鏈相關的常駐文件有異動，**由 planner 寫進 tasks，由 technical-writer 實作時改**，內容如下（寫法約束：正文只寫現況，依據進決策紀錄）：

| 文件                                                                                                                     | 節                    | 異動                        | 摘要                                                                                                                                                       |
| :----------------------------------------------------------------------------------------------------------------------- | :-------------------- | :-------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/development/architecture.mdx`                                                                                      | §技術選型             | 新增列                      | 加一列「Node.js」寫採用的主版本 26、版本來源是 `.nvmrc`、只用於建置與開發不進 runtime。正文不寫升級原則，升級原則只放在 `dependency-policy.mdx`（澄清 Q4） |
| `docs/development/architecture.mdx`                                                                                      | §決策紀錄             | 新增列                      | 目標版本（澄清 Q1）、pnpm 安裝方式（澄清 Q2）、Hard Rule 3 的裁定（澄清 Q2）各一列，理由一句，連到 ADR-005、ADR-008                                        |
| `docs/development/workflow/local-development.mdx`                                                                        | §第一次設定           | 新增先決條件                | 寫 Node 26（`.nvmrc`）、pnpm 需先 `npm install -g pnpm@10.18.3`（無 corepack）、Windows 的 Git Bash 前提、nvm-windows 需手動 `nvm use 26`                  |
| `docs/development/workflow/dependency-policy.mdx`                                                                        | 新增「Node 主版本」節 | 新增（澄清 Q4，tasks 排入） | Node 主版本由維護者在當前 LTS 轉入 Maintenance 時整體評估（Node 26 為 2027-10-20）；Dependabot 不處理；在那之前開評估單                                    |
| `docs/development/workflow/spec-migration.mdx:358`、`notecraft-writing.md:10`、`docs/prototype/index.mdx:16`、兩份 skill | 「Node 22 以上」      | 不改                        | 那是 NoteCraft 的下限，目標 ≥ 22 時仍為真（技術預設「版本寫在哪（待決 8）」）                                                                              |

## 資料模型異動

本次無資料模型異動。

## 權限檢查點

不適用。沒有角色、端點或欄位遮蔽；沒有任何測試集答案可被標記員接觸（Hard Rule 6），也不涉及任務設定（Hard Rule 5）。前端映像的執行期階段不含 Node，產出物只是靜態檔，沒有新增可到達的內容。

## 技術待決問題（已全數解決）

系統分析待決 1 到 10 與本節 11 到 15 皆已解決，見上方「決議對照」。下表保留編號與結果以便追溯。

| #   | 問題                                    | 解決依據                                                | 結果                                                          |
| :-- | :-------------------------------------- | :------------------------------------------------------ | :------------------------------------------------------------ |
| 11  | `engines.node` 要不要設 `engine-strict` | 技術預設「engine-strict（技術 11）」                    | 已決議：不設                                                  |
| 12  | `.nvmrc` 或 `.node-version`             | 技術預設「`.nvmrc` 或 `.node-version`（技術 12）」      | 已決議：`.nvmrc`                                              |
| 13  | `node:26-alpine` 是否內建 npm           | 技術預設「前端映像的 pnpm 安裝（待決 2、技術 13、14）」 | 已定案：實作第一步 `docker run` 驗證；缺 npm 即停（尚未執行） |
| 14  | `packageManager` 的 `+sha512` 後綴      | 技術預設「前端映像的 pnpm 安裝（待決 2、技術 13、14）」 | 已決議：目前無後綴，測試斷言格式                              |
| 15  | Windows 本機驗證是否列為必要項          | 澄清 Q6                                                 | 已決議：建議抽查，寫進 `acceptance.md`，不擋合併              |
