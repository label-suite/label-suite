# Spec Delta

## ADDED Requirements

### Requirement: 受保護的資料集內容只有一個讀取處

除了專管受保護紀錄的那一個資料層檔案，任何程式 MUST NOT import 受保護紀錄的資料模型；除了登記過的計分工作，任何程式 MUST NOT import 計分用的讀取。目前沒有登記任何計分工作。違反時分層檢查 MUST 以非 0 結束。

來源：`AGENTS.md` Hard Rule 6；security-agent-rules S6；ADR-006 D4；#1199 system-design §一般查詢為什麼碰不到。

#### Scenario: 一般程式碰受保護的模型時檢查失敗

- **WHEN** 樣本樹讓資料集版本的資料層、任務的 service 或路由分別 import 受保護紀錄的資料模型
- **THEN** 三種情況檢查都以非 0 結束，並點名那一條契約

#### Scenario: 一般程式用計分的讀取時檢查失敗

- **WHEN** 樣本樹讓任務的 service 或沒有登記的背景工作 import 計分用的讀取
- **THEN** 兩種情況檢查都以非 0 結束，並點名那一條契約

## MODIFIED Requirements

### Requirement: 業務模組之間不得互相 import

`app/modules/` 底下的任兩個業務模組 MUST NOT 互相 import，不分 router、service、repository、models 或 schemas；違反時分層檢查 MUST 以非 0 結束，並指出被違反的契約與 import 鏈。契約 SHALL 涵蓋每個現有與日後新增的模組，不需逐一列名。`app/main.py` 同時 import 多個模組不算違反。需要跨模組共用的功能只能由呼叫端模組實際做 import 的 service 子模組 import 被呼叫模組的 service 公開介面，並逐條放行；目前恰有六條放行：`app.modules.admin.service.operation_log -> app.modules.account.service`（操作紀錄讀操作者名稱）、`app.modules.task.service.settings -> app.modules.account.service`（任務設定讀建立者名稱）、`app.modules.task.service.member_directory -> app.modules.account.service`（成員管理讀帳號），以及任務使用資料集的三條：`app.modules.task.service.task_create -> app.modules.dataset.service`、`app.modules.task.service.dataset_sources -> app.modules.dataset.service`、`app.modules.task.service.dataset_lineage -> app.modules.dataset.service`；其他任何跨模組 import 仍使檢查失敗。

來源：issue #563 工作項 2、5；Epic #560；backend-agent-rules B1、B12（新）；ADR-003 D3、D12、§待決 第 1、2 列；clarification Q2、Q5；role-settings clarification Q11、Q12（#729）；ADR-003 D12、#1199 system-design §共用。

#### Scenario: 一個模組的 router import 另一個模組的 service 時檢查失敗

- **WHEN** 樣本樹中 `health` 模組的 router import `other` 模組的 service，執行後端分層檢查
- **THEN** 檢查以非 0 結束，輸出指出「Modules do not import each other」被違反，以及從 `app.modules.health.router` 到 `app.modules.other.service` 的 import 鏈

#### Scenario: 組裝點 import 多個模組不違反獨立性

- **WHEN** 樣本樹中 `app/main.py` 同時 import 兩個模組的 router，執行後端分層檢查
- **THEN** 檢查以結束碼 0 結束

#### Scenario: 放行只涵蓋操作紀錄讀操作者名稱那一條

- **WHEN** 以 `backend/pyproject.toml` 的契約執行後端分層檢查，`app.modules.admin.service.operation_log` import `app.modules.account.service`
- **THEN** 檢查以結束碼 0 結束

#### Scenario: 放行以外的跨模組 import 仍失敗

- **WHEN** 樣本樹沿用同一條放行，另讓 `app.modules.admin.service.role_settings` import `app.modules.account.service`，或讓 `app.modules.admin.service.operation_log` import `app.modules.account.repository`，執行後端分層檢查
- **THEN** 兩種情況檢查都以非 0 結束，並指出「Modules do not import each other」被違反

#### Scenario: 任務只能經資料集的公開介面使用它

- **WHEN** 樣本樹沿用同樣的放行，分別讓 `app.modules.task.service.task_create` import `app.modules.dataset.repository`、讓 `app.modules.task.service.publication` import `app.modules.dataset.service`、讓 `app.modules.dataset.service` import `app.modules.task`
- **THEN** 三種情況檢查都以非 0 結束

### Requirement: 檢查豁免必須帶理由與來源，過期即失敗

契約若以 `ignore_imports` 放行某條 import，設定檔 MUST 把 `ignore_imports` 寫成多行陣列、每條放行各佔一行，且每一條放行 MUST 在緊接其上的註解寫明理由與來源（issue 編號或規則編號）；單行陣列含任一條放行，或任一條缺理由與來源，後端測試 MUST 失敗並指出該條。任何契約 MUST NOT 設定關閉「放行項已不存在」警示的選項，設定時後端測試 MUST 失敗；因此放行項在其所指的 import 不再存在時，分層檢查 MUST 以非 0 結束。目前恰有七條豁免：「Modules do not import each other」契約六條、「Only the account write gate locks account rows」契約一條，沒有白名單。

來源：issue #563 工作項 4；Epic #560；backend-agent-rules B12（新）；clarification Q6、N6；system-design §Q6；role-settings clarification Q12（#729）；issue #1017（account-write-gate system-design §CI 檢查 的 import 契約）；#1199 system-design §共用。

#### Scenario: 放行項沒有註解時測試失敗

- **WHEN** 樣本設定檔的某條 `ignore_imports` 緊接其上沒有註解，執行豁免註解測試
- **THEN** 測試失敗，訊息點名該契約與該條放行

#### Scenario: 單行陣列的放行項使測試失敗

- **WHEN** 樣本設定檔的某條契約把 `ignore_imports` 寫成單行陣列且含至少一條放行，執行豁免註解測試
- **THEN** 測試失敗，訊息點名該契約，並說明要改成每條一行的多行陣列

#### Scenario: 註解沒有來源時測試失敗

- **WHEN** 樣本設定檔的某條放行有註解，但註解沒有 issue 編號或規則編號，執行豁免註解測試
- **THEN** 測試失敗，訊息點名該條放行

#### Scenario: 註解同時有理由與來源時通過

- **WHEN** 樣本設定檔的某條放行，其上註解寫了理由並含 `#563` 或 `B12`，執行豁免註解測試
- **THEN** 測試通過

#### Scenario: 契約關閉過期警示時測試失敗

- **WHEN** 樣本設定檔的某條契約設定了關閉「放行項已不存在」警示的選項（不論值為 `warn` 或 `none`），執行豁免註解測試
- **THEN** 測試失敗，訊息點名該契約

#### Scenario: 過期的放行項使分層檢查失敗

- **WHEN** 樣本樹的某條契約放行一條實際不存在的 import，執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出該放行項沒有對應的 import

#### Scenario: 既有設定沒有任何豁免

- **WHEN** 在本 change 合併時的 `backend/pyproject.toml` 執行豁免註解測試，檢查「Modules do not import each other」與「Only the account write gate locks account rows」以外的每一條契約
- **THEN** 測試通過，這些契約都沒有 `ignore_imports`

#### Scenario: 既有設定只有一條豁免

- **WHEN** 在本 change 合併時的 `backend/pyproject.toml` 執行豁免註解測試
- **THEN** 測試通過；有 `ignore_imports` 的契約恰為兩條：「Modules do not import each other」恰為六條，讀帳號的三條 `app.modules.admin.service.operation_log`、`app.modules.task.service.settings`、`app.modules.task.service.member_directory`（都到 `app.modules.account.service`）的註解依序含 `#729`、`#764`、`#766` 與 `D12`，`app.modules.task.service.task_create -> app.modules.dataset.service`、`app.modules.task.service.dataset_sources -> app.modules.dataset.service`、`app.modules.task.service.dataset_lineage -> app.modules.dataset.service` 的註解各含 `#1199` 與 `D12`；「Only the account write gate locks account rows」恰為一條 `app.modules.account.service.account_gate -> app.modules.account.repository.account_lock`，其上註解含 `#1017`

### Requirement: 契約集合以數量與名稱比對，並由常駐違規樣本證明有效

後端測試 SHALL 以契約數量與契約名稱集合比對 `backend/pyproject.toml` 的 import 契約，而不是寫死的數字；增、刪或改名任一契約而沒有同步更新預期名稱集合時，測試 MUST 失敗。本 change 之後契約集合為十六條，名稱見下方「契約名稱集合」Scenario。除既有四條外的每一條契約 SHALL 有常駐的違規樣本，在暫存的樣本樹證明違規時分層檢查以非 0 結束，使契約被改寬時下一次 CI 就失敗。

來源：issue #563 工作項 5；Epic #560；issue #929；testing-agent-rules T6、T9；backend-agent-rules B1、B4、B12；clarification Q9；`AGENTS.md` Hard Rule 6；email-celery-worker clarification 技術預設「import 契約」；daily-scheduler clarification T5；issue #1017（account-write-gate system-design §CI 檢查）；#1199 system-design §共用。

#### Scenario: 契約名稱集合

- **WHEN** 讀取 `backend/pyproject.toml` 的 import 契約名稱
- **THEN** 名稱集合恰為既有四條、「Mail only through its entry」「Outbound HTTP only through its entry」「OIDC only through its entry」「Modules do not import each other」「Only the assembly point imports routers」、「Routers do not import the mail entry」「Mail entry does not import modules」、「Scheduler entry does not import modules」、「Only core imports database drivers」，「Only the account write gate locks account rows」，以及「Only the private item repository reads protected dataset content」「Only registered scoring jobs import dataset scoring access」

#### Scenario: 乾淨的樣本樹通過全部契約

- **WHEN** 乾淨的樣本樹執行後端分層檢查
- **THEN** 檢查以結束碼 0 結束，輸出的契約通過數等於設定檔的契約數，且沒有被破壞的契約

#### Scenario: 刪一條契約同時加一條時測試失敗

- **WHEN** 設定檔刪除一條契約並新增另一條，使契約總數不變，執行契約名稱測試
- **THEN** 測試失敗，訊息點名缺少與多出的契約名稱

#### Scenario: 每條新契約都有會失敗的樣本

- **WHEN** 對最初既有四條以外的十二條契約各自在樣本樹加入一個違規 import，執行後端分層檢查
- **THEN** 每一個樣本的檢查都以非 0 結束，並點名對應的契約
