"""Unit tests for ``create_app`` construction (design D2, D3)."""

import os
import subprocess
import sys
from pathlib import Path

import httpx
import pytest
from anyio import CapacityLimiter
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.routing import APIRoute
from pydantic import SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import ConfigError, Settings
from app.core.csrf import CsrfMiddleware
from app.core.middleware import (
    AccessLogMiddleware,
    CorrelationIdMiddleware,
    LocaleMiddleware,
    UnhandledExceptionMiddleware,
)
from app.main import _lifespan_closing, create_app
from app.modules.account.repository.login_failures import RedisLoginFailureStore
from app.modules.account.service import AccountPrincipalLoader
from app.modules.admin.router import REQUIRE_MANAGE, REQUIRE_VIEW
from app.modules.admin.router import router as admin_router
from app.modules.admin.service import AdminPermissionMatrixProvider
from app.modules.task.service import (
    TaskRoleReader,
    get_export_file_store,
    get_task_export_download_service,
)


def test_create_app_without_settings_reads_the_environment_and_fails_loudly(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("CORS_ALLOWED_ORIGINS", raising=False)
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", "http://localhost:5173/app")

    with pytest.raises(ConfigError) as caught:
        create_app()

    assert "CORS_ALLOWED_ORIGINS" in str(caught.value)
    assert "localhost:5173" not in str(caught.value)


def test_create_app_without_any_setting_names_the_missing_variable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("CORS_ALLOWED_ORIGINS", raising=False)

    with pytest.raises(ConfigError, match="CORS_ALLOWED_ORIGINS"):
        create_app()


def test_create_app_refuses_a_bad_daily_jobs_time_without_echoing_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", "http://localhost:5173")
    monkeypatch.setenv("DAILY_JOBS_UTC_TIME", "CANARY-25:61")

    with pytest.raises(ConfigError) as caught:
        create_app()

    assert "DAILY_JOBS_UTC_TIME" in str(caught.value)
    assert "CANARY-25:61" not in str(caught.value)


def test_middlewares_are_ordered_outermost_first(tmp_path: Path) -> None:
    app = create_app(
        Settings(
            cors_allowed_origins=["http://localhost:5173"],
            cors_allow_credentials=True,
            database_url=None,
            sqlite_path=tmp_path / "app.db",
        )
    )

    assert [middleware.cls for middleware in app.user_middleware] == [
        CorrelationIdMiddleware,
        CORSMiddleware,
        AccessLogMiddleware,
        UnhandledExceptionMiddleware,
        LocaleMiddleware,
        CsrfMiddleware,
    ]


def test_access_log_skips_only_a_successful_health_check(tmp_path: Path) -> None:
    app = create_app(
        Settings(
            cors_allowed_origins=["http://localhost:5173"],
            database_url=None,
            sqlite_path=tmp_path / "app.db",
        )
    )

    (access,) = [m for m in app.user_middleware if m.cls is AccessLogMiddleware]
    assert access.kwargs == {"quiet_success_routes": frozenset({"/api/v1/health"})}


def test_cors_allows_the_csrf_header(tmp_path: Path) -> None:
    app = create_app(
        Settings(
            cors_allowed_origins=["http://localhost:5173"],
            database_url=None,
            sqlite_path=tmp_path / "app.db",
        )
    )

    (cors,) = [m for m in app.user_middleware if m.cls is CORSMiddleware]
    assert "X-CSRF-Token" in cors.kwargs["allow_headers"]


def test_the_account_principal_loader_is_wired_into_app_state(tmp_path: Path) -> None:
    app = create_app(
        Settings(
            cors_allowed_origins=["http://localhost:5173"],
            database_url=None,
            sqlite_path=tmp_path / "app.db",
        )
    )

    assert isinstance(app.state.principal_loader, AccountPrincipalLoader)


def test_the_login_failure_store_is_built_without_connecting(tmp_path: Path) -> None:
    app = create_app(
        Settings(
            cors_allowed_origins=["http://localhost:5173"],
            database_url=None,
            sqlite_path=tmp_path / "app.db",
            redis_url="redis://127.0.0.1:1",
        )
    )

    assert isinstance(app.state.login_failure_store, RedisLoginFailureStore)


def test_the_reauth_attempt_store_is_the_login_failure_store(tmp_path: Path) -> None:
    app = create_app(
        Settings(
            cors_allowed_origins=["http://localhost:5173"],
            database_url=None,
            sqlite_path=tmp_path / "app.db",
            redis_url="redis://127.0.0.1:1",
        )
    )

    assert isinstance(app.state.reauth_attempt_store, RedisLoginFailureStore)
    assert app.state.reauth_attempt_store is app.state.login_failure_store


def test_the_email_change_limit_store_is_the_same_store_built_without_connecting(
    tmp_path: Path,
) -> None:
    app = create_app(
        Settings(
            cors_allowed_origins=["http://localhost:5173"],
            database_url=None,
            sqlite_path=tmp_path / "app.db",
            redis_url="redis://127.0.0.1:1",
        )
    )

    store = app.state.login_failure_store
    assert isinstance(store, RedisLoginFailureStore)
    assert app.state.reauth_attempt_store is store
    assert app.state.email_change_limit_store is store


def test_the_admin_matrix_provider_and_the_task_role_reader_are_wired(tmp_path: Path) -> None:
    app = create_app(
        Settings(
            cors_allowed_origins=["http://localhost:5173"],
            database_url=None,
            sqlite_path=tmp_path / "app.db",
        )
    )

    assert isinstance(app.state.permission_matrix_provider, AdminPermissionMatrixProvider)
    assert isinstance(app.state.task_membership_reader, TaskRoleReader)


def test_every_request_of_an_app_shares_the_places_to_verify_an_export(tmp_path: Path) -> None:
    one, two = (create_app(_lite_settings(tmp_path, eager=False)) for _ in range(2))

    def limiter_of(app: FastAPI) -> CapacityLimiter:
        request = Request({"type": "http", "app": app})
        service = get_task_export_download_service(
            request, AsyncSession(), get_export_file_store(request)
        )
        return service._verifications  # noqa: SLF001 - what the wiring hands over

    assert limiter_of(one) is limiter_of(one) is one.state.export_verification_limiter
    assert limiter_of(one) is not limiter_of(two)
    assert limiter_of(one).total_tokens == 2


def test_every_admin_operation_is_tagged_admin_and_asks_for_both_role_settings_cells(
    tmp_path: Path,
) -> None:
    app = create_app(
        Settings(
            cors_allowed_origins=["http://localhost:5173"],
            database_url=None,
            sqlite_path=tmp_path / "app.db",
        )
    )

    routes = [route for route in admin_router.routes if isinstance(route, APIRoute)]
    assert routes
    paths = app.openapi()["paths"]
    for route in routes:
        calls = {dependency.call for dependency in route.dependant.dependencies}
        assert {REQUIRE_VIEW, REQUIRE_MANAGE} <= calls
        for method in route.methods:
            assert paths[f"/api/v1{route.path}"][method.lower()]["tags"] == ["admin"]
    assert "admin" in {entry["name"] for entry in app.openapi()["tags"]}


# --- 沒有每日觸發者的執行方式在啟動時標示 (daily-scheduler design D9) ----------------------

DISABLED_LINE = "scheduler=disabled reason=in_process_tasks hint=run_daily_jobs"


def _lite_settings(tmp_path: Path, *, eager: bool) -> Settings:
    return Settings(
        cors_allowed_origins=["http://localhost:5173"],
        database_url=None,
        sqlite_path=tmp_path / "app.db",
        auth_secret=SecretStr("s" * 40),
        dataset_digest_key=SecretStr("d" * 40),
        celery_task_always_eager=eager,
    )


async def test_in_process_tasks_log_one_scheduler_disabled_warning_and_start(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    app = create_app(_lite_settings(tmp_path, eager=True))

    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as http:
            response = await http.get("/api/v1/health")

    lines = [line for line in capsys.readouterr().err.splitlines() if "scheduler=" in line]
    assert len(lines) == 1
    assert "level=WARNING" in lines[0]
    assert lines[0].endswith(f"msg={DISABLED_LINE}")
    assert response.status_code == 200


def test_queued_tasks_log_no_scheduler_disabled_line(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    create_app(_lite_settings(tmp_path, eager=False))

    assert "scheduler=disabled" not in capsys.readouterr().err


def test_the_api_celery_app_knows_the_iaa_task(tmp_path: Path) -> None:
    """In a fresh process: only ``app.main`` may have imported the task module."""
    probe = (
        "from pathlib import Path\n"
        "from app.core.config import Settings\n"
        "from app.main import create_app\n"
        "app = create_app(Settings(cors_allowed_origins=['http://localhost:5173'],"
        " database_url=None, sqlite_path=Path('app.db')))\n"
        "print('app.modules.task.tasks.compute_round_iaa' in app.state.celery_app.tasks)\n"
    )
    backend = Path(__file__).resolve().parents[2]
    result = subprocess.run(  # noqa: S603 - fixed argv, no shell
        [sys.executable, "-c", probe],
        cwd=tmp_path,
        env={"PATH": os.environ["PATH"], "PYTHONPATH": str(backend)},
        capture_output=True,
        text=True,
        check=False,
    )

    assert result.returncode == 0, result.stderr
    assert result.stdout.splitlines()[-1] == "True"


class _RecordingStore:
    def __init__(self) -> None:
        self.closed = False

    async def aclose(self) -> None:
        self.closed = True


class _EngineThatFailsToDispose:
    def __init__(self, error: Exception) -> None:
        self._error = error

    async def dispose(self) -> None:
        raise self._error


async def test_the_login_failure_store_is_closed_even_when_disposing_the_engine_fails(
    tmp_path: Path,
) -> None:
    app = create_app(
        Settings(
            cors_allowed_origins=["http://localhost:5173"],
            database_url=None,
            sqlite_path=tmp_path / "app.db",
            redis_url="redis://127.0.0.1:1",
        )
    )
    store = _RecordingStore()
    error = RuntimeError("dispose failed")

    with pytest.raises(RuntimeError) as raised:
        async with _lifespan_closing(store)(app):
            await app.state.engine.dispose()
            app.state.engine = _EngineThatFailsToDispose(error)

    assert raised.value is error
    assert store.closed is True
