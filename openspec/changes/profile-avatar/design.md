# Design

## Context

#867 的個人資料表單、#758 的私有儲存以及兩種部署的 `users.avatar_url` 已就緒。個人資料和外殼以不同查詢載入，需要在單一儲存成功後反映同一版本。使用者情境及接手範圍見 [proposal.md](./proposal.md)，技術裁定見 [clarification.md](./clarification.md)。

## Goals / Non-Goals

設計目標是讓本人已提交的圖片跨裝置一致可讀，並在兩種資料庫、兩種部署及舊版文字客戶端上維持同一組交易與存取限制。#866 使用既有資料欄位和私有儲存介面。已提交且解除引用的檔案由後續 #916 回收；本次仍負責自己的失敗批次。

## Decisions

1. **文字沿用 PATCH，有頭像異動才使用 PUT。** 分開 JSON 與 multipart，既有客戶端可繼續提交原本兩個欄位。把上傳與改名拆成兩次請求會讓姓名在圖檔失敗時先寫入。PUT 內合併三項，回傳與 PATCH 相同的九欄資料。三個 profile、五個 session 操作的精確欄位及一個檔案 GET 依 [API 契約](./api-contract.md#端點總覽)。
2. **在授權後驗證整個 multipart 請求與每個檔案。** 只為頭像精確路徑在共用 nginx 容許 6 MiB，保留轉送標頭、安全標頭與其他路徑原限制。API 即使沒有 Content-Length 也在收到超額位元組時停止，釋放 parser 暫存。實際 JPG、PNG、WebP 內容與相符副檔名以有界讀取驗證，限制檔案 5 MiB；不依副檔名、客戶端 MIME 或魔數單獨決定，也不把整張像素畫布放進記憶體。校驗項目見[系統設計「表單、圖片與讀取位置」](./system-design.md#表單圖片與讀取位置)。
3. **由本人資料列界定可讀的檔案與版本。** 帳號 service 保存私有參照，從登入者與當前參照產生不透明版本；讀取重新授權並核對 DB 中的版本，才開啟私有檔，依可信格式回傳原始位元組。直接給公開媒體網址無法在換圖時撤銷舊版；由路徑或外部網址解釋歷史資料也會擴大檔案邊界。詳見[系統設計「權限檢查點」](./system-design.md#權限檢查點)與 [API 契約的讀圖操作](./api-contract.md#getcurrentprofileavatar)。
4. **鎖定並重新讀取本人資料列，service 僅提交一次。** PUT 先在專屬批次準備合格圖片，PATCH 與 PUT 共用更新邏輯、只處理各自帶來的欄位。SQLite 的寫入鎖與 PostgreSQL 的列鎖都在套用更新前生效。已確認失敗則回復當次批次；提交結果未知或提交後傳送回應失敗時，已發佈內容保持可讀，避免刪除實際上已被引用的檔案。單看當前參照不足以推知先前提交結果。詳見[系統設計「交易與並行」](./system-design.md#交易與並行)與[舊頭像回收裁定](./system-design.md#舊頭像回收裁定)。
5. **上傳與下載共用 Orval mutator。** 原始 FormData 的 Content-Type 與 boundary 交給瀏覽器。下載依產生的操作與宣告的二進位成功回應回傳 Blob；非成功回應先走既有錯誤與登入延續。直接設定圖片來源為 API 網址會繞過 A6 的認證、取消與逾時。其他 JSON/204 繼續遵循 A8，成功 JSON 固定 `Success` 及 `Content-Language: en`，錯誤依既有語言協商，UI 狀態與核可提示依介面語言。見[API 契約](./api-contract.md#登入狀態的回應)、clarification P1。
6. **區分草稿、帳號版本與顯示網址。** 草稿隨表單卸載捨棄；已存圖片以帳號與版本區分查詢，顯示中的兩處共用 Blob，各自釋放自己的物件網址。純 CSS 隱藏仍可能啟動讀取，所以只在桌面使用者區實際展開或設定頁正在顯示已存圖時啟用。決定是否回填時再次核對身分與操作，保護 profile、session 兩組資料與提示。登出／換帳號取消讀取並清理已失效圖片。元件位置、斷點、讀取時機與錯誤回饋見 [UI 設計](./ui-design.md#資料來源)及 clarification P2。

## Risks / Trade-offs

- 對 response 使用封閉式 schema 的客戶端會拒收第五／第九欄。同步兩份 OpenAPI、Orval 與精確鍵集合的檢查，文字 PATCH 與既有識別欄位維持相容。
- 代理預設大小可能先擋住合法圖片。正式版、Lite 均從真實 nginx 公開入口測邊界，另從 ASGI 測分段超限與暫存釋放。
- 快速換圖、換帳號與交易結果未知時，畫面與檔案可能被較早回應覆寫。用可控制順序的讀寫與失敗案例檢查兩組快取、舊版本拒絕及已確認內容可重讀。
- 無引用舊圖暫時佔用私有 volume。Q1 已將實體回收交給 [#916](https://github.com/label-suite/label-suite/issues/916)；#866 以提交後舊 URL 立即回 404 驗收。

## Migration Plan

沿用現有欄位與 volume，無 Alembic migration。舊值 NULL 或無法辨識時對外回 null，前端可讀缺少新欄位的舊快取。先部署能接受原 JSON PATCH、新 PUT 及新版回應的後端與 nginx，再開啟新版前端；舊版外部封閉式消費端須同步更新 response schema。回滾先回退前端、再回退後端與 nginx；保留資料列及私有卷，回復此版本後仍能讀到已提交圖片。
