## 驗收：annotation-list-shell

結論：**通過**，合併前由主 session 確認合併版本的 CI 全綠

216 個情境都有證據，規格頁 74 條都有去處，驗收找到的缺陷都已修好或登記成例外。

判定的對象是 `adf545f2a`，加上驗收自己的 E2E 修正（和這份報告同一個提交）。各項是在哪個版本驗的：

- **`ea2299b70`**：API 的逐欄比對、四種狀態。之後後端的程式沒有再改
- **`dde37d4bf`**：隔離、768 寬加三種輸出類型的卡片、中英文標題
- **`adf545f2a`**：焦點表、表頭、四種寬度的版面、五種畫面的 60 次外觀檢查、樣式腳本，以及開發與正式建置各一次
- **`e7c04d57e`**：最後一次審查又改了焦點的輔助函式，由主 session 併入。三則焦點的 E2E 在那個版本通過，是主 session 回報的結果，驗收沒有重做焦點表

證據有四種：

- **自動測試**：72 條的主責測試逐則讀過斷言。有四則原本抓不到錯，驗收時改好（`ff282627a`）
- **API 實測**：起真的服務（SQLite），每個人以 Email 與密碼登入，用 HTTP 呼叫，再直接讀資料庫逐列比對。資料集經真的匯入，帶有答案、切分與其他受保護的欄位
- **瀏覽器實測**：開發伺服器與正式建置各一次
- **CI**：整套測試以 [51284917811](https://github.com/label-suite/label-suite/actions/runs/51284917811)（`adf545f2a`）為準。寫這份報告時它還沒跑完；它的 `e2e-checks` 失敗，已修好，見缺陷 7

提交的畫面在 #1317 才有，所以草稿與已送出的列由測試工具直接寫進資料庫；發布、退回草稿與開始正式標記都是產品的操作。

### Scenario 結果

216 個情境都有證據。

| 規格                     | Scenario                                                 | 規格頁驗收標準 | 證據                                                                                                 | 結果 |
| :----------------------- | :------------------------------------------------------- | :------------- | :--------------------------------------------------------------------------------------------------- | :--- |
| annotation-list-access   | 兼任專案負責人的標記員讀到的相同                         | 無             | `test_annotation_list_isolation.py`                                                                  | 通過 |
| annotation-list-access   | 兼任標記員與審核員時各讀各的                             | 無             | `test_annotation_items.py`、`test_annotation_tasks.py`                                               | 通過 |
| annotation-list-access   | 一種角色的權限不能代替另一種                             | 無             | `test_annotation_tasks.py`                                                                           | 通過 |
| annotation-list-access   | 四種看不到的回應相同                                     | 無             | `test_annotation_list_authz.py`                                                                      | 通過 |
| annotation-list-access   | 專案負責人與不認得的作用角色                             | 無             | `test_annotation_list_authz.py`                                                                      | 通過 |
| annotation-list-access   | 從沒發布過而權限也被關掉                                 | 無             | `test_annotation_list_authz.py`                                                                      | 通過 |
| annotation-list-access   | 授權之後才失去角色                                       | 無             | `test_annotation_list_snapshot.py`                                                                   | 通過 |
| annotation-list-access   | 沒有登入                                                 | 無             | `session-guard.spec.ts`、`test_annotation_list_authz.py`、`test_registration_submit.py`              | 通過 |
| annotation-list-access   | 挑任務時不列從沒發布過的草稿                             | 04-01-S210     | `annotation-list-access.spec.ts`、`test_annotation_tasks.py`                                         | 通過 |
| annotation-list-access   | 同一個任務兩種角色各一筆                                 | 無             | `test_annotation_tasks.py`                                                                           | 通過 |
| annotation-list-access   | 順序固定而且分頁                                         | 無             | `test_annotation_tasks.py`                                                                           | 通過 |
| annotation-list-access   | 挑任務拿得到的                                           | 無             | `test_annotation_tasks.py`                                                                           | 通過 |
| annotation-list-access   | 任務資訊卡拿得到的                                       | 無             | `test_annotation_tasks.py`                                                                           | 通過 |
| annotation-list-access   | 清單的一列拿得到的                                       | 無             | `test_annotation_items.py`                                                                           | 通過 |
| annotation-list-access   | 請求帶別人的身分                                         | 無             | `test_annotation_items.py`                                                                           | 通過 |
| annotation-list-access   | 篩選只在自己那一份裡                                     | 無             | `test_annotation_items.py`                                                                           | 通過 |
| annotation-list-access   | 哪一個角色都看不出測試集                                 | 04-01-S195     | `test_annotation_list_isolation.py`                                                                  | 通過 |
| annotation-list-access   | 每一種不提供的內容都帶記號                               | 無             | `test_annotation_list_isolation.py`                                                                  | 通過 |
| annotation-list-access   | 沒有標記員人數的欄位                                     | 無             | `test_annotation_list_isolation.py`                                                                  | 通過 |
| annotation-list-access   | 還沒開始的標記階段                                       | 無             | `test_annotation_items.py`、`test_annotation_tasks.py`                                               | 通過 |
| annotation-list-access   | 較早的回合與已關閉的那一輪                               | 無             | `test_annotation_task_cycles.py`                                                                     | 通過 |
| annotation-list-access   | 每一筆都有可公開的 id                                    | 無             | `test_annotation_items.py`                                                                           | 通過 |
| annotation-list-access   | 四種不能用 id 的資料集                                   | 無             | `test_annotation_items.py`                                                                           | 通過 |
| annotation-list-access   | 位置是整個階段的位置                                     | 無             | `test_annotation_items.py`                                                                           | 通過 |
| annotation-list-access   | 編號的長度                                               | 無             | `test_annotation_items.py`、`test_item_summary.py`                                                   | 通過 |
| annotation-list-access   | 讀到一半有人動作                                         | 無             | `test_annotation_list_snapshot.py`                                                                   | 通過 |
| annotation-list-access   | 重新指派之後                                             | 無             | `test_annotation_items.py`                                                                           | 通過 |
| annotation-list-access   | 三種資料量都在上限內                                     | 無             | `measure-annotation-reads.mjs`，見 DoD                                                               | 通過 |
| annotation-list-access   | 讀取的句數固定                                           | 無             | `test_annotation_list_snapshot.py`                                                                   | 通過 |
| annotation-list-access   | 形狀不對與超過最後一頁                                   | 無             | `test_annotation_items.py`、`test_annotation_list_authz.py`                                          | 通過 |
| annotation-list-access   | 看不到的任務先於形狀                                     | 無             | `test_annotation_list_authz.py`                                                                      | 通過 |
| annotation-list          | 側欄進來是清單                                           | 04-01-S01      | `annotation-list.spec.ts`                                                                            | 通過 |
| annotation-list          | 沒帶任務不進空白清單                                     | 04-01-S10      | `annotation-list-page.entry.test.tsx`                                                                | 通過 |
| annotation-list          | 側欄沒帶任務時列出可挑的任務                             | 04-01-S11      | `annotation-list.spec.ts`                                                                            | 通過 |
| annotation-list          | 挑一個任務進到它的清單                                   | 04-01-S12      | `annotation-list.spec.ts`                                                                            | 通過 |
| annotation-list          | 兼任兩種角色的卡分得出來                                 | 無             | `annotation-list-page.entry.test.tsx`                                                                | 通過 |
| annotation-list          | 沒有可挑的任務時顯示空狀態                               | 04-01-S13      | `annotation-list-access.spec.ts`、`app-shell-layout.sidebar-roles.test.tsx`                          | 通過 |
| annotation-list          | 有角色但任務還沒發布                                     | 無             | `annotation-list-page.entry.test.tsx`                                                                | 通過 |
| annotation-list          | 任務查不到顯示代碼                                       | 04-01-S14      | `annotation-list-access.spec.ts`、`annotation-list-page.test.tsx`                                    | 通過 |
| annotation-list          | 從沒發布過的草稿顯示找不到                               | 04-01-S209     | `annotation-list-access.spec.ts`                                                                     | 通過 |
| annotation-list          | 沒有那個角色就顯示找不到                                 | 04-01-S215     | `annotation-list-access.spec.ts`                                                                     | 通過 |
| annotation-list          | 開著的時候失去角色                                       | 無             | `annotation-list-page.test.tsx`                                                                      | 通過 |
| annotation-list          | 平台關掉那個角色的權限                                   | 無             | `annotation-list-page.test.tsx`                                                                      | 通過 |
| annotation-list          | 麵包屑只有兩層                                           | 04-01-S15      | `annotation-list-page.test.tsx`                                                                      | 通過 |
| annotation-list          | 麵包屑第一層依角色                                       | 04-01-S16      | `annotation-list-access.spec.ts`                                                                     | 通過 |
| annotation-list          | 麵包屑第一層連儀表板                                     | 04-01-S17      | `annotation-list-access.spec.ts`                                                                     | 通過 |
| annotation-list          | 沒帶任務時麵包屑零個連結                                 | 04-01-S50      | `annotation-list-page.entry.test.tsx`                                                                | 通過 |
| annotation-list          | 頁首導引跟著角色                                         | 04-01-S49      | `annotation-list-access.spec.ts` `[04-01-S49]`、`annotation-list-page.entry.test.tsx`                | 通過 |
| annotation-list          | 切換語言時任務名稱不變                                   | 04-01-S216     | `annotation-list-page.test.tsx`、`task-detail-header.test.tsx`                                       | 通過 |
| annotation-list          | 任務資訊卡的內容                                         | 04-01-S19      | `annotation-list.spec.ts`                                                                            | 通過 |
| annotation-list          | 任務設定讀已發布的那一份                                 | 04-01-S09      | `annotation-list.spec.ts`                                                                            | 通過 |
| annotation-list          | 平台名單以外的輸出類型                                   | 無             | `output-type-tags.test.tsx`、`test_annotation_tasks.py`（退役的類型以 key 顯示）                     | 通過 |
| annotation-list          | 進度摘要的兩段                                           | 04-01-S40      | `task-info-card.test.tsx`                                                                            | 通過 |
| annotation-list          | 平均速度算不出來寫未知                                   | 04-01-S205     | `annotation-list.spec.ts` `[04-01-S02]`（整句）、`task-info-card.test.tsx`                           | 通過 |
| annotation-list          | 試標顯示回合與清單筆數                                   | 04-01-S20      | `annotation-list-cycles.spec.ts`                                                                     | 通過 |
| annotation-list          | 試標階段的筆數段二選一                                   | 04-01-S41      | `task-info-card.test.tsx`                                                                            | 通過 |
| annotation-list          | 進度摘要分得出哪一輪                                     | 04-01-S42      | `annotation-list-cycles.spec.ts`                                                                     | 通過 |
| annotation-list          | 只有一輪也標輪次                                         | 04-01-S43      | `task-info-card.test.tsx`                                                                            | 通過 |
| annotation-list          | 查不到工作統計就退回筆數段                               | 04-01-S46      | `task-info-card.test.tsx`                                                                            | 通過 |
| annotation-list          | 讀不到回合就預設第一回合                                 | 04-01-S47      | `annotation-list-cycles.spec.ts`                                                                     | 通過 |
| annotation-list          | 退回草稿的任務打得開                                     | 04-01-S211     | `annotation-list-cycles.spec.ts`                                                                     | 通過 |
| annotation-list          | 進度條等於完成率                                         | 04-01-S44      | `task-info-card.test.tsx`                                                                            | 通過 |
| annotation-list          | 全數提交才寫 100.0%                                      | 04-01-S45      | `task-info-card.test.tsx`                                                                            | 通過 |
| annotation-list          | 任務已完成的徽章                                         | 04-01-S55      | `task-info-card.test.tsx`                                                                            | 通過 |
| annotation-list          | 按鈕文字跟著角色                                         | 04-01-S05      | `annotation-list-access.spec.ts`、`task-info-card.test.tsx`                                          | 通過 |
| annotation-list          | 沒有資料時快速繼續停用                                   | 04-01-S212     | `annotation-list-cycles.spec.ts`                                                                     | 通過 |
| annotation-list          | 只有清單讀取失敗時仍讀得到停用的原因                     | 無             | `task-info-card.test.tsx`（原因在卡片裡）、`annotation-list-page.test.tsx`（只有清單失敗）           | 通過 |
| annotation-list          | 快速審核沒有可處理的單位                                 | 無             | `annotation-list-page.test.tsx`                                                                      | 通過 |
| annotation-list          | 沒有可處理的說明記在網址上                               | 無             | `annotation-list-page.test.tsx`                                                                      | 通過 |
| annotation-list          | 清單沒有排序控制項                                       | 04-01-S26      | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`                                | 通過 |
| annotation-list          | 每一列的內容                                             | 無             | `annotation-list-card.test.tsx`                                                                      | 通過 |
| annotation-list          | 整列與編輯去同一個地方                                   | 無             | `annotation-list-card.test.tsx`                                                                      | 通過 |
| annotation-list          | 分頁資訊的格式                                           | 04-01-S32      | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`                                | 通過 |
| annotation-list          | 清單底部有分頁列                                         | 04-01-S99      | `annotation-list.spec.ts`                                                                            | 通過 |
| annotation-list          | 每頁筆數三個選項                                         | 04-01-S113     | `annotation-list-page.list.test.tsx`                                                                 | 通過 |
| annotation-list          | 讀取中顯示載入中                                         | 04-01-S29      | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`                                | 通過 |
| annotation-list          | 載入中與空狀態分得出來                                   | 04-01-S30      | `annotation-list-page.list.test.tsx`                                                                 | 通過 |
| annotation-list          | 篩選後沒有結果的文案                                     | 04-01-S27      | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`                                | 通過 |
| annotation-list          | 本來就沒有資料的文案                                     | 04-01-S28      | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`                                | 通過 |
| annotation-list          | 兩種空不混用                                             | 04-01-S31      | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`                                | 通過 |
| annotation-list          | 任務資訊卡或清單讀取失敗                                 | 無             | `annotation-list-page.test.tsx`；瀏覽器實測                                                          | 通過 |
| annotation-list          | 審核員打開清單                                           | 無             | `annotation-list-page.test.tsx`                                                                      | 通過 |
| annotation-list          | 窄螢幕不撐高                                             | 04-01-S33      | `annotation-list-layout.spec.ts`                                                                     | 通過 |
| annotation-list          | 中等寬度的卡片                                           | 無             | `annotation-list-layout.spec.ts`                                                                     | 通過 |
| annotation-navigation    | 角色回退成標記員                                         | 04-01-S07      | `annotation-list-page.entry.test.tsx`                                                                | 通過 |
| annotation-navigation    | 缺角色就當標記員                                         | 04-01-S53      | `annotation-list-page.entry.test.tsx`                                                                | 通過 |
| annotation-navigation    | 標記階段回退成試標                                       | 04-01-S08      | `annotation-list-page.entry.test.tsx`                                                                | 通過 |
| annotation-navigation    | 不認得的標記階段值當試標                                 | 04-01-S54      | `annotation-list-page.entry.test.tsx`                                                                | 通過 |
| annotation-navigation    | 上下文只從網址來                                         | 04-01-S34      | `annotation-list-page.entry.test.tsx`                                                                | 通過 |
| annotation-navigation    | 身分缺值當成登入者本人                                   | 04-01-S59      | `annotation-list-access.spec.ts`                                                                     | 通過 |
| annotation-navigation    | 預設值不寫進網址                                         | 04-01-S25      | `annotation-list-page.test.tsx`                                                                      | 通過 |
| annotation-navigation    | 深連結可帶頁次                                           | 04-01-S56      | `annotation-list.spec.ts`                                                                            | 通過 |
| annotation-navigation    | 頁次無效或超過最後一頁時回到第一頁                       | 04-01-S208     | `annotation-list.spec.ts`                                                                            | 通過 |
| annotation-navigation    | 審核員的完成狀態先保留                                   | 無             | `annotation-address.test.ts`（值留著、不送出）                                                       | 通過 |
| annotation-navigation    | 檢視狀態帶進工作區                                       | 04-01-S22      | `annotation-address.test.ts`                                                                         | 通過 |
| annotation-navigation    | 清單上的快速繼續同行為                                   | 04-01-S04      | `annotation-list.spec.ts`                                                                            | 通過 |
| annotation-navigation    | 麵包屑第二層回帶上下文                                   | 04-01-S18      | `annotation-address.test.ts`                                                                         | 通過 |
| annotation-navigation    | 三條返回路徑都還原                                       | 04-01-S24      | `annotation-address.test.ts`                                                                         | 通過 |
| annotation-navigation    | 返回路徑也轉發身分                                       | 04-01-S52      | `annotation-address.test.ts`                                                                         | 通過 |
| annotation-navigation    | 從工作區返回還原                                         | 04-01-S23      | `annotation-list-page.test.tsx`                                                                      | 通過 |
| annotation-navigation    | 返回時保留捲動位置                                       | 04-01-S51      | `annotation-list.spec.ts`                                                                            | 通過 |
| annotation-navigation    | 儀表板非快速區進來是清單                                 | 04-01-S02      | `annotation-list.spec.ts`                                                                            | 通過 |
| annotation-navigation    | 不得導向別的任務                                         | 04-01-S06      | `annotation-list.spec.ts`                                                                            | 通過 |
| annotator-work-stats     | 進度與儀表板同源                                         | 04-01-S21      | `test_annotation_tasks.py`、`test_annotator_work.py`                                                 | 通過 |
| annotator-work-stats     | 進度與儀表板同角色同源                                   | 04-01-S48      | `test_annotation_tasks.py`                                                                           | 通過 |
| annotator-work-stats     | 別人的與被排除的都不算                                   | 無             | `test_annotator_work.py`                                                                             | 通過 |
| annotator-work-stats     | 移除後又加回來                                           | 無             | `test_annotator_work.py`                                                                             | 通過 |
| annotator-work-stats     | 停用後重新啟用                                           | 無             | `test_annotator_work.py`                                                                             | 通過 |
| annotator-work-stats     | 完成率的邊界                                             | 無             | `test_annotator_work_rules.py`                                                                       | 通過 |
| annotator-work-stats     | 今日完成從台北時間零點起算                               | 04-01-S214     | `test_annotator_work.py`                                                                             | 通過 |
| annotator-work-stats     | 只算正在看的回合                                         | 無             | `test_annotator_work.py`                                                                             | 通過 |
| annotator-work-stats     | 還沒有工時來源                                           | 無             | `test_annotator_work.py`                                                                             | 通過 |
| annotator-work-stats     | 最新未完成有優先序                                       | 04-01-S37      | `test_annotator_work.py`                                                                             | 通過 |
| annotator-work-stats     | 沒有待處理就取已儲存                                     | 04-01-S38      | `test_annotator_work.py`                                                                             | 通過 |
| annotator-work-stats     | 全部做完就回退最後一筆                                   | 04-01-S39      | `test_annotator_work.py`                                                                             | 通過 |
| annotator-work-stats     | 試標的快速繼續只看指定回合                               | 04-01-S213     | `test_annotator_work.py`                                                                             | 通過 |
| app-shell-sidebar        | 在標記模組裡點標記作業保留目前的任務                     | 07-01-S104     | `app-shell-layout.sidebar-roles.test.tsx`、`sidebar-task-roles.spec.ts`                              | 通過 |
| app-shell-sidebar        | 按過快速審核再點側欄，沒有多開頁籤                       | 無             | `app-shell-layout.sidebar-roles.test.tsx`                                                            | 通過 |
| app-shell-sidebar        | 任務載入失敗時去挑任務                                   | 無             | `app-shell-layout.sidebar-roles.test.tsx`                                                            | 通過 |
| app-shell-sidebar        | 沒有任務角色時角色標示讀作一般使用者                     | 07-01-S07      | `app-shell.test.tsx`、`sidebar.spec.ts`                                                              | 通過 |
| app-shell-sidebar        | 角色標示切換語言後也換                                   | 07-01-S09      | `sidebar.spec.ts`                                                                                    | 通過 |
| app-shell-sidebar        | 審核員看到審核作業                                       | 07-01-S03      | `sidebar-nav-model.test.ts`、`sidebar-task-roles.spec.ts`、`task-detail-page.roles.test.tsx`         | 通過 |
| app-shell-sidebar        | 專案負責人看到例外處置                                   | 07-01-S04      | `sidebar-nav-model.test.ts`、`sidebar-task-roles.spec.ts`、`task-detail-page.roles.test.tsx`         | 通過 |
| app-shell-sidebar        | 標記員看到標記作業                                       | 07-01-S05      | `sidebar-nav-model.test.ts`、`sidebar-task-roles.spec.ts`                                            | 通過 |
| app-shell-sidebar        | 標記員的角色標示讀作標記員                               | 07-01-S06      | `sidebar-nav-model.test.ts`、`sidebar-task-roles.spec.ts`                                            | 通過 |
| app-shell-sidebar        | 專案負責人進得去標記作業                                 | 07-01-S16      | `sidebar-task-roles.spec.ts`                                                                         | 通過 |
| app-shell-sidebar        | 只當專案負責人的人看到例外處置                           | 07-01-S18      | `sidebar-task-roles.spec.ts`                                                                         | 通過 |
| app-shell-sidebar        | 有任務角色但沒有目前任務時讀作一般使用者                 | 無             | `sidebar-task-roles.spec.ts`                                                                         | 通過 |
| app-shell-sidebar        | 任務角色來源讀取失敗時側欄照常                           | 無             | `sidebar-task-roles.spec.ts`（彙總 `500`）                                                           | 通過 |
| app-shell-sidebar        | 沒有任務角色時點擊標記作業                               | 07-01-S13      | `app-shell-layout.sidebar-roles.test.tsx`、`app-shell-layout.test.tsx`、`dashboard-page.test.tsx`    | 通過 |
| app-shell-sidebar        | 在別的任務有角色時點擊標記作業                           | 07-01-S14      | `app-shell-layout.sidebar-roles.test.tsx`、`app-shell-layout.test.tsx`、`sidebar-task-roles.spec.ts` | 通過 |
| app-shell-sidebar        | 沒有可挑的任務時顯示空狀態                               | 04-01-S13      | `annotation-list-access.spec.ts`、`app-shell-layout.sidebar-roles.test.tsx`                          | 通過 |
| app-shell-sidebar        | 點標記作業進到的是清單頁                                 | 07-01-S17      | `sidebar-task-roles.spec.ts`                                                                         | 通過 |
| backend-code-boundaries  | 三種越界都被擋下                                         | 無             | `test_annotation_list_readers.py`                                                                    | 通過 |
| backend-code-boundaries  | 一個模組的 router import 另一個模組的 service 時檢查失敗 | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| backend-code-boundaries  | 組裝點 import 多個模組不違反獨立性                       | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| backend-code-boundaries  | 放行只涵蓋操作紀錄讀操作者名稱那一條                     | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| backend-code-boundaries  | 放行以外的跨模組 import 仍失敗                           | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| backend-code-boundaries  | 任務只能經資料集的公開介面使用它                         | 無             | `test_module_independence_exemption.py`                                                              | 通過 |
| backend-code-boundaries  | 放行項沒有註解時測試失敗                                 | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| backend-code-boundaries  | 單行陣列的放行項使測試失敗                               | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| backend-code-boundaries  | 註解沒有來源時測試失敗                                   | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| backend-code-boundaries  | 註解同時有理由與來源時通過                               | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| backend-code-boundaries  | 契約關閉過期警示時測試失敗                               | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| backend-code-boundaries  | 過期的放行項使分層檢查失敗                               | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| backend-code-boundaries  | 既有設定沒有任何豁免                                     | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| backend-code-boundaries  | 既有設定只有一條豁免                                     | 無             | `test_contract_exemptions.py`（八條，含 `#773`、`D12`）                                              | 通過 |
| component-gallery        | 每個宣告的 variant 都在頁面上                            | 無             | `overlay-sections.test.tsx`                                                                          | 通過 |
| component-gallery        | 新原語各有一個區塊                                       | 無             | `completeness.test.tsx`、`overlay-sections.test.tsx`                                                 | 通過 |
| component-gallery        | Metric 區塊展示標籤在上數值在下                          | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| component-gallery        | 元件展示頁的完整性測試擋下漏寫的variant                  | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| component-gallery        | 新增原語卻沒放進展示頁時測試失敗                         | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| component-gallery        | 原語的測試檔不算原語                                     | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| component-gallery        | 展示頁不顯示測試示意                                     | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| component-gallery        | Content Tabs 區塊展示連結型與按鈕型                      | 無             | `completeness.test.tsx`                                                                              | 通過 |
| component-gallery        | Empty 區塊有表格儲存格樣本                               | 無             | `dev-gallery-page.test.tsx`                                                                          | 通過 |
| component-gallery        | Chip 與 Progress 區塊                                    | 無             | `dev-gallery-page.test.tsx`                                                                          | 通過 |
| component-gallery        | Breadcrumb 區塊                                          | 無             | `navigation-sections.test.tsx`                                                                       | 通過 |
| component-gallery        | Content Tabs 區塊展示方向鍵巡覽                          | 無             | `completeness.test.tsx`                                                                              | 通過 |
| component-gallery        | Dialog 區塊展示每個尺寸與有線的按鈕列                    | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| component-gallery        | Empty 區塊有整頁樣本                                     | 無             | `completeness.test.tsx`、`dev-gallery-page.test.tsx`                                                 | 通過 |
| frontend-i18n            | 兩份語言檔的鍵集一致                                     | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-i18n            | 語言檔缺鍵時測試失敗                                     | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-i18n            | 開發頁的語言檔不進正式建置                               | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-i18n            | 開發頁載入後才有該頁的文字                               | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-i18n            | 夾具頁沒有掛載時夾具頁籤的標題仍畫得出來                 | 無             | `router.test.tsx`、`workspace-tabs.spec.ts`                                                          | 通過 |
| frontend-i18n            | 工作頁籤的文字啟動時就在                                 | 無             | `index.test.ts`                                                                                      | 通過 |
| frontend-i18n            | 儀表板的語言檔啟動時就在                                 | 無             | `locales.test.ts`                                                                                    | 通過 |
| frontend-i18n            | 註冊頁與落地頁的文字在 auth 語言檔                       | 無             | `index.test.ts`                                                                                      | 通過 |
| frontend-i18n            | 申請頁與設定密碼頁的文字在 auth 語言檔                   | 無             | `index.test.ts`                                                                                      | 通過 |
| frontend-i18n            | 任務列表的語言檔啟動時就在                               | 無             | `index.test.ts`                                                                                      | 通過 |
| frontend-i18n            | 輸出類型的名稱不在前端語言檔                             | 無             | `task-list-labels.test.ts`                                                                           | 通過 |
| frontend-i18n            | 新增任務的語言檔啟動時就在                               | 無             | `index.test.ts`                                                                                      | 通過 |
| frontend-i18n            | 大分類與輸入類型的名稱不在前端語言檔                     | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-i18n            | 任務詳情的語言檔啟動時就在                               | 無             | `index.test.ts`                                                                                      | 通過 |
| frontend-i18n            | 設定分頁的文字在任務詳情語言檔                           | 無             | `index.test.ts`                                                                                      | 通過 |
| frontend-i18n            | 設定分頁跟著介面語言切換                                 | 無             | `task-detail-page.settings.test.tsx`                                                                 | 通過 |
| frontend-i18n            | 一致性指標的名稱取自平台                                 | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-i18n            | 標記清單的語言檔啟動時就在                               | 無             | `lib/i18n/index.test.ts`                                                                             | 通過 |
| frontend-i18n            | 標記階段與角色名稱只有一份                               | 無             | `shared-labels.test.ts`                                                                              | 通過 |
| frontend-routing         | 健康檢查頁的瀏覽器標題                                   | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-routing         | 元件展示頁的瀏覽器標題                                   | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-routing         | 登入頁的瀏覽器標題                                       | 無             | `login-page.spec.ts`                                                                                 | 通過 |
| frontend-routing         | 儀表板的瀏覽器標題                                       | 無             | `dashboard-page.test.tsx`、`router.test.tsx`                                                         | 通過 |
| frontend-routing         | 註冊頁的瀏覽器標題                                       | 無             | `router.test.tsx`                                                                                    | 通過 |
| frontend-routing         | 驗證連結落地頁的瀏覽器標題                               | 無             | `router.test.tsx`                                                                                    | 通過 |
| frontend-routing         | 申請頁的瀏覽器標題                                       | 無             | `forgot-password-view.test.tsx`、`router.test.tsx`                                                   | 通過 |
| frontend-routing         | 設定密碼頁的瀏覽器標題                                   | 無             | `reset-password-view.test.tsx`、`router.test.tsx`、`set-password-variant.test.ts`                    | 通過 |
| frontend-routing         | 個人設定頁的瀏覽器標題                                   | 無             | `profile-page.test.tsx`                                                                              | 通過 |
| frontend-routing         | 使用者管理頁與角色設定頁的瀏覽器標題                     | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-routing         | 任務列表的瀏覽器標題                                     | 無             | `task-list-page.test.tsx`                                                                            | 通過 |
| frontend-routing         | 新增任務的瀏覽器標題                                     | 無             | `task-new-page.test.tsx`                                                                             | 通過 |
| frontend-routing         | 任務詳情的瀏覽器標題                                     | 無             | `router.test.tsx`、`task-detail-tabs.spec.ts`                                                        | 通過 |
| frontend-routing         | 標記清單的瀏覽器標題                                     | 無             | `annotation-list.spec.ts`（中英文，含挑任務、尚未選擇與找不到）；正式建置重跑                        | 通過 |
| frontend-routing         | 正式建置剪除開發頁                                       | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-routing         | 正式建置開啟根路徑依登入狀態導向                         | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-routing         | 正式建置在開發頁路徑也不顯示開發頁                       | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-routing         | 正式建置沒有頁籤夾具頁                                   | 無             | `router.test.tsx`                                                                                    | 通過 |
| frontend-routing         | 正式建置含儀表板的文字                                   | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-routing         | 正式建置含註冊頁與驗證連結落地頁                         | 無             | `router.test.tsx`                                                                                    | 通過 |
| frontend-routing         | 正式建置含申請頁與設定密碼頁                             | 無             | `router.test.tsx`                                                                                    | 通過 |
| frontend-routing         | 正式建置含已上線的登入後頁面                             | 無             | 既有測試，這次沒有改行為                                                                             | 通過 |
| frontend-routing         | 正式建置含新增任務                                       | 無             | `router.test.tsx`                                                                                    | 通過 |
| frontend-routing         | 正式建置含任務詳情                                       | 無             | `router.test.tsx`                                                                                    | 通過 |
| frontend-routing         | 正式建置含標記清單                                       | 無             | 沒有自動測試。驗收時用 `vite build` 的輸出實測：網址留在標記清單、主標題是「標記清單」               | 通過 |
| permission-authorization | 權限關掉而且看不到                                       | 無             | `test_authorizer_acting.py`、`test_authz_acting.py`                                                  | 通過 |
| permission-authorization | 權限開著但看不到                                         | 無             | `test_authorizer_acting.py`、`test_authz_acting.py`                                                  | 通過 |
| permission-authorization | 工作區只依作用角色                                       | 無             | `test_authz_task.py` 等既有測試                                                                      | 通過 |
| permission-authorization | 作用角色比聯集嚴格                                       | 無             | 既有的 `test_authorizer_*.py`                                                                        | 通過 |
| permission-authorization | 網址參數不能建立身分                                     | 無             | 既有的 `test_authz_task*.py`；API 實測                                                               | 通過 |
| permission-authorization | 每種作用角色用自己的權限鍵                               | 無             | `test_authorizer_acting.py`、`test_authz_acting.py`                                                  | 通過 |
| permission-authorization | 不在對照裡的角色                                         | 無             | `test_authorizer_acting.py`、`test_authz_acting.py`                                                  | 通過 |
| task-role-summary        | 任務詳情頁的目前任務是審核員                             | 無             | `sidebar-task-roles.spec.ts` `[07-01-S03]`                                                           | 通過 |
| task-role-summary        | 離開任務詳情就沒有目前任務                               | 無             | `app-shell-layout.sidebar-roles.test.tsx`                                                            | 通過 |
| task-role-summary        | 標記清單取網址上的作用角色                               | 無             | `app-shell-layout.sidebar-roles.test.tsx`                                                            | 通過 |
| task-role-summary        | 標記清單看不到任務時沒有目前任務                         | 無             | `app-shell-layout.sidebar-roles.test.tsx`                                                            | 通過 |

「既有測試，這次沒有改行為」：delta 整條複製的 MODIFIED 條文，由 CI 的 `frontend`、`backend-*` 證明，這次沒有逐則重讀。

### 規格頁驗收標準覆蓋

共 74 條：53 條已驗證、19 條部分驗證、2 條移出。

| 原規格頁 | 驗收標準                                        | 去處                       | 本次驗到哪裡、證據                                                                                                         |
| :------- | :---------------------------------------------- | :------------------------- | :------------------------------------------------------------------------------------------------------------------------- |
| 04-01    | 04-01-S01 側欄進來是清單                        | 已驗證                     | `annotation-list.spec.ts`                                                                                                  |
| 04-01    | 04-01-S02 儀表板非快速區進來是清單              | 部分驗證 → #736            | 以正式標記的網址打開，看到那個任務（`annotation-list.spec.ts`）。剩下：從儀表板點                                          |
| 04-01    | 04-01-S03 快速繼續直達工作區                    | clarification 移出 → #736  | 沒有驗                                                                                                                     |
| 04-01    | 04-01-S04 清單上的快速繼續同行為                | 部分驗證 → #1279           | 連結指到後端給的那一筆（`annotation-list.spec.ts`）。剩下：真的進到工作區                                                  |
| 04-01    | 04-01-S05 按鈕文字跟著角色                      | 已驗證                     | `annotation-list-access.spec.ts`、`task-info-card.test.tsx`                                                                |
| 04-01    | 04-01-S06 不得導向別的任務                      | 部分驗證 → #736            | 兼兩個任務的人先開甲再開乙，只看到乙（`annotation-list.spec.ts`）。剩下：從儀表板點                                        |
| 04-01    | 04-01-S07 角色回退成標記員                      | 已驗證                     | `annotation-list-page.entry.test.tsx`                                                                                      |
| 04-01    | 04-01-S08 標記階段回退成試標                    | 已驗證                     | `annotation-list-page.entry.test.tsx`                                                                                      |
| 04-01    | 04-01-S09 任務設定讀已發布的那一份              | 已驗證                     | `annotation-list.spec.ts`                                                                                                  |
| 04-01    | 04-01-S10 沒帶任務不進空白清單                  | 已驗證                     | `annotation-list-page.entry.test.tsx`                                                                                      |
| 04-01    | 04-01-S11 側欄沒帶任務時列出可挑的任務          | 已驗證                     | `annotation-list.spec.ts`                                                                                                  |
| 04-01    | 04-01-S12 挑一個任務進到它的清單                | 已驗證                     | `annotation-list.spec.ts`                                                                                                  |
| 04-01    | 04-01-S13 沒有可挑的任務時顯示空狀態            | 已驗證                     | `annotation-list-access.spec.ts`、`app-shell-layout.sidebar-roles.test.tsx`                                                |
| 04-01    | 04-01-S14 任務查不到顯示代碼                    | 已驗證                     | `annotation-list-access.spec.ts`、`annotation-list-page.test.tsx`                                                          |
| 04-01    | 04-01-S15 麵包屑只有兩層                        | 已驗證                     | `annotation-list-page.test.tsx`                                                                                            |
| 04-01    | 04-01-S16 麵包屑第一層依角色                    | 已驗證                     | `annotation-list-access.spec.ts`                                                                                           |
| 04-01    | 04-01-S17 麵包屑第一層連儀表板                  | 已驗證                     | `annotation-list-access.spec.ts`                                                                                           |
| 04-01    | 04-01-S18 麵包屑第二層回帶上下文                | 部分驗證 → #1279           | 換回清單的網址帶著任務、角色與階段（`annotation-address.test.ts`）。剩下：從工作區點麵包屑第二層                           |
| 04-01    | 04-01-S19 任務資訊卡的內容                      | 已驗證                     | `annotation-list.spec.ts`                                                                                                  |
| 04-01    | 04-01-S20 試標顯示回合與清單筆數                | 已驗證                     | `annotation-list-cycles.spec.ts`                                                                                           |
| 04-01    | 04-01-S21 進度與儀表板同源                      | 部分驗證 → #736            | 卡片、挑任務與給儀表板用的來源，三處相同（`test_annotation_tasks.py`、`test_annotator_work.py`）。剩下：兩頁比對           |
| 04-01    | 04-01-S22 檢視狀態帶進工作區                    | 部分驗證 → #1338           | 兩個連結都帶四個值（`annotation-address.test.ts`）。剩下：篩選與搜尋的控制項 → #1338；到達工作區、只有一個標記頁籤 → #1279 |
| 04-01    | 04-01-S23 從工作區返回還原                      | 部分驗證 → #1279           | 用換回來的網址打開，頁次、筆數與篩選都還原（`annotation-list-page.test.tsx`）。剩下：從工作區返回                          |
| 04-01    | 04-01-S24 三條返回路徑都還原                    | 部分驗證 → #1279           | 三條路用同一個算法（`annotation-address.test.ts`）。剩下：從工作區走三條路                                                 |
| 04-01    | 04-01-S25 預設值不寫進網址                      | 已驗證                     | `annotation-list-page.test.tsx`                                                                                            |
| 04-01    | 04-01-S26 清單沒有排序控制項                    | 已驗證                     | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`                                                      |
| 04-01    | 04-01-S27 篩選後沒有結果的文案                  | 已驗證                     | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`                                                      |
| 04-01    | 04-01-S28 本來就沒有資料的文案                  | 已驗證                     | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`                                                      |
| 04-01    | 04-01-S29 讀取中顯示載入中                      | 已驗證                     | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`                                                      |
| 04-01    | 04-01-S30 載入中與空狀態分得出來                | 已驗證                     | `annotation-list-page.list.test.tsx`                                                                                       |
| 04-01    | 04-01-S31 兩種空不混用                          | 已驗證                     | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`                                                      |
| 04-01    | 04-01-S32 分頁資訊的格式                        | 已驗證                     | `annotation-list-card.test.tsx`、`annotation-list-page.list.test.tsx`                                                      |
| 04-01    | 04-01-S33 窄螢幕不撐高                          | 部分驗證 → #1338           | 四欄在 375 寬，每一列高度相差不到 1px（`annotation-list-layout.spec.ts`）。剩下：加上文本摘要與處理狀況之後                |
| 04-01    | 04-01-S34 上下文只從網址來                      | 已驗證                     | `annotation-list-page.entry.test.tsx`                                                                                      |
| 04-01    | 04-01-S37 最新未完成有優先序                    | 部分驗證 → #1279           | 目標是第 4 筆（`test_annotator_work.py`）。剩下：真的進到工作區                                                            |
| 04-01    | 04-01-S38 沒有待處理就取已儲存                  | 部分驗證 → #1279           | 目標是第 3 筆（`test_annotator_work.py`）。剩下：真的進到工作區                                                            |
| 04-01    | 04-01-S39 全部做完就回退最後一筆                | 部分驗證 → #1279           | 目標是自己的最後一筆（`test_annotator_work.py`）。剩下：真的進到工作區                                                     |
| 04-01    | 04-01-S40 進度摘要的兩段                        | 部分驗證 → #771            | 句型、完成率、今日完成；平均速度用給定的值驗寫法（`task-info-card.test.tsx`）。剩下：平均速度的真實來源                    |
| 04-01    | 04-01-S41 試標階段的筆數段二選一                | 已驗證                     | `task-info-card.test.tsx`                                                                                                  |
| 04-01    | 04-01-S42 進度摘要分得出哪一輪                  | 已驗證                     | `annotation-list-cycles.spec.ts`                                                                                           |
| 04-01    | 04-01-S43 只有一輪也標輪次                      | 已驗證                     | `task-info-card.test.tsx`                                                                                                  |
| 04-01    | 04-01-S44 進度條等於完成率                      | 已驗證                     | `task-info-card.test.tsx`                                                                                                  |
| 04-01    | 04-01-S45 全數提交才寫 100.0%                   | 已驗證                     | `task-info-card.test.tsx`                                                                                                  |
| 04-01    | 04-01-S46 查不到工作統計就退回筆數段            | 已驗證                     | `task-info-card.test.tsx`                                                                                                  |
| 04-01    | 04-01-S47 讀不到回合就預設第一回合              | 已驗證                     | `annotation-list-cycles.spec.ts`                                                                                           |
| 04-01    | 04-01-S48 進度與儀表板同角色同源                | 部分驗證 → #736            | 兼兩種角色時，標記員的統計三處相同、審核員是 `null`（`test_annotation_tasks.py`）。剩下：兩頁比對                          |
| 04-01    | 04-01-S49 頁首導引跟著角色                      | 已驗證                     | `annotation-list-access.spec.ts` `[04-01-S49]`、`annotation-list-page.entry.test.tsx`                                      |
| 04-01    | 04-01-S50 沒帶任務時麵包屑零個連結              | 已驗證                     | `annotation-list-page.entry.test.tsx`                                                                                      |
| 04-01    | 04-01-S51 返回時保留捲動位置                    | 部分驗證 → #1279           | 切到別的頁籤再回來，捲動位置相同（`annotation-list.spec.ts`）。剩下：從工作區返回                                          |
| 04-01    | 04-01-S52 返回路徑也轉發身分                    | 部分驗證 → #1279           | 兩個身分都留著（`annotation-address.test.ts`）。剩下：從工作區返回                                                         |
| 04-01    | 04-01-S53 缺角色就當標記員                      | 已驗證                     | `annotation-list-page.entry.test.tsx`                                                                                      |
| 04-01    | 04-01-S54 不認得的標記階段值當試標              | 已驗證                     | `annotation-list-page.entry.test.tsx`                                                                                      |
| 04-01    | 04-01-S55 任務已完成的徽章                      | 已驗證                     | `task-info-card.test.tsx`                                                                                                  |
| 04-01    | 04-01-S56 深連結可帶頁次                        | 已驗證                     | `annotation-list.spec.ts`                                                                                                  |
| 04-01    | 04-01-S59 身分缺值當成登入者本人                | 已驗證                     | `annotation-list-access.spec.ts`                                                                                           |
| 04-01    | 04-01-S99 清單底部有分頁列                      | 已驗證                     | `annotation-list.spec.ts`                                                                                                  |
| 04-01    | 04-01-S101 行動版列高緊湊                       | clarification 移出 → #1338 | 沒有驗                                                                                                                     |
| 04-01    | 04-01-S113 每頁筆數三個選項                     | 已驗證                     | `annotation-list-page.list.test.tsx`                                                                                       |
| 04-01    | 04-01-S195 哪一個角色都看不出測試集             | 部分驗證 → #1338           | 三個回應、完成狀態篩選與順序都看不出測試集（`test_annotation_list_isolation.py`）。剩下：搜尋與另外兩欄                    |
| 04-01    | 04-01-S205 平均速度算不出來寫未知               | 已驗證                     | `annotation-list.spec.ts` `[04-01-S02]`（整句）、`task-info-card.test.tsx`                                                 |
| 04-01    | 04-01-S208 頁次無效或超過最後一頁時回到第一頁   | 已驗證                     | `annotation-list.spec.ts`                                                                                                  |
| 04-01    | 04-01-S209 從沒發布過的草稿顯示找不到           | 已驗證                     | `annotation-list-access.spec.ts`                                                                                           |
| 04-01    | 04-01-S210 挑任務時不列從沒發布過的草稿         | 已驗證                     | `annotation-list-access.spec.ts`、`test_annotation_tasks.py`                                                               |
| 04-01    | 04-01-S211 退回草稿的任務打得開                 | 已驗證                     | `annotation-list-cycles.spec.ts`                                                                                           |
| 04-01    | 04-01-S212 沒有資料時快速繼續停用               | 已驗證                     | `annotation-list-cycles.spec.ts`                                                                                           |
| 04-01    | 04-01-S213 試標的快速繼續只看指定回合           | 部分驗證 → #1279           | 第 2 回合的最後一筆，不是第 1 回合（`test_annotator_work.py`）。剩下：真的進到工作區                                       |
| 04-01    | 04-01-S214 今日完成從台北時間零點起算           | 已驗證                     | `test_annotator_work.py`                                                                                                   |
| 04-01    | 04-01-S215 沒有那個角色就顯示找不到             | 已驗證                     | `annotation-list-access.spec.ts`                                                                                           |
| 04-01    | 04-01-S216 切換語言時任務名稱不變               | 已驗證                     | `annotation-list-page.test.tsx`、`task-detail-header.test.tsx`                                                             |
| 07-01    | 07-01-S05 標記員看到標記作業                    | 已驗證                     | `sidebar-task-roles.spec.ts`；從 #1028 移交                                                                                |
| 07-01    | 07-01-S06 標記員的角色標示讀作標記員            | 已驗證                     | `sidebar-task-roles.spec.ts`；從 #1028 移交                                                                                |
| 07-01    | 07-01-S14 在別的任務有角色時點擊標記作業        | 已驗證                     | `sidebar-task-roles.spec.ts`；從 #1028 移交                                                                                |
| 07-01    | 07-01-S17 點標記作業進到的是清單頁              | 已驗證                     | `sidebar-task-roles.spec.ts`；從 #720 移交                                                                                 |
| 07-01    | 07-01-S104 在標記模組裡點標記作業保留目前的任務 | 部分驗證 → #1228           | (1)、(3)、(5) 在清單上點側欄（`sidebar-task-roles.spec.ts`）。剩下：在工作區點，(2) → #1279、(4) → #1228                   |

**規格實作進度**（給 `ops`）：

- `docs/specs/04-annotation/index.mdx` 的 04-01：第一次有做好的頁面。改成部分交付，49 條已驗證、18 條部分驗證；其餘情境接手的是 #1338、#1339、#776
- `docs/specs/07-shared/index.mdx` 的 07-01：加上 S05、S06、S14、S17 已驗證，S104 部分驗證

**移交清單**（給 `ops`）：

| 接手 issue | 條目                                                                                      |
| :--------- | :---------------------------------------------------------------------------------------- |
| #736       | S03 整條；S02、S06、S21、S48 從儀表板的那一半。用 `AnnotatorWorkReader`，不另外計算       |
| #1279      | S04、S18、S23、S24、S37、S38、S39、S51、S52、S213；S22 到達工作區的那一半；07-01-S104 (2) |
| #1338      | S101 整條；S22 的控制項、S33、S195                                                        |
| #771       | S40 的平均速度。那張單的本文目前沒有寫到，要補                                            |
| #1228      | 07-01-S104 (4)                                                                            |
| #776       | 沒有編號：接上可處理審核單位的推導，換掉「審核員打開清單」這個情境                        |
| #1317      | 沒有編號：用真的送出重跑用準備資料驗的那幾列                                              |

**`scenario-ledger.json` 要改的**（這次沒有動它）：

- **新增 14 筆**，`status: "partial"`，都是 04-01：
  - `issue: 736`：S02、S06、S21、S48
  - `issue: 1279`：S04、S18、S23、S24、S37、S38、S39、S51、S52
  - `issue: 771`：S40
- **新增 1 筆**，`status: "moved"`、`issue: 736`：S03
- **改 1 筆**：S213 由 `moved`、`773` 改成 `partial`、`1279`
- **改狀態成 `partial`**：S22、S33、S195（留在 `1338`），07-01-S104（留在 `1228`）
- **不動**：S101 已是 `moved`、`1338`
- **結清 14 筆**：04-01 的 S13、S205、S208、S209、S210、S211、S212、S214、S215、S216；07-01 的 S05、S06、S14、S17
- **主責**：S14 在 `frontend/src` 與 `e2e` 都帶編號，檢查器要求指定一個，主責是 `e2e`；07-01 的 S05、S06、S14 只剩 `e2e` 帶編號，不必再寫主責

### Decision Table

全部以 API 實測，任務在試標第 1 輪 R1、12 筆。「標記員」與「審核員」是路徑上的作用角色，兩個帶任務的端點結果相同。

| 系統角色   | 任務成員身分       | 挑任務              | 以標記員讀         | 以審核員讀                       | 以專案負責人讀 | 結果 |
| :--------- | :----------------- | :------------------ | :----------------- | :------------------------------- | :------------- | :--- |
| 一般使用者 | 標記員             | 1 筆                | `200`，自己的 4 筆 | `404`                            | `404`          | 通過 |
| 一般使用者 | 審核員             | 1 筆，統計是 `null` | `404`              | `200`，數字是 `null`、清單是空的 | `404`          | 通過 |
| 一般使用者 | 標記員兼審核員     | 2 筆，標記員在前    | `200`，3 筆        | `200`，`null` 與空的             | `404`          | 通過 |
| 一般使用者 | 專案負責人兼標記員 | 1 筆（標記員）      | `200`，3 筆        | `404`                            | `404`          | 通過 |
| 一般使用者 | 只是專案負責人     | 0 筆                | `404`              | `404`                            | `404`          | 通過 |
| 一般使用者 | 停用的標記員       | 0 筆                | `404`              | `404`                            | `404`          | 通過 |
| 一般使用者 | 沒有角色           | 0 筆                | `404`              | `404`                            | `404`          | 通過 |
| 系統管理員 | 沒有角色           | 0 筆                | `404`              | `404`                            | `404`          | 通過 |
| 停用的帳號 | 標記員             | `401`               | `401`              | `401`                            | `401`          | 通過 |
| 沒有登入   | —                  | `401`               | `401`              | `401`                            | `401`          | 通過 |

- **逐欄比對**：四位標記員的卡片與清單，和資料庫逐列相同：欄位、筆數、狀態、送出時間、完成率、今日完成、快速繼續的那一筆。沒有多的欄位，也沒有整個回合的 12
- **12 種 `404`**：不存在、已封存、從沒發布過、只有另一種角色、標記員要看審核員的、`project_leader`、只是專案負責人、系統管理員、沒有角色、停用、代碼不是 UUID、形狀也不對。中英文各一次，除了追蹤編號與時間，本文和標頭逐字相同
- **關掉標記員那一格**：發布過的 `403`，從沒發布過的仍是 `404`；挑任務只剩審核員那一筆。`403` 沒有任務名稱與筆數
- **輸入**：缺 `runType`、`final`、`status=draft`、`limit` 0 與 101、`offset` -1 都是 `422`；`offset=60` 是 `200`、空的、總數照給；帶別人的 `annotatorId` 結果不變
- **階段**：以正式標記看還在試標的任務，輪次、回合與統計是 `null`、筆數 0
- **標頭**：三個都是 `private, no-store`；挑任務與卡片帶 `Vary: Accept-Language`，清單沒有；成功的 `message` 是 `Success`、`Content-Language: en`；輸出類型名稱跟著語言
- 實際放行的人與欄位，和 `endpoint-authorization.mdx` 那三列相同

正式標記的 10 筆，在畫面上：

| 做到哪裡         | 完成率 | 徽章   | 快速繼續       |
| :--------------- | :----- | :----- | :------------- |
| 一筆都沒送       | 0.0%   | 進行中 | 最後一筆待處理 |
| 送了 9 筆        | 90.0%  | 進行中 | 剩下的那一筆   |
| 最後一筆存成草稿 | 90.0%  | 進行中 | 那一筆草稿     |
| 全部送出         | 100.0% | 已完成 | 最後一筆       |

### 畫面對照

截圖沒有提交。原型用本分支的；`main` 較新的那一份（#1343）在卡片與按鈕的位置和它相同，多出來的搜尋、篩選與回饋屬於 #1338、#1339。

| 區塊                 | 來源（原型視圖）                          | 視窗寬度            | 預期與實際                                                                 | 證據                                                       | 結果                                                      |
| :------------------- | :---------------------------------------- | :------------------ | :------------------------------------------------------------------------- | :--------------------------------------------------------- | :-------------------------------------------------------- |
| 頁首、麵包屑         | `#state-default`                          | 1470、390           | 由上而下靠左；字級與字色照登記                                             | 樣式腳本                                                   | 已核可例外 E1、E2、E6                                     |
| 任務資訊卡           | `#state-default`                          | 1440                | 左邊名稱與摘要，右邊依序是類型、階段、狀態、按鈕                           | 按鈕右緣 1399，原型 1399                                   | 已核可例外 E2                                             |
| 任務資訊卡           | `#state-default`                          | 768                 | 類型靠左、徽章靠右，按鈕自成一列靠左                                       | 徽章右緣 727、按鈕左緣 281，和名稱對齊                     | 相符                                                      |
| 任務資訊卡           | `#state-default`                          | 390、375            | 同上                                                                       | 按鈕 33 到 171，原型 33 到 171                             | 相符                                                      |
| 快速入口             | `#state-default`、`#role-reviewer`        | 1440、768、390      | 寬 138px，`cta` 變體，淺色底 `rgb(4 120 87)`，和原型相同                   | 實量 138 × 44；樣式腳本兩種主題                            | 已核可例外 E4；已核可例外 W1（維護者 2026-12-23）         |
| 階段徽章（試標）     | `#state-default`                          | 1470                | 淺色底 `rgb(241 245 249)`，原型 `rgb(248 250 252)`                         | 樣式腳本                                                   | 已核可例外 W18（維護者 2026-12-23）                       |
| 清單                 | `#state-default`                          | 1440、768、390、375 | 四欄；表頭淺灰底、列有底線；每一列 58.5 到 59px；窄的時候在框內捲          | 表頭 `rgb(248 250 252)`、底線 1px                          | 相符                                                      |
| 編輯                 | `#state-default`                          | 1470、390           | `default` 變體，淺色底 `rgb(79 70 229)`，原型 `rgb(99 102 241)`            | 樣式腳本                                                   | 已核可例外 E4                                             |
| 分頁列               | `#state-default`                          | 1470                | 左邊資訊，右邊頁碼                                                         | 樣式腳本                                                   | 已核可例外 E1；已核可例外 W3（維護者 2026-12-23）         |
| 分頁列               | `#state-default`                          | 390                 | 兩列，頁碼靠左；原型靠右                                                   | 截圖 `390-light-zh-list.png`                               | 已核可例外 W17（維護者 2026-12-23）                       |
| 挑任務               | `#param-entry-nav`                        | 1470                | 卡片直排，角色徽章是藥丸形                                                 | 樣式腳本                                                   | 已核可例外 E2、E4、E7；已核可例外 W1（維護者 2026-12-23） |
| 找不到、尚未選擇任務 | `#state-task-not-found`、`#state-no-task` | 1470                | 實線框、靠左                                                               | 樣式腳本                                                   | 已核可例外 E4、E5；已核可例外 W1（維護者 2026-12-23）     |
| 沒有可處理的審核     | `#param-notice-no-actionable-review`      | 1470                | 寫在清單卡片裡                                                             | 樣式腳本                                                   | 已核可例外 W16（維護者 2026-12-23）                       |
| 載入中               | `?view=skeleton`                          | 1440、768、390      | 表頭在、五列灰條。卡片先到或清單先到，表頭的位置與欄寬都不變，卡片高度相同 | `annotation-list-layout.spec.ts`「表頭不因資料到達而移動」 | 相符                                                      |

樣式腳本的結束碼是 `0`：

```text
TOTAL: 51 element(s), 0 difference(s), 3 data colour(s), 93 exception(s), 0 error(s)
```

其他瀏覽器實測：

- **寬度、語言、主題**：1440、768、390，中英文，深淺色，五種畫面共 60 次，整頁都沒有左右捲動；英文畫面除了任務名稱沒有中文
- **四種狀態**：載入中、兩個讀取都失敗、只有清單失敗、`403`、挑任務的載入中與失敗。都沒有「目前尚無資料。」，按「重試」恢復
- **開著時失去角色**：視窗重新取得焦點沒有送出請求、畫面不變；切走再切回來變成「找不到這個任務」
- **整列與「編輯」**：同一個網址，帶著檢視狀態；工作區還沒做，之後回到儀表板
- **請求**（正式建置）：開一次頁面，卡片與清單各讀一次；沒有失敗的請求與錯誤訊息
- **瀏覽器儲存**：只有語言與工作頁籤。登入憑證是 `httpOnly`，`document.cookie` 只讀得到 CSRF
- **鍵盤**：`Tab` 依序是麵包屑、快速入口、表格框、每一列的「編輯」、每頁筆數、頁碼

焦點（`ui-design.md` 的焦點表），`adf545f2a`。開發與正式建置結果相同；正式建置那一次確認過頁面載入的是 `/assets/index-*.js`，沒有開發伺服器的程式：

| 做了什麼                                       | 焦點到哪裡                           | 結果 |
| :--------------------------------------------- | :----------------------------------- | :--- |
| 用網址打開                                     | 不搶                                 | 相符 |
| 挑了一個任務                                   | 任務名稱                             | 相符 |
| 按頁碼、上一頁、下一頁，也按到最後一頁         | 那一頁的頁碼                         | 相符 |
| 改每頁筆數                                     | 那個選單                             | 相符 |
| 清除篩選                                       | 表格框                               | 相符 |
| 按「重試」，還是失敗（整塊、只有清單、挑任務） | 「重試」                             | 相符 |
| 按「重試」，成功（同上三種）                   | 任務名稱、表格框、第一張卡的「進入」 | 相符 |
| 「快速審核」沒有可處理的                       | 那顆按鈕                             | 相符 |
| 換頁時變成找不到                               | 那個畫面的標題                       | 相符 |

### 待維護者確認

維護者已於 2026-12-23 接受下列 17 筆差異（W1 至 W7、W9 至 W18，沒有 W8），畫面維持現狀，見[裁定](https://github.com/label-suite/label-suite/issues/1375#issuecomment-7990608701)。都沒有擋住結論。W4 到 W16 沒有列在這裡的，和 `ui-design.md` 登記的相同。

| 編號 | 區塊                     | 與原型的差異                                                                                                        | 看到的結果     |
| :--- | :----------------------- | :------------------------------------------------------------------------------------------------------------------ | :------------- |
| W1   | 快速入口、進入、回儀表板 | 字重 500，原型 600                                                                                                  | 深淺色都是 500 |
| W3   | 分頁列                   | 選單 12px，原型 13px；目前頁碼的底 `rgb(79 70 229)`／`rgb(165 180 252)`，原型 `rgb(99 102 241)`／`rgb(129 140 248)` | 和登記相同     |
| W16  | 沒有可處理的審核         | 寫在清單卡片裡，標題 14px、說明 13px；原型是另一塊、16px                                                            | 和登記相同     |
| W17  | 390 與 375 的分頁列      | 頁碼靠左，原型靠右                                                                                                  | 和登記相同     |
| W18  | 試標徽章                 | 淺色底 `rgb(241 245 249)`，原型 `rgb(248 250 252)`；深色相同                                                        | 和登記相同     |

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                                                                                                                                                | 結果 |
| :----------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| 5 任務設定驅動     | 單一標籤，自由文字加多維度，實體辨識、關係識別加自由文字，三種任務走同一條路徑。平台不再提供的輸出類型仍以 key 顯示（`test_annotation_tasks.py`）                                                                                                                                                       | 通過 |
| 6 測試集答案不外露 | API 實測：資料集三分之一是測試集，答案、切分與其他受保護的欄位都帶記號。174 個回應的本文與標頭，找不到任何記號、欄位名稱、項目內容、作答、別人的姓名、Email 與識別碼，也沒有執行與名額的編號。`test_annotation_list_isolation.py` 讓有與沒有測試集的兩個任務逐字相同；隔離的 E2E 在開發與正式建置都通過 | 通過 |

### DoD

| 項目                             | 結果       | 證據                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| :------------------------------- | :--------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scenario、覆蓋表、Decision Table | 通過       | 見上                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| 畫面對照                         | 通過       | 樣式腳本結束碼 `0`；每一列都是相符或已核可例外（W1 至 W7、W9 至 W18 於 2026-12-23 經維護者接受）                                                                                                                                                                                                                                                                                                                                                           |
| 後端整套，SQLite                 | 由 CI 證明 | [`backend-sqlite`](https://github.com/label-suite/label-suite/actions/runs/51284917811)，三段                                                                                                                                                                                                                                                                                                                                                              |
| 後端整套，PostgreSQL             | 由 CI 證明 | [`backend-postgres`](https://github.com/label-suite/label-suite/actions/runs/51284917811)，三段                                                                                                                                                                                                                                                                                                                                                            |
| 前端測試、型別、lint、建置       | 由 CI 證明 | [`frontend`](https://github.com/label-suite/label-suite/actions/runs/51284917811)。本機的 `vite build` 成功                                                                                                                                                                                                                                                                                                                                                |
| E2E 整套                         | 由 CI 證明 | [`e2e (1)` 到 `(4)`、`e2e (matrix)`](https://github.com/label-suite/label-suite/actions/runs/51284917811)；合併前由主 session 確認                                                                                                                                                                                                                                                                                                                         |
| E2E，標記清單                    | 通過       | `ff282627a`：`annotation-list*` 三個檔各兩次，67 個通過。`adf545f2a`：動到的重跑，版面整個檔 14 個通過，表頭那幾則在開發跑三次、正式建置跑兩次；`test:static` 66 個通過                                                                                                                                                                                                                                                                                    |
| migration                        | 不適用     | 沒有資料表異動；既有的往返測試由 CI 跑                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 契約零差異                       | 通過       | [`api-contract`](https://github.com/label-suite/label-suite/actions/runs/51284917811/job/158423538792)                                                                                                                                                                                                                                                                                                                                                     |
| 規格、文件站、格式               | 通過       | [`specs`](https://github.com/label-suite/label-suite/actions/runs/51284917811/job/158421382781)、[`docs-site`](https://github.com/label-suite/label-suite/actions/runs/51284917811/job/158423538674)、[`format`](https://github.com/label-suite/label-suite/actions/runs/51284917811/job/158421382870)、[`scenario-coverage`](https://github.com/label-suite/label-suite/actions/runs/51284917811/job/158421382739)；`openspec validate --strict` 本機通過 |
| 大量資料的讀取時間               | 通過       | 後端開發者量測（`ea2299b70`），驗收沒有重跑，見下                                                                                                                                                                                                                                                                                                                                                                                                          |

後端限 1 GB、2 顆 CPU，兩種資料庫結束碼都是 0：

| 資料量                  | SQLite（上限 10 秒） | PostgreSQL，剛發布（上限 5 秒） |
| :---------------------- | :------------------- | :------------------------------ |
| 20 萬個名額，全是他的   | 1.70 到 4.90 秒      | 0.61 到 2.42 秒                 |
| 60 萬個名額，他有 20 萬 | 2.34 到 8.12 秒      | 0.73 到 3.11 秒                 |
| 100 個任務              | 0.45、2.04 秒        | 0.25、0.38 秒                   |

做過一半、資料庫已有統計資訊時，PostgreSQL 最慢 2.30 秒。60 萬個名額加 30 萬筆紀錄而沒有統計資訊時，有三項是 5.2 到 7.0 秒；主 session 決定不列入判定，因為紀錄是好幾天陸續寫入的。主機當時不是完全閒置，負載 5 到 20。

### 人工驗收步驟（留作紀錄）

1. **啟動**：在 `backend/` 依序執行 `uv sync`、`uv run alembic upgrade head`，設 `CORS_ALLOWED_ORIGINS=http://localhost:5173`、`CELERY_TASK_ALWAYS_EAGER=true`、`IAA_STAND_IN_ENABLED=true`，再執行 `uv run uvicorn app.main:create_app --factory --port 8000`。不設 `DATABASE_URL`，用 SQLite。另一個終端機在根目錄執行 `VITE_API_BASE_URL=http://localhost:8000 pnpm --filter frontend dev`，打開 `http://localhost:5173`
2. **用什麼身分登入**：用 `e2e/shared/account_db.py add --email <Email> --name <姓名>` 建一位負責人、兩位標記員與一位審核員，密碼由標準輸入給。指令在 `backend/` 執行，帶 `PYTHONPATH=.`
3. **準備任務**：負責人建立一個有資料集的任務，加入另外三個人，在任務詳情的「概覽」按「新增試標回合」
4. **標記員**：
   - 點側欄「標記作業」→ 標題「標記清單」，下面是「選一個任務，查看它的資料清單。」與那個任務的卡片
   - 點「進入」→ 摘要是「完成率 0.0% · 今日完成 0 筆 · 平均速度 未知 · 第 1 輪 · 試標回合 R1 · 本回合清單 N 筆」，每一列都是「待處理」，完成時間是空白
   - 用鍵盤按「下一頁」→ 網址多了 `page=2`，焦點在頁碼「2」
   - 點「編輯」→ 回到儀表板，因為工作區還沒做
   - 切成英文 → 任務名稱不變，其他文字都是英文
5. **審核員**：點側欄再點「進入」→ 摘要只有「第 1 輪 · 試標回合 R1」，清單是「目前尚無資料。」。按「快速審核」→ 換成「這個任務沒有待你處理的審核」，重新整理後還在
6. **刻意要試的失敗路徑**：
   - 標記員把網址的 `role=annotator` 改成 `role=reviewer` →「找不到這個任務」，沒有任務名稱
   - 負責人打開標記員的網址 → 同一個畫面
   - 網址改成 `page=99` → 回到第 1 頁，網址沒有 `page`
   - 只開 `/annotation/annotation-list` →「尚未選擇任務」
7. **收尾**：停掉兩個程式，刪掉 `backend/` 裡的 SQLite 檔

### 缺陷

都已修好或登記，沒有還開著的。

| 編號 | 嚴重度 | 缺陷                                                                                                                     | 負責角色                      | 修正                                            | 重驗                                                             |
| :--- | :----- | :----------------------------------------------------------------------------------------------------------------------- | :---------------------------- | :---------------------------------------------- | :--------------------------------------------------------------- |
| 1    | Medium | 換頁、改每頁筆數、清除篩選與重試又失敗之後，焦點掉到 `body`。網址一改，頁面會短暫卸載，焦點的要求就被丟掉                | `frontend-developer`          | `00f25817f`、`6f0b9e5c9`，再由 `e7c04d57e` 收緊 | 開發與正式建置，焦點表每一列都相符                               |
| 2    | Low    | 卡片的骨架比真的卡片矮，資料到時表頭往下移（1440 是 3px、768 是 110px）                                                  | `frontend-developer`          | `00f25817f`                                     | 三種寬度、兩種先後順序，表頭相差不到 1px                         |
| 3    | Medium | 「快速繼續」只有 91px 寬，原型 138px                                                                                     | `frontend-developer`          | `3a665cc10`                                     | 四種寬度都是 138px                                               |
| 4    | Medium | 768 與 390 的徽章浮在中間，768 的按鈕沒有自成一列                                                                        | `frontend-developer`          | `3a665cc10`                                     | 768：徽章右緣 727、按鈕左緣 281                                  |
| 5    | Low    | 樣式腳本有六個沒登記的差異；390 的頁碼靠左                                                                               | `frontend-developer`、`ui-ux` | `3a665cc10`，登記 W17、W18                      | 結束碼 0                                                         |
| 6    | High   | 四則 E2E 抓不到錯：S11 沒有審核員的任務、S59 兩個人的列相同、S02 沒有用正式標記、S33 只比前兩列                          | 驗收                          | `ff282627a`                                     | 各跑兩次通過                                                     |
| 7    | Low    | 「表頭不因資料到達而移動」會在元件換掉的瞬間量，量到 0 就失敗；長 ID 那則沒有收掉攔截的請求，CI 的 `e2e-checks` 因此失敗 | 驗收                          | 和這份報告同一個提交                            | 表頭那六則在開發跑三次、正式建置跑兩次都通過；`test:static` 通過 |

### 觀察

- 「正式建置含標記清單」沒有自動測試，只有這次的實測；其他頁面在 `frontend/src/app/router.test.tsx` 都有一則
- 試標只有一筆時，英文寫 `This round: 1 items`；正式標記有單數的寫法，試標沒有

### 待處理

無。每一條剩下的範圍都有還開著的接手單。
