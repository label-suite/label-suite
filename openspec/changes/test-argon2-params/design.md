## Context

後端測試用的 argon2id 是正式強度（`t=3`、`m=65536`、`p=4`），整合測試每個帳號相關案例都要雜湊或驗證幾次，約佔整合測試時間的 23%（issue #936 項目 4）。`backend/app/core/passwords.py` 的 `_argon2()` 以 `functools.cache` 建一個共用的 `Argon2Hasher()`（函式庫預設），`_dummy_hash()` 也快取，`PasswordHasher` 沒有狀態、沒有參數。各 service 的建構子都以 `hasher or PasswordHasher()` 自建（`login.py`、`registration.py`、`password_change.py`、`password_link.py`、`seeder.py`、`reauth_limit.py` 的 `state` 組裝），`Settings` 與 `create_app` 都沒有流到這一層。

維護者 2026-12-12 在 issue #1039 第 4 項裁定方案 B：測試設定改用低強度參數、正式預設不變。本 change 沒有 system-design、ui-design、api-contract（技術 change，無 API 與畫面異動），決策直接對應 issue #936 方案 B 列與風險欄。

## Goals / Non-Goals

**Goals:**

- 後端所有測試行程（unit、integration、SQLite 與 PostgreSQL 兩輪、`backend-redis`）以低成本參數雜湊與驗證。
- 正式環境的預設參數不變，且有測試擋住「正式環境讀到測試參數」。
- 本機量測前後時間，供 PR 本文引用。

**Non-Goals:**

- 方案 D（migration 範本）與 G（e2e 分片）：維護者裁定這次不做。方案 C 另開 PR。
- 不改 argon2 的演算法、不新增設定項、不做 `check_needs_rehash` 升級（目前程式沒有使用，`rg needs_rehash backend` 無結果）。
- 不動 e2e（`e2e/` 以真的後端容器跑，維持正式參數）。

## Decisions

### D1 覆寫入口放在 `app/core/passwords.py`，預設不呼叫

在 `passwords.py` 新增一個公開入口 `set_hashing_parameters(parameters)`：接 `HashingParameters`（`time_cost`、`memory_cost`、`parallelism` 三個整數的凍結 dataclass）或 `None`；呼叫後清掉 `_argon2()` 與 `_dummy_hash()` 兩個快取，之後的雜湊與假驗證使用新參數；傳 `None` 還原為函式庫預設。沒有呼叫時 `_argon2()` 仍是 `Argon2Hasher()`，行為與今天逐位元相同。`PasswordHasher` 的方法與簽名不變，所有 service 的 `PasswordHasher()` 預設建構不用改。

假驗證的雜湊跟著參數重建，才能維持「帳號不存在的失敗與真實失敗成本相同」（system-design T6）。

### D2 注入點是 `tests/conftest.py` 的行程層 fixture，不是 `Settings`

在 `backend/tests/conftest.py` 加一個 `scope="session"`、`autouse=True` 的 fixture：開始時呼叫 `set_hashing_parameters(HashingParameters(time_cost=1, memory_cost=8, parallelism=1))`，結束時傳 `None` 還原。pytest-xdist 每個 worker 是獨立行程，各自執行一次，不需要額外處理。`tests/conftest.py` 是 unit、integration 與 `redis` 標記測試共用的根，因此兩輪資料庫與 `backend-redis` 都套用。

選它而不是 `Settings` 欄位，因為：

- `Settings` 是 pydantic-settings，欄位預設會從同名環境變數讀；加了欄位等於讓正式環境能被環境變數調弱，直接違反「正式環境不會讀到測試參數」。要防止必須再加驗證（例如正式層拒絕非預設值），反而多出正式程式碼。
- 雜湊器在各 service 內以 `PasswordHasher()` 自建，`Settings` 沒有流到那裡；要用設定注入就得改六個 service 的組裝與 `app.state`，改動範圍遠大於省下的時間值得。

### D3 參數數值：`t=1`、`m=8` KiB、`p=1`

argon2-cffi 的下限是 `time_cost ≥ 1`、`memory_cost ≥ 8 × parallelism`，取下限，雜湊與驗證各在個位數毫秒內。數值是測試限定常數，寫在 `tests/conftest.py`（或 `tests/support/`），不放進 `app/`。

### D4 不用 `monkeypatch`，也不改測試替身邊界檢查

D2 是呼叫 production 公開入口，不是 `monkeypatch.setattr` 替換 `app` 物件，不違反 testing-agent-rules T4、T6 與 `test-boundary-checks`；apply 時仍跑該檢查確認沒新增違規。fixture 呼叫的是 production 提供的入口，harness 與 production 的 `create_app` 組裝不變。

### D5 驗證正式預設的測試怎麼不受行程層設定影響

`backend/tests/unit/test_passwords.py` 加一個函式範圍的 fixture：進入時 `set_hashing_parameters(None)`，離開時重新套用低成本參數（`t=1`、`m=8`、`p=1`），讓「正式預設是 `m=65536,t=3,p=4`」的斷言在函式庫預設下跑，不依賴測試順序。

### D6 如何防止 `app/` 內有人呼叫覆寫入口

一個單元測試掃 `backend/app/` 的 Python 檔（AST 找 import 與呼叫 `set_hashing_parameters`／`HashingParameters`），除 `app/core/passwords.py` 本身外不得出現。環境變數那條由另一個測試證明：設 `ARGON2_TIME_COST` 等環境變數、不呼叫入口，雜湊仍帶預設參數。這兩個測試合起來取代「正式環境不會讀到測試參數」的人工審查。

## Risks / Trade-offs

- **風險：行程層全域狀態，測試之間互相影響。** 緩解：只有一個 session fixture 設定、一個 function fixture（D5）暫時還原並一定還原回來；以 `pytest -p no:randomly` 與隨機順序各跑一次單元測試確認。
- **風險：低成本雜湊讓測試不再擋到「正式參數過慢」類的回歸。** 緩解：D5 的測試仍以正式預設雜湊與驗證一次，確認正式參數可用；e2e 仍用正式參數。
- **風險：`set_hashing_parameters` 是正式程式碼裡只給測試用的入口。** 取捨：入口很小、預設不呼叫、D6 的測試鎖住引用範圍；替代方案（`Settings` 欄位、改 service 組裝）風險或改動都更大（D2）。
- **風險：`tests/support/` 或子行程測試（如 Seeder 指令以子行程執行）不經 conftest。** 這些行程用正式參數，只是慢一點，不影響正確性。

## Migration Plan

無資料或 schema 異動，不需要 migration。上線不受影響：正式環境不呼叫入口，既有雜湊不變。回滾：還原 `passwords.py` 與 `tests/conftest.py` 的變更，測試回到正式強度。

## Open Questions

待維護者確認（不阻擋進入 apply，採下列預設，維護者有不同意見再改）：

1. 注入方式採 conftest 行程層 fixture 呼叫 production 的覆寫入口（D2），而非 issue #936 方案 B 字面的「測試 settings 注入」。理由見 D2；若維護者要求走 `Settings`，需先決定正式層是否要拒絕非預設值。
2. 低成本參數取函式庫下限 `t=1`、`m=8`、`p=1`（D3）。

## 引用

- issue #936 方案 B 列與項目 4 量測；issue #1039 第 4 項。
- 規則：testing-agent-rules T4、T6；security-agent-rules A04；backend-agent-rules（`app/core/` 共用層不依賴業務模組）。
- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx` 的「後端基礎建設」`passwords.py` 一列。
