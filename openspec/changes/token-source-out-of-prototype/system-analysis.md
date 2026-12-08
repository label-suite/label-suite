# System Analysis

## 需求依據

| 來源                                                 | 章節／編號                                                   | 摘要（一句）                                                                                                                                                                                                              |
| :--------------------------------------------------- | :----------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GitHub issue #967                                    | 任務項目六項                                                 | 把 `tokens.css`、`data-palette.css` 的 token 宣告（`:root` 與 `html[data-theme="dark"]`）移出 prototype，prototype 與前端都改讀新位置，畫面不變，`virtual:design-tokens.css` 輸出與搬移前逐字相同，並更新引用舊路徑的文件 |
| GitHub issue #967 留言                               | 維護者裁定 2026-12-07（第二則）                              | 新位置為 `design/system/tokens/`；prototype 與前端都改讀這裡；畫面不能變；改 `design/prototype/` 的引用路徑在核准範圍內；排在 #972 之後                                                                                   |
| `AGENTS.md`                                          | Project Board and Dispatch §Ready gate                       | 動到 `design/prototype/` 的 issue 需先對照規格與 prototype；本單的維護者裁定已涵蓋「改引用路徑」這一種異動                                                                                                                |
| `design/system/MASTER.md`                            | 第 178 行（token 的治理列）、第 26 行                        | 目前寫「token 在 `design/prototype/assets/tokens.css`；改 token 屬介面改動，過 Ready gate，`design/prototype/` 只有維護者核准的 issue 才動」；搬移後這一列的前提改變                                                      |
| `openspec/specs/design-token-mapping/spec.md`        | Requirement「建置只取 token 檔的自訂屬性」及其 5 個 Scenario | 現行可測契約把兩個來源檔路徑寫死為 `design/prototype/assets/...`，且 Scenario 要求缺檔時錯誤訊息含該路徑                                                                                                                  |
| `docs/development/rules/frontend-agent-rules.mdx`    | F6                                                           | 語意色只來自 `tokens.css`、資料色另來自 `data-palette.css`；例外列把兩檔視為色值所在地                                                                                                                                    |
| `docs/development/adr/005-frontend-architecture.mdx` | D4                                                           | 「token 寫一層對照」，以 `tokens.css` 為唯一語意色來源；正文與決策紀錄多處以舊路徑指稱                                                                                                                                    |
| `docs/development/workflow/design-handoff.mdx`       | 步驟 4、`tokens.css` 變動的重跑表                            | 設計交付包以 `tokens.css` 產出 Artifact 的 `tokens.json`，並以 prototype 的 git tree 做釘選                                                                                                                               |
| `docs/specs/`                                        | 無                                                           | 本單不改任何產品行為，沒有對應的規格頁；技術 change 追溯到 ADR-005 D4、frontend-agent-rules F6、issue #967（見 context 的追溯格式）                                                                                       |

PRD 與 `docs/specs/` 不涉及：本單是設計資產的位置調整，使用者可見的畫面、角色、權限都不變。

## 範圍

- 這次包含：
  - 把 `tokens.css`、`data-palette.css` 中「token 宣告」的部分（見下方盤點）移到 `design/system/tokens/`，成為唯一正本。
  - prototype 改為從新位置取得這些宣告（畫面不變）。
  - 前端的 token 取出外掛、其測試、其他直接讀這兩檔的測試與 e2e 改讀新位置，`virtual:design-tokens.css` 輸出逐字相同。
  - 所有「機器讀路徑」的消費者（腳本、CI 路徑判斷、Docker 建置內容）與「人讀路徑」的文件（skill、MASTER.md、ADR、規則文件、行號引用）改指新位置。
  - 現行可測契約 `design-token-mapping` 的路徑與錯誤訊息要同步（見待決問題 Q11）。
- 這次不包含：
  - 任何 token 值、名稱、註解語意的修改（#968、#969 已合併，不在本單）。
  - 元素規則（`body`、`h1` 等）、Google Fonts `@import` 的重新設計；它們屬於 prototype 的畫面層，是否留在原檔見 Q2。
  - 前端 `theme.css` 對照層的內容、元件程式。
  - `docs/specs/` 與 PRD 的需求；`design/prototype/` 除引用路徑與（若 Q2 決議）原檔瘦身之外的任何畫面內容。

## 業務流程

不適用：本單沒有對應的規格書（`docs/specs/` 無頁面），也沒有使用者角色的業務流程；它是設計資產的來源搬移。下面只列「改動之後，一個 token 值從誰手上流到誰手上」的資料流，作為盤點的骨架，不是業務流程取代規格書。

```mermaid
flowchart LR
  M[維護者核准的 token 變更] --> S[正本：design/system/tokens/]
  S --> P[prototype 各頁取得 token]
  S --> F[前端建置取出自訂屬性]
  S --> A[設計 Artifact 的 tokens.json 產生與核對]
  S --> C[引用檢查：以值或行號驗證文件引用]
  S --> D[skill 與設計文件指向正本]
  F --> V{virtual:design-tokens.css 與搬移前逐字相同?}
  V -- 是 --> OK[前端畫面不變]
  V -- 否 --> X[不得合併：回頭檢查宣告順序與分塊]
```

## 現況盤點

### 一、兩個檔案裡哪些是 token 宣告、哪些不是

`design/prototype/assets/tokens.css`（310 行）

| 行範圍（約） | 內容                                                                                                                                                     | 性質                                                                        |
| :----------- | :------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------------------------------- |
| 1–5          | 檔頭註解（含「Import this file instead of redefining tokens in each page」）                                                                             | 註解；`brand.md:31` 引用第 4 行                                             |
| 7            | `@import url(Google Fonts)`                                                                                                                              | 非 token；前端明確不要；prototype 要靠它載入字型                            |
| 9–155        | 第一個 `:root`：色盤、支撐色、工作區頁籤、語意狀態色、accent、task、badge、toggle、code、檔案類型、字體家族、字級、行高、間距、圓角、陰影、z-index、動態 | token 宣告（淺色）                                                          |
| 157–166      | 第二個 `:root`：語意別名（`--fg-1`、`--bg-page`、`--bg-surface`、`--nav-active-bg`）                                                                     | token 宣告；與第一個 `:root` 是**兩個獨立區塊**                             |
| 168–261      | 深色主題檔頭註解（168–177）+ `html[data-theme="dark"]` 區塊                                                                                              | token 宣告（深色）                                                          |
| 267–310      | `html[lang="zh-TW"] body`、`body`、`h1/.h1`、`h2/.h2`、`.display`、`h3/.h3`、`code, kbd, pre, .mono` 的元素規則                                          | 非 token；prototype 畫面用，前端明確丟棄；`bundle.css:15` 以 265–309 複製它 |

`design/prototype/assets/data-palette.css`（118 行）：檔頭註解、一個 `:root`（資料色，含 `var(--color-cta-hover)`、`var(--data-entity-N)` 這類對 `tokens.css` 或自身的引用）、一個 `html[data-theme="dark"]`。**整檔都是 token 宣告**，沒有元素規則，沒有 `@import`；檔頭宣稱「載入順序：放在 tokens.css 之後」。

兩檔合計：取出後 5 個區塊（`tokens` 的 `:root`、別名 `:root`、深色，`palette` 的 `:root`、深色）、224 個自訂屬性宣告。

### 二、所有消費者

下表依「搬了之後會壞或會說謊」分類。計數取自 `git ls-files` 的 grep（排除 `openspec/changes/archive/`）。

**A. 機器會讀這兩個檔（搬了不改就失敗）**

| 消費者                                                                                                        | 怎麼用                                                                                                                                                                                                                               | 搬移影響                                                                                                                                                                                                                                                     |
| :------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `frontend/build/extract-tokens.ts`                                                                            | 以相對本檔的路徑讀兩檔，輸出 `virtual:design-tokens.css`；路徑字串也用在缺檔錯誤訊息；`addWatchFile` 監看                                                                                                                            | 常數 `TOKENS_SOURCE`、`DATA_PALETTE_SOURCE`、`DEFAULT_*_PATH` 要改；錯誤訊息含 `design/prototype/assets/` 與「Docker build context must include design/prototype/assets/」字樣                                                                               |
| `frontend/build/extract-tokens.test.ts`                                                                       | 讀真實檔案（第 19、23 行）、斷言預設路徑、斷言缺檔錯誤訊息含舊路徑（第 130–139、194–219 行）                                                                                                                                         | 全部要改；另有「真實檔仍有 `--text-meta: 13px`」之類斷言                                                                                                                                                                                                     |
| `frontend/src/styles/theme.test.ts`                                                                           | `import tokensCss from "../../../design/prototype/assets/tokens.css?raw"`（第 5 行），驗證對照層指向的變數都存在                                                                                                                     | import 路徑要改；**若 Q1 決議把檔案拆開，「tokens.css 宣告的全部變數」這個來源就不再是一個檔**                                                                                                                                                               |
| `e2e/dashboard/dashboard.spec.ts`                                                                             | 第 330 行直接讀 `data-palette.css` 取資料色比對畫面                                                                                                                                                                                  | 路徑要改                                                                                                                                                                                                                                                     |
| `frontend/Dockerfile`、根目錄 `.dockerignore`、`docker-compose.yml` 註解                                      | Docker build context 以允許清單只放進 `design/prototype/assets`，並 `COPY` 到同樣目錄；外掛依賴「相對 `frontend/build/` 重現倉庫版型」                                                                                               | 要把 `design/system/tokens/` 放進允許清單與 `COPY`；`design/prototype/assets` 是否仍需要進前端映像取決於 Q2（前端不再需要它）                                                                                                                                |
| `scripts/ci-changed-paths.mjs` 及其測試（`scripts/tests/ci-changed-paths.test.mjs` 第 101–105 行）            | `PROTOTYPE_ASSETS = "design/prototype/assets/"` 讓 prototype 的資產異動觸發 `frontend` 與 `e2e` 兩個 job；測試以 `tokens.css`、`data-palette.css` 為例                                                                               | 前端真正依賴的是 `design/system/tokens/`，路徑表要換（或並列）；`docs/development/rules/agent-hook-contract.mdx` 第 146–147 行有對應表格                                                                                                                     |
| `scripts/build-design-artifact-tokens.mjs`                                                                    | `PATHS.tokens` 讀 `tokens.css`；除了值，還**解析每個宣告的行內註解**作為 `tokens.json` 的用途說明；`git log origin/main -- <tokens 路徑>` 取最後一次異動的 sha 寫進 `meta.ref`；`--check` 核對每個 `--變數`                          | 路徑要改；因為要保留行內註解，宣告搬移時註解必須跟著；`meta.ref` 的 sha 改為新路徑的歷史（新檔第一次出現時 `git log` 的結果會是搬移那個 commit，非失敗，但與搬移前不連續）；此腳本只讀 `tokens.css`，不讀 `data-palette.css`，這是現況，不是本單要處理的缺口 |
| `scripts/check-citations.mjs` 及其測試                                                                        | 第 1464 行以字面路徑 `design/prototype/assets/tokens.css` 取檔，`tokenValues()` 取「第一個 `:root` 區塊」的值，用來驗證 SVG logo 的色碼引用；`resolveFile()` 以檔名後綴搜尋，**同名檔多於一個時優先取 `design/prototype/` 底下那個** | 字面路徑要改；若新舊兩處都有名為 `tokens.css` 的檔（Q2 的 shim 方案），沒有路徑前綴的 `tokens.css:21` 這類引用會被解析到 prototype 那份，行數驗證會錯（見 Q5）                                                                                               |
| `design/system/handoff/manifest.json`、`coverage.md`、`design-handoff` skill、`scripts/check-handoff-pin.mjs` | 每個視圖的 `loads` 欄列出頁面載入的檔，`tokens.css` 出現 27 次，`data-palette.css` 出現在載入它的視圖；`source.prototypeTree` 釘住 `design/prototype/` 的 git tree，CI 比對（只警告不擋）                                            | 移出 token 或改 prototype 的引用都會讓 prototype 的 tree 變，CI 會出「交付包落後」警告，直到重跑交付包；`loads` 欄的路徑要不要隨之改，要看 prototype 頁面載入的是哪個檔（Q2、Q9）                                                                            |

**B. prototype 自己（畫面層）**

- 17 個檔案以 `<link rel="stylesheet" href="…tokens.css">` 載入：16 個是 `../../assets/tokens.css`，1 個是首頁的 `assets/tokens.css`（共 40 個 HTML，其餘頁面不直接載入，靠 `components-showcase.html`、各頁自己的 CSS）。其中 9 個另有 `data-palette.css` 的 `<link>`（檔案內容寫「放在 `tokens.css` 之後」）。沒有 `@import` 引用這兩個檔。沒有 JavaScript 讀取它們。`components-showcase.html` 有 7 處提及，需另行確認（見 Q10）。
- `design/prototype/assets/theme.js`、`theme-fouc.js` 只操作 `data-theme` 屬性，不讀這兩檔。
- **prototype 的伺服方式限制**：`pnpm prototype` 執行 `scripts/serve-prototype.mjs`，伺服根是 `design/prototype/`，`resolveRequestPath` 會把解析後落在根目錄以外的路徑一律以 400 拒絕（有單元測試 `scripts/tests/serve-prototype.test.mjs`，CI 也跑）。所以頁面若寫 `href="../../../../design/system/tokens/tokens.css"`，**經 `pnpm prototype` 與 docs 站的 iframe 都會被拒絕**；直接開檔案（`file://`）則可以。這是「prototype 能不能跨目錄 import」的答案：**用現行伺服腳本不能**，要嘛改伺服腳本（它不在「畫面不變」的範圍，也不在 #967 任務清單內，需維護者同意），要嘛讓 prototype 目錄內仍有一份可被伺服的檔（Q2）。
- 另外 `docs/specs/*.mdx` 以 iframe 嵌 prototype（`serve-prototype.mjs` 檔頭），這些嵌入畫面同樣受上述限制。

**C. 文件與 skill 指向舊路徑（人讀，搬了會說謊）**

| 類別                | 檔案（數量）                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| :------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| skill 與 agent 定義 | `.claude/skills/` 與 `.agents/skills/` 兩份鏡像：`label-suite-design`、`design-system-setup`、`design-handoff`、`content-visualize`、`content-present`、`spec-writing/references` 的兩個 `.tsx` 範本；`.claude/agents/`：`ui-ux.md`、`frontend-developer.md`、`code-reviewer.md`、`slide-generator.md`。**`.claude/` 與 `.agents/` 是鏡像，要成對改**（以 diff 確認它們目前是否相同，待實作時核對）                                                         |
| `design/system/`    | `MASTER.md`（6）、`brand.md`（37）、`design-gaps.md`（27）、`handoff/coverage.md`（17）、`components/*.md`（8 個檔）、`pages/*.md`（18 個檔，各 1–2 處）、`artifact/README.md`（7）、`artifact/project/` 下各 README 與 `preview.html`（約 40 個，各 1 處）、`artifact/project/tokens.json`（42，為產生物）、`artifact/token-usage.json`（3）                                                                                                               |
| `docs/`             | `docs/development/rules/frontend-agent-rules.mdx`（19）、`adr/005-frontend-architecture.mdx`（10）、`architecture.mdx`（4）、`workflow/openspec-fullstack-sdd.mdx`（3）、`workflow/design-handoff.mdx`（3）、`diagrams/architecture/frontend-routes.mdx`（8）、`design-system/brand.mdx`（1）、`prototype/navigation.mdx`（1）、`rules/agent-rules.mdx`、`rules/agent-hook-contract.mdx`、`development/notecraft/notecraft-visualize.md`                    |
| 其他                | `openspec/config.yaml` 第 81 行（ui-design 規則）、`openspec/specs/design-token-mapping/spec.md`（22）、`.notecraft/components/`（26 個 `.tsx`，註解中的色票來源指稱）、`README.md`（`design/prototype/README.md` 另行確認）                                                                                                                                                                                                                                |
| 前端註解            | `frontend/src/styles/theme.css`（12）、`index.css`（5）、`theme.test.ts`（5）、`components/ui/tokens-usage.test.ts`（5）、`token-aliases.test.ts`（1）、`pages/dev-gallery/theme-mapping.ts`（3）、`lib/theme.ts`、`lib/i18n/index.ts`、locales 的 `devGallery.json`（2）、`main.tsx`、`components/app-shell/dimensions.ts`、`features/dashboard/action-entry/action-entry-section.tsx`、`components/ui/input.test.tsx`、`build/virtual-design-tokens.d.ts` |

注意：issue #967 任務項目只點名 `label-suite-design` skill、`design/system/MASTER.md`、`theme.css`、`tokens-usage.test.ts`；實際盤點的範圍遠大於此（約 180 個追蹤中的檔案提到這兩個檔名），尤其是 `design/system/` 底下的文件。「更新引用舊路徑的文件」要不要一次涵蓋全部，是 Q6。

**D. 行號引用（`check-citations --strict` 會驗證，搬了行號就會漂）**

- 帶行號、指向 `tokens.css` 的引用，出現在 `design/system/MASTER.md`（3 行）、`brand.md`（17 行）、`components/step-indicator.md`（2）、`design-gaps.md`（2）、`pages/account-login.md`（1）、`pages/components-showcase.md`（1）、`artifact/project/components/bundle.css`（1，`tokens.css:265-309`）、`artifact/project/tokens.json`（3）。`handoff/coverage.md` 明說交付包沒有引用 `tokens.css` 的行號。
- 這些行號含兩類：指向宣告區（例如 `:19`、`:26`、`:195`、`:232`–`:234`）的，與指向檔頭註解或元素規則（`:3`、`:4`、`:7`、`:33`、`:90`、`:97`、`:210`、`:265-309`）的。**第二類指向的內容，會因 Q2、Q3 的選擇留在 prototype 原檔、或隨宣告搬到新檔，行號可能是原樣、可能整段改變。**
- `MASTER.md` 第 12 行把其中幾個行號列為「版本號與行號引用無法重現」的已知問題，也就是部分引用本來就是歷史註記。

**E. 沒有消費者（確認過）**

- 後端、`.github/workflows/ci.yml` 沒有直接寫這兩個檔名（CI 只經由 `ci-changed-paths.mjs` 的路徑表與 `check-handoff-pin.mjs` 間接涉及）。
- 沒有其他腳本（`check-specs`、`check-flows`、`check-er-data`）讀這兩個檔；`check-er-data`、`check-specs` 把 `design/prototype` 當可引用目錄，與這兩個檔無關。

### 三、「`virtual:design-tokens.css` 輸出逐字相同」要求什麼

輸出 = `extractCustomProperties(tokens)` + 換行 + `extractCustomProperties(palette)`。目前基準（本分析在搬移前以現行外掛產生，存於暫存區供比對）：238 行、8396 位元組、SHA-256 `ebf3f8e6dc88054266c9a7c2f9eff0d6418174ab6b897816e6e70ebf45fd7e90`，由 5 個區塊依序組成（淺色 `:root`、別名 `:root`、深色、資料色淺、資料色深）。逐字相同需要：

1. **宣告的文字與順序不變**：每個宣告取 `--name: value`（值內的行內註解已被外掛丟棄，所以註解可以搬、可以改，不影響輸出；但外掛不處理巢狀 `calc` 外的特殊值，值本身一字不改）。
2. **區塊切分與順序不變**：外掛「一個來源區塊輸出一個輸出區塊」，所以別名那個獨立的 `:root` 若被合併進第一個 `:root`，輸出就會少一個區塊而不相同。同理，淺色與深色區塊之間的相對順序、`tokens` 在 `palette` 之前的順序都要維持。
3. **選擇器正規化後只能是 `:root` 或 `html[data-theme="dark"]`**；若新檔改了選擇器寫法（例如 `:root` 前加層級），輸出不同。
4. **來源檔數量不影響輸出**：只要「兩個來源、先 tokens 後 palette」的語意在外掛中保留，檔案名與位置可以任意；若 Q1 決議把兩檔合為一檔，外掛輸出的區塊間會少一個 `\n` 分隔，需特別處理才能維持逐字相同（所以合併不是中性的）。
5. 驗證方式本身要在實作前就固定：以搬移前 `main` 的外掛輸出為基準，在搬移後比對位元組與 SHA；既有的 `extract-tokens.test.ts` 只檢查「含某些變數」，沒有逐字比對，不足以證明（Q7）。

## 跨模組依賴

- **前置**：無需先存在的產品功能。#968、#969 已合併，#972 要先合併（維護者排序）；本單動到 `design/prototype/assets/tokens.css` 與 `design/prototype/pages/` 的 `<link>`，與任何同時改 prototype 的 issue 衝突，需確認 #972 之後 `design/prototype/` 上沒有進行中的 issue 或 change。`openspec/changes/` 目前有進行中的 `pytest-xdist`，與本單無檔案重疊。
- **被依賴**：本單完成後，後續任何改 token 的 issue 改的是 `design/system/tokens/`；`design/prototype/` 的重構（issue 附註所說「等要調整 prototype 目錄時」）不再受前端建置牽制。
- **共用資料**：token 值同時被 prototype（畫面）、前端（虛擬模組）、設計 Artifact（`tokens.json`）、文件引用檢查（色值核對）、skill（色票摘要）讀取。本單改的是「它們讀哪裡」，不改值。
- **既有 capability**：`openspec/specs/design-token-mapping`（需求文字寫死舊路徑與錯誤訊息，必須經本 change 的 spec delta 同步）；其餘 capability 是否引用兩檔路徑，實作前以 `pnpm exec openspec list --specs` 加 grep 再核對（本次 grep 只在 `design-token-mapping` 命中）。
- **治理**：`design/system/MASTER.md` 第 178 行與 `AGENTS.md` Ready gate 把「改 token」歸為介面改動、`design/prototype/` 限維護者核准；搬到 `design/system/tokens/` 後，改 token 是否仍走 Ready gate，需要明文（Q8）。

## 需求矛盾

以下五項依 #967「規劃中的決定（2026-12-08）」已全部處理，無遺留矛盾：

1. issue 清單與實際範圍不一致：已決，範圍以只改現行文件為準（Q6）。
2. prototype 引用新位置與伺服腳本衝突：已決，prototype 頁面仍連原路徑的薄檔，`serve-prototype.mjs` 同時伺服 `design/system/tokens/`（Q2、Q3）。
3. token 宣告移出與元素規則、字型：已決，元素規則與字型 `@import` 留在薄檔（Q2）。
4. 文件的「唯一來源」宣稱：已決，現行文件正文改指新位置，決策紀錄保持歷史原樣（Q6）。
5. MASTER.md 治理列：已決，仍走 Ready gate，並明文「改 `design/system/tokens/` 視同改畫面」，同步 `MASTER.md`、F6、`AGENTS.md`（Q8）。

## 待決問題

| #   | 問題                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 影響                                                                                                                                                                                                                                                                                                                      | 狀態                                                                                                                                                                                        |
| :-- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | `design/system/tokens/` 底下的檔名與切分：沿用 `tokens.css` 與 `data-palette.css` 兩個檔，還是改名（例如 `semantic.css`）、或把資料色併成一檔？（來源：issue #967 任務項目第二項只說「移到新位置」；衝突點：外掛以兩個來源、先 tokens 後 palette 輸出，合併為一檔會讓輸出少一個區塊分隔，要逐字相同就得改外掛的拼接方式）                                                                                                                                                                                                | 決定 `extract-tokens.ts` 與測試的改法、`theme.test.ts` 的 `?raw` 匯入、`build-design-artifact-tokens.mjs` 的 `PATHS`、`check-citations` 的 `tokenValues`、Docker 的 `COPY`，也決定第 5 題的行號引用能不能「原樣照搬」                                                                                                     | 已決（來源：#967「規劃中的決定（2026-12-08）」；維護者／主 session：兩個檔名都沿用 `tokens.css`、`data-palette.css`，只放宣告，分成兩個檔）                                                 |
| 2   | prototype 原有的 `tokens.css` 怎麼處理：（a）保留為薄檔，只含 Google Fonts `@import`、對新位置的 `@import`、元素規則，頁面的 `<link>` 一個字都不用改；（b）刪除，17 個頁面改 `<link>` 指向新位置，元素規則與字型另放；（c）其他。（來源：issue #967 任務項目第三項；衝突點：現行 `serve-prototype.mjs` 不允許頁面引用 prototype 根目錄以外的檔，見需求矛盾 2、3）                                                                                                                                                        | 決定 prototype 畫面是否一定不變（元素規則與字型要有人載入）、是否必須改 `serve-prototype.mjs` 與其測試、`design/prototype/` 要動幾個檔、`handoff/manifest.json` 的 `loads` 要不要改、是否出現兩個同名 `tokens.css`（會讓 `check-citations` 的無前綴引用解析到錯的檔，見 Q5）、Docker 是否還要帶 `design/prototype/assets` | 已決（來源：#967「規劃中的決定（2026-12-08）」；維護者：`design/prototype/assets/tokens.css` 留作薄檔，`@import` 新位置，保留字型 `@import` 與元素規則；17 個頁面的 `<link>` 不改）         |
| 3   | 若選 Q2 的（a）：薄檔的 `@import` 能否在 `pnpm prototype`、docs 站 iframe 與直接開檔三種情境都解析得到新位置？若不能，是否授權改 `scripts/serve-prototype.mjs` 的伺服根（例如同時伺服 `design/system/tokens/`）？（來源：`scripts/serve-prototype.mjs`、`scripts/tests/serve-prototype.test.mjs`；issue 授權範圍只含「`design/prototype/` 的引用路徑」）                                                                                                                                                                 | 改伺服腳本屬 issue 授權範圍外的程式變更，且 CI 有它的測試；不授權時，prototype 只能讓目錄內保留可被伺服的檔，等於正本之外多一份（違反「唯一正本」）或需要建置步驟                                                                                                                                                         | 已決（來源：#967「規劃中的決定（2026-12-08）」；維護者：`serve-prototype.mjs` 同時伺服 `design/system/tokens/`（其測試同步））                                                              |
| 4   | 搬移時檔頭註解、深色主題大段註解、各宣告的行內註解是否一律隨宣告搬走？（來源：`scripts/build-design-artifact-tokens.mjs` 把行內註解寫進 `tokens.json` 的用途說明；`brand.md:31` 引用檔頭第 4 行）                                                                                                                                                                                                                                                                                                                        | 註解不隨宣告走，`tokens.json` 的內容會變、`--check` 與設計交付包要重跑；隨走則 `tokens.css` 原檔只剩元素規則，檔頭那句「Import this file…」不再描述原檔                                                                                                                                                                   | 已決（來源：#967「規劃中的決定（2026-12-08）」；主 session：註解（含行內註解）隨宣告搬走）                                                                                                  |
| 5   | 行號引用如何改指：28 行帶 `tokens.css` 行號的引用（`MASTER.md`、`brand.md`、`step-indicator.md`、`design-gaps.md` 等，見盤點 D）是（a）全部重新量測並改成新檔的新行號、（b）把宣告區的改指新檔、檔頭／元素規則區的改指留在 prototype 的檔、（c）把歷史註記類（`MASTER.md:12` 已列為「無法重現」）改為不帶行號的文字。另外 `check-citations` 的無前綴 `tokens.css:N` 在兩處同名時解析到 prototype 那份，是否接受或要求新位置檔名不同？（來源：`scripts/check-citations.mjs` `resolveFile`、`design/system/MASTER.md:12`） | 決定是否通過 `check-citations --strict`（CI 的 `specs` job）；這 28 行所在的文件都是 `design/system/` 的設計文件，改動量與審查範圍由此決定；若新檔宣告的行號與原檔不同（Q4、Q1 的結果），絕大多數行號都會變                                                                                                               | 已決（來源：#967「規劃中的決定（2026-12-08）」；主 session：行號引用改指新檔；處理 `check-citations` 同名檔的解析（薄檔與新檔同名））                                                       |
| 6   | 「更新引用舊路徑的文件」的範圍：只做 issue 點名的四處加機器會壞的（A 類）與 `check-citations` 驗證的（D 類），還是把 C 類約 180 個檔案的文字一併改？其中 ADR、規則文件、`docs/specs`（未命中）的「決策紀錄」是歷史記錄，不能把舊路徑改寫成新路徑而不留紀錄。另 `.claude/` 與 `.agents/` 的鏡像要不要一併。（來源：issue #967 任務項目第五項；`config.yaml` context 的常駐文件寫法約束第 1–3 條；frontend-agent-rules F6 的「唯一來源」措辭）                                                                             | 決定本單的 PR 大小、是否需要把 `design/system/pages/*.md` 與 `artifact/project/components/*` 的約 60 個檔列入 `tasks.md`；範圍收窄時，未改的文件會指向不存在的路徑（對讀者說謊但不擋 CI）                                                                                                                                 | 已決（來源：#967「規劃中的決定（2026-12-08）」；維護者：只改現行文件（skill、MASTER.md、規則文件正文、元件規格、行號引用）；ADR 與規則文件的決策紀錄、openspec archive、`bundle.css` 不動） |
| 7   | 「輸出逐字相同」的驗證放在哪裡：只在實作過程以一次性比對證明，還是在 `extract-tokens.test.ts` 新增常駐的基準（例如固定的 SHA 或快照）？常駐基準會讓日後任何 token 值的修改都得同步更新它。（來源：issue #967 任務項目第四項；`frontend/build/extract-tokens.test.ts` 現有斷言只檢查「含某些變數」）                                                                                                                                                                                                                      | 決定 `tasks.md` 要不要有新增測試的項目、日後 token 變更的維護成本，以及驗收證據的形態                                                                                                                                                                                                                                     | 已決（來源：#967「規劃中的決定（2026-12-08）」；主 session：逐字相同的比對作為常駐測試基準）                                                                                                |
| 8   | 搬到 `design/system/tokens/` 之後，改 token 的治理：仍走 Ready gate 與「`design/prototype/` 只有維護者核准的 issue 才動」，還是改由 `design/system/` 的規則管？`MASTER.md:178` 與 F6 例外列是否在本單改寫？（來源：`design/system/MASTER.md:178`、`AGENTS.md` Ready gate、frontend-agent-rules F6 例外列；`docs/specs/` 無依據）                                                                                                                                                                                         | 決定 `MASTER.md` 的治理列與 `AGENTS.md`、F6 要不要改；`AGENTS.md` 本身不在本單授權內，改它需另行裁定；影響日後 #968、#969 這類 token 調整單的派工流程                                                                                                                                                                     | 已決（來源：#967「規劃中的決定（2026-12-08）」；維護者：改 token 仍走 Ready gate；明文加一句「改 `design/system/tokens/` 視同改畫面」，同步 `MASTER.md`、F6、`AGENTS.md`）                  |
| 9   | 設計交付包（`handoff/manifest.json`、`coverage.md`）：本單改動 `design/prototype/` 後，`prototypeTree` 會與釘選不符，CI 出警告（不擋）。本單要不要順手重跑交付包並更新 `loads` 欄與 `prototypeTree`，還是留給既有的「改到 prototype 的 PR 合併後重跑」流程？（來源：`docs/development/workflow/design-handoff.mdx` 重跑表、`scripts/check-handoff-pin.mjs`）                                                                                                                                                             | 決定 `design/system/handoff/` 與 Artifact 的 `tokens.json` 的 `meta.ref`、`paths` 是否在本 PR 內變動；若不重跑，PR 合併後 CI 會持續警告直到有人重跑；若重跑，PR 範圍擴大且 `tokens.json` 是產生物                                                                                                                         | 已決（來源：#967「規劃中的決定（2026-12-08）」；主 session：本次不重跑交付包）                                                                                                              |
| 10  | `design/prototype/components-showcase.html`（7 處提及）與其說明（`design/system/pages/components-showcase.md`、`docs/prototype/navigation.mdx:154`「即時列舉 `assets/tokens.css` 全部 token」）若是在頁面內以文字描述或以程式列舉 token，搬移後是否仍成立？此頁面是否需要特別驗證？（來源：`design/prototype/components-showcase.html`；實作前需逐處確認是 `<link>`、註解還是文字描述，本分析未逐處展開）                                                                                                                | 決定「畫面不能有任何變化」的驗證是否要包含這頁、以及 prototype 內的註解與文案是否也要改（它們在 prototype 目錄內，屬畫面檔）                                                                                                                                                                                              | 已決（來源：#967「規劃中的決定（2026-12-08）」；主 session：components-showcase 頁面必須與搬移前一致）                                                                                      |
| 11  | `design-token-mapping` 的可測契約怎麼改：Requirement 與兩個「缺檔時建置失敗，錯誤訊息含路徑」的 Scenario 都寫死舊路徑。需要經本 change 的 spec delta 改成新路徑；是否同時把「資料色檔」的敘述（Scenario 名稱與檔名）跟著 Q1 的決定一起改？（來源：`openspec/specs/design-token-mapping/spec.md`；`docs/specs/` 無對應規格，依 config context 追溯到 ADR-005 D4、F6、issue #967）                                                                                                                                         | 決定 spec delta 的內容與 `extract-tokens.test.ts` 的缺檔斷言；若 Q1 改檔名，delta 須連同 Scenario 一併改                                                                                                                                                                                                                  | 已決（來源：#967「規劃中的決定（2026-12-08）」；主 session：spec delta 依 Q1（沿用兩個檔名））                                                                                              |
| 12  | `.dockerignore` 目前以允許清單只放 `design/prototype/assets`；搬移後 `design/system/tokens/` 要進清單，`design/prototype/assets` 是否還要留（取決於 Q2 後前端是否仍讀 prototype 的任何檔）。另 `docker-compose.yml` 第 194 行的註解同步。（來源：`.dockerignore`、`frontend/Dockerfile` 第 4–5、41–44 行、`docker-compose.yml`）                                                                                                                                                                                         | 影響前端映像的建置內容與建置快取；漏改會使建置在 CI 的 compose job 失敗（外掛找不到檔）                                                                                                                                                                                                                                   | 已決（來源：#967「規劃中的決定（2026-12-08）」；主 session：Docker 允許清單與 `COPY` 納入 `design/system/tokens/`）                                                                         |
| 13  | `scripts/ci-changed-paths.mjs` 的觸發路徑：`frontend`、`e2e` 兩個 job 目前由 `design/prototype/assets/` 觸發；搬移後是改成 `design/system/tokens/`，還是兩者並列（Q2 的薄檔仍屬 prototype，但已不影響前端）？`agent-hook-contract.mdx` 的對照表與 `ci-changed-paths.test.mjs` 同步。（來源：`scripts/ci-changed-paths.mjs` 第 67–73 行）                                                                                                                                                                                 | 不改則改 token 不會觸發前端測試與 e2e（漏檢）；並列則改 prototype 資產會多跑不必要的 job                                                                                                                                                                                                                                  | 已決（來源：#967「規劃中的決定（2026-12-08）」；主 session：CI 觸發路徑納入新位置，`agent-hook-contract.mdx` 對照表同步）                                                                   |

## 參考檔案

- `openspec/config.yaml`、`AGENTS.md`、`CLAUDE.md`
- `openspec/schemas/label-suite-sdd/templates/system-analysis.md`
- GitHub issue #967（本文與三則留言）
- `design/prototype/assets/tokens.css`、`design/prototype/assets/data-palette.css`
- `frontend/build/extract-tokens.ts`、`frontend/build/extract-tokens.test.ts`、`frontend/build/virtual-design-tokens.d.ts`、`frontend/vite.config.ts`、`frontend/src/main.tsx`
- `frontend/src/styles/theme.css`、`index.css`、`theme.test.ts`、`token-aliases.test.ts`；`frontend/src/components/ui/tokens-usage.test.ts`；`frontend/src/pages/dev-gallery/theme-mapping.ts`
- `e2e/dashboard/dashboard.spec.ts`
- `frontend/Dockerfile`、`.dockerignore`、`docker-compose.yml`
- `scripts/serve-prototype.mjs`、`scripts/tests/serve-prototype.test.mjs`
- `scripts/build-design-artifact-tokens.mjs`、`scripts/check-citations.mjs`、`scripts/tests/check-citations.test.mjs`
- `scripts/ci-changed-paths.mjs`、`scripts/tests/ci-changed-paths.test.mjs`、`scripts/check-handoff-pin.mjs`、`.github/workflows/ci.yml`
- `design/system/MASTER.md`、`brand.md`、`design-gaps.md`、`handoff/manifest.json`、`handoff/coverage.md`、`artifact/README.md`、`artifact/token-usage.json`、`artifact/project/tokens.json`、`artifact/project/components/bundle.css`
- `.claude/skills/label-suite-design/SKILL.md`（及 `.agents/` 鏡像）、`design-handoff`、`design-system-setup`、`content-visualize`、`content-present` 的 SKILL.md、`.claude/agents/ui-ux.md`、`frontend-developer.md`、`code-reviewer.md`、`slide-generator.md`
- `openspec/specs/design-token-mapping/spec.md`
- `docs/development/rules/frontend-agent-rules.mdx`（F6）、`docs/development/adr/005-frontend-architecture.mdx`（D4）、`docs/development/architecture.mdx`、`docs/development/workflow/design-handoff.mdx`、`docs/development/rules/agent-hook-contract.mdx`、`docs/diagrams/architecture/frontend-routes.mdx`、`docs/design-system/brand.mdx`、`docs/prototype/navigation.mdx`
