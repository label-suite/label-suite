"""Unit tests for the per-worker PostgreSQL database name builder (pytest-xdist design D4).

``worker_database_url`` is what ``tests/conftest.py`` runs at import time; these tests pin the
name it builds and the checks that run before any database is created or dropped.
"""

import re
import secrets
from urllib.parse import quote

import pytest
from sqlalchemy import make_url

from tests.support.database import (
    MAX_IDENTIFIER_BYTES,
    WorkerDatabaseNameError,
    worker_database_lock_key,
    worker_database_name,
    worker_database_url,
)

PASSWORD = secrets.token_urlsafe(16)
"""Generated per run so no credential is written down (Hard Rule 8)."""

BASE_URL = f"postgresql+asyncpg://postgres:{PASSWORD}@db.internal:5433/postgres"


def test_url_is_returned_unchanged_without_a_worker_id() -> None:
    assert worker_database_url(BASE_URL, None) == BASE_URL


def test_worker_id_is_appended_to_the_database_name() -> None:
    assert worker_database_name("postgres", "gw3") == "postgres_gw3"


def test_worker_url_changes_only_the_database_name() -> None:
    base = make_url(BASE_URL)

    worker = make_url(worker_database_url(BASE_URL, "gw3"))

    assert worker.database == "postgres_gw3"
    assert worker.drivername == base.drivername
    assert worker.username == base.username
    assert worker.password == base.password
    assert worker.host == base.host
    assert worker.port == base.port
    assert worker.query == base.query


def test_worker_url_keeps_a_password_that_needs_escaping() -> None:
    password = f"{secrets.token_urlsafe(8)}@/:%{secrets.token_urlsafe(8)}"
    base_url = f"postgresql+asyncpg://postgres:{quote(password, safe='')}@localhost:5433/postgres"

    worker = make_url(worker_database_url(base_url, "gw0"))

    assert worker.password == password
    assert worker.database == "postgres_gw0"


@pytest.mark.parametrize("worker_id", ["gw0", "gw1", "gw9", "gw10", "gw123"])
def test_name_never_equals_the_base_and_has_the_worker_shape(worker_id: str) -> None:
    name = worker_database_name("postgres", worker_id)

    assert name != "postgres"
    assert re.fullmatch(r"postgres_gw[0-9]+", name)


@pytest.mark.parametrize("worker_id", ["", "gw", "master", "gw-1", "gw1;drop", "GW1", "gw1 "])
def test_worker_id_outside_the_xdist_shape_is_rejected(worker_id: str) -> None:
    with pytest.raises(WorkerDatabaseNameError) as error:
        worker_database_name("postgres", worker_id)

    assert repr(worker_id) in str(error.value)


@pytest.mark.parametrize(
    "base_name",
    ["label-suite", "label suite", 'post"gres', "db;drop", "測試", "postgres\n"],
)
def test_name_with_characters_outside_letters_digits_and_underscore_is_rejected(
    base_name: str,
) -> None:
    with pytest.raises(WorkerDatabaseNameError) as error:
        worker_database_name(base_name, "gw0")

    message = str(error.value)
    assert repr(f"{base_name}_gw0") in message
    assert "letters, digits and underscores" in message


def test_name_at_the_identifier_limit_is_accepted() -> None:
    base_name = "a" * (MAX_IDENTIFIER_BYTES - len("_gw0"))

    name = worker_database_name(base_name, "gw0")

    assert len(name.encode()) == MAX_IDENTIFIER_BYTES


def test_name_over_the_identifier_limit_is_rejected_not_truncated() -> None:
    base_name = "a" * (MAX_IDENTIFIER_BYTES - len("_gw0") + 1)

    with pytest.raises(WorkerDatabaseNameError) as error:
        worker_database_name(base_name, "gw0")

    message = str(error.value)
    assert repr(f"{base_name}_gw0") in message
    assert "too long" in message
    assert f"{MAX_IDENTIFIER_BYTES} bytes" in message


def test_identifier_limit_is_postgresql_namedatalen_minus_one() -> None:
    assert MAX_IDENTIFIER_BYTES == 63


def test_url_without_a_database_name_is_rejected() -> None:
    with pytest.raises(WorkerDatabaseNameError) as error:
        worker_database_url("postgresql+asyncpg://postgres@localhost:5433", "gw0")

    assert "no database name" in str(error.value)


def test_worker_url_rejects_an_over_long_name() -> None:
    long_url = f"postgresql+asyncpg://postgres@localhost:5433/{'a' * 60}"

    with pytest.raises(WorkerDatabaseNameError, match="too long"):
        worker_database_url(long_url, "gw0")


def test_lock_key_is_a_stable_signed_64_bit_integer() -> None:
    key = worker_database_lock_key("postgres_gw0")

    assert key == worker_database_lock_key("postgres_gw0")
    assert -(2**63) <= key < 2**63


def test_lock_keys_differ_between_worker_databases() -> None:
    keys = {worker_database_lock_key(f"postgres_gw{n}") for n in range(64)}

    assert len(keys) == 64
