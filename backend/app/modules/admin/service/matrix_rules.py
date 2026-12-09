"""Pure rules of the role permission matrix (role-settings design D2, D5, D6).

Everything here reads ``app.core.permissions`` only and touches no database:

- ``display_order`` and ``ordered_keys``: the one display order every list the role
  settings endpoints return follows (keys by the six sections, then registry order;
  cells of a key by role column; keys outside the whitelist last, in the order given);
- ``check_submission``: the five rejection conditions of a save (spec 06-02
  §矩陣儲存的五個拒絕條件);
- ``check_stored``: whether a stored matrix can be trusted (clarification T5);
- ``diff_cells``: the cells a save changes.

Nothing here names a task type or special-cases a key: the registry drives every rule
(Hard Rule 5).
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from types import MappingProxyType
from typing import Literal, Protocol, get_args

from app.core.auth import SystemRole
from app.core.permissions import (
    PERMISSION_REGISTRY,
    SYSTEM_ROLES,
    TASK_ROLES,
    PermissionLayer,
    PermissionSection,
    PermissionSpec,
    TaskRole,
)

__all__ = [
    "MATRIX_ROLES",
    "ROLE_LAYERS",
    "CellChange",
    "CellRef",
    "InvalidCell",
    "InvalidReason",
    "MatrixRole",
    "StoredCell",
    "StoredCheck",
    "SubmissionCheck",
    "SubmittedCell",
    "check_stored",
    "check_submission",
    "diff_cells",
    "display_order",
    "ordered_keys",
]

type CellRef = tuple[str, str]
"""One cell of the matrix: ``(role_key, permission_key)``."""

InvalidReason = Literal["unknown_key", "cross_layer", "duplicate", "missing", "fixed_cell"]
"""Why a submitted cell is refused; the ``code`` of its ``errors`` item."""

type MatrixRole = SystemRole | TaskRole
"""A matrix column: one of the two system roles or the three task roles."""

_SYSTEM: PermissionLayer = "system"
_TASK: PermissionLayer = "task"
ROLE_LAYERS: Mapping[MatrixRole, PermissionLayer] = MappingProxyType(
    {**dict.fromkeys(SYSTEM_ROLES, _SYSTEM), **dict.fromkeys(TASK_ROLES, _TASK)}
)
"""Every matrix column and its layer, in column order: system roles, then task roles."""

MATRIX_ROLES: Mapping[str, MatrixRole] = MappingProxyType({role: role for role in ROLE_LAYERS})
"""Each column by its name, so a stored or submitted role string narrows to ``MatrixRole``."""

_SECTIONS: tuple[PermissionSection, ...] = get_args(PermissionSection)
_ROLE_INDEX: Mapping[str, int] = {role: index for index, role in enumerate(ROLE_LAYERS)}
_LAYER_OF: Mapping[str, PermissionLayer] = MappingProxyType(dict(ROLE_LAYERS.items()))
_BY_VALUE: Mapping[str, PermissionSpec] = MappingProxyType(
    {key.value: spec for key, spec in PERMISSION_REGISTRY.items()}
)
_KEY_INDEX = {key.value: index for index, key in enumerate(PERMISSION_REGISTRY)}


class SubmittedCell(Protocol):
    """One submitted cell, as the request schema holds it."""

    @property
    def role_key(self) -> str:
        """The column's role."""
        ...

    @property
    def permission_key(self) -> str:
        """The permission key, inside the whitelist or not."""
        ...

    @property
    def allowed(self) -> bool:
        """The submitted value."""
        ...


@dataclass(frozen=True)
class StoredCell:
    """One stored ``admin_role_permission`` row as read, before any check."""

    role_type: str
    role_key: str
    permission_key: str
    allowed: bool


@dataclass(frozen=True)
class InvalidCell:
    """One refused cell of a submission and why."""

    role_key: str
    permission_key: str
    reason: InvalidReason


@dataclass(frozen=True)
class SubmissionCheck:
    """The result of ``check_submission``.

    Attributes:
        cells: The submitted value of every distinct cell; meaningful only when
            ``invalid`` is empty.
        invalid: The refused cells, one per cell, in display order.
    """

    cells: Mapping[CellRef, bool]
    invalid: tuple[InvalidCell, ...]


@dataclass(frozen=True)
class StoredCheck:
    """The result of ``check_stored``: the stored cells and how many rows are damaged.

    Attributes:
        cells: The stored value of every row; meaningful only when ``trusted()``.
        unknown_keys: Rows whose key is outside the whitelist.
        fixed_violations: Fixed cells holding anything but their registered value.
        missing: Applicable cells of an enabled key with no row.
        misplaced: Rows across layers, of an unknown role, or whose ``role_type`` is
            not the role's layer.
    """

    cells: Mapping[CellRef, bool]
    unknown_keys: int
    fixed_violations: int
    missing: int
    misplaced: int

    def trusted(self) -> bool:
        """Whether no kind of damage was found; only then may the matrix be shown or edited."""
        return not (self.unknown_keys or self.fixed_violations or self.missing or self.misplaced)


@dataclass(frozen=True)
class CellChange:
    """One cell a save changes, from the stored value to the submitted one."""

    role_key: str
    permission_key: str
    before: bool
    after: bool


def display_order(role_key: str, permission_key: str) -> tuple[int, int, int]:
    """Return the sort key of one cell in the shared display order.

    Known keys sort by section, then registry order, then role column. Every key outside
    the whitelist gets the same key after all known ones, so a stable sort keeps them in
    the order given; an unknown role sorts after the five columns.
    """
    spec = _BY_VALUE.get(permission_key)
    if spec is None:
        return (len(_SECTIONS), 0, 0)
    role = _ROLE_INDEX.get(role_key, len(_ROLE_INDEX))
    return (_SECTIONS.index(spec.section), _KEY_INDEX[permission_key], role)


def ordered_keys() -> tuple[PermissionSpec, ...]:
    """Return the 24 whitelisted keys in display order (section, then registry order)."""
    return tuple(
        sorted(PERMISSION_REGISTRY.values(), key=lambda spec: display_order("", spec.key.value))
    )


def _sorted_invalid(invalid: Iterable[InvalidCell]) -> tuple[InvalidCell, ...]:
    return tuple(sorted(invalid, key=lambda i: display_order(i.role_key, i.permission_key)))


def _reason(role_key: str, key: str, values: list[bool]) -> InvalidReason | None:
    spec = _BY_VALUE.get(key)
    if spec is None:
        return "unknown_key"
    if _LAYER_OF.get(role_key) != spec.layer:
        return "cross_layer"
    if len(values) > 1:
        return "duplicate"
    fixed = spec.fixed.get(role_key)
    if fixed is not None and values[0] != fixed:
        return "fixed_cell"
    return None


def check_submission(cells: Iterable[SubmittedCell]) -> SubmissionCheck:
    """Apply the five rejection conditions to a submitted matrix.

    A cell is refused for at most one reason, checked in this order: its key is outside
    the whitelist, its role is not of the key's layer, it was sent more than once (named
    once), or it is a fixed cell sent with another value. An applicable cell of an
    enabled key that was not sent is ``missing``; a pending key's cells may be left out.

    Args:
        cells: The submitted cells, in the order they were sent.

    Returns:
        The distinct cells with their submitted values, and the refused cells in display
        order (keys outside the whitelist last, in the order sent).
    """
    sent: dict[CellRef, list[bool]] = {}
    for cell in cells:
        sent.setdefault((cell.role_key, cell.permission_key), []).append(cell.allowed)
    invalid: list[InvalidCell] = []
    for (role_key, key), values in sent.items():
        reason = _reason(role_key, key, values)
        if reason is not None:
            invalid.append(InvalidCell(role_key, key, reason))
    for spec in PERMISSION_REGISTRY.values():
        if spec.enabled:
            invalid.extend(
                InvalidCell(role, spec.key.value, "missing")
                for role in spec.initial
                if (role, spec.key.value) not in sent
            )
    submitted = MappingProxyType({ref: found[-1] for ref, found in sent.items()})
    return SubmissionCheck(cells=submitted, invalid=_sorted_invalid(invalid))


def _misplaced(row: StoredCell, spec: PermissionSpec) -> bool:
    layer = _LAYER_OF.get(row.role_key)
    return layer is None or layer != row.role_type or layer != spec.layer


def check_stored(rows: Iterable[StoredCell]) -> StoredCheck:
    """Count every kind of damage in a stored matrix (clarification T5).

    Any count above zero makes the whole matrix untrusted. Only an applicable cell of a
    pending key may be missing.

    Args:
        rows: Every stored ``admin_role_permission`` row.

    Returns:
        The stored values and the four damage counts.
    """
    stored = list(rows)
    unknown = fixed = misplaced = 0
    for row in stored:
        spec = _BY_VALUE.get(row.permission_key)
        if spec is None:
            unknown += 1
        elif _misplaced(row, spec):
            misplaced += 1
        elif row.role_key in spec.fixed and row.allowed != spec.fixed[row.role_key]:
            fixed += 1
    present = {(row.role_key, row.permission_key) for row in stored}
    missing = sum(
        1
        for spec in PERMISSION_REGISTRY.values()
        if spec.enabled
        for role in spec.initial
        if (role, spec.key.value) not in present
    )
    values = MappingProxyType({(row.role_key, row.permission_key): row.allowed for row in stored})
    return StoredCheck(values, unknown, fixed, missing, misplaced)


def diff_cells(
    stored: Mapping[CellRef, bool], submitted: Mapping[CellRef, bool]
) -> tuple[CellChange, ...]:
    """Return the submitted cells whose value differs from the stored one, in display order.

    Only cells with a stored row are compared: a pending key's cell that has no row is
    not created by a save.
    """
    changes = [
        CellChange(role_key, key, stored[(role_key, key)], allowed)
        for (role_key, key), allowed in submitted.items()
        if (role_key, key) in stored and stored[(role_key, key)] != allowed
    ]
    return tuple(sorted(changes, key=lambda c: display_order(c.role_key, c.permission_key)))
