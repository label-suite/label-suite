# Spec Delta

## MODIFIED Requirements

### Requirement: 展示頁列出每個宣告的項目

元件展示頁 SHALL 以二十六個區塊展示，區塊的名稱與順序以 `frontend/src/pages/dev-gallery/variant-catalog.ts` 的 `gallerySections` 為準，見 Scenario「新原語各有一個區塊」；原語宣告的每一個 variant、尺寸，以及 Button 的 `disabled`、`loading`、Input 的預設、驗證錯誤、停用狀態、Skeleton 的兩種動畫、Empty 的面板、精簡與表格儲存格三個樣本、Metric 的一個樣本、Content Tabs 的連結型與按鈕型、Toast 的四個 variant、Chip 的兩種選擇方式、Progress 的一個樣本，以及 Accordion、Color Dot、Tooltip、Textarea 各一個樣本，各在頁面上出現一次，且可被測試辨識為「元件、維度、值」。Dialog 與 Popover 區塊各有一個開啟範例的按鈕，Toast 區塊每個 variant 各有一個觸發按鈕。每個區塊標頭的計數 SHALL 由宣告的集合算出。`components/ui/` 的每一個原語都 MUST 出現在展示頁。

來源：ADR-005 D3；frontend-agent-rules F5；clarification Q9、Q19（UI-4）；畫面 artifact 第 4 版 Gallery.dc.html；login-auth-guard PL7；sidebar-nav、denied-and-not-found 的 `ui-design.md` §元件樹；denied-and-not-found clarification Q8；dashboard-shell `ui-design.md` §元件樹「原語的兩處擴充」、`design/system/components/metric.md` §結構；workspace-tabs `ui-design.md` §元件樹（新增 `popover`、`toast` 兩個原語）、`design/system/components/toast.md` §可重現樣本；role-settings `ui-design.md` §元件樹（`content-tabs` 加按鈕型，#729）；task-list `ui-design.md` §共用層異動（Badge 加 `official`、Empty 加表格儲存格尺寸，`design/system/components/empty-state.md` 的 `.empty-state-cell`）；task-new-basics `ui-design.md` §共用層異動（新增 `chip`、`progress` 兩個原語，`design/system/components/chip.md`、`progress-bar.md`）；task-new-output-settings `ui-design.md` §共用層異動（新增 `accordion`、`color-dot`、`tooltip`、`textarea` 四個原語，`design/system/components/accordion.md`、`color-dot.md`、`tooltip.md`、`input.md` 的 `.input-textarea`）。

#### Scenario: 每個宣告的 variant 都在頁面上

- **WHEN** 介面語言為 `zh-TW`，渲染元件展示頁
- **THEN** Button 六個 variant、三個尺寸、`disabled` 與 `loading`，Badge 七個 variant，Alert 四個 variant，Input 三個狀態，Skeleton 的 `pulse` 與 `shimmer`，Toast 四個 variant，都各有一個可辨識的展示項目，可見文字就是值的名稱
- **AND** Button 區塊標頭顯示「variant × 6 · size × 3 · 狀態 × 2」，Badge 區塊顯示「variant × 7」，Alert 區塊顯示「variant × 4」，Input 區塊顯示「狀態 × 3」，Toast 區塊顯示「variant × 4」

#### Scenario: 新原語各有一個區塊

- **WHEN** 渲染元件展示頁
- **THEN** 頁面有 Label、Separator、Dialog、Metric、Popover、Toast、Chip、Progress、Color Dot、Accordion、Tooltip 十一個原語區塊，以及「無權限與找不到」區塊，區塊共二十六個，順序依序為 Button、Input、Label、Switch、Badge、Chip、Color Dot、Alert、Card、Metric、Separator、Accordion、Dialog、Popover、Toast、Tooltip、Skeleton · Empty、Progress、Sheet、Content Tabs、List Toolbar、Data Table、Pagination、無權限與找不到、追蹤碼、Token 對照
- **AND** 按下 Dialog 區塊的開啟按鈕後出現一個對話框，按 `Esc` 關閉後焦點回到該按鈕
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

### Requirement: 目錄依網址錨點標示目前區塊

元件展示頁的元件目錄 SHALL 是名稱為「元件目錄」的導覽地標，含二十六個指向各區塊的錨點連結，與 `gallerySections` 的區塊數量及順序相同；網址錨點對應的連結 SHALL 帶 `aria-current`，其他連結不帶。視窗寬度 767px 以下時目錄位於內容上方。

來源：frontend-agent-rules F4、F9；clarification Q19（UI-6）；畫面 artifact 第 4 版 Gallery.dc.html §元件目錄；denied-and-not-found clarification Q8（目錄多一個「無權限與找不到」錨點；原條文的「七個」在 sidebar-nav 加入三個區塊後未同步，一併更正）；dashboard-shell `ui-design.md` §元件樹（多一個 Metric 錨點）；workspace-tabs `ui-design.md` §元件樹（多 Popover、Toast 兩個錨點）；task-new-basics `ui-design.md` §共用層異動（多 Chip、Progress 兩個錨點）；task-new-output-settings `ui-design.md` §共用層異動（多 Color Dot、Accordion、Tooltip 三個錨點）。

#### Scenario: 開啟帶錨點的網址時目錄標示該區塊

- **WHEN** 開啟 `/dev/gallery#badge`
- **THEN** 目錄中的「Badge」連結帶 `aria-current`，其餘二十五個連結不帶

#### Scenario: 目錄有指向無權限與找不到的錨點

- **WHEN** 開啟 `/dev/gallery#blocked`
- **THEN** 目錄共有二十六個連結，「無權限與找不到」連結帶 `aria-current`，它指向的區塊是以「無權限與找不到」命名的 `section`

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
- **THEN** 目錄中的「Color Dot」「Accordion」「Tooltip」連結各自帶 `aria-current`，其餘二十五個連結不帶；「Color Dot」緊接在「Chip」之後，「Accordion」緊接在「Separator」之後，「Tooltip」緊接在「Toast」之後，指向的區塊分別是以「Color Dot」「Accordion」「Tooltip」命名的 `section`

## ADDED Requirements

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
