"""Per-worker PostgreSQL database names for parallel test runs (pytest-xdist design D4).

Under ``pytest -n`` every worker gets its own database on the server ``TEST_DATABASE_URL``
points at, named ``<base database>_<worker id>`` (``postgres`` becomes ``postgres_gw0``).
The functions here only build and check that name; they touch no database. The checks run
before ``tests/conftest.py`` creates or drops anything, so a name that could collide, that
PostgreSQL would silently truncate, or that would need quoting never reaches SQL.
"""

import re

from sqlalchemy import make_url

__all__ = [
    "MAX_IDENTIFIER_BYTES",
    "WorkerDatabaseNameError",
    "worker_database_name",
    "worker_database_url",
]

MAX_IDENTIFIER_BYTES = 63
"""PostgreSQL's identifier limit (``NAMEDATALEN`` minus one); longer names are truncated."""

_WORKER_ID = re.compile(r"gw[0-9]+")
_SAFE_NAME = re.compile(r"[A-Za-z0-9_]+")


class WorkerDatabaseNameError(ValueError):
    """The per-worker database name cannot be built or is not safe to use."""


def worker_database_name(base_name: str, worker_id: str) -> str:
    """Return ``<base_name>_<worker_id>``, the database one xdist worker uses.

    Args:
        base_name: The database name in ``TEST_DATABASE_URL``.
        worker_id: The xdist worker id from ``PYTEST_XDIST_WORKER``, ``gw`` plus digits.

    Returns:
        The worker's database name; it always differs from ``base_name``.

    Raises:
        WorkerDatabaseNameError: The worker id is not ``gw`` plus digits, or the name holds
            anything but ASCII letters, digits and underscores, or it is longer than
            ``MAX_IDENTIFIER_BYTES`` bytes. The name is never truncated, because two
            truncated names could be the same database.
    """
    if _WORKER_ID.fullmatch(worker_id) is None:
        raise WorkerDatabaseNameError(
            f"xdist worker id {worker_id!r} is not 'gw' followed by digits"
        )
    name = f"{base_name}_{worker_id}"
    if _SAFE_NAME.fullmatch(name) is None:
        raise WorkerDatabaseNameError(
            f"per-worker test database name {name!r} may only hold ASCII letters, digits "
            "and underscores; rename the database in TEST_DATABASE_URL"
        )
    size = len(name.encode())
    if size > MAX_IDENTIFIER_BYTES:
        raise WorkerDatabaseNameError(
            f"per-worker test database name {name!r} is too long: {size} bytes, PostgreSQL "
            f"allows {MAX_IDENTIFIER_BYTES} bytes; shorten the database name in "
            "TEST_DATABASE_URL"
        )
    return name


def worker_database_url(base_url: str, worker_id: str | None) -> str:
    """Return ``base_url`` pointed at the worker's own database.

    Args:
        base_url: ``TEST_DATABASE_URL`` as configured.
        worker_id: ``PYTEST_XDIST_WORKER``, or ``None`` when the run is not parallel.

    Returns:
        ``base_url`` itself without a worker id; otherwise the same URL (driver, user,
        password, host, port and query unchanged) with the database renamed by
        ``worker_database_name``.

    Raises:
        WorkerDatabaseNameError: ``base_url`` names no database, or
            ``worker_database_name`` rejects the name.
    """
    if worker_id is None:
        return base_url
    url = make_url(base_url)
    if not url.database:
        raise WorkerDatabaseNameError(
            "TEST_DATABASE_URL has no database name to derive per-worker databases from"
        )
    name = worker_database_name(url.database, worker_id)
    return url.set(database=name).render_as_string(hide_password=False)
