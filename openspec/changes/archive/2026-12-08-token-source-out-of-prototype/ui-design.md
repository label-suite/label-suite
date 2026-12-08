# UI Design

本次無 UI 變更。

## 理由

- token 的值、名稱、宣告順序、區塊順序（`tokens.css` 的淺色 `:root`、別名 `:root`、深色，`data-palette.css` 的 `:root` 與深色）都不動。只有宣告的來源位置從 `design/prototype/assets/` 移到 `design/system/tokens/`。
- prototype 17 個載入 `tokens.css` 的頁面，`<link>` 不改；`design/prototype/assets/tokens.css` 留成薄殼（`@import` 新位置，並保留字型 `@import` 與元素樣式）。頁面的版面、文案、元件與狀態都不變。
- 前端的元件、路由、資料來源、四種畫面狀態都不變；`virtual:design-tokens.css` 的輸出與搬移前逐位元組相同。
- 沒有新元件、新路由、新控制項，所以沒有元件樹、資料來源、版面與控制項對照要寫。

## 常駐文件異動

- 常駐文件：`docs/diagrams/architecture/frontend-routes.mdx`

| 節                                                  | 異動   | 摘要                                                                                                                                                                                                                          |
| :-------------------------------------------------- | :----- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 前端骨架（約第 290 行，`extract-tokens.ts` 的說明） | 改路徑 | 讀取來源由 `design/prototype/assets/…` 改為 `design/system/tokens/{tokens.css,data-palette.css}`；並註明 prototype 仍透過 `design/prototype/assets/` 的薄殼載入它們。路由與頁面元件不動。由實作者在實作時修改，不在本階段改。 |

## 驗證計畫：prototype 與前端渲染相同

基準：從 `origin/main` 建一個**分離的唯讀 worktree**（`git worktree add --detach <暫存路徑> origin/main`），以它伺服基準頁面。不用主 checkout，不用 `git stash`。比對完移除該 worktree（先 cd 回主 repo）。

1. **17 個載入 `tokens.css` 的 prototype 頁面**：基準與本分支各自以 `pnpm prototype` 伺服，同一個瀏覽器、同一個視窗尺寸，每頁各跑淺色與深色（設定 `data-theme`）。對每頁取 `:root` 與主要元素的 computed style（全部自訂屬性解析值加 `body`、`h1`–`h3`、`code` 的字型與字級），逐項比對，差異數必須為 0。
2. **`components-showcase.html` 的即時 token 圖庫**：兩邊各取圖庫列出的 token 名稱序列，必須是同一組 token、**同一順序**；每個色票的 computed 值淺色與深色都相同。此頁另要確認它對舊路徑的 7 處提及（system-analysis Q10）沒有讓圖庫變空。
3. **docs 的 iframe**：啟動 docs 站，抽查嵌入 prototype 的 `docs/specs/*.mdx` 頁面（至少一頁含 `data-palette.css` 的儀表板），確認 iframe 內樣式載入（`serve-prototype.mjs` 開放 `design/system/tokens/` 後不回 400），computed style 與基準相同。
4. **`file://` 開檔**：直接以 `file://` 開一頁（例如 `design/prototype/pages/` 下一個載入 `../../assets/tokens.css` 的頁面），確認薄殼 `@import` 的相對路徑可解析、token 有生效（取 `--color-cta-hover` 之類一個值比對）。
5. **前端**：`virtual:design-tokens.css` 輸出與搬移前基準（238 行、8396 位元組、SHA-256 `ebf3f8e6dc88054266c9a7c2f9eff0d6418174ab6b897816e6e70ebf45fd7e90`）相同；`pnpm --dir frontend test` 與 build 通過；伺服前端 dev 頁，淺色與深色各取一頁 computed style，與基準相同。

通過條件：以上五項差異數皆為 0；任何差異不得合併，回頭檢查宣告順序與分塊。
