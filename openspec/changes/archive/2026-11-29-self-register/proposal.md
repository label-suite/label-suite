# Proposal

本份是 change `self-register`（Issue #723，規格 01-02 註冊）的提案。範圍、設計與契約分別以 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md` 為準，這裡只收斂成「為什麼做、改了什麼、動到哪些 capability」，不重抄上游。

**決定來源與狀態**：本份的待決問題已在 `clarification.md` 全部決議或定案（見 [§待決問題](#待決問題)）。規格需求類的決議由維護者 2026-11-28 逐題回答，已以 `spec-writing` 回寫 `docs/specs/01-account/02-register.mdx`（新增 Q11–Q21）與 `05-login-state.mdx`（§登入與申請的嘗試次數 加自行註冊一列）；以下引用規格決議時用 01-02 的題號，技術預設用 clarification 的 D1–D16。

## Why

平台目前唯一能建立帳號的路是部署時的 Seeder 初始化指令，登入頁上的「前往註冊」點下去沒有頁面（`system-analysis.md` §共用的資料）。規格 01-02 已定案，PRD §使用者角色 §角色清單 與 §專案範圍 §範圍內 都把「有設定寄信服務時自行註冊」列為平台成員加入平台的兩條路之一；共用寄信能力（#756）已落地、01-03 一次性連結（#724）排在本張之後並要沿用本次做出的「連結無法使用」面板與信中連結的對外網址，所以現在要交付自行註冊的完整流程。

## What Changes

**註冊頁 `/account/register`（規格 01-02 §註冊頁、§填寫與送出、§驗證信已寄出、§語言切換、§不同螢幕寬度的呈現）**

- 新增註冊頁，依登入頁設定的 `selfRegistrationEnabled` 顯示兩種樣子之一（規格 01-02 §註冊頁 第 7 條、Q10；`ui-design.md` §畫面狀態）：
  - 有設定寄信服務：四欄表單（姓名、Email、密碼含常駐組成規則提示、確認密碼）、送出前檢查（姓名 1–100 字、Email 形狀、密碼組成、兩次一致；01-02 Q4、Q5）、改正時清掉該欄錯誤（Q8）、送出中只停用按鈕並防重複送出（Q7）、平台沒有回應時顯示「平台暫時沒有回應，請稍後再試。」且四欄保留（Q3、Q18）、送出成功一律「驗證信已寄出」並停用四欄，不論那個 Email 原本有沒有帳號（Q1）
  - 沒有設定寄信服務：說明卡「目前不開放自行註冊」與「回到登入」，不顯示四欄；送出時才被後端拒絕也換成說明卡
  - 讀不到登入頁設定時先顯示表單，由送出的結果決定（01-02 Q20）
- 已登入的人開註冊頁以取代歷史紀錄的方式前往儀表板，不論有沒有設定寄信服務（規格 01-02 §使用角色、§邊界情況；01-01 Q3）
- 語言切換與三種螢幕寬度照 prototype `design/prototype/pages/account/register.html`

**兩個新端點（`api-contract.md`；全部新增，既有端點不變）**

- `createRegistration`（`POST /api/v1/registrations`）：**不建立帳號**，只記一筆待驗證的註冊請求並排入一封信，回 `202`、`data` 只有正規化後的 `email`（`202` 依 clarification Q12，並在 `api-agent-rules` A1 補上適用條件）。Email 尚無帳號時寄驗證信，已有帳號（含停用、只連 Google）時寄「已有帳號」說明信，回應、錯誤與後端工作量兩條路相同（規格 01-02 §驗證信已寄出 第 2 條、§卡控機制、Q12；01-05 §Email 的識別規則、Q14；clarification Q13）。部署沒有設定寄信服務時先於欄位驗證回 `409 ACCOUNT_REGISTRATION_UNAVAILABLE`，什麼都不寫（01-02 §註冊頁 第 9 條、Q10 第 3 條；ADR-008 D3）。排不進寄信佇列時回 `503 ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE` 並撤回剛記的請求（01-02 Q17；clarification D6）
- `createRegistrationVerification`（`POST /api/v1/registration-verifications`）：用信中連結的權杖在這一刻建立帳號（系統角色一律平台成員、啟用、有本地密碼；01-02 Q9）並開始一段登入狀態，回 `201` 與三個 session cookie（01-02 Q2）。連結過期、已用過、已作廢、查不到，或點的當下那個 Email 已有帳號，一律 `400 ACCOUNT_LINK_UNUSABLE`、不說明原因（01-03 Q2；01-02 Q13）。不檢查有沒有設定寄信服務，已寄出的連結在設定被拿掉後照常可用（01-02 Q10 第 4 條）。已登入的人點連結照常處理，新帳號的登入狀態取代這一台原本的（01-02 Q15；clarification D11）

**驗證連結的規則（01-02 Q11、Q14、Q16、Q17）**

- 連結 30 分鐘、只能用一次；同一 Email 再送出讓舊連結作廢，只有最新一封有效；帳號建立後同一 Email 其餘連結全部作廢
- 同一 Email 每小時最多送出 5 次，超過時不記請求、不寄信，畫面照樣「驗證信已寄出」
- 驗證信與「已有帳號」信一律中英雙語（同一封信先繁體中文、後英文）；已有帳號信不帶任何連結；兩種信都不寫有效期與帳號狀態（`system-design.md` §兩種信）
- 背景寄送最終失敗不通知使用者，畫面維持「驗證信已寄出」

**驗證連結落地頁 `/account/verify-email`（規格 01-02 §註冊成功；01-03 §連結無法使用 第 3 條）**

- 新增落地頁，不包在任何守門裡；從網址 fragment 讀出權杖後立刻把它從網址移除，以寫入呼叫 `createRegistrationVerification`（不用 `GET` 消耗連結，避免信箱掃描器預先打開時用掉；clarification D4、`ui-design.md` §資料來源、`system-design.md` §連結權杖）
- 成功：「帳號已建立」面板，2 秒後以取代歷史紀錄的方式前往儀表板；成功前先清掉其他查詢快取再重查登入狀態
- 連結不能用：新增可共用的「連結無法使用」面板，句子固定為規格 01-03 的「連結無法使用，請重新申請」／`This link can no longer be used. Please request a new one.`，按鈕文字與去處由呼叫端決定；本頁按鈕為「重新註冊」並回註冊頁（01-02 Q19）。#724 直接沿用這個面板、這一句與錯誤碼 `ACCOUNT_LINK_UNUSABLE`（clarification D10）
- 平台沒有回應：卡片標題沿用「完成註冊」、副標「連結尚未確認」、說明「平台暫時沒有回應，請稍後再試。」與「重試」；重試以記憶體保留的同一個權杖重送、送出中停用，重新整理不能重試（01-02 Q21；畫面經維護者看過 artifact 核可，prototype 尚未補上）

**資料、設定與寄信路徑**

- 新增資料表 `account_registration_request`（一個可逆的 Alembic revision，沒有 FK、不被參照；權杖與密碼只存雜湊；過期滿保留期整列刪除），點連結時把姓名、Email、密碼雜湊複製到 `users`（`system-design.md` §資料模型異動）。字典與 ER 已在規劃階段同步（clarification P1），實作後由 `dba` 校正
- 新增設定 `PUBLIC_BASE_URL`：信中連結的對外網址，格式不合法時拒絕啟動；有設定寄信服務而沒設它時拒絕啟動（clarification D3；#756 clarification Q6）。只傳進後端；`.env.example` 與兩份編排檔一起更新
- 新增設定 `RESEND_API_BASE_URL`：寄信服務的位址只在非正式層可覆寫，讓 e2e 起收信替身取得驗證連結；設了 `DATABASE_URL` 時有值就拒絕啟動，兩份編排檔都不傳（clarification D2）
- 兩種信經共用寄信能力的**排入背景**寄法（`enqueue`）寄出，種類都是 `registration`，紀錄看不出是哪一封（#756 clarification Q1、Q4）；沒有設定寄信服務時不記待驗證的請求、也不把連結交給部署者（01-02 Q10 第 3 條）
- `createRegistrationVerification` 加進跨站偽造防護的放行清單，放行端點由四個變五個（clarification D5；ADR-004 D3）
- 後端密碼組成規則與 Email 形狀規則各收斂到 `core/` 一處，Seeder 與註冊共用，行為不變（clarification D8）

**從 #719 移交的驗收（Issue #723 §從 #719 移交的驗收）**

- 規格 01-01 的四組 Scenario 由本次驗：「點前往註冊」、「切換語言後到註冊頁仍是同一種語言」、「從註冊頁回到登入頁仍是同一種語言」、「桌機／平板／手機能完整操作登入頁」（在同時設定 Google 登入與寄信服務的部署下看得到、點得到「使用 Google 帳號繼續」與「前往註冊」）。e2e 自起的後端改成兩者都設定、寄信指向收信替身（clarification D2）；clarification §移出本次的驗收標準 為「無」

**不在本次**

- 01-03 申請重設與設定新密碼（#724）、01-05 登入失敗鎖定與裝置管理（#726）、01-04 換 Email（#727）、06-01 邀請（#728）；用 Google 建立帳號（01-05 Q18、01-02 Q10 第 5 條）；選擇系統角色（01-02 Q9）
- 稽核紀錄與通知系統管理員（clarification D1）；過期請求的全域清除排程（clarification Q14，併入 #726）
- 任何 `docs/specs/` 需求與 `design/prototype/` 的修改：01-02 業務流程圖的重新生成、prototype `verify-email.html` 補「重試」狀態都另案處理（`tasks.md` §範圍外）

**破壞性變更**

- 對外 API：無。兩個端點都是新增，既有端點的路徑、欄位與 operationId 不變（`api-contract.md` §端點總覽）
- **BREAKING**（部署設定）：已設定寄信服務（`RESEND_API_KEY`、`MAIL_FROM`）的部署，升級後若沒補 `PUBLIC_BASE_URL` 會拒絕啟動（clarification D3）；PR 說明寫升級注意事項
- 資料庫：新增一張表，`downgrade` 直接刪表；降版會丟掉一小時內尚未點連結的待驗證請求，已建立的帳號不受影響

## Capabilities

### New Capabilities

- `self-registration`：自行註冊的完整行為——註冊頁兩種樣子（表單、說明卡）與讀不到設定時先顯示表單、送出前檢查與送出中、驗證信已寄出、平台沒有回應；送出不建立帳號、兩條 Email 路徑的回應與工作量相同、沒有設定寄信服務時一律拒絕；兩種中英雙語的信與其不得出現的內容；連結的效期、單次、作廢與送出次數上限；落地頁的成功、連結無法使用、平台沒有回應與重試、已登入者點連結時取代登入狀態；兩個端點 `createRegistration`、`createRegistrationVerification` 的欄位、錯誤與遮蔽；註冊頁的語言切換與三種寬度。來源：規格 01-02 全頁（含 Q1–Q5、Q7–Q21）；01-03 §連結無法使用 第 3 條、Q1、Q2、Q7；01-05 §Email 的識別規則、§登入與申請的嘗試次數、Q14、Q18；PRD §使用者角色 §角色清單；ADR-004 D5；ADR-008 D3

### Modified Capabilities

- `auth-guard`：MODIFIED「已登入的人不會看到只給未登入的人的頁面」加 `/account/register`；ADDED「驗證連結落地頁不經過守門」（01-02 Q15）
- `login-session`：ADDED「用驗證連結建立帳號時開始的登入狀態與登入相同」與「新註冊的帳號取代這一台原本的登入狀態」；MODIFIED「只有真正的登出才記成登出」列舉的非登出失效原因加「被同一台新註冊的帳號取代」（clarification D11）
- `csrf-protection`：RENAMED 並 MODIFIED「四個登入相關的寫入端點放行」為「五個登入相關的寫入端點放行」，加 `POST /api/v1/registration-verifications`，並明定 `POST /api/v1/registrations` 照預設驗證（clarification D5）
- `frontend-routing`：MODIFIED「每頁設定瀏覽器標題」加註冊頁（「建立帳號」／`Create Account`）與落地頁（「完成註冊」／`Finish Signing Up`）；MODIFIED「正式建置含登入相關頁面且不含開發頁與測試替身」加兩頁
- `frontend-i18n`：MODIFIED「介面文字只取自語言檔」的 `auth` 語言檔範圍加註冊頁、落地頁與共用的「連結無法使用」一句；MODIFIED「後端回的訊息原樣顯示」明定帳號頁的橫幅只顯示語言檔的句子（clarification D16）；MODIFIED「介面語言預設繁體中文並記住使用者的選擇」加 #719 移交的兩條語言跨頁 Scenario
- `runtime-config`：ADDED「信中連結的對外網址在啟動時驗證」與「寄信服務位址只在非正式層可覆寫」；MODIFIED「兩層編排把佇列與寄信設定傳進後端與 worker」加 `PUBLIC_BASE_URL`（只傳後端）、明定不傳 `RESEND_API_BASE_URL`
- `container-runtime`：MODIFIED「設定範例檔列出所有設定且不含 secret」加 `PUBLIC_BASE_URL` 與 `RESEND_API_BASE_URL`
- `database-migration`：ADDED「待驗證註冊請求表在兩種資料庫上可升可降」；MODIFIED「檢查不得因資料模型未載入而空洞通過」的已落地底線表清單加 `account_registration_request`
- `e2e-testing`：ADDED「e2e 自起的部署有設定寄信服務與 Google 登入」「自行註冊旅程」「登入頁的註冊入口與 Google 按鈕在真實部署下驗證」（clarification D2）
- `mail-delivery`：ADDED「寄信服務的位址可在非正式層換成替身」（clarification D2）；MODIFIED「信件參數與紀錄不含測試集答案」的「寄信能力不新增標記員能到達的端點」改以「沒有屬於寄信能力的端點」判定——原判準「change 前後 `openapi.json` 位元組相同」在消費者新增端點後不再成立

**確認不修改**

- `account-login`：#719 移交的四組 Scenario 對應的需求（「登入頁依部署能力顯示入口」「登入頁在三種螢幕寬度都能完整操作」）字面已涵蓋，本次只補驗、不改需求；「同時設定 Google 與寄信服務」的部署條件寫在 `e2e-testing` 的新需求，不必改 `account-login` 的前提
- 不另抽 `one-time-link` capability：「連結無法使用」面板與錯誤碼本次放在 `self-registration`，#724 落地時再決定是否抽出（clarification D10）
- `user-management`：姓名與 Email 規則與本次一致，不改（`system-analysis.md` §跨模組依賴）

## Impact

- **後端**：`app/modules/account/` 的 router、schemas、service（新增 `registration.py`、`registration_mail.py`，修改 `session.py`、`errors.py`）、repository、models；`app/core/` 的 `config.py`、`csrf.py`、`passwords.py`、`email_identity.py`；`app/mail/transport.py` 的寄信服務位址；`app/i18n/` 三個錯誤訊息鍵；一個 Alembic revision（`system-design.md` §目錄、`design.md` D7）
- **前端**：新增 `pages/account-register/`、`pages/account-verify-email/` 與 `features/auth/` 下的註冊表單、說明卡、落地頁、State Panel、「連結無法使用」面板與「平台沒有回應」面板；擴充 `AuthCard`、`FormErrorBanner`、`PasswordInput`，從登入表單抽出 `FieldError`；`router.tsx` 兩條路由；`auth` 語言檔中英兩份（`ui-design.md` §元件樹、§i18n 字串；`design.md` D12）
- **API 契約**：`openapi.json` 新增兩個 operation 與三個 component，經 `api:generate` 重新產生前端 client 與 MSW mock；三個新錯誤碼
- **設定與部署**：`PUBLIC_BASE_URL`、`RESEND_API_BASE_URL`；`.env.example`、兩份編排檔、CI `compose` job 的結構斷言、本機開發文件
- **測試**：後端兩種資料庫的單元與整合測試（含兩條 Email 路徑呼叫序列相同的斷言，clarification D9）、前端元件測試、e2e 註冊旅程與 #719 移交的四組 Scenario；e2e 起收信替身，既有依賴「後端沒開寄信與 Google」的 e2e 斷言改成攔截登入頁設定
- **規則文件**：`docs/development/rules/api-agent-rules.mdx` A1 補 `202`（clarification Q12）
- **常駐文件**（規劃階段已由 `sd`、`ui-ux` 先改，實作後由寫那段程式的角色校正）：`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`、`data-table-dictionary.mdx`、`database-schema.er.json`；`design/system/components/state-panel.md` 的實作路徑
- **依賴**：無新套件；沿用 #756 的寄信能力與 #719 的登入狀態、守門
- **後續功能**：#724 沿用「連結無法使用」面板、`ACCOUNT_LINK_UNUSABLE` 與 `PUBLIC_BASE_URL`；#727、#728 沿用 `PUBLIC_BASE_URL` 與寄連結信的做法
- **Hard Rule 5、6**：不適用。註冊與任務類型無關，兩個端點與兩封信都不讀任務、資料集、標記或答案（`api-contract.md` §測試集答案隔離）

## 待決問題

**全部已決議或定案，見 `clarification.md`。** 原本彙整的四類問題的去處：

| 原編號                            | 去處                                                                    |
| :-------------------------------- | :---------------------------------------------------------------------- |
| (S) S1「平台沒有回應」的字面      | clarification Q8（01-02 Q18）：全站用「平台暫時沒有回應，請稍後再試。」 |
| (S) S2 讀不到登入頁設定時的註冊頁 | clarification Q10（01-02 Q20）：先顯示表單，送出時由後端決定            |
| (S) S3 01-05 嘗試次數表加註冊一列 | clarification Q4（01-02 Q14）：01-05 已加一列                           |
| (S) S4 01-02 §Q&A 舊措辭          | clarification Q9（01-02 Q19）：已修正字面                               |
| (M) M1 `202` 不在 A1 清單         | clarification Q12：採 `202`，A1 補上（`tasks.md` 第 5 組）              |
| (M) M2 已有帳號那條路也寫一列     | clarification Q13：照設計寫                                             |
| (M) M3 過期請求沒有清除排程       | clarification Q14：本次接受、記為風險，併入 #726                        |
| (M) M4 落地頁送出時平台沒有回應   | clarification Q11（01-02 Q21）：加「重試」，畫面 artifact 經維護者核可  |
| (D) D1–D16 技術預設               | clarification §依上游建議定案的技術預設，逐項照建議定案                 |
