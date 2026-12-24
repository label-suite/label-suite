"""The rules of an export: its state, its limits, and what may be stored (export-files 5.1)."""

import dataclasses
import uuid
from datetime import UTC, datetime, timedelta
from itertools import combinations
from typing import Any

import pytest

from app.modules.task.export_rules import (
    MAX_SNAPSHOT_BYTES,
    ExportRequest,
    ExportState,
    check_exported_at,
    check_failure_code,
    check_file_name,
    check_request,
    expiry_of,
    export_state,
    is_overdue,
    overdue_limit,
    request_digest,
    retention_limit,
)

NOW = datetime(2027, 3, 1, 12, 0, tzinfo=UTC)
TICK = timedelta(microseconds=1)
RUNS = (uuid.UUID(int=1), uuid.UUID(int=2))


def _request(**changes: Any) -> ExportRequest:
    return dataclasses.replace(
        ExportRequest(
            idempotency_key=uuid.UUID(int=9),
            is_background=False,
            export_format="json",
            export_format_version=1,
            conditions_version=1,
            conditions_snapshot={"zeta": 1.0, "alpha": "文字"},
            export_type="all",
            scope_type="task",
            run_ids=RUNS,
        ),
        **changes,
    )


def _state(**changes: Any) -> ExportState:
    values: dict[str, Any] = {
        "status": "ready",
        "requested_at": NOW,
        "expires_at": expiry_of(NOW),
        "source_deleted_at": None,
        "is_revoked": False,
        "now": NOW,
    }
    return export_state(**(values | changes))


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        ({"is_revoked": True}, "revoked"),
        ({"source_deleted_at": NOW}, "source_deleted"),
        ({"expires_at": NOW}, "expired"),
        ({"status": "processing", "expires_at": None}, "processing"),
        ({"status": "failed", "expires_at": None}, "failed"),
        ({}, "ready"),
    ],
)
def test_every_state_is_told_from_the_record(changes: dict[str, Any], expected: str) -> None:
    assert _state(**changes) == expected


REASONS: list[tuple[str, dict[str, Any]]] = [
    ("revoked", {"is_revoked": True}),
    ("source_deleted", {"source_deleted_at": NOW}),
    ("expired", {"expires_at": NOW - TICK}),
    ("processing", {"status": "processing"}),
]


@pytest.mark.parametrize(("first", "second"), list(combinations(REASONS, 2)))
def test_the_first_of_two_reasons_decides(
    first: tuple[str, dict[str, Any]], second: tuple[str, dict[str, Any]]
) -> None:
    assert _state(**(second[1] | first[1])) == first[0]


@pytest.mark.parametrize("reason", REASONS[:3])
def test_a_reason_goes_before_a_failure(reason: tuple[str, dict[str, Any]]) -> None:
    assert _state(**({"status": "failed"} | reason[1])) == reason[0]


def test_an_hour_of_processing_is_a_failure() -> None:
    hour = timedelta(hours=1)
    changes: dict[str, Any] = {"status": "processing", "expires_at": None}

    assert _state(**changes, requested_at=NOW - hour + TICK) == "processing"
    assert _state(**changes, requested_at=NOW - hour) == "failed"
    assert not is_overdue(NOW - hour + TICK, NOW)
    assert is_overdue(NOW - hour, NOW)
    assert overdue_limit(NOW) == NOW - hour


def test_a_file_can_be_downloaded_for_thirty_days_of_24_hours() -> None:
    exported_at = datetime(2027, 1, 1, 8, 0, tzinfo=UTC)
    expires_at = expiry_of(exported_at)

    assert expires_at == datetime(2027, 1, 31, 8, 0, tzinfo=UTC)
    assert _state(expires_at=expires_at, now=expires_at - TICK) == "ready"
    assert _state(expires_at=expires_at, now=expires_at) == "expired"


@pytest.mark.parametrize(
    ("made", "now", "visible"),
    [
        ("2027-02-28T10:00:00", "2028-02-28T09:59:59", True),
        ("2027-02-28T10:00:00", "2028-02-28T10:00:00", False),
        ("2027-02-28T10:00:00", "2028-02-29T00:00:00", False),
        ("2027-02-28T10:00:00", "2028-02-29T09:59:59", False),
        ("2027-02-28T10:00:00", "2028-02-29T10:00:00", False),
        ("2027-02-28T23:59:59.999999", "2028-02-29T00:00:00", False),
        ("2027-03-01T00:00:00", "2028-02-29T23:59:59.999999", True),
        ("2027-03-01T00:00:00", "2028-03-01T00:00:00", False),
        ("2028-02-29T10:00:00", "2029-02-28T23:59:59.999999", True),
        ("2028-02-29T10:00:00", "2029-03-01T00:00:00", False),
        ("2027-01-01T08:00:00", "2028-01-01T07:59:59", True),
        ("2027-01-01T08:00:00", "2028-01-01T08:00:00", False),
    ],
)
def test_a_record_is_visible_for_one_calendar_year(made: str, now: str, visible: bool) -> None:
    moment = datetime.fromisoformat(made).replace(tzinfo=UTC)
    limit = retention_limit(datetime.fromisoformat(now).replace(tzinfo=UTC))

    assert (moment > limit) is visible


def test_what_is_gone_after_a_year_never_comes_back() -> None:
    moment = datetime(2027, 1, 1, tzinfo=UTC)
    latest = retention_limit(moment)
    while moment.year < 2034:
        moment += timedelta(minutes=30)
        limit = retention_limit(moment)
        assert limit >= latest, moment
        latest = limit


@pytest.mark.parametrize(
    "changes",
    [
        {"export_format": "json-min"},
        {"export_format_version": 2},
        {"conditions_version": 2},
        {"conditions_snapshot": {"zeta": 1.0, "alpha": "別的"}},
        {"conditions_snapshot": {"zeta": 1, "alpha": "文字"}},
        {"export_type": "filtered"},
        {"scope_type": "annotators"},
        {"run_ids": RUNS[:1]},
        {"run_ids": RUNS[::-1]},
    ],
)
def test_a_different_request_has_a_different_digest(changes: dict[str, Any]) -> None:
    assert request_digest(_request(**changes)) != request_digest(_request())


def test_the_retry_key_and_the_background_are_no_part_of_the_digest() -> None:
    again = _request(
        idempotency_key=uuid.UUID(int=10),
        is_background=True,
        conditions_snapshot={"alpha": "文字", "zeta": 1.0},
    )

    assert request_digest(again) == request_digest(_request())
    assert len(request_digest(again)) == 64


def _snapshot_of(size: int) -> dict[str, str]:
    return {"a": "x" * (size - len('{"a":""}'))}


def test_a_snapshot_may_fill_its_limit() -> None:
    check_request(_request())
    check_request(_request(conditions_snapshot=_snapshot_of(MAX_SNAPSHOT_BYTES)))
    assert MAX_SNAPSHOT_BYTES == 256 * 1024


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("export_format", "csv"),
        ("export_type", "some"),
        ("scope_type", "all"),
        ("export_format_version", 0),
        ("conditions_version", 0),
        ("conditions_snapshot", _snapshot_of(MAX_SNAPSHOT_BYTES + 1)),
        ("conditions_snapshot", {"a": "字" * (MAX_SNAPSHOT_BYTES // 3)}),
        ("conditions_snapshot", {"a": float("nan")}),
        ("conditions_snapshot", {"a": "CANARY-\ud800"}),
        ("conditions_snapshot", {"a": object()}),
        ("run_ids", ()),
        ("run_ids", (RUNS[0], RUNS[0])),
    ],
)
def test_a_request_against_the_rules_is_refused_by_the_name_of_its_field(
    field: str, value: object
) -> None:
    with pytest.raises(ValueError, match=field) as refused:
        check_request(_request(**{field: value}))

    assert str(refused.value) == f"invalid export request: {field}"
    assert refused.value.__cause__ is None
    assert refused.value.__suppress_context__ or refused.value.__context__ is None


@pytest.mark.parametrize("name", ["T-001-json-20270101.json", "a_b.c.json", "a" * 120 + ".json"])
def test_a_plain_file_name_is_accepted(name: str) -> None:
    check_file_name(name)


@pytest.mark.parametrize(
    "name",
    ["../a.json", "a b.json", "a.txt", "a" * 121 + ".json", "", ".json", "..json", "a.json\n"]
    + ["a.JSON", "名.json", "a/b.json"],
)
def test_another_file_name_is_refused_without_being_quoted(name: str) -> None:
    with pytest.raises(ValueError, match=r"\Ainvalid export content: file_name\Z"):
        check_file_name(name)


@pytest.mark.parametrize("code", ["a", "source_unreadable", "a" * 64, "e2"])
def test_a_failure_code_is_a_short_identifier(code: str) -> None:
    check_failure_code(code)


@pytest.mark.parametrize("code", ["Bad Code", "a" * 65, "", "2e", "_a", "a\n", "a-b"])
def test_another_failure_code_is_refused_without_being_quoted(code: str) -> None:
    with pytest.raises(ValueError, match=r"\Ainvalid failure code\Z"):
        check_failure_code(code)


def test_the_export_was_made_between_the_request_and_now() -> None:
    asked = NOW - timedelta(minutes=5)
    check_exported_at(asked, requested_at=asked, now=NOW)
    check_exported_at(NOW, requested_at=asked, now=NOW)

    for moment in (asked - TICK, NOW + TICK, NOW.replace(tzinfo=None)):
        with pytest.raises(ValueError, match=r"\Ainvalid export content: exported_at\Z"):
            check_exported_at(moment, requested_at=asked, now=NOW)
