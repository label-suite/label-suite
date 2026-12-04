"""Per-worker PostgreSQL databases for parallel test runs (pytest-xdist design D4).

Under ``pytest -n`` every worker gets its own database on the server ``TEST_DATABASE_URL``
points at, named ``<base database>_<worker id>`` (``postgres`` becomes ``postgres_gw0``).
``worker_database_name`` and ``worker_database_url`` only build and check that name and
touch no database; the checks run before anything is created or dropped, so a name that
could collide, that PostgreSQL would silently truncate, or that would need quoting never
reaches SQL.

``owned_worker_database`` creates the database and drops it again. The name is predictable,
so a database of that name may belong to someone else or to another run on the same server.
Before touching it, the worker takes a session-level advisory lock keyed on the name, on a
connection to the base database that it keeps for the whole session; a run that cannot get
the lock fails without dropping or creating anything. Holding the lock, it drops only a
database that carries ``WORKER_DATABASE_MARKER`` as its comment (such a leftover is stale,
since its owner no longer holds the lock), keeps any unmarked one and fails, and at the end
drops the database it created before releasing the lock.
"""

import hashlib
import re
from collections.abc import Callable, Iterator
from contextlib import contextmanager

from sqlalchemy import Connection, Engine, make_url, text

__all__ = [
    "MAX_IDENTIFIER_BYTES",
    "WORKER_DATABASE_MARKER",
    "WorkerDatabaseNameError",
    "mark_worker_database",
    "owned_worker_database",
    "worker_database_lock_key",
    "worker_database_name",
    "worker_database_url",
]

WORKER_DATABASE_MARKER = "label-suite pytest-xdist worker database; safe to drop"
"""The comment that marks a database as a per-worker test database this suite may drop."""

_LOCK_NAMESPACE = b"label-suite pytest-xdist worker database:"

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


def _comment_of(connection: Connection, name: str) -> tuple[bool, str | None]:
    row = connection.execute(
        text("SELECT shobj_description(oid, 'pg_database') FROM pg_database WHERE datname = :name"),
        {"name": name},
    ).first()
    return (False, None) if row is None else (True, row[0])


def worker_database_lock_key(name: str) -> int:
    """Return the advisory lock key that guards the per-worker database ``name``.

    Args:
        name: A name from ``worker_database_name``.

    Returns:
        A signed 64-bit integer derived from ``name`` alone, so every run computes the same
        key for the same name; ``pg_try_advisory_lock`` takes it as a ``bigint``.
    """
    digest = hashlib.blake2b(_LOCK_NAMESPACE + name.encode(), digest_size=8).digest()
    return int.from_bytes(digest, "big", signed=True)


def _drop_marked_leftover(connection: Connection, name: str) -> None:
    exists, comment = _comment_of(connection, name)
    if not exists:
        return
    if comment != WORKER_DATABASE_MARKER:
        raise RuntimeError(
            f"database {name!r} already exists and is not marked as a label-suite per-worker "
            "test database, so it is left untouched; drop or rename it yourself, or point "
            "TEST_DATABASE_URL at another database name"
        )
    connection.execute(text(f'DROP DATABASE "{name}" WITH (FORCE)'))


def mark_worker_database(connection: Connection, name: str) -> None:
    """Give the database ``name`` the ``WORKER_DATABASE_MARKER`` comment.

    Args:
        connection: An AUTOCOMMIT connection to the base database.
        name: A name from ``worker_database_name``.
    """
    connection.execute(text(f"COMMENT ON DATABASE \"{name}\" IS '{WORKER_DATABASE_MARKER}'"))


@contextmanager
def owned_worker_database(
    admin: Engine,
    name: str,
    *,
    mark: Callable[[Connection, str], None] = mark_worker_database,
) -> Iterator[None]:
    """Own the per-worker database ``name`` for the block: create it, then drop it.

    Args:
        admin: An AUTOCOMMIT engine on the base database, used only for these statements.
        name: A name from ``worker_database_name``.
        mark: Writes the marker onto the new database; ``mark_worker_database`` unless a
            test injects a failure.

    Side effects:
        Keeps one connection to the base database for the whole block, holding the advisory
        lock ``worker_database_lock_key(name)``. With the lock held, a leftover ``name``
        carrying ``WORKER_DATABASE_MARKER`` is dropped ``WITH (FORCE)`` (its owner is gone),
        then ``name`` is created and given the marker. From the moment it is created, the
        database is dropped ``WITH (FORCE)`` on the way out (after the block, or when marking
        it fails) while the lock is still held, and then the lock is released, so no
        unmarked database is ever left behind.

    Raises:
        RuntimeError: Another run holds the lock (nothing is dropped or created), or ``name``
            exists without the marker (it is kept).
        DBAPIError: Creating the database failed, for example without ``CREATEDB``.
    """
    key = worker_database_lock_key(name)
    with admin.connect() as connection:
        locked = connection.execute(
            text("SELECT pg_try_advisory_lock(:key)"), {"key": key}
        ).scalar_one()
        if not locked:
            raise RuntimeError(
                f"another test run is using the per-worker test database {name!r} (it holds "
                "its lock on the same server), so it is left alone; wait for that run or "
                "point TEST_DATABASE_URL at another database name"
            )
        try:
            _drop_marked_leftover(connection, name)
            connection.execute(text(f'CREATE DATABASE "{name}"'))
            try:
                mark(connection, name)
                yield
            finally:
                connection.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        finally:
            connection.execute(text("SELECT pg_advisory_unlock(:key)"), {"key": key})
