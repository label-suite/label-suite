## ADDED Requirements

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
