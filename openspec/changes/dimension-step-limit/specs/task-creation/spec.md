<!--
每個 MODIFIED 從哪一份原文改起：
- 欄位用途與缺值回饋：從現在的主規格改起（#1200 沒有動）
-->

## ADDED Requirements

### Requirement: 建立選項說出哪些開關固定開啟

建立選項與任務設定選項裡，每一種輸出類型的每個是否欄位 SHALL 帶 `alwaysOn`：`true` 表示這個開關固定開啟、不能關。序列標註、實體辨識與關係識別的 `allow_bypass` 是 `true`，其他五種是 `false`；這個值不隨語言改變，其他種類的欄位沒有它。哪幾種固定 SHALL 只由後端設定決定，改它 MUST NOT 需要改程式。設定裡固定的鍵不是那一種或共通的是否欄位、重複，或預設值、範本裡那個鍵不是開啟時，服務 MUST 在啟動時失敗並列出全部問題。

來源：規格 03-02 §無法判定（Bypass） 第 10 條、§每一種輸出類型的設定欄位、Q51、S273；規格 03-03 §標記設定 第 31 條、Q101、S391；`AGENTS.md` Hard Rule 5；api-contract §getTaskCreationOptions、getTaskSettingsOptions。

#### Scenario: 三種是固定的，五種不是

- **WHEN** 平台成員分別以 `zh-TW` 與 `en` 送出 `GET /api/v1/task-creation-options`
- **THEN** 兩次的 `sequence_tagging`、`entity_recognition`、`relation_identification` 的 `allow_bypass` 都帶 `"default": true` 與 `"alwaysOn": true`；其他五種的 `allow_bypass` 都帶 `"alwaysOn": false`

#### Scenario: 任務設定選項帶同樣的值

- **WHEN** 專案負責人與審核員各送出一次 `GET /api/v1/tasks/{taskId}/task-settings-options`
- **THEN** 兩次每一種的 `alwaysOn` 都和同一個語言的建立選項相同；只有標記員身分的人送出同一個請求時回 `403`，回應沒有 `alwaysOn`

#### Scenario: 固定的宣告不合規則時服務起不來

- **WHEN** 分別以下列設定建構：固定的鍵不存在；固定的鍵是清單欄位；同一個鍵寫兩次；少了固定的宣告；固定的鍵在預設值是 `false`；在範本是 `false`
- **THEN** 每一次建構都失敗，錯誤列出全部問題

#### Scenario: 改設定就能多固定一種

- **WHEN** 以一份把單一標籤的 `allow_bypass` 也列為固定的替身設定建構服務，平台成員讀取建立選項
- **THEN** 單一標籤的 `alwaysOn` 是 `true`，沒有改程式

### Requirement: 建立任務時固定開啟的類型一律存成開啟

建立請求把固定開啟的輸出類型送成 `false` 時，平台 SHALL 存成 `true`，MUST NOT 報錯，回應也不另外說明；其他輸出類型 SHALL 照送來的值存。送來的不是是或否時 SHALL 照舊拒絕。同一次建立的重送 SHALL 以送來的內容比對，不以存下來的比對。

來源：規格 03-02 §無法判定（Bypass） 第 10、12 條、Q51；本單 clarification Q10；api-contract §寫入與讀取的值。

#### Scenario: 直接送關閉也存成開啟

- **WHEN** 平台成員建立單一標籤與實體辨識的任務，兩種的 `allow_bypass` 都送 `false`
- **THEN** 回 `201`；存下來的設定裡單一標籤是 `false`、實體辨識是 `true`；回應沒有任何提示或錯誤

#### Scenario: 型別不對照樣拒絕

- **WHEN** 平台成員建立實體辨識的任務，`allow_bypass` 送 `null`；另一次送 `"false"`
- **THEN** 兩次都回 `400 TASK_CREATE_INVALID`，`errors` 有一筆 `field` 是 `payload.config.outputs.0.config.allow_bypass`、`code` 是 `wrong_type`；沒有建立任務

#### Scenario: 重送以送來的內容比對

- **WHEN** 平台成員送 `false` 建立成功後，以同一個 `Idempotency-Key` 再送一次 `false`；再以同一個 `Idempotency-Key` 改送 `true`
- **THEN** 第一次重送得到同一個任務；改送 `true` 回 `409 TASK_CREATE_CONFLICT`；總共只有一個任務

#### Scenario: 沒有權限時不看內容

- **WHEN** 未登入的人與沒有建立任務權限的人各送出一次實體辨識的 `allow_bypass` 是 `false` 的建立請求
- **THEN** 分別回 `401` 與 `403`，什麼都沒有寫入

## MODIFIED Requirements

### Requirement: 欄位用途與缺值回饋

每一欄表頭下方 SHALL 有用途下拉，選項是 `— 不使用 —`、`Evidence（背景）`、`Input（輸入）`、`Output（輸出）`，可存取名稱是「角色：{欄名}」，預設「不使用」。缺值看全部紀錄：沒有這個鍵、`null`、空字串或只有空白、空陣列、空物件；`0` 與 `false` 算有值。輸入或背景有缺值時顯示紅色「{m}/{t} 筆缺值」與前幾筆的 `id` 或列號並擋下前進；全部有值顯示綠色「全部 {t} 筆有值」；輸出顯示藍色「{p}/{t} 筆有預標記」且不擋；輸出有任何一筆沒有值時，下面再寫一句 `有 {n} 筆沒有值，所以這一欄不會用來預填。`（英文 `Records without a value: {n}. This column will not be used to prefill answers.`），`{n}` 和覆蓋率取自同一份統計。那一句是覆蓋率的補充：新增任務與任務詳情編輯基本資料的欄位預覽都有覆蓋率，兩處 SHALL 都有它；沒有覆蓋率的地方 MUST NOT 出現。

來源：規格 03-02 §欄位預覽與欄位的用途 第 6–10 條與補充條、§卡控機制「任一輸入或背景欄位有缺值」「輸出欄位有缺值」、§邊界情況「0 或 false」「全部是空陣列」、Q13、Q14、Q52、S26–S31、S35；本單 clarification Q11。

#### Scenario: 輸入欄位有缺值時擋下

- **WHEN** 某個輸入欄位 `text` 有 3 筆缺值（第 2、5、9 筆，紀錄沒有 `id`），查看第一步
- **THEN** 「下一步」不能點；那一欄下方顯示紅色「3/10 筆缺值」與「如：#2、#5、#9」，頁首也顯示一次「輸入欄位「text」有 3 筆缺值，請補齊資料或把它改成「不使用」」

#### Scenario: 背景欄位全部有值時顯示確認

- **WHEN** 某個欄位被指定為背景且 10 筆都有值，查看那一欄的回饋
- **THEN** 綠色「全部 10 筆有值」，不擋前進

#### Scenario: 背景欄位有缺值時擋下

- **WHEN** 某個背景欄位 `context` 有 2 筆缺值，查看第一步
- **THEN** 「下一步」不能點；欄位下方顯示紅色「2/10 筆缺值」與有問題的紀錄，頁首也顯示一次「背景欄位「context」有 2 筆缺值，請補齊資料或把它改成「不使用」」

#### Scenario: 輸出欄位有缺值不擋

- **WHEN** 某個輸出欄位 20 筆中有 10 筆沒有值，其餘條件都已就緒，介面語言分中文與英文，使用者點「下一步」
- **THEN** 可以前進；那一欄顯示藍色「10/20 筆有預標記」，下面一句中文是 `有 10 筆沒有值，所以這一欄不會用來預填。`，英文是 `Records without a value: 10. This column will not be used to prefill answers.`

#### Scenario: 零與否算有值

- **WHEN** 某個輸入欄位的值全部是 `0`；另一次全部是 `false`
- **THEN** 兩次都是綠色確認，不是缺值錯誤

#### Scenario: 空陣列算缺值

- **WHEN** 某個欄位的值全部是空陣列，使用者把它指定為輸入
- **THEN** 顯示缺值錯誤並擋下前進

#### Scenario: 改回不使用就解除阻擋

- **WHEN** 某個輸入欄位有缺值而擋住了前進，使用者把那一欄改成「不使用」
- **THEN** 那一欄的錯誤與頁首的說明立刻消失；其餘條件成立時「下一步」立刻可以點

#### Scenario: 輸出欄位全部有值時沒有那一句

- **WHEN** 某個輸出欄位 20 筆都有值，查看那一欄的回饋
- **THEN** 只有「20/20 筆有預標記」一行，沒有「不會用來預填」，也沒有留空行

#### Scenario: 其他用途沒有那一句

- **WHEN** 同一個有 10 筆缺值的欄位依序改成輸入、背景與不使用
- **THEN** 輸入與背景顯示原本的紅色缺值說明，不使用沒有回饋；三次都沒有「不會用來預填」

#### Scenario: 任務詳情的欄位預覽也有那一句

- **WHEN** 專案負責人在草稿任務編輯基本資料，已匯入的輸出欄位 20 筆中有 10 筆沒有值；介面語言分中文與英文
- **THEN** 欄位預覽在那一欄顯示「10/20 筆有預標記」，下面是和新增任務相同的一句；輸出欄位 20 筆都有值時沒有那一句
