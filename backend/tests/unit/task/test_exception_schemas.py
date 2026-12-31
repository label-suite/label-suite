"""The fields of the exception pool (spec exception-pool "讀一項拿得到處置要的一切而且沒有多的";
final-exceptions api-contract; security-agent-rules S4).

A field added to a schema fails here, which is the moment to ask whether it tells something of the
test set, of an account or of what nobody sent (Hard Rule 6).
"""

import json
import typing
import uuid
from typing import Any

import pytest
from pydantic import BaseModel, ValidationError

from app.modules.task.schemas.exceptions import (
    CustomAnswerOfferData,
    ExceptionCustomAnswerRequest,
    ExceptionDisputeData,
    ExceptionItemContentData,
    ExceptionItemData,
    ExceptionPersonData,
    ExceptionResolutionData,
    ExceptionResolutionRequest,
    ExceptionRulerData,
    ExceptionWorkspaceData,
    SettledCustomData,
)
from tests.support.exceptions import resolution_body

FIELDS: dict[type[BaseModel], dict[str, bool]] = {
    ExceptionWorkspaceData: {
        "taskName": False,
        "runType": False,
        "roundNo": True,
        "outputTypes": False,
        "itemNames": False,
        "guidelineId": True,
        "guidelineGroups": False,
        "pendingCount": False,
        "firstId": True,
    },
    ExceptionItemData: {
        "exceptionId": False,
        "unitId": False,
        "datasetItemId": False,
        "sampleId": False,
        "position": False,
        "summary": True,
        "itemExceptionCount": False,
        "annotator": False,
        "outputType": False,
        "item": True,
        "isBlocked": False,
    },
    ExceptionPersonData: {"name": True, "shortCode": True, "deletedCode": True},
    ExceptionRulerData: {
        "name": True,
        "shortCode": True,
        "deletedCode": True,
        "role": False,
        "ruledAs": False,
    },
    ExceptionDisputeData: {
        "outputType": False,
        "isWhole": False,
        "annotator": False,
        "reviewer": False,
        "reviewerDecision": False,
        "reviewerReason": True,
        "outcome": False,
    },
    SettledCustomData: {"outputType": False, "value": True, "bypassed": False},
    CustomAnswerOfferData: {"isOffered": False, "refusedBecause": True},
    ExceptionItemContentData: {
        "exceptionId": False,
        "unitId": False,
        "datasetItemId": False,
        "sampleId": False,
        "position": False,
        "item": False,
        "answer": False,
        "annotator": False,
        "reviewer": False,
        "ruler": False,
        "rulingReason": False,
        "resolutionRevision": False,
        "openItem": False,
        "items": False,
        "agreedRelations": False,
        "settledCustom": False,
        "connectableEntities": True,
        "customAnswer": False,
    },
    ExceptionResolutionRequest: {
        "resolutionRevision": False,
        "action": False,
        "reason": False,
        "customAnswer": True,
        "startedAt": False,
        "leadTimeMs": True,
    },
    ExceptionCustomAnswerRequest: {"value": True, "bypassed": False},
    ExceptionResolutionData: {"pendingCount": False, "nextId": True, "hasBlocked": False},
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


def _read(**changes: Any) -> ExceptionResolutionRequest:
    return ExceptionResolutionRequest.model_validate_json(json.dumps(resolution_body(**changes)))


CUSTOM = {"value": {"paths": [["CANARY"]]}, "bypassed": False}


def test_the_four_ways_and_five_hundred_characters_can_be_read() -> None:
    """Counted in code points an emoji is one, and an empty reason is one."""
    assert _read(reason="😀" * 500, resolutionRevision=0).reason == "😀" * 500
    assert _read(lead_time_ms=None).reason == ""
    for action in ("annotator", "reviewer", "exclude"):
        assert _read(action=action).custom_answer is None
    own = _read(action="custom", customAnswer=CUSTOM).custom_answer
    assert own is not None and own.value == CUSTOM["value"]
    undecidable = {"value": None, "bypassed": True}
    assert _read(action="custom", customAnswer=undecidable).custom_answer is not None


@pytest.mark.parametrize(
    "changes",
    [
        pytest.param({"reason": "長" * 501}, id="501 characters"),
        pytest.param({"reason": None}, id="no reason"),
        pytest.param({"action": "neither"}, id="another action"),
        pytest.param({"resolutionRevision": -1}, id="before the first"),
        pytest.param({"resolutionRevision": "1"}, id="a text"),
        pytest.param({"resolutionRevision": True}, id="no number"),
        pytest.param({"action": "custom"}, id="custom without an answer"),
        pytest.param({"action": "annotator", "customAnswer": CUSTOM}, id="an answer nobody asked"),
        pytest.param({"action": "exclude", "customAnswer": CUSTOM}, id="left out with an answer"),
        pytest.param({"action": "custom", "customAnswer": {"value": None}}, id="half an answer"),
        pytest.param(
            {"action": "custom", "customAnswer": CUSTOM | {"bypassReason": ""}}, id="one more"
        ),
        pytest.param({"unitId": str(uuid.uuid4())}, id="a unit"),
    ],
)
def test_what_does_not_fit_is_refused(changes: dict[str, Any]) -> None:
    with pytest.raises(ValidationError):
        _read(**changes)


def test_nothing_that_was_written_is_in_a_repr() -> None:
    sent = _read(reason="CANARY", action="custom", customAnswer=CUSTOM)

    assert "CANARY" not in repr(sent)
