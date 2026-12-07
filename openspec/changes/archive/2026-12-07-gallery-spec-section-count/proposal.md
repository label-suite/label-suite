# Proposal

## Why

主規格 `component-gallery` 寫元件展示頁有「十四個區塊」「十四個連結」，區塊順序也停在舊版；程式的 `gallerySections`（`frontend/src/pages/dev-gallery/variant-catalog.ts`）現在有 21 個區塊，後來加入的 Switch、Sheet、Content Tabs、List Toolbar、Data Table、Pagination 與「追蹤碼」都沒有回寫到這兩條 Requirement。之後的 change 照主規格的數字寫 delta 會得到錯的結果（來源：Issue #949；#941 的 design §Risks 記下這個落差）。

## What Changes

只改 `openspec/specs/component-gallery/spec.md` 的兩條 Requirement，不改程式行為：

- 「展示頁列出每個宣告的項目」：區塊數改為二十一個，並註明名稱與順序以 `gallerySections` 為準；Scenario「新原語各有一個區塊」的順序改成程式的實際順序。
- 「目錄依網址錨點標示目前區塊」：連結數改為二十一個；Scenario 中的「其餘十三個連結」改為「其餘二十個」、「共有十四個連結」改為「共有二十一個」。

已確認 `frontend/src/pages/dev-gallery/gallery-nav.test.tsx` 與 `e2e/system-health/dev-gallery.spec.ts` 的連結數都斷言 21，與修改後的主規格一致，不需改動。沒有 **BREAKING** 變更。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `component-gallery`：修正區塊數、連結數與區塊順序。

## Impact

只影響 `openspec/specs/component-gallery/spec.md`；沒有程式、API、資料表或畫面變更。
