# Proposal

本份是 change `reset-password`（Issue #724，規格 01-03 用一次性連結設定密碼）的提案。範圍、設計與契約分別以 `system-analysis.md`（下稱 SA）、`system-design.md`（下稱 SD）、`ui-design.md`（下稱 UI）、`api-contract.md` 為準，這裡只收斂成「為什麼做、改了什麼、動到哪些 capability」，不重抄上游。

**決定來源與狀態**：本份初稿寫在 clarification 之前，正文的題號（SA #1–#20、T1–T16、UQ-1–UQ-8，以及 S1–S7、M1–M3、D1–D23）標的是當時上游採用的暫用值。這些題目已全部由 `clarification.md` 定案（Q10 的畫面另待維護者確認 artifact），題號與決議的對照見 [§待決問題](#待決問題)；正文與決議不同的地方以 `clarification.md` 為準，已在下文改寫的有：排不進佇列的那次照算、不撤回新連結（D1、D2），以及納入 #723「已有帳號」信的申請頁連結（D18）、信中連結不帶種類標記且未確認與失效狀態一律用重設標題（D24，取代 D15）。

## Why

登入頁的「忘記密碼？」已經連到 `/account/forgot-password`，但那個路徑沒有頁面（`account-login` Scenario「點忘記密碼前往重設」；Issue #724 §從 #719 移交的驗收）。忘記密碼的人目前沒有任何方法拿回帳號；06-01 的受邀者也沒有地方用設定密碼連結設定密碼，而規格 01-03 Q6 把這個畫面劃給本頁。PRD §專案範圍 §範圍內 與 §Site Map 把「用一次性連結設定密碼（所有人）」列在 01 帳號，規格 01-03 已定案（§待釐清 寫明沒有未決問題）。#723 已做出一次性連結的失效面板、錯誤碼 `ACCOUNT_LINK_UNUSABLE`、信中連結的對外網址與收信替身，#756 的寄信能力也已落地，前置條件都已具備，所以現在交付。

## What Changes

**申請頁 `/account/forgot-password`（規格 01-03 §申請重設密碼、§送出中的狀態、§語言切換、§不同螢幕寬度的呈現；UI §頁面與路由）**

- 新增申請頁：Email 欄只檢查必填（01-03 §申請重設密碼 第 2 條）；送出中全頁不可互動（Q9）；送出後一律顯示同一句通用訊息與「返回登入」，不論那個 Email 有沒有帳號、是否被次數上限擋下、信有沒有寄出（第 5、7、9 條，Q5、Q8；SA #6、#9、#11 暫用值）；連不上平台或收到 `5xx` 時顯示「平台暫時沒有回應，請稍後再試。」並保留已填的 Email（第 8 條；#723 clarification Q8）
- 已登入的人開這一頁，以取代歷史紀錄的方式前往儀表板（01-03 §使用角色 說明；01-01 Q3）

**設定密碼頁 `/account/reset-password`（規格 01-03 §設定新密碼、§連結無法使用、§使用角色 末條、Q6；UI §元件樹 › 重設頁）**

- 新增設定密碼頁，重設的人與受邀者共用同一條路由與同一個頁面元件，只有文案不同（Q6；UI §頁面與路由）。頁面從網址片段讀出權杖後立刻把它從網址清掉（#723 clarification D4）
- 開頁時先檢查連結（不消耗連結），能用才顯示兩個密碼欄（01-03 §業務流程 `用連結設定新密碼` 第 1 步；SA #19 暫用值）；檢查中顯示骨架（UQ-2），檢查沒有回應時顯示可重試的狀態，不顯示成失效面板（UQ-3）
- 兩個密碼欄、常駐的組成規則提示、各自切換顯示、送出中、平台沒有回應時保留已填（01-03 §設定新密碼、Q3、Q5）
- 成功面板與「前往登入」；重設版多一句「所有裝置的登入狀態都已失效」（Q4；SA #5 暫用值），受邀版用「設定密碼」系列文案、不放那一句（SA #3、#4 暫用值；UQ-7）
- 連結不能用時：兩欄不出現，顯示 #723 做好的共用失效面板、「連結無法使用，請重新申請」與「重新申請」→ 申請頁，過期、已用過、被作廢不分原因（01-03 §連結無法使用、Q2、Q10、Q11）；也不分連結種類，檢查中、檢查沒有回應與連結無法使用時卡片標題與頁籤一律是「重設密碼」，只有檢查回可用且用途是受邀時才換成受邀者文案（01-03 §資料欄位「連結的種類」；clarification D24）
- 已登入的人開這一頁，在讀出連結之前就前往儀表板，連結不被使用、仍然有效（01-03 §使用角色 說明；SA #18 暫用值）。這與 `/account/verify-email` 不經守門的做法相反

**三個新端點（`api-contract.md` §端點總覽；全部新增，既有端點不變）**

- `createPasswordResetRequest`（`POST /api/v1/password-reset-requests`）：一律回 `202`、`data` 為空物件，有帳號、沒有帳號、帳號停用或匿名化、超過每小時 5 次、寄不出信、沒有設定寄信服務，回應的位元組都相同（01-03 第 5、7、9 條、Q5、Q8；01-05 §登入與申請的嘗試次數；SA #2、#6、#7、#13 暫用值；T3、T4、T12）。帳號可用時作廢它所有可用的連結並產生一條 30 分鐘的重設連結（01-03 Q1、Q7；SA #15 暫用值）；重設密碼信在回應送出之後才排入（T1）
- `createPasswordLinkCheck`（`POST /api/v1/password-link-checks`）：只讀，能用回 `200` 與 `purpose`（`reset`／`invite`），不能用回 `400 ACCOUNT_LINK_UNUSABLE`，不帶用途、不說明原因（01-03 Q2；SA #17、#19 暫用值；T6）
- `createPasswordLinkRedemption`（`POST /api/v1/password-link-redemptions`）：一筆交易內使用連結、寫入新密碼雜湊、`credential_version` 加一、作廢這個帳號其餘的連結、撤銷這個帳號全部的登入狀態，任何一步失敗全部回到原狀；回 `200` 與 `purpose`，不發也不清 cookie（01-03 §設定新密碼、Q3；01-05 §四種改動讓所有裝置重新登入、§業務流程 `安全事件撤銷` A1、E1、Q9；SA #4、#15 暫用值；T9、T10）。密碼規則與註冊同一套（01-03 Q3）
- 檢查與兌換兩個端點加進跨站偽造防護的放行清單，放行端點由五個變七個；申請照預設驗證（T5）
- **沒有新增錯誤碼**：一次性連結沿用 `ACCOUNT_LINK_UNUSABLE`（`api-contract.md` §常駐文件異動）

**一次性連結與信（SD §連結權杖與連結形式、§重設密碼信）**

- 重設連結 30 分鐘、受邀連結 24 小時（後者由 #728 寫入），只能用一次；同一個帳號同一時間只有一條可用的連結，不分用途（01-03 Q1、Q7；06-01 §規格 › 邀請新帳號；SA #15 暫用值）
- 使用的當下帳號停用或已匿名化，當成連結不能用（01-03 §連結無法使用 第 5 條；SA #17 暫用值）
- 信中連結形式 `{PUBLIC_BASE_URL}/account/reset-password#token=<token>`，重設與受邀連結相同、都不帶種類標記；種類只由檢查的回應決定（UQ-1、T7；clarification D24）
- 重設密碼信中英雙語、只含一條連結、不寫有效期與帳號狀態（SA #8 暫用值，比照 01-02 Q16）；沒有設定寄信服務時連結走 `mail-delivery` 的專用管道，`PUBLIC_BASE_URL` 沒設時只記路徑加片段（01-03 Q5；SA #12 暫用值）
- 設定密碼信的組成與寄出、受邀連結的產生都**不在本次**（SA #14、T8，屬 #728）
- #723 的「已有帳號」說明信加一條通往申請頁的連結（不含權杖；clarification D18）

**資料（SD §資料模型異動）**

- 一個可逆的 Alembic revision 建立兩張表：落地字典的候選表 `account_password_token`（`id` 改 `uuid`，加部分唯一索引「每個帳號最多一條可用連結」；T6、SA #15），與新表 `account_password_reset_request`（正規化後的 Email 與時間，用來計次，沒有 FK；T2）。字典與 ER 已在規劃階段同步（SA #20）

**從 #719 移交的驗收**

- 規格 01-01 Scenario「點忘記密碼前往重設」的到達端：點了之後到達申請頁並看到表單

**不在本次**

- 06-01 的新增帳號、重發設定密碼信、設定密碼信的組成與寄出、「信未寄出」標記與異動紀錄（#728）
- 01-04 改密碼與換 Email（#727），以及它們觸發的連結作廢（SA #17、T16：本次提供作廢能力，由 #727、#728 呼叫）
- 01-05 登入失敗鎖定（#726）；兩張新表的全域清除排程（T13）
- 重設與設定密碼的稽核紀錄、通知系統管理員（規格沒有要求）
- 任何 `docs/specs/`、`docs/specs/00-prd.mdx` 與 `design/prototype/` 的修改

**破壞性變更**

- 對外 API：無。三個端點都是新增，既有端點的路徑、欄位與 operationId 不變（`api-contract.md` §端點總覽）
- 部署設定：無新設定；沿用 `PUBLIC_BASE_URL` 與寄信設定
- 資料庫：新增兩張表；`downgrade` 刪表，會丟掉還沒用過的連結與一小時內的計次，`users` 不受影響（SD §資料模型異動）

## Capabilities

### New Capabilities

- `password-reset`：用一次性連結設定密碼的完整行為，重設與受邀兩種連結都在內——申請頁的必填檢查、送出中、一律同一句的通用訊息與平台沒有回應；申請不透露帳號是否存在、每個 Email 每小時 5 次、哪些帳號會產生連結；重設連結的效期、單次、作廢與「每個帳號一條可用連結」；設定密碼頁的開頁檢查、檢查中與檢查沒有回應、兩欄與組成規則、成功面板（重設版與受邀版）、失效面板；成功後所有連結作廢與所有裝置失效；重設密碼信的內容與沒有寄信服務時的去處；兩頁的守門、語言切換與三種寬度；三個端點的欄位、錯誤、遮蔽與 Hard Rule 6 隔離。來源：規格 01-03 全頁（Q1–Q19 與 53 條 Scenario）；01-01 Scenario「點忘記密碼前往重設」；01-05 §登入與申請的嘗試次數、§Email 的識別規則、§四種改動讓所有裝置重新登入；06-01 §規格 › 邀請新帳號（連結使用端）；PRD §使用者角色、§專案範圍

### Modified Capabilities

- `auth-guard`：MODIFIED「已登入的人不會看到只給未登入的人的頁面」加 `/account/forgot-password` 與 `/account/reset-password`（01-03 §使用角色 說明；SA #18）
- `login-session`：ADDED「用一次性連結設定密碼成功後所有裝置重新登入」（對應 01-05 Scenario「密碼重設成功後所有裝置重新登入」；SA #16 本次驗收）；MODIFIED「只有真正的登出才記成登出」列舉的安全撤銷加「用連結設定密碼」（01-05 Q9）。受邀者同樣撤銷（01-03 Q15，01-05 Scenario「受邀者設定密碼成功後所有裝置重新登入」）
- `csrf-protection`：MODIFIED（含改名）「五個登入相關的寫入端點放行」→ 七個，加 `POST /api/v1/password-link-checks`、`POST /api/v1/password-link-redemptions`，並明定 `POST /api/v1/password-reset-requests` 照預設驗證（T5）
- `frontend-routing`：MODIFIED「每頁設定瀏覽器標題」加申請頁（「忘記密碼」／`Forgot Password`）與設定密碼頁（「重設密碼」／`Reset Password`；只有檢查確認是可用的受邀連結後為「設定密碼」／`Set Password`，clarification D24）；MODIFIED「正式建置含登入相關頁面且不含開發頁與測試替身」加兩頁
- `frontend-i18n`：MODIFIED「介面文字只取自語言檔」的 `auth` 範圍加兩頁；MODIFIED「後端回的訊息原樣顯示」的帳號頁清單加兩頁（橫幅與面板只顯示語言檔的句子）
- `database-migration`：ADDED「密碼連結與重設申請兩張表在兩種資料庫上可升可降」；MODIFIED「檢查不得因資料模型未載入而空洞通過」的已落地底線表清單加 `account_password_token`、`account_password_reset_request`
- `e2e-testing`：ADDED「重設密碼旅程」：從登入頁點「忘記密碼？」、送出申請、從收信替身取得重設連結、設定新密碼、以新密碼登入；ADDED「設定密碼頁以測試資料產生的連結驗證」：受邀連結與過期連結（clarification D6）；MODIFIED「自行註冊旅程」：已有帳號的信唯一的連結指向申請頁（D18）
- `self-registration`：MODIFIED「兩種信的內容」與「兩條 Email 路徑的回應與工作量相同」：說明已有帳號的信由「MUST NOT 含任何連結」改為只含一條通往申請頁、不帶權杖的連結（clarification D18；01-02 Q16 寫明信件內容不在規格頁定義，不改 `docs/specs/`）。共用失效面板與「重試」面板改名只是實作，不改 `self-registration` 的需求

**確認不修改**

- `mail-delivery`：本次只是消費者（排入背景、專用管道、紀錄欄位限制），種類 `password_reset` 符合既有格式，沒有需求改變；排信時機（clarification Q8）是呼叫端的事
- `account-login`：「點忘記密碼前往重設」的出發端需求字面不變，到達端寫在 `password-reset`
- `user-management`：「設定密碼連結 24 小時、單次、作廢」與「過期、已使用或已作廢一律回覆『連結無法使用』」維持；06-01 改寫的「可重新申請，或請系統管理員重發」只在規格頁的邊界情況與 Q&A，主規格沒有對應條文；連結使用端的行為寫在 `password-reset`
- `runtime-config`：沒有設定寄信服務時 `PUBLIC_BASE_URL` 可以不設，現有需求已涵蓋（SA #12）
- 不另抽 `one-time-link` capability：#723 clarification D10 留給本次決定；本次失效面板的句子與錯誤碼沒有變，兩個 capability 各自寫自己頁面的行為即可

## Impact

- **後端**：`app/modules/account/` 的 router、schemas、repository、models；新增 `service/password_reset.py`、`password_reset_mail.py`、`password_link.py`；`errors.py` 只改說明；`app/core/csrf.py` 放行清單；一個 Alembic revision（SD §目錄）；另改 `service/registration_mail.py`（clarification D18）
- **前端**：新增 `pages/account-forgot-password/`、`pages/account-reset-password/`，`features/auth/` 下的申請表單、設定密碼表單、控制器與共用的 `one-time-link-token.ts`；`VerifyRetryPanel` 改成呼叫端傳句子的 `OneTimeLinkRetryPanel`；擴充 `FormErrorBanner`、`StatePanel`；匯出 `RESET_REQUEST_PATH`、新增 `RESET_PASSWORD_PATH`；`router.tsx` 兩條路由包在 `PublicOnlyRoute`；`auth` 語言檔中英兩份（UI §元件樹、§i18n 字串）
- **API 契約**：`openapi.json` 新增三個 operation 與七個 component，經 `api:generate` 重新產生前端 client 與 MSW mock
- **測試**：後端兩種資料庫的單元與整合測試（含兩條 Email 路徑的回應位元組與呼叫序列相同、`enqueue` 只在回應之後被呼叫，T12）；前端元件測試；e2e 重設旅程，`e2e/shared/account_db.py` 加 `invite`、`expire-link` 兩個指令（T8）
- **常駐文件**（規劃階段已由 `sd`、`ui-ux` 先改，實作後由寫那段程式的角色校正）：`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`、`data-table-dictionary.mdx`、`database-schema.er.json`
- **規則與 ADR**：ADR-003 決策紀錄補一列：申請重設以 `BackgroundTasks` 在回應之後發布一次 `.delay()`（clarification Q8）
- **依賴**：無新套件；沿用 #756 的寄信能力、#719 的登入狀態與守門、#723 的一次性連結元件與密碼規則
- **後續功能**：#728 依 T7 的連結形式產生受邀連結、寫入 `account_password_token`；#727、#728 在換 Email、改密碼時呼叫作廢（T16）；#728 處理「設定密碼狀態」把只用 Google 的帳號誤判的問題（T15）
- **Hard Rule 5、6**：不適用。流程與任務類型無關；三個端點與重設密碼信都不讀任務、資料集、標記或答案（`api-contract.md` 各段 §測試集答案隔離；SD §權限檢查點）

## 待決問題

本份初稿列的待決題已全部交給 `clarification.md` 定案，本節只留對照，決議內容、理由與回修位置以 `clarification.md` 為準。規格需求的決議已以 `spec-writing` 回寫 `docs/specs/01-account/03-reset-password.mdx`（與 01-05、06-01 相關列），引用時用 01-03 的題號。

| 本份編號              | 合併自               | 定案位置（`clarification.md`）                      | 01-03 題號 |
| :-------------------- | :------------------- | :-------------------------------------------------- | :--------- |
| S1 受邀者失效去向     | SA #1、§需求矛盾 1–2 | Q1                                                  | Q12        |
| S2 哪些帳號寄信       | SA #2、§需求矛盾 3   | Q2                                                  | Q13        |
| S3 受邀者文案         | SA #3、UQ-7          | Q3                                                  | Q14        |
| S4 受邀者是否撤銷全部 | SA #4                | Q4                                                  | Q15        |
| S5 所有裝置那一句     | SA #5                | Q5                                                  | Q16        |
| S6 第 6 次申請的畫面  | SA #6                | Q6                                                  | Q17        |
| S7 兩封信的內容       | SA #8                | Q7                                                  | Q18        |
| M1 回應之後排信       | T1                   | Q8（ADR-003 決策紀錄補一列）                        | —          |
| M2 計次表的 PII 保留  | T13                  | Q9                                                  | —          |
| M3 檢查沒有回應的重試 | UQ-3                 | Q10（待維護者確認 artifact）                        | —          |
| D1–D23                | 見初稿各列           | §依上游建議定案的技術預設 D1–D23（D3 即 01-03 Q19） | Q19（D3）  |
| D24（規劃審查新增）   | D15、UQ-1            | §依上游建議定案的技術預設 D24（取代 D15）           | —          |

**仍未結束的事項**：

- Q10 的重試狀態畫面要等維護者在 Issue #724 確認 artifact（依 D24 只需看 R1、R2、R4）；確認前 PR 不合併，其餘照常實作（`tasks.md` 第 9 組）
- `account_password_token` 的保留期限仍待資料表字典 D3，兩張表的全域清除排程併入 #726；不影響本次範圍
