# Proposal

## Why

個人設定與登入後側欄目前只顯示姓名縮寫。#867 已交付個人資料表單，#758 已交付私有檔案儲存；#866 接手 01-04 剩下的七項頭像驗收，讓使用者能預覽自己的照片，決定儲存後，在下次登入仍能看到同一張圖。

## What Changes

- 在「個人資料」同一張表單選取、預覽或移除頭像。離開、換頁或重新整理即捨棄未儲存的變更，側欄持續顯示上次儲存的圖。成功儲存後，設定頁與桌面展開側欄立刻同步。沒有自訂圖時使用本人姓名縮寫。
- 接受 JPG、PNG、WebP，單檔最大 5,242,880 bytes（畫面文案「5 MB」）。任何尺寸或長寬比的合格圖片皆可儲存，由畫面等比例縮放。選到不支援或過大的檔案，顯示核可的限制說明，停用「儲存」。伺服器另查驗實際圖片內容與大小。
- 純文字編輯沿用 JSON PATCH。有頭像異動才以一次 multipart PUT 提交姓名、聯絡方式與替換或移除動作，三欄屬於同一筆交易。驗證失敗或資料庫明確拒絕提交時，三欄都維持前值，清理本次新檔；若提交結果未知，保留可能已生效的檔案，顯示可重試訊息並保留草稿。只有確認成功才同步畫面；換帳號後，前一帳號的遲到回應不得更新目前帳號的個人資料或登入狀態快取。
- 同一路徑新增私有圖片 GET。本人只能讀自己的當前版本；替換或移除一經提交，舊網址與他人版本一律回相同的 404。檔案內容經共用 API client 讀取，畫面用回傳的圖片物件顯示。登入與個人設定僅提供伺服器產生的相對版本網址或 `null`。
- **BREAKING** 使用舊版封閉式 response schema 精確驗證欄位的消費端，需接受新增的 `avatarUrl`。個人資料由八欄增為九欄，登入狀態的 `data.user` 由四欄增為五欄。既有路徑、operationId 與文字 PATCH 請求相容；舊帳號沒有圖時回明確的 `null`，畫面遇到缺少新欄位的舊快取時亦能顯示縮寫。

## Capabilities

### New Capabilities

無。

### Modified Capabilities

- `account-profile` — 定義選圖、移除、草稿、儲存與有權讀取的當前圖片。 `getCurrentProfile`、`updateCurrentProfile` 及新增的 `updateCurrentProfileAvatar` 均回相同九欄個人資料；新增 `getCurrentProfileAvatar` 提供本人圖檔。
- `app-shell-sidebar` — 桌面展開的使用者區顯示已儲存的本人頭像；儲存立即生效，收合與手機版沿用既有配置。
- `account-login` — 密碼登入 `createSession` 與 Google 登入 `createGoogleSession` 的成功回應均採五欄本人白名單。
- `auth-guard` — `getCurrentSession` 回當前登入者的 `id`、`name`、`email`、`role` 與 `avatarUrl`。
- `login-session` — `createSessionRefresh` 沿用同一份五欄投影，續期時回目前頭像。
- `self-registration` — `createRegistrationVerification` 成功建立帳號時，第五欄明確回 `null`；註冊受理的 202 及錯誤回應維持既有白名單。
- `dashboard` — 更新目前登入者的五欄白名單。儀表板只有既有身分查詢；有自訂頭像且桌面使用者區可見時，容許外殼額外讀本人版本圖片。此請求只傳回圖片，首頁無須另外查個人資料，仍不得取得任務、資料集或答案。
- `frontend-api-client` — 共用 HTTP 出口依請求格式處理 JSON 或 multipart，讓瀏覽器設定檔案表單的 boundary；透過同一出口取得私有圖片的二進位成功回應。沿用憑證、語言、寫入 CSRF、取消、登入延續及共用錯誤處理。

## Impact

- **產品與來源。** 角色及本人讀寫上限依 PRD §使用者角色、§權限矩陣、§範圍內。驗收依 01-04 §業務流程「改個人資料」、§個人資料 › 頭像、§資料欄位、§卡控機制、§邊界情況、S11–S16、S62 及已確認 Q5、Q8、Q10；側欄依 07-01 §導覽項目與可見性、§不同螢幕寬度的呈現。無效檔文案、停用儲存及合格圖持久保存依維護者核可稿。[#866 Ready gate](https://github.com/label-suite/label-suite/issues/866#issuecomment-7339363188)
- **後端與部署。** 帳號模組重用 `users.avatar_url` 與 #758 的私有儲存，加入 multipart 解析依賴，更新 OpenAPI 與產生的前端型別。分別在正式版 PostgreSQL 與 Lite SQLite 的 Compose 公開入口，經共用 nginx 的 `/api/v1/current-profile-avatar` 上傳一張恰好 5 MiB 的有效圖片，再讀回並比對位元組；圖檔多一 byte、整包未超限回 422，整份 multipart 超過 6 MiB 回 413。兩資料庫皆驗證並行文字／頭像更新、已知失敗與未知提交結果。
- **前端與驗收。** 沿用個人設定與側欄元件、既有登入與個人資料查詢。實作時校正後端模組、端點授權、錯誤碼與前端路由常駐文件。驗收逐條回查 #867 的七項移交，在 `acceptance.md` 記錄證據，歸檔時依結果更新 `docs/specs/01-account/index.mdx` 的 01-04 實作進度，保留 S89 由 #728 接手。
- **舊檔回收決議 Q1。** 維護者採方案一。#866 交付全部七項驗收，替換或移除交易一經提交，舊版本網址即失效。失去引用的舊檔暫留私有卷，安全實體回收由 #916 在 #866 之後處理。見[釐清決議](./clarification.md)與[後續工作 #916](https://github.com/label-suite/label-suite/issues/916)。
