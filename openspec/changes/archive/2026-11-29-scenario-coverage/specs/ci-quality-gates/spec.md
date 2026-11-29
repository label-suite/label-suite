## MODIFIED Requirements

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
