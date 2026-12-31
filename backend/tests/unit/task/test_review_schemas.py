"""The fields of a reviewer's workspace (spec review-workspace-access; security-agent-rules S4).

A field added to a schema fails here, which is the moment to ask whether it tells whom a unit
belongs to, what another reviewer does, how often somebody submitted or the test set (Hard Rule 6).
What an annotator reads has a list of its own and knows none of these.
"""

import typing

import pytest
from pydantic import BaseModel, TypeAdapter

from app.modules.task.schemas.annotation_answers import AnswerMark
from app.modules.task.schemas.review_submission import (
    ReviewActionableData,
    ReviewedOutputRequest,
    ReviewNextUnitData,
    ReviewSubmissionData,
    ReviewSubmissionRequest,
)
from app.modules.task.schemas.review_workspace import (
    OwnReviewData,
    OwnReviewOutputData,
    ReviewAnnotatorData,
    ReviewConflictData,
    ReviewConflictStepData,
    ReviewCurrentUnitData,
    ReviewDecisionData,
    ReviewDecisionRequest,
    ReviewDraftData,
    ReviewDraftRequest,
    ReviewDraftSavedData,
    ReviewedAnswerData,
    ReviewedOutputData,
    ReviewFinalCardData,
    ReviewGuidelineGroupData,
    ReviewRemainingData,
    ReviewWorkspaceData,
    ReviewWorkspaceSampleData,
    ReviewWorkspaceUnitContentData,
    ReviewWorkspaceUnitData,
)

FIELDS: dict[type[BaseModel], dict[str, bool]] = {
    ReviewWorkspaceData: {
        "taskName": False,
        "outputTypes": False,
        "itemNames": False,
        "roundNo": True,
        "unitCount": False,
        "submittedCount": False,
        "guidelineId": True,
        "guidelineGroups": False,
        "current": True,
    },
    ReviewGuidelineGroupData: {"group": False, "text": False, "files": False},
    ReviewCurrentUnitData: {
        "unitId": True,
        "branch": True,
        "datasetItemId": False,
        "sampleId": False,
        "annotator": True,
        "position": True,
    },
    ReviewAnnotatorData: {"annotatorId": False, "name": True, "code": True},
    ReviewWorkspaceUnitData: {
        "unitId": False,
        "position": False,
        "annotator": False,
        "state": False,
        "blocked": False,
        "sample": False,
    },
    ReviewWorkspaceSampleData: {
        "datasetItemId": False,
        "sampleId": False,
        "unitCount": False,
        "summary": True,
        "turnCount": True,
        "speakerCount": True,
    },
    ReviewWorkspaceUnitContentData: {
        "unitId": False,
        "datasetItemId": False,
        "state": False,
        "branch": False,
        "fields": False,
        "answer": False,
        "entities": False,
        "draft": True,
        "reviewRevision": True,
        "review": True,
        "route": True,
        "ruledAs": True,
        "finalCard": True,
        "arbitration": True,
        "ruling": True,
    },
    OwnReviewData: {"outputs": False},
    OwnReviewOutputData: {
        "outputType": False,
        "decision": False,
        "reason": False,
        "value": True,
        "bypassed": False,
        "bypassReason": False,
    },
    ReviewFinalCardData: {
        "conflicts": False,
        "remaining": False,
        "results": False,
        "basis": False,
        "leftOut": False,
        "undecidableWith": False,
    },
    ReviewConflictData: {"outputType": False, "item": True, "steps": False},
    ReviewConflictStepData: {
        "role": False,
        "name": True,
        "deletedCode": True,
        "at": False,
        "decision": True,
        "isRuling": False,
    },
    ReviewRemainingData: {"count": False, "hasBlocked": False},
    ReviewSubmissionRequest: {
        "answerRevision": False,
        "reviewRevision": False,
        "startedAt": False,
        "leadTimeMs": True,
        "outputs": False,
    },
    ReviewedOutputRequest: {
        "outputType": False,
        "decision": True,
        "reason": False,
        "value": True,
        "bypassed": False,
        "bypassReason": False,
    },
    ReviewSubmissionData: {"state": False, "actionable": False},
    ReviewActionableData: {"count": False, "hasBlocked": False, "next": True},
    ReviewNextUnitData: {"unitId": False, "datasetItemId": False, "annotatorId": False},
    ReviewedAnswerData: {"revision": False, "outputs": False},
    ReviewedOutputData: {
        "outputType": False,
        "value": True,
        "bypassed": False,
        "bypassReason": False,
        "answerMark": True,
    },
    ReviewDraftData: {"revision": False, "decisions": False, "outdatedCount": False},
    ReviewDecisionData: {"outputType": False, "decision": False, "reason": False, "edited": False},
    ReviewDraftSavedData: {"revision": False},
    ReviewDraftRequest: {"revision": False, "decisions": False},
    ReviewDecisionRequest: {
        "outputType": False,
        "decision": False,
        "reason": False,
        "edited": False,
        "answerMark": False,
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
    assert not model.model_computed_fields
    assert all(field.is_required() for field in model.model_fields.values())


def test_the_empty_unit_is_in_the_frame_and_no_branch_of_a_unit() -> None:
    branch = ReviewWorkspaceUnitContentData.model_fields["branch"].annotation

    assert set(typing.get_args(branch)) == {
        "reviewable",
        "arbitration",
        "ruled",
        "own_dispute",
        "finalized",
        "off_roster",
        "annotated",
        "not_assigned",
    }


def test_an_entity_is_given_back_without_the_keys_it_does_not_have() -> None:
    adapter = TypeAdapter(AnswerMark)
    mark = {"text": "咖啡"}

    assert adapter.dump_python(adapter.validate_python(mark), by_alias=True) == mark
    assert set(adapter.json_schema()["properties"]) == {
        *("text", "label", "start", "end", "segment", "utterance")
    }
