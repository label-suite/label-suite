# System Design

本次是純前端的顯示變更：任務詳情共用標頭的麵包屑第二節由任務編號改為任務名稱。沒有後端類別、端點、Model、Schema 或 migration 的異動。

## 分層與類別

後端沒有新增或修改任何 Router、Service、Repository、Model 或 Pydantic schema，因此不畫 classDiagram。標頭讀取的既有端點是 `getTask`（`GET /api/v1/tasks/{taskId}`，模組 `task`），既有路徑如下，全部沿用、不改：

- Router：`app/modules/task/router/detail.py` 的 `get_task`，掛 `require_permission(task.detail.view, task_id_param="taskId")`（`app/core/authz.py`，沿用）
- Service：`TaskDetailService.get`
- Repository：`TaskRepository.find_detail`

`getTask` 的回應已有 `name`（同一個 `name` 目前供 h1 使用，見 `endpoint-authorization.mdx` §端點 `getTask` 一列：明列欄位 `id`、`name`、`status`、`annotationStage`、`viewer`）。能看到標頭的角色只有專案負責人與審核員（標記員拿不到 `200`），`name` 對這兩種角色**都不遮蔽**，欄位集合相同。

前端異動範圍（供 tasks 參考，不是後端設計）：`task-detail-header.tsx` 的 `ready` 狀態麵包屑第二節改用 `name`，`task-detail-view.tsx` 的組裝不需新增資料來源；`BreadcrumbPage`（`frontend/src/components/ui/breadcrumb.tsx`）的單行截斷與 `title` 沿用。

## 關鍵情境

本次沒有後端流程變化。唯一的資料讀取是既有的任務詳情讀取，流程不變，只是前端多一處使用既有的 `name`：

### Scenario: 麵包屑顯示任務名稱（03-03-S12）

```mermaid
sequenceDiagram
  participant Client
  participant Authz as require_permission
  participant Router as get_task
  participant Service as TaskDetailService
  participant Repository as TaskRepository
  participant DB
  Client->>Authz: GET /api/v1/tasks/{taskId}（cookie）
  alt 未登入或登入失效
    Authz-->>Client: 401
  else 沒有生效的任務角色或任務不存在、已封存
    Authz-->>Client: 404
  else 只有標記員角色
    Authz-->>Client: 403
  end
  Authz->>Router: 通過
  Router->>Service: get
  Service->>Repository: find_detail
  Repository->>DB: SELECT
  Router-->>Client: 200 envelope（含 name，不遮蔽）
```

載入中、找不到（404）、無權限（403）三種情況沒有任務資料，麵包屑只有「任務管理」（03-03-S349）；切換語言時 `name` 來自任務資料而非翻譯字串，所以不變（03-03-S350）。這些都是前端顯示規則，不影響上面的後端流程。

## 常駐文件異動

本次無常駐文件異動

## 資料模型異動

本次無資料模型異動

## 給使用者的介面說明

本次無共用元件異動

## 權限檢查點

- 沿用 `getTask` 既有的四段授權，不放寬：登入者 → 生效任務成員身分（無則 `404`）→ `task.detail.view` 的格（標記員 `403`）→ 無第 4 步條件。
- 欄位遮蔽：無。`name` 對專案負責人與審核員一律回傳。
- 測試集答案：`getTask` 不讀標記結果、標準答案、資料集或測試集辨識資訊；麵包屑只多顯示 `name`，沒有答案或測試集辨識資訊（答案：無）。

## 待決問題（延續自 system-analysis.md，本角色不決定）

| #   | 問題（摘要）                                                                                                  | 與 SD 的關係   |
| :-- | :------------------------------------------------------------------------------------------------------------ | :------------- |
| 1   | 任務名稱含前後空白、極長無空格字串或換行時，是否在麵包屑正規化                                                | 承接 sa 待決 1 |
| 2   | S334 e2e 長名稱種子的來源（種子 API 或改名）                                                                  | 承接 sa 待決 2 |
| 3   | `breadcrumb.test.tsx`、`breadcrumbSampleIdentifier` 是否改為中性命名                                          | 承接 sa 待決 3 |
| 4   | 原型 `task-detail.html` 殘留 Q56 註解由誰處理                                                                 | 承接 sa 待決 4 |
| 5   | S350 切換語言的驗證層級（單元或 e2e）                                                                         | 承接 sa 待決 5 |
| 6   | 「找不到任務時標頭不顯示任務名稱」Scenario 措辭是否同步                                                       | 承接 sa 待決 6 |
| 7   | `name` 為空字串時麵包屑第二節的處理；後端契約下 `name` 是否保證非空，需以任務建立的驗證規則確認，本角色未決定 | 承接 sa 待決 7 |
