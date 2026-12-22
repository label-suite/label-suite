# Design

## Context

標記預覽的作答 chip、已標記清單的列與「刪除」鈕與原型不一致，對 `main` 量到 95 筆未登記差異（`ui-design.md` §量測方式）。這是前端樣式修正：`system-design.md` 與 `api-contract.md` 都無後端、API、資料或常駐文件異動，沒有 migration；元件位置、差異總表、已核可例外都在 `ui-design.md`，這裡不重抄數值。

兩頁（新增任務第二步、任務詳情標記設定）經同一個 `LabelPreviewPanel` 畫預覽，所以改元件即兩頁同時生效。現有的程式事實：

- `AnswerChip`（`preview/answer-chip.tsx`）一個元件含一般、較大（radio）與「無法判定」（bypass）三種形態，圓角是 `rounded-full`。
- `MarkedSpanList` 與 `RelationBuilder` 的「刪除」鈕都是 `Button` 的 `error-soft` 加 `xs`。
- 共用 `Button` 宣告十一個 variant、四個尺寸；`component-gallery` 的條文仍寫六個與三個（`clarification.md` P4）。
- 整合預覽由 `EntityRelationPreview` 的 `<section>` 畫，面板本身（`LabelPreviewPanel`）是所有預覽共用的外框。

## Goals / Non-Goals

**Goals:**

- 三組元件與整合預覽的白底內框，計算後樣式等於 `ui-design.md` 差異總表的目標值；例外只有已核可例外表列的那些。
- 刪除鈕放進共用 `Button`，兩個使用處不覆寫。
- 兩頁各有一則計算樣式 E2E；差異以 `scripts/compare-prototype-impl.mjs` 收尾。

**Non-Goals:**

- 行為、文案、資料、權限、端點（`api-contract.md`）。
- M5 另四顆按鈕（#1164）、三元組列其他部分（類型徽章、「類型」鈕、步驟鈕）、實體顏色。
- 規格、原型、`design/system/tokens/`；`scripts/tests` 與 CI。
- #1098 的兩段位置改版：它在本單合併後接著改同一個資料夾，須沿用這裡的樣式。

## Decisions

### D1. 刪除鈕做成 `Button` 的新變體 `error-outline` 加新尺寸 `2xs`

依據：`ui-design.md` §元件樹、§`Button` 新增的變體與尺寸；`clarification.md` 「交給後續產出」。

- 原型的刪除鈕（透明底、紅框、2px 6px 內距、1.5px 框、27px 高）與既有任何變體、尺寸都不同：`error-soft` 是淡紅底，最小的 `xs` 是 30px 高。
- **替代方案 A：改 `error-soft`。** 否決：`error-soft` 與 `.mini-btn-danger` 量測一致，且 `member-row-actions` 等其他使用處都會跟著變。
- **替代方案 B：在兩個使用處用 className 覆寫。** 否決：frontend-agent-rules F5 禁止前端自造按鈕樣式，兩處還會各自漂移。
- **替代方案 C：只加變體、沿用 `xs`。** 否決：高度與內距對不上原型（30px 對 27px）。
- 固定高度與內距要同時寫（只寫高度，內距量到 0；只寫內距，高度會變），這在 `ui-design.md` 已記。尺寸的圓角、字級、字重也在尺寸上，不放在變體上，變體只管顏色。
- 框寬 1.5px 沒有 token，寫成任意值 `border-[1.5px]`，在 `tokens-usage.test.ts` 的 `PX_EXCEPTIONS` 登記並附理由（`clarification.md` P3）。該測試要求例外不得過期：字面值一定要真的出現在 `button.tsx`，兩者在同一個 task 提交。
- 新值加在宣告陣列的最後（`buttonVariantValues`、`buttonSizeValues`），讓既有的順序斷言只多尾端，展示頁目錄（`variant-catalog.ts` 的 `satisfies Record<...>`）與完整性測試會逼著補齊。

### D2. hover 換淡紅底

依據：`clarification.md` Q5。鄰近 `*-soft` 的 hover 是把框加深到 `error`，這顆的框本來就是 `error`，照抄等於沒有回饋，所以照 `outline` 變體的做法換底色。登記為已核可例外。

### D3. 沒有 token 的值取最接近的一階

依據：`clarification.md` Q2、Q3。字級、圓角取 token 的相鄰一階；不採 G-66 的「最接近且不大於」，那會讓 chip 與清單比原型小。比對腳本的例外對照檔寫的是核可的值，不是只登記屬性：量到的值不等於核可的值就失敗，所以結束碼 0 即證明例外的屬性做對了。E2E 仍斷言目標值（一般 chip 圓角 8px 等），因為腳本不跑在 E2E 的環境裡。

間距刻度上 1、2、6、10、14px 沒有 `--space-*`，用 Tailwind 的數字刻度，值與原型相同，不算例外，也不寫任意值。

### D4. `AnswerChip` 維持一個元件，三種形態以屬性切換

依據：`ui-design.md` §元件樹（沿用 `preview/answer-chip.tsx`）；design-gaps G-50（`.chip` 與 `.task-type-chip` 要不要合併仍待決，本單不動）。三種形態共用圓角、字重與框，只在內距、字級與框線樣式上不同，拆開會讓三處各自漂移。「無法判定」勾選的記號由實心方塊改為 Lucide `Check`（`ui-design.md` 唯一的圖示），維持 `aria-hidden`。

### D5. 清單列與徽章只改樣式，結構不動

依據：`ui-design.md` §元件樹。`MarkedSpanList` 的 DOM 順序、`data-testid`、刪節號行為都不變。位置改用等寬字（`font-mono`，對應 `--font-mono`）。深色主題的位置字色維持 `--color-ink-muted`：原型用的 `--color-text-soft` 已棄用，維護者裁定已棄用的色票一律換成後繼（`clarification.md` Q7），所以這是已核可的例外。

### D6. 整合預覽的白底內框加在 `EntityRelationPreview` 的根元素；原文塊（`SpanText`）四種預覽一起改

依據：`clarification.md` Q4、Q6；`ui-design.md` §元件樹。

- **白底框**：只有整合預覽在原型有這一層，所以畫在 `entity-relation-preview.tsx` 的根元素（`data-preview="entity_relation"` 的 `section`），框住標題到「無法判定」那一列；不放共用的 `LabelPreviewPanel`，否則所有預覽都會多一層。
- **原文塊**：四種預覽共用同一個 `SpanText`，原型的原文塊在四處都是淺灰底、內距 10px 12px，所以直接改 `SpanText` 的共用樣式，不加外觀 prop、不為整合預覽另開分支（Q6）。替代方案「加 prop、只有整合預覽傳」會留下序列標註等三種預覽與原型的落差，否決。

### D7. 三元組列只動刪除鈕與容器的垂直置中

依據：`clarification.md` 「交給後續產出」；`ui-design.md` §可驗證的預期之後的說明。27px 的刪除鈕比旁邊 30px 的「類型」鈕矮，容器預設拉伸、固定高度的鈕會貼上緣，所以容器加置中對齊。「類型」鈕本身歸 #1164，不動。

### D8. 驗證分三層，各管一件事

依據：`ui-design.md` §量測方式、§selector 對照；testing-agent-rules T1。

- **元件測試**（`*.test.tsx`，同目錄）：以 `attachUtilityCss`（`frontend/src/test/utility-css.ts`）與 class 斷言驗變體、尺寸、形態與行為不變，沿用 `button.test.tsx` 的寫法。jsdom 量不到真實盒高與字型，這一層只驗 class 與屬性。
- **E2E**（新增任務與任務詳情各一則）：以 `getComputedStyle` 斷言目標值（圓角、字重、內距、字型、底色、框色、高度；原文塊四種預覽的底色與內距）。**不斷言框寬**：E2E 的裝置像素比是 1，1.5px 會算成 1px，量不到差異。框寬由 `compare-prototype-impl.mjs` 在像素比 2 驗。
- **比對腳本**：`scripts/compare-prototype-impl.mjs`（#1163）搭配本 change 的 `style-map.json`，淺色與深色各跑一次，結束碼 0 即表示沒有未登記差異、例外的值也等於核可的值。#1163 與它的 CI 部分預期在本 change 合併前進 `main`。

### D9. `component-gallery` 整條改寫成與宣告一致

依據：`clarification.md` P4。現行條文落後實際宣告兩輪（`*-soft`、`neutral-outline`、`xs`），只加新值會讓條文與宣告繼續不符。delta 以實際宣告為準，再加本次的 `error-outline`、`2xs`，並把「展示頁列出每個宣告的項目」第一個 Scenario 的 Button 計數同步（現行文字寫 `× 6`、`× 3`，測試早已是 `× 11`、`× 4`，本次變成 `× 12`、`× 5`）。這是 clarification 沒有明說、但同一個落差的第二處，列在待決問題備查。

## Risks / Trade-offs

- **共用層。** `button.tsx`、`variant-catalog.ts` 在共用層，依 AGENTS.md 本單不與其他動共用層的產品單並行（與只改後端的 #767 並行不受影響）。#1164 若也改 `button.tsx`，排在本單之後。
- **#1098 會把樣式改回去。** 它改 `marked-span-list.tsx`、`span-parts.tsx`、`relation-builder.tsx`。緩解：先合併本單；`tasks.md` 收尾註明它要沿用這裡的樣式，且本單的 E2E 斷言會在它改回去時失敗。
- **字級取最接近一階，偏離原型 0.2 到 0.8px。** 已核可，登記在已核可例外；例外對照檔寫核可的值，量到別的值腳本會失敗。
- **1.5px 框寬只有像素比 2 量得到。** 緩解見 D8；若 #1163 遲遲不進 `main`，框寬沒人驗，此時由元件測試斷言 class 含 `border-[1.5px]` 兜底，並在驗收時以 `--force-device-scale-factor=2` 手量。
- **清單列底色改成淺灰後與面板同色。** 序列標註與單獨的實體辨識在原型就是這樣，不是缺陷；整合預覽靠 D6 的白框。
- **W7（長文字單行加刪節號）、W8（整合預覽的清單最高 160px，原型 200px）與焦點外框（我們的 `ring`，原型是瀏覽器預設，`design-gaps.md` G-05）仍待維護者確認**（`ui-design.md` §待維護者確認）。它們是現有行為或棄用 token 的取捨，不阻擋實作，由主 session 列進 PR；spec 以 Scenario「與原型的已知差異」寫出現況，與已核可的例外分開。
- **回滾。** 無資料與 migration；還原這個 PR 即回到現狀。`Button` 只新增值，既有使用處不受影響，所以部分還原（只還原元件、保留 `Button` 新值）也可行。

## Migration Plan

不適用：沒有資料表、API 或設定變更。部署即生效，還原即回滾。

## Open Questions

- `component-gallery`「展示頁列出每個宣告的項目」的 Button 計數也要改（D9），clarification 只提到第一條 requirement。本 change 兩條一起改，請 design-reviewer 確認這樣沒有越界。
- `scripts/compare-prototype-impl.mjs` 目前不在 `main`（#1163 審查中，預期在本 change 合併前進 `main`），名稱與路徑沿用 `ui-design.md` 的寫法，進 `main` 後核對。
