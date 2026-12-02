## 驗收結果

本機驗收通過，基準為 `b3bbd2f7`，候選為 `1a5b321a`。OpenSpec Apply 2/2，嚴格驗證、規格、格式及差異檢查通過。

| 項目            | 實測                                                                                                                                                                                                                                                                                      |
| :-------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dependabot YAML | 基準未通過 Python minor 條件斷言。用鎖定的 `yaml` 解析後，候選深度等於基準加上一筆 Docker `python` 的 `version-update:semver-minor` 忽略條件。                                                                                                                                            |
| 部署基準        | Python 釘版、後端 Dockerfile、依賴宣告與鎖檔、兩套 Compose 及 pnpm 工作區設定與鎖檔等同基準。Builder 與 runtime 釘住的 `python:3.12-slim` 摘要均與 Docker Hub 官方 manifest 相同，為 `sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016`。Lite 與正式設定均可解析。 |
| 文件站          | 隔離建置產出 85 頁。發布流程頁產出的連結指向相依政策頁唯一的 `#python-版本線` 標題。                                                                                                                                                                                                      |

## 重現步驟

1. 在專案根目錄用 Node 26 與鎖定的 pnpm 執行下列比對。基準套用候選斷言會失敗，候選會通過。

   ```sh
   node <<'NODE'
   const assert = require('node:assert/strict');
   const { execFileSync } = require('node:child_process');
   const { readFileSync } = require('node:fs');
   const { parse } = require('yaml');
   const file = '.github/dependabot.yml';
   const baseline = parse(execFileSync('git', ['show', 'b3bbd2f7:' + file], { encoding: 'utf8' }));
   const expected = structuredClone(baseline);
   const docker = expected.updates.filter(entry => entry['package-ecosystem'] === 'docker');
   assert.equal(docker.length, 1);
   docker[0].ignore.push({ 'dependency-name': 'python', 'update-types': ['version-update:semver-minor'] });
   assert.throws(() => assert.deepEqual(baseline, expected), { code: 'ERR_ASSERTION' });
   assert.deepEqual(parse(readFileSync(file, 'utf8')), expected);
   NODE
   ```

2. 用 `git diff --exit-code b3bbd2f7 -- backend/.python-version backend/Dockerfile backend/pyproject.toml backend/uv.lock docker-compose.yml docker-compose.prod.yml pnpm-lock.yaml pnpm-workspace.yaml` 核對部署基準。執行 `docker buildx imagetools inspect docker.io/library/python:3.12-slim`，比對當時的官方 manifest 與 Dockerfile 的兩個摘要。
3. 執行 `pnpm exec notecraftapp build docs --rebuild`，在建置產物中開啟 `notes/development/workflow/commit-and-release/index.html`，沿 Dependabot 段落的 Python 版本線連結核對 `dependency-policy` 頁的 `#python-版本線`。

## GitHub CI 合併閘門

最終 PR 提交的 GitHub CI 結果待驗證。以 [CI workflow 的 compose job](https://github.com/label-suite/label-suite/blob/b3bbd2f7/.github/workflows/ci.yml#L819) 核對同一提交上以下步驟均通過。

- Lite 執行 `docker compose up --build --wait --wait-timeout 300`。
- 正式環境使用每次產生的 `AUTH_SECRET` 和 `POSTGRES_PASSWORD`，執行 `docker compose -f docker-compose.prod.yml up --build --wait --wait-timeout 300`。
- 兩層各自的 `Check the … health through nginx` 從 `http://localhost:8080/api/v1/health` 取回 `data.status` 和 `data.database` 皆為 `ok`。將兩層結果與 job 連結寫進 PR Test Plan，待其餘適用檢查通過後合併。

Dependabot 實際重跑、群組 PR 與其 CI 的驗收記在 [#817](https://github.com/label-suite/label-suite/issues/817)。
