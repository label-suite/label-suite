# Design

## Context

動機見 `proposal.md` §Why；要改哪些讀取者、改成什麼樣子，已逐一寫在 `system-design.md`，本文件不重抄，只寫做決定的理由、捨棄的方案、風險與回滾。

塑造做法的限制：

- prototype 的本機伺服以 `design/prototype/` 為根，落在根以外的路徑一律回 400（`system-analysis.md` §現況盤點 B），文件站的 prototype iframe 也走這個伺服。
- 前端的 token 取出「一個來源區塊輸出一個輸出區塊」，拼接方式是 `tokens` 加換行加 `palette`（`system-analysis.md` §三）。逐位元組相同要求區塊切分、順序與選擇器都不變。
- 設計 Artifact 的產生腳本把宣告的行內註解寫進 `tokens.json`；文件引用檢查以行號驗證 `tokens.css:N` 這類引用（`system-analysis.md` §現況盤點 A、D）。
- `design/` 在 `.prettierignore` 裡，`frontend/` 不在。
- 維護者裁定與主 session 決定見 `clarification.md` §決議，本文件照它們寫。

## Goals / Non-Goals

**Goals:**

- token 宣告只有一份，在 `design/system/tokens/`；prototype、前端、設計 Artifact、文件引用檢查都讀它。
- 「畫面不變」與「輸出逐位元組相同」都有可重跑的證據：前端靠常駐測試，prototype 靠以 `origin/main` 為基準的計算樣式比對。
- 本機伺服開放的範圍只多 `design/system/tokens/` 一個目錄。

**Non-Goals:**

- 重跑設計交付包、更新 `handoff/manifest.json` 的 `prototypeTree` 與 `loads`、重新產生 `tokens.json`（clarification T3）。
- 讓 `check-handoff-pin.mjs` 偵測正本變動（clarification T3）。
- 處理 `ci-quality-gates` 主規格「不得依路徑跳過」與現行 CI 的落差（clarification T4，PR 註記）。
- 更新 `design-token-mapping` 的 Purpose（clarification T5，`ops` 歸檔時做）。
- 本機建置文件站；`docs/` 的建置由 CI 的 `docs-site` job 驗證。

## Decisions

### D1 正本沿用兩個檔名，保留原行號

正本 `tokens.css` 是原檔第 1–264 行，只把第 7 行的字型 `@import` 換成一行註解；`data-palette.css` 逐字複製（`system-design.md` §檔案設計 一、二；clarification T1）。

- 理由：宣告與註解的行號都不變，指向宣告區的行號引用只改路徑，不必重新量測；行內註解跟著宣告走，`tokens.json` 的用途說明不變；五個區塊照原樣分開，取出結果逐位元組相同（規劃時已實際驗算）。
- 捨棄：改名（例如 `semantic.css`）或把兩檔合成一檔。合成一檔會少一個區塊分隔，要改外掛的拼接才能維持逐位元組相同；改名則讓全部引用與測試都要改字面，卻不換來任何行為。

### D2 prototype 入口檔留成薄殼，頁面的 `<link>` 不改

`design/prototype/assets/tokens.css` 依序是字型 `@import`、正本 `@import`、元素規則；`data-palette.css` 只 `@import` 正本。都用相對路徑 `../../system/tokens/<檔名>`（`system-design.md` §檔案設計 三、四）。

- 理由：被 `@import` 的規則在層疊上等同寫在 `@import` 的位置，「宣告、元素規則、頁面內嵌樣式」的順序與現在相同；載入 `tokens.css` 的 17 個頁面與載入 `data-palette.css` 的 9 個頁面一個字不改，降低畫面變動的風險；相對路徑在伺服與 `file://` 兩種協定下都解析得到（D3）。
- 捨棄：17 個頁面改 `<link>` 直接指正本。要改的 prototype 檔多，元素規則與字型還得另找地方放。也捨棄在 prototype 目錄留一份複本或用建置步驟產生：違反「唯一正本」。

### D3 本機伺服只多掛 `/system/tokens/`

伺服在 `design/prototype/` 之外，把以 `/system/tokens/` 開頭的請求對到 `design/system/tokens/`，同樣套「不得跑出根目錄」的判斷；不帶掛載時行為不變（`system-design.md` §prototype 的 URL 對應 一、二）。

- 理由：入口檔的 `../../system/tokens/…` 以 `/assets/tokens.css` 為基準解析時，超出根的 `..` 被 URL 解析夾住，得到 `/system/tokens/…`；伺服的 URL 空間因此與 `design/` 底下的版型一致，兩種協定共用一個相對路徑。
- 捨棄：把伺服根改成 `design/`（會一起開放 `MASTER.md` 等設計文件，超出維護者授權的範圍）；用符號連結（Windows 與 git 設定不一定支援，且 prototype 目錄內會多出一個看似檔案的項目）；入口檔寫絕對路徑 `/system/tokens/…`（`file://` 下會指到磁碟根目錄）。
- 一致性由測試釘住：以真實入口檔的 `@import` 位址分別在伺服與 `file://` 兩種基準下解析，必須都對到正本（`system-design.md` §prototype 的 URL 對應 三）。

### D4 逐位元組相同以提交的基準檔做常駐測試

把外掛 `load` 裡的讀檔與拼接抽成匯出的 `renderDesignTokens`，測試比對它的輸出與 `frontend/build/fixtures/virtual-design-tokens.css`，用 `readFile` 加 `toBe`；基準檔加入 `.prettierignore`（`system-design.md` §「輸出逐字相同」的常駐測試；clarification T2）。常駐測試只斷言「取出結果等於提交的基準檔」；固定的行數、位元組數與 SHA-256 是搬移當下的證據，只在本 change 的 `acceptance.md` 記錄一次，不寫成常駐斷言，因為刻意改 token 的變更必須在同一個變更中更新基準檔（spec 與 `MASTER.md` §治理 token 列）。

- 理由：測試比對的是外掛真正輸出的字串；更新基準必須是看得到、審得到的檔案修改。
- 捨棄：`toMatchFileSnapshot`（`vitest -u` 會順手改掉基準）；只在測試寫 SHA 常數（失敗時看不出差在哪一行）；用 `vite build` 的產物比對（CSS 壓縮會改寫內容）。

### D5 元件展示頁的列舉走進被匯入的正本

`components-showcase.html` 的列舉函式遇到 `href` 含 `tokens.css` 的 `CSSImportRule` 時遞迴走進去，碰 `cssRules` 前先看 `href`，避開字型樣式表的跨來源例外；頁面文字不改（`system-design.md` §檔案設計 五；維護者 2026-12-08 裁定）。

- 理由：`@import` 進來的樣式表不在 `document.styleSheets`，不改的話圖庫會變空；走訪順序讓名稱順序與搬移前相同。
- 捨棄：在展示頁另加一個 `<link>` 直接載入正本（維護者裁定不採用，且會改變頁面的樣式表連結）。

### D6 其他讀取者直接改讀正本，不留舊路徑的後備

逐一改法見 `system-design.md` §機器讀取者逐一的改法。這裡只寫取捨：

- Docker 允許清單與 `COPY` 換成 `design/system/tokens`，不保留 `design/prototype/assets`：前端建置不再讀 prototype 的任何檔，允許清單維持「只放建置真的讀的東西」。
- CI 路徑表以 `design/system/tokens/` 取代 `design/prototype/assets/` 觸發前端與 e2e：入口檔只影響 prototype，並列會多跑不必要的 job。#967「規劃中的決定（2026-12-08）」寫「Docker 與 CI 觸發路徑補上新位置」；這裡把「補上」解讀為以新位置**取代**舊位置，不是並列，因為前端建置與 dashboard e2e 都不再讀 `design/prototype/assets/`。這個解讀讓 `design/prototype/assets/` 的異動不再觸發前端與 e2e，已在 `proposal.md` 標為 BREAKING（CI 觸發）。
- Artifact 產生腳本另讀入口檔的元素規則（字級樣式的來源只剩入口檔），`meta.ref` 取兩個檔共同的最後異動；合併前 `origin/main` 還沒有正本時仍取得到 sha，不會失敗。
- 文件引用檢查：色值表讀正本，正本缺檔改為報錯而不是靜默用空表（無條件報錯；既有測試的 `repo()` 暫存倉庫與「checkCitations reports spec reference errors with the rest」那一案的暫存倉庫沒有 token 檔，改為在這兩處補一份最小的 `design/system/tokens/tokens.css`，不為測試開例外開關，主 session 決定）；同名檔解析依序偏好 `design/system/tokens/`、`design/prototype/`，無前綴的 `tokens.css:N` 因此落到正本。
- 捨棄：在外掛或腳本裡「新位置找不到就退回舊位置」。那會讓漏搬的檔案無聲通過，違反 agent-rules 的 loud failure。

### D7 「視同改畫面」只在 `AGENTS.md` 寫一次

`AGENTS.md` 的 Ready gate 是這句的唯一出處；同一節的 Dispatch 範圍與 `/sdd` 的授權邊界把 `design/system/tokens/` 並列；`MASTER.md` §治理 token 列與 frontend-agent-rules F6 只引用它（`system-design.md` §治理規則的放置）。

- 理由：`AGENTS.md` 是唯一規則來源；授權邊界兩處不並列，「視同改畫面」在派工與 `/sdd` 上就不成立。
- 捨棄：只改 `MASTER.md` 與 F6。它們的位階低於 `AGENTS.md`，兩者不一致時以 `AGENTS.md` 為準，而 `AGENTS.md` 原文不涵蓋新目錄。

### D8 現行文件的改寫判斷規則

講「token 的值在哪裡、改 token 改哪裡」的改指正本；講「prototype 頁面載入哪個檔」的維持原文。決策紀錄、ADR 的決策紀錄、`openspec/changes/archive/`、打包輸出不改，唯一例外是 `bundle.css` 第 15 行的引用。行號換算：第 1–6、8–264 行只改路徑；第 7 行改指入口檔第 8 行；第 265 行以後改指入口檔、行號減 255（`system-design.md` §文件更新範圍；維護者 2026-12-08 裁定）。

- 收尾以 `system-design.md` §文件更新範圍 末段的 `git grep` 盤點；剩下的每一筆都要能歸到「不改」那一列。
- `frontend-routes.mdx` 前端骨架節的 token 讀取路徑屬常駐文件，由改 `extract-tokens.ts` 的實作角色在同一個 task（tasks 3.1）校正（clarification P1、`ui-design.md` §常駐文件異動）。
- `brand.md:31` 引用正本檔頭第 4 行「Import this file instead of redefining tokens in each page」：路徑改正本，並補一句說明頁面實際載入的是 prototype 入口檔、由入口檔匯入正本；正本保留這行檔頭是為了行號不變，不是要頁面直接載入正本。
- `MASTER.md:26`「本目錄一律只寫 token 名，不抄 hex」改為豁免 `tokens/`：正本就在 `design/system/` 底下，本來就寫色值。

### D9 驗證的基準與方式

- 基準一律來自 `git worktree add --detach <暫存路徑> origin/main` 建的唯讀 worktree，不用 `git stash`、不動主 checkout；比對完先 cd 回主 repo 再移除 worktree（`ui-design.md` §驗證計畫）。
- 兩邊的 prototype 各自以 `pnpm prototype` 伺服，埠號錯開；計算樣式以 Playwright 擷取，擷取腳本放 scratchpad，不提交。
- 不在本機跑 `notecraftapp build`，依據有二：主 session 指示不列本機建置；在 worktree 建置會污染主 repo 共用的建置快取，worktree 刪除後主 repo 的建置會一直失敗。`docs/` 的閘門是 CI 的 `docs-site` job。
- 文件站 iframe 的情境不另建置文件站：`PrototypeFrame` 固定以 `http://127.0.0.1:4331/pages/…` 載入，直接開啟同一個位址就是 iframe 拿到的內容；`docs/` 的建置由 CI 的 `docs-site` job 驗證。這是對 `ui-design.md` 驗證計畫第 3 項「啟動 docs 站」的收窄，依據是主 session 的指示「不列本機 notecraftapp build」，iframe 內容與直接載入同一位址相同，驗證效力不變。

## Risks / Trade-offs

- [入口檔 `@import` 的相對路徑或伺服掛載任一邊被改，prototype 失去全部 token 而畫面大亂] → D3 的真實檔案測試在 `pnpm test:scripts` 釘住兩邊一致；計算樣式比對在本次驗證一次。
- [日後改 token 的 PR 忘了更新基準檔] → 前端測試失敗並顯示差異（spec「正本改了而基準沒更新時測試失敗」）；`MASTER.md` §治理 token 列寫明基準檔同 PR 更新。
- [正本不在 `design/prototype/` 的 tree 裡，改 token 後交付包落後卻沒有 CI 警告] → `MASTER.md` 與 `design-handoff.mdx` 寫明改 token 後要手動重跑交付包（clarification T3）。接受這個缺口，不改 `check-handoff-pin.mjs`。
- [本 PR 改了 `design/prototype/`，合併後交付包釘選落後，CI 持續警告] → 只警告不擋；依既有流程之後重跑（clarification T3）。
- [`design/prototype/assets/` 的異動不再觸發前端與 e2e job] → 入口檔不再含 token，前端不讀它；dashboard e2e 讀的是正本。
- [`.claude/` 與 `.agents/` 的 skill 鏡像本來就有其他差異] → 只改 token 路徑那幾行，不順手對齊；改完以 `diff` 確認兩份在這幾行一致。
- [同名檔解析改偏好正本，可能讓其他文件裡無前綴的 `tokens.css:N` 解析對象改變] → 搬移後正本保留原行號，無前綴引用解析到正本時行號仍對；`check-citations --strict` 為 0 errors 才算完成。

## Migration Plan

- 沒有資料庫 migration、沒有 API 或部署設定的異動；前端映像的建置內容改為帶入 `design/system/tokens/`，由 CI 的容器編排驗證（本 PR 動到 `.dockerignore` 與 `frontend/Dockerfile`，會觸發）。
- 合併順序：同一張 PR 一次落地，不分批。正本、入口檔、讀取者、伺服掛載互相依賴，分批會讓中間狀態的 prototype 或前端建置壞掉。
- 回滾：revert 整張 PR 即回到 token 宣告在 `design/prototype/assets/` 的狀態；沒有持久化資料要還原。revert 後基準檔一併移除，前端測試回到搬移前的斷言。
- 進行中的分支：合併後，任何還在改 `design/prototype/assets/tokens.css` 宣告的分支要改成改正本，否則改動不會進前端；PR 說明寫出這一點。
