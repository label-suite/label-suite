"""The keyed digests of a dataset, and that none of them lets anyone try out an answer.

Spec ``dataset-protected-content`` "摘要推不出答案"; system-design §摘要的密鑰. The same content
under another key or another salt gives another digest, and the four uses never share one.
"""

import dataclasses
import hashlib
import hmac
import json
import uuid

import pytest
from pydantic import SecretStr

from app.modules.dataset.classification import ItemParts
from app.modules.dataset.digests import (
    BatchFacts,
    ContentDigester,
    new_salt,
    request_digest,
    source_digest,
    version_digest,
)

KEY = SecretStr("k" * 48)
OTHER_KEY = SecretStr("j" * 48)
SALT, OTHER_SALT = "a" * 64, "b" * 64
ANSWERS = ("positive", "negative", "neutral")


def _file(answer: str) -> bytes:
    return json.dumps([{"text": "public", "label": answer}]).encode()


def _parts(label: str = "positive", /, **changes: object) -> ItemParts:
    fields: dict[str, object] = {
        "row_no": 1,
        "public": '{"text":"public"}',
        "split": "test",
        "answer": json.dumps({"label": label}),
        "other": None,
        "missing_answer": False,
    }
    return ItemParts(**{**fields, **changes})  # type: ignore[arg-type]


def _content(key: SecretStr, *rows: ItemParts) -> dict[str, str]:
    digester = ContentDigester(key)
    for row in rows:
        digester.add(row)
    return digester.digests()


def _batch(answer: str = "positive", key: SecretStr = KEY, salt: str = SALT) -> BatchFacts:
    return BatchFacts(
        source_ordinal=1,
        source_digest=source_digest(key, salt, hashlib.sha256(_file(answer)).hexdigest()),
        record_path="$",
        preprocessing_version="dataset-reader/1",
        item_count=1,
        classification_manifest={"manifest_version": 1, "public": ["text"], "answer": ["label"]},
        content_digests=_content(key, _parts(answer)),
    )


def test_every_digest_is_64_hex_digits_and_repeatable() -> None:
    def everything() -> list[str]:
        return [
            source_digest(KEY, SALT, "0" * 64),
            version_digest(KEY, SALT, [_batch()]),
            *_content(KEY, _parts()).values(),
            request_digest(KEY, uuid.UUID(int=1), "key", {"a": 1}),
        ]

    assert everything() == everything()
    assert all(len(value) == 64 and int(value, 16) >= 0 for value in everything())
    assert len(set(everything())) == len(everything())


def test_a_salt_is_random_and_as_long_as_the_digest() -> None:
    salts = {new_salt() for _ in range(100)}

    assert len(salts) == 100
    assert {len(bytes.fromhex(salt)) for salt in salts} == {32}


def test_the_public_facts_do_not_give_the_answer_away() -> None:
    """[05-03-S16] Scenario: 答案摘要不得反推."""
    version = version_digest(KEY, SALT, [_batch("positive")])
    source = _batch("positive").source_digest

    guesses = {
        value
        for answer in ANSWERS
        for key in (SecretStr(""), SecretStr("dataset"), OTHER_KEY)
        for salt in (SALT, "", OTHER_SALT)
        for batch in [_batch(answer, key, salt)]
        for value in (batch.source_digest, version_digest(key, salt, [batch]))
    }

    assert not guesses & {version, source}


def test_a_plain_sha256_of_a_guess_matches_nothing() -> None:
    """[05-03-S63] Scenario: 來源摘要碼試不出答案."""
    batch = _batch("positive")
    stored = {
        batch.source_digest,
        version_digest(KEY, SALT, [batch]),
        *batch.content_digests.values(),
    }

    plain = {hashlib.sha256(_file(answer)).hexdigest() for answer in ANSWERS}
    keyless = {hmac.new(b"", _file(answer), "sha256").hexdigest() for answer in ANSWERS}

    assert not (plain | keyless) & stored


def test_another_key_or_another_salt_gives_another_digest() -> None:
    file_hash = "0" * 64
    batches = [_batch()]

    assert (
        len({source_digest(k, s, file_hash) for k in (KEY, OTHER_KEY) for s in (SALT, OTHER_SALT)})
        == 4
    )
    assert (
        len({version_digest(k, s, batches) for k in (KEY, OTHER_KEY) for s in (SALT, OTHER_SALT)})
        == 4
    )
    assert not set(_content(KEY, _parts()).values()) & set(_content(OTHER_KEY, _parts()).values())


def test_a_request_digest_depends_on_the_account_and_the_replay_key() -> None:
    account, other = uuid.UUID(int=1), uuid.UUID(int=2)
    content = {"payload": {"name": "x"}, "files": ["a"]}

    digests = {
        request_digest(KEY, account, "one", content),
        request_digest(KEY, other, "one", content),
        request_digest(KEY, account, "two", content),
        request_digest(OTHER_KEY, account, "one", content),
        request_digest(KEY, account, "one", {**content, "files": ["b"]}),
    }

    assert len(digests) == 5


def test_the_same_input_under_two_uses_never_agrees() -> None:
    text = '{"a":1}'
    row = _parts(public=text, split=None, answer=text, other=text)

    digests = _content(KEY, row)

    assert set(digests) == {"public", "protected", "other"}
    assert len(set(digests.values())) == 3


@pytest.mark.parametrize(
    ("part", "changed"),
    [
        ("public", {"public": '{"text":"changed"}'}),
        ("protected", {"answer": '{"label":"changed"}'}),
        ("protected", {"answer": None}),
        ("protected", {"split": "train"}),
        ("protected", {"split": None}),
        ("other", {"other": '{"name":"x"}'}),
    ],
)
def test_a_change_shows_in_its_own_content_digest_only(
    part: str, changed: dict[str, object]
) -> None:
    before = _content(KEY, _parts(), _parts(row_no=2))
    after = _content(KEY, _parts(), _parts(row_no=2, **changed))

    assert {name for name in before if before[name] != after[name]} == {part}


def test_values_cannot_move_between_rows_or_fields_unnoticed() -> None:
    one = _content(KEY, _parts(public="ab"), _parts(row_no=2, public="c"))
    two = _content(KEY, _parts(public="a"), _parts(row_no=2, public="bc"))
    swapped = _content(KEY, _parts(row_no=2, public="ab"), _parts(row_no=1, public="c"))
    missing = _content(KEY, _parts(split=None, answer="test"))
    written = _content(KEY, _parts(split="test", answer=None))

    assert len({one["public"], two["public"], swapped["public"]}) == 3
    assert missing["protected"] != written["protected"]


@pytest.mark.parametrize(
    "changes",
    [
        {"source_ordinal": 2},
        {"source_digest": "0" * 64},
        {"record_path": "/data"},
        {"preprocessing_version": "dataset-reader/2"},
        {"item_count": 2},
        {"classification_manifest": {"manifest_version": 1, "public": ["text", "label"]}},
        {"content_digests": {"public": "0"}},
    ],
    ids=lambda changes: next(iter(changes)),
)
def test_the_version_digest_covers_everything_about_a_batch(changes: dict[str, object]) -> None:
    batch = _batch()
    changed = dataclasses.replace(batch, **changes)  # type: ignore[arg-type]

    assert version_digest(KEY, SALT, [changed]) != version_digest(KEY, SALT, [batch])


def test_the_version_digest_covers_the_batches_and_their_order() -> None:
    first, second = _batch("positive"), _batch("negative")

    digests = {
        version_digest(KEY, SALT, batches)
        for batches in ([], [first], [first, second], [second, first], [first, first])
    }

    assert len(digests) == 5


def test_key_and_salt_stay_out_of_every_repr() -> None:
    digester = ContentDigester(SecretStr("CANARY" * 8))

    assert "CANARY" not in repr(digester) + repr(vars(digester))
