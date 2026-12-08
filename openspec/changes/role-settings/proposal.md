# Proposal

## Why

權限矩陣的資料、初始值與授權四步的第 3、4 步已由 #755 交付，但系統管理員目前沒有任何方式檢視或調整這張矩陣：系統管理模組的路由是空殼，分頁列與側欄次選單的「角色設定」連結落回儀表板（system-analysis §既有實作盤點）。規格 06-02 已定案（Q1–Q22 全部結案，PR #981），prototype 已照規格逐字更新（PR #984），issue #729 的 Ready gate 對照紀錄（2026-12-08）確認兩者一致，所以現在把角色設定頁做出來，讓系統管理員能在 PRD 權限矩陣的上限內收窄權限，並查得到誰改了什麼。

## What Changes

範圍依 system-analysis §範圍；每一項的技術做法見 system-design、ui-design 與 api-contract，這裡只列行為。

- **矩陣檢視**：新增角色設定頁 `/admin/role-settings`，閱覽模式呈現兩層授權模型、24 個權限鍵分六段、62 個適用格；固定格顯示鎖頭、錯層的格顯示徽章、`功能權限` 欄只顯示說明不顯示鍵名（規格 06-02 §檢視角色權限矩陣、Q15、Q21）。讀不到（Q17）與讀回不合法整份拒絕（Q5、Q18）兩種狀態分得出來
- **編輯與儲存**：閱覽／編輯模式切換、取消確認、未儲存提示；每次儲存帶版本檢查，伺服器端再驗五個拒絕條件，多格不合法時點名第一格（S75）；真的有變更才遞增版本並寫稽核事件，無變更不通知直接回閱覽模式（Q20）；版本衝突橫幅與重新載入、一般儲存失敗保留修改（Q9、Q19）（規格 06-02 §維護角色權限配置）
- **操作紀錄抽屜**：列出角色權限的每一筆變更（時間、操作者、改了哪幾格的前後值），空狀態，開關抽屜不影響編輯狀態（規格 06-02 §查看操作紀錄 §操作紀錄抽屜）
- **新的稽核事件**：在平台共用稽核紀錄登錄一類「權限更新」事件，由伺服器依已儲存的列自算差異、不含個資，與矩陣、版本同一個交易寫入（規格 06-02 §稽核事件與保存期限）
- **授權接線**：依 issue #729 驗收條件第 2 列與 #749 的裁定（維護者 2026-11-27），授權第 3、4 步留在 `app/core/`，`admin` 模組經 `core` 定義的介面提供矩陣資料、在 `main.py` 組裝時接上（#755 已交付這一段）；本次把 `admin` 的路由掛進 `/api/v1`，讀矩陣與讀操作紀錄走「進入角色權限設定頁」、儲存走「編輯並儲存角色權限矩陣」兩格（規格 06-02 §權限守門與安全邊界 §授權判斷的順序；PRD §權限矩陣「06 角色設定」系統管理員 `R/E`、平台成員 `—`），沒有放寬 PRD
- **三種寬度**：1280 以上完整表格、768–1279 緊湊表格（維護者在 Ready gate 核可）、767 以下先選層級再選角色的分段呈現（規格 06-02 §不同螢幕寬度的呈現、Q16）；驗收寬度 375／768／1440
- **接手的驗收**：06-01-S02「切換到角色設定」（自 #728）、06-02-S74「操作紀錄不受個資清除影響」（自 #934）、07-01-S12「在角色設定頁時系統管理是目前位置」與 07-01-S21「展開系統管理次選單直達角色設定」（自 #720 留言移交；後兩條沒有登錄在 `scenario-ledger.json`，驗收時要一併納入）
- **共用層的小幅擴充**：錯誤外層讓業務驗證的 `422` 也能逐格帶出 `errors`（system-design §給使用者的介面說明 `AppError(errors=...)`）；`account` 開出第一個給其他模組呼叫的公開函式（操作者名稱），並在模組獨立性契約加一條放行（system-design §跨模組取用）；共用的內容分頁原語加按鈕型，元件展示頁補樣本（ui-design §元件樹）
- 沒有 **BREAKING** 變更：三個端點都是新增，既有端點與錯誤碼不變（api-contract §端點總覽）；沒有資料模型異動，不需要 migration（system-design §資料模型異動）

不在本次範圍（system-analysis §範圍「這次不包含」）：

- 已由其他 issue 交付、本次只在覆蓋表引用證據的列：S68–S72（#943）、S73（#951）；S64 引用 06-01-S33、S38、S39（#940）
- 驗證要靠 03 任務、04 標記工作區的真實操作、而那些功能尚未存在的列：S39、S42–S46。這幾列是以 #755 的授權判斷證據算本次通過，還是移交給哪一張 issue，**仍待 clarification（SA 待決 7）**
- 授權四步本身、矩陣資料與初始矩陣、固定格的資料庫層保護（#755）；新增或刪除權限鍵與角色；五個待啟用鍵的啟用；`docs/specs/` 與 `design/prototype/` 的任何修改

## Capabilities

### New Capabilities

- `role-settings`：角色設定頁的行為——入口與守門、矩陣的檢視與三種寬度的呈現、編輯與帶版本儲存（五個拒絕條件、版本衝突、無變更不遞增）、讀不到與已儲存不可信的狀態、操作紀錄抽屜，以及「權限更新」稽核事件的內容。來源：規格 06-02 全頁

### Modified Capabilities

- `user-management`：「使用者管理與角色設定兩個分頁」要求現在寫明 06-01-S02 由 #729 接手；本次改成點「角色設定」分頁後真的進入角色設定頁，並拿掉接手說明。來源：規格 06-01 §存取與分頁切換 第 2 條、06-01-S02
- `app-shell-sidebar`：補上角色設定頁的目前位置（「系統管理」與次選單「角色設定」）與從次選單直達角色設定頁兩項行為。來源：規格 07-01 §系統管理的次選單 第 1、2 條、§目前位置 第 4、5 條、07-01-S12、S21
- `api-envelope`：「請求驗證失敗回 422 與逐欄位錯誤」目前只定義 `VALIDATION_FAILED`；本次讓業務驗證以模組專屬碼回 `422` 並逐格帶 `errors`。這一項依 sd 的預設（T7），clarification 若改用 `400` 則撤回。來源：api-agent-rules A7；規格 06-02 §儲存成功與失敗的回饋 第 8 條（Q19）
- `backend-code-boundaries`：「業務模組之間不得互相 import」「檢查豁免必須帶理由與來源」兩條要求寫著「今天沒有任何放行」；本次新增第一條放行 `admin` 的操作紀錄 → `account` 的公開函式。放行的粒度與回傳型別放哪裡待 clarification（T1、T2）。來源：ADR-003 D12、§待決 第 1、2 列；backend-agent-rules B12
- `component-gallery`：展示頁的內容分頁區塊補上按鈕型樣本。來源：ui-design §元件樹（`content-tabs.tsx` 加按鈕型）；frontend-agent-rules F5

不列為修改的既有 capability：`role-permission-matrix`、`permission-authorization`（行為不變，只被本次的端點使用）；`audit-log`（已有「新增一種動作只加一筆登錄」，新事件的內容寫在 `role-settings`）；`workspace-tabs`（角色設定頁籤已在「頁籤標題」「英文頁面名稱」的要求裡；若 SA 待決 1 決定本頁要回報未儲存狀態，就要先走 spec-writing 改 07-02，再改這個 capability）。

## Impact

- **後端**：`backend/app/modules/admin/`（router 掛上三個端點；service 改成套件並新增角色設定、操作紀錄、矩陣規則；repository 加寫入與操作紀錄查詢；schemas 由空檔補齊）；`backend/app/main.py`（掛 `admin` router 與 tag）；`backend/app/core/errors.py`（`AppError` 帶 `errors`）；`backend/app/core/audit_registry.py`（登錄 `role_permission.updated`）；`backend/app/modules/account/service/actor_names.py`、`repository/users.py`；`backend/app/i18n/{en,zh-TW}/messages.json`；`backend/pyproject.toml`（一條 `ignore_imports`）
- **API**：新增 `GET /api/v1/role-matrix`（`getRoleMatrix`）、`PUT /api/v1/role-matrix`（`updateRoleMatrix`）、`GET /api/v1/role-matrix-changes`（`listRoleMatrixChanges`）；新錯誤碼 `ADMIN_ROLE_MATRIX_INVALID`（`422`）、`ADMIN_ROLE_MATRIX_CONFLICT`、`ADMIN_ROLE_MATRIX_STORED_INVALID`（`409`）；`openapi.json` 與前端生成型別隨之重產
- **前端**：新頁面 `frontend/src/pages/admin-role-settings/`、新流程目錄 `frontend/src/features/admin/role-settings/`、`frontend/src/app/router.tsx` 註冊路由、`frontend/src/components/ui/content-tabs.tsx` 加按鈕型、`use-access-loss` 移到 `features/admin/` 根層、語系檔 `admin.json`；元件位置以 ui-design §元件樹 為準
- **常駐文件**：`docs/diagrams/architecture/backend-modules.mdx`（system-design §常駐文件異動）、`error-codes.mdx` 與 `endpoint-authorization.mdx`（api-contract §常駐文件異動）、`frontend-routes.mdx`（ui-design §常駐文件異動）
- **資料**：沒有 schema 異動、沒有 migration；`admin_role_permission`、`admin_role_permission_version` 多了應用層的寫入，`audit_events` 多一類動作
- **對其他功能的影響**：矩陣一旦可編輯，所有走授權四步的既有操作立刻依新值判斷，包括 01 帳號的個人設定兩格（見待決 SA 8）；06 使用者管理的格是固定格，不受影響
- **測試集答案**：三個端點與頁面都不碰任務、資料集或標準答案，矩陣沒有讀取答案的格（PRD §不是角色的讀取對象；api-contract §共用約定）

## 引用的需求來源

- `docs/specs/00-prd.mdx` §權限矩陣「06 角色設定」列與表下第 1 條、§Site Map「角色設定（系統管理員）」、§模組依賴「06 系統管理 修改角色權限」列、§不是角色的讀取對象
- 規格 06-02 `docs/specs/06-admin/02-role-settings.mdx`：§使用角色；§業務流程「改一次角色權限」「查誰改了什麼」；§規格 › 進到角色設定、檢視角色權限矩陣、維護角色權限配置、查看操作紀錄、權限守門與安全邊界、不同螢幕寬度的呈現；§資料欄位；§卡控機制；§邊界情況；§驗收標準 S01–S75；§已確認決議 Q1–Q22
- 規格 06-01 `docs/specs/06-admin/01-user-management.mdx` §存取與分頁切換 第 2 條、06-01-S02；§異動紀錄、Q13、Q17（只作為 SA 待決 5 的對照，不直接套用）
- 規格 06-00 `docs/specs/06-admin/index.mdx` §Logic Flow 分段一第 7 條、分段二第 1、2、4 條
- 規格 07-01 `docs/specs/07-shared/01-sidebar.mdx` §系統管理的次選單 第 1、2 條、§目前位置 第 4、5 條、07-01-S12、S21
- 規格 07-02 `docs/specs/07-shared/02-workspace-tabs.mdx` §未儲存保護 第 5、6 條與 Q2、§頁籤的標題 第 2 條
- 規格 01-04 `docs/specs/01-account/04-profile.mdx`（SA 待決 8 的對照）
- `docs/specs/glossary.mdx` 系統管理員、平台成員、Seeder 管理員與 24 個權限名詞
- issue #729 本文（驗收條件第 2 列的 #749 裁定）與留言（#755 備註、#720 移交、Ready gate 對照紀錄 2026-12-08）

## 待決問題

以下都還沒有決定，由主 session 在 clarification 一次問完；proposal 不替任何一題選邊。上游各自的預設寫在原文件，這裡只列題目與出處。

| #   | 問題                                                                                                                                                               | 提出者                                                                                 |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------- |
| 1   | 編輯中有未儲存修改時離開本頁要不要攔（分頁、側欄、工作頁籤切換／關閉／自動淘汰、重新整理、關閉瀏覽器）；06-02 §目標 與 07-02 Q2 衝突，prototype 另有瀏覽器原生提醒 | SA 1（C1、C5）、ui-design U-1、system-design 延續 SA 1                                 |
| 2   | 改了一格又改回原值算不算有變更（橫幅、取消確認、版本遞增、稽核、通知）                                                                                             | SA 2（C4）、ui-design U-2、system-design 延續 SA 2、api-contract SA 2／U-2             |
| 3   | 五個待啟用的鍵在畫面上要不要標示、它們的可配置格能不能編輯儲存                                                                                                     | SA 3（C3）、ui-design U-3、system-design 延續 SA 3、api-contract SA 3／U-3             |
| 4   | S34「矩陣被改過又重設」的「重設」指什麼                                                                                                                            | SA 4、ui-design U-4、system-design 延續 SA 4                                           |
| 5   | 操作紀錄抽屜裡操作者帳號已刪除時顯示什麼                                                                                                                           | SA 5、ui-design U-5、system-design 延續 SA 5、api-contract SA 5／U-5                   |
| 6   | 操作紀錄要不要分頁或設上限、排序、時區與時間格式                                                                                                                   | SA 6、ui-design U-6、system-design 延續 SA 6、api-contract SA 6／U-6                   |
| 7   | S39、S42–S46 依賴 03／04 的真實操作：以 #755 的證據算通過，還是移交給哪一張 issue                                                                                  | SA 7、system-design 延續 SA 7                                                          |
| 8   | 平台成員的個人設定兩格（或任務列表、建立任務兩格）被收窄後，既有頁面顯示什麼；PRD §模組依賴 只列 03、04、05                                                        | SA 8（C2）、system-design 延續 SA 8                                                    |
| 9   | 讀回不合法時產品內沒有修復途徑，部署者怎麼恢復、要不要寫進部署文件                                                                                                 | SA 9、system-design 延續 SA 9、api-contract SA 9                                       |
| 10  | 跨模組呼叫的回傳型別放 `account` 的 service 層還是別處                                                                                                             | system-design T1、api-contract T1                                                      |
| 11  | `ignore_imports` 放行的粒度                                                                                                                                        | system-design T2                                                                       |
| 12  | 版本列不存在時授權第 3 步先回 `403`，規格要的「提示衝突」不成立                                                                                                    | system-design T3、api-contract T3                                                      |
| 13  | `admin.role_settings.*` 的系統管理員格本身被改壞時回 `403`，看不到「已儲存的設定有問題」橫幅                                                                       | system-design T4、api-contract T4                                                      |
| 14  | 「已儲存不可信」的範圍是否擴及缺適用列、錯層列、認不得的角色                                                                                                       | system-design T5、api-contract T5                                                      |
| 15  | 已儲存不可信用 `409`                                                                                                                                               | system-design T6（sd 標為本設計決定，由 api-contract 承接；列出供 clarification 確認） |
| 16  | 五個拒絕條件用 `422` 帶 `errors`，而 api-agent-rules A7 把應用規則錯誤歸 `400`                                                                                     | system-design T7、api-contract T7（同上）                                              |
| 17  | 降級與儲存同時發生時，這一次儲存仍會成功                                                                                                                           | system-design T8（sd 標為已知限制）                                                    |
| 18  | SQLite 上兩筆儲存同時進來，後到的等寫鎖 5 秒後回 `409`                                                                                                             | system-design T9（sd 標為已知限制）                                                    |
| 19  | `ADMIN_ROLE_MATRIX_INVALID` 外層 `message` 的字面不在規格裡                                                                                                        | api-contract C3                                                                        |
| 20  | 操作紀錄抽屜讀取失敗的文案                                                                                                                                         | ui-design U-7                                                                          |
| 21  | 平台層 10 個鍵 × 三個任務角色欄：規格 §適用格 第 3、4 條與 §預設矩陣 第 3、4 條要求錯層徽章兩個方向都顯示，prototype 這 30 格顯示 `—`                              | ui-design U-8                                                                          |
| 22  | 設計系統缺口（Checkbox、角色單選列、內容分頁按鈕型、頁面規格缺四種視圖）是否在本次範圍外                                                                           | ui-design U-9                                                                          |
| 23  | 未儲存橫幅的英文：prototype 沒有專用鍵、英文介面下仍是中文                                                                                                         | ui-design U-10                                                                         |
| 24  | 讀不到時按「重試」仍失敗的回饋                                                                                                                                     | ui-design U-11                                                                         |
| 25  | S20「`操作紀錄` 在 `編輯` 右側，兩種模式都是」在編輯模式下無從比較                                                                                                 | ui-design U-12                                                                         |
| 26  | prototype 有、規格沒寫的兩處行為：取消確認視窗 Enter 等同「放棄變更」（UXC-10）、衝突後按「重新載入」留在編輯模式                                                  | ui-design §待決問題 末段                                                               |
