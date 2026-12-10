# Spec Delta

## ADDED Requirements

### Requirement: 沒有任務角色時從側欄進入資料集分析被擋下落在任務列表

使用者在目前任務不是專案負責人也不是審核員時，從側欄一般點擊「資料集分析」SHALL 被擋下，落在 `/task-management/task-list`，在任務列表頁首之後、工具列之前顯示一次「資料集分析需要你在這個任務擔任專案負責人或審核員。」（英文介面為 `Dataset Analytics requires you to be the project leader or a reviewer on this task.`），沒有進入資料集分析列表。說明 MUST NOT 進網址，重新整理後不再出現。

來源：規格 07-01 §進入模組的條件 第 3 條、§卡控機制；規格 03-01 §頁面的內容 第 6 條、Q30；Scenario 07-01-S19「沒有任務角色時點擊資料集分析」（#720 移交 #730）；sidebar-nav clarification Q4。

#### Scenario: 沒有任務角色時點擊資料集分析

- **WHEN** 沒有任何任務角色、「檢視任務列表」那一格開著的平台成員停在 `/dashboard/dashboard`，從側欄點「資料集分析」
- **THEN** 網址是 `/task-management/task-list`，沒有 query string，沒有進入資料集分析列表
- **AND** 說明「資料集分析需要你在這個任務擔任專案負責人或審核員。」只出現一次，位在任務列表的頁首（主標題「任務列表」與副標題）之後、工具列之前
- **AND** 重新整理頁面之後，說明不再出現

#### Scenario: 英文介面的資料集分析擋下說明

- **WHEN** 介面是英文，沒有任何任務角色的平台成員從側欄點 `Dataset Analytics`
- **THEN** 落在 `/task-management/task-list`，頁首之後、工具列之前顯示 `Dataset Analytics requires you to be the project leader or a reviewer on this task.`

## MODIFIED Requirements

### Requirement: 側欄的語言切換讓整頁一起換

側欄 SHALL 提供語言切換（寬度 767px 以下在上方品牌列）。點擊後側欄的導覽項、次選單、快捷鍵總覽、角色標示、圖示型控制項與區域的可存取名稱，以及目前頁面的內容，同時換成另一種語言，並記住選擇。

來源：規格 07-01 §語言切換 第 1–4 條；Scenario「切換語言後整頁一起換」；sidebar-nav clarification P2；dashboard-shell clarification「交給後續產出」（目前頁面由暫時落點換成儀表板）；Scenario 07-01-S28「換頁後語言保持」（#720 移交 #730）。

#### Scenario: 切換語言後整頁一起換

- **WHEN** 介面語言為繁體中文，平台成員停在 `/dashboard/dashboard`，點側欄的語言切換
- **THEN** 導覽項依序為「Dashboard」「Task Management」「Annotation」「Dataset Analytics」「Profile」，頁面的主標題同時變成「Dashboard」
- **AND** 外觀切換的可存取名稱為「Switch to dark mode」或「Switch to light mode」、快捷鍵入口為「Keyboard shortcuts」、登出為「Sign out」、主導覽區為「Main navigation」、工具列為「Global tools」、個人設定連結為「Go to Profile」

#### Scenario: 換頁後語言保持

- **WHEN** 平台成員在 `/dashboard/dashboard` 把介面切成英文，接著點側欄 `Task Management` 到任務列表
- **THEN** 任務列表的主標題是 `Task List`，側欄導覽項仍是英文，瀏覽器標題是「Label Suite — Task List」

### Requirement: 桌機可以收合側欄並記住

寬度 768px 以上 SHALL 可以點側欄的空白處，或以鍵盤操作空白區裡平時不可見、取得焦點才顯示焦點框的收合控制項，在完整寬度與只剩圖示之間切換；點導覽項、語言切換、外觀切換、快捷鍵入口或登出 MUST NOT 觸發收合。收合狀態記在這台瀏覽器，重新整理後維持，沒設定過時為展開。收合後隱藏快捷鍵入口、語言切換與名稱，外觀切換與登出仍在。寬度 767px 以下不提供收合。

來源：規格 07-01 §側欄收合 第 1–4 條、§快捷鍵總覽 第 4 條、§卡控機制「使用者在桌機已收合側欄」、§資料欄位「側欄收合狀態」；Scenario 見下；clarification Q7、Q12；Scenario 07-01-S58「換頁後收合狀態保持」（#720 移交 #730）。

#### Scenario: 點擊側欄空白區收合

- **WHEN** 使用者在寬度 1280px、側欄展開時點側欄導覽項與工具列之間的空白處
- **THEN** 側欄收合成只剩圖示，導覽項文字不可見但可存取名稱不變

#### Scenario: 點擊導覽連結不會收合

- **WHEN** 使用者在寬度 1280px、側欄展開時點「儀表板」
- **THEN** 側欄仍是展開的

#### Scenario: 點擊登出不會收合

- **WHEN** 使用者在寬度 1280px、側欄展開時點登出，接著再登入
- **THEN** 登入後的側欄仍是展開的

#### Scenario: 重新整理後收合狀態保持

- **WHEN** 使用者在寬度 1280px 收合側欄後重新整理頁面
- **THEN** 側欄仍是收合的

#### Scenario: 手機不啟用收合

- **WHEN** 這台瀏覽器記住的收合狀態為收合，使用者在寬度 375px 的視窗點下方主導覽的空白處
- **THEN** 畫面維持上方品牌列加下方主導覽，下方主導覽的五個導覽項文字都看得到

#### Scenario: 換頁後收合狀態保持

- **WHEN** 使用者在寬度 1280px、停在 `/dashboard/dashboard` 時收合側欄，接著點收合狀態下「任務管理」的圖示到任務列表
- **THEN** 任務列表畫出來時側欄仍是收合的，只剩圖示

#### Scenario: 側欄收合後快捷鍵入口隱藏

- **WHEN** 使用者在寬度 1280px 收合側欄
- **THEN** 快捷鍵入口不可見，外觀切換與登出控制項仍看得到且點得到
- **AND** 收合前後畫面上都沒有通知入口（通知不在本次）
