"""Unit tests for ``app/core/audit_retention.py`` without a database.

Spec ``audit-log`` "個資自寫下起保留 13 個月": the cutoff is the run's moment moved back 13
calendar months with ``months_before`` (the last day of a shorter month), so a record
written exactly at the cutoff is due and one a microsecond later is not. The policy
refuses values a run cannot honour, and the two statement builders refuse arguments
outside their bounds before any SQL exists. ``personal_data_of_target`` (an account
deletion's clearing, spec ``audit-log`` "帳號刪除時當下清除這個帳號的個資") is held to
the same bounds.
"""

import inspect
import time
from datetime import UTC, datetime, timedelta, timezone

import pytest
from sqlalchemy import Select, Update
from sqlalchemy.dialects import postgresql, sqlite

from app.core.audit_retention import (
    AuditPersonalDataPurge,
    AuditRetentionOutcome,
    AuditRetentionPolicy,
    clear_personal_data,
    due_personal_data,
    personal_data_of_target,
)
from app.core.clock import months_before, utc_now

NOW = datetime(2027, 3, 31, 10, 0, tzinfo=UTC)


def test_the_defaults() -> None:
    policy = AuditRetentionPolicy()

    assert (policy.retention_months, policy.batch_size, policy.time_budget) == (
        13,
        500,
        timedelta(seconds=240),
    )


def test_the_cutoff_reads_the_wall_clock_and_the_budget_a_monotonic_one() -> None:
    parameters = inspect.signature(AuditPersonalDataPurge).parameters

    assert parameters["clock"].default is utc_now
    assert parameters["timer"].default is time.monotonic


@pytest.mark.parametrize(
    ("now", "cutoff"),
    [
        (NOW, datetime(2026, 2, 28, 10, 0, tzinfo=UTC)),
        (datetime(2029, 3, 31, 10, 0, tzinfo=UTC), datetime(2028, 2, 29, 10, 0, tzinfo=UTC)),
        (datetime(2027, 1, 15, 8, 30, 5, tzinfo=UTC), datetime(2025, 12, 15, 8, 30, 5, tzinfo=UTC)),
    ],
    ids=["month-end", "leap-year", "mid-month-across-a-year"],
)
def test_the_cutoff_is_thirteen_calendar_months_back(now: datetime, cutoff: datetime) -> None:
    assert AuditRetentionPolicy().cutoff(now) == cutoff
    assert AuditRetentionPolicy().cutoff(now) == months_before(now, 13)


def test_the_cutoff_follows_the_configured_months() -> None:
    assert AuditRetentionPolicy(retention_months=1).cutoff(NOW) == datetime(
        2027, 2, 28, 10, 0, tzinfo=UTC
    )


@pytest.mark.parametrize(
    "overrides",
    [
        {"retention_months": 0},
        {"batch_size": 0},
        {"batch_size": 1001},
        {"time_budget": timedelta(0)},
        {"time_budget": timedelta(seconds=-1)},
    ],
    ids=["no-months", "empty-batch", "batch-over-1000", "no-budget", "negative-budget"],
)
def test_a_policy_a_run_cannot_honour_is_refused(overrides: dict[str, object]) -> None:
    with pytest.raises(ValueError):
        AuditRetentionPolicy(**overrides)  # type: ignore[arg-type]


def test_a_policy_at_its_bounds_is_accepted() -> None:
    policy = AuditRetentionPolicy(retention_months=1, batch_size=1000)

    assert (policy.retention_months, policy.batch_size) == (1, 1000)
    assert AuditRetentionPolicy(batch_size=1).batch_size == 1


def test_the_policy_and_the_outcome_cannot_be_changed() -> None:
    outcome = AuditRetentionOutcome(cleared=2, batches=1, complete=True)

    with pytest.raises(AttributeError):
        AuditRetentionPolicy().batch_size = 2  # type: ignore[misc]
    with pytest.raises(AttributeError):
        outcome.cleared = 3  # type: ignore[misc]


def _sql(statement: Select[int] | Update, dialect: str) -> str:
    target = postgresql.dialect() if dialect == "pg" else sqlite.dialect()  # type: ignore[no-untyped-call]
    compiled = statement.compile(dialect=target)
    return " ".join(str(compiled).split())


@pytest.mark.parametrize("dialect", ["pg", "sqlite"])
def test_the_due_selection_reads_kept_records_oldest_first(dialect: str) -> None:
    sql = _sql(due_personal_data(NOW, 500), dialect)

    assert sql.startswith("SELECT audit_events.id FROM audit_events WHERE")
    assert "audit_events.pii_values IS NOT NULL" in sql
    assert "audit_events.occurred_at <=" in sql
    assert "ORDER BY audit_events.occurred_at, audit_events.id" in sql
    assert "LIMIT" in sql


@pytest.mark.parametrize("dialect", ["pg", "sqlite"])
def test_clearing_sets_only_pii_values_to_sql_null(dialect: str) -> None:
    sql = _sql(clear_personal_data([3, 1, 2]), dialect)

    assert sql.startswith("UPDATE audit_events SET pii_values=NULL WHERE audit_events.id IN")
    assert sql.endswith("AND audit_events.pii_values IS NOT NULL")


@pytest.mark.parametrize(
    ("cutoff", "limit"),
    [
        (NOW, 0),
        (NOW, 1001),
        (NOW.replace(tzinfo=None), 500),
    ],
    ids=["no-limit", "limit-over-1000", "naive-cutoff"],
)
def test_a_due_selection_outside_its_bounds_is_refused(cutoff: datetime, limit: int) -> None:
    with pytest.raises(ValueError):
        due_personal_data(cutoff, limit)


def test_a_due_selection_at_its_bounds_and_in_any_zone_is_accepted() -> None:
    taipei = timezone(timedelta(hours=8))

    assert isinstance(due_personal_data(NOW, 1), Select)
    assert isinstance(due_personal_data(NOW.astimezone(taipei), 1000), Select)


@pytest.mark.parametrize(
    "event_ids",
    [[], list(range(1, 1002)), [1, 0], [-1], [True], ["1"]],
    ids=["empty", "over-1000", "zero", "negative", "bool", "text"],
)
def test_a_clear_outside_its_bounds_is_refused(event_ids: list[object]) -> None:
    with pytest.raises(ValueError):
        clear_personal_data(event_ids)  # type: ignore[arg-type]


def test_a_clear_of_1000_records_is_accepted() -> None:
    assert isinstance(clear_personal_data(range(1, 1001)), Update)


@pytest.mark.parametrize("dialect", ["pg", "sqlite"])
def test_the_target_selection_reads_one_targets_kept_records_oldest_first(dialect: str) -> None:
    sql = _sql(personal_data_of_target("user", "b-id", 500), dialect)

    assert sql.startswith("SELECT audit_events.id FROM audit_events WHERE")
    assert "audit_events.target_type =" in sql
    assert "audit_events.target_id =" in sql
    assert "audit_events.pii_values IS NOT NULL" in sql
    assert "occurred_at <=" not in sql
    assert "ORDER BY audit_events.occurred_at, audit_events.id" in sql
    assert "LIMIT" in sql


@pytest.mark.parametrize(
    ("target_type", "target_id", "limit"),
    [
        ("", "b-id", 500),
        ("u" * 65, "b-id", 500),
        ("user", "", 500),
        ("user", "i" * 65, 500),
        ("user", "b-id", 0),
        ("user", "b-id", 1001),
    ],
    ids=["no-type", "type-over-64", "no-id", "id-over-64", "no-limit", "limit-over-1000"],
)
def test_a_target_selection_outside_its_bounds_is_refused(
    target_type: str, target_id: str, limit: int
) -> None:
    with pytest.raises(ValueError):
        personal_data_of_target(target_type, target_id, limit)


def test_a_target_selection_at_its_bounds_is_accepted() -> None:
    assert isinstance(personal_data_of_target("u", "i", 1), Select)
    assert isinstance(personal_data_of_target("u" * 64, "i" * 64, 1000), Select)
