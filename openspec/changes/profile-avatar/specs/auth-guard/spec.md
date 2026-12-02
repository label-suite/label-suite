## MODIFIED Requirements

### Requirement: 查詢目前的登入狀態

已登入的呼叫端 SHALL 能以 `GET /api/v1/current-session` 取得自己的身分，回 `200`，`data.user` 恰好含 `id`、`name`、`email`、`role`、`avatarUrl` 五欄，`role` 是這一次從資料庫讀到的系統角色（`user` 或 `super_admin`；Seeder 管理員也是 `super_admin`）。身分 MUST 只來自 `__Host-ls_at` cookie，不讀 `Authorization` 標頭或 query。

來源：規格 01-05 §每一次操作都用最新的身分判定；ADR-004 D1、D2；security-agent-rules S1、S3；PRD §使用者角色 §角色清單；`api-contract.md` §getCurrentSession。

#### Scenario: 平台成員查到自己的身分

- **WHEN** 以平台成員 `user@example.com`（名稱「王小明」、沒有自訂頭像）的登入 cookie 送出 `GET /api/v1/current-session`
- **THEN** 系統回覆 `200`，`data` 恰好是 `{"user": {"id": <字串>, "name": "王小明", "email": "user@example.com", "role": "user", "avatarUrl": null}}`
- **AND** 回應中沒有 `hashedPassword`、`googleSubject`、`credentialVersion`、`isSeeder`、`isActive` 或任何登入狀態識別碼

#### Scenario: Seeder 管理員的角色是系統管理員

- **WHEN** 以初始化指令建立的 Seeder 管理員登入後送出 `GET /api/v1/current-session`
- **THEN** `data.user.role` 為 `"super_admin"`，回應中沒有任何欄位標示他是 Seeder

#### Scenario: 只認 cookie 不認 Authorization 標頭

- **WHEN** 沒有登入 cookie，但帶 `Authorization: Bearer <一張有效的 access token>` 送出 `GET /api/v1/current-session`
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`

#### Scenario: 登入身分只提供自己當前的頭像網址

- **WHEN** 一般成員、系統管理員與 Seeder 管理員分別查詢，目前版本已經改變或移除
- **THEN** 每位只收到自己的五欄身分資料，`avatarUrl` 等於這次個人資料的當前版本或 null，沒有舊網址、內部路徑、測試集或答案欄位。

來源：01-04「上傳頭像後側欄立刻更新」「移除頭像後側欄立刻更新」。
