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
- `clarification.md`（2026-12-16）Q1–Q14、P1–P7 與 §移出本次的驗收標準
- 規劃產出：`system-analysis.md`、`system-design.md`、`api-contract.md`、`ui-design.md`（5c056277）；做法與行為見本 change 的 `design.md` 與 `specs/task-creation/spec.md`

## What Changes

括號裡的 Q、P 指 `clarification.md` 的裁定，D 指 `design.md` 的決策。

- **第三步「啟動設定」**取代 #759 留下的第三步骨架（規格 03-02 §啟動設定；S175–S178、S185–S187）
  - 開頭提示成員要在建立後再邀請；「每回合抽樣筆數」只有一個欄位，沒有百分比與進度條。
  - 預填 = 四捨五入（資料集實際總筆數 × 已選大分類中最高的試標比例），比例由建立選項提供、不寫在前端（Hard Rule 5；Ready gate 落差 1、2）；回第一步改了資料集或大分類時，沒手改過才重算（Q10）。
  - 筆數至少 1、小於總筆數；不合格時「下一步」不能點，原因跟著輸入即時顯示在欄位下方與頁首（Q3），文字照 Q7。
  - 「資料隔離」開關預設開，關掉時不跳確認、不另寫紀錄，建立時照值保存（Q9）；英文說明照 Q7（Ready gate 落差 9）。
- **第四步「標記說明」**（規格 03-02 §標記說明；S189–S198）
  - 選填提示；標記員、審核員兩組各自的說明欄位與附件清單，可多檔、逐檔移除；進第四步時兩個清單都是空的（落差 3）；類型標記跟著介面語言（落差 6）。
  - 附件只收 `.pdf`、`.png`、`.jpg`、`.jpeg`、`.webp`、`.md`、`.markdown`，0 位元組算格式不支援；每個 20 MB、每組 10 個、每段說明 10,000 字，上限由建立選項提供（Q12、P4、P5）。逐檔判斷、指名被擋下的檔案，同一批其他檔案照常加入，一批一則不自動消失的通知（落差 5、Q8、Q14）。說明超過字數時不截斷、即時說明並停用「建立任務」。
  - 「開始標記前強制顯示」預設關；操作列的「下一步」換成「建立任務」，不因沒填而不能點。
- **建立任務**：新端點 `POST /api/v1/tasks`（`createTask`，multipart，`Idempotency-Key` 標頭）（規格 03-02 §建立任務；system-design §這一單要後端做什麼；api-contract §createTask；S188、S199–S210）
  - 每個請求（含重送）都重看呼叫者在 PRD「新增任務」那一格（`task.create`），在讀 body 之前判定；被收回時回 `403 PERMISSION_DENIED`、不回任務（S201）。
  - 帳號核對（Q6）：接受選用的 `X-Expected-Account-Id`，與目前登入的帳號不同時在讀 body 之前回 `403 TASK_CREATE_ACCOUNT_MISMATCH`；畫面在進新增任務時記下帳號、送出時帶上，被擋下時留在第四步並說明換了帳號。
  - 建立前在平台端再驗一次：第一步的選擇、#761 的整份設定檢查（標籤樹、無法判定、項目對名稱、實體來源記錄）、抽樣筆數、說明與附件；不通過回 `400 TASK_CREATE_INVALID`，逐項只帶欄位路徑與規則代碼。畫面送出前也以同一套整份設定檢查先驗一次（D2）。
  - 一個動作完成四件事：建立者成為生效中的專案負責人、第二步設定存成第 1 版設定、抽樣筆數與資料隔離、兩組說明與附件存成第 1 版指引（兩組都空也建，Q13）；任務狀態是「草稿」。任何一步失敗，資料庫與這一批附件一起回到原狀（S206）。
  - 24 小時內同一人以同一個 `Idempotency-Key` 重送：內容相同回 `200` 與原本那一個任務；內容不同回 `409 TASK_CREATE_CONFLICT`、不帶原本任務的 ID；超過 24 小時當成新的建立。畫面從第一次按「建立任務」到成功或離開這一頁算同一次，F5 還原後仍是同一次，讀過衝突說明再按才換新的識別（Q11）。
  - 建立請求不帶資料集內容，只帶宣告的總筆數與第一步的選擇；資料集的匯入、分類與定版交 #737（Q1）。總筆數由瀏覽器宣告，綁定資料集與發布試標時再以真實筆數檢查（system-design T4，移交 #737、#768）。
  - 畫面：送出中「建立任務」換成「建立中…」不能再按，「上一步」「取消」與第四步欄位鎖住，切走再切回仍在等待（Q14）；建立失敗、重送衝突、權限被收回、換了帳號、設定沒過五種狀態留在第四步、內容不動，在操作列上方說明（落差 4、Q6、Q8）；成功後清掉暫存、移除新增任務頁籤、以 push 前往任務詳情網址（Q5），按上一頁回到空白的第一步（S210）。
- **建立選項多四個欄位**（api-contract §getTaskCreationOptions；純新增，不是 BREAKING）：`categories[].dryRunSampleRatio`（分類 0.12、回歸 0.15、序列 0.15、生成 0.18，啟動時驗證大於 0、小於 1）、`limits.guidelineTextMaxLength`、`limits.guidelineAttachmentsMaxCount`、`limits.guidelineAttachmentMaxBytes`。
- **離開這一頁與重新整理**（規格 03-02 §離開這一頁與重新整理；S63、S64、S66–S69）
  - 在走得完四步之後重驗 #759 已做好的取消、關閉工作頁籤確認與切頁籤保留（S63、S64、S66、S67、S69）。S61、S62、S65 已由 #759 驗收，不重驗。
  - 點「取消」與關閉工作頁籤用本頁的「離開此頁面？」；改過東西時按 F5 或關閉瀏覽器分頁由瀏覽器原生提示先問，文字由瀏覽器決定（Q4）。
  - F5 後停在原本那一步並回填所有已填內容（含資料集）、字數計數正確（S68；落差 7）。內容只存在這個瀏覽器分頁、只給這次登入讀，確認離開、關掉頁籤、建立成功、登入狀態結束時清掉（Q2；做法見 D3）；資料集或附件存不下時其餘照常還原、停在原本那一步並說明要重選。
- **深色模式、減少動畫與手機**（規格 03-02 §深色模式與動畫；S211–S213）：四步在深色下看得清楚；要求減少動畫時換步與頁首說明不平滑捲動、開關不滑動（落差 8）；手機 390 寬能走完四步並建立或取消。
- **公開入口的請求大小**（D8；system-design §部署注意；Q12）：`frontend/nginx.conf` 目前對 `/api/v1/` 沿用 Nginx 預設的 1 MiB，帶 1 MiB 以上附件的建立在部署環境會被擋下。新增 `location = /api/v1/tasks`，請求上限 410 MiB（大於後端約 402 MiB 的總量上限，超過時由後端回 `413` 的 envelope）、不在 Nginx 暫存請求、逾時 300 秒；`docs/development/architecture.mdx` §部署與維運 記下這個上限與邊緣代理要配合。
- **Ready gate 落差 1–8 以規格為準**，由 ui-design 登記為已核可例外 E1–E8，Q2、Q3、Q6 的畫面差異登記為 E9–E11；`task-new.html` 是凍結頁，不改、不開原型同步單。主 session 代為決定的按鈕變體與補寫的文案（ui-design M1–M4、C1–C4）列在 PR「待維護者確認」，不擋合併（Q14）。
- **資料表**：`task` 落地第二批四欄（`current_guideline_version_id`、`sampling_value`、`isolation_enabled`、`force_guideline`），新增 `task_guideline_version`（字典已有）與 `task_creation_request`（重送紀錄）；字典的 `task.dataset_version_id` 是可空（Q1）。一個新的 Alembic revision，upgrade 與 downgrade 都只在 `task` 沒有任何列時執行（system-design §資料模型異動；D10）。
- **沒有 API 的 BREAKING**：只新增端點與回應欄位，既有端點的路徑、欄位與錯誤不變。行為契約上，「新增任務的內容只在記憶體」放寬為可存在這個瀏覽器分頁（Q2），見下方 Capabilities。

### 範圍外

- 05-03 的「欄位可公開／受保護」分類步驟與資料集的匯入、定版、綁定：維護者 2026-12-16 裁定移 #737，並由 #737 補上「既有草稿任務怎麼補上資料集」（Q1）。
- 任務詳情頁本身與成員、標記說明、抽樣設定分頁：S203 在任務詳情畫面上的那一半交 #763，S188、S199、S200 在任務詳情查看的那一半交 #766（Q5、clarification §移出本次的驗收標準）；本單不加任務詳情的讀取端點，驗收以整合測試讀資料庫與 `listTasks` 為準。四條在 `scenario-ledger.json` 標 `partial`。
- 發布試標（#768）：以真實筆數再檢查抽樣筆數，以及 03-03 關掉資料隔離的二次確認在發布前做（Q9、system-design T4）。
- 標記員第一次進入標記介面看到說明視窗（規格 04-02）：本單只保存「強制顯示」的值。
- 讀取指引的端點：之後對標記員只能回標記員那一組（字典 §`task_guideline_version`），由 #766 與 04-02 的 change 照做。
- `task-guideline` 範圍附件的孤兒回收（system-design T2）、有界 multipart 讀取與帳號核對標頭抽到 `app/core/`（T6、T9）、圖片內嵌顯示前的容器驗證（T7）。
- 改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/`。規格 03-02 的 S178、S185 When 與 §離開這一頁與重新整理 第 1 條依 Q3、Q4 改寫，由主 session 在 #1079 合併後以 `spec-writing` 做，不在本單的實作內。

## Capabilities

### New Capabilities

（無）本單的行為都屬既有的 `task-creation`：它的概述是「依序往下走到建立任務」，第三、四步、建立任務與離開時的處理都在同一個精靈裡。建立時寫下的指引之後由任務詳情（#766）編輯、由標記工作區讀取，要不要另立指引的 capability 由那兩單決定。

### Modified Capabilities

- `task-creation`：來源：規格 03-02 §啟動設定、§標記說明、§建立任務、§什麼時候才能離開第二步 補充條、§深色模式與動畫、§離開這一頁與重新整理、§卡控機制、§邊界情況、§已確認決議 Q17、Q19–Q21、Q23；PRD §權限矩陣「03 新增任務」、§共用狀態機「草稿」；`AGENTS.md` Hard Rule 5、6；clarification Q1–Q14。
  - ADDED（後端）：建立任務依新增任務那一格放行且每個請求重看（S201）；另一個分頁換了帳號時建立被擋下（Q6）；建立請求的形狀（`422`、`413`）；建立前在平台端再檢查一次（`400`）；建立前再驗一次整份設定（#761 移交）；建立時一次完成四件事並建出草稿（S188、S199、S200 本單那一半，S189–S192、S204）；建立中途失敗就整件事回到原狀（S206）；同一次建立的重送（S202、S208、S209）；建立的請求與回應碰不到答案（Hard Rule 6 負向）。
  - ADDED（畫面）：第三步的提示與抽樣筆數欄位（S175、S186）；抽樣筆數依大分類預填（S176、S177、Q10）；抽樣筆數沒過時下一步不能點（S178、S185、Q3）；資料隔離開關（S187、Q9）；第四步的兩組說明與附件（S193、S194、S197）；附件逐檔檢查（S195、S196、Q12）；說明字數上限；送出中不能重複送出（S205）；建立成功後前往任務詳情並清掉暫存（S203 本單那一半、S210）；建立沒有成功時留在第四步（S207）；同一次建立帶同一個識別（Q11）；按 F5 或關閉瀏覽器分頁時由瀏覽器先問（Q4）；重新整理後還原到原本那一步（S68、Q2）；深色模式、減少動畫與手機（S211–S213）。
  - REMOVED 加 ADDED（既有 Scenario 在裁定後不再成立，MODIFIED 不能丟掉它們，所以移除舊條、以新名稱重寫）：
    - 「四個步驟的操作列與第三步骨架」改為「四個步驟的操作列」：骨架的兩個 Scenario 改寫成第三步的版本，加上第四步的「建立任務」（S198）。
    - 「新增任務的內容只在記憶體並在離開時清掉」改為「新增任務的內容只存在這個瀏覽器分頁並在離開時清掉」（Q2）：網址與頁籤層仍不帶內容，保存只給這個分頁與這次登入讀，清除時機加上建立成功；「帶入結果與設定內容不進瀏覽器儲存」不再成立。
    - 「第二步的設定在換步與切換頁籤時保留」改為「第二步的設定在換步、切換頁籤與重新整理時保留」（Q2）：「第二步的設定與試標不進瀏覽器儲存」改寫成只鎖預覽上的試標。
  - MODIFIED：
    - 「建立選項的內容、語言與標頭」：`limits` 從六個變九個，大分類多 `dryRunSampleRatio`。
    - 「建立選項由設定提供並在啟動時驗證」：試標比例與三個指引上限來自後端設定，比例不合規則時服務起不來。
    - 「第一步不送出資料集且建立選項碰不到答案」：範圍延伸到第三、四步，按「建立任務」之前不送出任何東西，建立請求不含資料集的紀錄（Q1）。
    - 「取消與關閉頁籤共用離開確認」（Q4）：「MUST NOT 是瀏覽器原生提示」限定在點「取消」與關閉工作頁籤，F5 與關閉瀏覽器分頁交給瀏覽器；加上第三、四步的 Scenario。
  - 不修改「新增任務是只能開一個且會回報未儲存的工作頁籤」：能進第三步時第一步已改過東西，第三、四步的輸入不改變它的判斷結果。

不列為修改的既有 capability：

- `task-label-config`：「整份設定的檢查」已寫明建立任務前的重驗 SHALL 得到同一份清單；本單只在 `task-creation` 寫平台端怎麼呼叫與怎麼回報。
- `upload-storage`：用途政策、逐檔驗證與「已確認的業務結果決定本批檔案的保留或回復」已以規格 03-02 §標記說明 與建立失敗回到原狀為來源，本單只新增一種用途政策。
- `workspace-tabs`：頁籤層保存的欄位不變；成功後移除新增任務頁籤、由開啟規則開任務詳情的頁籤是既有行為（Q14 U9，不改外殼）。
- `permission-authorization`、`role-permission-matrix`：只沿用 `require_permission(task.create)`，不新增鍵、不放寬格；帳號核對是 `createTask` 自己的附加條件。
- `runtime-config`、`csrf-protection`：CORS 允許標頭多 `Idempotency-Key`（`X-Expected-Account-Id` 已在清單），仍逐一列出；`POST /api/v1/tasks` 照常檢查 CSRF。
- `security-headers`、`container-runtime`：`nginx.conf` 新的 location 繼承 `/api/v1/` 的轉送與安全標頭，只改請求大小與逾時，`scripts/check-security-headers.sh` 的斷言不變。
- `task-list`：新任務照既有的成員資格規則出現在建立者的列表；成功後以 `getListTasksQueryKey()` 前綴失效讀取，條文不變。
- `audit-log`：不寫稽核（Q9；system-design 技術決定 7）。
- `api-schema-export`、`frontend-api-codegen`、`frontend-i18n`、`component-gallery`、`design-token-mapping`、`appearance-mode`：只是重新匯出、產生、加語言檔字串與用既有原語和 token，規則不變。

## Impact

- **後端**：`backend/app/modules/task/` 新增 `creation_form.py`、`task_create_rules.py`、`guideline_attachments.py`、`service/task_create.py`、`service/task_create_payload.py`、`repository/creation.py`、`models/guideline_versions.py`、`models/creation_requests.py`、`schemas/task_create.py`；修改 `router.py`、`errors.py`、`models/tasks.py`、`creation_options.py`、`creation_options.json`、`service/creation.py`；`repository.py` 與 `schemas.py` 依 B11 改成套件，內容搬移不改寫。`backend/app/i18n/<locale>/messages.json` 加四個訊息鍵；`backend/app/main.py` 的 CORS 允許標頭加 `Idempotency-Key`。不動 `backend/app/core/`，沒有跨模組呼叫、Celery 工作或稽核（system-design §元件清單）。
- **資料庫**：一個 Alembic revision 接在 `62c090bfe99d` 之後；upgrade 與 downgrade 都在 `task` 有列時停下。`backend/tests/factories/tasks.py` 的 `add_task` 改成一起寫第 1 版指引與三個值（system-design T5）。回滾步驟見 design §Migration Plan。
- **API**：新增 `createTask`；`getTaskCreationOptions` 回應多四個欄位。四個新錯誤碼 `TASK_CREATE_INVALID`（`400`）、`TASK_CREATE_CONFLICT`（`409`）、`TASK_CREATE_REQUEST_TOO_LARGE`（`413`）、`TASK_CREATE_ACCOUNT_MISMATCH`（`403`）。重新匯出 `backend/openapi.json` 與 `docs/diagrams/architecture/api.openapi.json`，重新產生 `frontend/src/api/generated/`（多 `createTask`、`useCreateTask`）。
- **前端**：`frontend/src/features/task-management/task-new/` 新增 `startup/`、`guidelines/`、`create/`、`step-notice.tsx`、`toggle-row.tsx`、`dataset-restore-notice.tsx`、`draft-persistence.ts`，刪除 `step-three-skeleton.tsx`；修改 `task-new-view.tsx`、`wizard-action-bar.tsx`、`step-one-blocker-banner.tsx`、`task-new-draft-store.ts`、`use-task-new.ts`；`frontend/src/pages/task-management-task-new/` 新增 `use-task-new-before-unload.ts`、修改 `task-new-page.tsx`；`taskNew` 語言檔（`zh-TW`、`en`）。元件位置照 ui-design §元件樹，非畫面模組位置見 design D3–D7；不動 `frontend/src/components/`、`frontend/src/lib/`（語言檔除外）、`frontend/src/app/`（測試檔除外）、`features/app-shell/`，不加原語、token 或套件。瀏覽器端多一個 IndexedDB 資料庫 `label-suite-task-new`，瀏覽器禁止 IndexedDB 時 F5 無法還原（design 風險）。
- **部署**：`frontend/nginx.conf` 新增 `location = /api/v1/tasks`；API 容器的暫存目錄與共用上傳儲存各要留一個請求上限的空間；前面有邊緣代理時它的請求上限要配合（`architecture.mdx` §部署與維運）。
- **常駐文件**（規劃階段已先改、實作後由寫那段程式的角色校正）：`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`、`data-table-dictionary.mdx`、`database-schema.er.json`。`backend-modules.mdx` §預期的跨模組呼叫 第 2 列「03-02 建任務時上傳資料集」與 Q1 不同，由 #737 的 sd 改寫（system-design T8）。`design/system/components/button.md` 補附件移除鈕的對照列（ui-design M2）。
- **測試**：後端單元測試（`check_task_create`、附件政策、`config_payload_of`、`request_digest`、比例與上限的載入驗證）與整合測試（授權含重送與帳號核對、`400`／`409`／`413`／`422`／`500`、回到原狀、24 小時與並發重送、答案不外露，SQLite 與 PostgreSQL 都跑）；前端單元與元件測試（預填與筆數檢查、附件逐檔判斷、建立請求不含紀錄、送出狀態、五種失敗、還原的保存）；E2E 走第一步到建立任務的主要旅程、F5 還原、瀏覽器提示與 #759 移交的重驗；經公開入口的 2 MiB 附件建立。
- **驗收移交**：S61、S62、S65 已由 #759 驗收；S188、S199、S200 的任務詳情那一半交 #766、S203 交 #763，`scenario-ledger.json` 各一筆 `partial`；歸檔前 ops 把移交清單寫進 #737、#763、#766、#768，並更新 `docs/specs/03-task-management/index.mdx` 的 03-02 實作進度格。
- **依賴**：blocked-by #761 已關閉；本單 blocking #763，並為 #764、#766、#768、#737 與 04-02 提供建立時寫下的資料。規格 03-02 的 Q3、Q4 回寫排在 #1079 合併後。
