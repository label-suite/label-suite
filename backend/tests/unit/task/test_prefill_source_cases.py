"""Which column prefills which output type (change annotation-answering 3.1).

``tests/contracts/prefill_source_cases.json`` is shared with the New Task page. Declared columns
and inputs that are lists of objects are only here: no page can declare one, and the browser
does not match them.
"""

import json
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest

from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.prefill_sources import candidate_columns, prefill_sources
from app.modules.task.task_settings_rules import StoredSettings

CASES: list[dict[str, Any]] = json.loads(
    (Path(__file__).parents[2] / "contracts" / "prefill_source_cases.json").read_text("utf-8")
)["cases"]
DECLARATIONS = {
    key: OUTPUT_SETTINGS_CATALOG.declaration(key) for key in sorted(OUTPUT_TYPE_CATALOG.keys())
}
ENTITIES, RELATIONS, LABEL = "entity_recognition", "relation_identification", "single_label"


@dataclass(frozen=True)
class Facts:
    """One column as the dataset module counts it."""

    shape: str
    complete: bool = True
    sound: bool = True
    objects: bool = False


SPANS, TRIPLES = Facts("spans", objects=True), Facts("triples", objects=True)
TEXT, THREAD = Facts("label"), Facts("other", objects=True)


def settings(
    outputs: list[str], roles: Mapping[str, str], declared: Mapping[str, str] | None = None
) -> StoredSettings:
    payload: dict[str, Any] = {
        "categories": [],
        "input_type": "single_item",
        "outputs": outputs,
        "field_role_map": dict(roles),
    }
    if declared is not None:
        payload["prefill_fields"] = dict(declared)
    return StoredSettings.from_payload(
        name="t", sampling_value=0, payload=payload, agreement_overrides={}, reset_setting_keys=()
    )


def sources(config: StoredSettings, facts: Mapping[str, Facts]) -> list[tuple[str, str]]:
    return list(prefill_sources(config, facts, DECLARATIONS).items())


@pytest.mark.parametrize("case", CASES, ids=[case["name"] for case in CASES])
def test_every_shared_case_has_the_expected_sources(case: dict[str, Any]) -> None:
    """Scenario: 和新增任務的對應相同."""
    columns = case["expected"]["columns"]
    config = settings(case["outputTypes"], {"text": "input", **dict.fromkeys(columns, "output")})
    facts = {"text": TEXT, **{name: Facts(**each) for name, each in columns.items()}}

    found = dict(prefill_sources(config, facts, DECLARATIONS))

    assert found == case["expected"]["sources"]
    assert list(found) == [key for key in case["outputTypes"] if key in found]


def test_a_version_that_was_never_counted_prefills_nothing() -> None:
    config = settings([LABEL, ENTITIES], {"text": "input", "y": "output"}, {ENTITIES: "text"})

    assert sources(config, {}) == []


def test_only_columns_with_the_role_output_are_matched() -> None:
    """[04-02-S133] A column named ``entities`` is nothing special."""
    facts = {"text": TEXT, "entities": SPANS, "label": TEXT}

    for role in ("input", "evidence", ""):
        config = settings([ENTITIES], {"text": "input", "entities": role})
        assert sources(config, facts) == []
    assert sources(settings([ENTITIES], {"text": "input"}), facts) == []


@pytest.mark.parametrize("role", ["input", "evidence"])
def test_a_declared_column_that_is_shown_is_the_only_source(role: str) -> None:
    """[04-02-S136][04-02-S366] An output column that would fit does not count beside it."""
    config = settings(
        [ENTITIES], {"text": "input", "marks": role, "other": "output"}, {ENTITIES: "marks"}
    )

    found = sources(config, {"text": TEXT, "marks": SPANS, "other": SPANS})

    assert found == [(ENTITIES, "marks")]


@pytest.mark.parametrize(
    ("declared", "facts"),
    [
        ("output", SPANS),  # the role of the column is output
        ("unused", SPANS),  # it has no role
        ("missing", None),  # no file has it, or it is protected: both have no facts
        ("", None),
        ("evidence", Facts("label")),  # another shape
        ("evidence", TRIPLES),
        ("evidence", Facts("spans", complete=False, objects=True)),
    ],
)
def test_a_declared_column_that_may_not_be_used_leaves_nothing(
    declared: str, facts: Facts | None
) -> None:
    """[04-02-S134][04-02-S135] The output column does not take its place either."""
    roles = {"text": "input", "output": "output", "evidence": "evidence", "good": "output"}
    counted = {"text": TEXT, "good": SPANS} | ({} if facts is None else {declared: facts})

    assert sources(settings([ENTITIES], roles, {ENTITIES: declared}), counted) == []


@pytest.mark.parametrize("objects_in", ["thread", "text"])
def test_an_input_of_objects_needs_a_declared_column(objects_in: str) -> None:
    roles = {
        "text": "input",
        "thread": "input",
        "marks": "output",
        "links": "output",
        "y": "output",
    }
    facts = {"text": TEXT, "thread": TEXT, "marks": SPANS, "links": TRIPLES, "y": TEXT}
    facts[objects_in] = THREAD
    chosen = [RELATIONS, LABEL, ENTITIES]

    assert sources(settings(chosen, roles), facts) == [(LABEL, "y")]
    declared = settings(chosen, {**roles, "ref": "evidence"}, {ENTITIES: "ref"})
    assert sources(declared, {**facts, "ref": SPANS}) == [(LABEL, "y"), (ENTITIES, "ref")]


def test_entities_of_a_task_without_relations_follow_the_same_rule() -> None:
    roles = {"thread": "input", "marks": "output"}

    assert sources(settings([ENTITIES], roles), {"thread": THREAD, "marks": SPANS}) == []


def test_a_context_of_objects_changes_nothing() -> None:
    roles = {"text": "input", "context": "evidence", "marks": "output"}
    facts = {"text": TEXT, "context": THREAD, "marks": SPANS}

    assert sources(settings([ENTITIES], roles), facts) == [(ENTITIES, "marks")]


def test_a_declaration_for_another_output_type_is_ignored() -> None:
    roles = {"text": "input", "ref": "evidence", "y": "output"}
    facts = {"text": TEXT, "ref": TEXT, "y": TEXT}

    assert sources(settings([LABEL], roles, {LABEL: "ref"}), facts) == [(LABEL, "y")]
    assert sources(settings([LABEL], roles, {"no_such_type": "ref"}), facts) == [(LABEL, "y")]


def test_an_output_type_nobody_declares_has_no_source() -> None:
    config = settings(["no_such_type"], {"text": "input", "y": "output"})

    assert sources(config, {"text": TEXT, "y": TEXT}) == []


def test_the_candidates_are_the_outputs_and_the_declared_columns() -> None:
    roles = {"text": "input", "ref": "evidence", "y": "output"}

    assert candidate_columns(settings([LABEL], roles)) == ("y",)
    assert candidate_columns(settings([ENTITIES], roles, {ENTITIES: "ref"})) == ("y", "ref")
    assert candidate_columns(settings([LABEL], {"text": "input"})) == ()
