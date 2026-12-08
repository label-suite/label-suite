# Proposal

## Why

權限矩陣的資料、初始值與授權四步的第 3、4 步已由 #755 交付，但系統管理員目前沒有任何方式檢視或調整這張矩陣：系統管理模組的路由是空殼，分頁列與側欄次選單的「角色設定」連結落回儀表板（system-analysis §既有實作盤點）。規格 06-02 已定案（Q1–Q36 全部結案，PR #990），prototype 已照規格逐字更新（PR #984），issue #729 的 Ready gate 對照紀錄（2026-12-08）確認兩者一致，所以現在把角色設定頁做出來，讓系統管理員能在 PRD 權限矩陣的上限內收窄權限，並查得到誰改了什麼。

## What Changes

範圍依 system-analysis §範圍；每一項的技術做法見 system-design、ui-design 與 api-contract，這裡只列行為。

- **矩陣檢視**：新增角色設定頁 `/admin/role-settings`，閱覽模式呈現兩層授權模型、24 個權限鍵分六段、62 個適用格；固定格顯示鎖頭、錯層的格顯示徽章、`功能權限` 欄只顯示說明不顯示鍵名（規格 06-02 §檢視角色權限矩陣、Q15、Q21）。讀不到（Q17）與讀回不合法整份拒絕（Q5、Q18）兩種狀態分得出來
- **編輯與儲存**：閱覽／編輯模式切換、取消確認、未儲存提示；每次儲存帶版本檢查，伺服器端再驗五個拒絕條件，多格不合法時點名第一格（S75）；真的有變更才遞增版本並寫稽核事件，無變更不通知直接回閱覽模式（Q20）；版本衝突橫幅與重新載入、一般儲存失敗保留修改（Q9、Q19）；儲存時才發現已儲存的矩陣不可信就丟掉修改、切到與載入時相同的狀態（S76、Q36）（規格 06-02 §維護角色權限配置）
- **操作紀錄抽屜**：列出角色權限的每一筆變更（時間、操作者、改了哪幾格的前後值），空狀態，開關抽屜不影響編輯狀態（規格 06-02 §查看操作紀錄 §操作紀錄抽屜）
- **新的稽核事件**：在平台共用稽核紀錄登錄一類「權限更新」事件，由伺服器依已儲存的列自算差異、不含個資，與矩陣、版本同一個交易寫入（規格 06-02 §稽核事件與保存期限）
- **授權接線**：依 issue #729 驗收條件第 2 列與 #749 的裁定（維護者 2026-11-27），授權第 3、4 步留在 `app/core/`，`admin` 模組經 `core` 定義的介面提供矩陣資料、在 `main.py` 組裝時接上（#755 已交付這一段）；本次把 `admin` 的路由掛進 `/api/v1`，讀矩陣、讀操作紀錄與儲存三個操作都同時要求「進入角色權限設定頁」與「編輯並儲存角色權限矩陣」兩格，任一格不過就回無權限（06-02 Q31；clarification §交給後續產出「規劃審閱的技術決定」）；系統管理員自己被拒絕時內容區顯示無權限畫面，已不是系統管理員的人由守門導回儀表板（clarification Q22）（規格 06-02 §權限守門與安全邊界 §授權判斷的順序；PRD §權限矩陣「06 角色設定」系統管理員 `R/E`、平台成員 `—`），沒有放寬 PRD
- **三種寬度**：1280 以上完整表格、768–1279 緊湊表格（維護者在 Ready gate 核可）、767 以下先選層級再選角色的分段呈現（規格 06-02 §不同螢幕寬度的呈現、Q16）；驗收寬度 375／768／1440
- **接手的驗收**：06-01-S02「切換到角色設定」（自 #728）、06-02-S74「操作紀錄不受個資清除影響」（自 #934）、07-01-S12「在角色設定頁時系統管理是目前位置」與 07-01-S21「展開系統管理次選單直達角色設定」（自 #720 留言移交；後兩條沒有登錄在 `scenario-ledger.json`，驗收時要一併納入）
- **共用層的小幅擴充**：錯誤外層讓應用規則錯誤的 `400` 也能逐格帶出 `errors`（system-design §給使用者的介面說明 `AppError(errors=...)`；clarification Q13）；`account` 開出第一個給其他模組呼叫的公開函式（操作者名稱），並在模組獨立性契約加一條放行（system-design §跨模組取用）；共用的內容分頁原語加按鈕型，元件展示頁補樣本（ui-design §元件樹）
- 沒有 **BREAKING** 變更：三個端點都是新增，既有端點與錯誤碼不變（api-contract §端點總覽）；沒有資料模型異動，不需要 migration（system-design §資料模型異動）

不在本次範圍（system-analysis §範圍「這次不包含」）：

- 已由其他 issue 交付、本次只在覆蓋表引用證據的列：S68–S72（#943）、S73（#951）；S64 引用 06-01-S33、S38、S39（#940）
- 驗證要靠 03 任務、04 標記工作區的真實操作、而那些功能尚未存在的列，依 clarification Q19 移交給接手 issue，本單標「部分驗證」：S39→#781、S42→#763、S43→#766、S44→#763、S45→#780、S46→#777
- 縮窄後的個人設定畫面：平台成員的個人設定兩格（或任務列表、建立任務兩格）被收窄後既有頁面顯示什麼，依 clarification Q8 本次不動，另開 #989 補 01-04 與 PRD 後再實作；期間關掉這幾格，個人設定頁照既有授權回無權限
- 授權四步本身、矩陣資料與初始矩陣、固定格的資料庫層保護（#755）；新增或刪除權限鍵與角色；五個待啟用鍵的啟用；`docs/specs/` 與 `design/prototype/` 的任何修改

## Capabilities

### New Capabilities

- `role-settings`：角色設定頁的行為——入口與守門、矩陣的檢視與三種寬度的呈現、編輯與帶版本儲存（五個拒絕條件、版本衝突、無變更不遞增）、讀不到與已儲存不可信的狀態、操作紀錄抽屜，以及「權限更新」稽核事件的內容。來源：規格 06-02 全頁

### Modified Capabilities

- `user-management`：「使用者管理與角色設定兩個分頁」要求現在寫明 06-01-S02 由 #729 接手；本次改成點「角色設定」分頁後真的進入角色設定頁，並拿掉接手說明。來源：規格 06-01 §存取與分頁切換 第 2 條、06-01-S02
- `app-shell-sidebar`：補上角色設定頁的目前位置（「系統管理」與次選單「角色設定」）與從次選單直達角色設定頁兩項行為；「系統管理頁的角色標示讀作系統管理員」由只限使用者管理頁擴及角色設定頁（ui-design §頁面與路由 `roleIndicator`）。來源：規格 07-01 §系統管理的次選單 第 1、2 條、§目前位置 第 4、5 條、§導覽項目與可見性、07-01-S08、S12、S21；06-02-S04
- `api-envelope`：「錯誤回應使用同一個錯誤外層」目前規定只有 `422` 的 `errors` 非空；本次改成帶逐項明細的 `400` 應用規則錯誤也可非空，並新增「應用規則錯誤回 400 並可逐項帶錯誤明細」（模組專屬碼、`message` 不回顯送出的值）（clarification P4、Q13）。來源：api-agent-rules A7、A8；規格 06-02 §儲存成功與失敗的回饋 第 8 條
- `backend-code-boundaries`：「業務模組之間不得互相 import」「檢查豁免必須帶理由與來源」兩條要求寫著「今天沒有任何放行」；本次新增第一條放行 `admin` 的操作紀錄 → `account` 的公開函式。放行的粒度寫到實際 import 的子模組、回傳型別放 `account` 的 service 層公開介面（clarification Q11、Q12）。來源：ADR-003 D12、§待決 第 1、2 列；backend-agent-rules B12
- `component-gallery`：展示頁的內容分頁區塊補上按鈕型樣本。來源：ui-design §元件樹（`content-tabs.tsx` 加按鈕型）；frontend-agent-rules F5

不列為修改的既有 capability：`role-permission-matrix`、`permission-authorization`（行為不變，只被本次的端點使用）；`audit-log`（已有「新增一種動作只加一筆登錄」，新事件的內容寫在 `role-settings`）；`workspace-tabs`（角色設定頁籤已在「頁籤標題」「英文頁面名稱」的要求裡，本頁不回報未儲存狀態，clarification Q1，所以不變）。

## Impact

- **後端**：`backend/app/modules/admin/`（router 掛上三個端點；service 改成套件並新增角色設定、操作紀錄、矩陣規則；repository 加寫入與操作紀錄查詢；schemas 由空檔補齊）；`backend/app/main.py`（掛 `admin` router 與 tag）；`backend/app/core/errors.py`（`AppError` 帶 `errors`）；`backend/app/core/audit_registry.py`（登錄 `role_permission.updated`）；`backend/app/modules/account/service/actor_names.py`、`repository/users.py`；`backend/app/i18n/{en,zh-TW}/messages.json`；`backend/pyproject.toml`（一條 `ignore_imports`）
- **API**：新增 `GET /api/v1/role-matrix`（`getRoleMatrix`）、`PUT /api/v1/role-matrix`（`updateRoleMatrix`）、`GET /api/v1/role-matrix-changes`（`listRoleMatrixChanges`）；新錯誤碼 `ADMIN_ROLE_MATRIX_INVALID`（`400`，帶逐格 `errors`）、`ADMIN_ROLE_MATRIX_CONFLICT`、`ADMIN_ROLE_MATRIX_STORED_INVALID`（`409`）；`openapi.json` 與前端生成型別隨之重產
- **前端**：新頁面 `frontend/src/pages/admin-role-settings/`、新流程目錄 `frontend/src/features/admin/role-settings/`、`frontend/src/app/router.tsx` 註冊路由、`frontend/src/components/ui/content-tabs.tsx` 加按鈕型、`use-access-loss` 移到 `features/admin/` 根層、語系檔 `admin.json`；元件位置以 ui-design §元件樹 為準
- **常駐文件**：`docs/diagrams/architecture/backend-modules.mdx`（system-design §常駐文件異動）、`error-codes.mdx` 與 `endpoint-authorization.mdx`（api-contract §常駐文件異動）、`frontend-routes.mdx`（ui-design §常駐文件異動）
- **資料**：沒有 schema 異動、沒有 migration；`admin_role_permission`、`admin_role_permission_version` 多了應用層的寫入，`audit_events` 多一類動作
- **對其他功能的影響**：矩陣一旦可編輯，所有走授權四步的既有操作立刻依新值判斷，包括 01 帳號的個人設定兩格（被收窄後的畫面見不在本次範圍的 #989）；06 使用者管理的格是固定格，不受影響
- **測試集答案**：三個端點與頁面都不碰任務、資料集或標準答案，矩陣沒有讀取答案的格（PRD §不是角色的讀取對象；api-contract §共用約定）

## 引用的需求來源

- `docs/specs/00-prd.mdx` §權限矩陣「06 角色設定」列與表下第 1 條、§Site Map「角色設定（系統管理員）」、§模組依賴「06 系統管理 修改角色權限」列、§不是角色的讀取對象
- 規格 06-02 `docs/specs/06-admin/02-role-settings.mdx`：§使用角色；§業務流程「改一次角色權限」「查誰改了什麼」；§規格 › 進到角色設定、檢視角色權限矩陣、維護角色權限配置、查看操作紀錄、權限守門與安全邊界、不同螢幕寬度的呈現；§資料欄位；§卡控機制；§邊界情況；§驗收標準 S01–S76（S19 已刪除、併入 S12，表格 75 列）；§已確認決議 Q1–Q36
- 規格 06-01 `docs/specs/06-admin/01-user-management.mdx` §存取與分頁切換 第 2 條、06-01-S02；§異動紀錄、Q13、Q17（只作為操作者已刪除顯示（Q6）的對照，不直接套用）
- 規格 06-00 `docs/specs/06-admin/index.mdx` §Logic Flow 分段一第 7 條、分段二第 1、2、4 條
- 規格 07-01 `docs/specs/07-shared/01-sidebar.mdx` §系統管理的次選單 第 1、2 條、§目前位置 第 4、5 條、07-01-S12、S21
- 規格 07-02 `docs/specs/07-shared/02-workspace-tabs.mdx` §未儲存保護 第 5、6 條與 Q2、§頁籤的標題 第 2 條
- 規格 01-04 `docs/specs/01-account/04-profile.mdx`（Q8 的對照）
- `docs/specs/glossary.mdx` 系統管理員、平台成員、Seeder 管理員與 24 個權限名詞
- issue #729 本文（驗收條件第 2 列的 #749 裁定）與留言（#755 備註、#720 移交、Ready gate 對照紀錄 2026-12-08）

## 待決問題

`clarification.md` 已逐項決議（Q1–Q22），proposal 不再有待決項目；決議內容以 clarification.md 為準。
