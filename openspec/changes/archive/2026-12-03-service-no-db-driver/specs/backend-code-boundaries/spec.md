# Spec Delta

## ADDED Requirements

### Requirement: 業務模組不得直接匯入資料庫驅動

`app.modules` 下的程式 MUST NOT 直接 import 專案已安裝且分層檢查可解析的資料庫驅動；違反時分層檢查 MUST 以非 0 結束，並指出「Modules do not import database drivers」被違反。業務模組經共用層間接使用驅動 SHALL 不算違規。

來源：issue #922；backend-agent-rules B1；ADR-003 D3。

#### Scenario: Service 直接匯入資料庫驅動時失敗

- **WHEN** 樣本樹中的 service 直接匯入一個受禁止的資料庫驅動並執行後端分層檢查
- **THEN** 檢查以非 0 結束，並指出「Modules do not import database drivers」被違反

#### Scenario: 業務模組經共用層使用驅動時通過

- **WHEN** 業務模組只匯入共用層公開介面，共用層自行使用資料庫驅動，並執行後端分層檢查
- **THEN** 「Modules do not import database drivers」契約通過

## MODIFIED Requirements

### Requirement: 契約集合以數量與名稱比對，並由常駐違規樣本證明有效

後端測試 SHALL 以契約數量與契約名稱集合比對 `backend/pyproject.toml` 的 import 契約，而不是寫死的數字；增、刪或改名任一契約而沒有同步更新預期名稱集合時，測試 MUST 失敗。本 change 之後契約集合為十三條，名稱見下方「契約名稱集合」Scenario。除既有四條外的每一條契約 SHALL 有常駐的違規樣本，在暫存的樣本樹證明違規時分層檢查以非 0 結束，使契約被改寬時下一次 CI 就失敗。

來源：issue #563 工作項 5；Epic #560；issue #922；testing-agent-rules T6、T9；backend-agent-rules B1、B4、B12；clarification Q9；`AGENTS.md` Hard Rule 6；email-celery-worker clarification 技術預設「import 契約」；daily-scheduler clarification T5。

#### Scenario: 契約名稱集合

- **WHEN** 讀取 `backend/pyproject.toml` 的 import 契約名稱
- **THEN** 名稱集合恰為既有四條、「Mail only through its entry」「Outbound HTTP only through its entry」「OIDC only through its entry」「Modules do not import each other」「Only the assembly point imports routers」、「Routers do not import the mail entry」「Mail entry does not import modules」、「Scheduler entry does not import modules」，以及「Modules do not import database drivers」

#### Scenario: 乾淨的樣本樹通過全部契約

- **WHEN** 乾淨的樣本樹執行後端分層檢查
- **THEN** 檢查以結束碼 0 結束，輸出的契約通過數等於設定檔的契約數，且沒有被破壞的契約

#### Scenario: 刪一條契約同時加一條時測試失敗

- **WHEN** 設定檔刪除一條契約並新增另一條，使契約總數不變，執行契約名稱測試
- **THEN** 測試失敗，訊息點名缺少與多出的契約名稱

#### Scenario: 每條新契約都有會失敗的樣本

- **WHEN** 對最初既有四條以外的九條契約各自在樣本樹加入一個違規 import，執行後端分層檢查
- **THEN** 每一個樣本的檢查都以非 0 結束，並點名對應的契約
