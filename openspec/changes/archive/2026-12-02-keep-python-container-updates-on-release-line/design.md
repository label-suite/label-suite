# Design

## Context

`backend/.python-version` 採用 3.12，`backend/Dockerfile` 的 builder 和 runtime 都釘住 `python:3.12-slim` 的摘要。builder 以 `UV_PYTHON=/usr/local/bin/python3.12` 和 `UV_PYTHON_DOWNLOADS=never` 在映像內凍結安裝。依 ADR-008 D2、D11，Lite 與正式層的 API、遷移、worker 和 scheduler 使用同一份後端建置。

Docker 群組把 3.12 到 3.15 視為同一個 SemVer major 的 minor 更新。現行四個生態系的 wildcard major 規則不足以限制這次換線。

## Goals / Non-Goals

- 自動更新針對已採用的 Python 容器系列。後端本機、CI、建置及部署使用相同版本線。
- 沿用當前的後端 Dockerfile、Python 釘版、鎖檔、兩套 Compose 服務及其他依賴更新政策。

## Decisions

### D1 在 Docker 群組限定 Python 更新

在 `.github/dependabot.yml` 的 Docker 生態系 `ignore` 附加下列單一條件，`python` 對應 Dockerfile 的 image repository 名稱。原有 wildcard major 忽略及群組類型照常適用。本條件保留 Python 3.12 系列修補和同標籤摘要更新，也讓 Docker 中其他映像照原有政策更新。

```yaml
- dependency-name: python
  update-types: ["version-update:semver-minor"]
```

以 Docker image 名稱縮小範圍，讓變更只影響和既有 Python 執行檔路徑綁定的更新。語法依 [GitHub Dependabot options reference 的 ignore](https://docs.github.com/en/code-security/reference/supply-chain-security/dependabot-options-reference#ignore)。

### D2 依同一個部署基準協調升級

在 `docs/development/workflow/dependency-policy.mdx` 增加「Python 版本線」一節，記載 3.12、同系列修補和摘要更新，及跨版本線另案評估的方法。評估需同時校正本機和 CI 的版本來源、Docker 兩階段與 uv 的執行檔選擇，確認依賴、兩套 Compose 及適用 CI 可用。需要跨線處理的相依警示沿用現行告警流程。決策紀錄新增一筆，按日期由新至舊排列。`commit-and-release.md` 的 Dependabot 工作流程以短連結指向該政策。

### D3 驗證解析結果及兩套 Compose

以已鎖定的 `yaml` 套件解析基準 `b3bbd2f7` 與候選的 Dependabot 檔案。將預期的 Python 條件加到基準解析結果，深度比對候選只多出這條。查驗 `backend/.python-version`、`backend/Dockerfile`、`backend/pyproject.toml`、`backend/uv.lock` 和兩份 Compose 檔都符合基準。

規劃時以 `docker buildx imagetools inspect docker.io/library/python:3.12-slim` 讀到官方 manifest 摘要 `sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016`，等於 builder 與 runtime 現行釘版。兩套 Compose 沿用同一摘要。若上游日後發佈新摘要，循正常的同系列更新流程處理。

獨立審查後，以基準設定未涵蓋預期條件、候選設定的解析差異相符、部署釘版和官方 manifest 相符，以及規格、格式、文件站建置作為本機驗收證據。`acceptance.md` 記錄結果和可重現指令，並指向 `.github/workflows/ci.yml` 的 `compose` job 及兩套環境的執行步驟。

驗收紀錄完成後先歸檔。`.github/` 是 CI 全域路徑觸發條件，最終 PR 提交的 `compose` job 必須實際完成 Lite 和正式層的建置、啟動與健康檢查。PR Test Plan 記錄該提交兩層的結果、job 連結及適用 CI 結果，作為合併閘門。

## Risks / Trade-offs

- 設定驗證與 Compose CI 能證明此政策和部署基準可用。Dependabot 的實際排程與群組 PR 結果須在 #817 另行核對。
- Python 版本線的協調升級需要另案驗證。移除條件前先確認開發、CI、Docker 和 uv 一起切換。

## Migration Plan

將設定和文件一起合併。以通過 CI 的政策修正處理 #874，將該 PR 的處置與 Dependabot 實際重跑結果回報 #817。若政策需要回滾，還原設定及文件提交即可，現行部署無須資料遷移。
