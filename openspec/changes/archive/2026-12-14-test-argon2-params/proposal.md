# Proposal

## Why

後端測試用的是正式強度的 argon2id（約 36 毫秒雜湊、29 毫秒驗證，記憶體 64 MiB），帳號整合測試約有 76 次雜湊與 385 次驗證，合計約佔整合測試時間的 23%（issue #936 量測，項目 4）。CI 的 `backend-sqlite`、`backend-postgres`、`backend-redis` 三個 job 都為此付出固定成本。維護者於 2026-12-12 在 issue #1039 第 4 項裁定做方案 B：測試改用低強度參數，正式預設不變。

## What Changes

- 密碼雜湊提供一個只在程式內明確呼叫的參數覆寫入口；沒有呼叫時維持函式庫預設（argon2id、RFC 9106 低記憶體 profile：`t=3`、`m=65536`、`p=4`），正式環境不會呼叫它。
- 後端測試的共用 harness（`backend/tests/conftest.py`）在整個測試行程開始時套用低成本參數，結束時還原；單元、整合、兩輪資料庫與 `backend-redis` 共用同一個 conftest，因此都適用。
- 新增測試證明：正式預設參數沒變、環境變數與設定檔改不了參數、`app/` 底下只有密碼雜湊模組自己引用覆寫入口、低成本參數與正式參數產生的雜湊彼此都驗得過。
- 實作完成後在本機量測整合測試套件改動前後的執行時間，寫進 PR 本文。
- **無 BREAKING**：不改 API、資料表、設定項、依賴；既有資料庫裡的雜湊不受影響。

## Capabilities

### New Capabilities

- `password-hashing`：密碼雜湊的強度參數：正式環境固定為函式庫預設、參數不能由環境或設定檔改變、不同參數產生的雜湊彼此可驗證，以及後端測試行程使用低成本參數。`openspec/specs/` 目前沒有任何 capability 描述密碼雜湊（`account-login`、`account-password-change` 只描述流程，不談雜湊強度），也沒有描述「後端測試的行程設定」的 capability（`test-boundary-checks` 只管替身邊界檢查、`ci-quality-gates` 只管 CI 的檢查與 job），所以新增而不併入近似名稱。

### Modified Capabilities

無。

## Impact

- 程式：`backend/app/core/passwords.py`（新增覆寫入口，預設行為不變）、`backend/tests/conftest.py`（行程層 fixture）。
- 測試：`backend/tests/unit/test_passwords.py` 擴充；新增檢查 `app/` 內沒有其他模組引用覆寫入口的測試。
- 文件：`docs/diagrams/architecture/backend-modules.mdx` 的 `passwords.py` 一列與決策紀錄。`testing-agent-rules.mdx` 與 ADR 沒有描述測試用的 argon2 參數，不改。
- 不影響：API、`openapi.json`、前端、資料庫與 migration、CI workflow、依賴。
- 依賴關係：`tests/` 的 `monkeypatch` 邊界檢查（`test-boundary-checks`）不得因這個 change 而新增違規；harness 與 production 組裝一致的檢查（`backend/tests/` 的組裝比對）要仍然通過。

## 引用來源

- issue #1039 第 4 項、issue #936 項目 4 與方案 B 列（維護者 2026-12-12 裁定）。
- ADR-004（認證與安全）密碼採 argon2id；`docs/development/rules/security-agent-rules.mdx` A04 列；`docs/development/rules/testing-agent-rules.mdx` T4、T6（測試不得替換本專案模組）。
- 無 `docs/specs/` 業務規格可追溯（技術 change，依 spec-migration D4）。
- 待決問題：無（參數數值與注入方式見 design.md「待維護者確認」）。
