# frontend-routing Specification

## Purpose

定義前端的路由與建置範圍：健康檢查頁與元件展示頁只在開發模式註冊，開發模式下根路徑與未知路徑導向健康檢查頁，正式建置只有空殼且不含開發頁、測試替身與假資料，讓開發用頁面不會進入使用者可到達的正式 bundle。

## Requirements

### Requirement: 每頁設定瀏覽器標題

每個有畫面的頁面 SHALL 設定瀏覽器標題，格式為「Label Suite — <頁名>」，頁名取自目前介面語言的翻譯，切換語言時跟著換：健康檢查頁、元件展示頁、登入頁（「登入」／`Sign In`）、儀表板（「儀表板」／`Dashboard`）、註冊頁（「建立帳號」／`Create Account`）、驗證連結落地頁（「完成註冊」／`Finish Signing Up`）、申請頁（「忘記密碼」／`Forgot Password`）設定密碼頁（「重設密碼」／`Reset Password`；只有開頁檢查確認是可用的受邀者設定密碼連結後為「設定密碼」／`Set Password`，檢查中、檢查沒有回應與連結不能用時一律為「重設密碼」）、個人設定頁（「個人設定」／`Profile Settings`）、使用者管理頁（「使用者管理」／`User Management`）、角色設定頁（「角色設定」／`Role Settings`）、任務列表（「任務列表」／`Task List`）新增任務（「新增任務」／`New Task`）、任務詳情（「任務詳情」／`Task Detail`，不含任務名稱）、標記清單（「標記清單」／`Annotation List`，不含任務名稱）與標記工作區（標記員是「標記作業」／`Annotate`，審核員是「審核作業」／`Review`，都不含任務名稱與第幾筆）。

來源：frontend-agent-rules F9；規格 01-01 §語言切換 第 1 條；規格 02-01 §這一頁顯示哪一種版面 第 6 條；`ui-design.md` §無障礙；畫面 artifact 第 4 版 Main.dc.html、Gallery.dc.html；dashboard-shell `ui-design.md` §元件樹、§文案；規格 01-02 §語言切換 第 1 條；self-register `ui-design.md` §i18n 字串（`register.pageName`、`verifyEmail.pageName`）；規格 01-03 §語言切換 第 1 條、§設定新密碼 第 13 條、§資料欄位「連結的種類」、§已確認決議 Q14；reset-password clarification D24；reset-password `ui-design.md` §i18n 字串（`forgotPassword.pageName`、`resetPassword.pageName`、`setPassword.pageName`）；規格 01-04 §頁面的內容 第 1 條；`design/prototype/pages/account/profile.html` 的 `<title>` 與 `pageTitle`；profile-settings clarification P2；規格 06-01、06-02 的頁名（D23 補齊列舉）；規格 03-01 §頁面的內容 第 1 條、Q31；task-list clarification D23；規格 03-02 §五個步驟 第 1 條；規格 07-02 §頁籤的標題（英文頁面名稱 `New Task`）；task-new-basics `ui-design.md` §文案；task-detail-overview clarification P2、`ui-design.md` §頁面與路由；規格 04-01 §頁首資訊 第 1 條；規格 07-02 §頁籤的標題；annotation-list-shell `ui-design.md` §頁面與路由；規格 04-02 §工作區的外殼 第 1 條；annotation-workspace-open `ui-design.md` §頁面與路由。

#### Scenario: 健康檢查頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，開啟 `/dev/health`
- **THEN** 瀏覽器標題為「Label Suite — 系統健康檢查」

#### Scenario: 元件展示頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，開啟 `/dev/gallery`
- **THEN** 瀏覽器標題為「Label Suite — 元件展示」

#### Scenario: 登入頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，未登入的訪客開啟 `/account/login`
- **THEN** 瀏覽器標題為「Label Suite — 登入」；切換為英文後為「Label Suite — Sign In」

#### Scenario: 儀表板的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，已登入的使用者到達 `/dashboard/dashboard`
- **THEN** 瀏覽器標題為「Label Suite — 儀表板」；切換為英文後為「Label Suite — Dashboard」
- **AND** 任務角色來源讀取中與讀取失敗時，瀏覽器標題同樣是「Label Suite — 儀表板」

#### Scenario: 註冊頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，未登入的訪客開啟 `/account/register`
- **THEN** 瀏覽器標題為「Label Suite — 建立帳號」；切換為英文後為「Label Suite — Create Account」
- **AND** 這個部署沒有設定寄信服務、畫面顯示說明卡時，瀏覽器標題同樣是「Label Suite — 建立帳號」

#### Scenario: 驗證連結落地頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，開啟 `/account/verify-email`
- **THEN** 瀏覽器標題為「Label Suite — 完成註冊」；切換為英文後為「Label Suite — Finish Signing Up」

#### Scenario: 申請頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，未登入的訪客開啟 `/account/forgot-password`
- **THEN** 瀏覽器標題為「Label Suite — 忘記密碼」；切換為英文後為「Label Suite — Forgot Password」

#### Scenario: 設定密碼頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，未登入的訪客開啟一條可用的重設連結
- **THEN** 瀏覽器標題為「Label Suite — 重設密碼」；切換為英文後為「Label Suite — Reset Password」
- **AND** 開啟一條可用的受邀者設定密碼連結，檢查回應前瀏覽器標題為「Label Suite — 重設密碼」，檢查回覆 `200`、`data.purpose` 為 `"invite"` 後為「Label Suite — 設定密碼」
- **AND** 開啟一條過期的受邀者設定密碼連結，或受邀者連結的檢查回覆 `503` 時，瀏覽器標題為「Label Suite — 重設密碼」

#### Scenario: 個人設定頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，已登入的使用者開啟 `/account/profile`
- **THEN** 瀏覽器標題為「Label Suite — 個人設定」；切換為英文後為「Label Suite — Profile Settings」
- **AND** 個人資料讀取中與讀取失敗時，瀏覽器標題同樣是「Label Suite — 個人設定」

#### Scenario: 使用者管理頁與角色設定頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，系統管理員依序開啟 `/admin/user-management` 與 `/admin/role-settings`
- **THEN** 瀏覽器標題依序為「Label Suite — 使用者管理」與「Label Suite — 角色設定」；切換為英文後依序為「Label Suite — User Management」與「Label Suite — Role Settings」

#### Scenario: 任務列表的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，已登入的平台成員開啟 `/task-management/task-list`
- **THEN** 瀏覽器標題為「Label Suite — 任務列表」；切換為英文後為「Label Suite — Task List」
- **AND** 列表讀取中與讀取失敗時，瀏覽器標題同樣是「Label Suite — 任務列表」

#### Scenario: 新增任務的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，已登入的平台成員開啟 `/task-management/task-new`
- **THEN** 瀏覽器標題為「Label Suite — 新增任務」；切換為英文後為「Label Suite — New Task」
- **AND** 建立選項讀取中、讀取失敗與「標記設定檔」骨架時，瀏覽器標題同樣是「Label Suite — 新增任務」

#### Scenario: 任務詳情的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，專案負責人開啟 `/task-management/task-detail?task_id=<任務 T>`
- **THEN** 瀏覽器標題為「Label Suite — 任務詳情」，不含任務名稱；切換為英文後為「Label Suite — Task Detail」
- **AND** 讀取中、整頁載入失敗、找不到任務與無權限面板時，瀏覽器標題同樣是「Label Suite — 任務詳情」

#### Scenario: 標記清單的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，標記員開啟某任務的標記清單
- **THEN** 瀏覽器標題為「Label Suite — 標記清單」，不含任務名稱；切換為英文後為「Label Suite — Annotation List」
- **AND** 挑任務、尚未選擇任務、讀取中、載入失敗與找不到時，瀏覽器標題同樣是「Label Suite — 標記清單」

#### Scenario: 標記工作區的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，標記員開啟自己的一筆，再換到下一筆
- **THEN** 瀏覽器標題一直是「Label Suite — 標記作業」，不含任務名稱與第幾筆；切換為英文後為「Label Suite — Annotate」
- **AND** 讀取中、載入失敗、找不到與無權限時相同

#### Scenario: 審核員在標記工作區的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，審核員開啟自己的一個審核單位，再換到下一個
- **THEN** 瀏覽器標題一直是「Label Suite — 審核作業」；切換為英文後為「Label Suite — Review」

### Requirement: 開發頁只在開發模式註冊且不經過守門

前端 SHALL 只在開發模式註冊 `/dev/health`（健康檢查頁）與 `/dev/gallery`（元件展示頁）兩條路由，兩頁不經過登入守門。工作頁籤的開發用夾具頁（`/dev/tabs` 與其下的夾具頁）是唯一的例外：同樣只在開發模式註冊，但 SHALL 經過登入守門、畫在登入後外殼裡，未登入時與其他需要登入的路由一樣導向登入頁。`/` 與任何未註冊的路徑在開發模式與正式建置都 SHALL 依登入狀態導向（見 `auth-guard`），不再導向 `/dev/health`。

來源：ADR-005 D1；clarification Q1、Q14；畫面 artifact 第 4 版 Main.dc.html、Gallery.dc.html；login-auth-guard PL4、決定表 U7；workspace-tabs clarification Q1、`ui-design.md` §頁面與路由；規格 07-02 §頁籤列的位置 第 1 條（頁籤列只存在登入後外殼）。

#### Scenario: 開發模式可直接開啟健康檢查頁

- **WHEN** 在開發模式、沒有登入 cookie，開啟 `/dev/health`
- **THEN** 畫面顯示健康檢查頁，網址維持 `/dev/health`，沒有被導向登入頁

#### Scenario: 開發模式下根路徑依登入狀態導向

- **WHEN** 在開發模式、沒有登入 cookie，開啟 `/`
- **THEN** 網址變為 `/account/login`，不是 `/dev/health`

#### Scenario: 開發模式可直接開啟元件展示頁

- **WHEN** 在開發模式開啟 `/dev/gallery`
- **THEN** 畫面顯示元件展示頁，網址維持 `/dev/gallery`

#### Scenario: 開發模式的頁籤夾具頁經過登入守門

- **WHEN** 在開發模式、沒有登入 cookie，開啟 `/dev/tabs`
- **THEN** 網址變為 `/account/login`，畫面沒有夾具頁的內容

#### Scenario: 開發模式的頁籤夾具頁畫在外殼裡

- **WHEN** 在開發模式，已登入的平台成員開啟 `/dev/tabs`
- **THEN** 網址維持 `/dev/tabs`，畫面有側欄，主要內容區上方的工作頁籤列有作用中的「頁籤夾具」頁籤，內容區是夾具目錄頁

### Requirement: 正式建置含登入相關頁面且不含開發頁與測試替身

正式建置 SHALL 含登入頁、Google 回調、註冊頁、驗證連結落地頁、申請頁、設定密碼頁、儀表板、個人設定頁、使用者管理頁、角色設定頁、任務列表、新增任務、任務詳情、標記清單、標記工作區與依登入狀態導向的根路徑；建置輸出 MUST NOT 含兩個開發頁與工作頁籤夾具頁的程式碼、`/dev/` 路徑字串、模擬伺服器或假資料產生器的程式碼。

來源：ADR-005 D1；testing-agent-rules T6；clarification Q1、Q6、Q14；login-auth-guard PL4；dashboard-shell clarification「交給後續產出」（暫時落點由儀表板取代）；規格 01-02 §註冊頁、§註冊成功；self-register `ui-design.md` §頁面與路由；規格 01-03 §申請重設密碼、§設定新密碼；reset-password `ui-design.md` §頁面與路由；workspace-tabs clarification Q1；規格 01-04、06-01、06-02 已上線的頁面（D23 補齊列舉）；規格 03-01；task-list clarification D23；規格 03-02 §五個步驟；task-new-basics `ui-design.md` §頁面與路由；規格 03-03；task-detail-overview `ui-design.md` §頁面與路由；規格 04-01；annotation-list-shell `ui-design.md` §頁面與路由；規格 04-02；annotation-workspace-open `ui-design.md` §頁面與路由。

#### Scenario: 正式建置剪除開發頁

- **WHEN** 執行正式建置後搜尋建置輸出的所有 JavaScript 與 HTML 檔案
- **THEN** 找不到 `/dev/health`、`/dev/gallery`、`/dev/tabs` 字串
- **AND** 找不到工作頁籤夾具頁的文字，例如「頁籤夾具」「示範頁面 A」
- **AND** 找不到模擬伺服器套件與假資料產生器套件的程式碼

#### Scenario: 正式建置開啟根路徑依登入狀態導向

- **WHEN** 以正式建置的輸出、沒有登入 cookie，開啟 `/`
- **THEN** 只送出 `GET /api/v1/current-session` 一個查詢登入狀態的請求，網址變為 `/account/login`（這個請求數不含 `frontend-api-client` 在收到 `401 AUTH_REQUIRED` 時送出的那一次延續請求 `POST /api/v1/session-refreshes`）
- **AND** 頁面沒有健康檢查頁或元件展示頁的內容

#### Scenario: 正式建置在開發頁路徑也不顯示開發頁

- **WHEN** 以正式建置的輸出、沒有登入 cookie，開啟 `/dev/health`
- **THEN** 網址變為 `/account/login`，頁面沒有健康檢查頁的內容

#### Scenario: 正式建置沒有頁籤夾具頁

- **WHEN** 以正式建置的輸出，已登入的使用者開啟 `/dev/tabs`
- **THEN** 網址變為 `/dashboard/dashboard`，頁面沒有夾具頁的內容，工作頁籤列沒有「頁籤夾具」頁籤

#### Scenario: 正式建置含儀表板的文字

- **WHEN** 執行正式建置後搜尋建置輸出的所有 JavaScript 檔案
- **THEN** 找得到「開始你的第一個工作流程」與「平台使用者統計」
- **AND** 找不到「儀表板還在建置中」

#### Scenario: 正式建置含註冊頁與驗證連結落地頁

- **WHEN** 以正式建置的輸出、沒有登入 cookie，分別開啟 `/account/register` 與 `/account/verify-email`
- **THEN** 前者網址停在 `/account/register` 並顯示標題「建立帳號」或「目前不開放自行註冊」，後者網址停在 `/account/verify-email` 並顯示卡片標題「完成註冊」

#### Scenario: 正式建置含申請頁與設定密碼頁

- **WHEN** 以正式建置的輸出、沒有登入 cookie，分別開啟 `/account/forgot-password` 與 `/account/reset-password`（沒有 fragment）
- **THEN** 前者網址停在 `/account/forgot-password` 並顯示卡片標題「忘記密碼」，後者網址停在 `/account/reset-password` 並顯示「連結無法使用，請重新申請」

#### Scenario: 正式建置含已上線的登入後頁面

- **WHEN** 以正式建置的輸出，已登入的系統管理員依序開啟 `/account/profile`、`/admin/user-management`、`/admin/role-settings` 與 `/task-management/task-list`
- **THEN** 網址都停在原路徑，主標題依序是「個人設定」「使用者管理」「角色設定」「任務列表」，沒有被導回 `/dashboard/dashboard`

#### Scenario: 正式建置含新增任務

- **WHEN** 以正式建置的輸出，已登入的平台成員（`task.create` 開著）開啟 `/task-management/task-new`
- **THEN** 網址停在 `/task-management/task-new`，主標題是「新增任務」，沒有被導回 `/dashboard/dashboard`

#### Scenario: 正式建置含任務詳情

- **WHEN** 以正式建置的輸出、專案負責人登入後開啟 `/task-management/task-detail?task_id=<任務 T>`
- **THEN** 網址維持在任務詳情，頁面的 h1 是任務 T 的名稱，沒有落到儀表板

#### Scenario: 正式建置含標記清單

- **WHEN** 以正式建置的輸出，標記員登入後開啟 `/annotation/annotation-list?entry=nav`
- **THEN** 網址維持在標記清單，主標題是「標記清單」，沒有落到儀表板

#### Scenario: 正式建置含標記工作區

- **WHEN** 以正式建置的輸出，已登入的標記員開啟自己一筆的工作區網址
- **THEN** 網址停在 `/annotation/annotation-workspace`，看得到左欄「標記清單」，沒有被導回 `/dashboard/dashboard`

### Requirement: 換 Email 驗證連結落地頁的瀏覽器標題

換 Email 驗證連結落地頁 SHALL 設定瀏覽器標題「Label Suite — 變更電子郵件」，英文介面為「Label Suite — Change Email」，切換語言時跟著換；檢查中、連結不能用與沒有回應時標題都相同。

來源：frontend-agent-rules F9；規格 01-04 §換 Email 第 9 條條下註（落地頁卡片標題）、Q44；Scenario 01-04-S110。

#### Scenario: 換 Email 驗證連結落地頁的瀏覽器標題

- **WHEN** 介面語言為 `zh-TW`，開啟 `/account/verify-email-change#token=<已過期的權杖>`
- **THEN** 瀏覽器標題為「Label Suite — 變更電子郵件」；切換為英文後為「Label Suite — Change Email」

### Requirement: 正式建置含換 Email 驗證連結落地頁

正式建置 SHALL 含 `/account/verify-email-change` 這條路由與它的頁面程式碼。

來源：規格 01-04 §換 Email 第 6–9 條；email-change `ui-design.md` §頁面與路由；testing-agent-rules T6。

#### Scenario: 正式建置含換 Email 驗證連結落地頁

- **WHEN** 以正式建置的輸出、沒有登入 cookie，開啟 `/account/verify-email-change`（沒有 fragment）
- **THEN** 網址停在 `/account/verify-email-change`，顯示卡片標題「變更電子郵件」與「連結無法使用，請重新申請」
