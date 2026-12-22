# Spec Delta

## ADDED Requirements

### Requirement: 共用對話框照原型呈現

所有對話框 SHALL 由同一個共用元件呈現，計算樣式 SHALL 與原型 `shared/modal.css` 一致，淺色與深色主題都成立，只有 Scenario「與原型不同的地方」列出的項目除外。寬度與按鈕列上方的線 SHALL 由共用元件的選項決定，使用處 MUST NOT 在面板、標題區、按鈕列與標題這四個共用部件上自己寫這些外觀。外觀的改動 MUST NOT 改變文案、按鈕的順序與變體、焦點、`Esc` 與點遮罩的規則。

來源：issue #1185 與維護者 2026-12-22 的裁定（五處全部照原型、內容長時在對話框內捲動、頁面不捲）；`design/prototype/pages/shared/modal.css` 與各頁的對話框；ADR-005 D3、D4；frontend-agent-rules F5、F6、F9；`design/system/design-gaps.md` G-05。快捷鍵總覽的外觀、說明的行高與刪除使用者的對話框由主 session 於 2026-12-22 代為決定，待維護者確認。

#### Scenario: 對話框的面板、標題與說明

- **WHEN** 視窗寬度為 1470px，在淺色與深色主題各開啟一次刪除任務的對話框，讀取計算樣式
- **THEN** 面板的 `padding` 32px、`border-radius` 16px、1px 的 `--color-border` 框、底色 `--color-white`、`box-shadow` 等於 `--shadow-xl`，水平與垂直都在視窗正中（誤差 1px 內）
- **AND** 標題的 `font-family` 等於 `--font-serif-display`、20px、700、行高 26px；說明在標題下方 8px，14px、400、行高 25.2px、字色 `--color-ink-muted`

#### Scenario: 對話框的遮罩變暗並模糊

- **WHEN** 在淺色與深色主題各開啟一次對話框，讀取遮罩的計算樣式
- **THEN** 兩次的底色都等於 `--color-overlay`（黑色、不透明度 0.5），`backdrop-filter` 都是 `blur(4px)`，遮罩蓋住整個視窗

#### Scenario: 每一種對話框的寬度

- **WHEN** 視窗寬度為 1470px，依序開啟每一種對話框並量面板寬度
- **THEN** 停用帳號、刪除使用者、角色設定的放棄變更是 400px；新增與編輯使用者、刪除任務、刪除分類分支、離開新增任務、關閉資料隔離、離開設定、儲存影響、成員操作是 520px；快捷鍵總覽是 760px；資料集預覽是 1280px
- **AND** 視窗寬度為 390px 時，資料集預覽是視窗寬度的 92%，其他每一個左右各留 16px、寬 358px；文件寬度不大於視窗寬度

#### Scenario: 手機寬度的按鈕並排靠右

- **WHEN** 視窗寬度為 390px，開啟刪除任務、停用帳號與新增使用者的對話框，量按鈕列
- **THEN** 兩顆按鈕的上緣相同，取消在左、確認在右，間隔 8px；確認的右緣距面板內容右緣 0px（誤差 1px 內）
- **AND** 取消的 `Tab` 順序早於確認，與由左到右的順序一致；1470px 時的順序與位置關係相同

#### Scenario: 英文按鈕在手機寬度不截斷

- **WHEN** 視窗寬度為 390px、介面語言為英文，依序開啟手機寬度開得到的每一種對話框
- **THEN** 每一顆按鈕的文字完整、`scrollWidth` 不大於 `clientWidth`，按鈕都在面板內；一排放不下時整顆換到下一行，面板沒有橫向捲動

#### Scenario: 只有使用者管理的對話框有分隔線

- **WHEN** 開啟新增使用者、停用帳號、刪除使用者與刪除任務的對話框，讀取按鈕列的計算樣式
- **THEN** 前三個的按鈕列有 1px 的 `--color-border` 上框線，線到上方內容與到下方按鈕都是 24px；刪除任務的按鈕列沒有上框線

#### Scenario: 關閉鈕的大小與位置

- **WHEN** 開啟停用帳號的對話框，讀取關閉鈕的計算樣式，再把滑鼠移上去
- **THEN** 關閉鈕 32×32px、底色透明、1px 的 `--color-border` 框、圓角等於 `--radius-md`，上緣與右緣各距面板內緣 32px
- **AND** 滑鼠移上去時底色是 `--color-slate-50`、圖示是 `--color-ink`，框線色不變

#### Scenario: 沒有關閉鈕時不留空位

- **WHEN** 視窗寬度為 390px，開啟沒有關閉鈕的刪除任務對話框與有關閉鈕的新增使用者對話框，讀取標題區的右內距
- **THEN** 前者是 0px，後者是 48px

#### Scenario: 內容很長時在對話框內捲動

- **WHEN** 視窗為 390×600，開啟新增使用者的對話框，在對話框內往下捲到底
- **THEN** 面板高度不大於視窗高度減 48px，「儲存」捲得到而且點得到，後面頁面的捲動位置不變
- **AND** 資料集預覽的內容很長時，面板高度不大於視窗高度的 88%，只有 JSON 區在捲，標題與關閉鈕的位置不變

#### Scenario: 焦點、Esc 與點遮罩的規則不變

- **WHEN** 分別開啟離開新增任務、關閉資料隔離、刪除分類分支與快捷鍵總覽的對話框，連按 `Tab`，按 `Esc`，再開一次並點遮罩
- **THEN** 開啟時焦點依序在「繼續編輯」「取消」「刪除」與關閉鈕，`Tab` 只在對話框內循環，按 `Esc` 關閉後焦點回到開啟它的控制項
- **AND** 點遮罩時，關閉資料隔離與刪除分類分支不關閉，快捷鍵總覽關閉

#### Scenario: 使用處不自己寫對話框的外觀

- **WHEN** 掃描 `frontend/src` 中使用共用對話框的非測試原始檔
- **THEN** 沒有任何一處對面板寫寬度、內距、圓角或陰影，對標題區寫內距，對按鈕列寫上框線、內距或排列方向，對標題寫字體、字級或字重；出現時測試失敗，訊息含檔案路徑與類別名稱
- **AND** 只檢查這四個共用部件自己的類別：對話框裡的其他元素有圓角、內距或粗體時不回報，標題區的外距與標題的字色也不回報

#### Scenario: 與原型不同的地方

- **WHEN** 以原型為基準，在淺色與深色主題比對每一個有原型的對話框
- **THEN** 除下列項目外沒有差異，下列項目量到的值就是這裡寫的值
- **AND** 說明的字色在深色主題是 `--color-ink-muted`（`#9CA3AF`），原型是已棄用的 `--color-text-soft`（`#A1A1AA`）；說明的行高是 1.8，原型是 1.7
- **AND** 鍵盤聚焦時按鈕與關閉鈕有 3px 焦點圈，原型沒有自訂焦點樣式
- **AND** 高度超過視窗高度減 48px 時一律在對話框內捲動，原型只有使用者管理與資料集預覽有高度上限
- **AND** 快捷鍵總覽只取原型的寬度 760px，其他用共用對話框的外觀；原型是圓角 12px、內距 20px、標題 18px、不模糊的遮罩
- **AND** 刪除使用者的對話框在原型沒有，外觀與停用帳號的相同

### Requirement: 側欄照原型呈現遮罩、標題與關閉鈕

異動紀錄與操作紀錄兩個側欄的遮罩 SHALL 是黑色 30%、不模糊，由遮罩色票換算，淺色與深色主題相同；標題的行高與關閉鈕的計算樣式 SHALL 與原型 `audit-drawer.css`、`modal.css` 的 `.modal-close` 一致。寬度、手機寬度的高度、進場動畫、焦點、`Esc` 與點遮罩關閉的規則 MUST NOT 改變。

來源：issue #1185；原型 `audit-drawer.css` 與 `design/prototype/pages/shared/modal.css` 的 `.modal-close`；ADR-005 D3、D4；frontend-agent-rules F6、F9。標頭的右內距由主 session 於 2026-12-22 代為決定，待維護者確認。

#### Scenario: 側欄的遮罩變暗但不模糊

- **WHEN** 視窗寬度為 1470px 與 390px，在淺色與深色主題各開啟一次異動紀錄側欄，讀取遮罩的計算樣式
- **THEN** 每一次的底色都是黑色、不透明度 0.3，`backdrop-filter` 是 `none`

#### Scenario: 側欄的標題與關閉鈕

- **WHEN** 分別開啟異動紀錄與操作紀錄側欄，讀取標題與關閉鈕的計算樣式
- **THEN** 標題的 `font-family` 等於 `--font-serif-display`、20px、700、行高 28px；關閉鈕 32×32px、底色透明，上緣與右緣各距面板內緣 24px
- **AND** 標頭的右內距是 64px（原型 24px），標題與關閉鈕不重疊

#### Scenario: 側欄的行為不變

- **WHEN** 開啟異動紀錄側欄，按 `Esc`；再開一次並點遮罩
- **THEN** 開啟時焦點在關閉鈕，兩次都關閉，焦點回到開啟它的按鈕
- **AND** 視窗寬度為 1470px 時側欄寬 480px，390px 時貼齊視窗底部、寬度等於視窗、高度是視窗的 72%

## MODIFIED Requirements

### Requirement: 原語宣告的 variant 集合固定

共用原語 SHALL 宣告下列可列舉的 variant 集合，並讓測試在執行期讀得到：Button 的 variant 依序為 `default`、`cta`、`outline`、`secondary`、`ghost`、`destructive`、`success-soft`、`error-soft`、`info-soft`、`neutral-outline`、`warning-soft`、`error-outline`（不含 `link`），尺寸依序為 `xs`、`sm`、`md`、`lg`、`2xs`；Badge 為 `success`、`warning`、`error`、`info`、`neutral`、`role`、`official`（`role` 是系統角色的藥丸樣式，`official` 是「正式標記」階段的紫色徽章）；Alert 為 `info`、`success`、`warning`、`error`；Chip 的選擇方式為 `single`、`multiple`；Dialog 的尺寸依序為 `sm`、`default`、`lg`、`xl`，沒有指定時為 `default`；Skeleton 的動畫為 `pulse`、`shimmer`，沒有指定時為 `pulse`；Toast 為 `success`、`info`、`warning`、`error`，自動消失的時間依序為 3 秒、5 秒、8 秒與不自動消失，整頁同一時間只有一則，新的一則取代舊的。

來源：ADR-005 D3；frontend-agent-rules F5、F6、F9；clarification Q9、Q10；畫面 artifact 第 4 版 Gallery.dc.html §Button、§Badge、§Alert；`design/system/` Badge `.badge-role`；`design/system/components/skeleton.md` §變體 A（pulse）、B（shimmer）；login-auth-guard PL7、落點確認；dashboard-shell `ui-design.md` §元件樹「原語的兩處擴充」；規格 02-01 §這一頁顯示哪一種版面 第 9 條；`design/system/components/toast.md` §結構、§變體；`design/system/ux-conventions.md` UXC-07；workspace-tabs `ui-design.md` §元件樹、clarification D1；`design/system/` Badge `.badge-official`；task-list `ui-design.md` §共用層異動、clarification D18；`design/system/components/chip.md`；task-new-basics `ui-design.md` §共用層異動；issue #1162 與維護者 2026-12-22 的裁定（標記預覽的刪除鈕照原型，新增 `error-outline` 與 `2xs`）；本條的 Button 集合同時改為與 `button.tsx` 的實際宣告一致；issue #1185（Dialog 的寬度收進共用元件，使用處不各自覆寫）。

#### Scenario: Button 不宣告 link variant

- **WHEN** 讀取 Button 宣告的 variant 集合與尺寸集合
- **THEN** variant 依序正好是 `default`、`cta`、`outline`、`secondary`、`ghost`、`destructive`、`success-soft`、`error-soft`、`info-soft`、`neutral-outline`、`warning-soft`、`error-outline` 十二個，不含 `link`
- **AND** 尺寸依序正好是 `xs`、`sm`、`md`、`lg`、`2xs` 五個

#### Scenario: error-outline 與 2xs 的呈現

- **WHEN** 渲染一個 variant 為 `error-outline`、尺寸為 `2xs` 的 Button，讀取它的計算後樣式
- **THEN** 底色是透明，框線色與字色都等於 `<html>` 上 `--color-error` 的計算值，高度是 27px，圓角等於 `--radius-sm`
- **AND** 框線寬是 1.5px；只有以 `--force-device-scale-factor=2`（裝置像素比 2）量測才驗得到，比 1 時會算成 1px
- **AND** 滑鼠移上去時底色等於 `--color-error-bg`，框線色與字色不變

#### Scenario: error-soft 的三個色值

- **WHEN** 渲染一個 variant 為 `error-soft`、尺寸為 `xs` 的 Button
- **THEN** 它的底色是 `--color-error-bg`、框線色是 `--color-error-border`、字色是 `--color-error`

#### Scenario: Badge 與 Alert 的 variant 集合

- **WHEN** 讀取 Badge 與 Alert 宣告的 variant 集合
- **THEN** Badge 正好是 `success`、`warning`、`error`、`info`、`neutral`、`role`、`official`；Alert 正好是 `info`、`success`、`warning`、`error`

#### Scenario: Skeleton 的動畫集合與預設

- **WHEN** 讀取 Skeleton 宣告的動畫集合，並畫出一個沒有指定動畫的 Skeleton
- **THEN** 集合正好是 `pulse`、`shimmer` 兩個；沒有指定動畫的 Skeleton 以 `pulse` 呈現
- **AND** 兩種動畫的 Skeleton 都對輔助技術隱藏

#### Scenario: 減少動態效果時光帶不播放

- **WHEN** 瀏覽器回報 `prefers-reduced-motion: reduce`，畫出動畫為 `shimmer` 的 Skeleton
- **THEN** 它的計算後動畫時間為 0 或沒有動畫，佔位塊仍看得見

#### Scenario: Toast 的 variant 集合與存續時間

- **WHEN** 讀取 Toast 宣告的 variant 集合，依序顯示一則 `info`、再顯示一則 `warning`，接著讓時間前進
- **THEN** 集合正好是 `success`、`info`、`warning`、`error`
- **AND** 顯示 `warning` 之後畫面上只有那一則，`info` 那一則已不在；它在第 8 秒消失，每一則都有可存取名稱為「關閉通知」的關閉鈕
- **AND** 顯示一則 `error` 後時間前進 60 秒，它仍在畫面上，按關閉鈕才消失

#### Scenario: official 徽章只用對照層的語意名稱

- **WHEN** 渲染一個 variant 為 `official` 的 Badge，讀取它的計算後字色、底色與框線色
- **THEN** 三者分別等於 `<html>` 上 `--color-accent`、`--color-accent-bg`、`--color-accent-border` 的計算值

#### Scenario: Chip 的選擇方式集合

- **WHEN** 讀取 Chip 宣告的選擇方式集合，並分別畫出一組 `single` 與一組 `multiple` 的三個 chip
- **THEN** 集合正好是 `single`、`multiple`
- **AND** `single` 那一組是 `role="radiogroup"`、每個 chip 是 `role="radio"`，整組只有一個在 Tab 順序裡，方向鍵移動並選取；`multiple` 那一組是 `role="group"`、每個 chip 是 `role="checkbox"`，選中的帶 `aria-checked="true"`

#### Scenario: Dialog 的尺寸集合與預設

- **WHEN** 讀取 Dialog 宣告的尺寸集合，並開啟一個沒有指定尺寸的 Dialog
- **THEN** 集合依序正好是 `sm`、`default`、`lg`、`xl`；沒有指定尺寸的 Dialog 以 `default` 呈現

### Requirement: 展示頁列出每個宣告的項目

元件展示頁 SHALL 以二十七個區塊展示，區塊的名稱與順序以 `frontend/src/pages/dev-gallery/variant-catalog.ts` 的 `gallerySections` 為準，見 Scenario「新原語各有一個區塊」；原語宣告的每一個 variant、尺寸，以及 Button 的 `disabled`、`loading`、Input 的預設、驗證錯誤、停用狀態、Skeleton 的兩種動畫、Empty 的面板、精簡與表格儲存格三個樣本、Metric 的一個樣本、Content Tabs 的連結型與按鈕型、Toast 的四個 variant、Chip 的兩種選擇方式、Progress 的一個樣本，以及 Accordion、Color Dot、Tooltip、Textarea、Breadcrumb 各一個樣本、Content Tabs 的方向鍵巡覽樣本，各在頁面上出現一次，且可被測試辨識為「元件、維度、值」。Dialog 區塊每個尺寸與有分隔線的按鈕列各有一個開啟範例的按鈕，Popover 區塊有一個，Toast 區塊每個 variant 各有一個觸發按鈕。每個區塊標頭的計數 SHALL 由宣告的集合算出。`components/ui/` 的每一個原語都 MUST 出現在展示頁。

來源：ADR-005 D3；frontend-agent-rules F5；clarification Q9、Q19（UI-4）；畫面 artifact 第 4 版 Gallery.dc.html；login-auth-guard PL7；sidebar-nav、denied-and-not-found 的 `ui-design.md` §元件樹；denied-and-not-found clarification Q8；dashboard-shell `ui-design.md` §元件樹「原語的兩處擴充」、`design/system/components/metric.md` §結構；workspace-tabs `ui-design.md` §元件樹（新增 `popover`、`toast` 兩個原語）、`design/system/components/toast.md` §可重現樣本；role-settings `ui-design.md` §元件樹（`content-tabs` 加按鈕型，#729）；task-list `ui-design.md` §共用層異動（Badge 加 `official`、Empty 加表格儲存格尺寸，`design/system/components/empty-state.md` 的 `.empty-state-cell`）；task-new-basics `ui-design.md` §共用層異動（新增 `chip`、`progress` 兩個原語，`design/system/components/chip.md`、`progress-bar.md`）；task-new-output-settings `ui-design.md` §共用層異動（新增 `accordion`、`color-dot`、`tooltip`、`textarea` 四個原語，`design/system/components/accordion.md`、`color-dot.md`、`tooltip.md`、`input.md` 的 `.input-textarea`）；issue #1162（Button 計數與實際宣告一致：十二個 variant、五個尺寸）；task-detail-overview `ui-design.md` §元件樹（新增 `breadcrumb` 原語、`content-tabs` 加方向鍵巡覽，`design/system/components/breadcrumb.md`、`content-tabs.md`）；issue #1185（Dialog 的尺寸與有分隔線的按鈕列）。

#### Scenario: 每個宣告的 variant 都在頁面上

- **WHEN** 介面語言為 `zh-TW`，渲染元件展示頁
- **THEN** Button 十二個 variant、五個尺寸、`disabled` 與 `loading`，Badge 七個 variant，Alert 四個 variant，Input 三個狀態，Skeleton 的 `pulse` 與 `shimmer`，Toast 四個 variant，都各有一個可辨識的展示項目，可見文字就是值的名稱
- **AND** Button 區塊標頭顯示「variant × 12 · size × 5 · 狀態 × 2」，Badge 區塊顯示「variant × 7」，Alert 區塊顯示「variant × 4」，Input 區塊顯示「狀態 × 3」，Toast 區塊顯示「variant × 4」

#### Scenario: 新原語各有一個區塊

- **WHEN** 渲染元件展示頁
- **THEN** 頁面有 Label、Separator、Dialog、Metric、Popover、Toast、Chip、Progress、Color Dot、Accordion、Tooltip、Breadcrumb 十二個原語區塊，以及「無權限與找不到」區塊，區塊共二十七個，順序依序為 Button、Input、Label、Switch、Badge、Chip、Color Dot、Alert、Card、Metric、Separator、Accordion、Dialog、Popover、Toast、Tooltip、Skeleton · Empty、Progress、Sheet、Breadcrumb、Content Tabs、List Toolbar、Data Table、Pagination、無權限與找不到、追蹤碼、Token 對照
- **AND** 依序按下 Dialog 區塊的每一個開啟按鈕，各出現一個對話框，按 `Esc` 關閉後焦點回到該按鈕
- **AND** 按下 Popover 區塊的開啟按鈕後出現一個錨定在按鈕旁的浮層，按 `Esc` 關閉後焦點回到該按鈕
- **AND** 依序按下 Toast 區塊 `info` 與 `warning` 的觸發按鈕後，畫面上恰有一則 `warning` 的提示

#### Scenario: Metric 區塊展示標籤在上數值在下

- **WHEN** 渲染元件展示頁的 Metric 區塊
- **THEN** 區塊恰有一個 Metric 的展示項目，它有一個標籤與一個數值，標籤在數值上方，兩者都是固定的示意文字

#### Scenario: 元件展示頁的完整性測試擋下漏寫的variant

- **WHEN** Button 的宣告多了一個 variant，但展示頁沒有對應的展示項目，執行完整性測試
- **THEN** 測試失敗，失敗訊息指出 Button 缺少的 variant 名稱

#### Scenario: 新增原語卻沒放進展示頁時測試失敗

- **WHEN** `components/ui/` 新增一個原語檔案，展示頁沒有對應的區塊，執行完整性測試
- **THEN** 測試失敗，失敗訊息指出缺少展示的原語檔名

#### Scenario: 原語的測試檔不算原語

- **WHEN** `components/ui/` 中除了原語檔案外還有原語的測試檔，執行完整性測試
- **THEN** 測試只要求原語檔案有對應的區塊，不因測試檔沒有區塊而失敗

#### Scenario: 展示頁不顯示測試示意

- **WHEN** 渲染元件展示頁
- **THEN** 頁面上沒有「完整性測試擋下漏寫的 variant（示意）」區塊

#### Scenario: Content Tabs 區塊展示連結型與按鈕型

- **WHEN** 渲染元件展示頁的 Content Tabs 區塊
- **THEN** 區塊有兩個樣本：連結型的每個分頁是連結，目前那一個帶 `aria-selected="true"`；按鈕型的容器帶 `role="group"`，每個分頁是按鈕，選中的那一個帶 `aria-pressed="true"`、其餘帶 `aria-pressed="false"`
- **AND** 按下按鈕型未選中的分頁後，它改帶 `aria-pressed="true"`，原本選中的改為 `false`，網址不變

#### Scenario: Empty 區塊有表格儲存格樣本

- **WHEN** 渲染元件展示頁的「Skeleton · Empty」區塊
- **THEN** Empty 依序有 `panel`、`compact`、`cell` 三個展示項目；`cell` 樣本沒有虛線框與圖示，內容寬度不超過 520px 並置中

#### Scenario: Chip 與 Progress 區塊

- **WHEN** 渲染元件展示頁的 Chip 與 Progress 區塊
- **THEN** Chip 區塊依序有 `single` 與 `multiple` 兩個樣本，標頭顯示「selection × 2」；Progress 區塊有一個帶 `role="progressbar"`、`aria-valuenow` 與可存取名稱的樣本
- **AND** 兩個樣本只用固定的示意文字，頁面沒有對後端發出任何請求

#### Scenario: Breadcrumb 區塊

- **WHEN** 渲染元件展示頁的 Breadcrumb 區塊
- **THEN** 區塊有一個樣本：一個有可存取名稱的 `nav`，裡面依序是一個連結、一個由使用處給的分隔符 `/` 與最後一節；最後一節帶 `aria-current="page"`，示意文字是固定的 36 字元編號
- **AND** 視窗寬度 375 時最後一節單行截斷，它的文字內容與滑過提示仍是完整的編號，頁面沒有對後端發出任何請求

#### Scenario: Content Tabs 區塊展示方向鍵巡覽

- **WHEN** 渲染元件展示頁的 Content Tabs 區塊，焦點移到方向鍵巡覽樣本選中的分頁，按右方向鍵
- **THEN** 樣本的容器是 `role="tablist"`、每個分頁是 `role="tab"`，只有選中的分頁 `tabIndex` 為 0；按鍵後焦點與 `aria-selected="true"` 都移到下一個分頁，在最後一個再按右方向鍵回到第一個

#### Scenario: Dialog 區塊展示每個尺寸與有線的按鈕列

- **WHEN** 渲染元件展示頁的 Dialog 區塊
- **THEN** 區塊依序有 `sm`、`default`、`lg`、`xl` 四個尺寸的展示項目，以及一個按鈕列有分隔線的展示項目，每一個都有可存取名稱不同的開啟按鈕
- **AND** 區塊標頭的計數含「size × 4」
