# UI Design

做出每張列表共用的篩選按鈕、可排序的表頭與手機的排序按鈕，只放上元件展示頁，**不套用到任何列表**。來源：規格 03-01 §篩選按鈕、§表頭排序；規格 03-03 §工時紀錄 第 17～23 條。

## 頁面與路由

| 路由           | 頁面             | 對應的規格                            | 需要的角色             |
| :------------- | :--------------- | :------------------------------------ | :--------------------- |
| `/dev/gallery` | `DevGalleryPage` | 規格 03-01 §篩選按鈕、§表頭排序的元件 | 只在開發模式，不必登入 |

原型：`design/prototype/pages/shared/list-controls.js`、`.css`；`design/prototype/components-showcase.html` 的 List Filter 與 Sortable Table Head；整列工具列看 `pages/task-management/task-list.html`。

**現有的列表一律不變**：`NativeSelect`、`ListToolbar`、`DataTable`、`Popover` 的預設外觀與行為照舊，新的樣子都要另外選用。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`，本份只列異動，由實作時一併改

| 節       | 異動                   | 摘要                                               |
| :------- | :--------------------- | :------------------------------------------------- |
| 前端骨架 | §目錄 的 `components/` | 加 `list-controls/`；`lib/` 加排序值的共用讀寫     |
| 前端骨架 | §元件展示頁            | 加兩節（篩選按鈕、可排序的表頭），工具列多兩個樣本 |
| 決策紀錄 | 加一列                 | 來源 #1369、`openspec/changes/list-controls/`      |

另外要改 `design/system/components/list-toolbar.md` 與 `data-table.md`：寫上篩選與排序在 `frontend/src/components/list-controls/`。

## 元件樹

路徑都在 `frontend/src/` 之下。

```text
components/list-controls/            共用，自己帶中英文的字（新的 i18n 命名空間 listControls）
├─ SingleFilter      list-toolbar.md：新建，放 components/list-controls/single-filter.tsx
├─ PeopleFilter      list-toolbar.md：新建，放 components/list-controls/people-filter.tsx
├─ DateRangeFilter   list-toolbar.md：新建，放 components/list-controls/date-range-filter.tsx
├─ ListSorting       data-table.md：新建，放 components/list-controls/list-sorting.tsx
│  ├─ SortableHead   data-table.md：新建，放 components/list-controls/sortable-head.tsx
│  └─ SortMenu       list-toolbar.md：新建，放 components/list-controls/sort-menu.tsx
└─ 內部共用，不給列表用
   ├─ FilterTrigger  list-toolbar.md：新建，放 components/list-controls/filter-trigger.tsx（按鈕、×）
   ├─ FilterPanel    list-toolbar.md：新建，放 components/list-controls/filter-panel.tsx（包住 components/ui/popover.tsx）
   ├─ OptionPanel    list-toolbar.md：新建，放 components/list-controls/option-panel.tsx（單選、多選、排序的選項）
   └─ MonthPanel     list-toolbar.md：新建，放 components/list-controls/month-panel.tsx（月曆）

components/ui/list-toolbar.tsx       沿用，加選用的排列與 ListToolbarClear
components/ui/data-table.tsx         沿用，DataTable 加選用的 sortable
components/ui/popover.tsx            沿用，不改
lib/list-sort.ts                     新建：排序值的型別與網址讀寫
lib/date.ts                          沿用，加日曆日的加減、月份的天數與裝置的今天
```

`PeopleFilter` 與 `DateRangeFilter` 目前只有任務詳情會用，仍放共用：和單選是同一顆按鈕、同一個面板。理由要寫進 `design.md`（F5 的例外）。

### 列表要給什麼

| 元件              | 給的東西                                                                                                  | 元件自己做                                               |
| :---------------- | :-------------------------------------------------------------------------------------------------------- | :------------------------------------------------------- |
| `SingleFilter`    | `label` 欄位名稱、`options`（值與字，照順序）、`value`（沒選是 `null`）、`onChange`                       | 按鈕上的字、×（通知 `null`）、選單、鍵盤與焦點           |
| `PeopleFilter`    | 同上，`value` 是一組值                                                                                    | 「等 N 人」、勾選；通知的值照選項的順序，× 通知空的一組  |
| `DateRangeFilter` | `label`、`value`（`from`、`to`，`YYYY-MM-DD` 或 `null`）、`onChange`、`today`（可省略，沒給用裝置的今天） | 月曆、先後對調、單邊區間的字、提示                       |
| `ListSorting`     | `columns`（每欄的鍵、名稱、值的種類）、`sort`（目前的欄與方向）、`onSort`；包住工具列與表格               | 第一次點與反轉的方向、播報；裡面的表頭與手機按鈕都從它拿 |
| `SortableHead`    | `column` 欄的鍵                                                                                           | 名稱、箭頭、滑鼠停留的字、`aria-sort`                    |
| `SortMenu`        | 無                                                                                                        | 選項、目前的字；只在 768 以下出現                        |

- 元件都**不存值、不讀寫網址、不排資料、不回到第 1 頁**。只有「面板開著」與「日期點了一半」存在元件裡
- 不能排序的欄照舊用 `DataTableHead`。同一頁兩張表各包一個 `ListSorting`，互不影響
- 值的種類有八種：`date`、`name`、`text`、`number`、`rate`、`duration`、`id`、`severity`
- `onChange`、`onSort` 只在值真的變了才呼叫
- 一張列表換上新的樣子：工具列選 `filters`、`DataTable` 加 `sortable`、可排序的欄換成 `SortableHead`、整塊包進 `ListSorting`

**排序值（`lib/list-sort.ts`）**：網址寫成 `<欄>.asc` 或 `<欄>.desc`，以最後一個點分開。讀的時候只認列表給的欄與這兩個方向，其他當作沒有，用預設；寫的時候，和預設相同就回「不寫」。參數名稱與前綴由列表決定。

### 現有元件加的選用項

| 元件                      | 加什麼                                                                                                                                                                                           |
| :------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ListToolbar` 的 `layout` | 不給：照舊。`filters`：篩選在左、搜尋框與主要按鈕在右；裡面的 `ListToolbarSearch` 與 `Button` 自動變成 36px（手機 44px），不必各自加樣式。`sort-only`：只在 768 以下出現的一列，給只有排序的清單 |
| `ListToolbarClear`        | 「清除篩選」的外觀。何時出現、清什麼、焦點到搜尋框由列表做；字由列表給                                                                                                                           |
| `DataTable` 的 `sortable` | 不給：照舊。給了：整排表頭（包含不能排序的）變成 13px、高 42px、不轉大寫、不加字距                                                                                                               |

## 資料來源

| 區塊         | operationId  | 快取鍵／失效時機 |
| :----------- | :----------- | :--------------- |
| 全部的元件   | 無，不取資料 | 無               |
| 展示頁的樣本 | 無，固定文字 | 無               |

## 面板和現有的 popover 有什麼不同

差異全部由 `FilterPanel` 傳進去，`popover.tsx` 的預設不改，工作頁籤與作答的選項面板不受影響。

| 項目            | popover 的預設                 | 篩選面板                                                                                                                                                              |
| :-------------- | :----------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 念成什麼        | 對話框，按鈕也說「對話框」     | 單選與排序是 `listbox`；多選是 `group`，按鈕不說展開後是什麼；日期維持對話框。名稱都是欄位名稱，排序是「排序」                                                        |
| 打開時的焦點    | 第一個可以按的                 | 照下面的鍵盤表                                                                                                                                                        |
| `Tab`           | 在面板裡循環                   | 選單：先把焦點放回按鈕、收合，再讓瀏覽器照 `Tab` 的方向走。日期：面板裡照走，從最後一個離開時先到整個篩選的最後一顆（有值是 ×），從第一個往回時先到按鈕，再做同一件事 |
| 用 `Tab` 收合後 | 焦點回到按鈕                   | 不再搶回按鈕，否則焦點離不開                                                                                                                                          |
| 點別處收合      | 焦點不動                       | 相同                                                                                                                                                                  |
| 位置            | 置中、下方放不下就翻到上方     | 對齊按鈕左緣、離按鈕 6px、**一律在下方**；右邊放不下就往左移，離視窗邊 16px                                                                                           |
| 大小            | 寬 288px                       | 單選與多選依內容，至少 200px；日期 292px；最寬是視窗減 32px，最高 380px，超過就在裡面捲                                                                               |
| 外觀            | 12px 圓角、16px 內距、卡片陰影 | 8px 圓角、6px 內距（日期 12px）、`--shadow-lg`                                                                                                                        |

「一律在下方」不能關掉自動避讓（那樣也不會往左移）；把上方的避讓距離設得比視窗高，它就不會翻上去。`Tab` 收合時要先同步移動焦點，再擋掉關閉時的自動還焦點。

## 畫面狀態

元件不取資料，loading 與 error 由列表處理。

| 狀態                    | 呈現                                                                                                                                           |
| :---------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------- |
| 未選                    | 欄位名稱與向下箭頭                                                                                                                             |
| 滑過或展開              | 外框與字變深                                                                                                                                   |
| 鍵盤焦點                | 主色外框加 3px 光暈                                                                                                                            |
| 已選                    | 選到的值，主色外框與淺底，右邊接一顆 ×                                                                                                         |
| loading（選項還沒回來） | 選項是空的，按鈕是停用的外觀，按了不展開，但仍可聚焦。已有值時保持已選的外觀，× 照樣能按                                                       |
| 找不到這個值的選項      | 已選的外觀與 ×，暫時寫欄位名稱，念的也是欄位名稱；選項回來就換成值。打開時焦點在第一個選項。多選只要有認得的，就寫第一個認得的，N 算全部選到的 |
| error                   | 列表的事；元件沒有錯誤外觀                                                                                                                     |
| empty                   | 選項是空的，見 loading                                                                                                                         |
| 無權限（403）           | 列表的事；使用者不能用的篩選或排序，列表就不給                                                                                                 |
| 欄位被遮蔽              | 無。列表不得把遮蔽的內容放進選項                                                                                                               |

表頭：沒在用的欄是上下箭頭；目前的欄是主色字與方向箭頭；不能排序的只有字。

## 鍵盤與焦點

| 操作                 | 單選與手機排序                           | 多選                                   | 日期區間                                                                                       |
| :------------------- | :--------------------------------------- | :------------------------------------- | :--------------------------------------------------------------------------------------------- |
| `Enter`、空白鍵打開  | 焦點在已選的，沒有就第一個               | 同左                                   | 焦點在起日，沒有就訖日，再沒有就今天；月份跟著它                                               |
| 上下鍵               | 移動，頭尾相接                           | 同左                                   | 上下一週、左右一天，跨月自動換月                                                               |
| `Enter`、空白鍵選取  | 套用、收合、焦點回按鈕；點已選的只收合   | 勾選或取消，立刻套用，不收合，焦點不動 | 第一次記住一端；第二次套用、收合、焦點回按鈕。先點較晚的自動對調                               |
| `Esc`                | 收合、不變，焦點回按鈕                   | 收合，勾過的留著，焦點回按鈕           | 收合，丟掉點了一半的，焦點回按鈕                                                               |
| `Tab`                | 收合，走到按鈕的下一個；`Shift` 是上一個 | 同左                                   | 上個月、下個月、日期之間走；離開就收合、丟掉點了一半的，往下到整個篩選的後面（× 排在面板前面） |
| 點別處、再點一次按鈕 | 收合、不變                               | 收合                                   | 收合，丟掉點了一半的                                                                           |
| ×                    | 面板開著就先收合，清掉，焦點回按鈕       | 清掉全部，焦點回按鈕                   | 清掉兩端，焦點回按鈕                                                                           |

- 面板裡的選項只佔一個 `Tab` 位置，日期也是
- 換月的按鈕把日期移到上個或下個月的同一天，沒有那一天就到月底；焦點留在換月的按鈕
- 點了第一天之後，滑鼠或方向鍵經過的範圍先畫出來；只有真的點過的那一天說「已按下」
- 按表頭換排序，焦點留在表頭；用手機的選單換，焦點回排序按鈕。前提是列表換資料時不把表頭與工具列換掉
- 多選開著時，選項更新後聚焦的那一個不見了，焦點到第一個選項

## 畫面上的字

都由元件給，列表只給欄位名稱與選項。

| 位置                       | 中文                                   | English                                   |
| :------------------------- | :------------------------------------- | :---------------------------------------- |
| 按鈕念的名稱，未選／已選   | 〈欄位〉／〈欄位〉：〈值〉             | 〈欄位〉／〈欄位〉: 〈值〉                |
| ×                          | 清除〈欄位〉篩選                       | Clear 〈欄位〉 filter                     |
| 多選，兩個以上             | 〈第一個值〉 等 {N} 人（N 是總數）     | 〈第一個值〉 and {N} more（N 是其餘幾個） |
| 日期，兩端                 | 2026-12-07 ～ 2026-12-16               | 2026-12-07 to 2026-12-16                  |
| 日期，只有起日／只有訖日   | 2026-12-07 ～ 不限／不限 ～ 2026-12-16 | From 2026-12-07／Until 2026-12-16         |
| 月曆下方，第一次／第二次   | 點選開始日期／再點結束日期             | Pick a start date／Now pick an end date   |
| 換月                       | 上個月／下個月                         | Previous month／Next month                |
| 月份；星期                 | 2026 年 12 月；日 一 二 三 四 五 六    | December 2026；Su Mo Tu We Th Fr Sa       |
| 日期念的名稱               | 2026-12-07                             | 2026-12-07                                |
| 手機排序按鈕與選項         | 〈欄位〉：〈方向〉                     | 〈欄位〉: 〈方向〉                        |
| 手機排序按鈕念的名稱；選單 | 排序，〈欄位〉：〈方向〉；排序         | Sort, 〈欄位〉: 〈方向〉；Sort            |
| 滑鼠停在表頭               | 沒在用：點選排序；在用：〈方向〉       | Click to sort；〈方向〉                   |
| 換排序的播報               | 已依〈欄位〉排序：〈方向〉             | Sorted by 〈欄位〉: 〈方向〉              |

| 值的種類   | 由小到大／由大到小（中文） | English                                  |
| :--------- | :------------------------- | :--------------------------------------- |
| `date`     | 舊到新／新到舊             | oldest first／newest first               |
| `name`     | 筆劃少到多／筆劃多到少     | fewest strokes first／most strokes first |
| `text`     | A 到 Z／Z 到 A             | A to Z／Z to A                           |
| `number`   | 少到多／多到少             | low to high／high to low                 |
| `rate`     | 低到高／高到低             | low to high／high to low                 |
| `duration` | 短到長／長到短             | shortest first／longest first            |
| `id`       | 小到大／大到小             | low to high／high to low                 |
| `severity` | 輕到重／重到輕             | least severe first／most severe first    |

- 中文句子裡，欄位名稱開頭或結尾是英數時，和中文之間留一格：「已依樣本 ID 排序」「清除 IAA 狀態篩選」
- `date` 第一次點是由大到小，手機選單也先列它；其他先由小到大
- 播報只在使用者換排序時說。剛載入、重新整理不說；切換語言時清掉上一句，不重說
- 月份標題換月時會念出來；月曆下方的提示變了也會念。星期那一列不念

## 展示頁的樣本

| 節                   | 樣本                                                                                                                                                                                                                  |
| :------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list-filter`（新）  | `unset`、`set`、`missing`（找不到選項）、`disabled`（選項是空的）、`people`（選了前兩位，共三位）、`dateRange`（2026-12-07 到 2026-12-16，今天給 2026-12-20）。每一個都能操作；滑過、展開與焦點用操作看，不做假的樣子 |
| `sort-head`（新）    | `table`：任務名稱、狀態、更新時間三欄，依更新時間新到舊；狀態不能排序。資料列固定，不真的重排                                                                                                                         |
| `list-toolbar`（加） | `withFilters`：狀態已選、排序按鈕、清除篩選、搜尋框、主要按鈕；`sortOnly`：只有手機的排序按鈕，樣本旁寫明只在 768 以下出現。原有的 `filters` 不變                                                                     |

`list-filter` 的單選用三個選項：草稿、試標中、等待 IAA 確認；`set` 選「試標中」。

## 版面與控制項對照

斷點是共用的 768。原型視圖的 showcase 是 `components-showcase#state-default`；task-list 是 `pages/task-management/task-list.html?status=draft`。

| 區塊       | 視窗寬度            | 原型視圖             | 畫面狀態         | 可驗證的預期                                                                                                                                 | 原型數值                                                                                                                                                                                                                                                                                                                                                  | 例外     |
| :--------- | :------------------ | :------------------- | :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------- |
| 篩選按鈕   | 桌面 1470           | showcase List Filter | 未選、已選、停用 | 1. 高 36px，字與箭頭同一行<br>2. 已選時 × 緊接右邊，寬 30px，兩顆合成一個外框<br>3. 滑過 × 變成主色實底<br>4. 名稱太長時以省略號截斷，不換行 | `.filter-btn`：圓角 `--radius-md`、字級 `--text-caption`、字重 400、框 1px `--color-border-control`、內距 0 10px 0 12px、底 `--color-white`、字 `--color-ink-muted`。已選：框 `--color-primary`、右框 `--color-primary-border`、底 `--color-primary-soft-bg`、字 `--color-primary-strong`、字重 500。停用：框 `--color-border`、底 `--color-border-muted` | 無       |
| 篩選按鈕   | 手機 390            | task-list            | 已選             | 1. 高 44px，× 寬 40px<br>2. 頁面沒有橫向捲動                                                                                                 | 同上；× 裡沒有字，字級 16px（`--text-body`）                                                                                                                                                                                                                                                                                                              | 無       |
| 單選面板   | 桌面 1470           | showcase、task-list  | 展開             | 1. 在按鈕正下方、左緣對齊<br>2. 打勾在右邊，只有選到的有<br>3. 聚焦的那一個是淺色底<br>4. 沒有「全部」                                       | `.filter-panel`：圓角 `--radius-md`、框 1px `--color-border`、內距 6px、底 `--color-white`。`.filter-option`：圓角 `--radius-sm`、內距 6px 10px、字 `--color-ink`；選到的 `--color-primary-strong`、字重 500                                                                                                                                              | 無       |
| 多選面板   | 桌面 1470           | showcase             | 展開，選了兩位   | 1. 每個選項前有 18px 的勾選框<br>2. 勾了是主色實底加白勾（深色是深勾）<br>3. 點了不收合                                                      | `.filter-check`：圓角 4px（`--radius-sm`）、框 1px `--color-border-control`；勾了框與底 `--color-primary`、勾 `--color-on-cta`                                                                                                                                                                                                                            | 無       |
| 日期面板   | 桌面 1470           | showcase             | 展開             | 1. 寬 292px，七欄對齊<br>2. 兩端是主色實底，中間是連續的淺底、沒有圓角<br>3. 今天有底線（不是兩端時）                                        | `.filter-range`：內距 12px。標題列字重 600；星期 `--text-meta`、500、`--color-ink-muted`；日期圓角 `--radius-sm`；兩端 `--color-primary` 底、`--color-on-cta` 字、600；中間 `--color-primary-soft-bg` 底、`--color-primary-strong` 字；提示 `--text-meta`、`--color-ink-muted`                                                                            | E-1、E-2 |
| 面板       | 手機 390            | task-list            | 展開             | 1. 每個選項與日期至少 44px 高<br>2. 面板離螢幕兩邊至少 16px，不產生橫向捲動                                                                  | 無                                                                                                                                                                                                                                                                                                                                                        | 無       |
| 可排序表頭 | 桌面 1470、手機 390 | showcase、task-list  | 已載入           | 1. 表頭高 42px，不轉大寫<br>2. 可排序與不能排序的文字左緣對齊<br>3. 只有一欄是主色與單向箭頭，其他是上下箭頭<br>4. 滑過按鈕有淺底            | `.sort-table th`：`--text-meta`、600、內距 4px 20px、底 `--color-slate-50`、下框 1px `--color-border`、字 `--color-ink-muted`。`.sort-btn`：圓角 `--radius-sm`、內距 6px 8px、左外距 -8px；目前的欄 `--color-primary-strong`                                                                                                                              | 無       |
| 工具列     | 桌面 1470           | task-list            | `filters` 排列   | 1. 由左到右：篩選、清除篩選、搜尋框、主要按鈕；都高 36px<br>2. 搜尋框最寬 260px，靠右<br>3. 沒有排序按鈕<br>4. `sort-only` 整列不出現        | `.clear-filters`：圓角 `--radius-md`、`--text-caption`、400、內距 0 `--space-sm`、字 `--color-primary-strong`。搜尋框：框 `--color-border-control`、內距 0 12px 0 36px                                                                                                                                                                                    | 無       |
| 工具列     | 手機 390            | task-list            | `filters` 排列   | 1. 搜尋框在最上面，佔滿一行<br>2. 篩選、排序按鈕、清除篩選接著排，放不下就換行<br>3. 主要按鈕靠右<br>4. 都高 44px                            | 搜尋框字級 `--text-body`；排序按鈕同未選的篩選按鈕                                                                                                                                                                                                                                                                                                        | 無       |

淺色與深色用同一組 token，兩種主題都由對照檔量過。主要按鈕是既有的 `Button`（原型 `.btn-primary` → `cta` 變體）；工具列只決定它的高度與左右內距 14px，它自己的樣子不在本單，所以不列進對照檔。

### selector 對照

- 對照檔：`style-map.json`，共 8 組畫面，`--prototype-only` 結束碼 0
- 前端都開 `/dev/gallery`。`data-slot` 要用這些名字：`filter-trigger`、`filter-remove`、`filter-check`、`range-head`、`range-weekday`、`range-help`、`sort-menu-trigger`、`list-toolbar-clear`；樣本用 `data-gallery-item="<節>:sample:<樣本>"`
- 展開後焦點會落在已選的第一個，所以選到的單選選項改和 task-list 打開後的樣子比，其他和 showcase 比

### 已核可例外

都不是樣式屬性，`style-map.json` 不必登記。

| 編號 | 區塊                      | 與原型的差異                                            | 依據                                              |
| :--- | :------------------------ | :------------------------------------------------------ | :------------------------------------------------ |
| E-1  | 日期面板的 `Shift`＋`Tab` | 原型往回走到 × 或按鈕時面板還開著；前端一離開面板就收合 | 規格 03-01 §篩選按鈕 第 5 條                      |
| E-2  | 日期面板的「今天」        | 原型一律用裝置的今天；前端由頁面給，沒給才用裝置的      | 規格 03-03 §工時紀錄 第 10 條（報表日期固定台北） |

### 待維護者確認

| 編號 | 區塊             | 與原型的差異                                             | 偏離原型的理由                                                  | 裁定者與日期                                         |
| :--- | :--------------- | :------------------------------------------------------- | :-------------------------------------------------------------- | :--------------------------------------------------- |
| M-1  | 找不到選項的值   | 原型畫成沒選；前端保持已選的外觀與 ×，寫欄位名稱         | 條件還在作用，畫成沒選會看不出結果為什麼變少，也沒有 × 可以清掉 | 主 session，2026-12-24（system-analysis 待決問題 2） |
| M-2  | 一個選項都還沒有 | 原型打開一個空的面板；前端的按鈕看起來不能按、也不會打開 | 空的面板沒有用處，也會讓人以為壞了                              | 主 session，2026-12-24（clarification Q2）           |

M-2 用的是原型已有的停用狀態；規格沒有寫這個情況。

## 元件與 design token

圖示（Lucide）：`ChevronDown`、`X`、`Check`、`ChevronsUpDown`、`ArrowUp`、`ArrowDown`、`ArrowUpDown`、`ChevronLeft`、`ChevronRight`，都是 14px、`aria-hidden`。

| 用途                           | token                                                                                   | 前端的語意名稱                     |
| :----------------------------- | :-------------------------------------------------------------------------------------- | :--------------------------------- |
| 按鈕外框、勾選框               | `--color-border-control`                                                                | `input`                            |
| 未選的字、提示、星期           | `--color-ink-muted`                                                                     | `muted-foreground`                 |
| 滑過或展開的框與字             | `--color-ink`                                                                           | `foreground`                       |
| 已選的框、兩端與勾選的底、焦點 | `--color-primary`                                                                       | `ring`                             |
| 實底上的字                     | `--color-on-cta`                                                                        | `primary-foreground`               |
| 已選與中間日期的底             | `--color-primary-soft-bg`                                                               | `accent`                           |
| 已選的字、目前排序的欄         | `--color-primary-strong`                                                                | `primary`                          |
| 已選按鈕的右框                 | `--color-primary-border`                                                                | `primary-border`                   |
| 停用的底、滑過日期與表頭的底   | `--color-border-muted`                                                                  | `muted`                            |
| 面板的底與框                   | `--color-white`、`--color-border`                                                       | `card`、`border`                   |
| 可排序表頭的底                 | `--color-slate-50`                                                                      | `surface-subtle`，直接加在每格表頭 |
| 圓角、陰影、層級、動態         | `--radius-md`、`--radius-sm`、`--shadow-lg`、`--z-dropdown`、`--z-raised`、`--dur-fast` | 直接引用變數                       |

- 焦點光暈是 3px、主色 45%（原型的值，不是既有元件的 50%）；選項與日期是貼著內緣的 2px 框
- 減少動態效果時，按鈕沒有過場；面板本來就沒有開合動畫
- 沒有新的 token，也不必在對照層加名稱。6px、10px、12px、14px 用 Tailwind 既有的間距刻度，和原型相同
