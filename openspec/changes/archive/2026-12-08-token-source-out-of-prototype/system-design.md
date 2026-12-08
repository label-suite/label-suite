# System Design

本 change 沒有後端或 API 異動：不新增 Router、Service、Repository、Model，也不動 `backend/`。下面的「分層與類別」與「關鍵情境」改畫這次真正異動的單位——token 正本、prototype 的入口檔、前端的 token 取出外掛、伺服腳本與幾支讀 token 的檢查腳本——方法簽章與失敗路徑照範本的要求寫。依據是 `system-analysis.md` 與 #967「規劃中的決定（2026-12-08）」，13 個待決問題都已決，本文件不再重問。

## 分層與類別

### 一、token 從正本流到每個讀取者

```mermaid
flowchart LR
  subgraph SRC["design/system/tokens/（唯一正本，只有宣告與註解）"]
    T[tokens.css]
    DP[data-palette.css]
  end
  subgraph PROTO["design/prototype/assets/（prototype 入口檔）"]
    ST["tokens.css<br/>字型 @import + 正本 @import + 元素規則"]
    SDP["data-palette.css<br/>只有正本 @import"]
  end
  ST -- "@import ../../system/tokens/tokens.css" --> T
  SDP -- "@import ../../system/tokens/data-palette.css" --> DP
  PAGES["17 個頁面的 link（不改）"] --> ST
  PAGES8["9 個頁面的 link（不改）"] --> SDP
  SRV["scripts/serve-prototype.mjs<br/>/system/tokens/* 對到正本目錄"] -. 伺服 .-> T
  SRV -. 伺服 .-> DP
  T --> EXT["frontend/build/extract-tokens.ts<br/>virtual:design-tokens.css"]
  DP --> EXT
  T --> TT["frontend/src/styles/theme.test.ts（?raw）"]
  DP --> E2E["e2e/dashboard/dashboard.spec.ts"]
  T --> ART["scripts/build-design-artifact-tokens.mjs"]
  ST -- "元素規則（字級樣式的 from）" --> ART
  T --> CIT["scripts/check-citations.mjs（tokenValues、同名解析）"]
```

### 二、元件清單

沒有 `backend/app/core/` 的沿用或新增。下表的「沿用」指沿用既有檔案與既有函式；本次沒有新增任何共用模組或函式庫，新增的只有兩個正本檔、一個基準檔與幾個測試案例。新增前搜過的範圍：`git ls-files` 中所有名為 `tokens.css`、`data-palette.css` 的檔（只有 prototype 那兩個）、`scripts/` 底下所有讀這兩個檔名的腳本（`extract-tokens.ts`、`build-design-artifact-tokens.mjs`、`check-citations.mjs`、`ci-changed-paths.mjs`）、`frontend/` 與 `e2e/` 底下讀檔的測試（`theme.test.ts`、`extract-tokens.test.ts`、`dashboard.spec.ts`），以及 `design/prototype/` 內所有用 `document.styleSheets`／`cssRules` 讀樣式表的程式（只有 `components-showcase.html`）。

| 單位                     | 路徑                                                                 | 異動                                              | 職責                                                                                                             |
| :----------------------- | :------------------------------------------------------------------- | :------------------------------------------------ | :--------------------------------------------------------------------------------------------------------------- |
| token 正本（語意）       | `design/system/tokens/tokens.css`                                    | 新增                                              | 唯一的語意色、字型、字級、間距、圓角、陰影、z-index、動態 token 宣告；只有宣告與註解，不得有 `@import`、元素規則 |
| token 正本（資料色）     | `design/system/tokens/data-palette.css`                              | 新增                                              | 唯一的資料色宣告；內容與現行 prototype 檔逐字相同                                                                |
| prototype 入口（語意）   | `design/prototype/assets/tokens.css`                                 | 改寫（瘦身）                                      | 頁面照舊 `<link>` 它；依序載入字型、正本、prototype 的元素規則；不宣告任何 token                                 |
| prototype 入口（資料色） | `design/prototype/assets/data-palette.css`                           | 改寫（瘦身）                                      | 只 `@import` 正本                                                                                                |
| 元件展示頁的 token 列舉  | `design/prototype/components-showcase.html` 的 `collectTokenNames()` | 修改（維護者 2026-12-08 裁定，見技術待決問題 T2） | 走進被 `@import` 的樣式表，讓列舉結果與搬移前相同                                                                |
| prototype 伺服           | `scripts/serve-prototype.mjs`                                        | 修改                                              | 除 `design/prototype/` 外，把 `/system/tokens/` 對到 `design/system/tokens/`                                     |
| 前端 token 取出外掛      | `frontend/build/extract-tokens.ts`                                   | 修改                                              | 兩個來源改指正本；錯誤訊息改新路徑；把 `load` 的拼接抽成可測的 `renderDesignTokens`                              |
| 取出結果的基準           | `frontend/build/fixtures/virtual-design-tokens.css`                  | 新增                                              | 搬移前 `virtual:design-tokens.css` 的逐位元組內容，由常駐測試比對                                                |
| 對照層測試               | `frontend/src/styles/theme.test.ts`                                  | 修改                                              | `?raw` 匯入改指正本                                                                                              |
| dashboard e2e            | `e2e/dashboard/dashboard.spec.ts`                                    | 修改                                              | `paletteValue()` 讀正本的 `data-palette.css`                                                                     |
| Docker 建置內容          | `.dockerignore`、`frontend/Dockerfile`、`docker-compose.yml` 註解    | 修改                                              | 允許清單與 `COPY` 由 `design/prototype/assets` 換成 `design/system/tokens`                                       |
| CI 路徑判斷              | `scripts/ci-changed-paths.mjs` 與其測試                              | 修改                                              | `frontend`、`e2e` 兩個輸出由 `design/system/tokens/` 觸發                                                        |
| Artifact token 產生      | `scripts/build-design-artifact-tokens.mjs`                           | 修改                                              | 宣告讀正本；字級樣式的元素規則讀 prototype 入口；`meta.ref` 取兩個檔共同的最後異動                               |
| 引用檢查                 | `scripts/check-citations.mjs` 與其測試                               | 修改                                              | 色值表讀正本；同名檔的解析優先正本；正本缺檔時報錯                                                               |

### 三、類別圖（本次異動的模組與函式）

只畫有異動或新增的函式；沒有 Model。

```mermaid
classDiagram
  class ExtractTokensModule {
    <<frontend/build/extract-tokens.ts>>
    +DEFAULT_TOKENS_PATH: string
    +DEFAULT_DATA_PALETTE_PATH: string
    +extractCustomProperties(css: string) string
    +readDesignTokens(path: string) Promise~string~
    +readDataPalette(path: string) Promise~string~
    +renderDesignTokens(tokensPath: string, dataPalettePath: string) Promise~string~
    +extractTokens(options: ExtractTokensOptions) Plugin
  }
  class ServePrototypeModule {
    <<scripts/serve-prototype.mjs>>
    +ROOT: string
    +MOUNTS: Mount[]
    +resolveRequestPath(root: string, url: string, mounts: Mount[]) string|null
    +resolvePort(env: object) number
  }
  class Mount {
    +prefix: string
    +dir: string
  }
  class CheckCitationsModule {
    <<scripts/check-citations.mjs>>
    +TOKEN_SOURCE: string
    +PREFERRED_DIRS: string[]
    +resolveFile(cited: string, fromDoc: string, index: Map) object
    +tokenValues(css: string) Map
    +checkCitations(options: object) object
  }
  class BuildArtifactTokensModule {
    <<scripts/build-design-artifact-tokens.mjs>>
    PATHS.tokens: string
    PATHS.typeRules: string
    build() void
    check() void
  }
  class CiChangedPathsModule {
    <<scripts/ci-changed-paths.mjs>>
    DESIGN_TOKENS: string
    +matchOutputs(paths: string[]) Record~string, boolean~
  }
  ServePrototypeModule --> Mount
  ExtractTokensModule ..> TokenSource : reads
  BuildArtifactTokensModule ..> TokenSource : reads
  BuildArtifactTokensModule ..> PrototypeEntry : reads element rules
  CheckCitationsModule ..> TokenSource : reads first :root
  ServePrototypeModule ..> TokenSource : serves
  ServePrototypeModule ..> PrototypeEntry : serves
  class TokenSource {
    <<design/system/tokens/>>
    tokens.css
    data-palette.css
  }
  class PrototypeEntry {
    <<design/prototype/assets/>>
    tokens.css
    data-palette.css
  }
```

## 關鍵情境

情境名稱是給 planner 的 spec delta 用的提案名稱（`design-token-mapping` 既有 Scenario 沿用原名，新增的照下面的名稱寫）；每張圖畫到該流程交出結果為止，不畫畫面渲染之後的事。

### Scenario: 取出結果與搬移前逐位元組相同

```mermaid
sequenceDiagram
  participant Test as extract-tokens.test.ts
  participant Ext as extract-tokens.ts
  participant FS as design/system/tokens/
  participant Base as build/fixtures/virtual-design-tokens.css
  Test->>Ext: renderDesignTokens(DEFAULT_TOKENS_PATH, DEFAULT_DATA_PALETTE_PATH)
  Ext->>FS: readDesignTokens(tokens.css)
  alt 檔案不存在
    FS-->>Ext: ENOENT
    Ext-->>Test: Error（含嘗試的路徑與 design/system/tokens/tokens.css）
  end
  Ext->>FS: readDataPalette(data-palette.css)
  Ext->>Ext: extractCustomProperties(tokens) + "\n" + extractCustomProperties(palette)
  Ext-->>Test: 字串
  Test->>Base: readFile(utf8)
  alt 不相同
    Test-->>Test: 失敗，顯示逐行差異
  else 相同
    Test-->>Test: 通過
  end
```

### Scenario: token 檔不存在時建置失敗

（既有 Scenario，只有錯誤訊息的路徑改成 `design/system/tokens/tokens.css`；「資料色檔不存在時建置失敗」同形，路徑為 `design/system/tokens/data-palette.css`。）

```mermaid
sequenceDiagram
  participant Vite
  participant Plugin as extractTokens()
  participant Ext as renderDesignTokens
  participant FS as 檔案系統
  Vite->>Plugin: load("\0virtual:design-tokens.css")
  Plugin->>Plugin: addWatchFile(tokensPath), addWatchFile(dataPalettePath)
  Plugin->>Ext: renderDesignTokens(tokensPath, dataPalettePath)
  Ext->>FS: readFile(tokensPath)
  alt 不存在
    FS-->>Ext: ENOENT
    Ext-->>Plugin: Error "Design tokens not found at <path>. ... from design/system/tokens/tokens.css; ... (a Docker build context must include design/system/tokens/)."
    Plugin-->>Vite: 拋出，建置以非 0 結束
  else 存在
    Ext-->>Plugin: CSS 字串
    Plugin-->>Vite: 虛擬模組內容
  end
```

### Scenario: prototype 經伺服腳本載入正本

```mermaid
sequenceDiagram
  participant Browser as 瀏覽器（pnpm prototype 或 docs 的 PrototypeFrame iframe）
  participant Srv as serve-prototype.mjs
  participant Proto as design/prototype/
  participant Tok as design/system/tokens/
  Browser->>Srv: GET /pages/admin/user-management.html
  Srv->>Proto: resolveRequestPath(ROOT, url, MOUNTS)
  Srv-->>Browser: 200 text/html
  Browser->>Srv: GET /assets/tokens.css（頁面的 link，未改）
  Srv-->>Browser: 200 入口檔
  Note over Browser: @import '../../system/tokens/tokens.css'<br/>以 /assets/tokens.css 為基準解析，超出根目錄的 .. 被夾住<br/>得到 /system/tokens/tokens.css
  Browser->>Srv: GET /system/tokens/tokens.css
  Srv->>Srv: pathname 以 /system/tokens/ 開頭，改以 design/system/tokens/ 為根
  alt 解析後跑出掛載目錄（例如編碼過的 ..%2f）
    Srv-->>Browser: 400 bad path
  else 檔案不存在
    Srv-->>Browser: 404
  else
    Srv->>Tok: readFile
    Srv-->>Browser: 200 text/css
  end
```

### Scenario: 直接開檔時載入正本

```mermaid
sequenceDiagram
  participant Browser as 瀏覽器（file://）
  participant FS as 檔案系統
  Browser->>FS: file:///…/design/prototype/pages/x/y.html
  Browser->>FS: file:///…/design/prototype/assets/tokens.css（link）
  Note over Browser: 同一個相對 @import 以 file URL 為基準解析<br/>得到 file:///…/design/system/tokens/tokens.css
  Browser->>FS: file:///…/design/system/tokens/tokens.css
  FS-->>Browser: 正本
```

### Scenario: 元件展示頁列舉的 token 與搬移前相同

```mermaid
sequenceDiagram
  participant Page as components-showcase.html
  participant CSSOM as document.styleSheets
  Page->>CSSOM: 逐一取樣式表
  loop 每張 href 含 tokens.css 的樣式表
    Page->>CSSOM: sheet.cssRules
    loop 每條規則
      alt CSSImportRule 且 styleSheet.href 含 tokens.css
        Page->>CSSOM: 遞迴走進 rule.styleSheet（正本）
      else 字型的 CSSImportRule
        Note over Page: href 不含 tokens.css，不碰它的 cssRules（跨來源）
      else 有 style 的規則
        Page->>Page: 收集 -- 開頭的屬性（去重、保持出現順序）
      end
    end
  end
  Page->>Page: render()：名稱與順序同搬移前，#tokens 區塊不變
```

## 檔案設計

### 一、正本 `design/system/tokens/tokens.css`

內容 = 現行 `design/prototype/assets/tokens.css` 第 1–264 行，只把第 7 行（Google Fonts 的 `@import`）換成一行註解，例如：

```css
/* Web fonts are loaded by design/prototype/assets/tokens.css, not here: this file holds declarations only. */
```

- 第 1–5 行檔頭、第一個 `:root`（9–155）、別名 `:root`（157–166）、深色檔頭註解與 `html[data-theme="dark"]`（168–261）、`data-theme` 說明註解（263–264）全部原樣保留，含每一條行內註解（`build-design-artifact-tokens.mjs` 把行內註解寫進 `tokens.json` 的用途說明）。
- **這個排法讓每一行宣告的行號都不變**，現行文件裡指向宣告區、檔頭的行號引用（`:3`、`:4`、`:13`、`:19`、`:21`、`:26`…`:257`）只需要改路徑，不必重新量測；只有指向第 7 行與 265 行之後的引用要改指 prototype 入口檔（見「文件更新範圍」）。
- 五個區塊照原順序、原選擇器分開寫，**不得合併別名 `:root`**——外掛一個來源區塊輸出一個輸出區塊，合併就少一塊而不逐字相同。
- 檔尾以換行結束。`design/` 在 `.prettierignore` 裡，提交時不會被重排。

本設計已在暫存區以現行外掛實際驗算：照上面切出的兩個檔餵給 `extractCustomProperties`，拼接結果 8396 位元組、SHA-256 `ebf3f8e6dc88054266c9a7c2f9eff0d6418174ab6b897816e6e70ebf45fd7e90`，與基準相同。

### 二、正本 `design/system/tokens/data-palette.css`

現行 `design/prototype/assets/data-palette.css` 整檔逐字複製（118 行，全是宣告與註解），行號全部不變。檔頭「載入順序：放在 tokens.css 之後」維持原文。

### 三、prototype 入口 `design/prototype/assets/tokens.css`

固定成下面的形狀（55 行；行號對照寫在「文件更新範圍」）：

```css
/* ═══════════════════════════════════════════════════════════════
   Label Suite — Prototype stylesheet entry
   Pages link this file. It loads the web fonts, the design tokens of
   design/system/tokens/tokens.css (the single source: declare tokens
   there, never here) and the prototype's semantic type rules.
   ═══════════════════════════════════════════════════════════════ */

@import url('https://fonts.googleapis.com/css2?…（與現行第 7 行逐字相同）');
@import url('../../system/tokens/tokens.css');

/* ── Semantic type rules ──────────────────────────────────── */
…現行第 267–310 行逐字…
```

- 兩個 `@import` 必須在所有規則之前（CSS 規定）；字型在前、正本在後，對應現行「字型、宣告、元素規則」的順序。被 `@import` 的規則在層疊上等同寫在 `@import` 的位置，所以「宣告先、元素規則後、頁面內嵌 `<style>` 最後」的層疊順序與現在相同。
- 用相對路徑而不是 `/system/tokens/…`：絕對路徑在 `file://` 會指到磁碟根目錄。
- 17 個頁面的 `<link>` 一個字都不改。

### 四、prototype 入口 `design/prototype/assets/data-palette.css`

```css
/* Label Suite — Data Palette (prototype entry)
   Pages link this file after tokens.css. The declarations live in
   design/system/tokens/data-palette.css: declare data colours there, never here. */
@import url("../../system/tokens/data-palette.css");
```

9 個頁面的 `<link>` 不改（`components-showcase.html` 加 `pages/` 底下 8 頁）。

### 五、元件展示頁的列舉（`components-showcase.html` 的 `collectTokenNames()`）

現行程式只看 `document.styleSheets` 裡 `href` 含 `tokens.css` 的樣式表本身的 `cssRules`；`@import` 進來的樣式表不在 `document.styleSheets`，搬移後入口檔自己沒有任何 `--` 屬性，`#tokens` 區塊會變空。改法只動這個函式：把「讀一張樣式表」抽成內部遞迴函式，遇到 `CSSImportRule` 且 `rule.styleSheet` 存在、`rule.styleSheet.href` 含 `tokens.css` 時走進去，其他行為不變。

- 判斷 `href` 在碰 `cssRules` 之前：字型那條 `@import` 指向 `fonts.googleapis.com`，讀它的 `cssRules` 會丟跨來源例外，靠 `href` 過濾避開。
- 遞迴的走訪順序（入口檔的規則依序、遇到正本就先走完正本）讓名稱的出現順序與搬移前相同：字型 import（略過）→ 正本的淺色、別名、深色 → 入口檔的元素規則（沒有 `--` 屬性）。
- 頁面上的文字（第 16 行註解、第 989 行「tokens enumerated at runtime from assets/tokens.css」）不改：入口檔仍是頁面載入、列舉起點的那個檔，這句仍成立，且畫面文字必須不變。

## prototype 的 URL 對應

### 一、對應規則

| 情境                              | 入口檔的位址                                                                               | `@import '../../system/tokens/tokens.css'` 解析成            | 誰提供                       |
| :-------------------------------- | :----------------------------------------------------------------------------------------- | :----------------------------------------------------------- | :--------------------------- |
| `pnpm prototype`                  | `http://127.0.0.1:4331/assets/tokens.css`                                                  | `/system/tokens/tokens.css`（超出根的 `..` 被 URL 解析夾住） | `serve-prototype.mjs` 的掛載 |
| docs 站的 `PrototypeFrame` iframe | 同上（`.notecraft/components/prototype-frame.tsx` 固定用 `http://127.0.0.1:4331/pages/…`） | 同上                                                         | 同上                         |
| 直接開檔                          | `file:///…/design/prototype/assets/tokens.css`                                             | `file:///…/design/system/tokens/tokens.css`                  | 檔案系統                     |

伺服腳本的 URL 空間因此等於「以 `design/` 為根的版型，只開放 `prototype/` 的全部（在 URL 根）與 `system/tokens/`（在 `/system/tokens/`）」——兩種協定看到同一個相對位置，入口檔只要寫一個相對路徑。

### 二、`scripts/serve-prototype.mjs` 的改法

- 新增匯出 `MOUNTS = [{ prefix: "/system/tokens/", dir: <repo>/design/system/tokens 的絕對路徑 }]`。只掛這一個目錄，不擴大到 `design/system/`（那裡有 MASTER.md 等設計文件，伺服它們不在授權範圍）。
- `resolveRequestPath(root, url, mounts = [])`：解碼後的 `pathname` 若以某個 `prefix` 開頭，改以該 `dir` 為根解析剩下的部分，並套用與現行相同的「不得跑出根目錄」判斷（`target === dir` 或以 `dir + sep` 開頭，否則回 `null`）；沒有命中掛載就走現行邏輯。預設值 `[]` 讓現有測試與呼叫者不必改。
- `handle()` 改成 `resolveRequestPath(ROOT, req.url ?? "/", MOUNTS)`；MIME、`cache-control: no-cache`、只綁 `127.0.0.1` 都不變。
- `design/prototype/` 底下目前沒有 `system/` 目錄；掛載在比對順序上優先，即使日後出現同名目錄，`/system/tokens/` 仍指正本。
- 檔頭註解補一句：除 `design/prototype/` 外也伺服 `design/system/tokens/`，因為 prototype 的入口檔 `@import` 那裡的正本。

### 三、測試（`scripts/tests/serve-prototype.test.mjs`，CI 已在跑這個檔）

以假根目錄 `/srv/design/prototype` 與假掛載 `{ prefix: "/system/tokens/", dir: "/srv/design/system/tokens" }`：

| 案例                                                            | 期望                                                        |
| :-------------------------------------------------------------- | :---------------------------------------------------------- |
| `/system/tokens/tokens.css`                                     | `/srv/design/system/tokens/tokens.css`                      |
| `/system/tokens/data-palette.css?v=1#x`                         | 掛載目錄下的 `data-palette.css`                             |
| `/system/tokens/..%2f..%2fprototype/index.html`（編碼過的跳脫） | `null`                                                      |
| `/system/tokens/%2e%2e/x`（URL 解析先摺疊成 `/system/x`）       | 落在 prototype 根下的 `system/x`，不進掛載                  |
| `/system/tokens-private/x`（與前綴共用開頭的兄弟）              | 不命中掛載，走 prototype 根                                 |
| 不傳 `mounts` 時 `/system/tokens/tokens.css`                    | prototype 根下的 `system/tokens/tokens.css`（現行行為不變） |
| 既有 8 個案例                                                   | 不改，照舊通過                                              |

再加兩個用真實檔案的案例，釘住「入口檔寫的相對路徑」與「掛載」兩者一致，任何一邊改了都會失敗：

1. 對兩個入口檔（`design/prototype/assets/tokens.css`、`data-palette.css`），從檔案內容以正規式取出指向 `system/tokens/` 的 `@import` 位址；以 `new URL(href, "http://127.0.0.1/assets/<檔名>")` 解析出 `pathname`，再丟給 `resolveRequestPath(ROOT, pathname, MOUNTS)`，結果必須等於 `design/system/tokens/<檔名>` 的絕對路徑，且該檔存在。
2. 同一個位址以 `pathToFileURL(<入口檔絕對路徑>)` 為基準解析，`fileURLToPath` 後必須等於同一個絕對路徑（直接開檔的情境）。

## 「輸出逐字相同」的常駐測試

- **抽出可測的函式**：`extract-tokens.ts` 新增匯出 `renderDesignTokens(tokensPath, dataPalettePath): Promise<string>`，內容就是現在 `load` 裡的兩次讀檔、兩次 `extractCustomProperties` 與 `${tokens}\n${palette}` 拼接；`load` 只留 `addWatchFile` 兩行與 `return renderDesignTokens(...)`。測試因此比對的是外掛真正輸出的字串，而不是測試自己重組一次。（經 `vite build` 的那條路會被 CSS 壓縮改寫，不能拿來比位元組。）
- **基準檔**：`frontend/build/fixtures/virtual-design-tokens.css`，內容是暫存區的 `virtual-baseline.css`（238 行、8396 位元組、SHA-256 `ebf3f8e6dc88054266c9a7c2f9eff0d6418174ab6b897816e6e70ebf45fd7e90`）原樣複製。`.prettierignore` 要加這個路徑（附一行理由：它是外掛輸出的逐位元組基準，重排就失去意義）；`frontend/` 不在現行忽略清單內，不加的話 pre-commit 的 Prettier 會把對齊用的空白壓掉。
- **測試**（`frontend/build/extract-tokens.test.ts` 新增一個 `describe`）：`expect(await renderDesignTokens(DEFAULT_TOKENS_PATH, DEFAULT_DATA_PALETTE_PATH)).toBe(await readFile(BASELINE, "utf8"))`。用明確的 `readFile` 加 `toBe`，不用 `toMatchFileSnapshot`：更新基準必須是看得到、審得到的檔案修改，不能被 `vitest -u` 順手改掉。測試檔頭註解寫明：刻意改 token 值的 PR 要在同一個 PR 更新這個基準，差異就是 token 的變更本身。
- **搬移當下的證據**：驗收時另跑 `shasum -a 256 frontend/build/fixtures/virtual-design-tokens.css`，必須等於上面的 SHA，證明基準確實是搬移前 `main` 的輸出。

## 機器讀取者逐一的改法

| 讀取者                                                         | 改法                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 測試                                                                                                                                                                                                                                                                                                                                                                                                          |
| :------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `frontend/build/extract-tokens.ts`                             | `TOKENS_SOURCE = "design/system/tokens/tokens.css"`、`DATA_PALETTE_SOURCE = "design/system/tokens/data-palette.css"`；錯誤訊息的 Docker 提示改 `design/system/tokens/`；模組註解改寫來源描述（正本在 `design/system/tokens/`，prototype 的入口檔另外載入字型與元素規則，外掛不讀入口檔）；`ExtractTokensOptions` 的註解同步；新增 `renderDesignTokens`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 見下一列                                                                                                                                                                                                                                                                                                                                                                                                      |
| `frontend/build/extract-tokens.test.ts`                        | `REAL_TOKENS_PATH`、`REAL_PALETTE_PATH` 改指正本；兩個預設路徑斷言、四處缺檔斷言的字串改新路徑（測試名稱同步）；保留「真實檔仍有 `--text-meta: 13px`」等既有斷言；新增上一節的逐位元組比對；新增一條「正本只有宣告」：兩個正本檔去掉註解後不得含 `@import`，也不得有 `:root`、`html[data-theme="dark"]` 以外的選擇器                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `pnpm --filter frontend test`                                                                                                                                                                                                                                                                                                                                                                                 |
| `frontend/src/styles/theme.test.ts`                            | 第 5 行改為 `import tokensCss from "../../../design/system/tokens/tokens.css?raw";`；`tokenNames()` 的註解「declared anywhere in tokens.css」照舊成立                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 同上                                                                                                                                                                                                                                                                                                                                                                                                          |
| `e2e/dashboard/dashboard.spec.ts`                              | `paletteValue()` 改讀 `path.join(E2E_DIR, "..", "design", "system", "tokens", "data-palette.css")`；JSDoc 同步                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | e2e job                                                                                                                                                                                                                                                                                                                                                                                                       |
| `.dockerignore`                                                | `!design/prototype/assets` 換成 `!design/system/tokens`，註解改寫為「token 正本；extract-tokens 外掛缺它就讓建置失敗」                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | compose job（本 PR 動到 `.dockerignore` 與 `Dockerfile`，會觸發）                                                                                                                                                                                                                                                                                                                                             |
| `frontend/Dockerfile`                                          | 檔頭第 3–6 行與第 41–43 行的註解改新路徑；`COPY design/prototype/assets ./design/prototype/assets` 換成 `COPY design/system/tokens ./design/system/tokens`。前端建置不再讀 `design/prototype/` 的任何檔（入口檔只給 prototype 用），所以不保留舊路徑，維持允許清單「只放建置真的讀的東西」                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 同上                                                                                                                                                                                                                                                                                                                                                                                                          |
| `docker-compose.yml`                                           | 第 192–194 行註解的 `design/prototype/assets` 改 `design/system/tokens`。`docker-compose.prod.yml` 的註解沒有寫這個路徑，不改                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | —                                                                                                                                                                                                                                                                                                                                                                                                             |
| `scripts/ci-changed-paths.mjs`                                 | `PROTOTYPE_ASSETS = "design/prototype/assets/"` 換成 `DESIGN_TOKENS = "design/system/tokens/"`（註解：前端的 token 取出與 dashboard e2e 讀它），`frontend`、`e2e` 兩列改用它。`design/prototype/assets/` 不再觸發這兩個 job：入口檔只影響 prototype。維護者「Docker 與 CI 觸發路徑補上新位置」在這裡解讀為**換掉**觸發路徑而不是並列：前端建置與 e2e 已不讀 prototype 資產，並列只會讓改 prototype 入口檔時多跑兩個無關的 job。**BREAKING（CI 觸發）**：只改 `design/prototype/assets/` 的 PR 不再觸發 `frontend`、`e2e`。`compose` 的比對不變：現在 prototype 資產本來就不觸發它，維持同等                                                                                                                                                                                                                                                                                                                                                                                                  | `scripts/tests/ci-changed-paths.test.mjs` 的 CASES：`["code", "frontend/src/main.tsx", "design/system/tokens/tokens.css"]`、`["frontend", "design/system/tokens/tokens.css", "design/prototype/assets/tokens.css"]`、`["e2e", "design/system/tokens/data-palette.css", "docs/index.mdx"]`、`["e2e", "e2e/…", "design/prototype/assets/data-palette.css"]`；`docs_site` 已涵蓋 `design/`，不必改               |
| `docs/development/rules/agent-hook-contract.mdx` 第 146–147 行 | 對照表把 `design/prototype/assets/` 換成 `design/system/tokens/`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | CI 的 docs-site job（不在 worktree 本機跑 `notecraftapp build`：會污染共用快取）                                                                                                                                                                                                                                                                                                                              |
| `scripts/build-design-artifact-tokens.mjs`                     | `PATHS.tokens = "design/system/tokens/tokens.css"`；新增 `PATHS.typeRules = "design/prototype/assets/tokens.css"`，`build()` 中字級樣式的 `ruleDeclarations(…, s.from)` 改讀它（`token-usage.json` 的 `from` 是 `h1, .h1`、`body` 這類元素規則，搬移後只在入口檔）；`ruleDeclarations` 的錯誤訊息帶實際讀的路徑。`meta.ref` 的 `git log -1 --format=%h origin/main -- <paths>` 改成同時給 `PATHS.tokens` 與 `PATHS.typeRules`：`tokens.json` 的內容由兩者共同決定，取兩者最後一次異動才是它真正的來源版本；也讓合併前（`origin/main` 還沒有正本）仍取得到舊檔的 sha，不會失敗。失敗訊息改寫為「touched the token files」。檔頭註解同步。`meta.paths` 會因此多一個 `typeRules`，於下次重新產生 `tokens.json` 時出現                                                                                                                                                                                                                                                                           | `node scripts/build-design-artifact-tokens.mjs --check` 必須通過（只比值，不比 `meta`）。本次不重新產生 `tokens.json`（#967 決定不重跑交付包；`--check` 通過即代表值未變）                                                                                                                                                                                                                                    |
| `scripts/check-citations.mjs`                                  | ① 色值表：第 1464 行改讀匯出常數 `TOKEN_SOURCE = "design/system/tokens/tokens.css"`；`tokenValues()` 不變（正本的第一個 `:root` 與現在相同）。② 正本在索引裡找不到時，**無條件**加一筆錯誤（「token source … not found; logo colour citations cannot be checked」），不再靜默用空表——這次正是改路徑，靜默退化會讓 SVG 色碼的驗證無聲失效（主 session 決定：不做「只有用到色值時才報」的條件判斷）。因此 `check-citations.test.mjs` 的 `repo()` 輔助函式與第 449 行那個測試的假檔案集都要補一個最小的 `design/system/tokens/tokens.css`（例如只有 `:root { --color-ink: #1E1B4B; }`），否則所有既有案例都會多出這筆錯誤。③ 同名解析：`resolveFile` 的「多個同名檔時優先 `design/prototype/`」改成依序試 `PREFERRED_DIRS = ["design/system/tokens/", "design/prototype/"]`，第一個恰好命中一個檔的前綴勝出；沒有前綴的 `tokens.css:N`、`data-palette.css:N` 因此解析到正本，其他同名檔照舊偏好 prototype。④ 不加 skip 條目；`bundle.css` 第 15 行的引用改路徑與行號（見「文件更新範圍」與 T1） | `scripts/tests/check-citations.test.mjs`：既有「design token is met by its light-theme value」改用 `design/system/tokens/tokens.css`；新增：兩處都有 `tokens.css` 時無前綴引用解析到正本、`assets/tokens.css:N` 仍解析到入口檔（經 `SEARCH_BASES` 的 `design/prototype`）、其他同名檔仍偏好 prototype、正本缺檔時有錯誤（該案例刻意不放假正本）。另跑 `node scripts/check-citations.mjs --strict` 為 0 errors |

`frontend/build/virtual-design-tokens.d.ts`、`frontend/vite.config.ts`、`frontend/src/main.tsx` 不必改（只用虛擬模組名稱）。`scripts/check-handoff-pin.mjs` 不改（見 T3）。

## 治理規則的放置

維護者裁定：改 token 照舊過 Ready gate，明文「改 `design/system/tokens/` 視同改畫面」，同步三處。這句的**唯一出處**放在 `AGENTS.md` 的 Ready gate（它是唯一規則來源），另外兩處只引用。

| 檔案                                              | 位置                                                                                                                                                                                                                                                   | 改法（英文檔照原語言）                                                                                                                                                                                                                                                                                                                                                                                                                               |
| :------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENTS.md`                                       | Project Board and Dispatch → **Ready gate** 那一點                                                                                                                                                                                                     | 「for an issue that would change `design/prototype/` or any interface」改成「…change `design/prototype/`, a token in `design/system/tokens/`, or any interface」，並補一句：「A token change in `design/system/tokens/` counts as a screen change: the prototype and the frontend both render from those files.」；同一點的「Drawing the artifact is not permission to edit `design/prototype/`」補上「or `design/system/tokens/`」                  |
| `AGENTS.md`                                       | 同節 **Dispatch** 最後的「`docs/specs/` requirements, `docs/specs/00-prd.mdx` and `design/prototype/` remain outside its scope」；SDD Workflow → **What `/sdd` authorizes** 的「It does not authorize `docs/specs/00-prd.mdx` or `design/prototype/`」 | 兩處都把 `design/system/tokens/` 並列進去；否則「視同改畫面」在 `/sdd` 與派工的授權邊界上不成立（屬裁定所說「相關字句同步」）                                                                                                                                                                                                                                                                                                                        |
| `design/system/MASTER.md`                         | 第 26 行（token 的實際值）                                                                                                                                                                                                                             | 改為 `design/system/tokens/tokens.css`（資料色 `data-palette.css`），或 `label-suite-design` skill                                                                                                                                                                                                                                                                                                                                                   |
| `design/system/MASTER.md`                         | 第 178 行（§治理 token 列）                                                                                                                                                                                                                            | 「改什麼」：`design/system/tokens/tokens.css`、`data-palette.css`；「誰可以改」：改這兩個檔視同改畫面，先過 AGENTS.md 的 Ready gate，只有維護者核准的 issue 才動；`design/prototype/assets/` 的兩個入口檔不放 token。「改完要重新驗證」：既有內容加「`frontend/build/fixtures/virtual-design-tokens.css` 的基準同 PR 更新」，並把「重跑 `design-handoff`」標明為**必須手動觸發**（token 不在 prototype 的 tree 裡，交付包的釘選檢查不會提醒，見 T3） |
| `design/system/MASTER.md`                         | §變更紀錄                                                                                                                                                                                                                                              | 新增一列（版本 12），寫 #967 的搬移與治理列改寫                                                                                                                                                                                                                                                                                                                                                                                                      |
| `docs/development/rules/frontend-agent-rules.mdx` | 第 29 行（前提表）、F6 正文第 164 行、正例第 170 行、例外第 171 行、第 173 行                                                                                                                                                                          | 路徑改 `design/system/tokens/`；例外列的「本文件這一類工作不得改 `design/prototype/`」改為「不得改 `design/prototype/` 與 `design/system/tokens/`（改 token 視同改畫面，走 AGENTS.md 的 Ready gate）」                                                                                                                                                                                                                                               |
| `docs/development/rules/frontend-agent-rules.mdx` | §決策紀錄                                                                                                                                                                                                                                              | 新增一列（由新到舊排第一），寫 token 正本搬到 `design/system/tokens/` 與「視同改畫面」，來源 #967；既有決策紀錄列的舊路徑不改                                                                                                                                                                                                                                                                                                                        |

## 文件更新範圍（只改現行文件）

**判斷規則**：一處文字講的是「token 的值在哪裡、改 token 改哪裡」，改指正本；講的是「prototype 頁面載入哪個檔」，**維持原文**——頁面照舊 `<link>` `assets/tokens.css`，那句仍是真的。決策紀錄、ADR 的決策紀錄與「取代了什麼」欄、`openspec/changes/archive/`、打包檔都不改（唯一例外是 `bundle.css` 第 15 行的引用，見下方行號表）。

### 一、行號引用

正本保留原行號（見「檔案設計」一），所以：

| 現在的引用                                                                                                                                                                                                                             | 改成                                                                                                                                                                                                                                                 |
| :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 指向第 1–6 行或第 8–264 行的（`MASTER.md:12` 的 `tokens.css:3`、`MASTER.md:162` 的 `assets/tokens.css:21`、`MASTER.md:170` 的 `assets/tokens.css:90`、`brand.md` 的 17 處、`step-indicator.md:3`、`:30`、`design-gaps.md:66`、`:415`） | 行號不變，路徑一律寫完整的 `design/system/tokens/tokens.css:N`。寫成 `assets/tokens.css:N` 的**必須**改（`SEARCH_BASES` 會把它解析到入口檔）；寫成無前綴 `tokens.css:N` 的，同名解析改了之後也會落到正本，但仍統一改成完整路徑，讀者不必知道解析規則 |
| 指向第 7 行（字型 `@import`，`brand.md:192` 的 `tokens.css:7`）                                                                                                                                                                        | `design/prototype/assets/tokens.css:8`                                                                                                                                                                                                               |
| 指向第 265 行以後（元素規則）                                                                                                                                                                                                          | 入口檔行號 = 原行號 − 255（第 266 行的「Semantic type rules」註解 → 第 11 行，第 267–310 行 → 第 12–55 行），路徑寫 `design/prototype/assets/tokens.css:N`                                                                                           |
| `design/system/artifact/project/components/bundle.css:15` 的 `design/prototype/assets/tokens.css:265-309`                                                                                                                              | 改成 `design/prototype/assets/tokens.css:10-54`。只改這一行註解裡的路徑與行號，`bundle.css` 其他內容不動（維護者 2026-12-08 裁定，比照 #969 的做法；見 T1）                                                                                          |
| `data-palette.css:N`                                                                                                                                                                                                                   | 目前現行文件沒有這種引用；正本與現行檔逐字相同，日後照寫即可                                                                                                                                                                                         |

`MASTER.md:12` 那一列本來就是「原件行號無法重現」的歷史註記，只改路徑不改說法。

### 二、要改的現行文件

| 類別                                                                       | 檔案                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| :------------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| skill（兩份鏡像成對改，只改 token 路徑那幾行，不順手對齊兩份其他既有差異） | `.claude/skills/` 與 `.agents/skills/` 的 `label-suite-design`、`design-system-setup`、`design-handoff`、`content-visualize`、`content-present`、`spec-writing/references` 的兩個 `.tsx` 範本                                                                                                                                                                                                                                                                         |
| agent 定義                                                                 | `.claude/agents/ui-ux.md`、`frontend-developer.md`、`code-reviewer.md`、`slide-generator.md`（`slide-generator.md` 在 `.prettierignore` 裡，照原排版改）                                                                                                                                                                                                                                                                                                              |
| 設計系統                                                                   | `design/system/MASTER.md`、`brand.md`、`design-gaps.md`（正文與行號；既有 G-xx 的歷史段落依其「已修正／歷史」標記判斷）、`components/*.md` 中講取色來源的句子、`artifact/README.md`、`artifact/token-usage.json`（若其旁注寫了路徑）。`pages/*.md` 多半是「頁面載入 `assets/tokens.css`」，依判斷規則多數不改                                                                                                                                                         |
| 規則與架構文件正文                                                         | `docs/development/rules/frontend-agent-rules.mdx`（見治理）、`docs/development/rules/agent-rules.mdx`、`docs/development/rules/agent-hook-contract.mdx`、`docs/development/architecture.mdx` 第 368、378 行（第 545、588 行是決策紀錄，不改）、`docs/development/adr/005-frontend-architecture.mdx` 正文（決策紀錄不改）、`docs/development/workflow/openspec-fullstack-sdd.mdx`、`docs/design-system/brand.mdx`、`docs/development/notecraft/notecraft-visualize.md` |
| 交付流程文件                                                               | `docs/development/workflow/design-handoff.mdx`：第 22 行步驟 4 的輸入改正本；第 42 行「只有 `tokens.css` 變了」那列的說明改寫——正本不在 prototype 的 tree 裡，sha 不會變、`check-handoff-pin` 不會警告，要手動觸發重跑（T3）；第 51 行路徑                                                                                                                                                                                                                            |
| 常駐圖文件                                                                 | `docs/diagrams/architecture/frontend-routes.mdx`（前端骨架節的 token 來源；照常駐文件四條約束，決策紀錄加一列）。它歸 ui-ux 的 `ui-design`，本文件只列出，不代改                                                                                                                                                                                                                                                                                                      |
| 設定                                                                       | `openspec/config.yaml` 第 81 行（`rules.ui-design`）的 token 路徑                                                                                                                                                                                                                                                                                                                                                                                                     |
| prototype 說明                                                             | `docs/prototype/navigation.mdx:154`「即時列舉 `assets/tokens.css` 全部 token」照舊成立（列舉起點仍是入口檔），不改                                                                                                                                                                                                                                                                                                                                                    |
| 前端與 `.notecraft/` 註解                                                  | `frontend/src/styles/theme.css` 第 5 行的完整路徑改正本；只寫檔名 `tokens.css` 的註解（`index.css`、`theme.test.ts`、`tokens-usage.test.ts`、`theme-mapping.ts` 等）照舊成立，不改；`token-aliases.test.ts:18` 記的是 #969 從哪裡刪別名，屬歷史，不改。`.notecraft/components/` 的色票來源註解若寫了 `design/prototype/assets/tokens.css` 作為「色值來源」，改正本                                                                                                    |
| 不改                                                                       | `design/system/handoff/manifest.json`、`handoff/coverage.md`（#967 決定不重跑交付包，`loads` 欄記的是頁面載入的入口檔，仍為真）、`design/system/artifact/project/**`（打包輸出，含 `tokens.json`、各 README 與 `preview.html`；`bundle.css` 只改第 15 行的引用，見上方行號表）、`frontend/src/lib/i18n/locales/*/devGallery.json` 的「prototype tokens.css」畫面文案（畫面不得變，且 prototype 的 `tokens.css` 仍是它的入口）、所有決策紀錄與歸檔                     |

實作時以 `git grep -n "prototype/assets/tokens.css\|prototype/assets/data-palette.css\|assets/tokens.css\|assets/data-palette.css" -- ':!openspec/changes/archive' ':!design/prototype'` 盤點，逐筆依判斷規則歸類；收尾時同一個指令剩下的每一筆都要能歸到「不改」那一列。

## 驗證

| 要證明的                             | 方法                                                                                                                                                                                                                                                                                                                                                                                                  |
| :----------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `virtual:design-tokens.css` 逐字相同 | 常駐測試（上一節）＋驗收時 `shasum -a 256` 基準檔                                                                                                                                                                                                                                                                                                                                                     |
| prototype 畫面不變                   | 沿用 `design-token-mapping`「別名改名後 prototype 畫面不變」的方法：以搬移前 `main` 與本分支各跑 `pnpm prototype`，逐頁、淺深兩主題擷取每個元素的計算樣式（顏色類屬性加 `font-family`、`font-size`、`line-height`、`font-weight`），差異數必須為 0。頁面至少涵蓋 17 個直接 `<link>` `tokens.css` 的頁面與 9 個 `<link>` `data-palette.css` 的頁面（`components-showcase.html` 加 `pages/` 底下 8 頁） |
| 元件展示頁完全相同                   | 同上的計算樣式比對，加上 `#tokens` 區塊的 DOM 文字（token 名稱清單與順序）逐字相同                                                                                                                                                                                                                                                                                                                    |
| `file://` 也解析得到                 | 以 `file://` 開一頁，`getComputedStyle(document.documentElement).getPropertyValue("--color-primary")` 有值、字級與搬移前相同                                                                                                                                                                                                                                                                          |
| 伺服腳本與入口檔一致                 | `node --test scripts/tests/serve-prototype.test.mjs`                                                                                                                                                                                                                                                                                                                                                  |
| 其他讀取者                           | `pnpm --filter frontend test`、`typecheck`、`lint`、`build`；`pnpm test:scripts`；`node scripts/build-design-artifact-tokens.mjs --check`；`node scripts/check-citations.mjs --strict`；e2e、compose 與 docs 站建置由 CI 觸發（docs 站不在 worktree 本機建置，避免污染共用快取）                                                                                                                      |

## 給 spec delta 的提示（planner 決定寫法）

- `design-token-mapping`「建置只取 token 檔的自訂屬性」：兩個來源路徑與兩個缺檔 Scenario 的錯誤訊息改 `design/system/tokens/…`；新增 Scenario「取出結果與搬移前逐位元組相同」；「取出的 token 同時保留淺色與深色」「token 檔含 `--text-meta` 且既有字級不變」的 WHEN 路徑同步；`來源` 補 #967 維護者裁定。
- 「別名改名後 prototype 畫面不變」第 243 行「排除 `assets/tokens.css`」：搬移後 prototype 內已無宣告，計數結果相同；是否改字面由 planner 判斷。
- 是否為「prototype 載入正本、伺服腳本對應、展示頁列舉不變、正本只有宣告」新增 Requirement，由 planner 依可測性決定；本文件的「關鍵情境」可直接對應。

## 常駐文件異動

本次無常駐文件異動（`docs/diagrams/architecture/backend-modules.mdx` 沒有對應的後端模組或基礎建設變動）。`frontend-routes.mdx` 的 token 來源一句由 ui-design 處理，見「文件更新範圍」。

## 資料模型異動

本次無資料模型異動。

## 給使用者的介面說明

本次無共用元件異動（沒有新增或修改 `backend/app/core/`）。

## 權限檢查點

本次沒有端點，沒有角色檢查或欄位遮蔽。測試集答案不外露（Hard Rule 6）：token 檔只有顏色、字型、間距等視覺值，不含任何任務資料或標準答案；伺服腳本新增的掛載只開放 `design/system/tokens/` 這一個目錄、只綁 `127.0.0.1`，不擴大到其他設計文件。任務設定驅動（Hard Rule 5）：不涉及任務類型。

## 技術待決問題

三項都已由 #967 留言「設計階段的維護者裁定（2026-12-08）」定案，本文件各節已照裁定寫。

| #   | 問題                                                                                                                      | 裁定                                                                                                                                      | 落在哪一節                                                    |
| :-- | :------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------ |
| T1  | `bundle.css:15` 引用 `design/prototype/assets/tokens.css:265-309`，入口檔瘦身成 55 行後 `check-citations --strict` 會報錯 | 維護者：比照 #969，只改這一行註解的路徑與行號（改成 `design/prototype/assets/tokens.css:10-54`）；`check-citations.mjs` 不加 skip 條目    | 「文件更新範圍」一、「機器讀取者」的 `check-citations.mjs` 列 |
| T2  | 元件展示頁要維持完全相同，`collectTokenNames()` 必須走進 `@import` 的樣式表                                               | 維護者：照「檔案設計」五修改 `collectTokenNames()`，走進 `href` 含 `tokens.css` 的被匯入樣式表，名稱與順序與現在完全相同；不另加 `<link>` | 「檔案設計」五、「驗證」                                      |
| T3  | `check-handoff-pin.mjs` 只看 `design/prototype/` 的 tree，改正本不會觸發「交付包落後」警告                                | 主 session：不改 `check-handoff-pin.mjs`；`MASTER.md` §治理 token 列與 `design-handoff.mdx` 第 42 行寫明改 token 後要手動重跑交付包       | 「治理規則的放置」、「文件更新範圍」二                        |
