"""The data the agreement is measured with is what annotators leave behind (iaa-computing D2).

``tests/support/iaa_volume.py`` writes it straight to the tables, so what it writes is checked
here on a small round: the answers pass the check of a submission and the numbers are right.
"""

from collections import Counter

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.task.answer_values import check_answer_payload, dimension_names
from app.modules.task.models import (
    AnnotationRecord,
    TaskAnnotationAssignment,
    TaskConfigVersion,
    TaskMembership,
    TaskRunItem,
    TaskTrialRound,
)
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from tests.support.iaa_volume import IaaVolume, add_iaa_volume

pytestmark = pytest.mark.integration

WITH_METRIC = [
    key for key in OUTPUT_TYPE_CATALOG.keys() if OUTPUT_TYPE_CATALOG.iaa_metric(key) is not None
]


@pytest.mark.parametrize("output_type", WITH_METRIC)
async def test_the_answers_are_such_as_can_be_submitted(
    account_db: AsyncSession, output_type: str
) -> None:
    volume = IaaVolume(output_type, items=12, per_item=3, annotators=5, marks=4, characters=200)

    written = await add_iaa_volume(account_db, volume)

    config = await account_db.scalar(
        select(TaskConfigVersion.config_payload).where(
            TaskConfigVersion.id == written.config_version_id
        )
    )
    assert config is not None
    records = list(
        await account_db.scalars(
            select(AnnotationRecord).where(AnnotationRecord.run_id == written.run_id)
        )
    )
    assert len(records) == 36
    assert {record.status for record in records} == {"submitted"}
    for record in records:
        assert not check_answer_payload(
            record.answer_payload,
            OUTPUT_TYPE_CATALOG,
            draft=False,
            bypass_reason_required=True,
            empty_lists_allowed=False,
            expected_dimensions=dimension_names(config),
            expected_outputs=(output_type,),
        )


async def test_the_round_has_the_asked_items_and_people(account_db: AsyncSession) -> None:
    volume = IaaVolume(
        "sequence_tagging", items=130, per_item=3, annotators=7, marks=4, characters=200
    )

    written = await add_iaa_volume(account_db, volume)

    trial_round = await account_db.get_one(TaskTrialRound, written.round_id)
    assert trial_round.completed_at is not None
    assert trial_round.iaa_computation_status == "pending"
    positions = await account_db.scalars(
        select(TaskRunItem.list_position)
        .where(TaskRunItem.task_run_id == written.run_id)
        .order_by(TaskRunItem.list_position)
    )
    assert list(positions) == list(range(1, 131))
    slot = TaskAnnotationAssignment
    held = (
        await account_db.execute(
            select(slot.dataset_item_id, TaskMembership.user_id)
            .join(TaskMembership, TaskMembership.id == slot.assignee_membership_id)
            .where(slot.task_run_id == written.run_id)
        )
    ).all()
    assert set(Counter(item for item, _ in held).values()) == {3}
    assert len(set(held)) == 390
    assert len({person for _, person in held}) == 7


async def test_spans_do_not_overlap_and_are_inside_the_text(account_db: AsyncSession) -> None:
    volume = IaaVolume(
        "sequence_tagging", items=12, per_item=3, annotators=3, marks=20, characters=100
    )

    written = await add_iaa_volume(account_db, volume)

    answers = await account_db.scalars(
        select(AnnotationRecord.answer_payload).where(AnnotationRecord.run_id == written.run_id)
    )
    for answer in answers:
        spans = answer["outputs"][0]["value"]["spans"]
        assert len(spans) == 20
        ends = [0, *(span["end"] for span in spans)]
        assert all(before <= span["start"] for before, span in zip(ends, spans, strict=False))
        assert ends[-1] <= 100


async def test_the_same_numbers_give_the_same_answers(account_db: AsyncSession) -> None:
    volume = IaaVolume(
        "relation_identification", items=5, per_item=2, annotators=4, marks=3, characters=90
    )

    found = []
    for _ in range(2):
        written = await add_iaa_volume(account_db, volume)
        rows = await account_db.execute(
            select(TaskRunItem.list_position, AnnotationRecord.answer_payload)
            .join(
                TaskAnnotationAssignment,
                TaskAnnotationAssignment.id == AnnotationRecord.assignment_id,
            )
            .join(
                TaskRunItem,
                (TaskRunItem.task_run_id == TaskAnnotationAssignment.task_run_id)
                & (TaskRunItem.dataset_item_id == TaskAnnotationAssignment.dataset_item_id),
            )
            .where(AnnotationRecord.run_id == written.run_id)
            .order_by(TaskRunItem.list_position, TaskAnnotationAssignment.slot_no)
        )
        found.append([tuple(row) for row in rows])

    assert found[0] == found[1]
    assert await account_db.scalar(select(func.count(AnnotationRecord.id))) == 20
