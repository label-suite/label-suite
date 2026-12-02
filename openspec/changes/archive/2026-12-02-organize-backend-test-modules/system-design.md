# System Design

## 分層與類別

依 T1 將各層測試歸位。變更範圍是測試、測試支援與現行路徑引用。後端應用程式的類別圖沿用 `docs/diagrams/architecture/backend-modules.mdx`，本次無類別異動。

### 搬移矩陣

以下目錄皆相對於 `backend/tests/`。每個測試檔保留原檔名，來源是對應層級根目錄。五個有搬移檔案的模組目錄各加 `__init__.py`，保留 pytest 預設匯入方式與獨立套件名稱。同名的 `test_password_link_service.py` 因此分屬 `tests.unit.account` 與 `tests.integration.account`。各層既有 `__init__.py` 留在原處。

| 來源           | 落點                   | 檔案數 |
| :------------- | :--------------------- | -----: |
| `unit/`        | `unit/account/`        |     31 |
| `unit/`        | `unit/health/`         |      1 |
| `unit/`        | `unit/`                |     54 |
| `integration/` | `integration/account/` |     52 |
| `integration/` | `integration/admin/`   |      4 |
| `integration/` | `integration/health/`  |      1 |
| `integration/` | `integration/`         |     21 |

#### `unit/account/`

```text
test_account_contract_surface.py  test_account_retention_log.py
test_create_seeder_args.py  test_email_change_limit_service.py  test_email_change_mail.py
test_email_change_policy.py  test_google_flow.py  test_google_flow_clock.py
test_google_link_router.py  test_login_lockout_policy.py  test_login_lockout_service.py
test_mask_email.py  test_normalized_email_field.py  test_password_link_purposes.py
test_password_link_schemas.py  test_password_link_service.py  test_password_reset_mail.py
test_password_reset_policy.py  test_password_reset_router.py
test_password_reset_service.py  test_principal_loader.py  test_profile_errors.py
test_reauth_limit_service.py  test_registration_errors.py  test_registration_mail.py
test_registration_policy.py  test_registration_schemas.py  test_registration_service.py
test_retention_policy.py  test_session_policy.py  test_session_service.py
```

#### `integration/account/`

```text
test_account_login.py  test_account_retention.py  test_account_retention_tasks.py
test_account_retention_temporary.py  test_account_schema.py  test_auth_options.py
test_concurrent_refresh.py  test_create_seeder.py  test_current_session.py
test_email_change.py  test_email_change_access.py  test_email_change_atomicity.py
test_email_change_cancellation.py  test_email_change_conflict.py
test_email_change_credential_recheck.py  test_email_change_lock_order.py
test_email_change_mail_failure.py  test_email_change_resend.py
test_email_change_schema.py  test_email_change_unavailable.py
test_email_change_verification.py  test_google_flow_edges.py  test_google_link.py
test_google_link_failures.py  test_google_login.py  test_login_failure_store_redis.py
test_login_lockout.py  test_notification_preferences.py  test_password_change.py
test_password_change_atomicity.py  test_password_link_check.py  test_password_link_flow.py
test_password_link_redemption.py  test_password_link_service.py
test_password_repository.py  test_password_reset_request.py
test_password_reset_request_timing.py  test_password_tables_schema.py  test_profile.py
test_profile_pending_email_change.py  test_reauth_limit.py
test_registration_repository.py  test_registration_request_schema.py
test_registration_submit.py  test_registration_submit_paths.py
test_registration_submit_timing.py  test_registration_verification.py
test_registration_verification_links.py  test_registration_verification_rules.py
test_session_refresh.py  test_session_revoke_others.py  test_sign_out.py
```

帳號相關寫入、資料表與清理流程屬 `account`，也涵蓋以 Seeder 建立第一個帳號的 CLI 測試。驗證核心密碼、Cookie、認證與政策登錄的測試屬共用基礎設施，留在層級根目錄。

#### `integration/admin/`

```text
test_admin_matrix_provider.py  test_admin_permission_schema.py  test_matrix_reset.py
test_matrix_seed_parity.py
```

此組驗證系統管理的權限矩陣及其資料結構。共用授權探針覆蓋多個模組與附加條件，留在 `integration/`。

#### `unit/health/` 與 `integration/health/`

`unit/test_health_service.py` 移至 `unit/health/test_health_service.py`。`integration/test_health.py` 移至 `integration/health/test_health.py`。

#### 保留在 `unit/` 的測試

```text
test_access_log_middleware.py  test_auth.py  test_auth_secret.py
test_authorizer_conditions.py  test_authorizer_platform.py  test_authorizer_task.py
test_celery_app.py  test_check_constraints_match_migrations.py  test_clock.py
test_config.py  test_contract_exemptions.py  test_cookies.py
test_correlation_middleware.py  test_csrf_middleware.py  test_daily_job_log.py  test_db.py
test_db_comments.py  test_dependency_classification.py  test_email_identity.py
test_entry_contracts.py  test_envelope.py  test_error_handlers.py
test_forwarded_allow_ips.py  test_i18n.py  test_layer_boundaries.py
test_locale_and_unhandled_middleware.py  test_lockout_settings.py  test_log_config.py
test_mail_log_canary.py  test_mail_message.py  test_mail_service.py  test_mail_task.py
test_mail_transport.py  test_main.py  test_notification_events.py  test_openapi.py
test_openapi_tags.py  test_passwords.py  test_permission_registry.py
test_public_base_url.py  test_run_daily_jobs.py  test_runtime_dependencies.py
test_scheduler_beat.py  test_scheduler_jobs.py  test_schemas.py
test_semgrep_exemptions.py  test_size_limits.py
test_test_apps_use_the_fake_lockout_store.py  test_tokens.py  test_unsent_link.py
test_worker_assembly.py  test_worker_db.py  test_worker_logging.py
test_worker_settings.py
```

#### 保留在 `integration/` 的測試

```text
test_access_log.py  test_api_docs_toggle.py  test_app_assembly.py
test_auth_secret_startup.py  test_authz_platform.py  test_authz_task.py  test_csrf.py
test_db.py  test_db_comments_postgres.py  test_export_openapi.py
test_exported_document.py  test_harness_parity.py  test_localization_and_unhandled.py
test_mail_assembly.py  test_mail_settings_startup.py  test_migrations.py
test_sync_engine.py  test_trusted_proxy.py  test_trusted_proxy_startup.py
test_worker_db.py  test_worker_session.py
```

### Fixture 與共用測試支援

- `tests/conftest.py` 保留跨層共用的環境、資料庫、應用程式組裝、client 與 logging autouse fixture。移位測試檔內的 autouse fixture 隨檔保留原位置與作用域。
- `tests/integration/conftest.py` 保留 `account_db`、`matrix_db` 及其交易與清理支援。帳號、系統管理和根目錄的授權測試共用這些 fixture。共用 `clear_accounts` 仍供同層 worker 測試使用，`reset_matrix` 與三個 revision 常數亦維持整合層可取得。
- 新增 `tests/integration/account/conftest.py`，將僅由帳號測試使用的 `google_app`、`google_client`、`google`、`publish`、`registration_app`、`registration_client` 與其 `_use_fake_stores` 移入。保留所有依賴、fixture scope、應用程式 lifespan 與替身注入時間。
- 跨層的資料工廠與跨模組的支援函式沿用 `tests/factories/` 和 `tests/support/`。綁定同層根目錄基礎設施的工具 `tests/unit/import_tree.py`、`tests/integration/uvicorn_process.py`、`tests/integration/forwarded_probe.py` 及其 subprocess target 隨對應的根目錄測試留在原處，整合工具繼續位於既有靜態掃描範圍。
- 搬移 `test_account_contract_surface.py` 時，以新的目錄深度解析已提交的 `backend/openapi.json`。掃描其餘搬移檔的 `__file__`、相對匯入與字串路徑，保留所有指向同一資源的相依關係。
- 更新 `unit/test_test_apps_use_the_fake_lockout_store.py` 的 Seeder 例外與唯一真 Redis 測試路徑為 `integration/account/` 下的相應檔案。把 `FIXTURE_FILES` 中原整合根 fixture 路徑替換為帳號 fixture 路徑，保留根共用 fixture 入口，驗證每套 harness 都將三種計數 store 換成同一個替身。測試伺服器仍使用既有關閉埠，真 Redis 仍只由標記的測試使用。

## 關鍵情境

本次的可測情境發生在開發與驗證流程。應用程式的請求流程仍由既有 OpenSpec capability 描述。

| 情境                         | 驗證方式                                                                                                                                                                                                                                                                                                                                                                |
| :--------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 模組目錄可獨立收集與執行     | 在 `backend/` 以五個非空的模組測試目錄各自為目標收集與執行。SQLite 選 `-m "not redis"`，用乾淨的環境保證資料庫採用各案例的暫存空間。再各自執行 PostgreSQL 與 Redis 選出的案例，驗證資料庫與 fixture 可見性，並在完整工作中驗證所有組合。                                                                                                                                |
| 搬移前後的案例及 marker 一致 | 在基準及變更後執行 `pytest --collect-only`。從收集 hook 取出每項完整 `nodeid` 和 `integration`、`postgres`、`redis` marker，使用逐檔映射將變更後的路徑還原到來源，保留第一個 `::` 後的名稱與參數，排序比較多重集合。基準共 2,562 個案例，unit 1,621、integration 941，其中 `postgres` 7、`redis` 12。另核對全套 `-m "not redis"` 收集 2,550 個、`-m redis` 收集 12 個。 |
| Scenario 追溯一致            | 執行 `node scripts/check-scenario-coverage.mjs --check-input`。用 `scanTestTags` 取得實際命中，以同一份映射還原路徑後比較 Scenario key、測試層與來源檔的多重集合。基準 unit 15 筆、integration 196 筆且無格式錯誤。現有掃描器已遞迴展開兩個測試根目錄。                                                                                                                 |
| 巢狀整合測試仍受替身邊界防護 | 使用 CI 釘住的 Semgrep 1.186.0，在暫存副本的巢狀 integration 與 unit 目錄各置一個相同的 mock 規則探針。執行 `semgrep scan --error --x-ignore-semgrepignore-files --config .semgrep/test-boundaries.yml backend/`，輸出須有 integration 探針違規路徑與規則 ID，unit 探針無違規；去掉探針後正式掃描與 `semgrep --test .semgrep/` 皆須通過。                               |
| 完整後端驗證                 | 跑現行 Ruff、mypy、import-linter 及 CI 對應的三套測試。SQLite、PostgreSQL 分別執行 `pytest -m "not redis"`，Redis 執行 `pytest -m redis`。使用本次專用的 PostgreSQL test DB 與 Redis，對同一個 test DB 依序執行整套與模組驗證，避免 fixture 清理互相干擾。記錄每輪報告與 skipped 數，SQLite 預期 7 個 PostgreSQL 案例 skipped，PostgreSQL 與 Redis 預期 0 skipped。     |

## 常駐文件異動

| 文件                                                      | 異動                                                                                                                                                              |
| :-------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docs/diagrams/architecture/backend-modules.mdx`          | 更新 Redis 測試的現行檔案位置，沿用同一段對替身防護的說明。                                                                                                       |
| 後端、API、測試規範與 DBA 指引、現行 ADR 與 OpenSpec 引用 | 用逐檔映射檢查現行路徑。共用 migration、OpenAPI tag、資料表註解、import 契約與 harness 的測試仍在層級根目錄，其現行引用繼續有效。已歸檔的交付紀錄保留當時的路徑。 |

## 資料模型異動

本次無資料模型異動

## 權限檢查點

本次無應用程式權限異動。測試仍經既有的登入、授權與欄位遮蔽，沿用既有的真實整合 harness 與測試集答案隔離檢查。
