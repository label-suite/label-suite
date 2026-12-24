"""How long the texts are that annotators mark (iaa-computing D5; clarification P3).

Spec ``iaa-measures`` 「長度照標記員看到的文字」. The lengths have to be those of the texts a
submission is checked with, so each case is compared with what that check reads.
"""

import json
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.celery_app import worker_session
from app.modules.task.answer_check import answered_item
from app.modules.task.item_fields import INDENTED_JSON_MAX_BYTES, item_fields
from app.modules.task.models import Task
from app.modules.task.service.iaa_text_lengths import IaaTextLengths
from app.modules.task.service.item_texts import ItemTextReader
from app.modules.task.task_settings_rules import StoredSettings
from tests.conftest import make_test_database_settings
from tests.support.frozen_settings import THREAD, settings_of
from tests.support.iaa import worker_app
from tests.support.iaa_answers import AnsweredRound, add_answered_round

pytestmark = pytest.mark.integration


async def _shown(
    db: AsyncSession, config: StoredSettings, made: AnsweredRound
) -> list[tuple[int, ...]]:
    """Return the lengths of the texts ``annotation_writes`` compares places with."""
    task = await db.get_one(Task, made.case.task_id)
    assert task.dataset_version_id is not None
    found = []
    for item in made.items:
        content = await ItemTextReader(db).answering(config, task.dataset_version_id, item, {})
        fields = item_fields(content.columns, content.values)
        shown = answered_item(fields, is_pair=bool(config.item_names))
        found.append(tuple(map(len, shown.texts)))
    await db.commit()
    return found


async def _both(
    db: AsyncSession,
    tmp_path: Path,
    records: bytes,
    roles: Mapping[str, Any],
    thread: Mapping[str, str | None] | None = None,
) -> tuple[list[tuple[int, ...]], list[tuple[int, ...]]]:
    """Return the lengths as measured and as shown, of every record but the last."""
    count = len(json.loads(records)) - 1
    made = await add_answered_round(db, [{} for _ in range(count)], records=records, roles=roles)
    config = settings_of(roles, order=list(roles), thread=thread)
    with worker_app(make_test_database_settings(tmp_path)) as app, worker_session(app) as session:
        measured = IaaTextLengths(session, config).of(made.items)
        assert not session.in_transaction()
    return [measured[item] for item in made.items], await _shown(db, config, made)


def _written(records: Sequence[Mapping[str, Any]]) -> bytes:
    return json.dumps([*records, records[-1]]).encode()


async def test_a_pair_has_two_lengths_in_the_order_of_its_columns(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    records = _written([{"left": "four", "right": "sixteen characters"[:16]}])

    measured, shown = await _both(
        account_db, tmp_path, records, {"left": "input", "right": "input"}
    )

    assert measured == shown == [(4, 16)]


async def test_an_emoji_is_one_character_and_a_number_keeps_its_spelling(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    records = b'[{"text": "a\\ud83d\\ude00b"}, {"text": 1.10}, {"text": "x"}]'

    measured, shown = await _both(account_db, tmp_path, records, {"text": "input"})

    assert measured == shown == [(3,), (4,)]


async def test_a_json_text_is_measured_as_it_is_indented_beside_a_reference(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    """The reference is no text to mark, but it is written together with the input."""
    records = b'[{"ref": {"n": [1, 2]}, "text": {"price": 1.10, "a": [true]}}, {"text": "x"}]'

    measured, shown = await _both(
        account_db, tmp_path, records, {"ref": "evidence", "text": "input"}
    )

    assert measured == shown == [(len('{\n  "price": 1.10,\n  "a": [\n    true\n  ]\n}'),)]


async def test_a_reference_too_long_to_indent_leaves_the_input_in_one_line(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    count = INDENTED_JSON_MAX_BYTES // 5 + 1
    long = b"[" + b",".join([b"1"] * count) + b"]"
    records = b'[{"text": {"a": 1}, "ref": ' + long + b'}, {"text": "x"}]'

    measured, shown = await _both(
        account_db, tmp_path, records, {"text": "input", "ref": "evidence"}
    )

    assert measured == shown == [(len('{"a":1}'),)]


async def test_a_value_that_is_missing_has_no_characters(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    records = b'[{"left": null, "right": "x"}, {"left": "a", "right": "b"}]'

    measured, shown = await _both(
        account_db, tmp_path, records, {"left": "input", "right": "input"}
    )

    assert measured == shown == [(0, 1)]


async def test_every_turn_of_a_dialogue_has_a_length_of_its_own(
    account_db: AsyncSession, tmp_path: Path
) -> None:
    """Nothing but the words of a turn counts, and a turn without any keeps its place."""
    records = _written(
        [
            {"talk": [{"text": "Hello", "speaker": "Ann"}, {"speaker": "Bob"}, {"text": "a😀"}]},
            {"talk": "no dialogue"},
            {"talk": [{"speaker": "Ann"}]},
        ]
    )

    measured, shown = await _both(account_db, tmp_path, records, {"talk": "input"}, THREAD)

    assert measured == shown == [(5, 0, 2), (11,), ()]
