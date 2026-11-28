## 驗收：node-major-upgrade

結論：通過

驗收對象：PR #840，head `0197b8ba`，issue #827。這是工具鏈 change，沒有 `docs/specs/` 驗收列，也沒有畫面與 API；覆蓋範圍追溯到 `ci-quality-gates` 與 `container-runtime` 兩份 delta 的 Requirement 與 Scenario。主機只有 Node 22.23.3，所以「Node 26」欄指出證據實際在哪個 Node 上取得。

### Scenario 結果

| Requirement／Scenario                                                                            | 證據                                                                                                                                                                                                                            | 驗證所在的 Node                 | 結果                                         |
| :----------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------ | :------------------------------------------- |
| ci-quality-gates／所有 CI job 使用同一個 Node 主版本                                             | `ci-workflow.test.mjs` 全數 `setup-node` 只用 `node-version-file: .nvmrc`（本機 82 個測試全過）；CI 的 `scripts-tests` 與 `scripts-tests-windows` 成功；`git diff origin/main` 看得到 15 處已無 `node-version:`                 | 測試在 22（只讀檔案）；CI 在 26 | 通過                                         |
| .nvmrc 是純主版本號                                                                              | `.nvmrc` 內容 `26`；同一測試斷言純數字                                                                                                                                                                                          | 不依賴 Node                     | 通過                                         |
| 新增 job 寫死 Node 版本時回歸測試失敗                                                            | `ci-workflow.test.mjs` 的對應負向斷言（測試通過；其負向情境由測試以變異輸入驗證）                                                                                                                                               | 22／26                          | 通過                                         |
| 安裝 Node 前沒有 checkout 時回歸測試失敗                                                         | 同上，順序斷言                                                                                                                                                                                                                  | 22／26                          | 通過                                         |
| Node 主版本在各檔案之間一致：各檔案等於 .nvmrc                                                   | Dockerfile `FROM node:26-alpine@sha256:…`；三份 `engines.node` 為 `>=26.0.0`；pre-commit 訊息為 Node 26                                                                                                                         | 不依賴 Node                     | 通過                                         |
| Dockerfile／engines／缺 engines／engine-strict／pre-commit 訊息不一致時失敗（四個負向 Scenario） | 同一個 describe（`one Node major version from .nvmrc`）的斷言；`.npmrc` 不存在時斷言容許；`engine-strict` 未設                                                                                                                  | 22／26                          | 通過                                         |
| 不動 `version` 欄位                                                                              | `git diff origin/main -U0 -- '*package.json'` 沒有任何 `version` 行異動，只新增三處 `engines`                                                                                                                                   | 不依賴 Node                     | 通過                                         |
| 全部 job 在目標 Node 版本下通過：升版後 CI 全綠                                                  | head 0197b8ba 的 check-runs 全數 completed／success（見下表）；`package.json` 沒有新增 `pnpm.overrides`                                                                                                                         | 26（CI `.nvmrc`）               | 通過                                         |
| 檢查在新版本失敗時不以 overrides 繞過                                                            | 沒有觸發：沒有任何 job 失敗，也沒有新增 overrides                                                                                                                                                                               | 26                              | 不適用（沒有觸發條件，退回 24 的路徑未演練） |
| container-runtime／Node 26 映像沒有 corepack 時前端映像仍建置成功                                | `docker build -f frontend/Dockerfile .` 成功；builder 階段：node v26.13.1、npm 11.20.0、`pnpm --version` 為 10.18.3、`corepack` not found；`pnpm install --frozen-lockfile` 後 `git diff origin/main -- pnpm-lock.yaml` 為 0 行 | 26（Docker `node:26-alpine`）   | 通過                                         |
| Dockerfile 不含 corepack                                                                         | 搜尋無 `corepack`（`ci-workflow.test.mjs` 斷言，且 `git diff` 可見該行已移除）；pnpm 版本由 `packageManager` 以 `node -p` 讀出，檔內沒有明寫版本                                                                                | 不依賴 Node                     | 通過                                         |
| 建置階段映像以摘要釘版                                                                           | `FROM node:26-alpine@sha256:6bd9ab43…bffb5 AS builder`                                                                                                                                                                          | 不依賴 Node                     | 通過                                         |
| packageManager 改版時映像跟著用新版本                                                            | 以設計驗證：Dockerfile 版本取自 `packageManager.split('@')[1]`，且 `ci-workflow.test.mjs` 斷言該格式與安裝指令；未實際改版建置                                                                                                  | 26（建置指令已在 Docker 實跑）  | 通過（以機制與斷言佐證，未改版重建）         |
| 最終映像沒有 Node                                                                                | 最終映像內 `command -v node`、`pnpm`、`npm` 皆 rc=127                                                                                                                                                                           | 26 builder／nginx 最終映像      | 通過                                         |
| 最終映像沒有 node_modules                                                                        | `/node_modules` 與 `/usr/share/nginx/html/node_modules` 不存在，`find / -name node_modules -maxdepth 4` 無結果                                                                                                                  | 同上                            | 通過                                         |

額外行為：建置階段 `ENV CI=true` 保留；`scripts/build-design-artifact-tokens.mjs` 檔頭註解與三份文件隨版本更新。spec 沒描述的行為沒有發現其他異動。

### CI 逐 job 結果（head `0197b8ba055bae7a96b4af8c0e82979bb954c656`，與 PR #840 的 head 相同）

| job                    | 結果    |
| :--------------------- | :------ |
| api-contract           | success |
| backend-postgres       | success |
| backend-sqlite         | success |
| changes                | success |
| commit-messages        | success |
| compose                | success |
| coverage               | success |
| dependency-audit       | success |
| docs-site              | success |
| e2e                    | success |
| format                 | success |
| frontend               | success |
| hooks (macos-latest)   | success |
| hooks (ubuntu-latest)  | success |
| hooks (windows-latest) | success |
| scripts-tests          | success |
| scripts-tests-windows  | success |
| semgrep                | success |
| specs                  | success |

### Decision Table

本 change 沒有角色、授權或輸入維度，改以「檔案 × 與 .nvmrc 是否一致」列：

| 對象                     | 一致（現況）                     | 不一致（回歸測試必須失敗）          | 驗證            |
| :----------------------- | :------------------------------- | :---------------------------------- | :-------------- |
| CI `setup-node`（15 處） | 全為 `node-version-file: .nvmrc` | 寫死 `node-version` 或前無 checkout | 自動化測試      |
| `.nvmrc`                 | `26`                             | `v26`、`26.1`、`lts/*`              | 自動化測試      |
| Dockerfile 映像主版本    | 26                               | 與 `.nvmrc` 不同                    | 自動化測試      |
| 三份 `engines.node`      | `>=26.0.0`                       | 缺少或主版本不同                    | 自動化測試      |
| `engine-strict`          | 未設                             | 設定                                | 自動化測試      |
| pre-commit 訊息          | Node 26                          | 其他主版本                          | 自動化測試      |
| 最終映像內容             | 無 node／pnpm／npm／node_modules | 任一存在                            | Docker 手動實測 |

### Hard Rule 必驗項

| 規則                 | 怎麼驗的                                                                                                                                                                                      | 結果   |
| :------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----- |
| 3 不用 `npm install` | Dockerfile 的 `npm install -g pnpm@…` 是建置工具的全域安裝，不改 lockfile；解讀已記入 `architecture.mdx` 決策紀錄（Q2）；`pnpm install --frozen-lockfile` 後 lockfile 與 `origin/main` 無差異 | 通過   |
| 4 不改版本           | 三份 `package.json` 的 `version` 無異動                                                                                                                                                       | 通過   |
| 5 任務設定驅動       | 不適用：與任務類型無關                                                                                                                                                                        | 不適用 |
| 6 測試集答案不外露   | 不適用：不碰資料與端點；執行期映像仍是 nginx 加靜態輸出                                                                                                                                       | 不適用 |

### DoD

| 項目                                            | 指令與結果                                                                                                                                     | 結果                          |
| :---------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------- |
| CI 設定回歸測試                                 | `node --test scripts/tests/ci-workflow.test.mjs`：82 pass、0 fail（本機 Node 22.23.3）                                                         | 通過                          |
| 鎖檔不變                                        | `pnpm install --frozen-lockfile` 成功，`git status` 乾淨；`git diff origin/main -- pnpm-lock.yaml` 為 0 行                                     | 通過                          |
| 前端映像                                        | `docker build -f frontend/Dockerfile .` 成功；最終映像無 node／pnpm／npm／node_modules                                                         | 通過                          |
| Compose Lite 層                                 | `cp .env.example .env`；`docker compose up --build --wait` 全部服務 healthy，`curl localhost:8080/` 回 200；`docker compose down -v`           | 通過                          |
| Compose 正式層                                  | 產生 `POSTGRES_PASSWORD` 與 `AUTH_SECRET`；`docker compose -f docker-compose.prod.yml up --build --wait` 含 db 全部 healthy，回 200；`down -v` | 通過                          |
| `pnpm check:specs`                              | `check-specs: docs OK`                                                                                                                         | 通過                          |
| `openspec validate node-major-upgrade --strict` | `Change 'node-major-upgrade' is valid`                                                                                                         | 通過                          |
| CI（Node 26）                                   | 19 個檢查全數 success（上表），含 scripts-tests、scripts-tests-windows、hooks 三種 OS、e2e、frontend、compose、docs-site                       | 通過                          |
| 後端 pytest、Alembic 雙資料庫、openapi 重新匯出 | 本 change 不動 `backend/`；CI 的 backend-sqlite、backend-postgres、api-contract 在 Node 26 下成功                                              | 不適用（本地不重跑），CI 成功 |
| 前端 lint、typecheck、test、build、E2E          | 由 CI 的 frontend 與 e2e job 在 Node 26 執行，成功；本機只有 Node 22，不作為 26 的證據                                                         | 以 CI 為準，通過              |
| `docs-site` 建置                                | 在 CI 成功；依 design D8 不在 worktree 本機建置                                                                                                | 以 CI 為準，通過              |
| 文件同步                                        | `architecture.mdx`、`local-development.mdx`、`dependency-policy.mdx` 已更新；Purpose 沒有 TBD                                                  | 通過                          |

### 人工驗收步驟（留作紀錄）

本 change 沒有畫面，重點是工具鏈。留作抽查之用。

1. **啟動（容器）**：在 repo 根目錄 `cp .env.example .env`。Lite 層 `docker compose up --build --wait --wait-timeout 400`；正式層先在 `.env` 填 `POSTGRES_PASSWORD` 與 `AUTH_SECRET`（例如 `openssl rand -hex 32`），再 `docker compose -f docker-compose.prod.yml up --build --wait --wait-timeout 400`。兩層只對外公開前端 `http://localhost:8080`（`FRONTEND_PORT`）；後端不公開 host port。
2. **用什麼身分登入**：不需要登入。
3. **要看什麼**：`curl -s -o /dev/null -w '%{http_code}' http://localhost:8080/` 預期 `200`；`docker compose ps` 預期全部服務 `healthy`（migrate 為 Exited 屬正常）。
4. **前端映像內容**：`docker build -f frontend/Dockerfile -t fe-check .`；`docker run --rm --entrypoint sh fe-check -c 'command -v node; echo $?'` 預期只印 `127`，`pnpm`、`npm` 同樣；建置階段 `docker build -f frontend/Dockerfile --target builder -t fe-builder .` 後 `docker run --rm --entrypoint sh fe-builder -c 'node -v; pnpm --version'` 預期 `v26.x` 與 `10.18.3`。
5. **刻意要試的失敗路徑**：把 `.nvmrc` 改成 `24` 後跑 `node --test scripts/tests/ci-workflow.test.mjs`，預期失敗並指出 Dockerfile 主版本與 `.nvmrc` 不一致；測完 `git restore .nvmrc`。
6. **Windows 本機抽查（建議，不擋合併，clarification Q6）**：
   1. 以 nvm-windows 安裝 Node 26 並 `nvm use 26`（nvm-windows 不讀 `.nvmrc`，必須手動）。
   2. `npm install -g pnpm@10.18.3`（Node 26 沒有 corepack）。
   3. 在 Git Bash 依序執行 `pnpm install`、`pnpm run dev`、`pnpm test`。
   4. 預期：安裝不報錯，`pnpm run dev` 能啟動前後端，`pnpm test` 通過。
7. **收尾**：`docker compose down -v`、`docker compose -f docker-compose.prod.yml down -v`；刪掉 `.env`（不得提交）；`docker rmi fe-check fe-builder`。

### 缺陷

無阻擋性缺陷。

非阻擋備註：Dockerfile 用 `npm install -g pnpm@<版本>` 安裝，版本有固定，但 pnpm 的 tarball 沒有完整性（integrity）釘版，不像 Node 映像有 `@sha256`；`packageManager` 目前也沒有 `+sha512` 後綴。供應鏈風險低但存在，若要補強需另開 issue，不屬本 change 範圍。
