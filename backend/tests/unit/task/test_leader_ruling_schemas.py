"""The fields of what a project leader rules on and of the list of the exception pool (spec
leader-rulings "讀得到裁定要的而且沒有多的", "例外池的表和數字是同一份"; security-agent-rules S4).

A field added to a schema fails here, which is the moment to ask whether it tells something of the
test set, of an account or of what nobody sent (Hard Rule 6).
"""

import typing
import uuid
from typing import Any

import pytest
from pydantic import BaseModel

from app.modules.task.schemas.leader_rulings import (
    FinalExceptionData,
    HiddenItemsData,
    LeaderRulingData,
    LeaderRulingListData,
    LeaderRulingPageData,
    LeaderRulingUnitData,
    RulingOpening,
)
from app.modules.task.work_states import RULED_AS, RuledAs

FIELDS: dict[type[BaseModel], dict[str, bool]] = {
    LeaderRulingListData: {
        "unitId": False,
        "datasetItemId": False,
        "sampleId": False,
        "annotator": False,
        "reviewer": False,
        "itemCount": False,
        "isBlocked": False,
    },
    LeaderRulingPageData: {
        "items": False,
        "total": False,
        "limit": False,
        "offset": False,
        "itemCount": False,
        "opening": False,
        "outputTypes": False,
        "itemNames": False,
    },
    HiddenItemsData: {"outputType": False, "count": False},
    LeaderRulingUnitData: {
        "unitId": False,
        "fields": False,
        "answer": True,
        "reviewRevision": True,
        "arbitration": True,
        "hiddenItems": False,
        "isBlocked": False,
    },
    LeaderRulingData: {"state": False, "exceptionCount": False},
    FinalExceptionData: {
        "exceptionId": False,
        "sampleId": False,
        "outputType": False,
        "annotator": False,
        "reviewer": False,
        "ruledAs": False,
        "arbiter": True,
        "reason": True,
        "enteredAt": False,
        "isBlocked": False,
    },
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
    assert all(field.is_required() for field in model.model_fields.values())


def _words(kind: Any) -> set[str]:
    return set(typing.get_args(getattr(kind, "__value__", kind)))


def test_the_reasons_a_leader_rules_are_those_that_are_kept() -> None:
    """What a list says of its opening is the leader's part of what a vote keeps."""
    assert _words(RuledAs) == set(RULED_AS)
    kept = {each.removeprefix("leader_") for each in RULED_AS if each != "arbiter"}
    assert _words(RulingOpening) == kept | {"none"}


def test_a_blocked_unit_is_the_question_and_how_many() -> None:
    """Scenario: 自己還沒送出的只剩輪廓, the shape: nothing but the kinds and the numbers."""
    told = LeaderRulingUnitData(
        unit_id=uuid.UUID(int=1),
        fields=[],
        answer=None,
        review_revision=None,
        arbitration=None,
        hidden_items=[HiddenItemsData(output_type="made_up", count=2)],
        is_blocked=True,
    ).model_dump(mode="json", by_alias=True)

    assert told["hiddenItems"] == [{"outputType": "made_up", "count": 2}]
    assert {name for name, value in told.items() if value is None} == {
        *("answer", "reviewRevision", "arbitration"),
    }
