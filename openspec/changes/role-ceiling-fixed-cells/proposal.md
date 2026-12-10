# Proposal

本份是 change `role-ceiling-fixed-cells`（issue #1022）的提案。範圍、設計與契約分別以 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md` 為準，這裡只收斂成「為什麼做、改了什麼、動到哪些 capability」。clarification 還沒寫；system-analysis 的三個待決問題，這裡照主 session 的暫定答案寫（見 [§待決問題](#待決問題)），clarification 定案後若有不同再回修。正文裡的「sa 待決 N」指 system-analysis §待決問題，「sd TN」指 system-design §技術待決與取捨；06-02 的決議寫成「06-02 Q40」。

## Why

PRD §權限矩陣 說兩張表「是預設值，也是上限」，系統管理員只能在表內收窄。任務層有 23 格在上限外（規格 06-02 §固定格不能改 第 6 條），角色設定頁目前仍把它們畫成一般開關、打得開也存得下。#1019 已讓授權判斷把這 23 格一律當成關（06-02 §授權判斷的順序 第 3 條），所以畫面上留下的是「打開了也沒效果」的開關；而且一旦存成開，讀整份矩陣就會回 `409 ADMIN_ROLE_MATRIX_STORED_INVALID`，系統管理員在產品內沒有恢復的途徑（`backend-modules.mdx` §已知限制）。

規格 06-02 的修改已由 #1024 合併（06-02 Q40、Q41、S78–S83），#1019 已關，本單是角色設定與矩陣資料這一端的跟進，也接下 #1019 移交的三項（issue #1022 §從 #1019 移交；#1019 design R4–R6、system-design T11）。

## What Changes

範圍依 system-analysis §範圍；技術做法見 system-design 與 design，這裡只列行為。

**上限外的 23 個任務層格成為固定關**（issue §需求目標第 1、2 條；06-02 §固定格不能改 第 1、2、6 條、Q40）

- 23 格（已啟用的鍵 15 格、待啟用的鍵 8 格，逐格見 api-contract §23 格）的值永遠是關；讀矩陣時這 23 格回 `fixed: true`、`allowed: false`
- 角色設定頁在閱覽與編輯兩種模式、768 以上的表格與 767 以下的分段呈現，都把它們畫成鎖住的開關加鎖頭，提示與報讀文字 `固定關閉，不能修改`／`Always off, can't be changed`（06-02 §固定格不能改 第 2 條、§不同螢幕寬度的呈現 第 2 條；S78、S66）。沒有新控制項、沒有新文案、沒有新元件（ui-design §元件樹）
- 專案負責人 ×「以審核員身分審核」屬上限內，不是固定格：沒有鎖頭、打得開、存得下（06-02 §固定格不能改 第 7 條、Q41；S82、S83）
- 待啟用的鍵上限外的 8 格同樣固定，「待啟用的鍵可以編輯」不含固定格（06-02 Q25、Q40；S40）
- 固定格的定義只有一個來源：任務層的固定格由 PRD 上限推出，前端不另寫清單，依回應的 `fixed` 決定（system-design §`_task` 推出 `fixed` 的規則、§一致性檢查；ui-design §元件樹）

**儲存與讀回的拒絕涵蓋 23 格**（06-02 §矩陣儲存的五個拒絕條件 第 1 條、§讀回的矩陣不合法時、§儲存成功與失敗的回饋 第 8、11 條）

- 送出的內容把 23 格任一格設成開：依「違反固定格」整份拒絕，`400 ADMIN_ROLE_MATRIX_INVALID`、`code` 為 `fixed_cell`，畫面點名第一格、保留修改，已儲存的矩陣不變（S79）
- 已儲存的矩陣裡 23 格任一格是開：整份拒絕載入，`409 ADMIN_ROLE_MATRIX_STORED_INVALID`，顯示既有的錯誤橫幅與 `重試`，不改動、不還原存檔（S80）；按儲存時才發現的同樣處理
- 錯誤碼、訊息鍵、端點、請求與回應形狀都不變（api-contract）

**升版時的一次性資料修正**（issue §需求目標第 3 條、§從 #1019 移交 第 2 項；sa 待決 1）

- 升版時把已存成開的 23 格改成關；有改到至少一格才讓矩陣版本加一，一格都沒改到不動版本（sd T2；06-02 §資料欄位「矩陣版本」的「真的沒變更就不遞增」）
- 不寫稽核事件，操作紀錄抽屜不多一筆；降版時不還原（system-design §資料修正）
- 這是實作 issue 需求目標的升版資料修正，不是改變 06-02 §讀回的矩陣不合法時 與 Q5 的執行期規則：讀回不合法時保持原樣、不還原預設值的規則照舊，所以不改 `docs/specs/`
- SQLite 與 PostgreSQL 都要驗升版結果

**上限與固定格的一致性**（issue §從 #1019 移交 第 1、3 項；sd T1）

- 加測試守住「任務層固定關的格」恰好等於「PRD 上限外的格」，以及資料修正自帶的 23 格清單與上限一致（system-design §一致性檢查）
- 不以資料庫 CHECK 鎖住 23 格（sd T1）：平台層 12 格維持資料庫層拒絕，任務層 23 格由儲存規則擋、授權判斷照舊取交集。#1019 的「把上限外的格存成開」測試前提仍寫得進資料庫，移交第 3 項不需改造

**既有驗證與範例格跟著改**（system-design §對既有測試的影響；ui-design §夾具與測試的影響）

- 既有測試、e2e 與 `role-settings` 主規格的十多個 Scenario 拿「審核員 × 匯出資料」當「可以改的格」，這一格在 23 格內，改成專案負責人 ×「以審核員身分審核」；需要「從開到關」的改用標記員 ×「以標記員身分標記」
- S75（多格不合法只點名第一格）的三格本次之後都是固定格，行為不變，只能以繞過畫面的送出重現

**不在本次**（system-analysis §範圍「這次不包含」）

- 授權判斷的上限交集（#1019 已落地）；06-02-S81 開啟真實任務詳情那一半（#763）
- `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/tokens/` 的修改；原型任務層沒有鎖頭的落差依 #1022 Ready gate 對照紀錄接受，驗收以規格為準（ui-design §已核可例外 E1）
- 其他格的初始值與可編輯性；五個待啟用鍵的啟用；產品內的矩陣修復功能（role-settings clarification Q20）

**BREAKING**：否。端點、欄位、錯誤碼與訊息都不變，`backend/openapi.json` 與前端產生的型別不變；收窄的是「哪些值合法」，唯一的呼叫端（角色設定頁）依 `fixed` 停用這 23 格（api-contract §端點總覽）。已部署的矩陣在升版時可能被改值、版本加一，見 Impact。

## Capabilities

### New Capabilities

無。固定格與初始值屬矩陣資料本身（`role-permission-matrix`），畫面、儲存與讀回的行為屬角色設定頁（`role-settings`）。

### Modified Capabilities

- `role-permission-matrix`：
  - 修改「固定格不能被改成別的值」：固定格含平台層 12 格與上限外的 23 個任務層格（任務層一律固定關）；資料庫層拒絕直接寫入只適用平台層 12 格（sd T1）
  - 修改「初始矩陣照預設矩陣逐格建立」：23 格的初始值同時是永久值（06-02 §預設矩陣：每一格的初始值 第 2、5 條）
  - 新增 Requirement：升版時把已存成開的上限外任務層格改成關（有改到才加版本、不寫稽核、降版不還原、兩種資料庫）
- `role-settings`：
  - 修改「固定格有鎖頭且改不動」：範圍由 12 格擴到加上任務角色欄的 23 格，兩種模式、三種寬度；新增 S78「上限外的任務層格固定關閉」、S82「專案負責人的以審核員身分審核打得開」、S83「專案負責人的以審核員身分審核存得下」
  - 修改「儲存內容違反五個拒絕條件時整份拒絕」與「內容不合法時點名第一格並保留修改」：新增 S79「上限外的格送成開被拒絕」
  - 修改「讀回不合法的矩陣整份拒絕」：新增 S80「存檔裡上限外的格被打開也整份拒絕載入」
  - 修改「讀取矩陣回傳整份已儲存的矩陣」：S40「待啟用的鍵仍有適用列」改寫，上限外的 8 格固定、上限內的格可改（sa 待決 2）
  - 改寫以「審核員 × 匯出資料」當可改格的 Scenario（分布在「讀取矩陣回傳整份已儲存的矩陣」「初始矩陣是回歸測試的基準」「有未儲存的變更時頁首提示」「有變更的儲存成功後回到閱覽模式」「儲存內容違反五個拒絕條件時整份拒絕」「真的有變更的儲存寫一筆權限更新稽核事件」「操作紀錄抽屜」「三種寬度都能完整檢視與編輯」等 Requirement），改用上限內的格

不修改的既有 capability：

- `permission-authorization`：上限交集已由 #1019 落地，本次不改判定；它的上限與本次的固定格是同一組 23 格，由一致性測試守住
- `database-migration`：沒有 schema 變更；資料修正 revision 的降版可執行，「可升可降可再升」照舊成立，資料修正的行為寫在 `role-permission-matrix`
- `audit-log`：資料修正不寫稽核，沒有新的動作

## Impact

- **後端程式**（system-design §元件清單）：
  - `backend/app/core/permissions.py`：任務層的 `fixed` 由 `ceiling` 推出，`_task` 不再收 `fixed`；平台層照舊逐鍵寫
  - `backend/app/modules/admin/`：程式不改（五個拒絕條件、讀回可信判斷、回應的 `fixed` 都讀登錄表），`models.py` 只改 docstring
- **資料庫**：新增一個資料修正 Alembic revision，接在實作當時的 head（目前 `c5917723a094`）；沒有 schema 變更，`downgrade` 可執行但不還原資料（system-design §資料修正、§資料模型異動）。已部署的環境若有存成開的 23 格，升版後那些格變關、版本加一，升版前開著編輯模式的人下一次儲存會拿到版本衝突
- **API**：無變更（api-contract）
- **前端**：產品元件不改（`MatrixCell`、`PermissionRow`、`FixedLock` 已依 `fixed` 停用並畫鎖頭）；改夾具 `frontend/src/test/role-matrix-fixtures.ts` 與用到它的測試，新增 S78、S80、S82、S83、S40 的元件測試（ui-design §夾具與測試的影響）
- **測試**：後端單元（登錄表一致性、23 格逐格的拒絕、資料修正清單與登錄表一致）、後端整合（S78–S80、S82、S83、S40 端點層與資料修正的升版結果，兩種資料庫）、e2e 三支換格（system-design §對既有測試的影響）
- **常駐文件**：規劃階段已改，apply 時由寫那段程式的角色依實作校正
  - `docs/diagrams/architecture/backend-modules.mdx` §admin、§`core/` 各模組、§已知限制（刪「角色設定還擋不住 PRD 上限外的任務層格」）
  - `docs/diagrams/architecture/error-codes.mdx` §admin 兩列的觸發條件
  - `docs/diagrams/architecture/endpoint-authorization.mdx` §端點 兩列
  - `docs/diagrams/architecture/data-table-dictionary.mdx` 與 `database-schema.er.json`：`allowed` 的限制與寫入者，`pnpm check:er` 通過
  - `frontend-routes.mdx` 不改（ui-design §常駐文件異動）
- **規格實作進度**：歸檔時由 `ops` 更新 `docs/specs/06-admin/index.mdx` §規格一覽 06-02 列的實作進度（S78–S80、S82、S83，及 S40 的重驗）
- **測試集答案與任務設定驅動**：本頁只有系統管理員到得了，矩陣不含任務資料，也沒有讀答案的格；本次沒有新的讀取面（Hard Rule 6）。固定格由登錄表的上限推出，沒有依任務類型的分支（Hard Rule 5）

## 引用的需求來源

- `docs/specs/00-prd.mdx`：§權限矩陣（依任務角色那張表；表下第 1、5 條）；§不是角色的讀取對象；§模組依賴「06 系統管理 → 修改角色權限」
- 規格 06-02 角色設定：§固定格不能改 第 1、2、6、7 條；§權限鍵與它們對應的 PRD 格 第 2、7 條；§預設矩陣：每一格的初始值 第 2、5 條；§矩陣儲存的五個拒絕條件 第 1 條；§讀回的矩陣不合法時 第 1–5、7 條；§儲存成功與失敗的回饋 第 8、11 條；§授權判斷的順序 第 3 條；§這一頁碰不到的東西 第 5 條；§不同螢幕寬度的呈現 第 2 條；§資料欄位「固定格」「啟用狀態」「矩陣版本」；§卡控機制；§邊界情況「固定格與待啟用的鍵」「載入已儲存的矩陣時發現它不合法」；§業務流程「改一次角色權限」第 2、4、5 步與 E4；§已確認決議 Q5、Q21、Q25、Q40、Q41；§驗收標準 S40、S78、S79、S80、S82、S83（相關 S26、S33、S38、S41、S66、S75、S81）
- `docs/specs/glossary.mdx`：權限矩陣與 14 個任務層權限鍵
- `docs/specs/06-admin/index.mdx` §規格一覽 06-02 列
- issue #1022 本文（使用情境、需求目標、驗收條件、§從 #1019 移交、§從 #1019 移交的驗收）與留言（依賴更新、Ready gate 對照紀錄、認領檢查點）
- 已歸檔 change：task-layer-authz（design R4–R6、system-design T11、acceptance 覆蓋表）、role-settings（clarification Q20、S75 證據）
- 既有 capability：`role-permission-matrix`、`role-settings`、`permission-authorization`、`database-migration`
- 規則：security-agent-rules S3；backend-agent-rules B6、B7；testing-agent-rules T1、T4；ADR-004 D6
- system-analysis 待決問題 1、2、3；system-design T1–T6；ui-design §待決問題 1–3

## 待決問題

### system-analysis 的三題（主 session 暫定答案，clarification 定案）

| #         | 問題                                     | 暫定答案                                                                                                                                                                                             | 本提案的落點                                                                      |
| :-------- | :--------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------- |
| sa 待決 1 | 升版時要不要把已存成開的 23 格改回關     | 要：一次性 Alembic 資料修正，有改到格才讓版本前進，不寫稽核，降版不還原。這是實作 issue 需求目標的升版資料修正，不改 06-02 讀回不合法的執行期規則（§讀回的矩陣不合法時、Q5），所以不改 `docs/specs/` | What Changes「升版時的一次性資料修正」；`role-permission-matrix` 新增 Requirement |
| sa 待決 2 | 改寫過的 S40 算不算本單的驗收列          | 算，本次重驗                                                                                                                                                                                         | `role-settings` 修改 S40                                                          |
| sa 待決 3 | PRD「預設值」字面與 06-02 Q41 初始值為關 | 維持 Q41，本次範圍不變；PRD 字面是否同步由維護者另行處理，不屬本次                                                                                                                                   | 無                                                                                |

### 本提案新發現的問題

1. **ui-design 與 api-contract 的狀態碼不一致（明確問題，退回 `ui-ux`）。** ui-design §資料來源「儲存」列寫「`422` 的『這一格的設定不合法』標示」，但 api-contract §updateRoleMatrix、`error-codes.mdx` 與現行程式（`backend/app/modules/admin/service/errors.py`、`frontend/src/features/admin/role-settings/use-matrix-save.ts`）都是 `400 ADMIN_ROLE_MATRIX_INVALID`；`422 VALIDATION_FAILED` 是 body 形狀驗不過。ui-design 應改成 `400`，不影響範圍。
2. **`role-permission-matrix` 的固定格要求資料庫層拒絕，與 sd T1「不加 CHECK」需在 clarification 記下結論。** 既有 Requirement「固定格不能被改成別的值」要求固定格被改時「SQLite 與 PostgreSQL MUST 都在資料庫層拒絕，繞過應用直接寫入也一樣」（來源 role-permission-matrix clarification P3）。照 sd T1，23 格不加 CHECK，所以 delta 必須把固定格分成「平台層 12 格：資料庫層拒絕」與「任務層 23 格：儲存規則拒絕、授權取交集，直接改資料庫寫得進、讀回整份拒絕（S80）」兩類。06-02 規格本身沒有要求資料庫層拒絕，S80 也預設這種存檔做得出來，所以這不改需求；但它改了既有 capability 的保證範圍，請 clarification 確認 T1 並寫入理由。
3. **issue §從 #1019 移交 第 3 項的勾選方式。** 該項以「若以資料庫 CHECK 鎖住」為前提；照 sd T1 不加 CHECK，這一項不需實作。另外該項列的檔名是 `test_task_cells_report.py`，system-design §對既有測試的影響列的是 `test_authz_task_matrix.py`，兩者都不改。合併前由主 session 在 issue 上註明「不適用」與理由後勾選，或在 clarification 決定其他處理。
4. **ui-design §待決問題 1（任務層固定格的底色）。** 沿用現況 `bg-surface-subtle`，ui-design 標為不阻擋，已列入已核可例外 E1 的範圍；clarification 確認即可。ui-design §待決問題 3（api-contract 尚未存在）已因 api-contract 寫成而消解，operationId 一致。
