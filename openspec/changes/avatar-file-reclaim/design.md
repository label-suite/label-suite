# Design

## Context

動機見 `proposal.md` §Why。既有頭像儲存把目前引用放在 `users.avatar_url`，私有物件由 API process 寫入；既有每日維護工作由 Celery worker 以 sync session 執行，使用 `default` 佇列、分批確認與 300 秒上限。API 與 worker 的資料庫 session 彼此獨立，目前只有 API 掛載私有 uploads volume。

本次不改 HTTP contract 或 UI。後端設計以 `system-design.md` §分層與類別、§關鍵情境、§資料模型異動及§給使用者的介面說明為準；`api-contract.md` 與 `ui-design.md` 都明確為無變更。

## Goals / Non-Goals

**Goals:**

- 讓頭像引用解除與回收候選在同一筆交易提交，並以可注入時鐘固定 24 小時保留期限。
- 讓每日工作只依已提交候選、目前頭像參照與本人私有 scope，安全且冪等地回收單一物件。
- 沿用既有每日工作界線，在 SQLite 與 PostgreSQL 都能分批、重跑並留下只有計數的證據。
- 讓 Lite 與正式部署的 worker 使用各自 API 的同一份私有 uploads volume。

**Non-Goals:**

- 不掃描沒有候選的檔案，不新增儲存列舉介面或持久掃描游標；完整孤兒掃描由 #930 處理。
- 不立即或非同步觸發使用者存檔後的實體刪除，也不新增手動清理入口。
- 不修改頭像 API、回應欄位、錯誤碼、前端畫面或業務需求文件。

## Decisions

### D1. 存檔交易只建立回收候選

依 `clarification.md` Q1，`ProfileService` 在鎖定本人 `users` 列並讀取舊 `avatar_url` 後，以同一個 async transaction 更新目前引用並插入 `account_avatar_reclaim_candidate`。實體檔 I/O 不進這筆交易，也不在 commit 後由請求排送另一支 task；這直接套用 `system-design.md` §關鍵情境「替換或移除頭像只建立本人舊檔的回收候選」。

候選以 `user_id` 與 `object_key` 為複合主鍵。舊值為空、無法辨識的 legacy 值或與新值相同時不插入；同一物件再次解除引用時，以 SQLite 與 PostgreSQL 都支援的 `INSERT ... ON CONFLICT DO UPDATE`，將 `detached_at` 與 `eligible_at` 各自原子更新為新舊較晚值。不得捕捉 `IntegrityError` 當作正常分支，因為 PostgreSQL 的交易會因此進入失敗狀態。交易明確未提交時，引用與候選一起 rollback；提交結果不明時不根據例外補寫或刪除任何檔案。

### D2. 保留期限在候選建立時計算

依 `clarification.md` Q2，存檔交易以注入的 UTC `now` 同時設定 `detached_at` 與 `eligible_at`，後者固定為前者加 24 小時。repository 只選取 `eligible_at` 不晚於工作時鐘的候選；較晚的再次解除會把兩個時間一起往後更新，較早或相同時間的重試不會把期限提早。這對應 `system-design.md` §資料模型異動與 SD-Q2。

每日觸發使正常實際刪除時間落在解除引用後 24 至 48 小時。測試以注入時鐘明確覆蓋 23 小時 59 分仍保留及恰好 24 小時可處理，不使用等待真實時間的測試。

### D3. 只有已提交候選是刪除入口

依 `clarification.md` Q3，worker 只查詢資料庫可見的已提交候選。最多 500 筆只是一批候選讀取量，每個候選各自一筆短交易；同步 `AvatarReclaimRepository.lock_user_and_get_avatar` 是 worker 鎖定使用者列並讀目前頭像的唯一擁有者。若目前仍引用相同 `object_key`，就移除候選但保留檔案，否則才呼叫精確刪除。這對應 `system-design.md` §關鍵情境「到期候選只回收已解除引用的本人私有檔案」與「並行替換、移除與回收仍保留現用頭像」。

PostgreSQL 使用既有列鎖，SQLite 使用既有條件式 `UPDATE` 寫鎖與 busy timeout。profile 寫入與回收都先鎖本人列再 fresh read，因此實際提交順序決定結果。提交結果不明的新檔若沒有候選，不會被工作看見或刪除。

### D4. 本次不建立全量孤兒掃描能力

依 `clarification.md` Q4，資料模型只有 `account_avatar_reclaim_candidate`，`UploadStorage` 只增加單物件 `delete`，不增加 `list`、`list_page` 或其他列舉介面；worker 不走目錄、不比對全站引用，也不保存持久掃描游標。功能上線前的孤兒檔、結果不明且未提交候選的新檔及補償中止檔都安全滯留，交由 #930。

這是已定範圍，不在本 change 內保留條件分支、替代實作或相關測試。

### D5. 單物件刪除以 scope 與完整 object key 定址

依 `system-design.md` §給使用者的介面說明，擴充既有 `UploadStorage`，介面固定為 `delete(scope: UploadScope, object_key: str) -> UploadDeleteOutcome`。只有目標 batch 目錄或檔案不存在回 `NOT_FOUND`，安全刪除回 `DELETED`；儲存根目錄、namespace 或 owner 目錄不存在或不安全，任何一層為符號連結，以及權限、I/O 或未知結果，都丟不帶路徑的 `UploadStorageError`。因此部署掛載遺失不會被誤判為清理完成；檔案已刪但資料庫 commit 失敗的重試仍能以 `NOT_FOUND` 完成候選。

service 只能以候選 `user_id` 建立固定的 `profile-avatar` scope，不接受 task 參數、HTTP input、路徑、owner、namespace 或萬用字元。`UploadStorageError` 時只 rollback 該候選的短交易、保留候選並計入 `failed`。service 以 `(eligible_at, user_id, object_key)` 的固定大小 keyset cursor 記住本次最後嘗試的候選，查下一批時只取排序鍵嚴格較晚的列，因此失敗候選在同一次工作自然略過、下次每日工作仍會從頭重試；成功或 `NOT_FOUND` 才移除候選。

### D6. 沿用每日工作分批與可觀測性界線

頭像回收在 `app.worker.DAILY_JOBS` 與 `TASK_MODULES` 以字串登記為第六支 account 每日工作，使用 `default` 佇列、270 秒 soft limit、300 秒 hard limit 與既有 retry／fixed-field log。service 與 `RetentionPolicy` 一樣使用 240 秒內部預算，以 `eligible_at`、`user_id`、`object_key` 穩定排序，每批最多讀取 500 筆並以同一組欄位作 keyset cursor，每個候選各自 commit；注入時鐘超過預算時回報 `complete=false`，下次從剩餘候選繼續。

task 固定寫一行 `avatarReclaim processed=... deleted=... missing=... still_referenced=... failed=... batches=... complete=...`。每個嘗試處理的候選計入 `processed`；`DELETED` 計入 `deleted`，`NOT_FOUND` 計入 `missing`，目前仍引用計入 `still_referenced`，`UploadStorageError` 計入 `failed`。task log 不寫 `user_id`、`object_key`、路徑、檔案內容或例外訊息；沒有 API 可觸發或查詢工作。常駐分層與主要情境依實作校正 `docs/diagrams/architecture/backend-modules.mdx`。

### D7. WorkerSettings 與兩種 compose 共用私有 volume

`upload_storage_root` 從只供 API 的 `Settings` 欄位移至 `WorkerSettings`，讓 `Settings` 繼承同一欄位且 API 行為不變。worker assembly 用該設定建立 `UploadStorage`，不從 API process 傳遞物件或檔案描述符。

`docker-compose.yml` 與 `docker-compose.prod.yml` 的 worker 都設定 `UPLOAD_STORAGE_ROOT=/app/uploads`，並掛載與同檔案 API service 相同的 `label-suite-uploads:/app/uploads`。volume 不新增到 scheduler、frontend、database 或其他 service；Lite 與正式部署仍各自建立同名但部署隔離的 volume。

### D8. Schema 只由 Alembic 建立且雙資料庫共用

新增 migration 建立候選表、複合主鍵、CASCADE FK、`eligible_at` 索引與期限不早於解除時間的 CHECK；使用共用 `UtcDateTime`，不採 PostgreSQL 專屬型別、部分索引或 `SKIP LOCKED`。字典與 ER 已先完成規劃，實作後依實際 revision 校正並執行 `pnpm check:er`。

第 2 群組的業務整合測試以 SQLite 與 PostgreSQL 各跑一次，覆蓋替換、移除、時間邊界、同物件設回、replace-vs-reclaim 兩種提交次序、檔案已不存在、儲存故障後繼續、未知提交、跨帳號隔離與重跑；unit 測試以超過 1000 個失敗候選證明本次執行只保留固定大小的 keyset cursor。純檔案系統的 `UploadStorage.delete` Scenario 不依賴業務資料庫，以一組測試覆蓋，不做雙資料庫參數化；測試不加入全量掃描、列舉或持久掃描游標案例。

## Risks / Trade-offs

- [Risk] 每日節奏使檔案在滿 24 小時後仍可能多保留接近一天 → 以 24 至 48 小時為已接受界線，監控固定計數與 `complete`，不在請求路徑加入額外刪除。
- [Risk] 檔案刪除成功但資料庫 commit 失敗，候選會再次出現 → 精確刪除將不存在視為完成，下一次工作移除候選。
- [Risk] 檔案刪除成功但該候選的資料庫 commit 失敗，候選會再次出現 → 下一次以 `NOT_FOUND` 冪等完成，不猜測或跨 scope 補償。
- [Risk] PostgreSQL 上多個 worker 可能同時讀到候選 → 每個候選刪除前鎖本人列並重讀引用；第二次刪除只會得到 `NOT_FOUND`。
- [Risk] SQLite 的資料庫級寫鎖會放大長交易阻塞 → 每個候選各自一筆短交易並沿用 5 秒 busy timeout；衝突只保留該候選，下次每日工作重試。
- [Risk] 系統性儲存故障可能讓同一批多個候選逐一失敗 → 固定大小的 keyset cursor 讓本次執行越過已嘗試候選而不累積 SQL 排除式，工作仍會在 240 秒預算內嘗試其餘候選；所有失敗候選都保留，`failed` 與 `complete=false` 讓部署者看見殘餘工作。
- [Risk] 未提交候選的孤兒檔不會被本次回收 → 明確交由 #930；本次不以安全性較低的全目錄掃描擴張範圍。
- [Risk] worker 未掛載 API volume 會讓儲存 root 缺失 → root 缺失回 `UploadStorageError` 而非 `NOT_FOUND`；兩份 compose、CI 靜態斷言與部署 smoke test 都驗證 API／worker 掛載同一 volume。

## Migration Plan

1. 先部署可逆 Alembic migration，建立空的 `account_avatar_reclaim_candidate` 表與索引；SQLite 與 PostgreSQL 都先執行 upgrade 驗證。
2. 部署後端程式與兩份 compose 設定，使 API 可寫候選、worker 可讀同一私有 volume，並登記每日頭像回收工作。新表初始為空，因此不會掃描或刪除既有孤兒檔。
3. 在第 2 群組驗證兩種資料庫的 migration、候選交易與回收 Scenario；部署驗證則以 SQLite 的 Lite 與 PostgreSQL 的正式 compose 各建立一筆過期候選，執行每日工作並確認檔案消失，再核對固定欄位 log。
4. 若應用程式需要回滾，先停用新版 API 與 worker，再回滾程式。候選表可暫時保留，舊版不會讀取它；已記錄候選也不代表檔案已刪。
5. 確認不再需要新版重試狀態後才執行 Alembic downgrade 刪表。downgrade 可還原 schema，但會失去未處理候選；回滾流程不得把候選消失解讀為實體檔已刪除。
