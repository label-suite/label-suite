"""The audit action registry: which actions may write an audit record, and with what.

Each ``AuditActionSpec`` names one action, the kind of object it changes, whether it is a
``change`` (``before`` and ``after`` values) or an ``event`` (details only), whether it
must, may or must not belong to a task, and every field its summary may hold. Each field
says whether it is personal data (``pii``), with no default, so whoever registers it has
to decide; the flagged fields are what a later retention job de-identifies.

The list is data only, in the same shape as ``permissions.py`` and
``notification_events.py``: a new audited action is one reviewed entry in
``AUDIT_ACTIONS`` and never a change to ``app.core.audit`` (Hard Rule 5). Each caller's
change registers its own; user management (spec 06-01) registered seven ``user.*``
actions, the account's Google link and change registered two more, role settings
(spec 06-02) registered ``role_permission.updated``, the task settings (spec 03-03)
registered ``task.isolation_changed`` and publishing (spec 03-03) ``task.status_changed``,
archiving a task (spec 03-01) registered ``task.archived`` and member management
(spec 03-03) the four ``member.*`` actions and the export files the three ``task_export.*``.

``AuditRegistry`` validates its entries when it is built, so a bad entry fails at import
time: an empty or over-long ``action`` or ``target_type`` (both are ``varchar(64)``, and
SQLite does not enforce the length), a duplicate action, a duplicate field, a field whose
name contains a fragment of ``FORBIDDEN_FIELD_FRAGMENTS`` (credentials, links and
test-set answers, Hard Rules 6 and 8), or a ``max_length`` outside 1 to 1024. A name
check only catches the obvious cases; every entry still goes through code review.
"""

from collections.abc import Iterable, Mapping
from dataclasses import KW_ONLY, dataclass
from types import MappingProxyType
from typing import Literal

__all__ = [
    "AUDIT_ACTIONS",
    "AUDIT_REGISTRY",
    "DEFAULT_FIELD_MAX_LENGTH",
    "FORBIDDEN_FIELD_FRAGMENTS",
    "MAX_FIELD_MAX_LENGTH",
    "MAX_NAME_LENGTH",
    "AuditActionSpec",
    "AuditFieldSpec",
    "AuditKind",
    "AuditRegistry",
    "TaskScope",
    "is_forbidden_field_name",
]

AuditKind = Literal["change", "event"]
"""``change`` records the fields whose value changed; ``event`` records details only."""

TaskScope = Literal["required", "forbidden", "optional"]
"""Whether an entry of the action must, must not or may name a task."""

MAX_NAME_LENGTH = 64
"""The longest ``action`` and ``target_type``; both columns are ``varchar(64)``."""

DEFAULT_FIELD_MAX_LENGTH = 256
"""The longest string a field accepts when its spec does not say otherwise."""

MAX_FIELD_MAX_LENGTH = 1024
"""The largest ``max_length`` a field may declare."""

FORBIDDEN_FIELD_FRAGMENTS: tuple[str, ...] = (
    "password",
    "token",
    "secret",
    "credential",
    "link",
    "url",
    "cookie",
    "hash",
    "answer",
    "gold",
    "ground_truth",
)
"""Name fragments no summary key may contain at any depth, compared case-insensitively."""


def is_forbidden_field_name(name: str) -> bool:
    """Return whether ``name`` contains a ``FORBIDDEN_FIELD_FRAGMENTS`` entry, ignoring case.

    The registry applies it to every registered field; ``AuditRecorder`` applies it to
    every key nested inside a value.
    """
    lowered = name.lower()
    return any(fragment in lowered for fragment in FORBIDDEN_FIELD_FRAGMENTS)


@dataclass(frozen=True)
class AuditFieldSpec:
    """One field an action's summary may hold.

    Attributes:
        name: The key in ``before``, ``after`` or ``details``.
        pii: Whether the value is personal data, such as an Email or a name; required.
            Personal data is stored as given and de-identified after retention.
        max_length: The longest string accepted anywhere in the value, 1 to 1024.
        allowed_values: When set, the only strings the field accepts (or ``None``).
    """

    name: str
    _: KW_ONLY
    pii: bool
    max_length: int = DEFAULT_FIELD_MAX_LENGTH
    allowed_values: frozenset[str] | None = None


@dataclass(frozen=True)
class AuditActionSpec:
    """One registered action.

    Attributes:
        action: The action name, a namespaced verb such as ``user.deactivated``.
        target_type: The kind of object the action changes, such as ``user``.
        kind: ``change`` or ``event``.
        task_scope: Whether an entry must, must not or may name a task.
        fields: Every field the summary may hold, in the order they are compared.
    """

    action: str
    target_type: str
    kind: AuditKind
    task_scope: TaskScope
    fields: tuple[AuditFieldSpec, ...]


def _check_name(label: str, value: str, action: str) -> None:
    if not 1 <= len(value) <= MAX_NAME_LENGTH:
        raise ValueError(
            f"audit registry: {label} of action {action!r} must be 1 to"
            f" {MAX_NAME_LENGTH} characters, got {len(value)}"
        )


def _check_field(action: str, field: AuditFieldSpec, seen: set[str]) -> None:
    where = f"audit registry: field {field.name!r} of action {action!r}"
    if field.name in seen:
        raise ValueError(f"{where}: duplicate field")
    if is_forbidden_field_name(field.name):
        raise ValueError(f"{where}: name contains a forbidden fragment")
    if not 1 <= field.max_length <= MAX_FIELD_MAX_LENGTH:
        raise ValueError(f"{where}: max_length must be 1 to {MAX_FIELD_MAX_LENGTH}")
    seen.add(field.name)


def _check_action(spec: AuditActionSpec) -> None:
    if not 1 <= len(spec.action) <= MAX_NAME_LENGTH:
        raise ValueError(
            f"audit registry: action name must be 1 to {MAX_NAME_LENGTH} characters,"
            f" got {len(spec.action)}"
        )
    _check_name("target_type", spec.target_type, spec.action)
    seen: set[str] = set()
    for field in spec.fields:
        _check_field(spec.action, field, seen)


class AuditRegistry:
    """A validated, read-only set of audit actions.

    Args:
        specs: The actions to register.

    Raises:
        ValueError: An entry breaks a load rule; the message names the action and, for a
            field rule, the field.
    """

    def __init__(self, specs: Iterable[AuditActionSpec]) -> None:
        found: dict[str, AuditActionSpec] = {}
        for spec in specs:
            _check_action(spec)
            if spec.action in found:
                raise ValueError(f"audit registry: duplicate action {spec.action!r}")
            found[spec.action] = spec
        self._specs: Mapping[str, AuditActionSpec] = MappingProxyType(found)

    def get(self, action: str) -> AuditActionSpec | None:
        """Return the spec of ``action``, or ``None`` when it is not registered."""
        return self._specs.get(action)

    def pii_fields(self, action: str) -> tuple[str, ...]:
        """Return the names of ``action``'s fields marked as personal data, in order.

        Raises:
            KeyError: ``action`` is not registered.
        """
        return tuple(field.name for field in self._specs[action].fields if field.pii)


_SYSTEM_ROLES = frozenset({"user", "super_admin"})
_DELIVERIES = frozenset({"sent", "not_configured"})
_NAME = AuditFieldSpec("name", pii=True, max_length=100)
_EMAIL = AuditFieldSpec("email", pii=True, max_length=254)
_ROLE = AuditFieldSpec("role", pii=False, allowed_values=_SYSTEM_ROLES)
_IS_ACTIVE = AuditFieldSpec("is_active", pii=False)
_DELIVERY = AuditFieldSpec("delivery", pii=False, allowed_values=_DELIVERIES)
"""Whether the set-password mail was sent; callers put it in ``details`` only."""
_GOOGLE_EMAILS = (
    AuditFieldSpec("previous_google_email", pii=True, max_length=MAX_FIELD_MAX_LENGTH),
    AuditFieldSpec("new_google_email", pii=True, max_length=MAX_FIELD_MAX_LENGTH),
)
"""The Google Email linked before and after; both go in ``details`` only."""
_MATRIX_VERSION = AuditFieldSpec("version", pii=False)
_MATRIX_CELLS = AuditFieldSpec("cells", pii=False, max_length=64)
"""The changed cells (role, key, before, after); callers put them in ``details`` only."""

_ISOLATION_ENABLED = AuditFieldSpec("isolation_enabled", pii=False)
_ISOLATION_REASON = AuditFieldSpec(
    "reason_code", pii=False, allowed_values=frozenset({"sampling_settings"})
)
"""Where the isolation change was made; a fixed code, never the caller's own text."""

_TASK_STATUS = AuditFieldSpec(
    "status",
    pii=False,
    allowed_values=frozenset(
        {
            "draft",
            "dry_run_in_progress",
            "waiting_iaa_confirmation",
            "official_run_in_progress",
            "completed",
        }
    ),
)
"""The task statuses; ``core`` may not import the task module, so a test compares the two."""
_STATUS_REASON = AuditFieldSpec(
    "reason_code",
    pii=False,
    allowed_values=frozenset(
        {
            "dry_run_published",
            "official_run_published",
            "trial_round_completed",
            "returned_to_draft",
            "official_run_completed",
        }
    ),
)
"""What moved the task; a fixed code, never the caller's own text."""

_SEALED_VERSION = (
    AuditFieldSpec("version_no", pii=False),
    AuditFieldSpec("batch_count", pii=False),
    AuditFieldSpec("item_count", pii=False),
)
"""How large a sealed dataset version is; callers put the numbers in ``details`` only."""

_DELETED_VERSION = (AuditFieldSpec("version_no", pii=False),)
"""Which version lost its content; callers put the number in ``details`` only."""

_CHANGED_MEMBER = (
    AuditFieldSpec("user_id", pii=False, max_length=36),
    AuditFieldSpec(
        "task_role",
        pii=False,
        allowed_values=frozenset({"project_leader", "reviewer", "annotator"}),
    ),
)
"""Whose membership changed and in which task role; both go in ``details`` only.

A test compares the roles with ``permissions.TASK_ROLES``.
"""

_EXPORTED = (
    AuditFieldSpec("format", pii=False, max_length=16),
    AuditFieldSpec("row_count", pii=False),
)
"""What an export was; the task module fixes the formats."""

AUDIT_ACTIONS: tuple[AuditActionSpec, ...] = (
    AuditActionSpec(
        "user.created",
        "user",
        "change",
        "forbidden",
        (_NAME, _EMAIL, _ROLE, _IS_ACTIVE, _DELIVERY),
    ),
    AuditActionSpec("user.updated", "user", "change", "forbidden", (_NAME, _EMAIL)),
    AuditActionSpec("user.role_changed", "user", "change", "forbidden", (_ROLE,)),
    AuditActionSpec("user.deactivated", "user", "change", "forbidden", (_IS_ACTIVE,)),
    AuditActionSpec("user.activated", "user", "change", "forbidden", (_IS_ACTIVE,)),
    AuditActionSpec("user.setup_mail_resent", "user", "event", "forbidden", (_DELIVERY,)),
    AuditActionSpec("user.deleted", "user", "event", "forbidden", ()),
    AuditActionSpec("user.google_linked", "user", "event", "forbidden", _GOOGLE_EMAILS),
    AuditActionSpec("user.google_changed", "user", "event", "forbidden", _GOOGLE_EMAILS),
    AuditActionSpec(
        "role_permission.updated",
        "role_permission_matrix",
        "change",
        "forbidden",
        (_MATRIX_VERSION, _MATRIX_CELLS),
    ),
    AuditActionSpec(
        "task.isolation_changed",
        "task",
        "change",
        "required",
        (_ISOLATION_ENABLED, _ISOLATION_REASON),
    ),
    AuditActionSpec(
        "task.status_changed", "task", "change", "required", (_TASK_STATUS, _STATUS_REASON)
    ),
    AuditActionSpec(
        "dataset_version.sealed", "dataset_version", "event", "required", _SEALED_VERSION
    ),
    AuditActionSpec(
        "dataset_version.content_deleted",
        "dataset_version",
        "event",
        "required",
        _DELETED_VERSION,
    ),
    AuditActionSpec("task.archived", "task", "event", "required", ()),
    AuditActionSpec("member.added", "task_membership", "event", "required", _CHANGED_MEMBER),
    AuditActionSpec("member.deactivated", "task_membership", "event", "required", _CHANGED_MEMBER),
    AuditActionSpec("member.activated", "task_membership", "event", "required", _CHANGED_MEMBER),
    AuditActionSpec("member.removed", "task_membership", "event", "required", _CHANGED_MEMBER),
    AuditActionSpec("task_export.created", "task_export", "event", "required", _EXPORTED),
    AuditActionSpec("task_export.downloaded", "task_export", "event", "required", _EXPORTED),
    AuditActionSpec("task_export.source_deleted", "task_export", "event", "required", _EXPORTED),
)
"""Every registered action; each caller's change adds its own entries.

The first seven ``user.*`` actions are written by the account module's user management
(spec 06-01): the Email and the name are personal data, ``delivery`` is a ``details``
field and never a changed value, and ``user.deleted`` carries no field at all.
``user.google_linked`` and ``user.google_changed`` are written by the account's first
Google link (in the profile or on sign-in) and its change of the linked Google account
(spec 01-04): ``event``s, so a change is recorded even when two Google accounts report
the same Email, with both Emails as personal data in ``details``.
``role_permission.updated`` is written by the admin module's role settings (spec 06-02)
when a save changes at least one cell: the matrix version goes in ``before`` and
``after``, the changed cells in ``details``, and neither is personal data.

``task.isolation_changed`` is written by the task module's sampling settings (spec 03-03)
when a save turns a task's data isolation off or on: ``isolation_enabled`` goes in
``before`` and ``after`` and the fixed ``reason_code`` in ``details``; the entry always
names its task, and neither field is personal data.

``task.status_changed`` is written by the task module whenever a task moves to its next
status, once per move: ``status`` goes in ``before`` and ``after`` and the fixed
``reason_code`` in ``details``. Neither is personal data, and no count, item or text the
caller typed is part of it.

``dataset_version.sealed`` is written by the dataset module once per sealed version: three
numbers in ``details`` and nothing about the files, their columns or the review. None is
personal data; the entry names the task the dataset is for.

``task.archived`` is written by the task module once when a draft task is archived (spec
03-01); it carries no field. The four ``member.*`` actions are written by the task module
once per change of a task's member (spec 03-03): the target is the membership, and
``details`` holds the member's account identifier and task role. An account identifier is
not personal data here (spec 06-02 names the Email and the name), and no name, Email,
reason or number of released items is part of any of the five.

The three ``task_export.*`` actions are written by the task module when an export file is ready,
at every download and when a deleted source ends the downloads (spec 03-03). ``details`` holds the
format and the number of rows, ``None`` when it never got that far; no file name, condition, size
or digest. An export that is revoked writes nothing: that is no action.
"""

AUDIT_REGISTRY = AuditRegistry(AUDIT_ACTIONS)
"""The registry ``AuditRecorder`` uses by default; built, and so validated, at import."""
