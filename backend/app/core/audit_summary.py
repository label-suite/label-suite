"""The stored shape of an audit summary's personal data, and its one reader.

``app.core.audit`` writes and reads audit records through this module and re-exports its
public names, so callers import them from ``app.core.audit``; nothing else needs to know
how personal data is stored.

When a record is written, every cell of a field registered with ``pii=True`` that holds a
value (``changes.<field>.from``, ``changes.<field>.to``, ``details.<field>``) is moved out
of ``payload_summary``: its place there becomes ``null``, the value goes to
``pii_values`` under the same path, and ``payload_summary["pii"]`` marks the moved cells
as ``{"changes": {field: ["from", "to"] subset}, "details": [sorted field names]}``. A
record with no personal value has no ``pii`` key and ``pii_values`` is ``None``. Clearing
sets ``pii_values`` to SQL ``NULL`` and leaves ``payload_summary`` as it is, so a marked
cell then reads back as removed while a cell that never held a value reads as empty.
"""

from collections.abc import Collection, Mapping
from dataclasses import dataclass
from types import MappingProxyType
from typing import Any, Literal

__all__ = [
    "AuditChangeView",
    "AuditSlot",
    "AuditSummaryError",
    "AuditSummaryReason",
    "AuditSummaryView",
    "read_summary",
    "split_personal_data",
]

SLOTS = ("from", "to")
"""The two cells of a change, in the order a ``pii`` mark lists them."""

AuditSummaryReason = Literal[
    "malformed_summary",
    "marked_cell_not_null",
    "missing_value",
    "values_without_marks",
]
"""Why a stored summary could not be read."""


@dataclass(frozen=True)
class AuditSlot:
    """One cell of a summary as a reader sees it.

    Attributes:
        value: The value, or ``None`` when the cell is empty or was removed.
        removed: Whether a personal value stood here and has been cleared.
    """

    value: Any
    removed: bool


@dataclass(frozen=True)
class AuditChangeView:
    """One changed field: the cell before and the cell after the change."""

    before: AuditSlot
    after: AuditSlot


@dataclass(frozen=True)
class AuditSummaryView:
    """A record's summary with its personal data put back or marked removed.

    Attributes:
        changes: Each changed field by name; a read-only mapping.
        details: Each details field by name; a read-only mapping.
    """

    changes: Mapping[str, AuditChangeView]
    details: Mapping[str, AuditSlot]


class AuditSummaryError(ValueError):
    """A record's ``pii`` marks and ``pii_values`` do not fit together.

    It means corrupt data or a faulty writer, a server fault: callers let it propagate
    (``500 INTERNAL_ERROR``). The message carries the fixed reason only, never a value.

    Args:
        reason: What does not fit.
    """

    def __init__(self, reason: AuditSummaryReason) -> None:
        self.reason: AuditSummaryReason = reason
        super().__init__(f"audit summary unreadable: reason={reason}")


def split_personal_data(
    summary: dict[str, Any], pii_fields: Collection[str]
) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """Move the personal values out of a freshly built summary.

    Args:
        summary: ``{"changes": ..., "details": ...}``, owned by the caller and changed in
            place.
        pii_fields: The names of the fields registered with ``pii=True``.

    Returns:
        ``(summary, pii_values)``: the summary with the moved cells ``null`` and a ``pii``
        mark, and the moved values; or the summary unchanged and ``None`` when no cell of
        a personal field holds a value.
    """
    changes: dict[str, dict[str, Any]] = summary["changes"]
    details: dict[str, Any] = summary["details"]
    marked_changes: dict[str, list[str]] = {}
    moved_changes: dict[str, dict[str, Any]] = {}
    for name in sorted(set(pii_fields) & changes.keys()):
        slots = [slot for slot in SLOTS if changes[name][slot] is not None]
        if slots:
            marked_changes[name] = slots
            moved_changes[name] = {slot: changes[name][slot] for slot in slots}
            changes[name].update(dict.fromkeys(slots))
    marked_details = sorted(n for n in set(pii_fields) & details.keys() if details[n] is not None)
    moved_details = {name: details[name] for name in marked_details}
    details.update(dict.fromkeys(marked_details))
    if not marked_changes and not marked_details:
        return summary, None
    summary["pii"] = {"changes": marked_changes, "details": marked_details}
    return summary, {"changes": moved_changes, "details": moved_details}


def _object(value: object) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise AuditSummaryError("malformed_summary")
    return value


def _marked_cells(summary: dict[str, Any]) -> set[tuple[str, ...]]:
    """Return the cells the ``pii`` mark names, checked against the summary's cells."""
    changes, details = _object(summary.get("changes")), _object(summary.get("details"))
    if "pii" not in summary:
        return set()
    marks = _object(summary["pii"])
    mark_changes, mark_details = _object(marks.get("changes")), marks.get("details")
    if not isinstance(mark_details, list):
        raise AuditSummaryError("malformed_summary")
    cells: set[tuple[str, ...]] = set()
    for name, slots in mark_changes.items():
        if name not in changes or not isinstance(slots, list) or not set(slots) <= set(SLOTS):
            raise AuditSummaryError("malformed_summary")
        cells.update(("changes", name, slot) for slot in slots)
    for name in mark_details:
        if not isinstance(name, str) or name not in details:
            raise AuditSummaryError("malformed_summary")
        cells.add(("details", name))
    return cells


def _value_cells(pii_values: dict[str, Any]) -> dict[tuple[str, ...], Any]:
    """Return every cell ``pii_values`` holds, keyed like ``_marked_cells``."""
    cells: dict[tuple[str, ...], Any] = {}
    for name, slots in _object(pii_values.get("changes")).items():
        for slot, value in _object(slots).items():
            cells["changes", name, slot] = value
    for name, value in _object(pii_values.get("details")).items():
        cells["details", name] = value
    return cells


def read_summary(summary: dict[str, Any], pii_values: dict[str, Any] | None) -> AuditSummaryView:
    """Return every cell of a stored summary as a value and whether it was removed.

    Pure: it reads the two already-loaded JSON values and touches no session.

    Args:
        summary: The record's ``payload_summary``.
        pii_values: The record's ``pii_values``; ``None`` once cleared or when the record
            never held personal data.

    Returns:
        The view: a marked cell gives its value from ``pii_values``, or ``None`` and
        ``removed=True`` once cleared; every other cell gives its ``payload_summary``
        value with ``removed=False``.

    Raises:
        AuditSummaryError: The summary is not shaped as written, a marked cell is missing
            from or still holds a value outside ``pii_values``, or ``pii_values`` holds a
            cell no mark names.
    """
    marked = _marked_cells(summary)
    values = None if pii_values is None else _value_cells(_object(pii_values))
    if values is not None:
        if marked - values.keys():
            raise AuditSummaryError("missing_value")
        if values.keys() - marked:
            raise AuditSummaryError("values_without_marks")

    def slot(cell: tuple[str, ...], stored: Any) -> AuditSlot:
        if cell not in marked:
            return AuditSlot(stored, removed=False)
        if stored is not None:
            raise AuditSummaryError("marked_cell_not_null")
        return AuditSlot(None, removed=True) if values is None else AuditSlot(values[cell], False)

    changes: dict[str, AuditChangeView] = {}
    for name, change in summary["changes"].items():
        cells = _object(change)
        before, after = (slot(("changes", name, s), cells.get(s)) for s in SLOTS)
        changes[name] = AuditChangeView(before, after)
    details = {name: slot(("details", name), value) for name, value in summary["details"].items()}
    return AuditSummaryView(MappingProxyType(changes), MappingProxyType(details))
