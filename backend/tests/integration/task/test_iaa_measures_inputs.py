"""Whose answers count, and when nothing can be computed (iaa-computing 4.3).

Spec ``iaa-measures`` 「只用標記員自己的原始作答逐回合計算」 and 「沒有定義時是無法計算並記下
原因」, from the stored answers to the stored result. Each case is compared with the round without
the difference, so that nothing but the difference can explain the numbers.
"""

from collections.abc import Iterator, Mapping, Sequence
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import Engine, event, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import LabelSuiteCelery, worker_session
from app.modules.dataset.models import DatasetItem
from app.modules.task.answer_diff import compare
from app.modules.task.models import AnnotationRecord, TaskAnnotationAssignment, TaskMembership
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from tests.conftest import make_test_database_settings
from tests.support.history import Person, add_event, add_person
from tests.support.iaa import RoundState, round_state, worker_app
from tests.support.iaa_answers import (
    AnsweredRound,
    Sent,
    add_answered_round,
    add_answers,
    computed,
    only,
    paths,
    scores,
    spans,
)

pytestmark = pytest.mark.integration

LABEL, ENTITY, RELATION = "single_label", "entity_recognition", "relation_identification"
SCORE = "single_dimension"


@pytest.fixture
def worker(tmp_path: Path, account_db: AsyncSession) -> Iterator[LabelSuiteCelery]:
    with worker_app(make_test_database_settings(tmp_path)) as app:
        yield app


def _labels(*items: Mapping[str, str | None]) -> list[dict[str, Sent]]:
    """Return an answer per name; ``None`` is "unable to determine"."""
    return [
        {
            name: Sent({LABEL: None if label is None else paths(label)})
            for name, label in item.items()
        }
        for item in items
    ]


THREE = _labels(
    {"a": "+", "b": "+", "c": "+"}, {"a": "-", "b": "-", "c": "+"}, {"a": "-", "b": "-"}
)
"""The example of 05-02-S209: 0.5625 with a spread of 0.57735026919."""


def _numbers(entry: Mapping[str, Any]) -> tuple[Any, ...]:
    return entry["value"], entry["std"], entry["annotator_count"], entry["item_count"]


async def _entry(
    worker: LabelSuiteCelery, db: AsyncSession, answers: Sequence[Mapping[str, Sent]], **more: Any
) -> dict[str, Any]:
    return only(await computed(worker, db, await add_answered_round(db, answers, **more)))


async def _leave(db: AsyncSession, made: AnsweredRound, name: str, status: str) -> None:
    await db.execute(
        update(TaskMembership)
        .where(TaskMembership.id == made.annotators[name].membership_id)
        .values(membership_status=status)
    )
    await db.commit()


async def test_corrections(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S111] Scenario: 審核員的修正值不進 IAA."""
    before = await _entry(worker, account_db, THREE)
    made = await add_answered_round(account_db, THREE)
    reviewer: Person = await add_person(account_db, made.case.task_id, "reviewer")
    slots = await account_db.scalars(
        TaskAnnotationAssignment.__table__.select()
        .with_only_columns(TaskAnnotationAssignment.id)
        .where(TaskAnnotationAssignment.task_run_id == made.case.run_id)
    )
    for slot in slots.all():
        await add_event(account_db, slot, reviewer, "modified", "corrected")

    assert only(await computed(worker, account_db, made)) == before


async def test_skipped(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S112] Scenario: 跳過視為缺值."""
    skipped = [*THREE[:2], *_labels({"a": "-", "b": "-", "c": None})]

    entry = await _entry(worker, account_db, skipped)

    assert _numbers(entry) == (0.5625, 0.57735026919, 3, 3)


async def test_disabled(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S113] Scenario: 停用成員的既有標記仍計入; his draft does not count."""
    draft = [*THREE[:2], {**THREE[2], "c": Sent({LABEL: paths("+")}, status="saved")}]
    made = await add_answered_round(account_db, draft)
    await _leave(account_db, made, "c", "disabled")

    entry = only(await computed(worker, account_db, made))

    assert _numbers(entry) == (0.5625, 0.57735026919, 3, 3)


async def test_one_round(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S114] Scenario: IAA 逐回合計算."""
    first = await add_answered_round(
        account_db,
        _labels({"a": "+", "b": "-"}, {"a": "-", "b": "+"}),
        records=[{"text": f"text {n}"} for n in range(4)],
    )
    stored = await computed(worker, account_db, first)
    items = list(
        await account_db.scalars(DatasetItem.__table__.select().with_only_columns(DatasetItem.id))
    )
    second = await add_answers(
        account_db,
        first.case.task_id,
        first.case.membership_id,
        first.annotators,
        [item for item in items if item not in first.items],
        _labels({"a": "+", "b": "+"}, {"a": "-", "b": "-"}),
        (LABEL,),
    )

    entry = only(await computed(worker, account_db, second))

    assert entry["value"] == 1
    assert only(stored)["value"] == -0.5
    assert (await round_state(account_db, first.case)).result == stored.result


async def test_excluded_work(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[03-03-S227] Scenario: 排除不計入完成率與統計, for the agreement."""
    out = Sent({LABEL: paths("+")}, excluded=True)
    items = [*THREE[:2], {**THREE[2], "c": out, "d": out}, {"d": out}]

    entry = await _entry(worker, account_db, items)

    assert _numbers(entry) == (0.5625, 0.57735026919, 3, 3)


async def test_degraded(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[04-02-S101] 降級者的答案照常納入計算: in the agreement and in the comparison.

    Without word boundaries to snap to, "a" ended inside the word that "b" marked whole. Both
    count, nothing is moved or marked, and the difference is the place itself.
    """
    inside, whole = spans((0, 4, "PER")), spans((0, 5, "PER"))
    item = {"a": Sent({ENTITY: inside}), "b": Sent({ENTITY: whole})}
    made = await add_answered_round(account_db, [item, item], outputs=(ENTITY,))

    entry = only(await computed(worker, account_db, made))

    assert (entry["value"], entry["annotator_count"], entry["item_count"]) == (0.0, 2, 2)
    stored = {}
    for name, sent in (("a", inside), ("b", whole)):
        payload = await account_db.scalar(
            select(AnnotationRecord.answer_payload)
            .where(AnnotationRecord.id == made.records[0, name])
            .execution_options(populate_existing=True)
        )
        assert payload is not None
        [stored[name]] = payload["outputs"]
        assert stored[name] == {
            "kind": ENTITY,
            "value": sent,
            "bypassed": False,
            "bypass_reason": "",
        }
    form = OUTPUT_TYPE_CATALOG.answer_format(ENTITY)
    assert compare(stored["a"], stored["a"], form).same
    assert [
        (each.before, each.after) for each in compare(stored["a"], stored["b"], form).items
    ] == [
        (inside["spans"][0], None),
        (None, whole["spans"][0]),
    ]


async def test_an_item_of_the_exception_pool_counts(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 進到最終例外池的項目照算.

    The pool has no table yet. What can be shown is that the computation asks for none: whoever
    adds the table cannot change a number without changing the statements below.
    """
    made = await add_answered_round(account_db, THREE)
    seen: list[str] = []
    with worker_session(worker) as session:
        engine = session.get_bind()
    assert isinstance(engine, Engine)

    def record(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        seen.append(statement)

    event.listen(engine, "before_cursor_execute", record)
    entry = only(await computed(worker, account_db, made))
    event.remove(engine, "before_cursor_execute", record)

    assert entry["value"] == 0.5625
    assert any("annotation_record" in statement for statement in seen)
    assert not [statement for statement in seen if "exception" in statement]


async def test_whoever_joined_again_is_not_compared_with_himself(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 移除後又加入的人只算一位."""
    entry = await _entry(
        worker, account_db, _labels({"a": "+"}, {"again": "-"}), rejoined={"again": "a"}
    )

    assert (entry["value"], entry["uncomputable_reason"]) == (None, "too_few_annotators")
    assert (entry["annotator_count"], entry["item_count"]) == (1, 2)


@pytest.mark.parametrize("earlier", ["+", None], ids=["with an answer", "skipped"])
async def test_the_earlier_of_two_answers_counts(
    worker: LabelSuiteCelery, account_db: AsyncSession, earlier: str | None
) -> None:
    """Scenario: 同一人同一筆有兩份時取較早的: as if the later one had never been sent."""
    rest = _labels({"b": "+"}, {"a": "-", "b": "-"}, {"a": "+", "b": "-"})
    first = _labels({"a": earlier})[0]
    later = {"again": Sent({LABEL: paths("-")}, minutes=5)}

    alone = await _entry(worker, account_db, [{**rest[0], **first}, *rest[1:]])
    both = await _entry(
        worker,
        account_db,
        [{**rest[0], **first, **later}, *rest[1:]],
        rejoined={"again": "a"},
    )

    assert _numbers(both) == _numbers(alone)
    assert both["value"] is not None


async def test_relations_are_missing_with_their_entities(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 整合模式略過實體時關係也是缺值."""
    place = {"text": "x", "start": 0, "end": 1}
    triple = {"subject": place, "relation": place, "object": place}
    given = Sent({ENTITY: spans((0, 1, "PER")), RELATION: {"triples": [triple]}})
    skipped = Sent({ENTITY: None, RELATION: None})
    whole = {name: given for name in "abc"}
    outputs = {"outputs": (ENTITY, RELATION)}

    found = await add_answered_round(account_db, [whole, whole, {**whole, "c": skipped}], **outputs)
    without = await add_answered_round(
        account_db, [whole, whole, {"a": given, "b": given}], **outputs
    )

    entries = _outputs(await computed(worker, account_db, found))
    assert [_numbers(entry) for entry in entries] == [
        _numbers(entry) for entry in _outputs(await computed(worker, account_db, without))
    ]
    assert [entry["value"] for entry in entries] == [1, 1]


def _outputs(state: RoundState) -> list[dict[str, Any]]:
    assert state.result is not None
    return state.result.outputs


# --- 無法計算 ---


@pytest.mark.parametrize("items", [5, 1])
async def test_too_few_annotators(
    worker: LabelSuiteCelery, account_db: AsyncSession, items: int
) -> None:
    """[05-02-S95] Scenario: 樣本不足時顯示無法計算, the reason."""
    entry = await _entry(worker, account_db, _labels(*[{"a": "+"}] * items))

    assert _reason(entry) == "too_few_annotators"
    assert (entry["annotator_count"], entry["item_count"]) == (1, items)


async def test_too_few_items(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S212] Scenario: 有效樣本不足兩筆時寫出原因, the reason."""
    entry = await _entry(worker, account_db, _labels({"a": "+", "b": "-"}, {"a": None}))

    assert _reason(entry) == "too_few_items"


async def test_nothing_shared(worker: LabelSuiteCelery, account_db: AsyncSession) -> None:
    """[05-02-S222] Scenario: 沒有重疊的標記時無法計算, the reason."""
    entry = await _entry(worker, account_db, _labels(*({name: "+"} for name in "abcabc")))

    assert _reason(entry) == "no_shared_items"
    assert (entry["annotator_count"], entry["item_count"]) == (3, 6)


def _reason(entry: Mapping[str, Any]) -> str:
    assert (entry["status"], entry["value"], entry["std"]) == ("uncomputable", None, None)
    reason: str = entry["uncomputable_reason"]
    return reason


async def test_the_same_answer_everywhere(
    worker: LabelSuiteCelery, account_db: AsyncSession
) -> None:
    """Scenario: 答案全都相同時無法計算; the round is computed all the same."""
    labels = await _entry(worker, account_db, _labels(*[dict.fromkeys("abc", "+")] * 3))
    equal = [{name: Sent({SCORE: scores(score=3)}) for name in "abc"}] * 3
    numbers = await _entry(worker, account_db, equal, outputs=(SCORE,))

    assert _reason(labels) == _reason(numbers) == "no_variation"
