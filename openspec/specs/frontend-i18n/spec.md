# frontend-i18n Specification

## Purpose

定義前端的介面語言：依瀏覽器語言在繁體中文（zh-TW）與英文（en）之間決定一次、所有介面文字取自兩份鍵集一致的語言檔、後端訊息原樣顯示不翻譯，且送給後端的語言偏好與介面語言一致，讓後續業務頁沿用同一套語系層。

## Requirements

### Requirement: 介面文字只取自語言檔

每個頁面的所有介面文字 SHALL 取自語言檔的翻譯鍵，依模組分為 `common`、`auth`、`appShell`、`dashboard`、`profile`、`admin`、`taskList`、`taskNew`、`taskDetail`、`annotationList`、`annotationWorkspace`、`answerControls`、`listControls`、`systemHealth`、`devGallery`、`devTabFixtures` 十六組；`common` 放跨頁共用與共用元件的文字（含標記階段與三個任務角色的名稱），`auth` 放登入頁、Google 回調、註冊頁、驗證連結落地頁、申請頁、設定密碼頁（含受邀者文案）與一次性連結共用的「連結無法使用」那一句，`appShell` 放登入後外殼的文字（含工作頁籤列、總覽選單、空狀態、頁籤說明、小標籤、規格 07-02 §頁籤的標題 第 2 條全部九種頁面的名稱與頁面種類名稱），`dashboard` 放儀表板的文字，`profile` 放個人設定頁的文字，`admin` 放使用者管理頁與角色設定頁的文字，`taskList` 放任務列表的文字（含狀態與「未建立清單」的中英文），`taskNew` 放新增任務的文字，`taskDetail` 放任務詳情的文字（標頭、分頁、整頁與分頁狀態、概覽、設定分頁），`annotationList` 放標記清單的文字，`annotationWorkspace` 放標記工作區的文字，`answerControls` 放新增任務、任務詳情與標記工作區共用的作答控制項的文字，`listControls` 放每張列表共用的篩選按鈕、可排序的表頭與排序按鈕的文字，這十三組啟動時載入；`systemHealth`、`devGallery` 只在對應的開發頁載入時才載入，`devTabFixtures` 只在開發模式啟動時載入（夾具頁沒有掛載時，它們的頁籤標題也要畫得出來），正式建置輸出 MUST NOT 含這三組的文字；`zh-TW` 與 `en` 兩份語言檔的鍵集 MUST 完全相同，任何一份多出或缺少鍵時測試失敗。元件展示頁上 variant 的值名稱原樣顯示、不翻譯。驗證信、說明已有帳號的信與重設密碼信的文字 MUST NOT 放在前端語言檔。輸出類型、新增任務的大分類與輸入類型、一致性指標的顯示名稱是例外：它們取自後端的輸出類型名單、建立選項與設定選項（依請求語言），MUST NOT 放在前端語言檔，前端也 MUST NOT 寫死它們的種類或名稱。

來源：architecture.mdx §i18n 兩層；api-agent-rules A8；`brand.md` 鐵律 10；login-auth-guard `ui-design.md` §元件樹；規格 07-01 §語言切換 第 1、4 條；sidebar-nav `ui-design.md` §文案；規格 02-01 §這一頁顯示哪一種版面 第 8 條、§導覽、語言與登出不在這一頁 第 3 條；dashboard-shell `ui-design.md` §文案、§交給 `planner`／`sd` 的明確事項（新增啟動時載入的 `dashboard`，暫時落點的文字隨暫時落點移除）；規格 01-02 §語言切換、§驗證信已寄出 附註、§已確認決議 Q16；規格 01-03 §連結無法使用；self-register `ui-design.md` §i18n 字串、clarification D10；規格 01-03 §語言切換、§設定新密碼 第 13、14 條、§已確認決議 Q14、Q16、Q18、Q19；reset-password `ui-design.md` §i18n 字串；規格 07-02 §頁籤的標題、§已確認決議 Q19–Q21；workspace-tabs `ui-design.md` §語言檔的鍵（頁籤列要畫沒有掛載的頁面的名稱，所以放啟動時載入的 `appShell`）、clarification Q1；profile-settings、user-management 已上線的 `profile`、`admin` 兩組（task-list clarification D23 補齊列舉）；規格 03-01 Q31；`AGENTS.md` Hard Rule 5；task-list clarification D2、P4；規格 03-02 §選這個任務要產出什麼 第 12 條；task-new-basics `ui-design.md` §文案、`api-contract.md` §getTaskCreationOptions；task-detail-overview `ui-design.md` §文案（namespace `taskDetail`）；規格 03-03 §設定分頁的區塊導覽與編輯 第 18 條；task-settings-edit `ui-design.md` §文案（`taskDetail` 的 `settings`，沿用的新增任務字面直接讀 `taskNew`）、clarification Q15；規格 03-03 §抽樣設定 第 9 條（指標由登錄表決定）；規格 04-01 Q24；annotation-list-shell `ui-design.md` §字面、§移到共用處的部分；規格 04-02；annotation-workspace-open `ui-design.md` §字面；annotation-answering `ui-design.md` §元件樹、§字面。

#### Scenario: 兩份語言檔的鍵集一致

- **WHEN** 比對 `zh-TW` 與 `en` 十六組語言檔的所有鍵
- **THEN** 兩份語言檔的鍵集完全相同

#### Scenario: 語言檔缺鍵時測試失敗

- **WHEN** `en` 的 `auth` 語言檔少了一個 `zh-TW` 有的鍵，執行鍵集一致測試
- **THEN** 測試失敗，訊息列出缺少的鍵名

#### Scenario: 開發頁的語言檔不進正式建置

- **WHEN** 執行正式建置後搜尋建置輸出的所有 JavaScript 與 HTML 檔案
- **THEN** 找不到 `systemHealth`、`devGallery`、`devTabFixtures` 三組語言檔的文字，例如 `DEV ONLY`、「系統健康檢查」、「元件展示」、「頁籤夾具」、「示範頁面 A」
- **AND** 找得到 `appShell` 的文字，例如「一般使用者」與「沒有開啟的頁籤」，也找得到 `dashboard` 的文字，例如「掌握任務進度與團隊協作狀態」

#### Scenario: 開發頁載入後才有該頁的文字

- **WHEN** 應用啟動後尚未開啟任何開發頁，查詢 `systemHealth` 的任一個翻譯鍵
- **THEN** 查不到該鍵的翻譯
- **AND** 開啟健康檢查頁後，頁面以 `systemHealth` 的文字顯示，h1 為「系統健康檢查」

#### Scenario: 夾具頁沒有掛載時夾具頁籤的標題仍畫得出來

- **WHEN** 在開發模式登入後開啟 `/dev/tabs/plain/a`，再切到「儀表板」頁籤並重新整理瀏覽器
- **THEN** 工作頁籤列上那個夾具頁籤的標題是「示範頁面 A」，不是翻譯鍵名
- **AND** 以正式建置的輸出開啟任何頁面時，查詢 `devTabFixtures` 的任一個翻譯鍵都查不到

#### Scenario: 工作頁籤的文字啟動時就在

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `appShell` 中頁籤列空狀態、儀表板與資料匯入與版本的頁面名稱、標記工作區頁面種類名稱與例外處置小標籤的鍵
- **THEN** 分別查到「沒有開啟的頁籤」／`No open tabs`、「儀表板」／`Dashboard`、「資料匯入與版本」／`Data Import & Versions`、「標記工作區」／`Annotation Workspace`、「例外處置」／`Exception Disposition`

#### Scenario: 儀表板的語言檔啟動時就在

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `dashboard` 的頁首主標題翻譯鍵
- **THEN** 分別查到「儀表板」與「Dashboard」
- **AND** `auth` 語言檔沒有「你已登入」或「儀表板還在建置中」的文字

#### Scenario: 註冊頁與落地頁的文字在 auth 語言檔

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `auth` 語言檔中註冊頁標題、說明卡標題、落地頁卡片標題與「連結無法使用」那一句的鍵
- **THEN** 分別查到「建立帳號」／`Create Account`、「目前不開放自行註冊」／`Self-registration is closed`、「完成註冊」／`Finish Signing Up`、「連結無法使用，請重新申請」／`This link can no longer be used. Please request a new one.`
- **AND** 兩份 `auth` 語言檔都沒有驗證信或說明已有帳號的信的主旨

#### Scenario: 申請頁與設定密碼頁的文字在 auth 語言檔

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `auth` 語言檔中申請頁標題、申請成功那一句、設定密碼頁標題、所有裝置那一句與受邀者標題的鍵
- **THEN** 分別查到「忘記密碼」／`Forgot Password`、「若此電子郵件已註冊，重設連結已寄出，請查收信箱。」／`If this email is registered, a reset link has been sent. Please check your inbox.`、「重設密碼」／`Reset Password`、「所有裝置上的登入狀態都已失效，請用新密碼重新登入。」／`You have been signed out on all devices. Please sign in with your new password.`、「設定密碼」／`Set Password`
- **AND** 兩份 `auth` 語言檔都沒有重設密碼信的主旨

#### Scenario: 任務列表的語言檔啟動時就在

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `taskList` 的主標題、草稿狀態與「未建立清單」的鍵
- **THEN** 分別查到「任務列表」／`Task List`、「草稿」／`Draft`、「未建立清單」／`No List Yet`
- **AND** `profile` 與 `admin` 兩組在兩種語言都已載入

#### Scenario: 輸出類型的名稱不在前端語言檔

- **WHEN** 搜尋 `zh-TW` 與 `en` 的所有前端語言檔，以及 `frontend/src` 的非測試原始碼
- **THEN** 找不到「實體辨識」「關係識別」`Entity Recognition`、`Relation Identification` 這些輸出類型名稱，也找不到 `entity_recognition`、`relation_identification` 這些輸出類型的 key
- **AND** 任務列表上的輸出類型標籤與篩選器選項，在後端名單把 `entity_recognition` 的英文名回成 `CANARY Entity` 時顯示 `CANARY Entity`

#### Scenario: 新增任務的語言檔啟動時就在

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `taskNew` 的副標題、離開確認標題與「請先選擇大分類」的鍵
- **THEN** 分別查到「依序完成五個步驟以建立標記任務」／`Complete five steps to create an annotation task`、「離開此頁面？」／`Leave this page?`、「請先選擇大分類」／`Please select a category first`
- **AND** `appShell` 查得到擋下說明「無權限建立任務」／`You don't have permission to create tasks.`

#### Scenario: 大分類與輸入類型的名稱不在前端語言檔

- **WHEN** 搜尋 `zh-TW` 與 `en` 的所有前端語言檔，以及 `frontend/src` 的非測試原始碼
- **THEN** 找不到「單一項目」「項目對」`Single item`、`Item pair` 這些輸入類型名稱，也找不到 `single_item`、`item_pair`、`classification` 這些 key 的字面；輸入欄位數量的說明以建立選項回傳的名稱代入
- **AND** 建立選項把「分類」的英文名回成 `CANARY Category` 時，新增任務的大分類選項顯示 `CANARY Category`

#### Scenario: 任務詳情的語言檔啟動時就在

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `taskDetail` 的整頁失敗標題、未開放分頁的說明與概覽卡片標題的鍵
- **THEN** 分別查到「任務詳情載入失敗」／`Task detail failed to load`、「這個分頁尚未開放，其他分頁可以照常使用。」／`This tab isn't available yet. The other tabs still work.`、「任務狀態與執行控制」／`Task status and run control`

#### Scenario: 設定分頁的文字在任務詳情語言檔

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `taskDetail` 中設定分頁的基本資料區塊標題、未儲存確認標題與內容過時那一句的鍵
- **THEN** 分別查到「基本資料」／`Task basics`、「放棄未儲存的變更？」／`Discard unsaved changes?`、「這個區塊在你編輯時已經被更新，這次的變更沒有儲存。請按「取消」放棄變更，再重新編輯。」／`This section was updated while you were editing, so your changes were not saved. Press Cancel to discard them, then edit again.`

#### Scenario: 設定分頁跟著介面語言切換

- **WHEN** 專案負責人在設定分頁的「基本資料」改過內容後切換成英文，再點導覽的「Label settings」
- **THEN** 導覽與卡片標題是英文，確認對話框的標題是 `Discard unsaved changes?`、按鈕是 `Cancel` 與 `Discard changes`

#### Scenario: 一致性指標的名稱取自平台

- **WHEN** 設定選項把實體辨識的指標名稱回成「測試指標甲」，專案負責人開啟抽樣設定
- **THEN** 實體辨識那一列顯示「測試指標甲」
- **AND** 兩份語言檔都找不到 `Krippendorff`、`ICC` 或 `Pairwise`

#### Scenario: 標記清單的語言檔啟動時就在

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `annotationList` 的兩種空狀態與快速入口的鍵
- **THEN** 分別查到「目前尚無資料。」／`No data yet.`、「找不到符合條件的資料。」／`No matching data.`、「快速繼續」／`Quick Resume`

#### Scenario: 標記階段與角色名稱只有一份

- **WHEN** 任務列表、成員管理與標記清單顯示「試標」「正式標記」與「標記員」「審核員」「專案負責人」
- **THEN** 中英文都取自 `common` 的同一組鍵，`taskList`、`taskDetail` 與 `annotationList` 沒有另一份

#### Scenario: 標記工作區的語言檔啟動時就在

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `annotationWorkspace` 的左欄標題、儲存狀態「尚未儲存的變更」與任務設定不完整的鍵
- **THEN** 分別查到「標記清單」／`Samples`、「尚未儲存的變更」／`Unsaved changes`、「任務設定不完整，沒有可作答的項目，暫時無法送出標記。請聯絡專案負責人。」／`The task settings are incomplete. There is nothing to answer, so you cannot submit for now. Contact the project leader.`

#### Scenario: 作答控制項的文字只有一份

- **WHEN** 新增任務的標記預覽、任務詳情的標記設定與標記工作區顯示「已標記清單」「無法判定 (Bypass)」與「退回」
- **THEN** 中英文都取自 `answerControls` 的同一組鍵，`taskNew` 與 `annotationWorkspace` 沒有另一份；搬移前後新增任務與任務詳情的文字逐字相同

#### Scenario: 列表控制項的文字只有一份

- **WHEN** 任何列表使用共用的篩選按鈕、可排序的表頭或手機的排序按鈕
- **THEN** 方向、日期區間、清除、排序與播報的中英文都取自 `listControls`，列表自己的語言檔只給欄位名稱與選項

### Requirement: 後端回的訊息原樣顯示

畫面要顯示後端錯誤外層的說明時，SHALL 原樣顯示 `message`，不經前端翻譯；它的語言由送出的語言偏好決定。帳號頁（登入頁、Google 回調、註冊頁、驗證連結落地頁、申請頁、設定密碼頁）的錯誤橫幅與面板只顯示語言檔的句子，MUST NOT 顯示後端的 `message`。任務列表刪除被擋下的通知（`NOT_FOUND`、`TASK_DELETE_FORBIDDEN`、`TASK_NOT_DRAFT`）同樣依 `code` 只顯示語言檔的句子，MUST NOT 顯示後端的 `message`。任務詳情設定分頁的儲存錯誤（`TASK_SETTINGS_INVALID`、`TASK_SETTINGS_CONFLICT`、`TASK_SETTINGS_RESET_UNCONFIRMED`、`TASK_SETTINGS_REQUEST_TOO_LARGE`、`TASK_NOT_DRAFT` 與其他失敗）同樣依 `code` 只顯示語言檔的句子，MUST NOT 顯示後端的 `message`。

來源：architecture.mdx §i18n 兩層；api-agent-rules A8；`ui-design.md` §資料來源；`docs/diagrams/architecture/frontend-routes.mdx` §登入相關頁面的行為；self-register clarification D16；reset-password `ui-design.md` §送出結果對到畫面、§刻意不揭露；規格 03-01 §刪除任務 第 6、7 條、Q31；task-list clarification D20、D29；task-settings-edit `api-contract.md` §介面文字的來源、`ui-design.md` §儲存的狀態、clarification §交給後續產出「錯誤只依 `code` 選語系檔文字」。

#### Scenario: 英文介面顯示後端回的英文訊息

- **WHEN** 介面語言為 `en`，後端以 `503` 回應 `message` 為 `The database is temporarily unavailable. Please try again later.` 的錯誤外層
- **THEN** 健康檢查頁顯示的後端說明正好是 `The database is temporarily unavailable. Please try again later.`

#### Scenario: 註冊頁的錯誤橫幅不顯示後端訊息

- **WHEN** 註冊送出收到 `503`、`message` 為 `CANARY-backend-message` 的錯誤外層
- **THEN** 錯誤橫幅顯示「平台暫時沒有回應，請稍後再試。」，畫面上沒有 `CANARY-backend-message`

#### Scenario: 設定密碼頁的橫幅與面板不顯示後端訊息

- **WHEN** 設定密碼頁送出新密碼收到 `503`、`message` 為 `CANARY-backend-message` 的錯誤外層，之後另一次開頁檢查收到 `400 ACCOUNT_LINK_UNUSABLE`、`message` 為 `CANARY-link-message`
- **THEN** 前者顯示「平台暫時沒有回應，請稍後再試。」，後者顯示「連結無法使用，請重新申請」，畫面上沒有出現 `CANARY-backend-message` 或 `CANARY-link-message`

#### Scenario: 任務列表的刪除通知不顯示後端訊息

- **WHEN** 任務列表的刪除依序收到 `403 TASK_DELETE_FORBIDDEN`、`404 NOT_FOUND` 與 `409 TASK_NOT_DRAFT`，三個錯誤外層的 `message` 依序是 `CANARY-forbidden`、`CANARY-not-found`、`CANARY-not-draft`
- **THEN** 通知依序是「無權限刪除任務」「無權限刪除任務」「此任務狀態不允許刪除」，畫面上沒有出現任何一個 `CANARY-` 字串

#### Scenario: 設定分頁的儲存錯誤不顯示後端訊息

- **WHEN** 設定分頁的儲存依序收到 `409 TASK_SETTINGS_CONFLICT`、`413 TASK_SETTINGS_REQUEST_TOO_LARGE`、`500 INTERNAL_ERROR` 與 `409 TASK_NOT_DRAFT`，四個錯誤外層的 `message` 依序是 `CANARY-conflict`、`CANARY-too-large`、`CANARY-internal`、`CANARY-not-draft`
- **THEN** 畫面依序顯示「這個區塊在你編輯時已經被更新，這次的變更沒有儲存。請按「取消」放棄變更，再重新編輯。」「設定內容太大，無法儲存。請縮減內容後再按一次「儲存」。」「儲存失敗，變更都沒有生效。內容還在，可以再按一次「儲存」。」「任務已經不是草稿，這個區塊不能再改，這次的變更沒有儲存。」，畫面上沒有出現任何一個 `CANARY-` 字串

### Requirement: 介面語言預設繁體中文並記住使用者的選擇

前端 SHALL 在啟動時讀取瀏覽器記住的語言選擇：值為 `zh-TW` 或 `en` 時用它，沒有值、讀不到或是其他值時一律為 `zh-TW`，不看瀏覽器回報的語言。使用者在登入頁或註冊頁的頁首、或登入後外殼的側欄（寬度 767px 以下為上方品牌列）切換語言後，介面語言即時改變並記住，之後開啟任何頁面、重新整理都沿用。開發頁 MUST NOT 提供語言切換控制項。

來源：規格 01-01 §語言切換 第 1–3 條、§資料欄位「語言」、§邊界情況、§已確認決議 Q5；規格 07-01 §語言切換 第 3 條與註、§已確認決議 Q7；architecture.mdx §i18n 兩層；api-agent-rules A8；Scenario「第一次來的人看到繁體中文」「記住的語言值無效時用繁體中文」「第一次登入預設繁體中文」「重新整理後語言保持」；規格 01-01 Scenario「切換語言後到註冊頁仍是同一種語言」「從註冊頁回到登入頁仍是同一種語言」（Issue #723 §從 #719 移交的驗收）；規格 01-02 §語言切換 第 4 條。

#### Scenario: 第一次來的人看到繁體中文

- **WHEN** 瀏覽器語言為 `en-US`、沒有記住過語言，開啟登入頁
- **THEN** 介面語言為 `zh-TW`，登入卡的副標為「登入你的帳號」
- **AND** 登入頁設定請求的 `Accept-Language` 為 `zh-TW`

#### Scenario: 記住的語言值無效時用繁體中文

- **WHEN** 瀏覽器記住的語言值分別為 `ja`、空字串、`EN-us`，開啟登入頁
- **THEN** 三次的介面語言都是 `zh-TW`，畫面沒有出現錯誤

#### Scenario: 切換後的語言跨頁沿用

- **WHEN** 使用者在登入頁切換為英文後登入，到達 `/dashboard/dashboard`
- **THEN** 落點與側欄以英文顯示，請求的 `Accept-Language` 為 `en`

#### Scenario: 切換語言後到註冊頁仍是同一種語言

- **WHEN** 這個部署有設定寄信服務，使用者在登入頁切換為英文後點 `Register`
- **THEN** 網址變成 `/account/register`，註冊頁以英文顯示，標題為 `Create Account`

#### Scenario: 從註冊頁回到登入頁仍是同一種語言

- **WHEN** 使用者在登入頁切換為英文後前往註冊頁，再從註冊頁點 `Sign in` 回到登入頁
- **THEN** 登入頁仍以英文顯示，語言切換鈕顯示 `EN`

#### Scenario: 重新開啟後沿用記住的語言

- **WHEN** 使用者在登入頁切換為英文後重新整理頁面
- **THEN** 登入頁仍以英文顯示，語言切換鈕顯示 `EN`

#### Scenario: 開發頁沒有語言切換控制項但沿用記住的語言

- **WHEN** 瀏覽器記住的語言為 `en`，開啟健康檢查頁與元件展示頁
- **THEN** 兩頁都以英文介面顯示，都沒有可切換介面語言的控制項

#### Scenario: 第一次登入預設繁體中文

- **WHEN** 瀏覽器語言為 `en-US`、從來沒有切換過語言的使用者第一次登入，到達 `/dashboard/dashboard`
- **THEN** 側欄與落點都是繁體中文，第一個導覽項為「儀表板」

#### Scenario: 重新整理後語言保持

- **WHEN** 使用者在 `/dashboard/dashboard` 以側欄的語言切換改為英文，接著重新整理頁面
- **THEN** 側欄與落點仍是英文，第一個導覽項為「Dashboard」

### Requirement: 缺少目前語言的文字時顯示繁體中文

英文介面下某個翻譯鍵在英文語言檔查不到時，畫面 SHALL 顯示該鍵的繁體中文文字，MUST NOT 顯示鍵名、空白或中斷畫面；其他文字照常是英文，控制項照常可用。這是執行期的保護，鍵集一致測試仍要求兩份語言檔的鍵集相同。

來源：規格 07-01 §邊界情況「某個名詞缺少目前語言的文字」；Scenario「術語缺少翻譯時顯示備用文字」；clarification P1。

#### Scenario: 術語缺少翻譯時顯示備用文字

- **WHEN** 英文語言檔缺少「任務管理」這個導覽項的鍵，使用者把介面切換為英文
- **THEN** 該導覽項顯示「任務管理」，其他導覽項都是英文，畫面上沒有任何翻譯鍵名
- **AND** 點該導覽項照常導覽

### Requirement: 成員管理與三個設定區塊的文字在任務詳情語言檔並依錯誤代碼選字

成員管理分頁與設定分頁的標記說明、抽樣設定、審核設定三個區塊的介面文字 SHALL 取自 `taskDetail` 語言檔，`zh-TW` 與 `en` 鍵集相同；與新增任務同一個欄位的說明、上限與被拒文字 SHALL 直接讀 `taskNew` 的鍵，同一個字面 MUST NOT 有兩個鍵。這些畫面上的錯誤說明 MUST 依錯誤外層的 `code` 從語言檔選字，MUST NOT 顯示後端回的 `message`。邀請信的文字 MUST NOT 放在前端語言檔。任務角色名稱（專案負責人、審核員、標記員）取自語言檔，MUST NOT 以後端回的值直接顯示。

來源：規格 03-03 §設定分頁的區塊導覽與編輯 第 18、21 條、§成員管理；architecture.mdx §i18n 兩層；api-agent-rules A8；ui-design §文案；api-contract §錯誤碼與訊息；clarification Q11。

#### Scenario: 成員管理的文字在任務詳情語言檔

- **WHEN** 應用啟動後尚未開啟任何頁面，分別以 `zh-TW` 與 `en` 查詢 `taskDetail` 中成員管理的「加入成員」標題、成員清單表頭「最後活動」與審核指派唯讀說明的鍵
- **THEN** 分別查到「加入成員」／`Add members`、「最後活動」與它的英文、「審核指派一律由系統自動執行：試標以樣本為單位、正式標記平均分派給被勾選的審核員；此區塊僅呈現結果，不提供手動操作。」與它的英文

#### Scenario: 成員操作的錯誤不顯示後端訊息

- **WHEN** 專案負責人在成員管理依序收到停用最後一位專案負責人的 `409 TASK_LAST_LEADER`、移除已被移除的人的 `404 NOT_FOUND`、試算失敗的 `500 INTERNAL_ERROR`，`message` 依序是 `CANARY-last-leader`、`CANARY-gone`、`CANARY-internal`
- **THEN** 畫面依序顯示「最後一位專案負責人不能停用或移除」「這位成員的狀態已經改變，清單已更新。」「沒辦法確認這個操作的影響，請稍後再試。」，找不到任何 `CANARY-` 字串

#### Scenario: 三個區塊的儲存錯誤不顯示後端訊息

- **WHEN** 專案負責人儲存審核設定收到 `409 TASK_SETTINGS_CONFLICT`、儲存標記說明收到 `409 TASK_GUIDELINE_LOCKED`，`message` 依序是 `CANARY-conflict`、`CANARY-locked`
- **THEN** 第一次顯示「勾選的審核員有人已被停用或移除，清單已更新，請再確認一次。」，第二次顯示語言檔裡任務離開可編輯狀態的那一句，畫面找不到任何 `CANARY-` 字串

#### Scenario: 成員管理跟著介面語言切換

- **WHEN** 專案負責人在成員管理切換成英文
- **THEN** 三張卡片的標題依序是 `Add members`、`Current members`、`Review assignment`，任務角色欄的值是英文
