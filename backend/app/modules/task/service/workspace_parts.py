"""The parts of a workspace's response both roles get in the same form (spec 04-02).

The output types with their settings, the fields of a question and the files of the instructions.
Whoever calls has decided that the caller may read them; nothing here reads the database, and
nothing here is about an answer, a review or a person.
"""

import logging
import uuid
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from app.modules.task.answer_settings import published_rules
from app.modules.task.guideline_attachments import served_media_type
from app.modules.task.item_fields import ItemField
from app.modules.task.item_turns import ItemTurn
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG, OutputSettingsCatalog
from app.modules.task.schemas import (
    AnnotationWorkspaceAnswerRulesData,
    AnnotationWorkspaceOutputTypeData,
    AnnotationWorkspaceSettingData,
    GuidelineFileData,
    ItemFieldData,
    ItemTurnData,
    TaskDimensionKeys,
)
from app.modules.task.task_settings_rules import StoredSettings
from app.modules.task.workspace_settings import (
    WorkspaceCatalog,
    WorkspaceOutput,
    workspace_outputs,
)

__all__ = [
    "field_data",
    "get_output_settings_catalog",
    "guideline_file_data",
    "output_type_data",
]

_log = logging.getLogger(__name__)


def _turn(turn: ItemTurn) -> ItemTurnData:
    return ItemTurnData(
        text=turn.text, speaker=turn.speaker, number=turn.number, reply_to=turn.reply_to
    )


def field_data(fields: Sequence[ItemField]) -> list[ItemFieldData]:
    """Return the fields of a question as the response has them."""
    return [
        ItemFieldData(
            name=each.name,
            role=each.role,
            format=each.format,
            text=each.text,
            turns=None if each.turns is None else [_turn(turn) for turn in each.turns],
        )
        for each in fields
    ]


def guideline_file_data(assets: Iterable[Mapping[str, Any]]) -> list[GuidelineFileData]:
    """Return the files of one group, with nothing of how and where they are stored."""
    return [
        GuidelineFileData(
            index=index,
            file_name=str(asset["filename"]),
            media_type=served_media_type(str(asset["media_type"])),
        )
        for index, asset in enumerate(assets)
    ]


def output_type_data(
    config: StoredSettings, config_version_id: uuid.UUID, catalog: WorkspaceCatalog, locale: str
) -> list[AnnotationWorkspaceOutputTypeData]:
    """Return the output types with their settings, or none when any cannot be answered.

    What is missing goes to the log for the platform's administrators. Whoever works on the task
    only sees that there is nothing to answer.

    Args:
        config: The settings frozen for the run's cycle.
        config_version_id: Their version, for the log.
        catalog: The platform's output types and what each one declares.
        locale: The request's language, for the names.
    """
    found = workspace_outputs(config, catalog)
    if found.problem is not None:
        _log.warning(
            "workspace settings incomplete: configVersion=%s outputType=%s reason=%s",
            config_version_id,
            found.problem.output_type,
            found.problem.reason,
        )
    return [_output_type(each, catalog, locale) for each in found.outputs]


def _output_type(
    output: WorkspaceOutput, catalog: WorkspaceCatalog, locale: str
) -> AnnotationWorkspaceOutputTypeData:
    entry = output.entry
    named = catalog.types.option(entry.key, locale)
    return AnnotationWorkspaceOutputTypeData(
        key=named.key,
        name=named.name,
        group=named.group,
        preview=entry.preview,
        shows_preview_title=entry.shows_preview_title,
        renders_input=entry.renders_input,
        renders_evidence=entry.renders_evidence,
        entity_source=None if entry.entity_source is None else entry.entity_source.output_type,
        allows_bypass=output.allows_bypass,
        fields=[
            AnnotationWorkspaceSettingData(
                key=field.key,
                kind=field.kind,
                dimension_keys=None
                if field.kind != "dimension"
                else TaskDimensionKeys(**field.constraints["dimensionKeys"]),
            )
            for field in entry.fields
        ],
        settings=dict(output.settings),
        answer_rules=AnnotationWorkspaceAnswerRulesData.model_validate(
            published_rules(entry, catalog.types.answer_format(entry.key))
        ),
    )


def get_output_settings_catalog() -> OutputSettingsCatalog:
    """FastAPI dependency: what the platform's output types declare."""
    return OUTPUT_SETTINGS_CATALOG
