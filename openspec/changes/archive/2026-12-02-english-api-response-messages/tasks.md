# Tasks

## 1. 共用回應語言

- [x] 1.1 先在 `backend/tests/unit/test_envelope.py`、`backend/tests/unit/test_i18n.py`、`backend/tests/unit/test_locale_and_unhandled_middleware.py`、`backend/tests/integration/test_localization_and_unhandled.py`、`backend/tests/integration/health/test_health.py` 及 `backend/tests/integration/account/test_profile.py` 驗證新契約。調整 `backend/app/core/envelope.py`、`backend/app/core/i18n.py`、`backend/app/core/middleware.py` 與 `backend/app/core/schemas.py` 的共用實作或說明。用 `uv run pytest` 檢查登入後個人資料與健康檢查成功、缺省／指定語言／萬用／拒絕語言、回應驗證 `500`、`406`、`422`、`204` 及文件路徑；同步 `backend/tests/integration/test_app_assembly.py`、`backend/tests/unit/test_schemas.py` 等沿用舊成功範例的驗證，對旨在測繁中錯誤的案例明示請求語言。[@backend-developer]
- [x] 1.2 先更新 `backend/tests/integration/test_export_openapi.py` 的共用說明與匯出契約測試，再在 `backend/app/main.py` 宣告英文 OpenAPI 共用語言說明。重新產生 `backend/openapi.json`、`docs/diagrams/architecture/api.openapi.json` 與 `frontend/src/api/generated/` 產物。用 `pnpm run api:sync` 與契約測試驗證兩份 JSON 一致，並核對 [API 契約的端點總覽](api-contract.md#端點總覽) 中的 23 個操作、19 個成功 schema 和 4 個 `204` 均維持原有型別、狀態與識別字。[@backend-developer]

## 2. 前端與瀏覽器契約驗證（可平行）

- [x] 2.1 同步手寫前端 fixture 和測試中的成功外層與標頭，更新 `frontend/src/api/envelope.ts` 的欄位說明及 `frontend/src/test/envelope-fixtures.ts`、`frontend/src/test/envelope-fixtures.test.ts`、`frontend/src/test/profile-fixtures.ts`、`frontend/src/test/session-fixtures.ts`、`frontend/src/api/{generated-contract,envelope,mutator,health-url}.test.ts`，以及 `frontend/src/features/account-profile/google-link/google-link-section.test.tsx`、`frontend/src/features/auth/login/login-view.test.tsx`、`frontend/src/features/auth/registration/register-view.test.tsx` 中沿用舊成功範例的測試。未指定語言的共用 fixture 錯誤用英文，明確情境保留繁中錯誤與本地化介面文案。用 `pnpm --filter frontend test` 與 `pnpm --filter frontend typecheck` 驗證前端繼續送出 `zh-TW`，取得成功資料，並可呈現後端繁中錯誤。[@frontend-developer]
- [x] 2.2 在 `e2e/shared/api-stubs.ts` 對齊手寫成功外層及其語言標頭。在 `e2e/account/profile.spec.ts` 的現有旅程核對以繁中介面讀取個人資料的真實請求及成功回應，記錄 `Accept-Language: zh-TW`、`Success` 與 `Content-Language: en`，並確認畫面流程持續可用。用 `pnpm --filter e2e exec playwright test account/profile.spec.ts` 驗證。[@frontend-developer]

## Workflow follow-up

- 依 SDD 在獨立審查後驗收及歸檔。同步 `response-localization` 主規格時一併將其 Purpose 對齊成功固定英文與錯誤協商的新分工。OpenSpec 歸檔按原有情境名核對覆蓋，完成後將主規格的情境名稱「未帶語言偏好時預設 zh-TW」更新為「未帶語言偏好時預設英文」並移除歸檔比對註解。
- API sub-agent、skills 與 A8 由 [#911](https://github.com/label-suite/label-suite/issues/911) 同步。架構說明與視覺範例由 [#912](https://github.com/label-suite/label-suite/issues/912) 同步。
