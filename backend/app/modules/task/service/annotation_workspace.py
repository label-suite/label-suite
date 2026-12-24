"""The annotation workspace of one annotator: the frame, the left column and a question (04-02).

Every answer is one ``read_snapshot``, in which the task and the role are looked up again, so
nobody gets half an answer after losing the role. All of it is about the caller's own share of
the latest run; an item outside it is not found, or replaced by the first one in the frame, and
neither says why. Only a question has an answer with it, the caller's own (``own_answer``).
Which columns of an item can be told is decided by ``ItemTextReader`` alone.
Nothing here knows how many items a stage has, who else works on it or that a test set exists
(Hard Rule 6), and nothing records that an item was opened: the page also asks for the next one.
"""

import asyncio
import logging
import uuid
from collections.abc import Mapping
from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.authz import AccessGrant
from app.core.clock import Clock, utc_now
from app.core.db import get_db, read_snapshot
from app.core.errors import NotFoundError
from app.core.schemas import PaginatedResponse
from app.modules.task.answer_settings import published_rules
from app.modules.task.guideline_attachments import served_media_type
from app.modules.task.guideline_confirmation_rules import (
    AnnotatorGuideline,
    confirmation_required,
)
from app.modules.task.item_fields import item_fields
from app.modules.task.item_summary import ItemSummary
from app.modules.task.item_turns import ItemTurn
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG, OutputSettingsCatalog
from app.modules.task.output_types import OutputTypeCatalog, get_output_type_catalog
from app.modules.task.repository import (
    AnnotationTaskRepository,
    AnnotationTaskRow,
    AnnotationWorkspaceRepository,
    AnnotatorShareRepository,
    ShareItemRow,
)
from app.modules.task.schemas import (
    AnnotationWorkspaceAnswerRulesData,
    AnnotationWorkspaceCurrentItemData,
    AnnotationWorkspaceData,
    AnnotationWorkspaceItemContentData,
    AnnotationWorkspaceItemData,
    AnnotationWorkspaceOutputTypeData,
    AnnotationWorkspacePrefillData,
    AnnotationWorkspaceSettingData,
    GuidelineFileData,
    ItemFieldData,
    ItemTurnData,
    TaskDimensionKeys,
)
from app.modules.task.service.annotation_tasks import (
    STATUS_OF,
    find_granted_task,
    frozen_settings,
)
from app.modules.task.service.annotator_work import AnnotatorWorkReader, ShareKey
from app.modules.task.service.item_texts import (
    AnsweringContent,
    ItemTextReader,
    StoredPrefillError,
    prefills_of,
)
from app.modules.task.service.own_answer import OwnAnswer, answer_data, own_answer
from app.modules.task.work_states import RunType
from app.modules.task.workspace_settings import (
    WorkspaceCatalog,
    WorkspaceOutput,
    workspace_outputs,
)

__all__ = [
    "AnnotationWorkspaceService",
    "get_annotation_workspace_service",
    "get_output_settings_catalog",
]

_log = logging.getLogger(__name__)


def _as_id(value: str) -> uuid.UUID | None:
    """Return the ID a request names, or ``None`` when it is none."""
    try:
        return uuid.UUID(value)
    except ValueError:
        return None


def _turn(turn: ItemTurn) -> ItemTurnData:
    return ItemTurnData(
        text=turn.text, speaker=turn.speaker, number=turn.number, reply_to=turn.reply_to
    )


def _question(
    item_id: uuid.UUID, content: AnsweringContent, answer: OwnAnswer
) -> AnnotationWorkspaceItemContentData:
    """Turn what was read of an item into the response; it takes a while for a large one."""
    fields = item_fields(content.columns, content.values)
    return AnnotationWorkspaceItemContentData(
        dataset_item_id=item_id,
        fields=[
            ItemFieldData(
                name=each.name,
                role=each.role,
                format=each.format,
                text=each.text,
                turns=None if each.turns is None else [_turn(turn) for turn in each.turns],
            )
            for each in fields
        ],
        prefills=[
            AnnotationWorkspacePrefillData.model_validate(
                {
                    "output_type": each.output_type,
                    "value": {"shape": each.shape, "value": each.value},
                }
            )
            for each in prefills_of(content, fields)
        ],
        answer=answer_data(answer),
    )


def _files(guideline: AnnotatorGuideline) -> list[GuidelineFileData]:
    """Return the annotators' files, with nothing of how and where they are stored."""
    return [
        GuidelineFileData(
            index=index,
            file_name=str(asset["filename"]),
            media_type=served_media_type(str(asset["media_type"])),
        )
        for index, asset in enumerate(guideline.assets)
    ]


class AnnotationWorkspaceService:
    """Answers for one granted annotator; reads only.

    Args:
        db: The request's session; only read.
        catalog: The platform's output types and what each one declares.
        clock: The current time.
    """

    def __init__(
        self, db: AsyncSession, *, catalog: WorkspaceCatalog, clock: Clock = utc_now
    ) -> None:
        self._db = db
        self._catalog = catalog
        self._clock = clock
        self._tasks = AnnotationTaskRepository(db)
        self._shares = AnnotatorShareRepository(db)
        self._workspace = AnnotationWorkspaceRepository(db)
        self._work = AnnotatorWorkReader(db)
        self._texts = ItemTextReader(db)

    async def open(
        self, grant: AccessGrant, run_type: RunType, wanted: str | None, locale: str
    ) -> AnnotationWorkspaceData:
        """Return the frame and the item to open.

        Args:
            grant: The grant of an annotator.
            run_type: The stage; it may not have started.
            wanted: The item asked for, as it came; anything but an item of the caller's share
                counts as none.
            locale: The request's language, for the output types' names.

        Raises:
            NotFoundError: The task or the role cannot be seen any more.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        now = self._clock()
        items = submitted = 0
        guideline: AnnotatorGuideline | None = None
        current: AnnotationWorkspaceCurrentItemData | None = None
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if run_id is not None:
                share = ShareKey(row.membership_id, run_id)
                work = (await self._work.read([share], now=now))[share]
                items, submitted = work.item_count, work.by_status["submitted"]
                if items:
                    current = await self._current(share, wanted)
                    guideline = await self._workspace.annotator_guideline(
                        run_id, grant.principal.user_id
                    )
        return AnnotationWorkspaceData(
            task_name=row.name,
            output_types=self._output_types(row, locale),
            item_names=frozen_settings(row).item_names,
            item_count=items,
            submitted_count=submitted,
            guideline_text="" if guideline is None else guideline.text,
            current_item=current,
            guideline_id=None if guideline is None else guideline.version_id,
            guideline_files=[] if guideline is None else _files(guideline),
            guideline_confirmation_required=confirmation_required(guideline),
        )

    async def items(
        self, grant: AccessGrant, run_type: RunType, limit: int, offset: int, locale: str
    ) -> PaginatedResponse[AnnotationWorkspaceItemData]:
        """Return one page of the left column, in list order.

        Args:
            grant: The grant of an annotator.
            run_type: The stage; empty when it has not started.
            limit: The page size, at most 100.
            offset: How many of the caller's items to skip; past the end the page is empty.
            locale: The request's language, for the counts in a summary.

        Raises:
            NotFoundError: The task or the role cannot be seen any more.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        now = self._clock()
        total = 0
        rows: list[ShareItemRow] = []
        summaries: Mapping[uuid.UUID, ItemSummary] = {}
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if run_id is not None:
                share = ShareKey(row.membership_id, run_id)
                total = (await self._work.read([share], now=now))[share].item_count
                if offset < total:
                    rows = await self._shares.page(share, None, limit, offset)
                    summaries = await self._texts.queue_summaries(
                        frozen_settings(row), [each.item_id for each in rows], locale
                    )
        return PaginatedResponse[AnnotationWorkspaceItemData](
            items=[
                AnnotationWorkspaceItemData(
                    dataset_item_id=each.item_id,
                    # Not ``each.position``: that one is the place in everybody's list.
                    position=position,
                    status=STATUS_OF[each.state],
                    summary=summaries[each.item_id].text,
                    turn_count=summaries[each.item_id].turn_count,
                    speaker_count=summaries[each.item_id].speaker_count,
                )
                for position, each in enumerate(rows, start=offset + 1)
            ],
            total=total,
            limit=limit,
            offset=offset,
        )

    async def item(
        self, grant: AccessGrant, run_type: RunType, item_id: str
    ) -> AnnotationWorkspaceItemContentData:
        """Return one question of the caller's own share, whole, with the caller's own answer.

        Args:
            grant: The grant of an annotator.
            run_type: The stage the item belongs to.
            item_id: The item asked for, as it came.

        Raises:
            NotFoundError: The task or the role cannot be seen any more, or the item is not in
                the caller's share now; the two are never told apart.
            RuntimeError: The item's stored content is broken; the message names none of it.
            ValueError: The grant names no task or no acting role.
            Exception: Whatever a read raises, unchanged.
        """
        wanted = _as_id(item_id)
        async with read_snapshot(self._db):
            row = await find_granted_task(self._tasks, grant)
            run_id = row.run_id(run_type)
            if wanted is None or run_id is None:
                raise NotFoundError
            share = ShareKey(row.membership_id, run_id)
            slot_id = await self._shares.slot_of(share, wanted)
            if slot_id is None:
                raise NotFoundError
            answer = await own_answer(
                self._db, row.task_id, grant.principal.user_id, share, slot_id
            )
            config = frozen_settings(row)
            is_complete = workspace_outputs(config, self._catalog).problem is None
            content = await self._texts.answering(
                config,
                row.dataset_version_id,
                wanted,
                self._catalog.declarations() if is_complete else {},
                self._catalog.unplaced_spans(),
            )
        try:
            return await asyncio.to_thread(_question, wanted, content, answer)
        except StoredPrefillError:
            _log.error(
                "stored content differs from its import: task=%s datasetVersion=%s",
                row.task_id,
                row.dataset_version_id,
            )
            raise RuntimeError("stored content differs from its import") from None

    def _output_types(
        self, row: AnnotationTaskRow, locale: str
    ) -> list[AnnotationWorkspaceOutputTypeData]:
        """Return the output types with their settings, or none when any cannot be answered.

        What is missing goes to the log for the platform's administrators. The annotator only
        sees that there is nothing to answer.
        """
        found = workspace_outputs(frozen_settings(row), self._catalog)
        if found.problem is not None:
            _log.warning(
                "workspace settings incomplete: configVersion=%s outputType=%s reason=%s",
                row.config_version_id,
                found.problem.output_type,
                found.problem.reason,
            )
        return [self._output_type(each, locale) for each in found.outputs]

    def _output_type(
        self, output: WorkspaceOutput, locale: str
    ) -> AnnotationWorkspaceOutputTypeData:
        entry = output.entry
        named = self._catalog.types.option(entry.key, locale)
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
                published_rules(entry, self._catalog.types.answer_format(entry.key))
            ),
        )

    async def _current(
        self, share: ShareKey, wanted: str | None
    ) -> AnnotationWorkspaceCurrentItemData:
        """Return the wanted item with its place, or the first one of a share that has any."""
        item_id = None if wanted is None else _as_id(wanted)
        position = None if item_id is None else await self._shares.position_of(share, item_id)
        if item_id is None or position is None:
            item_id, position = await self._shares.first_item(share), 1
        return AnnotationWorkspaceCurrentItemData(dataset_item_id=item_id, position=position)


def get_output_settings_catalog() -> OutputSettingsCatalog:
    """FastAPI dependency: what the platform's output types declare."""
    return OUTPUT_SETTINGS_CATALOG


def get_annotation_workspace_service(
    db: Annotated[AsyncSession, Depends(get_db)],
    types: Annotated[OutputTypeCatalog, Depends(get_output_type_catalog)],
    settings: Annotated[OutputSettingsCatalog, Depends(get_output_settings_catalog)],
) -> AnnotationWorkspaceService:
    """FastAPI dependency: an ``AnnotationWorkspaceService`` over the request's session."""
    return AnnotationWorkspaceService(db, catalog=WorkspaceCatalog(types, settings))
