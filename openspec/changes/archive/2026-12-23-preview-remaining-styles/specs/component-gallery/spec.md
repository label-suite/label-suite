# Spec Delta

## MODIFIED Requirements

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

元件展示頁 SHALL 以二十七個區塊展示，區塊的名稱與順序以 `frontend/src/pages/dev-gallery/variant-catalog.ts` 的 `gallerySections` 為準，見 Scenario「新原語各有一個區塊」；原語宣告的每一個 variant、尺寸，以及 Button 的 `disabled`、`loading`、Input 的預設、驗證錯誤、停用狀態、Skeleton 的兩種動畫、Empty 的面板、精簡與表格儲存格三個樣本、Metric 的一個樣本、Content Tabs 的連結型與按鈕型、Toast 的四個 variant、Chip 的兩種選擇方式、Progress 的一個樣本，以及 Accordion、Color Dot、Tooltip、Textarea、Breadcrumb 各一個樣本、Content Tabs 的方向鍵巡覽樣本，各在頁面上出現一次，且可被測試辨識為「元件、維度、值」。Dialog 區塊每個尺寸與有分隔線的按鈕列各有一個開啟範例的按鈕，Popover 區塊有一個，Toast 區塊每個 variant 各有一個觸發按鈕。每個區塊標頭的計數 SHALL 由宣告的集合算出。`components/ui/` 的每一個原語都 MUST 出現在展示頁。

來源：ADR-005 D3；frontend-agent-rules F5；clarification Q9、Q19（UI-4）；畫面 artifact 第 4 版 Gallery.dc.html；login-auth-guard PL7；sidebar-nav、denied-and-not-found 的 `ui-design.md` §元件樹；denied-and-not-found clarification Q8；dashboard-shell `ui-design.md` §元件樹「原語的兩處擴充」、`design/system/components/metric.md` §結構；workspace-tabs `ui-design.md` §元件樹（新增 `popover`、`toast` 兩個原語）、`design/system/components/toast.md` §可重現樣本；role-settings `ui-design.md` §元件樹（`content-tabs` 加按鈕型，#729）；task-list `ui-design.md` §共用層異動（Badge 加 `official`、Empty 加表格儲存格尺寸，`design/system/components/empty-state.md` 的 `.empty-state-cell`）；task-new-basics `ui-design.md` §共用層異動（新增 `chip`、`progress` 兩個原語，`design/system/components/chip.md`、`progress-bar.md`）；task-new-output-settings `ui-design.md` §共用層異動（新增 `accordion`、`color-dot`、`tooltip`、`textarea` 四個原語，`design/system/components/accordion.md`、`color-dot.md`、`tooltip.md`、`input.md` 的 `.input-textarea`）；issue #1162（Button 計數與實際宣告一致：十二個 variant、五個尺寸）；task-detail-overview `ui-design.md` §元件樹（新增 `breadcrumb` 原語、`content-tabs` 加方向鍵巡覽，`design/system/components/breadcrumb.md`、`content-tabs.md`）；issue #1185（Dialog 的尺寸與有分隔線的按鈕列）；issue #1177（Button 十六個 variant、六個尺寸）。

#### Scenario: 每個宣告的 variant 都在頁面上

- **WHEN** 介面語言為 `zh-TW`，渲染元件展示頁
- **THEN** Button 十六個 variant、六個尺寸、`disabled` 與 `loading`，Badge 七個 variant，Alert 四個 variant，Input 三個狀態，Skeleton 的 `pulse` 與 `shimmer`，Toast 四個 variant，都各有一個可辨識的展示項目，可見文字就是值的名稱
- **AND** Button 區塊標頭顯示「variant × 16 · size × 6 · 狀態 × 2」，Badge 區塊顯示「variant × 7」，Alert 區塊顯示「variant × 4」，Input 區塊顯示「狀態 × 3」，Toast 區塊顯示「variant × 4」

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
