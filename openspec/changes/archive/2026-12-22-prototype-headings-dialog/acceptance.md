## 驗收：prototype-headings-dialog

結論：通過

驗收對象：`7ed32d3a`（PR #1209，issue #1176、#1185），2026-12-22。改前的基準是 `6a12d104`（與 `main` 的分歧點）。沒有缺陷；待維護者確認四處（W1 到 W4），不擋合併。

### 怎麼驗的

- **自己量**：一次性的 Playwright 腳本（沒有提交），走真實登入。原型、改前、改後三份畫面並排，十四個對話框（十三個檔案，新增與編輯使用者共用一個檔）加兩個側欄，1470 與 390 × 淺色與深色，前端另加英文。改前與改後的前端用同一個資料庫。每一張都截圖看過。
- **比對腳本**：`scripts/compare-prototype-impl.mjs`，61 個元素、0 處未登記差異、離開碼 0。
- **E2E**：在本機跑外觀的 27 則，以及會受影響的既有 59 則（使用者刪除、使用者管理、角色設定、抽樣門檻），全部通過。
- 環境：macOS、Node 22.23.3（`package.json` 要求 26 以上，CI 才是要求的版本），自己的埠 5761、8761。

### 工作項目

| Issue | 項目                                                     | 結果                                                                                                                           |
| :---- | :------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------- |
| #1176 | 盤點原型襯線、前端黑體的標題；原型本來是黑體的不改       | 通過。`ui-design.md` §標題對照；逐頁讀出所有標題，見 §畫面對照                                                                 |
| #1176 | 改成同一個標題樣式，不逐頁寫死                           | 通過。`heading-card` 與 `font-heading` 各定義一次，`shared-look.test.ts` 擋住各頁自己寫                                        |
| #1176 | 390px 與兩種語言不折行、不截斷                           | 通過。E2E 逐個斷言，另外看過截圖                                                                                               |
| #1176 | 以 `getComputedStyle` 斷言字體                           | 通過。`dashboard-look`、`profile-look`、`admin-look`、`task-look` 四支                                                         |
| #1176 | 對照表與設計系統文件同步                                 | 對照表通過；設計系統的說明文件依 clarification Q3 交給 [#1201](https://github.com/label-suite/label-suite/issues/1201)（開著） |
| #1185 | 新增一個遮罩色票，兩個主題同值，前端由對照層取用         | 通過。見「遮罩色票」三個 Scenario                                                                                              |
| #1185 | `dialog.tsx` 五處照原型；各頁不各自覆寫                  | 通過。十三個有原型的對話框，面板的內距、圓角、框、底色、陰影、寬度都與原型相同（快捷鍵總覽是 W1）                              |
| #1185 | 每一種對話框在兩種寬度、兩種主題看過；內容長時在內部捲動 | 通過。見 §行為沒有改變                                                                                                         |
| #1185 | 減少動態與焦點行為不變                                   | 通過。改前改後逐項相同                                                                                                         |
| #1185 | 比對腳本沒有未登記的差異；E2E 以計算樣式斷言             | 通過                                                                                                                           |
| #1185 | `modal.md` 的對照同步                                    | 依 clarification Q3 交給 #1201（開著）                                                                                         |

### Scenario 結果

共 60 個，全部通過。只有 user-management 的三個對應規格頁的驗收標準（06-01-S08、S86、S87）。

**design-token-mapping**（19 個）

| Scenario                                | 證據                                                                                                                                                       | 結果 |
| :-------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 遮罩色票只宣告一次                      | `tokens.css` 第 1 到 264 行與 `6a12d104` 逐字相同；`--color-overlay:` 出現 1 次；`theme.test.ts`                                                           | 通過 |
| 切換主題時遮罩色不變                    | 元件展示頁兩個主題都讀到 `rgba(0, 0, 0, 0.5)`；E2E 的遮罩斷言兩個主題都量                                                                                  | 通過 |
| 遮罩色票與產生檔一致                    | `node scripts/build-design-artifact-tokens.mjs --check` 離開碼 0；`frontend/build` 的取出結果測試通過；兩個產生檔的 diff 只有新增的 12 行                  | 通過 |
| 儀表板的區塊標題                        | `dashboard-look.spec.ts` 兩則；實測 Crimson Pro、16px、600、22.4px                                                                                         | 通過 |
| 個人設定的卡片標題                      | `profile-look.spec.ts` 兩則；五張卡片相同。寄出畫面的標題在畫面上是「驗證信已寄送」（見觀察 1）                                                            | 通過 |
| 任務詳情的卡片標題                      | `task-look.spec.ts` 三則；實測概覽 1、成員管理 3 是 700，設定五個區塊是 600                                                                                | 通過 |
| 角色權限矩陣的標題                      | `admin-look.spec.ts`；實測 18px、600、25.2px，與原型相同                                                                                                   | 通過 |
| 每一頁的頁首一樣大                      | `task-look`、`admin-look`、`dashboard-look`、`profile-look`；實測七頁都是 24px、700、31.2px                                                                | 通過 |
| 原型是無襯線的標題不變                  | `task-look.spec.ts` 五則；實測「下一步」「試標回合歷程」「搜尋平台成員」「電子郵件邀請」「提供給標記員」「提供給審核員」「基本資料」（步驟卡片）都是 Inter | 通過 |
| 手機寬度與兩種語言的標題都是一行        | 同上各檔的 `expectOneLine`；實測英文 390 每一頁文件寬度 390                                                                                                | 通過 |
| 頁面不自己寫標題的字體                  | `shared-look.test.ts`「finds the token only in the mapping layer and the two brand marks」                                                                 | 通過 |
| 對照層的已核可對照                      | `theme.test.ts`                                                                                                                                            | 通過 |
| 對照層不含色值                          | `theme.test.ts`                                                                                                                                            | 通過 |
| token 檔的變數值不被對照層覆寫          | `theme.test.ts` 的碰撞清單；既有測試                                                                                                                       | 通過 |
| 元件不直接引用 token 檔變數             | 既有測試（`src/styles`、`src/components/ui`）                                                                                                              | 通過 |
| 圖庫列出的 token 名稱與順序與搬移前相同 | 改前改後各開一次 `components-showcase.html`：去掉 `--color-overlay` 後，頁面上的 89 個名稱與順序相同，頁面其他文字也相同                                   | 通過 |
| 圖庫色票的值與搬移前相同                | 同上，淺色與深色的計算值差異 0                                                                                                                             | 通過 |
| 圖庫不讀外部字型的樣式表                | 同上，主控台錯誤 0                                                                                                                                         | 通過 |
| 搬移後新增的 token 排在最後             | `--color-overlay` 在色彩那一區只出現一次，是最後一個                                                                                                       | 通過 |

**component-gallery**（38 個；`dialogs-look` 是 `e2e/task-management/task-dialogs-look.spec.ts`）

| Scenario                                | 證據                                                                                                                          | 結果 |
| :-------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------- | :--- |
| 對話框的面板、標題與說明                | `dialogs-look`「刪除任務」；實測每一個對話框的面板都與原型相同，說明行高 25.2px（W3）                                         | 通過 |
| 對話框的遮罩變暗並模糊                  | 同上；實測十四個對話框 × 兩種寬度 × 兩個主題，遮罩都是黑 50%、`blur(4px)`、蓋住整個視窗                                       | 通過 |
| 每一種對話框的寬度                      | `admin-look`、`dialogs-look`、`shortcut-look`；實測 400 三個、520 九個、760 一個、1280 一個；390 時 358px，資料集預覽 358.8px | 通過 |
| 手機寬度的按鈕並排靠右                  | `dialogs-look`、`admin-look` 的 `expectActionsOnTheRight`                                                                     | 通過 |
| 英文按鈕在手機寬度不截斷                | `expectDialog` 的英文那一段；實測十三個手機開得到的對話框，按鈕截斷 0、超出面板 0、橫向捲動 0                                 | 通過 |
| 只有使用者管理的對話框有分隔線          | `expectDividedActions`、`expectPlain`；截圖看過                                                                               | 通過 |
| 關閉鈕的大小與位置                      | `expectCloseButton`（含 hover）；實測四個 `.modal` 的關閉鈕與原型的大小、位置、底、框、圓角相同                               | 通過 |
| 沒有關閉鈕時不留空位                    | `dialogs-look`、`admin-look`；`dialog.test.tsx`                                                                               | 通過 |
| 內容很長時在對話框內捲動                | `admin-look` 的 390×600 一則、`dialogs-look` 的資料集預覽；實測高 360 時每個對話框都在內部捲動                                | 通過 |
| 焦點、Esc 與點遮罩的規則不變            | `dialogs-look`、`shortcut-look`；實測改前改後相同，見 §行為沒有改變                                                           | 通過 |
| 使用處不自己寫對話框的外觀              | `shared-look.test.ts` 六則，含假的違規會被回報、讀不懂的寫法也回報                                                            | 通過 |
| 與原型不同的地方                        | 比對腳本 0 處未登記；實測對話框的外觀除條文列的五項外相同。按鈕本身的變體不在這條的範圍，見觀察 2                             | 通過 |
| 側欄的遮罩變暗但不模糊                  | `admin-look` 兩則；實測黑 30.1%（8 位元進位）、`none`                                                                         | 通過 |
| 側欄的標題與關閉鈕                      | `admin-look` 兩則；`sheet.test.tsx`                                                                                           | 通過 |
| 側欄的行為不變                          | `admin-look` 兩則；實測改前改後相同                                                                                           | 通過 |
| Button 不宣告 link variant              | 既有 `button.test.tsx`                                                                                                        | 通過 |
| error-outline 與 2xs 的呈現             | 既有 `button.test.tsx` 與標記預覽的 E2E（CI）；本次沒動                                                                       | 通過 |
| error-soft 的三個色值                   | 既有 `button.test.tsx`                                                                                                        | 通過 |
| Badge 與 Alert 的 variant 集合          | 既有 `badge.test.tsx`、`alert.test.tsx`                                                                                       | 通過 |
| Skeleton 的動畫集合與預設               | 既有 `skeleton.test.tsx`                                                                                                      | 通過 |
| 減少動態效果時光帶不播放                | 既有 `skeleton.test.tsx`                                                                                                      | 通過 |
| Toast 的 variant 集合與存續時間         | 既有 `toast.test.tsx`                                                                                                         | 通過 |
| official 徽章只用對照層的語意名稱       | 既有 `badge.test.tsx`                                                                                                         | 通過 |
| Chip 的選擇方式集合                     | 既有 `chip.test.tsx`                                                                                                          | 通過 |
| Dialog 的尺寸集合與預設                 | `dialog.test.tsx`「declares four sizes, in order」「is the default size when none is given」                                  | 通過 |
| 每個宣告的 variant 都在頁面上           | `completeness.test.tsx`                                                                                                       | 通過 |
| 新原語各有一個區塊                      | `completeness.test.tsx`、`overlay-sections.test.tsx`                                                                          | 通過 |
| Metric 區塊展示標籤在上數值在下         | `completeness.test.tsx`                                                                                                       | 通過 |
| 元件展示頁的完整性測試擋下漏寫的variant | `completeness.test.tsx`                                                                                                       | 通過 |
| 新增原語卻沒放進展示頁時測試失敗        | `completeness.test.tsx`                                                                                                       | 通過 |
| 原語的測試檔不算原語                    | `completeness.test.tsx`                                                                                                       | 通過 |
| 展示頁不顯示測試示意                    | `completeness.test.tsx`                                                                                                       | 通過 |
| Content Tabs 區塊展示連結型與按鈕型     | `completeness.test.tsx`                                                                                                       | 通過 |
| Empty 區塊有表格儲存格樣本              | `dev-gallery-page.test.tsx`                                                                                                   | 通過 |
| Chip 與 Progress 區塊                   | `dev-gallery-page.test.tsx`                                                                                                   | 通過 |
| Breadcrumb 區塊                         | `navigation-sections.test.tsx`、`breadcrumb.test.tsx`                                                                         | 通過 |
| Content Tabs 區塊展示方向鍵巡覽         | `completeness.test.tsx`                                                                                                       | 通過 |
| Dialog 區塊展示每個尺寸與有線的按鈕列   | `completeness.test.tsx`；瀏覽器裡依序開五個，寬 400、520、760、1280、520，最後一個有 1px 線，`Esc` 後焦點都回到各自的按鈕     | 通過 |

**user-management**（3 個）

| Scenario           | 對應的規格書驗收標準 | 證據                                                                     | 結果 |
| :----------------- | :------------------- | :----------------------------------------------------------------------- | :--- |
| 以手機寬度管理帳號 | 06-01-S08            | `user-management.spec.ts` `[06-01-S08]`                                  | 通過 |
| 以手機寬度開啟刪除 | 06-01-S86            | `account-deletion.spec.ts` `[06-01-S86]`；實測取消在左、刪除在右、同一列 | 通過 |
| 以手機寬度完成刪除 | 06-01-S87            | `account-deletion.spec.ts` `[06-01-S87]`                                 | 通過 |

沒有發現 spec 沒寫卻實作出來的行為。

### 規格頁驗收標準覆蓋與規格實作進度

**沒有規格頁受影響，`docs/specs/` 各模組索引的「實作進度」不用改。** 理由：本單只換樣式，規格頁不定字體與對話框外觀（06-01 Q7 把版面與按鈕順序交給原型），`git diff origin/main...HEAD -- docs/` 沒有輸出，也沒有新交付任何驗收標準。06-01 的 S08、S86、S87 早已交付，本次改到它們的畫面排法，重跑後仍然成立，去處是「已驗證」。`scenario-ledger.json` 沒有指向 #1176 或 #1185 的項目，沒有接手也沒有移交。

### Decision Table

沒有端點、權限或資料異動（證據在 §DoD），角色與 payload 不必逐一走。輸入條件是對話框 × 寬度 × 主題 × 語言：

| 對話框或側欄                       | 視窗寬度  | 主題       | 語言   | 預期                         | 驗證            | 結果 |
| :--------------------------------- | :-------- | :--------- | :----- | :--------------------------- | :-------------- | :--- |
| 十三個手機開得到的對話框           | 1470、390 | 淺色、深色 | 中、英 | 外觀照原型，按鈕並排完整     | 實測、E2E、截圖 | 通過 |
| 快捷鍵總覽                         | 1470      | 淺色、深色 | 中、英 | 寬 760px，其餘共用外觀（W1） | 實測、E2E、截圖 | 通過 |
| 兩個側欄                           | 1470、390 | 淺色、深色 | 中、英 | 黑 30% 不模糊；手機 72vh     | 實測、E2E、截圖 | 通過 |
| 九個標題元件（十八個標題）與頁首   | 1470、390 | 淺色、深色 | 中、英 | 襯線、一行                   | 實測、E2E、截圖 | 通過 |
| 內容比視窗高（視窗高 360）的對話框 | 1470、390 | 淺色       | 中     | 內部捲動，後面不動           | 實測            | 通過 |

### 行為沒有改變

改前與改後兩份前端各跑一次同樣的步驟，十六個對話框與側欄逐項比對，差異 0：

| 項目                             | 結果                                                                                                                                 |
| :------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------- |
| 開啟時的焦點                     | 相同。表單在第一個欄位；停用、刪除使用者與放棄變更、刪除分支在主要按鈕；其他確認框在取消或繼續編輯；資料集預覽、快捷鍵、側欄在關閉鈕 |
| `Tab` 七次、`Shift+Tab` 四次     | 相同，焦點沒有離開過                                                                                                                 |
| `Esc`                            | 十六個都關閉，焦點回到開啟它的控制項                                                                                                 |
| 點遮罩                           | 相同。不關的是停用帳號、刪除使用者、放棄變更、刪除任務、刪除分支、關閉資料隔離、成員操作七個；其餘九個會關，焦點回到原處             |
| 視窗高 360、滾輪在對話框與遮罩上 | 後面的頁面都沒有動。同一頁沒有對話框時滾得動（500px），所以量得出差別                                                                |
| 手機的 `Tab` 順序                | 與改前相同；改前按鈕上下疊、順序與看到的相反，現在由左到右一致                                                                       |
| 螢幕閱讀器的角色、名稱與說明     | 相同（`dialog` 或 `alertdialog`、標題、說明）                                                                                        |
| 減少動態                         | 對話框沒有動畫；側欄平常 `sheet-in-right` 0.2 秒，減少動態時沒有動畫                                                                 |
| 按鈕的字、底、框、字級與圓角     | 每一顆與改前相同；只有關閉鈕照規格改成 32px、透明底                                                                                  |
| 主控台與請求                     | 沒有 JS 錯誤。只有登入前讀目前登入狀態的 401，與換頁時中斷的請求，改前也有                                                           |

### 畫面對照

| 區塊                 | 來源（原型視圖 ID）                                                                                                                               | 視窗寬度  | 畫面狀態       | 預期                                                 | 實際                                                                                                             | 證據                                                   | 結果                        |
| :------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ | :-------- | :------------- | :--------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------- | :-------------------------- |
| 儀表板的區塊標題     | `dashboard/dashboard#param-scenario-super-admin-data`、`#param-scenario-user`                                                                     | 1470、390 | 已載入         | 與頁首同一種襯線體；動作卡片仍是無襯線；一行         | 襯線 16px／600／22.4px；原型 16.8px                                                                              | 腳本、實測、E2E、`hw1.png`、`hp1.png`                  | 已核可例外 E1               |
| 個人設定的卡片標題   | `account/profile#state-default`                                                                                                                   | 1470、390 | 已載入、中英文 | 每張一樣大、比頁首小；一行                           | 五張都是 16px／600／22.4px，與原型相同                                                                           | 腳本、實測、`hw1.png`、`hp2.png`                       | 相符                        |
| 寄出驗證信的標題     | `account/profile`（寄出後）                                                                                                                       | 1470、390 | 已寄出         | 襯線 24px／700／43.2px，下距 8px                     | 相同；原型 22px                                                                                                  | E2E、`hw1.png`                                         | 已核可例外 E1               |
| 任務詳情的卡片標題   | `task-detail#tab-overview`、`#tab-member-management`、`#param-section-basic` 等                                                                   | 1470、390 | 已載入         | 卡片標題襯線、小標無襯線；設定標題與編輯鈕同列       | 襯線 16px／22.4px，概覽與成員 700、設定 600，與原型相同；小標 Inter                                              | 腳本、實測、`hw1.png`、`hw2.png`、`hp2.png`、`hp3.png` | 相符（小標 16px 是 E1）     |
| 角色權限矩陣         | `admin/role-settings#state-default`                                                                                                               | 1470、390 | 已載入         | 字級不變；手機小標仍無襯線                           | 18px／600／25.2px，與原型相同                                                                                    | 腳本、實測、`hw2.png`、`hp4.png`                       | 相符                        |
| 新增任務頁首         | `task-management/task-new#state-step1`                                                                                                            | 1470、390 | 已載入         | 與任務列表一樣大；「基本資料」無襯線                 | 24px；原型 28px                                                                                                  | 腳本、實測、`hw2.png`、`hp4.png`                       | 已核可例外 E1               |
| 五個確認對話框       | `task-list#sim-delete-error`、`task-detail#modal-isolation-off`、`#modal-member-action`、`task-new#modal-leave-confirm`、`#modal-taxonomy-delete` | 1470      | 開啟           | 變暗且模糊、520px、正中、按鈕靠右無線                | 面板、遮罩、標題與原型逐屬性相同；說明 25.2px（原型 23.8px），深色 `rgb(156 163 175)`（原型 `rgb(161 161 170)`） | 腳本、實測、`a2.png`、`a3.png`                         | 相符；說明是 E2 與待確認 W3 |
| 同上                 | 同上                                                                                                                                              | 390       | 開啟           | 並排靠右、左右各 16px、說明不提早折行                | 358px；並排                                                                                                      | 腳本、實測、`p2.png`、`p3.png`、`p5.png`、`p6.png`     | 相符；說明同上              |
| 離開設定             | `task-detail` 的 `#settingsLeaveModal`                                                                                                            | 1470、390 | 開啟           | 與確認對話框相同                                     | 相同                                                                                                             | 實測、`a3.png`、`p7.png`                               | 相符；說明同上              |
| 放棄變更             | `admin/role-settings#modal-dirty`                                                                                                                 | 1470、390 | 編輯後按取消   | 圖示與文字置中、按鈕靠右、400px                      | 相同                                                                                                             | 實測、`a1.png`、`p2.png`                               | 相符；說明同上              |
| 使用者表單、停用帳號 | `admin/user-management#modal-invite`、`#modal-edit`、「停用」                                                                                     | 1470、390 | 開啟           | 520／400px；關閉鈕上緣對標題、右緣對按鈕；有線；紅字 | 相同；面板、標題、關閉鈕逐屬性相同                                                                               | 腳本、實測、`a1.png`、`p1.png`、`p8.png`               | 相符                        |
| 儲存影響             | `task-detail#modal-save-impact`                                                                                                                   | 1470、390 | 有要重設的門檻 | 表格不橫向捲動；按鈕並排                             | 相同；英文 390 的表格折行（見觀察 3）                                                                            | 實測、E2E、`a3.png`、`p3.png`                          | 相符；說明同上              |
| 資料集預覽           | `task-new#modal-dataset-preview`                                                                                                                  | 1470、390 | 已上傳         | 1280px／92%；最高 88vh；只有 JSON 捲                 | 1280px／358.8px（原型 358px，兩側 16px 內距）；說明 12px                                                         | 實測、E2E、`a4.png`、`p4.png`                          | 相符；說明是 E2 與待確認 W3 |
| 快捷鍵總覽           | `shared/app-shell#modal-shortcut`                                                                                                                 | 1470      | 開啟           | 760px；其餘用共用外觀                                | 760px；其他不同                                                                                                  | 腳本、實測、`a4.png`                                   | 待維護者確認 W1             |
| 兩個紀錄側欄         | `admin/user-management#modal-audit-log`、`admin/role-settings#modal-audit-log`                                                                    | 1470、390 | 開啟           | 變暗不模糊、襯線標題、關閉鈕同對話框；手機 72vh      | 相同；標頭右內距 64px                                                                                            | 腳本、實測、`a4.png`、`p4.png`、`p7.png`               | 相符；標頭待維護者確認 W2   |
| 刪除使用者           | 原型沒有                                                                                                                                          | 1470、390 | 開啟           | 照停用帳號                                           | 與停用帳號相同                                                                                                   | 實測、E2E、`a2.png`、`p5.png`                          | 待維護者確認 W4             |
| 對話框的焦點         | 原型沒有自訂樣式                                                                                                                                  | 1470      | 鍵盤聚焦       | 3px 焦點圈                                           | 相同（class 沒有改）                                                                                             | `dialog.tsx`、`sheet.tsx`                              | 已核可例外 E3               |
| 很長的對話框         | 多數原型沒有高度上限                                                                                                                              | 1470、390 | 視窗高 360     | 視窗高減 48px，內部捲動                              | 312px                                                                                                            | 實測                                                   | 已核可例外 E4               |

截圖都是「原型、前端」並排，留在工作階段的暫存資料夾，沒有提交。E1、E2 依 F6 取值通則，E3 依 `design-gaps.md` G-05，E4 依 #1185 第三項，都是有效的依據。

**控制項的底色**（原型／前端，前端的數值改前改後相同）

| 控制項               | 原型 class → 變體              | 淺色                                             | 深色                                          | 判定                              |
| :------------------- | :----------------------------- | :----------------------------------------------- | :-------------------------------------------- | :-------------------------------- |
| 關閉鈕               | `.modal-close` → 共用元件      | 透明／透明                                       | 透明／透明                                    | 相符                              |
| 刪除、停用、離開等   | `.btn-danger` → `destructive`  | `rgb(185 28 28)`／相同                           | `rgb(248 113 113)`／相同                      | 相符                              |
| 儲存、儲存並重設     | `.btn-cta` → `cta`             | `rgb(4 120 87)`／相同                            | `rgb(52 211 153)`／相同                       | 相符                              |
| 取消（使用者管理）   | `.btn-ghost` → `ghost`         | 透明／透明                                       | 透明／透明                                    | 相符                              |
| 取消（任務頁）       | `.btn-secondary` → `outline`   | 透明／`rgb(255 255 255)`（和面板同色，看不出來） | 透明／`rgb(22 22 31)`（和面板同色，看不出來） | 照 `button.md` 登記的對照，範圍外 |
| 繼續編輯（新增任務） | `.btn-secondary` → `secondary` | 透明／`rgb(241 245 249)`                         | 透明／淺一階的灰底                            | 範圍外的既有差異，見觀察 2        |

比對腳本（離開碼 0）：

```bash
COMPARE_EMAIL=<帳號> COMPARE_PASSWORD=<密碼> node scripts/compare-prototype-impl.mjs \
  openspec/changes/prototype-headings-dialog/style-map.json --frontend http://localhost:5761
```

```text
TOTAL: 61 element(s), 0 difference(s), 0 data colour(s), 18 exception(s), 0 error(s)
```

18 筆例外是 E1 三筆、E2 八筆（其中四筆淺色沒有差異）、W1 五筆、W2 兩筆，數值都和 `ui-design.md` 相同。第一次跑有 20 筆 `ERROR`，是我先跑的 E2E 建了新任務，把範例任務擠到任務列表第二頁；把範例任務排回第一頁後重跑，就是上面的結果。

### 待維護者確認

都照 `clarification.md` Q1 實作，不擋合併。

| ui-design 編號 | 區塊             | 與原型的差異                               | 量測值（原型／實作）                                                                                                                                                                                                                          |
| :------------- | :--------------- | :----------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W1             | 快捷鍵總覽       | 只照原型的寬度 760px，其餘和其他對話框一致 | 遮罩：淺色 `rgba(30 27 75 / 0.36)`、深色 `rgba(0 0 0 / 0.6)`、不模糊／兩個主題都是黑 50%、模糊 4px；圓角 12px／16px；內距 20px／32px；標題 18px／20px；關閉鈕 34px 白底（深色 `rgb(22 22 31)`）／32px 透明；陰影 `0 24px 48px`／`0 20px 25px` |
| W2             | 兩個側欄的標頭   | 標頭右內距較大；看得到的位置相同           | 24px／64px，淺色與深色相同                                                                                                                                                                                                                    |
| W3             | 所有對話框的說明 | 行高較鬆                                   | 14px 的字 23.8px／25.2px（1.7／1.8），資料集預覽 12px 的字 20.4px／21.6px，淺色與深色相同                                                                                                                                                     |
| W4             | 刪除使用者       | 原型沒有這個對話框，照停用帳號             | 沒有／400px、紅字標題（淺色 `--color-error`、深色同一個 token）、按鈕列有線                                                                                                                                                                   |

### Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                               | 結果 |
| :----------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | diff 裡沒有任務類型的判斷；標題與對話框在實體辨識、關係識別、分類、生成幾種設定的任務上都開過，外觀相同                                                | 通過 |
| 6 測試集答案不外露 | 沒有端點、欄位或請求異動（`backend/`、產生的 client 都沒有 diff），標記員到得了的頁面只換標題的字體，所以不必重走各端點；`openapi.json` 與 `main` 相同 | 通過 |

### DoD

| 項目                                    | 結果與證據                                                                                                                                                                                                         |
| :-------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 沒有 API 與後端異動                     | 通過：`git diff --name-only origin/main...HEAD` 沒有 `backend/`、`docs/`、`frontend/src/api/`、`openapi.json`、`design/prototype/` 與 `label-config/preview/` 的檔案；`design/` 只有 `tokens.css` 與 `tokens.json` |
| 外觀的 E2E（本機）                      | 通過，27 passed：`dashboard-look`、`profile-look`、`admin-look`、`task-look`、`task-dialogs-look`、`shortcut-look`                                                                                                 |
| 受影響的既有 E2E（本機）                | 通過，59 passed：`admin/account-deletion*`、`admin/user-management*`、`admin/role-settings-acceptance`、`task-management/task-settings-thresholds`                                                                 |
| 前端單元測試（本機）                    | 通過：`src/styles`、`src/components/ui`、`src/pages/dev-gallery`、`src/components/app-shell`、`src/features/admin/user-management`、`build`。與 `build` 一起跑時有一檔讀不到檔案，分開跑通過，見觀察 5             |
| 前端 lint、typecheck、全套測試、build   | 通過，CI 的 `frontend`（`03a97488` 與 `7ed32d3a` 各一次）                                                                                                                                                          |
| 整套 E2E                                | 通過，CI 的 `e2e (1)` 到 `(4)` 與 `e2e (matrix)`，兩個 commit 各一次完整的執行                                                                                                                                     |
| 後端測試、Alembic（SQLite、PostgreSQL） | 沒有後端異動；CI 的 `backend-sqlite`、`backend-postgres`、`backend-redis` 通過                                                                                                                                     |
| `hooks (macos-latest)`                  | CI 沒有跑到：GitHub 分配不到 macOS 執行機（「The job was not acquired by Runner」），不是測試失敗。本單沒有改 `scripts/`、`.claude/`、`.codex/`、`.github/`，Ubuntu 與 Windows 都通過                              |
| 文件                                    | 通過：`node scripts/check-citations.mjs --strict`（0 errors）、`build-design-artifact-tokens.mjs --check`；CI 的 `specs`、`docs-site`、`format`。`design/system/` 的說明文件依 clarification Q3 由 #1201 更新      |

### 人工驗收步驟（留作紀錄）

1. **啟動**（在 repo 根目錄，不設 `DATABASE_URL`，用 SQLite）
   - 後端：`cd backend && export SQLITE_PATH=/tmp/acc1176.db CORS_ALLOWED_ORIGINS=http://localhost:5761 && uv run alembic upgrade head`，建帳號 `uv run python -m app.scripts.create_seeder --email acc@example.com --name Acc`（密碼會問兩次），再 `uv run uvicorn app.main:create_app --factory --host localhost --port 8761`
   - 前端：`cd frontend && VITE_API_BASE_URL=http://localhost:8761 pnpm exec vite --host localhost --port 5761`，網址 `http://localhost:5761`
   - 範例任務：`SAMPLE_TASKS_BASE_URL=http://localhost:5761 SAMPLE_TASKS_EMAIL=acc@example.com SAMPLE_TASKS_PASSWORD=<密碼> pnpm run sample-tasks`
   - 原型：`PROTOTYPE_PORT=4762 pnpm prototype`，開 `http://127.0.0.1:4762/pages/admin/user-management.html` 等頁面並排看
2. **用什麼身分登入**：上面建的系統管理員 `acc@example.com`，密碼是自己設的；範例任務由它建立，所以它也是專案負責人。要看「停用」與「刪除使用者」，先在使用者管理新增一個帳號；沒有設寄信服務時新增按鈕可能不可用，改用 E2E 的 `admin-look.spec.ts` 看。
3. **要點開哪幾個畫面**
   - 儀表板、個人設定、任務列表 →「[範例] medical-ner-re」的概覽、成員管理、設定五個區塊、角色設定、新增任務
   - 對話框：使用者管理的新增、編輯、停用、刪除；角色設定改一格後按取消；任務列表的刪除；新增任務填名稱後按取消；設定 → 抽樣設定 → 編輯 → 關掉資料隔離；左下角的快捷鍵；`/dev/gallery` 的 Dialog
   - 側欄：使用者管理某一列的異動紀錄、角色設定的操作紀錄
4. **每一步預期看到什麼**
   - 卡片標題和頁首是同一種襯線體，下面的說明是黑體；「下一步」「試標回合歷程」「搜尋平台成員」仍是黑體。新增任務的頁首和任務列表的一樣大。
   - 開對話框時後面的頁面變暗而且模糊，深色主題也是變暗、不是變淡。取消在左、確認在右、靠右並排；手機寬度也是。使用者管理的對話框按鈕上方有一條細線，其他沒有。
   - 有關閉鈕的對話框，關閉鈕右緣和按鈕列右緣對齊；滑鼠移上去只有底色變淺灰。
   - 側欄後面的頁面變暗但**不模糊**，比對話框淡。
5. **刻意要試的失敗路徑**
   - 刪除任務、停用帳號、關閉資料隔離：點旁邊的暗處，對話框**不關**；按 `Esc` 會關，焦點回到剛才那顆按鈕。
   - 把視窗縮到 390×600 開新增使用者，往下捲得到「儲存」，後面的頁面不動。
   - 系統設定打開「減少動態效果」再開側欄：直接出現，沒有滑入。
6. **收尾**：停掉四個服務，刪掉 `/tmp/acc1176.db` 與 `scripts/sample-tasks/out/`。

### 缺陷

無。

### 觀察

1. **delta spec 的一個名稱與畫面不同**：`specs/design-token-mapping/spec.md` 第 39 與 41 行、`ui-design.md` 與 `tasks.md` 寫「確認信已寄出」，畫面、原型與主規格 `account-email-change` 都是「驗證信已寄送」。量到的外觀符合條文，不影響結論；建議歸檔前把 `spec.md` 的兩處改正，免得錯的名稱進主規格。
2. **按鈕本身仍與原型不同，本單沒有動**：字重 500（原型 600）；使用者管理與放棄變更的次要按鈕是墨色字（原型靛藍）；任務頁「取消」的框是淡靛藍（原型灰）；新增任務的「繼續編輯」是灰底無框（原型透明底加框）。前三種的顏色是 `design/system/components/button.md` 登記的對照。
3. **儲存影響的表格在英文 390px 會折行**：內容寬少了 16px，「After saving」「12 items」折成兩行。沒有截斷，也沒有橫向捲動；中文不折。
4. **英文的成員操作說明少一個空格**：「…count toward statistics.Re-enabling does not…」，`member-action-dialog.tsx` 第 77 行把兩句直接相接。改前就有。
5. **測試檔互相影響**：`frontend/build/eslint-config.test.ts` 會暫時寫出 `src/components/boundary-probe.tsx`，同時收集的 `token-aliases.test.ts` 可能因此載入失敗。改前就有；新的 `shared-look.test.ts` 用同樣的方式掃描，也可能遇到。單獨跑與 CI 都通過。
6. **`task-dialogs-look.spec.ts` 的儲存影響等得不夠**：它等「儲存」消失就換頁，但按鈕送出中會改叫「儲存中…」，機器忙時門檻可能還沒存好，表格只剩一列。斷言仍成立，只是量到的內容較少。
7. **資料集預覽在 390px 是 358.8px**，原型是 358px：前端取視窗的 92%，原型另受兩側 16px 內距限制。與條文相同，看不出來。

### 待處理

無。
