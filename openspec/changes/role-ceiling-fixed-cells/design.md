# Design

本份收斂 `role-ceiling-fixed-cells`（issue #1022）的技術決策。元件、分層、Sequence Diagram 與資料修正的逐項做法在 [system-design.md](./system-design.md)，端點語意在 [api-contract.md](./api-contract.md)，畫面在 [ui-design.md](./ui-design.md)，裁定在 [clarification.md](./clarification.md)；這裡只寫決策、取捨與它們指回哪一段，不重抄。下文的 Q、P 指 clarification，「sd T1」指 system-design §技術待決與取捨。

## Context

- 規格 06-02 經 #1024 改成：PRD §權限矩陣 上限外的 23 個任務層格固定關閉（§固定格不能改 第 6 條、Q40），專案負責人 ×「以審核員身分審核」在上限內（第 7 條、Q41）。
- #1019 已讓授權判斷取「存的值」與上限 `PermissionSpec.ceiling` 的交集，23 格不論存的值都當關（`permission-authorization`「判定套用 PRD 上限，上限外的任務層格一律當關」）。
- 角色設定的五個拒絕條件、已儲存矩陣的可信判斷、回應的 `fixed` 與授權讀矩陣時的 WARNING 都只讀 `PermissionSpec.fixed`（system-design §元件清單、§權限檢查點）。目前任務層的 `fixed` 是空的，所以這 23 格在畫面上是一般開關、存得下，存成開後讀整份矩陣回 `409`（`backend-modules.mdx` §已知限制）。
- 平台層 12 個固定格另有資料庫 CHECK `ck_admin_role_permission_fixed_cells`，從登錄表推出。
- 前端的 `MatrixCell`、`PermissionRow`、`FixedLock` 已依每格的 `fixed` 停用並畫鎖頭（ui-design §元件樹）。

## Goals / Non-Goals

**Goals:**

- 23 格在資料定義、儲存、讀回與畫面上都是固定關（spec `role-permission-matrix`「固定格不能被改成別的值」、`role-settings`「固定格有鎖頭且改不動」）
- 已部署環境裡已存成開的 23 格，升版時改成關一次（spec `role-permission-matrix`「升版時把已存成開的上限外任務層格改成關」；Q1）
- 任務層的固定格與上限只有一份手寫來源，其他副本由測試對回（issue §從 #1019 移交 第 1 項）
- 既有測試與 e2e 改用上限內的格當可改範例，本次之後全綠

**Non-Goals:**

- 授權判斷的交集（#1019 已落地，不改 `backend/app/core/authz.py`）
- 新端點、新錯誤碼、新文案、新元件；`backend/openapi.json` 與前端產生的型別不變
- 資料庫 CHECK 擋任務層格（決策 2）
- 產品內的矩陣修復功能（role-settings clarification Q20）；升版修正以外的其他損壞
- 改 `docs/specs/`、`docs/specs/00-prd.mdx`、`design/prototype/`、`design/system/`

## Decisions

### 決策 1：任務層的 `fixed` 由 `ceiling` 推出

依 system-design §`_task` 推出 `fixed` 的規則：上限外的角色進 `fixed`、值為 `False`；上限內的不進。`_task` 本來就沒有 `fixed` 參數，目前建 `PermissionSpec` 時傳的是空的 `_NONE_FIXED`（`backend/app/core/permissions.py` 第 168 行），本次只把那一個參數改成由 `ceiling` 算出，簽章不變。`_system` 不變，平台層照舊逐鍵寫 `fixed`。這是本單唯一的 `backend/app/core/` 改動，介面變化（例外、同步、生命週期、下一個呼叫者怎麼呼叫）已寫在 system-design §給使用者的介面說明。

- **為什麼**：`admin` 模組的五個拒絕條件、可信判斷與回應的 `fixed` 都讀 `spec.fixed`，登錄表一改就全部涵蓋 23 格，`admin` 的程式不必動（system-design §元件清單）。`_task` 沒有 `fixed` 參數、只收 `ceiling`，呼叫端無從給出與上限不一致的固定格，任務層的固定格與上限就不可能分岔，正好回應 #1019 的風險 R6。
- **替代方案**：在 `_task` 呼叫處逐鍵手寫 `fixed`。被否決：那是第二份 23 格清單，要另靠測試守住與 `ceiling` 一致，而且新增任務層鍵時容易漏寫。
- **連帶**：`initial` 不變（23 格初始值本來就是關，#1019 的 `test_every_cell_that_starts_on_is_inside_the_ceiling` 已守）；`models.py` 從登錄表推出的 CHECK 常數只收平台層的形狀，不受影響，只改 docstring（system-design §元件清單 Model 列）。

### 決策 2：不以資料庫 CHECK 鎖住 23 格；spec 把固定格分成兩類

照 sd T1。spec `role-permission-matrix`「固定格不能被改成別的值」改寫成兩類（P2）：平台層 12 格由資料庫層拒絕；任務層 23 格由儲存規則拒絕，直接改資料庫寫得進，讀回整份不可信，授權照舊當關。

- **為什麼**：安全不靠 CHECK，授權已取交集；產品內的兩條來源（儲存、升版前的舊資料）由儲存規則與決策 3 關掉；S80 要在真資料庫上重現「存檔裡上限外的格是開」，加了 CHECK 之後整合測試與人工驗收都得繞過約束，#1019 的兩組「存成開」測試也得改用替身；CHECK 會是 23 組角色與鍵的長條件，上限一動就要新 revision，SQLite 還要 batch 重建表。
- **替代方案**：加 CHECK（#1019 design R5 提過）。代價見上，否決。
- **連帶**：issue §從 #1019 移交 第 3 項（「若以 CHECK 鎖住」時改用替身）的前提不成立，不需實作；合併前由主 session 在 issue 註明「不適用」與理由再勾選（clarification §交給後續產出）。#1019 的 `backend/tests/integration/test_authz_task_ceiling.py`、`test_authz_task_matrix.py`、`backend/tests/unit/test_authorizer_ceiling.py` 不改。
- **把決定釘進測試**（system-design §對既有測試的影響）：`backend/tests/integration/admin/test_admin_permission_schema.py` 的 `FIXED_CELLS` 由 `spec.fixed` 推出，決策 1 之後會多出 23 個任務層格，而 `test_fixed_cell_cannot_be_changed` 以 `role_type="system"` 寫入，那 23 例改到 0 列、不丟 `IntegrityError` 而失敗；改成只收 `spec.layer == "system"` 的固定格。另開新檔 `backend/tests/integration/admin/test_task_fixed_cells_storage.py`，23 格逐格以 `role_type="task"` 直接 `UPDATE` 成開、不丟 `IntegrityError`、讀回為開，之後若有人加 CHECK 這支會失敗、必須先改設計。`backend/tests/integration/admin/test_role_matrix_read.py` 第 136–137 行的「固定格恰 12 格」改成系統角色欄 12 格與任務角色欄 23 格兩個斷言。

### 決策 3：升版時以一次性資料修正 revision 把存成開的 23 格改成關

做法逐項照 system-design §資料修正 與 §關鍵情境「升版時把已存成開的上限外任務層格改成關」：條件式 `UPDATE … WHERE allowed = true`、有改到才把版本加一、改到時記一行只有筆數的 INFO log、不寫 `audit_events`、`downgrade` 可執行但不做任何事、23 格的字面清單寫在 migration 裡、以 `sa.table()` 與綁定參數寫，不 import model 或登錄表。接在實作當時的 head（目前 `c5917723a094`）。

**Q1 的理由與界線**（clarification Q1）：

- issue 本文把升版修正寫進需求目標，是維護者依 #1019 clarification Q1 定案的範圍，不縮減。
- 06-02 §讀回的矩陣不合法時（第 3、4 條，Q5）規範的是**執行期**讀到不合法存檔時的行為：整份拒絕、保持原樣、不還原預設值。升版修正是**部署步驟**，只在 `alembic upgrade` 時跑一次，不是任何畫面或端點的行為，所以兩者不衝突，不回寫規格。升版之後，執行期規則照舊：直接改資料庫造出的同一種存檔仍整份拒絕、不自動修（spec `role-settings` S80）。
- 範圍只有「23 格中 `allowed` 為真的列」。白名單外的鍵、缺列、錯層、平台層固定格被改壞等其他損壞都不碰，仍由執行期規則整份拒絕；缺列不補，因為待啟用的鍵本來可以缺列。
- role-settings clarification Q20 不提供修復途徑的前提是「只有直接改資料庫才會發生」。本單之前畫面上就能把這些格存成開，那個前提對 23 格不成立；升版修正補的正是這個缺口，之後前提重新成立。
- 不是任何人的操作，所以不寫稽核事件；只有真的改到格才前進版本，對齊 06-02 §資料欄位「矩陣版本」的「真的沒變更就不遞增」，也讓升版前開著編輯模式的人在下一次儲存拿到版本衝突，而不是用舊版本覆寫（sd T2）。
- `downgrade` 不還原：升版前的值沒有留下，而且那些值授權一律當關，還原只會重新做出載入不了的存檔。

**替代方案**：(a) 不修，留給部署文件教人手動改資料庫：否決，違反 issue 需求目標，且系統管理員在產品內沒有恢復途徑；(b) 修正時寫一筆系統身分的稽核事件：否決，Q1 已裁定不寫；(c) 無條件把版本加一：否決，與「真的沒變更就不遞增」不一致（sd T2）。

**連帶**：新 revision 成為唯一的 head，`backend/tests/integration/test_migrations.py` 斷言 head 的那一支要跟著改（新 revision 的 `down_revision` 是 `c5917723a094`）。

### 決策 4：一份手寫來源，兩份副本各由一支測試對回

照 system-design §一致性檢查：

| 資料                                           | 守它的測試                                                                                                                                                  |
| :--------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PermissionSpec.ceiling`（唯一的程式來源）     | 既有 `test_the_task_layer_has_exactly_the_23_cells_outside_the_ceiling`，照規格 06-02 第 6 條手抄的 23 格比對                                               |
| 任務層 `PermissionSpec.fixed`（由決策 1 推出） | 新增：任務層 `fixed` 的格集合等於上限外的格、值全為 `False`；既有 `FIXED` 常數補 23 格，`test_fixed_cells_are_exactly_the_06_02_fixed_cells` 照舊與規格比對 |
| migration 的 23 格字面清單                     | 新增單元測試：以 `ast` 讀 migration 檔（不 import），集合等於上限外的任務層格；做法同 `test_check_constraints_match_migrations.py`                          |

規格的 23 格表是需求，測試照它手抄是刻意的，不從登錄表推出。

### 決策 5：前端不寫 23 格清單，產品元件不改

照 ui-design §元件樹：鎖頭與停用完全由回應的 `fixed` 決定，`MatrixCell`、`PermissionRow`、`FixedLock` 不改；實作時若發現需要改，代表後端回應的 `fixed` 不對，停下回報。底色沿用 `bg-surface-subtle`（ui-design §待決問題 1，不阻擋）。原型任務層沒有鎖頭的落差依 ui-design §已核可例外 E1，以規格為準。

前端的改動只在測試：夾具 `frontend/src/test/role-matrix-fixtures.ts` 的任務層列改成以每個角色欄標示固定與否，不手抄 23 格清單，另加一條測試比對夾具的任務層固定格恰為 23 格（ui-design §夾具 `role-matrix-fixtures.ts`）。

### 決策 6：可改範例格換成專案負責人 × `annotation.review`，第二格一律開改關

照 system-design §對既有測試的影響 與 ui-design §以上限外的格當作可改格的測試要換格：從關改開的範例一律用專案負責人 × `annotation.review`（已啟用、在上限內、初始為關、不是固定格，改它會進操作紀錄）。本次之後它是**唯一**「預設關、又不是固定格」的格，所以測試要同時改兩個不同的格時，第二格一律改成開改關：標記員 × `annotation.annotate`（或平台成員 × `task.create`）。夾具裡把上限外的格當成「別人存過的開」的資料（例如 `role-settings-save.test.tsx` 第 240–242 行的標記員 × `dataset.export` 為開）在本次之後不可能出現，同樣改成開改關的格。spec delta 裡同類的 Scenario 已一起改寫（proposal §Capabilities）。

**定位字串**：畫面上的無障礙名稱用權限的「說明」而不是「名稱」（ui-design §以上限外的格當作可改格的測試要換格 的名稱規則）。測試與 E2E 一律用說明組成的名稱，例如桌面勾選框 `專案負責人 × 以 reviewer 模式執行審核`、`標記員 × 以 annotator 模式執行標記`、`標記員 × 檢視任務詳情`、`審核員 × 刪除 draft 任務`、`審核員 × 最終例外池四種處置`、`審核員 × 編輯任務設定`；手機開關只用說明，例如 `以 reviewer 模式執行審核`。

規劃時另查到兩處 ui-design 沒有列、但會被這次改動弄紅的前端測試，一併列入 tasks：

- `frontend/src/features/admin/role-settings/role-settings-edit.test.tsx` 斷言編輯模式下可勾選的格恰有 50 格（62 − 12），本次之後是 27 格（62 − 35）
- 同檔的 `[06-02-S40]` 測試把四個待啟用鍵的審核員格逐一勾選，本次之後那四格是固定格；改成勾選專案負責人格，並斷言審核員與標記員的 8 格停用並帶鎖頭

### 決策 7：Scenario ID、測試層與 E2E 的矩陣互斥

- 依 testing-agent-rules T1：後端單元放 `backend/tests/unit/`（矩陣規則放 `backend/tests/unit/admin/`），整合放 `backend/tests/integration/admin/`；前端測試與原始碼同目錄；E2E 放 `e2e/admin/`。
- 依 `scenario-coverage`：完整驗證某條 06-02 驗收標準 Then 的測試，在標題或 docstring 開頭帶 `[06-02-S<n>]`。Then 分成 API 與畫面兩半、各由一層驗一半時，兩層都標，並在 `scenario-ledger.json` 加一筆 `owner` 與一句 `note`；只驗一半且另一層驗全的，照既有寫法在註解寫「The API half of 06-02-S<n>」、不標 ID。升版修正沒有規格 ID，測試的 docstring 寫 spec 的 Scenario 名稱。
- S80 與 S79 的前提（存檔裡上限外的格是開、送出的內容把上限外的格設成開）在畫面上造不出來：後端整合直接寫資料庫或直接送請求；S79 的 E2E 以 `page.route` 改寫送出的 body。
- **會動整份矩陣的 E2E 各占一段獨占的時間**：Playwright 設定是 `fullyParallel: true`，同一個 project 裡的檔案會同時跑。照 task-list design 決策 13 的做法，把互斥的檔案移出 `chromium`，以 `dependencies` 串成一條鏈，每一段只有一種會影響別人的旅程：
  - `chromium`：一般旅程，含只讀不存的 `e2e/admin/role-settings-ceiling.spec.ts`（S78、S40 與版面對照）
  - `matrix-exclusive`（依賴 `chromium`）：既有的 `task-management/task-list-matrix.spec.ts`，會收窄矩陣格
  - `matrix-ceiling`（依賴 `matrix-exclusive`）：`e2e/admin/role-settings-ceiling-save.spec.ts`，S79、S82、S83 會送出整份矩陣並把專案負責人 × `annotation.review` 存成開再改回關；檔內再以 `test.describe.configure({ mode: "serial" })` 依序跑。不放進 `matrix-exclusive`：那一段的 `task-list-matrix.spec.ts` 同時以角色設定 API 改格，版本一變，這裡的儲存就會拿到版本衝突
  - `matrix-corrupt`（依賴 `matrix-ceiling`）：`e2e/admin/role-settings-stored-ceiling.spec.ts`，S80 以 `e2e/shared/task_db.py` 的新子指令把標記員 × `task.detail.view` 直接寫成開，這段期間整份矩陣不可信，任何開角色設定頁或存矩陣的旅程都會讀到 `409`，所以必須單獨跑、排在最後。那一格在 `afterEach`（或 `finally`）一律改回關，旅程失敗也不留下壞掉的存檔

  `e2e/playwright.config.ts` 的三組檔案都是陣列常數（`MATRIX_EXCLUSIVE`、`MATRIX_CEILING`、`MATRIX_CORRUPT`），前面的 project 以 `testIgnore` 排除後面每一組，`playwright test --list` 確認每支檔案只出現在自己的 project。

- **仍在 `chromium` 平行的風險**：換格之後，`e2e/admin/role-settings.spec.ts`、`role-settings-acceptance.spec.ts`、`admin-refetch-acceptance.spec.ts` 三支既有旅程都改專案負責人 × `annotation.review`，與換格前三支都改審核員 × `dataset.export` 的情況相同，沒有新增平行寫同一格的檔案；它們原本怎麼避開彼此（各自的帳號、還原與版本處理）照舊。
- **E2E 何時回綠**：第 2 組讓 23 格變成固定格之後，三支既有 E2E 以審核員 × 匯出資料當可改格的旅程會失敗，直到第 4 組換格為止。每組提交只要求該組的檢查（不含 E2E）通過；E2E 在第 4 組與整合組跑，CI 的 e2e job 以 PR 的最終狀態為準。

### 決策 8：常駐文件與字典的分工

規劃階段已改（system-design §常駐文件異動、§資料模型異動；api-contract §常駐文件異動），apply 時由寫那段程式的角色依實作校正，並在各文件 §決策紀錄 新增一列（實作當天，「已落地並依實作校正」），不改 2026-12-11 的規劃列：

- `dba`：`docs/diagrams/architecture/data-table-dictionary.mdx`（`admin_role_permission.allowed` 的限制與寫入者、`admin_role_permission_version` 的寫入者）與 `database-schema.er.json`，`pnpm check:er` 通過
- `backend-developer`：`backend-modules.mdx`（§admin、§`core/` 各模組 `permissions.py` 列、§已知限制）、`error-codes.mdx`（§admin 兩列）、`endpoint-authorization.mdx`（§端點 兩列）
- `frontend-routes.mdx` 不改（ui-design §常駐文件異動）

### 決策 9：測試環境只用隔離容器

PostgreSQL 一律由實作者自己起容器、用空的五位數埠，不連 `5432`；E2E 用專屬的前後端埠，不占 `5173`、`8000`、`4331`。指令寫在 tasks 的共同約定。新的 migration 整合測試會 `downgrade`／`upgrade`，照既有 `run_alembic` 與 `matrix_db` 的做法起手與收尾，`pytest -n auto` 下每個 worker 只動自己的資料庫（sd T5）。

## Risks / Trade-offs

- **[R1] 升版窗口內舊版程式把 23 格存成開** → 部署順序是停舊版、升版、起新版（sd T3）。沒有照做時結果就是 S80 的狀態：載入整份拒絕、授權照樣當關，不會越權。acceptance 的人工步驟照「停、升版、起」寫。
- **[R2] 升版修正讓版本加一，升版前開著編輯模式的人下一次儲存拿到版本衝突** → 這是刻意的（決策 3），衝突橫幅與重新載入是既有行為（spec `role-settings`「版本不一致時拒絕儲存並要求重新載入」）。
- **[R3] 任務層沒有資料庫層的保護，直接改資料庫做得出 S80 的狀態** → 這正是 S80 規定整份拒絕載入的情形；授權取交集，不會越權（決策 2）。
- **[R4] migration 的字面清單日後與登錄表分岔** → 已部署的 migration 不再改；一致性測試（決策 4）只守本次的清單等於本次的上限。日後上限或任務層鍵改變時，測試會紅，屆時要另寫新的資料修正 revision，不是改這一支（system-design §給使用者的介面說明「下一個已知呼叫者怎麼呼叫」）。
- **[R5] 換範例格牽動多支測試與 e2e，可能漏改** → tasks 逐檔列出；第 2、3、4 組各自跑全套測試；最後的整合組以 `grep` 確認產品程式與測試裡不再有「審核員 × 匯出資料」被當成可改格。
- **[R6] 測試檔接近 B11 的 400 計數行**（`test_permission_registry.py`、`test_admin_permission_schema.py`、`test_role_matrix_save_rules.py` 都在 300 行以上）→ 新測試放新檔，不往這些檔裡塞；不新增 `EXEMPTIONS`。
- **[R7] 本單改 `backend/app/core/`** → 屬共用層，依 `AGENTS.md` Project Board and Dispatch 不與其他產品單並行。

## Migration Plan

1. **部署**：停舊版 → `alembic upgrade head`（含資料修正 revision）→ 起新版。資料修正在 Alembic 為這次 upgrade 開的交易內；任一敘述失敗整個交易 rollback，版本維持升版前（system-design §資料修正「交易」）。
2. **驗證**：升版後系統管理員開角色設定頁能載入矩陣；23 格帶鎖頭；若升版前有存成開的格，操作紀錄不多一筆、版本比升版前多一。
3. **回滾**：`alembic downgrade -1` 可執行，不還原資料（決策 3）；再把程式退回前一版。退回後的舊程式在畫面上又允許把 23 格存成開，但授權仍取交集（#1019 已在 `main`），不會越權；存成開之後讀矩陣回 `409`，與本單之前的狀況相同。
4. **SQLite 與 PostgreSQL**：兩者都用同一支 revision，差異只在布林與時間的儲存形式，由 SQLAlchemy 依方言處理（system-design §資料模型異動）；整合測試在兩種資料庫上各跑一次。
