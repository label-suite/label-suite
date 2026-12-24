"""The mark that says which version of an answer a browser has seen (annotation-submission B5)."""

import uuid

import pytest

from app.modules.task.answer_revision import (
    REVISION_MAX_LENGTH,
    AnswerRevision,
    RevisionError,
    decode,
    encode,
)

SLOT, RECORD = uuid.UUID(int=0xA1), uuid.UUID(int=2**128 - 1)


@pytest.mark.parametrize(("record_id", "version"), [(None, 0), (RECORD, 1), (RECORD, 2**31 - 1)])
def test_a_revision_comes_back_as_it_was(record_id: uuid.UUID | None, version: int) -> None:
    written = encode(SLOT, record_id, version)

    assert decode(written) == AnswerRevision(SLOT, record_id, version)
    assert len(written) <= REVISION_MAX_LENGTH


def test_a_slot_without_a_record_always_has_the_same_one() -> None:
    """So a screen notices when the item it has unsaved work for belongs to another slot."""
    assert encode(SLOT, None, 0) == encode(SLOT, None, 0)
    assert encode(SLOT, None, 0) != encode(uuid.UUID(int=0xA2), None, 0)


def test_slot_record_and_version_each_make_another_one() -> None:
    written = {
        encode(SLOT, RECORD, 1),
        encode(SLOT, RECORD, 2),
        encode(SLOT, uuid.UUID(int=3), 1),
        encode(uuid.UUID(int=0xA2), RECORD, 1),
        encode(SLOT, None, 0),
    }

    assert len(written) == 5


GOOD = encode(SLOT, RECORD, 7)


@pytest.mark.parametrize(
    "written",
    [
        "",
        "7",
        "CANARY-revision",
        GOOD + " ",
        GOOD + "\n",
        " " + GOOD,
        GOOD.upper(),
        GOOD + ":1",
        GOOD.rsplit(":", 1)[0],
        GOOD.replace(":7", ":07"),
        GOOD.replace(":7", ":-7"),
        GOOD.replace(":7", ":\N{ARABIC-INDIC DIGIT SEVEN}"),
        GOOD.replace(":7", ":0"),
        GOOD.replace(":7", ":" + "9" * 40),
        encode(SLOT, None, 0).replace(":0", ":1"),
        "{" + str(SLOT) + "}:-:0",
    ],
)
def test_anything_else_is_refused_without_repeating_it(written: str) -> None:
    with pytest.raises(RevisionError) as refused:
        decode(written)

    assert str(refused.value) == "not a revision of an answer"
