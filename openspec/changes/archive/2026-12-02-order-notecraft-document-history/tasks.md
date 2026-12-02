# Tasks

## 1. 重排既有歷史紀錄

- [x] 1.1 按設計 D1 重排 25 份一般文件的決策紀錄。逐表檢查日期欄降序、原列多重集合、同日原序，並逐字比對表頭與表外內容。 [@technical-writer]
- [x] 1.2 按設計 D1、D2 重排規格 04-02、06-02、07-01 的變更紀錄。各頁按原欄位加一列 #897，更新 `updatedAt` 為該列日期。比對原列與同日順序，確認三筆新列的日期與來源連結，並逐字核對產品規則、章節錨點、Scenario 和現有標示。 [@technical-writer]

## 2. 規格與文件站整合驗證

- [x] 2.1 對照基準 `4bb35f0d` 與實作提交，驗證範圍只有 28 個目標文件，使用 `python3 /tmp/label-suite-895-delivery/verify-897.py --base 4bb35f0d --head HEAD` 或同等重現方法核對 564 筆保留列與三筆 metadata 修訂。檢查八筆現行行號引用、章節錨點與歷史驗收快照，依設計 D3 留證。執行 `node scripts/check-specs.mjs docs --base 4bb35f0d`、`node scripts/check-citations.mjs --strict`、`pnpm check:flows`、`pnpm check:er`、`scripts/check-changed.sh --range 4bb35f0d..HEAD` 及 `git diff --check 4bb35f0d..HEAD`。 [@technical-writer]
- [x] 2.2 從本工作樹以 `pnpm exec notecraftapp build docs --rebuild` 建置，並以 `pnpm exec notecraftapp serve docs --port 4397 --no-watch --no-open` 啟動獨立唯讀預覽。使用 `verify-897-preview.mjs` 和已擷取的 `897-baseline-browser.json` 或同等 DOM 比對，驗證 `http://127.0.0.1:4397/notes/development/architecture#決策紀錄` 回應成功，51 筆日期降序、10 個日期、137 個連結、表格內容與同日序列符合設計 D3。 [@technical-writer]

## Workflow follow-up

- 提交規劃產出供獨立審閱。實作後由獨立審查與驗收記錄上述結果及可重現步驟，再依專案流程歸檔。
