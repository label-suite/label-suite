"""The fields of an arbitration and of what became of one (spec review-workspace-access;
annotation-arbitration api-contract; security-agent-rules S4).

A field added to a schema fails here, which is the moment to ask whether it tells who ruled, why, or
what else is on the reviewer's side (Hard Rule 6).
"""

import json
import typing
from typing import Any

import pytest
from pydantic import BaseModel, ValidationError

from app.modules.task.schemas.arbitration import (
    AgreedRelationsData,
    ArbitrationData,
    ArbitrationItemData,
    DisputeSideData,
    ItemRulingRequest,
    RelationUsesData,
    ReviewArbitrationRequest,
    RulingData,
    RulingItemData,
)
from app.modules.task.schemas.review_workspace import (
    ReviewConflictStepData,
    ReviewFinalCardData,
    ReviewFinalResultData,
    ReviewLeftOutData,
    ReviewUndecidableWithData,
    ReviewWorkspaceUnitContentData,
)
from tests.support.arbitration import arbitration_body, ruled

FIELDS: dict[type[BaseModel], dict[str, bool]] = {
    ReviewArbitrationRequest: {
        "reviewRevision": False,
        "startedAt": False,
        "leadTimeMs": True,
        "items": False,
    },
    ItemRulingRequest: {"outputType": False, "itemKey": False, "choice": True, "reason": False},
    ArbitrationData: {"items": False, "agreedRelations": False},
    ArbitrationItemData: {
        "outputType": False,
        "itemKey": False,
        "isWhole": False,
        "annotator": False,
        "reviewer": False,
        "reviewerDecision": False,
        "reviewerReason": True,
    },
    DisputeSideData: {"kind": False, "value": True, "relationUses": False},
    RelationUsesData: {"index": False, "ends": False},
    AgreedRelationsData: {"outputType": False, "relationUses": False},
    RulingData: {"pendingCount": False, "items": False},
    RulingItemData: {
        "outputType": False,
        "isWhole": False,
        "item": True,
        "outcome": False,
        "value": True,
        "by": False,
    },
    ReviewFinalResultData: {
        "outputType": False,
        "value": True,
        "bypassed": False,
        "bypassReason": False,
        "excluded": False,
    },
    ReviewLeftOutData: {"outputType": False, "relation": True},
    ReviewUndecidableWithData: {"outputType": False, "source": False},
}
"""Every field by its name in JSON, and whether it may be ``null`` (api-contract.md)."""


@pytest.mark.parametrize("model", FIELDS, ids=lambda model: model.__name__)
def test_a_schema_has_exactly_these_fields(model: type[BaseModel]) -> None:
    found = {
        field.serialization_alias or field.alias or name: type(None)
        in typing.get_args(field.annotation)
        for name, field in model.model_fields.items()
    }

    assert found == FIELDS[model]
    assert not model.model_computed_fields
    assert all(field.is_required() for field in model.model_fields.values())


def _values(model: type[BaseModel], field: str) -> set[object]:
    """Return the words a field may have; ``null`` is none of them."""
    left, found = [model.model_fields[field].annotation], set[object]()
    while left:
        kind = getattr(each := left.pop(), "__value__", each)
        if typing.get_origin(kind) is typing.Literal:
            found |= set(typing.get_args(kind))
        else:
            left += typing.get_args(kind)
    return found


@pytest.mark.parametrize(
    ("model", "field", "words"),
    [
        (
            ReviewWorkspaceUnitContentData,
            "branch",
            "reviewable arbitration ruled own_dispute finalized off_roster annotated not_assigned",
        ),
        (ReviewWorkspaceUnitContentData, "route", "direct revised arbitration exception"),
        (RulingItemData, "outcome", "annotator reviewer custom excluded pending"),
        (ReviewWorkspaceUnitContentData, "ruled_as", "arbiter project_leader"),
        (
            RulingItemData,
            "by",
            "arbiter leader_no_arbiter leader_arbiters_involved exception_pool",
        ),
        (ItemRulingRequest, "choice", "annotator reviewer neither"),
        (
            ReviewFinalCardData,
            "basis",
            "arbitration_annotator arbitration_reviewer"
            " leader_annotator_no_arbiter leader_reviewer_no_arbiter"
            " leader_annotator_arbiters_involved leader_reviewer_arbiters_involved"
            " exception_annotator exception_reviewer exception_custom",
        ),
        (ReviewConflictStepData, "role", "annotator reviewer arbiter project_leader"),
        (
            ReviewConflictStepData,
            "decision",
            "accept modify bypass annotator reviewer neither custom excluded",
        ),
    ],
)
def test_the_words_of_a_field(model: type[BaseModel], field: str, words: str) -> None:
    assert _values(model, field) == set(words.split())


def _read(**changes: Any) -> ReviewArbitrationRequest:
    return ReviewArbitrationRequest.model_validate_json(
        json.dumps(arbitration_body([ruled(**changes)]))
    )


def test_an_item_nobody_decided_and_five_hundred_characters_can_be_read() -> None:
    """What is missing is told together with everything else; an emoji is one character."""
    [item] = _read(choice=None, reason="😀" * 500).items

    assert (item.choice, len(item.reason)) == (None, 500)


@pytest.mark.parametrize(
    "changes",
    [
        {"reason": "長" * 501},
        {"reason": None},
        {"choice": "both"},
        {"itemKey": None},
        {"value": "x"},
    ],
    ids=lambda changes: next(iter(changes)),
)
def test_an_item_that_cannot_be_read(changes: dict[str, Any]) -> None:
    """Scenario: 裁定與處置理由最多 500 字 (04-02-S480), what is sent past the page."""
    with pytest.raises(ValidationError) as raised:
        _read(**changes)

    assert [error["loc"][:2] for error in raised.value.errors()] == [("items", 0)]
