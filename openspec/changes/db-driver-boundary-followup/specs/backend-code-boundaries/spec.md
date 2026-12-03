# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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

## RENAMED Requirements

- FROM: `業務模組不得直接匯入資料庫驅動`
- TO: `只有共用核心可直接匯入資料庫驅動`
