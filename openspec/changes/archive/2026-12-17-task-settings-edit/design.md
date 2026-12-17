# Design

## Context

動機見 `proposal.md` §Why；行為見本 change 的 spec delta（`task-settings`、`task-detail`、`workspace-tabs`、`frontend-i18n`）。後端的分層、Class 圖、授權四段、寫入骨架與 Sequence 圖已在 `system-design.md`，五個端點的請求、回應與錯誤碼在 `api-contract.md`，畫面、元件樹、狀態與文案在 `ui-design.md`，裁定在 `clarification.md` Q1–Q17、P1–P4。本文件只寫那幾份留給 design 的決定，以及跨前後端的做法，不重抄。

現況中影響做法的幾件事：

- `backend/app/modules/task/router.py` 已 383 行，B11 的上限是 400 計數行（`backend/tests/unit/test_size_limits.py`），加五個 handler 一定超過。
- `app/core/authz.py` 的 `require_permission(..., conditions=)`、`Authorizer.check_conditions` 與 `authz_types.AccessCondition`（`ConditionKind` 已有 `task_state`）都已存在，但沒有任何正式端點傳入條件。
- `createTask` 在 `creation_form.py` 以私有的 `_declared_size`、`_bounded_chunks` 在授權之後有上限地讀 body；`frontend/nginx.conf` 的 `/api/v1/` 沿用 Nginx 預設的 1 MiB，只有兩個 exact location 放寬。
- 前端 `features/task-management/task-new/` 的元件中，只有 `output-selection/output-selection.tsx` 直接讀新增任務 store（`task-new-draft-store`），其餘要沿用的（`task-name-field.tsx`、`field-preview/dialogue-fields.tsx`、`label-config/` 的版面、設定面板、項目對名稱卡、預覽、範本列、寫法切換）都已由 props 驅動。
- 新增任務的「回報未儲存」在頁面層 `pages/task-management-task-new/use-task-new-unsaved.ts`，只用 `features/app-shell` 已匯出的 `reportUnsaved`、`registerUnsavedConfirm`、`removeTab`；它的暫存在「沒有新增任務頁籤」時由 `frontend/src/app/app-root.tsx` 清掉。任務詳情的路由 `handle` 已宣告 `reportsUnsaved: true`，目前恆回報沒有。
- 任務詳情的 `use-task-detail.ts` 的 `retryAll` 以查詢鍵前綴 `/api/v1/tasks/{taskId}` 重讀，`/api/v1/tasks/{taskId}/` 底下的讀取自動被涵蓋（task-detail-overview design D5）。
- `coverage-baseline.json` 目前前端 statements 96.98、branches 93.04、容差 0.1；`critical-coverage.json` 的 authorization 項列了 `task` 的 `service/memberships.py`、`repository/memberships.py`、`repository/listing.py`。

## Goals / Non-Goals

**Goals:**

- 「只有草稿可寫」是授權第 4 段的第一個正式實作，#766、#768 照同一個位置加自己的條件，不再碰 `app/core/`。
- 試算與儲存的重設、建立與設定分頁的內容檢查、`config_payload` 的寫法各只有一份實作。
- 設定分頁的未儲存狀態只用工作頁籤已匯出的掛點回報；本單不改 `frontend/src/app/`、`frontend/src/features/app-shell/`、`frontend/src/components/`、`frontend/src/lib/`（語言檔與 `lib/i18n/index.test.ts` 的測試除外）與 `backend/app/core/`。`frontend/src/lib/` 的 i18n 算共用層，因此本單不與另一張也動到這些共用層的產品單平行（`AGENTS.md` Dispatch）。
- #766 接上其餘三個區塊時，只在 `settings/` 加區塊、在後端加端點與條件，不改外框。

**Non-Goals:**

- 不讀任何資料集或資料列；不加 migration、不改資料表、字典與 ER（clarification Q1、system-design §資料模型異動）。
- 不實作標記說明、抽樣設定、審核設定的內容與端點，也不實作被重設值的標示（畫面 5，#766）。
- 不新增共用元件，也不改既有共用元件的行為。

## Decisions

### D1 `router.py` 拆成套件，既有端點只搬家

照 system-design SD-9 與 §元件清單「Router」兩列：`backend/app/modules/task/router/` 下 `__init__.py`（組出 `router` 與 `OPENAPI_COMPONENT_MODELS`，`app.main` 的 import 不變）、`common.py`（`_ERROR`、`_no_store`、`_locale`、`TaskId` 等共用片段）、`listing.py`、`creation.py`、`detail.py`、`settings.py`。拆檔是獨立的一步，先於新增端點：拆完以 `uv run python -m app.scripts.export_openapi` 比對，`openapi.json` 必須沒有差異，既有任務整合測試全綠，才開始加 `settings.py`。

- 替代：在 `test_size_limits.py` 加 `EXEMPTIONS`。不採用：B11 不新增例外。

### D2 五個端點的授權接法與有上限的 body

端點、授權格與第 4 段照 system-design §端點一覽與權限檢查點，契約照 api-contract §共用契約與各端點；做法上：

- 兩個讀取掛 `require_permission(PermissionKey.TASK_DETAIL_VIEW, task_id_param="taskId")`；`getTaskSettingsOptions` 直接呼叫既有的 `TaskCreationService.options(locale)`，只換授權的格（clarification Q7）。
- 三個寫入掛 `require_permission(PermissionKey.TASK_DETAIL_EDIT, task_id_param="taskId", conditions=(TASK_DRAFT_ONLY,))`，handler **不宣告** `Body` 參數。授權依賴通過後，handler 以 `creation_form.py` 改成公開的 `declared_size(request, limit)` 與 `bounded_chunks(request, limit)` 讀 body（上限 `TASK_SETTINGS_REQUEST_MAX_BYTES` = 2 MiB，超過丟 `TaskSettingsRequestTooLargeError`），再以請求模型 `model_validate_json`，失敗轉成與 FastAPI 相同的 `RequestValidationError`（`422 VALIDATION_FAILED`）。請求模型以 `register_component_models` 登錄、`openapi_extra` 的 `requestBody` 以 `$ref` 指向，做法同 `createTask`（api-contract C3）。
- 這樣排列保證 api-contract §共用契約「錯誤的判定順序」：沒有編輯權的人永遠先得到 `403`，不會從 `413`、`422`、`400`、`409` 得知任務狀態或內容規則（spec `task-settings`「沒有編輯權的人送壞掉的內容仍只得到無權限」）。
- 替代：宣告 `Body` 參數讓 FastAPI 先驗。不採用：FastAPI 在依賴之前解析 body，審核員會先拿到 `422`，違反判定順序。

### D3 只有草稿可寫是任務模組的 `TaskDraftCondition`

clarification Q8：`backend/app/modules/task/service/conditions.py` 的 `TaskDraftCondition` 實作 `core.authz.AccessCondition`，`kind = "task_state"`，以 `TaskRepository.find_for_archive(task_id)` 讀未封存任務的狀態：讀不到丟 `NotFoundError`，不是 `draft` 丟既有的 `TaskNotDraftError`；模組常數 `TASK_DRAFT_ONLY = TaskDraftCondition()`。不改 `app/core/`。

- 授權第 4 段的負向測試（security-agent-rules S3）每個寫入端點各一支：四種非草稿狀態 `dry_run_in_progress`、`waiting_iaa_confirmation`、`official_run_in_progress`、`completed`，以及授權之後才被封存的 `404`。
- `critical-coverage.json` 的 authorization 項加 `backend/app/modules/task/service/conditions.py`（它是授權的一段，分支覆蓋率要 ≥ 90%）。
- 替代 A：先開共用基礎建設單。不採用：Size gate 要先開單的是還不存在的共用部分，這裡共用的掛點已存在（Q8）。替代 B：在 service 裡檢查狀態。不採用：那會排在讀 body 之後，違反 D2 的判定順序。

### D4 `revision` 與條件式更新

clarification Q9、system-design §寫入的流程與全有或全無、§交易、並發與 session：

- `task_settings_rules.revision_of(updated_at)` 把 UTC 時間寫成微秒的 ISO 8601（`Z` 結尾）；`updated_at_of(revision)` 解析失敗回 `None`，service 把 `None` 與不相等一律當成 `TaskSettingsConflictError`（不回 `422`，api-contract §共用契約「`revision`」）。
- `TaskSettingsRepository.update_current` 是一個 `UPDATE task ... WHERE id = :id AND status = 'draft' AND archived_at IS NULL AND updated_at = :expected AND EXISTS(<有效專案負責人>)`，以影響列數回 `bool`；`EXISTS` 沿用 `repository/memberships.py` 的 `active_membership`。0 列時 `_refusal` 照 `TaskArchiveService._refusal` 的做法重讀，依序分出 `404`、`403`、`409 TASK_NOT_DRAFT`，其餘 `409 TASK_SETTINGS_CONFLICT`。
- `:expected` 經 `UtcDateTime` 同一個型別轉換，SQLite 的文字比對與 PostgreSQL 的 `timestamptz` 比對都以微秒相等；兩種資料庫都跑同一組衝突測試。
- 替代 A：專用欄位 `settings_revision`。不採用：要 migration，誤判衝突只多一次重新載入（SD-1）。替代 B：`If-Match` 標頭。不採用：產生的 client 沒有型別（api-contract §定案說明）。

### D5 重設只由 `plan_resets` 算

clarification Q4、system-design §要被重設的值：

- `plan_resets(stored, selection, options)` 是試算與儲存唯一的實作；三組選擇任一組和存著的不同才觸發；目前只有 `samplingValue` 一項，`after` 由 `suggested_sampling(record_count, ratios)` 算出。
- 四捨五入用 `decimal.Decimal` 的 `ROUND_HALF_UP`（與前端 `Math.round` 在非負數上相同），不用 Python 的 `round`（銀行家捨入）；結果夾在 `1` 與 `record_count - 1` 之間。建立任務已保證總筆數 ≥ 2（抽樣值 ≥ 1 且小於總筆數），所以這個區間不會是空的。單元測試以與 `frontend/src/features/task-management/task-new/startup/startup-rules.ts` 的 `prefillSampling` 相同的輸入表比對兩邊結果（含 `x.5` 的情形）。
- 回應的 `resets[].setting` 是只含 `samplingValue` 的列舉；#766 落地目標門檻時在 `plan_resets` 與列舉各加一項，試算與儲存自動帶到。

### D6 內容檢查共用 03-02 的規則，`compose_config` 由後端組

clarification Q3、system-design §基本資料的內容與檢查、§標記設定的內容與檢查：

- `task_create_rules.py` 拆出 `check_task_name`、`check_first_step`、`check_columns` 三個公開函式，`check_task_create` 改呼叫它們；**既有的 `backend/tests/unit/task/test_task_create_rules.py` 與 `backend/tests/integration/task/test_task_create_validation.py` 不改一字仍全綠**，作為建立任務行為與問題順序沒變的證據。
- `check_columns` 在設定分頁多一個「已存欄位名單」參數，用來回 `not_a_column`；`list_title_column` 與 `input_count_mismatch` 的路徑一律是 `fieldRoles`，不帶欄位名稱。
- `compose_config` 只讀 `output_settings.json` 的宣告（`default_settings`、`entitySource`）與輸入類型的退回名稱，不出現任何輸出類型或大分類的 key（Hard Rule 5）；組完再過一次 `validate_task_config`。
- `task_create_payload.py` 抽出 `build_config_payload(...)`，`config_payload_of` 改呼叫它，建立任務寫出的 `config_payload` 與 `content_digest` 不變（既有 `test_task_create_payload.py` 全綠）；設定分頁的兩個寫入都用它，`config_file_name` 只在有值時寫入。
- 替代：前端送整份設定、後端只驗（SD-3 (b)）。不採用：基本資料區塊會改到仍選著的輸出類型的片段，一次只改一個區塊不成立。

### D7 沒有改變的儲存不寫入

clarification Q13、system-design SD-8：名稱、`content_digest` 都和存著的相同而且沒有重設項時，不呼叫 `update_current`、不更新 `updated_at`，直接回 `detail`。只改名稱時 `update_current` 帶原本的 `current_config_version_id`，不呼叫 `add_config_version`。影響確認造成的抽樣重設與那次儲存是同一個 `UPDATE`、同一個時間。

### D8 錯誤碼與訊息

照 api-contract §錯誤碼與訊息：`errors.py` 加 `TaskSettingsInvalidError`（帶 `errors`，路徑以 camelCase、從 `config`／`fieldRoles`／`threadFields`／`configFileName`／`name` 起算）、`TaskSettingsConflictError`、`TaskSettingsResetUnconfirmedError`、`TaskSettingsRequestTooLargeError`；`TASK_NOT_DRAFT` 的 `task.not_draft` 訊息改成通用句，碼、HTTP 狀態與 `deleteTask` 的觸發不變（C4）。兩份 `backend/app/i18n/*/messages.json` 加四個鍵、改一個鍵；`errors[].message` 固定英文。任何錯誤都不回送值、欄位名稱、檔名或任務名稱（Hard Rule 6 的錯誤面）。

### D9 公開入口對三條寫入路徑放寬到 3 MiB

clarification Q17、api-contract C3：在 `frontend/nginx.conf` 的 `location /api/v1/` 內加一個巢狀的 regex location，只比對 `^/api/v1/tasks/[^/]+/(task-basic-info|task-basic-info-impacts|task-label-config)$`，設 `client_max_body_size 3m` 並沿用同一個 `proxy_pass`；不加 `add_header`（會中斷 server 層安全標頭的繼承，檔內註解已說明）。3 MiB 讓 2 MiB 加 1 位元組的請求到得了後端，由後端回 JSON 錯誤外層的 `413`，而不是 Nginx 的 HTML。以 `e2e/public-entry/` 的新旅程驗（D16），並以 `scripts/check-security-headers.sh` 確認安全標頭不變。

- 替代：整個 `/api/v1/` 放寬。不採用：其他 JSON 端點沒有後端上限，放寬只是擴大攻擊面。

### D10 前端的檔案位置照 ui-design 元件樹，沿用 task-new 元件原地匯入

位置照 ui-design §元件樹（不另選）：業務元件放 `frontend/src/features/task-management/task-detail/settings/`（`basic-info/`、`label-settings/` 兩個子目錄），頁面層新檔只有 `frontend/src/pages/task-management-task-detail/use-task-detail-unsaved.ts`。本單**不新建共用元件**，只用 `frontend/src/components/` 既有的 `Button`、`Card`、`Dialog`、`DataTable`、`NativeSelect`（`list-toolbar.tsx`）、`Switch`、`Chip`、`Accordion`、`Textarea`、`Alert`、`Skeleton`、`FieldError`、`Toast`。

沿用 `task-new/` 的元件一律原地匯入（同一個 feature，F1），需要改的只有四處，新增任務的行為都不變：

- `output-selection/output-selection.tsx`：拆出受控的 `OutputSelectionFields`（同目錄新檔 `output-selection-fields.tsx`，值與 `onChange` 由呼叫端給），`OutputSelection` 改成以新增任務 store 包它；`output-selection.test.tsx` 照舊全綠，另加受控版本的測試。
- `field-preview/dialogue-fields.tsx`：加可選的 `readOnlyMapping` prop，開著時對應以文字顯示、開關仍可切（ui-design W4）。
- `label-config/config-tools/config-error-text.ts`：「第一步」那幾句改由呼叫端傳入選擇所在的位置名稱（新增任務傳「第一步」、設定分頁傳「基本資料」），字面各自在 `taskNew`、`taskDetail` 語言檔（ui-design 文案第 6 項）。
- `label-config/config-tools/config-format-buttons.tsx`：加可選的 `lockedNote`，鎖住時兩顆 `aria-disabled` 並顯示一行可見說明（W12）；新增任務不傳，行為不變。

`ConfigApplyCard` 是新檔、不擴充 `ConfigToolsCard`：新增任務「按儲存才檢查」與設定分頁「邊打邊檢查、套用只回填」是不同的概念（ui-design 元件樹）。標記設定的摘要由純函式 `settings/label-settings/settings-summary.ts` 依設定欄位宣告的種類產生，不認得任何輸出類型的 key（Hard Rule 5）。

### D11 讀取與寫入的前端做法

- `settings/use-task-settings.ts` 包生成的 `useGetTaskSettingsDetail`、`useGetTaskSettingsOptions`；不覆寫全域的重試與回焦設定。切分頁與切回頁籤沿用 #763 的檢查鍵重讀；**檢視**畫快取的值，**編輯**畫 D12 的 store 裡的草稿，所以重讀不會覆蓋正在編輯的內容。
- 儲存成功：以回應 `setQueryData` 寫回設定快取，`invalidateQueries` 任務詳情（標頭名稱、`viewer`、`status` 跟著更新），清掉這個區塊的草稿。不做樂觀更新。
- 錯誤由 `settings/use-task-settings.ts` 裡的本地分類函式依 `code` 分流（ui-design §儲存的狀態）：以 `isApiError` 讀 `code`，`TASK_SETTINGS_INVALID`、`TASK_SETTINGS_CONFLICT`、`TASK_SETTINGS_RESET_UNCONFIRMED`、`TASK_SETTINGS_REQUEST_TOO_LARGE`、`TASK_NOT_DRAFT` 依序成 `invalid`、`conflict`、`resetUnconfirmed`、`tooLarge`、`notDraft`；`classifyRejection`（`frontend/src/api/api-error.ts`，只回 `denied`／`notFound`／`other`）只用來認 `denied` 與 `notFound`，兩者都成 `accessLoss`；`401` 交給既有的登入守門；其餘成 `failed`。不改 `api-error.ts`：設定分頁專屬的碼不進共用的分類。文字只取 `taskDetail` 語言檔（spec `frontend-i18n`）；`403`／`404` 視為失去權限：清掉這個頁籤的設定草稿，呼叫 `TaskDetailView` 傳入的 `onAccessLoss`（頁面層接到 `retryAll`），由任務詳情既有的無權限與找不到處理接手，不另寫一套。
- 基本資料按「儲存」：前端檢查通過後，`settings/impact-plan.ts` 判斷三組選擇是否改變（觸發條件只有這三組；資料集本次在設定分頁改不了，換資料集觸發的影響確認交 #737，clarification Q1、ud §影響確認）；改變才呼叫 `createTaskBasicInfoImpact`，依 `resets` 是否為空選對話框的兩種字面（Q4），確認後以 `acknowledgeResets: true` 呼叫 `updateTaskBasicInfo`；回 `409 TASK_SETTINGS_RESET_UNCONFIRMED` 時重新試算再問一次（P1）。
- 標記設定按「儲存」：文字區改過沒套用時擋下並提示；`configFileName` 只在上傳的檔案經「套用」後的第一次儲存送檔名，其餘送 `null`（沿用存著的檔名，Q70）。

### D12 未儲存狀態落在 feature 層 store，由頁面層回報（clarification Q12）

- `settings/settings-edit-store.ts`（feature 層，與 `task-new-draft-store` 同一種外部 store）以「工作頁籤 id ＋ 任務編號」為鍵，存在編輯的區塊、存檔基準、草稿、文字區內容與「已套用」與否、上傳的檔名；匯出 `isSettingsDirty(key)`、`subscribeSettingsEdits`、`discardSettingsEdit(key)`、`pruneSettingsEdits(liveTabIds)`。它在記憶體裡、不進瀏覽器保存，所以切側欄卸載頁面後切回內容還在，重新整理就沒有（規格 03-03 第 14 條）。
- 頁面層 `pages/task-management-task-detail/use-task-detail-unsaved.ts` 照 `use-task-new-unsaved.ts` 的做法：讀 `isSettingsDirty` → `reportUnsaved`；`registerUnsavedConfirm(ask)`，`ask` 開設定分頁的 `SettingsLeaveDialog`，放棄才 `discardSettingsEdit` 並回 `true`；有未儲存時才登記 `beforeunload`；麵包屑「任務管理」的站內離開以 prop 傳進 `TaskDetailView` 的 `guardLeave` 攔下，改走同一個對話框。
- 清除時機：儲存成功、放棄變更、失去權限時清掉那個鍵；頁面層在掛載時與掛載期間每次頁籤列改變時呼叫 `pruneSettingsEdits`，丟掉已不在頁籤列上的頁籤的鍵。
- **共用層**：只呼叫 `features/app-shell/index.ts` 已匯出的 `reportUnsaved`、`registerUnsavedConfirm`、`getWorkspaceTabsSnapshot`、`subscribeWorkspaceTabs`；路由 `handle` 已是 `reportsUnsaved: true`。本單**不改** `frontend/src/app/`（含 `router.tsx`、`app-root.tsx`）、`frontend/src/features/app-shell/`、`frontend/src/components/` 的任何程式；`frontend/src/app/` 只多一個依 testing-agent-rules T1 放在那裡的頁面測試檔（D15），不是共用層的異動。
- 替代 A：照新增任務在 `app/app-root.tsx` 訂閱頁籤列、沒有任務詳情頁籤時清空。不採用：要動 `frontend/src/app/`，讓本單不能與其他產品單平行；頁面層的 prune 已足夠，殘留的只有「已關閉、而且沒有未儲存變更」的頁籤的基準資料，登出後頁籤 id 全部換新，殘留的鍵不會被命中。替代 B：把未儲存的編輯放進工作頁籤 store。不採用：頁籤層會因此認得任務詳情的設定，違反 workspace-tabs 只靠宣告運作的原則。

### D13 `section` 由設定分頁認領，外殼在切走時拿掉

- `settings/use-settings-section.ts` 讀寫 `section`：五個 slug 之外的值以 `replace` 拿掉；切區塊以 `replace` 寫入，`basic` 不寫（ui-design §網址狀態）。
- `use-task-detail-params.ts` 的 `tidyTaskDetailSearch` 加一條：`tab` 不是 `settings` 時拿掉 `section`；切分頁的寫入也拿掉它（spec `task-detail` 修改後的「網址只記檢視座標且無效值安靜退回」）。這是 feature 內的檔案，不是共用層。
- 切分頁、切區塊、按「取消」與麵包屑都先問 `settings-edit-store`：有未儲存就開對話框、記下原本要做的動作，放棄才執行；焦點依規格 03-03 第 15、16 條（由「取消」觸發的回到「編輯」、切區塊的到目的導覽項、切分頁的到目的分頁）。

### D14 「編輯」入口由純函式推導

`settings/edit-access.ts` 的 `editAccess(viewer, status, section)` 回 `{ kind: "available" } | { kind: "disabled", reason } | { kind: "hidden", reason }`，規則照 ui-design §「編輯」入口 表；只看 `getTask` 的 `viewer.roles`、`viewer.canEditSettings` 與 `status`，不另要後端回每個區塊的布林（system-design §與前端的交接）。單元測試把五個狀態 × 四種身分（專案負責人、格被關掉的專案負責人、審核員、兩者兼任）× 五個區塊全列一次。

### D15 前端測試的層與 ID 標註

- 純函式（`edit-access`、`impact-plan`、`settings-summary`、`settings-edit-store`、`use-settings-section`）與元件放同目錄的 Vitest；經真 router 與外殼的頁面測試放 `frontend/src/app/task-detail-page.settings.test.tsx`（未儲存保護、頁籤關閉、焦點、側欄切走切回）。
- ID 標註依 testing-agent-rules T3 與 task-detail-overview D12 的做法：完整驗收與 partial 的 ID 標在 E2E；Vitest 只在「唯一完整驗證」時標 ID，本單只有 `[03-03-S149]`（輸出類型一個都沒選無法由真實資料造出，只在 `label-settings-view.test.tsx` 以固定的 props 驗）；moved 的 ID 任何測試都不標。

### D16 E2E 的資料與檔案

- 設定分頁需要真實的 `config_payload`（欄位用途、對話串對應、階層標籤、項目對名稱），所以草稿任務以真的 `createTask` API 建立：新檔 `e2e/shared/task-settings.ts` 的 `createConfiguredTask(page, payload)`（以登入的專案負責人帶 CSRF 送 multipart，做法同 `e2e/public-entry/task-create-upload.spec.ts`），與開頁、區塊導覽、卡片、對話框的 locator。
- 非草稿狀態依 clarification Q10 以測試資料產生：`e2e/shared/task_db.py` 加 `set-status --task <id> --status <狀態>` 指令（只改 `task.status` 與 `updated_at`），`e2e/shared/tasks.ts` 加 `setTaskStatus`；審核員與標記員用既有的 `set-member`、格用既有的 `set-task-cell`。
- 旅程分四個檔，避免單檔過長：`e2e/task-management/task-settings.spec.ts`（導覽、網址、兩個區塊的檢視、S146）、`task-settings-edit.spec.ts`（編輯、儲存、影響確認、未儲存保護、07-02-S85）、`task-settings-access.spec.ts`（審核員、非草稿、等待 IAA 確認、格被關掉、載入失敗、Hard Rule 6 的 API 負向、S91、S155）、`e2e/public-entry/task-settings-request-size.spec.ts`（D9 的 3 MiB）。
- 埠：一律 `E2E_BASE_URL=http://localhost:5764 E2E_API_URL=http://localhost:8764`，跑之前以 `lsof` 確認空著，不得用 `5173`、`8000`。

### D17 Scenario ledger 與 ID 標註

依 clarification §移出本次的驗收標準、§交給後續產出「ledger」，比照 task-detail-overview D12。`scenario-ledger.json` 的異動在 E2E 組最後一個 task 完成：

| Scenario   | 異動                 | issue | note 要寫的事                                                                                                     |
| :--------- | :------------------- | :---- | :---------------------------------------------------------------------------------------------------------------- |
| 03-03-S95  | 新增 `moved`         | 737   | 平台沒有資料集檔案，移除到空與至少留一個的擋下要等資料集匯入；沒有帶 ID 的測試                                    |
| 03-03-S96  | 新增 `moved`         | 737   | 檔案清單（檔名、大小、預覽、移除）要等資料集匯入；沒有帶 ID 的測試                                                |
| 03-03-S114 | 新增 `moved`         | 737   | 對話串預覽一則一列要讀資料列；本單預覽只有範例文本，沒有帶 ID 的測試                                              |
| 03-03-S154 | 新增 `moved`         | 737   | 換資料集與項目對名稱重新初始化要等資料集匯入；沒有帶 ID 的測試                                                    |
| 03-03-S157 | 新增 `moved`         | 766   | 前提是標記說明的編輯狀態，本單沒有；沒有帶 ID 的測試                                                              |
| 03-03-S85  | 新增 `partial`       | 766   | 本單驗基本資料與標記設定沒有「編輯」；標記說明、抽樣、審核設定的內容看得到那一半待 #766                           |
| 03-03-S91  | 新增 `partial`       | 766   | 本單以基本資料與標記設定驗全有或全無；規格例子的抽樣設定待 #766                                                   |
| 03-03-S92  | 新增 `partial`       | 737   | 本單驗改任務類型的影響確認與重設；換資料集觸發的那一半待 #737                                                     |
| 03-03-S93  | 新增 `partial`       | 737   | 本單驗資料集那一列沒有檔名；合計筆數沒有來源、寫 `—`，待 #737                                                     |
| 03-03-S99  | 新增 `partial`       | 737   | 本單驗沒存過對應就不出現確認區；「資料裡偵測不到對話串」要讀資料，待 #737                                         |
| 03-03-S115 | 新增 `partial`       | 737   | 本單驗範例文本預覽不含輸出欄位；以真實資料比對 Input 欄位的那一半待 #737                                          |
| 03-03-S155 | 新增 `partial`       | 770   | 本單驗儲存後只存三組選擇、沒有單一任務類型；標記結果與匯出讀這三組的那一半待 #770                                 |
| 03-03-S156 | 新增 `partial`       | 766   | 本單驗其餘四個區塊看得到但不可用；標記說明的「編輯」可用那一半待 #766                                             |
| 03-03-S49  | 刪除（原 `moved`）   | —     | 本單的設定分頁以帶 `[03-03-S49]` 的 E2E 完整驗收                                                                  |
| 03-03-S53  | 刪除（原 `partial`） | —     | 既有 `task-detail.spec.ts` 的外殼那一半加上本單的唯讀驗證，標題拿掉「its read-only content waits for #764」的字樣 |

- **note 的語言**：表中「note 要寫的事」是內容要點；寫進 `scenario-ledger.json` 的 `note` 一律用英文，與既有項目一致。
- **07-02-S85** 不需要 ledger 項目：本單以帶 `[07-02-S85]` 的 E2E 完整驗收（clarification Q12）。
- **完整驗收**（帶 ID 的 E2E）：S78–S84、S86–S90、S94、S97、S98、S100–S113、S146、S147、S152、S153、S49、S53、07-02-S85；S149 是 Vitest 唯一完整驗證（D15）。
- **partial** 的 ID 標在 E2E，測試標題寫明只驗本單那一半；**moved** 的五個 ID 任何測試都不標。
- 兩層都完整驗同一個 ID 時加 `owner`，以實際標註為準。

### D18 覆蓋率

- 前端：`pnpm --filter frontend test:coverage` 後以 `node scripts/check-coverage.mjs` 對 `coverage-baseline.json` 檢查，判準是不低於 `coverage-baseline.json` 的值減去它的 `tolerance`，由 `scripts/check-coverage.mjs` 判定（不在本文件寫死數字；完整參數見 tasks.md 共同約定「覆蓋率」）；新檔沒有測試會拉低全域比例（`vitest.config.ts` 量測整個 `src/**`），所以每個新檔都在它自己的 task 內附測試。
- 後端：`backend.percentCovered` 不得低於基準減容差；`node scripts/check-critical-coverage.mjs` 的 authorization 項含 D3 加入的 `service/conditions.py`。拆檔沒有搬動 `critical-coverage.json` 列的任何檔案；若實作時拆了其中之一，同一個 task 改路徑。

## Risks / Trade-offs

- [`updated_at` 也會被 #766 的其他區塊、#768 的推進與封存更新，兩個頁籤分別改不同區塊時後存的會被判衝突] → clarification Q9 已接受；只多一次重新載入，不會遺失資料；`revision` 對前端是不透明字串，之後改專用欄位不是破壞性變更。
- [拆 `router.py` 動到列表、建立、讀取、封存的 handler] → D1 先單獨拆、以 OpenAPI 匯出零差異與既有整合測試全綠為完成條件，再加新端點。
- [拆出共用檢查或受控元件時改到新增任務的行為] → D6、D10 以既有的建立任務測試與 `output-selection.test.tsx`、`task-new-*.test.tsx` 不改一字全綠為準；E2E 的 `task-new-*.spec.ts` 在整合檢查跑全套。
- [試算之後有人改了設定，使用者確認的重設與實際不同] → 儲存時重算並要求 `acknowledgeResets`，回 `409 TASK_SETTINGS_RESET_UNCONFIRMED` 時前端重新試算再問（D11）；`revision` 也會擋下已過時的試算。
- [`settings-edit-store` 留著已關閉頁籤的基準資料] → D12 的 prune；殘留的只有沒有未儲存變更的頁籤，而且都是呼叫者自己讀得到的設定，不是別人的內容；鍵含頁籤 id，登出後不會命中。
- [非草稿狀態的任務以直接改資料庫產生，不經過推進流程] → 只在 E2E；推進由 #768 實作後，以真實流程取代（Q10）。
- [Nginx 的 regex location 寫錯，三條路徑仍是 1 MiB] → D9 的 public-entry 旅程送 2 MiB 加 1 位元組，斷言收到 JSON 錯誤外層的 `413 TASK_SETTINGS_REQUEST_TOO_LARGE`，並送一個 1.5 MiB 的合法大小確認不被 Nginx 擋。
- [前端覆蓋率被大量新元件拉低到基準以下] → D18；每個 task 附自己的測試，整合檢查跑覆蓋率比較。

## Migration Plan

- 沒有資料庫異動、沒有 migration。寫入的都是既有欄位與 `task_config_version` 的新列；`config_payload.config_file_name` 已在資料表字典的結構表裡，舊程式讀到這個鍵不受影響。
- 部署：前後端與 Nginx 設定同一個映像版本一起上。新前端在舊後端上讀設定會得到 `404`，設定分頁顯示找不到；舊前端不呼叫新端點，不受影響。
- 回滾：還原本單的 commit 即可，不需資料處理；回滾後已寫入的設定版本仍是合法的 `config_payload`，任務列表與建立任務照常讀得到；`TASK_NOT_DRAFT` 的訊息回到原句，任務列表的通知本來就讀前端語言檔，畫面不變。
