"""The fields of an answer as it is sent and given back (spec annotation-submission; S4).

An annotator can reach every response. A field added to one fails here, which is the moment to
ask whether it tells the test set, somebody else's work or how long the work took (Hard Rule 6).
"""

import json
import typing
from datetime import UTC, datetime
from typing import Any

import pytest
from pydantic import BaseModel, ValidationError

from app.modules.task.schemas import (
    AnnotationAnswerData,
    AnnotationOutputData,
    AnnotationSubmissionData,
    AnnotationWriteData,
    AnnotationWriteRequest,
)
from app.modules.task.schemas.annotation_answers import STARTED_AT_MIN

FIELDS: dict[type[BaseModel], dict[str, bool]] = {
    AnnotationWriteRequest: {
        "revision": False,
        "startedAt": False,
        "leadTimeMs": True,
        "outputs": False,
    },
    AnnotationOutputData: {
        "outputType": False,
        "value": True,
        "bypassed": False,
        "bypassReason": False,
    },
    AnnotationWriteData: {"status": False, "savedAt": False, "revision": False},
    AnnotationSubmissionData: {
        "status": False,
        "savedAt": False,
        "revision": False,
        "nextItemId": True,
    },
    AnnotationAnswerData: {
        "revision": False,
        "status": False,
        "savedAt": True,
        "outputs": True,
        "changeableAfterSubmission": False,
        "lock": True,
    },
}
"""Every field by its name in JSON, and whether it may be ``null``."""

GOOD: dict[str, Any] = {
    "revision": f"{'a' * 32}:-:0",
    "startedAt": "2027-01-04T01:00:00.000Z",
    "leadTimeMs": 42000,
    "outputs": [{"outputType": "x", "value": None, "bypassed": False, "bypassReason": ""}],
}


@pytest.mark.parametrize("model", FIELDS)
def test_a_schema_has_exactly_these_fields(model: type[BaseModel]) -> None:
    found = {
        field.alias or name: type(None) in typing.get_args(field.annotation)
        for name, field in model.model_fields.items()
    }

    assert found == FIELDS[model]
    assert all(field.is_required() for field in model.model_fields.values())


ANSWER: dict[str, Any] = {
    "revision": GOOD["revision"],
    "status": "submitted",
    "savedAt": None,
    "outputs": None,
    "changeableAfterSubmission": True,
}


@pytest.mark.parametrize("lock", ["finalized", "round_closed", "in_review", None])
def test_an_answer_says_one_of_three_reasons_or_none(lock: str | None) -> None:
    told = AnnotationAnswerData.model_validate(ANSWER | {"lock": lock})

    assert told.model_dump(by_alias=True)["lock"] == lock


@pytest.mark.parametrize("lock", ["submission_final", "disputed", "finalized ", "", True])
def test_no_other_reason_can_get_into_an_answer(lock: object) -> None:
    """Not the caller's own other role, which has a field of its own, and nothing of a review."""
    with pytest.raises(ValidationError):
        AnnotationAnswerData.model_validate(ANSWER | {"lock": lock})


def test_the_five_shapes_are_published_with_their_keys() -> None:
    schema = AnnotationOutputData.model_json_schema()
    shapes = [
        each["$ref"].rsplit("/", 1)[-1] for each in schema["properties"]["value"]["anyOf"][:5]
    ]
    keys = {name: set(each["properties"]) for name, each in schema["$defs"].items()}

    assert [keys[name] for name in shapes] == [
        {"paths"},
        {"scores"},
        {"spans"},
        {"triples"},
        {"text"},
    ]
    assert keys["AnswerScoreData"] == {"dimension", "value"}
    assert keys["AnswerRelationData"] == {"subject", "relation", "object", "type"}
    place = {"text", "label", "start", "end", "segment", "utterance"}
    assert keys["AnswerSpanData"] == keys["AnswerMarkData"] == place
    assert "default" not in json.dumps(schema)


@pytest.mark.parametrize(
    "value", [{"paths": [["x"]], "more": None}, {"start": None}, [1, 2.0, 3.40000001], "text", 7]
)
def test_a_value_is_kept_as_it_came(value: object) -> None:
    """Its shape is judged with everything else that is wrong; nothing is put right on the way."""
    text = json.dumps({**GOOD, "outputs": [GOOD["outputs"][0] | {"value": value}]})

    [output] = AnnotationWriteRequest.model_validate_json(text).outputs

    assert json.dumps(output.value) == json.dumps(value)
    assert json.loads(output.model_dump_json(by_alias=True))["value"] == value


@pytest.mark.parametrize(
    "started_at",
    [
        "1970-01-01T00:00:00.000Z",
        "1970-01-01T08:00:00+08:00",
        "2027-01-04T09:00:00+08:00",
        "9999-12-31T23:59:59-14:00",
    ],
)
def test_a_beginning_from_1970_on_is_taken(started_at: str) -> None:
    sent = AnnotationWriteRequest.model_validate_json(json.dumps(GOOD | {"startedAt": started_at}))

    assert sent.started_at >= STARTED_AT_MIN == datetime(1970, 1, 1, tzinfo=UTC)


@pytest.mark.parametrize(
    ("change", "code"),
    [
        ({"startedAt": "1969-12-31T23:59:59.999Z"}, "greater_than_equal"),
        ({"startedAt": "0001-01-01T00:00:00+14:00"}, "greater_than_equal"),
        ({"startedAt": "2027-01-04T09:00:00"}, "timezone_aware"),
        ({"startedAt": "yesterday"}, "datetime_parsing"),
        ({"startedAt": None}, "datetime_type"),
        ({"leadTimeMs": "42000"}, "int_type"),
        ({"leadTimeMs": 1.5}, "int_type"),
        ({"leadTimeMs": True}, "int_type"),
        ({"revision": "7"}, "value_error"),
        ({"revision": "a" * 129}, "string_too_long"),
        ({"outputs": None}, "list_type"),
        ({"more": 1}, "extra_forbidden"),
        ({"outputs": [GOOD["outputs"][0] | {"bypassed": "false"}]}, "bool_type"),
        ({"outputs": [GOOD["outputs"][0] | {"bypassed": 0}]}, "bool_type"),
        ({"outputs": [GOOD["outputs"][0] | {"bypassReason": None}]}, "string_type"),
        ({"outputs": [GOOD["outputs"][0] | {"bypass_reason": ""}]}, "extra_forbidden"),
    ],
)
def test_what_is_not_of_the_form_is_refused(change: dict[str, Any], code: str) -> None:
    with pytest.raises(ValidationError) as refused:
        AnnotationWriteRequest.model_validate_json(json.dumps(GOOD | change))

    assert [error["type"] for error in refused.value.errors()] == [code]


@pytest.mark.parametrize("name", list(GOOD))
def test_every_field_has_to_be_there(name: str) -> None:
    kept = {key: value for key, value in GOOD.items() if key != name}

    with pytest.raises(ValidationError, match="Field required"):
        AnnotationWriteRequest.model_validate_json(json.dumps(kept))


@pytest.mark.parametrize("lead_time_ms", [None, -1, 10**30])
def test_a_time_that_cannot_be_right_is_no_reason_to_refuse(lead_time_ms: int | None) -> None:
    sent = AnnotationWriteRequest.model_validate_json(
        json.dumps(GOOD | {"leadTimeMs": lead_time_ms})
    )

    assert sent.lead_time_ms == lead_time_ms
