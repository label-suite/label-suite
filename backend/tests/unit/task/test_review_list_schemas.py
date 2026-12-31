"""The fields of a reviewer's list (spec review-unit-list; security-agent-rules S4).

A field added to a schema fails here, which is the moment to ask whether it tells whom a unit
belongs to, who reviewed it, how many have not submitted yet or the test set (Hard Rule 6).
"""

import typing

import pytest
from pydantic import BaseModel, ValidationError

from app.modules.task.schemas.review_list import (
    ReviewListContentData,
    ReviewListCountData,
    ReviewListDimensionData,
    ReviewListItemData,
    ReviewListItemUnitData,
    ReviewListResultData,
    ReviewListStatisticsData,
    ReviewListUnitData,
    ReviewTotalTimeData,
    ReviewUnitPageData,
)

FIELDS: dict[type[BaseModel], dict[str, bool]] = {
    ReviewUnitPageData: {
        "items": False,
        "total": False,
        "limit": False,
        "offset": False,
        "unitCount": False,
        "runId": True,
    },
    ReviewListUnitData: {
        "unitId": False,
        "datasetItemId": False,
        "sampleId": False,
        "summary": False,
        "annotator": False,
        "state": False,
        "action": False,
        "submittedAt": False,
        "lastAction": True,
        "lastActivityAt": True,
        "review": True,
    },
    ReviewListContentData: {
        "answersDeferred": False,
        "results": True,
        "statistics": True,
        "totalTime": True,
    },
    ReviewListResultData: {
        "outputType": False,
        "lines": True,
        "bypassed": False,
        "tone": True,
    },
    ReviewListStatisticsData: {
        "outputType": False,
        "presentation": False,
        "counts": False,
        "hasMore": False,
        "dimensions": False,
    },
    ReviewListCountData: {"name": False, "count": False},
    ReviewListDimensionData: {
        "name": True,
        "mean": False,
        "std": False,
        "lower": False,
        "upper": False,
    },
    ReviewTotalTimeData: {"state": False, "leadTimeMs": True},
    ReviewListItemData: {"datasetItemId": False, "statistics": False, "units": False},
    ReviewListItemUnitData: {"unitId": False, "results": False},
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


def test_a_page_says_of_the_rest_what_every_page_does() -> None:
    page = ReviewUnitPageData(items=[], total=41, limit=20, offset=20, unit_count=50, run_id=None)

    told = page.model_dump(by_alias=True)

    assert (told["hasMore"], told["totalPages"], told["nextOffset"]) == (True, 3, 40)
    assert (told["total"], told["unitCount"]) == (41, 50)


@pytest.mark.parametrize(
    ("state", "lead_time_ms"), [("measured", None), ("unknown", 45_000), ("nothing", None)]
)
def test_a_time_is_measured_exactly_when_it_has_one(state: str, lead_time_ms: int | None) -> None:
    with pytest.raises(ValidationError):
        ReviewTotalTimeData.model_validate({"state": state, "leadTimeMs": lead_time_ms})


def test_an_answer_that_is_left_for_later_has_no_part_of_it() -> None:
    """Not even an empty list, which would read as "nothing answered"."""
    told = {"answersDeferred": True, "results": [], "statistics": None, "totalTime": None}

    with pytest.raises(ValidationError):
        ReviewListContentData.model_validate(told)
    with pytest.raises(ValidationError):
        ReviewListContentData.model_validate(told | {"answersDeferred": False})
    assert ReviewListContentData.model_validate(told | {"results": None}).results is None
