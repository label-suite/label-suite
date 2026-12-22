# Design

## Context

前端外觀修正，沒有後端、API、資料或常駐文件異動（`system-design.md`、`api-contract.md`）。目標值、例外與元件位置都在 `ui-design.md`，這裡只寫做法與取捨。相關的現況：

- 新增任務第二步與任務詳情的標記設定用同一組 `LabelSettingsPanel`、`LabelPreviewPanel`，改元件就兩頁生效。
- 預覽各部分的間距都是同一個 `gap-(--space-sm)`，原型是標題 6px、區塊 12px 兩級。
- `RelationSteps` 用預設變體，底色是 `--color-primary-strong`；原型是 `--color-primary`。
- `prototype-headings-dialog` 先合併，它改了元件展示頁的 Dialog 一節、`completeness.test.tsx` 與主規格 `component-gallery` 的兩條條文，並加了靜態檢查 `frontend/src/styles/shared-look.test.ts`。

## Goals / Non-Goals

**Goals:**

- 計算後的樣式等於 `ui-design.md` 的目標值，兩頁、兩種寬度、兩種主題都成立。
- 按鈕的外觀只寫在 `button.tsx`，使用處只選變體與尺寸。

**Non-Goals:**

- 「無法判定」的排法、標記的長文字、清單的最高高度。
- `design/system/components/button.md`（#1201）、design token、`segment-block.tsx` 的項目名稱。

## Decisions

### D1. 四個變體加一個尺寸

依據：`ui-design.md` §`Button` 新增的變體與尺寸。

- 移除鈕要兩個變體：原型一種沒有框，一種有框而且滑過時框也變紅。替代方案「合成一種」否決：不是無框的鈕多出紅框，就是使用處要自己蓋顏色。
- 步驟鈕不改 `default`：它的底色是 `--color-primary-strong`，全站主要按鈕都在用。
- 替代方案「在使用處用 `className` 覆寫」否決：違反 F5，而且步驟鈕有五顆、移除鈕在五個檔案。
- 停用樣式寫在 `primary-solid` 自己的 `disabled:`、`aria-disabled:` 類別，蓋過 `Button` 共用的停用底色；其他變體的停用樣式不變。四個新變體停用時滑過不變色：`disabled` 本來就收不到滑鼠，`aria-disabled` 收得到，要另寫類別。既有變體不在這次的範圍。
- 使用處原本的 `text-muted-foreground` 拿掉，由 `ghost-error` 帶；留著會蓋掉滑過的紅字。
- 新值接在兩個陣列的最後，既有的順序斷言只多尾端。`border-[1.5px]` 在 `PX_EXCEPTIONS` 已登記，只補理由。

### D2. 標題不做共用元件，也不用 `heading-card`

依據：`ui-design.md` §元件樹。原型的這些標題都是無襯線，`heading-card` 是襯線。它們散在九個檔案，各有自己的層級、`id` 與 `data-testid`，共用的只有四個類別；做成元件要把這些都轉一次。一致性由 E2E 對每一種預覽量同一組值來擋。

### D3. 兩級間距用外層分組

依據：`ui-design.md` §間距。標題與它的內容放在一個 6px 的群組，群組之間 12px。替代方案「每個元素各寫外距」否決：清單沒有標記時整塊不畫，外距會留下空白。分組只是多一層容器，標題、清單與 chip 的順序、`data-testid` 與 `aria-*` 不變。

已標記清單沒有標記時照舊回傳空的，群組不得留下高度。

### D4. 圓點、輸入框與作答框只在使用處調整

依據：`ui-design.md` §內容框、維度與自由文字。`ColorDot`、`Input`、`Textarea` 的其他使用處沒有要改，原型的差異只出現在預覽。這幾處傳的是尺寸與內距，不是按鈕，不受 F5 的限制。數值的箭頭是裝飾，用偽元素畫，不進無障礙樹。

目前數值的水平位置依圓鈕寬度換算，拉到兩端才對得準；圓鈕寬度是瀏覽器的 16px，E2E 直接量兩者的中心，瀏覽器改了就會失敗。

### D5. 接在 `prototype-headings-dialog` 之後

依據：`clarification.md` Q4。兩個變更都修改 `component-gallery` 的同兩條條文，歸檔時後面的會整條取代前面的，所以本變更的條文以它的 delta 為底稿，Dialog 的尺寸與樣本都在裡面。實作前先把它的內容合進本分支；它在審查中若再改這兩條，要同步過來再歸檔。

### D6. 三層驗證各管什麼

- **元件測試**：變體與尺寸的宣告、class、停用與滑過的 class、使用處選了哪個變體。
- **E2E**：目標值加在 `e2e/shared/label-preview-styles.ts` 一處，兩頁各呼叫。腳本量不到的都在這裡：間距、行高、盒高、滑過、聚焦、背景參考、附件與資料集檔案的按鈕。有那個部分的每一種輸出類型都量。
- **比對腳本**：`style-map.json` 的 10 個視圖、50 個元素，結束碼要是 0。它只涵蓋任務詳情，新增任務要先上傳檔案，由 E2E 量。

「預覽資料集」的字色與背景參考下面的間距只讀過原型的程式。實作前先在瀏覽器量原型（`tasks.md` 0.1），值和 `ui-design.md` 不同就停下來回報，不自己改目標。

## Risks / Trade-offs

- **兩個變更的條文互相覆蓋** → D5；`tasks.md` 最後一組有逐條比對的指令。
- **多一層容器讓既有的結構斷言失敗** → 已搜尋 `preview/` 的測試，斷言父層的只有 `label-preview-panel.test.tsx`（面板的直接子元素）與 `relation-preview.test.tsx`，都列在 `tasks.md`。
- **淺色的步驟鈕對比 4.47** → 登記為 `ui-design.md` E5：`brand.md` 明文接受的一組，也是原型的樣子；滑過時升到 6.29。
- **`Textarea`、`Input` 的類別被共用元件的蓋掉** → 計算樣式由 E2E 量，不只看 class。
- **預覽變高** → 間距變大，清單仍最高 160px；390 寬由 E2E 確認沒有橫向捲動。
- **W1 到 W12 之後可能被改判** → 每一項都在一個變體或一個檔案裡，改判時不動其他地方。

## Migration Plan

沒有資料或設定的遷移。部署後生效，還原 PR 就回到現狀；新的變體與尺寸沒有其他使用者。合併後 #1201 更新 `button.md`。
