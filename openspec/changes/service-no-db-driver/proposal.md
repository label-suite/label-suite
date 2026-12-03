# 服務層不得直接依賴資料庫驅動

## Why

目前帳號個人資料 service 直接匯入 `sqlite3` 以判斷寫入衝突，使業務層知道特定資料庫驅動的例外細節，也沒有機械檢查阻止其他 service 重複這種依賴。這次變更把驅動辨識收斂到共用資料庫基礎建設，並以 import 契約守住模組邊界。

## What Changes

- 共用資料庫層提供公開且完整型別的寫入衝突判斷介面，維持 SQLite 與 PostgreSQL 現有判斷行為。
- `app.modules` 全層禁止直接匯入專案已安裝且 import-linter 可解析的資料庫驅動，間接經 `app.core` 使用不算違規。
- 新增違規樣本與共用函式單元測試，證明 import 契約與衝突判斷行為。
- 更新後端規則、後端開發角色指引與基礎建設常駐文件，記錄 service 與驅動的邊界及其 CI 檢查方式。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `backend-code-boundaries`：增加業務模組不得直接匯入資料庫驅動，以及違規樣本必須證明契約有效的可測邊界。

## Impact

- 程式：`backend/app/core/db.py`、`backend/app/modules/account/service/profile.py`
- 測試與契約：`backend/tests/unit/`、`backend/pyproject.toml`
- 開發規則與角色：`docs/development/rules/backend-agent-rules.mdx`、`.claude/agents/backend-developer.md`
- 常駐架構文件：`docs/diagrams/architecture/backend-modules.mdx`
- 公開 API、資料表與套件版本不變。

需求來源：[#922](https://github.com/label-suite/label-suite/issues/922)、backend-agent-rules B1、ADR-003 D3。
