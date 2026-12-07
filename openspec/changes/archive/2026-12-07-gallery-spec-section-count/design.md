# Design

## 決策

- 區塊數與連結數仍寫成確定的數字（二十一），不改成「不寫死總數」：`gallery-nav.test.tsx` 與 `e2e/system-health/dev-gallery.spec.ts` 都斷言 21，規格與測試要一起指出漏改的位置。同時在條文註明名稱與順序以 `gallerySections` 為準，往後新增區塊時這兩處與兩個測試檔一起改。
- 只改有寫到總數與順序的兩條 Requirement；Switch、Sheet 等後加的區塊在主規格沒有各自的 Requirement，不在本 change 補寫，以免超出 Issue #949 的範圍。
