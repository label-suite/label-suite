# Design

## Context

T1 已分開 unit、integration 和 e2e，F1 已定義 feature 的匯入邊界。OpenSpec 要求前端設計寫出元件位置，實作單也會一起安排測試。這次補上各步驟判定目錄的依據。

## Goals / Non-Goals

**Goals**

- 用業務模組定位後端測試，明列共用測試和 fixture 的位置。
- 用行為和用途判定 feature 內的子目錄，保留前端既有公開入口。
- 把落點寫進規劃與審查，讓新功能和漸進搬移可套用同一套規則。

**Non-Goals**

- 現有程式與測試的實際搬移由 #887、#888 交付。
- 公開 API、測試執行方式與現有 CI 路由維持現況。

## Decisions

1. T1 以測試主責的後端業務模組放置 unit 和 integration。共用基礎設施或共同驗證多模組組裝的測試留在各層根目錄。入口層共用 fixture 留在原層級，模組專用 fixture 在模組內，工廠及跨模組支援函式各有既有目錄。
2. F1 以能一起變更的業務流程為前端分組單位。元件、hooks、測試與專用 helper 同組。還有多個流程使用的 feature 狀態留在 feature 內共用，對外維持根目錄的 `index.ts`。
3. OpenSpec 規則要求 `ui-design.md` 指定元件實際位置，`tasks.md` 同列程式與測試路徑。角色指引連到 F1、T1，程式審查比對規劃、實作和當前文件引用。SDD 文件列出帳號登入和通知偏好的例子。
4. 派工與 OpenSpec 驗證指引對齊現行 `backend-sqlite`、`backend-postgres`、`backend-redis` 工作，要求留下可核對的測試證據。

## Risks / Trade-offs

- 既有檔案可依遷移工作的範圍逐步歸位。新開的檔案直接採用現行規則，搬動時同步引用。
- 業務測試的主責與流程的範圍由規劃及審查核對。現有自動檢查繼續驗證其涵蓋的測試位置和 import 邊界。
