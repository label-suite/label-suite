# Clarification

## 檢查範圍

關卡模式：檢查 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md`、`proposal.md` 五份。`specs/`、`design.md`、`tasks.md` 尚未產生，只能對它們檢查的項目標「後續產物」。

本 change 服務 #867「01-04（二）：個人設定頁與帳號區塊」（52 列），由 #727 依 Size gate 拆出；換 Email（#868）與頭像（#866）不在範圍。需求依據是規格 01-04（已依 2026-12-01 的裁定以 `spec-writing` 改寫，commit `43b03f23`，Q24–Q36），加上 #867 本文的移交項目（02-01-S83、01-05-S13／S14／S19／S21、改密碼作廢一次性連結、偶發測試）。

需要維護者決定的題目都已在本關卡之前問完（2026-12-01，記在 #727 的兩則檢查點與 #867 的認領檢查點），技術選擇依維護者授權照建議採用。本關卡沒有新的 Q。

## 檢查結論

| 面向             | 結論                                                                                                                                                                                                                                                                                                                                              | 問題數  |
| :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------ |
| 規格完整性       | 通過：52 列在 proposal 的四個新 capability 與三個修改 capability 內各有落點；移交項目都在範圍；規格書的待釐清已清空，Q1–Q36 沿用不重議。spec delta 逐條對應屬後續產物                                                                                                                                                                             | 1（P2） |
| API Contract     | 通過：七個端點都對到 Scenario；讀用 `account.profile.view`、寫用 `account.profile.edit`，帳號只取自 `grant.principal`；錯誤碼對應失敗 Scenario（`ACCOUNT_CURRENT_PASSWORD_INVALID`、`ACCOUNT_GOOGLE_LINK_FAILED`、`ACCOUNT_GOOGLE_UNAVAILABLE`、422）；operationId 動詞加資源且唯一；Email 只回遮蔽字串；ui-design 的資料來源與 contract 名稱一致 | 0       |
| 邏輯一致性       | 通過：proposal、system-design、ui-design、api-contract 的端點名稱與 `link.` 前綴分流一致；權限不超出 PRD「01 帳號」`R/E (o)`；術語與 glossary 一致。system-design 內部對錯誤類別數量前後不一                                                                                                                                                      | 1（P1） |
| 可行性           | 通過：Google OIDC、session 撤銷、`invalidate_open_for_user`、`worker_session` 都已存在；新增 `users.google_email` 與 `account_notification_preference` 有 Alembic 計畫；SQLite 的 down 不得重建 `users`（T2）已列入測試；router 與 schemas 拆成套件後的 import 契約（T5）在實作時驗證，失敗就停                                                   | 0       |
| 邊界情況         | 通過：現有密碼錯誤不計入登入鎖定；改密碼全有全無（01-05-S21，以建構子注入失敗的協作者驗證，不 monkeypatch）；Google 連結的每種失敗同一回應；部署沒設 Google 時區塊不顯示、開始端點回 409；四種畫面狀態與送出中防重送在 ui-design 都有                                                                                                             | 0       |
| 跨功能影響       | 通過：`login-session` 新增「只撤銷其他裝置」；Google 登入沿用流程並在每次登入更新 `google_email`；`auth-guard` 的回程頁例外；字典、ER、`backend-modules`、`error-codes`、`endpoint-authorization` 已在規劃時改好，`pnpm check:er` 通過；匿名化日後要清 `google_email`（T4）已記錄                                                                 | 1（P2） |
| 可測試性         | 通過（Scenario 名稱沿用屬後續產物）：每列都可由 pytest、Vitest 或 Playwright 驗；semgrep 測試邊界由注入點滿足                                                                                                                                                                                                                                     | 0       |
| 規格範圍         | 通過：不改 `00-prd.mdx`、`design/prototype/`；換 Email 與頭像已排除，只留給 #868 的接縫說明                                                                                                                                                                                                                                                       | 0       |
| 任務設定驅動     | 通過：通知事件是設定式清單（`app/core/notification_events.py`），新增事件不改核心流程（Hard Rule 5）                                                                                                                                                                                                                                              | 0       |
| 測試集答案不外露 | 通過：不新增標記員可到達的答案資料（Hard Rule 6）                                                                                                                                                                                                                                                                                                 | 0       |

## 決議（Q）

本關卡沒有新的 Q。下列是本 change 依循的既有裁定，留痕以便後續產物引用：

- **維護者裁定（2026-12-01）**：規格 01-04 Q24–Q36；頭像拆到 #866、換 Email 拆到 #868；通知六事件由本單建成設定式清單、#740 再接（#727 檢查點）；G-59 失敗橫幅的位置與字面（Ready gate 對照紀錄）
- **依授權採用的建議（2026-12-01）**：其餘區塊骨架為標題列加灰色佔位；Google 回程頁移出 `PublicOnlyRoute`、依 `link.` 前綴分流（T1）；Email 由後端遮蔽、規則見 api-contract（T3）；開關補可見焦點外框並抽成共用元件；連結前保留 info toast；橫幅字面以 prototype 為準；姓名超過 100 字與沒有回應沿用已上線的文案；SQLite 的 down 用原生 `DROP COLUMN`（T2）；事件鍵名稱見 api-contract（T6）；改密碼不加 `credential_version`，靠 ADR-004 D2 的每個請求重讀登入狀態擋下其他裝置（T7）

## 已修正（P）

| 編號 | 位置                                               | 問題                                                                                                                                 | 修正                                                                                        |
| :--- | :------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------ |
| P1   | `system-design.md` §常駐文件異動 `service/` 檔案表 | 寫「`errors.py`（十三個）」，與同檔 §元件清單「加兩個錯誤」、api-contract 的兩個新錯誤碼不一致                                       | 交 `sd` 改成與 api-contract 一致；specs 與 tasks 以 api-contract 為準                       |
| P2   | `proposal.md` §Modified Capabilities               | `frontend-routing` 有逐頁的頁面標題 Scenario（`/account/login`、`/account/register` 等），新頁 `/account/profile` 也需要；沒列為修改 | 交 `planner` 在 specs 為 `frontend-routing` 加 delta（個人設定頁的標題），proposal 同步列入 |

## 移出本次的驗收標準

#867 的 52 列都在本次範圍。01-04 另外 39 列在拆單時分給其他子單；為了讓 `check:scenarios` 與覆蓋表有去處，`scenario-ledger.json` 照移出處理（主 session 2026-12-01 依授權決定，規劃者提出）：

| 規格頁 | Scenario                                                       | 接手 issue |
| :----- | :------------------------------------------------------------- | :--------- |
| 01-04  | S17～S36、S73、S76、S78～S84、S87、S89、S91（換 Email，32 列） | `#868`     |
| 01-04  | S11～S16、S62（頭像，7 列）                                    | `#866`     |

兩張子單本文已列出各自的列，`ops` 不必再補移交清單。

## 交給後續產出

- **specs**：新 capability `account-profile`、`account-password-change`、`notification-preferences`、`google-account-link`；修改 `login-session`、`account-login`、`auth-guard`、`frontend-routing`（P2）。每條 requirement 的來源寫規格頁編號、章節與 Scenario 名稱；Scenario 名稱照抄 01-04 驗收標準；含 02-01-S83 與 01-05-S13、S14、S19、S21。
- **design**：照 system-design；寫明 T2、T5、T7 的風險與取捨，以及留給 #868 的接縫（`invalidate_open_for_user`、`revoke_all`／`revoke_others` 的重用點）。
- **tasks**：
  - `[@dba]` 一個 Alembic revision（`users.google_email`、`account_notification_preference`），兩種資料庫 up／down／up，SQLite 的 down 不重建 `users`
  - `[@backend-developer]` 七個端點與 service、`GoogleOidcFlow` 抽出、`revoke_others`、`notification_events` 註冊表、router 與 schemas 拆套件、OpenAPI 匯出與 Orval 重產；依實作校正 `backend-modules`、`error-codes`、`endpoint-authorization`、資料表字典
  - `[@frontend-developer]` `/account/profile` 頁、各區塊、Google 回程分流、`components/ui/switch.tsx`、02-01-S83、`reset-password-view.test.tsx:592` 的 `waitFor`；依實作校正 `frontend-routes.mdx`
  - `[@technical-writer]` `docs/product/roadmap.mdx` §排序依據與決策紀錄：#727 拆成 #866、#867、#868，以及 #757、#728 的 blocked-by 變動
  - 測試遵守 semgrep `test-boundaries`：整合測試不替換 `app` 內的物件，以注入點代替
