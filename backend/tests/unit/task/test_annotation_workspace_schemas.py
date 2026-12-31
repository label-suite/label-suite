"""The fields of the annotation workspace's responses (spec annotation-workspace-access "外框只有
列出的欄位", "左欄的一列只有列出的欄位", "題目只有輸入與背景參考"; security-agent-rules S4).

An annotator can reach all of them. A field added to a schema fails here, which is the moment to
ask whether it tells the test set, an answer or somebody else's work (Hard Rule 6).
"""

import typing

import pytest

from app.core.schemas import ResponseModel
from app.modules.task.schemas import (
    AnnotationWorkspaceAnswerRulesData,
    AnnotationWorkspaceCurrentItemData,
    AnnotationWorkspaceData,
    AnnotationWorkspaceItemContentData,
    AnnotationWorkspaceItemData,
    AnnotationWorkspaceOutputTypeData,
    AnnotationWorkspacePrefillData,
    AnnotationWorkspaceSettingData,
    GuidelineConfirmationData,
    GuidelineFileData,
    ItemFieldData,
    ItemTurnData,
    TaskDimensionKeys,
)
from app.modules.task.schemas.annotation_prefills import (
    PrefillPartData,
    PrefillPositionData,
    PrefillScoreData,
    PrefillSpanData,
    PrefillTripleData,
    PrefillValue,
)

FIELDS: dict[type[ResponseModel], dict[str, bool]] = {
    AnnotationWorkspaceData: {
        "taskName": False,
        "outputTypes": False,
        "itemNames": False,
        "itemCount": False,
        "submittedCount": False,
        "guidelineText": False,
        "currentItem": True,
        "guidelineId": True,
        "guidelineFiles": False,
        "guidelineConfirmationRequired": False,
        "cycleNo": True,
        "roundNo": True,
    },
    GuidelineConfirmationData: {"guidelineConfirmationRequired": False},
    GuidelineFileData: {"index": False, "fileName": False, "mediaType": False},
    AnnotationWorkspaceOutputTypeData: {
        "key": False,
        "name": False,
        "group": False,
        "preview": False,
        "showsPreviewTitle": False,
        "rendersInput": False,
        "rendersEvidence": False,
        "entitySource": True,
        "allowsBypass": False,
        "fields": False,
        "settings": False,
        "answerRules": False,
    },
    AnnotationWorkspaceAnswerRulesData: {
        "maxPaths": True,
        "positionsRequired": False,
        "overlapSetting": True,
        "labelSetting": True,
        "lengthSetting": True,
        "selectionSetting": True,
    },
    AnnotationWorkspaceSettingData: {"key": False, "kind": False, "dimensionKeys": True},
    TaskDimensionKeys: {"name": False, "min": False, "max": False, "step": False},
    AnnotationWorkspaceCurrentItemData: {"datasetItemId": False, "position": False},
    AnnotationWorkspaceItemData: {
        "datasetItemId": False,
        "position": False,
        "status": False,
        "summary": True,
        "turnCount": True,
        "speakerCount": True,
    },
    AnnotationWorkspaceItemContentData: {
        "datasetItemId": False,
        "fields": False,
        "prefills": False,
        "answer": False,
        "cycleNo": False,
        "roundNo": True,
    },
    AnnotationWorkspacePrefillData: {"outputType": False, "value": False},
    PrefillPositionData: {"segment": True, "start": False, "end": False},
    PrefillSpanData: {
        "label": False,
        "text": True,
        "segment": True,
        "utterance": True,
        "start": True,
        "end": True,
    },
    PrefillPartData: {"text": False, "position": True, "utterance": True},
    PrefillTripleData: {
        "first": False,
        "relation": False,
        "second": False,
        "relationType": True,
    },
    PrefillScoreData: {"name": False, "value": False},
    **{
        each: {"shape": False, "value": False}
        for each in typing.get_args(typing.get_args(PrefillValue)[0])
    },
    ItemFieldData: {
        "name": False,
        "role": False,
        "format": False,
        "text": False,
        "turns": True,
    },
    ItemTurnData: {"text": False, "speaker": True, "number": False, "replyTo": True},
}
"""Every field and whether it can be null (api-contract.md)."""


def test_a_prefill_has_one_of_eight_shapes() -> None:
    assert len(typing.get_args(typing.get_args(PrefillValue)[0])) == 8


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
