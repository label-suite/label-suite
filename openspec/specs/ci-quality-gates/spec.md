# ci-quality-gates Specification

## Purpose

定義每張 pull request 在 CI 上執行的品質檢查與各自的失敗條件：前後端的 lint、型別、測試、雙資料庫、契約漂移、覆蓋率基準、容器編排驗證與 e2e，讓規則文件列為自動 gate 的項目在合併前被機械擋下，而不靠本機自律。

## Requirements

### Requirement: 後端 lint、格式與型別檢查在 CI 執行

CI SHALL 對整個 `backend/` 執行 lint 與格式檢查，對 `backend/app` 與 `backend/tests/support` 執行嚴格型別檢查；任一項有違規 MUST 讓該 job 失敗。lint 的文件註解規則 SHALL 只約束 `backend/app`：公開的模組、類別、函式與方法缺文件註解，或文件註解的 `Args:` 段漏列參數，MUST 讓 lint 失敗；私有 helper（名稱以 `_` 開頭、不是 `__x__` 形式的特殊方法）、公開類別的建構子本身，以及 `backend/tests`、`backend/alembic` 底下的程式 MUST NOT 因文件註解而失敗。在 `backend/` 不帶嚴格參數執行的型別檢查 SHALL 與 CI 的嚴格型別檢查判定相同。

來源：backend-agent-rules B2；testing-agent-rules T4、T9；infra-compose-e2e-ci clarification Q4（取代 #504 Q6）；issue #524 工作項 1 至 3；backend-strict-docstrings clarification Q1、Q2、Q3、Q6；issue #1049 工作項 3（clarification Q6）。

#### Scenario: 後端型別錯誤時 CI 失敗

- **WHEN** PR 在後端加入一個回傳型別與宣告不符的函式
- **THEN** CI 的後端 job 在型別檢查那一步失敗

#### Scenario: 後端格式不符時 CI 失敗

- **WHEN** PR 在後端加入一個未依格式化工具排版的檔案
- **THEN** CI 的後端 job 在格式檢查那一步失敗

#### Scenario: 公開介面缺 docstring 時 CI 失敗

- **WHEN** PR 在 `backend/app` 加入一個沒有文件註解的公開函式（或公開類別裡一個沒有文件註解的公開方法），其餘檢查都通過
- **THEN** CI 的後端 job 在 lint 那一步失敗，輸出列出該函式或方法所在的檔名與行號

#### Scenario: 文件註解漏列參數時 CI 失敗

- **WHEN** PR 在 `backend/app` 加入一個有兩個參數的公開函式，它的文件註解有 `Args:` 段但只描述其中一個參數
- **THEN** CI 的後端 job 在 lint 那一步失敗，輸出指出漏列的參數名

#### Scenario: 私有 helper 與建構子不需要 docstring

- **WHEN** PR 在 `backend/app` 加入一個名稱以 `_` 開頭、沒有文件註解的函式，以及一個有類別文件註解、但建構子沒有文件註解的公開類別，其餘程式都符合規則
- **THEN** CI 的後端 job 的 lint 那一步通過

#### Scenario: 測試與遷移腳本不受文件註解規則約束

- **WHEN** PR 在 `backend/tests` 加入一個沒有文件註解的測試函式，並在 `backend/alembic` 底下加入一個沒有文件註解的模組，其餘程式都符合規則
- **THEN** CI 的後端 job 的 lint 那一步通過

#### Scenario: 型別檢查範圍是 backend/app

- **WHEN** PR 只在 `backend/tests/unit` 加入一個缺型別標註的輔助函式
- **THEN** CI 的後端 job 的型別檢查那一步通過；同一個函式放進 `backend/app` 時，型別檢查那一步失敗

#### Scenario: 型別檢查也涵蓋 backend/tests/support

- **WHEN** PR 只在 `backend/tests/support` 加入一個缺型別標註的輔助函式，其餘程式都符合規則
- **THEN** CI 的後端 job 在型別檢查那一步失敗，輸出指出該檔與行號
- **AND** 本 change 合併時的 `backend/app` 與 `backend/tests/support` 型別檢查零錯誤

#### Scenario: 本機不帶嚴格參數的型別檢查與 CI 一致

- **WHEN** `backend/app` 或 `backend/tests/support` 有一個缺型別標註的公開函式，開發者在 `backend/` 對 `app` 與 `tests/support` 執行不帶嚴格參數的型別檢查
- **THEN** 檢查失敗，回報的錯誤與 CI 嚴格型別檢查回報的相同

#### Scenario: 本機提交前的型別檢查涵蓋測試支援

- **WHEN** 開發者只暫存 `backend/tests/support` 底下一個有型別錯誤的檔案並提交
- **THEN** 提交前的檢查對該檔執行嚴格型別檢查並擋下提交；只暫存 `backend/tests/unit` 底下的檔案時，提交前的檢查不對它執行型別檢查

### Requirement: 後端測試在兩種資料庫各跑一輪

CI SHALL 以 SQLite 與 PostgreSQL 各執行一次後端測試，兩輪都包含遷移的升降升，且都排除標了 `redis` 或 `lint` 的測試；`redis` 標記的測試由獨立的 `backend-redis` job 執行，`lint` 標記的測試由後端架構 lint 那一步執行。PostgreSQL 那一輪被跳過的測試數 MUST 為 0，不為 0 時 MUST 失敗並列出被跳過的測試名；SQLite 那一輪 SHALL 在 job 摘要回報被跳過的測試數。

來源：backend-agent-rules B6、B7；testing-agent-rules T1、T3、T4、T11；clarification Q12；`architecture.mdx` §部署與維運「本機與 CI」；issue #1049 工作項 2（clarification Q2、Q3）。

#### Scenario: PostgreSQL 那一輪有測試被跳過時 CI 失敗

- **WHEN** PR 讓一個標記為 PostgreSQL 的測試在 PostgreSQL 那一輪被跳過（其餘測試全部通過）
- **THEN** CI 跑到該測試的那一份與 `backend-postgres` 都失敗，輸出列出被跳過的測試名

#### Scenario: SQLite 那一輪回報跳過數

- **WHEN** PR 的後端測試在 SQLite 那一輪全部通過
- **THEN** CI 的 `backend-sqlite` 成功，每一份的 job 摘要寫出該份被跳過的測試數

#### Scenario: 只在 PostgreSQL 失敗的測試讓 CI 失敗

- **WHEN** PR 加入一個在 SQLite 通過、在 PostgreSQL 失敗的測試
- **THEN** CI 的 `backend-postgres` 失敗，`backend-sqlite` 成功

#### Scenario: 兩個資料庫輪不收集架構 lint 的測試

- **WHEN** 讀取 `backend-sqlite` 與 `backend-postgres` 兩輪各份的 JUnit 報告
- **THEN** 每一份報告都沒有 `backend/tests/lint/` 底下的測試案例
- **AND** 兩輪各份合計的測試案例數，各等於同一個 commit 不排除 `lint` 標記時收集到的數目減去 `lint` 標記的測試數

### Requirement: 後端測試分份平行執行且不漏測試

CI SHALL 把 SQLite 輪拆成兩份、PostgreSQL 輪拆成六份平行執行，以測試檔為單位分配，同一個測試檔 MUST NOT 拆到兩份；PostgreSQL 的每一份 MUST 有自己的資料庫服務。分配 SHALL 由取出的測試檔與簽入的耗時權重決定，新增的測試檔 MUST 不必登記就分到其中一份。`ruff`、型別檢查、匯入契約與架構 lint SHALL 只在 SQLite 的第一份執行。名為 `backend-sqlite` 與 `backend-postgres` 的檢查 SHALL 只在該輪各份全部成功、且各份 JUnit 報告裡的測試合起來等於不經分配收集到的全部測試、每個剛好一次時通過。只有 `changes` 成功且 `backend` 輸出為 `false` 時，這兩個檢查才 SHALL 被略過。一份失敗 MUST NOT 取消其他份。

來源：Issue #1168；ADR-003 D1；testing-agent-rules T4、T5；agent-hook-contract §H7。

#### Scenario: 任一份沒有成功時該輪的檢查失敗

- **WHEN** SQLite 或 PostgreSQL 的任一份失敗、被取消、逾時或沒有執行
- **THEN** 該輪同名的檢查失敗，不是 skipped；其他份照常跑完

#### Scenario: 有測試沒被任何一份執行時該輪的檢查失敗

- **WHEN** 該輪各份都成功，但收集到的一個測試不在任何一份的 JUnit 報告裡
- **THEN** 該輪同名的檢查失敗，輸出列出那個測試

#### Scenario: 同一個測試執行兩次時該輪的檢查失敗

- **WHEN** 該輪各份都成功，但一個測試在兩份的 JUnit 報告裡都有
- **THEN** 該輪同名的檢查失敗，輸出列出那個測試與次數

#### Scenario: 新增測試檔不必登記

- **WHEN** PR 在 `backend/tests/` 新增一個測試檔，沒有改權重清單
- **THEN** 兩輪各有恰好一份執行它，兩個檢查都通過

### Requirement: 前端 lint、型別檢查、測試與建置在 CI 執行

CI SHALL 對 `frontend/` 依序執行 lint、型別檢查、含覆蓋率的測試與正式建置，每一步呼叫的 MUST 是前端 package 的同一個 script；lint 有任何錯誤或警告、型別錯誤、測試失敗或建置失敗 MUST 讓該 job 失敗。

來源：frontend-agent-rules F1、F2、F3；ADR-005 D2；testing-agent-rules T9；clarification Q4；#506 留言（2026-11-21）第 1 點。

#### Scenario: 前端違反分層或有警告時 lint 失敗

- **WHEN** PR 讓 `components/` 下的檔案 import `pages/` 下的模組，或讓任一規則產生一則警告
- **THEN** CI 的前端 job 在 lint 那一步失敗，後續的型別檢查、測試與建置不執行

#### Scenario: 前端型別錯誤時 CI 失敗

- **WHEN** PR 在前端把陣列索引取得的值直接當成非 undefined 使用
- **THEN** CI 的前端 job 在型別檢查那一步失敗

### Requirement: 探針殘留檔不影響後續步驟

前端 job SHALL 從乾淨的工作目錄開始，不含先前執行留下的未追蹤檔案；測試步驟失敗或逾時後，同一 job 的後續步驟 MUST NOT 執行。前端 job SHALL 設有逾時上限。

來源：#506 留言（2026-11-21）第 2 點；testing-agent-rules T5；system-design D10。

#### Scenario: 測試步驟逾時後不執行後續步驟

- **WHEN** 前端 job 的測試步驟在寫入探針檔後因逾時被終止
- **THEN** 該 job 失敗，建置步驟沒有執行；下一次執行的前端 job 在 lint 之前，工作目錄中沒有該探針檔

### Requirement: 契約產物不同步時 CI 失敗

CI SHALL 重新匯出後端介面描述檔（含文件站副本）並重產前端呼叫層，與已提交的版本比對；任一處有修改、刪除或新增的檔案 MUST 讓 job 失敗並列出不同步的檔名。比對範圍 MUST 包含 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`。失敗訊息 MUST 提示以 `pnpm run api:sync` 重產並一起提交。這一步 MUST NOT 需要環境變數、資料庫或起服務。前端呼叫層仍只由 `backend/openapi.json` 產生，副本 MUST NOT 成為任何產生工具的輸入。

來源：api-agent-rules A5；主規格 `frontend-api-codegen`、`api-schema-export`；#506 §驗收條件 2；issue #572 §維護者裁定（2026-11-23）、§驗收條件 3；ADR-003 D6。

#### Scenario: 介面描述檔或前端產物未重產時 CI 失敗

- **WHEN** PR 修改後端回應 schema，卻沒有重新匯出 `backend/openapi.json`
- **THEN** CI 的契約漂移 job 失敗，輸出列出 `backend/openapi.json`

#### Scenario: 介面描述檔已更新但前端未重產時 CI 失敗

- **WHEN** PR 提交了更新後的 `backend/openapi.json`，但沒有重產 `frontend/src/api/generated/`
- **THEN** CI 的契約漂移 job 失敗，輸出列出不同步的產物檔名

#### Scenario: 手改產物時 CI 失敗

- **WHEN** PR 直接修改 `frontend/src/api/generated/` 下的一個檔案
- **THEN** CI 的契約漂移 job 失敗

#### Scenario: 契約副本與後端契約不一致時 CI 失敗

- **WHEN** PR 直接修改 `docs/diagrams/architecture/api.openapi.json`，使它與 `backend/openapi.json` 不同
- **THEN** CI 的契約漂移 job 失敗，輸出列出 `docs/diagrams/architecture/api.openapi.json`
- **AND** 輸出提示執行 `pnpm run api:sync` 並一起提交

#### Scenario: 副本漏提交或被刪除時 CI 失敗

- **WHEN** PR 修改後端回應 schema 並提交了重新匯出的 `backend/openapi.json`，但沒有提交更新後的副本，或刪除了副本
- **THEN** CI 的契約漂移 job 失敗，輸出列出 `docs/diagrams/architecture/api.openapi.json`

#### Scenario: 兩份契約都與重新匯出結果一致時通過

- **WHEN** PR 提交的 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json` 都等於重新匯出的結果
- **THEN** 契約漂移 job 的這一步成功，繼續比對前端呼叫層

### Requirement: 覆蓋率不得低於基準

CI SHALL 把前後端的覆蓋率與 PR 所帶的 repo 根 `coverage-baseline.json` 比較；基準檔前後端各一段（後端一個整體百分比，前端 statements 與 branches 各一個），加一個容許誤差 0.1 個百分點。任一指標低於「基準減容許誤差」MUST 失敗並印出層、指標、基準與實測值。訊息中的百分比數字一律固定為小數點後一位（90 印成「90.0」、89.8 印成「89.8」）；寫進建議基準檔的數字則是 JSON 數值（90.0 寫成 `90`，不補零）。PR 的基準檔不存在或缺欄位時 MUST 失敗並說明缺什麼，MUST NOT 以 0 或任何預設值代替。覆蓋率是否通過與基準該填多少，一律以 CI 量到的數字為準（本機自查的對應行為見 `workspace-commands`）。

來源：ADR-007 D2；testing-agent-rules T10；clarification Q7；維護者規劃審查裁定 R-A（2026-11-22）；#506 §驗收條件 3。

#### Scenario: 覆蓋率低於基準時 CI 失敗

- **WHEN** 基準的前端 statements 為 90.0，PR 讓實測值變成 89.8
- **THEN** CI 的覆蓋率 job 失敗，輸出含「frontend」「statements」「90.0」「89.8」

#### Scenario: 在容許誤差內不失敗

- **WHEN** 基準的後端百分比為 95.0，PR 的實測值為 94.95
- **THEN** CI 的覆蓋率 job 成功

#### Scenario: 基準檔缺失時 CI 失敗

- **WHEN** PR 的 repo 根沒有 `coverage-baseline.json`，或其中缺少前端 branches 欄位
- **THEN** CI 的覆蓋率 job 失敗，輸出指出缺少的檔案或欄位名

### Requirement: 覆蓋率基準只能持平或上升

CI SHALL 另取 PR base 分支上的 `coverage-baseline.json`，與 PR 所帶的基準檔逐項比較：PR 基準的任一指標低於 base 的對應值，或容許誤差大於 base 的值時，覆蓋率 job MUST 失敗並列出被調低的欄位與兩邊的值；唯一例外是 PR 帶有 `coverage-baseline-lower` 標籤（由維護者加上），此時不做這項比較。加上或拿掉該標籤 SHALL 讓 CI 重新執行，覆蓋率 job 的結果跟著標籤更新。base 分支上沒有基準檔時 SHALL 略過這項比較並在輸出註明，其餘比較照常。

來源：ADR-007 D2；testing-agent-rules T10；clarification Q7；維護者規劃審查裁定 R-A（2026-11-22）；#506 §驗收條件 3。

#### Scenario: 沒有標籤時調低基準讓 CI 失敗

- **WHEN** base 分支的基準前端 statements 為 90.0，PR 把 `coverage-baseline.json` 的該值改成 88.0、實測值為 88.5，PR 沒有 `coverage-baseline-lower` 標籤
- **THEN** CI 的覆蓋率 job 失敗，輸出含「frontend」「statements」「90.0」「88.0」，並說明調低基準須由維護者加上 `coverage-baseline-lower` 標籤

#### Scenario: 放寬容許誤差視同調低

- **WHEN** base 分支的基準容許誤差為 0.1，PR 把它改成 0.5，PR 沒有 `coverage-baseline-lower` 標籤
- **THEN** CI 的覆蓋率 job 失敗，輸出指出容許誤差被放寬

#### Scenario: 有標籤時調低基準可以通過

- **WHEN** 同一張調低前端 statements 到 88.0、實測值為 88.5 的 PR，由維護者加上 `coverage-baseline-lower` 標籤
- **THEN** CI 重新執行，覆蓋率 job 成功

#### Scenario: 拿掉標籤後恢復失敗

- **WHEN** 上一個 Scenario 的 PR 被拿掉 `coverage-baseline-lower` 標籤
- **THEN** CI 重新執行，覆蓋率 job 失敗

#### Scenario: base 分支沒有基準檔時略過調低比較

- **WHEN** base 分支上不存在 `coverage-baseline.json`，PR 帶有完整的基準檔且實測值不低於它
- **THEN** CI 的覆蓋率 job 成功，輸出註明 base 分支沒有基準檔、已略過調低比較

### Requirement: 覆蓋率上升時產生建議基準

更新基準是選擇性的。實測值高於 PR 基準超過容許誤差時，覆蓋率 job MUST NOT 失敗，SHALL 在輸出印出完整的建議基準檔內容（上升的指標換成實測值，其餘沿用 PR 基準，容許誤差不變），並以名為 `coverage-baseline-suggested` 的 artifact 供下載。PR 不更新基準照樣通過。CI MUST NOT 自動寫回基準檔或提交任何變更。

來源：ADR-007 D2；testing-agent-rules T10；clarification Q7；維護者規劃審查裁定 R-A（2026-11-22）；#506 §驗收條件 3。

#### Scenario: 覆蓋率上升時通過並產生建議基準

- **WHEN** PR 與 base 的基準前端 branches 都是 85.0，PR 的實測值為 86.0，其餘指標不變
- **THEN** CI 的覆蓋率 job 成功
- **AND** 輸出含完整的建議基準檔內容，其中前端 branches 為 `86`（JSON 數值）、其餘值與 PR 基準相同、容許誤差為 0.1
- **AND** 該次執行有名為 `coverage-baseline-suggested` 的 artifact，內容與輸出的建議基準相同
- **AND** `coverage-baseline.json` 在該次執行中沒有被修改，CI 沒有推送任何 commit

#### Scenario: 不更新基準照樣通過

- **WHEN** PR 的實測值高於基準超過容許誤差，作者沒有提交建議基準
- **THEN** CI 的覆蓋率 job 成功

### Requirement: 覆蓋率的量測範圍

後端覆蓋率 SHALL 合併 PostgreSQL 各份與 `backend-redis` 的結果；SQLite 輪 SHALL 執行全部的測試而不統計覆蓋率。分母只含 `backend/app/`（不含遷移腳本與設定）。前端覆蓋率的分母 SHALL 涵蓋 `frontend/src/` 下所有原始檔，排除產生的呼叫層、測試輔助目錄、測試檔、型別宣告檔與設定檔；未被任何測試載入的原始檔 MUST 以 0% 計入分母。

來源：ADR-007 D2；clarification Q12；testing-agent-rules T10；clarification Q7、Q8；Issue #1353（維護者 2026-12-28 裁定）。

#### Scenario: 新增未測試的前端檔案時覆蓋率下降

- **WHEN** PR 在 `frontend/src/lib/` 新增一個沒有任何測試 import 的原始檔
- **THEN** 前端 statements 的實測值低於新增前，該檔出現在覆蓋率報告中

#### Scenario: 產物不算進分母

- **WHEN** 檢視前端覆蓋率報告列出的檔案
- **THEN** 沒有 `src/api/generated/` 與 `src/test/` 下的檔案

#### Scenario: 只在 PostgreSQL 走到的分支計入後端覆蓋率

- **WHEN** 一段後端分支只有在 PostgreSQL 那一輪會執行
- **THEN** 合併後的後端覆蓋率報告把該分支標為已覆蓋

#### Scenario: 只在 SQLite 走到的分支算未覆蓋

- **WHEN** 一段後端分支只有在 SQLite 那一輪會執行
- **THEN** SQLite 輪的測試執行該分支，合併後的後端覆蓋率報告把它標為未覆蓋

### Requirement: 容器編排在相關變更時驗證

CI SHALL 在 pull request 動到 `docker-compose.yml`、`docker-compose.prod.yml`、`.env.example`、任一 Dockerfile、任一 `.dockerignore`、`frontend/nginx.conf`、`scripts/check-security-headers.sh`、`e2e/playwright.config.ts`、`e2e/public-entry/` 或 `e2e/shared/` 下的檔案、`backend/` 或 `frontend/` 時執行容器編排驗證；沒有動到上述路徑時這個驗證 SHALL 跳過。無法取得用來比較的 base commit 時 MUST 當作有動到而執行，不得跳過。

來源：clarification Q1、Q9；ADR-008 D1；#506 §驗收條件 1；system-design D7、D13；issue #568 §驗收條件 2、3；nginx-security-headers clarification Q4、P3；email-celery-worker clarification Q6（容器編排驗證以 `.env.example` 起兩層，寄信設定全有或全無會影響能否啟動）。

#### Scenario: 動到編排檔時執行容器驗證

- **WHEN** PR 修改 `docker-compose.yml`（或 `docker-compose.prod.yml`）
- **THEN** CI 執行容器編排驗證；兩層都健康且經公開入口的健康檢查 `data.status` 與 `data.database` 都是 `ok` 時才成功

#### Scenario: 動到後端程式時執行容器驗證

- **WHEN** PR 只修改 `backend/` 底下的一個檔案
- **THEN** CI 執行容器編排驗證

#### Scenario: 只改設定範例檔時執行容器驗證

- **WHEN** PR 只修改 `.env.example`
- **THEN** CI 執行容器編排驗證

#### Scenario: 只改文件時跳過容器驗證

- **WHEN** PR 只修改 `docs/` 下的檔案
- **THEN** 容器編排驗證被跳過，其餘檢查照常執行

#### Scenario: 取不到 base commit 時執行容器驗證

- **WHEN** 用來比較的 base commit 為空、全為 0 或在 repo 中找不到
- **THEN** CI 執行容器編排驗證，輸出說明因取不到 base 而一律執行

#### Scenario: 只改標頭驗證時執行容器驗證

- **WHEN** PR 只修改 `scripts/check-security-headers.sh`、`e2e/playwright.config.ts`、`e2e/public-entry/` 下的任一檔案（含新增的 spec）或 `e2e/shared/` 下的任一檔案，其中一個
- **THEN** CI 執行容器編排驗證

#### Scenario: 只改其他 e2e 旅程時跳過容器驗證

- **WHEN** PR 只修改 `e2e/system-health/dev-health.spec.ts`
- **THEN** 容器編排驗證被跳過，e2e 檢查照常執行

### Requirement: 容器編排驗證的步驟與失敗條件

容器編排驗證 SHALL 依序：確認容器編排工具的版本不低於專案寫明的最低版本，低於時 MUST 失敗並說明；驗證兩份編排檔的語法；確認缺少允許來源或正式層缺資料庫密碼時編排工具拒絕解析（這兩項沒有被拒絕時 MUST 失敗）；比對兩份編排檔的結構（含 `redis`、`worker` 與 `scheduler` 三個服務，見主規格 `container-runtime` 與 `runtime-config`）；以 Lite 與正式層依序起服務、經公開入口取得健康檢查回應、確認 worker 回應 ping、確認 `scheduler` 寫出啟用紀錄、以觸發指令觸發示範用每日工作並在 60 秒內於 worker 的 log 看到它成功，再比對安全標頭（正式層另做瀏覽器檢查），停止後端後比對 502 或 504 回應的安全標頭。任一服務在 300 秒內沒有變成健康、健康檢查回應的 `data.status`、`data.database` 不是 `ok`、worker 沒有回應 ping、`scheduler` 沒有啟用紀錄，或示範用每日工作沒有在 60 秒內成功時 MUST 失敗。

來源：clarification Q1、Q9；ADR-008 D1、D11；#506 §驗收條件 1；system-design D7、D13；issue #568 §驗收條件 2、3；nginx-security-headers clarification Q4；issue #756 §驗收條件 1；email-celery-worker clarification P1、技術預設「CI `compose`」；Issue #857 §驗收條件 第 2、3 條；daily-scheduler clarification T7；iaa-calculation-interface clarification Q1、P1。

#### Scenario: 缺必要設定卻沒有被拒絕時 CI 失敗

- **WHEN** PR 把 Lite 編排檔的允許來源改成帶預設值，使 `.env` 缺少該設定時編排工具仍能解析
- **THEN** CI 的容器編排驗證失敗，輸出指出「缺少允許來源時應拒絕」的檢查沒有成立

#### Scenario: 服務逾時未健康時 CI 失敗

- **WHEN** PR 讓後端在 300 秒內都無法通過容器健康檢查
- **THEN** CI 的容器編排驗證失敗，輸出指出未健康的服務

#### Scenario: 編排工具版本過舊時 CI 失敗

- **WHEN** 執行容器編排驗證的環境中，編排工具的版本低於專案寫明的最低版本
- **THEN** 容器編排驗證在起任何服務之前失敗，輸出含實際版本與要求的最低版本

#### Scenario: 動到公開入口時 CI 驗證兩層的安全標頭

- **WHEN** PR 只修改 `frontend/nginx.conf`，且它的安全標頭符合主規格 `security-headers`
- **THEN** CI 執行容器編排驗證；Lite 與正式層各比對一次安全標頭、各在停止後端後比對一次 502 或 504 回應，正式層另做一次瀏覽器檢查，全部通過時驗證成功

#### Scenario: 編排檔少了 worker 或 worker 發布埠時 CI 失敗

- **WHEN** PR 刪掉任一份編排檔的 `worker` 服務，或為 `redis`、`worker` 加上 `ports`
- **THEN** CI 的容器編排驗證在起任何服務之前失敗，輸出指出是哪一層、哪一項結構不符

#### Scenario: 容器帶 eager 時 CI 失敗

- **WHEN** PR 讓任一份編排檔的 `backend`、`worker` 或 `scheduler` 帶 `CELERY_TASK_ALWAYS_EAGER`
- **THEN** CI 的容器編排驗證失敗，輸出指出容器不得帶這個設定

#### Scenario: IAA 替身的設定傳錯時 CI 失敗

- **WHEN** PR 讓 Lite 層編排檔的 `backend` 或 `worker` 不帶 `IAA_STAND_IN_ENABLED`、讓它的預設值不是 `false`、讓 Lite 層的其他服務帶它，或讓正式層編排檔的任何服務帶它
- **THEN** CI 的容器編排驗證在起任何服務之前失敗，輸出指出是哪一層不符

#### Scenario: worker 停機寬限不足時 CI 失敗

- **WHEN** PR 把任一份編排檔的 `worker.stop_grace_period` 改成 300 秒以下，或讓 `worker` 的映像與 `backend` 不同
- **THEN** CI 的容器編排驗證失敗，輸出指出不符的那一項

#### Scenario: worker 沒有回應 ping 時 CI 失敗

- **WHEN** 任一層起好後，`docker compose exec worker celery -A app.worker inspect ping` 以非 0 結束
- **THEN** CI 的容器編排驗證失敗

#### Scenario: scheduler 的結構不符時 CI 失敗

- **WHEN** PR 刪掉任一份編排檔的 `scheduler`、讓它的映像與 `backend` 不同、為它加上 `ports` 或 `deploy.replicas`、拿掉它的 `restart: unless-stopped`、讓它帶 `DATABASE_URL`、`RESEND_API_KEY`、`MAIL_FROM` 或 `AUTH_SECRET`、讓其他服務帶 `DAILY_JOBS_UTC_TIME`、讓其他服務的 `command` 含 `beat`、`-B` 或 `--beat`，或改掉它的排程狀態 volume
- **THEN** CI 的容器編排驗證在起任何服務之前失敗，輸出指出是哪一層、哪一項結構不符

#### Scenario: scheduler 沒有啟用紀錄時 CI 失敗

- **WHEN** 任一層起好後，`docker compose logs scheduler` 不含 `scheduler=enabled`
- **THEN** CI 的容器編排驗證失敗

#### Scenario: 示範用每日工作沒有被執行時 CI 失敗

- **WHEN** 任一層起好後執行 `docker compose run --rm --no-deps backend python -m app.scripts.run_daily_jobs --job daily_heartbeat`，指令以非 0 結束，或 60 秒內 `docker compose logs worker` 沒有出現 `dailyJob=daily_heartbeat outcome=succeeded`
- **THEN** CI 的容器編排驗證失敗，輸出指出是哪一層

### Requirement: e2e 在相關路徑變更時執行

CI SHALL 在 `changes` 的 `e2e` 輸出為 `true`，或 `changes` 沒有成功時，以 SQLite 與前端開發伺服器執行 e2e。`e2e` 輸出 SHALL 在 pull request 動到 `backend/`、`frontend/`、`e2e/`、`design/system/tokens/`、覆蓋率與 skip 的三支檢查腳本、兩支樣式比對腳本、它們的瀏覽器測試與使用的 prototype 伺服器腳本、E2E 各份的比對腳本，或任一全域觸發路徑時為 `true`。任一旅程失敗 MUST 讓名為 `e2e` 的檢查失敗並保留報告供下載。

來源：clarification Q1、Q3；ADR-007 D1、D4；#506 §驗收條件 1；agent-hook-contract §H7；Issue #823；Issue #1039 第 2 項；Issue #1165。

#### Scenario: e2e 旅程失敗時 CI 失敗並保留報告

- **WHEN** PR 讓健康檢查頁的標題文字改變，使旅程找不到標題
- **THEN** 跑到該旅程的那一份與 `e2e` 檢查都失敗，該次執行有那一份的 e2e 報告可下載

#### Scenario: 只改前端時 e2e 照樣執行

- **WHEN** pull request 只修改 `frontend/src/` 下的檔案
- **THEN** `changes` 的 `e2e` 輸出為 `true`，e2e job 執行，即使後端檢查都被略過

#### Scenario: 只改文件時略過 e2e

- **WHEN** pull request 只修改 `docs/` 下的檔案
- **THEN** `changes` 的 `e2e` 輸出為 `false`，e2e job 被標為 skipped

### Requirement: e2e 分份平行執行且不漏測試

CI SHALL 把 e2e 旅程分成多份平行執行，每一份 MUST 有自己的後端與 SQLite 資料庫；會改全域權限矩陣的專案 MUST 自成一份，依設定檔的相依順序執行。靜態檢查、樣式比對與範例任務的瀏覽器測試 SHALL 只執行一次。名為 `e2e` 的檢查 SHALL 只在上述工作全部成功、且各份實際執行的測試合起來等於全部測試清單時通過；`setup` MUST 在每一份都執行，其他測試 MUST 剛好由一份執行。只有 `changes` 成功且 `e2e` 輸出為 `false` 時，這個檢查才 SHALL 被略過。一份失敗 MUST NOT 取消其他份，失敗的每一份 SHALL 以各自的名稱上傳報告。

來源：Issue #1165；ADR-003 D1；testing-agent-rules T8；agent-hook-contract §H7。

#### Scenario: 任一份沒有成功時 e2e 檢查失敗

- **WHEN** 任一份旅程或只跑一次的檢查失敗、被取消、逾時或沒有執行
- **THEN** `e2e` 檢查失敗，不是 skipped；其他份照常跑完

#### Scenario: 有測試沒被任何一份執行時 e2e 檢查失敗

- **WHEN** 各份都成功，但清單上的一個測試在每一份都沒有結果，或只有 skipped 的結果
- **THEN** `e2e` 檢查失敗，輸出列出那個測試

#### Scenario: 同一個測試在兩份執行時 e2e 檢查失敗

- **WHEN** `setup` 以外的一個測試在兩份都有結果
- **THEN** `e2e` 檢查失敗，輸出列出那個測試與份數

#### Scenario: 一般旅程依耗時分配

- **WHEN** PR 新增一個 spec 檔，沒有改 `e2e/part-weights.json`
- **THEN** 該檔以預設權重分到恰好一份；分配依簽入的耗時權重決定，一個 spec 檔不會拆到兩份

#### Scenario: 有一份沒有執行 setup 時 e2e 檢查失敗

- **WHEN** 各份都成功，但其中一份的結果裡沒有執行 `setup`
- **THEN** `e2e` 檢查失敗，輸出指出是哪一份

#### Scenario: 多份同時失敗時報告不互相覆蓋

- **WHEN** 兩份旅程都有測試失敗
- **THEN** 該次執行有兩個名稱不同的 e2e 報告可下載

### Requirement: CI 輔助腳本的測試獨立執行

CI 輔助腳本（覆蓋率比較、跳過數檢查、變更路徑判斷、本機自查與本機開發指令）、安全標頭比對腳本與 CI 設定本身的回歸測試 SHALL 在 `changes` 的 `scripts` 輸出為 `true`，或 `changes` 沒有成功時執行；`scripts` 輸出在 pull request 動到 `scripts/`、`.gitignore` 或任一全域觸發路徑（含 `.github/**`）時為 `true`。這些測試 MUST NOT 等待 `changes` 以外的 CI 檢查完成才開始，也 MUST NOT 因其他檢查失敗而不執行；任一測試失敗 MUST 讓該檢查失敗。

來源：testing-agent-rules T9、T11；agent-rules（loud failure）；system-design D13；nginx-security-headers clarification Q4、design D3；agent-hook-contract §H7；Issue #823。

#### Scenario: 後端測試失敗時腳本測試照樣執行

- **WHEN** PR 讓後端測試失敗，同時讓覆蓋率比較腳本的一個測試失敗
- **THEN** CI 的腳本測試檢查照樣執行並失敗，輸出指出失敗的腳本測試；它的結果不必等覆蓋率檢查

#### Scenario: CI 設定的回歸測試抓到被跳過的檢查

- **WHEN** PR 在 CI 設定中給每次都跑的 job 之一（例如 `semgrep`）加上 job 層級的 `if`
- **THEN** CI 的腳本測試檢查失敗，輸出指出該 job 不得帶 job 層級的條件

#### Scenario: 安全標頭比對腳本的測試在腳本測試檢查中執行

- **WHEN** PR 修改安全標頭比對腳本，使它收到重複的同名標頭時不再失敗
- **THEN** CI 的腳本測試檢查失敗，輸出指出安全標頭比對腳本中檢查重複標頭的那一個測試；這個結果不必等容器編排驗證

### Requirement: CI 檢查只有讀取權限且不使用 secret

本 change 新增的 CI job SHALL 只有讀取 repo 內容的權限，MUST NOT 使用 repo secret；log MUST NOT 印出環境變數的值。測試用資料庫的密碼是一次性容器的值，可寫在 CI 設定中。唯一的例外是印出 Scenario 對照報告的 `scenario-coverage` job：它 SHALL 在 job 層宣告恰好 `contents: read` 與 `issues: read`，token 只用 Actions 每次執行發的內建 token，且只提供給印報告的那一步，MUST NOT 設在 job 層。工作流程層 MUST 維持只有 `contents: read`，其他 job MUST NOT 宣告 `permissions`。

來源：`AGENTS.md` Hard Rule 8；ADR-008 D3；security-agent-rules S9；issue #820 §任務項目 第 3 項（檢查器驗接手 issue 的狀態）。

#### Scenario: 新 job 不引用 secret

- **WHEN** 讀取 CI 設定中本 change 新增的 job
- **THEN** 沒有任何 `secrets.` 引用，job 的權限只有 `contents: read`；`scenario-coverage` job 是唯一例外，權限恰好是 `contents: read` 與 `issues: read`

#### Scenario: 只有對照報告的 job 能讀 issue

- **WHEN** 讀取 CI 設定的工作流程層與每一個 job 的權限宣告
- **THEN** 工作流程層恰好是 `contents: read`；宣告了 `permissions` 的 job 只有 `scenario-coverage`，其值恰好是 `contents: read` 與 `issues: read`；整份設定沒有任何 `secrets.` 引用

#### Scenario: 內建 token 只給印報告的那一步

- **WHEN** 讀取 `scenario-coverage` job 的每一個步驟
- **THEN** 只有執行對照報告的那一步在環境變數提供 token，值是 Actions 的內建 token；其他步驟都沒有 token

#### Scenario: 其他 job 擴權時 CI 失敗

- **WHEN** PR 在 `scenario-coverage` 以外的任一 job（包含 `specs` 等既有 job）加上 `issues: read`，或讓 `scenario-coverage` 多宣告一項寫入權限
- **THEN** CI 的腳本測試檢查失敗，輸出指出該 job 的權限不符

#### Scenario: token 放在 job 層時 CI 失敗

- **WHEN** PR 把 `GH_TOKEN` 從 `scenario-coverage` 報告那一步的環境變數移到 job 層的環境變數
- **THEN** CI 的腳本測試檢查失敗，輸出指出 token 只能提供給印報告的那一步

### Requirement: 容器編排驗證比對公開入口的安全標頭

容器編排驗證 SHALL 在每一層經公開入口請求主規格 `security-headers` 列的各類回應，比對每個安全標頭的完整值與狀態碼。任一類缺少標頭、值不符、同名標頭出現超過一次、帶 `Strict-Transport-Security`、帶 `Content-Security-Policy-Report-Only` 或狀態碼不符時 MUST 失敗，輸出 MUST 列出回應類別、標頭名、期望值與實際值。

來源：issue #568 §驗收條件 2；ADR-008 D1；nginx-security-headers clarification Q1、Q3-附、Q4、Q11、system-design D2、D4。

#### Scenario: 安全標頭被刪除時 CI 失敗

- **WHEN** PR 從 `frontend/nginx.conf` 刪掉 `Content-Security-Policy` 那一行
- **THEN** CI 的容器編排驗證在 Lite 層比對安全標頭那一步失敗，輸出含回應類別、`Content-Security-Policy`、期望的完整值，實際值印成 `<missing>`

#### Scenario: 安全標頭值不符時 CI 失敗

- **WHEN** PR 把 `frontend/nginx.conf` 的 `X-Frame-Options` 改成 `DENY`
- **THEN** CI 的容器編排驗證失敗，輸出含回應類別、`X-Frame-Options`、期望值 `SAMEORIGIN` 與實際值 `DENY`

#### Scenario: 某條路徑漏掉安全標頭時 CI 失敗

- **WHEN** PR 在 `frontend/nginx.conf` 轉發 `/api/v1/` 的區塊內另加一個自己的回應標頭，使該路徑的回應不再帶 server 層級的安全標頭
- **THEN** CI 的容器編排驗證失敗，輸出指出後端成功回應與後端錯誤回應兩類缺少的標頭

#### Scenario: 回應帶 HSTS 時 CI 失敗

- **WHEN** PR 在 `frontend/nginx.conf` 加上 `Strict-Transport-Security` 標頭
- **THEN** CI 的容器編排驗證失敗，輸出指出回應不得帶 `Strict-Transport-Security`

#### Scenario: 同名標頭重複時 CI 失敗

- **WHEN** PR 讓同一個安全標頭在後端回應中出現兩次（例如後端也送出 `X-Frame-Options`）
- **THEN** CI 的容器編排驗證失敗，輸出指出該標頭出現的次數

#### Scenario: 後端停止後的 502 或 504 缺標頭時 CI 失敗

- **WHEN** 某一層停止後端後，公開入口對 `GET /api/v1/health` 的回應既不是 `502` 也不是 `504`，或缺少任一安全標頭
- **THEN** CI 的容器編排驗證失敗，輸出指出該回應類別與不符的狀態碼或標頭

### Requirement: 容器編排驗證在正式層做瀏覽器檢查

容器編排驗證 SHALL 在正式層服務健康、停止後端之前，以瀏覽器對公開入口執行主規格 `security-headers`「CSP 不擋前端自己的資源」的判準；未達判準時 MUST 失敗，輸出 MUST 列出被擋的指令與位址或失敗的請求。這項檢查 MUST NOT 在 e2e 檢查中執行。

來源：issue #568 §驗收條件 3；nginx-security-headers clarification Q4、Q5、system-design D5、D6。

#### Scenario: CSP 擋下前端資源時 CI 失敗

- **WHEN** PR 在 `frontend/index.html` 加入一段內嵌 `<script>`，`frontend/nginx.conf` 不變
- **THEN** 兩層的安全標頭比對都通過，CI 的容器編排驗證在正式層的瀏覽器檢查失敗，輸出含被擋的指令（`script-src` 或 `script-src-elem`）

#### Scenario: 瀏覽器檢查不在 e2e 檢查中執行

- **WHEN** 檢視任一張 PR 的 e2e 檢查所執行的旅程清單
- **THEN** 清單中沒有 `e2e/public-entry/` 下的旅程

### Requirement: 後端測試不需要佇列服務

CI 的兩個資料庫輪 SHALL 不起 Redis 或 worker；寄信與背景工作的測試 MUST 在沒有佇列服務的情況下通過，寄信服務以對外 HTTP 客戶端那一層的替身取代。

來源：testing-agent-rules T6；backend-agent-rules B7；email-celery-worker clarification 技術預設「本機、CI、e2e 的背景工作」。

#### Scenario: 後端 job 沒有佇列服務

- **WHEN** 讀取 `.github/workflows/ci.yml` 中 `backend-sqlite` 與 `backend-postgres` 兩輪的各份與彙總 job
- **THEN** 它們的 `services` 都沒有 Redis，步驟中沒有起 worker

#### Scenario: 寄信測試在沒有佇列服務時通過

- **WHEN** 在沒有任何 Redis 在執行的環境中，分別以 SQLite 與 PostgreSQL 執行 `uv run pytest`
- **THEN** 寄信與背景工作的測試都通過，沒有因連不上佇列而被跳過

### Requirement: CI 的 Node 版本只有 .nvmrc 一個來源

repo 根目錄 SHALL 有 `.nvmrc`，內容只含一個 Node 主版本號（`26`）。CI 每個安裝 Node 的步驟 MUST 只從 `.nvmrc` 讀取版本，MUST NOT 在 CI 設定中寫死版本；全部 job 因此只使用同一個 Node 主版本，包含原本落後的 `hooks` 與 `specs` 兩個 job。每個安裝 Node 的步驟之前，其 job MUST 已取得 repo 內容，使 `.nvmrc` 讀得到。

來源：ADR-005（Node 只用於建置與開發）；ADR-008 D1；clarification Q1、Q3 與技術預設「CI 的兩個 Node 20 job」「釘版」。

#### Scenario: 所有 CI job 使用同一個 Node 主版本

- **WHEN** 讀取 CI 設定中每一個安裝 Node 的步驟
- **THEN** 每一步都以 `.nvmrc` 作為版本來源，沒有任何步驟帶有明寫的版本欄位，`hooks` 與 `specs` job 也不例外

#### Scenario: .nvmrc 是純主版本號

- **WHEN** 讀取 `.nvmrc`
- **THEN** 內容去除結尾換行後符合純數字（例：`26`），不含 `v` 前綴、小版本、`lts/*` 或萬用字元

#### Scenario: 新增 job 寫死 Node 版本時 CI 設定回歸測試失敗

- **WHEN** PR 新增一個 job，其安裝 Node 的步驟寫 `node-version: 22` 而不讀 `.nvmrc`
- **THEN** CI 的腳本測試檢查失敗，輸出指出該步驟必須只用 `.nvmrc` 作為版本來源

#### Scenario: 安裝 Node 的步驟前沒有取得 repo 內容時回歸測試失敗

- **WHEN** PR 讓某個 job 在取得 repo 內容之前就安裝 Node 並讀 `.nvmrc`
- **THEN** CI 的腳本測試檢查失敗，輸出指出該 job 與步驟

### Requirement: Node 主版本在各檔案之間一致

`frontend/Dockerfile` 建置階段映像的 Node 主版本、根目錄與 `frontend/`、`e2e/` 三份 `package.json` 的 `engines.node` 下限主版本、`scripts/git-hooks/pre-commit` 訊息中的最低主版本，MUST 與 `.nvmrc` 相同。三份 `package.json` 的 `engines.node` SHALL 存在；`engine-strict` MUST NOT 被設定。本 change MUST NOT 修改任何 `package.json` 的 `version` 欄位。

來源：clarification Q3、技術預設「一致性斷言」；AGENTS.md Hard Rule 4。

#### Scenario: 各檔案的 Node 主版本都等於 .nvmrc

- **WHEN** `.nvmrc` 為 `26`
- **THEN** `frontend/Dockerfile` 建置階段為 `node:26-alpine@sha256:…`，三份 `package.json` 的 `engines.node` 下限主版本為 26，pre-commit 的最低版本訊息寫 Node 26 或以上

#### Scenario: Dockerfile 映像主版本與 .nvmrc 不同時回歸測試失敗

- **WHEN** PR 把 `.nvmrc` 改為 `24`，但 `frontend/Dockerfile` 仍為 `node:26-alpine@sha256:…`
- **THEN** CI 的腳本測試檢查失敗，輸出指出 Dockerfile 的主版本與 `.nvmrc` 不一致

#### Scenario: engines 下限與 .nvmrc 不同時回歸測試失敗

- **WHEN** PR 讓 `e2e/package.json` 的 `engines.node` 下限為 `>=24.0.0`，而 `.nvmrc` 為 `26`
- **THEN** CI 的腳本測試檢查失敗，輸出指出 `e2e/package.json`

#### Scenario: 缺少 engines 時回歸測試失敗

- **WHEN** PR 移除 `frontend/package.json` 的 `engines`
- **THEN** CI 的腳本測試檢查失敗，輸出指出 `frontend/package.json` 缺少 `engines.node`

#### Scenario: 設了 engine-strict 時回歸測試失敗

- **WHEN** PR 在 `.npmrc` 或 `pnpm-workspace.yaml` 設定 `engine-strict`
- **THEN** CI 的腳本測試檢查失敗，輸出指出不得啟用 `engine-strict`

#### Scenario: pre-commit 訊息版本與 .nvmrc 不同時回歸測試失敗

- **WHEN** `.nvmrc` 為 `26`，pre-commit 的最低版本訊息仍寫 Node 22
- **THEN** CI 的腳本測試檢查失敗，輸出指出 pre-commit 訊息的版本與 `.nvmrc` 不一致

### Requirement: 全部 job 在目標 Node 版本下通過

升到 `.nvmrc` 指定的主版本後，`docs-site`、`frontend`、`e2e`、`compose`、`scripts-tests`、`scripts-tests-windows`、`dependency-audit`，以及在 Windows 執行的 `hooks` job SHALL 全部 completed 且 success。任一檢查在該版本失敗且無法在本 change 內修正時，整體 MUST 退回上一個仍有 corepack 的主版本（24），MUST NOT 以 `pnpm.overrides` 繞過。

來源：clarification Q6；`dependency-policy.mdx`。

#### Scenario: 升版後 CI 全綠

- **WHEN** PR 把全部 CI job 的 Node 升到 `.nvmrc` 指定的主版本
- **THEN** 上列每個 job 都 completed 且 success，`compose` job 在該版本下建置並起來（沿用既有「容器編排在相關變更時驗證」），且 `package.json` 沒有新增 `pnpm.overrides`

#### Scenario: 檢查在新版本失敗時不以 overrides 繞過

- **WHEN** 某個檢查在 `.nvmrc` 指定的主版本失敗，且只能靠新增 `pnpm.overrides` 才能通過
- **THEN** 該 PR 不得合併，改為 `.nvmrc`、Dockerfile 映像、三份 `engines` 與 pre-commit 訊息整體退回 24（上一個仍有 corepack 的主版本），並另開 issue 追蹤

### Requirement: Redis 整合測試在獨立的 backend-redis job 執行

CI SHALL 有一個獨立的 `backend-redis` job，只執行標了 `redis` 的後端測試，起 `redis:7-alpine` service container（主機埠 6380），並設 `TEST_REDIS_URL` 為 `redis://localhost:6380/2`；job 內任何測試被跳過時 MUST 讓 job 失敗。`backend-sqlite` 與 `backend-postgres` MUST 排除標了 `redis` 的測試，仍不起 Redis 或 worker。

來源：clarification Q12；testing-agent-rules T4；ADR-004 D7；登入失敗鎖定的原子計數只有真的 Redis 驗得到（`login-lockout` 「同時送出多筆不能多試」）。

#### Scenario: backend-redis 起 Redis 並指向 6380

- **WHEN** 讀取 `.github/workflows/ci.yml` 的 `backend-redis` job
- **THEN** `services` 有 `redis:7-alpine`，埠對應為主機 6380 到容器 6379，並有 `redis-cli ping` 健康檢查；執行 pytest 的步驟環境變數 `TEST_REDIS_URL` 為 `redis://localhost:6380/2`

#### Scenario: backend-redis 只跑 redis 標記的測試

- **WHEN** 讀取 `backend-redis` 執行 pytest 的步驟
- **THEN** 指令以 `-m redis` 只選 `redis` 標記的測試，產生自己的 JUnit 報告與覆蓋率資料檔

#### Scenario: backend-redis 有測試被跳過就失敗

- **WHEN** `backend-redis` 的 pytest 完成後，JUnit 報告中有任何一個被跳過的測試
- **THEN** 緊接的跳過檢查步驟以非 0 結束，整個 job 失敗

#### Scenario: Redis 連不上時 redis 測試失敗而不是跳過

- **WHEN** 設了 `TEST_REDIS_URL` 但該位址沒有 Redis 在執行，執行 `redis` 標記的測試
- **THEN** 這些測試失敗，不是被跳過

#### Scenario: 兩個資料庫輪排除 redis 測試

- **WHEN** 讀取 `backend-sqlite` 與 `backend-postgres` 各份執行 pytest 的步驟
- **THEN** 它們的指令都排除 `redis` 標記的測試，`services` 都沒有 Redis，且 `backend-postgres` 各份的「Fail on skipped tests」仍在，不因排除而出現被跳過的測試

### Requirement: 後端測試 job 同條件執行並併入覆蓋率

兩個資料庫輪的八份與 `backend-redis` SHALL 使用相同的執行條件：workflow 沒有被取消，且 `changes` 的 `backend` 輸出為 `true` 或 `changes` 沒有成功。彙總的 `backend-sqlite` 與 `backend-postgres` SHALL 使用同樣的 `changes` 條件，但以 `always()` 取代「沒有被取消」：略過的檢查會被當成通過，所以任一份失敗或被取消、或整個 workflow 被取消時，彙總 MUST 照樣執行並失敗。`backend` 群組 MUST 涵蓋後端測試與其工具讀到的每個檔案。PostgreSQL 的六份與 `backend-redis` 各自上傳覆蓋率資料，SQLite 各份 MUST NOT 統計或上傳。`coverage` job SHALL 在 `frontend` 成功後執行：三個後端檢查都成功時合併七個後端覆蓋率檔，缺任何一個 MUST 失敗；三個都因 `backend` 為 `false` 而被略過時，後端不重新量測、沿用基準值。`coverage` 的 job 層級條件 MUST NOT 依後端檢查的結果過濾，只在 workflow 被取消時不啟動；其他結果組合下 `coverage` MUST 失敗。

來源：clarification Q12；testing-agent-rules T4、T10；agent-hook-contract §H7；ADR-003 D1；ADR-004 D7；Issue #1039 第 2 項。

#### Scenario: 各份與 backend-redis 的條件相同

- **WHEN** 讀取 `backend-redis`、`backend-sqlite` 各份與 `backend-postgres` 各份的 job 層級條件
- **THEN** 條件都是 `!cancelled()`，且 `changes` 的 `backend` 輸出為 `true` 或 `changes` 沒有成功

#### Scenario: 彙總 job 不因上游失敗或取消而略過

- **WHEN** 讀取彙總的 `backend-sqlite` 與 `backend-postgres` 的 job 層級條件
- **THEN** 條件是 `always()`，且 `changes` 的 `backend` 輸出為 `true` 或 `changes` 沒有成功；只有 `changes` 成功且 `backend` 為 `false` 時才會略過

#### Scenario: 覆蓋率合併包含 backend-redis

- **WHEN** pull request 修改 `backend/` 下的檔案，三個後端檢查都成功
- **THEN** `coverage` 下載 `backend-redis` 的覆蓋率資料並與 PostgreSQL 的六份一起合併；`backend-redis` 失敗時 `coverage` 也失敗

#### Scenario: 只改前端時不跑後端測試

- **WHEN** pull request 只修改 `frontend/src/` 下語系檔以外的檔案
- **THEN** 後端的八份、`backend-redis` 與兩個彙總 job 都被略過，`frontend` 與 `e2e` 執行，`coverage` 以 `--skip-backend` 執行：輸出註明後端未重新量測並沿用基準值，前端與關鍵路徑的前端一層照常比對，PR 基準不得低於 base 分支基準的比較照常涵蓋全部欄位

#### Scenario: 改語系檔時跑後端測試

- **WHEN** pull request 只修改 `frontend/src/lib/i18n/locales/` 下的檔案
- **THEN** `changes` 的 `backend` 輸出為 `true`，三個後端檢查都執行，`coverage` 合併七個後端覆蓋率檔

#### Scenario: 後端檢查結果不一致時 coverage 不通過

- **WHEN** 三個後端檢查中只有一個被略過，或三個都被略過但 `changes` 的 `backend` 輸出不是 `false`
- **THEN** `coverage` 執行並失敗，不會被標為 skipped

#### Scenario: workflow 被取消時 coverage 不啟動

- **WHEN** 同一張 PR 有新的 push，舊的 workflow 執行被取消
- **THEN** `coverage` 不啟動；三個後端檢查回報失敗或 cancelled，不是成功也不是略過，合併仍被必要檢查擋下

#### Scenario: 單一後端檢查以 cancelled 結束而 workflow 繼續

- **WHEN** workflow 沒有被取消，三個後端檢查中有一個以 cancelled 結束
- **THEN** `coverage` 執行並失敗，不會被標為 skipped

### Requirement: 前後端檢查依變更路徑決定是否執行

CI SHALL 在每一張 pull request 執行 `commit-messages`、`format`、`specs`、`semgrep`、`dependency-audit`、`changes`、`scenario-coverage`，這些 job MUST NOT 帶 job 層級的條件。其餘 job SHALL 依 `changes` job 由 `scripts/ci-changed-paths.mjs` 路徑表算出的輸出，以 job 層級的 `if` 決定是否執行，MUST NOT 使用 workflow 層級的 `paths` 篩選。改到全域觸發路徑、base 算不出差異，或 `changes` 沒有成功時，條件 job MUST 全部執行。

來源：ADR-003 D1；agent-hook-contract §H7；testing-agent-rules T9；Issue #823；Issue #1039 第 2 項。

#### Scenario: 只改文件的 PR 略過前後端檢查

- **WHEN** 開一張只修改 `docs/` 下檔案的 pull request
- **THEN** `changes` 的 `backend`、`frontend`、`e2e` 輸出都是 `false`，後端的八份、`backend-redis` 與兩個彙總 job、`frontend`、`e2e` 與 `coverage` 被標為 skipped，每次都跑的 job 照常執行

#### Scenario: 改到全域觸發路徑時全部執行

- **WHEN** pull request 修改 `.github/workflows/ci.yml`、lockfile、任一份覆蓋率基準、`.nvmrc` 或 `scripts/ci-changed-paths.mjs`
- **THEN** `changes` 的每個輸出都是 `true`，所有條件 job 都執行

#### Scenario: changes 失敗時條件 job 照樣執行

- **WHEN** `changes` job 沒有成功
- **THEN** 每個條件 job 的 `if` 仍成立而執行，不會因此被標為 skipped

### Requirement: 後端測試的輸入已通過時不重跑

`backend-redis` 與 `backend-sqlite`、`backend-postgres` 兩輪的每一份 SHALL 各自以合併後內容裡後端測試的全部輸入、workflow、工具版本與服務映像算出雜湊，並以 job 名稱加雜湊查詢通過紀錄。紀錄 MUST 只在該 job 的檢查全部通過後寫入，並存下該 job 交出的檔案：PostgreSQL 各份與 `backend-redis` 的覆蓋率檔，以及兩個資料庫輪的 JUnit 報告。一份的紀錄 MUST NOT 被另一份或拆份前的 job 使用。命中時 job SHALL 略過檢查步驟、上傳紀錄裡的檔案並以成功結束；`backend-sqlite` 與 `backend-postgres` 的比對照常執行。fork 的 PR MUST NOT 讀取或寫入紀錄。

來源：testing-agent-rules T10；agent-hook-contract §H7；ADR-003 D1；Issue #1039 第 3 項；Issue #1168。

#### Scenario: 只有部分的份命中紀錄

- **WHEN** 同一張 PR 前一次執行中 PostgreSQL 的第 2 份失敗、其餘五份通過，同樣輸入再執行一次
- **THEN** 那五份命中而不重跑，第 2 份執行自己的全部檢查；`backend-postgres` 以紀錄裡的五份報告加上這次的一份比對全部測試

#### Scenario: 同樣輸入已通過時不重跑

- **WHEN** 同一張同 repo 的 PR 再次執行，後端 job 的輸入雜湊與先前一次全部通過的執行相同
- **THEN** 該 job 略過自己的檢查步驟，上傳紀錄裡的檔案並以成功結束；`coverage` 仍合併七個實測的後端覆蓋率檔，不以 `--skip-backend` 執行

#### Scenario: 沒有紀錄時照常全跑

- **WHEN** 後端 job 的輸入雜湊沒有通過紀錄
- **THEN** 該 job 執行自己的全部檢查，`backend-postgres` 的各份與 `backend-redis` 在有 skipped 的測試時失敗；只有全部通過時才寫入紀錄

#### Scenario: 失敗的執行不留下紀錄

- **WHEN** 後端 job 的任一檢查步驟失敗
- **THEN** 不寫入通過紀錄，同樣輸入的下一次執行仍跑全部檢查

#### Scenario: fork 的 PR 每次全跑

- **WHEN** pull request 來自 fork
- **THEN** 兩個資料庫輪的八份與 `backend-redis` 都不讀取也不寫入通過紀錄，每次執行全部檢查

### Requirement: 兩個資料庫輪平行執行後端測試

CI 的 `backend-sqlite` 與 `backend-postgres` 的每一份 SHALL 以多個行程平行執行後端測試，行程數 SHALL 依 runner 的 CPU 數決定；平行執行選到的測試 MUST 與單一行程執行相同（仍排除 `redis` 與 `lint` 標記的測試）。`backend-redis` SHALL 維持單一行程。本機 `check` 的 SQLite、PostgreSQL 兩輪 MUST 使用與這兩輪相同的指令，只有兩處不同：CI 多一個指定該份測試檔的參數；CI 的 SQLite 輪不帶統計覆蓋率的參數，本機帶。

來源：issue #938 §任務項目第 1 條；#936 調查結論 §方案比較 A 與維護者裁定（2026-12-04）；testing-agent-rules T4、T9；backend-agent-rules B7；issue #1049 工作項 2（clarification Q2、Q3）；本 change design D2、Migration Plan 第 3 點。

#### Scenario: 兩個資料庫輪依 CPU 數決定行程數

- **WHEN** 讀取 `.github/workflows/ci.yml` 中 `backend-sqlite` 與 `backend-postgres` 執行 pytest 的步驟
- **THEN** 兩者的指令都帶 `-n auto`，並仍帶 `-m "not redis and not lint"` 與各自的 `--junitxml` 路徑；只有 `backend-postgres` 帶 `--cov=app --cov-branch`

#### Scenario: backend-redis 不平行執行

- **WHEN** 讀取 `backend-redis` 執行 pytest 的步驟
- **THEN** 指令沒有 `-n` 參數並以 `-p no:xdist` 停用平行外掛，仍以 `-m redis` 只選 `redis` 標記的測試；`backend-redis` 的 workflow、job 與步驟都不設 `PYTEST_ADDOPTS`

#### Scenario: check 的 Redis 輪不受呼叫者的 PYTEST_ADDOPTS 影響

- **WHEN** 呼叫 `pnpm run check` 的 shell 設了 `PYTEST_ADDOPTS="-n auto"` 與 `TEST_REDIS_URL`
- **THEN** Redis 輪的 pytest 拿不到這個 `PYTEST_ADDOPTS`，指令帶 `-p no:xdist`，以單一行程執行

#### Scenario: 平行與單一行程選到相同的測試

- **WHEN** 在同一個 commit 以 SQLite 那一輪的選擇分別以平行與單一行程各執行一次
- **THEN** 兩份 JUnit 報告的測試案例名稱集合相同，被跳過的測試名稱集合也相同

#### Scenario: check 的兩輪與 CI 指令相同

- **WHEN** 比對 `pnpm run check` 的 SQLite、PostgreSQL 兩輪 pytest 指令與 `backend-sqlite`、`backend-postgres` 的 pytest 步驟
- **THEN** CI 的指令等於本機的指令加上 `@test-results/part-files.txt`，`backend-sqlite` 另外少了 `--cov=app --cov-branch`，其餘逐字相同，都含 `-n auto`

### Requirement: 平行執行時每個行程的測試資料庫互不共用

平行執行且設了 `TEST_DATABASE_URL` 時，每個行程 SHALL 使用以該 URL 的資料庫名加上行程代號命名的資料庫，並在整個行程期間持有以該名稱為鍵的 advisory lock；持鎖後建立資料庫、在註解寫上本測試套件的標記，結束時刪除後才釋放鎖。取不到鎖，或同名資料庫沒有標記時，該行程 MUST 失敗並說明原因，MUST NOT 刪除或建立資料庫；帶標記且無人持鎖的同名資料庫 SHALL 刪除重建。測試 MUST NOT 在其他資料庫建立、修改或刪除物件；無法建立時 MUST 失敗，MUST NOT 以跳過代替。未平行執行時 SHALL 直接使用 `TEST_DATABASE_URL` 的資料庫。SQLite 那一輪每個測試 SHALL 使用自己暫存目錄下的資料庫檔。

來源：issue #938 §任務項目第 2 條；testing-agent-rules T4、T5（共用同一個 test DB 的測試同時只跑一個行程、不清掉別人的資料）；backend-agent-rules B7。

#### Scenario: 每個行程連到自己的資料庫

- **WHEN** `TEST_DATABASE_URL` 的資料庫名為 `postgres`，以 4 個行程平行執行 PostgreSQL 那一輪
- **THEN** 行程 `gw0` 到 `gw3` 的測試分別連到 `postgres_gw0` 到 `postgres_gw3`，沒有兩個行程連到同一個資料庫

#### Scenario: 一輪結束後不留下行程資料庫

- **WHEN** PostgreSQL 那一輪平行執行完畢（不論測試通過或失敗）
- **THEN** 伺服器上沒有任何 `postgres_gw` 開頭的資料庫，`postgres` 資料庫的資料表清單（包含有無 `alembic_version`）與這一輪開始前相同

#### Scenario: 上次中斷留下的同名資料庫被重建

- **WHEN** 伺服器上已有一個帶著本測試套件標記與一張資料表 `leftover` 的 `postgres_gw0`（上次執行被中斷留下），沒有任何一輪持有它的鎖，再平行執行 PostgreSQL 那一輪
- **THEN** 行程 `gw0` 的測試在重新建立的 `postgres_gw0` 上執行，執行期間該資料庫沒有 `leftover` 資料表，這一輪通過

#### Scenario: 沒有標記的同名資料庫不被刪除

- **WHEN** 伺服器上已有一個沒有本測試套件標記的 `postgres_gw0`，其中有一張資料表與三筆資料，平行執行 PostgreSQL 那一輪
- **THEN** 行程 `gw0` 的測試全部失敗，輸出指出 `postgres_gw0` 沒有標記；這一輪結束後 `postgres_gw0` 仍存在，資料表與三筆資料都沒有改變

#### Scenario: 同名資料庫正被另一輪持有時失敗而不動它

- **WHEN** 同一台伺服器上另一輪測試的行程 `gw0` 正持有 `postgres_gw0` 的鎖（即使它此刻沒有連到 `postgres_gw0`），平行執行 PostgreSQL 那一輪
- **THEN** 這一輪的行程 `gw0` 測試全部失敗，輸出指出另一輪正在使用 `postgres_gw0`；`postgres_gw0` 沒有被刪除或重建，另一輪照常通過

#### Scenario: 不動其他資料庫

- **WHEN** 伺服器上另有一個資料庫 `other_db`，其中有一張資料表與三筆資料，平行執行 PostgreSQL 那一輪
- **THEN** 這一輪結束後 `other_db` 仍存在，資料表結構與三筆資料都沒有改變

#### Scenario: 帳號不能建立資料庫時失敗而不是跳過

- **WHEN** `TEST_DATABASE_URL` 的帳號沒有建立資料庫的權限，平行執行 PostgreSQL 那一輪
- **THEN** 指令以非 0 結束，輸出指出無法建立的資料庫名與權限不足；JUnit 報告沒有任何被跳過的測試

#### Scenario: 資料庫名稱超過長度上限時失敗

- **WHEN** `TEST_DATABASE_URL` 的資料庫名長到加上行程代號後超過 PostgreSQL 識別字的 63 位元組上限，平行執行 PostgreSQL 那一輪
- **THEN** 指令以非 0 結束，輸出指出名稱過長與該資料庫名，沒有建立任何資料庫

#### Scenario: 未平行執行時沿用原資料庫

- **WHEN** 設了 `TEST_DATABASE_URL`（資料庫名 `postgres`），不帶平行參數執行後端測試
- **THEN** 測試連到 `postgres` 資料庫本身，伺服器上沒有建立任何 `postgres_gw` 開頭的資料庫

#### Scenario: SQLite 那一輪每個測試使用自己的檔案

- **WHEN** 平行執行 SQLite 那一輪
- **THEN** 每個測試的 SQLite 資料庫檔位於該測試自己的暫存目錄下，沒有兩個測試開啟同一個資料庫檔

### Requirement: 平行執行下測試報告與覆蓋率照常產出

平行執行時，兩個資料庫輪的每一份 SHALL 各產生一份涵蓋所有行程結果的 JUnit 報告，PostgreSQL 輪的每一份另產生一份覆蓋率資料檔，以帶份數的 artifact 名稱上傳，互不覆蓋；跳過檢查 SHALL 照舊（PostgreSQL 輪任何 skipped 即失敗、SQLite 輪的每一份在 job 摘要回報數字）；最慢 30 個階段的清單 SHALL 照舊印在 job log。`coverage` job 合併後的後端覆蓋率 MUST 與同一個 commit 單一行程執行的結果相差不超過基準檔的容許誤差。

來源：issue #938 §任務項目第 4 條；testing-agent-rules T10、T11；主規格本檔「後端測試在兩種資料庫各跑一輪」「覆蓋率的量測範圍」。

#### Scenario: JUnit 報告涵蓋所有行程

- **WHEN** `backend-postgres` 的第 2 份平行執行完畢
- **THEN** 該份的 `backend/test-results/junit-postgres.xml` 只有一份，其中的測試案例數等於該份選到的測試檔收集到的測試數，並以 `junit-backend-postgres-2` 上傳

#### Scenario: 平行執行下 PostgreSQL 輪有跳過仍讓 job 失敗

- **WHEN** 平行執行的 PostgreSQL 那一輪中，任一行程有一個測試被跳過（其餘全部通過）
- **THEN** 「Fail on skipped tests」步驟以非 0 結束並列出該測試名，該份與 `backend-postgres` 都失敗

#### Scenario: 平行執行下 SQLite 輪回報跳過數

- **WHEN** 平行執行的 SQLite 那一輪全部通過
- **THEN** 每一份的 job 摘要寫出該份被跳過的測試數，合計等於同一個 commit 單一行程執行時的跳過數

#### Scenario: PostgreSQL 的每一份只上傳一份覆蓋率資料檔

- **WHEN** `backend-postgres` 的第 1 份平行執行完畢
- **THEN** `backend/.coverage.postgres.1` 存在並以 `coverage-backend-postgres-1` 上傳，`coverage` job 的合併步驟指名七個檔並成功；`backend-sqlite` 各份沒有上傳覆蓋率資料檔

#### Scenario: 平行與單一行程的後端覆蓋率一致

- **WHEN** 在同一個 commit 以平行與單一行程各跑一次 PostgreSQL 輪與 `backend-redis`，各自合併後端覆蓋率
- **THEN** 兩個合併後的後端百分比相差不超過 `coverage-baseline.json` 的容許誤差

#### Scenario: 慢測試清單照常印出

- **WHEN** 檢視 `backend-sqlite` 或 `backend-postgres` 任一份的測試步驟 log
- **THEN** log 有最慢階段的清單，列出 30 筆

### Requirement: 測試結果不受行程數與分配順序影響

後端測試 SHALL 在任何行程數與測試分配下都得到相同結果；平行下不穩的測試 MUST 修測試本身的隔離，MUST NOT 以失敗重跑、把測試排除在平行之外或固定分配到同一個行程來掩蓋。單一用途的 `lint` 與 `redis` 標記不屬於這種掩蓋：它們依檢查的性質（讀原始碼的架構檢查、共用同一個 Redis DB index 的整合測試）把測試分到自己的步驟，並在該步驟以 `-p no:xdist` 單一行程執行，不是因為測試在平行下不穩而排除。

來源：issue #938 §任務項目第 3 條；testing-agent-rules T5、T11（不得為了讓 CI 變綠而關規則或加 skip）；issue #1049 工作項 2（clarification Q2、Q3）；本 change design D2、Migration Plan 第 3 點；主規格本檔「Redis 整合測試在獨立的 backend-redis job 執行」。

#### Scenario: 不同行程數結果相同

- **WHEN** 在同一個 commit 對 SQLite 與 PostgreSQL 兩輪各以 2 個行程、4 個行程與依 CPU 數決定的行程數執行
- **THEN** 每一次都全部通過，測試數與跳過數都與單一行程執行相同

#### Scenario: 不以重跑或排除平行掩蓋不穩

- **WHEN** 讀取 `backend/pyproject.toml`、`backend/tests/` 與 `.github/workflows/ci.yml`
- **THEN** 沒有失敗重跑的設定或套件，沒有把測試固定到單一行程或排除在平行執行之外的標記
- **AND** 單一用途的 `lint` 標記（`backend-sqlite` 後端架構 lint 那一步以 `-m lint -p no:xdist` 執行）與 `redis` 標記（`backend-redis` 以 `-m redis -p no:xdist` 執行）不算這種標記；除了這兩個，`backend/pyproject.toml` 的 `markers` 沒有其他會讓測試在單一行程執行的標記

### Requirement: 後端架構 lint 在 CI 以獨立步驟執行一次

架構靜態檢查（以讀原始碼判定的檢查與它們的違規樣本測試）SHALL 放在 `backend/tests/lint/`，該目錄的每個測試 SHALL 自動帶 `lint` 標記。`backend-sqlite` 的第一份 SHALL 在匯入契約檢查之後，以單一行程只執行 `lint` 標記的測試一次，受與其他檢查相同的通過紀錄控制；任一測試失敗 MUST 讓 job 失敗。`backend-postgres` 與 `backend-redis` MUST NOT 執行它們。本機 `check` MUST 有逐字相同的一步。

來源：testing-agent-rules T1、T3、T9；backend-agent-rules B16；agent-rules R8；issue #1049 工作項 2（clarification Q2、Q3）。

#### Scenario: 架構檢查有違規時 lint 步驟失敗

- **WHEN** PR 讓帳號模組的某個 service 直接設定帳號欄位，其餘程式都符合規則
- **THEN** `backend-sqlite` 的後端架構 lint 那一步失敗，輸出含該違規與 `AccountWriteGate.enter`；兩個資料庫的測試輪不會因此失敗

#### Scenario: lint 步驟的位置與執行條件

- **WHEN** 讀取 `.github/workflows/ci.yml` 中 `backend-sqlite` 的各份
- **THEN** 後端架構 lint 那一步只在第一份執行，緊接在匯入契約檢查之後、SQLite 測試之前，指令只選 `lint` 標記的測試、停用平行外掛、不帶覆蓋率參數，條件與 lint、型別檢查等步驟相同（通過紀錄命中時略過）
- **AND** `backend-postgres` 與 `backend-redis` 沒有執行 `lint` 標記測試的步驟

#### Scenario: lint 目錄的測試自動帶標記

- **WHEN** 在 `backend/tests/lint/` 新增一個沒有寫任何標記的測試檔
- **THEN** 以 `lint` 標記選測試時會收集到它，以兩個資料庫輪的選擇收集時不會收集到它

#### Scenario: 帳號入口的架構檢查都在 lint 步驟執行

- **WHEN** 在同一個 commit 以後端架構 lint 那一步的指令執行
- **THEN** 收集到的測試恰好是 `backend/tests/lint/` 底下全部的測試：從 `backend/tests/unit/` 搬來的帳號寫入入口三個架構檢查測試檔，加上從其中一檔拆出、只放撤銷方法檢查樣本的第四個測試檔，全部通過
- **AND** `backend/tests/unit/` 底下不再有這三個檔，也不再有它們的反例樣本目錄
- **AND** 搬移本身不增減測試：收集數等於搬移之前這三個檔的測試數，加上本 change 為撤銷方法新增的檢查樣本數（不論樣本放在原檔或拆出的第四個檔）

#### Scenario: 本機 check 與 CI 的 lint 指令逐字相同

- **WHEN** 比對 `pnpm run check` 的後端架構 lint 那一步與 `backend-sqlite` 的同名步驟
- **THEN** 兩邊的指令與參數逐字相同

### Requirement: 容器編排驗證比對資料集的部署設定

容器編排驗證 SHALL 在起任何服務之前確認：正式層缺 `DATASET_DIGEST_KEY` 時編排工具拒絕解析；兩層都只有 `backend` 拿得到它；兩層都沒有任何服務帶 `DATASET_SOURCE_STAND_IN_ENABLED`；正式層的 `db` 以精簡的紀錄設定啟動。不符時 MUST 失敗並指出是哪一層、哪一項。

來源：ADR-008 D11；主規格 `container-runtime`、`runtime-config`。

#### Scenario: 資料集的部署設定錯誤時 CI 失敗

- **WHEN** PR 分別替正式層的 `DATASET_DIGEST_KEY` 加上預設值、把它傳給 `worker`、拿掉 `db` 的 `log_error_verbosity=terse`
- **THEN** 三次的容器編排驗證都在起任何服務之前失敗，輸出指出是哪一項

#### Scenario: 展開正式層時提供摘要密鑰

- **WHEN** CI 以 `.env.example` 起正式層
- **THEN** 使用當次產生的測試值，紀錄裡沒有它；repo 裡沒有可用的值

### Requirement: 認證、授權與答案隔離的關鍵路徑分支覆蓋率門檻

CI SHALL 依 repo 根的關鍵路徑清單，分別加總「認證」「授權與權限檢查」與「答案隔離」三項在後端與前端的分支覆蓋率，任一項任一層低於 90% MUST 失敗並印出項目、層、門檻與實測值（小數點後一位）。清單列到的檔案不存在或不在覆蓋率報告裡 MUST 失敗並點名該檔。讀取受保護內容、公開欄位的內容、整欄的紀錄或作答內容的後端檔案沒有列在「答案隔離」時，檢查 MUST 失敗並點名該檔。清單只含這三項，不得有評分與 IAA 計算的空項目。

來源：testing-agent-rules T10；ADR-007 D2；Issue #719 §驗收條件；login-auth-guard 決定表 sa-13；`system-design.md` §維護者的決定 覆蓋率門檻的後端路徑清單；Issue #111 §2b、Issue #1279 §驗收條件；annotation-workspace-open `system-design.md` §答案隔離的覆蓋率門檻；annotation-answering `system-design.md` §測試。

#### Scenario: 認證項低於門檻時 CI 失敗

- **WHEN** 認證項的後端檔案分支合計 200 個、覆蓋 178 個（89.0%）
- **THEN** CI 的覆蓋率 job 失敗，輸出含「authentication」「backend」「90.0」「89.0」

#### Scenario: 答案隔離低於門檻時 CI 失敗

- **WHEN** 答案隔離項的前端檔案分支合計 100 個、覆蓋 89 個，其他都達標
- **THEN** CI 的覆蓋率 job 失敗，輸出含「answer-isolation」「frontend」「90.0」「89.0」

#### Scenario: 門檻看每一項的合計，不看單一檔案

- **WHEN** 答案隔離項的一個後端檔案因為有只在 SQLite 走到的分支而低於 90%，該項的分支合計不低於 90%
- **THEN** 關鍵路徑檢查成功；後端的數字取自 PostgreSQL 輪與 `backend-redis` 合併的資料

#### Scenario: 三項都達標時通過

- **WHEN** 三項在兩層的分支覆蓋率都不低於 90.0%
- **THEN** 關鍵路徑檢查成功

#### Scenario: 清單列到不存在的檔案時失敗

- **WHEN** 關鍵路徑清單列了 `backend/app/core/no_such.py`
- **THEN** 檢查失敗，輸出點名 `backend/app/core/no_such.py`

#### Scenario: 漏列讀內容的檔案時失敗

- **WHEN** 新增一個讀取公開欄位內容的後端檔案，沒有加進「答案隔離」；另一次是讀取整欄紀錄的檔案
- **THEN** 兩次後端的架構檢查都失敗，輸出點名那個檔案

#### Scenario: 清單只有三項

- **WHEN** 讀取關鍵路徑清單
- **THEN** 清單恰好有「認證」「授權與權限檢查」「答案隔離」三項，沒有評分或 IAA 計算的項目
