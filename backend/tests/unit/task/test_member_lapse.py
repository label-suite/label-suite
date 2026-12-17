"""Unit tests for the membership-lapse hand-off point (task-members-settings design D8;
submission-tables design D4).

The registry holds the annotator side's ``AnnotatorWorkRelease`` and nothing else; it
releases nothing for a reviewer's or a project leader's membership and reads nothing to
decide so. A lapse is an immutable value, and a class with the protocol's ``release`` is
a handler.
"""

import dataclasses
import uuid
from datetime import UTC, datetime
from typing import NoReturn, cast

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.service.annotation_work import AnnotatorWorkRelease
from app.modules.task.service.member_lapse import (
    MEMBERSHIP_LAPSE_HANDLERS,
    MembershipLapse,
    MembershipLapseHandler,
)


class NoQueries:
    """A session stand-in that fails on any use."""

    def __getattr__(self, name: str) -> NoReturn:
        raise AssertionError(f"the session was used: {name}")


def _lapse(task_role: TaskRole = "annotator") -> MembershipLapse:
    return MembershipLapse(
        task_id=uuid.uuid4(),
        membership_id=uuid.uuid4(),
        task_role=task_role,
        kind="disabled",
        at=datetime(2026, 12, 17, tzinfo=UTC),
    )


def test_the_registry_holds_exactly_the_annotator_work_release() -> None:
    assert isinstance(MEMBERSHIP_LAPSE_HANDLERS, tuple)
    assert len(MEMBERSHIP_LAPSE_HANDLERS) == 1
    assert type(MEMBERSHIP_LAPSE_HANDLERS[0]) is AnnotatorWorkRelease
    assert isinstance(MEMBERSHIP_LAPSE_HANDLERS[0], MembershipLapseHandler)


@pytest.mark.parametrize("task_role", ["reviewer", "project_leader"])
async def test_the_annotator_work_release_reads_nothing_for_other_roles(
    task_role: TaskRole,
) -> None:
    await AnnotatorWorkRelease().release(cast(AsyncSession, NoQueries()), _lapse(task_role))


def test_a_lapse_cannot_be_changed() -> None:
    lapse = _lapse()

    with pytest.raises(dataclasses.FrozenInstanceError):
        lapse.kind = "removed"  # type: ignore[misc]


def test_a_class_with_release_is_a_handler() -> None:
    class Recorder:
        def __init__(self) -> None:
            self.seen: list[MembershipLapse] = []

        async def release(self, db: AsyncSession, lapse: MembershipLapse) -> None:
            self.seen.append(lapse)

    handler: MembershipLapseHandler = Recorder()

    assert isinstance(handler, MembershipLapseHandler)
