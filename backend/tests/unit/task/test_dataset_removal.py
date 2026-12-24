"""The fixed log lines of a deletion, sending it, and the round of the daily run (#1295)."""

import logging
import uuid
from collections.abc import Sequence
from itertools import count
from pathlib import Path
from typing import Any

import pytest
from celery.exceptions import SoftTimeLimitExceeded
from kombu.exceptions import OperationalError as QueueError
from sqlalchemy import create_engine
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.celery_app import create_celery_app
from app.core.upload_storage import UploadStorage, UploadStorageError
from app.modules.dataset.service import DatasetContentLeftError
from app.modules.task import tasks
from app.modules.task.service import (
    REMOVAL_LOGGER_NAME,
    DatasetRemovalSender,
    DatasetRemovalService,
    RemovalOutcome,
    RemovalResult,
    RemovalSweepOutcome,
    removal_reason,
)
from tests.support.mail import PublishSpy, worker_settings

VERSION = uuid.UUID("0a9b8c7d-0000-4000-8000-000000001295")
SAID = "CANARY-VALUE /srv/uploads/CANARY-FILE"


def test_the_lines_say_an_outcome_and_a_number_of_files() -> None:
    deleted = RemovalOutcome(RemovalResult.DELETED, 3)

    assert tasks.removal_line(VERSION, deleted) == (
        "datasetRemoval version=0a9b8c7d-0000-4000-8000-000000001295 outcome=deleted files=3"
    )
    assert tasks.removal_line(VERSION, RemovalOutcome(RemovalResult.KEPT)) == (
        "datasetRemoval version=0a9b8c7d-0000-4000-8000-000000001295 outcome=kept"
    )
    assert tasks.removal_sweep_line(RemovalSweepOutcome(2, 1, 0, complete=True)) == (
        "datasetRemovalSweep deleted=2 kept=1 failed=0 complete=true"
    )
    assert tasks.removal_sweep_line(RemovalSweepOutcome(0, 0, 4, complete=False)) == (
        "datasetRemovalSweep deleted=0 kept=0 failed=4 complete=false"
    )


@pytest.mark.parametrize(
    ("error", "reason"),
    [
        (UploadStorageError("delete_failed"), "storage"),
        (OperationalError(SAID, {}, Exception(SAID)), "database"),
        (DatasetContentLeftError(), "leftover"),
        (SoftTimeLimitExceeded(), "timeout"),
    ],
)
def test_a_failure_has_a_fixed_reason(error: Exception, reason: str) -> None:
    assert removal_reason(error) == reason


# --- 送出 ---------------------------------------------------------------------------------


async def test_the_message_holds_the_identifier_alone(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    spy = PublishSpy().install(monkeypatch)

    await DatasetRemovalSender(create_celery_app(worker_settings(tmp_path))).send(VERSION)

    [(body, options)] = spy.calls
    assert list(body[0]) == [str(VERSION)]
    assert body[1] == {}
    assert options["routing_key"] == "default"
    assert options["headers"]["task"] == "app.modules.task.tasks.remove_replaced_dataset"


async def test_a_queue_that_refuses_is_one_line(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, tmp_path: Path
) -> None:
    PublishSpy(error=QueueError(SAID)).install(monkeypatch)

    with caplog.at_level(logging.INFO):
        await DatasetRemovalSender(create_celery_app(worker_settings(tmp_path))).send(VERSION)

    [record] = [each for each in caplog.records if each.name == REMOVAL_LOGGER_NAME]
    assert (record.levelname, record.getMessage()) == (
        "WARNING",
        f"datasetRemoval version={VERSION} outcome=queue_unavailable"
        " excType=kombu.exceptions.OperationalError",
    )
    assert "CANARY" not in caplog.text


# --- 每日清理的順序 -----------------------------------------------------------------------


class Versions(DatasetRemovalService):
    """A service whose versions are numbers, to see which are tried in what order."""

    def __init__(self, left: Sequence[int], timer: Any = None, **errors: BaseException) -> None:
        session = Session(create_engine("sqlite://"))
        super().__init__(session, UploadStorage(Path("/nowhere")), timer=timer or (lambda: 0.0))
        self._versions = self  # type: ignore[assignment]
        self.left, self.tried = list(left), list[int]()
        self._errors = {int(key.removeprefix("v")): error for key, error in errors.items()}

    def candidates(
        self, *, after: uuid.UUID | None, through: uuid.UUID | None, limit: int
    ) -> list[uuid.UUID]:
        """Return the versions that are left, as the query does."""
        low = -1 if after is None else after.int
        high = 2**128 if through is None else through.int
        return [uuid.UUID(int=each) for each in sorted(self.left) if low < each <= high][:limit]

    def remove(self, version_id: uuid.UUID) -> RemovalOutcome:
        """Note the version and do what the test says."""
        self.tried.append(version_id.int)
        if version_id.int in self._errors:
            raise self._errors[version_id.int]
        self.left.remove(version_id.int)
        return RemovalOutcome(RemovalResult.DELETED)


@pytest.mark.parametrize(
    ("start", "order"),
    [(0, [1, 2, 3, 4]), (2, [3, 4, 1, 2]), (4, [1, 2, 3, 4]), (9, [1, 2, 3, 4])],
)
def test_a_run_goes_round_once_from_where_it_starts(start: int, order: list[int]) -> None:
    versions = Versions([4, 2, 1, 3])

    outcome = versions.sweep(uuid.UUID(int=start))

    assert versions.tried == order
    assert outcome == RemovalSweepOutcome(4, 0, 0, complete=True)


def test_more_versions_than_one_query_returns_are_all_tried_once() -> None:
    versions = Versions(range(1, 351), v7=UploadStorageError("delete_failed"))

    outcome = versions.sweep(uuid.UUID(int=120))

    assert versions.tried == [*range(121, 351), *range(1, 121)]
    assert outcome == RemovalSweepOutcome(349, 0, 1, complete=True)


def test_a_failure_does_not_stop_the_others() -> None:
    errors = {
        "v1": UploadStorageError("delete_failed"),
        "v2": OperationalError(SAID, {}, Exception(SAID)),
        "v3": DatasetContentLeftError(),
    }
    versions = Versions([1, 2, 3, 4], **errors)

    assert versions.sweep(uuid.UUID(int=0)) == RemovalSweepOutcome(1, 0, 3, complete=True)
    assert versions.tried == [1, 2, 3, 4]


def test_no_version_is_started_after_170_seconds() -> None:
    seconds = count(0, 85)  # read once at the start and once before each version

    versions = Versions([1, 2, 3], timer=lambda: float(next(seconds)))

    assert versions.sweep(uuid.UUID(int=0)) == RemovalSweepOutcome(1, 0, 0, complete=False)
    assert versions.tried == [1]


def test_the_soft_limit_ends_the_run() -> None:
    versions = Versions([1, 2, 3], v2=SoftTimeLimitExceeded())

    assert versions.sweep(uuid.UUID(int=0)) == RemovalSweepOutcome(1, 0, 1, complete=False)
    assert versions.tried == [1, 2]


def test_something_unexpected_is_not_taken_for_a_failed_deletion() -> None:
    with pytest.raises(KeyError):
        Versions([1], v1=KeyError("a bug")).sweep(uuid.UUID(int=0))
