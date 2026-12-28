# component-gallery Specification

## Purpose

定義開發用的元件展示頁 `/dev/gallery`：每個共用原語宣告的每個 variant、尺寸與狀態都在頁面上出現一次，完整性測試在宣告與展示不一致時失敗；頁面另提供淺色與深色切換與 Token 對照，讓開發者在一頁檢查共用元件與視覺基準。

## Requirements

### Requirement: 原語宣告的 variant 集合固定

共用原語 SHALL 宣告下列可列舉的 variant 集合，並讓測試在執行期讀得到：Button 的 variant 依序為 `default`、`cta`、`outline`、`secondary`、`ghost`、`destructive`、`success-soft`、`error-soft`、`info-soft`、`neutral-outline`、`warning-soft`、`error-outline`、`ghost-error`、`neutral-outline-error`、`primary-outline`、`primary-solid`（不含 `link`），尺寸依序為 `xs`、`sm`、`md`、`lg`、`2xs`、`step`；Badge 為 `success`、`warning`、`error`、`info`、`neutral`、`role`、`official`（`role` 是系統角色的藥丸樣式，`official` 是「正式標記」階段的紫色徽章）；Alert 為 `info`、`success`、`warning`、`error`；Chip 的選擇方式為 `single`、`multiple`；Dialog 的尺寸依序為 `sm`、`default`、`lg`、`xl`，沒有指定時為 `default`；Skeleton 的動畫為 `pulse`、`shimmer`，沒有指定時為 `pulse`；Toast 為 `success`、`info`、`warning`、`error`，自動消失的時間依序為 3 秒、5 秒、8 秒與不自動消失，整頁同一時間只有一則，新的一則取代舊的。

來源：ADR-005 D3；frontend-agent-rules F5、F6、F9；clarification Q9、Q10；畫面 artifact 第 4 版 Gallery.dc.html §Button、§Badge、§Alert；`design/system/` Badge `.badge-role`；`design/system/components/skeleton.md` §變體 A（pulse）、B（shimmer）；login-auth-guard PL7、落點確認；dashboard-shell `ui-design.md` §元件樹「原語的兩處擴充」；規格 02-01 §這一頁顯示哪一種版面 第 9 條；`design/system/components/toast.md` §結構、§變體；`design/system/ux-conventions.md` UXC-07；workspace-tabs `ui-design.md` §元件樹、clarification D1；`design/system/` Badge `.badge-official`；task-list `ui-design.md` §共用層異動、clarification D18；`design/system/components/chip.md`；task-new-basics `ui-design.md` §共用層異動；issue #1162 與維護者 2026-12-22 的裁定（標記預覽的刪除鈕照原型，新增 `error-outline` 與 `2xs`）；本條的 Button 集合同時改為與 `button.tsx` 的實際宣告一致；issue #1185（Dialog 的寬度收進共用元件，使用處不各自覆寫）；issue #1177 與維護者 2026-12-22 的裁定（移除類小圖示鈕、關係識別的步驟鈕與「類型」鈕照原型）。

#### Scenario: Button 不宣告 link variant

- **WHEN** 讀取 Button 宣告的 variant 集合與尺寸集合
- **THEN** variant 依序正好是 `default`、`cta`、`outline`、`secondary`、`ghost`、`destructive`、`success-soft`、`error-soft`、`info-soft`、`neutral-outline`、`warning-soft`、`error-outline`、`ghost-error`、`neutral-outline-error`、`primary-outline`、`primary-solid` 十六個，不含 `link`
- **AND** 尺寸依序正好是 `xs`、`sm`、`md`、`lg`、`2xs`、`step` 六個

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

#### Scenario: 兩種移除鈕滑過變紅

- **WHEN** 分別渲染 variant 為 `ghost-error` 與 `neutral-outline-error` 的 Button，讀取計算樣式，再把滑鼠移上去
- **THEN** 靜態時 `ghost-error` 透明底、字色 `--color-ink-muted`、框線透明；`neutral-outline-error` 的底、框、字色與 `neutral-outline` 相同
- **AND** 滑鼠移上去時兩者的底色都是 `--color-error-bg`、字色都是 `--color-error`；`neutral-outline-error` 的框線色也是 `--color-error`，`ghost-error` 的框線仍透明
- **AND** 以 `disabled` 或 `aria-disabled` 停用時，滑鼠移上去不變色

#### Scenario: primary-solid 與 step 的呈現

- **WHEN** 渲染 variant 為 `primary-solid`、尺寸為 `step` 的 Button，分別讀取可按、滑鼠移上去與停用時的計算樣式
- **THEN** 可按時底色與框線色都是 `--color-primary`、字色 `--color-on-cta`；滑鼠移上去時底色與框線色都是 `--color-primary-strong`
- **AND** 停用時透明底、框線色 `--color-border`、字色 `--color-ink-muted`、不透明度 0.6；以 `disabled` 或 `aria-disabled` 停用都一樣，滑鼠移上去時這些值不變
- **AND** 淺色主題可按時的字色對底色是 4.47:1，低於 AA 的 4.5，是 `design/system/brand.md` 明文接受的一組；滑鼠移上去時與深色主題都至少 4.5:1
- **AND** 高度 34px，內距上下 4px、左右 12px，13px、600，圓角等於 `--radius-md`；框線寬 1.5px 只在裝置像素比 2 驗得到

#### Scenario: primary-outline 的呈現

- **WHEN** 渲染 variant 為 `primary-outline`、尺寸為 `2xs` 的 Button，再把滑鼠移上去
- **THEN** 靜態時透明底、框線色 `--color-primary`、字色 `--color-primary-strong`、高度 27px；滑鼠移上去時底色是 `--color-primary-soft-bg`，框線色與字色不變；以 `disabled` 或 `aria-disabled` 停用時不變色

### Requirement: 展示頁列出每個宣告的項目

元件展示頁 SHALL 以三十個區塊展示，區塊的名稱與順序以 `frontend/src/pages/dev-gallery/variant-catalog.ts` 的 `gallerySections` 為準，見 Scenario「新原語各有一個區塊」；原語宣告的每一個 variant、尺寸，以及 Button 的 `disabled`、`loading`、Input 的預設、驗證錯誤、停用狀態、Skeleton 的兩種動畫、Empty 的面板、精簡、表格儲存格與整頁四個樣本、Metric 的一個樣本、Content Tabs 的連結型與按鈕型、Toast 的四個 variant、Chip 的兩種選擇方式、Progress 的一個樣本、Status Pill 的每一種色調，以及 Accordion、Color Dot、Tooltip、Textarea、Breadcrumb 各一個樣本、Content Tabs 的方向鍵巡覽樣本、List Filter 的六個樣本、Sortable Table Head 的一個樣本、List Toolbar 的三個樣本，各在頁面上出現一次，且可被測試辨識為「元件、維度、值」。Dialog 區塊每個尺寸與有分隔線的按鈕列各有一個開啟範例的按鈕，Popover 區塊有一個，Toast 區塊每個 variant 各有一個觸發按鈕。每個區塊標頭的計數 SHALL 由宣告的集合算出。`components/ui/` 的每一個原語都 MUST 出現在展示頁。

來源：ADR-005 D3；frontend-agent-rules F5；clarification Q9、Q19（UI-4）；畫面 artifact 第 4 版 Gallery.dc.html；login-auth-guard PL7；sidebar-nav、denied-and-not-found 的 `ui-design.md` §元件樹；denied-and-not-found clarification Q8；dashboard-shell `ui-design.md` §元件樹「原語的兩處擴充」、`design/system/components/metric.md` §結構；workspace-tabs `ui-design.md` §元件樹（新增 `popover`、`toast` 兩個原語）、`design/system/components/toast.md` §可重現樣本；role-settings `ui-design.md` §元件樹（`content-tabs` 加按鈕型，#729）；task-list `ui-design.md` §共用層異動（Badge 加 `official`、Empty 加表格儲存格尺寸，`design/system/components/empty-state.md` 的 `.empty-state-cell`）；task-new-basics `ui-design.md` §共用層異動（新增 `chip`、`progress` 兩個原語，`design/system/components/chip.md`、`progress-bar.md`）；task-new-output-settings `ui-design.md` §共用層異動（新增 `accordion`、`color-dot`、`tooltip`、`textarea` 四個原語，`design/system/components/accordion.md`、`color-dot.md`、`tooltip.md`、`input.md` 的 `.input-textarea`）；issue #1162（Button 計數與實際宣告一致：十二個 variant、五個尺寸）；task-detail-overview `ui-design.md` §元件樹（新增 `breadcrumb` 原語、`content-tabs` 加方向鍵巡覽，`design/system/components/breadcrumb.md`、`content-tabs.md`）；issue #1185（Dialog 的尺寸與有分隔線的按鈕列）；issue #1177（Button 十六個 variant、六個尺寸）；annotation-list-shell `ui-design.md` §元件樹（Empty 補整頁尺寸，`design/system/components/empty-state.md`）；list-controls `ui-design.md` §展示頁的樣本（新增 List Filter、Sortable Table Head 兩節，List Toolbar 多兩個樣本，#1369）；annotator-list-view `ui-design.md` §元件樹（新增 `status-pill` 原語，`design/system/components/status-pill.md`）。

#### Scenario: 每個宣告的 variant 都在頁面上

- **WHEN** 介面語言為 `zh-TW`，渲染元件展示頁
- **THEN** Button 十六個 variant、六個尺寸、`disabled` 與 `loading`，Badge 七個 variant，Alert 四個 variant，Input 三個狀態，Skeleton 的 `pulse` 與 `shimmer`，Toast 四個 variant，都各有一個可辨識的展示項目，可見文字就是值的名稱
- **AND** Button 區塊標頭顯示「variant × 16 · size × 6 · 狀態 × 2」，Badge 區塊顯示「variant × 7」，Alert 區塊顯示「variant × 4」，Input 區塊顯示「狀態 × 3」，Toast 區塊顯示「variant × 4」

#### Scenario: 新原語各有一個區塊

- **WHEN** 渲染元件展示頁
- **THEN** 頁面有 Label、Separator、Dialog、Metric、Popover、Toast、Chip、Progress、Color Dot、Accordion、Tooltip、Breadcrumb、Status Pill 十三個原語區塊，以及「無權限與找不到」區塊，區塊共三十個，順序依序為 Button、Input、Label、Switch、Badge、Status Pill、Chip、Color Dot、Alert、Card、Metric、Separator、Accordion、Dialog、Popover、Toast、Tooltip、Skeleton · Empty、Progress、Sheet、Breadcrumb、Content Tabs、List Toolbar、List Filter、Data Table、Sortable Table Head、Pagination、無權限與找不到、追蹤碼、Token 對照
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
- **THEN** Empty 依序有 `panel`、`compact`、`cell`、`page` 四個展示項目；`cell` 樣本沒有虛線框與圖示，內容寬度不超過 520px 並置中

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

#### Scenario: Empty 區塊有整頁樣本

- **WHEN** 渲染元件展示頁的「Skeleton · Empty」區塊
- **THEN** `page` 樣本沒有外框與圖示、沒有標題，只有置中的說明與一個動作

#### Scenario: Status Pill 區塊展示每一種色調

- **WHEN** 渲染元件展示頁的 Status Pill 區塊
- **THEN** 宣告的每一種色調各有一個展示項目，每一個都有字，不只靠顏色；標頭的計數等於宣告的數目

#### Scenario: List Filter 區塊展示三種篩選

- **WHEN** 渲染元件展示頁的 List Filter 區塊，依序操作單選、多選與日期區間的樣本
- **THEN** 依序有 `unset`、`set`、`missing`、`disabled`、`people`、`dateRange` 六個展示項目，標頭的計數等於宣告的數目；每一個都能操作，值會跟著變，`disabled` 按了不展開
- **AND** 樣本只用固定的示意文字，頁面沒有對後端發出任何請求

#### Scenario: Sortable Table Head 與 List Toolbar 的樣本

- **WHEN** 渲染元件展示頁的 Sortable Table Head 與 List Toolbar 區塊，點「任務名稱」表頭
- **THEN** 表頭三欄，任務名稱與更新時間可以排序、狀態不能；點了之後箭頭與播報跟著變，三列資料的順序不變
- **AND** List Toolbar 依序有 `filters`、`withFilters`、`sortOnly` 三個樣本，`filters` 仍是原生下拉的樣子；`sortOnly` 旁邊寫明只在 768 以下出現

### Requirement: Token 對照與對照層樣式檔一致

元件展示頁的 Token 對照區塊 SHALL 以對照層樣式檔為唯一資料來源，顯示 `--primary ← --color-primary-strong`、`--destructive ← --color-error`、`--background ← --color-surface`、`--input ← --color-border-control` 四組對照與各自的色塊；顯示的對照字串 MUST 與樣式檔的宣告一致。

來源：ADR-005 D4；frontend-agent-rules F6；clarification Q16；畫面 artifact 第 4 版 Gallery.dc.html §Token 對照。

#### Scenario: Token 對照顯示四組對照

- **WHEN** 渲染元件展示頁的 Token 對照區塊
- **THEN** 區塊依序顯示 `--primary ← --color-primary-strong`、`--destructive ← --color-error`、`--background ← --color-surface`、`--input ← --color-border-control`

#### Scenario: 對照字串與樣式檔一致

- **WHEN** 把頁面顯示的四組對照與對照層樣式檔淺色區塊中同名變數的值比對
- **THEN** 四組都一致

### Requirement: 目錄依網址錨點標示目前區塊

元件展示頁的元件目錄 SHALL 是名稱為「元件目錄」的導覽地標，每個區塊各有一個錨點連結，數量及順序與 `gallerySections` 相同；網址錨點對應的連結 SHALL 帶 `aria-current`，其他連結不帶。視窗寬度 767px 以下時目錄位於內容上方。

來源：frontend-agent-rules F4、F9；clarification Q19（UI-6）；畫面 artifact 第 4 版 Gallery.dc.html §元件目錄；denied-and-not-found clarification Q8（目錄多一個「無權限與找不到」錨點；原條文的「七個」在 sidebar-nav 加入三個區塊後未同步，一併更正）；dashboard-shell `ui-design.md` §元件樹（多一個 Metric 錨點）；workspace-tabs `ui-design.md` §元件樹（多 Popover、Toast 兩個錨點）；task-new-basics `ui-design.md` §共用層異動（多 Chip、Progress 兩個錨點）；task-new-output-settings `ui-design.md` §共用層異動（多 Color Dot、Accordion、Tooltip 三個錨點）。

#### Scenario: 開啟帶錨點的網址時目錄標示該區塊

- **WHEN** 開啟 `/dev/gallery#badge`
- **THEN** 目錄中的「Badge」連結帶 `aria-current`，其餘的連結都不帶

#### Scenario: 目錄有指向無權限與找不到的錨點

- **WHEN** 開啟 `/dev/gallery#blocked`
- **THEN** 目錄的連結數與區塊數相同，「無權限與找不到」連結帶 `aria-current`，它指向的區塊是以「無權限與找不到」命名的 `section`

#### Scenario: 目錄有指向 Metric 的錨點

- **WHEN** 開啟 `/dev/gallery#metric`
- **THEN** 目錄中的「Metric」連結帶 `aria-current`，它排在「Card」與「Separator」之間，指向的區塊是以「Metric」命名的 `section`

#### Scenario: 目錄有指向 Popover 與 Toast 的錨點

- **WHEN** 分別開啟 `/dev/gallery#popover` 與 `/dev/gallery#toast`
- **THEN** 目錄中的「Popover」與「Toast」連結各自帶 `aria-current`，兩者依序排在「Dialog」與「Skeleton · Empty」之間、彼此相鄰，指向的區塊分別是以「Popover」「Toast」命名的 `section`

#### Scenario: 窄視窗時目錄在內容上方

- **WHEN** 視窗寬度為 767px，開啟元件展示頁
- **THEN** 元件目錄位於頁面標題「元件展示」的上方

#### Scenario: 目錄有指向 Chip 與 Progress 的錨點

- **WHEN** 分別開啟 `/dev/gallery#chip` 與 `/dev/gallery#progress`
- **THEN** 目錄中的「Chip」與「Progress」連結各自帶 `aria-current`；「Chip」緊接在「Badge」之後，「Progress」緊接在「Skeleton · Empty」之後，指向的區塊分別是以「Chip」「Progress」命名的 `section`

#### Scenario: 目錄有指向 Color Dot、Accordion 與 Tooltip 的錨點

- **WHEN** 分別開啟 `/dev/gallery#color-dot`、`/dev/gallery#accordion` 與 `/dev/gallery#tooltip`
- **THEN** 目錄中的「Color Dot」「Accordion」「Tooltip」連結各自帶 `aria-current`，其餘的連結都不帶；「Color Dot」緊接在「Chip」之後，「Accordion」緊接在「Separator」之後，「Tooltip」緊接在「Toast」之後，指向的區塊分別是以「Color Dot」「Accordion」「Tooltip」命名的 `section`

#### Scenario: 目錄有指向兩種列表控制項的錨點

- **WHEN** 開啟網址錨點分別是 `#list-filter` 與 `#sort-head` 的元件展示頁
- **THEN** 「List Filter」與「Sortable Table Head」連結各自帶 `aria-current`，其餘的連結都不帶；「List Filter」緊接在「List Toolbar」之後，「Sortable Table Head」緊接在「Data Table」之後，指向以它們命名的 `section`

### Requirement: 展示頁的欄位樣本具備無障礙關聯

元件展示頁的 Input 三個樣本 SHALL 都有關聯的標籤；驗證錯誤樣本帶 `aria-invalid="true"` 並關聯到錯誤訊息「這一欄的格式不正確」；停用樣本為原生停用。每個區塊是以區塊標題命名的 `section`。

來源：frontend-agent-rules F9；畫面 artifact 第 4 版 Gallery.dc.html §Input。

#### Scenario: 驗證錯誤樣本關聯錯誤訊息

- **WHEN** 渲染元件展示頁的 Input 區塊
- **THEN** 驗證錯誤欄位的 `aria-invalid` 為 `true`，其無障礙描述為「這一欄的格式不正確」
- **AND** 停用欄位無法輸入

### Requirement: 展示樣本不含測試集答案

元件展示頁的樣本資料 SHALL 是固定的示意文字；頁面 MUST NOT 對後端發出任何請求，因此不含任務、資料集或標準答案。

來源：`AGENTS.md` Hard Rule 6；security-agent-rules S5；`ui-design.md` §測試集答案不外露。

#### Scenario: 展示頁不發出後端請求

- **WHEN** 開啟元件展示頁並在各區塊間切換、切換主題
- **THEN** 整個過程沒有任何對後端的請求

### Requirement: 展示頁的外觀切換沿用外觀偏好

元件展示頁的標題列 SHALL 提供與側欄同一個外觀切換控制項：一顆按鈕、同一時間只指向一個方向，點擊在淺色與深色之間切換，並寫入這台瀏覽器的外觀偏好（與側欄、登入頁讀寫同一份）。開啟展示頁時依外觀偏好呈現，重新整理後維持；離開展示頁 MUST NOT 還原外觀。健康檢查頁不提供此切換，但照外觀偏好呈現。

來源：ADR-005 D4；frontend-agent-rules F4、F9；畫面 artifact 第 4 版 Gallery.dc.html §頁首標題列；規格 07-01 §外觀切換 第 4、5 條、§已確認決議 Q21；clarification Q5。

#### Scenario: 元件展示頁切換淺色與深色

- **WHEN** 外觀偏好為淺色，開啟元件展示頁，按下外觀切換
- **THEN** `<html>` 的 `data-theme` 為 `dark`，外觀切換的可存取名稱為「切換為淺色模式」，標題列只有一個外觀切換控制項
- **AND** 這台瀏覽器的外觀偏好記為深色

#### Scenario: 重新整理後沿用外觀偏好

- **WHEN** 在元件展示頁切到深色後重新整理頁面
- **THEN** `<html>` 的 `data-theme` 為 `dark`，外觀切換的可存取名稱為「切換為淺色模式」

#### Scenario: 離開展示頁不還原外觀

- **WHEN** 在元件展示頁切到深色後，於同一個分頁導向 `/dev/health`
- **THEN** `<html>` 的 `data-theme` 為 `dark`，健康檢查頁沒有外觀切換控制項

#### Scenario: 鍵盤可以切換主題

- **WHEN** 外觀偏好為淺色，以 Tab 聚焦到外觀切換並按 Space
- **THEN** `<html>` 的 `data-theme` 為 `dark`

### Requirement: 展示頁展示無權限與找不到的樣本

元件展示頁的「無權限與找不到」區塊 SHALL 依序展示三個樣本：找不到（帶識別碼）、無權限（帶識別碼）、識別碼很長的找不到；每個樣本可被測試辨識為「元件、維度、值」，標題為二級，返回連結的標籤為「回儀表板」、去處為 `/dashboard/dashboard`。開啟展示頁 MUST NOT 把焦點移到任何樣本；樣本只用固定的示意字面與示意識別碼。

來源：denied-and-not-found clarification Q1、Q3、Q8；`ui-design.md` §元件樹 › 元件展示頁的一節「無權限與找不到」、§文案；規格 07-03 §畫面的組成、§找不到的畫面、§無權限的畫面。

#### Scenario: 區塊展示三個樣本

- **WHEN** 介面語言為 `zh-TW`，渲染元件展示頁的「無權限與找不到」區塊
- **THEN** 區塊依序有 `blocked-screen` 的 `kind` 為 `notFound`、`denied`、`longIdentifier` 三個展示項目，區塊標頭顯示「樣本 × 3」
- **AND** `notFound` 樣本的標題是「找不到這個任務」，`denied` 樣本的標題是「無權限檢視此任務」，三個樣本的標題都是二級標題

#### Scenario: 樣本的返回連結到儀表板

- **WHEN** 渲染「無權限與找不到」區塊
- **THEN** 三個樣本各恰有一個連結，可存取名稱為「回儀表板」、`href` 為 `/dashboard/dashboard`

#### Scenario: 開啟展示頁不搶焦點

- **WHEN** 開啟 `/dev/gallery`
- **THEN** 焦點不在任何樣本的標題上

#### Scenario: 長識別碼樣本不撐破版面

- **WHEN** 視窗寬度分別為 375px 與 1280px，開啟 `/dev/gallery#blocked`
- **THEN** `longIdentifier` 樣本的說明完整包含它的示意識別碼，樣本容器與「無權限與找不到」區塊的 `scrollWidth` 都不大於各自的 `clientWidth`

### Requirement: 展示頁展示追蹤碼那一行的樣本

元件展示頁 SHALL 有一個「追蹤碼」區塊（錨點 `#trace-id`），排在「無權限與找不到」與「Token 對照」之間，目錄裡也有指向它的連結。區塊依序展示五個樣本：錯誤橫幅、區塊載入失敗、區段錯誤訊息、錯誤提示、64 字元的長追蹤碼；每個樣本可被測試辨識為「元件、維度、值」。說明句與追蹤碼只用固定的示意字面與示意值；開啟展示頁 MUST NOT 把焦點移到任何樣本。

來源：規格 07-01 §已確認決議 Q26（表單錯誤、區塊載入失敗、區段錯誤訊息與錯誤提示都用同一行）；Scenario 07-01-S78「表單錯誤附上追蹤碼」、07-01-S79「區塊載入失敗附上追蹤碼」、07-01-S80「區段錯誤訊息附上追蹤碼」、07-01-S81「錯誤提示附上追蹤碼」；frontend-agent-rules F5；error-trace-id `ui-design.md` §元件樹 › 元件展示頁。

#### Scenario: 區塊展示五個追蹤碼樣本

- **WHEN** 介面語言為 `zh-TW`，渲染元件展示頁的「追蹤碼」區塊
- **THEN** 區塊依序有 `trace-id-line` 的 `context` 為 `banner`、`block`、`field`、`toast`、`longId` 五個展示項目
- **AND** `banner`、`block`、`field`、`longId` 四個樣本各有一行以「追蹤碼：」開頭的文字，與一個可存取名稱為「複製追蹤碼」的按鈕；`block` 樣本另有一個可存取名稱為「重試」的按鈕

#### Scenario: 錯誤提示樣本按下開啟鈕才出現

- **WHEN** 渲染「追蹤碼」區塊，按下 `toast` 樣本的開啟鈕
- **THEN** 畫面上出現一則 error 提示，提示內最後一列以「追蹤碼：」開頭，旁邊有可存取名稱為「複製追蹤碼」的按鈕

#### Scenario: 目錄有指向追蹤碼的錨點

- **WHEN** 開啟 `/dev/gallery#trace-id`
- **THEN** 目錄中的「追蹤碼」連結帶 `aria-current`，它排在「無權限與找不到」與「Token 對照」之間，指向的區塊是以「追蹤碼」命名的 `section`

#### Scenario: 長追蹤碼樣本不撐破版面

- **WHEN** 視窗寬度分別為 390px 與 1470px，開啟 `/dev/gallery#trace-id`
- **THEN** `longId` 樣本完整顯示 64 個字元的示意追蹤碼，樣本容器與「追蹤碼」區塊的 `scrollWidth` 都不大於各自的 `clientWidth`

#### Scenario: 開啟展示頁不搶焦點到追蹤碼樣本

- **WHEN** 開啟 `/dev/gallery#trace-id`
- **THEN** 焦點不在任何「複製追蹤碼」按鈕或「重試」按鈕上

### Requirement: 展示頁展示 Accordion、Color Dot、Tooltip 與 Textarea

元件展示頁 SHALL 為 Accordion、Color Dot、Tooltip 各有一個區塊，Textarea 的樣本放在 Input 區塊，四者都只用固定的示意文字。Accordion 的樣本是可多個同時展開的面板組，觸發鈕帶 `aria-expanded` 與 `aria-controls`；Color Dot 的顏色由呼叫端傳入；Tooltip 在觸發鈕聚焦或滑過時出現、按 `Esc` 收起；Textarea 有關聯的標籤。

來源：frontend-agent-rules F5、F6、F9；task-new-output-settings `ui-design.md` §共用層異動；`design/system/components/accordion.md`、`color-dot.md`、`tooltip.md`、`input.md`。

#### Scenario: Accordion 區塊可多個同時展開

- **WHEN** 渲染元件展示頁的 Accordion 區塊，依序點第一個與第二個面板的觸發鈕
- **THEN** 兩個面板都展開，兩個觸發鈕都帶 `aria-expanded="true"`，`aria-controls` 指向各自的內容區；再按一次第一個，只有它收合

#### Scenario: Tooltip 區塊以鍵盤開關

- **WHEN** 用 Tab 移到 Tooltip 區塊的觸發鈕，接著按 `Esc`
- **THEN** 聚焦時出現 `role="tooltip"` 的泡泡，觸發鈕以 `aria-describedby` 連到它；按 `Esc` 後泡泡消失，焦點留在觸發鈕

#### Scenario: Color Dot 與 Textarea 的樣本

- **WHEN** 渲染元件展示頁的 Color Dot 區塊與 Input 區塊
- **THEN** Color Dot 區塊有一個以示意顏色畫出的色點；Input 區塊多一個 Textarea 樣本，帶關聯的標籤，Input 區塊標頭仍顯示「狀態 × 3」
- **AND** 頁面沒有對後端發出任何請求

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
