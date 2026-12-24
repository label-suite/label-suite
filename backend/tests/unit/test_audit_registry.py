"""Unit tests for the audit action registry (``app/core/audit_registry.py``).

Covers spec ``audit-log`` "登錄拒絕名稱帶答案或憑證字樣的欄位" (its load-time Scenarios) and
"登錄的每個欄位標明是否為個資". The registry is validated when it is built, so a bad entry
fails at import time; every test here builds its own ``AuditRegistry`` and never touches
``AUDIT_REGISTRY`` beyond reading it.
"""

import json
import uuid
from typing import Any

import pytest
from sqlalchemy.orm import Session

from app.core.audit import (
    MAX_PAYLOAD_BYTES,
    AuditActor,
    AuditEntry,
    AuditEntryError,
    AuditEvent,
    AuditRecorder,
)
from app.core.audit_registry import (
    AUDIT_ACTIONS,
    AUDIT_REGISTRY,
    FORBIDDEN_FIELD_FRAGMENTS,
    AuditActionSpec,
    AuditFieldSpec,
    AuditRegistry,
    is_forbidden_field_name,
)
from app.core.permissions import TASK_ROLES
from app.modules.task.statuses import TASK_STATUSES

STATUS = AuditFieldSpec("status", pii=False)


def _action(action: str = "sample.updated", **overrides: Any) -> AuditActionSpec:
    values: dict[str, Any] = {
        "action": action,
        "target_type": "sample",
        "kind": "change",
        "task_scope": "forbidden",
        "fields": (STATUS,),
    } | overrides
    return AuditActionSpec(**values)


USER_ACTIONS: dict[str, tuple[str, dict[str, tuple[bool, int, frozenset[str] | None]]]] = {
    "user.created": (
        "change",
        {
            "name": (True, 100, None),
            "email": (True, 254, None),
            "role": (False, 256, frozenset({"user", "super_admin"})),
            "is_active": (False, 256, None),
            "delivery": (False, 256, frozenset({"sent", "not_configured"})),
        },
    ),
    "user.updated": ("change", {"name": (True, 100, None), "email": (True, 254, None)}),
    "user.role_changed": (
        "change",
        {"role": (False, 256, frozenset({"user", "super_admin"}))},
    ),
    "user.deactivated": ("change", {"is_active": (False, 256, None)}),
    "user.activated": ("change", {"is_active": (False, 256, None)}),
    "user.setup_mail_resent": (
        "event",
        {"delivery": (False, 256, frozenset({"sent", "not_configured"}))},
    ),
    "user.deleted": ("event", {}),
    "user.google_linked": (
        "event",
        {"previous_google_email": (True, 1024, None), "new_google_email": (True, 1024, None)},
    ),
    "user.google_changed": (
        "event",
        {"previous_google_email": (True, 1024, None), "new_google_email": (True, 1024, None)},
    ),
}
"""The seven account actions of user management (system-design §給使用者的介面說明), then
the two Google link actions of the account's own settings and sign-in."""


MEMBER_ACTIONS = ("member.added", "member.deactivated", "member.activated", "member.removed")


EXPORT_ACTIONS = tuple(
    f"task_export.{done}" for done in ("created", "downloaded", "source_deleted")
)
"""There is none for a revoked export: that is no action (export-files R12)."""


def test_the_shipped_registry_holds_the_user_matrix_task_and_dataset_actions() -> None:
    assert [spec.action for spec in AUDIT_ACTIONS] == [
        *USER_ACTIONS,
        "role_permission.updated",
        "task.isolation_changed",
        "task.status_changed",
        "dataset_version.sealed",
        "dataset_version.content_deleted",
        "task.archived",
        *MEMBER_ACTIONS,
        *EXPORT_ACTIONS,
    ]


def test_archiving_a_task_registers_an_event_without_a_field() -> None:
    spec = AUDIT_REGISTRY.get("task.archived")

    assert spec is not None
    assert (spec.target_type, spec.kind, spec.task_scope) == ("task", "event", "required")
    assert spec.fields == ()


@pytest.mark.parametrize("action", MEMBER_ACTIONS)
def test_a_member_action_registers_the_account_and_the_task_role_only(action: str) -> None:
    """The strings are compared here, because ``core`` may not import the task module."""
    spec = AUDIT_REGISTRY.get(action)

    assert spec is not None
    assert (spec.target_type, spec.kind, spec.task_scope) == (
        "task_membership",
        "event",
        "required",
    )
    assert {
        field.name: (field.pii, field.max_length, field.allowed_values) for field in spec.fields
    } == {"user_id": (False, 36, None), "task_role": (False, 256, frozenset(TASK_ROLES))}
    assert not any(is_forbidden_field_name(field.name) for field in spec.fields)


@pytest.mark.parametrize("action", EXPORT_ACTIONS)
def test_an_export_action_registers_its_format_and_its_rows_only(action: str) -> None:
    """Scenario: 三種動作的稽核, what each may hold."""
    spec = AUDIT_REGISTRY.get(action)

    assert spec is not None
    assert (spec.target_type, spec.kind, spec.task_scope) == ("task_export", "event", "required")
    assert [(field.name, field.pii) for field in spec.fields] == [
        ("format", False),
        ("row_count", False),
    ]
    for rows in (0, 48_213, None):
        entry = AuditEntry(
            action=action,
            target_type="task_export",
            target_id=str(uuid.uuid4()),
            actor=AuditActor.system(),
            task_id=uuid.uuid4(),
            details={"format": "json-min", "row_count": rows},
        )
        assert _recorded(entry).payload_summary == {"changes": {}, "details": entry.details}


@pytest.mark.parametrize(
    ("event", "fields"),
    [
        ("sealed", ["version_no", "batch_count", "item_count"]),
        # How many rows or files went could tell something about them, so it is not a field.
        ("content_deleted", ["version_no"]),
    ],
)
def test_a_dataset_version_event_registers_numbers_only(event: str, fields: list[str]) -> None:
    spec = AUDIT_REGISTRY.get(f"dataset_version.{event}")

    assert spec is not None
    assert (spec.target_type, spec.kind) == ("dataset_version", "event")
    assert spec.task_scope == "required"
    assert [(field.name, field.pii) for field in spec.fields] == [(name, False) for name in fields]


def test_the_isolation_change_registers_its_kind_target_and_fields() -> None:
    spec = AUDIT_REGISTRY.get("task.isolation_changed")

    assert spec is not None
    assert (spec.target_type, spec.kind, spec.task_scope) == ("task", "change", "required")
    assert {
        field.name: (field.pii, field.max_length, field.allowed_values) for field in spec.fields
    } == {
        "isolation_enabled": (False, 256, None),
        "reason_code": (False, 256, frozenset({"sampling_settings"})),
    }
    assert AUDIT_REGISTRY.pii_fields("task.isolation_changed") == ()


def _isolation_entry(*, task_id: uuid.UUID | None, reason_code: str) -> AuditEntry:
    target = uuid.uuid4()
    return AuditEntry(
        action="task.isolation_changed",
        target_type="task",
        target_id=str(target),
        actor=AuditActor.user(uuid.uuid4(), "user"),
        task_id=task_id,
        before={"isolation_enabled": True},
        after={"isolation_enabled": False},
        details={"reason_code": reason_code},
    )


def test_an_isolation_change_records_the_flag_and_its_reason() -> None:
    entry = _isolation_entry(task_id=uuid.uuid4(), reason_code="sampling_settings")

    assert _recorded(entry).payload_summary == {
        "changes": {"isolation_enabled": {"from": True, "to": False}},
        "details": {"reason_code": "sampling_settings"},
    }


def test_an_isolation_change_with_another_reason_is_refused() -> None:
    entry = _isolation_entry(task_id=uuid.uuid4(), reason_code="free text")

    with pytest.raises(AuditEntryError):
        AuditRecorder().record(Session(), entry)


def test_an_isolation_change_without_a_task_is_refused() -> None:
    entry = _isolation_entry(task_id=None, reason_code="sampling_settings")

    with pytest.raises(AuditEntryError):
        AuditRecorder().record(Session(), entry)


def test_the_status_change_registers_only_fixed_values() -> None:
    """The five statuses are written out in ``core``, which may not import the task module."""
    spec = AUDIT_REGISTRY.get("task.status_changed")

    assert spec is not None
    assert (spec.target_type, spec.kind, spec.task_scope) == ("task", "change", "required")
    assert {field.name: (field.pii, field.allowed_values) for field in spec.fields} == {
        "status": (False, frozenset(TASK_STATUSES)),
        "reason_code": (
            False,
            frozenset(
                {
                    "dry_run_published",
                    "official_run_published",
                    "trial_round_completed",
                    "returned_to_draft",
                    "official_run_completed",
                }
            ),
        ),
    }


def test_the_matrix_update_registers_its_kind_target_and_fields() -> None:
    spec = AUDIT_REGISTRY.get("role_permission.updated")

    assert spec is not None
    assert (spec.target_type, spec.kind, spec.task_scope) == (
        "role_permission_matrix",
        "change",
        "forbidden",
    )
    assert {
        field.name: (field.pii, field.max_length, field.allowed_values) for field in spec.fields
    } == {"version": (False, 256, None), "cells": (False, 64, None)}
    assert AUDIT_REGISTRY.pii_fields("role_permission.updated") == ()


@pytest.mark.parametrize("action", USER_ACTIONS)
def test_each_user_action_registers_its_kind_target_and_fields(action: str) -> None:
    kind, fields = USER_ACTIONS[action]
    spec = AUDIT_REGISTRY.get(action)

    assert spec is not None
    assert (spec.target_type, spec.kind, spec.task_scope) == ("user", kind, "forbidden")
    assert {
        field.name: (field.pii, field.max_length, field.allowed_values) for field in spec.fields
    } == fields


@pytest.mark.parametrize(
    ("action", "personal"),
    [
        ("user.created", ("name", "email")),
        ("user.updated", ("name", "email")),
        ("user.role_changed", ()),
        ("user.deactivated", ()),
        ("user.activated", ()),
        ("user.setup_mail_resent", ()),
        ("user.deleted", ()),
    ],
)
def test_only_the_name_and_the_email_are_personal_data(
    action: str, personal: tuple[str, ...]
) -> None:
    assert AUDIT_REGISTRY.pii_fields(action) == personal


def test_a_registered_action_is_returned_and_an_unknown_one_is_none() -> None:
    spec = _action()
    registry = AuditRegistry((spec,))

    assert registry.get("sample.updated") is spec
    assert registry.get("sample.deleted") is None


def test_the_forbidden_fragments_cover_answers_and_credentials() -> None:
    assert set(FORBIDDEN_FIELD_FRAGMENTS) == {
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
    }


@pytest.mark.parametrize("name", ["gold_label", "reset_link"])
def test_a_field_named_after_an_answer_or_a_credential_fails_to_load(name: str) -> None:
    spec = _action(fields=(STATUS, AuditFieldSpec(name, pii=False)))

    with pytest.raises(ValueError) as caught:
        AuditRegistry((spec,))

    assert "sample.updated" in str(caught.value)
    assert name in str(caught.value)


@pytest.mark.parametrize(
    "name",
    ["answer", "ground_truth", "Answer_Text", "GROUND_TRUTH_label", "GoldStandard", "avatarUrl"],
)
def test_no_field_holding_an_answer_can_be_registered_in_any_case(name: str) -> None:
    with pytest.raises(ValueError, match="forbidden"):
        AuditRegistry((_action(fields=(AuditFieldSpec(name, pii=False),)),))


@pytest.mark.parametrize(
    ("overrides", "names"),
    [
        ({"action": ""}, "action name"),
        ({"action": "a" * 65}, "action name"),
        ({"target_type": ""}, "target_type"),
        ({"target_type": "t" * 65}, "target_type"),
    ],
    ids=["empty-action", "65-char-action", "empty-target-type", "65-char-target-type"],
)
def test_an_action_or_target_type_of_the_wrong_length_fails_to_load(
    overrides: dict[str, str], names: str
) -> None:
    spec = _action(**overrides)

    with pytest.raises(ValueError) as caught:
        AuditRegistry((spec,))

    message = str(caught.value)
    assert names in message
    other = "target_type" if names == "action name" else "action name"
    assert other not in message


def test_a_64_char_action_and_target_type_load() -> None:
    spec = _action("a" * 64, target_type="t" * 64)

    assert AuditRegistry((spec,)).get("a" * 64) is spec


def test_a_duplicate_action_fails_to_load() -> None:
    with pytest.raises(ValueError) as caught:
        AuditRegistry((_action("sample.updated"), _action("sample.updated")))

    assert "duplicate action" in str(caught.value)
    assert "sample.updated" in str(caught.value)


def test_a_duplicate_field_within_an_action_fails_to_load() -> None:
    spec = _action(fields=(STATUS, AuditFieldSpec("status", pii=True)))

    with pytest.raises(ValueError, match="duplicate field"):
        AuditRegistry((spec,))


@pytest.mark.parametrize("max_length", [0, 1025, -1])
def test_a_max_length_outside_1_to_1024_fails_to_load(max_length: int) -> None:
    spec = _action(fields=(AuditFieldSpec("status", pii=False, max_length=max_length),))

    with pytest.raises(ValueError, match="max_length"):
        AuditRegistry((spec,))


@pytest.mark.parametrize("max_length", [1, 1024])
def test_a_max_length_at_either_bound_loads(max_length: int) -> None:
    field = AuditFieldSpec("status", pii=False, max_length=max_length)

    assert AuditRegistry((_action(fields=(field,)),)).get("sample.updated") is not None


def test_a_field_without_a_pii_flag_cannot_be_declared() -> None:
    with pytest.raises(TypeError):
        AuditFieldSpec("email")  # type: ignore[call-arg]


def test_the_pii_flag_is_keyword_only() -> None:
    with pytest.raises(TypeError):
        AuditFieldSpec("email", True)  # type: ignore[call-arg]


def test_a_field_defaults_to_256_characters_and_no_value_list() -> None:
    field = AuditFieldSpec("status", pii=False)

    assert field.max_length == 256
    assert field.allowed_values is None


def test_pii_fields_lists_exactly_the_fields_marked_as_personal_data() -> None:
    fields = (
        AuditFieldSpec("email", pii=True),
        STATUS,
        AuditFieldSpec("name", pii=True),
    )
    registry = AuditRegistry((_action(fields=fields), _action("sample.flagged")))

    assert registry.pii_fields("sample.updated") == ("email", "name")
    assert registry.pii_fields("sample.flagged") == ()


def test_pii_fields_of_an_unregistered_action_is_an_error() -> None:
    with pytest.raises(KeyError):
        AuditRegistry(()).pii_fields("sample.updated")


def test_the_registry_cannot_be_changed_after_it_is_built() -> None:
    specs = [_action()]
    registry = AuditRegistry(specs)
    specs.append(_action("sample.flagged"))

    assert registry.get("sample.flagged") is None
    with pytest.raises(AttributeError):
        registry.get("sample.updated").action = "x"  # type: ignore[misc, union-attr]


@pytest.mark.parametrize(
    ("name", "forbidden"),
    [("Answer_Text", True), ("GROUND_TRUTH", True), ("resetLink", True), ("status", False)],
)
def test_the_field_name_rule_ignores_case(name: str, forbidden: bool) -> None:
    assert is_forbidden_field_name(name) is forbidden


def _recorded(entry: AuditEntry) -> AuditEvent:
    event = AuditRecorder().record(Session(), entry)
    assert event is not None
    return event


def test_the_delivery_of_a_created_account_lands_in_details_not_in_changes() -> None:
    user_id = uuid.uuid4()
    entry = AuditEntry(
        action="user.created",
        target_type="user",
        target_id=str(user_id),
        actor=AuditActor.user(uuid.uuid4(), "super_admin"),
        after={"name": "Ann Lin", "email": "ann@example.com", "role": "user", "is_active": True},
        details={"delivery": "not_configured"},
    )

    summary = _recorded(entry).payload_summary

    assert summary["details"] == {"delivery": "not_configured"}
    assert set(summary["changes"]) == {"name", "email", "role", "is_active"}


def test_a_resent_setup_mail_is_an_event_with_only_the_delivery() -> None:
    entry = AuditEntry(
        action="user.setup_mail_resent",
        target_type="user",
        target_id=str(uuid.uuid4()),
        actor=AuditActor.user(uuid.uuid4(), "super_admin"),
        details={"delivery": "sent"},
    )

    assert _recorded(entry).payload_summary == {"changes": {}, "details": {"delivery": "sent"}}


def test_a_matrix_update_of_fifty_cells_fits_and_keeps_cells_in_details() -> None:
    cells: list[Any] = [
        {
            "role": "annotator",
            "key": f"dataset.ingestion.create_{i:02d}",
            "before": False,
            "after": True,
        }
        for i in range(50)
    ]
    entry = AuditEntry(
        action="role_permission.updated",
        target_type="role_permission_matrix",
        target_id="1",
        actor=AuditActor.user(uuid.uuid4(), "super_admin"),
        before={"version": 3},
        after={"version": 4},
        details={"cells": cells},
    )

    summary = _recorded(entry).payload_summary

    assert len(json.dumps(summary, sort_keys=True).encode()) <= MAX_PAYLOAD_BYTES
    assert summary["changes"] == {"version": {"from": 3, "to": 4}}
    assert summary["details"] == {"cells": cells}
