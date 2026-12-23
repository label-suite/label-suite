"""Unit tests of the registered shape and rules of every output type's answer.

Covers the spec ``annotation-answer-format`` requirement "每種輸出類型都登錄呈現方式與作答規則" as
far as the catalog alone can tell.
"""

from typing import Any

import pytest

from app.modules.task.answer_formats import AnswerFormat
from app.modules.task.output_types import (
    OUTPUT_TYPE_CATALOG,
    OutputTypeCatalog,
    OutputTypeCatalogError,
)
from tests.support.output_entries import ANSWER_FORMATS, output_entry

SHIPPED = {
    "single_label": AnswerFormat("labels", max_paths=1),
    "multi_label": AnswerFormat("labels", max_paths=None),
    "single_dimension": AnswerFormat("scores"),
    "multi_dimension": AnswerFormat("scores"),
    "sequence_tagging": AnswerFormat("spans", positions_required=True, overlap_setting=None),
    "entity_recognition": AnswerFormat(
        "spans", positions_required=False, overlap_setting="allow_overlapping"
    ),
    "relation_identification": AnswerFormat("relations"),
    "free_text": AnswerFormat("text"),
}


def _probe(**registered: Any) -> list[dict[str, Any]]:
    entry = output_entry("probe_output", "labels")
    return [output_entry("alpha", "text"), {**entry, **registered}]


def test_every_shipped_output_type_registers_its_answer() -> None:
    keys = OUTPUT_TYPE_CATALOG.keys()

    assert {key: OUTPUT_TYPE_CATALOG.answer_format(key) for key in keys} == SHIPPED


@pytest.mark.parametrize("presentation", sorted(ANSWER_FORMATS))
def test_an_unknown_output_type_can_be_registered_in_every_shape(presentation: str) -> None:
    catalog = OutputTypeCatalog.from_entries([output_entry("probe_output", presentation)])

    assert catalog.answer_format("probe_output").presentation == presentation


@pytest.mark.parametrize(
    ("registered", "words"),
    [
        ({"presentation": None}, "presentation"),
        ({"presentation": "table"}, "presentation"),
        ({"presentation": ["labels"]}, "presentation"),
        ({"answer_rules": None}, "answer_rules"),
        ({"answer_rules": []}, "answer_rules"),
        ({"answer_rules": {}}, "max_paths"),
        ({"answer_rules": {"max_paths": 1, "positions_required": True}}, "positions_required"),
        ({"answer_rules": {"max_paths": 1, "max_path": 1}}, "max_path"),
        ({"answer_rules": {"max_paths": 0}}, "max_paths"),
        ({"answer_rules": {"max_paths": True}}, "max_paths"),
        ({"answer_rules": {"max_paths": "1"}}, "max_paths"),
        ({"presentation": "text"}, "max_paths"),
        (
            {"presentation": "spans", "answer_rules": {"positions_required": True}},
            "overlap_setting",
        ),
        (
            {
                "presentation": "spans",
                "answer_rules": {"positions_required": None, "overlap_setting": None},
            },
            "positions_required",
        ),
        (
            {
                "presentation": "spans",
                "answer_rules": {"positions_required": True, "overlap_setting": "Overlap 1"},
            },
            "overlap_setting",
        ),
    ],
)
def test_a_wrong_registration_stops_the_start_up_and_names_the_output_type(
    registered: dict[str, Any], words: str
) -> None:
    """漏登錄時服務起不來."""
    with pytest.raises(OutputTypeCatalogError, match=f"'probe_output'.*{words}"):
        OutputTypeCatalog.from_entries(_probe(**registered))


@pytest.mark.parametrize("missing", ["presentation", "answer_rules"])
def test_half_a_registration_stops_the_start_up(missing: str) -> None:
    entries = _probe()
    del entries[1][missing]

    with pytest.raises(OutputTypeCatalogError, match=f"'probe_output'.*{missing}"):
        OutputTypeCatalog.from_entries(entries)


def test_an_output_type_without_a_format_is_refused_when_asked_for() -> None:
    entry = output_entry("probe_output", "labels")
    del entry["presentation"], entry["answer_rules"]
    catalog = OutputTypeCatalog.from_entries([entry])

    for key in ("probe_output", "not_in_catalog"):
        with pytest.raises(ValueError, match="no answer format"):
            catalog.answer_format(key)
