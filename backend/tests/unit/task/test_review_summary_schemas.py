"""The fields of what a reviewer is told of a whole task (spec review-task-summary; S4).

A field added to a schema fails here, which is the moment to ask whether it tells whom a unit
belongs to, how much anybody did, who has not submitted yet or the test set (Hard Rule 6).
"""

import typing
import uuid
from typing import Any

import pytest
from pydantic import BaseModel, ValidationError

from app.modules.task.schemas.review_summary import (
    ReviewQuickEntryData,
    ReviewSummaryAgreementData,
    ReviewSummaryData,
    UnsubmittedItemData,
    UnsubmittedItemPageData,
)

FIELDS: dict[type[BaseModel], dict[str, bool]] = {
    ReviewSummaryData: {
        "runType": False,
        "cycleNo": True,
        "roundNo": True,
        "runId": True,
        "itemCount": False,
        "unitCount": False,
        "pendingCount": False,
        "disputedCount": False,
        "coverageRate": False,
        "isCompleted": False,
        "unsubmittedItemCount": False,
        "agreement": True,
    },
    ReviewSummaryAgreementData: {
        "kind": False,
        "value": True,
        "metCount": True,
        "thresholdCount": True,
    },
    UnsubmittedItemPageData: {
        "items": False,
        "total": False,
        "limit": False,
        "offset": False,
        "runId": True,
    },
    UnsubmittedItemData: {"datasetItemId": False, "sampleId": False},
    ReviewQuickEntryData: {"reviewerId": False, "actionable": False},
}
"""Each field by the name it is sent under, and whether it may be null."""

NOTHING: dict[str, Any] = {
    "runType": "dry_run",
    "cycleNo": 2,
    "roundNo": 1,
    "runId": None,
    "itemCount": 0,
    "unitCount": 0,
    "pendingCount": 0,
    "disputedCount": 0,
    "coverageRate": 0,
    "isCompleted": False,
    "unsubmittedItemCount": 0,
    "agreement": None,
}


@pytest.mark.parametrize("model", FIELDS, ids=lambda model: model.__name__)
def test_a_schema_has_exactly_these_fields(model: type[BaseModel]) -> None:
    found = {
        field.serialization_alias or field.alias or name: type(None)
        in typing.get_args(field.annotation)
        for name, field in model.model_fields.items()
    }

    assert found == FIELDS[model]
    assert all(field.is_required() for field in model.model_fields.values())


@pytest.mark.parametrize(
    ("kind", "value", "counts"),
    [("value", 0.81, (None, None)), ("passed", None, (0, 2)), ("unavailable", None, (None, None))],
)
def test_an_agreement_has_the_numbers_of_its_kind_and_no_others(
    kind: str, value: float | None, counts: tuple[int | None, int | None]
) -> None:
    met, thresholds = counts
    right = {"kind": kind, "value": value, "metCount": met, "thresholdCount": thresholds}
    wrong = [
        right | {"value": 0.5 if value is None else None},
        right | {"metCount": 1 if met is None else None},
        right | {"thresholdCount": 1 if thresholds is None else None},
    ]

    assert ReviewSummaryAgreementData.model_validate(right).kind == kind
    for each in wrong:
        with pytest.raises(ValidationError):
            ReviewSummaryAgreementData.model_validate(each)


@pytest.mark.parametrize(
    "number",
    [
        *({name: 1} for name in ("itemCount", "unitCount", "pendingCount", "disputedCount")),
        {"unsubmittedItemCount": 1},
        {"coverageRate": 100},
        {"isCompleted": True},
    ],
    ids=str,
)
def test_without_a_run_every_number_is_zero(number: dict[str, Any]) -> None:
    assert ReviewSummaryData.model_validate(NOTHING).run_id is None
    with pytest.raises(ValidationError):
        ReviewSummaryData.model_validate(NOTHING | number)
    with_a_run = NOTHING | number | {"runId": uuid.uuid4()}
    assert ReviewSummaryData.model_validate(with_a_run).run_id is not None
