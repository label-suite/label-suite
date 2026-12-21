# dashboard Specification

## Purpose

定義登入後第一頁 `/dashboard/dashboard`：依系統角色與任務角色決定唯一一種版面、每一種版面共用的頁首、讀取任務角色時的骨架與錯誤、還沒有任務角色的人看到的行動入口卡與去處、系統管理員的平台使用者統計與示範值標示，以及語言、窄螢幕、鍵盤與測試集答案不外露的資料邊界。

## Requirements

### Requirement: 只有系統角色有效的登入者看得到儀表板

`/dashboard/dashboard` SHALL 只畫給系統角色為平台成員（`user`）或系統管理員（`super_admin`，含 Seeder 管理員）的登入者。沒有可通行的登入狀態時 SHALL 以取代歷史紀錄的方式前往 `/account/login`。系統角色不在這兩個值裡時，畫面 SHALL 把它當成沒有可通行的登入狀態：頁面 MUST NOT 畫頁首或任何版面，SHALL 以取代歷史紀錄的方式前往 `/account/login` 並停在登入頁；只給已登入者與只給未登入者的頁面對這個登入者的判定 MUST 一致，所以只導向一次，MUST NOT 在登入頁與儀表板之間來回。過程中 MUST NOT 另外結束登入狀態。

來源：02-01 角色無效時導向登入頁、未登入時導向登入頁；02-01 §這一頁顯示哪一種版面 第 4 條、§卡控機制 第 1、2 列、§邊界情況「系統角色是空的或是未知的值」；規格 01-05；clarification「不需維護者決定」表 sa-7、T-3。

#### Scenario: 角色無效時導向登入頁

- **WHEN** 已登入的使用者開啟 `/dashboard/dashboard`，目前登入狀態的查詢回覆 `200`，`data.user.role` 為 `"guest"`
- **THEN** 網址變成 `/account/login` 並停在那裡，畫面是沒有錯誤橫幅的登入頁；從開啟到停下，網址只導向這一次，沒有再被帶回 `/dashboard/dashboard`
- **AND** 瀏覽器上一頁不會回到 `/dashboard/dashboard`
- **AND** 導向前後畫面上都沒有出現主標題「儀表板」或任何版面內容
- **AND** 整個過程只送出 1 次 `GET /api/v1/current-session`，沒有送出 `DELETE /api/v1/current-session`

#### Scenario: 未登入時導向登入頁

- **WHEN** 沒有登入 cookie 的訪客直接開啟 `/dashboard/dashboard`
- **THEN** 網址變成 `/account/login`，沒有 query string，瀏覽器上一頁不會回到 `/dashboard/dashboard`
- **AND** 畫面上沒有出現主標題「儀表板」

### Requirement: 版面依系統角色與任務角色決定且只有一種

系統管理員 SHALL 拿到全平台版面，版面 MUST NOT 依任務角色決定、也 MUST NOT 等待任務角色的讀取。平台成員 SHALL 依自己在任何任務擁有的任務角色拿到一種版面；一個任務角色都沒有時是還沒有任務角色的版面（行動入口卡，卡 A 顯示與否見「權限設定關掉建立新任務或檢視任務列表時不顯示卡 A」），MUST NOT 是空的任務列表。使用者 MUST NOT 能以網址參數或任何控制項指定版面。

來源：02-01 沒有任務角色的人拿到行動入口；02-01 §這一頁顯示哪一種版面 第 1、2 條與註（場景模式不是產品功能）、§卡控機制「系統管理員進入這一頁」、§邊界情況「平台成員一個任務角色都沒有，權限設定的「建立新任務」與「檢視任務列表」都開著」、§業務流程 A1；02-01-S02、Q23；PRD §權限矩陣「02 儀表板」。擁有任務角色的三種版面與優先序的驗收不在本次，見 clarification「移出本次的驗收標準」。

#### Scenario: 沒有任務角色的人拿到行動入口

- **WHEN** 平台成員（在任何任務都沒有任務角色，「建立新任務」與「檢視任務列表」兩格都開著）登入後到達 `/dashboard/dashboard`
- **THEN** 頁面顯示區塊標題「開始你的第一個工作流程」與三張行動入口卡，每張卡有標題、說明與 3 個步驟，只有卡 A 有按鈕
- **AND** 頁面沒有任務列表、沒有「平台使用者統計」

#### Scenario: 系統管理員不讀任務角色

- **WHEN** 系統管理員到達 `/dashboard/dashboard`，任務角色來源分別處於讀取中與讀取失敗
- **THEN** 兩種情況下頁面都直接顯示「平台使用者統計」區塊
- **AND** 頁面沒有骨架佔位、沒有「儀表板載入失敗」、沒有「開始你的第一個工作流程」

#### Scenario: 網址參數不能指定版面

- **WHEN** 平台成員（沒有任務角色，兩格都開著）開啟 `/dashboard/dashboard?scenario=admin&view=empty`
- **THEN** 頁面與開啟 `/dashboard/dashboard` 時相同，是三張行動入口卡，沒有「平台使用者統計」
- **AND** 畫面上沒有切換版面的控制項

### Requirement: 每一種版面最上方都有同一個頁首

頁面最上方 SHALL 顯示主標題「儀表板」（一級標題）與副標題「掌握任務進度與團隊協作狀態」；頁首 SHALL 在每一種版面，以及讀取任務角色時的骨架與錯誤畫面上都顯示，位置不隨版面改變。頁首不可聚焦。

來源：02-01 頁首在每一種版面都顯示（本次部分：還沒有任務角色的版面、全平台版面、骨架、錯誤畫面；三種任務角色版面的頁首移交，見 clarification「移出本次的驗收標準」）；02-01 §這一頁顯示哪一種版面 第 5–7 條。

#### Scenario: 頁首在每一種版面都顯示

- **WHEN** 介面語言為繁體中文，依序以平台成員（沒有任務角色）、系統管理員開啟 `/dashboard/dashboard`，再以平台成員在任務角色來源讀取中、讀取失敗時開啟
- **THEN** 四種畫面的內容區第一個元素都是頁首：一級標題「儀表板」，其後是「掌握任務進度與團隊協作狀態」
- **AND** 四種畫面上頁首都排在版面內容、骨架或錯誤畫面之前

### Requirement: 讀取任務角色時顯示骨架並直接換成版面

平台成員的任務角色還沒讀到，或讀到「沒有任何任務角色」但卡 A 的兩格還沒讀到時，版面區 SHALL 顯示「指標卡加任務列表」佈局的骨架佔位：頁首照常顯示，資料位置是灰色佔位塊，MUST NOT 出現空白頁、沒有樣式的裸畫面或任何一種版面。讀完時 SHALL 直接換成對應的版面，中間 MUST NOT 有空白；骨架與最終版面長得不同時也直接換，MUST NOT 先畫三張卡再縮成兩張，或先畫兩張再長出第三張。

來源：02-01 讀取任務角色時顯示骨架、讀完無縫換成實際內容、骨架與最終版面不同也直接切換；02-01 §這一頁顯示哪一種版面 第 9–12 條、§卡控機制「讀取任務角色還沒回來」、§邊界情況「讀取任務角色很慢」「骨架用的佈局和最後的版面不一樣」；clarification Q1；02-01 §還沒有任務角色的人看到什麼 第 9 條；本 change `ui-design.md` §畫面狀態「儀表板行動入口」loading。

#### Scenario: 讀取任務角色時顯示骨架

- **WHEN** 平台成員到達 `/dashboard/dashboard`，任務角色來源處於讀取中
- **THEN** 頁首照常顯示；版面區有一個標示忙碌、可存取名稱為「載入中」的骨架區域，內含一個有四格指標的佔位區塊與一個有三列的佔位區塊
- **AND** 畫面上沒有三張行動入口卡、沒有「儀表板載入失敗」

#### Scenario: 讀完無縫換成實際內容

- **WHEN** 骨架正在顯示，任務角色來源由讀取中變成完成
- **THEN** 從骨架到版面之間的每一次畫面更新，版面區都是骨架或版面其中之一，沒有一次兩者都不在
- **AND** 換成版面後骨架區域不在畫面上，焦點沒有移動

#### Scenario: 骨架與最終版面不同也直接切換

- **WHEN** 骨架正在顯示，任務角色來源完成，回答是「任何任務都沒有任務角色」，卡 A 的兩格讀回來兩格都開著
- **THEN** 版面區直接換成「開始你的第一個工作流程」與三張行動入口卡，沒有先出現指標卡或任務列表

#### Scenario: 卡 A 的兩格回來之前仍是骨架

- **WHEN** 平台成員到達 `/dashboard/dashboard`，任務角色來源回答「任何任務都沒有任務角色」，`GET /api/v1/dashboard-entry-access` 還沒回應
- **THEN** 版面區仍是標示忙碌、可存取名稱為「載入中」的骨架，畫面上沒有任何行動入口卡
- **AND** 回應 `{"canCreateTask": false, "canViewTaskList": true}` 到了之後，版面區直接換成卡 B、C 兩張，過程中沒有出現過卡 A

### Requirement: 讀取任務角色失敗時顯示錯誤與重試

任務角色讀取失敗時，版面區 SHALL 結束骨架，顯示標題「儀表板載入失敗」、說明「無法載入任務成員資格資料，請稍後再試。」與「重試」按鈕；那次失敗帶有追蹤碼時，說明下方依 `error-trace-display` 附上「追蹤碼：{追蹤碼}」與「複製」，沒有追蹤碼時不顯示那一行。MUST NOT 改成任何一種版面、MUST NOT 結束登入狀態、MUST NOT 導向登入頁；錯誤畫面之後重新整理頁面，使用者 SHALL 仍是登入狀態。按「重試」後版面區 SHALL 回到骨架，焦點移到骨架的狀態提示；再失敗時回到同一個錯誤畫面、焦點在「重試」；重試成功時換成版面，焦點 MUST NOT 被之後掛上的版面搶走。

來源：02-01 讀取失敗顯示錯誤與重試、讀取失敗不改用其他版面、讀取失敗不清掉登入狀態、重試後再失敗仍留在錯誤畫面；02-01 §這一頁顯示哪一種版面 第 9、13–15 條、§卡控機制「讀取任務角色失敗」四列、§邊界情況「讀取任務角色失敗」「讀取失敗後按重試又失敗」；Scenario 02-01-S14、S15、S16、S17；dashboard-shell clarification Q1、Q11、「不需維護者決定」表 U1；error-trace-id proposal 維護者裁定 D3；issue #766「從 #722 移交的驗收」三項；本 change clarification Q10。

#### Scenario: 讀取失敗顯示錯誤與重試

- **WHEN** 平台成員到達 `/dashboard/dashboard`，任務角色彙總回 `500`，錯誤外層的 `traceId` 是 `9c1d7e2a-0000-4000-8000-000000000001`
- **THEN** 骨架不在畫面上；版面區有一個朗讀用的警示區域，顯示「儀表板載入失敗」、「無法載入任務成員資格資料，請稍後再試。」與一個可存取名稱為「重試」的按鈕
- **AND** 說明下方一行是「追蹤碼：9c1d7e2a-0000-4000-8000-000000000001」與「複製」；畫面上沒有錯誤代碼或後端的 `message`

#### Scenario: 斷線時沒有追蹤碼那一行

- **WHEN** 平台成員到達 `/dashboard/dashboard`，任務角色彙總的請求沒有送達
- **THEN** 顯示「儀表板載入失敗」、說明與「重試」，沒有「追蹤碼」字樣與「複製」按鈕

#### Scenario: 讀取失敗不改用其他版面

- **WHEN** 同「讀取失敗顯示錯誤與重試」的錯誤畫面
- **THEN** 畫面上沒有「開始你的第一個工作流程」與三張行動入口卡，也沒有「平台使用者統計」或任何指標卡

#### Scenario: 讀取失敗不清掉登入狀態

- **WHEN** 同「讀取失敗顯示錯誤與重試」的錯誤畫面持續顯示，使用者接著重新整理頁面
- **THEN** 從錯誤畫面出現起，沒有送出 `DELETE /api/v1/current-session`，網址一直是 `/dashboard/dashboard`，沒有被帶到 `/account/login`
- **AND** 重新整理後側欄仍顯示同一位使用者的名稱

#### Scenario: 重試後再失敗仍留在錯誤畫面

- **WHEN** 錯誤畫面已顯示，使用者以鍵盤按「重試」，任務角色彙總再一次回 `500`
- **THEN** 按下後、結果回來前，版面區是骨架，畫面上沒有可按的「重試」，焦點在骨架區可存取名稱為「載入中」的狀態提示上
- **AND** 結果回來後回到同一個錯誤畫面，「儀表板載入失敗」與「重試」都在，焦點在「重試」上

#### Scenario: 重試成功後焦點不被版面搶走

- **WHEN** 錯誤畫面已顯示，使用者以鍵盤按「重試」，任務角色彙總這次回 `{ "heldRoles": [] }`，接著卡 A 的兩格回兩格都開著
- **THEN** 版面區換成三張行動入口卡，之後焦點沒有再自動移動；使用者離開儀表板再回來時，焦點沒有被移到版面裡

### Requirement: 還沒有任務角色的人看到三張行動入口卡

「建立新任務」與「檢視任務列表」兩格都開著時，還沒有任務角色的版面 SHALL 依序顯示區塊標題「開始你的第一個工作流程」、副標「建立一個任務，或等專案負責人把你加入任務。」與卡 A、B、C 三張行動入口卡；每張卡有標題、說明與三個依序排列的步驟（各有名稱與說明），只有卡 A 有行動按鈕，卡 B、卡 C 原本按鈕的位置是一句說明（見「卡 B 與卡 C 是沒有按鈕的說明卡」），文字見 Scenario。卡 B 的說明、第 3 步名稱與第 3 步說明用「送出」。切換語言時這些文字 SHALL 一起換。任一格關掉時的呈現見「權限設定關掉建立新任務或檢視任務列表時不顯示卡 A」。

來源：02-01 沒有任務角色的人拿到行動入口、行動入口卡文案與步驟、行動入口卡切換語言；02-01 §還沒有任務角色的人看到什麼 第 1–5、9 條、§已確認決議 Q16、Q21；02-01 §還沒有任務角色的人看到什麼 第 1、10 條、Q23、Q24、Q25；02-01-S02、S18、S19；clarification Q12（卡 B 用「送出」，取代 Q6、Q10 與 Issue #722 維護者 2026-11-28 對卡 B 用「提交」的決定）。

#### Scenario: 行動入口卡文案與步驟

- **WHEN** 介面語言為繁體中文，平台成員（沒有任務角色，兩格都開著）檢視三張行動入口卡
- **THEN** 卡 A 標題「建立標記專案」、說明「上傳資料、設定標籤規則、指派團隊成員。」、三步依序「建立任務」「上傳資料」「指派人員」、按鈕「開始建立任務」
- **AND** 卡 B 標題「進行資料標記」、說明「查看待辦任務，完成資料標記並送出結果。」、三步依序「開啟任務」「進行標記」「送出標記」、第 3 步說明「自我檢查標記一致性，送出標記結果」，沒有按鈕
- **AND** 卡 C 標題「進行標記審核」、說明「逐標記員獨立審核，直接修正結果，歧異交付仲裁。」、三步依序「審核標記」「修正或仲裁」「完成審核」，沒有按鈕
- **AND** 區塊副標是「建立一個任務，或等專案負責人把你加入任務。」，不含「三個行動入口」
- **AND** 每張卡的三個步驟是一個有三個項目的有序清單

#### Scenario: 行動入口卡切換語言

- **WHEN** 上一個 Scenario 的畫面上，使用者從側欄把語言切換為英文
- **THEN** 不重新載入頁面，區塊標題變成「Start Your First Workflow」，副標變成「Create a task, or wait for a project lead to add you to one.」
- **AND** 三張卡的標題依序是「Create Labeling Project」「Conduct Data Labeling」「Conduct Labeling Review」，只有卡 A 有按鈕「Start Creating Task」
- **AND** 三步名稱依序是「Create Task」「Upload Data」「Assign Team」、「Open Task」「Annotate」「Submit Annotation」、「Review Annotations」「Correct or Arbitrate」「Complete Review」，三張卡的說明也都沒有中文字

### Requirement: 系統管理員的平台使用者統計是標了示範值的固定值

全平台版面 SHALL 有區塊 A：標題「平台使用者統計」、副標「系統概況」，依序四張指標卡「總用戶」「專案負責人」「標記員」「審核員」，標籤在上、數值在下，數值都是「0 人」。同一個區塊裡、四張卡下方 SHALL 有看得見的文字「示範用靜態值：這些指標卡尚未接上實際資料，算法另案定義。」，隨語言切換；它 MUST NOT 只放在提示或輔助屬性裡，也 MUST NOT 改動卡片的標籤與數值。

來源：02-01 系統管理員的平台使用者統計；02-01 示範值標示出現在每一種版面（本次部分：系統管理員版面的區塊 A；專案負責人、標記員版面的標示移交）；02-01 §系統管理員看到的四個區塊 第 1、2、4 條、§審核概況那三張卡是示範值 第 2、4–8 條、§已確認決議 Q4、Q19；規格 06-02 §五個已登錄、待啟用的鍵 第 10 條；Issue #722 維護者 2026-11-28 決定（系統管理員只有區塊 A）；clarification Q2、Q5。

#### Scenario: 系統管理員的平台使用者統計

- **WHEN** 介面語言為繁體中文，系統管理員檢視 `/dashboard/dashboard` 的「平台使用者統計」
- **THEN** 區塊有標題「平台使用者統計」與副標「系統概況」，四張指標卡依序是「總用戶」「專案負責人」「標記員」「審核員」
- **AND** 每張卡的數值都是「0 人」，標籤在數值上方
- **AND** 區塊裡沒有任何可聚焦的控制項

#### Scenario: 示範值標示出現在每一種版面

- **WHEN** 系統管理員檢視「平台使用者統計」區塊，接著把語言切換為英文
- **THEN** 切換前，同一個區塊裡、四張指標卡下方有可見文字「示範用靜態值：這些指標卡尚未接上實際資料，算法另案定義。」，它不是提示框，也不只存在於 `aria-*` 屬性
- **AND** 切換後那行文字變成「Demo static values: these metric cards are not yet connected to real data; how they are calculated is defined separately.」，四張卡的標籤依序是「Total Users」「Project Leaders」「Annotators」「Reviewers」
- **AND** 四張卡的標籤與數值字串和移除那行標示時相同

### Requirement: 儀表板碰不到標準答案與測試集

儀表板能接觸到的一切——頁首、行動入口卡、平台使用者統計、骨架、錯誤畫面、擋下說明、頁面送出的請求與收到的回應，以及卡片連結交給下一頁的網址——MUST NOT 含標準答案、參考答案、測試集標記或任何任務、資料集、項目的資料。頁面用於判斷身分的後端查詢 SHALL 只有讀取目前登入者自己身分的那一個（不含收到 `401 AUTH_REQUIRED` 時為延續登入狀態送出的那一次請求）。還沒有任務角色的平台成員另讀一次 `GET /api/v1/dashboard-entry-access`。只有桌面展開使用者區且本人有圖片時，外殼另可讀該版本的私有圖片；首頁不查個人資料。

來源：01-04-S11；07-01 §不同螢幕寬度的呈現；02-01-S78（任務列移交）、§這一頁看不到標準答案 第 1–3 條、Q21、§卡控機制「這一頁要用的資料」；Hard Rule 6；PRD §權限矩陣 附註；`api-contract.md` §getCurrentSession；本 change `api-contract.md` §getDashboardEntryAccess。

#### Scenario: 儀表板不出現標準答案

- **WHEN** 記錄沒有自訂頭像的平台成員（沒有任務角色）與系統管理員各自開啟 `/dashboard/dashboard` 期間頁面送出的所有後端請求與回應、頁面上的文字與每個連結的 `href`
- **THEN** 身分查詢只有 `GET /api/v1/current-session`（這個請求數不含 `frontend-api-client` 在收到 `401 AUTH_REQUIRED` 時送出的那一次延續請求 `POST /api/v1/session-refreshes`），它的 `data` 恰好是 `{"user": {"id", "name", "email", "role", "avatarUrl"}}` 五欄，沒有任何任務、資料集或項目的欄位
- **AND** 平台成員另外只有一次 `GET /api/v1/dashboard-entry-access`，它的 `data` 恰好是 `canCreateTask` 與 `canViewTaskList` 兩個布林；系統管理員沒有這一次
- **AND** 回應（含入口權限讀取的回應）、頁面文字與連結中都沒有名稱含 `answer`、`groundTruth`、`ground_truth`、`gold`、`isTest`、`is_test` 的欄位或參數，也沒有任何任務或資料集的識別碼

#### Scenario: 骨架與錯誤畫面不帶任何資料

- **WHEN** 平台成員分別在任務角色來源讀取中與讀取失敗時檢視 `/dashboard/dashboard`
- **THEN** 骨架只有灰色佔位塊與「載入中」，錯誤畫面只有固定的標題、說明與「重試」；兩者都沒有任務名稱、任務數或任何後端訊息

#### Scenario: 首頁只在顯示本人自訂頭像時讀圖片

- **WHEN** 同一個有自訂圖的帳號分別以展開側欄、收合側欄與手機寬度開啟儀表板，另以沒有自訂圖的帳號開啟展開側欄的儀表板；兩個帳號都是沒有任務角色的平台成員
- **THEN** 只有第一種在本人身分查詢之外讀取一次該身分提供的版本圖檔；四種都另有一次 `GET /api/v1/dashboard-entry-access`，這幾個請求完成的先後不拘。四種均未查個人設定或新增任務、資料集、項目、答案的資料請求；圖檔回應只有本人已提交的位元組。

### Requirement: 頁面內容隨語言一起換且缺翻譯不中斷

切換介面語言時，頁首、區塊標題與副標、指標標籤與數值、示範值標示、行動入口卡與錯誤畫面的文字 SHALL 不重新載入頁面就一起換。某個文字缺少目前語言的翻譯時 SHALL 保留繁體中文原文，其餘照常切換，頁面照常可用。

來源：02-01 頁面內容隨語言一起換（本次部分：頁首、行動入口卡、區塊 A、錯誤畫面；其餘區塊移交）、缺少翻譯時不中斷互動；02-01 §這一頁顯示哪一種版面 第 8 條、§導覽、語言與登出不在這一頁 第 3、5 條、§卡控機制「某個文字缺少目前語言的翻譯」；`frontend-i18n` Requirement「缺少目前語言的文字時顯示繁體中文」。

#### Scenario: 頁面內容隨語言一起換

- **WHEN** 介面語言為繁體中文，系統管理員停在 `/dashboard/dashboard`，從側欄切換為英文
- **THEN** 不重新載入頁面，主標題變成「Dashboard」、副標題變成「Track task progress and team collaboration at a glance」，區塊標題變成「Platform Stats」、副標「System overview」，四張卡的數值依序是「0 Users」「0 Leaders」「0 Annotators」「0 Reviewers」
- **AND** 在任務角色來源讀取失敗的錯誤畫面切換為英文時，文字變成「Failed to load dashboard」「Task membership data could not be loaded. Please try again.」與「Retry」

#### Scenario: 缺少翻譯時不中斷互動

- **WHEN** 英文語言檔缺少卡 A 標題的翻譯，平台成員（沒有任務角色）在 `/dashboard/dashboard` 切換為英文
- **THEN** 卡 A 標題顯示「建立標記專案」，其餘文字都換成英文
- **AND** 卡 A 的行動按鈕仍是可以點擊的連結，`href` 不變，卡 B、卡 C 的說明句照常換成英文

### Requirement: 各種寬度都能用且指標卡維持可讀

任何視窗寬度下頁面 MUST NOT 需要左右捲動，內容不被外殼的導覽遮住。寬度 767px 以下，平台使用者統計的四張指標卡 SHALL 排成兩欄；寬度足夠時欄寬維持可讀，欄寬不夠就換列，標籤 MUST NOT 被壓成異常窄的一欄。每個控制項 SHALL 只用鍵盤就走得到，取得焦點時有看得見的焦點框。

來源：02-01 窄螢幕指標卡排兩欄（本次部分：區塊 A）、側欄收合時長標籤仍可讀（本次部分：區塊 A 的「專案負責人」）、任何寬度都不需左右滑動（本次部分：還沒有任務角色的版面、全平台版面）、鍵盤可以走完整頁（本次部分：還沒有任務角色的版面；全平台版面的區塊 A 沒有可聚焦的控制項）；骨架與錯誤畫面不是版面，不在這兩條的本次範圍；02-01 §在窄螢幕上的呈現 第 1、2、6、7 條、§邊界情況「使用者在窄螢幕看系統管理員版面」「使用者在寬螢幕把側欄收起來」；clarification Q9。

#### Scenario: 窄螢幕指標卡排兩欄

- **WHEN** 系統管理員在寬度 375px 的視窗檢視「平台使用者統計」
- **THEN** 四張指標卡排成兩欄：「總用戶」與「專案負責人」上緣對齊在同一列，「標記員」與「審核員」在下一列

#### Scenario: 側欄收合時長標籤仍可讀

- **WHEN** 系統管理員在寬度 1280px 的視窗收合側欄，檢視「平台使用者統計」
- **THEN** 「專案負責人」標籤完整顯示在一行內，沒有被截斷或拆成多行，每張指標卡的寬度不小於 150px

#### Scenario: 任何寬度都不需左右滑動

- **WHEN** 分別在寬度 375px、820px、1280px 的視窗，以平台成員（沒有任務角色）與系統管理員檢視 `/dashboard/dashboard`
- **THEN** 每一種組合下文件寬度都不大於視窗寬度
- **AND** 寬度 375px 時，頁面內容的最後一個元素完整落在上方品牌列下緣與下方主導覽上緣之間

#### Scenario: 鍵盤可以走完整頁

- **WHEN** 平台成員（沒有任務角色）在寬度 1280px 停在 `/dashboard/dashboard`，焦點離開側欄後只用 Tab 繼續移動
- **THEN** 內容區可聚焦的只有「開始建立任務」一個連結，取得焦點時有可見的焦點框，按 Enter 會依它的 `href` 導覽；卡 B、卡 C 不取得焦點

### Requirement: 權限設定關掉建立新任務或檢視任務列表時不顯示卡 A

還沒有任務角色的平台成員，其系統角色的「建立新任務」（`task.create`）或「檢視任務列表」（`task.list.view`）任一格關掉時，行動入口 SHALL 只顯示卡 B「進行資料標記」與卡 C「進行標記審核」，MUST NOT 顯示卡 A「建立標記專案」；副標改成「等專案負責人把你加入任務，就能開始標記或審核。」。兩張卡的內容與三張時相同，都沒有按鈕；寬度 768px 以上兩欄均分，767px 以下一欄一張。

來源：規格 02-01 §還沒有任務角色的人看到什麼 第 1、2、9 條、§業務流程 A1、§卡控機制、§邊界情況、Q21、Q22；Ready gate 核可的 artifact（#1004）；Scenario 02-01-S91–S94；Q25（副標改寫，已交付的 S93、S94 跟著改）。

#### Scenario: 建立新任務關掉時不顯示卡 A

- **WHEN** 登入者是平台成員，沒有任何任務角色；權限設定關掉平台成員的 `task.create`，`task.list.view` 仍開著；他進入 `/dashboard/dashboard`
- **THEN** 行動入口只顯示卡 B「進行資料標記」與卡 C「進行標記審核」，沒有卡 A「建立標記專案」，也沒有「開始建立任務」

#### Scenario: 檢視任務列表關掉時不顯示卡 A

- **WHEN** 登入者是平台成員，沒有任何任務角色；權限設定關掉平台成員的 `task.list.view`，`task.create` 仍開著；他進入 `/dashboard/dashboard`
- **THEN** 行動入口只顯示卡 B「進行資料標記」與卡 C「進行標記審核」，沒有卡 A「建立標記專案」

#### Scenario: 只剩兩張卡時副標寫兩個

- **WHEN** 介面語言為繁體中文，沒有任務角色的平台成員進入儀表板，權限設定關掉平台成員的 `task.create`
- **THEN** 區塊標題仍是「開始你的第一個工作流程」，副標是「等專案負責人把你加入任務，就能開始標記或審核。」，不含數字

#### Scenario: 英文介面只剩兩張卡時的副標

- **WHEN** 介面是英文，沒有任務角色的平台成員進入儀表板，權限設定關掉平台成員的 `task.list.view`
- **THEN** 副標是 `Once a project lead adds you to a task, you can start annotating or reviewing.`

#### Scenario: 只剩兩張卡時兩欄均分

- **WHEN** 權限設定關掉平台成員的 `task.create`，沒有任務角色的平台成員在寬度 1470px 的視窗進入儀表板
- **THEN** 卡 B 在左、卡 C 在右，位在同一列，兩張卡的寬度相同，合起來占滿行動入口區塊的寬度，沒有留下空欄
- **AND** 兩張卡的標題、說明、三個步驟與說明句，和三張都顯示時的卡 B、卡 C 相同

#### Scenario: 手機寬度只剩兩張卡時一欄一張

- **WHEN** 權限設定關掉平台成員的 `task.create`，沒有任務角色的平台成員在寬度 390px 的視窗進入儀表板
- **THEN** 卡 B 在上、卡 C 在下，各自占滿內容寬度，文件寬度不大於視窗寬度

### Requirement: 儀表板入口權限只回呼叫者自己的兩格

`GET /api/v1/dashboard-entry-access` SHALL 對已登入的平台成員、系統管理員與 Seeder 管理員回 `200`、`Cache-Control: private, no-store`，`data` 恰好是 `canCreateTask` 與 `canViewTaskList` 兩個布林，分別是呼叫者自己的系統角色在「建立新任務」「檢視任務列表」那一格是否開著；這兩格關掉 MUST NOT 讓讀取被拒絕。回應 MUST NOT 含其他格、角色、矩陣版本、任務角色、任務識別碼或標準答案。沒有可通行登入狀態時回 `401 AUTH_REQUIRED`。

來源：本 change `api-contract.md` §getDashboardEntryAccess；規格 02-01 §還沒有任務角色的人看到什麼 第 9 條、Q21；PRD §權限矩陣「02 儀表板」；`AGENTS.md` Hard Rule 6；`clarification.md` 待決 2、T1。

#### Scenario: 入口權限回報自己的兩格

- **WHEN** 矩陣為初始狀態，平台成員送出 `GET /api/v1/dashboard-entry-access`
- **THEN** 系統回覆 `200`，`Cache-Control` 為 `private, no-store`，`data` 恰好是 `{"canCreateTask": true, "canViewTaskList": true}`

#### Scenario: 關掉一格後回報為關而不拒絕

- **WHEN** 權限設定關掉平台成員的 `task.list.view`，平台成員送出 `GET /api/v1/dashboard-entry-access`
- **THEN** 系統回覆 `200`，`data` 恰好是 `{"canCreateTask": true, "canViewTaskList": false}`

#### Scenario: 管理員讀入口權限

- **WHEN** 權限設定關掉系統管理員（`super_admin`）的 `task.create`，系統管理員與 Seeder 管理員各送出一次 `GET /api/v1/dashboard-entry-access`
- **THEN** 兩次都回覆 `200`，`data` 都恰好是 `{"canCreateTask": false, "canViewTaskList": true}`

#### Scenario: 未登入讀入口權限回 401

- **WHEN** 沒有任何 cookie 的呼叫端送出 `GET /api/v1/dashboard-entry-access`
- **THEN** 系統回覆 `401`，`code` 為 `"AUTH_REQUIRED"`，`data` 為 `null`

#### Scenario: 標記員讀入口權限的回應不含任何答案

- **WHEN** 被指派為某個任務標記員的平台成員送出 `GET /api/v1/dashboard-entry-access?taskId=<那個任務的識別碼>&role=annotator`
- **THEN** 系統回覆 `200`，`data` 只有 `canCreateTask` 與 `canViewTaskList` 兩個鍵，與不帶 query 時相同
- **AND** 回應 body 序列化後不含 `answer`、`groundTruth`、`isTestItem`、那個任務的識別碼、`version` 或任何權限鍵的名稱

### Requirement: 只有還沒有任務角色的平台成員才讀卡 A 的兩格

儀表板 SHALL 只在系統角色是平台成員、任務角色來源已回答「任何任務都沒有任務角色」時讀 `GET /api/v1/dashboard-entry-access`，每次進入儀表板讀一次；系統管理員，以及任務角色來源還在讀取或讀取失敗時，MUST NOT 送出它。瀏覽器視窗重新取得焦點 MUST NOT 讓它重讀。

來源：本 change `ui-design.md` §資料來源「儀表板行動入口兩格」、`system-design.md` §前端落點 `features/dashboard/`；規格 02-01 §這一頁顯示哪一種版面 第 1、2 條。

#### Scenario: 系統管理員不讀卡 A 的兩格

- **WHEN** 沒有自訂頭像的系統管理員到達 `/dashboard/dashboard`，畫面顯示「平台使用者統計」
- **THEN** 頁面送出的 `/api/v1/` 請求只有 `GET /api/v1/current-session`，沒有 `GET /api/v1/dashboard-entry-access`

#### Scenario: 沒有任務角色的平台成員只讀一次

- **WHEN** 沒有自訂頭像、沒有任務角色的平台成員到達 `/dashboard/dashboard`，看到行動入口卡之後，讓瀏覽器視窗失去焦點再取得焦點
- **THEN** 頁面送出的 `/api/v1/` 請求依序是 `GET /api/v1/current-session` 與 `GET /api/v1/dashboard-entry-access` 各一次，回焦之後沒有再送

#### Scenario: 任務角色還沒讀到時不讀兩格

- **WHEN** 平台成員到達 `/dashboard/dashboard`，任務角色來源還在讀取中
- **THEN** 沒有送出 `GET /api/v1/dashboard-entry-access`，版面區是骨架

### Requirement: 卡 A 的兩格讀不到時顯示錯誤與重試

還沒有任務角色的平台成員讀卡 A 的兩格失敗（連不上、逾時、`5xx`，或不預期的 `403`）時，版面區 SHALL 結束骨架，顯示與任務角色讀取失敗相同的標題「儀表板載入失敗」、說明與「重試」；MUST NOT 改成顯示兩張或三張卡，MUST NOT 結束登入狀態或導向登入頁。按「重試」SHALL 回到骨架並再讀一次。收到 `401` 時依登入狀態處理。

來源：規格 02-01 §這一頁顯示哪一種版面 第 9、13–15 條、§業務流程「讀取任務角色時的載入與失敗」E1 的同一套處理；本 change `ui-design.md` §畫面狀態「儀表板行動入口」的 error 與無權限；本 change `api-contract.md` §getDashboardEntryAccess 錯誤。

#### Scenario: 卡 A 的兩格讀不到時顯示錯誤與重試

- **WHEN** 沒有任務角色的平台成員到達 `/dashboard/dashboard`，`GET /api/v1/dashboard-entry-access` 回覆 `503`
- **THEN** 骨架不在畫面上，版面區顯示「儀表板載入失敗」、「無法載入任務成員資格資料，請稍後再試。」與「重試」，畫面上沒有任何行動入口卡
- **AND** 沒有送出 `DELETE /api/v1/current-session`，網址一直是 `/dashboard/dashboard`

#### Scenario: 重試後讀到兩格就顯示對應的卡

- **WHEN** 上一個 Scenario 的錯誤畫面上，使用者按「重試」，這一次 `GET /api/v1/dashboard-entry-access` 回覆 `{"canCreateTask": true, "canViewTaskList": true}`
- **THEN** 回應之前版面區是骨架；回應之後顯示三張行動入口卡

#### Scenario: 不預期的 403 也當成讀取失敗

- **WHEN** 沒有任務角色的平台成員到達 `/dashboard/dashboard`，`GET /api/v1/dashboard-entry-access` 回覆 `403 PERMISSION_DENIED`
- **THEN** 版面區顯示與讀取失敗相同的「儀表板載入失敗」與「重試」，畫面上沒有無權限畫面，也沒有說明是哪一格

### Requirement: 只有卡 A 有行動按鈕且連到任務列表

畫面上唯一的行動按鈕是卡 A 的「開始建立任務」，SHALL 是導覽連結，連到任務列表 `/task-management/task-list`，不停用、不隱藏（卡 A 整張不顯示時畫面上沒有任何行動按鈕）；連結 MUST NOT 帶任務、任務類型、輸出類型或答案相關的值。從它離開 MUST NOT 經過側欄的擋下判斷，所以不會出現擋下說明。畫面上 MUST NOT 有指向標記模組的行動連結。

來源：02-01 §還沒有任務角色的人看到什麼 第 3、7、8、10 條、Q23；02-01-S20「卡 A 的按鈕走到任務列表」；07-01 §進入模組的條件（第 4、5 條已刪除，側欄是進標記模組的唯一入口，Q29）；`02-dashboard/index.mdx` §Logic Flow；clarification Q3（卡 A 實際到達任務列表由 task-list 補驗）。

#### Scenario: 卡 A 的按鈕走到任務列表

- **WHEN** 平台成員（沒有任務角色，兩格都開著）檢視三張行動入口卡的按鈕
- **THEN** 畫面上恰有一個行動連結「開始建立任務」，`href` 為 `/task-management/task-list`，不是停用的；卡 B、卡 C 沒有按鈕
- **AND** 這個 `href` 不含 `task`、`task_id`、`task_type`、`output_type`、`view` 參數，頁面上沒有任何 `href` 指向 `/annotation/annotation-list`

#### Scenario: 卡 A 實際到達任務列表

- **WHEN** 沒有任務角色、「建立新任務」與「檢視任務列表」兩格都開著的平台成員停在 `/dashboard/dashboard`，一般點擊卡 A 的「開始建立任務」
- **THEN** 網址是 `/task-management/task-list`，任務列表的頁首與表格畫得出來，畫面上沒有任何擋下說明
- **AND** 工作頁籤列新開一個標題為「任務列表」的頁籤，而且它是作用中的頁籤

#### Scenario: 只剩兩張卡時沒有任何行動按鈕

- **WHEN** 權限設定關掉平台成員的 `task.create`，沒有任務角色的平台成員檢視行動入口卡
- **THEN** 畫面上沒有「開始建立任務」，也沒有任何行動連結；卡 B、卡 C 各有一句說明

### Requirement: 卡 B 與卡 C 是沒有按鈕的說明卡

卡 B「進行資料標記」與卡 C「進行標記審核」 SHALL 沒有按鈕，原本按鈕的位置各有一句說明：卡 B 是「被加入任務擔任標記員之後，就能從側欄開始標記。」，卡 C 是「被加入任務擔任審核員之後，就能從側欄開始審核。」（英文為 Q24 的對應英文）。說明卡 MUST NOT 是連結、MUST NOT 可聚焦，點卡片 MUST NOT 換頁；說明句 MUST NOT 帶任務名稱或任何測試集辨識資訊。

來源：規格 02-01 §還沒有任務角色的人看到什麼 第 10 條、Q24；02-01-S95；clarification D2（說明卡不可聚焦、不加 `aria-describedby`）。

#### Scenario: 卡 B 與卡 C 沒有按鈕

- **WHEN** 介面為繁體中文，平台成員（沒有任務角色，兩格都開著）檢視卡 B「進行資料標記」與卡 C「進行標記審核」，並點擊兩張卡的任意位置
- **THEN** 兩張卡都沒有按鈕；原本按鈕的位置，卡 B 是「被加入任務擔任標記員之後，就能從側欄開始標記。」，卡 C 是「被加入任務擔任審核員之後，就能從側欄開始審核。」
- **AND** 網址仍是 `/dashboard/dashboard`，沒有換頁

#### Scenario: 說明卡不在 Tab 順序裡

- **WHEN** 平台成員（沒有任務角色）停在 `/dashboard/dashboard`，焦點離開側欄後只用 Tab 繼續移動
- **THEN** 焦點不會停在卡 B 或卡 C 的任何元素上；內容區可聚焦的只有卡 A 的按鈕

#### Scenario: 英文介面的說明句

- **WHEN** 介面是英文，平台成員（沒有任務角色）檢視卡 B 與卡 C
- **THEN** 卡 B 是 `Once you're added to a task as an annotator, you can start annotating from the sidebar.`，卡 C 是 `Once you're added to a task as a reviewer, you can start reviewing from the sidebar.`，畫面上沒有中文字
