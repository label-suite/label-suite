# Spec Delta

## ADDED Requirements

### Requirement: 讀取任務詳情只回任務的識別、狀態、回合與呼叫者自己的權限

`GET /api/v1/tasks/{taskId}` 成功時 SHALL 回 `200`，帶 `Cache-Control: private, no-store`，`data` 恰有 `id`、`name`、`status`、`annotationStage`、`currentRoundNo`、`viewer`；`currentRoundNo` 是目前這一輪的最新回合編號，沒有時是 `null`；`viewer` 恰有呼叫者在這個任務的生效角色 `roles`（依專案負責人、審核員、標記員的順序、不重複）與 `canEditSettings`、`canManageMembers`、`canManageLifecycle` 三個布林；前兩個依那一格對生效角色取聯集、在 PRD 上限內，最後一個是生效角色是否含專案負責人。

來源：規格 03-03 §誰進得來 第 5、6 條、§資料欄位；規格 06-02 Scenario 06-02-S44；規格 06-02 §五個已登錄、待啟用的鍵 第 4 條；#1146 裁定。

#### Scenario: 專案負責人看得到六個分頁

- **WHEN** 專案負責人以 `GET /api/v1/tasks/{T}` 讀取草稿任務 T「客服對話意圖標記」，矩陣是初始值
- **THEN** 回 `200`，`data` 是 `{"id": T, "name": "客服對話意圖標記", "status": "draft", "annotationStage": null, "currentRoundNo": null, "viewer": {"roles": ["project_leader"], "canEditSettings": true, "canManageMembers": true, "canManageLifecycle": true}}`，沒有其他欄位
- **AND** 回應標頭有 `Cache-Control: private, no-store`

#### Scenario: 審核員看不到成員管理

- **WHEN** 在任務 T 只有審核員角色的人讀取 T，T 的狀態是 `waiting_iaa_confirmation`、最新回合是 R2
- **THEN** 回 `200`，`data.annotationStage` 是 `"dry_run"`，`data.currentRoundNo` 是 2，`data.viewer` 是 `{"roles": ["reviewer"], "canEditSettings": false, "canManageMembers": false, "canManageLifecycle": false}`，欄位集合與專案負責人拿到的相同

#### Scenario: 同一人有多個角色取聯集

- **WHEN** 某人在任務 T 同時是專案負責人與審核員，讀取 T
- **THEN** `data.viewer.roles` 是 `["project_leader", "reviewer"]`，`canEditSettings`、`canManageMembers` 與 `canManageLifecycle` 都是 `true`

#### Scenario: 任務頁面取聯集

- **WHEN** 某人在任務 T 同時是專案負責人與審核員，系統管理員把專案負責人的「檢視任務詳情」那一格關掉，他讀取 T
- **THEN** 回 `200`，因為審核員那一格仍開著；`viewer.roles` 仍含兩個角色

#### Scenario: 推進的布林看是不是專案負責人

- **WHEN** 專案負責人分別讀取草稿、試標中與正式標記中的任務；同一批任務再由只有審核員角色的人讀取
- **THEN** 專案負責人三次的 `viewer.canManageLifecycle` 都是 `true`，審核員三次都是 `false`；「推進任務生命週期」那一格沒有啟用不影響結果

#### Scenario: 專案負責人那幾格被關掉時布林回否

- **WHEN** 系統管理員把專案負責人的「編輯任務設定」與「管理任務成員與任務角色」兩格關掉，專案負責人讀取任務 T
- **THEN** 回 `200`，`viewer.roles` 是 `["project_leader"]`，`canEditSettings` 與 `canManageMembers` 都是 `false`

#### Scenario: 讀取任務詳情的回應碰不到答案

- **WHEN** 某人在任務 T 同時是標記員與審核員，T 的審核員說明、設定裡的標籤名稱與上傳的說明附件檔名都含 `GOLD-CANARY-6610`，他讀取 T
- **THEN** 回 `200`，回應本文找不到 `GOLD-CANARY-6610`，`data` 沒有建立者、成員名單、設定、指引、抽樣、資料隔離、資料集、樣本、計算狀態或任何標記內容的欄位

## MODIFIED Requirements

### Requirement: 共用任務標頭

任務詳情載入後，標頭 SHALL 以任務名稱為唯一的 h1，右側以一般文字（不是徽章）顯示階段：草稿、試標階段、正式標記中、已完成，試標中與等待 IAA 確認都是試標階段，目前這一輪有回合時後面加「· 第 N 回合」，其他狀態 MUST NOT 加；h1 下方是麵包屑「任務管理 / 任務名稱」，「任務管理」連到任務列表，第二節是與 h1 同名的純文字（不是連結），照資料原樣顯示、不翻譯、不整理空白；名稱太長時麵包屑單行截斷但取得到完整名稱（滑過提示與 DOM 文字都是完整名稱，同名的 h1 也完整顯示），頁面 MUST NOT 橫向溢出。載入中、找不到任務、無權限面板時麵包屑只有「任務管理」，沒有分隔符與第二節。標頭 MUST NOT 有任何按鈕。

Scenario 對應：標頭顯示任務名稱與階段＝03-03-S12、標頭的階段與概覽同源＝03-03-S15、S66、窄螢幕仍取得到完整編號＝03-03-S334、載入中／找不到／無權限＝03-03-S349、切換語言＝03-03-S350。

來源：規格 03-03 §共用任務標頭 第 1–7、9 條與第 3 條補充說明、決議 Q81（取代 Q2、Q56）；驗收 03-03-S12–S15、S334、S349、S350；clarification Q1、Q2、Q5、Q7、Q8（本 change）。

#### Scenario: 標頭顯示任務名稱與階段

- **WHEN** 專案負責人進入狀態為試標中、最新回合是 R2 的任務「客服對話意圖標記」
- **THEN** 唯一的 h1 是「客服對話意圖標記」，它右側的文字是「試標階段 · 第 2 回合」而不是徽章，h1 下方的麵包屑是「任務管理 / 客服對話意圖標記」（第二節與 h1 同名同字、不是連結），「任務管理」連到 `/task-management/task-list`

#### Scenario: 標頭不放主要操作

- **WHEN** 專案負責人依序切到六個分頁，每次查看標頭
- **THEN** 標頭區域裡沒有任何按鈕

#### Scenario: 標頭的階段與概覽同源

- **WHEN** 任務狀態依序是草稿、試標中、等待 IAA 確認、正式標記中、已完成，專案負責人每次查看標頭與概覽的四節點
- **THEN** 標頭的階段依序是「草稿」「試標階段」「試標階段」「正式標記中」「已完成」，概覽目前的節點文字每次都與標頭的階段相同
- **AND** 最新回合是 R2 時，標頭在試標中與等待 IAA 確認都接著「· 第 2 回合」、數字卡「目前回合」都是 `R2`；草稿、正式標記中與已完成的標頭沒有回合數

#### Scenario: 窄螢幕仍取得到完整編號

（本情境對應規格 03-03-S334，內容為長名稱單行截斷。）

- **WHEN** 視窗寬度 375，任務名稱長到一行放不下
- **THEN** 麵包屑的第二節單行顯示並以省略號截斷，它的滑過提示等於完整的任務名稱，頁面的 `scrollWidth` 不大於視窗寬
- **AND** 同名的 h1 可以換行並完整顯示名稱

#### Scenario: 載入中、找不到、無權限時麵包屑只有任務管理

- **WHEN** 任務詳情分別處於第一次讀取中、任務不存在（`404`）、權限被撤銷的無權限面板（`403`）
- **THEN** 三種情況下麵包屑都只有「任務管理」一個連結，沒有分隔符、第二節與任務名稱
- **AND** 找不到與無權限面板的說明文字仍帶任務編號

#### Scenario: 切換語言時麵包屑的任務名稱不變

- **WHEN** 專案負責人進入任務「客服對話意圖標記」，麵包屑是「任務管理 / 客服對話意圖標記」，他把介面語言從繁體中文切到英文
- **THEN** 麵包屑第二節與 h1 的文字仍都是「客服對話意圖標記」，只有「任務管理」與麵包屑的 `aria-label` 換成英文

## REMOVED Requirements

### Requirement: 讀取任務詳情只回任務的識別、狀態與呼叫者自己的權限

**Reason**: 回應多了目前的回合編號，推進的布林也改成看是不是專案負責人，「推進那一格未啟用時一律回否」不再成立。

**Migration**: 由「讀取任務詳情只回任務的識別、狀態、回合與呼叫者自己的權限」取代；其餘六個 Scenario 都在那裡，「推進那一格未啟用時一律回否」換成「推進的布林看是不是專案負責人」。
