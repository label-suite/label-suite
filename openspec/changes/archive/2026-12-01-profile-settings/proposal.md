# Proposal

## Why

登入、註冊、設定密碼與登入狀態安全（01-01～01-05）都已上線，但登入後的使用者還沒有地方管理自己的帳號：側欄的「個人設定」連結指向一個不存在的頁面，改姓名、改密碼、設定通知與連結 Google 帳號都做不到；規格 01-05 的「改密碼只踢掉其他裝置」「連結 Google 讓所有裝置重新登入」「改動要麼全部生效要麼全部不生效」也因為沒有入口而一直無法驗收（#726 已把這四條移交）。

本單是 #727 依 `AGENTS.md` Size gate 拆出的 #867（#727 加上 2026-12-01 裁定後有 84 列，超過門檻 75）：先做個人設定頁的骨架與其中 65 列驗收標準，換 Email（#868）與頭像（#866）要接在這一頁上，必須排在本單之後。

## What Changes

範圍是規格 01-04 的 65 列：頁面的內容（S01–S04、S68）、個人資料不含頭像（S05–S10、S60）、偏好設定（S46–S48、S61）、密碼設定（S37–S45、S85、S86）、通知設定（S49–S53、S90）、連結 Google 帳號（S63–S67、S69–S72、S74、S75、S77、S88）、語言切換（S54、S55）、不同螢幕寬度的呈現（S56–S58）、送出後平台沒有回應（S59），以及 2026-12-01 裁定新增的 S92–S104。

- **個人設定頁**：新增 `/account/profile`，登入後外殼內，三種系統角色權限相同；含個人資料、偏好設定（外觀三選一、語言）、密碼設定、通知設定、連結 Google 帳號（部署沒設定 Google 時不顯示）五個區塊；接上工作頁籤（個人設定視為沒有未儲存狀態）。
- **新增七個端點**（`account` 模組，operationId 以 `api-contract.md` 為準）：`getCurrentProfile`、`updateCurrentProfile`、`updateCurrentPassword`（`204`）、`getNotificationPreferences`、`updateNotificationPreferences`、`createGoogleLinkAuthorization`（開始連結）、`createGoogleLink`（完成連結，`204`）。路徑與 body 都不帶帳號識別碼，只能動自己的帳號。
- **個人資料**：姓名（1–100 字）與聯絡方式可改；Email 唯讀且由後端遮住一部分；改姓名成功後側欄立刻跟著變。
- **改密碼／補設密碼**：有本地密碼時驗證現有密碼；輸錯不計入登入鎖定，但改密碼與開始連結 Google 會依登入狀態合計嘗試次數，十次後暫停 30 分鐘並回 `429 ACCOUNT_REAUTH_LIMITED`。成功後撤銷**其他**裝置、保留這一台，並與改動同一筆交易作廢該帳號所有未使用的一次性連結（#724 的 `invalidate_open_for_user`）。
- **通知設定**：把規格 07-04 事件清單的前六列做成設定式清單（不寫死在畫面），每個事件可分別開關站內與電子郵件；沒有寄信服務時電子郵件欄照常可存。#740 之後沿用這份清單與偏好。
- **連結 Google 帳號**：有本地密碼時先在個人設定輸入並驗證現有密碼，正確才前往 Google；完成後清掉本地密碼並撤銷**所有**裝置（含這一台，回登入頁、不顯示說明）；不提供解除；失敗、取消或 Google 帳號已連到別人一律回個人設定並顯示同一句說明（G-59，維護者 2026-12-01 核可），不透露該帳號屬於誰；連結不作廢一次性連結。記下 Google 的 Email 供顯示，之後每次用 Google 登入時更新。
- **現有密碼嘗試上限**：改密碼與開始連結 Google 共用以登入狀態為範圍的計數；使用 Redis database 2、`reauth-limit:v1:` 鍵前綴，store 無法使用時 fail-open 並留下不含敏感資料的警告。
- **同時寫入衝突**：改密碼、補設密碼或完成連結 Google 若因帳號已被另一筆操作改過而無法條件式寫入，整筆 rollback 並回 `409 ACCOUNT_UPDATE_CONFLICT`；前端保留表單並顯示既有的暫時無法回應說明。
- **修改 Google 回程頁**：`/account/google/callback` 移出 `PublicOnlyRoute`，依 `state` 的 `link.` 前綴分流登入與連結；`createGoogleSession` 拒收連結用途的流程 cookie（正常登入碰不到）。
- **資料模型**：`users` 新增 `google_email`、新增表 `account_notification_preference`，一個新的 Alembic revision，SQLite 與 PostgreSQL 都要能升降；`account` 的 router 與 schemas 拆成套件（行為不變）。
- **從 #727 移交的驗收**：`02-01-S83` 換頁再回來語言不變（原 #722）；`01-05-S13`、`S14`、`S19`、`S21`（原 #726）；`reset-password-view.test.tsx` 偶發失敗，標題斷言改包 `waitFor`（原 #725，測試修正，非行為）。
- **元件**：`components/ui/switch.tsx` 補 `:focus-visible` 外框並在 `/dev/gallery` 加各狀態與完整性測試（ui-design 待決 4）。

**BREAKING**：無。七個端點都是新增；`createGoogleSession` 的 request、response 與錯誤碼不變，`getGoogleAuthorization`、`getAuthOptions`、`getCurrentSession` 不改。

**不在本單**：換 Email（#868）、頭像（#866，blocked-by #758、#867）、管理員改別人的 Email 與停用帳號（#728）、通知的產生與送達與 `07-04-S08`（#740）、解除 Google 連結、裝置清單與遠端登出、外觀跨裝置同步、稽核紀錄。本單不改 `docs/specs/` 與 `design/prototype/`。

### 引用的需求來源

- 規格 01-04（`docs/specs/01-account/04-profile.mdx`）：§頁面的內容、§個人資料、§偏好設定、§密碼設定、§通知設定、§連結 Google 帳號、§語言切換、§不同螢幕寬度的呈現、§送出後平台沒有回應、§業務流程（改個人資料、改密碼、連結 Google 帳號）、§卡控機制、§邊界情況、§驗收標準 65 列、§已確認決議 Q1–Q40 中屬本單者（Q25–Q28、Q33、Q35、Q37–Q40，與 Q29 連結 Google 的那一半；Q9 為沒有回應統一說法）
- 規格 01-05 §帳號被改動時登入狀態失效、§沒有本地密碼的帳號、§已確認決議 Q4、Q9、Q16、Q18；Scenario `01-05-S13`、`S14`、`S19`、`S21`
- 規格 01-03 §連結無法使用 第 5 條、Q7、Q10；01-02 §填寫與送出（密碼規則）、Q4（姓名 1–100 字）；01-01 §用 Google 帳號登入；06-01 §資料欄位 姓名；07-01 §語言切換、§外觀切換、§通知；07-02 §頁籤的標題 第 2 條、Q2；07-04 §規格 第 4 條與事件清單第 1–6 列、Q4；02-01 `02-01-S83`
- `docs/specs/00-prd.mdx` §權限矩陣「01 帳號」；資料規劃 `data-table-dictionary.mdx` §`users`、§`account_notification_preference`（候選，非需求依據）
- 待決問題：system-analysis 原 14 條已全數決議（#727 留言與規格 Q24–Q36）；system-design T1–T7、ui-design 待決 1–6 皆已定案，本提案沒有新增未決項

## Capabilities

### New Capabilities

- `account-profile`：個人設定頁的骨架與進入、離開（含未登入帶到登入頁、沒有任何改角色或停用的操作）、個人資料（姓名、聯絡方式、遮蔽的唯讀 Email）、偏好設定與語言切換（外觀三選一、換頁語言不變）、不同螢幕寬度、送出後平台沒有回應；`getCurrentProfile`、`updateCurrentProfile`
- `account-password-change`：已登入者改密碼與沒有本地密碼時補設一組（`updateCurrentPassword`）：現有密碼驗證、不計入登入鎖定但受每段登入狀態的嘗試上限約束、密碼組成規則、成功後保留這一台並作廢一次性連結、與改動全有全無、同時寫入衝突回 `409 ACCOUNT_UPDATE_CONFLICT`
- `notification-preferences`：通知設定的事件清單（設定式、六個事件）與每個事件的站內／電子郵件偏好的讀取與儲存（`getNotificationPreferences`、`updateNotificationPreferences`），不含通知的產生與送達
- `google-account-link`：從個人設定連結 Google 帳號的開始與完成（`createGoogleLinkAuthorization`、`createGoogleLink`）、有本地密碼時先確認現有密碼並與改密碼共用每段登入狀態的嘗試上限、顯示用 Google Email、Google 帳號已連到別人與驗證失敗的統一回應、成功後清掉本地密碼並讓所有裝置重新登入、不提供解除、部署沒設定 Google 時不顯示、同時寫入衝突回 `409 ACCOUNT_UPDATE_CONFLICT`

### Modified Capabilities

- `login-session`：新增「改密碼只撤銷其他裝置、保留目前這一台」；連結 Google 沿用撤銷全部；改密碼與連結 Google 的事件、登入狀態撤銷、一次性連結作廢（僅改密碼）同進同退（`01-05-S13`、`S14`、`S19`、`S21`）
- `account-login`：Google 流程 cookie 多帶用途（登入／連結），登入流程拒收連結用途；已連結帳號用 Google 登入時更新顯示用的 Google Email；回程頁依 `state` 的 `link.` 前綴分流，連結成功後回登入頁不顯示說明
- `auth-guard`：`/account/google/callback` 不再屬於「已登入者被導走」的頁面，已登入者的連結回程可進入並由頁面自行分流
- `frontend-routing`：「每頁設定瀏覽器標題」加入個人設定頁（「Label Suite — 個人設定」／`Label Suite — Profile Settings`，字面依 `design/prototype/pages/account/profile.html` 的 `<title>` 與 `pageTitle`）（clarification P2）

## Impact

- **後端**（`backend/app/modules/account/`）：router 與 schemas 套件化；新增 `profile`、`password_change`、`notification_preferences`、`google_link`、`google_flow`（抽出 `GoogleOidcFlow`）等 service 與 `NotificationPreferenceRepository`；`SessionService.revoke_others`、`revoke_all_except`；`core/notification_events.py`；`errors.py` 新增本單的錯誤類別；`core/openapi.py` 的 `_IRREGULAR_SINGULARS` 加 `preferences`。不新增環境變數、背景工作或每日工作。
- **資料與 migration**：`users.google_email`、`account_notification_preference`；先改 `data-table-dictionary.mdx` 再同步 `database-schema.er.json` 並跑 `pnpm check:er`（已通過，欄數 382 → 383）；Alembic down 在 SQLite 以原生 `DROP COLUMN` 或 `recreate="never"` 處理（system-design T2），`test_migrations.py` 在有參照列時驗 up → down → up；匿名化清 `google_email` 屬日後的 change（T4）。
- **API 與契約**：七個新 operationId（兩個 `204` 為 envelope 例外）；`openapi.json` 與前端生成程式同步；`require_permission` 讀用 `account.profile.view`、寫用 `account.profile.edit`。
- **前端**：`pages/account-profile/`、`features/account-profile/`；`GoogleCallbackPage` 分流與 G-59 橫幅；`components/ui/switch.tsx` 與 `/dev/gallery`；語言檔 zh-TW／en 新增鍵；`/dev/tabs/pages/profile` 夾具與真頁並存或移除由實作決定；修正 `reset-password-view.test.tsx:592`。
- **常駐文件**：`backend-modules.mdx`（規劃階段已改，依實作校正）、`frontend-routes.mdx`（新增 `/account/profile`、修改回程頁守門）、`error-codes.mdx`（兩個新錯誤碼等）、`endpoint-authorization.mdx`（七個新端點）、`data-table-dictionary.mdx` 與 `database-schema.er.json`。
- **roadmap 同步**（依 `AGENTS.md` Dependencies，本單 PR 內做）：`docs/product/roadmap.mdx` §排序依據（個人設定由一張拆為 #867、#868、#866；#866 與 #868 blocked-by #867，#866 另 blocked-by #758；#757、#728 改為被本單擋住，#728 另被 #868 擋住）與 §決策紀錄新增一列，記錄 2026-12-01 依 Size gate 拆分 #727 與 #866、#868 的插入，並連到 #727、#866、#867、#868。
- **驗收帳本**：`scenario-ledger.json` 的 `01-05-S13`、`S14`、`S19`、`S21` 由 `moved` 改由本單承接（`S15` 屬 #868）。
- **相依單**：前置 #726（已合併）；擋住 #868、#866；與 #740（通知偏好的讀取端）、#728（管理員端）有接縫。
