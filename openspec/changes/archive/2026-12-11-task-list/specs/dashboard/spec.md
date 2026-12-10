# Spec Delta

## MODIFIED Requirements

### Requirement: 行動入口卡的按鈕連到各模組入口頁且不經側欄擋下

畫面上的每一個行動按鈕 SHALL 是導覽連結，去處見 Scenario；連結 MUST NOT 帶任務、任務類型、輸出類型或答案相關的值，顯示中的卡的按鈕不停用、不隱藏（卡 A 整張不顯示時沒有它的按鈕）。從這些按鈕離開 MUST NOT 經過側欄的擋下判斷，所以不會出現擋下說明。

來源：02-01 三張卡的按鈕都走到模組入口頁、07-01 從儀表板行動入口卡進入不被擋下（卡 A 實際到達任務列表由 task-list 補驗，dashboard-shell clarification Q3 的移交；卡 B、C 實際到達入口頁仍在移交，見 dashboard-shell clarification「移出本次的驗收標準」）；02-01 §還沒有任務角色的人看到什麼 第 3、7、8 條；`02-dashboard/index.mdx` §Logic Flow 分段一 第 4–6 條；07-01 §進入模組的條件 第 4 條、Q13；04-01 §路由上下文與回退 第 1、11 條；clarification Q3；02-01 §還沒有任務角色的人看到什麼 第 9 條、Q21。

#### Scenario: 三張卡的按鈕都走到模組入口頁

- **WHEN** 平台成員（沒有任務角色，兩格都開著）檢視三張行動入口卡的按鈕
- **THEN** 三個按鈕都是連結，`href` 依序為 `/task-management/task-list`、`/annotation/annotation-list?entry=nav&role=annotator`、`/annotation/annotation-list?entry=nav&role=reviewer`，沒有一個是停用的
- **AND** 三個 `href` 都不含 `task`、`task_id`、`task_type`、`output_type`、`view` 參數

#### Scenario: 從儀表板行動入口卡進入不被擋下

- **WHEN** 平台成員（沒有任務角色）在 `/dashboard/dashboard` 一般點擊卡 B 的「開始標記」，接著再回到 `/dashboard/dashboard` 點卡 C 的「開始審核」
- **THEN** 每次點擊後瀏覽器前往的第一個網址是該卡連結的 `href`，不是 `/dashboard/dashboard`
- **AND** 兩次點擊之後，畫面上都沒有出現「你目前在任何任務都沒有標記或審核角色，所以還不能進入標記作業。」

#### Scenario: 卡 A 實際到達任務列表

- **WHEN** 沒有任務角色、「建立新任務」與「檢視任務列表」兩格都開著的平台成員停在 `/dashboard/dashboard`，一般點擊卡 A 的「開始建立任務」
- **THEN** 網址是 `/task-management/task-list`，任務列表的頁首與表格畫得出來，畫面上沒有任何擋下說明
- **AND** 工作頁籤列新開一個標題為「任務列表」的頁籤，而且它是作用中的頁籤

#### Scenario: 只剩兩張卡時按鈕的去處不變

- **WHEN** 權限設定關掉平台成員的 `task.create`，沒有任務角色的平台成員檢視行動入口卡的按鈕
- **THEN** 畫面上恰有兩個行動連結「開始標記」「開始審核」，`href` 依序為 `/annotation/annotation-list?entry=nav&role=annotator` 與 `/annotation/annotation-list?entry=nav&role=reviewer`
- **AND** 畫面上沒有「開始建立任務」，也沒有指向 `/task-management/task-list` 的行動連結
