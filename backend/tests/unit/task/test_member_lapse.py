"""Unit tests for the membership-lapse hand-off point (task-members-settings design D8).

The registry ships empty, so disabling or removing a member releases nothing until a
later change registers a handler. A lapse is an immutable value, and a class with the
protocol's ``release`` is a handler.
"""

import dataclasses
import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.service.member_lapse import (
    MEMBERSHIP_LAPSE_HANDLERS,
    MembershipLapse,
    MembershipLapseHandler,
)


def _lapse() -> MembershipLapse:
    return MembershipLapse(
        task_id=uuid.uuid4(),
        membership_id=uuid.uuid4(),
        task_role="annotator",
        kind="disabled",
        at=datetime(2026, 12, 17, tzinfo=UTC),
    )


def test_the_registry_ships_as_an_empty_tuple() -> None:
    assert MEMBERSHIP_LAPSE_HANDLERS == ()
    assert isinstance(MEMBERSHIP_LAPSE_HANDLERS, tuple)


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
