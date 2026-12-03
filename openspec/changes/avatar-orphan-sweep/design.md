# Design

## Context

動機見 `proposal.md` §Why，行為契約見本 change 的 `specs/upload-storage/spec.md` 與 `specs/account-retention/spec.md`。

現況：#916 已落地 `account_avatar_reclaim_candidate`、同步 `AvatarReclaimRepository`、`AvatarReclaimService.reclaim()` 與每日工作 `reclaim_avatar_files`；回收以每個候選一筆短交易、刪前鎖定 `users` 列並重讀 `avatar_url`，以 `UploadStorage.delete(scope, object_key)` 精確刪除。`UploadStorage` 沒有任何列舉介面。

影響做法的限制：

- backend-agent-rules B11：`backend/app/core/upload_storage.py` 目前 394 計數行、`backend/app/modules/account/models/__init__.py` 恰為 400 計數行，`test_size_limits.py` 的 `EXEMPTIONS` 必須維持空；`backend/tests/integration/test_migrations.py` 392 行、`backend/tests/integration/test_upload_storage.py` 385 行，新測試不能再塞進這兩檔。
- B13：所有「現在時間」與預算判斷走注入的 `clock`。B14：整次工作的處理量要有一份總上限。
- 本次沒有 API、UI、錯誤碼或端點授權變更（`api-contract.md`、`ui-design.md`）。後端分層、交易邊界與主要情境以 `system-design.md` §分層與類別、§關鍵情境、§資料模型異動、§給使用者的介面說明為準，下面只寫那幾段沒有定下、或因 B11 必須調整的部分。

## Goals / Non-Goals

**Goals:**

- 列舉、游標、分類與候選寫入的每一步都能用注入時鐘與暫存儲存根目錄在 SQLite、PostgreSQL 重現。
- 新增程式不讓任何受 B11 約束的檔案超過 400 計數行，也不新增 `EXEMPTIONS` 條目。
- 掃描只寫候選與游標；實體刪除仍只有 #916 的回收路徑一個入口。

**Non-Goals:**

- 不改 `AvatarReclaimRepository` 既有方法的行為、候選表欄位或 profile 存檔交易。
- 不提供頭像以外 namespace 的掃描，也不把列舉介面接到任何 HTTP 路徑。
- 不新增每日工作、排程登記、設定欄位或第三方套件。

## Decisions

### D1. 掃描只建立既有回收候選，不自行刪檔

依 `clarification.md` T1 與 `system-design.md` §關鍵情境「首次確認後保留二十四小時並刪前重查」。掃描確認沒有引用時只寫 `account_avatar_reclaim_candidate`，24 小時期限、刪前鎖定重查、`NOT_FOUND` 視為完成與失敗重試全部沿用 `AvatarReclaimService`。期限以 `AvatarReclaimPolicy.eligible_at(confirmed_at)` 計算，與 `ProfileService` 共用同一個 24 小時來源；`AvatarOrphanSweepPolicy` 因此只放 `page_size` 與 `max_objects`，不另設 `retention`（`system-design.md` 類別圖的 `retention` 欄由此收斂）。

替代方案：掃描自行等待並刪除。駁回，因為會出現第二套保留期限與刪前重查，T1 已裁定。

### D2. 列舉放在獨立的 `UploadListing`，不加在 `UploadStorage` 上

`system-design.md` §給使用者的介面說明定了 `list_page(namespace, after, limit)` 的語意；本設計只改它掛在哪個類別。`upload_storage.py` 已 394 計數行，加入四個值物件、列舉演算法與委派方法後必定超過 400。因此：

- 新增 `backend/app/core/upload_listing.py`，內含 `UploadNamespace`、`UploadListCursor`、`StoredUploadObject`、`UploadListPage` 與同步類別 `UploadListing(root)`，方法 `list_page(namespace: UploadNamespace, after: UploadListCursor | None, limit: int) -> UploadListPage`。建構子與 `UploadStorage` 一樣只做 `os.path.abspath`，不寫入。
- 正規名稱規則（owner／namespace segment、裝置名稱、`<batch>-<file>` 物件鍵、`.staged`、`objects`）從 `upload_storage.py` 的私有常數移到 `backend/app/core/upload_paths.py` 成為共用常數，`upload_storage.py` 與 `upload_listing.py` 都從那裡 import，維持單一規則來源且沒有循環 import。`upload_storage.py` 的計數行數不得增加。
- `upload_listing.py` 只 import `upload_paths.py` 與 `upload_storage.py` 的例外類別（`UploadValidationError`、`UploadStorageError`）；`upload_storage.py` 不 import `upload_listing.py`。

列舉規則（照 `system-design.md` 該節，補上可測的細節）：

| 項目                 | 規則                                                                                                                                                            |
| :------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 排序                 | `owner_key ASC, object_key ASC`；物件鍵是固定長度的 `<batch>-<file>`，所以等同 batch、檔名兩層字典序                                                            |
| `after`              | 只回嚴格大於 `(after.owner_key, after.object_key)` 的物件                                                                                                       |
| `limit`              | 1 到 1000 的整數（介面上限 1000）；`bool` 與範圍外的值丟 `UploadValidationError`                                                                                |
| 回傳                 | `items` 最多 `limit` 筆；`complete=True` 表示 `items` 最後一筆之後已沒有物件；`next_cursor` 為最後一筆或 `None`                                                 |
| 略過，不算錯         | 批次中的 `.staged`、沒有 `objects` 目錄的批次、空的 owner 或批次目錄                                                                                            |
| 空頁                 | 儲存根目錄或 namespace 目錄不存在：`items=()`、`complete=True`，不建立目錄                                                                                      |
| `UploadStorageError` | owner、batch、物件名稱不符正規規則；任何一層是符號連結、不是目錄或權限不私有；`objects` 內不是單一連結的私有一般檔案；`OSError`。訊息只用固定原因字串，不含路徑 |
| 記憶體               | 每一層以串流方式讀目錄項，只保留大於起點的最小 `limit` 個名稱，不把整個目錄載入                                                                                 |

物件檢查重用 `upload_paths.check_upload_directories` 與 `upload_file_identity`，不另寫第二套安全檢查，也不開啟檔案內容。

替代方案：（a）把 `UploadStorage` 的驗證輔助（`_ValidationReader` 等）搬出去騰出行數，再把 `list_page` 掛回 `UploadStorage`。駁回，因為要搬動與本 change 無關的上傳驗證程式。（b）在 `EXEMPTIONS` 加條目。駁回，B11 要求新增條目附 issue 與理由，且本處有不需豁免的做法。

### D3. 單列持久游標以比較後寫入保護

依 `system-design.md` §資料模型異動與 `data-table-dictionary.mdx` 的 `account_avatar_orphan_scan_cursor`。狀態只看兩欄：

| 狀態         | `last_completed_at`               | `owner_key`／`object_key`    |
| :----------- | :-------------------------------- | :--------------------------- |
| 沒有列       | —                                 | —                            |
| 一輪進行中   | `NULL`                            | 空（剛開始）或最後已提交物件 |
| 上一輪已完成 | 有值，且不早於 `cycle_started_at` | 兩欄皆空                     |

- `start_cycle(now)`：沒有列時以方言原生 `INSERT ... ON CONFLICT DO NOTHING` 建立；上一輪已完成時以條件式 `UPDATE`（`WHERE last_completed_at` 等於讀到的值）設 `cycle_started_at=now`、`last_completed_at=NULL`、位置清空。之後 commit。
- `advance_cursor(previous, current, now)` 與 `complete_cycle(previous, now)`：條件式 `UPDATE`，`WHERE scope='profile-avatar' AND last_completed_at IS NULL AND (owner_key, object_key)` 與 `previous` 相同（兩欄用 null-safe 比較）。影響列數為 0 代表另一個執行已移動游標，視為寫入衝突。
- CHECK：`scope = 'profile-avatar'`、`owner_key` 與 `object_key` 同時為空或同時有值、`last_completed_at IS NULL OR last_completed_at >= cycle_started_at`。

替代方案：`SELECT ... FOR UPDATE` 鎖游標列。駁回，因為 SQLite 沒有列鎖，而比較後寫入兩種資料庫語意相同，也不延長任何鎖。

### D4. 每個物件一筆短交易，判斷順序固定

依 `system-design.md` §分層與類別的交易邊界、`clarification.md` Q1、T3、T4。列舉在交易外；每個物件依下列順序在一筆交易內完成：

1. 解析 `owner_key`：必須是 32 個小寫十六進位字元且 `UUID(hex=owner_key).hex == owner_key`。不符就是對不到帳號，跳到第 4 步，不碰 `users`。
2. 以既有 `AvatarReclaimRepository.lock_user_and_get_avatar(user_id)` 鎖定並重讀目前頭像（PostgreSQL 列鎖、SQLite 條件式 `UPDATE` 寫鎖，與回收完全相同）。回 `None` 代表沒有帳號列，跳到第 4 步。這取代 `system-design.md` 類別圖中掃描 repository 自己的 `lock_owner_and_get_avatar`，避免同一個鎖定語句寫兩份。
3. 以 `AvatarReference.parse(avatar_url)` 判斷：`object_key` 相同為「仍引用」；`avatar_url` 為空（含匿名化帳號）或無法解析為「沒有引用」，呼叫 `insert_candidate_if_absent(user_id, object_key, confirmed_at=now, eligible_at=policy.eligible_at(now))`，以方言原生 `ON CONFLICT DO NOTHING` 寫入，沿用 `avatar_reclaims.py` 既有的方言 insert 選擇，不複製第二份。無法解析視為沒有引用，與 `AvatarReclaimService` 的判斷一致。
4. `advance_cursor(previous, current, now)`，然後 commit。

鎖定順序與 profile 存檔、回收相同（`users` 列 → 候選），游標只有掃描會寫，所以不會與其他交易形成相反的鎖序。`is_write_conflict(error)` 或 D3 的影響列數為 0：rollback、`scanFailed` 加 1、停止本次掃描。其他例外：rollback 後往外丟，task 失敗，游標停在上一個已提交物件。

### D5. 共享 240 秒預算、先回收再掃描、總量有上限

依 `clarification.md` T5、T6 與 B14。`reclaim_avatar_files` 以注入時鐘算一次 `deadline = now + AvatarReclaimPolicy.time_budget`，先呼叫 `AvatarReclaimService.reclaim(deadline=deadline)`，再呼叫 `AvatarOrphanSweepService.sweep(deadline)`。`reclaim` 增加 keyword 參數 `deadline: datetime | None = None`；為 `None` 時沿用現在的 `started + time_budget`，既有呼叫與測試不變。

`AvatarOrphanSweepPolicy` 預設 `page_size=500`、`max_objects=20000`，`__post_init__` 拒絕非正整數與超過介面上限 1000 的 `page_size`。每次呼叫 `list_page` 前取 `min(page_size, max_objects - processed)`；每個物件開始前檢查 `clock() >= deadline` 與 `processed >= max_objects`。頁的 `complete=True` 且該頁物件都已提交時呼叫 `complete_cycle` 並結束，不在同一次執行開新的一輪。

替代方案：另登記一支每日工作。駁回，T5 已裁定，也避免第二個 300 秒上限與先後順序問題。

### D6. 固定欄位 log

`tasks.py` 的 `avatar_reclaim_line` 改為接收回收與掃描兩個 outcome，在既有七個欄位後依序追加 `scanProcessed`、`scanReferenced`、`scanConfirmed`、`scanUnknownOwner`、`scanPages`、`scanFailed`、`scanComplete`。`AvatarOrphanSweepOutcome` 的欄位定義：

| 欄位               | 計入                                               |
| :----------------- | :------------------------------------------------- |
| `scanProcessed`    | 已提交判斷的物件數，等於下三欄之和                 |
| `scanReferenced`   | 仍是目前頭像，只推進游標                           |
| `scanConfirmed`    | 確認沒有引用，不論候選是新建或已存在               |
| `scanUnknownOwner` | owner 不是帳號識別格式或沒有帳號列                 |
| `scanPages`        | 讀到的非空列舉頁數                                 |
| `scanFailed`       | 列舉故障或寫入衝突而停止掃描的次數，一次執行最多 1 |
| `scanComplete`     | 本次執行走到一輪尾端並記錄完成                     |

既有的 `complete` 仍只表示到期候選回收是否完成。log 不寫 owner、物件鍵、路徑或例外訊息。

### D7. 檔案位置依 B11 安排

| 內容                                                                              | 位置                                                                                                                      | 理由                                                                                                                                                                                                         |
| :-------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AccountAvatarOrphanScanCursor` model                                             | `backend/app/modules/account/models/avatar_reclaims.py`                                                                   | `models/__init__.py` 已 400 行，re-export 新檔會超過；`avatar_reclaims.py` 已被 `__init__.py` import，mapper 自動登記。repository 從 `app.modules.account.models.avatar_reclaims` import，`__init__.py` 不動 |
| `AvatarOrphanSweepRepository`                                                     | 新檔 `backend/app/modules/account/repository/avatar_orphan_sweeps.py`，由 `repository/__init__.py` 匯出                   | 與 `backend-modules.mdx` 規劃相同                                                                                                                                                                            |
| `AvatarOrphanSweepService`、`AvatarOrphanSweepPolicy`、`AvatarOrphanSweepOutcome` | 新檔 `backend/app/modules/account/service/avatar_orphan_sweep.py`，由 `service/__init__.py` 匯出                          | 與 `backend-modules.mdx` 規劃相同                                                                                                                                                                            |
| 列舉                                                                              | 新檔 `backend/app/core/upload_listing.py`                                                                                 | D2                                                                                                                                                                                                           |
| migration                                                                         | 新檔 `backend/alembic/versions/<revision>_create_account_avatar_orphan_scan_cursor.py`，`down_revision` 為 `6ce3b91e00c7` | B11 不約束 `alembic/versions/`                                                                                                                                                                               |

`backend-modules.mdx` 目前寫「`__init__.py` re-export 新檔 `avatar_orphan_sweeps.py` 的 `AccountAvatarOrphanScanCursor`」、`UploadStorage.list_page`、`lock_owner_and_get_avatar` 與「整頁完成業務核對並提交後才保存下一游標」，都依本設計由實作角色校正（游標以每個物件為單位提交，見 D4）。

### D8. 驗證分層與部署 smoke

- 純檔案系統的 `list_page` Scenario 以一組 integration 測試覆蓋，不做雙資料庫參數化；值物件與上限的驗證放 unit。
- 會讀寫資料庫的 `account-retention` Scenario 全部在 SQLite 與 PostgreSQL 各跑一次（B7）。並行替換與掃描在 PostgreSQL 以兩個連線與列鎖重現提交順序，在 SQLite 以單一 writer 與條件式寫入驗證相同的可觀察結果，沿用 `test_profile_avatar_transactions.py` 的做法。
- 中途失敗以注入在第 3 個物件提交前丟例外的 repository 替身重現；寫入衝突以另一個連線先移動游標重現 D3 的影響列數為 0。
- 既有 CI compose job 的 Lite（SQLite）與正式（PostgreSQL）頭像 smoke 已在同一 owner 下放一個沒有候選的 `c` 物件。執行 `reclaim_avatar_files` 後，除了既有斷言，另斷言 log 同一行含 `scanFailed=0` 與 `scanComplete=true`、`c` 物件有一筆候選且 `eligible_at - detached_at` 為 24 小時、檔案仍在。這驗證非 root 的 worker 能在部署 volume 上列舉。

## Risks / Trade-offs

- [Risk] 私有範圍內一個非正規或不安全的項目會讓每次掃描在同一位置停止 → T7 已接受；`scanFailed=1` 與 `scanComplete=false` 每天出現在 log，`local-development.mdx` 說明 `profile-avatar` 只能有應用程式寫入的內容。回收到期候選不受影響。
- [Risk] 到期候選很多時回收可能用完 240 秒，掃描當天沒有進度 → T5 已接受先回收；掃描位置持久保存，回收量下降後自然接續。
- [Risk] 單一 owner 目錄有大量沒有定稿物件的批次時，一次 `list_page` 要掃過很多目錄項才能湊滿一頁 → 記憶體只保留 `limit` 個名稱；時間由 270／300 秒排程上限兜底，被中止時游標停在上一個已提交物件。
- [Risk] 提交中或結果不明的新物件會先被記為首次確認 → 刪除前回收會再鎖定重查，屆時已成為目前頭像就只移除候選（T4）；實際刪除不早於確認後 24 小時。
- [Risk] `users.avatar_url` 為無法解析的舊值時，該 owner 的物件會被視為沒有引用 → 與既有回收判斷一致；這種值的頭像本來就無法經本人頭像端點讀取。
- [Risk] 兩個執行同時跑（例如手動觸發與排程重疊）→ D3 的比較後寫入讓落後的一方得到衝突並停止，候選以 `ON CONFLICT DO NOTHING` 寫入不會重複。
- [Trade-off] 一輪中新增在游標之前的物件要到下一輪才被發現（T6），最長延遲約為一輪所需天數加 24 小時。

## Migration Plan

1. 部署新的 Alembic revision，建立空的 `account_avatar_orphan_scan_cursor`；SQLite 與 PostgreSQL 都驗證 upgrade、downgrade、再 upgrade。新表沒有 FK，不需回填。
2. 部署後端與 worker。第一次每日工作在回收到期候選後建立游標並開始第一輪；既有孤兒檔最早在被掃到後 24 小時、下一次每日工作時刪除。
3. 程式回滾：先停 worker，再回到前一版程式。舊版不讀游標表，掃描建立的候選仍是合法候選，舊版回收會照常在刪前重查後處理，不需清理。
4. schema 回滾：確認不再需要續跑位置後執行 Alembic downgrade 刪除游標表。downgrade 只失去掃描位置，不刪候選或檔案；之後重新升級會從頭開始新的一輪，已存在的候選因 `ON CONFLICT DO NOTHING` 保留原時間。
