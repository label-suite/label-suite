"""Unit tests for the audit action registry (``app/core/audit_registry.py``).

Covers spec ``audit-log`` "登錄拒絕名稱帶答案或憑證字樣的欄位" (its load-time Scenarios) and
"登錄的每個欄位標明是否為個資". The registry is validated when it is built, so a bad entry
fails at import time; every test here builds its own ``AuditRegistry`` and never touches
``AUDIT_REGISTRY`` beyond reading it.
"""

from typing import Any

import pytest

from app.core.audit_registry import (
    AUDIT_ACTIONS,
    AUDIT_REGISTRY,
    FORBIDDEN_FIELD_FRAGMENTS,
    AuditActionSpec,
    AuditFieldSpec,
    AuditRegistry,
    is_forbidden_field_name,
)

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


def test_the_shipped_registry_has_no_actions() -> None:
    assert AUDIT_ACTIONS == ()
    assert AUDIT_REGISTRY.get("user.updated") is None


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
