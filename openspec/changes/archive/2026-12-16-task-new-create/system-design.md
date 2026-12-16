# System Design

本 change 實作規格 03-02 新增任務的第四段（#762）：第三步啟動設定、第四步標記說明、建立任務、深色模式與動畫、離開這一頁與重新整理，以及 #759、#761 的移交項；範圍與需求矛盾以 `system-analysis.md` 為準，它的待決問題已由 `clarification.md`（2026-12-16）的 Q1–Q14 裁定，本文照裁定寫。

結論先講：**這一單後端的主體是一個新端點 `POST /api/v1/tasks`（`createTask`）與它要寫的兩張新表**，其餘都在瀏覽器。

- 新端點以 `multipart/form-data` 一次送出第一到第四步的結果與兩組附件，`Idempotency-Key` 標頭識別「同一次建立」；一個交易寫入任務、第 1 版設定、第 1 版指引、專案負責人與重送紀錄，附件經共用上傳儲存，失敗時資料庫與檔案一起回到原狀。
- 建立前在後端用同一套規則再驗一次（#761 移交）：第一步的選擇、`validate_task_config` 的整份設定、抽樣筆數、說明與附件。
- 資料模型：`task` 補第二批四欄，新增 `task_guideline_version` 的實體表與新表 `task_creation_request`；`task.dataset_version_id` 改成可空。
- 選用標頭 `X-Expected-Account-Id`（Q6）：與個人設定三個端點同一個標頭，帳號不符時在讀 multipart 之前回 `403 TASK_CREATE_ACCOUNT_MISMATCH`。
- 不動 `app/core/`、沒有跨模組呼叫（沒有新的 `ignore_imports`）、不寫稽核；`app/main.py` 的 CORS 允許標頭多 `Idempotency-Key`（`X-Expected-Account-Id` 已在清單裡）。

## 這一單要後端做什麼

| #   | 需求（規格 03-02）                                                           | 設計                                                                                                                                                                                                                                    | 對應                               |
| :-- | :--------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------- |
| 1   | §建立任務 第 1 條：同一個動作完成四件事                                      | `TaskCreateService.create` 在一個交易寫 `task`、`task_config_version` 第 1 版、`task_guideline_version` 第 1 版、`task_membership`（建立者、`project_leader`、`active`）與 `task_creation_request`；兩個延後複合 FK 在 commit 時才檢查  | §分層與類別、Scenario S200         |
| 2   | §建立任務 第 3 條：任何一步失敗整件事回到原狀                                | service 擁有交易：任何例外都 `rollback` 並 `UploadBatch.rollback()`；附件先在私有暫存區定稿，commit 成功才 `retain()`                                                                                                                   | Scenario S206                      |
| 3   | §建立任務 第 5、6 條：24 小時內重送拿到原本那一個，換內容回報衝突            | `task_creation_request` 以 `(user_id, idempotency_key)` 唯一，存請求摘要與到期時間；相同摘要回 `200` 與原本的任務，不同摘要回 `409 TASK_CREATE_CONFLICT`，過期就刪舊列當成新的建立；同時到的兩個重送由唯一鍵擋下後再讀一次              | Scenario S208、S209、S202          |
| 4   | §建立任務 第 7 條：重送時權限重看一次                                        | `require_permission(task.create)` 每個請求都重讀那一格，在讀請求 body 之前就判定；重送不例外                                                                                                                                            | Scenario S201                      |
| 5   | §建立任務 第 8 條：建出來是草稿                                              | `task.status = 'draft'`，由 service 寫入，請求不帶狀態                                                                                                                                                                                  | Scenario S200                      |
| 6   | §建立任務 補充條：第二步的設定存成不可改的版本                               | `task_config_version` 第 1 版；`config_payload` 依字典的形狀組出、`content_digest` 是正規化 JSON 的 SHA-256                                                                                                                             | §`config_payload` 怎麼組           |
| 7   | §什麼時候才能離開第二步 補充條、#761 移交：送出前所有輸出類型的設定再驗一次  | `check_task_create` 呼叫 `validate_task_config`（標籤樹、無法判定、項目對名稱、實體來源記錄），問題的路徑接在 `config` 之後                                                                                                             | Scenario「建立前再驗一次整份設定」 |
| 8   | §啟動設定 第 7、8 條：抽樣筆數至少 1、小於總筆數；資料隔離預設開             | 請求帶 `samplingValue`、`isolationEnabled` 與宣告的 `datasetRecordCount`；後端檢查 `1 ≤ samplingValue < datasetRecordCount`，存進 `task.sampling_value`、`task.isolation_enabled`（總筆數由瀏覽器在建立時宣告並記下，clarification Q1） | Scenario S185                      |
| 9   | §標記說明 第 1–7 條：兩組獨立的說明與附件、格式、強制顯示預設關              | 兩段文字與兩組附件分開存進 `task_guideline_version` 的四欄；附件走 `UploadStorage` 的 `task-guideline` 範圍，以副檔名與檔頭雙重判斷 PDF、PNG、JPEG、WebP、Markdown；`force_guideline` 存在 `task`                                       | Scenario S195                      |
| 10  | §標記說明 第 3 條、Q13：兩組都空也能建立                                     | 一律建第 1 版指引，空字串與空清單也算（clarification Q13；字典 §`task_guideline_version` 本來就寫「全部留空也要建 v1」）                                                                                                                | Scenario S200                      |
| 11  | §啟動設定 第 2–6 條、§標記說明 第 8 條、深色模式與動畫、離開這一頁與重新整理 | **不經後端**：預填、範圍提示、即時錯誤、按鈕狀態、深色與減少動畫、取消與關閉確認、F5 還原，都在瀏覽器                                                                                                                                   | §前端要遵守的後端約束              |
| 12  | 進第三、四步的權限                                                           | 不變：沿用進頁時的 `require_permission(task.create)`；第三、四步不另發請求                                                                                                                                                              | —                                  |

### 澄清關卡的定案

| Q   | 裁定                                                                                                                             | 本文的設計                                                                                                                                                                                                                                         |
| :-- | :------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | 建立時不交出資料集內容，只保存總筆數與第一步的選擇；匯入、分類與定版交 #737                                                      | 請求沒有資料集檔案；`config_payload` 存 `field_role_map`、`list_title`、`thread_field_map`、`row_source` 與 `dataset_record_count`；`task.dataset_version_id` 不在本次 migration，字典是可空；抽樣上限以建立時記下的總筆數核對                     |
| Q2  | F5 還原存在瀏覽器本機、只給這個分頁與這次登入讀，含資料集                                                                        | **後端不參與**：沒有伺服器端草稿、沒有暫存表、沒有端點；資料集也只在瀏覽器。後端只要求瀏覽器把 `Idempotency-Key` 與草稿一起保存（Q11）                                                                                                             |
| Q6  | 另一個分頁換了帳號後按「建立任務」要擋下                                                                                         | 選用標頭 `X-Expected-Account-Id`，與個人設定三個端點同名、同一個比對（`principal.user_id` 與標頭不同就拒絕），在授權依賴之後、讀 multipart 之前判定，回 `403 TASK_CREATE_ACCOUNT_MISMATCH`；見 §權限檢查點與「另一個分頁換了帳號後建立任務被擋下」 |
| Q9  | 第三步關掉資料隔離不另確認；建立時記下初值與操作者                                                                               | 「紀錄」就是 `task.isolation_enabled = false` 與 `task.created_by_user_id`、`task.created_at`；不另寫 `audit_events`                                                                                                                               |
| Q11 | 從第一次按「建立任務」到成功或離開這一頁算同一次；F5 後仍是同一次；超過 24 小時當成新的建立                                      | `Idempotency-Key` 由瀏覽器在第一次按「建立任務」時產生、存在草稿裡；讀過衝突說明後再按才換新的 key；後端只認 key、摘要與 24 小時                                                                                                                   |
| Q12 | 每個附件 20 MB、每組最多 10 個、每段說明最多 10,000 字；Markdown 收 `.md` 與 `.markdown`；0 位元組視為格式不支援；上限放平台設定 | 三個常數與既有六個上限放在一起（`creation_options.py`），經 `getTaskCreationOptions` 的 `limits` 回給前端，建立時以同一份值檢查；0 位元組的附件回 `unsupported_format`；單一請求上限與反向代理見 §部署注意                                         |
| Q13 | 指引一律從第 1 版開始，兩組都空也算                                                                                              | 見上表第 10 列                                                                                                                                                                                                                                     |

Q3、Q4、Q5、Q7、Q8、Q10、Q14 只影響前端與文案。Q5 的「任務詳情看到同一份」不在本單加讀取端點，驗收以整合測試直接讀資料庫與 `listTasks` 為準。

## 元件清單

### 後端

全部在 `backend/app/modules/task/`。「新增」是新檔或新類別，「修改」是既有檔案多內容，「搬移」是為了守 B11 的 400 計數行把單檔改成套件、內容不變。

| 元件                                                     | 層           | 異動 | 職責                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| :------------------------------------------------------- | :----------- | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `router.py` 的 `create_task`                             | Router       | 新增 | `POST /tasks`；依賴依序是 `require_permission(task.create)`、`require_expected_account`（見下一列）；`Idempotency-Key` **不宣告成型別化的 `Header` 參數**，由 handler 自 `request.headers` 讀出再轉成 UUID，缺少或不是 UUID 時丟 `RequestValidationError`（`loc` 為 `header`、`Idempotency-Key`），所以它排在帳號核對之後；OpenAPI 的參數清單以 `openapi_extra` 宣告這個必填標頭（前端 Orval 才產生得出參數）；呼叫 `read_task_create_form`、交給 service、依結果把 `response.status_code` 設成 `201` 或 `200`、包 envelope、結束時關閉暫存檔；`openapi_extra` 另描述 multipart |
| `router.py` 的 `require_expected_account`                | Router 依賴  | 新增 | 依賴 `require_permission(task.create)` 交出的 `AccessGrant`，再收選用的 `X-Expected-Account-Id`（與個人設定相同的宣告：同名、`UUID \| None`、JSON schema 為 `string`／`uuid`）；帶了而不等於 `principal.user_id` 時丟 `TaskCreateAccountMismatchError`，否則交回同一個 `AccessGrant`。它以 grant 為參數，所以一定在授權之後執行；標頭不是 UUID 時由 FastAPI 回 `422`                                                                                                                                                                                                            |
| `creation_form.py`                                       | Router 輔助  | 新增 | `read_task_create_form(request) -> TaskCreateForm`：有界串流讀整個 multipart（總量上限 = JSON 段上限加兩組附件上限的總和），`payload` 以 `TaskCreateFields` 驗證，附件交給暫存檔並同時算 SHA-256；`task_create_multipart_schema()`                                                                                                                                                                                                                                                                                                                                              |
| `service/task_create.py` 的 `TaskCreateService`          | Service      | 新增 | `create(...)`：讀重送紀錄 → 檢查 → 暫存附件 → 寫入 → commit → `retain`；擁有交易；依賴工廠 `get_task_create_service`                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `service/task_create_payload.py`                         | Service 輔助 | 新增 | 純函式：`config_payload_of(fields)`、`guideline_assets_of(uploads)`、`request_digest(fields, attachments)`、`content_digest(value)`                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `task_create_rules.py`                                   | 設定與規則   | 新增 | `check_task_create(fields, attachments, rules) -> list[CreateProblem]`（純函式）、`TaskCreateRules.from_configuration(...)`、`CreateProblem`、`CreateProblemCode`                                                                                                                                                                                                                                                                                                                                                                                                               |
| `guideline_attachments.py`                               | 設定與規則   | 新增 | `GUIDELINE_ATTACHMENT_POLICY`（`UploadPolicy`：副檔名對類型、位元組上限、檔頭檢查）、`guideline_scope(task_id) -> UploadScope`                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `creation_options.py`、`creation_options.json`           | 設定         | 修改 | 每個大分類加試標比例 `dryRunSampleRatio`（分類 0.12、回歸 0.15、序列 0.15、生成 0.18；載入時檢查是大於 0、小於 1 的數，布林不算），第三步預填用，比例不寫在前端（Hard Rule 5）；加 `GUIDELINE_TEXT_MAX_LENGTH`、`GUIDELINE_ATTACHMENTS_MAX_COUNT`、`GUIDELINE_ATTACHMENT_MAX_BYTES`（10,000 字、10 個、20 MB，Q12）與 `CREATE_REPLAY_WINDOW`（24 小時），與既有六個上限一起是平台設定                                                                                                                                                                                           |
| `service/creation.py` 的 `TaskCreationService.options`   | Service      | 修改 | `TaskCategoryOption` 多帶 `dryRunSampleRatio`、`TaskCreationLimits` 多帶三個說明與附件上限（都是純新增欄位）                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `repository/creation.py` 的 `TaskCreationRepository`     | Repository   | 新增 | `find_request`、`delete_request`、`add_task`；不 commit                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `repository/`（套件）                                    | Repository   | 搬移 | `repository.py` 改成套件：`memberships.py`（`active_membership`、`TaskMembershipRepository`）、`listing.py`（`TaskRepository` 與它的 dataclass）、`creation.py`；`__init__.py` 轉出原有的公開名稱，呼叫端不改                                                                                                                                                                                                                                                                                                                                                                   |
| `models/guideline_versions.py` 的 `TaskGuidelineVersion` | Model        | 新增 | `task_guideline_version`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `models/creation_requests.py` 的 `TaskCreationRequest`   | Model        | 新增 | `task_creation_request`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `models/tasks.py` 的 `Task`                              | Model        | 修改 | 加四欄、`ck_task_sampling_value_positive` 與指向指引版本的延後複合 FK（`use_alter=True`）                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `schemas/`（套件）                                       | Schema       | 搬移 | `schemas.py` 已有 379 計數行，加建立任務的 schema 會超過 400；改成套件：`listing.py`、`creation_options.py`、`task_create.py`；`__init__.py` 轉出原有的公開名稱                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `schemas/task_create.py`                                 | Schema       | 新增 | `TaskCreateFields`（請求；`listTitle` 是欄位名或 `null`，不另立型別）、`TaskThreadFields`、`TaskCreateAttachment`（frozen dataclass）、`TaskCreateForm`、`TaskCreatedData`（回應）                                                                                                                                                                                                                                                                                                                                                                                              |
| `errors.py`                                              | 錯誤         | 修改 | `TaskCreateInvalidError`（`400 TASK_CREATE_INVALID`，帶 `errors`）、`TaskCreateConflictError`（`409 TASK_CREATE_CONFLICT`）、`TaskCreateRequestTooLargeError`（`413 TASK_CREATE_REQUEST_TOO_LARGE`）、`TaskCreateAccountMismatchError`（`403 TASK_CREATE_ACCOUNT_MISMATCH`，Q6）；訊息鍵 `task.create_invalid` 等，訊息不含任務名稱、檔名或內部識別碼                                                                                                                                                                                                                           |
| `backend/app/i18n/<locale>/messages.json`                | i18n         | 修改 | 四個新訊息鍵                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `backend/alembic/versions/<新 revision>`                 | Migration    | 新增 | 見 §資料模型異動                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `backend/app/main.py` 的 `CORS_ALLOWED_HEADERS`          | 組裝點       | 修改 | 加 `Idempotency-Key`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `backend/tests/factories/tasks.py` 的 `add_task`         | 測試輔助     | 修改 | 第二批欄位變成 `NOT NULL` 之後，factory 要一起寫第 1 版指引與三個值，否則既有的任務列表與授權測試建不出任務                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `e2e/shared/task_db.py` 的 `_add_one`                    | E2E 種子資料 | 修改 | 直接寫 `Task(...)` 與 `TaskConfigVersion(...)`、不經 factory；第二批欄位變成 `NOT NULL` 之後同樣要寫第 1 版指引與三個值（技術待決 T5）                                                                                                                                                                                                                                                                                                                                                                                                                                          |

### 沿用的 `app/core/` 既有元件

| 元件                                                                                                                               | 用在哪裡                                                                                             |
| :--------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| `authz.require_permission`、`AccessGrant`、`auth.Principal`                                                                        | `create_task` 的授權依賴；`principal.user_id` 是建立者                                               |
| `upload_storage.UploadStorage`、`UploadBatch`、`UploadPolicy`、`UploadScope`、`StoredUpload`、`validate_upload_filename`、三種例外 | 附件的暫存、定稿、保留與回復；檔名檢查在 `creation_form.py` 讀 multipart header 時先做（同本人頭像） |
| `db.get_db`、`db.is_write_conflict`、`db.Base`、`db.UtcDateTime`、`NAMING_CONVENTION`                                              | request 的 async session、SQLite 寫入衝突的辨識、兩個新 model                                        |
| `errors.AppError`（含 `errors=`）、`schemas.RequestModel`、`ResponseModel`、`ApiResponse`、`ErrorDetail`、`envelope.ok`            | 三種新錯誤、請求與回應 schema、成功外層                                                              |
| `clock.utc_now`                                                                                                                    | router 取 `now` 交給 service（同刪除草稿任務）                                                       |
| `csrf.CsrfMiddleware`                                                                                                              | `POST /tasks` 不在放行清單，照常檢查 `X-CSRF-Token`                                                  |

### 搜過的既有元件（[R1](../../../docs/development/rules/agent-rules.mdx#r1-先搜尋再新增)）

| 要的能力              | 搜了什麼                                                                                                                                                                           | 結論                                                                                                                                                                                                                                                                                                                                    |
| :-------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 有界的 multipart 讀取 | `account/router/avatar_form.py` 的 `_bounded_chunks`、`_AvatarParser`；`app/core/` 沒有通用的                                                                                      | 不能跨模組 import（ADR-003 D12），搬進 `app/core/` 會讓本單變成共用層異動、不能與其他產品單並行；照同一個寫法在 `task/creation_form.py` 寫一份。第三個呼叫者出現時再抽到 `app/core/`（技術待決 T6）                                                                                                                                     |
| 圖片與 PDF 的內容檢查 | `account/service/avatar.py` 的 PNG／JPEG／WebP 容器驗證；`app/core/upload_storage.py` 的 `UploadPolicy.validate_content` 掛點                                                      | 頭像的驗證在 `account` 內，不能 import；附件只在建立與之後的讀取端點以下載方式提供，本單用檔頭判斷就夠，寫在 `guideline_attachments.py`。之後在標記工作區以內嵌方式顯示圖片時，要重新評估是否把頭像的容器驗證升到 `app/core/`（技術待決 T7）                                                                                            |
| 冪等紀錄              | `submission` 的 `(task_run_id, idempotency_key)` 與 `request_digest`（字典 §`run`）；字典 §收錄原則 不收 `shared_idempotency_record`；`app/mail/transport.py` 的 `Idempotency-Key` | 同樣的「唯一鍵加請求摘要」形狀，但建立任務時還沒有父列，所以以 `(user_id, idempotency_key)` 唯一；只管建立任務，不做共用表                                                                                                                                                                                                              |
| 帳號核對標頭（Q6）    | `account/router/profile.py` 的 `EXPECTED_ACCOUNT_HEADER`、`ExpectedAccountId`、`_profile_owner`；`app/main.py` 的 CORS 清單                                                        | router 之間不能互相 import（契約 `Only the assembly point imports routers` 與模組獨立性），`app/core/` 沒有共用版；在 `task/router.py` 照同一個寫法宣告（同一個標頭名、同一個型別與 JSON schema、同一個比對），錯誤碼另立（見 §權限檢查點）。CORS 清單已有這個標頭，不改。第三個呼叫者出現時連同宣告一起抽到 `app/core/`（技術待決 T9） |
| 整份設定的檢查        | `task_config_rules.validate_task_config`（#761）                                                                                                                                   | 直接呼叫，不另寫                                                                                                                                                                                                                                                                                                                        |
| 第一步選擇的檢查      | 後端沒有；前端 `step-one-conditions.ts`、`output-selection/`                                                                                                                       | 後端新增 `check_task_create` 的第一段，規則與前端相同（輸出類型屬於已選大分類、單選的大分類最多一個）                                                                                                                                                                                                                                   |
| 寫入任務與第 1 版設定 | `tests/factories/tasks.py` 的 `add_task`、`e2e/shared/task_db.py` 的 `_add_one`（都只在測試）                                                                                      | 正式程式沒有；`TaskCreationRepository.add_task` 照同一個順序（先 flush 任務再加版本）寫，factory 改成呼叫同一組 model                                                                                                                                                                                                                   |

### 前端要遵守的後端約束

畫面、狀態與文案以 `ui-design.md` 為準；這裡只列前端與這個端點交接時要守的事，給 design 與 tasks。

- 第一次按「建立任務」時產生 `Idempotency-Key`（UUID v4），存在草稿裡；送出中、網路中斷後的重送、F5 還原後的重送都用同一個（Q2、Q11）。收到 `409 TASK_CREATE_CONFLICT` 之後使用者再按一次才換新的。
- 進新增任務頁時記下目前登入的帳號 ID，送出時以 `X-Expected-Account-Id` 帶上（Q6）；收到 `403 TASK_CREATE_ACCOUNT_MISMATCH` 時留在第四步、內容保留，顯示 Q6 的文字。
- 建立成功（`201` 或 `200`）就清掉草稿，前往回應裡的任務。
- `createTask` 經 Orval 產生的 client 呼叫，不手寫 fetch；multipart 的 `payload` 段是 `TaskCreateFields` 的 JSON 字串。
- 送出的 `config` 是第二步設定內容區的同一份整份設定（`input_type`、`item_names`、`outputs[]`），不是 `config_payload` 的形狀；轉換由後端做。

## 分層與類別

標 `<<new>>` 的是新增，`<<modified>>` 是修改，`<<core>>` 是沿用 `app/core/` 的既有元件，`<<existing>>` 是本模組沿用的既有元件。Model 只畫屬性；表與表的 FK 與多重性以[ER 圖](../../../docs/diagrams/architecture/database-schema.er.json)為準。

```mermaid
classDiagram
  direction LR
  class TaskRouter {
    <<modified router.py>>
    +create_task(request Request, response Response, grant AccessGrant, service TaskCreateService) ApiResponse~TaskCreatedData~
    -idempotency_key_of(request Request) UUID
  }
  class require_expected_account {
    <<new router.py dependency>>
    +require_expected_account(grant AccessGrant, expected_account_id UUID | None) AccessGrant
  }
  class read_task_create_form {
    <<new creation_form.py>>
    +read_task_create_form(request Request) TaskCreateForm
    +task_create_multipart_schema() dict
  }
  class TaskCreateService {
    <<new service/task_create.py>>
    +__init__(db AsyncSession, *, storage UploadStorage, rules TaskCreateRules, requests TaskCreationRepository | None, replay_window timedelta)
    +create(principal Principal, key UUID, fields TaskCreateFields, attachments Sequence~TaskCreateAttachment~, now datetime) TaskCreateOutcome
  }
  class TaskCreateOutcome {
    <<new frozen dataclass>>
    +task_id UUID
    +replayed bool
  }
  class task_create_payload {
    <<new service/task_create_payload.py>>
    +config_payload_of(fields TaskCreateFields) dict
    +guideline_assets_of(uploads Sequence~StoredUpload~) list~dict~
    +request_digest(fields TaskCreateFields, attachments Sequence~TaskCreateAttachment~) str
    +content_digest(value object) str
  }
  class check_task_create {
    <<new task_create_rules.py>>
    +check_task_create(fields TaskCreateFields, attachments Sequence~TaskCreateAttachment~, rules TaskCreateRules) list~CreateProblem~
  }
  class TaskCreateRules {
    <<new task_create_rules.py>>
    +options TaskCreationOptions
    +config TaskConfigCatalog
    +from_configuration(options TaskCreationOptions, settings OutputSettingsCatalog, catalog OutputTypeCatalog) TaskCreateRules$
  }
  class CreateProblem {
    <<new frozen dataclass>>
    +path tuple
    +code str
  }
  class validate_task_config {
    <<existing task_config_rules.py>>
    +validate_task_config(document object, selection TaskSelection, catalog TaskConfigCatalog) list~ConfigProblem~
  }
  class guideline_attachments {
    <<new guideline_attachments.py>>
    +GUIDELINE_ATTACHMENT_POLICY UploadPolicy
    +guideline_scope(task_id UUID) UploadScope
  }
  class TaskCreationRepository {
    <<new repository/creation.py>>
    +__init__(session AsyncSession)
    +find_request(user_id UUID, key UUID) TaskCreationRequest | None
    +delete_request(request_id UUID) None
    +add_task(task Task, config TaskConfigVersion, guideline TaskGuidelineVersion, leader TaskMembership, request TaskCreationRequest) None
  }
  class TaskCreateFields {
    <<new schemas/task_create.py RequestModel>>
    +name str
    +categories list~str~
    +input_type str
    +output_types list~str~
    +config dict
    +field_roles dict~str, FieldRole~
    +list_title str | None
    +thread_fields TaskThreadFields | None
    +row_source list~str | int~
    +dataset_record_count int
    +sampling_value int
    +isolation_enabled bool
    +annotator_guideline_text str
    +reviewer_guideline_text str
    +force_guideline bool
  }
  class TaskCreateAttachment {
    <<new frozen dataclass>>
    +group AttachmentGroup
    +index int
    +filename str
    +stream BinaryIO
    +byte_size int
    +sha256 str
  }
  class TaskCreatedData {
    <<new ResponseModel>>
    +task_id UUID
  }
  class Task {
    <<modified model>>
    +id UUID
    +created_by_user_id UUID
    +current_config_version_id UUID
    +current_guideline_version_id UUID
    +name str
    +status str
    +sampling_value int
    +isolation_enabled bool
    +force_guideline bool
    +archived_at datetime | None
    +archived_by_user_id UUID | None
    +created_at datetime
    +updated_at datetime
  }
  class TaskConfigVersion {
    <<existing model>>
    +id UUID
    +task_id UUID
    +version_no int
    +config_payload dict
    +content_digest str
    +created_at datetime
  }
  class TaskGuidelineVersion {
    <<new model>>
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
  class TaskMembership {
    <<existing model>>
    +id UUID
    +task_id UUID
    +user_id UUID
    +task_role str
    +membership_status str
    +last_activity_at datetime | None
    +created_at datetime
    +updated_at datetime
  }
  class TaskCreationRequest {
    <<new model>>
    +id UUID
    +user_id UUID
    +idempotency_key UUID
    +request_digest str
    +task_id UUID
    +created_at datetime
    +expires_at datetime
  }
  class AccessGrant {
    <<core authz>>
    +principal Principal
  }
  class UploadStorage {
    <<core upload_storage>>
    +begin(scope UploadScope) UploadBatch
  }
  class UploadBatch {
    <<core upload_storage>>
    +stage(content BinaryIO, filename str, policy UploadPolicy) StoredUpload
    +publish() None
    +retain() None
    +rollback() None
  }
  class AppError {
    <<core errors>>
  }
  class TaskCreateInvalidError {
    <<new errors.py>>
  }
  class TaskCreateConflictError {
    <<new errors.py>>
  }
  class TaskCreateRequestTooLargeError {
    <<new errors.py>>
  }
  class TaskCreateAccountMismatchError {
    <<new errors.py>>
  }

  TaskRouter ..> AccessGrant : require_permission(task.create)
  TaskRouter ..> read_task_create_form
  TaskRouter --> TaskCreateService
  TaskRouter ..> TaskCreatedData
  read_task_create_form ..> TaskCreateFields
  read_task_create_form ..> TaskCreateAttachment
  read_task_create_form ..> TaskCreateRequestTooLargeError
  TaskCreateService ..> check_task_create
  TaskCreateService ..> task_create_payload
  TaskCreateService ..> guideline_attachments
  TaskCreateService --> TaskCreationRepository
  TaskCreateService --> UploadStorage
  TaskCreateService ..> UploadBatch
  TaskCreateService ..> TaskCreateOutcome
  TaskCreateService ..> TaskCreateInvalidError
  TaskCreateService ..> TaskCreateConflictError
  check_task_create ..> TaskCreateRules
  check_task_create ..> validate_task_config
  check_task_create ..> CreateProblem
  TaskCreationRepository ..> Task
  TaskCreationRepository ..> TaskConfigVersion
  TaskCreationRepository ..> TaskGuidelineVersion
  TaskCreationRepository ..> TaskMembership
  TaskCreationRepository ..> TaskCreationRequest
  TaskCreateInvalidError --|> AppError
  TaskCreateConflictError --|> AppError
  TaskCreateRequestTooLargeError --|> AppError
  TaskCreateAccountMismatchError --|> AppError
  TaskRouter ..> require_expected_account : grant
  require_expected_account ..> AccessGrant : require_permission(task.create)
  require_expected_account ..> TaskCreateAccountMismatchError : X-Expected-Account-Id 不符
```

Router 只碰 service 與 schema，不 import repository 與 model（契約 `Routers do not use the data layer`）；`creation_form.py` 用到 Starlette，只有 router import 它，service 不 import。`TaskCreateService` 不 import `fastapi`；它收到的 `TaskCreateAttachment` 是 frozen dataclass，不是 Starlette 的 `UploadFile`。

### 請求的形狀

`payload` 段（`TaskCreateFields`，`RequestModel`：只認 camelCase、未知欄位回 `422`）。欄位名稱與型別在 api-contract 定稿，這裡寫後端要檢查的規則：

| 欄位                                              | 型別                                                   | schema 層（`422`）                      | 規則層（`400 TASK_CREATE_INVALID`）                                                                                 |
| :------------------------------------------------ | :----------------------------------------------------- | :-------------------------------------- | :------------------------------------------------------------------------------------------------------------------ |
| `name`                                            | 字串                                                   | 必填                                    | 去頭尾空白後不得為空；不超過 `TASK_NAME_MAX_LENGTH`（100，以 code point 計）                                        |
| `categories`、`inputType`、`outputTypes`          | 字串清單、字串、字串清單                               | 必填                                    | 都在建立選項裡、不重複；`outputTypes` 至少一個、每一個屬於已選的大分類、`selection = single` 的大分類最多選一個     |
| `config`                                          | 物件（整份設定）                                       | 必填、是物件                            | `validate_task_config(config, TaskSelection(inputType, outputTypes), rules.config)` 的每一個問題，路徑前加 `config` |
| `fieldRoles`                                      | 物件：欄位名 → `unused`／`evidence`／`input`／`output` | 必填、值是四種之一、最多 1,000 個鍵     | 欄位名非空、不超過 1,000 字；用途是 `input` 的個數等於輸入類型的 `inputFieldCount`                                  |
| `listTitle`                                       | 字串或 `null`                                          | —                                       | 不是 `null` 時是 `fieldRoles` 裡用途不是 `output` 的欄位                                                            |
| `threadFields`                                    | `null` 或 `{column, text, speaker, turnId, replyTo}`   | —                                       | `column`、`text` 必填；五個值都是 `fieldRoles` 裡的欄位或 `null`（`speaker`、`turnId`、`replyTo` 可為 `null`）      |
| `rowSource`                                       | 字串與整數的清單                                       | 最多 3 段（與前端的資料列來源深度相同） | —                                                                                                                   |
| `datasetRecordCount`                              | 整數                                                   | 必填                                    | 至少 `DATASET_MIN_RECORDS`（2）                                                                                     |
| `samplingValue`                                   | 整數                                                   | 必填、是整數（布林不算）                | `1 ≤ samplingValue < datasetRecordCount`                                                                            |
| `isolationEnabled`、`forceGuideline`              | 布林                                                   | 必填                                    | —                                                                                                                   |
| `annotatorGuidelineText`、`reviewerGuidelineText` | 字串                                                   | 必填（可為空字串）                      | 不超過 `GUIDELINE_TEXT_MAX_LENGTH`（10,000，Q12）                                                                   |

附件是 multipart 的檔案段，欄位名 `annotatorAttachments`、`reviewerAttachments`（可重複，依出現順序），各組不超過 `GUIDELINE_ATTACHMENTS_MAX_COUNT`、每個不超過 `GUIDELINE_ATTACHMENT_MAX_BYTES`；副檔名（不分大小寫）是 `.pdf`、`.png`、`.jpg`、`.jpeg`、`.webp`、`.md`、`.markdown` 之一。`.gif` 與其他副檔名、以及 0 位元組的檔案（Q12）在規則層就是 `unsupported_format`；副檔名對但檔頭不符的，在 `stage` 時由 `UploadPolicy.validate_content` 判出，service 回同一個代碼。

`CreateProblemCode` 的值（api-contract 定稿）：`blank`、`too_long`、`unknown_option`、`duplicate`、`output_outside_category`、`single_selection_exceeded`、`input_count_mismatch`、`not_a_column`、`role_not_allowed`、`too_few_records`、`out_of_range`、`too_many_attachments`、`unsupported_format`、`too_large`，加上 `validate_task_config` 原有的代碼（原樣帶出）。問題依上表的欄位順序，同一欄依代碼順序；附件的路徑是 `(group, index)`，不帶檔名。

### `config_payload` 怎麼組

`config_payload_of(fields)` 把請求轉成字典 §`task_config_version` 的形狀，不把 `config` 原樣存進去：

| 鍵                     | 來源                                                                                         |
| :--------------------- | :------------------------------------------------------------------------------------------- |
| `categories`           | `fields.categories`                                                                          |
| `input_type`           | `fields.input_type`                                                                          |
| `item_names`           | `fields.config["item_names"]`；輸入類型沒有退回名稱時不寫這個鍵                              |
| `outputs`              | `[item["type"] for item in fields.config["outputs"]]`，保留順序                              |
| `output_configs`       | `{item["type"]: item["config"] for item in fields.config["outputs"]}`，片段含 `allow_bypass` |
| `field_role_map`       | `fields.field_roles` 中用途不是 `unused` 的那幾個（字典：只帶已指定的欄位）                  |
| `list_title`           | `fields.list_title`                                                                          |
| `thread_field_map`     | `fields.thread_fields`（鍵改成 `column`、`text`、`speaker`、`turn_id`、`reply_to`）或 `null` |
| `row_source`           | `fields.row_source`                                                                          |
| `dataset_record_count` | `fields.dataset_record_count`（Q1）                                                          |

`outputs` 維持字串清單，任務列表 `TaskRepository` 的輸出類型篩選（`outputs` 子樹的文字含 `"key"`）才不會比對到片段裡的標籤文字；03-03 修改設定時以同一組函式的反向轉換讀回。

### 請求摘要

`request_digest` 是下列內容的正規化 JSON（`sort_keys=True`、`separators=(",", ":")`、`ensure_ascii=False`）的 SHA-256：`TaskCreateFields.model_dump(by_alias=True)`，加上每個附件的 `[group, index, filename, byte_size, sha256]`，依組別再依序號。兩次送出只要有一個字、一個附件或附件的順序不同，摘要就不同。附件的 SHA-256 在 `creation_form.py` 寫暫存檔時一邊讀一邊算，service 不再讀一次檔案。

## 關鍵情境

情境標題用規格 03-02 §驗收標準 的名稱；specs delta 寫 Scenario 時用同一個名稱。成功建立的 03-02-S189、S190、S191、S192、S199、S204 走的是 S200 那一張圖的同一條路徑，差別只在送了哪些說明與附件。每張圖都畫到 Router 回傳回應為止。

### Scenario: 03-02-S200 標記說明存進任務

建立者填了標記員說明並上傳一個附件，按「建立任務」；建立成功，任務是草稿、建立者是它的專案負責人，第 1 版指引的標記員那一組有那段說明與那個附件。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(task.create)
  participant Acct as require_expected_account
  participant Router as TaskRouter
  participant Form as read_task_create_form
  participant Service as TaskCreateService
  participant Store as UploadStorage / UploadBatch
  participant Repo as TaskCreationRepository
  participant DB

  Client->>Auth: POST /api/v1/tasks（cookie、X-CSRF-Token、X-Expected-Account-Id、Idempotency-Key、multipart）
  alt 沒有有效登入狀態或帳號已停用
    Auth-->>Client: 401 AUTH_REQUIRED
  else 登入有效
    Auth->>Perm: Principal（角色取自資料庫）
    Perm->>DB: 讀矩陣版本與這個系統角色的 task.create 格
    alt 格缺漏、關閉或版本列缺漏
      Perm-->>Client: 403 PERMISSION_DENIED
    else 格開啟
      Perm->>Acct: AccessGrant
      alt 帶了 X-Expected-Account-Id 而不等於 principal.user_id
        Acct-->>Client: 403 TASK_CREATE_ACCOUNT_MISMATCH
      else 沒帶，或相同
        Acct->>Router: AccessGrant
        Router->>Router: idempotency_key_of(request)：讀 Idempotency-Key 轉成 UUID
        alt 缺少或不是 UUID
          Router-->>Client: 422 VALIDATION_FAILED
        else 是 UUID
          Router->>Form: read_task_create_form(request)
          Form->>Form: 有界串流讀 multipart；payload 以 TaskCreateFields 驗證；附件寫暫存檔並算 SHA-256
          alt 超過總量上限
            Form-->>Client: 413 TASK_CREATE_REQUEST_TOO_LARGE
          else payload 不是 JSON、不符 schema、欄位或檔案數超過上限
            Form-->>Client: 422 VALIDATION_FAILED
          else 讀完
            Form-->>Router: TaskCreateForm（fields、attachments）
            Router->>Service: create(principal, key, fields, attachments, now)
            Service->>Repo: find_request(user_id, key)
            Repo->>DB: SELECT task_creation_request WHERE user_id AND idempotency_key
            DB-->>Repo: 沒有
            Service->>Service: check_task_create(fields, attachments, rules)
            alt 有問題
              Service-->>Client: 400 TASK_CREATE_INVALID（逐項 ErrorDetail）
            else 沒有問題
              Service->>Service: 配置 task_id、config_version_id、guideline_version_id
              Service->>Store: begin(guideline_scope(task_id))（to_thread）
              loop 每一個附件，依組別與順序
                Service->>Store: stage(stream, filename, GUIDELINE_ATTACHMENT_POLICY)（to_thread）
              end
              Service->>Store: publish()（to_thread）
              Service->>Service: config_payload_of、guideline_assets_of、兩個 content_digest
              Service->>Repo: add_task(task[draft、sampling_value、isolation_enabled、force_guideline], config v1, guideline v1, leader membership, request)
              Repo->>DB: INSERT task；flush
              Repo->>DB: INSERT task_config_version、task_guideline_version、task_membership(project_leader, active)、task_creation_request(expires_at = now + 24h)
              Service->>DB: COMMIT（兩個延後複合 FK 在此檢查）
              DB-->>Service: 成功
              Service->>Store: retain()（to_thread）
              Service-->>Router: TaskCreateOutcome(task_id, replayed=False)
              Router-->>Client: 201 envelope { taskId }
            end
          end
        end
      end
    end
  end
```

回應只有 `taskId`；不回設定、說明或附件。

### Scenario: 03-02-S206 建立中途失敗就全部回到原狀

任何一步失敗（附件存不進去、資料庫寫入失敗、commit 時延後 FK 不成立、連線中斷）都不留下任務、版本、成員資格、重送紀錄或附件檔。

```mermaid
sequenceDiagram
  participant Client
  participant Router as TaskRouter
  participant Service as TaskCreateService
  participant Store as UploadStorage / UploadBatch
  participant Repo as TaskCreationRepository
  participant DB

  Note over Client,Router: 授權與讀取請求同 S200，已通過
  Router->>Service: create(principal, key, fields, attachments, now)
  Service->>Repo: find_request(user_id, key)
  Repo->>DB: SELECT（沒有）
  Service->>Service: check_task_create（沒有問題）
  Service->>Store: begin、stage…、publish
  alt stage 或 publish 丟 UploadStorageError（I/O 故障）
    Service->>DB: ROLLBACK
    Service->>Store: rollback()（失敗再試一次）
    Service-->>Client: 500 INTERNAL_ERROR
  else 附件都定稿
    Service->>Repo: add_task(...)
    Repo->>DB: INSERT 五列
    Service->>DB: COMMIT
    alt INSERT 或 COMMIT 失敗（含延後 FK、寫入衝突、資料庫無法連線）
      Service->>DB: ROLLBACK
      Service->>Store: rollback()：刪掉這一批新寫的檔案
      Service-->>Client: 500 INTERNAL_ERROR
    else commit 結果不明（連線在 commit 途中中斷）
      Service->>DB: ROLLBACK（盡力）
      Note right of Store: 檔案保留：資料庫可能已有引用（UploadBatch 的契約）；重送時以重送紀錄判斷
      Service-->>Client: 500 INTERNAL_ERROR
    end
  end
```

失敗的回應不帶任務 ID；前端留在第四步、內容保留（規格 Q19）。「commit 結果不明」時若資料其實已寫入，使用者以同一個 `Idempotency-Key` 重送會拿到那一個任務（S208），不會建第二個。

### Scenario: 03-02-S208 重送相同內容拿到原本那一個

```mermaid
sequenceDiagram
  participant Client
  participant Router as TaskRouter
  participant Service as TaskCreateService
  participant Store as UploadStorage / UploadBatch
  participant Repo as TaskCreationRepository
  participant DB

  Note over Client,Router: 授權重新判定（S201）與讀取請求同 S200，已通過
  Router->>Service: create(principal, key, fields, attachments, now)
  Service->>Service: digest = request_digest(fields, attachments)
  Service->>Repo: find_request(user_id, key)
  Repo->>DB: SELECT task_creation_request
  alt 找到、expires_at > now、request_digest = digest
    Service->>DB: ROLLBACK（只讀）
    Service-->>Router: TaskCreateOutcome(原本的 task_id, replayed=True)
    Router-->>Client: 200 envelope { taskId: 原本那一個 }
  else 沒有找到（第一次送出還沒 commit，兩個請求同時進來）
    Service->>Service: check、begin、stage、publish
    Service->>Repo: add_task(...)
    Service->>DB: COMMIT
    alt 撞上 uq_task_creation_request_user_id_idempotency_key（另一個請求先 commit）
      Service->>DB: ROLLBACK
      Service->>Store: rollback()
      Service->>Repo: find_request(user_id, key)
      Repo->>DB: SELECT（讀到先 commit 的那一列）
      alt 摘要相同
        Service-->>Router: TaskCreateOutcome(先建立的 task_id, replayed=True)
        Router-->>Client: 200 envelope
      else 摘要不同
        Service-->>Client: 409 TASK_CREATE_CONFLICT
      end
    else 成功
      Service-->>Router: TaskCreateOutcome(新 task_id, replayed=False)
      Router-->>Client: 201 envelope
    end
  end
```

重送不重跑 `check_task_create`、不暫存檔案、不寫入；同一次建立的內容曾經通過檢查才會有重送紀錄。PostgreSQL 上後到的 `INSERT` 會等先到的交易結束再報唯一鍵衝突；SQLite 只有一個寫入者，後到的交易在 `busy_timeout`（5 秒）內等到鎖之後同樣報唯一鍵衝突，等不到時 `is_write_conflict` 成立、照 S206 回 `500`，使用者再重送就落到第一個分支。

### Scenario: 03-02-S209 重送不同內容回報衝突

```mermaid
sequenceDiagram
  participant Client
  participant Router as TaskRouter
  participant Service as TaskCreateService
  participant Repo as TaskCreationRepository
  participant DB

  Note over Client,Router: 授權與讀取請求同 S200，已通過
  Router->>Service: create(principal, key, fields, attachments, now)
  Service->>Service: digest = request_digest(fields, attachments)
  Service->>Repo: find_request(user_id, key)
  Repo->>DB: SELECT task_creation_request
  DB-->>Repo: 找到、expires_at > now、request_digest ≠ digest
  Service->>DB: ROLLBACK（只讀）
  Service-->>Client: 409 TASK_CREATE_CONFLICT（不帶任務 ID）
```

衝突的回應不帶原本那一個任務的 ID，規格 §建立任務 第 6 條「也不把原本那一個當成這次的結果」。

### Scenario: 03-02-S202 重送超過二十四小時不保證同一個

```mermaid
sequenceDiagram
  participant Client
  participant Router as TaskRouter
  participant Service as TaskCreateService
  participant Repo as TaskCreationRepository
  participant DB

  Note over Client,Router: 授權與讀取請求同 S200，已通過
  Router->>Service: create(principal, key, fields, attachments, now)
  Service->>Repo: find_request(user_id, key)
  Repo->>DB: SELECT task_creation_request
  DB-->>Repo: 找到、expires_at ≤ now
  Service->>Service: 當成新的建立：check_task_create
  alt 有問題
    Service-->>Client: 400 TASK_CREATE_INVALID
  else 沒有問題
    Service->>Service: begin、stage、publish
    Service->>Repo: delete_request(舊列 id)
    Repo->>DB: DELETE task_creation_request（同一個交易）
    Service->>Repo: add_task(...)
    Repo->>DB: INSERT 五列
    Service->>DB: COMMIT
    Service-->>Router: TaskCreateOutcome(新 task_id, replayed=False)
    Router-->>Client: 201 envelope { taskId: 新的任務 }
  end
```

過期的舊列刪掉後，原本那一個任務仍在，只是不再與這個 key 相連；`expires_at` 以 `now`（router 取 `utc_now()`）比較，測試以替換的 `now` 驗。

### Scenario: 03-02-S201 權限被收回時重送也擋下

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(task.create)
  participant Router as TaskRouter
  participant DB

  Note over Client: 第一次送出後，系統管理員關掉了這個系統角色的「新增任務」格
  Client->>Auth: POST /api/v1/tasks（同一個 Idempotency-Key 重送）
  Auth->>Perm: Principal
  Perm->>DB: 讀矩陣版本與 task.create 格（不快取）
  DB-->>Perm: 關閉
  Perm-->>Client: 403 PERMISSION_DENIED（不讀 body、不查重送紀錄、不回任務）
```

`create_task` 不宣告 `Form`／`File` 參數，multipart 由 handler 自己讀，所以授權依賴先執行，被擋下時 body 一個位元組都不讀。帳號在兩次送出之間被停用時，在 `get_current_principal` 就回 `401`。

### Scenario: 另一個分頁換了帳號後建立任務被擋下

clarification Q6。規格 03-02 沒有這條的驗收編號，specs delta 以這個名稱寫 Scenario。

```mermaid
sequenceDiagram
  participant Client
  participant Auth as get_current_principal
  participant Perm as require_permission(task.create)
  participant Acct as require_expected_account
  participant DB

  Note over Client: 進頁時的帳號是 A；之後在另一個分頁以帳號 B 登入，cookie 換成 B
  Client->>Auth: POST /api/v1/tasks（X-Expected-Account-Id: A、Idempotency-Key、multipart）
  Auth->>Perm: Principal（B）
  Perm->>DB: 讀矩陣版本與 task.create 格
  alt B 的那一格關閉
    Perm-->>Client: 403 PERMISSION_DENIED
  else 格開啟
    Perm->>Acct: AccessGrant（B）
    Acct->>Acct: X-Expected-Account-Id（A）≠ principal.user_id（B）
    Acct-->>Client: 403 TASK_CREATE_ACCOUNT_MISMATCH（handler 不執行：不讀 Idempotency-Key 與 body、不查重送紀錄、什麼都沒寫入）
  end
```

`X-Expected-Account-Id` 不是 UUID 時由這個依賴的參數驗證回 `422 VALIDATION_FAILED`；沒帶標頭時照 S200 的路徑（相容既有呼叫端與測試）。判定順序固定為 `401` → `403 PERMISSION_DENIED` → `403 TASK_CREATE_ACCOUNT_MISMATCH` → `422`（`Idempotency-Key`）→ 讀 multipart：帳號核對是以 grant 為參數的依賴，`Idempotency-Key` 在 handler 裡才讀。

### Scenario: 03-02-S185 抽樣筆數不小於總筆數時擋下

畫面上「下一步」不能點（Q3），正常操作送不出這種請求；這張圖是後端的第二道：繞過畫面直接送出時一樣擋下。

```mermaid
sequenceDiagram
  participant Client
  participant Router as TaskRouter
  participant Service as TaskCreateService
  participant Repo as TaskCreationRepository
  participant DB

  Note over Client,Router: 授權與讀取請求同 S200，已通過；datasetRecordCount = 100、samplingValue = 100
  Router->>Service: create(principal, key, fields, attachments, now)
  Service->>Repo: find_request(user_id, key)
  Repo->>DB: SELECT（沒有）
  Service->>Service: check_task_create → samplingValue 不小於 datasetRecordCount
  Service->>DB: ROLLBACK（只讀）
  Service-->>Client: 400 TASK_CREATE_INVALID（errors：samplingValue / out_of_range）
```

`samplingValue` 是 0 或負數時（S178）同一條路徑、同一個代碼；不是整數或是布林時在 schema 層回 `422`。

### Scenario: 建立前再驗一次整份設定

#761 移交（規格 03-02 §什麼時候才能離開第二步 補充條「送出前所有輸出類型的設定再驗一次」）：建立時以第二步同一套規則重驗標籤樹、無法判定、項目對名稱與實體來源記錄。規格沒有這條的驗收編號，specs delta 以這個名稱寫 Scenario。

```mermaid
sequenceDiagram
  participant Client
  participant Router as TaskRouter
  participant Service as TaskCreateService
  participant Rules as check_task_create
  participant Config as validate_task_config
  participant DB

  Note over Client,Router: 授權與讀取請求同 S200，已通過；沒有重送紀錄
  Router->>Service: create(principal, key, fields, attachments, now)
  Service->>Rules: check_task_create(fields, attachments, rules)
  Rules->>Rules: 第一步的選擇
  Rules->>Config: validate_task_config(fields.config, TaskSelection(inputType, outputTypes), rules.config)
  Config-->>Rules: ConfigProblem 清單（例：outputs/0/config/label_options/2 too_deep）
  Rules->>Rules: 路徑前加 config；接著檢查抽樣、說明與附件
  Rules-->>Service: CreateProblem 清單
  alt 不是空的
    Service->>DB: ROLLBACK（只讀）
    Service-->>Client: 400 TASK_CREATE_INVALID（每個問題一個 ErrorDetail）
  else 空的
    Service->>Service: 照 S200 寫入
  end
```

### Scenario: 03-02-S195 不支援的附件格式被擋下

前端在選檔時就擋下並指名檔案（同一批其他檔案照常加入）；後端是第二道，整個請求不建立。

```mermaid
sequenceDiagram
  participant Client
  participant Router as TaskRouter
  participant Service as TaskCreateService
  participant Store as UploadStorage / UploadBatch
  participant DB

  Note over Client,Router: 授權與讀取請求同 S200，已通過；沒有重送紀錄
  Router->>Service: create(principal, key, fields, attachments, now)
  Service->>Service: check_task_create
  alt 副檔名不在政策裡（.gif、.exe…）、0 位元組、超過大小或數量
    Service->>DB: ROLLBACK（只讀）
    Service-->>Client: 400 TASK_CREATE_INVALID（errors：annotatorAttachments/1 unsupported_format）
  else 副檔名都對
    Service->>Store: begin、stage(...)
    alt stage 丟 UploadValidationError（檔頭與副檔名不符、超過位元組上限）
      Service->>Store: rollback()
      Service->>DB: ROLLBACK
      Service-->>Client: 400 TASK_CREATE_INVALID（errors：那一組與序號 unsupported_format 或 too_large）
    else 都通過
      Service->>Service: 照 S200 繼續
    end
  end
```

錯誤只帶組別與序號，不回檔名（檔名是使用者輸入，前端自己有）。0 位元組的附件一律是 `unsupported_format`（Q12、P5），在規則層就判出，不進上傳儲存。

## 狀態

建立出來的任務只會在 `draft`；本單不推進任務狀態。「同一次建立」在後端的狀態是 `task_creation_request` 的有無與到期：

```mermaid
stateDiagram-v2
  [*] --> 沒有紀錄
  沒有紀錄 --> 有效 : 建立成功（同一個交易寫入，expires_at = now + 24h）
  沒有紀錄 --> 沒有紀錄 : 檢查不過、建立失敗、權限被收回（什麼都沒寫）
  有效 --> 有效 : 相同摘要重送（200，回原本的任務）
  有效 --> 有效 : 不同摘要重送（409，不寫入）
  有效 --> 已過期 : now ≥ expires_at
  已過期 --> 有效 : 同一個 key 再送且建立成功（刪舊列、寫新列，同一個交易）
  已過期 --> 已過期 : 同一個 key 再送但檢查不過或失敗
```

## 權限檢查點

| 步驟（[S3 四段順序](../../../docs/development/rules/security-agent-rules.mdx#s3-授權的四段順序)） | 在哪裡                                          | 這個端點的判斷                                                                                                                                                                                                                  |
| :------------------------------------------------------------------------------------------------ | :---------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1 登入者與帳號狀態                                                                                | `get_current_principal`（`app/core/auth.py`）   | cookie 的 access token、session 有效、帳號可登入；否則 `401`                                                                                                                                                                    |
| 2 系統角色與任務成員身分                                                                          | `require_permission`                            | 平台層的鍵，不宣告 `task_id_param`；任務還不存在，沒有任務成員身分                                                                                                                                                              |
| 3 permission key 與矩陣格                                                                         | `require_permission(PermissionKey.TASK_CREATE)` | 平台成員與系統管理員那一格（PRD §權限矩陣「03 新增任務」）；格關掉、缺列或版本列缺 → `403 PERMISSION_DENIED`；每次請求都重讀，重送也一樣                                                                                        |
| 4 附加條件                                                                                        | `require_expected_account`（router 依賴）       | 只有帳號核對（Q6）：帶了 `X-Expected-Account-Id` 而不等於 `principal.user_id` → `403 TASK_CREATE_ACCOUNT_MISMATCH`，在讀 multipart 之前；沒帶就不檢查。沒有歸屬、狀態或指派條件；建立者成為專案負責人是寫入的結果，不是授權條件 |

帳號核對的錯誤碼與個人設定不同：個人設定三個端點在不符時回 `403 PERMISSION_DENIED`，畫面一律當成失去權限；新增任務第四步要分開顯示「無權限建立任務」（S201）與 Q6 的換帳號說明，前端依 A7 只看 `code`，所以另立 `TASK_CREATE_ACCOUNT_MISMATCH`。判斷方式與個人設定相同。

權限沒有超出 PRD §權限矩陣：PRD「新增任務」那一格（`task.create`）本來就只給平台成員與系統管理員，本單不新增鍵、不放寬格。建立者以外的人不因此取得任何任務角色。`role` claim 不參與判斷。

**遮蔽欄位**：回應只有 `taskId`，沒有需要遮蔽的欄位；錯誤的 `ErrorDetail` 只帶欄位路徑與規則代碼，不回送來的值、檔名或內部識別碼（`task_config_version.id` 等）。`409` 不帶原本那一個任務的 ID。

## 測試集答案隔離

| 可能的出口               | 結論與做法                                                                                                                                                                                                                                               |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 資料集內容               | 建立請求不帶資料集（Q1），平台不收也不回任何一筆紀錄；`config_payload` 只有欄位名、用途與總筆數，沒有任何一筆的值                                                                                                                                        |
| 第二步的設定             | 從資料集帶入的是標籤集合（每種輸出類型的選項），不是逐筆答案；它本來就是給標記員看的設定                                                                                                                                                                 |
| 審核員說明與附件         | 可能寫有判準或範例答案；存在 `reviewer_guideline_text`、`reviewer_guideline_assets`，與標記員那一組分開。本單沒有讀取端點；之後讀指引的端點（#766、04-02）對標記員只能回標記員那一組，這一條寫進字典 §`task_guideline_version`，讀取端點的 change 要照做 |
| 建立的回應               | 只有 `taskId`                                                                                                                                                                                                                                            |
| 錯誤回應                 | 只有路徑與代碼，不回值                                                                                                                                                                                                                                   |
| 標記員能不能到達這個端點 | 標記員是任務角色；有「新增任務」那一格的平台成員才進得來，而且只能建立自己的任務，讀不到別人的任何內容                                                                                                                                                   |

## 交易邊界與 session

- **擁有交易的層**：`TaskCreateService.create`（[B4](../../../docs/development/rules/backend-agent-rules.mdx)）。repository 只 `add`、`flush`、`execute`，不 commit；router 不碰 session。
- **session**：只用 API 的 async request session（`get_db`）；本單沒有 Celery 工作、沒有 worker 的同步 session。
- **順序**：讀重送紀錄 → 檢查 → 暫存並定稿附件 → 寫入（`task` 先 flush，因為 `task_config_version.task_id` 等非延後 FK 立刻檢查）→ commit（兩個延後複合 FK 此時檢查）→ `retain()`。附件在交易之前定稿，是 `UploadBatch` 的契約：資料庫引用 commit 之前檔案就要在位，commit 失敗才回復。
- **同步 I/O**：`UploadStorage.begin`、`UploadBatch.stage`、`publish`、`retain`、`rollback` 都是同步阻塞，一律經 `anyio.to_thread.run_sync`（同本人頭像）。附件的 SHA-256 在 `creation_form.py` 讀串流時算，不另讀一次。
- **失敗的分類**（照 `ProfileService._save` 的寫法）：commit 之前的任何例外、`is_write_conflict` 成立、`IntegrityError` 而連線未失效，都回復資料庫與檔案；commit 途中連線失效（結果不明）只回復資料庫、保留檔案，避免刪掉其實已被引用的附件。
- **暫存檔的生命週期**：`creation_form.py` 交出的暫存串流由 router 在回應之前關閉（`try/finally`），不論成功、重送或失敗。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/backend-modules.mdx`

| 節                                          | 異動 | 摘要                                                                                                                                                                                                                                                    |
| :------------------------------------------ | :--- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| §模組一覽                                   | 修改 | `task` 列加 `createTask`                                                                                                                                                                                                                                |
| §預定模組與資料表歸屬                       | 修改 | `task` 列 25 → 26 張表、現況改成五張表與建立任務端點；§46 張表的歸屬（原 45 張）加 `task_creation_request`                                                                                                                                              |
| §task                                       | 修改 | 開頭改成五張表與兩個 03-02 端點；分層表的 Router、Repository（改成套件）、Models、Schemas（改成套件）、錯誤各列，加 `task_create_rules.py`、`guideline_attachments.py` 一列；Class 圖的 `Task` 多四欄，加 `TaskGuidelineVersion`、`TaskCreationRequest` |
| §03-01 任務列表                             | 修改 | 分層表的 Repository、Schemas 路徑改成套件裡的檔案                                                                                                                                                                                                       |
| §03-02 新增任務                             | 修改 | 開頭改成兩個端點；「資料集不經後端」改成建立時也不送資料集；新增「建立任務」小節（授權、請求、重送、檢查、寫入、設定的存法、不寫稽核、分層表、Class 圖、Sequence 圖）                                                                                   |
| §後端基礎建設 › 目錄                        | 修改 | `alembic/versions/` 加 task 組的第二批欄位與兩張表                                                                                                                                                                                                      |
| §後端基礎建設 › 請求管線（CORS 的實際設定） | 修改 | 允許的請求標頭加 `Idempotency-Key`                                                                                                                                                                                                                      |
| §決策紀錄                                   | 新增 | 2026-12-16 一列（規劃，待實作後依程式校正）                                                                                                                                                                                                             |

`error-codes.mdx` 與 `endpoint-authorization.mdx` 在寫 api-contract 時改，本文不動。

## 資料模型異動

- 字典：`docs/diagrams/architecture/data-table-dictionary.mdx`
- ER：`docs/diagrams/architecture/database-schema.er.json`
- `pnpm check:er`：通過（字典、ER、已落地標記、規格頁入口與行號引用一致）

| 表                                | 異動                                | 欄位／索引                                                                                                                                                                                                                                                                                                                                                   | 波及的表（依字典 FK 與被參照）                                                                                                                                     | Alembic migration 可逆                                                                                                                                         | SQLite 與 PostgreSQL 的差異                                                                                                                                                                                                                                                                                                                                                       |
| :-------------------------------- | :---------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `task`                            | 落地第二批四欄                      | `current_guideline_version_id`（NOT NULL）與延後複合 FK `(id, current_guideline_version_id)` → `task_guideline_version(task_id, id)`（`DEFERRABLE INITIALLY DEFERRED`、NO ACTION）；`sampling_value`（NOT NULL，CHECK `ck_task_sampling_value_positive`：`>= 1`）；`isolation_enabled`（NOT NULL，預設 `true`）；`force_guideline`（NOT NULL，預設 `false`） | 參照 `users`、`task_config_version`、`task_guideline_version`；被 `task_config_version`、`task_guideline_version`、`task_membership`、`task_creation_request` 參照 | 結構可逆。upgrade 先確認 `task` 沒有任何列，有列就停下並說明（建立任務之前不會有列）；downgrade 同樣只在沒有任務時執行，有任務就停下，不默默丟掉指引與重送紀錄 | PostgreSQL：`ALTER TABLE ADD COLUMN`（空表可直接 `NOT NULL`）、`ADD CONSTRAINT` 加 CHECK 與延後 FK。SQLite 不能對既有表加約束，空表時以重建 `task` 寫入新形狀（延後 FK 寫在 `CREATE TABLE` 裡，同既有 revision 的做法），並重建 `ix_task_updated_at_id`；`PRAGMA foreign_keys` 開著，空表的 `DROP TABLE` 沒有列要檢查。布林預設 PostgreSQL 是 `true`／`false`，SQLite 是 `1`／`0` |
| `task_guideline_version`          | 新表（字典已有，本次落地）          | 9 欄照字典；PK `id`；唯一 `uq_task_guideline_version_task_id_version_no`、`uq_task_guideline_version_task_id_id`（複合 FK 父鍵）；CHECK `version_no >= 1`；FK `task_id` → `task.id` RESTRICT；兩段文字預設 `''`、兩組附件預設 `[]`                                                                                                                           | 參照 `task`；被 `task` 參照（延後複合 FK）                                                                                                                         | 可逆（同上的空表條件）：downgrade 刪表                                                                                                                         | 兩組附件 PostgreSQL 是 `jsonb`、SQLite 是 JSON 文字（`JSON().with_variant(JSONB(), "postgresql")`，同 `config_payload`）；文字欄兩邊都是 `text`                                                                                                                                                                                                                                   |
| `task_creation_request`           | 新表（字典新增）                    | 7 欄：`id`（PK）、`user_id`、`idempotency_key`、`request_digest`（`char(64)`）、`task_id`、`created_at`、`expires_at`；唯一 `uq_task_creation_request_user_id_idempotency_key`、`uq_task_creation_request_task_id`；CHECK `expires_at > created_at`；FK `user_id` → `users.id`、`task_id` → `task.id` 都 RESTRICT                                            | 參照 `users`、`task`                                                                                                                                               | 可逆（同上）：downgrade 刪表                                                                                                                                   | 時間欄位以 `UtcDateTime` 存 UTC；SQLite 的 CHECK 比較的是同格式的時間文字（字典已有的 `account_avatar_orphan_scan_cursor` 同樣寫法）。唯一鍵衝突兩邊都是 `IntegrityError`；SQLite 只有一個寫入者，後到的交易在 `busy_timeout` 內等鎖                                                                                                                                              |
| `task`（只改字典）                | `dataset_version_id` 改成可空（Q1） | 本次不加這一欄：它的 FK 目標 `dataset_version` 還沒落地                                                                                                                                                                                                                                                                                                      | `dataset_version`                                                                                                                                                  | 不適用                                                                                                                                                         | 之後補上時是可空欄，兩邊都能直接 `ADD COLUMN`，不必重建                                                                                                                                                                                                                                                                                                                           |
| `task_config_version`（只改字典） | `config_payload` 的鍵依實際寫法改寫 | `allow_bypass` 留在 `output_configs{}` 的片段裡、`pair_labels` 改名 `item_names[]`、寫明 `list_title` 與 `thread_field_map` 的形狀、新增 `dataset_record_count`（Q1）、`config_file_name` 新增任務不寫                                                                                                                                                       | —                                                                                                                                                                  | 不需要 migration（JSON 內容）                                                                                                                                  | 無                                                                                                                                                                                                                                                                                                                                                                                |

一個新的 Alembic revision 接在 `62c090bfe99d` 之後，三件事放在同一個 revision：`task_guideline_version` 要先存在，`task` 的延後複合 FK 才指得過去；`task_creation_request` 參照 `task`。`tests/unit/test_check_constraints_match_migrations.py` 要涵蓋兩個新 CHECK。`backend/tests/factories/tasks.py` 的 `add_task` 與 `e2e/shared/task_db.py` 的 `_add_one` 同步改成寫第 1 版指引與第二批三個值。

`target_agreement_overrides`、`min_annotators`、`current_run_cycle_id` 不在本次；任務有列之後才補的 `NOT NULL` 欄位要帶伺服器預設值，`min_annotators` 的初值記在字典 §待決 第 6 列。

## 給使用者的介面說明

本次無共用元件異動。`app/core/` 不改；`app/main.py` 只在 CORS 允許標頭清單加一個名稱。

## 技術決定

| #   | 決定                                                                                                                    | 理由                                                                                                      |
| :-- | :---------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------- |
| 1   | 一個 multipart 請求同時送欄位與附件，不先另外上傳附件                                                                   | 規格「按建立任務之前不寫入」：先上傳就會有沒人引用的暫存檔要回收；一個請求加一個交易，失敗時一起回到原狀  |
| 2   | `Idempotency-Key` 放在標頭，不放在 `payload` 裡                                                                         | 與寄信服務的冪等鍵同一個慣例；不算進請求摘要，摘要只反映內容                                              |
| 3   | 重送紀錄另立 `task_creation_request`，不在 `task` 加欄位                                                                | 過期之後同一個 key 要能再建一個新任務；放在 `task` 上，唯一鍵會擋住它。另立一張表也讓 `task` 只放任務本身 |
| 4   | 先查重送紀錄、再跑檢查                                                                                                  | 相同內容的重送不受之後設定檔變動影響，一定拿到原本那一個；不同內容一律是衝突，不論新內容是否合法          |
| 5   | 新任務回 `201`、相同重送回 `200`，body 形狀相同                                                                         | 前端兩者同樣處理（前往任務詳情）；狀態碼讓測試與記錄分得出是不是重送                                      |
| 6   | `config_payload` 存字典的形狀（`outputs` 是 key 清單、片段在 `output_configs`），不存 `validate_task_config` 的文件原樣 | 任務列表以「`outputs` 子樹的文字含 `"key"`」比對輸出類型；片段混進 `outputs` 會讓標籤文字誤中             |
| 7   | 不寫 `audit_events`                                                                                                     | 與刪除草稿任務一致；建立者與時間在 `task` 上；Q9 也不另留紀錄                                             |
| 8   | `repository.py` 與 `schemas.py` 改成套件，內容搬移不改寫                                                                | B11：`schemas.py` 已 379 計數行、`repository.py` 297 計數行，加上本單的內容會超過 400                     |

## 技術待決問題與風險

| #   | 問題或風險                                                                                                                                                                                                                                          | 影響                                                                   | 建議處理                                                                                                                                      |
| :-- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | 請求的總量上限：每組 10 個、每個 20 MB（Q12），一個請求最大約 400 MB。整個請求要讀完才寫入，慢的上傳會占住一個連線很久                                                                                                                              | 記憶體不受影響（Starlette 超過 1 MB 落磁碟），但磁碟暫存與請求時間會大 | 見 §部署注意；部署文件的待辦由 planner 列 task（clarification §交給後續產出）                                                                 |
| T2  | commit 結果不明時保留的附件，若資料其實沒寫入就成了沒人引用的檔案；`task-guideline` 範圍目前沒有回收工作                                                                                                                                            | 少量孤兒檔案                                                           | 頻率極低；記為已知限制，之後比照本人頭像的孤兒掃描另開 issue                                                                                  |
| T3  | 24 小時內重送時，原本那一個任務若已被刪除（封存）仍會回它的 ID，前往任務詳情會是找不到                                                                                                                                                              | 罕見的使用者困惑                                                       | 照規格「拿到的是原本那一個」回它；畫面上任務詳情的找不到屬 #763                                                                               |
| T4  | 宣告的 `datasetRecordCount` 由瀏覽器提供，後端無法驗證它與真實資料集相符（Q1）                                                                                                                                                                      | 抽樣上限只是第一道                                                     | 綁定資料集（#737）與發布試標（#768）時以真實筆數再檢查一次；寫進那兩單的 system-analysis                                                      |
| T5  | 第二批欄位變成 `NOT NULL` 後，所有直接寫 `Task(...)` 的地方都要帶值：後端測試的 `backend/tests/factories/tasks.py` 的 `add_task`，以及 E2E 的 `e2e/shared/task_db.py` 的 `_add_one`（直接寫 `Task(...)` 與 `TaskConfigVersion(...)`，不經 factory） | 不改就讓既有後端測試與 E2E 的種子資料全部建不出任務                    | 兩處都要改成一起寫第 1 版指引與第二批三個值；`task_db.py` 那一處由 planner 另列 task                                                          |
| T6  | 有界 multipart 讀取在 `account` 與 `task` 各有一份                                                                                                                                                                                                  | 小幅重複                                                               | 第三個呼叫者出現時抽到 `app/core/`（共用層異動，單獨一張卡）                                                                                  |
| T7  | 附件的內容檢查只看檔頭；之後若在標記工作區內嵌顯示圖片，容器結構不完整的圖片可能被瀏覽器以不同方式解讀                                                                                                                                              | 內嵌顯示時的安全面                                                     | 讀取端點以下載方式（`Content-Disposition: attachment`、`X-Content-Type-Options: nosniff`）提供；要內嵌時把頭像的容器驗證升到 `app/core/` 再用 |
| T8  | `backend-modules.mdx` §預期的跨模組呼叫 第 2 列寫「03-02 建任務時上傳資料集」，與本文（不交出資料集）不同                                                                                                                                           | 規劃表與本單不一致                                                     | 那一列是整體規劃，不是現況；Q1 已定為「不交」，由 #737 的 sd 改寫那一列的用途（clarification Q1 已回修欄）                                    |
| T9  | 帳號核對標頭的宣告在 `account` 與 `task` 的 router 各有一份                                                                                                                                                                                         | 小幅重複                                                               | 第三個呼叫者出現時連同比對抽到 `app/core/`（共用層異動，單獨一張卡）                                                                          |

## 部署注意

- **請求大小**：`createTask` 單一請求的上限約為 `payload` 上限 2 MiB 加兩組附件 2 × 10 × 20 MB，約 402 MiB（Q12）。正式層與 Lite 層若有反向代理，請求大小上限（例 nginx 的 `client_max_body_size`）不得小於它，代理的讀取逾時也要容得下這個大小的上傳；部署文件要記下這一條（clarification §交給後續產出，由 planner 列成 task）。
- **暫存磁碟**：附件在讀取時由 Starlette 落到 API 容器的暫存目錄，再寫進共用上傳儲存（`label-suite-uploads` volume）；兩處都要有至少一個請求上限的空間。
- **CORS**：`Idempotency-Key` 加進允許的請求標頭；`X-Expected-Account-Id` 已在清單裡。

## 澄清裁定的對照

| clarification                | 本文的處理                                                           |
| :--------------------------- | :------------------------------------------------------------------- |
| Q1                           | 不交出資料集；資料模型、Hard Rule 6 的結論與 `config_payload` 照它寫 |
| Q2                           | 後端不參與 F5 還原，沒有任何後端異動                                 |
| Q3、Q4、Q5、Q7、Q8、Q10、Q14 | 不影響後端；Q5 的任務詳情那一半不加讀取端點                          |
| Q6                           | `X-Expected-Account-Id` 與 `403 TASK_CREATE_ACCOUNT_MISMATCH`        |
| Q9                           | 不寫 `audit_events`                                                  |
| Q11                          | 後端只認 key、摘要與 24 小時；換 key 的時機在前端                    |
| Q12                          | 三個上限常數、0 位元組歸 `unsupported_format`、§部署注意             |
| Q13                          | 一律建第 1 版指引                                                    |
