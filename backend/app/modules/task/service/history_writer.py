"""The one way an event gets into the annotation history (service layer; annotation-history D1).

``record_history`` belongs to the action that causes the events and runs in its transaction:
the events and the action's own result are committed together or not at all. The table can
only be appended to, so everything that must hold of an event is checked here, before it is
written (D5, D6, D7).
"""

import uuid
from collections.abc import Iterator, Mapping
from datetime import datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import TaskRole
from app.modules.task.answer_values import (
    check_answer_payload,
    dimension_names,
    is_encodable,
)
from app.modules.task.history_types import (
    MAX_LEAD_TIME_MS,
    HistoryEntryError,
    HistoryItem,
    HistoryWrite,
    WorkTiming,
)
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG, OutputSettingsCatalog
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG, OutputTypeCatalog
from app.modules.task.repository.history import HistoryRepository
from app.modules.task.work_states import SNAPSHOT_ACTIONS, HistoryAction

__all__ = ["record_history"]

_ROLES_OF_ACTION: Mapping[HistoryAction, frozenset[TaskRole]] = {
    "draft_saved": frozenset({"annotator"}),
    "submitted": frozenset({"annotator"}),
    "modified": frozenset({"reviewer"}),
    "accepted": frozenset({"reviewer"}),
    "bypassed": frozenset({"reviewer"}),
    "adjudicated": frozenset({"reviewer", "project_leader"}),
    "exception_resolved": frozenset({"project_leader"}),
    "excluded": frozenset({"project_leader"}),
}
_WHOLE_SLOT: frozenset[HistoryAction] = frozenset({"draft_saved", "submitted"})
"""The actions on the whole answer: no output type, and no reason of their own."""

_WITHOUT_SNAPSHOT: frozenset[HistoryAction] = frozenset({"draft_saved", "excluded"})
_RESOLVED: HistoryAction = "exception_resolved"
_TOGETHER: frozenset[HistoryAction] = frozenset({"adjudicated", _RESOLVED})
"""The actions that decide many items at once and keep one snapshot per output type."""

_PROTECTED_KEYS: Mapping[str, str] = {
    name.lower(): name
    for name in (
        "gold",
        "goldAnswer",
        "groundTruth",
        "expected",
        "isTest",
        "testSet",
        "split",
        "sourceText",
        "datasetItemId",
        "fields",
        "metadata",
        "email",
    )
}
"""Key names of ground truth, test-set marks, source content and accounts, however spelt."""


async def record_history(
    db: AsyncSession,
    write: HistoryWrite,
    *,
    types: OutputTypeCatalog = OUTPUT_TYPE_CATALOG,
    settings: OutputSettingsCatalog = OUTPUT_SETTINGS_CATALOG,
) -> tuple[uuid.UUID, ...]:
    """Append the events of one action to the history.

    Call it last, after the action's own result is written and before the commit, on the same
    session. The caller holds its locks already, in the order task, own membership, slot,
    record; a level may be skipped and the order never turned round. Whether an action is a
    repeat is for the caller to find out: this function writes whatever it is given.

    Args:
        db: The caller's session. It is flushed, never committed or rolled back.
        write: The action.
        types: The output types an answer is judged by; a caller that is given a catalog of its
            own passes it on, so that the answer is judged twice by the same one.
        settings: What each of them declares.

    Returns:
        The identifiers of the events, in the order of ``write.items``.

    Raises:
        HistoryEntryError: The action breaks a rule of the history. It is a mistake of the
            calling code; do not catch it and do not turn it into a ``4xx``. Nothing is written.
        sqlalchemy.exc.SQLAlchemyError: A statement failed; it is passed on unchanged.
    """
    _check_write(write, types)
    repository = HistoryRepository(db)
    units = await repository.lock_units(write.task_id, {i.assignment_id for i in write.items})
    if any(item.assignment_id not in units for item in write.items):
        raise HistoryEntryError("unknown_unit")
    role = await repository.member_role(write.task_id, write.actor_membership_id)
    if role != write.actor_task_role:
        raise HistoryEntryError("actor_role")
    if any(item.snapshot is not None for item in write.items):
        configs = await repository.frozen_configs(units)
        _check_shapes(write, units, configs, types, settings)
    return await repository.add_events(write, units, await repository.last_event_nos(units))


def _check_write(write: HistoryWrite, types: OutputTypeCatalog) -> None:
    """Raise for everything that can be told without the database."""
    if not write.items:
        raise HistoryEntryError("empty_write")
    if not _is_timing(write.timing):
        raise HistoryEntryError("timing_range")
    for item in write.items:
        allowed = _ROLES_OF_ACTION.get(item.action)
        if allowed is None:
            raise HistoryEntryError("action_role")
        if write.actor_task_role not in allowed:
            raise HistoryEntryError("action_role", item.action)
        _check_fields(item, types)
        _check_snapshot(item)
    if write.left_out and any(item.action != _RESOLVED for item in write.items):
        raise HistoryEntryError("snapshot_shape")
    for action in sorted(_TOGETHER):
        _check_group(tuple(item for item in write.items if item.action == action))


def _is_timing(timing: WorkTiming) -> bool:
    """Return whether the work has a beginning and its time, if there is one, can be stored."""
    started_at: object = timing.started_at
    if not isinstance(started_at, datetime) or started_at.utcoffset() is None:
        return False
    return timing.lead_time_ms is None or 0 <= timing.lead_time_ms <= MAX_LEAD_TIME_MS


def _check_fields(item: HistoryItem, types: OutputTypeCatalog) -> None:
    if item.action in _WHOLE_SLOT:
        if item.output_key is not None:
            raise HistoryEntryError("output_key", item.action)
        if item.reason:
            raise HistoryEntryError("reason_not_allowed", item.action)
    elif item.output_key is None or not types.is_known(item.output_key):
        raise HistoryEntryError("output_key", item.action)
    if not _is_storable(item.reason):
        raise HistoryEntryError("nul_text", item.action)


def _check_snapshot(item: HistoryItem) -> None:
    """Raise when a snapshot is missing, not allowed, or holds what it never may."""
    if item.snapshot is None:
        # Whether one of a group may be without is told by all of its events together.
        changed = item.answer_changed and item.action not in _WITHOUT_SNAPSHOT | _TOGETHER
        if changed or item.action in SNAPSHOT_ACTIONS:
            raise HistoryEntryError("snapshot_required", item.action)
        return
    if item.action in _WITHOUT_SNAPSHOT:
        raise HistoryEntryError("snapshot_forbidden", item.action)
    for key, value in _walk(item.snapshot):
        name = _PROTECTED_KEYS.get(key.replace("_", "").lower())
        if name is not None:
            raise HistoryEntryError("protected_key", item.action, name)
        if not _is_storable(key) or (isinstance(value, str) and not _is_storable(value)):
            raise HistoryEntryError("nul_text", item.action)


def _check_group(items: tuple[HistoryItem, ...]) -> None:
    """Raise unless one ruling or one resolution keeps the answer once for each type it changed.

    The last event that changed the output type has it, as it is after the whole action; what the
    others did can be told from their votes. A choice that changes nothing brings none.
    """
    last: dict[tuple[uuid.UUID, str | None], int] = {}
    for place, item in enumerate(items):
        if item.answer_changed:
            last[item.assignment_id, item.output_key] = place
    for place, item in enumerate(items):
        is_last = last.get((item.assignment_id, item.output_key)) == place
        if item.snapshot is not None and not is_last:
            raise HistoryEntryError("snapshot_forbidden", item.action)
        if item.snapshot is None and is_last:
            raise HistoryEntryError("snapshot_required", item.action)


def _is_storable(text: str) -> bool:
    """Return whether both databases store ``text``: no null character, no half surrogate."""
    return "\x00" not in text and is_encodable(text)


def _walk(snapshot: Mapping[str, Any]) -> Iterator[tuple[str, Any]]:
    """Yield every value at any depth with its key; an entry of a list has an empty key."""
    waiting: list[Any] = [snapshot]
    while waiting:
        current = waiting.pop()
        if isinstance(current, Mapping):
            pairs = [(str(key), value) for key, value in current.items()]
        else:
            pairs = [("", value) for value in current]
        yield from pairs
        waiting.extend(value for _, value in pairs if isinstance(value, Mapping | list | tuple))


def _check_shapes(
    write: HistoryWrite,
    units: Mapping[uuid.UUID, uuid.UUID],
    configs: Mapping[uuid.UUID, Mapping[str, Any]],
    types: OutputTypeCatalog,
    settings: OutputSettingsCatalog,
) -> None:
    """Raise when a snapshot is not a complete answer to its slot.

    The output types, their order and the dimensions come from the settings frozen with the
    slot's run, read here so that no caller can leave them out. Only an annotator's submission
    needs a reason for a bypass and at least one entry in every list: what was settled may have
    neither (R1). An output type something was left out of may lack that much and have nothing
    else wrong (final-exceptions E10).
    """
    for item in write.items:
        if item.snapshot is None:
            continue
        submitted = item.action == "submitted"
        config = configs[units[item.assignment_id]]
        try:
            problems = check_answer_payload(
                item.snapshot,
                types,
                draft=False,
                bypass_reason_required=submitted,
                empty_lists_allowed=not submitted,
                expected_dimensions=dimension_names(config, settings),
                expected_outputs=tuple(config["outputs"]),
            )
        except ValueError:
            raise HistoryEntryError("snapshot_shape", item.action) from None
        lacking = {
            f"outputs.{index}"
            for index, key in enumerate(config["outputs"])
            if key in write.left_out
        }
        if any(each.code != "required" or each.position not in lacking for each in problems):
            raise HistoryEntryError("snapshot_shape", item.action)
