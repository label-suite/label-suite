# Design

## Context

動機見 `proposal.md` §Why；行為見本 change 的 spec delta `specs/task-creation/spec.md`。下列已寫過的不在這裡重寫：

- 後端端點、分層、交易邊界、重送紀錄、`config_payload` 的組法、請求摘要與權限檢查點：`system-design.md` §這一單要後端做什麼、§元件清單、§分層與類別、§請求的形狀、§`config_payload` 怎麼組、§請求摘要、§交易邊界與 session、§權限檢查點、§技術決定 1–8。
- 資料表、欄位、約束與 SQLite／PostgreSQL 差異：`system-design.md` §資料模型異動；字典與 ER 已在規劃階段寫入。
- 請求與回應欄位、錯誤碼與觸發條件、`getTaskCreationOptions` 新欄位：`api-contract.md` §createTask、§getTaskCreationOptions。
- 元件位置、畫面狀態、錯誤對照、文案、token 與例外：`ui-design.md` §元件樹、§資料來源、§狀態管理、§建立任務、§重新整理後的還原、§文案、§已核可例外、§待維護者確認。
- 裁定：`clarification.md` Q1–Q14、P1–P7。

現況的限制：

- `backend/app/modules/task/` 沒有任何寫入任務的程式；`task` 表只落地第一批九欄，`tests/factories/tasks.py` 是唯一建任務的地方（system-design T5）。
- `schemas.py` 379 計數行、`repository.py` 297 計數行，B11 的 400 上限讓兩者必須改成套件（system-design 技術決定 8）；這個搬移排在任何加欄位的 task 之前。
- 前端 `task-new-draft-store.ts`（約 295 計數行）與 `draft-transitions.ts`（約 240 計數行）已接近 `code-size-limits` 的 300 上限，第三、四步與建立狀態不能再往這兩個檔加（D4）。
- e2e 的 `e2e/shared/task_db.py` 的 `_add_one` 與後端 factory 一樣直接寫 `Task(...)`，第二批欄位變成 `NOT NULL` 後也要一起改（D10）。
- 新增任務保留的內容只在記憶體的 `task-new-draft-store.ts`，由 `AppRoot` 在頁籤清單沒有 `taskNew` 時呼叫 `clearTaskNewDraft()` 清掉（`frontend-routes.mdx` §頁面與功能元件 `AppRoot` 列）；資料集是 `File` 與 Worker 讀出的有界彙總。
- 公開入口 `frontend/nginx.conf` 的 `/api/v1/` 沒有設 `client_max_body_size`，沿用 Nginx 預設 1 MiB；只有 `/api/v1/current-profile-avatar` 放寬到 6 MiB。`createTask` 的請求上限約 402 MiB（system-design §部署注意）；照現況，帶 1 MiB 以上附件的建立在部署環境會被 Nginx 擋下，見 D8。
- 規格 03-02 S178、S185 的 When 與 §離開這一頁與重新整理 第 1 條，要等 #1079 合併後才以 `spec-writing` 依 Q3、Q4 改寫；本 change 的 spec delta 已照裁定寫。

## Goals / Non-Goals

**Goals:**

- 建立任務是一個請求、一個交易：任何一步失敗，資料庫與附件一起回到原狀；24 小時內同一次重送不會多建一個任務。
- 平台端與畫面用同一套規則檢查（第一步選擇、整份設定、抽樣筆數、附件），前端送出前也先驗一次。
- F5 依 Q2 還原到原本那一步（含資料集），保存只給這個瀏覽器分頁與這次登入讀，關分頁或結束登入後不留下可讀的資料集內容。
- 部署環境經 Nginx 也送得出上限內的建立請求。

**Non-Goals:**

- 任務詳情頁與讀取指引的端點（#763、#766）；本單不加任何讀取任務的端點，驗收以整合測試讀資料庫與 `listTasks` 為準（clarification Q5）。
- 資料集的匯入、分類、定版與綁定（#737，clarification Q1）。
- 抽出共用的有界 multipart 讀取或帳號核對標頭到 `app/core/`（system-design T6、T9）；`backend/app/core/` 只在 `openapi.py` 加 D11 的元件登錄掛點，其餘不動；`task-guideline` 範圍的孤兒檔回收（T2）。
- 新的共用原語或 design token；不改 `frontend/src/components/`、`frontend/src/lib/`、`features/app-shell/`（ui-design §元件樹 開頭）；`frontend/src/app/` 只在 `app-root.tsx` 加 D3 的一個呼叫（與它的測試）；`frontend/src/components/` 只改 `ui/toast.tsx` 讓說明保留換行（D12）。

## Decisions

### D1. 建立的請求、交易與重送照 system-design 與 api-contract 做

後端照 `system-design.md` §分層與類別、§交易邊界與 session、§技術決定 1–8 實作，不另做選擇：一個 multipart 請求、`(user_id, Idempotency-Key)` 的重送紀錄先查再檢查、`201`／`200`／`409` 的分流、附件先在共用儲存定稿再 commit、commit 結果不明時只回復資料庫。帳號核對照 §權限檢查點 第 4 段，錯誤碼另立 `TASK_CREATE_ACCOUNT_MISMATCH`（api-contract §錯誤）。判定順序固定為 `401` → `403 PERMISSION_DENIED` → `403 TASK_CREATE_ACCOUNT_MISMATCH` → `422`（標頭）→ 讀 multipart：帳號核對做成緊接在 `require_permission(task.create)` 之後的依賴，`Idempotency-Key` 不宣告成 `Header` 參數，在 handler 裡解析，所以缺 key 的請求也先過帳號核對；3.5 以「帳號不符而且缺 key 回 `403 TASK_CREATE_ACCOUNT_MISMATCH`」鎖住這個順序。

測試替身：`TaskCreateService` 經依賴工廠 `get_task_create_service` 注入，整合測試以 `app.dependency_overrides` 換掉 `UploadStorage`（讓第 n 個 `stage` 失敗）與 `now`（S202 的 24 小時又 1 秒），以及在 repository 的 `add_task` 裡丟錯（S206），不在正式程式加測試用的開關。並發重送（「同時送出兩次同一次建立只建一個」）在 PostgreSQL 以兩個連線各開交易、先後 commit 驗唯一鍵；SQLite 只有一個寫入者，驗的是後到的請求在 `busy_timeout` 內等到鎖後讀到第一筆而回 `200`。

### D2. 前端送出前的整份設定重驗沿用 #761 的 `validate-task-config.ts`

按「建立任務」時先以 `label-config/validate-task-config.ts` 檢查 store 組出的整份設定（`label-config/config-document.ts` 的 `toConfigDocument`），有問題就不送出、以第一個問題組 C1 的句子（ui-design §建立失敗與其他四種狀態「設定沒過」）。平台回 `400 TASK_CREATE_INVALID` 而 `errors` 有 `payload.config` 開頭的路徑時，以同一段文字處理（ui-design §資料來源 錯誤對照）。共用案例清單 `backend/tests/unit/task/task_config_cases.json` 已讓前後端得到同一份問題清單（task-label-config「整份設定的檢查」），本單不新增案例格式，只在建立端點的整合測試以三個代表案例確認平台端真的呼叫了它。

替代方案：只靠平台端回 `400`。沒採用：使用者要等一次上傳完成才知道設定有問題，附件大時要等很久；規格 §什麼時候才能離開第二步 補充條要的是送出前就再驗一次。

### D3. F5 還原的保存：分頁識別放 `sessionStorage`，內容與檔案放 IndexedDB（clarification Q2；ui-design §狀態管理「重新整理後還原用的保存」）

新增 `frontend/src/features/task-management/task-new/draft-persistence.ts`（非畫面的程式，F1 的功能層；ui-design 的元件樹只列畫面元件，這個檔案是 store 的旁支）：

- **分頁識別**：第一次需要保存時產生隨機 UUID，存在 `sessionStorage` 的 `labelSuite.taskNew.tabId`。`sessionStorage` 重新整理後還在、關分頁就沒有、另開分頁沒有，剛好是「只給這個分頁」。
- **內容**：IndexedDB 資料庫 `label-suite-task-new` 的一個 object store，以分頁識別為鍵存一筆 `{ ownerAccountId, savedAt, draft, files }`：`draft` 是 store 的可序列化部分（任務名稱、三組選擇、欄位用途、清單標題、對話串、目前步驟、第二步設定與設定內容區草稿、帶入的彙總、第三步原字串與「手改過」、資料隔離、兩組說明、強制顯示、重送識別、預期帳號；不含送出中狀態與最後一次錯誤），`files` 是資料集檔案與兩組附件的 `File`（IndexedDB 能直接存 `Blob`，`sessionStorage` 只能存字串而且約 5 MB，存不下 200 MB 的資料集）。
- **寫入時機**：store 變動後 300 ms 去抖動寫一次 `draft`；`File` 只在加入或移除時寫。寫入是非同步的，F5 前最後 300 ms 的改動可能沒存到，這是可接受的落差（見風險）。
- **讀回**：`TaskNewPage` 掛載時，頁籤層的清單裡有 `taskNew` 頁籤（F5 時頁籤層已從自己的 `sessionStorage` 還原）而且有分頁識別，就讀那一筆；`ownerAccountId` 不等於目前登入的帳號就刪掉並從空白開始（Q6、spec「換了帳號後重新整理從空白開始」）。讀回後由 Worker 重新讀資料集 `File` 重建欄位預覽與第一步的條件，帶入的彙總用保存的、不重跑（ui-design §重新整理後的還原）。
- **存不下**：寫 `files` 時 `QuotaExceededError` 或其他寫入失敗，就把那一類記成「沒存下」（資料集、標記員附件、審核員附件分開記），其餘照存；讀回時依此顯示 `DatasetRestoreNotice` 或那一組的 `AttachmentRestoreNotice`（ui-design E11、C3）。整筆讀不回就從空白的第一步開始、不顯示訊息。
- **清除**：`clearTaskNewDraft()`（確認離開、頁籤被關、淘汰、全部關閉、登入狀態結束都經過它）與建立成功時，刪掉這個分頁的那一筆並移除 `sessionStorage` 的分頁識別。**整頁載入後第一次讀到登入的帳號**（沒有上一個值，例如換帳號後在別的頁面重新整理）**與登入的帳號換了**（另一個分頁換帳號後，這個分頁的登入狀態快取讀到不同的帳號 ID）時，`AppRoot` 在既有的登入狀態訂閱裡呼叫 `features/task-management` 新匯出的 `purgeTaskNewSavedDrafts(currentAccountId)`，刪掉擁有者不是目前帳號的保存；只刪保存、不清記憶體裡的內容，原分頁按「建立任務」時仍照 Q6 由平台擋下並說明，重新整理後才從空白開始。這是本單唯一動到 `frontend/src/app/` 的程式（`app-root.tsx` 多一個呼叫），理由是殘留的保存可能含答案（Hard Rule 6），而登入狀態的訂閱只在 `AppRoot`。關掉瀏覽器分頁不會觸發任何程式，所以**每次開新增任務時另做一次孤兒清除**：以 `BroadcastChannel("label-suite-task-new")` 問其他分頁「誰還在」，300 ms 內沒有分頁認領的紀錄、以及 `ownerAccountId` 不是目前帳號的紀錄一律刪掉；登入狀態結束時整個資料庫刪掉。

- **測試**：前端單元測試跑在 jsdom，沒有 IndexedDB；`draft-persistence.ts` 對外只依賴一個小介面（`open`、`get`、`put`、`delete`、`list`、`deleteDatabase`）與一個 `BroadcastChannel` 工廠，單元測試注入記憶體版本，不新增 `fake-indexeddb` 之類的套件。真的 IndexedDB、`sessionStorage` 與 F5 由 E2E 在真瀏覽器驗。

替代方案一：整份內容存 `sessionStorage`。沒採用：存不下資料集與附件，也不能存 `File`。替代方案二：伺服器端草稿。沒採用：Q2 已裁定存在瀏覽器；平台端收下未分類的資料集正是 Q1 要避免的。替代方案三：用 `beforeunload` 判斷關分頁就刪。沒採用：瀏覽器在 `beforeunload` 分不出 F5 與關分頁，會把 F5 要用的保存刪掉。

既有 spec「頁籤保存的內容不含作答或答案」（workspace-tabs）不受影響：頁籤層的保存欄位不變，新增任務的內容存在另一個地方。

### D4. 新的狀態分成三個 store 檔，原 store 只負責彙總與清除

`task-new-draft-store.ts` 與 `draft-transitions.ts` 都接近 300 計數行，第三、四步與建立狀態放在新檔，沿用 #761 已有的分檔方式（`task-new-step-two-store.ts`、`task-new-preview-store.ts`）：

| 檔案                                               | 放什麼                                                       |
| :------------------------------------------------- | :----------------------------------------------------------- |
| `task-new/startup/task-new-startup-store.ts`       | 第三步的原字串、「手改過」、資料隔離；進第三步時的重算（D6） |
| `task-new/guidelines/task-new-guidelines-store.ts` | 兩組說明、兩組附件清單（`File` 與類型）、強制顯示            |
| `task-new/create/create-attempt-store.ts`          | 下方的 `createAttempt`                                       |

`task-new-draft-store.ts` 只多兩件事：`getTaskNewDraft()` 的快照與「和空白的第一步不一樣」把三個新 store 一起算進去，`clearTaskNewDraft()` 依序清三個新 store 與 D3 的保存。`draft-transitions.ts` 不加內容；第三步的重算由 `task-new-startup-store.ts` 在進第三步時讀第一步的總筆數與已選大分類自己做。

`create/create-attempt-store.ts` 存 `createAttempt: { key: string | null, expectedAccountId: string | null, phase: "idle" | "submitting" | "succeeded", lastError: CreateTaskErrorKind | null, createdTaskId: string | null }`。`expectedAccountId` 在新增任務第一次掛載時從既有的登入狀態快取（`features/auth` 的 `useCachedSessionState`，同 `AppRoot`）取帳號 ID；`key` 在第一次按「建立任務」時以 `crypto.randomUUID()` 產生，收到 `409` 後設回 `null`、下一次按才產生新的（Q11）。`phase` 與 `createdTaskId` 讓送出中切走、切回後仍按不下去或才前往任務詳情（ui-design §狀態管理、Q14 U3）。`key` 與 `expectedAccountId` 進 D3 的保存，`phase` 不進（重新整理後一律是閒置）。

### D5. 建立的 mutation 與成功後的導覽

新增 `frontend/src/features/task-management/task-new/create/use-create-task.ts`：包 Orval 產生的 `useCreateTask`，組 `FormData`（`payload` 是 `JSON.stringify(TaskCreateFields)`，附件依組別與加入順序附上），帶 `Idempotency-Key` 與 `X-Expected-Account-Id`；依 `code` 分成成功、`accountMismatch`、`permissionDenied`、`conflict`、`configInvalid`、`failed` 六種（ui-design §資料來源 錯誤對照），不看 `message`。成功後以 `getListTasksQueryKey()` 前綴失效任務列表（api-contract §預期的前端型別異動）。

組 `TaskCreateFields` 的純函式放 `create/create-task-payload.ts`：`config` 是 `toConfigDocument` 的結果，`fieldRoles` 是目前資料列來源的欄位用途（含 `unused`），`datasetRecordCount` 是第一步讀到的總筆數；**不碰任何一筆紀錄的值**，Hard Rule 6 的負向測試鎖在這個函式與 E2E 兩層。

成功導覽在頁面層（`pages/task-management-task-new/task-new-page.tsx`）做：發成功通知 → `clearTaskNewDraft()`（連帶清 D3 的保存）→ 移除新增任務頁籤 → `navigate(taskDetailHref(taskId))`（push，Q5）。#763 合併前那個網址經「其他路徑」以取代的方式回到 `/`。建立成功後按瀏覽器上一頁照規格 07-02 的工作頁籤規則處理，新增任務不另設例外（規格 03-02 Q31，維護者 2026-12-16）；S210 驗的是成功後再點「新增任務」停在空白的第一步，靠的是 `clearTaskNewDraft()` 已清掉記憶體與保存。

### D6. 第三步的預填與檢查是純函式

新增 `task-new/startup/startup-rules.ts`：`prefillSampling(total, ratios)` 回 `Math.round(total × max(ratios))`；`checkSampling(raw, total)` 回 `ok`、`blank`、`belowOne`、`notLess` 之一，原字串以 `/^-?\d+$/` 判斷是不是整數（`2.5`、`1e2`、空白都算 `blank`）。重算規則（Q10）放 `startup/task-new-startup-store.ts`（D4）：進第三步時若「手改過」是否，就以目前的總筆數與已選大分類重算；使用者改過欄位就設「手改過」。比例只讀建立選項的 `dryRunSampleRatio`（Hard Rule 5）。

### D7. 附件逐檔檢查與說明字數是純函式

新增 `task-new/guidelines/attachment-rules.ts`：`admitAttachments(existing, incoming, limits)` 依序回 `{ accepted, rejected: [{ name, reason: "format" | "size" | "count" }] }`；副檔名不分大小寫、0 位元組算 `format`（Q12、P5），組滿 `guidelineAttachmentsMaxCount` 之後的都是 `count`。只看副檔名與大小，不讀檔頭：檔頭不符由平台端擋（api-contract §附件「內容」列），畫面的通知已經是第一道。說明字數以 code point 計（`[...text].length`），與平台端一致。

### D8. 公開入口為建立任務放寬請求大小

`frontend/nginx.conf` 的 `location /api/v1/` 裡加 `location = /api/v1/tasks`：`client_max_body_size 410m`（大於後端的 402 MiB 總量上限加 multipart 邊界，讓超過上限的請求由後端回 `413 TASK_CREATE_REQUEST_TOO_LARGE` 的 envelope，而不是 Nginx 自己的 HTML 413）、`proxy_request_buffering off`（不在 Nginx 容器落一份 400 MB 的暫存，後端本來就以有界串流讀）、`client_body_timeout 300s` 與 `proxy_read_timeout 300s`（慢的上傳與大附件的寫入）。照 avatar 那一段的寫法繼承 `/api/v1/` 的轉送與安全標頭；`scripts/check-security-headers.sh` 的既有斷言照常通過。`GET /api/v1/tasks`（`listTasks`）也落在這一段，只有請求大小與逾時不同，不影響它。

驗證：`e2e/public-entry/task-create-upload.spec.ts` 照 `profile-avatar.spec.ts` 經公開入口送一個帶 2 MiB 附件的建立請求，回 `201`、讀回的附件大小相符；不在 CI 送 400 MB。部署文件 `docs/development/architecture.mdx` §部署與維運 加一列「請求大小」寫明這個上限與前面若有邊緣代理（Cloudflare 免費方案單一請求 100 MB）要配合（system-design §部署注意、clarification Q12）。

替代方案：只寫部署文件、不改 `nginx.conf`。沒採用：本 repo 出貨的就是那一層反向代理，不改的話 1 MiB 以上的附件在部署環境一定失敗。

### D9. 測試分層與驗收 ID

依 testing-agent-rules T1：後端 unit 放 `backend/tests/unit/task/`，integration 放 `backend/tests/integration/task/`；前端測試與原始碼同目錄，經真 router 的頁面測試放 `frontend/src/app/`；E2E 放 `e2e/task-management/`，經公開入口的放 `e2e/public-entry/`。完整驗證某條驗收標準 Then 的測試標題帶 `[03-02-S<n>]`；S188、S199、S200、S203 只驗本單那一半，測試照樣帶 ID，`scenario-ledger.json` 各加一筆 `status: "partial"`（clarification §移出本次的驗收標準）。S63、S64、S66、S67、S69 已有 #759 的測試，本單在 E2E 走到第三、四步後再跑一次同樣的斷言，測試帶 ID 時依兩層都完整驗的情形在 ledger 加 `owner`。

### D11. 讓 multipart 端點的請求模型出現在 OpenAPI 元件裡（主 session 2026-12-16 裁定在本單做）

**為什麼**：api-contract §預期的 openapi.json 要求 `TaskCreateFields`、`TaskThreadFields` 以元件登錄，前端才拿得到 Orval 產生的型別；但 `createTask` 自己讀 multipart、不宣告 `Body`／`Form` 參數（授權要在讀 body 之前，system-design §權限檢查點），FastAPI 不會從路由收集這兩個模型，`openapi_extra` 只能寫 `$ref`、不會登錄被參照的元件。

**掛點的形狀**：`backend/app/core/openapi.py` 加一個通用、與任務無關的函式 `register_component_models(app, models: Sequence[type[BaseModel]])`，把模型記在 `app.state` 的清單上；`install_openapi` 產生文件時，在 `rename_generic_components` 之前把每個模型以 `model_json_schema(by_alias=True, mode="validation", ref_template="#/components/schemas/{model}")` 併進 `components.schemas`，巢狀的 `$defs`（例如 `TaskThreadFields`、`FieldRole`）一起提到 `components`。同名而內容不同時丟 `ComponentNameCollisionError`，內容相同就略過；沒有登錄任何模型時文件與現在逐位元組相同。哪些模型要登錄由模組宣告：`backend/app/modules/task/router.py` 匯出 `OPENAPI_COMPONENT_MODELS = (TaskCreateFields, TaskThreadFields)`，組裝點 `backend/app/main.py` 掛 task 路由時呼叫 `register_component_models`。`openapi_extra` 的 `payload` 段改以 `$ref` 指向 `TaskCreateFields`。

**動到共用層**：這是本單唯一動到 `backend/app/core/` 的地方，與 D3 在 `frontend/src/app/app-root.tsx` 的一個呼叫、D12 的 `frontend/src/components/ui/toast.tsx` 並列為本單三個共用層例外；它不改任何既有端點的文件內容。

替代方案：在 `openapi_extra` 手寫兩個模型的 JSON Schema。沒採用：兩份手寫 schema 會與 `RequestModel` 的實際驗證漂移，api-agent-rules 要求契約由程式產生。另一個替代：在 router 宣告一個不使用的 `Body` 參數讓 FastAPI 收集模型。沒採用：FastAPI 會在依賴之前讀 body，破壞「授權在讀 body 之前」。

### D12. 共用 Toast 的說明保留換行（維護者 2026-12-16 裁定在本單做）

附件被擋下的通知要每個檔案一行（ui-design §第四步「加入附件」、Q14 U5），但 `frontend/src/components/ui/toast.tsx` 把說明放在一般的文字節點裡，`\n` 被瀏覽器摺成空白。改法是說明那一個節點加 `white-space: pre-line`（Tailwind `whitespace-pre-line`），只有這一個樣式：單行說明的外觀、播報、停留時間與關閉行為都不變。功能層把被擋下的檔案以 `\n` 接成一個字串交給 `notify`，不在功能層自造多行通知。

替代方案：在附件流程自己畫一個多行的錯誤區塊。沒採用：規格與 ui-design 要的是 error 通知，前端不得自造 Toast（F5）；把 `description` 改收陣列會改動所有呼叫端的型別。

### D10. Migration 與回滾

直接寫 `Task(...)` 的地方有兩個：`backend/tests/factories/tasks.py` 與 `e2e/shared/task_db.py` 的 `_add_one`，與 migration 同一個 task 改，否則既有測試與任務列表的 e2e 旅程都建不出任務；`task_db.py` 開頭說明「There is no endpoint that creates a task yet」改成現況（有端點，但旅程為了指定建立者、時間與成員仍直接寫）。

一個新的 Alembic revision 接在 `62c090bfe99d` 之後，內容照 system-design §資料模型異動：`task_guideline_version`、`task` 第二批四欄與延後複合 FK、`task_creation_request`，同一個 revision。upgrade 與 downgrade 開頭都先數 `task` 的列，有列就以說明停下；PostgreSQL 以 `ALTER TABLE` 加欄與約束，SQLite 以重建空的 `task` 表寫入新形狀並重建 `ix_task_updated_at_id`。`backend/tests/integration/test_migrations.py` 加 upgrade → downgrade → upgrade 的往返與「有任務時停下」兩例，兩種資料庫都跑。

## Risks / Trade-offs

- [F5 前最後 300 ms 的改動沒存到] → 去抖動是為了不在每個按鍵都寫 IndexedDB；`pagehide` 時再同步排一次寫入，瀏覽器允許時會完成。規格要的是「還原到原本那一步」，最後一個字沒還原不影響步驟與主要內容。
- [IndexedDB 裡留著含答案的資料集] → 只存建立者自己的分頁；清除時機見 D3：關分頁留下的紀錄在下一次開新增任務或登入狀態結束時刪掉，換了帳號時由 `AppRoot` 立刻刪掉別人的保存。殘留期間它只在建立者自己的瀏覽器、同源的頁面才讀得到。
- [`backend/app/core/openapi.py` 多一個元件登錄掛點（D11）] → 通用、與任務無關，沒有登錄時文件不變，單元測試鎖住既有文件不變與同名衝突；派工時本單不與其他動到 `backend/app/core/` 的產品單並行。
- [`toast.tsx` 的說明保留換行（D12）會影響所有既有的 Toast] → 只加 `white-space: pre-line`，既有呼叫端都傳單行字串，外觀不變；`toast.test.tsx` 鎖住單行與多行兩種；派工時本單不與其他動到 `frontend/src/components/` 的產品單並行。
- [`AppRoot` 多一個呼叫讓本單動到共用層 `frontend/src/app/`] → 只加一行呼叫與它的測試，不改路由或外殼；派工時本單不與其他動到 `frontend/src/app/` 的產品單並行（`AGENTS.md` §Dispatch）。
- [瀏覽器禁止 IndexedDB（無痕模式的部分瀏覽器、使用者關掉站台資料）] → 開不了資料庫時不保存，F5 後從空白的第一步開始、不顯示錯誤，與「保存讀不回」相同；這個情況下規格第 4 條做不到，在 acceptance 記為已知限制。
- [宣告的 `datasetRecordCount` 由瀏覽器提供，平台無法核對真實資料集] → system-design T4：綁定資料集（#737）與發布試標（#768）時以真實筆數再檢查一次，由 ops 寫進那兩單的移交。
- [commit 結果不明時保留的附件可能成為孤兒] → system-design T2，記為已知限制。
- [24 小時內重送拿回已被刪除（封存）的任務 ID] → system-design T3，畫面上任務詳情的找不到屬 #763。
- [`nginx.conf` 的 `location = /api/v1/tasks` 讓 `listTasks` 也繼承較長的逾時] → `listTasks` 是快速讀取，逾時只是上限；不另拆 method 判斷，避免在 Nginx 寫條件式。
- [第二批欄位變成 `NOT NULL` 讓既有測試與 e2e 建不出任務] → system-design T5：同一個 task（1.1）改 `backend/tests/factories/tasks.py` 與 `e2e/shared/task_db.py` 的 `_add_one`，兩處都寫第 1 版指引與三個值；任務列表的 e2e 旅程照舊經 `task_db.py` 建任務。
- [規格 03-02 S178、S185 的 When 與 §離開這一頁與重新整理 第 1 條在 #1079 合併前與 spec delta 不同] → 本 change 照 clarification Q3、Q4 實作與驗收；規格回寫由主 session 在 #1079 合併後以 `spec-writing` 做（tasks Workflow follow-up）。

## Migration Plan

1. 部署新版本時，`migrate` 一次性容器跑新的 revision。上線前 `task` 表沒有任何列（沒有建立任務的端點），upgrade 直接成功；若某個環境有人手動寫過任務，upgrade 以說明停下，由部署者決定刪掉那些列或留在舊版本。
2. 前端與 Nginx 隨同一個 image 一起換：`frontend/nginx.conf` 的新 location 在新 image 生效；部署前面有邊緣代理時依 `architecture.mdx` §部署與維運 新增的那一列調整它的請求上限。
3. 回滾：
   - 還沒有人建立任務時，`alembic downgrade 62c090bfe99d` 移除兩張表與四欄，再換回舊 image。
   - 已經有任務時 downgrade 會停下，不默默丟掉任務、指引與重送紀錄；要回滾只能換回舊 image、保留新的 schema（舊程式不讀新欄位，`task` 的新欄位有 `NOT NULL` 但舊程式不寫任務，不會撞到），或由部署者先匯出再刪任務。
   - 瀏覽器端的 IndexedDB 資料庫 `label-suite-task-new` 在舊版本沒有程式讀，舊版本也不刪它；回滾後下一次升級時 D3 的孤兒清除會處理。
