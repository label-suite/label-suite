# Proposal

本份是 change `self-register`（Issue #723，規格 01-02 註冊）的提案。範圍、設計與契約分別以 `system-analysis.md`、`system-design.md`、`ui-design.md`、`api-contract.md` 為準，這裡只收斂成「為什麼做、改了什麼、動到哪些 capability」，不重抄上游。

**決定來源與狀態**：維護者 2026-11-28 已回答 system-analysis 待決 #1–#9、#12、#13 中會改規格 01-02 需求的部分（[Issue #723 檢查點「維護者裁定（2026-11-28，規格需求類）」](https://github.com/label-suite/label-suite/issues/723)，以下簡稱「裁定」），將在 clarification 以 `spec-writing` 回寫 `docs/specs/01-account/02-register.mdx`。本份照裁定寫；其餘待決彙整在 [§待決問題](#待決問題)，由 clarification 那個停點定案，定案若與本份不同，只改受影響的那一項。

## Why

平台目前唯一能建立帳號的路是部署時的 Seeder 初始化指令，登入頁上的「前往註冊」點下去沒有頁面（`system-analysis.md` §共用的資料）。規格 01-02 已定案，PRD §使用者角色 §角色清單 與 §專案範圍 §範圍內 都把「有設定寄信服務時自行註冊」列為平台成員加入平台的兩條路之一；共用寄信能力（#756）已落地、01-03 一次性連結（#724）排在本張之後並要沿用本次做出的「連結無法使用」面板與信中連結的對外網址，所以現在要交付自行註冊的完整流程。

## What Changes

**註冊頁 `/account/register`（規格 01-02 §註冊頁、§填寫與送出、§驗證信已寄出、§語言切換、§不同螢幕寬度的呈現）**

- 新增註冊頁，依登入頁設定的 `selfRegistrationEnabled` 顯示兩種樣子之一（規格 01-02 §註冊頁 第 7 條、Q10；`ui-design.md` §畫面狀態）：
  - 有設定寄信服務：四欄表單（姓名、Email、密碼含常駐組成規則提示、確認密碼）、送出前檢查（姓名 1–100 字、Email 形狀、密碼組成、兩次一致；01-02 Q4、Q5）、改正時清掉該欄錯誤（Q8）、送出中只停用按鈕並防重複送出（Q7）、平台沒有回應時的可重試說明且四欄保留（Q3）、送出成功一律「驗證信已寄出」並停用四欄，不論那個 Email 原本有沒有帳號（Q1）
  - 沒有設定寄信服務：說明卡「目前不開放自行註冊」與「回到登入」，不顯示四欄；送出時才被後端拒絕也換成說明卡
- 已登入的人開註冊頁以取代歷史紀錄的方式前往儀表板，不論有沒有設定寄信服務（規格 01-02 §使用角色、§邊界情況；01-01 Q3）
- 語言切換與三種螢幕寬度照 prototype `design/prototype/pages/account/register.html`

**兩個新端點（`api-contract.md`；全部新增，既有端點不變）**

- `createRegistration`（`POST /api/v1/registrations`）：**不建立帳號**，只記一筆待驗證的註冊請求並排入一封信，回 `202`、`data` 只有正規化後的 `email`。Email 尚無帳號時寄驗證信，已有帳號（含停用、只連 Google）時寄「已有帳號」說明信，回應、錯誤與後端工作量兩條路相同（規格 01-02 §驗證信已寄出 第 2 條、§卡控機制；01-05 §Email 的識別規則、Q14；裁定「已有帳號」）。部署沒有設定寄信服務時先於欄位驗證回 `409 ACCOUNT_REGISTRATION_UNAVAILABLE`，什麼都不寫（01-02 §註冊頁 第 9 條、Q10 第 3 條；ADR-008 D3）。排不進寄信佇列時回 `503 ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE` 並撤回剛記的請求（裁定「寄信失敗」）
- `createRegistrationVerification`（`POST /api/v1/registration-verifications`）：用信中連結的權杖在這一刻建立帳號（系統角色一律平台成員、啟用、有本地密碼；01-02 Q9）並開始一段登入狀態，回 `201` 與三個 session cookie（01-02 Q2）。連結過期、已用過、已作廢、查不到，或點的當下那個 Email 已有帳號，一律 `400 ACCOUNT_LINK_UNUSABLE`、不說明原因（01-03 Q2；裁定「已有帳號」）。不檢查有沒有設定寄信服務，已寄出的連結在設定被拿掉後照常可用（01-02 Q10 第 4 條）。已登入的人點連結照常處理，新帳號的登入狀態取代這一台原本的（裁定「已登入者點驗證連結」）

**驗證連結的規則（裁定，待回寫 01-02）**

- 連結 30 分鐘、只能用一次；同一 Email 再送出讓舊連結作廢，只有最新一封有效；帳號建立後同一 Email 其餘連結全部作廢（比照規格 01-03 Q1、Q7）
- 同一 Email 每小時最多送出 5 次，超過時不記請求、不寄信，畫面照樣「驗證信已寄出」
- 驗證信與「已有帳號」信一律中英雙語（同一封信先繁體中文、後英文）；已有帳號信不帶任何連結；兩種信都不寫有效期與帳號狀態（`system-design.md` §兩種信）
- 背景寄送最終失敗不通知使用者，畫面維持「驗證信已寄出」

**驗證連結落地頁 `/account/verify-email`（規格 01-02 §註冊成功；01-03 §連結無法使用 第 3 條）**

- 新增落地頁，不包在任何守門裡；從網址 fragment 讀出權杖後立刻把它從網址移除，以寫入呼叫 `createRegistrationVerification`（不用 `GET` 消耗連結，避免信箱掃描器預先打開時用掉；`ui-design.md` §資料來源、`system-design.md` §連結權杖）
- 成功：「帳號已建立」面板，2 秒後以取代歷史紀錄的方式前往儀表板；成功前先清掉其他查詢快取再重查登入狀態
- 連結不能用：新增可共用的「連結無法使用」面板，句子固定為規格 01-03 的「連結無法使用，請重新申請」／`This link can no longer be used. Please request a new one.`，按鈕文字與去處由呼叫端決定；本頁按鈕為「重新註冊」並回註冊頁（裁定「按鈕與措辭」）。#724 直接沿用這個面板、這一句與錯誤碼 `ACCOUNT_LINK_UNUSABLE`

**資料、設定與寄信路徑**

- 新增資料表 `account_registration_request`（一個可逆的 Alembic revision，沒有 FK、不被參照；權杖與密碼只存雜湊；過期滿保留期整列刪除），點連結時把姓名、Email、密碼雜湊複製到 `users`（`system-design.md` §資料模型異動）。字典、資料欄位盤點與 ER 的同步由 `sd` 另行補上，非本份範圍
- 新增設定 `PUBLIC_BASE_URL`：信中連結的對外網址，格式不合法時拒絕啟動；有設定寄信服務而沒設它時拒絕啟動（#756 clarification Q6；`system-design.md` §信中連結的對外網址）。`.env.example` 與兩份編排檔一起更新
- 兩種信經共用寄信能力的**排入背景**寄法（`enqueue`）寄出，種類都是 `registration`，紀錄看不出是哪一封（#756 clarification Q1、Q4）；沒有設定寄信服務時不記待驗證的請求、也不把連結交給部署者（01-02 Q10 第 3 條）
- `createRegistrationVerification` 加進跨站偽造防護的放行清單，放行端點由四個變五個（`system-design.md` T5；ADR-004 D3）
- 後端密碼組成規則與 Email 形狀規則各收斂到一處，Seeder 與註冊共用，行為不變（`system-design.md` T8、T12）

**從 #719 移交的驗收（Issue #723 §從 #719 移交的驗收）**

- 規格 01-01 的四組 Scenario 由本次驗：「點前往註冊」、「切換語言後到註冊頁仍是同一種語言」、「從註冊頁回到登入頁仍是同一種語言」、「桌機／平板／手機能完整操作登入頁」（在同時設定 Google 登入與寄信服務的部署下看得到、點得到「使用 Google 帳號繼續」與「前往註冊」）。需要一個有設定寄信服務、但信不真的寄出的 e2e 部署（system-analysis 待決 #11、`system-design.md` T9）

**不在本次**

- 01-03 申請重設與設定新密碼（#724）、01-05 登入失敗鎖定與裝置管理（#726）、01-04 換 Email（#727）、06-01 邀請（#728）；用 Google 建立帳號（01-05 Q18、01-02 Q10 第 5 條）；選擇系統角色（01-02 Q9）
- 任何 `docs/specs/` 需求與 `design/prototype/` 的修改：規格回寫在 clarification 以 `spec-writing` 進行，不屬本 change 的產出

**破壞性變更**

- 對外 API：無。兩個端點都是新增，既有端點的路徑、欄位與 operationId 不變（`api-contract.md` §端點總覽）
- **BREAKING**（部署設定）：已設定寄信服務（`RESEND_API_KEY`、`MAIL_FROM`）的部署，升級後若沒補 `PUBLIC_BASE_URL` 會拒絕啟動（依 T3 的建議；T3 定案為不強制時本條取消）
- 資料庫：新增一張表，`downgrade` 直接刪表；降版會丟掉一小時內尚未點連結的待驗證請求，已建立的帳號不受影響

## Capabilities

### New Capabilities

- `self-registration`：自行註冊的完整行為——註冊頁兩種樣子（表單、說明卡）、送出前檢查與送出中、驗證信已寄出、平台沒有回應；送出不建立帳號、兩條 Email 路徑的回應與工作量相同、沒有設定寄信服務時一律拒絕；兩種中英雙語的信與其不得出現的內容；連結的效期、單次、作廢與送出次數上限；落地頁的成功與連結無法使用、已登入者點連結時取代登入狀態；兩個端點 `createRegistration`、`createRegistrationVerification` 的欄位、錯誤與遮蔽；註冊頁的語言切換與三種寬度。來源：規格 01-02 全頁（含 Q1–Q5、Q7–Q10 與裁定）；01-03 §連結無法使用 第 3 條、Q1、Q2、Q7；01-05 §Email 的識別規則、Q14、Q18；PRD §使用者角色 §角色清單；ADR-004 D5；ADR-008 D3

### Modified Capabilities

- `auth-guard`：MODIFIED「已登入的人不會看到只給未登入的人的頁面」加 `/account/register`；並明定 `/account/verify-email` 不在「只給未登入的人」之列（裁定「已登入者點驗證連結」）
- `login-session`：ADDED「點驗證連結成功時開始一段登入狀態」與「被新帳號取代的登入狀態失效但不記成登出」；MODIFIED「只有真正的登出才記成登出」列舉的非登出失效原因加「被同一台上新註冊的帳號取代」（`system-design.md` §點連結 第 6 步）
- `csrf-protection`：MODIFIED「四個登入相關的寫入端點放行」改為五個，加 `POST /api/v1/registration-verifications`（T5）
- `frontend-routing`：MODIFIED「每頁設定瀏覽器標題」加註冊頁（「建立帳號」／`Create Account`）與落地頁（「完成註冊」／`Finish Signing Up`）；MODIFIED「正式建置含登入相關頁面且不含開發頁與測試替身」加兩頁
- `frontend-i18n`：MODIFIED「介面文字只取自語言檔」的 `auth` 語言檔範圍加註冊頁、落地頁與共用的「連結無法使用」一句
- `runtime-config`：ADDED「信中連結的對外網址在啟動時驗證」（格式、與寄信設定的組合規則、錯誤訊息不印值）；MODIFIED「兩層編排把佇列與寄信設定傳進後端與 worker」加 `PUBLIC_BASE_URL`（只傳後端）
- `container-runtime`：MODIFIED「設定範例檔列出所有設定且不含 secret」加 `PUBLIC_BASE_URL`
- `database-migration`：ADDED「待驗證註冊請求表在兩種資料庫上可升可降」；MODIFIED「檢查不得因資料模型未載入而空洞通過」的已落地底線表清單加 `account_registration_request`
- `e2e-testing`：ADDED 自行註冊旅程（送出、取得驗證連結、點連結進儀表板）與「有設定寄信服務與 Google 的 e2e 部署」；取得連結的方式依 T9 定案

**候選（待 specs 階段或 clarification 確認）**

- `mail-delivery`：若 T9 採「非正式層可覆寫寄信服務位址、e2e 起收信替身」，需 ADDED 該覆寫只限非正式層的規則；若改為「點連結只驗到整合測試層」，則不修改
- `account-login`：#719 移交的四組 Scenario 已在 `account-login`（「點前往註冊」、「登入頁在三種螢幕寬度都能完整操作」）與 `frontend-i18n`（語言跨頁沿用）裡，本次只補驗、不改需求，**預期不修改**；若 specs 階段發現既有 Scenario 的前提需加上「同時設定 Google 與寄信服務的部署」才驗得到，再改列為修改
- 「連結無法使用」是否獨立成一個 capability（例如 `one-time-link`）供 #724 修改：建議本次放在 `self-registration`，#724 落地時再抽出（見待決 D10）
- 說明：任務指示所舉的 `auth-options` 不是既有 capability；`getAuthOptions` 屬 `account-login`，本次不改

## Impact

- **後端**：`app/modules/account/` 的 router、schemas、service（新增 `registration.py`、`registration_mail.py`，修改 `session.py`、`errors.py`）、repository、models；`app/core/` 的 `config.py`、`csrf.py`、`passwords.py`、`email_identity.py`；`app/i18n/` 三個錯誤訊息鍵；一個 Alembic revision（`system-design.md` §目錄）
- **前端**：新增 `pages/account-register/`、`pages/account-verify-email/` 與 `features/auth/` 下的註冊表單、說明卡、落地頁、State Panel 與「連結無法使用」面板；擴充 `AuthCard`、`FormErrorBanner`、`PasswordInput`，從登入表單抽出 `FieldError`；`router.tsx` 兩條路由；`auth` 語言檔中英兩份（`ui-design.md` §元件樹、§i18n 字串）
- **API 契約**：`openapi.json` 新增兩個 operation 與三個 component，經 `api:generate` 重新產生前端 client 與 MSW mock；三個新錯誤碼
- **設定與部署**：`PUBLIC_BASE_URL`；`.env.example`、兩份編排檔、本機開發文件
- **測試**：後端兩種資料庫的單元與整合測試（含兩條 Email 路徑呼叫序列相同的斷言，T10）、前端元件測試、e2e 註冊旅程與 #719 移交的四組 Scenario；e2e 部署需要寄信替身（T9）
- **常駐文件**（由 `sd`、`ui-ux` 依上游的常駐文件異動表處理，非本份產出）：`backend-modules.mdx`、`error-codes.mdx`、`endpoint-authorization.mdx`、`frontend-routes.mdx`、`data-table-dictionary.mdx`、`data-field-inventory.mdx`、`database-schema.er.json`；`design/system/components/state-panel.md` 的實作路徑
- **依賴**：無新套件；沿用 #756 的寄信能力與 #719 的登入狀態、守門
- **後續功能**：#724 沿用「連結無法使用」面板、`ACCOUNT_LINK_UNUSABLE` 與 `PUBLIC_BASE_URL`；#727、#728 沿用 `PUBLIC_BASE_URL` 與寄連結信的做法
- **Hard Rule 5、6**：不適用。註冊與任務類型無關，兩個端點與兩封信都不讀任務、資料集、標記或答案（`api-contract.md` §測試集答案隔離）

## 待決問題

彙整 system-analysis #10–#12、system-design T1–T14、ui-design UQ-1–UQ-7、文案衝突與本份新發現的項目，已去重。分類：**(S)** 會改 `docs/specs/` 需求；**(M)** 其他需維護者決定（規則、ADR、個資保留、prototype 沒有的新控制項需走 Ready gate）；**(D)** 技術預設，可採上游建議。

### (S) 會改規格

| #   | 問題                                                                                                                                                                                                        | 建議                                                                                                                                                                               |
| :-- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1  | **「平台沒有回應」的字面衝突**：裁定寫「平台沒有回應，請稍後再試」，登入頁與守門現行是「平台暫時沒有回應，請稍後再試。」（規格 01-01 Q13、`auth-guard`）；回寫 01-02 用哪一句（併 ui-design UQ-2 的第二句） | 註冊頁與 01-02 回寫都用登入頁同一句「平台暫時沒有回應，請稍後再試。」／`The platform is not responding. Please try again later.`，同一概念全站一句；請維護者確認裁定的字面只是轉述 |
| S2  | **讀不到登入頁設定時註冊頁顯示什麼**（ui-design UQ-5）：照表單顯示會與規格 01-02 §註冊頁 第 7 條「直接開網址也一樣不顯示四個欄位」衝突；不顯示表單則要一個 prototype 沒有的錯誤狀態                         | 照 ui-design 建議顯示表單、由送出結果再決定（說明卡或「沒有回應」），並在 01-02 回寫時把它寫進 §邊界情況；不採用時改走 (M) 畫一個新狀態                                            |
| S3  | **01-05 的嘗試次數表要不要加註冊這一列**：裁定的「同一 Email 每小時 5 次」回寫 01-02，但 01-05 §登入與申請的嘗試次數 目前只列登入、申請重設密碼、延續登入狀態（system-analysis 待決 #8 原文指出這一點）     | 同一次 `spec-writing` 在 01-05 的表加一列並連回 01-02，避免兩頁對次數上限的盤點不一致                                                                                              |
| S4  | system-analysis #12：01-02 §Q&A「為什麼註冊成功後要把欄位停用？」的舊措辭                                                                                                                                   | **已裁定**修正；clarification 隨 01-02 回寫一起改，不影響實作                                                                                                                      |

### (M) 維護者層級

| #   | 問題                                                                                                                                         | 建議                                                                                                                                                                                            |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | **`202` 不在 api-agent-rules A1 的成功碼清單**（T1）                                                                                         | 採 `202 Accepted`（不帶 `Location`、不確認建立了什麼），並在 api-agent-rules A1 的成功碼清單補上 `202` 與適用條件；不改規則就要在 `api-contract.md` 記為逐案例外                                |
| M2  | **已有帳號那條路也寫一列待驗證請求**（T2）：換取兩條路工作量相同，代價是存一筆別人替既有 Email 送出的姓名與密碼雜湊（個資保留）              | 照設計寫；權杖不寄出、列最多活一小時、沒有任何使用者讀得到                                                                                                                                      |
| M3  | **過期請求只在送出時順手清除，沒有排程**（T13）：長時間沒人送出時，未驗證的 Email 與密碼雜湊會超過一小時仍留著，與字典「不得無限保留」有張力 | 本次接受，並在 design.md 記為風險；全域清除排程併入字典 §待決 的清除排程（與 `account_session` 的 01-05 每日清理一起，#726）決定                                                                |
| M4  | **落地頁送出權杖時平台沒有回應**（UQ-4）：prototype 與規格都沒有這個結果；權杖讀到就從網址移除，重新整理不會重試                             | 錯誤面板顯示 S1 那一句加一個「重試」鈕（重送記憶體中的同一個權杖），不顯示成「連結無法使用」；重試鈕是 prototype 沒有的控制項，需先畫 artifact 給維護者看過（Ready gate）。未定案前不實作這個鈕 |

### (D) 技術預設，採上游建議

| #   | 問題                                                                                                   | 建議                                                                                                                                                                                 |
| :-- | :----------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | system-analysis #10：點連結建立帳號要不要留稽核紀錄、通知系統管理員                                    | 不留、不通知，照規格現況；不依賴 #749。稽核寫入能力建好後若要涵蓋自行註冊另行處理                                                                                                    |
| D2  | system-analysis #11 與 T9：e2e 怎麼在有設定寄信服務的部署拿到驗證連結                                  | 新增只在非正式層可覆寫的寄信服務位址（正式層編排不得覆寫），e2e 起收信替身取得連結；Google 只需設定齊全讓按鈕出現，不走完驗證。這會讓 `mail-delivery` 從候選轉為修改，tasks 要明列   |
| D3  | T3：`PUBLIC_BASE_URL` 在寄信設定齊全時是否強制、Lite 層要不要預設值                                    | 強制、不給預設值；本機開發與 e2e 的編排直接設（造成上方的 BREAKING 一條）                                                                                                            |
| D4  | T4：落地頁路徑與權杖位置                                                                               | `/account/verify-email`，權杖放 fragment `#token=`，讀出後以取代方式清掉                                                                                                             |
| D5  | T5：`createRegistrationVerification` 進 CSRF 放行清單                                                  | 放行，理由同 `createSession`（只收 JSON、需要只有收信人才有的權杖；ADR-004 D3 2026-11-26 對登入前請求的處理）；`createRegistration` 照預設                                           |
| D6  | T6、T14：排信失敗時舊連結不復原；排信失敗那次不計入次數；`COUNT` 與 `INSERT` 之間不加鎖                | 照建議：補償時整列刪除（不算次數），已作廢的舊連結不復原；PostgreSQL 上同時送出可能多寄一封，接受                                                                                    |
| D7  | T7：次數上限的計數放哪裡（ADR-004 D7 的登入失敗鎖定計在 Redis）                                        | 直接 `COUNT` 這張表一小時內同 Email 的列，Lite 層不需要 Redis；ADR-004 D7 只管登入失敗鎖定，不受影響，在 design.md 寫明兩者不共用                                                    |
| D8  | T8、T12：密碼組成規則、Email 形狀規則移到 `core/`                                                      | 照建議移過去，Seeder 與 schema 共用，前端檢查照同一條                                                                                                                                |
| D9  | T10、T11：兩條路「時間一樣」怎麼驗；信件文案放哪裡                                                     | 以替身斷言呼叫序列與次數相同、回應位元組相同，不量牆鐘時間；文案放 `registration_mail.py` 常數，HTML 以固定骨架加跳脫後的值組成                                                      |
| D10 | 「連結無法使用」面板與錯誤碼的 capability 歸屬（本份新發現）                                           | 放在 `self-registration`，#724 落地時再抽成共用 capability；元件與 i18n 鍵（`oneTimeLink.unusable`）本次就做成可共用                                                                 |
| D11 | 被新帳號取代的登入狀態記不記登出（本份新發現，與 `login-session`「沒有登出別人裝置的操作」的關係）     | 不記登出、只撤銷這一台；它只發生在同一台裝置、由持有驗證連結的人觸發，不是結束另一個帳號在其他裝置的登入狀態，與該條不衝突；規格 01-05「只有可驗證的明確登出才記」已涵蓋，不需改規格 |
| D12 | UQ-1、UQ-3：註冊頁讀設定中、落地頁確認中的 loading                                                     | 兩者都用卡片骨架、帶「載入中」名稱，沒有新文案或新控制項                                                                                                                             |
| D13 | UQ-2 其餘兩句：姓名超過 100 字、Email 超過 254 字的說明（規格只要求「長度的說明」）                    | 姓名「姓名最多 100 字」／`Name must be 100 characters or fewer`；Email 超過 254 字當成格式不合法，沿用 `emailInvalid` 那一句                                                         |
| D14 | UQ-6：說明卡不在設計交付包的視圖表                                                                     | 依 prototype 實作；交付包補視圖另交 `design-handoff`，不擋本次                                                                                                                       |
| D15 | UQ-7：確認密碼欄前置圖示 Lucide 沒有同形                                                               | 用 Lucide `LockKeyhole`                                                                                                                                                              |
| D16 | 註冊頁錯誤橫幅不顯示後端 `message`，與 `frontend-i18n`「後端回的訊息原樣顯示」字面不一致（本份新發現） | 沿用登入頁已有的做法（`frontend-routes.mdx` §登入相關頁面的行為）；specs 階段在 `self-registration` 寫明帳號頁的橫幅只取語言檔，`frontend-i18n` 該條若需加例外一併列入修改           |
