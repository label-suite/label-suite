# backend-code-boundaries Specification

## Purpose

定義後端原始碼的機械分層檢查：模組內各層的允許 import 方向、共用層與業務模組的關係、資料層不碰 HTTP，以及每個模組都受檢；並規範寄信、OIDC、HTTP 客戶端等第三方套件只能經單一入口使用、業務模組之間與 Router 的 import 邊界、豁免須帶理由與來源。讓違反 backend-agent-rules B1 的 import 在合併前被擋下，而不只靠審查。

## Requirements

### Requirement: 模組內只允許由上往下的 import

每個 `app/modules/<module>/` 內的分層 SHALL 由上到下為 router、service、repository、models；schemas 位在最低層，任何層都可以使用。下層 import 上層時，分層檢查 MUST 以非 0 結束，並指出違反的規則與 import 鏈。

來源：backend-agent-rules B1；ADR-003 D3。

#### Scenario: service 反向匯入 router 時檢查失敗

- **WHEN** 某模組的 service 檔 import 同模組的 router，執行後端分層檢查
- **THEN** 檢查以非 0 結束，輸出指出模組內分層規則被違反與從 service 到 router 的 import 鏈

#### Scenario: repository 匯入 service 時檢查失敗

- **WHEN** 某模組的 repository 檔 import 同模組的 service，執行後端分層檢查
- **THEN** 檢查以非 0 結束

#### Scenario: 既有程式通過分層檢查

- **WHEN** 在本 change 合併時的 `backend/` 執行後端分層檢查
- **THEN** 檢查以結束碼 0 結束

### Requirement: Router 不直接使用資料層

任何模組的 router MUST NOT import 任何模組的 repository 或 models，即使分層允許跳層；違反時分層檢查 MUST 以非 0 結束。

來源：backend-agent-rules B1；`openspec/config.yaml` `rules.system-design` 第一條。

#### Scenario: 後端 Router 直接匯入 Repository 時 CI 失敗

- **WHEN** 某模組的 router 檔 import 同模組的 repository，推上 PR
- **THEN** CI 的後端分層檢查以非 0 結束並印出違反的規則與 import 鏈，該 job 失敗

### Requirement: 共用層不依賴業務模組

`app/core` MUST NOT import `app/modules` 下的任何模組；違反時分層檢查 MUST 以非 0 結束。

來源：ADR-003 D3；backend-agent-rules B1。

#### Scenario: core 匯入業務模組時檢查失敗

- **WHEN** `app/core` 下的檔案 import 某個業務模組的 service，執行後端分層檢查
- **THEN** 檢查以非 0 結束

### Requirement: 資料層不處理 HTTP

任何模組的 repository 與 models MUST NOT import HTTP 框架或其底層套件；違反時分層檢查 MUST 以非 0 結束。

來源：backend-agent-rules B1；`openspec/config.yaml` `rules.system-design` 第一條。

#### Scenario: repository 匯入 HTTP 例外時檢查失敗

- **WHEN** 某模組的 repository 檔為了回 404 而 import HTTP 框架的例外類別，執行後端分層檢查
- **THEN** 檢查以非 0 結束

### Requirement: 每個模組都受分層檢查

`app/modules/` 下的每一個模組 SHALL 都在分層檢查的範圍內，健康檢查模組也不例外，範圍包含模組內分層、router 不用資料層、資料層不處理 HTTP、「業務模組之間不得互相 import」與「Router 只由組裝點 import」；新增模組卻沒有納入檢查範圍時，後端測試 MUST 失敗並指出模組名。跨模組的兩條契約 SHALL 以涵蓋每個模組的寫法納入範圍；把寫法改成只列明部分模組致使某模組漏檢時，後端測試 MUST 失敗並指出模組名。

來源：backend-agent-rules B1 §例外（Q12 (f) 補的字句）；#504 Q8；clarification §交給後續產出（N5）；issue #563 工作項 2、5；Epic #560；backend-agent-rules B12（新）；clarification Q5。

#### Scenario: 新模組未列入檢查時測試失敗

- **WHEN** 在 `app/modules/` 新增一個模組套件，但沒有把它納入分層檢查的範圍，執行後端測試
- **THEN** 測試失敗，訊息指出未受檢的模組名

#### Scenario: 健康檢查模組也受檢

- **WHEN** 健康檢查模組的 router 檔 import 它的 repository，執行後端分層檢查
- **THEN** 檢查以非 0 結束

#### Scenario: 跨模組契約被改成明列單一模組時測試失敗

- **WHEN** 「業務模組之間不得互相 import」或「Router 只由組裝點 import」的涵蓋範圍被改成只列明 `health`，而 `app/modules/` 下還有其他模組，執行後端測試
- **THEN** 測試失敗，訊息指出未受檢的模組名

#### Scenario: 新模組同時受跨模組契約檢查

- **WHEN** 樣本樹新增一個模組，其 router 檔 import 另一個模組的 service，執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出「Modules do not import each other」被違反

### Requirement: 應用組裝點可以匯入多個模組

應用的組裝點（`app/main.py`）SHALL 可以 import 多個模組的 router；這不算違反分層檢查，也不算違反「業務模組之間不得互相 import」與「Router 只由組裝點 import」。除組裝點以外的任何檔案 import router，MUST 仍由後者擋下。

來源：backend-agent-rules B1；system-design §後端：分層 import 檢查的對象；issue #563 工作項 2；Epic #560；backend-agent-rules B12（新）；clarification Q5。

#### Scenario: 組裝點匯入多個模組的路由不報錯

- **WHEN** `app/main.py` import 兩個不同模組的 router，執行後端分層檢查
- **THEN** 檢查不因此報錯

#### Scenario: 組裝點以外的檔案 import router 仍被擋

- **WHEN** 樣本樹中 `app/main.py` import 兩個模組的 router，且另一個模組的 service import 其中一個 router，執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出「Only the assembly point imports routers」被違反

### Requirement: 寄信套件只能經寄信入口使用

`backend/app/` 底下的非入口程式 MUST NOT 直接 import `resend`、`smtplib`、`aiosmtplib`；違反時分層檢查 MUST 以非 0 結束，並指出「Mail only through its entry」被違反與 import 鏈。

來源：issue #563 工作項 2、5；Epic #560；backend-agent-rules B1、B12（新）；ADR-008 D3；clarification Q1、Q3。

#### Scenario: 業務模組直接 import 寄信套件時檢查失敗

- **WHEN** 某業務模組的 service 檔 import `resend`，執行後端分層檢查
- **THEN** 檢查以非 0 結束，輸出指出「Mail only through its entry」被違反，以及從該 service 檔到 `resend` 的 import 鏈

#### Scenario: 其他寄信套件也被擋

- **WHEN** 業務模組的檔案分別 import `smtplib`、`aiosmtplib`，各自執行後端分層檢查
- **THEN** 每一次檢查都以非 0 結束，並指出「Mail only through its entry」被違反

### Requirement: Google OIDC 套件只能經 OIDC 入口使用

`backend/app/` 底下的非入口程式 MUST NOT 直接 import `authlib`；違反時分層檢查 MUST 以非 0 結束，並指出「OIDC only through its entry」被違反與 import 鏈。

來源：issue #563 工作項 2、5；Epic #560；backend-agent-rules B1、B12（新）；ADR-004 D4；clarification Q1、Q3。

#### Scenario: 業務模組直接 import OIDC 套件時檢查失敗

- **WHEN** 某業務模組的檔案 import `authlib`，執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出「OIDC only through its entry」被違反

### Requirement: 對外 HTTP 客戶端套件只能經 HTTP 入口使用

`backend/app/` 底下的非入口程式 MUST NOT 直接 import `httpx`、`requests`、`aiohttp`、`urllib3`；違反時分層檢查 MUST 以非 0 結束，並指出「Outbound HTTP only through its entry」被違反與 import 鏈。標準庫的 `urllib.request`、`http.client` 不在檢查範圍。每個整合自己的包裝就是它的入口，不另設共用 HTTP 層。

來源：issue #563 工作項 2、5；Epic #560；backend-agent-rules B12（新）；testing-agent-rules T6 §正例；clarification Q1、N8。

#### Scenario: 業務模組直接 import 第三方 HTTP 客戶端時檢查失敗

- **WHEN** 業務模組的檔案分別 import `httpx`、`requests`、`aiohttp`、`urllib3`，各自執行後端分層檢查
- **THEN** 每一次檢查都以非 0 結束，並指出「Outbound HTTP only through its entry」被違反

#### Scenario: 共用層與組裝點直接 import 第三方 HTTP 客戶端時檢查失敗

- **WHEN** `app/core` 底下的檔案 import `httpx`，或 `app/main.py` import `httpx`，執行後端分層檢查
- **THEN** 兩種情況的檢查都以非 0 結束，並指出「Outbound HTTP only through its entry」被違反

#### Scenario: 標準庫的 HTTP 工具不在檢查範圍

- **WHEN** 業務模組的檔案 import 標準庫的 `urllib.parse`，執行後端分層檢查
- **THEN** 檢查以結束碼 0 結束

### Requirement: 入口與間接使用不算違規

入口套件 import 自己的第三方套件 SHALL 不算違規；業務模組只經由入口間接到達該套件也 SHALL 不算違規。`backend/app/` 目前有兩個入口套件：`app/oidc/`（Google OIDC 的入口）與 `app/mail/`（寄信的入口）；寄信入口直接以對外 HTTP 客戶端呼叫寄信服務，OIDC 入口仍只經 `authlib` 間接使用它，這是 B12 第 3 項「每個整合自己的包裝就是它的入口」允許的寫法。三條入口契約在真實的 `app` 上皆無違規。

來源：issue #563 工作項 2、5；Epic #560；backend-agent-rules B12（新）；clarification Q2、Q3、N6；ADR-004 D4；login-auth-guard PL5；ADR-008 D3；email-celery-worker clarification Q7、Q8。

#### Scenario: 入口 import 自己的套件時通過

- **WHEN** 樣本樹中的入口套件（不是 `app/core`、`app/modules`、`app/main`、`app/scripts`、`app/worker` 之一）import `resend`，執行後端分層檢查
- **THEN** 檢查以結束碼 0 結束

#### Scenario: 業務模組只經入口間接使用套件時通過

- **WHEN** 樣本樹中某業務模組 import 入口套件，入口套件 import `resend`，執行後端分層檢查
- **THEN** 檢查以結束碼 0 結束

#### Scenario: 既有程式通過入口檢查

- **WHEN** 在本 change 合併時的 `backend/` 執行後端分層檢查
- **THEN** 檢查以結束碼 0 結束，且沒有任何入口契約被破壞

#### Scenario: OIDC 套件只出現在 OIDC 入口

- **WHEN** 在本 change 合併時的 `backend/app/` 搜尋 import `authlib` 的檔案
- **THEN** 只有 `app/oidc/` 底下的檔案 import `authlib`

#### Scenario: 直接匯入對外 HTTP 客戶端的只有寄信入口

- **WHEN** 在本 change 合併時的 `backend/` 列出直接 import `httpx` 的模組
- **THEN** 每一個都在 `app/mail/` 底下；`app/oidc/` 底下沒有任何模組直接 import `httpx`，仍只經 `authlib` 間接到達
- **AND** `backend/app/` 沒有任何模組 import `resend`、`smtplib` 或 `aiosmtplib`

### Requirement: 單一入口清單只有一個來源，無法機械檢查的項目要寫明

規則文件 SHALL 有且只有一處定義後端單一入口清單與各入口的禁止清單，共七項：寄信、Google OIDC、取得目前使用者、對外 HTTP 客戶端、發 session cookie 的 helper、CSRF 驗證 middleware、資料庫 session 取得。有專屬第三方套件的三項標明由分層檢查擋下；其餘四項標「待建置」並寫明原因。「尚未檢查」寫明標準庫的 HTTP 客戶端無法被擋，適用路徑只有 `backend/app/**`。其他規則的檢查方式 MUST 只指向該清單。本 Requirement 的三個 Scenario 沒有常駐測試，由 tasks 7.3 的文件交叉核對（`grep -F` 比對契約名稱與禁止清單）與 acceptance 的文件閱讀證明。

來源：issue #563 工作項 1、6；Epic #560；backend-agent-rules B1、B3、B5、B12（新）；security-agent-rules S1、S2；ADR-004 D3；clarification Q1、Q7、Q10、N1、N5、N8。

#### Scenario: 清單列出七項並標明檢查狀態

- **WHEN** 讀取 `backend-agent-rules.mdx` 的 B12
- **THEN** 清單恰有七項，寄信、Google OIDC、對外 HTTP 客戶端三項標明由分層檢查擋下並列出各自的禁止清單，取得目前使用者、發 session cookie 的 helper、CSRF 驗證 middleware、資料庫 session 取得四項各標「待建置」並寫明原因

#### Scenario: 限制與適用路徑寫明

- **WHEN** 讀取 B12 的「尚未檢查」與適用路徑
- **THEN** 內容寫明標準庫的 `urllib.request` 與 `http.client` 無法被擋，適用路徑為 `backend/app/**`，且未宣稱任何其他工具補得上這個缺口

#### Scenario: B1 與 B5 只指向清單

- **WHEN** 讀取 B1 的檢查方式與 B5 的「待建置」說明
- **THEN** B1 指向 B12 取得入口與跨模組契約，不重複列出禁止清單；B5 註明分層檢查只能擋整個套件、擋不了 `text` 這種名稱

### Requirement: `app` 底下每個頂層套件都受入口契約檢查

`backend/app/` 底下的每一個頂層套件或模組，SHALL 不是已列入每一條入口契約的檢查來源，就是已登記的入口套件；兩者皆非時，後端測試 MUST 失敗並指出該套件名。檢查來源寫成整個 `app`（`app` 本身）時，視為已涵蓋所有頂層套件，守門測試 MUST 接受，不得當成漏列。已登記的入口套件 MUST NOT 同時出現在任何入口契約明列的檢查來源內。目前已登記的入口套件為 `oidc` 與 `mail`；worker 的組裝點 `app/worker.py` 與每日排程套件 `app/scheduler/` 是檢查來源，不是入口套件。

來源：issue #563 工作項 2；Epic #560；backend-agent-rules B12（新）；clarification Q3、N6；system-design §守門測試；login-auth-guard PL5；email-celery-worker clarification 技術預設「import 契約」；ADR-003 D15；daily-scheduler clarification T5。

#### Scenario: 新的頂層套件未歸類時測試失敗

- **WHEN** 樣本樹在 `app/` 下新增 `stray` 套件，既沒有列入入口契約的檢查來源，也沒有登記為入口套件，執行守門測試
- **THEN** 測試失敗，訊息點名 `stray`

#### Scenario: 已登記的入口套件被放進檢查來源時測試失敗

- **WHEN** 某套件已登記為入口套件，卻同時列在某條入口契約的檢查來源，執行守門測試
- **THEN** 測試失敗，訊息點名該套件與該契約

#### Scenario: 入口契約漏列既有頂層套件時測試失敗

- **WHEN** 某條入口契約的檢查來源少列了 `app` 底下既有的頂層套件，執行守門測試
- **THEN** 測試失敗，訊息點名該契約與缺少的套件

#### Scenario: 檢查來源寫成整個 app 時通過守門測試

- **WHEN** 某條入口契約的檢查來源是整個 `app`（D8 (b) 的形狀），執行守門測試
- **THEN** 測試不因漏列頂層套件而失敗

#### Scenario: 既有的 app 通過守門測試

- **WHEN** 在本 change 合併時的 `backend/` 執行守門測試
- **THEN** 測試通過，`oidc` 與 `mail` 是已登記的入口套件，`app.worker` 與 `app.scheduler` 都列在三條入口契約的檢查來源內

#### Scenario: worker 組裝點直接 import 對外 HTTP 客戶端時檢查失敗

- **WHEN** `app/worker.py` import `httpx`，執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出「Outbound HTTP only through its entry」被違反

#### Scenario: 每日排程套件直接 import 對外 HTTP 客戶端時檢查失敗

- **WHEN** `app/scheduler/` 底下的檔案 import `httpx`，執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出「Outbound HTTP only through its entry」被違反

### Requirement: 每個被 import 的第三方套件都已歸類

`backend/app/` 實際 import 到的每一個第三方套件（標準庫除外），SHALL 歸類為「某入口的套件」或「一般套件」兩者之一；未歸類時，後端測試 MUST 失敗並指出套件名。「某入口的套件」的清單 MUST 與入口契約的禁止清單一致：任一邊多出或缺少套件，後端測試 MUST 失敗並指出差異。

來源：issue #563 工作項 3；Epic #560；backend-agent-rules B12（新）；clarification Q4、N6。

#### Scenario: 未歸類的第三方套件使測試失敗

- **WHEN** 樣本樹中某檔 `import yaml`，而 `yaml` 不在傳入的一般套件清單，也不在傳入的任何入口套件清單，執行分類測試
- **THEN** 測試失敗，訊息點名 `yaml`，並說明要歸為一般套件或登記為入口的套件

#### Scenario: 標準庫不需歸類

- **WHEN** 樣本樹中某檔 import `json` 與 `pathlib`，執行分類測試
- **THEN** 測試不因這兩個套件失敗

#### Scenario: 傳遞相依被直接 import 時也被看見

- **WHEN** 樣本樹中某檔 import 一個沒有出現在任何歸類清單的套件，無論該套件是否列在專案的宣告相依裡，執行分類測試
- **THEN** 測試失敗並點名該套件

#### Scenario: 入口的套件清單與契約禁止清單不一致時測試失敗

- **WHEN** 測試的某入口套件清單比對應契約的禁止清單多一個套件，或少一個套件，執行一致性測試
- **THEN** 測試失敗，訊息點名該入口與有差異的套件

#### Scenario: 既有的 app 全部已歸類

- **WHEN** 在本 change 合併時的 `backend/` 對真實的 `app` 執行分類測試
- **THEN** 測試通過，沒有任何未歸類的套件

### Requirement: 業務模組之間不得互相 import

`app/modules/` 底下的任兩個業務模組 MUST NOT 互相 import，不分 router、service、repository、models 或 schemas；違反時分層檢查 MUST 以非 0 結束，並指出被違反的契約與 import 鏈。契約 SHALL 涵蓋每個現有與日後新增的模組，不需逐一列名。`app/main.py` 同時 import 多個模組不算違反。需要跨模組共用的功能只能由呼叫端模組實際做 import 的 service 子模組 import 被呼叫模組的 service 公開介面，並逐條放行；目前恰有十四條放行：`app.modules.admin.service.operation_log -> app.modules.account.service`（操作紀錄讀操作者名稱）、`app.modules.task.service.settings -> app.modules.account.service`（任務設定讀建立者名稱）、`app.modules.task.service.member_directory -> app.modules.account.service`（成員管理讀帳號），以及任務使用資料集的十一條：`app.modules.task.service.task_create -> app.modules.dataset.service`、`app.modules.task.service.dataset_sources -> app.modules.dataset.service`、`app.modules.task.service.dataset_lineage -> app.modules.dataset.service`，以及同樣到 `app.modules.dataset.service` 的 `app.modules.task.service.dataset_update`、`app.modules.task.service.dataset_reading`、`app.modules.task.service.dataset_import_plan`、`app.modules.task.service.settings_update`、`app.modules.task.service.item_texts`（標記清單讀可公開的樣本編號）、`app.modules.task.service.iaa_text_lengths`（IAA 計算讀公開原文的長度）、`app.modules.task.service.dataset_removal`（刪除換掉而且沒有用過的版本）、`app.modules.task.service.dataset_rereading`（讀到一半被換掉時重讀）；其他任何跨模組 import 仍使檢查失敗。

來源：issue #563 工作項 2、5；Epic #560；backend-agent-rules B1、B12（新）；ADR-003 D3、D12、§待決 第 1、2 列；clarification Q2、Q5；role-settings clarification Q11、Q12（#729）；ADR-003 D12、#1199 system-design §共用、#1200 system-design §共用；#773 system-design §共用部分由本單建；#1419 system-design §元件；#1295 system-design §分層與類別。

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

### Requirement: Router 只由組裝點 import

任何模組的 router SHALL 只被 `app/main.py` import；其他任何檔案（包含同一模組與其他模組的 service、repository）import router 時，分層檢查 MUST 以非 0 結束，並指出被違反的契約與 import 鏈。

來源：issue #563 工作項 2、5；Epic #560；backend-agent-rules B1、B12（新）；ADR-003 D3；clarification Q5。

#### Scenario: 同一模組內的 service import 自己的 router 時檢查失敗

- **WHEN** 樣本樹中 `health` 模組的 service import 同模組的 router，執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出被違反的契約

#### Scenario: 組裝點 import router 時通過

- **WHEN** 樣本樹中 `app/main.py` import 各模組的 router，執行後端分層檢查
- **THEN** 檢查以結束碼 0 結束

### Requirement: 檢查豁免必須帶理由與來源，過期即失敗

契約若以 `ignore_imports` 放行某條 import，設定檔 MUST 把 `ignore_imports` 寫成多行陣列、每條放行各佔一行，且每一條放行 MUST 在緊接其上的註解寫明理由與來源（issue 編號或規則編號）；單行陣列含任一條放行，或任一條缺理由與來源，後端測試 MUST 失敗並指出該條。任何契約 MUST NOT 設定關閉「放行項已不存在」警示的選項，設定時後端測試 MUST 失敗；因此放行項在其所指的 import 不再存在時，分層檢查 MUST 以非 0 結束。目前恰有十五條豁免：「Modules do not import each other」契約十四條、「Only the account write gate locks account rows」契約一條，沒有白名單。

來源：issue #563 工作項 4；Epic #560；backend-agent-rules B12（新）；clarification Q6、N6；system-design §Q6；role-settings clarification Q12（#729）；issue #1017（account-write-gate system-design §CI 檢查 的 import 契約）；#1199 system-design §共用、#1200 system-design §共用；#773 system-design §共用部分由本單建；#1419 system-design §元件；#1295 system-design §分層與類別。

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
- **THEN** 測試通過；有 `ignore_imports` 的契約恰為兩條：「Modules do not import each other」恰為十四條，讀帳號的三條 `app.modules.admin.service.operation_log`、`app.modules.task.service.settings`、`app.modules.task.service.member_directory`（都到 `app.modules.account.service`）的註解依序含 `#729`、`#764`、`#766` 與 `D12`，`app.modules.task.service.task_create -> app.modules.dataset.service`、`app.modules.task.service.dataset_sources -> app.modules.dataset.service`、`app.modules.task.service.dataset_lineage -> app.modules.dataset.service` 的註解各含 `#1199` 與 `D12`，`dataset_update`、`dataset_reading`、`dataset_import_plan`、`settings_update` 四條（都由 `app.modules.task.service` 到 `app.modules.dataset.service`）的註解各含 `#1200` 與 `D12`，`app.modules.task.service.item_texts -> app.modules.dataset.service` 的註解含 `#773` 與 `D12`，`app.modules.task.service.iaa_text_lengths -> app.modules.dataset.service` 的註解含 `#1419` 與 `D12`，`app.modules.task.service.dataset_removal -> app.modules.dataset.service`、`app.modules.task.service.dataset_rereading -> app.modules.dataset.service` 的註解各含 `#1295` 與 `D12`；「Only the account write gate locks account rows」恰為一條 `app.modules.account.service.account_gate -> app.modules.account.repository.account_lock`，其上註解含 `#1017`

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

### Requirement: Router 不得匯入寄信入口

任何模組的 router MUST NOT 直接 import 寄信入口 `app.mail`；寄信只能由 service 在交易提交之後呼叫。違反時分層檢查 MUST 以非 0 結束，並指出「Routers do not import the mail entry」被違反與 import 鏈。router 經 service 間接到達寄信入口不算違規。

來源：backend-agent-rules B1、B4；email-celery-worker clarification 技術預設「import 契約」。

#### Scenario: router 直接匯入寄信入口時檢查失敗

- **WHEN** 樣本樹中某模組的 router 檔 import `app.mail`，執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出「Routers do not import the mail entry」被違反，以及從該 router 到 `app.mail` 的 import 鏈

#### Scenario: router 經 service 間接到達寄信入口時通過

- **WHEN** 樣本樹中某模組的 router import 同模組的 service，該 service import `app.mail`，執行後端分層檢查
- **THEN** 「Routers do not import the mail entry」不被違反

### Requirement: 寄信入口不得匯入業務模組

寄信入口 `app.mail` MUST NOT 直接或間接 import `app.modules` 下的任何模組，使寄信入口與寄信工作在 import 圖上到不了任何業務資料與測試集答案；違反時分層檢查 MUST 以非 0 結束，並指出「Mail entry does not import modules」被違反與 import 鏈。

來源：`AGENTS.md` Hard Rule 6；security-agent-rules S6；ADR-003 D3；email-celery-worker clarification 技術預設「import 契約」、§檢查結論「測試集答案不外露」。

#### Scenario: 寄信入口匯入業務模組時檢查失敗

- **WHEN** 樣本樹中 `app/mail/` 底下的檔案 import 某個業務模組的 repository，執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出「Mail entry does not import modules」被違反

#### Scenario: 寄信入口經中介套件間接匯入業務模組時也被擋

- **WHEN** 樣本樹中 `app/mail/` 底下的檔案 import 一個中介套件，該套件再 import 某個業務模組，執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出「Mail entry does not import modules」被違反

### Requirement: 後端取得現在時間一律經過共用時鐘入口

`backend/app/` 底下的程式需要「現在的 UTC 時間」時，SHALL 一律經過 `app/core` 內唯一的共用時鐘入口取得，回傳值 MUST 是帶時區的 UTC 時間；`backend/app/` MUST NOT 另行定義取得現在時間的函式，也 MUST NOT 直接呼叫牆上時間來源（`datetime.now`、`datetime.utcnow`、`time.time`）。單調計時（`time.perf_counter`、`time.monotonic`）量的是經過時間，不在此限。需要在測試中控制時間的類別 SHALL 以建構時傳入的時鐘取得時間，未傳入時使用共用入口。適用範圍是 `backend/app/**`，不含 `backend/alembic/` 與 `backend/tests/`；目前沒有機械檢查，由 code-reviewer 審查，規則文件 MUST NOT 宣稱已被工具強制。

來源：issue #809；agent-rules R4、R1；backend-agent-rules B13（新）。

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

### Requirement: 每日排程套件不得匯入業務模組

每日排程套件 `app.scheduler` MUST NOT 直接或間接 import `app.modules` 下的任何模組，使排程與示範用每日工作在 import 圖上到不了任何業務資料與測試集答案；違反時分層檢查 MUST 以非 0 結束，並指出「Scheduler entry does not import modules」被違反與 import 鏈。業務的每日工作留在各自模組內，由組裝點以名稱登記，不經排程套件 import。

來源：`AGENTS.md` Hard Rule 6；security-agent-rules S6；ADR-003 D3、D15；daily-scheduler clarification §檢查結論「測試集答案不外露」、T5。

#### Scenario: 每日排程套件匯入業務模組時檢查失敗

- **WHEN** 樣本樹中 `app/scheduler/` 底下的檔案 import 某個業務模組的 repository，執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出「Scheduler entry does not import modules」被違反

#### Scenario: 每日排程套件經中介套件間接匯入業務模組時也被擋

- **WHEN** 樣本樹中 `app/scheduler/` 底下的檔案 import 一個中介套件，該套件再 import 某個業務模組，執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出「Scheduler entry does not import modules」被違反

### Requirement: 業務模組不得直接匯入資料庫驅動

`app.core` 以外的 `backend/app/` 頂層套件與模組 MUST NOT 直接 import 專案已安裝且分層檢查可解析的資料庫驅動；違反時分層檢查 MUST 以非 0 結束，並指出「Only core imports database drivers」被違反。其他應用程式碼經共用核心間接使用驅動 SHALL 不算違規。新增頂層項目時，守門測試 MUST 確保它不是被遺漏的未檢查來源。

來源：issue #929；backend-agent-rules B1；ADR-003 D3；維護者 2026-12-03 決議。

#### Scenario: Service 直接匯入資料庫驅動時失敗

- **WHEN** 樣本樹中的 service 直接匯入一個受禁止的資料庫驅動並執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出「Only core imports database drivers」被違反

#### Scenario: 非業務模組套件直接匯入資料庫驅動時失敗

- **WHEN** 樣本樹中的 `app.mail` 直接匯入一個受禁止的資料庫驅動並執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出「Only core imports database drivers」被違反

#### Scenario: 業務模組經共用層使用驅動時通過

- **WHEN** 業務模組只匯入共用層公開介面，共用層自行使用資料庫驅動，並執行後端分層檢查
- **THEN** 「Only core imports database drivers」契約通過

#### Scenario: 新的頂層項目未列入 driver 契約時測試失敗

- **WHEN** `app` 新增頂層套件或模組，但資料庫驅動契約既未列入它，也未把它登記為唯一例外 `app.core`
- **THEN** 守門測試失敗，訊息點名該契約與缺少的頂層項目

### Requirement: 共用邊界辨識各資料庫驅動的可重試寫入衝突

共用資料庫邊界 SHALL 將有效連線回報的 SQLite busy／locked，以及 PostgreSQL serialization failure、deadlock detected、lock not available 辨識為可重試寫入衝突；其他錯誤與已失效連線的錯誤 MUST NOT 被辨識為可重試寫入衝突。PostgreSQL driver 只提供 SQLSTATE 或只提供 PostgreSQL error code 時，結果 MUST 一致。

來源：issue #929；backend-agent-rules B1、B7；ADR-003 D3。

#### Scenario: PostgreSQL driver 只提供 pgcode 時仍辨識衝突

- **WHEN** 有效連線的 PostgreSQL driver 錯誤只提供 `pgcode`，值為 `40001`、`40P01` 或 `55P03`
- **THEN** 共用資料庫邊界將錯誤辨識為可重試寫入衝突

#### Scenario: PostgreSQL driver 只提供非衝突 pgcode 時不重試

- **WHEN** 有效連線的 PostgreSQL driver 錯誤只提供不在衝突清單內的 `pgcode`
- **THEN** 共用資料庫邊界不將錯誤辨識為可重試寫入衝突

#### Scenario: sqlstate 優先於 pgcode

- **WHEN** PostgreSQL driver 錯誤同時提供 `sqlstate` 與 `pgcode`
- **THEN** 共用資料庫邊界依 `sqlstate` 判斷，不以 `pgcode` 覆蓋它

#### Scenario: SQLite 衝突辨識維持不變

- **WHEN** 有效連線的 SQLite driver 錯誤提供 busy、locked 或其 extended code
- **THEN** 共用資料庫邊界將錯誤辨識為可重試寫入衝突

#### Scenario: 失效連線不視為寫入衝突

- **WHEN** 資料庫錯誤標示連線已失效，即使 driver code 屬於衝突清單
- **THEN** 共用資料庫邊界不將錯誤辨識為可重試寫入衝突

### Requirement: 改帳號的寫入只經帳號寫入入口

改一個既有帳號、或改這個帳號擁有的資料（登入狀態與 refresh token、一次性連結、待驗證的 Email 變更、通知設定、頭像回收候選）時，系統 SHALL 在同一筆交易裡先鎖住這個帳號、在鎖內重讀，確認帳號存在且仍符合這個動作宣告的前提，之後才寫入；前提不成立時 MUST 什麼都不寫，使用者看到的結果維持各路徑原本的錯誤與訊息，回應 MUST NOT 帶入口內部的失敗原因值。新建帳號、自己登出、保留與清除、建立 Seeder 管理員不經入口。

來源：issue #1017 §修改目的、§預期調整；維護者決議 1–6、10（見 clarification Q1–Q6、Q10）；規格 01-05 §每一次操作都用最新的身分判定、§帳號被改動時登入狀態失效、§卡控機制「帳號已停用 → 拒絕任何操作」；規格 06-01 §卡控機制、Q20；backend-agent-rules B4、B12、B16（新）；ADR-003 D3、D7。

#### Scenario: 改帳號的寫入先鎖住帳號並在鎖內重查

- **WHEN** 記錄每一條經入口的路徑（登入、延續登入狀態、改個人資料與頭像、存通知設定、改密碼、送出新 Email、重新寄送與寄不出時的還原、點換 Email 連結、連結與更換 Google 帳號、申請重設與用連結設定密碼、使用者管理的編輯、停用、啟用、刪除與重發、每日頭像回收與孤兒掃描）在 SQLite 與 PostgreSQL 上送出的語句
- **THEN** 每條路徑在交易裡第一個寫到帳號資料表的語句，都是對目標帳號那一列的鎖定；例外只有兩種：降級與停用、啟用在它之前先鎖住所有啟用中的系統管理員，申請重設密碼在它之前可以先寫以 Email 為鍵的申請紀錄

#### Scenario: 入口重查到前提不成立時不寫入

- **WHEN** 分別讓帳號在鎖之前被刪除列、被匿名化、被停用、憑證版本加一、密碼被改、Google 連結被改、Email 被改，再讓宣告了對應前提的動作經過入口
- **THEN** 入口依序回報「不存在」「已刪除」「已停用」「憑證已變」（版本、密碼、Google 連結三種都算）「Email 已變」，交易 rollback，帳號與它擁有的資料都沒有改變

#### Scenario: 已刪除又憑證已變的帳號回報已刪除

- **WHEN** 一個帳號已被匿名化，且憑證版本與讀到的不同，宣告「可登入」加「憑證未變」的動作經過入口
- **THEN** 入口回報「已刪除」，不是「憑證已變」

#### Scenario: 重查失敗時各路徑回原本的錯誤

- **WHEN** 入口在下列路徑重查失敗：密碼登入、改密碼、使用者管理編輯一個已刪除的帳號、使用者管理編輯一個不存在的帳號
- **THEN** 分別回覆 `401 ACCOUNT_INVALID_CREDENTIALS`、`409 ACCOUNT_UPDATE_CONFLICT`、`409 ACCOUNT_USER_DELETED`、`404 NOT_FOUND`，錯誤外層的 `data` 為 `null`；`message` 是該路徑原本訊息目錄裡的句子（例如 `ACCOUNT_USER_DELETED` 照舊是 "Account deleted"），不含帳號識別碼，也不帶入口內部的失敗原因值（`missing`、`deleted`、`inactive`、`credentials_changed`、`email_changed`，也就是不以這些值當作訊息、訊息鍵或額外欄位）

#### Scenario: 登入時帳號的憑證剛被改過

- **WHEN** `POST /api/v1/sessions` 比對密碼通過之後、建立登入狀態之前，另一筆交易改掉這個帳號的密碼並 commit
- **THEN** 回覆 `401`，`code` 為 `"ACCOUNT_INVALID_CREDENTIALS"`，沒有建立登入狀態，回應沒有設定登入 cookie

#### Scenario: 入口交回的帳號在交易結束後不能再用來寫入

- **WHEN** 一個動作經入口取得已鎖的帳號，交易 commit 或 rollback 之後，再以同一個已鎖帳號呼叫寫入
- **THEN** 寫入被拒並以程式錯誤結束，在送出任何語句之前就失敗，資料庫沒有任何改變；以另一個 session 取得的已鎖帳號寫入時結果相同

#### Scenario: 降級與停用先鎖管理員集合再鎖目標

- **WHEN** 系統管理員把另一位系統管理員降級為平台成員，或停用、啟用一個帳號
- **THEN** 交易先鎖住所有啟用中、未刪除的系統管理員，再鎖目標帳號；「至少留一位啟用中的系統管理員」的判定照舊回原本的錯誤

#### Scenario: 每日頭像回收經同步入口鎖住帳號

- **WHEN** 每日頭像回收處理一個到期候選，候選所屬的帳號已被匿名化
- **THEN** 回收照常鎖住那個帳號、處理候選並 commit；候選所屬的帳號列已不存在時，這個候選記為失敗，留到下次

#### Scenario: 不經入口的寫入照常

- **WHEN** 使用者自己登出這一台，或系統管理員新增帳號
- **THEN** 登出不鎖帳號列就結束這一段登入狀態並回覆原本的結果；新增帳號在建立之後才經入口寫入設定密碼連結，回應與現在相同

### Requirement: 已鎖帳號只由入口在前提成立後簽發

寫入帳號資料的唯一憑據是已鎖帳號。系統 SHALL 只在入口鎖到列、重讀、宣告的前提全部成立之後簽發已鎖帳號；帳號列鎖本身只交回帳號資料，不交出已鎖帳號。寫入方法收到入口在這一筆交易簽發的已鎖帳號以外的任何東西時，MUST 在送出任何語句之前以程式錯誤（`500`）結束。簽發憑據 MUST 只能登記一次。帳號 service MUST 自己建入口、不收外來入口，且 MUST NOT 可繼承、入口綁定後不可換；入口與列鎖 MUST NOT 可繼承；列鎖 MUST 只接受共用層宣告為它交出的那一種 session，也就是確切的資料庫 session 型別。

來源：issue #1017 維護者決議 12（執行時保證，見 issue 決議留言）及其後續（Codex 第三輪審查：同 session 假鎖；第四輪審查：service 的入口接縫；第五輪審查：service 子類別換掉入口）；system-design §service 自己建入口，不收外來的入口；system-design §已鎖帳號只由入口簽發（決議 12）、§測試只能讓真的列鎖暫停，不能換掉它；backend-agent-rules B1、B16；ADR-003 D3、D7；issue #1049 工作項 1（clarification Q1）。

#### Scenario: 自己建構的已鎖帳號在送出任何語句前被拒

- **WHEN** 測試在入口以外直接建構一個已鎖帳號（不帶憑據、或帶一個自己產生的物件當憑據）
- **THEN** 建構本身以偽造的程式錯誤失敗，沒有產生任何已鎖帳號，資料庫沒有收到任何語句

#### Scenario: 列鎖交回的值、帳號識別碼與子類別實例都寫不進去

- **WHEN** 在兩種資料庫上，分別把帳號列鎖交回的帳號資料、帳號識別碼、已鎖帳號型別的子類別實例交給一個帳號擁有資料的寫入方法
- **THEN** 三次都以偽造的程式錯誤結束；記錄到的語句中，沒有任何一句是這次寫入送出的，資料庫沒有任何改變

#### Scenario: 簽發憑據只能登記一次

- **WHEN** 入口載入之後，再登記一次簽發憑據
- **THEN** 第二次登記以程式錯誤失敗，入口原本的憑據不變，入口照常簽發

#### Scenario: 入口不接受外來的列鎖，暫停點換不掉列鎖的語句

- **WHEN** 建構入口時傳入一個外來的列鎖（不論綁在哪個 session、以什麼名稱或別名呼叫入口）
- **THEN** 建構就以型別錯誤失敗，沒有鎖到任何列
- **AND** 以測試用的暫停點在三個固定位置（鎖管理員集合之前、鎖目標之前、目標已鎖而尚未重讀）各插入一個動作時，記錄到的語句仍包含對目標帳號列的鎖定與鎖定之後的重讀；暫停點的回傳值被忽略，入口簽發的已鎖帳號帶的是重讀出來的帳號資料

#### Scenario: 暫停時結束交易就不簽發

- **WHEN** 在兩種資料庫上，暫停點在「目標已鎖而尚未重讀」時 commit 或 rollback 這一筆交易
- **THEN** 入口以「暫停期間鎖被放掉」的程式錯誤結束，沒有簽發任何已鎖帳號，之後也沒有任何寫入

#### Scenario: 帳號 service 不留入口的接縫

- **WHEN** 對 18 個帳號 service 的建構子傳入一個入口（不論是真的入口、入口的包裝物件，或以別名傳入）
- **THEN** 建構以型別錯誤失敗；不傳時 service 自己建立綁在同一個 session 的真入口，`enter` 檢查的前提就是 service 原始碼裡寫在 `enter` 那一行的前提

#### Scenario: 帳號 service 不能被繼承

- **WHEN** 對 18 個帳號 service 之一定義子類別（例如先呼叫父類別的建構再換入口的子類別）
- **THEN** 定義子類別時就以型別錯誤（`account_service_is_final`）失敗，沒有建出任何 service

#### Scenario: service 的入口與入口的列鎖綁定後不能再換

- **WHEN** 一個帳號 service 建好之後再指派它的入口，或一個入口建好之後再指派它的列鎖
- **THEN** 以屬性錯誤失敗（service 為 `account_gate_already_bound`），原本的入口與列鎖不變，沒有送出任何語句

#### Scenario: 會建入口的 service 都在名單上且不可繼承

- **WHEN** 掃描帳號 service 目錄，找出每個在建構時指派入口的類別
- **THEN** 找到的類別集合恰等於 18 個 service 的名單；每一個定義子類別都失敗、建好後再指派入口都失敗；名單與找到的不一致時測試失敗

#### Scenario: 入口與列鎖不能被繼承或換掉方法

- **WHEN** 分別定義入口、同步入口、帳號列鎖、同步帳號列鎖的子類別，或在它們的實例上指派 `enter`、`acquire` 等屬性
- **THEN** 定義子類別時以型別錯誤失敗；在實例上指派屬性以屬性錯誤失敗；兩種情況都沒有鎖到任何列

#### Scenario: 列鎖拒絕不是確切資料庫 session 型別的 session

- **WHEN** 以一個包住真 session 的代理物件，或資料庫 session 型別的子類別實例，建立帳號列鎖或經它建立入口
- **THEN** 建立列鎖時就以「session 不可信」的程式錯誤（`account_lock_untrusted_session`）失敗，沒有送出任何語句、沒有簽發任何已鎖帳號
- **AND** 以 API 請求取得的 async session，以及每日工作的 worker session（共用層宣告的 worker session 型別，確切是資料庫 session 型別本身，不是工廠產生的子類別）建立時照常運作，每日頭像回收與孤兒掃描照常完成
- **AND** 帳號列鎖判斷 session 可不可信，依據的是共用層對外提供的判準（見 `worker-database`「共用層宣告它交出的 session 型別，並提供唯一的判準」）；帳號模組不另寫自己的型別比對

#### Scenario: 前提不成立時入口沒有簽發任何已鎖帳號

- **WHEN** 宣告「可登入」的動作經入口時，帳號已停用
- **THEN** 入口只回報「已停用」，呼叫端沒有拿到任何已鎖帳號，這筆交易裡沒有可用來寫入的憑據

### Requirement: 繞過帳號寫入入口時檢查失敗

後端檢查 SHALL 在下列任一情況失敗，且每則違規訊息 MUST 以 `enter the account write gate first: AccountWriteGate.enter (app/modules/account/service/account_gate.py)` 結尾：入口以外匯入或指名帳號列鎖；repository 寫入方法沒收已鎖帳號或沒確認它仍在同一筆交易；上層直接改帳號資料；寫入方法收到的不是入口交回的帳號；入口以外建構已鎖帳號；取用簽發憑據或繞過已鎖帳號的建構與唯讀限制；在 `app/` 傳替換協作者的關鍵字參數、另寫撤銷登入狀態的方法，或事後改入口、列鎖。豁免以完整路徑判斷，其餘寫入方法的例外 SHALL 列清單並各帶理由。入口檢查 SHALL 在後端架構 lint 執行。

來源：issue #1017 §預期調整、§附註；維護者決議 6、11、12（clarification Q6、Q11；issue #1017 決議 12）；backend-agent-rules B12、B16；agent-rules R8；testing-agent-rules T1、T3、T6；issue #1049 工作項 2、3（clarification Q2、Q3、Q8）。

#### Scenario: 入口以外的程式匯入帳號列鎖時檢查失敗

- **WHEN** 樣本樹中分別讓帳號模組的某個 service（入口本身除外）、另一個 repository 檔、帳號 repository 套件的 `__init__` 匯入帳號列鎖，各執行一次後端分層檢查
- **THEN** 三次檢查都以非 0 結束，並指出「Only the account write gate locks account rows」被違反
- **AND** 只有入口匯入帳號列鎖、其他 service 經入口間接到達時，檢查以結束碼 0 結束

#### Scenario: 帳號模組的現況通過入口檢查

- **WHEN** 對本 change 合併時的 `app/modules/account/` 執行入口檢查與後端分層檢查
- **THEN** 入口檢查回報零筆違規，分層檢查以結束碼 0 結束
- **AND** 入口檢查與它的樣本測試是在後端架構 lint 那一步執行的（見 `ci-quality-gates`「後端架構 lint 在 CI 以獨立步驟執行一次」），兩個資料庫的測試輪都不收集它們

#### Scenario: 刪除後個資寫回的修正前程式使檢查失敗

- **WHEN** 對 #942 修正前的個人資料 service 原始檔執行入口檢查
- **THEN** 回報至少一筆「service 直接改帳號資料」的違規，指出 `user.name, user.contact_info = name, contact_info` 與 `user.avatar_url = reference` 所在的行，訊息含 `AccountWriteGate.enter`

#### Scenario: 登入沒鎖帳號的修正前程式使檢查失敗

- **WHEN** 對 #942 修正前的登入 service 原始檔執行入口檢查
- **THEN** 回報至少一筆「寫入方法收到的不是入口交回的帳號」的違規，指出以讀取得到的帳號建立登入狀態那一行，訊息含 `AccountWriteGate.enter`

#### Scenario: 送出新 Email 沒重驗憑證的修正前程式使檢查失敗

- **WHEN** 對 #868 修正前的送出新 Email service 原始檔執行入口檢查
- **THEN** 回報至少一筆「寫入方法收到的不是入口交回的帳號」的違規，指出寫入待驗證變更那一行，訊息含 `AccountWriteGate.enter`

#### Scenario: 用連結時沒先鎖帳號的修正前程式使檢查失敗

- **WHEN** 對 #868 修正前的換 Email 驗證 service 原始檔執行入口檢查
- **THEN** 回報至少一筆「寫入方法收到的不是入口交回的帳號」的違規，指出以帳號識別碼取用連結那一行，訊息含 `AccountWriteGate.enter`

#### Scenario: 每一種繞過寫法都被抓到

- **WHEN** 樣本分別寫成：把帳號識別碼另取別名再傳進寫入方法、以 `setattr` 改帳號欄位、service 直接對帳號資料表下更新語句、把資料庫的刪除語句改名匯入後再呼叫、新增一個寫入帳號資料卻沒收已鎖帳號的 repository 方法、收了已鎖帳號卻沒確認它仍在同一筆交易的 repository 方法、以一次加入多列的寫法寫入帳號資料、在入口以外自己建構已鎖帳號、在入口以外指名帳號列鎖、讀取入口的簽發憑據或任何物件的憑據欄位、在入口以外登記簽發憑據、繞過建構子產生已鎖帳號、繞過唯讀限制改已鎖帳號的欄位，執行入口檢查
- **THEN** 每個樣本各回報至少一筆違規，訊息都含 `AccountWriteGate.enter`；五條規則（repository 寫入方法、上層直接改資料、寫入方法收到的帳號、已鎖帳號的建構處、列鎖與簽發憑據的取用）每一條至少被一個樣本觸發

#### Scenario: 傳替換協作者的參數或事後改入口時檢查失敗

- **WHEN** `app/` 裡的樣本分別寫成：以 `gate=`、`lock=`、`pause=`、`hasher=`（限流 service 以外）或寫入用 repository 的參數名呼叫任何東西（含以別名呼叫）；在帳號 service 的建構呼叫中用 `**` 展開；在 18 個 service 與兩個入口自己類別本體的建構子以外指派 `._gate` 或 `._lock`（含子類別的建構子、同名但不同路徑的類別）；以 `setattr` 或 `object.__setattr__` 帶字面的 `"_gate"`、`"_lock"`；對入口、同步入口、帳號列鎖、同步帳號列鎖的類別指派屬性或 `setattr`；在 `app/` 的任何類別範圍繫結 `revoke_all` 或 `revoke_others`（在類別範圍執行的繫結：`def` 與 `class`、一般／帶型別標註／擴增／解構賦值、`for`、`with … as` 與 `except … as` 的目標、匯入、型別別名、`match` 的捕捉（含 `as`、`*rest`、`**rest`）、類別範圍內任何運算式裡的海象運算子（含巢狀 `def` 的裝飾器、預設值、型別標註，以及巢狀類別的裝飾器、基底與關鍵字參數），寫在類別本體的 `if`、`for`、`while`、`with`、`try`、`match` 區塊裡也算；函式、lambda 與巢狀類別的本體是另一個範圍，不讀；生成式的迭代目標留在生成式自己的範圍，但生成式裡的海象運算子依 PEP 572 繫結到外層範圍，照樣計入）；在類別本體以外以屬性賦值或 `del` 設定、刪除這兩個名字的屬性（例如 `Quiet.revoke_all = f`），或以 `setattr`、`delattr`、`object.__setattr__`、`type.__setattr__` 帶字面的 `"revoke_all"`、`"revoke_others"`；類別本體的豁免只有帳號登入狀態 service 那支原始檔（`app/modules/account/service/session.py`）模組頂層的類別：登入狀態 service，以及自己的基底直接列出 `typing.Protocol` 的介面類別；`Protocol` 與 `typing` 只從模組範圍的繫結解析，而且該名字在模組範圍的每一個繫結都必須是從 `typing` 匯入（含同名但不同路徑的登入狀態 service、那支檔裡巢狀在其他類別內的同名類別、只在函式內匯入或在模組範圍另被重新繫結的 `Protocol` 名稱或別名（含模組範圍生成式裡的海象運算子，例如以 `from typing import Protocol as Base` 匯入後再寫 `[(Base := object) for _ in (0,)]`）、明示繼承撤銷介面或「開始登入狀態加撤銷」介面並實作 `revoke_all` 的類別、放在那支檔以外而基底列出 `typing.Protocol` 的類別，都不豁免；從類別本體以外設定或刪除這兩個名字沒有豁免）
- **THEN** 每個樣本各回報至少一筆違規，規則是「替換協作者與事後改入口」，訊息含 `AccountWriteGate.enter`；真實的 `app/` 零違規；除了下一條的子類別檢查，`tests/` 不在這條規則的範圍

#### Scenario: 撤銷介面與登入狀態 service 本身定義撤銷方法不算違規

- **WHEN** 樣本分別為：`app/modules/account/service/session.py` 模組頂層的登入狀態 service 在自己的類別本體定義 `revoke_all` 與 `revoke_others`，以及同一個類別本體以賦值繫結 `revoke_all`；同一檔模組頂層一個自己的基底直接列出 `typing.Protocol` 的介面類別定義這兩個方法；`tests/` 裡的測試替身定義這兩個方法；`app/` 裡的類別只定義 `start`；`app/` 裡的類別在方法內的 lambda 裡以海象運算子繫結 `revoke_all`、在方法內的生成式以 `revoke_all` 為迭代目標（兩者都不在類別範圍執行），執行入口檢查
- **THEN** 這些樣本都回報零筆「替換協作者與事後改入口」的違規

#### Scenario: 繼承帳號 service 的類別在 app 與 tests 都被回報

- **WHEN** `app/` 或 `tests/` 裡的樣本定義一個繼承 18 個帳號 service 之一的類別（含以別名繼承）
- **THEN** 回報一筆「替換協作者與事後改入口」的違規；真實的 `app/` 與 `tests/` 零違規

#### Scenario: 同名但不是資料庫寫入的呼叫不算違規

- **WHEN** 樣本分別以快取客戶端刪除一個鍵、以上傳儲存刪除一個物件，執行入口檢查
- **THEN** 兩個樣本都回報零筆違規

#### Scenario: 列鎖與簽發憑據的豁免以完整路徑判斷

- **WHEN** 樣本分別為：與入口同檔名但放在另一個路徑的檔指名帳號列鎖並登記簽發憑據；入口檔本身讀取某個物件的憑據欄位
- **THEN** 兩個樣本都回報違規；入口檔與帳號列鎖檔只在「指名列鎖」（輔助項）與（只有入口檔）「登記與指名簽發憑據」兩項豁免，其餘規則照常檢查

#### Scenario: 例外清單的每一項都有理由

- **WHEN** 讀取入口檢查的例外清單
- **THEN** 每一項都寫明理由；清單只含新建帳號、自己登出與註冊時結束舊帳號那一段、以 Email 為鍵的申請紀錄、保留與清除、孤兒掃描的游標與週期、帳號列鎖本身

### Requirement: 帳號寫入範圍只有一份來源

入口檢查判定「上層不得直接改的帳號欄位」與寫入順序檢查判定「鎖住帳號之前不得寫的表」，SHALL 取自同一份帳號寫入範圍的來源：前者是帳號擁有的七個資料模型的欄位，後者是這七個模型的表再加上刪除申請與稽核事件兩張表。兩邊 MUST NOT 各自另抄一份表名或欄名；兩邊的範圍 MUST 與本次之前相同，不擴大也不收窄。

來源：agent-rules R4；backend-agent-rules B16；testing-agent-rules T6；issue #1049 工作項 2（clarification Q4、Q5）。

#### Scenario: 兩個檢查的範圍與本次之前相同

- **WHEN** 讀取入口檢查使用的帳號欄位集合，與寫入順序檢查使用的表名集合
- **THEN** 欄位集合等於七個帳號擁有資料模型（帳號、登入狀態、refresh token、一次性連結、待驗證的 Email 變更、通知設定、頭像回收候選）全部欄位的聯集
- **AND** 表名集合恰好是這七個模型的表名，加上刪除申請與稽核事件兩張表，共九張

#### Scenario: 兩個檢查取用同一份來源

- **WHEN** 讀取入口檢查與寫入順序檢查使用的集合，以及由帳號寫入範圍的來源推導出的欄位集合與表名集合
- **THEN** 入口檢查的欄位集合就是來源推導出的欄位集合，寫入順序檢查的表名集合就是來源推導出的表名集合
- **AND** 兩個檢查的原始碼裡都沒有逐一寫出的帳號表名清單

### Requirement: 撤銷登入狀態的協作者以介面宣告，測試替身明示實作

只用到撤銷登入狀態的帳號 service SHALL 以「撤銷登入狀態」的介面宣告它的協作者；Google 登入 SHALL 以「開始登入狀態加撤銷」的介面宣告。正式組裝 MUST 仍交出真的登入狀態 service。讓撤銷失敗的測試替身 SHALL 明示宣告它實作的介面，逐一寫出每個方法，MUST NOT 以動態轉送、不檢查的型別或強制轉型冒充登入狀態 service；介面與替身不一致時型別檢查 MUST 失敗。

來源：testing-agent-rules T4、T6；backend-agent-rules B16；issue #1017 維護者決議 12；issue #1049 工作項 3（clarification Q6、Q7、Q8）。

#### Scenario: 替身與介面不一致時型別檢查失敗

- **WHEN** 樣本讓撤銷介面的 `revoke_all` 多一個必填參數，而測試替身的同名方法沒有跟著改，執行後端型別檢查
- **THEN** 型別檢查失敗，錯誤指向測試替身所在的測試支援檔

#### Scenario: 測試不以強制轉型或動態轉送冒充登入狀態 service

- **WHEN** 讀取讓撤銷失敗的測試替身，以及把它交給帳號 service 的整合測試
- **THEN** 替身明示宣告它實作「開始登入狀態加撤銷」的介面，`start`、`revoke_all`、`revoke_others` 三個方法各自寫出，沒有 `__getattr__` 與 `Any`；這些整合測試沒有把替身強制轉型成登入狀態 service

#### Scenario: 正式組裝仍交出真的登入狀態 service

- **WHEN** 經正式的依賴組裝建立改密碼、連結密碼、換 Email 驗證、連結 Google、更換 Google 帳號、使用者管理與 Google 登入七個 service
- **THEN** 每一個 service 拿到的登入狀態協作者，型別確切是帳號的登入狀態 service 本身

#### Scenario: 改動中途失敗就全部回到原狀

- **WHEN** 在兩種資料庫上，以測試替身讓改密碼的 `revoke_others`、換 Email 驗證與連結密碼的 `revoke_all` 各失敗一次
- **THEN** 每一次交易都 rollback：密碼、連結、Email 變更與登入狀態都與動作之前相同，回覆與本次之前相同

### Requirement: 受保護的資料集內容只有一個讀取處

除了專管受保護紀錄的那一個資料層檔案，任何程式 MUST NOT import 受保護紀錄的資料模型；除了登記過的計分工作，任何程式 MUST NOT import 計分用的讀取。目前沒有登記任何計分工作。違反時分層檢查 MUST 以非 0 結束。

來源：`AGENTS.md` Hard Rule 6；security-agent-rules S6；ADR-006 D4；#1199 system-design §一般查詢為什麼碰不到。

#### Scenario: 一般程式碰受保護的模型時檢查失敗

- **WHEN** 樣本樹讓資料集版本的資料層、任務的 service 或路由分別 import 受保護紀錄的資料模型
- **THEN** 三種情況檢查都以非 0 結束，並點名那一條契約

#### Scenario: 一般程式用計分的讀取時檢查失敗

- **WHEN** 樣本樹讓任務的 service 或沒有登記的背景工作 import 計分用的讀取
- **THEN** 兩種情況檢查都以非 0 結束，並點名那一條契約

### Requirement: 標記清單的讀取碰不到作答與整個任務的進度

標記清單與標記員工作統計的程式 MUST NOT 使用作答內容的出口、標記進度與整個任務的合計；讀資料集 SHALL 只經樣本編號那一處。違反時檢查 MUST 失敗，並指出檔案與被禁止的來源。

來源：`AGENTS.md` Hard Rule 6；security-agent-rules S4、S5；`system-design.md` §測試怎麼守。

#### Scenario: 三種越界都被擋下

- **WHEN** 樣本程式在標記清單的讀取裡分別使用作答內容的出口、標記進度的合計，以及直接讀資料集
- **THEN** 三種都讓檢查失敗，各指出檔案；現有的程式通過

### Requirement: 標記工作區的讀取碰不到作答與整個任務的進度

標記員的標記工作區三個讀取的程式 MUST NOT 使用作答內容的出口、標記進度與整個任務的合計；讀資料集 SHALL 只經產生樣本文字的那一處。唯一的例外是讀一筆題目時的自己那一份作答，SHALL 只經「目前受派、作者是自己」的那一處；外框與左欄沒有例外。審核員讀受審的答案 SHALL 只經讀一個審核單位的那一處，而且只讀已送出的；送出過的審核內容 SHALL 只經存取它的那一處，而且只由送出審核、「自己送出的審核、定稿卡」與推導爭議項三處使用；票與最後的答案 SHALL 只經存取它們的那一處，而且只由寫裁定（仲裁者的與專案負責人的）、讀裁定的結果、處置例外、最終例外池的表與定稿卡使用；例外收尾 SHALL 只經存取它的那一處，而且只由處置例外、讀裁定的結果與定稿卡使用，其他地方只准數個數；審核的其他程式 MUST NOT 讀作答的資料表、送出過的審核內容、票、最後的答案、例外收尾或受保護的資料，標記員的讀取也 MUST NOT 用到審核的程式；唯一的例外是只回「有沒有人送出過審核」「是不是已定稿」兩個是非的那一個函式，而且 SHALL 只由回答能不能改的那一處使用。檢查 SHALL 從兩種角色的讀取入口沿著匯入找到每一個用到的檔案。違反時檢查 MUST 失敗，並指出檔案與被禁止的來源。

來源：`AGENTS.md` Hard Rule 6；#1317 clarification P5；security-agent-rules S4、S5；`system-design.md` §測試「靜態檢查」；annotation-review-unit `system-design.md` §誰收到什麼；annotation-answer-lock `system-design.md` §分層與類別；annotation-review-submission `system-design.md` §分層與類別；annotation-arbitration `system-design.md` §分層與類別；final-exceptions `system-design.md` §分層與類別；leader-rulings `system-design.md` §分層與類別。

#### Scenario: 工作區的三種越界都被擋下

- **WHEN** 樣本程式在標記工作區的讀取裡分別使用作答內容的出口、標記進度的合計，以及直接讀資料集
- **THEN** 三種都讓檢查失敗，各指出檔案；經另一個中性名稱的檔案間接讀作答也一樣；現有的程式通過

#### Scenario: 讀自己的作答只有一處

- **WHEN** 樣本程式在題目的讀取裡直接查作答的資料表；另一個在左欄的讀取裡使用讀自己作答的那一處
- **THEN** 兩種都讓檢查失敗，指出檔案；現有的程式通過

#### Scenario: 審核讀受審的答案只有一處

- **WHEN** 樣本程式分別在審核的左欄讀作答、在存草稿時讀送出過的審核內容、經另一個中性名稱的檔案讀受保護的資料
- **THEN** 三種都讓檢查失敗，指出檔案與被禁止的來源；現有的程式通過

#### Scenario: 標記員的讀取只問得到兩個是非

- **WHEN** 樣本程式在標記員的讀取裡匯入同一個檔案的另一個函式；另一個在外框的讀取裡直接使用那兩個是非
- **THEN** 兩種都讓檢查失敗，指出檔案與名稱；現有的程式通過

#### Scenario: 讀送出過的審核內容只有兩處

- **WHEN** 樣本程式分別在左欄、外框、存草稿與標記員的讀取裡使用送出過的審核內容，其中一個經另一個中性名稱的檔案
- **THEN** 四種都讓檢查失敗，指出檔案；現有的程式通過

#### Scenario: 讀票與最後的答案只有列出的地方

- **WHEN** 樣本程式分別在左欄、外框、存草稿、審核員的清單與標記員的讀取裡使用票或最後的答案，其中一個經另一個中性名稱的檔案
- **THEN** 五種都讓檢查失敗，指出檔案；現有的程式通過

#### Scenario: 讀例外收尾只有列出的地方

- **WHEN** 樣本程式分別在審核員的左欄、清單、存草稿、任務詳情與標記員的讀取裡使用例外收尾，其中一個經另一個中性名稱的檔案；另一個在專案負責人的讀取裡直接查作答的資料表
- **THEN** 六種都讓檢查失敗，指出檔案；現有的程式通過

#### Scenario: 專案負責人的裁定只經列出的地方

- **WHEN** 樣本程式分別在任務詳情的概覽、成員管理與標記員的讀取裡使用票；另一個在專案負責人的裁定裡直接查作答的資料表，不經讀爭議項的那一處
- **THEN** 四種都讓檢查失敗，指出檔案；現有的程式通過

### Requirement: 審核清單讀作答只有一個出口

審核員清單的讀取 SHALL 只經一個檔案取得作答，而且只有已送出的；從它的 router 與 service 追得到的其他檔案 MUST NOT 讀作答、決策草稿、送出過的審核內容或資料集的內容，樣本的文字只經既有的那一個入口。標記員的清單與工作區 MUST NOT 用到審核清單的任何檔案。分布統計與名稱的算法 MUST NOT 匯入 service、repository、schema 或資料庫。

來源：`AGENTS.md` Hard Rule 6；security-agent-rules S4；`system-design.md` §誰看得到答案、§標記分布統計。

#### Scenario: 審核清單的越界都被擋下

- **WHEN** 分別在審核清單的 service 直接讀作答、讀決策草稿、讀資料集，在標記員的清單匯入審核清單的檔案，在統計的算法匯入 repository，隔一個中性名稱的檔案也各試一次
- **THEN** 檢查每一種都失敗並指出檔案；現在的程式通過
