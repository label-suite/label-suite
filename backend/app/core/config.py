"""The single settings entry point (backend-agent-rules B10).

Settings come only from environment variables (Hard Rule 8). They are split in three layers so that
migrations and the worker can run without the settings only the API needs (email-celery-worker
design D2):

- ``DatabaseSettings`` holds ``DATABASE_URL`` and ``SQLITE_PATH`` and derives the async (API)
  and sync (worker) SQLAlchemy URLs. Alembic's ``env.py`` reads only this class.
- ``WorkerSettings`` extends it with what the Celery worker needs as well: the queue address
  (``REDIS_URL``), the mail service (``RESEND_API_KEY``, ``MAIL_FROM`` and the non-production
  ``RESEND_API_BASE_URL``), the in-process switch ``CELERY_TASK_ALWAYS_EAGER``, ``LOG_LEVEL`` and
  ``DAILY_JOBS_UTC_TIME``. The worker, beat and ``run_daily_jobs`` read only this class.
- ``Settings`` extends that with the CORS, API-docs, proxy and sign-in settings the API needs
  (``AUTH_SECRET`` and the three ``GOOGLE_*``) and the public address mail links point to
  (``PUBLIC_BASE_URL``).

An empty string counts as unset for the optional secrets and the mail and queue settings, because
Compose passes an unset ``${VAR:-}`` as an empty string (login-auth-guard design D4).

Always build either class through ``load_settings`` so a validation failure turns into a
``ConfigError`` that names the environment variable and the reason but never echoes the configured
value (security-agent-rules S9).
"""

from datetime import time
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import Field, SecretStr, ValidationError, field_validator, model_validator
from pydantic_core import PydanticCustomError
from pydantic_settings import BaseSettings, NoDecode

from app.core.config_shapes import (
    is_plain_base_url,
    is_plain_origin,
    is_plain_redis_url,
    is_plain_utc_time,
    is_trusted_proxy_entry,
    with_redis_database,
)

__all__ = [
    "DEFAULT_DAILY_JOBS_UTC_TIME",
    "DEFAULT_RESEND_API_BASE_URL",
    "ConfigError",
    "DatabaseSettings",
    "LogLevel",
    "Settings",
    "WorkerSettings",
    "load_settings",
]

LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]
"""The accepted ``LOG_LEVEL`` values, upper case (clarification Q12)."""

_ASYNC_POSTGRES_SCHEME = "postgresql+asyncpg"
_SYNC_POSTGRES_SCHEME = "postgresql+psycopg2"
_ACCEPTED_POSTGRES_SCHEMES = frozenset({"postgresql", "postgresql+asyncpg", "postgres"})
AUTH_SECRET_MIN_LENGTH = 32
"""The shortest accepted ``AUTH_SECRET``, in characters (login-auth-guard system-design)."""
_GOOGLE_FIELDS = ("google_client_id", "google_client_secret", "google_redirect_uri")
DEFAULT_REDIS_URL = "redis://localhost:6379"
"""The queue address used when ``REDIS_URL`` is unset or empty (runtime-config)."""
# Redis databases of REDIS_URL: Celery broker, Celery results, sign-in failure counts.
_BROKER_DATABASE, _RESULT_BACKEND_DATABASE, _LOCKOUT_DATABASE = 0, 1, 2
_MAIL_FIELDS = ("resend_api_key", "mail_from")
DEFAULT_RESEND_API_BASE_URL = "https://api.resend.com"
"""Resend's production API address, used when ``RESEND_API_BASE_URL`` is unset or empty."""
DEFAULT_DAILY_JOBS_UTC_TIME = time(18, 0)
"""The daily trigger time used when ``DAILY_JOBS_UTC_TIME`` is unset or empty (02:00 in Taiwan)."""


def _empty_is_none(value: Any) -> Any:
    """Return ``None`` for an empty string or an empty ``SecretStr``, else ``value``."""
    if isinstance(value, str) and value == "":
        return None
    if isinstance(value, SecretStr) and value.get_secret_value() == "":
        return None
    return value


class ConfigError(Exception):
    """Raised when the environment does not form a valid configuration.

    The message holds one ``"<ENV_VAR>: <reason>"`` line per problem and never contains a configured
    value. It is a start-up and migration error only and is never turned into an HTTP response.
    """


class DatabaseSettings(BaseSettings):
    """Database settings shared by the API and the Alembic environment.

    Attributes:
        database_url: The production-tier PostgreSQL URL, normalised to the ``postgresql+asyncpg``
            driver; ``None`` selects the Lite tier.
        sqlite_path: Absolute path of the Lite-tier SQLite file.
    """

    database_url: str | None = None
    sqlite_path: Path = Path("./data/label_suite.db")

    @field_validator("database_url", mode="after")
    @classmethod
    def _normalise_database_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        scheme, separator, rest = value.partition("://")
        if not separator or scheme.lower() not in _ACCEPTED_POSTGRES_SCHEMES:
            raise ValueError(
                "unsupported scheme; only postgresql, postgresql+asyncpg and postgres are accepted"
            )
        return f"{_ASYNC_POSTGRES_SCHEME}://{rest}"

    @field_validator("sqlite_path", mode="after")
    @classmethod
    def _absolute_sqlite_path(cls, value: Path) -> Path:
        return value.expanduser().resolve()

    def is_lite(self) -> bool:
        """Return whether the Lite tier (SQLite) is selected, i.e. no ``DATABASE_URL``."""
        return self.database_url is None

    def async_database_url(self) -> str:
        """Return the SQLAlchemy async URL for the selected tier.

        Returns:
            The normalised ``postgresql+asyncpg://`` URL when ``DATABASE_URL`` is
            set, otherwise ``sqlite+aiosqlite:///<absolute SQLITE_PATH>``.
        """
        if self.database_url is not None:
            return self.database_url
        return f"sqlite+aiosqlite:///{self.sqlite_path}"

    def sync_database_url(self) -> str:
        """Return the SQLAlchemy sync URL the worker uses for the selected tier.

        Lite tier: ``sqlite:///<absolute SQLITE_PATH>``. Otherwise ``async_database_url()`` with
        only the driver swapped to ``postgresql+psycopg2``: host, credentials, database name and
        query string are kept, so the query parameters in ``DATABASE_URL`` must be ones both
        asyncpg and psycopg2 accept.
        """
        if self.database_url is None:
            return f"sqlite:///{self.sqlite_path}"
        rest = self.database_url.removeprefix(f"{_ASYNC_POSTGRES_SCHEME}://")
        return f"{_SYNC_POSTGRES_SCHEME}://{rest}"


class WorkerSettings(DatabaseSettings):
    """Settings the API and the Celery worker share: database, queue, mail and log level.

    The worker builds this class (``load_settings(WorkerSettings)``), so it never needs
    ``CORS_ALLOWED_ORIGINS`` or ``AUTH_SECRET`` (runtime-config "worker 只需要自己的設定").
    ``Settings`` extends it, so the API applies exactly the same checks.

    Attributes:
        redis_url: ``REDIS_URL``, ``redis://`` or ``rediss://`` plus a host, with an optional port,
            credentials and query string, and an empty path or ``/`` (no database number);
            ``redis://localhost:6379`` when unset or empty. Use ``broker_url`` and
            ``result_backend_url`` instead of reading it. Left out of ``repr``, because it may hold
            credentials.
        resend_api_key: ``RESEND_API_KEY``; ``None`` when unset or empty.
        mail_from: ``MAIL_FROM``, the sender of every mail; ``None`` when unset or empty. It must
            not contain CR or LF (sender-header injection, Hard Rule 9). ``RESEND_API_KEY`` and
            ``MAIL_FROM`` are set together or not at all; a partial set is rejected, naming the
            missing variable.
        resend_api_base_url: ``RESEND_API_BASE_URL``, an override of the mail provider's base
            address without a trailing ``/``: ``http://`` or ``https://`` plus a host and an
            optional port, with no path, query string, fragment or credentials. ``None`` when unset
            or empty. Any value is rejected together with ``DATABASE_URL``, so only the Lite tier
            (local development and e2e) can point mail at a stand-in (self-register design D7). Use
            ``resend_base_url()`` instead of reading it.
        celery_task_always_eager: ``CELERY_TASK_ALWAYS_EAGER``; when true, background tasks run in
            the calling process instead of through the queue. False by default, and rejected
            together with ``DATABASE_URL``, so only the Lite tier can turn it on.
        log_level: The lowest level the whole backend writes, from ``LOG_LEVEL``; case-insensitive,
            normalised to upper case and ``INFO`` by default. The database engine, pool and driver
            loggers do not follow it (``configure_logging`` pins them to ``WARNING``), and
            ``DatabaseSettings`` (Alembic) never reads it.
        daily_jobs_utc_time: ``DAILY_JOBS_UTC_TIME``, the UTC time every daily job is triggered at:
            ``HH:MM`` (``is_plain_utc_time``), ``18:00`` when unset or empty.
    """

    # Hidden from repr: the URL may hold Redis credentials (security-agent-rules S9).
    redis_url: str = Field(default=DEFAULT_REDIS_URL, repr=False)
    resend_api_key: SecretStr | None = None
    mail_from: str | None = None
    resend_api_base_url: str | None = None
    celery_task_always_eager: bool = False
    log_level: LogLevel = "INFO"
    daily_jobs_utc_time: time = DEFAULT_DAILY_JOBS_UTC_TIME

    @field_validator("daily_jobs_utc_time", mode="before")
    @classmethod
    def _plain_daily_jobs_utc_time(cls, value: Any) -> Any:
        # PydanticCustomError keeps the reason as written, with no "Value error, " prefix.
        if value == "":
            return DEFAULT_DAILY_JOBS_UTC_TIME
        if isinstance(value, str) and not is_plain_utc_time(value):
            raise PydanticCustomError("utc_time", "must be HH:MM in UTC (00:00-23:59)")
        return value

    @field_validator("resend_api_key", "mail_from", "resend_api_base_url", mode="before")
    @classmethod
    def _empty_is_unset(cls, value: Any) -> Any:
        return _empty_is_none(value)

    @field_validator("redis_url", mode="before")
    @classmethod
    def _empty_redis_url_is_default(cls, value: Any) -> Any:
        return DEFAULT_REDIS_URL if value == "" else value

    @field_validator("redis_url", mode="after")
    @classmethod
    def _plain_redis_url(cls, value: str) -> str:
        if not is_plain_redis_url(value):
            raise ValueError(
                "must be redis:// or rediss:// plus a host, with an optional port, "
                'credentials and query string, and no path other than "/" '
                "(the database numbers are fixed)"
            )
        return value

    @field_validator("resend_api_base_url", mode="after")
    @classmethod
    def _plain_resend_api_base_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not is_plain_base_url(value, allow_path=False):
            raise ValueError(
                "must be http:// or https:// plus a host and an optional port, with no "
                "path, query string, fragment or credentials"
            )
        return value.rstrip("/")

    @field_validator("mail_from", mode="after")
    @classmethod
    def _single_line_mail_from(cls, value: str | None) -> str | None:
        if value is not None and ("\r" in value or "\n" in value):
            raise ValueError("must not contain a carriage return or a line feed")
        return value

    @field_validator("log_level", mode="before")
    @classmethod
    def _upper_case_log_level(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.upper()
        return value

    @model_validator(mode="after")
    def _worker_combinations(self) -> "WorkerSettings":
        problems: list[str] = []
        missing = [name for name in _MAIL_FIELDS if getattr(self, name) is None]
        if 0 < len(missing) < len(_MAIL_FIELDS):
            problems.extend(
                f"{name.upper()}: required when any mail setting is set; set "
                "RESEND_API_KEY and MAIL_FROM together, or neither"
                for name in missing
            )
        if self.celery_task_always_eager and self.database_url is not None:
            problems.append(
                "CELERY_TASK_ALWAYS_EAGER: must not be true when DATABASE_URL is set; "
                "running background tasks in the calling process is for the Lite tier only"
            )
        if self.resend_api_base_url is not None and self.database_url is not None:
            problems.append(
                "RESEND_API_BASE_URL: must not be set when DATABASE_URL is set; pointing "
                "mail at another address is for the Lite tier only"
            )
        if problems:
            raise ValueError("\n".join(problems))
        return self

    def mail_configured(self) -> bool:
        """Return whether a mail service is configured: both ``RESEND_API_KEY`` and ``MAIL_FROM``.

        The API (``selfRegistrationEnabled``) and the worker decide with this one check.
        """
        return self.resend_api_key is not None and self.mail_from is not None

    def resend_base_url(self) -> str:
        """Return the mail provider's base address: the override, else Resend's production one.

        ``ResendTransport`` sends to ``<this>/emails``; the address never goes into a log.
        """
        return self.resend_api_base_url or DEFAULT_RESEND_API_BASE_URL

    def broker_url(self) -> str:
        """Return the Celery broker URL: ``REDIS_URL`` with database 0, query string kept."""
        return with_redis_database(self.redis_url, _BROKER_DATABASE)

    def result_backend_url(self) -> str:
        """Return the Celery result backend URL: ``REDIS_URL`` with database 1, query kept."""
        return with_redis_database(self.redis_url, _RESULT_BACKEND_DATABASE)


class Settings(WorkerSettings):
    """Full API settings: the worker layer plus CORS, API docs, proxies and sign-in.

    Attributes:
        cors_allowed_origins: The explicit origin list (the only required setting); each item is
            ``http(s)://host[:port]`` without a path, and ``*`` is rejected (Hard Rule 7).
        cors_allow_credentials: Whether CORS responses allow credentials.
        api_docs_enabled: Whether the built-in ``/docs``, ``/docs/oauth2-redirect``, ``/redoc`` and
            ``/openapi.json`` routes are served; the production compose file pins it to false.
        forwarded_allow_ips: The proxy addresses uvicorn trusts for ``X-Forwarded-For`` and
            ``X-Forwarded-Proto``, from ``FORWARDED_ALLOW_IPS``: a comma-separated list of single IP
            addresses or CIDR networks, trimmed, ``["127.0.0.1", "::1"]`` by default. The backend
            only validates it; uvicorn reads the same variable and does the matching. ``*``, a
            zero-length prefix, host bits, hostnames, empty items and an empty list are rejected
            because uvicorn would trust everyone or drop them silently.
        auth_secret: ``AUTH_SECRET``, at least 32 characters; ``None`` when unset or empty.
            ``create_app`` replaces ``None`` with the value ``resolve_auth_secret`` returns
            (generated on the Lite tier, required on the production tier), so after start-up it is
            always set.
        google_client_id: ``GOOGLE_CLIENT_ID``; ``None`` when unset or empty.
        google_client_secret: ``GOOGLE_CLIENT_SECRET``; ``None`` when unset or empty.
        google_redirect_uri: ``GOOGLE_REDIRECT_URI``; ``None`` when unset or empty. The three Google
            settings are set together or not at all; a partial set is rejected, naming each missing
            variable.
        public_base_url: ``PUBLIC_BASE_URL``, the public address the links in mail point to, without
            a trailing ``/``: ``http://`` or ``https://`` plus a host, with an optional port and
            path prefix, and no query string, fragment, credentials, CR or LF. ``None`` when unset
            or empty; required when ``mail_configured()`` is true (self-register design D6). The
            worker does not read it: links are composed in the API.
    """

    cors_allowed_origins: Annotated[list[str], NoDecode]
    cors_allow_credentials: bool = True
    api_docs_enabled: bool = True
    forwarded_allow_ips: Annotated[list[str], NoDecode] = ["127.0.0.1", "::1"]  # noqa: RUF012
    auth_secret: SecretStr | None = None
    google_client_id: str | None = None
    google_client_secret: SecretStr | None = None
    google_redirect_uri: str | None = None
    public_base_url: str | None = None

    @field_validator(
        "auth_secret",
        "google_client_id",
        "google_client_secret",
        "google_redirect_uri",
        "public_base_url",
        mode="before",
    )
    @classmethod
    def _empty_login_setting_is_unset(cls, value: Any) -> Any:
        return _empty_is_none(value)

    @field_validator("auth_secret", mode="after")
    @classmethod
    def _long_enough_auth_secret(cls, value: SecretStr | None) -> SecretStr | None:
        if value is not None and len(value.get_secret_value()) < AUTH_SECRET_MIN_LENGTH:
            raise ValueError(f"must be at least {AUTH_SECRET_MIN_LENGTH} characters")
        return value

    @field_validator("public_base_url", mode="after")
    @classmethod
    def _plain_public_base_url(cls, value: str | None) -> str | None:
        if value is None:
            return None
        if not is_plain_base_url(value, allow_path=True):
            raise ValueError(
                "must be http:// or https:// plus a host, with an optional port and path "
                "prefix, and no query string, fragment, credentials or line break"
            )
        return value.rstrip("/")

    @model_validator(mode="after")
    def _public_base_url_with_mail(self) -> "Settings":
        if self.mail_configured() and self.public_base_url is None:
            raise ValueError(
                "PUBLIC_BASE_URL: required when RESEND_API_KEY and MAIL_FROM are set; it is "
                "the public address the links in mail point to"
            )
        return self

    @model_validator(mode="after")
    def _google_all_or_nothing(self) -> "Settings":
        missing = [name for name in _GOOGLE_FIELDS if getattr(self, name) is None]
        if 0 < len(missing) < len(_GOOGLE_FIELDS):
            raise ValueError(
                "\n".join(
                    f"{name.upper()}: required when any Google setting is set; set "
                    "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and GOOGLE_REDIRECT_URI "
                    "together, or none of them"
                    for name in missing
                )
            )
        return self

    def google_configured(self) -> bool:
        """Return whether this deployment has Google sign-in configured (all three set)."""
        return all(getattr(self, name) is not None for name in _GOOGLE_FIELDS)

    def lockout_redis_url(self) -> str:
        """Return the API-only sign-in failure counts' URL: ``REDIS_URL`` with database 2."""
        return with_redis_database(self.redis_url, _LOCKOUT_DATABASE)

    @field_validator("cors_allowed_origins", mode="before")
    @classmethod
    def _parse_allowed_origins(cls, value: Any) -> list[str]:
        if isinstance(value, str):
            items = [item.strip() for item in value.split(",")]
        elif isinstance(value, list | tuple):
            items = [str(item).strip() for item in value]
        else:
            raise ValueError("must be a comma-separated list of origins")
        origins = [item for item in items if item]
        if not origins:
            raise ValueError("must list at least one origin")
        if any("*" in origin for origin in origins):
            raise ValueError('must not contain "*"; list every origin explicitly')
        for origin in origins:
            if not is_plain_origin(origin):
                raise ValueError("each origin must be http(s)://host[:port] without a path")
        return origins

    @field_validator("forwarded_allow_ips", mode="before")
    @classmethod
    def _parse_forwarded_allow_ips(cls, value: Any) -> list[str]:
        if isinstance(value, str):
            items = [item.strip() for item in value.split(",")]
        elif isinstance(value, list | tuple):
            items = [str(item).strip() for item in value]
        else:
            raise ValueError("must be a comma-separated list of IP addresses or networks")
        if not items or items == [""]:
            raise ValueError("must list at least one IP address or network")
        for item in items:
            if not is_trusted_proxy_entry(item):
                raise ValueError(
                    "each item must be a single IP address or a CIDR network with no host "
                    "bits set and a non-zero prefix length; "
                    '"*", hostnames and empty items are not accepted'
                )
        return items


def load_settings[SettingsT: DatabaseSettings](cls: type[SettingsT]) -> SettingsT:
    """Build ``cls`` from the environment, hiding values from any error.

    Args:
        cls: ``DatabaseSettings`` or a subclass (``WorkerSettings``, ``Settings``).

    Returns:
        The validated settings instance.

    Raises:
        ConfigError: When validation fails. The message has one ``"<ENV_VAR>: <reason>"`` line per
            error, where ``<ENV_VAR>`` is the upper-cased field name (there is no env prefix), and
            contains no configured value. The original ``ValidationError`` is suppressed
            (``from None``) because its text and traceback include the input.
    """
    try:
        return cls()
    except ValidationError as exc:
        lines = []
        for error in exc.errors(include_input=False, include_url=False):
            loc = error["loc"]
            if loc:
                lines.append(f"{str(loc[0]).upper()}: {error['msg']}")
            elif error["type"] == "value_error" and "ctx" in error:
                # A whole-model check (the Google and mail all-or-nothing rules, the
                # eager guard) already writes one "<ENV_VAR>: <reason>" line per problem.
                lines.append(str(error["ctx"]["error"]))
            else:
                lines.append(f"CONFIGURATION: {error['msg']}")
        raise ConfigError("\n".join(lines)) from None
