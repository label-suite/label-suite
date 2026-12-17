# System Design

本 change 的後端提供設定分頁「標記說明」「抽樣設定」「審核設定」三個區塊的讀取與儲存、成員管理分頁的八個端點，以及兩個不帶任務的端點（受邀者接受邀請、登入者的任務角色彙總）。三個設定區塊沿用 #764 已落地的寫入骨架（revision 前置條件、條件式 `UPDATE`、全有或全無、0 列時重讀說明原因、錯誤不回送呼叫端的值或鍵）；成員管理只改成員狀態與審核員名冊，並定義「成員被停用或移除時」的交接點，交給之後的標記作業與審核的 change。

照已定案的三件事寫：目錄是模組內分層（`app/modules/task/`、`app/modules/account/`），成功回應包一層 envelope（附件下載是檔案，屬明文例外），路徑前綴 `/api/v1`。

**維護者 2026-12-17 的兩個裁定照寫**（issue #766 留言）：

1. 標記與審核的作業資料還不存在。本 change 只改成員狀態與審核員名冊，並定義交接點 `MEMBERSHIP_LAPSE_HANDLERS`（停用、移除時在同一個交易裡呼叫）與讀數字的 `TaskWorkloadReader`（目前一律回零）；作業退回、草稿作廢、審核負荷與兩個池子的真實數字移交 #772、#780、#781（§關鍵情境 的對照表逐列寫出 partial 或 moved）。
2. 指標與預設門檻登錄表不存在，另開 #1115。抽樣設定不含門檻：沒有 `target_agreement_overrides` 欄、沒有指標清單、`plan_resets` 不加門檻；S125–S128、S148、S151 移交 #1115，S121 的門檻那一半 partial。

**其餘 21 條 system-analysis 待決已由 clarification.md 的 Q6–Q12 逐條裁定**（§system-analysis 待決的處理，狀態欄標明對應的 Q）：設定區塊沿用 #764 的做法；接受邀請等於「用受邀的 Email 登入」，不在本 change 新增帳號流程；未封存的任務在任何狀態都能異動成員；重新啟用審核員照畫面 7 恢復名冊勾選；Hard Rule 5、6 照舊。

## 分層與類別

### 元件清單

| 層          | 元件                                                                                                                                                                                                                                              | 新增／修改／沿用                      | 職責                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| :---------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Router      | `app/modules/task/router/settings_sections.py`                                                                                                                                                                                                    | 新增                                  | `update_task_guideline`（multipart）、`get_task_guideline_attachment`（檔案串流）、`update_task_sampling`、`get_task_review_roster`、`update_task_review_roster`；授權依賴先於 body，寫入不宣告 `Body` 參數，授權通過後才以有上限的方式讀 body；任務編號取自 `grant.task_id`                                                                                                                                                         |
| Router      | `app/modules/task/router/members.py`                                                                                                                                                                                                              | 新增                                  | 成員管理的八個 handler，掛 `require_permission(task.members.manage, task_id_param="taskId")`                                                                                                                                                                                                                                                                                                                                         |
| Router      | `app/modules/task/router/self_service.py`                                                                                                                                                                                                         | 新增                                  | `create_task_invitation_acceptance`、`get_task_role_summary`，只依賴 `get_current_principal`，沒有任務路徑參數                                                                                                                                                                                                                                                                                                                       |
| Router      | `app/modules/task/router/__init__.py`                                                                                                                                                                                                             | 修改                                  | 組進三個新 router，`OPENAPI_COMPONENT_MODELS` 加新的請求模型                                                                                                                                                                                                                                                                                                                                                                         |
| Router      | `app/modules/task/router/settings.py` 的 `_read_body`；`creation_form.py` 的 `declared_size`、`bounded_chunks` 與 multipart 解析                                                                                                                  | 沿用（`_read_body` 改成模組內可共用） | JSON 寫入的有上限讀取與 `422` 的路徑截斷（`request_paths.declared_loc`）；標記說明的 multipart 沿用建立任務那一套解析，只收一段 `payload` 與兩組附件                                                                                                                                                                                                                                                                                 |
| Router 組裝 | `app/main.py` 的 `OPENAPI_TAGS` 中 `task` 的說明                                                                                                                                                                                                  | 修改                                  | 說明加上任務成員                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Service     | `service/settings.py` 的 `TaskSettingsService.detail`                                                                                                                                                                                             | 修改                                  | 回應多 `guideline`、`sampling`、`review`、`resetSettings` 四組                                                                                                                                                                                                                                                                                                                                                                       |
| Service     | `service/settings_update.py` 的 `TaskSettingsUpdateService`                                                                                                                                                                                       | 修改                                  | `update_basic_info` 重設抽樣筆數時把 `sampling_value` 加進 `reset_setting_keys`；`_refusal` 改呼叫共用的 `explain_refusal`                                                                                                                                                                                                                                                                                                           |
| Service     | `service/guideline_update.py` 的 `TaskGuidelineUpdateService`、依賴工廠                                                                                                                                                                           | 新增                                  | `update(grant, form)`、`attachment(grant, version_no, group, index)`                                                                                                                                                                                                                                                                                                                                                                 |
| Service     | `service/section_update.py` 的 `TaskSectionUpdateService`、依賴工廠                                                                                                                                                                               | 新增                                  | `update_sampling`、`review_roster`、`update_review_roster`                                                                                                                                                                                                                                                                                                                                                                           |
| Service     | `service/refusal.py` 的 `explain_refusal`                                                                                                                                                                                                         | 新增（從 `_refusal` 抽出）            | 條件式寫入 0 列時重讀任務與生效角色，依序丟 `NotFoundError`、`PermissionDeniedError`、狀態錯誤、`TaskSettingsConflictError`                                                                                                                                                                                                                                                                                                          |
| Service     | `service/conditions.py`                                                                                                                                                                                                                           | 修改                                  | `TaskDraftCondition` 改成 `TaskStatusCondition(allowed, refusal)`；`TASK_DRAFT_ONLY` 名稱與行為不變；新增 `TASK_GUIDELINE_WRITABLE`（草稿、等待 IAA 確認）                                                                                                                                                                                                                                                                           |
| Service     | `service/members.py` 的 `TaskMemberService`、依賴工廠                                                                                                                                                                                             | 新增                                  | `overview`、`search`、`add`、`set_status`、`remove`、`impact`、`remove_invitation`                                                                                                                                                                                                                                                                                                                                                   |
| Service     | `service/member_invitations.py` 的 `TaskMemberInvitationService`、依賴工廠                                                                                                                                                                        | 新增                                  | `invite(grant, request)`（寄出才寫）、`accept(principal, token)`                                                                                                                                                                                                                                                                                                                                                                     |
| Service     | `service/member_directory.py`                                                                                                                                                                                                                     | 新增                                  | 本模組呼叫 `account` 三個新公開函式的唯一一處，回本模組的 `MemberAccount` 值物件                                                                                                                                                                                                                                                                                                                                                     |
| Service     | `service/member_lapse.py`                                                                                                                                                                                                                         | 新增                                  | `MembershipLapse`（frozen dataclass）、Protocol `MembershipLapseHandler`、`MEMBERSHIP_LAPSE_HANDLERS: tuple[MembershipLapseHandler, ...] = ()`                                                                                                                                                                                                                                                                                       |
| Service     | `service/workload.py`                                                                                                                                                                                                                             | 新增                                  | Protocol `TaskWorkloadReader`、`OpenWork`、`ReviewPools`、`NoWorkRecorded`、`TASK_WORKLOAD = NoWorkRecorded()`                                                                                                                                                                                                                                                                                                                       |
| Service     | `service/invitation_mail.py` 的 `TaskInvitationMailComposer`                                                                                                                                                                                      | 新增                                  | 中英並列的邀請信，插入的值經 `html.escape`                                                                                                                                                                                                                                                                                                                                                                                           |
| Service     | `service/role_summary.py` 的 `TaskRoleSummaryService`                                                                                                                                                                                             | 新增                                  | `summarize(principal)`                                                                                                                                                                                                                                                                                                                                                                                                               |
| Service     | `service/memberships.py` 的 `TaskRoleReader`                                                                                                                                                                                                      | 沿用                                  | 授權第 2 步；`explain_refusal` 重讀生效角色                                                                                                                                                                                                                                                                                                                                                                                          |
| Repository  | `repository/settings.py` 的 `TaskSettingsRepository`                                                                                                                                                                                              | 修改                                  | `find_settings` 多讀 `min_annotators`、`isolation_enabled`、`force_guideline`、`reset_setting_keys`、`current_guideline_version_id`；`TaskCurrentValues` 加 `reset_setting_keys`                                                                                                                                                                                                                                                     |
| Repository  | `repository/sections.py` 的 `TaskSectionRepository`                                                                                                                                                                                               | 新增                                  | `find_guideline`、`update_guideline`、`add_guideline_version`、`update_sampling`、`last_isolation_change`                                                                                                                                                                                                                                                                                                                            |
| Repository  | `repository/rosters.py` 的 `ReviewRosterRepository`                                                                                                                                                                                               | 新增                                  | `effective`、`counts`、`replace_active`、`delete_for`                                                                                                                                                                                                                                                                                                                                                                                |
| Repository  | `repository/memberships.py` 的 `TaskMembershipRepository`、`active_membership`                                                                                                                                                                    | 修改（加讀取）                        | 加 `page_members`、`find_member`、`active_count`、`holders`、`active_task_counts`、`held_roles`；`active_membership` 沿用                                                                                                                                                                                                                                                                                                            |
| Repository  | `repository/member_writes.py` 的 `TaskMemberWriteRepository`                                                                                                                                                                                      | 新增                                  | `lock_task`、`add_active`、`set_status`、`mark_removed`                                                                                                                                                                                                                                                                                                                                                                              |
| Repository  | `repository/invitations.py` 的 `TaskInvitationRepository`                                                                                                                                                                                         | 新增                                  | `add`、`find_by_token_hash`、`find`、`pending_exists`、`delete`、`delete_matching`                                                                                                                                                                                                                                                                                                                                                   |
| Repository  | `repository/listing.py` 的 `TaskRepository.find_for_archive`                                                                                                                                                                                      | 沿用                                  | `TaskStatusCondition` 與 `explain_refusal` 讀未封存任務的狀態                                                                                                                                                                                                                                                                                                                                                                        |
| Model       | `models/tasks.py` 的 `Task`                                                                                                                                                                                                                       | 修改                                  | 加 `min_annotators`、`reset_setting_keys`                                                                                                                                                                                                                                                                                                                                                                                            |
| Model       | `models/memberships.py` 的 `TaskMembership`                                                                                                                                                                                                       | 修改                                  | 加唯一索引 `uq_task_membership_task_id_id`                                                                                                                                                                                                                                                                                                                                                                                           |
| Model       | `models/rosters.py` 的 `TaskReviewerRosterMember`、`models/invitations.py` 的 `TaskMemberInvitation` 與常數 `ASSIGNABLE_TASK_ROLES`（`reviewer`、`annotator`，由 `core.permissions.TASK_ROLES` 篩出；邀請的 CHECK、請求模型的 `taskRole` 都讀它） | 新增                                  | 見 §資料模型異動                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Model       | `models/guideline_versions.py` 的 `TaskGuidelineVersion`                                                                                                                                                                                          | 沿用                                  | 不改欄位                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Schemas     | `schemas/settings.py`                                                                                                                                                                                                                             | 修改                                  | 回應加 `TaskGuidelineData`、`TaskGuidelineGroupData`、`TaskGuidelineAttachmentData`、`TaskSamplingData`、`TaskIsolationChangeData`、`TaskReviewSummaryData`、`TaskReviewRosterData`、`TaskReviewRosterEligibleData`；請求加 `TaskGuidelineFields`、`TaskSamplingUpdate`、`TaskReviewRosterUpdate`、`TaskReviewRosterEntry`                                                                                                           |
| Schemas     | `schemas/members.py`、`schemas/self_service.py`                                                                                                                                                                                                   | 新增                                  | 見 §端點一覽                                                                                                                                                                                                                                                                                                                                                                                                                         |
| 錯誤        | `errors.py`                                                                                                                                                                                                                                       | 修改                                  | 新增 `TaskGuidelineLockedError`、`TaskIsolationOffUnconfirmedError`、`TaskMemberDuplicateError`、`TaskMemberAccountUnavailableError`、`TaskLastLeaderError`、`TaskMemberInvitationUnavailableError`、`TaskMemberInvitationNotSentError`、`TaskMemberInvalidError`；沿用 `TaskNotDraftError`、`TaskSettingsInvalidError`、`TaskSettingsConflictError`、`TaskSettingsRequestTooLargeError`。碼、訊息鍵與 HTTP 狀態由 api-contract 定稿 |
| 設定        | `guideline_attachments.py`、`creation_options.py` 的三個指引上限                                                                                                                                                                                  | 沿用                                  | 附件格式與內容檢查、10,000 字、10 個、20 MB                                                                                                                                                                                                                                                                                                                                                                                          |
| 跨模組      | `app/modules/account/service/member_accounts.py`                                                                                                                                                                                                  | 新增（`account` 模組）                | `member_accounts`、`member_account_by_email`、`search_member_accounts` 與 `MemberAccount`；由 `account/service/__init__.py` 匯出；以 `UserRepository` 的新查詢完成                                                                                                                                                                                                                                                                   |
| 跨模組      | `app/modules/account/repository/users.py` 的 `UserRepository`                                                                                                                                                                                     | 修改（`account` 模組）                | 加 `member_rows(user_ids)`、`member_row_by_email(normalized)`、`search_members(keyword, exclude_ids, limit)`                                                                                                                                                                                                                                                                                                                         |
| 跨模組      | `account` service 的 `actor_names`                                                                                                                                                                                                                | 沿用                                  | 隔離異動的操作者姓名（`service/settings.py` 既有的那一條 `ignore_imports`）                                                                                                                                                                                                                                                                                                                                                          |
| core        | `app/core/audit_registry.py` 的 `AUDIT_ACTIONS`                                                                                                                                                                                                   | 修改（加一筆登錄）                    | `task.isolation_changed`，見 §給使用者的介面說明                                                                                                                                                                                                                                                                                                                                                                                     |
| core        | `app/core/authz.py` 的 `require_permission`、`AccessCondition`、`PermissionDeniedError`；`app/core/auth.py` 的 `get_current_principal`、`Principal`                                                                                               | 沿用                                  | 授權四段與只認登入者的兩個端點                                                                                                                                                                                                                                                                                                                                                                                                       |
| core        | `app/core/audit.py` 的 `AuditRecorder`、`AuditEntry`、`AuditActor`、`AuditEvent`、`summary_view`                                                                                                                                                  | 沿用                                  | 寫與讀隔離異動                                                                                                                                                                                                                                                                                                                                                                                                                       |
| core        | `app/core/upload_storage.py` 的 `UploadStorage`、`UploadBatch`                                                                                                                                                                                    | 沿用                                  | 新附件的 stage、publish、retain、rollback 與下載時的 `open`                                                                                                                                                                                                                                                                                                                                                                          |
| core        | `app/core/tokens.py` 的 `new_opaque_token`、`hash_token`；`app/core/email_identity.py` 的 `normalize_email`、`email_has_valid_shape`                                                                                                              | 沿用                                  | 邀請代碼與 Email                                                                                                                                                                                                                                                                                                                                                                                                                     |
| core        | `app/core/errors.py`、`envelope.py`、`schemas.py`（`PaginatedResponse`、`RequestModel`、`ResponseModel`、`Timestamp`）、`clock.py`、`config.py`（`Settings.mail_configured()`、`public_base_url`）                                                | 沿用                                  | 錯誤、外層、分頁、時間與設定                                                                                                                                                                                                                                                                                                                                                                                                         |
| mail        | `app/mail` 的 `MailService.send_now`、`MailMessage`、`OutcomeStatus`                                                                                                                                                                              | 沿用                                  | 寄邀請信                                                                                                                                                                                                                                                                                                                                                                                                                             |

**新增前搜過什麼**（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）：

- 第 4 步的狀態條件：`service/conditions.py` 已有 `TaskDraftCondition`，只差放行集合不同；改成帶參數的 `TaskStatusCondition`，不另寫一個類別。`app/core/authz.py` 的 `conditions=` 掛點沿用，不改 `core`。
- 0 列時說明原因：`TaskSettingsUpdateService._refusal` 與 `TaskArchiveService._refusal` 是同一個模式；三個新儲存與成員異動都需要，抽成 `service/refusal.py` 的函式，`_refusal` 改呼叫它（行為不變）。
- 有上限讀 body：`creation_form.py` 已公開 `declared_size`、`bounded_chunks`，`router/settings.py` 已有 `_read_body`；JSON 寫入直接用，標記說明的 multipart 用建立任務的解析（同樣的兩組附件、同樣的上限）。
- 附件政策與儲存：`guideline_attachments.py` 的 `GUIDELINE_ATTACHMENT_POLICY`、`guideline_scope` 與 `TaskCreateService` 的 stage → publish → commit → retain 順序直接沿用。
- 指引版本與摘要：`task_create_payload.content_digest` 與建立任務寫 v1 的欄位組法沿用；版本號「讀最大值加一」照 `add_config_version` 寫。
- 寄信：`account` 的 `UserInvitationService` 是「唯讀檢查、結束交易、`send_now` 一次、寄出才開新交易寫入」的既有做法（B4 的明文例外），邀請照它寫；`MailService` 不改。
- 代碼：`core.tokens.new_opaque_token`、`hash_token` 已是設定密碼連結用的那一組，不另寫。
- Email：`core.email_identity.normalize_email`、`email_has_valid_shape` 是 `users.email` 判重與註冊共用的正規化，邀請與比對都用它。
- 帳號讀取：`account` 已有 `actor_names`（只有姓名與短碼），成員清單與搜尋還要 Email 與帳號狀態，所以加 `member_accounts.py`；搜尋的 LIKE 跳脫照 `ManagedUserRepository._contains` 的規則寫在 `account` 的 repository 裡，不在 `task` 讀 `users`。
- 稽核讀取：`admin` 的 `operation_log.py` 已直接讀 `core.audit.AuditEvent` 並以 `summary_view` 取值；`last_isolation_change` 照它。
- 任務角色讀取：`active_membership(user_id)` 是唯一的「生效成員」條件，`held_roles` 直接用它。
- 審核名冊：字典已有 `task_reviewer_roster_member` 的候選結構（`can_arbitrate` 表達子集合），照字典落地，不另設一張仲裁者表。

**跨模組取用**（[ADR-003 D12](../../../docs/development/adr/003-backend-architecture.mdx#d12-跨模組呼叫只走-service-對-service-的公開函式)、[D13](../../../docs/development/adr/003-backend-architecture.mdx#d13-稽核紀錄的-model-與寫入函式放在-core)、[ADR-004 D6](../../../docs/development/adr/004-auth-and-security.mdx#d6-權限矩陣當授權輸入)）：

- `task` → `account`：只經 `service/member_directory.py` 以 `import app.modules.account.service as account_service` 呼叫 `search_member_accounts`、`member_accounts`、`member_account_by_email`，對應 `backend-modules.mdx` §預期的跨模組呼叫 第 1 列。`backend/pyproject.toml` 的 independence 契約加一條：

  ```toml
  # Member management reads accounts through account_service's member functions; users belong to account (#766, ADR-003 D12).
  "app.modules.task.service.member_directory -> app.modules.account.service",
  ```

  隔離異動的操作者姓名在 `service/settings.py`，沿用既有那一條。不直接讀 `users` 表或 `account` 的 repository、model。

- **不新增 `account` → `task`**：受邀者接受邀請做成 `task` 的端點，由前端在登入完成後（或已登入的人點了連結時）呼叫，`account` 的登入流程不知道邀請存在（`backend-modules.mdx` §待決 第 3 列因此移除）。
- 稽核寫入走 `app/core/audit.py` 的 `AuditRecorder`；權限檢查走 `app/core/authz.py` 的 `require_permission`；表的歸屬照 `backend-modules.mdx` §預定模組與資料表歸屬：`task`、`task_guideline_version`、`task_membership`、`task_reviewer_roster_member` 與新的 `task_member_invitation` 都屬 `task`，`audit_events` 屬 `core`，`users` 屬 `account`。
- 寄信走 `app.mail`；`router` 不 import `app.mail`（既有契約 `Routers do not import the mail entry`）。

### Class Diagram

**設定分頁三個區塊**（`<<修改>>` 標在既有類別；其餘為新增）：

```mermaid
classDiagram
  direction LR
  class TaskSettingsSectionsRouter {
    <<router settings_sections.py 新增>>
    +update_task_guideline(request Request, response Response, _task_id UUID, grant AccessGrant, service TaskGuidelineUpdateService) ApiResponse~TaskSettingsDetailData~
    +get_task_guideline_attachment(_task_id UUID, version_no int, group GuidelineGroup, index int, grant AccessGrant, service TaskGuidelineUpdateService) StreamingResponse
    +update_task_sampling(request Request, response Response, _task_id UUID, grant AccessGrant, service TaskSectionUpdateService) ApiResponse~TaskSettingsDetailData~
    +get_task_review_roster(request Request, response Response, _task_id UUID, grant AccessGrant, service TaskSectionUpdateService) ApiResponse~TaskReviewRosterData~
    +update_task_review_roster(request Request, response Response, _task_id UUID, grant AccessGrant, service TaskSectionUpdateService) ApiResponse~TaskSettingsDetailData~
  }
  class TaskSettingsRouter {
    <<router settings.py 沿用>>
    +get_task_settings_detail(request Request, response Response, _task_id UUID, grant AccessGrant, service TaskSettingsService) ApiResponse~TaskSettingsDetailData~
    -_read_body(request Request, model type) RequestModel
  }
  class TaskSettingsService {
    <<service settings.py 修改>>
    +detail(grant AccessGrant) TaskSettingsDetailData
  }
  class TaskSettingsUpdateService {
    <<service settings_update.py 修改>>
    +update_basic_info(grant AccessGrant, update TaskBasicInfoUpdate, locale str) TaskSettingsDetailData
  }
  class TaskGuidelineUpdateService {
    <<service guideline_update.py>>
    +update(grant AccessGrant, form TaskGuidelineForm) TaskSettingsDetailData
    +attachment(grant AccessGrant, version_no int, group GuidelineGroup, index int) GuidelineAttachmentFile
  }
  class TaskSectionUpdateService {
    <<service section_update.py>>
    +update_sampling(grant AccessGrant, update TaskSamplingUpdate) TaskSettingsDetailData
    +review_roster(grant AccessGrant) TaskReviewRosterData
    +update_review_roster(grant AccessGrant, update TaskReviewRosterUpdate) TaskSettingsDetailData
  }
  class explain_refusal {
    <<service refusal.py>>
    +explain_refusal(db AsyncSession, roles TaskRoleReader, grant AccessGrant, task_id UUID, allowed frozenset~TaskStatus~, refusal type~AppError~) NoReturn
  }
  class TaskStatusCondition {
    <<service conditions.py 修改>>
    +kind ConditionKind
    +allowed frozenset~TaskStatus~
    +refusal type~AppError~
    +check(context AccessContext, db AsyncSession) None
  }
  class TaskSettingsRepository {
    <<repository settings.py 修改>>
    +find_settings(task_id UUID) TaskSettingsRow | None
    +update_current(task_id UUID, expected_updated_at datetime, leader_user_id UUID, values TaskCurrentValues, now datetime) bool
  }
  class TaskSectionRepository {
    <<repository sections.py>>
    +find_guideline(task_id UUID, version_no int | None) GuidelineRow | None
    +update_guideline(task_id UUID, expected_updated_at datetime, leader_user_id UUID, allowed frozenset~TaskStatus~, values GuidelineValues, now datetime) bool
    +add_guideline_version(task_id UUID, version_id UUID, contents GuidelineContents, digest str, now datetime) int
    +update_sampling(task_id UUID, expected_updated_at datetime, leader_user_id UUID, values SamplingValues, now datetime) bool
    +last_isolation_change(task_id UUID) AuditEvent | None
  }
  class ReviewRosterRepository {
    <<repository rosters.py>>
    +effective(task_id UUID) list~RosterRow~
    +counts(task_id UUID) RosterCounts
    +replace_active(task_id UUID, entries Sequence~RosterEntry~) None
    +delete_for(task_id UUID, membership_id UUID) None
  }
  class Task {
    <<model 修改>>
    +id UUID
    +current_guideline_version_id UUID
    +sampling_value int
    +min_annotators int
    +isolation_enabled bool
    +force_guideline bool
    +reset_setting_keys list~str~
    +status str
    +archived_at datetime | None
    +updated_at datetime
  }
  class TaskGuidelineVersion {
    <<model 沿用>>
    +id UUID
    +task_id UUID
    +version_no int
    +annotator_guideline_text str
    +annotator_guideline_assets list
    +reviewer_guideline_text str
    +reviewer_guideline_assets list
    +content_digest str
    +created_at datetime
  }
  class TaskReviewerRosterMember {
    <<model rosters.py>>
    +task_id UUID
    +reviewer_membership_id UUID
    +can_arbitrate bool
    +sort_order int
  }
  class AccessCondition {
    <<Protocol core.authz 沿用>>
  }
  class AuditRecorder {
    <<core audit 沿用>>
    +record(session AsyncSession, entry AuditEntry) AuditEvent | None
  }
  class UploadStorage {
    <<core upload_storage 沿用>>
    +begin(scope UploadScope) UploadBatch
    +open(scope UploadScope, object_key str) BinaryIO
  }
  class actor_names {
    <<account service 沿用，跨模組>>
  }
  TaskSettingsSectionsRouter --> TaskGuidelineUpdateService
  TaskSettingsSectionsRouter --> TaskSectionUpdateService
  TaskSettingsSectionsRouter ..> TaskStatusCondition : require_permission(conditions=)
  TaskSettingsRouter --> TaskSettingsService
  TaskStatusCondition ..|> AccessCondition
  TaskGuidelineUpdateService --> TaskSectionRepository
  TaskGuidelineUpdateService --> UploadStorage
  TaskGuidelineUpdateService --> TaskSettingsService
  TaskGuidelineUpdateService ..> explain_refusal
  TaskSectionUpdateService --> TaskSettingsRepository
  TaskSectionUpdateService --> TaskSectionRepository
  TaskSectionUpdateService --> ReviewRosterRepository
  TaskSectionUpdateService --> AuditRecorder
  TaskSectionUpdateService --> TaskSettingsService
  TaskSectionUpdateService ..> explain_refusal
  TaskSettingsUpdateService ..> explain_refusal
  TaskSettingsService --> TaskSettingsRepository
  TaskSettingsService --> TaskSectionRepository
  TaskSettingsService --> ReviewRosterRepository
  TaskSettingsService ..> actor_names
  TaskSectionRepository ..> Task
  TaskSectionRepository ..> TaskGuidelineVersion
  ReviewRosterRepository ..> TaskReviewerRosterMember
```

**成員管理、接受邀請與任務角色彙總**：

```mermaid
classDiagram
  direction LR
  class TaskMembersRouter {
    <<router members.py>>
    +get_task_member_overview(request Request, response Response, _task_id UUID, grant AccessGrant, limit int, offset int, service TaskMemberService) ApiResponse~TaskMemberOverviewData~
    +get_task_member_search(request Request, response Response, _task_id UUID, grant AccessGrant, keyword str, task_role AssignableRole, service TaskMemberService) ApiResponse~TaskMemberSearchData~
    +create_task_membership(request Request, response Response, _task_id UUID, grant AccessGrant, service TaskMemberService) ApiResponse~TaskMemberData~
    +update_task_membership_status(request Request, response Response, _task_id UUID, membership_id UUID, grant AccessGrant, service TaskMemberService) ApiResponse~TaskMemberData~
    +delete_task_membership(_task_id UUID, membership_id UUID, grant AccessGrant, service TaskMemberService) Response
    +get_task_membership_impact(request Request, response Response, _task_id UUID, membership_id UUID, grant AccessGrant, service TaskMemberService) ApiResponse~TaskMembershipImpactData~
    +create_task_member_invitation(request Request, response Response, _task_id UUID, grant AccessGrant, service TaskMemberInvitationService) ApiResponse~TaskMemberData~
    +delete_task_member_invitation(_task_id UUID, invitation_id UUID, grant AccessGrant, service TaskMemberService) Response
  }
  class SelfServiceRouter {
    <<router self_service.py>>
    +create_task_invitation_acceptance(request Request, response Response, principal Principal, service TaskMemberInvitationService) ApiResponse~TaskInvitationAcceptanceData~
    +get_task_role_summary(request Request, response Response, principal Principal, service TaskRoleSummaryService) ApiResponse~TaskRoleSummaryData~
  }
  class TaskMemberService {
    <<service members.py>>
    +overview(grant AccessGrant, limit int, offset int) TaskMemberOverviewData
    +search(grant AccessGrant, keyword str, task_role AssignableRole) TaskMemberSearchData
    +add(grant AccessGrant, request TaskMembershipCreate) TaskMemberData
    +set_status(grant AccessGrant, membership_id UUID, status MemberToggle) TaskMemberData
    +remove(grant AccessGrant, membership_id UUID) None
    +impact(grant AccessGrant, membership_id UUID) TaskMembershipImpactData
    +remove_invitation(grant AccessGrant, invitation_id UUID) None
  }
  class TaskMemberInvitationService {
    <<service member_invitations.py>>
    +invite(grant AccessGrant, request TaskMemberInvitationCreate) TaskMemberData
    +accept(principal Principal, token str) TaskInvitationAcceptanceData
  }
  class TaskRoleSummaryService {
    <<service role_summary.py>>
    +summarize(principal Principal) TaskRoleSummaryData
  }
  class MemberDirectory {
    <<service member_directory.py>>
    +search(db AsyncSession, keyword str, exclude_ids Collection~UUID~, limit int) list~MemberAccount~
    +accounts(db AsyncSession, user_ids Collection~UUID~) Mapping~UUID, MemberAccount~
    +by_email(db AsyncSession, normalized_email str) MemberAccount | None
  }
  class MembershipLapseHandler {
    <<Protocol member_lapse.py>>
    +release(db AsyncSession, lapse MembershipLapse) None
  }
  class MembershipLapse {
    <<frozen dataclass member_lapse.py>>
    +task_id UUID
    +membership_id UUID
    +task_role TaskRole
    +kind LapseKind
    +at datetime
  }
  class TaskWorkloadReader {
    <<Protocol workload.py>>
    +open_work(db AsyncSession, task_id UUID, membership_ids Collection~UUID~) Mapping~UUID, OpenWork~
    +review_pools(db AsyncSession, task_id UUID) ReviewPools
  }
  class NoWorkRecorded {
    <<service workload.py>>
  }
  class TaskInvitationMailComposer {
    <<service invitation_mail.py>>
    +invitation(to str, task_name str, task_role AssignableRole, link str) MailMessage
  }
  class TaskMembershipRepository {
    <<repository memberships.py 修改>>
    +active_role_rows(task_ids Collection~UUID~, user_id UUID) list~tuple~
    +page_members(task_id UUID, limit int, offset int) MemberPage
    +find_member(task_id UUID, membership_id UUID) MemberRow | None
    +active_count(task_id UUID, task_role TaskRole) int
    +holders(task_id UUID, task_role TaskRole) frozenset~UUID~
    +active_task_counts(user_ids Collection~UUID~) Mapping~UUID, int~
    +held_roles(user_id UUID) frozenset~TaskRole~
  }
  class TaskMemberWriteRepository {
    <<repository member_writes.py>>
    +lock_task(task_id UUID, leader_user_id UUID | None, now datetime) bool
    +add_active(task_id UUID, user_id UUID, task_role TaskRole, now datetime) UUID
    +set_status(task_id UUID, membership_id UUID, from_status str, to_status str, now datetime) bool
    +mark_removed(task_id UUID, membership_id UUID, now datetime) bool
  }
  class TaskInvitationRepository {
    <<repository invitations.py>>
    +add(invitation TaskMemberInvitation) None
    +find_by_token_hash(token_hash str) TaskMemberInvitation | None
    +find(task_id UUID, invitation_id UUID) TaskMemberInvitation | None
    +pending_exists(task_id UUID, email str, task_role TaskRole) bool
    +delete(task_id UUID, invitation_id UUID) bool
    +delete_matching(task_id UUID, email str, task_role TaskRole) int
  }
  class ReviewRosterRepository {
    <<repository rosters.py>>
  }
  class TaskMembership {
    <<model 修改：唯一索引>>
    +id UUID
    +task_id UUID
    +user_id UUID
    +task_role str
    +membership_status str
    +last_activity_at datetime | None
    +created_at datetime
    +updated_at datetime
  }
  class TaskMemberInvitation {
    <<model invitations.py>>
    +id UUID
    +task_id UUID
    +email str
    +task_role str
    +token_hash str
    +invited_by_user_id UUID
    +created_at datetime
  }
  class account_member_accounts {
    <<account service member_accounts.py，跨模組>>
    +member_accounts(db AsyncSession, user_ids Collection~UUID~) Mapping~UUID, MemberAccount~
    +member_account_by_email(db AsyncSession, normalized_email str) MemberAccount | None
    +search_member_accounts(db AsyncSession, keyword str, exclude_ids Collection~UUID~, limit int) list~MemberAccount~
  }
  class MailService {
    <<app.mail 沿用>>
    +send_now(message MailMessage) MailOutcome
  }
  TaskMembersRouter --> TaskMemberService
  TaskMembersRouter --> TaskMemberInvitationService
  SelfServiceRouter --> TaskMemberInvitationService
  SelfServiceRouter --> TaskRoleSummaryService
  TaskMemberService --> TaskMembershipRepository
  TaskMemberService --> TaskMemberWriteRepository
  TaskMemberService --> TaskInvitationRepository
  TaskMemberService --> ReviewRosterRepository
  TaskMemberService --> MemberDirectory
  TaskMemberService --> TaskWorkloadReader
  TaskMemberService ..> MembershipLapseHandler : 停用、移除時逐一呼叫
  TaskMemberService ..> MembershipLapse
  NoWorkRecorded ..|> TaskWorkloadReader
  TaskMemberInvitationService --> TaskInvitationRepository
  TaskMemberInvitationService --> TaskMembershipRepository
  TaskMemberInvitationService --> TaskMemberWriteRepository
  TaskMemberInvitationService --> MemberDirectory
  TaskMemberInvitationService --> TaskInvitationMailComposer
  TaskMemberInvitationService --> MailService
  TaskRoleSummaryService --> TaskMembershipRepository
  MemberDirectory ..> account_member_accounts : 唯一的跨模組出口
  TaskMembershipRepository ..> TaskMembership
  TaskMemberWriteRepository ..> TaskMembership
  TaskInvitationRepository ..> TaskMemberInvitation
```

表與表的關聯與多重性見 [ER 圖](/view/diagrams/architecture/database-schema.er)：名冊以複合 FK `(task_id, reviewer_membership_id)` 指向 `task_membership(task_id, id)`；邀請指向 `task` 與 `users`。

### 端點一覽與權限檢查點

路徑、欄位、錯誤碼字面與 operationId 由 api-contract 定稿；operationId 由 `generate_operation_id` 依最後一段非參數路徑產生，下表的路徑讓它得到「動詞加資源」而不必改 `app/core/openapi.py`。

| 端點                                                                                | operationId（預期）              | 第 2 步              | 第 3 步的格                              | 第 4 步與業務條件                                  | 交易                                     |
| :---------------------------------------------------------------------------------- | :------------------------------- | :------------------- | :--------------------------------------- | :------------------------------------------------- | :--------------------------------------- |
| `GET /api/v1/tasks/{taskId}/task-settings-detail`（加欄位）                         | `getTaskSettingsDetail`          | 生效角色             | `task.detail.view`（專案負責人、審核員） | 無                                                 | 只讀                                     |
| `PUT /api/v1/tasks/{taskId}/task-guideline`                                         | `updateTaskGuideline`            | 生效角色             | `task.detail.edit`（只有專案負責人）     | `TASK_GUIDELINE_WRITABLE`；強制顯示改變只限草稿    | 一個交易 + 上傳批次                      |
| `GET /api/v1/tasks/{taskId}/task-guideline-attachments/{versionNo}/{group}/{index}` | `getTaskGuidelineAttachment`     | 生效角色             | `task.detail.view`                       | 版本屬於這個任務、序號存在                         | 只讀；檔案串流                           |
| `PUT /api/v1/tasks/{taskId}/task-sampling`                                          | `updateTaskSampling`             | 生效角色             | `task.detail.edit`                       | `TASK_DRAFT_ONLY`；關隔離要確認                    | 一個交易（含稽核）                       |
| `GET /api/v1/tasks/{taskId}/task-review-roster`                                     | `getTaskReviewRoster`            | 生效角色             | `task.members.manage`                    | 無                                                 | 只讀                                     |
| `PUT /api/v1/tasks/{taskId}/task-review-roster`                                     | `updateTaskReviewRoster`         | 生效角色             | `task.members.manage`                    | `TASK_DRAFT_ONLY`                                  | 一個交易                                 |
| `GET /api/v1/tasks/{taskId}/task-member-overview`                                   | `getTaskMemberOverview`          | 生效角色             | `task.members.manage`（只有專案負責人）  | 無                                                 | 只讀                                     |
| `GET /api/v1/tasks/{taskId}/task-member-search`                                     | `getTaskMemberSearch`            | 生效角色             | `task.members.manage`                    | 關鍵字去空白後至少 2 個字                          | 只讀                                     |
| `POST /api/v1/tasks/{taskId}/task-memberships`                                      | `createTaskMembership`           | 生效角色             | `task.members.manage`                    | 角色只限審核員、標記員；帳號啟用中、未刪除；不重複 | 一個交易（鎖任務）                       |
| `PUT /api/v1/tasks/{taskId}/task-membership-statuses/{membershipId}`                | `updateTaskMembershipStatus`     | 生效角色             | `task.members.manage`                    | 不是最後一位啟用中的專案負責人                     | 一個交易（鎖任務、交接處理器）           |
| `DELETE /api/v1/tasks/{taskId}/task-memberships/{membershipId}`                     | `deleteTaskMembership`           | 生效角色             | `task.members.manage`                    | 同上                                               | 一個交易（鎖任務、刪名冊列、交接處理器） |
| `GET /api/v1/tasks/{taskId}/task-membership-impacts/{membershipId}`                 | `getTaskMembershipImpact`        | 生效角色             | `task.members.manage`                    | 無                                                 | 只讀                                     |
| `POST /api/v1/tasks/{taskId}/task-member-invitations`                               | `createTaskMemberInvitation`     | 生效角色             | `task.members.manage`                    | 部署有寄信服務；Email 格式；不重複                 | 唯讀交易 → 寄信 → 寫入交易               |
| `DELETE /api/v1/tasks/{taskId}/task-member-invitations/{invitationId}`              | `deleteTaskMemberInvitation`     | 生效角色             | `task.members.manage`                    | 無                                                 | 一個交易（鎖任務）                       |
| `POST /api/v1/task-invitation-acceptances`                                          | `createTaskInvitationAcceptance` | 不適用（還不是成員） | 不檢查格：只認登入者                     | 登入者目前的 Email 等於受邀的 Email、任務未封存    | 一個交易（鎖任務）                       |
| `GET /api/v1/task-role-summary`                                                     | `getTaskRoleSummary`             | 不適用               | 不檢查格：只回登入者自己的角色名稱       | 無                                                 | 只讀                                     |

授權四段（[security-agent-rules S3](../../../docs/development/rules/security-agent-rules.mdx#s3-授權的四段順序)），每一段的負向情況都要有測試：

1. **登入者與帳號狀態**：`get_current_principal`，只認 httpOnly cookie；沒有登入、token 失效、帳號停用 → `401 AUTH_REQUIRED`。十六個端點都一樣。
2. **任務成員身分**：`TaskRoleReader.active_roles`；不是成員、邀請中、已停用、已移除、任務已封存或不存在、沒有任務角色的系統管理員、`taskId` 不是 UUID → `404 NOT_FOUND`，與任務不存在同一個回應。**06-02-S43「失效的成員身分被拒絕」就在這一段成立**：停用或移除之後的下一個任務範圍請求讀不到生效角色。
3. **格**：設定的讀取看 `task.detail.view`（只有標記員角色 → `403 PERMISSION_DENIED`）；標記說明與抽樣設定的寫入看 `task.detail.edit`；審核名冊的人選讀取（`getTaskReviewRoster`）與寫入（`updateTaskReviewRoster`）、成員管理看 `task.members.manage`（Q3）。**審核員對成員管理的每一個端點都是 `403`，資料不變（S77）**；標記員兩邊都是 `403`。多角色取聯集。三個鍵都已啟用，PRD 上限都只有專案負責人可寫，本 change 沒有超出 PRD §權限矩陣。
4. **附加條件**：`TaskStatusCondition`（`TASK_DRAFT_ONLY` → `409 TASK_NOT_DRAFT`；`TASK_GUIDELINE_WRITABLE` → `409` 自己的碼）在第 3 步之後，所以沒有編輯權的人不會從 `409` 得知任務狀態。其餘業務條件（最後一位專案負責人、重複、帳號可用、寄信服務、Email 相符、版本號與序號屬於這個任務）在 service 裡，寫入那一刻由條件式 `UPDATE` 或鎖住任務列後的重讀再確認一次。

兩個不帶任務的端點不經 `require_permission`：接受邀請時呼叫者還沒有任務角色，而且條件只有「Email 相同」；任務角色彙總只回登入者自己的角色名稱、不帶任務識別碼，與 `getCurrentSession` 一樣只認身分（見 SD-6）。

### 三個設定區塊的寫入

骨架與 #764 相同（`backend-modules.mdx` §03-03 調整任務設定）：讀 → 比 revision（`409 TASK_SETTINGS_CONFLICT`）→ 內容檢查（`400 TASK_SETTINGS_INVALID`，`errors` 只有路徑與代碼，不回送值、檔名或呼叫端取的鍵）→ 沒變就不寫、直接回 `detail` → 條件式 `UPDATE task`（狀態在放行集合裡、未封存、`updated_at = :expected`、`EXISTS` 有效專案負責人）→ 0 列時 `explain_refusal` → 同一個交易裡讀回 → `COMMIT`。任何一步丟出例外都 rollback 後原樣往上傳。

**標記說明**（`updateTaskGuideline`）：

1. multipart 讀取：一段 `payload`（`TaskGuidelineFields`：`revision`、`annotatorGuidelineText`、`reviewerGuidelineText`、`keptAnnotatorAttachments`、`keptReviewerAttachments`（目前版本的序號清單）、`forceGuideline`）與兩組新附件；總量上限沿用建立任務的算法，超過 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`。
2. `find_guideline(task_id, None)` 讀任務與目前的指引版本；比 revision。
3. `forceGuideline` 與存著的不同而任務不是草稿 → `409 TASK_NOT_DRAFT`（S157）。
4. 檢查：兩組文字各至多 10,000 字；保留的序號都在目前版本那一組的範圍內、不重複；每組保留加新增至多 10 個。
5. 新附件以 `UploadStorage.begin(guideline_scope(task_id))` stage，每個以 `GUIDELINE_ATTACHMENT_POLICY` 檢查格式與內容，不合格 → `400`（路徑是組別與序號，不帶檔名）。
6. 組出四個內容欄位，`content_digest` 與目前版本相同而且強制顯示沒變 → 不寫、rollback 這一批（一定是空的）、回 `detail`。
7. `update_guideline`：條件式 `UPDATE task SET current_guideline_version_id, force_guideline, updated_at`（狀態在 `{draft, waiting_iaa_confirmation}`）；摘要沒變時 `current_guideline_version_id` 維持原值。
8. 摘要有變時 `add_guideline_version`：讀這個任務最大的 `version_no` 加一、新增一列（S118 版本 2 → 3、第 2 版留著）。第 7 步已鎖住任務列，版本號不會撞；撞上唯一限制也只會整筆 rollback。
9. `batch.publish()`、讀回 `detail`、`COMMIT`（延後複合 FK 此時檢查）、`batch.retain()`；commit 之前的任何失敗都 `batch.rollback()`。commit 結果不明時保留上傳（與建立任務相同）。

只改強制顯示（S119）走第 6 步的另一支：摘要相同、強制顯示不同 → 寫 `task.force_guideline` 與 `updated_at`，不新增版本。只改標記員那一組（S117）時，審核員那一組的文字與附件參照原樣複製進新版本。

**附件下載**（`getTaskGuidelineAttachment`）：以 `(task_id, version_no)` 讀指引版本、依 `group`（`annotator` 或 `reviewer`）取那一組的清單、以 `index` 取一項；任何一步讀不到都是 `404 NOT_FOUND`。以 `UploadStorage.open(guideline_scope(task_id), object_key)` 串流，`Content-Type` 是存著的 `media_type`、`Content-Disposition: attachment` 帶檔名（RFC 5987 編碼）、`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store`。檔案不在儲存裡是伺服器故障（`500`）。這是 envelope 的明文例外（檔案）。只下載不內嵌，因為附件的內容檢查只讀前幾個位元組（`guideline_attachments.py` 的設計）。

**抽樣設定**（`updateTaskSampling`）：

1. `TaskSamplingUpdate`：`revision`、`samplingValue`（整數）、`minAnnotators`（整數）、`isolationEnabled`（布林）、`confirmIsolationOff`（布林，預設假）。
2. `find_settings`；比 revision。
3. 檢查：`samplingValue >= 1` 而且小於 `config_payload.dataset_record_count`（S129）；`minAnnotators >= 2`（S130），上限只防溢位（api-contract 定）。問題的路徑是 `samplingValue`、`minAnnotators`，不回送值。
4. `isolationEnabled` 從真改成假而 `confirmIsolationOff` 不是真 → `409`，不寫（S134 的後端那一半；見 SD-2）。
5. 三個值都沒變而且 `reset_setting_keys` 裡沒有抽樣設定的鍵 → 不寫。
6. `update_sampling`：條件式 `UPDATE task SET sampling_value, min_annotators, isolation_enabled, reset_setting_keys（拿掉抽樣設定的鍵）, updated_at`，只放行草稿。
7. 隔離真的變動 → `AuditRecorder.record(task.isolation_changed)`：`target_type="task"`、`target_id` 是任務識別碼、`task_id` 同、`before`／`after` 的 `isolation_enabled`、`details.reason_code="sampling_settings"`、操作者是呼叫者與他的系統角色。值沒變不寫（`record` 自己也不寫沒變的 `change`）。
8. 讀回、`COMMIT`。全有或全無（S91 的抽樣例子）：任何一項不合法整筆不寫，隔離紀錄與設定同一個交易。

**重設標記**（畫面 5）：`TaskSettingsUpdateService.update_basic_info` 在 `plan_resets` 改了抽樣筆數時，`TaskCurrentValues.reset_setting_keys` 帶上 `sampling_value`，與其他值同一個條件式 `UPDATE` 寫入；`detail` 回成 `resetSettings: ["samplingValue"]`；第 6 步清掉。目標門檻的重設標記由 #1115 加。

**審核設定**：

- `getTaskReviewRoster`：讀任務裡每一位 `active` 的審核員成員資格（`holders` 加 `find`）與名冊列，姓名經 `member_directory.accounts`；排序：名冊上的依 `sort_order`，其餘依加入時間、識別碼。回每一位的 `membershipId`、姓名（或刪除短碼）、`selected`、`arbiter`，以及 `revision`。不回 Email。
- `updateTaskReviewRoster`（`TaskReviewRosterUpdate`：`revision`、`reviewers`：`[{membershipId, arbiter}]`，至多一個合理上限）：
  1. 比 revision。
  2. 檢查，全部問題一次列出：清單空 → `reviewers` `required`（S138）；成員資格重複 → `duplicate`；某一項不是這個任務啟用中的審核員 → 路徑 `reviewers[i].membershipId` `not_assignable`（不回送識別碼）；全都是仲裁者 → `reviewers` `no_plain_reviewer`（S139，比的是集合差，S140、S141 因此存得起來）。
  3. 條件式 `UPDATE task SET updated_at`（草稿、版本、有效專案負責人）。
  4. `replace_active`：刪掉「成員資格是 `active` 的審核員而且不在清單上」的名冊列，清單上的依序以 `sort_order = i` 寫入或更新 `can_arbitrate`；成員資格是 `disabled` 的人那一列不動。
  5. 讀回 `detail`（`review` 的人數）、`COMMIT`。
- 仲裁者是審核員的子集合由結構保證（一個布林），S142、S143 的連帶取消在前端；後端只收到結果。
- 讀取名冊之後有審核員被停用或移除：成員異動已讓 `task.updated_at` 前進（SD-3），所以儲存在第 1 步就回 `409 TASK_SETTINGS_CONFLICT`，不另設錯誤碼（ui-design U9，api-contract 定案）。

### 成員異動、交接點與數字來源

**序列化**：每個成員寫入（加入、停用、啟用、移除、移除邀請、寄出邀請的寫入那一段、接受邀請）第一步都是 `TaskMemberWriteRepository.lock_task`：`UPDATE task SET updated_at = :now WHERE id = :task AND archived_at IS NULL [AND EXISTS(呼叫者是有效專案負責人)]`。PostgreSQL 拿到列鎖、SQLite 拿到寫入鎖，同一個任務的成員異動一次一個；0 列時 `explain_refusal` 回 `404`（任務不見或呼叫者沒有生效角色）或 `403`（有角色但已不是專案負責人）。`task.updated_at` 因此前進（見 SD-3）。

**加入**（S165、S164、S183 的前提）：`TaskMembershipCreate`：`userId`、`taskRole`（只接受 `reviewer`、`annotator`，`project_leader` 在請求模型就是 `422`）。鎖任務 → `member_directory.accounts({userId})`：不存在、已刪除或停用 → `409`（帳號無法加入）→ `holders(task, role)` 已含他 → `409` 重複（部分唯一索引是最後一道）→ `add_active` → `delete_matching(task, 他的 Email, role)`（同一個 Email、同一個角色還沒接受的邀請一起結清）→ 讀回那一列 → `COMMIT` → `201`。

**停用、啟用、移除**：鎖任務 → `find_member(task, id)`（同一個任務、未移除；讀不到 `404`）→ 停用或移除時，那一列是 `active` 的專案負責人而且 `active_count(task, project_leader) == 1` → `409`（S343）→ 目標狀態與現況相同 → 不寫、回那一列 → `set_status`（`active ↔ disabled`）或 `mark_removed`（`active`／`disabled` → `removed`）→ 移除審核員時 `ReviewRosterRepository.delete_for(task, id)` → 停用與移除時依序 `await handler.release(db, MembershipLapse(...))` → `COMMIT`。啟用不呼叫處理器、不取回作業（S181 的後端那一半）。任務角色不改（S175），只作用在那一列（S183、S325）。

**交接點**（給 #772、#780、#781）：

```python
@dataclass(frozen=True)
class MembershipLapse:
    task_id: uuid.UUID
    membership_id: uuid.UUID
    task_role: TaskRole
    kind: Literal["disabled", "removed"]
    at: datetime

class MembershipLapseHandler(Protocol):
    async def release(self, db: AsyncSession, lapse: MembershipLapse) -> None: ...

MEMBERSHIP_LAPSE_HANDLERS: tuple[MembershipLapseHandler, ...] = ()
```

- 處理器在成員異動的同一個交易、同一個 session 裡被 await，不 commit、不 rollback；丟出的任何例外都讓 service 整筆 rollback（成員狀態不變），原樣往上傳成 `500`。處理器之間沒有順序假設。
- #772 登錄一個處理器：標記員的未送出作業改為未指派、草稿在同一個動作作廢（§未指派的標記作業 第 13 條、S179、S180）。#780 登錄一個：審核員的待審退回由系統重新分派（S326、S344、S345 的後半）。#781 不需要處理器，只換數字來源。
- 處理器在 `task` 模組裡（作業與審核的表都屬 `task`），所以不需要 `ignore_imports`；登錄是改 `service/member_lapse.py` 的 tuple 一行。

**數字來源**：`TaskWorkloadReader` 的兩個方法回 `OpenWork(open_annotations, pending_reviews, completed_reviews)` 與 `ReviewPools(unassigned_reviews, disputes_pending, exceptions_pending)`；`TASK_WORKLOAD = NoWorkRecorded()` 一律回零。#772、#780、#781 以一個讀真實資料表的實作換掉它。成員清單的審核負荷（`assigned = pending + completed`，不另存，S174）、審核指派區塊（S184–S188）與確認視窗的作業數（S179、S326）都讀它，所以三處同一組推導（§成員管理 第 28 條）。

**確認視窗的數字**（`getTaskMembershipImpact`）：`find_member` → `open_work` → 兩個布林：

- `annotatorShortfall`：這一列是 `active` 的標記員，而且 `active_count(task, annotator) - 1 < task.min_annotators`（S182）。
- `reviewerShortfall`：這一列是 `active` 的審核員、在有效名冊上而且不是仲裁者，而且有效名冊裡未被指定為仲裁者的人扣掉他之後是 0（S344）。
  停用與移除都用同一個回應；前端依它決定要不要加那兩句警告與「{n} 筆」那一句。

**成員管理分頁的讀取**（`getTaskMemberOverview`，一次回 `members`、`reviewAssignments`、`invitationAvailable` 與搜尋上限，讀取中、失敗與重試都是頁面級；成員清單那一段 S172、S173、S176、S177、S324、S343）：`page_members` 以 `UNION ALL` 合併 `task_membership`（`membership_status <> 'removed'`）與 `task_member_invitation`，排序鍵 `(task_role <> 'project_leader', created_at, id)`，`COUNT(*)` 另一個查詢；一頁至多 100 列。這一頁的帳號一次經 `member_directory.accounts` 取姓名、Email、刪除短碼；審核員的負荷一次經 `open_work`。每列：`kind`（`membership`／`invitation`）、`id`、`name`（邀請列為空，前端顯示 Email，S168）、`deletedCode`、`email`（已刪除帳號為空）、`taskRole`、`status`（`active`／`disabled`／`invited`）、`reviewLoad`（只有審核員）、`joinedAt`、`lastActivityAt`、`lastActiveLeader`。

**搜尋**（`getTaskMemberSearch`，S160–S164、S346）：關鍵字去空白後少於 2 個字 → 回空清單、不查詢（S346；前端本來就不送）。否則 `holders(task, role)` 當排除清單 → `member_directory.search(keyword, exclude_ids, limit + 1)`（只取前 `limit` 筆，超過時不提示）→ `active_task_counts(這幾個帳號)` → 回 `items`（`userId`、`name`、`email`、`activeTaskCount`）。

**任務角色彙總**：`held_roles(user_id)` 是 `SELECT DISTINCT task_role FROM task_membership WHERE active_membership(user_id)`，依 `TASK_ROLES` 的順序回。

### 邀請與接受

**寄出**（`createTaskMemberInvitation`，S166–S168、S348）：

1. `TaskMemberInvitationCreate`：`email`（字串，至多 254 字）、`taskRole`（`reviewer`／`annotator`）。
2. `normalize_email`，`email_has_valid_shape` 不通過或正規化後太長 → `400`，路徑 `email`、不回送值（S166）。
3. `Settings.mail_configured()` 為假 → `409`（沒有寄信服務，S348 的後端那一半）。
4. 唯讀檢查：`pending_exists(task, email, role)`，或 `member_directory.by_email(email)` 的帳號已在 `holders(task, role)` 裡 → `409` 重複（S167；他持有別的角色不算重複，D2）。讀任務名稱給信件用。結束唯讀交易。
5. `new_opaque_token()`，連結是 `{public_base_url}/account/login?taskInvitation={token}`；`MailService.send_now(TaskInvitationMailComposer.invitation(...))` 在沒有交易的時候寄一次（10 秒逾時、不重試）。
6. `FAILED` → `503`，什麼都沒寫（畫面 8 的「邀請沒有寄出」）。`NOT_CONFIGURED`（第 3 步之後設定才被拿掉）→ 與第 3 步同一個 `409`。
7. `SENT` → 新交易：`lock_task`（呼叫者仍是有效專案負責人）→ `TaskInvitationRepository.add`（`token_hash = hash_token(token)`）→ 撞上唯一 `(task_id, email, task_role)` → `409` 重複 → `COMMIT` → `201`，回邀請中的那一列。寄出之後寫入失敗，連結就打不開；這是與設定密碼信相同、已接受的代價。

**移除邀請**（`deleteTaskMemberInvitation`，S176 的邀請列）：鎖任務 → `delete(task, id)`，0 列 → `404` → `COMMIT` → `204`。連結從此找不到邀請。

**接受**（`createTaskInvitationAcceptance`，S170、S171、S347）：

1. `TaskInvitationAcceptanceCreate`：`token`（字串，長度上限由 api-contract 定）。
2. `find_by_token_hash(hash_token(token))`；找不到 → `accepted: false`。
3. `member_directory.accounts({principal.user_id})` 取登入者目前的 Email；與邀請的 `email` 不同 → `accepted: false`，邀請原封不動（S347 兩種情況都在這裡）。
4. `lock_task(task_id, None, now)`（只要求未封存）；0 列 → `accepted: false`。
5. `holders(task, role)` 已含他（未移除）就不加；否則 `add_active`。
6. `delete` 邀請 → `COMMIT` → `accepted: true`。

回應一律 `200`，只有 `accepted` 布林，不帶任務識別碼或名稱：拿到別人連結的人得不到任何關於那個任務的資訊。前端在登入成功（含 Google 登入）、或已登入的人打開帶 `taskInvitation` 的登入頁時呼叫，之後照 01-01 §登入頁 第 8、9 條進儀表板，並讓任務角色彙總重讀。

### 欄位遮蔽與測試集答案隔離（Hard Rule 6）

- **設定的讀取**：專案負責人與審核員讀到同一組欄位（S85：三個區塊的內容都看得到）；名冊只回人數，人選與姓名只給 `task.members.manage`（`getTaskReviewRoster`，與寫入一致，Q3）。隔離異動的操作者只回目前的姓名或刪除短碼，不回帳號識別碼或 Email。
- **兩組說明**：審核員那一組可能寫判準與範例答案，只回給讀得到任務詳情的專案負責人與審核員；標記員在第 3 步就被擋下，設定讀取與附件下載都拿不到任何一組。給標記員只讀標記員那一組的讀取不在本 change（見待決 18）。附件下載以版本、組別、序號定位，不接受物件鍵，所以拿不到別的任務或別的 scope 的檔案。
- **成員管理**：Email、帳號識別碼與目前已在任務數量只回給 `task.members.manage`（專案負責人）；搜尋必須有至少 2 個字的關鍵字、有筆數上限，沒有可瀏覽的全平台名單（S160、S161）。已刪除的帳號只回刪除短碼。
- **邀請**：`token_hash` 不出現在任何回應；信件只帶任務名稱、任務角色與連結，信件參數與寄信紀錄不含任何標記內容或答案（`mail-delivery` 的既有要求）。接受邀請的回應不帶任務資訊。
- **稽核**：`task.isolation_changed` 只記布林前後值與固定的原因碼，不記理由文字、答案或憑證（§資料隔離 第 12 條）。
- **錯誤**：不回送 Email、檔名、成員資格識別碼、任務名稱或角色。
- **網址**：本 change 的端點都不把姓名或 Email 放進路徑或 query（搜尋關鍵字是 query，但只在專案負責人的請求裡；前端不把它寫進頁面網址，§網址與畫面狀態同步 第 9 條）。
- **答案：無**。任務模組沒有答案欄位；本 change 的端點都不讀資料集、標記結果或測試集辨識資訊。交接點把「接手的人看不到前任的草稿」交給 #772 的處理器在同一個交易裡作廢草稿（S180）。

### 設定驅動（Hard Rule 5）

- 沒有任何依輸出類型、大分類或任務類型分支的程式。指標名稱與門檻輸入框由 #1115 的登錄表決定，本 change 不寫任何一種輸出類型的名字。
- 可指派的任務角色、狀態值都來自 `core.permissions.TASK_ROLES`、`MEMBERSHIP_STATUSES` 與 `statuses.TASK_STATUSES`，CHECK 由它們推出。
- 交接處理器與數字來源是登錄與 Protocol：之後的 change 加處理器、換實作，不改成員管理的程式。

### 稽核

- 只有資料隔離真的變動時寫一筆 `task.isolation_changed`（§資料隔離 第 7、9、10 條；S134 之後重新打開也是一筆，「關掉資料隔離之後再打開」兩次各一筆）。
- 指引的歷史由不可變的 `task_guideline_version` 保留，不寫稽核。
- 成員異動、名冊與抽樣的其他值不寫稽核：規格沒有異動紀錄的要求（見 SD-5）。

### 交易、並發與 session

- 只用 API 的 async session（`get_db`）；沒有背景工作、沒有 worker 的 sync session。寄信用 `send_now`，不排入佇列。
- 交易由 service 擁有（[B4](../../../docs/development/rules/backend-agent-rules.mdx#b4-交易的擁有層)）；repository 不 commit。唯一的例外是寄出邀請：唯讀檢查、寄信、寫入分成兩個交易，寄信時沒有開著的交易（與 `UserInvitationService` 同一個明文例外）。
- **設定的並發**：與 #764 相同，revision 前置條件加條件式 `UPDATE`；兩個頁籤改不同區塊時後存的得到 `409 TASK_SETTINGS_CONFLICT`（#764 clarification Q9 已接受）。
- **成員異動的並發**：鎖任務列序列化；最後一位專案負責人、重複加入與「加入時結清邀請」都在鎖之後判斷。部分唯一索引 `ix_task_membership_task_user_role_not_removed` 與邀請的唯一限制是最後一道。
- **授權之後狀態才變**：設定寫入由條件式 `UPDATE` 擋；成員異動由 `lock_task` 的 `EXISTS` 擋（呼叫者在途中被停用或移除 → `404`／`403`）。
- **附件**：上傳批次的生命週期包住交易：commit 前 publish、commit 後 retain，失敗 rollback；commit 結果不明時保留檔案，留下的孤兒檔由日後的清理處理（與建立任務相同）。

### 狀態

本 change 不新增、不改任務狀態轉換；只讀 `task.status`。可編輯性：

```mermaid
stateDiagram-v2
  state "三個區塊都可寫" as all
  state "只有標記說明的四個內容欄位可寫" as guideline
  state "唯讀（409）" as readonly
  [*] --> draft
  draft --> all
  waiting_iaa_confirmation --> guideline : 強制顯示改變回 409 TASK_NOT_DRAFT
  dry_run_in_progress --> readonly
  official_run_in_progress --> readonly
  completed --> readonly
```

成員資格（一列）與邀請（一列）的狀態：

```mermaid
stateDiagram-v2
  state "邀請（task_member_invitation）" as invitation
  state "啟用 active" as active
  state "停用 disabled" as disabled
  state "已移除 removed（列保留）" as removed
  [*] --> invitation : 寄出成功
  invitation --> [*] : 移除邀請（刪列）
  invitation --> active : 用受邀的 Email 登入後接受（新增成員資格、刪邀請）
  [*] --> active : 搜尋加入、建立任務的專案負責人
  active --> disabled : 停用（交接處理器）
  disabled --> active : 啟用（不取回作業，名冊恢復）
  active --> removed : 移除（交接處理器，刪名冊列）
  disabled --> removed : 移除
  removed --> [*]
```

`membership_status = 'invited'` 不寫入（見 SD-4）。最後一位啟用中的專案負責人那一列不能走 `active → disabled` 或 `active → removed`。

### 與前端的交接（給 ui-design 與 design.md）

- 三個區塊的「編輯」入口沿用 #764 的三態（`getTask` 的 `viewer.canEditSettings` 與 `status`），只有標記說明在 `waiting_iaa_confirmation` 時可用；後端對同一組情況回 `403`／`409`，前端不靠錯誤判斷入口。強制顯示在非草稿時停用並寫說明（S242）是前端。
- 進編輯的初值與檢視都來自 `getTaskSettingsDetail`；審核設定的人選另讀 `getTaskReviewRoster`。每次寫入帶回最近一次讀到的 `revision`；成功回應帶新的 `revision`。成員異動之後設定分頁的 revision 也會過時（SD-3），切回設定分頁時重讀即可。
- 標記說明以 multipart 送：一段 `payload` 加兩組新附件；附件連結是 `getTaskGuidelineAttachment` 的網址（下載，不內嵌）。
- 抽樣設定在使用者於確認視窗選「關掉隔離」之後，儲存時帶 `confirmIsolationOff: true`；`resetSettings` 決定「已重設為預設值」標籤（畫面 5）。
- 成員管理的按鈕依 `viewer.canManageMembers`；電子郵件邀請入口依 `getTaskMemberOverview.invitationAvailable`（S348）；停用與移除前先讀 `getTaskMembershipImpact`；最後一位專案負責人的兩顆按鈕依 `lastActiveLeader`。
- 接受邀請：登入頁讀 `taskInvitation` 參數，在登入成功或已登入時呼叫 `createTaskInvitationAcceptance`，不論結果都照 01-01 進儀表板；之後重讀 `getTaskRoleSummary`。沒有帳號的人走註冊之後怎麼帶著代碼回來由前端決定（待決 10）。
- 側欄與儀表板的任務角色來源（`frontend/src/features/app-shell/task-role-source.ts`）換成 `getTaskRoleSummary`；目前任務的角色在任務詳情頁取 `getTask` 的 `viewer.roles`，其他頁沒有目前任務（待決 16）。

## 關鍵情境

本 change 涵蓋的 75 列加上移交進來的列，逐列對到後端；「無」表示純前端。依 2026-12-17 裁定，作業資料與門檻登錄表不存在的列標 partial 或 moved（最後由 clarification 寫入帳本）。

| 驗收列                                                                                                       | 後端涉及                                                                                                 | 對應的圖                                       | 帳                                                                    |
| :----------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------- | :--------------------------------------------- | :-------------------------------------------------------------------- |
| S116、S121（門檻以外）、S122、S124、S133、S135、S136、S150、03-02-S188、03-02-S200、S85（#764 移交的後一半） | `getTaskSettingsDetail` 的新欄位                                                                         | 審核員的設定分頁沒有編輯入口                   | 本單                                                                  |
| S117、S118                                                                                                   | `updateTaskGuideline`                                                                                    | 改了指引內容就跳版本                           | 本單                                                                  |
| S119                                                                                                         | `updateTaskGuideline`（摘要相同）                                                                        | 改了指引內容就跳版本（`else` 分支）            | 本單                                                                  |
| S156（#764 移交的後一半）、S157、S242                                                                        | 第 4 步 `TASK_GUIDELINE_WRITABLE`、強制顯示只限草稿                                                      | 等待階段改不了強制顯示                         | 本單（S242 是前端文案）                                               |
| S120                                                                                                         | 回合釘住版本（#768）                                                                                     | —                                              | 裁定：moved → #768（回合不存在）                                      |
| S123                                                                                                         | 回合實際筆數（#768）                                                                                     | —                                              | 裁定：moved → #768                                                    |
| S121（門檻欄位）、S125–S128、S148、S151                                                                      | 指標與門檻登錄表                                                                                         | —                                              | 裁定：S121 partial、其餘 moved → #1115                                |
| S129、S130、S91（抽樣例子）                                                                                  | `updateTaskSampling` 的檢查與全有或全無                                                                  | 一次儲存是全有或全無                           | 本單                                                                  |
| S131、S132、S158                                                                                             | 無（輸入框、說明氣泡、只有固定筆數）                                                                     | —                                              | 本單（前端）                                                          |
| S134                                                                                                         | `confirmIsolationOff` 與 `task.isolation_changed`                                                        | 關掉資料隔離要先警示                           | 本單                                                                  |
| S137、S138、S139、S140、S141                                                                                 | `updateTaskReviewRoster`                                                                                 | 審核員全被勾成仲裁者會被擋                     | 本單                                                                  |
| S142、S143、S144、S145                                                                                       | 讀 `getTaskReviewRoster`；連帶取消、說明文字、四個舊欄位不出現在前端                                     | —                                              | 本單（前端）                                                          |
| S77                                                                                                          | 成員管理第 3 步                                                                                          | 審核員改不到成員資料                           | 本單                                                                  |
| S159、S55、S71（#763 移交的後一半）                                                                          | 無（分頁列、`mm_` 參數、頁碼退回）；成員清單的 `total` 給頁數                                            | —                                              | 本單（前端）                                                          |
| S160、S161、S346                                                                                             | `getTaskMemberSearch` 在關鍵字不足時不查；沒有瀏覽名單的端點                                             | 搜尋可用三種條件                               | 本單                                                                  |
| S162、S163、S164                                                                                             | `getTaskMemberSearch`                                                                                    | 搜尋可用三種條件                               | 本單                                                                  |
| S165、S183（加入那一半）、03-02-S199                                                                         | `createTaskMembership`；建立者那一列來自 `getTaskMemberOverview` 的 `members`                            | 加入後成員清單更新                             | 本單                                                                  |
| S166、S167、S168                                                                                             | `createTaskMemberInvitation`                                                                             | 邀請成功顯示邀請中                             | 本單                                                                  |
| S348                                                                                                         | `getTaskMemberOverview.invitationAvailable`；邀請端點 `409`                                              | 沒有寄信服務時停用電子郵件邀請                 | 本單                                                                  |
| S169                                                                                                         | 無（信裡的連結落在登入頁；註冊入口在登入頁）                                                             | —                                              | 本單（前端）                                                          |
| S170、S171                                                                                                   | `createTaskInvitationAcceptance`                                                                         | 受邀者登入後成員資格變啟用                     | 本單                                                                  |
| S347                                                                                                         | `createTaskInvitationAcceptance` 的 Email 不相符                                                         | 用別的 Email 登入不算接受邀請                  | 本單                                                                  |
| S172、S173、S175、S176、S177、S324                                                                           | `getTaskMemberOverview` 的 `members`                                                                     | 成員清單欄位                                   | 本單                                                                  |
| S174                                                                                                         | 審核負荷的形狀（`assigned = pending + completed`）；數字目前是 0                                         | —                                              | 裁定：partial → #780                                                  |
| S178                                                                                                         | `getTaskMembershipImpact`；確認之前不寫                                                                  | 人數不足時停用要加註警告                       | 本單                                                                  |
| S179                                                                                                         | 停用與交接點（本單）；未送出作業退回（#772）                                                             | 停用標記員保留已提交、退回未提交               | 裁定：partial → #772                                                  |
| S180                                                                                                         | 重新指派後看不到前任草稿（#772、#770）                                                                   | —                                              | 裁定：moved → #772                                                    |
| S181                                                                                                         | 啟用不呼叫處理器（本單）；作業不回到他身上（#772）                                                       | 停用標記員保留已提交、退回未提交（啟用那一段） | 裁定：partial → #772                                                  |
| S182                                                                                                         | `getTaskMembershipImpact.annotatorShortfall`                                                             | 人數不足時停用要加註警告                       | 本單                                                                  |
| S183、S325                                                                                                   | 停用與移除只作用在那一列                                                                                 | 停用標記員保留已提交、退回未提交               | 本單                                                                  |
| S184、S185、S186、S187、S188                                                                                 | `getTaskMemberOverview` 的 `reviewAssignments`（區塊、仲裁標籤、唯讀、名冊變了列跟著變）；數字目前都是 0 | —                                              | 裁定：S185 本單；S184、S186、S187 partial → #780；S188 partial → #781 |
| S326                                                                                                         | 移除審核員、刪名冊列（本單）；待審退回（#780）                                                           | 停用審核員會移出名冊（移除那一段相同）         | 裁定：partial → #780                                                  |
| S343                                                                                                         | 最後一位專案負責人                                                                                       | 最後一位專案負責人不能停用或移除               | 本單                                                                  |
| S344                                                                                                         | 停用審核員：警告與移出有效名冊（本單）；待審退回（#780）                                                 | 停用審核員會移出名冊                           | 裁定：partial → #780                                                  |
| S345                                                                                                         | 重新啟用恢復名冊（本單）；退回的筆數不回來（#780）                                                       | 重新啟用審核員會恢復勾選                       | 裁定：partial → #780                                                  |
| 06-02-S43                                                                                                    | 授權第 2 步                                                                                              | 失效的成員身分被拒絕                           | 本單                                                                  |
| 07-01 的七條（#720 移交）                                                                                    | `getTaskRoleSummary`                                                                                     | 審核員看到審核作業                             | 裁定（Q10）：S03、S04、S16、S18 本單；S05、S06、S14 partial → #1028   |
| 02-01 的三項（#722 移交）                                                                                    | `getTaskRoleSummary` 的讀取中、失敗、重試                                                                | —                                              | 前端；見待決 17                                                       |

### Scenario: 審核員的設定分頁沒有編輯入口

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.detail.view）
  participant Router as get_task_settings_detail
  participant Service as TaskSettingsService
  participant Repo as TaskSettingsRepository
  participant SR as TaskSectionRepository
  participant RR as ReviewRosterRepository
  participant AC as account_service.actor_names
  participant DB as 資料庫
  Client->>Auth: GET /api/v1/tasks/{taskId}/task-settings-detail（審核員的 cookie）
  alt 沒有生效角色（含已停用、已移除、邀請中）
    Auth-->>Client: 404 NOT_FOUND
  else 只有標記員角色
    Auth-->>Client: 403 PERMISSION_DENIED
  else 審核員或專案負責人
    Auth->>Router: AccessGrant
    Router->>Service: detail(grant)
    Service->>Repo: find_settings(task_id)
    Repo->>DB: SELECT task 與當前設定版本（含 min_annotators、isolation_enabled、force_guideline、reset_setting_keys）
    alt 讀不到（授權之後被封存）
      Service-->>Client: 404 NOT_FOUND
    else 讀到
      Service->>SR: find_guideline(task_id, 目前版本)
      Service->>RR: counts(task_id)（只算 active 的成員資格）
      Service->>SR: last_isolation_change(task_id)
      SR->>DB: SELECT audit_events WHERE task_id AND action = task.isolation_changed ORDER BY occurred_at DESC LIMIT 1
      Service->>AC: actor_names(db, {建立者, 隔離異動的操作者})
      Service-->>Router: TaskSettingsDetailData（guideline、sampling、review 人數、resetSettings、revision）
      Router-->>Client: 200 envelope（Cache-Control: private, no-store）
    end
  end
  Note over Client: 審核員再送任何寫入：第 3 步 task.detail.edit／task.members.manage 不通過 → 403，資料不變
```

### Scenario: 改了指引內容就跳版本

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission + TASK_GUIDELINE_WRITABLE
  participant Router as update_task_guideline
  participant Service as TaskGuidelineUpdateService
  participant Repo as TaskSectionRepository
  participant Store as UploadStorage（core）
  participant DB as 資料庫
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-guideline（multipart，cookie、CSRF）
  alt 第 1–3 步不通過
    Auth-->>Client: 401／404／403
  else 任務不是草稿也不是等待 IAA 確認
    Auth-->>Client: 409（標記說明已不能編輯）
  else 通過
    Auth->>Router: AccessGrant
    Note over Router: 有上限地讀 multipart：超過 → 413；payload 不合 schema → 422
    Router->>Service: update(grant, form)
    Service->>Repo: find_guideline(task_id, None)
    alt revision 不同
      Service-->>Client: 409 TASK_SETTINGS_CONFLICT（rollback）
    else 文字超過 10,000 字、保留序號不存在或重複、一組超過 10 個
      Service-->>Client: 400 TASK_SETTINGS_INVALID（只有路徑與代碼）
    else 檢查通過
      Service->>Store: begin(guideline_scope)，逐一 stage 新附件
      alt 附件格式或內容不合
        Service-->>Client: 400 TASK_SETTINGS_INVALID（組別與序號，不帶檔名；batch.rollback）
      else 摘要與目前版本相同
        Note over Service: 只改強制顯示時寫 force_guideline 與 updated_at、不新增版本；都沒變則不寫
        Service-->>Router: detail(grant)
      else 摘要不同
        Service->>Repo: update_guideline(…, allowed = 草稿或等待 IAA 確認)
        Repo->>DB: UPDATE task SET current_guideline_version_id, force_guideline, updated_at WHERE 狀態在放行集合、未封存、updated_at 相符、有效專案負責人
        alt 0 列
          Service-->>Client: explain_refusal：404／403／409／409 TASK_SETTINGS_CONFLICT（batch.rollback）
        else 1 列
          Service->>Repo: add_guideline_version(task_id, 新識別碼, 四個內容欄位, 摘要)
          Repo->>DB: SELECT max(version_no)；INSERT task_guideline_version（版本 N+1，舊版留著）
          Service->>Store: batch.publish()
          Service->>Service: detail(grant)：同一個交易讀回
          Service->>DB: COMMIT（延後複合 FK 此時檢查）
          Service->>Store: batch.retain()
          Router-->>Client: 200 envelope（guideline.versionNo 為 N+1、新的 revision）
        end
      end
    end
  end
```

### Scenario: 等待階段改不了強制顯示

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission + TASK_GUIDELINE_WRITABLE
  participant Service as TaskGuidelineUpdateService
  participant Repo as TaskSectionRepository
  participant DB as 資料庫
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-guideline（任務在等待 IAA 確認，forceGuideline 與存著的不同）
  Auth->>DB: TaskStatusCondition：SELECT id, status FROM task WHERE id AND archived_at IS NULL
  Note over Auth: waiting_iaa_confirmation 在放行集合裡，往下走
  Auth->>Service: update(grant, form)
  Service->>Repo: find_guideline(task_id, None)
  alt forceGuideline 與存著的不同而任務不是草稿
    Service-->>Client: 409 TASK_NOT_DRAFT（rollback，四個內容欄位也不寫）
  else forceGuideline 沒變
    Note over Service: 照「改了指引內容就跳版本」寫入四個內容欄位
    Service-->>Client: 200 envelope
  end
  Note over Client: 其餘四個區塊的寫入在這個狀態都由 TASK_DRAFT_ONLY 回 409 TASK_NOT_DRAFT（#764 已驗）
```

### Scenario: 一次儲存是全有或全無

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission + TASK_DRAFT_ONLY
  participant Router as update_task_sampling
  participant Service as TaskSectionUpdateService
  participant Repo as TaskSettingsRepository
  participant SR as TaskSectionRepository
  participant DB as 資料庫
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-sampling（samplingValue 等於總筆數、minAnnotators 合法）
  Auth->>Router: AccessGrant（拒絕同 #764）
  Router->>Service: update_sampling(grant, update)
  Service->>Repo: find_settings(task_id)
  alt revision 不同
    Service-->>Client: 409 TASK_SETTINGS_CONFLICT（rollback）
  else samplingValue 不在 1 到總筆數減 1，或 minAnnotators 小於 2
    Service-->>Client: 400 TASK_SETTINGS_INVALID（errors：samplingValue、minAnnotators 的路徑與代碼；rollback）
    Note over DB: 三個值與隔離都沒有寫入，也沒有稽核紀錄
  else 全部合法
    Service->>SR: update_sampling(…)
    SR->>DB: 一個條件式 UPDATE 同時寫三個值、清重設標記、updated_at
    Service->>DB: COMMIT
    Router-->>Client: 200 envelope（新的 revision）
  end
```

### Scenario: 關掉資料隔離要先警示

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission + TASK_DRAFT_ONLY
  participant Service as TaskSectionUpdateService
  participant SR as TaskSectionRepository
  participant AU as AuditRecorder（core）
  participant DB as 資料庫
  Note over Client: 關掉開關的當下前端先開確認視窗（畫面 9）；選取消就恢復開啟，不送請求
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-sampling（isolationEnabled 為假）
  Auth->>Service: update_sampling(grant, update)
  Service->>DB: find_settings：isolation_enabled 目前為真
  alt confirmIsolationOff 不是真
    Service-->>Client: 409（不寫入、不留紀錄）
  else 已確認
    Service->>SR: update_sampling(…, isolation_enabled = false)
    SR->>DB: 條件式 UPDATE task
    alt 0 列
      Service-->>Client: explain_refusal：404／403／409
    else 1 列
      Service->>AU: record(db, task.isolation_changed：before true、after false、reason_code、操作者)
      AU->>DB: INSERT audit_events（同一個交易）
      Service->>DB: COMMIT
      Service-->>Client: 200 envelope（sampling.isolationLastChange 是這一筆）
    end
  end
  Note over Client: 之後重新打開不需要確認，也寫一筆；值沒變不寫
```

### Scenario: 審核員全被勾成仲裁者會被擋

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission + TASK_DRAFT_ONLY
  participant Router as update_task_review_roster
  participant Service as TaskSectionUpdateService
  participant MR as TaskMembershipRepository
  participant RR as ReviewRosterRepository
  participant DB as 資料庫
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-review-roster（兩位都 arbiter 為真）
  alt 審核員或格被關掉的專案負責人
    Auth-->>Client: 403 PERMISSION_DENIED
  else 不是草稿
    Auth-->>Client: 409 TASK_NOT_DRAFT
  else 通過
    Auth->>Router: AccessGrant
    Router->>Service: update_review_roster(grant, update)
    Service->>DB: find_settings，比 revision
    Service->>MR: holders(task, reviewer) 與每一位的狀態
    alt 清單是空的
      Service-->>Client: 400 TASK_SETTINGS_INVALID（reviewers required）
    else 有人不是啟用中的審核員或重複
      Service-->>Client: 400 TASK_SETTINGS_INVALID（reviewers[i].membershipId，不回送識別碼）
    else 扣掉仲裁者一個都不剩
      Service-->>Client: 400 TASK_SETTINGS_INVALID（reviewers no_plain_reviewer；原本的名冊沒被覆蓋）
    else 合法（例如兩位其中一位是仲裁者）
      Service->>DB: 條件式 UPDATE task SET updated_at（草稿、版本、有效專案負責人）
      Service->>RR: replace_active(task, entries)
      RR->>DB: DELETE 啟用中審核員而不在清單上的列；INSERT 或 UPDATE 清單上的列（停用中的人那一列不動）
      Service->>DB: COMMIT
      Router-->>Client: 200 envelope（review：審核員 2、仲裁者 1）
    end
  end
```

### Scenario: 審核員改不到成員資料

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.members.manage）
  participant DB as 資料庫
  Client->>Auth: POST／PUT／DELETE 成員管理的任一端點（只有審核員角色）
  Auth->>DB: 第 2 步：讀生效角色 → {reviewer}
  Auth->>DB: 第 3 步：讀 task.members.manage 的格 → 審核員的格不在 PRD 上限內
  Auth-->>Client: 403 PERMISSION_DENIED（handler 與 service 都沒有執行，成員資料不變）
  Note over Client: 讀取端點（成員清單、搜尋、審核指派）同樣 403，他讀不到任何 Email
```

### Scenario: 搜尋可用三種條件

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.members.manage）
  participant Service as TaskMemberService
  participant MR as TaskMembershipRepository
  participant MD as member_directory
  participant AS as account_service.search_member_accounts
  participant DB as 資料庫
  Client->>Auth: GET /api/v1/tasks/{taskId}/task-member-search?keyword=…&taskRole=annotator
  Auth->>Service: search(grant, keyword, annotator)
  alt 去空白後少於 2 個字
    Service-->>Client: 200 envelope（items 為空，不查詢）
  else 可以搜尋
    Service->>MR: holders(task, annotator)（未移除的那個角色）
    Service->>MD: search(db, keyword, exclude_ids, limit)
    MD->>AS: search_member_accounts(db, keyword, exclude_ids, limit)
    AS->>DB: SELECT users WHERE 未刪除、啟用中、姓名或 Email LIKE（跳脫特殊字元）、id NOT IN 排除清單 ORDER BY name, id LIMIT
    Service->>MR: active_task_counts(這幾個帳號)
    MR->>DB: SELECT user_id, COUNT(DISTINCT task_id) WHERE active 而且任務未封存、不是已完成
    Service-->>Client: 200 envelope（帳號識別碼、姓名、電子郵件、目前已在任務數量）
  end
  Note over Client: 已是審核員的人以標記員搜尋時仍出現，加入後才從標記員的候選消失（S164）
```

### Scenario: 加入後成員清單更新

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.members.manage）
  participant Service as TaskMemberService
  participant W as TaskMemberWriteRepository
  participant MD as member_directory
  participant MR as TaskMembershipRepository
  participant IR as TaskInvitationRepository
  participant DB as 資料庫
  Client->>Auth: POST /api/v1/tasks/{taskId}/task-memberships（userId、taskRole）
  Note over Auth: taskRole 不是 reviewer 或 annotator → 422（請求模型）
  Auth->>Service: add(grant, request)
  Service->>W: lock_task(task, 呼叫者, now)
  alt 0 列
    Service-->>Client: 404／403
  else 鎖到
    Service->>MD: accounts(db, {userId})
    alt 不存在、已刪除或停用
      Service-->>Client: 409（帳號無法加入；rollback）
    else 已持有這個角色（未移除）
      Service-->>Client: 409（重複；rollback）
    else 可以加入
      Service->>W: add_active(task, user, role)
      W->>DB: INSERT task_membership（active）
      Service->>IR: delete_matching(task, 他的 Email, role)
      Service->>DB: COMMIT
      Service-->>Client: 201 envelope（狀態為 active 的那一列）
    end
  end
```

### Scenario: 邀請成功顯示邀請中

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.members.manage）
  participant Service as TaskMemberInvitationService
  participant IR as TaskInvitationRepository
  participant MD as member_directory
  participant Mail as MailService.send_now
  participant W as TaskMemberWriteRepository
  participant DB as 資料庫
  Client->>Auth: POST /api/v1/tasks/{taskId}/task-member-invitations（email、taskRole）
  Auth->>Service: invite(grant, request)
  alt 正規化後格式不對或太長
    Service-->>Client: 400（路徑 email，不回送值）
  else 部署沒有寄信服務
    Service-->>Client: 409
  else 唯讀檢查
    Service->>IR: pending_exists(task, email, role)
    Service->>MD: by_email(db, email)，再以 holders 判斷是否已持有這個角色
    alt 重複（同一個 Email、同一個角色）
      Service-->>Client: 409（rollback）
    else 可以寄
      Service->>DB: ROLLBACK（結束唯讀交易）
      Service->>Mail: send_now(邀請信，連結帶新代碼)
      alt 寄送失敗
        Service-->>Client: 503（什麼都沒寫）
      else 寄出
        Service->>W: lock_task(task, 呼叫者, now)
        Service->>IR: add(email, role, hash_token(token), 呼叫者)
        alt 撞上唯一限制
          Service-->>Client: 409（rollback）
        else 寫入成功
          Service->>DB: COMMIT
          Service-->>Client: 201 envelope（kind invitation、status invited、name 為空、email）
        end
      end
    end
  end
```

### Scenario: 沒有寄信服務時停用電子郵件邀請

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.members.manage）
  participant Service as TaskMemberService
  participant Cfg as Settings（core config）
  Client->>Auth: GET /api/v1/tasks/{taskId}/task-member-overview
  Auth->>Service: overview(grant, 20, 0)
  Service->>Cfg: mail_configured()
  Service-->>Client: 200 envelope（invitationAvailable 為假，連同 members、reviewAssignments）
  Note over Client: 前端停用電子郵件邀請並寫出原因；搜尋照常可用
  Note over Client: 繞過畫面送邀請 → 409，不嘗試寄信、不寫入
```

### Scenario: 受邀者登入後成員資格變啟用

```mermaid
sequenceDiagram
  participant Client
  participant P as get_current_principal（core）
  participant Service as TaskMemberInvitationService
  participant IR as TaskInvitationRepository
  participant MD as member_directory
  participant W as TaskMemberWriteRepository
  participant MR as TaskMembershipRepository
  participant DB as 資料庫
  Note over Client: 點信裡的連結 → 登入頁帶 taskInvitation；用受邀的 Email 登入成功（createSession 不變）
  Client->>P: POST /api/v1/task-invitation-acceptances（cookie、CSRF，body：token）
  alt 沒有登入
    P-->>Client: 401 AUTH_REQUIRED
  else 已登入
    P->>Service: accept(principal, token)
    Service->>IR: find_by_token_hash(hash_token(token))
    Service->>MD: accounts(db, {principal.user_id}) 取目前的 Email
    alt 找不到邀請、Email 不同
      Service-->>Client: 200 envelope（accepted 為假）
    else Email 相同
      Service->>W: lock_task(task, None, now)
      alt 任務已封存（0 列）
        Service-->>Client: 200 envelope（accepted 為假，邀請留著）
      else 鎖到
        Service->>MR: 他是否已持有這個角色（未移除）
        opt 還沒有
          Service->>W: add_active(task, user, role)
        end
        Service->>IR: delete(task, invitation)
        Service->>DB: COMMIT
        Service-->>Client: 200 envelope（accepted 為真）
      end
    end
  end
  Note over Client: 照 01-01 進儀表板並重讀 getTaskRoleSummary；已登入的人點連結（S171）是同一個呼叫
```

### Scenario: 用別的 Email 登入不算接受邀請

```mermaid
sequenceDiagram
  participant Client
  participant P as get_current_principal（core）
  participant Service as TaskMemberInvitationService
  participant IR as TaskInvitationRepository
  participant MD as member_directory
  participant DB as 資料庫
  Client->>P: POST /api/v1/task-invitation-acceptances（以另一個 Email 的帳號登入，token 是轉寄來的）
  P->>Service: accept(principal, token)
  Service->>IR: find_by_token_hash(hash_token(token))
  IR->>DB: SELECT task_member_invitation WHERE token_hash
  Service->>MD: accounts(db, {principal.user_id})
  Service->>Service: 登入者目前的 Email 與邀請的 email 不同
  Service-->>Client: 200 envelope（accepted 為假，不帶任務資訊）
  Note over DB: 沒有新增成員資格，邀請仍在；他在這個任務沒有任何角色，任務範圍的請求仍是 404
```

### Scenario: 成員清單欄位

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.members.manage）
  participant Service as TaskMemberService
  participant MR as TaskMembershipRepository
  participant MD as member_directory
  participant WL as TASK_WORKLOAD（NoWorkRecorded）
  participant DB as 資料庫
  Client->>Auth: GET /api/v1/tasks/{taskId}/task-member-overview?limit=20&offset=0
  Auth->>Service: overview(grant, 20, 0)
  Service->>MR: page_members(task, 20, 0)
  MR->>DB: SELECT … FROM task_membership WHERE 未移除 UNION ALL SELECT … FROM task_member_invitation ORDER BY 專案負責人在前, created_at, id LIMIT OFFSET；另一個 COUNT
  Service->>MR: active_count(task, project_leader)
  Service->>MD: accounts(db, 這一頁的帳號)
  Service->>WL: open_work(db, task, 這一頁的審核員)
  WL-->>Service: 全部為 0
  Service->>WL: review_pools(db, task)
  Service-->>Client: 200 envelope（members 這一頁：每列 kind、name 或 deletedCode、email、taskRole、status、reviewLoad、joinedAt、lastActivityAt、lastActiveLeader）
  Note over Client: offset 超出時 items 為空、total 照實回；前端依 total 退回第一頁（S71）
```

### Scenario: 人數不足時停用要加註警告

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.members.manage）
  participant Service as TaskMemberService
  participant MR as TaskMembershipRepository
  participant RR as ReviewRosterRepository
  participant WL as TASK_WORKLOAD
  participant DB as 資料庫
  Client->>Auth: GET /api/v1/tasks/{taskId}/task-membership-impacts/{membershipId}
  Auth->>Service: impact(grant, membership_id)
  Service->>MR: find_member(task, membership_id)
  alt 不在這個任務、已移除或不存在
    Service-->>Client: 404 NOT_FOUND
  else 讀到
    Service->>WL: open_work(db, task, {membership_id})
    alt 啟用中的標記員
      Service->>MR: active_count(task, annotator)
      Service->>DB: 讀 task.min_annotators
      Service->>Service: annotatorShortfall = 啟用中標記員數 - 1 < min_annotators
    else 啟用中的審核員
      Service->>RR: effective(task)
      Service->>Service: reviewerShortfall = 有效名冊上未被指定為仲裁者的人扣掉他之後是 0
    end
    Service-->>Client: 200 envelope（openAnnotations、pendingReviews、annotatorShortfall、reviewerShortfall）
  end
  Note over Client: 前端據此組確認視窗（畫面 7）；確認之前沒有任何寫入（S178）
```

### Scenario: 停用標記員保留已提交、退回未提交

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.members.manage）
  participant Router as update_task_membership_status
  participant Service as TaskMemberService
  participant W as TaskMemberWriteRepository
  participant MR as TaskMembershipRepository
  participant H as MEMBERSHIP_LAPSE_HANDLERS
  participant DB as 資料庫
  Client->>Auth: PUT /api/v1/tasks/{taskId}/task-membership-statuses/{membershipId}（status disabled）
  Auth->>Router: AccessGrant（拒絕同「審核員改不到成員資料」）
  Router->>Service: set_status(grant, membership_id, disabled)
  Service->>W: lock_task(task, 呼叫者, now)
  alt 0 列
    Service-->>Client: 404／403（rollback）
  else 鎖到
    Service->>MR: find_member(task, membership_id)
    alt 讀不到
      Service-->>Client: 404 NOT_FOUND（rollback）
    else 已經是停用
      Service-->>Router: 那一列（不寫）
    else 啟用中
      Service->>W: set_status(task, id, active, disabled)
      W->>DB: UPDATE task_membership SET membership_status = disabled, updated_at WHERE id AND task_id AND membership_status = active
      loop MEMBERSHIP_LAPSE_HANDLERS 的每一個（目前沒有；#772 登錄退回未送出作業與作廢草稿）
        Service->>H: release(db, MembershipLapse(task, id, annotator, disabled, now))
        alt 處理器丟出例外
          Service-->>Client: 500（整筆 rollback，成員狀態不變）
        end
      end
      Service->>DB: COMMIT
      Router-->>Client: 200 envelope（狀態為 disabled 的那一列；他的其他角色那一列不變）
    end
  end
  Note over Client: 之後啟用：同一個端點 status active，不呼叫處理器，不取回任何作業（S181）
```

### Scenario: 最後一位專案負責人不能停用或移除

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（task.members.manage）
  participant Service as TaskMemberService
  participant W as TaskMemberWriteRepository
  participant MR as TaskMembershipRepository
  participant DB as 資料庫
  Client->>Auth: PUT …/task-membership-statuses/{自己那一列}（disabled）或 DELETE …/task-memberships/{自己那一列}
  Auth->>Service: set_status 或 remove
  Service->>W: lock_task(task, 呼叫者, now)
  Service->>MR: find_member(task, membership_id)
  Service->>MR: active_count(task, project_leader)
  alt 這一列是啟用中的專案負責人而且只剩他一位
    Service-->>Client: 409（rollback，什麼都沒變）
  else 還有別的啟用中專案負責人
    Note over Service: 照一般的停用或移除（本期不能再加第二位，所以實際不會走到）
  end
  Note over Client: 清單的 lastActiveLeader 為真，前端兩顆按鈕看得到但不可用並說明原因
```

### Scenario: 停用審核員會移出名冊

```mermaid
sequenceDiagram
  participant Client
  participant Service as TaskMemberService
  participant W as TaskMemberWriteRepository
  participant RR as ReviewRosterRepository
  participant H as MEMBERSHIP_LAPSE_HANDLERS
  participant DB as 資料庫
  Note over Client: 先讀 getTaskMembershipImpact：reviewerShortfall 為真 → 確認視窗先警告（任務已離開草稿也一樣）
  Client->>Service: PUT …/task-membership-statuses/{審核員那一列}（disabled；授權同上）
  Service->>W: lock_task；find_member；set_status(active → disabled)
  Note over RR: 名冊列不動；有效名冊只算 active 的成員資格，所以他已不在審核員與仲裁者名冊
  loop 每一個交接處理器（目前沒有；#780 登錄待審退回）
    Service->>H: release(db, MembershipLapse(…, reviewer, disabled, now))
  end
  Service->>DB: COMMIT
  Service-->>Client: 200 envelope
  Note over Client: 移除審核員（S326）同一條路，多一步 RR.delete_for(task, id)，所以被移除的人不恢復
```

### Scenario: 重新啟用審核員會恢復勾選

```mermaid
sequenceDiagram
  participant Client
  participant Service as TaskMemberService
  participant W as TaskMemberWriteRepository
  participant RR as ReviewRosterRepository
  participant DB as 資料庫
  Client->>Service: PUT …/task-membership-statuses/{審核員那一列}（active；沒有確認視窗）
  Service->>W: lock_task；find_member
  alt 目前是停用
    Service->>W: set_status(disabled → active)
    Note over RR: 他的名冊列還在（含 can_arbitrate），有效名冊自動把他算回來，原本是仲裁者的也恢復
    Note over Service: 不呼叫交接處理器，已退回的審核筆數不回到他身上（#780）
    Service->>DB: COMMIT
    Service-->>Client: 200 envelope
  else 已經是啟用
    Service-->>Client: 200 envelope（不寫）
  end
```

### Scenario: 失效的成員身分被拒絕

```mermaid
sequenceDiagram
  participant Client
  participant Auth as require_permission（任一任務範圍的鍵）
  participant Z as TaskRoleReader
  participant DB as 資料庫
  Note over Client: 專案負責人已把這個人在任務裡的唯一一列停用（或移除）並 commit
  Client->>Auth: 這個人送出任一任務範圍的請求（例如 GET /api/v1/tasks/{taskId}）
  Auth->>Z: active_roles(db, task_id, user_id)
  Z->>DB: SELECT task_role WHERE active_membership(user_id) AND task_id
  DB-->>Z: 零列（disabled、removed 都不算生效）
  Auth-->>Client: 404 NOT_FOUND（與任務不存在同一個回應）
```

### Scenario: 審核員看到審核作業

07-01 側欄依任務角色呈現；後端只提供角色名稱集合（見待決 16，已決 Q10）。

```mermaid
sequenceDiagram
  participant Client
  participant P as get_current_principal（core）
  participant Router as get_task_role_summary
  participant Service as TaskRoleSummaryService
  participant MR as TaskMembershipRepository
  participant DB as 資料庫
  Client->>P: GET /api/v1/task-role-summary（cookie）
  alt 沒有登入
    P-->>Client: 401 AUTH_REQUIRED
  else 已登入
    P->>Router: Principal
    Router->>Service: summarize(principal)
    Service->>MR: held_roles(principal.user_id)
    MR->>DB: SELECT DISTINCT task_role FROM task_membership WHERE active_membership(user_id)
    Service-->>Router: TaskRoleSummaryData（例：heldRoles 為 reviewer）
    Router-->>Client: 200 envelope（Cache-Control: private, no-store；不帶任務識別碼）
  end
```

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                    | 異動           | 摘要                                                                                                                                                                                                                                  |
| :------------------------------------ | :------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| §模組一覽                             | 修改           | `task` 那一列補上任務詳情、設定分頁與成員管理的端點                                                                                                                                                                                   |
| §預定模組與資料表歸屬、§47 張表的歸屬 | 修改           | `task` 的表數 26 → 27，現況加規劃中的兩張表與 `task` 第三批；逐表對照加 `task_member_invitation`；節名 46 → 47                                                                                                                        |
| §預期的跨模組呼叫                     | 修改           | 第 1 列寫明成員管理的三個 `account` 公開函式；「不算進」表的 `account` → `task` 那一列改成「接受邀請是 `task` 的端點，由前端登入後呼叫」                                                                                              |
| §account 的 Service 表                | 新增一列       | `member_accounts.py` 的三個公開函式與 `MemberAccount`                                                                                                                                                                                 |
| §task 開頭段與分層表                  | 修改           | 新端點、新檔案、兩處跨模組呼叫、Models 與錯誤列的規劃項目                                                                                                                                                                             |
| §03-03 調整任務設定                   | 修改           | `TaskDraftCondition` 改名 `TaskStatusCondition`，`TASK_DRAFT_ONLY` 不變；Class 圖與兩張 Sequence 圖的參與者名稱跟著改                                                                                                                 |
| §03-03 標記說明、抽樣設定與審核設定   | 新增           | 五個端點與 `getTaskSettingsDetail` 加欄位、兩個狀態條件、標記說明、抽樣設定、重設標記、審核名冊、答案隔離、依賴；分層表、Class 圖與一張 Sequence 圖（儲存抽樣設定並關掉資料隔離）                                                     |
| §03-03 成員管理                       | 新增           | 十個端點、序列化、成員資格狀態、交接點、數字來源、名冊跟著變、邀請、接受、搜尋、任務角色彙總、答案隔離、依賴；分層表、Class 圖與三張 Sequence 圖（停用一列成員並交給後續處理、寄出電子郵件邀請、受邀者用受邀的 Email 登入後接受邀請） |
| §後端基礎建設 › `core/` 各模組        | 修改           | `audit_registry.py` 的 `AUDIT_ACTIONS` 列出規劃中的 `task.isolation_changed`（同時補上既有的 `role_permission.updated`）                                                                                                              |
| §已知限制                             | 修改、新增一列 | 第 4 步那一列改成 `TaskStatusCondition` 的兩個實例；新增「成員停用或移除時的作業退回、審核負荷與兩個池子的數字」                                                                                                                      |
| §待決                                 | 刪除一列       | 第 3 列（接受邀請放哪一邊）由本設計回答                                                                                                                                                                                               |
| §決策紀錄                             | 新增一列       | 2026-12-17 規劃列，待實作後依程式校正                                                                                                                                                                                                 |

`endpoint-authorization.mdx` 與 `error-codes.mdx` 由 api-contract 改。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`（§規模、§九個領域分組、§`task`、§`task_membership`、§`task_reviewer_roster_member`、新增 §`task_member_invitation`、§`task` 組不進表的推導值、附錄、§待決、§決策紀錄）
- ER：`docs/diagrams/architecture/database-schema.er.json`（meta 的張數與欄數、`task` 組說明、`task` 與 `task_membership` 的欄位、新增 `task_member_invitation`）
- `pnpm check:er` 已通過。

一個 Alembic revision（接在 `be8c6af4c475` 之後），由 `dba` 實作：

| 表                            | 異動             | 欄位／索引                                                                                                                                                                                                                                                                       | 波及的表（依字典 FK 與被參照）                                                                                                                                                                      | Alembic migration 可逆                                                                          | SQLite 與 PostgreSQL 的差異                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| :---------------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task`                        | 加兩欄（第三批） | `min_annotators integer NOT NULL DEFAULT 2`，CHECK `ck_task_min_annotators_minimum (min_annotators >= 2)`；`reset_setting_keys`（PostgreSQL `jsonb`、SQLite JSON 文字）`NOT NULL DEFAULT '[]'`                                                                                   | 被 `task_config_version`、`task_guideline_version`、`task_membership`、`task_creation_request`、`audit_events`（欄位）參照；自己有兩個延後複合 FK。**不重建這張表**，所以被參照與延後 FK 都不受影響 | 可逆：downgrade 刪兩欄；`min_annotators` 的值與重設標記遺失（已知的資料損失，只影響 downgrade） | `min_annotators` 的 CHECK 兩個資料庫都寫成**欄位自己的約束**，不重建表：Alembic 的 `op.add_column` 不會發出掛在 `sa.Column` 上的 `CheckConstraint`，而 `op.create_check_constraint` 在 SQLite 要整張表 batch 重建，所以 migration 直接下原生 DDL：`op.execute("ALTER TABLE task ADD COLUMN min_annotators INTEGER NOT NULL DEFAULT 2 CONSTRAINT ck_task_min_annotators_minimum CHECK (min_annotators >= 2)")`（SQLite 與 PostgreSQL 語法相同，`INTEGER` 在 PostgreSQL 即 `integer`；PostgreSQL 加欄位時預設值為常數，不重寫整表）。`reset_setting_keys` 以一般 `op.add_column` 加。SQLite 3.37 起會對既有列檢查，預設值 2 一定通過；downgrade 在 SQLite 用 `op.drop_column`（SQLite 3.35 起的原生 `DROP COLUMN`；欄位約束只參照自己，允許刪），先刪 `min_annotators` 再刪 `reset_setting_keys`；PostgreSQL 的 `DROP COLUMN` 連帶刪掉欄位上的 CHECK。**比對測試**：`backend/tests/unit/test_check_constraints_match_migrations.py` 以 `ast` 找 migration 裡的 `sa.CheckConstraint(..., name=op.f("<name>"))` 呼叫，原生 DDL 字串它看不到。所以 migration 另有一個模組層級常數 `MIN_ANNOTATORS_CONDITION = "min_annotators >= 2"`，原生 DDL 以它組字串，並用 `sa.CheckConstraint(MIN_ANNOTATORS_CONDITION, name=op.f("ck_task_min_annotators_minimum"))` 的 `.sqltext` 產生 DDL 裡的條件片段，讓這個呼叫以 ast 找得到的形式存在於 migration（條件取自模組層級常數，測試的 `_module_level_string` 讀得到）。model 的 `Task.__table_args__` 照既有慣例宣告 `CheckConstraint("min_annotators >= 2", name="min_annotators_minimum")`（命名慣例補成 `ck_task_min_annotators_minimum`），並在測試的 parametrize 加一列 `(Task.__table__, <本 revision 檔>, "ck_task_min_annotators_minimum")`，文字逐字相同 |
| `task_membership`             | 加唯一索引       | `uq_task_membership_task_id_id (task_id, id)`                                                                                                                                                                                                                                    | 新的父鍵：`task_reviewer_roster_member` 的複合 FK 指向它；之後 §六、§七、§九 的複合 FK 也用它                                                                                                       | 可逆：downgrade 先刪名冊表再刪索引                                                              | 兩種都以 `CREATE UNIQUE INDEX`，不重建表；SQLite 的 FK 父鍵可以是唯一索引，PostgreSQL 的 FK 也接受非部分的唯一索引                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `task_reviewer_roster_member` | 新表             | 四欄照字典；PK `(task_id, reviewer_membership_id)`；FK `task_id` → `task.id` RESTRICT；複合 FK `(task_id, reviewer_membership_id)` → `task_membership(task_id, id)` RESTRICT                                                                                                     | 指向 `task`、`task_membership`；沒有表指向它                                                                                                                                                        | 可逆：downgrade 刪表（名冊資料遺失）                                                            | 相同；`can_arbitrate` 的伺服器預設 `false`（SQLite 存 0）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `task_member_invitation`      | 新表             | 七欄照字典；唯一 `uq_task_member_invitation_task_id_email_task_role`、`uq_task_member_invitation_token_hash`；CHECK `ck_task_member_invitation_task_role_allowed`（由 `ASSIGNABLE_TASK_ROLES` 推出）；FK `task_id` → `task.id`、`invited_by_user_id` → `users.id`，都是 RESTRICT | 指向 `task`、`users`；沒有表指向它                                                                                                                                                                  | 可逆：downgrade 刪表（還沒接受的邀請遺失，連結失效）                                            | 相同；`email` 存正規化之後的值，不用 `lower()` 索引（與 `users.email` 同一個理由：SQLite 的 `lower()` 只轉 ASCII）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

- 字典 §待決 第 4 列（以 Email 邀請還沒有帳號的人怎麼記）與第 6 列（`min_annotators` 的初值）由本設計回答，已從字典移除；兩者也列在 §system-analysis 待決的處理 的待決 11、3，clarification 改判時回頭改字典。
- `target_agreement_overrides` 不在本 change：字典改寫成由指標與預設門檻登錄表（#1115）的 migration 補上。
- `audit_events.task_id` 仍沒有 FK：本 change 是第一個寫任務範圍稽核的功能，但在 SQLite 補 FK 要 batch 重建 `audit_events`，會拿掉它的只新增觸發器；本 change 不加（見 SD-7）。
- 執行期的兩種資料庫差異：`page_members` 的 `UNION ALL` 與 `COUNT(DISTINCT …)` 兩邊都支援；`reset_setting_keys` 整份讀寫、不在 SQL 裡比對 JSON；鎖任務列在 PostgreSQL 是列鎖、在 SQLite 是資料庫寫入鎖，等鎖逾時是資料庫錯誤（`500`），與封存草稿任務相同。

## 給使用者的介面說明

本 change 只改 `app/core/` 的一個資料檔：`app/core/audit_registry.py` 的 `AUDIT_ACTIONS` 加一筆 `AuditActionSpec("task.isolation_changed", "task", "change", "required", (AuditFieldSpec("isolation_enabled", pii=False), AuditFieldSpec("reason_code", pii=False, allowed_values=frozenset({"sampling_settings"}))))`。`AuditRecorder`、`AuditRegistry`、`audit.py` 的介面與行為都不變；這是 `audit_registry.py` 開頭寫明的「新增一種動作只加一筆登錄」。

| 項目               | 說明                                                                                                                                                                                                                                                                                                                                                                                                            |
| :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 例外的分類         | 登錄本身不合規則（名稱太長、重複、欄位名含禁用片段）在 import 時丟 `ValueError`，是伺服器故障，啟動就失敗、測試抓得到。`AuditRecorder.record` 對不合登錄的 entry 丟 `AuditEntryError`（例如 `reason_code` 不是 `sampling_settings`、`task_id` 沒帶），也是呼叫端的程式錯誤、伺服器故障，`TaskSectionUpdateService` 不接住，整筆 rollback 成 `500`；它不是使用者可修正的拒絕。沒有 callback 或驗證器由呼叫端傳入 |
| 同步或 async       | `record` 是同步、沒有 I/O：只檢查並 `session.add`；實際寫入在呼叫端的 `COMMIT`                                                                                                                                                                                                                                                                                                                                  |
| 失敗後誰處理       | 沒有重試。`record` 失敗或 commit 失敗時由 `TaskSectionUpdateService` rollback，抽樣設定與稽核一起不寫；使用者重新儲存即可                                                                                                                                                                                                                                                                                       |
| 生命週期與執行邊界 | `AUDIT_REGISTRY` 在 import 時建一次、唯讀，跨請求共用；`AuditRecorder` 每次呼叫時建、不保存狀態；只在 API 的 async session 用，本 change 沒有 worker 端的寫入                                                                                                                                                                                                                                                   |
| 下一個已知呼叫者   | #768 推進試標與正式標記時若要記錄狀態轉換或隔離相關的發布事件，各自加自己的登錄；若它也改資料隔離，沿用 `task.isolation_changed` 並在 `reason_code` 的 `allowed_values` 加一個值（改這一筆登錄，不改 `audit.py`）                                                                                                                                                                                               |

另外：`account` 模組加的 `member_accounts.py` 是業務模組的公開函式，不是 `app/core/` 的共用元件，介面寫在 §元件清單 與 `backend-modules.mdx` §account。

## 權限檢查點

| 層                              | 檢查什麼                                                                                                                                                                         |
| :------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `require_permission`（core）    | 第 1–3 步：登入者、生效角色、`task.detail.view`／`task.detail.edit`／`task.members.manage` 的格；設定寫入的第 4 步 `TaskStatusCondition`                                         |
| `get_current_principal`（core） | 兩個不帶任務的端點只認登入者                                                                                                                                                     |
| Service                         | 業務條件：revision、內容檢查、強制顯示只限草稿、關隔離的確認、名冊人選必須是啟用中的審核員、最後一位專案負責人、重複、帳號可用、寄信服務、Email 相符、附件版本與序號屬於這個任務 |
| Repository                      | 寫入那一刻的第二道確認：條件式 `UPDATE` 的狀態、版本與 `EXISTS`（有效專案負責人）；`lock_task` 的 `EXISTS`                                                                       |
| 回應組裝                        | 明列欄位，不回 raw ORM：Email 只在成員管理；名冊姓名只在 `getTaskReviewRoster`；`token_hash`、帳號識別碼以外的帳號資料、建立者與操作者的帳號識別碼都不回                         |

**欄位遮蔽**：

| 角色                                                 | 設定讀取             | 名冊人選                 | 成員管理                           | 附件  |
| :--------------------------------------------------- | :------------------- | :----------------------- | :--------------------------------- | :---- |
| 專案負責人                                           | 全部                 | 姓名、勾選（不含 Email） | 全部（含 Email、目前已在任務數量） | 兩組  |
| 審核員                                               | 全部（名冊只有人數） | `403`                    | `403`                              | 兩組  |
| 標記員                                               | `403`                | `403`                    | `403`                              | `403` |
| 沒有生效角色（含系統管理員、邀請中、已停用、已移除） | `404`                | `404`                    | `404`                              | `404` |

**標記員能接觸到的任何地方都看不到答案**：本 change 的端點對標記員全部在第 3 步就拒絕（設定與成員管理）或只回他自己的角色名稱（任務角色彙總）與一個布林（接受邀請）；審核員那一組說明只經 `task.detail.view` 給專案負責人與審核員。交接點讓 #772 在停用、移除的同一個交易裡作廢草稿，接手的人看不到前任寫的內容。

## system-analysis 待決的處理

| 待決                         | 本設計採取的寫法                                                                                                                                                                                                                                     | 狀態                   | 定案不同時後端要改什麼                                                                                               |
| :--------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------- | :------------------------------------------------------------------------------------------------------------------- |
| 1 作業資料不存在             | 維護者裁定 (b)：交接點 `MEMBERSHIP_LAPSE_HANDLERS` 與 `TaskWorkloadReader`；逐列帳見 §關鍵情境                                                                                                                                                       | 已裁定（2026-12-17）   | —                                                                                                                    |
| 2 指標與門檻登錄表           | 維護者裁定：#1115；本 change 沒有門檻欄、沒有指標清單                                                                                                                                                                                                | 已裁定（2026-12-17）   | —                                                                                                                    |
| 3 最少標記者數的初值         | 伺服器預設 `2`，新任務與既有任務都從 2 開始；03-02 不收                                                                                                                                                                                              | 已決（Q6）             | 只改 migration 的預設值與字典                                                                                        |
| 4 門檻沒填與重設             | 隨待決 2 移交 #1115；`plan_resets` 與 `reset_setting_keys` 由 #1115 加門檻的鍵                                                                                                                                                                       | 已決（Q2，移交 #1115） | —                                                                                                                    |
| 5 判定用哪個門檻             | 不在本 change（#784、#785）                                                                                                                                                                                                                          | 已決（Q2，移交 #1115） | —                                                                                                                    |
| 6 風險等級的覆寫欄位         | 不加；05-02 第 4 條與 03-03 §抽樣設定 第 10 條的關係交 #1115 釐清（Q2）                                                                                                                                                                              | 已決（Q2，移交 #1115） | 若要加欄位，抽樣設定多一組請求欄位與 `task` 的欄                                                                     |
| 7 審核設定看哪一格           | 寫入看 `task.members.manage`（術語表把名冊歸在成員管理），入口依 `viewer.canManageMembers`；名冊人選的讀取與寫入一致（Q3）；設定檢視的人數仍看 `task.detail.view`                                                                                    | 已決（Q3）             | 改回 `task.detail.edit`：`updateTaskReviewRoster` 的格與 `getTask` 的入口判斷跟著改                                  |
| 8 關掉隔離看哪一格           | `task.detail.edit`，不啟用 `task.lifecycle.manage`                                                                                                                                                                                                   | 已決（Q4）             | 改看 `task.lifecycle.manage`：先啟用那個鍵（`permissions.py`、矩陣），抽樣設定的路由多掛一個依賴                     |
| 9 哪些狀態能異動成員         | 未封存的任務在任何狀態都能加入、停用、啟用、移除、邀請                                                                                                                                                                                               | 已決（Q6）             | 加一個 `TaskStatusCondition` 掛在成員寫入上                                                                          |
| 10 接受邀請的條件            | 只在呼叫 `createTaskInvitationAcceptance`（帶信裡的代碼）時判斷；任何登入方式（含 Google）都算，只看登入者目前的 Email；沒有帳號的人註冊後怎麼帶著代碼回來由前端決定；不動 01-01、01-02 的後端                                                       | 已決（Q6）             | 若要「任何一次用受邀 Email 的登入都算」：要在 `account` 的登入流程呼叫 `task`（多一條 `account` → `task`，雙向依賴） |
| 11 重複判斷依 Email 還是帳號 | 兩者都算：同一個 Email 的未接受邀請，或那個 Email 的帳號已持有那個角色；邀請記在 `task_member_invitation`；停用的帳號照樣可以被邀請（他登入不了，所以一直是邀請中）；已刪除的帳號 Email 已被改寫，不會相符                                           | 已決（Q6）             | 只依 Email：拿掉 `by_email` 那一段                                                                                   |
| 12 邀請會不會過期            | 不過期；移除邀請就失效；接受時比對登入者**目前**的 Email，接受前改了 Email 就不算                                                                                                                                                                    | 已決（Q6）             | 加 `expires_at` 欄與過期的處理                                                                                       |
| 13 當場寄還是排入背景        | `send_now` 當場寄，寄出才記下邀請，失敗什麼都不寫（`503`）                                                                                                                                                                                           | 已決（Q6）             | 改 `enqueue`：先寫邀請再排入，最終失敗要另一套撤回或標示                                                             |
| 14 搜尋的範圍與上限          | 只找啟用中、未刪除的帳號；上限 20 筆，超過時不提示、回應不帶 `truncated`；目前已在任務數量算不同任務數                                                                                                                                               | 已決（Q7）             | 只改 `search_member_accounts` 的條件、上限常數與計數查詢                                                             |
| 15 重新啟用一律恢復          | 一律恢復：停用時名冊列不動，草稿期間的儲存也不動停用中的人那一列                                                                                                                                                                                     | 已決（Q6）             | 若「草稿期間改過名冊就不恢復」：`replace_active` 改成連停用中的人一起換                                              |
| 16 07-01 的七條與目前任務    | `getTaskRoleSummary` 只回生效角色名稱；目前任務在任務詳情頁取 `getTask.viewer.roles`，其他頁沒有目前任務；S05、S06 的「目前任務是標記員」要到 04 模組的頁面才有，partial：本單驗角色來源與任務詳情頁上的呈現，標記員進不了任務詳情的那一半移交 #1028 | 已決（Q10）            | 若要伺服器記「目前任務」：加欄位或端點（字典與 migration）                                                           |
| 17 儀表板版面還沒有內容      | 後端無影響；任務角色接上之後的版面由前端與 #733、#736、#741 處理                                                                                                                                                                                     | 已決（Q9）             | —                                                                                                                    |
| 18 標記員只讀標記員那一組    | 不在本 change，整條移交 #777（工作區）；模型已把兩組分欄，讀取端點由 #777 依 Hard Rule 6 寫                                                                                                                                                          | 已決（Q9）             | 若留在本 change：加一個掛標記作業鍵的讀取端點，只回標記員那一組                                                      |
| 19 建立時就關掉隔離的任務    | 後端不補確認、不補紀錄（建立時的值不是「變動」）                                                                                                                                                                                                     | 已決（Q9，列給維護者） | 若要補：#768 或 03-02 加確認，並在建立時寫一筆 `task.isolation_changed`                                              |
| 20 隔離異動顯示什麼          | 最後一筆的時間、操作者目前的姓名或刪除短碼、前後值；原因碼只有 `sampling_settings`；沒有任何異動時回 `null`                                                                                                                                          | 已決（Q8）             | 只改 `TaskIsolationChangeData` 的欄位                                                                                |
| 21 最後活動與加入時間        | `lastActivityAt` 在標記活動存在之前一律為空（前端顯示 `—`）；成員資格的加入時間是 `created_at`（接受邀請的時間），邀請列是邀請時間                                                                                                                   | 已決（Q11）            | —                                                                                                                    |
| 22 文案                      | 後端只回錯誤碼與路徑；邀請信的中英文案由 ui-design 與 clarification 定                                                                                                                                                                               | 已決（Q11）            | 只改 `invitation_mail.py` 的常數                                                                                     |
| 23 業務流程補回規格          | 不影響後端                                                                                                                                                                                                                                           | 已決（Q12）            | —                                                                                                                    |

## 技術待決問題

| #     | 問題                                                                                                                                     | 建議                                                                                                                                         | 狀態                                   |
| :---- | :--------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------- |
| SD-1  | 畫面 5「已重設為預設值」要撐到下一次儲存抽樣設定：存在伺服器（新欄 `task.reset_setting_keys`），還是只在前端這一次的畫面狀態             | 存在伺服器：規格寫「下一次儲存之後消失」，重新整理或換人看都要在；欄位是設定鍵的清單，#1115 加門檻的鍵不必再改 schema                        | 已決（Q8）                             |
| SD-2  | 關掉資料隔離的確認只在前端，還是儲存請求也要帶 `confirmIsolationOff`                                                                     | 也要帶：繞過畫面的請求不能跳過「要求二次確認」（§資料隔離 第 7 條），做法與 `acknowledgeResets` 相同                                         | 已決（Q8）                             |
| SD-3  | 成員異動要不要更新 `task.updated_at`：會讓設定分頁拿著舊 revision 的儲存得到 `409`，任務列表的「最近更新」也會因加人而前進               | 要：鎖任務列本來就寫這一欄；名冊的有效人數因停用而變時，設定分頁的舊資料本來就過時                                                           | 已決（Q6）                             |
| SD-4  | `task_membership.membership_status` 的 `invited` 不再寫入，要不要以 migration 從 CHECK 拿掉                                              | 本 change 不拿：拿掉要在 SQLite 重建 `task_membership`（被很多複合 FK 規劃指向），代價大於留著一個不寫的值；字典已寫明不寫入                 | 已決（Q6）                             |
| SD-5  | 成員異動（加入、停用、移除、邀請、接受）要不要寫稽核                                                                                     | 不寫：規格只要求隔離的異動紀錄；若要，加一組 `task_member.*` 登錄即可，不改流程                                                              | 已決（Q6）                             |
| SD-6  | `getTaskRoleSummary` 要不要權限鍵                                                                                                        | 不要：只回登入者自己的角色名稱，與 `getCurrentSession` 相同；側欄 07-01 只看任務角色、不讀矩陣（#720 sidebar-nav SD-6 已決）                 | 已決（Q10）                            |
| SD-7  | `audit_events.task_id` 的 FK 還沒加（字典寫「`task` 表落地的 migration 才加」，`c5917723a094` 沒有加）                                   | 本 change 不加：SQLite 要 batch 重建 `audit_events` 會拿掉只新增觸發器；寫入一定在任務存在的交易裡。另開 issue 由 dba 決定做法               | 已決（Q9，列為 PR 殘留風險，不另開單） |
| SD-8  | 規格 03-03 的「資料規劃入口」列了 13 張表，沒有 `task_member_invitation`；`docs/specs/` 本 change 不能改                                 | ER 圖這張表暫不寫規格來源宣告行（`pnpm check:er` 因此通過），字典寫明；請維護者以 `spec-writing` 在入口補上這張表（14 張），之後 ER 補宣告行 | 已決（Q12，列給維護者）                |
| SD-9  | system-analysis 需求矛盾 M7（盤點總帳的任務角色仍寫兩種）                                                                                | `data-field-inventory.mdx` 是凍結的歷史快照，不再更新；字典與規格頁已是三種，本 change 不改總帳                                              | 已決（Q9，不做）                       |
| SD-10 | 搜尋結果的欄「帳號」與「電子郵件」：本平台的登入帳號就是 Email（`users.email`），兩欄會是同一個值                                        | 回應只有 `name`、`email`，「帳號」欄顯示什麼由 ui-design 與 clarification 定（例如同一個值，或拿掉其中一欄要走 `spec-writing`）              | 已決（Q7）                             |
| SD-11 | 前端的任務角色列舉：`frontend/src/lib/task-roles.ts` 與 Orval 產生的型別兩份                                                             | 以 `lib/task-roles.ts` 為準，`lib/` 不 import `api/`；在 `features/` 以型別測試確認產生的列舉與它相同，屬前端 design                         | 已決（design，交給 design.md）         |
| SD-12 | 邀請信要不要帶任務名稱                                                                                                                   | 帶：受邀者需要知道是哪個任務；不帶任何標記內容；名稱經 `html.escape`                                                                         | 已決（Q6）                             |
| SD-13 | 本 change 改 `app/core/audit_registry.py`（共用層），依 `AGENTS.md` Dispatch 不能與其他產品單同一波平行；前端的 `app-shell` 也已是共用層 | 照規則：本單實作期間單獨一波                                                                                                                 | 已知                                   |
| SD-14 | 一次寫入的查詢數：授權約 5 個、讀 1–3 個、鎖任務 1 個、寫 1–3 個、讀回 3–4 個；成員清單一頁約 5 個                                       | 接受：都是主鍵或索引查詢，頻率低；成員清單的帳號與負荷都是整頁一次查                                                                         | 已知                                   |
