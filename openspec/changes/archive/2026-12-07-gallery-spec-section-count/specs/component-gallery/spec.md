## MODIFIED Requirements

### Requirement: 展示頁列出每個宣告的項目

元件展示頁 SHALL 以二十一個區塊展示，區塊的名稱與順序以 `frontend/src/pages/dev-gallery/variant-catalog.ts` 的 `gallerySections` 為準，見 Scenario「新原語各有一個區塊」；原語宣告的每一個 variant、尺寸，以及 Button 的 `disabled`、`loading`、Input 的預設、驗證錯誤、停用狀態、Skeleton 的兩種動畫、Metric 的一個樣本與 Toast 的四個 variant，各在頁面上出現一次，且可被測試辨識為「元件、維度、值」。Dialog 與 Popover 區塊各有一個開啟範例的按鈕，Toast 區塊每個 variant 各有一個觸發按鈕。每個區塊標頭的計數 SHALL 由宣告的集合算出。`components/ui/` 的每一個原語都 MUST 出現在展示頁。

來源：ADR-005 D3；frontend-agent-rules F5；clarification Q9、Q19（UI-4）；畫面 artifact 第 4 版 Gallery.dc.html；login-auth-guard PL7；sidebar-nav、denied-and-not-found 的 `ui-design.md` §元件樹；denied-and-not-found clarification Q8；dashboard-shell `ui-design.md` §元件樹「原語的兩處擴充」、`design/system/components/metric.md` §結構；workspace-tabs `ui-design.md` §元件樹（新增 `popover`、`toast` 兩個原語）、`design/system/components/toast.md` §可重現樣本。

#### Scenario: 每個宣告的 variant 都在頁面上

- **WHEN** 介面語言為 `zh-TW`，渲染元件展示頁
- **THEN** Button 六個 variant、三個尺寸、`disabled` 與 `loading`，Badge 六個 variant，Alert 四個 variant，Input 三個狀態，Skeleton 的 `pulse` 與 `shimmer`，Toast 四個 variant，都各有一個可辨識的展示項目，可見文字就是值的名稱
- **AND** Button 區塊標頭顯示「variant × 6 · size × 3 · 狀態 × 2」，Badge 區塊顯示「variant × 6」，Alert 區塊顯示「variant × 4」，Input 區塊顯示「狀態 × 3」，Toast 區塊顯示「variant × 4」

#### Scenario: 新原語各有一個區塊

- **WHEN** 渲染元件展示頁
- **THEN** 頁面有 Label、Separator、Dialog、Metric、Popover、Toast 六個原語區塊，以及「無權限與找不到」區塊，區塊共二十一個，順序依序為 Button、Input、Label、Switch、Badge、Alert、Card、Metric、Separator、Dialog、Popover、Toast、Skeleton · Empty、Sheet、Content Tabs、List Toolbar、Data Table、Pagination、無權限與找不到、追蹤碼、Token 對照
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

### Requirement: 目錄依網址錨點標示目前區塊

元件展示頁的元件目錄 SHALL 是名稱為「元件目錄」的導覽地標，含二十一個指向各區塊的錨點連結，數量與順序都與展示頁的區塊相同；網址錨點對應的連結 SHALL 帶 `aria-current`，其他連結不帶。視窗寬度 767px 以下時目錄位於內容上方。

來源：frontend-agent-rules F4、F9；clarification Q19（UI-6）；畫面 artifact 第 4 版 Gallery.dc.html §元件目錄；denied-and-not-found clarification Q8（目錄多一個「無權限與找不到」錨點；原條文的「七個」在 sidebar-nav 加入三個區塊後未同步，一併更正）；dashboard-shell `ui-design.md` §元件樹（多一個 Metric 錨點）；workspace-tabs `ui-design.md` §元件樹（多 Popover、Toast 兩個錨點）；區塊數與順序以程式的 `gallerySections` 為準，`gallery-nav.test.tsx` 與 `e2e/system-health/dev-gallery.spec.ts` 都斷言連結數為二十一。

#### Scenario: 開啟帶錨點的網址時目錄標示該區塊

- **WHEN** 開啟 `/dev/gallery#badge`
- **THEN** 目錄中的「Badge」連結帶 `aria-current`，其餘二十個連結不帶

#### Scenario: 目錄有指向無權限與找不到的錨點

- **WHEN** 開啟 `/dev/gallery#blocked`
- **THEN** 目錄共有二十一個連結，「無權限與找不到」連結帶 `aria-current`，它指向的區塊是以「無權限與找不到」命名的 `section`

#### Scenario: 目錄有指向 Metric 的錨點

- **WHEN** 開啟 `/dev/gallery#metric`
- **THEN** 目錄中的「Metric」連結帶 `aria-current`，它排在「Card」與「Separator」之間，指向的區塊是以「Metric」命名的 `section`

#### Scenario: 目錄有指向 Popover 與 Toast 的錨點

- **WHEN** 分別開啟 `/dev/gallery#popover` 與 `/dev/gallery#toast`
- **THEN** 目錄中的「Popover」與「Toast」連結各自帶 `aria-current`，兩者依序排在「Dialog」與「Skeleton · Empty」之間，指向的區塊分別是以「Popover」「Toast」命名的 `section`

#### Scenario: 窄視窗時目錄在內容上方

- **WHEN** 視窗寬度為 767px，開啟元件展示頁
- **THEN** 元件目錄位於頁面標題「元件展示」的上方
