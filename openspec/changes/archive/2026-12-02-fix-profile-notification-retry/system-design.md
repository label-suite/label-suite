# System Design

## 分層與類別

個人設定頁在通知區塊內重試時，沿用帳號模組的 `getNotificationPreferences`。Router 呼叫 `NotificationPreferenceService`，由 service 透過 `NotificationPreferenceRepository` 查詢當前帳號。Service 依平台事件清單補齊未儲存的事件，預設開啟兩個通知頻道。讀取流程沒有寫入。

本次僅調整前端對通知讀取狀態的呈現與其他表單的掛載。Router、Service、Repository、Model 和 Pydantic schema 均無異動，既有類別圖見 `docs/diagrams/architecture/backend-modules.mdx` §account。

## 關鍵情境

### Scenario: 通知偏好讀取失敗後重試保留其他表單草稿

區塊內按下「重試」會再送出既有的 `GET /api/v1/notification-preferences`。草稿留在各表單的前端狀態，無須隨請求送出。以下為既有的成功讀取路徑。驗收可模擬暫時性讀取失敗，確認前端收到失敗回應後仍可再次重試。

```mermaid
sequenceDiagram
  participant Client
  participant Router as 帳號模組 Router
  participant Auth as account.profile.view
  participant Service as NotificationPreferenceService
  participant Repository as NotificationPreferenceRepository
  participant DB
  Client->>Router: GET /api/v1/notification-preferences
  Router->>Auth: 檢查當前登入者與讀取權限
  Auth-->>Router: AccessGrant
  Router->>Service: get(grant.principal.user_id)
  Service->>Repository: list_for_user(user_id)
  Repository->>DB: 查詢該帳號的通知偏好
  DB-->>Repository: 該帳號已儲存的偏好
  Repository-->>Service: 偏好列
  Service-->>Router: NotificationPreferencesData
  Router-->>Client: 200 ApiResponse envelope
```

## 常駐文件異動

本次無常駐文件異動

## 資料模型異動

本次無資料模型異動

## 權限檢查點

- 每次讀取由後端的 `account.profile.view` 依賴驗證登入者及其當前權限，對應 PRD 權限矩陣「01 帳號」的 `R (o)`。平台成員、系統管理員（含 Seeder 管理員）僅能讀取自身設定。查詢用的帳號識別碼取自 `grant.principal.user_id`。
- 成功回應只包含可設定的事件鍵及應用程式內通知、電子郵件兩項開關，未包含帳號識別碼。此流程只查通知偏好，與任務、資料集及測試集答案無關。
