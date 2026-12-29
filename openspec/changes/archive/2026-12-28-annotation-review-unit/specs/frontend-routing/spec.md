# Spec Delta

## MODIFIED Requirements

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
