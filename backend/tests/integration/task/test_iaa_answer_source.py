"""Whose answer to an item counts (iaa-computing D4; design §共同規則).

Spec ``iaa-measures`` 「只用標記員自己的原始作答逐回合計算」: one account is one annotator, the
earlier of two answers is chosen first and only then judged.
"""

import uuid
from collections.abc import Iterator, Sequence
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.celery_app import worker_session
from app.modules.task.models import AnnotationRecord
from app.modules.task.service.iaa_answer_source import RoundAnswers
from tests.conftest import make_test_database_settings
from tests.support.iaa import worker_app
from tests.support.iaa_answers import AnsweredRound, Sent, add_answered_round, paths
from tests.support.iaa_volume import IaaVolume, add_iaa_volume

pytestmark = pytest.mark.integration

LABEL = "single_label"
VERSION = uuid.UUID(int=7)
POSITIVE, NEGATIVE = Sent({LABEL: paths("positive")}), Sent({LABEL: paths("negative")})
UNSURE = Sent({LABEL: None})


@pytest.fixture
def db(tmp_path: Path, account_db: AsyncSession) -> Iterator[Session]:
    with (
        worker_app(make_test_database_settings(tmp_path)) as app,
        worker_session(app) as session,
    ):
        yield session


def _source(db: Session, run_id: uuid.UUID, output_key: str = LABEL) -> RoundAnswers:
    return RoundAnswers(
        db,
        run_id,
        output_key=output_key,
        config_version_id=VERSION,
        algorithm_version="made-up/1",
    )


def _read(source: RoundAnswers) -> dict[uuid.UUID, dict[int, Any]]:
    return {item: dict(answers) for page in source.pages() for item, answers in page.answers}


def _labels(found: dict[uuid.UUID, dict[int, Any]], made: AnsweredRound) -> list[list[str]]:
    """Return the labels given to each item, by name: who gets which number is no matter."""
    return [
        sorted(value["paths"][0][0] for value in found.get(item, {}).values())
        for item in made.items
    ]


async def test_each_account_has_one_number_and_the_counts_are_of_valid_answers(
    account_db: AsyncSession, db: Session
) -> None:
    made = await add_answered_round(
        account_db,
        [
            {"a": POSITIVE, "b": NEGATIVE},
            {"a": NEGATIVE, "b": UNSURE, "c": UNSURE},
            {"c": UNSURE},
        ],
    )

    source = _source(db, made.case.run_id)
    found = _read(source)

    assert _labels(found, made) == [["negative", "positive"], ["negative"], []]
    assert found[made.items[0]].keys() > found[made.items[1]].keys()
    # The third annotator and the third item have no valid answer at all.
    assert (source.annotator_count, source.item_count, source.shared_items) == (2, 2, 1)


async def test_whoever_joined_again_is_one_annotator(account_db: AsyncSession, db: Session) -> None:
    """Scenario: 移除後又加入的人只算一位."""
    made = await add_answered_round(
        account_db, [{"a": POSITIVE}, {"again": NEGATIVE}], rejoined={"again": "a"}
    )

    source = _source(db, made.case.run_id)
    _read(source)

    assert made.annotators["a"].membership_id != made.annotators["again"].membership_id
    assert (source.annotator_count, source.item_count, source.shared_items) == (1, 2, 0)


@pytest.mark.parametrize(
    ("earlier", "expected"), [(POSITIVE, [["positive"]]), (UNSURE, [[]])], ids=["valid", "unsure"]
)
async def test_the_earlier_of_two_answers_is_chosen_before_it_is_judged(
    account_db: AsyncSession, db: Session, earlier: Sent, expected: list[list[str]]
) -> None:
    """Scenario: 同一人同一筆有兩份時取較早的."""
    later = Sent({LABEL: paths("negative")}, minutes=5)
    made = await add_answered_round(
        account_db, [{"a": earlier, "again": later}], rejoined={"again": "a"}
    )

    source = _source(db, made.case.run_id)

    assert _labels(_read(source), made) == expected
    assert source.shared_items == 0


async def test_at_the_same_time_the_smaller_identifier_is_chosen(
    account_db: AsyncSession, db: Session
) -> None:
    small, large = sorted((uuid.uuid4(), uuid.uuid4()))
    made = await add_answered_round(
        account_db,
        [
            {
                "a": Sent({LABEL: paths("negative")}, record_id=large),
                "again": Sent({LABEL: paths("positive")}, record_id=small),
            }
        ],
        rejoined={"again": "a"},
    )

    assert _labels(_read(_source(db, made.case.run_id)), made) == [["positive"]]


async def test_a_relation_that_follows_a_skipped_output_is_missing_too(
    account_db: AsyncSession, db: Session
) -> None:
    """Scenario: 整合模式略過實體時關係也是缺值: a submission stores both as skipped."""
    outputs = ("entity_recognition", "relation_identification")
    made = await add_answered_round(
        account_db, [{"a": Sent(dict.fromkeys(outputs))}], outputs=outputs
    )

    for output in outputs:
        source = _source(db, made.case.run_id, output)
        assert _read(source) == {}
        assert source.annotator_count == 0


async def _digest(db: Session, run_id: uuid.UUID, **other: Any) -> str:
    asked = {
        "output_key": LABEL,
        "config_version_id": VERSION,
        "algorithm_version": "made-up/1",
        **other,
    }
    source = RoundAnswers(db, run_id, **asked)
    for _ in source.pages():
        pass
    return source.digest()


async def test_the_digest_follows_what_was_read_and_holds_none_of_it(
    account_db: AsyncSession, db: Session
) -> None:
    made = await add_answered_round(
        account_db, [{"a": POSITIVE, "b": NEGATIVE}, {"a": NEGATIVE, "b": NEGATIVE}]
    )
    run_id = made.case.run_id

    first = await _digest(db, run_id)
    assert await _digest(db, run_id) == first
    assert len(first) == 64
    assert int(first, 16) >= 0
    others: Sequence[dict[str, Any]] = (
        {"output_key": "multi_label"},
        {"config_version_id": uuid.UUID(int=8)},
        {"algorithm_version": "made-up/2"},
    )
    assert len({first, *[await _digest(db, run_id, **other) for other in others]}) == 4

    await account_db.execute(
        update(AnnotationRecord)
        .where(AnnotationRecord.id == made.records[1, "b"])
        .values(version=2, answer_payload={"outputs": []})
    )
    await account_db.commit()

    assert await _digest(db, run_id) != first


async def test_the_answers_to_an_item_are_decoded_only_when_it_is_its_turn(
    account_db: AsyncSession, db: Session
) -> None:
    """A page of decoded answers of 50 annotators takes hundreds of megabytes."""
    made = await add_answered_round(account_db, [{"a": POSITIVE}, {"a": NEGATIVE}])
    await account_db.execute(
        update(AnnotationRecord)
        .where(AnnotationRecord.id == made.records[1, "a"])
        .values(answer_payload={"outputs": "nothing that could be read"})
    )
    await account_db.commit()

    (page,) = _source(db, made.case.run_id).pages()

    assert page.item_ids == tuple(made.items)
    item, answers = next(page.answers)
    assert (item, list(answers.values())) == (made.items[0], [paths("positive")])
    with pytest.raises(TypeError):
        next(page.answers)


async def test_no_transaction_is_open_while_a_page_is_computed(
    account_db: AsyncSession, db: Session
) -> None:
    written = await add_iaa_volume(
        account_db, IaaVolume(LABEL, items=130, per_item=2, annotators=2)
    )
    source = _source(db, written.run_id)

    open_ = [db.in_transaction() for page in source.pages() for _ in page.answers]

    assert open_ == [False] * 130
    assert source.item_count == source.shared_items == 130
