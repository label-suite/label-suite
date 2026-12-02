# 驗收：english-api-response-messages

**結論：通過。** 盤點涵蓋正式 OpenAPI 的 23 個操作。11 個 `200`、6 個 `201` 與 2 個 `202` 走共用 JSON 成功外層，4 個 `204` 走無內容回應。與基準 `e9ba8336` 比對，OpenAPI 僅增加 `info.description`，各操作、狀態與 schema 相同。後端與文件站的 OpenAPI 副本逐位元組相同。

## Scenario 結果

下列後端檔案名稱均指 `backend/tests/` 下的測試。兩個資料庫模式都跑過這些測試。

| 能力                  | Scenario                               | 對應的規格書驗收標準                      | 證據                                                                                                                                                          | 結果 |
| :-------------------- | :------------------------------------- | :---------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------ | :--- |
| response-localization | 中文介面讀取個人資料仍收到英文成功訊息 | 共用 API 契約，沿用 01-04 既有操作        | `test_profile.py` 驗證本人資料與遮蔽欄位。Playwright `e2e/account/profile.spec.ts` 在 S47 旅程取得真實請求標頭 `zh-TW`、`200`、`Success` 及回應標頭 `en`      | 通過 |
| response-localization | 共用 JSON 成功外層不因語言偏好改變     | 共用 API 契約                             | `test_localization_and_unhandled.py::test_success_message_is_always_english` 驗證未帶、空值、兩語系及拒絕英文但接受繁中的請求                                 | 通過 |
| response-localization | 回應訊息依語言偏好本地化               | 共用 API 契約                             | `test_error_message_follows_the_language_preference_or_defaults_to_english` 驗證指定 `en` 的 `404` 訊息與標頭                                                 | 通過 |
| response-localization | 指定 zh-TW 時回中文訊息                | 共用 API 契約                             | 同一整合測試驗證指定 `zh-TW` 的 `404` 訊息與標頭                                                                                                              | 通過 |
| response-localization | 未帶語言偏好時預設 zh-TW               | 共用 API 契約，情境標題沿用歸檔前比對名稱 | 同一整合測試驗證未帶語言標頭的 `404` 外層使用英文，`Content-Language: en`                                                                                     | 通過 |
| response-localization | 一般錯誤依偏好或英文預設呈現           | 共用 API 契約                             | 同一整合測試驗證空白標頭的 `404` 外層使用英文，`Content-Language: en`                                                                                         | 通過 |
| response-localization | 依 q 值排序挑語言                      | 共用 API 契約                             | `test_i18n.py` 核對兩個權重方向與同權重順序。另用 `httpx.ASGITransport` 送出 `en;q=0.5, zh-TW;q=0.9`，驗到繁中 `404` 與 `zh-TW` 標頭                          | 通過 |
| response-localization | 略過不支援的語言                       | 共用 API 契約                             | `test_error_message_follows_the_language_preference_or_defaults_to_english` 核對 `fr, en;q=0.5`                                                               | 通過 |
| response-localization | 星號視為接受預設語言                   | 共用 API 契約                             | 同一整合測試核對 `fr, *;q=0.1` 回英文                                                                                                                         | 通過 |
| response-localization | 星號不選已明確拒絕的英文               | 共用 API 契約                             | 同一整合測試核對 `en;q=0, *;q=0.5` 回繁中                                                                                                                     | 通過 |
| response-localization | 中文變體與大小寫對到 zh-TW             | 共用 API 契約                             | 同一整合測試核對 `zh`、`zh-Hant`、`ZH-tw` 及 `EN`                                                                                                             | 通過 |
| response-localization | 錯誤外層的訊息同樣本地化               | 共用 API 契約                             | 以 `httpx.ASGITransport` 對測試路由 `POST /api/v1/probe` 送空物件。分別指定 `en`、`zh-TW` 均回 `422` 與對應語言外層，`errors[].message` 皆為 `Field required` | 通過 |
| response-localization | 成功與錯誤回應都帶 Content-Language    | 共用 API 契約                             | `test_health.py`、`test_localization_and_unhandled.py` 送 `zh-TW`，成功 `200` 標 `en`，錯誤 `404` 標 `zh-TW`                                                  | 通過 |
| response-localization | 406 回應的 Content-Language 為 zh-TW   | 共用 API 契約                             | `test_only_rejected_languages_returns_a_zh_tw_406` 驗證 `fr`                                                                                                  | 通過 |
| response-localization | 沒有可接受的語言時 406 維持繁中        | 共用 API 契約                             | 同一整合測試驗證所有值為 `q=0` 及僅拒絕英文的 `406 NOT_ACCEPTABLE`                                                                                            | 通過 |
| response-localization | 成功外層驗證失敗時仍使用協商語系       | 共用 API 契約                             | `test_response_not_matching_its_declared_shape_returns_a_500_envelope`，測試路由先建立成功外層，再驗證繁中 `500`、`Content-Language: zh-TW` 與內部資訊隔離    | 通過 |
| api-envelope          | 成功回應包含六個外層欄位               | 共用 API 契約                             | `test_health_returns_the_full_success_envelope`、`test_success_envelope_has_six_fields_and_ok_code`                                                           | 通過 |
| api-envelope          | 登出的 204 沒有 body                   | 共用 API 契約，沿用 01-05 既有操作        | `test_sign_out.py::test_signing_out_ends_only_this_device` 驗證空 body 與 `X-Correlation-ID`                                                                  | 通過 |
| api-envelope          | 無內容操作仍回 204                     | 共用 API 契約                             | `test_sign_out.py`、`test_password_change.py`、`test_google_link.py`、`test_email_change_verification.py` 分別驗證四個 `204` 和空 body                        | 通過 |
| frontend-api-client   | 唯一出口成功時回傳資料與追蹤資訊       | 共用 API 契約                             | `frontend/src/api/generated-contract.test.ts` 驗證 `data` 與 `meta`，成功外層其餘欄位未交給呼叫端                                                             | 通過 |
| frontend-api-client   | 204 回應不丟錯誤                       | 共用 API 契約                             | `frontend/src/api/mutator.test.ts` 驗證 `204` 回無值                                                                                                          | 通過 |

## 規格頁驗收標準覆蓋

| 原規格頁 | 驗收標準          | 去處   | 本次驗到哪裡、證據與移交來源                                                                                                                                    |
| :------- | :---------------- | :----- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 不適用   | 共用 API 回應語言 | 不適用 | `scenario-ledger.json` 無指向 #910 的項目，`clarification.md` 未移出規格頁驗收標準。本次以既有 01-04-S47 旅程觀察真實 HTTP 回應，沒有接手或新增產品規格頁交付。 |

## Decision Table

| 系統角色／身分             | 動作及資料狀態                   | 語言輸入                           | 執行結果                                                        |
| :------------------------- | :------------------------------- | :--------------------------------- | :-------------------------------------------------------------- |
| 匿名呼叫者                 | 健康檢查，資料庫可連線           | 無標頭、`en`、`zh-TW`              | `200` 與固定 `Success`，標頭 `en`                               |
| 有本人查詢權限的登入者     | 讀取本人個人資料                 | 繁中介面                           | `200` 與 `Success`，標頭 `en`，個人資料及既有遮蔽正常           |
| 匿名呼叫者                 | 讀取不存在的 API 路徑            | 無標頭、空白、`*` 被選中           | `404 NOT_FOUND`，英文                                           |
| 匿名呼叫者                 | 讀取不存在的 API 路徑            | `zh-TW` 被選中，或萬用偏好排除英文 | `404 NOT_FOUND`，繁中                                           |
| 匿名呼叫者                 | 在語言協商前後比較健康檢查       | 僅不支援的語言或全部可用語言遭拒   | `406 NOT_ACCEPTABLE`，繁中                                      |
| 匿名呼叫者                 | 對測試路由提交缺欄位資料         | `en` 或 `zh-TW`                    | `422` 外層依偏好，欄位訊息為英文                                |
| 匿名呼叫者                 | 對測試路由觸發錯誤的成功回應資料 | `zh-TW`                            | `500 INTERNAL_ERROR`，繁中外層                                  |
| 登入者或持有相應驗證權杖者 | 四個無內容操作成功               | 可接受的語言                       | `204`，空 body                                                  |
| 匿名呼叫者                 | 讀取文件或不存在的非 API 路徑    | 不支援的語言或全部拒絕             | 不進行語言協商，不因標頭回 `406`。一般 `404` 外層採共用英文預設 |

## 畫面對照

本次無 UI 變更。Playwright 個人設定旅程仍驗證繁中介面、深色偏好持續、自有資料顯示及原有流程。Vitest 的 `health-status-panel.test.tsx` 驗證畫面照常顯示繁中後端錯誤。

## Hard Rule 必驗項

| 規則               | 怎麼驗的                                                                                                                                                                    | 結果 |
| :----------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--- |
| 5 任務設定驅動     | 逐一檢查正式 OpenAPI 的 23 個操作均為既有帳號或健康檢查操作。語言測試在共用邊界驗證，沒有任務類型、設定或資料模型新增過濾條件。                                             | 通過 |
| 6 測試集答案不外露 | 核對正式 OpenAPI 的既有 schema、實際本人個人資料欄位與錯誤外層。平台成員個人資料整合測試維持八個允許欄位，沒有任務資料入口。健康與 `500` 測試驗證不回吐部署資訊及錯誤內容。 | 通過 |

## DoD

| 檢查         | 指令與結果                                                                                                                                                   |
| :----------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SQLite       | `uv run pytest -m 'not redis'` 依收集清單分 5 組執行。2,604 通過，7 個 SQLite 模式略過，零失敗。                                                             |
| PostgreSQL   | 同一清單用隔離的 PostgreSQL 資料庫分 5 組。初跑有 1 個健康檢查環境測試要求測試 DSN 附有測試密碼，補足隔離測試設定後該案重驗通過。合計驗證 2,611 項，零略過。 |
| 遷移         | 兩個資料庫測試均包含 `test_migrations_upgrade_downgrade_and_upgrade_again`。                                                                                 |
| 後端靜態檢查 | Ruff lint、Ruff format（313 檔）及 mypy（104 檔）通過。                                                                                                      |
| 前端         | `pnpm --filter frontend test` 123 檔、1,788 項通過。lint、typecheck、build 通過。                                                                            |
| E2E          | `pnpm --filter e2e exec playwright test account/profile.spec.ts` 對真實服務 8 項通過。E2E 靜態測試 29 項及 TypeScript 檢查通過。                             |
| OpenAPI      | `pnpm run api:sync` 產生 OpenAPI 及前端型別。兩份 JSON 副本相同，基準比較確認 23 個操作的狀態碼及型別一致。 `test_export_openapi.py` 的可重現匯出測試通過。  |
| 文件站       | `pnpm exec notecraftapp build docs --rebuild` 在隔離快照用最終 OpenAPI 副本建置 85 頁，HTML／JSON guard 核對 88 檔。                                         |
| 審查及範圍   | 獨立程式審查無阻擋項。共用規則及代理指引由 #911 同步，架構文字與圖例由 #912 同步。                                                                           |

## 人工驗收步驟（留作紀錄）

1. 使用獨立的本機資料庫。Lite 模式的 `.env` 保持 `DATABASE_URL` 未設定，設定 `CORS_ALLOWED_ORIGINS=http://localhost:5173` 與 `VITE_API_BASE_URL=http://localhost:8000`。填入本機專用 `DEV_SEED_ADMIN_EMAIL`、`DEV_SEED_ADMIN_NAME`、`DEV_SEED_ADMIN_PASSWORD` 後，從專案根目錄執行 `pnpm run dev`。API 於 `http://localhost:8000`，前端於 `http://localhost:5173`。
2. 至 `http://localhost:5173/account/login` 用已建立的本機 Seeder 管理員登入。切換到繁中，從儀表板開啟個人設定，或直接前往 `http://localhost:5173/account/profile`。
3. 於瀏覽器開發工具的 Network 檢查 `GET /api/v1/current-profile`。請求送出 `Accept-Language: zh-TW`，回應為 `200`、`Content-Language: en` 與 `message: "Success"`。個人資料仍可讀取，畫面文字為繁中。
4. 以終端機驗證預設語言、繁中偏好、驗證失敗及無可接受語言：

   ```bash
   curl -i http://localhost:8000/api/v1/no-such-resource
   curl -i -H 'Accept-Language: zh-TW' http://localhost:8000/api/v1/no-such-resource
   curl -i -H 'Accept-Language: zh-TW' -H 'Content-Type: application/json' -d '{}' http://localhost:8000/api/v1/sessions
   curl -i -H 'Accept-Language: fr' http://localhost:8000/api/v1/health
   ```

   依序應見英文 `404`、繁中 `404`、繁中外層與英文逐欄位訊息的 `422`、繁中 `406 NOT_ACCEPTABLE`。每次回應的 `Content-Language` 對應外層訊息。

5. 從介面登出，確認 `DELETE /api/v1/current-session` 回 `204` 且 body 為空。用終端機的 Ctrl-C 停止服務。

## 缺陷

無。

## 觀察

無。

## 待處理

無。
