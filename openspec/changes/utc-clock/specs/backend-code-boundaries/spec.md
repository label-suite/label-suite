## ADDED Requirements

### Requirement: 後端取得現在時間一律經過共用時鐘入口

`backend/app/` 底下的程式需要「現在的 UTC 時間」時，SHALL 一律經過 `app/core` 內唯一的共用時鐘入口取得，回傳值 MUST 是帶時區的 UTC 時間；`backend/app/` MUST NOT 另行定義取得現在時間的函式，也 MUST NOT 直接呼叫牆上時間來源（`datetime.now`、`datetime.utcnow`、`time.time`）。單調計時（`time.perf_counter`、`time.monotonic`）量的是經過時間，不在此限。需要在測試中控制時間的類別 SHALL 以建構時傳入的時鐘取得時間，未傳入時使用共用入口。適用範圍是 `backend/app/**`，不含 `backend/alembic/` 與 `backend/tests/`；目前沒有機械檢查，由 code-reviewer 審查，規則文件 MUST NOT 宣稱已被工具強制。

來源：issue #809；agent-rules R4、R1；backend-agent-rules B13（新）；clarification Q1、Q2、Q5、Q6。

#### Scenario: 共用時鐘入口回傳帶時區的 UTC 時間

- **WHEN** 呼叫共用時鐘入口取得現在時間
- **THEN** 回傳值帶有時區資訊，且其 UTC 位移為 0

#### Scenario: 應用程式碼沒有另外定義的取時間函式

- **WHEN** 搜尋 `backend/app/` 底下取得現在 UTC 時間的函式定義
- **THEN** 只有 `app/core` 的共用時鐘入口一處；`app/modules/account`、`app/modules/admin` 與 `app/core` 的其他檔案沒有各自定義的版本

#### Scenario: 應用程式碼不直接呼叫牆上時間來源

- **WHEN** 在本 change 合併時搜尋 `backend/app/` 對 `datetime.now`、`datetime.utcnow`、`time.time` 的呼叫
- **THEN** 只有共用時鐘入口內部有呼叫，其他檔案沒有

#### Scenario: 單調計時不受限制

- **WHEN** 請求耗時的量測程式使用 `time.perf_counter`
- **THEN** 不違反本規則，也不需要改用共用時鐘入口

#### Scenario: 資料表欄位的自動時間取自共用入口

- **WHEN** 新增一筆帶有建立時間與更新時間自動欄位的資料列
- **THEN** 該欄位的值是帶時區的 UTC 時間，且資料表結構與既有結構一致（資料庫結構比對無差異）

#### Scenario: 需要判斷時間的類別可以注入時鐘

- **WHEN** 建構需要判斷時間的類別（例如 Google 登入流程）時傳入一個固定時間的時鐘
- **THEN** 該類別的時間判斷採用傳入時鐘的值，而不是系統當下時間

#### Scenario: 未傳入時鐘時使用共用入口

- **WHEN** 建構同一個類別時沒有傳入時鐘
- **THEN** 該類別的時間判斷採用共用時鐘入口的值

#### Scenario: 共用時鐘入口不破壞分層檢查

- **WHEN** `account` 與 `admin` 兩個模組都從共用層取得時鐘，執行後端分層檢查
- **THEN** 檢查以結束碼 0 結束，兩個模組之間沒有互相 import，也沒有新增任何 `ignore_imports`

#### Scenario: 規則文件不宣稱已被強制

- **WHEN** 讀取 `backend-agent-rules.mdx` 的 B13 檢查方式
- **THEN** 內容標示「待建置」並寫明目前由 code-reviewer 審查，開頭「哪些條在 CI 跑」的敘述不含 B13

#### Scenario: 既有 API 輸出不變

- **WHEN** 本 change 完成後重新匯出 `openapi.json`
- **THEN** 內容與匯出前逐字相同
