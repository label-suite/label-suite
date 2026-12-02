# Proposal

## Why

後端既有業務測試集中在 unit 與 integration 的層級根目錄，開發者難以按模組找到並單獨執行對應測試。測試規則 T1 已定義落點，本次將既有檔案歸位並同步依賴其路徑的引用。

## What Changes

- 依逐檔搬移矩陣，將 `account`、`admin`、`health` 測試放入各自測試層下的模組目錄。共用基礎設施及跨模組組裝測試留在層級根目錄。
- 依 T1 收斂模組專用 fixture 的作用範圍，保留共用 harness 與 fixture 的取用方式，校正受搬移影響的匯入、資源解析及現行路徑引用。
- 比對搬移前後的 pytest 案例、marker 和 Scenario ID 追溯，按模組驗證收集與執行，並確認 Semgrep 仍涵蓋巢狀 integration 測試。
- 保留本機檢查及 SQLite、PostgreSQL、Redis 三項 CI 的驗證證據，讓審查者能逐項核對搬移結果。

## Capabilities

### New Capabilities

### Modified Capabilities

本次以 `.openspec.yaml` 的 `skip_specs: true` 省略規格差異。搬移套用既有 T1，`test-boundary-checks` 已涵蓋 integration 下任一深度，`scenario-coverage` 已以 unit 和 integration 根目錄為範圍。逐檔比對確認現行 OpenSpec 主規格所點名的測試均留在原位，相關要求仍可依原條件驗證。

## Impact

異動範圍為 `backend/tests/` 的模組測試及支援檔案，以及現行文件中實際指到搬移檔案的引用。測試執行範圍與驗收語意維持一致，既有 CI 及掃描機制沿用現行設定。

## 需求來源

- [#887](https://github.com/label-suite/label-suite/issues/887) §目的、§工作項目。[#885](https://github.com/label-suite/label-suite/issues/885) 定義的模組與層級位置已納入 `testing-agent-rules.mdx` T1。
- PRD §範圍內、§模組地圖界定對應業務模組。`testing-agent-rules.mdx` T1、T3、T4、T5、T9、ADR-007 D1 與 `backend-agent-rules.mdx` B7 界定測試分工、追溯及驗證方式。
- `test-boundary-checks`「檢查範圍涵蓋 integration 與 harness 組裝檔」及 `scenario-coverage`「測試以 Scenario ID 前綴標出涵蓋的驗收標準」。搬移清單與驗證方式見 `system-design.md`，待決問題見 `system-analysis.md` §待決問題（無）。
