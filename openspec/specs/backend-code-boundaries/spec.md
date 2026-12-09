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

`app/modules/` 底下的任兩個業務模組 MUST NOT 互相 import，不分 router、service、repository、models 或 schemas；違反時分層檢查 MUST 以非 0 結束，並指出被違反的契約與 import 鏈。契約 SHALL 涵蓋每個現有與日後新增的模組，不需逐一列名。`app/main.py` 同時 import 多個模組不算違反。需要跨模組共用的功能只能由呼叫端模組實際做 import 的 service 子模組 import 被呼叫模組的 service 公開介面，並逐條放行；目前恰有一條放行：`app.modules.admin.service.operation_log -> app.modules.account.service`（操作紀錄讀操作者名稱），其他任何跨模組 import 仍使檢查失敗。

來源：issue #563 工作項 2、5；Epic #560；backend-agent-rules B1、B12（新）；ADR-003 D3、D12、§待決 第 1、2 列；clarification Q2、Q5；role-settings clarification Q11、Q12（#729）。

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

契約若以 `ignore_imports` 放行某條 import，設定檔 MUST 把 `ignore_imports` 寫成多行陣列、每條放行各佔一行，且每一條放行 MUST 在緊接其上的註解寫明理由與來源（issue 編號或規則編號）；單行陣列含任一條放行，或任一條缺理由與來源，後端測試 MUST 失敗並指出該條。任何契約 MUST NOT 設定關閉「放行項已不存在」警示的選項，設定時後端測試 MUST 失敗；因此放行項在其所指的 import 不再存在時，分層檢查 MUST 以非 0 結束。目前恰有一條豁免，在「Modules do not import each other」契約，沒有白名單。

來源：issue #563 工作項 4；Epic #560；backend-agent-rules B12（新）；clarification Q6、N6；system-design §Q6；role-settings clarification Q12（#729）。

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

- **WHEN** 在本 change 合併時的 `backend/pyproject.toml` 執行豁免註解測試，檢查「Modules do not import each other」以外的每一條契約
- **THEN** 測試通過，這些契約都沒有 `ignore_imports`

#### Scenario: 既有設定只有一條豁免

- **WHEN** 在本 change 合併時的 `backend/pyproject.toml` 執行豁免註解測試
- **THEN** 測試通過；只有「Modules do not import each other」契約有 `ignore_imports`，恰為一條 `app.modules.admin.service.operation_log -> app.modules.account.service`，其上註解含 `#729` 與 `D12`

### Requirement: 契約集合以數量與名稱比對，並由常駐違規樣本證明有效

後端測試 SHALL 以契約數量與契約名稱集合比對 `backend/pyproject.toml` 的 import 契約，而不是寫死的數字；增、刪或改名任一契約而沒有同步更新預期名稱集合時，測試 MUST 失敗。本 change 之後契約集合為十三條，名稱見下方「契約名稱集合」Scenario。除既有四條外的每一條契約 SHALL 有常駐的違規樣本，在暫存的樣本樹證明違規時分層檢查以非 0 結束，使契約被改寬時下一次 CI 就失敗。

來源：issue #563 工作項 5；Epic #560；issue #929；testing-agent-rules T6、T9；backend-agent-rules B1、B4、B12；clarification Q9；`AGENTS.md` Hard Rule 6；email-celery-worker clarification 技術預設「import 契約」；daily-scheduler clarification T5。

#### Scenario: 契約名稱集合

- **WHEN** 讀取 `backend/pyproject.toml` 的 import 契約名稱
- **THEN** 名稱集合恰為既有四條、「Mail only through its entry」「Outbound HTTP only through its entry」「OIDC only through its entry」「Modules do not import each other」「Only the assembly point imports routers」、「Routers do not import the mail entry」「Mail entry does not import modules」、「Scheduler entry does not import modules」，以及「Only core imports database drivers」

#### Scenario: 乾淨的樣本樹通過全部契約

- **WHEN** 乾淨的樣本樹執行後端分層檢查
- **THEN** 檢查以結束碼 0 結束，輸出的契約通過數等於設定檔的契約數，且沒有被破壞的契約

#### Scenario: 刪一條契約同時加一條時測試失敗

- **WHEN** 設定檔刪除一條契約並新增另一條，使契約總數不變，執行契約名稱測試
- **THEN** 測試失敗，訊息點名缺少與多出的契約名稱

#### Scenario: 每條新契約都有會失敗的樣本

- **WHEN** 對最初既有四條以外的九條契約各自在樣本樹加入一個違規 import，執行後端分層檢查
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
