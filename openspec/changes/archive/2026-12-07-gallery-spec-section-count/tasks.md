# Tasks

## 1. 主規格同步

- [x] 1.1 以 delta 修改 `component-gallery` 的「展示頁列出每個宣告的項目」與「目錄依網址錨點標示目前區塊」兩條 Requirement，區塊數、連結數與順序對齊 `gallerySections`
- [x] 1.2 核對 `frontend/src/pages/dev-gallery/gallery-nav.test.tsx` 與 `e2e/system-health/dev-gallery.spec.ts` 的連結數都是 21，與主規格一致
- [x] 1.3 `openspec validate gallery-spec-section-count --strict` 通過；歸檔後主規格同步。`openspec validate --specs --strict` 全 repo 另有既有的失敗項目，與本 change 無關
