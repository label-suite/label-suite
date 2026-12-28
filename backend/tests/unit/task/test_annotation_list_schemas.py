"""The fields of the annotation list's responses (spec annotation-list-access "標記員的回應只有
列出的欄位"; security-agent-rules S4).

An annotator can reach all of them. A field added to a schema fails here, which is the moment to
ask whether it tells the test set, an answer or somebody else's work (Hard Rule 6).
"""

import typing

import pytest

from app.core.schemas import ResponseModel
from app.modules.task.schemas import (
    AnnotationItemData,
    AnnotationTaskData,
    AnnotationTaskOptionData,
    AnnotationWorkStatsData,
)

OPTION = {
    "taskId": False,
    "taskName": False,
    "actingRole": False,
    "runType": False,
    "outputTypes": False,
    "workStats": True,
}

FIELDS: dict[type[ResponseModel], dict[str, bool]] = {
    AnnotationWorkStatsData: {
        "completionRate": False,
        "submittedToday": False,
        "averageMinutesPerItem": True,
        "allSubmitted": False,
    },
    AnnotationTaskOptionData: OPTION,
    AnnotationTaskData: {
        **OPTION,
        "cycleNo": True,
        "roundNo": True,
        "itemCount": True,
        "resumeDatasetItemId": True,
    },
    AnnotationItemData: {
        "datasetItemId": False,
        "sampleId": False,
        "status": False,
        "submittedAt": True,
        "summary": False,
        "lastAction": True,
        "lastActivityAt": True,
    },
}
"""Every field and whether it can be null (api-contract.md)."""


@pytest.mark.parametrize("model", FIELDS, ids=lambda model: model.__name__)
def test_the_response_has_the_listed_fields_and_no_other(model: type[ResponseModel]) -> None:
    found = {
        field.serialization_alias or field.alias or name: type(None)
        in typing.get_args(field.annotation)
        for name, field in model.model_fields.items()
    }

    assert found == FIELDS[model]
    assert not model.model_computed_fields
    assert all(field.is_required() for field in model.model_fields.values())
