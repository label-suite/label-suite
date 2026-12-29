"""App assembly: ``create_app`` builds the FastAPI app from settings (design D2).

Run it with ``uv run uvicorn app.main:create_app --factory``. Nothing here reads
the environment at import time: ``create_app(None)`` does, through
``load_settings``, so the export command and the tests can import this module
with no environment at all.
"""

import logging
from collections.abc import AsyncIterator, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from typing import Any, Protocol

from anyio import CapacityLimiter
from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import SecretStr

from app.core.auth_secret import resolve_auth_secret
from app.core.celery_app import create_celery_app
from app.core.config import Settings, load_settings
from app.core.csrf import CSRF_HEADER, CsrfMiddleware
from app.core.dataset_digest_key import resolve_dataset_digest_key
from app.core.db import create_engine, create_sessionmaker
from app.core.errors import register_exception_handlers
from app.core.i18n import MessageCatalog
from app.core.log_config import configure_logging
from app.core.middleware import (
    CORRELATION_ID_HEADER,
    AccessLogMiddleware,
    CorrelationIdMiddleware,
    LocaleMiddleware,
    UnhandledExceptionMiddleware,
)
from app.core.openapi import (
    assert_unique_operation_ids,
    generate_operation_id,
    get_app_version,
    install_openapi,
    register_component_models,
)
from app.core.paths import API_V1_PREFIX
from app.core.schemas import ErrorResponse
from app.core.tokens import AccessTokenCodec, TokenKeys
from app.core.upload_storage import UploadStorage
from app.mail import MailService
from app.modules.account.router import router as account_router
from app.modules.account.router.profile import EXPECTED_ACCOUNT_HEADER
from app.modules.account.service import AccountPrincipalLoader, create_login_failure_store
from app.modules.admin.router import router as admin_router
from app.modules.admin.service import AdminPermissionMatrixProvider
from app.modules.dashboard.router import router as dashboard_router
from app.modules.dataset.service import (
    MAX_CONCURRENT_SCANS,
    DatasetImportService,
    DatasetReplacementService,
)
from app.modules.health.router import router as health_router

# Registers the IAA task with this process's Celery app: ``IaaScheduleService`` publishes
# through the task object, because a publish by name ignores in-process execution.
from app.modules.task import tasks as _task_tasks  # noqa: F401
from app.modules.task.guideline_attachments import GUIDELINE_ATTACHMENT_POLICY
from app.modules.task.router import (
    EXPECTED_REVISION_HEADER,
    IDEMPOTENCY_KEY_HEADER,
    OPENAPI_COMPONENT_MODELS,
)
from app.modules.task.router import router as task_router
from app.modules.task.service import (
    MAX_CONCURRENT_ITEMS,
    MAX_CONCURRENT_VERIFICATIONS,
    TaskRoleReader,
)

__all__ = ["API_V1_ERROR_RESPONSES", "OPENAPI_TAGS", "create_api_router", "create_app"]

API_TITLE = "Label Suite API"
API_DESCRIPTION = (
    'For JSON success responses, `message` is always `"Success"` with `Content-Language: en`. '
    "Error responses use `Accept-Language` and default to English when the header is missing "
    "or blank. A selected wildcard prefers English when English is acceptable. "
    "`Content-Language` identifies the language of the top-level error message. "
    "`406 NOT_ACCEPTABLE` uses Traditional Chinese (`zh-TW`). "
    "Field messages in `422` responses are in English. `204` responses have no body."
)
API_V1_ERROR_RESPONSES: dict[int | str, dict[str, Any]] = {
    status: {"model": ErrorResponse} for status in (404, 405, 406, 500)
}
"""Error responses every ``/api/v1`` operation can return (api-contract §共用契約)."""

OPENAPI_TAGS: list[dict[str, str]] = [
    {"name": "account", "description": "Sign-in, sessions and the signed-in caller."},
    {"name": "dashboard", "description": "Dashboard entry permissions of the signed-in caller."},
    {
        "name": "task",
        "description": (
            "Task list, task creation, task details and overview, publishing dry-run rounds and "
            "the official run, task settings, task members and their invitations, and moving "
            "draft tasks to the archive."
        ),
    },
    {"name": "admin", "description": "Role permission matrix and its change history."},
    {"name": "health", "description": "Service and database availability check."},
]
"""One tag per backend module, in spec chapter order with ``health`` last (api-agent-rules A1).

The list order is the group order of the API docs. A new module adds its entry at its
chapter's position and is mounted with ``include_router(tags=["<module>"])``.
"""

SCHEDULER_DISABLED_LINE = "scheduler=disabled reason=in_process_tasks hint=run_daily_jobs"
"""The start-up ``WARNING`` when background tasks run in-process: nothing triggers daily jobs."""

_log = logging.getLogger(__name__)

CORS_ALLOWED_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
CORS_ALLOWED_HEADERS = [
    "Content-Type",
    "Accept-Language",
    CORRELATION_ID_HEADER,
    CSRF_HEADER,
    EXPECTED_ACCOUNT_HEADER,
    EXPECTED_REVISION_HEADER,
    IDEMPOTENCY_KEY_HEADER,
]
CORS_EXPOSED_HEADERS = [CORRELATION_ID_HEADER]


def create_api_router() -> APIRouter:
    """Return an empty ``/api/v1`` parent router with the shared error responses.

    Module routers are included into it and it is then included into the app,
    so every operation inherits the ``404``/``405``/``406``/``500`` declarations.
    """
    return APIRouter(prefix=API_V1_PREFIX, responses=API_V1_ERROR_RESPONSES)


class _ClosableStore(Protocol):
    """What the lifespan needs from the store it closes."""

    async def aclose(self) -> None:
        """Release the store's connections."""
        ...


def _lifespan_closing(
    store: _ClosableStore,
) -> Callable[[FastAPI], AbstractAsyncContextManager[None]]:
    """Return the lifespan; on shutdown it also closes ``store``, the one ``create_app`` built.

    A test that replaces ``app.state.login_failure_store`` still gets the original closed.
    """

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        """Create the engine and sessionmaker on start-up; dispose the engine and close the store.

        The store is closed even when disposing the engine raises; that error still
        propagates.
        """
        settings: Settings = app.state.settings
        engine = create_engine(settings)
        app.state.engine = engine
        app.state.sessionmaker = create_sessionmaker(engine)
        try:
            yield
        finally:
            try:
                await app.state.engine.dispose()
            finally:
                await store.aclose()

    return lifespan


def _attach_mail(app: FastAPI, settings: Settings) -> None:
    """Put the default Celery app and the ``MailService`` in ``app.state``; no connection."""
    celery_app = create_celery_app(settings)
    celery_app.set_default()
    app.state.celery_app = celery_app
    # Consumers' services take it from here and call it after their commit (B4).
    app.state.mail_service = MailService(settings, celery_app)


def _attach_credentials(
    app: FastAPI, keys: TokenKeys, codec: AccessTokenCodec, store: _ClosableStore
) -> None:
    """Put the purpose keys, the access-token codec and the attempt-count store in state.

    The one store backs three counts: sign-in failures (``login_failure_store``),
    current-password attempts (``reauth_attempt_store``) and Email changes
    (``email_change_limit_store``). Their keys differ in prefix and HMAC key, so no
    second connection pool is opened.
    """
    app.state.token_keys = keys
    app.state.access_codec = codec
    app.state.login_failure_store = store
    app.state.reauth_attempt_store = store
    app.state.email_change_limit_store = store


def _with_secrets(settings: Settings) -> tuple[Settings, SecretStr, SecretStr]:
    """Return the settings with both API secrets filled in, then the two secrets themselves."""
    auth_secret = resolve_auth_secret(settings)
    digest_key = resolve_dataset_digest_key(settings)
    secrets = {"auth_secret": auth_secret, "dataset_digest_key": digest_key}
    return settings.model_copy(update=secrets), auth_secret, digest_key


def _attach_datasets(app: FastAPI, settings: Settings, digest_key: SecretStr) -> None:
    """Put the dataset module's services and the limiter of the scans in ``app.state``.

    There is one ``DatasetImportService``, which creating a task and replacing its files share:
    it limits the imports that read files at once, the second the requests that walk
    imported content, so that editing a task does not wait for somebody else's import.
    """
    imports = DatasetImportService(
        UploadStorage(settings.upload_storage_root), digest_key, GUIDELINE_ATTACHMENT_POLICY
    )
    app.state.dataset_import_service = imports
    app.state.dataset_replacement_service = DatasetReplacementService(imports, digest_key)
    app.state.dataset_scan_limiter = CapacityLimiter(MAX_CONCURRENT_SCANS)


def _flag_missing_scheduler(settings: Settings) -> None:
    """Write the ``scheduler=disabled`` ``WARNING`` when background tasks run in-process."""
    if settings.celery_task_always_eager:
        _log.warning(SCHEDULER_DISABLED_LINE)


def _mount_modules(app: FastAPI) -> None:
    """Mount every module router under ``/api/v1`` with its module tag.

    The module tag is given here, not in the module's ``APIRouter()``, so each operation
    carries exactly one tag (api-agent-rules A1).
    """
    api = create_api_router()
    api.include_router(health_router, tags=["health"])
    api.include_router(account_router, tags=["account"])
    api.include_router(dashboard_router, tags=["dashboard"])
    api.include_router(task_router, tags=["task"])
    register_component_models(app, OPENAPI_COMPONENT_MODELS)
    api.include_router(admin_router, tags=["admin"])
    app.include_router(api)


def create_app(settings: Settings | None = None) -> FastAPI:
    """Build the API app.

    Args:
        settings: The settings to use; ``None`` reads them from the environment.

    Side effects:
        Configures the process-wide log output from ``LOG_LEVEL``
        (``configure_logging``) once the settings are valid; a repeated call
        replaces this repository's root handler rather than adding a second one.
        When ``CELERY_TASK_ALWAYS_EAGER`` is true (local development and e2e, with
        no queue and no beat), writes one ``WARNING``
        ``scheduler=disabled reason=in_process_tasks hint=run_daily_jobs``: daily jobs
        are not triggered there and run only through ``app.scripts.run_daily_jobs``.
        Resolves ``AUTH_SECRET`` (``resolve_auth_secret``): on the Lite tier
        without it, reads or creates ``auth_secret`` next to the SQLite file. Resolves
        ``DATASET_DIGEST_KEY`` the same way (``resolve_dataset_digest_key``).
        Derives the purpose keys from it into ``app.state.token_keys`` and puts the
        access-token codec in ``app.state.access_codec``, the account module's
        ``AccountPrincipalLoader`` in ``app.state.principal_loader`` and the admin
        module's ``AdminPermissionMatrixProvider`` in
        ``app.state.permission_matrix_provider``. Puts the sign-in lockout's
        ``RedisLoginFailureStore`` on database 2 of ``REDIS_URL`` in
        ``app.state.login_failure_store`` without connecting, and the same instance in
        ``app.state.reauth_attempt_store`` for the current-password attempt count and in
        ``app.state.email_change_limit_store`` for the Email-change count; the
        lifespan closes that instance on shutdown, even when a test replaced the state
        values. Builds the Celery app
        (``create_celery_app``), makes it Celery's default app and puts it in
        ``app.state.celery_app``, and puts the mail entry's ``MailService`` in
        ``app.state.mail_service``; neither opens a connection. Puts the dataset module's
        ``DatasetImportService`` in ``app.state.dataset_import_service``, one per process so
        that it can limit how many imports read files at once, and the limiter of the scans
        of imported content in ``app.state.dataset_scan_limiter``. Puts the places of the
        export files verified at once in ``app.state.export_verification_limiter``, and that
        of the item with large answers a reviewer's list reads on its own in
        ``app.state.review_item_limiter``, one limiter each per process. Puts the task module's
        ``TaskRoleReader`` in ``app.state.task_membership_reader`` for step 2 of
        task-scoped authorization.

    Returns:
        The app with the six middlewares, the exception handlers, the
        ``/api/v1`` router with the health and account modules mounted under
        their module tags (declared in ``OPENAPI_TAGS``), and the
        post-processed ``app.openapi`` installed;
        ``info.version`` is ``[project].version`` of ``pyproject.toml``. The
        database engine is created by the lifespan, not here, so building the
        app opens no connection.

    Raises:
        ConfigError: When ``settings`` is ``None`` and the environment is not a
            valid configuration, or when ``AUTH_SECRET`` or ``DATASET_DIGEST_KEY`` cannot
            be resolved (the production tier without it); the message names the variable,
            never its value.
        MessageCatalogError: When the message files are missing or out of sync.
        OperationIdCollisionError: When two operations share an operationId.
    """
    loaded = settings if settings is not None else load_settings(Settings)
    configure_logging(loaded)
    _flag_missing_scheduler(loaded)
    # Before any component is built, so every later reader sees the final secrets.
    resolved, auth_secret, digest_key = _with_secrets(loaded)
    keys = TokenKeys.derive(auth_secret)
    codec = AccessTokenCodec(keys.access)
    # Built here rather than in the lifespan, so a test can swap it before the first request.
    login_failure_store = create_login_failure_store(resolved)

    app = FastAPI(
        title=API_TITLE,
        description=API_DESCRIPTION,
        version=get_app_version(),
        lifespan=_lifespan_closing(login_failure_store),
        generate_unique_id_function=generate_operation_id,
        openapi_tags=OPENAPI_TAGS,
        # None leaves the four built-in routes unregistered, so they fall through
        # to the shared 404 envelope like any other unknown path.
        docs_url="/docs" if resolved.api_docs_enabled else None,
        redoc_url="/redoc" if resolved.api_docs_enabled else None,
        openapi_url="/openapi.json" if resolved.api_docs_enabled else None,
    )
    app.state.settings = resolved
    catalog = MessageCatalog.load()
    app.state.message_catalog = catalog
    _attach_credentials(app, keys, codec, login_failure_store)
    # core.auth only defines the protocol; the account module implements it.
    app.state.principal_loader = AccountPrincipalLoader()
    # core.authz only defines the protocol; the admin module owns the matrix.
    app.state.permission_matrix_provider = AdminPermissionMatrixProvider()
    app.state.export_verification_limiter = CapacityLimiter(MAX_CONCURRENT_VERIFICATIONS)
    app.state.review_item_limiter = CapacityLimiter(MAX_CONCURRENT_ITEMS)
    # core.authz only defines the protocol; the task module owns the memberships.
    app.state.task_membership_reader = TaskRoleReader()
    _attach_mail(app, resolved)
    _attach_datasets(app, resolved, digest_key)

    # add_middleware puts each new layer outside the previous ones, so this runs
    # innermost first: Csrf, Locale, Unhandled, AccessLog, CORS, Correlation (design D3;
    # request-access-log design D1; login-auth-guard design D3). Csrf sits inside
    # Locale so its 403 is localised, and refuses before routing.
    app.add_middleware(CsrfMiddleware, codec=codec, csrf_key=keys.csrf, catalog=catalog)
    app.add_middleware(LocaleMiddleware, catalog=catalog)
    app.add_middleware(UnhandledExceptionMiddleware, catalog=catalog)
    # A successful health check is polled every 30 seconds and is not logged
    # (request-access-log clarification Q1); core code does not know its path.
    app.add_middleware(
        AccessLogMiddleware,
        quiet_success_routes=frozenset({f"{API_V1_PREFIX}/health"}),
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=resolved.cors_allowed_origins,
        allow_credentials=resolved.cors_allow_credentials,
        allow_methods=CORS_ALLOWED_METHODS,
        allow_headers=CORS_ALLOWED_HEADERS,
        expose_headers=CORS_EXPOSED_HEADERS,
    )
    app.add_middleware(CorrelationIdMiddleware)

    register_exception_handlers(app)
    _mount_modules(app)
    assert_unique_operation_ids(app)
    install_openapi(app)
    return app
