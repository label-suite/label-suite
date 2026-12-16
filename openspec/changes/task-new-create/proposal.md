# Proposal

## Why

#759、#760、#761 交付了新增任務的第一、二步，但第三步只是骨架、第四步不存在，平台也沒有任何寫入任務的路徑：正式環境到現在仍建立不了任務。#761 新增的整份設定檢查沒有呼叫端，F5 與關閉瀏覽器分頁的處理也從 #759 移交過來。之後的任務詳情（#763、#764、#766）、推進試標（#768）與標記工作區（04-02）都要讀建立時寫下的專案負責人、設定版本、抽樣設定、指引與「強制顯示」，所以要先有建立任務這一步（PRD §跨模組流程「任務從建立到匯出」起點、§共用狀態機「草稿」）。

本單（#762）是 #753 依 Size gate 從 #731 拆出的第四份，驗收第 61–69、175–178、185–213 列共 42 條（≤ 75）。blocked-by #761 已關閉，Ready gate 對照紀錄由維護者 2026-12-16 確認。

需求依據（依 `openspec/config.yaml` 的需求依據順序）：

- PRD `docs/specs/00-prd.mdx`：§使用者角色 專案負責人；§權限矩陣「03 新增任務」（平台成員、系統管理員都是 `C`）與下方「標記員能接觸到的任何地方都看不到標準答案」；§不是角色的讀取對象；§跨模組流程「任務從建立到匯出」起點；§共用狀態機「草稿」列
- 規格 03-02 `docs/specs/03-task-management/02-task-new.mdx`（已定案）：
  - §使用角色；§業務流程「設定啟動條件」（主流程、A1、A2）、「建立任務」（主流程、A1、A2、E1）、「中途離開或重新整理」（E1 與關閉瀏覽器分頁的觸發）
  - §規格 › 四個步驟 第 4 條與補充條「按建立任務之前不寫入」；啟動設定 第 1–9 條與補充條；標記說明 第 1–8 條與補充條；建立任務 第 1–8 條與補充條；什麼時候才能離開第二步 補充條「送出前所有輸出類型的設定再驗一次」；深色模式與動畫 第 1、2 條；離開這一頁與重新整理 第 1–8 條與補充條
  - §資料欄位 第三、四步 7 列；§卡控機制 第三步起 13 列；§邊界情況 第三步起 9 列
  - §驗收標準 03-02-S61–S69、S175–S178、S185–S213
  - §已確認決議 Q17、Q19、Q20、Q21、Q23
- 規格 03-03 `docs/specs/03-task-management/03-task-detail.mdx` §標記說明 第 1–12 條、§抽樣設定 第 14–18 條、§資料隔離 第 1–12 條（建立後看到的同一份設定、指引版本、關掉隔離的確認）
- 規格 05-03 `docs/specs/05-dataset/03-ingestion-lineage.mdx` §業務流程「匯入到定版」、§匯入前要把欄位分成可公開與受保護 第 1–11 條、§匯入前的預覽只屬於匯入前、§已確認決議 Q2
- 規格 07-02 `docs/specs/07-shared/02-workspace-tabs.mdx` §開啟頁籤與去重、§未儲存保護 第 4–6 條、§已確認決議 Q7、Q17
- 術語表 `docs/specs/glossary.mdx`：資料隔離、試標、正式標記、指引版本、專案負責人
- `AGENTS.md` Hard Rule 5、6、9 與 §Project Board and Dispatch 的凍結頁名單（`task-new.html`）
- #762 本文（§功能範圍、§從 #759 移交、§從 #761 移交）；#762 Ready gate 對照紀錄（維護者 2026-12-16：落差 1–8 照規格、凍結頁不改、文案與 S178／S185 矛盾交 clarification、分類步驟移 #737、任務詳情部分交 clarification）
- `openspec/changes/archive/2026-12-12-task-new-basics/clarification.md` Q12、Q13、決議 5、9、10；`openspec/changes/archive/2026-12-15-task-new-preview-advanced/` design D5 與 tasks 移交清單
- 規劃產出：`system-analysis.md`、`system-design.md`、`api-contract.md`、`ui-design.md`（e7b4be69）

## What Changes

> 標 **〔待 clarification〕** 的項目照 sa 或 sd、ui-ux 的建議答案先寫，關卡改答案時 specs、design、tasks 依決議寫，必要時本份回修。編號：sa 待決 #1–#13、ui-design U1–U10、system-design T1–T8、api-contract A1。

- **第三步「啟動設定」**取代 #759 留下的第三步骨架（規格 03-02 §啟動設定；ui-design §第三步；S175–S178、S185–S187）
  - 開頭提示成員要在建立後再邀請；「每回合抽樣筆數」只有一個欄位，沒有百分比與進度條。
  - 預填 = 四捨五入（資料集實際總筆數 × 已選大分類中最高的試標比例）；比例由建立選項提供，不寫在前端（Hard Rule 5；Ready gate 落差 1、2）。回第一步改了資料集或大分類之後怎麼重算〔待 clarification #8〕。
  - 筆數至少 1、小於總筆數；「下一步」不能點、原因即時顯示在欄位下方與頁首〔待 clarification #4：規格第 9 條與 S178、S185 矛盾〕，提示與錯誤文字〔待 clarification #6〕。
  - 「資料隔離」開關預設開；第三步關掉時不另跳確認、不另寫紀錄〔待 clarification #7〕，英文說明〔待 clarification #5，Ready gate 落差 9〕。
- **第四步「標記說明」**（規格 03-02 §標記說明；ui-design §第四步；S189–S198）
  - 選填提示；標記員、審核員兩組各自的說明欄位與附件清單，可多檔、逐檔移除；進第四步時兩個清單都是空的（落差 3）。
  - 附件只收 PDF、PNG、JPG、JPEG、WebP、Markdown：逐檔判斷，被擋下的檔案指名，同一批其他檔案照常加入（落差 5）；類型標記跟著介面語言（落差 6）。附件大小、每組個數與說明字數上限〔待 clarification #12，T1〕，提示形式〔U5〕。
  - 「開始標記前強制顯示」預設關；操作列的「下一步」換成「建立任務」，不因沒填而不能點。
- **建立任務**：新端點 `POST /api/v1/tasks`（`createTask`，multipart，`Idempotency-Key` 標頭）（規格 03-02 §建立任務；system-design §這一單要後端做什麼；api-contract §createTask；S188、S199–S210）
  - 每個請求（含重送）都重看呼叫者系統角色的 `task.create` 那一格，在讀 body 之前判定；被收回時回 `403 PERMISSION_DENIED`、不回任務（S201）。
  - 建立前在平台端再驗一次：第一步的選擇、#761 的整份設定檢查（標籤樹、無法判定、項目對名稱、實體來源記錄）、抽樣筆數、說明與附件；不通過回 `400 TASK_CREATE_INVALID`，逐項帶欄位路徑與規則代碼，不回送來的值或檔名。畫面在送出前也先用同一套檢查，沒過時的呈現見〔U6〕。
  - 一個動作完成四件事：建立者成為生效中的專案負責人、第二步設定存成第 1 版設定、抽樣筆數與資料隔離、兩組說明與附件存成第 1 版指引（兩組都空也建第 1 版〔待 clarification #13〕）；任務狀態是「草稿」。任何一步失敗，資料庫與這一批附件一起回到原狀（S206）。
  - 24 小時內同一人以同一個 `Idempotency-Key` 重送：內容相同回 `200` 與原本那一個任務；內容不同回 `409 TASK_CREATE_CONFLICT`、不帶原本任務的 ID；超過 24 小時當成新的建立。「同一次建立」從畫面上怎麼算〔待 clarification #11〕。
  - 建立請求不帶資料集內容，只帶宣告的總筆數與第一步的選擇〔待 clarification #1：PRD「建立任務並上傳資料集」與 03-02、05-03 的矛盾 M3〕；總筆數由瀏覽器宣告、平台無法核對真實資料集〔T4〕。
  - 另一個瀏覽器分頁換了帳號登入後，原分頁送出會以新帳號建立；要不要比照個人設定帶 `X-Expected-Account-Id`〔待 clarification A1〕。
  - 畫面：送出中「建立任務」不能再按、文字換成「建立中…」（外觀〔U1〕、其他控制項要不要鎖〔U2〕、切走再切回〔U3〕）；建立失敗、重送衝突、權限被收回三種狀態留在第四步、內容不動，在操作列上方說明（落差 4；位置與文字〔待 clarification #10〕）；成功後清掉暫存、移除新增任務頁籤並前往任務詳情（頁籤位置〔U9〕、#763 合併前實際落點〔U10〕、驗到哪裡〔待 clarification #9〕）。
- **建立選項多四個欄位**（api-contract §getTaskCreationOptions；純新增，不是 BREAKING）：`categories[].dryRunSampleRatio`（分類 0.12、回歸 0.15、序列 0.15、生成 0.18，啟動時驗證大於 0、小於 1）、`limits.guidelineTextMaxLength`、`limits.guidelineAttachmentsMaxCount`、`limits.guidelineAttachmentMaxBytes`（數值〔待 clarification #12〕）。
- **離開這一頁與重新整理**（規格 03-02 §離開這一頁與重新整理；S63、S64、S66–S69）
  - 在走得完四步之後重驗 #759 已做好的取消、關閉工作頁籤確認與切頁籤保留（S63、S64、S66、S67、S69）。S61、S62、S65 已由 #759 驗收，不重驗。
  - 新做：改過東西時按 F5 或關閉瀏覽器分頁，由瀏覽器原生提示先問〔待 clarification #3：規格第 1 條寫要顯示本頁的「離開此頁面？」，M4〕。
  - 新做：F5 後停在原本那一步並回填所有已填內容、字數計數正確（S68；落差 7）。內容存在這個瀏覽器分頁、這次登入，確認離開、關掉頁籤、建立成功、登入狀態結束時清掉〔待 clarification #2：與既有 Requirement「新增任務的內容只在記憶體並在離開時清掉」衝突，M2〕；資料集或附件存不下時怎麼辦〔U7〕。
- **深色模式、減少動畫與手機**（規格 03-02 §深色模式與動畫；S211–S213）：四步在深色下看得清楚；要求減少動畫時換步與頁首說明不平滑捲動、開關不滑動（落差 8）；手機 390 寬能走完四步並建立或取消。
- **Ready gate 落差 1–8 以規格為準**，由 ui-design 登記為已核可例外 E1–E8；`task-new.html` 是凍結頁，不改、不開原型同步單。按鈕變體與原型「近似」的項目〔U4、U8〕由主 session 決定是否登記。
- **資料表**：`task` 落地第二批四欄（`current_guideline_version_id`、`sampling_value`、`isolation_enabled`、`force_guideline`），新增 `task_guideline_version`（字典已有）與 `task_creation_request`（重送紀錄）；字典把 `task.dataset_version_id` 改成可空〔待 clarification #1〕。一個新的 Alembic revision，upgrade 與 downgrade 都只在 `task` 沒有任何列時執行（system-design §資料模型異動）。
- **沒有 API 的 BREAKING**：只新增端點與回應欄位，既有端點的路徑、欄位與錯誤不變。既有 Requirement 的修改見下方 Capabilities；其中「只在記憶體」放寬為可存在這個瀏覽器分頁〔待 clarification #2〕是行為契約的改變，不是介面破壞。

### 範圍外

- 05-03 的「欄位可公開／受保護」分類步驟與資料集的匯入、定版、綁定：維護者 2026-12-16 裁定移 #737；#737 要補「既有草稿任務怎麼補上資料集」〔隨待決 #1〕。
- 任務詳情頁本身（#763）與成員、標記說明、抽樣設定分頁（#766）：S188、S199、S200、S203 要在任務詳情畫面上查看的那一半〔待 clarification #9〕；本單不加任務詳情的讀取端點。
- 標記員第一次進入標記介面看到說明視窗（規格 04-02）：本單只保存「強制顯示」的值。
- 讀取指引的端點：之後對標記員只能回標記員那一組（字典 §`task_guideline_version`），由讀取端點的 change 照做。
- `task-guideline` 範圍附件的孤兒回收（T2）、有界 multipart 讀取抽到 `app/core/`（T6）、圖片內嵌顯示前的容器驗證（T7）。
- 改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`；若 clarification 決定以 `spec-writing` 改規格（#3、#4 的建議），那是另一步，不在本單的實作內。

## Capabilities

### New Capabilities

（無）本單的行為都屬既有的 `task-creation`：它的概述是「依序往下走到建立任務」，第三、四步、建立任務與離開時的處理都在同一個精靈裡，#759 建立它時也把第三步骨架與離開確認寫在它底下。建立時寫下的指引之後由任務詳情（#766）編輯、由標記工作區讀取，要不要另立指引的 capability 由那兩單決定。

### Modified Capabilities

- `task-creation`：來源：規格 03-02 §啟動設定、§標記說明、§建立任務、§什麼時候才能離開第二步 補充條、§深色模式與動畫、§離開這一頁與重新整理、§卡控機制、§邊界情況、§已確認決議 Q17、Q19–Q21、Q23；PRD §權限矩陣「03 新增任務」、§共用狀態機「草稿」；`AGENTS.md` Hard Rule 5、6。
  - 新增：
    - 建立任務端點每次請求（含重送）依「新增任務」那一格放行（S201；`401`、`403`、`CSRF_FAILED`）
    - 建立前的規則檢查與整份設定重驗（S185、S178 的平台端、S195、S196 的平台端、#761 移交；`400`、`422`、`413`）
    - 一次完成四件事、建立者成為專案負責人、任務是草稿（S188、S189–S192、S199、S200、S204 的平台端）
    - 建立中途失敗整件回到原狀（S206；`500`）
    - 24 小時內重送拿回原本那一個、內容不同回報衝突、過期當成新的建立（S202、S208、S209；`200`、`409`）
    - 建立的請求與回應碰不到答案：不帶資料集內容〔#1〕、回應只有 `taskId`、錯誤不回值與檔名、兩組指引分開存
    - 第三步啟動設定（S175–S178、S185–S187；#4、#6、#7、#8）
    - 第四步標記說明與附件（S189–S198；#10、#12）
    - 送出中、建立成功與前往任務詳情（S203、S205、S210；#9、U1–U3、U9、U10）
    - 建立失敗、重送衝突、權限被收回、設定沒過留在第四步（S201、S207、S209；#10、#11、U6）
    - F5 與關閉瀏覽器分頁的瀏覽器提示與還原（S68；#2、#3、U7）
    - 深色模式、減少動畫與手機完整操作（S211–S213）
  - 修改「建立選項的內容、語言與標頭」：`limits` 從六個變九個，大分類多 `dryRunSampleRatio`。
  - 修改「建立選項由設定提供並在啟動時驗證」：試標比例與三個指引上限來自後端設定，比例不合規則時服務起不來。
  - 換名重寫「四個步驟的操作列與第三步骨架」：第三步不再是骨架，「下一步」依筆數檢查決定；第四步的按鈕是「建立任務」（S198）。
  - 修改「第一步不送出資料集且建立選項碰不到答案」：範圍延伸到第三、四步，按「建立任務」之前不送出任何東西；既有 Scenario 提到的「第三步骨架」改寫；`createTask` 的請求不含資料集內容〔#1〕。
  - 修改「新增任務的內容只在記憶體並在離開時清掉」（sa 標出的 MODIFIED，M2）：依〔#2〕的建議放寬「只在記憶體」，可存在這個瀏覽器分頁、只給這次登入讀，清除時機沿用 #759 決議 10 並加上建立成功；既有「頁籤保存的資料不含資料集內容」「帶入結果與設定內容不進瀏覽器儲存」兩個 Scenario 要依決議改寫。若關卡改成伺服器端草稿或不還原，這一條的改法跟著變。
  - 修改「取消與關閉頁籤共用離開確認」〔#3〕：「MUST NOT 是瀏覽器原生提示」限定在點「取消」與關閉工作頁籤，關閉瀏覽器分頁與 F5 交給瀏覽器原生提示；在第三、四步重驗 S63、S64、S66、S67、S69。若 #3 改用 `spec-writing` 改規格，這一條照新規格寫。
  - 不修改「新增任務是只能開一個且會回報未儲存的工作頁籤」：能進第三步時第一步已改過東西，第三、四步的輸入不改變它的判斷結果。

不列為修改的既有 capability：

- `task-label-config`：「整份設定的檢查」已寫明「建立任務前的重驗 SHALL 對同一份設定得到同一份清單」；本單只在 `task-creation` 寫平台端怎麼呼叫與怎麼回報。
- `upload-storage`：用途政策、逐檔驗證與「已確認的業務結果決定本批檔案的保留或回復」已以規格 03-02 §標記說明 與建立失敗回到原狀為來源，本單只新增一種用途政策。
- `workspace-tabs`：成功後移除新增任務頁籤、由開啟規則開任務詳情的頁籤，都是既有行為〔U9 若選「原位替換」，要改外殼與這個 capability，屬共用層，另開單〕。
- `permission-authorization`、`role-permission-matrix`：只沿用 `require_permission(task.create)`，不新增鍵、不放寬格。
- `runtime-config`、`csrf-protection`：CORS 允許標頭多 `Idempotency-Key`，仍逐一列出；`POST /api/v1/tasks` 照常檢查 CSRF，規則不變。
- `task-list`：新任務照既有的成員資格規則出現在建立者的列表；成功後以 `getListTasksQueryKey()` 前綴失效讀取，條文不變。
- `audit-log`：不寫稽核〔#7 若改成要留隔離異動紀錄，要登錄新動作並修改這個 capability〕。
- `api-schema-export`、`frontend-api-codegen`、`frontend-i18n`、`component-gallery`、`design-token-mapping`、`appearance-mode`：只是重新匯出、產生、加語言檔字串與用既有原語和 token，規則不變。

## Impact

- **後端**：`backend/app/modules/task/` 新增 `creation_form.py`、`task_create_rules.py`、`guideline_attachments.py`、`service/task_create.py`、`service/task_create_payload.py`、`repository/creation.py`、`models/guideline_versions.py`、`models/creation_requests.py`、`schemas/task_create.py`；修改 `router.py`、`errors.py`、`models/tasks.py`、`creation_options.py`、`creation_options.json`、`service/creation.py`；`repository.py` 與 `schemas.py` 依 B11 改成套件，內容搬移不改寫。`backend/app/i18n/<locale>/messages.json` 加三個訊息鍵；`backend/app/main.py` 的 CORS 允許標頭加 `Idempotency-Key`。不動 `backend/app/core/`，沒有跨模組呼叫、Celery 工作或稽核（system-design §元件清單）。
- **資料庫**：一個 Alembic revision 接在 `62c090bfe99d` 之後，SQLite 以重建空的 `task` 表加約束；upgrade 與 downgrade 都在 `task` 有列時停下。`backend/tests/factories/tasks.py` 的 `add_task` 改成一起寫第 1 版指引與三個值（T5），`test_check_constraints_match_migrations.py` 涵蓋兩個新 CHECK。
- **API**：新增 `createTask`；`getTaskCreationOptions` 回應多四個欄位。三個新錯誤碼 `TASK_CREATE_INVALID`（`400`）、`TASK_CREATE_CONFLICT`（`409`）、`TASK_CREATE_REQUEST_TOO_LARGE`（`413`）。重新匯出 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`，重新產生 `frontend/src/api/generated/`（多 `createTask`、`useCreateTask`）。
- **前端**：`frontend/src/features/task-management/task-new/` 新增 `startup/`、`guidelines/`、`create/` 與 `step-notice.tsx`、`toggle-row.tsx`，刪除 `step-three-skeleton.tsx`；修改 `task-new-view.tsx`、`wizard-action-bar.tsx`、`step-one-blocker-banner.tsx`、`task-new-draft-store.ts`；`frontend/src/pages/task-management-task-new/` 新增 `use-task-new-before-unload.ts`、修改 `task-new-page.tsx`；`taskNew` 語言檔（`zh-TW`、`en`）。元件位置照 ui-design §元件樹；不動 `frontend/src/components/`、`frontend/src/lib/`、`frontend/src/app/`、`features/app-shell/`，不加原語與 token。
- **常駐文件**（規劃階段已先改、實作後由寫那段程式的角色校正）：`backend-modules.mdx`（system-design §常駐文件異動）、`error-codes.mdx` 與 `endpoint-authorization.mdx`（api-contract §常駐文件異動）、`frontend-routes.mdx`（ui-design §常駐文件異動）、`data-table-dictionary.mdx` 與 `database-schema.er.json`（system-design §資料模型異動）。`backend-modules.mdx` §預期的跨模組呼叫 第 2 列「03-02 建任務時上傳資料集」與本單不同（T8），〔#1〕定案後由 #737 的 sd 改寫。
- **部署**：反向代理的請求大小上限要不小於 `createTask` 的總量上限（約 400 MB，T1；數值隨〔#12〕）。
- **測試**：後端單元測試（`check_task_create`、`config_payload_of`、`request_digest`、比例與上限的載入驗證）與整合測試（授權含重送、`400`／`409`／`413`／`422`／`500`、回到原狀、24 小時與並發重送，SQLite 與 PostgreSQL 都跑）；前端單元與元件測試（預填與筆數檢查、附件逐檔判斷、送出狀態、三種失敗、還原）；e2e 走第一步到建立任務的主要旅程與 F5 還原。
- **驗收移交**：S61、S62、S65 已由 #759 驗收；S188、S199、S200、S203 要在任務詳情畫面查看的那一半，依〔#9〕的決議由 `ops` 在 `scenario-ledger.json` 標 `partial` 並移交 #763、#766。
- **依賴**：blocked-by #761 已關閉；本單 blocking #763，並為 #764、#766、#768、#737 與 04-02 提供建立時寫下的資料。

### 會影響範圍的待決問題

- **影響 Capabilities 或資料模型**：#1（資料集交不交，決定請求內容、交易邊界、`dataset_version_id` 可空與否、Hard Rule 6 結論、#737 範圍）、#2（還原存放處，決定「只在記憶體」那一條怎麼改）、#3（關閉瀏覽器分頁的提示，決定「取消與關閉頁籤共用離開確認」怎麼改）、#7（若要留隔離異動紀錄，牽動 `audit-log` 與 `app/core/audit_registry.py`）、#13（空指引不建第 1 版時 `current_guideline_version_id` 要可空）、U9（原位替換頁籤要改共用層）、A1（多一個選用標頭與授權步驟）。
- **只改 Scenario 寫法、文案或前端規則**：#4、#5、#6、#8、#9、#10、#11、#12、U1–U8、U10。
- **技術待決**：T1（總量上限與部署）、T8（`backend-modules.mdx` 規劃列）隨 #1、#12 一起定；T2、T3、T4、T5、T6、T7 已在 system-design 給出處理方式。
