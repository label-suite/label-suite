"""Classifying the columns, checking the review, and splitting a record into its four parts.

Spec ``dataset-ingestion`` "分類要恰好涵蓋每個檔案的欄位", "每個檔案一份個資審查", "欄位依分類
存到四個位置" and "公開的部分恰好是可公開的欄位". Every problem is a position and a code; a
column name or a value never leaves through one. All content is made up.
"""

import ast
import io
import json
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest

from app.modules.dataset import classification as module
from app.modules.dataset.classification import (
    ColumnNeeds,
    DatasetProblem,
    FileClassification,
    FileReview,
    ItemParts,
    RecordSplitter,
    check_columns,
    check_evidence,
    check_file,
)
from app.modules.dataset.record_reader import SourceRecord, iter_records

SPLIT_FILE = FileClassification(
    public=("text", "id"), answer=("label",), split=("split",), other=("member_name",)
)
REVIEW = FileReview("sensitive_fields_protected", "The name column is protected.")
NO_NEEDS = ColumnNeeds()
COLUMNS = ("id", "text", "label", "split", "member_name")


def _found(problems: list[DatasetProblem]) -> list[tuple[tuple[str | int, ...], str]]:
    return [(problem.path, problem.code) for problem in problems]


def _parts(
    classification: FileClassification, content: str, needs: ColumnNeeds = NO_NEEDS
) -> list[ItemParts | DatasetProblem]:
    splitter = RecordSplitter(classification, needs, file_no=0)
    records = iter_records(io.BytesIO(content.encode()), [])
    return [splitter.split(record) for record in records if isinstance(record, SourceRecord)]


def _one(classification: FileClassification, record: dict[str, Any]) -> ItemParts:
    [parts] = _parts(classification, json.dumps([record]))
    assert isinstance(parts, ItemParts)
    return parts


# --- the declared classification -------------------------------------------------------


def test_a_complete_classification_and_review_have_no_problem() -> None:
    assert check_file(SPLIT_FILE, REVIEW, file_no=0) == []
    assert check_columns(SPLIT_FILE, COLUMNS, NO_NEEDS, file_no=0) == []


def test_several_unclassified_columns_are_one_problem() -> None:
    """Scenario: 分類不完整或互相矛盾 (a column is left out)."""
    problems = check_columns(SPLIT_FILE, (*COLUMNS, "CANARY-1", "CANARY-2"), NO_NEEDS, file_no=1)

    assert _found(problems) == [(("files", 1, "classification"), "unclassified_column")]
    assert "CANARY" not in repr(problems)


def test_a_classified_column_the_file_lacks() -> None:
    """Scenario: 分類不完整或互相矛盾 (a column that does not exist)."""
    declared = replace(SPLIT_FILE, other=("member_name", "CANARY-COL"))

    problems = check_columns(declared, COLUMNS, NO_NEEDS, file_no=0)

    assert _found(problems) == [(("files", 0, "classification", "other", 1), "not_a_column")]


@pytest.mark.parametrize(
    ("declared", "place"),
    [
        (replace(SPLIT_FILE, answer=("label", "text")), ("answer", 1)),
        (replace(SPLIT_FILE, public=("text", "id", "text")), ("public", 2)),
    ],
    ids=["two-kinds", "twice-in-one"],
)
def test_a_column_named_twice(declared: FileClassification, place: tuple[str, int]) -> None:
    """Scenario: 分類不完整或互相矛盾 (the same column twice)."""
    assert _found(check_file(declared, REVIEW, file_no=0)) == [
        (("files", 0, "classification", *place), "duplicate")
    ]


def test_only_one_column_may_be_the_split() -> None:
    """Scenario: 分類不完整或互相矛盾 (two split columns)."""
    declared = replace(SPLIT_FILE, split=("split", "fold"))

    assert _found(check_file(declared, REVIEW, file_no=2)) == [
        (("files", 2, "classification", "split"), "several_split_columns")
    ]


def test_columns_the_task_uses_must_be_public() -> None:
    """Scenario: 有用途的欄位標成受保護."""
    needs = ColumnNeeds(
        public={
            "role_not_public": frozenset({"text", "label"}),
            "list_title_not_public": frozenset({"member_name"}),
            "thread_field_not_public": frozenset({"split"}),
        }
    )

    problems = check_columns(SPLIT_FILE, COLUMNS, needs, file_no=1)

    assert _found(problems) == [
        (("files", 1, "classification", "answer", 0), "role_not_public"),
        (("files", 1, "classification", "split", 0), "thread_field_not_public"),
        (("files", 1, "classification", "other", 0), "list_title_not_public"),
    ]
    assert not any(name in repr((problems, needs, SPLIT_FILE)) for name in ("label", "member_name"))


# --- the review ------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("review", "place", "code"),
    [
        (FileReview("no_sensitive_content", " \t　﻿\n"), "basis", "blank"),
        (FileReview("no_sensitive_content", ""), "basis", "blank"),
        (FileReview("no_sensitive_content", "據" * 501), "basis", "too_long"),
        (FileReview("no_sensitive_content", "CANARY\x00"), "basis", "invalid_characters"),
    ],
    ids=["only-white-space", "empty", "501-characters", "nul"],
)
def test_an_incomplete_review(review: FileReview, place: str, code: str) -> None:
    """Scenario: 審查不完整或矛盾 (the reasons)."""
    problems = check_file(SPLIT_FILE, review, file_no=1)

    assert _found(problems) == [(("files", 1, "review", place), code)]
    assert "CANARY" not in repr((problems, review))


@pytest.mark.parametrize("basis", ["據" * 500, " " + "😀" * 500 + "\n"])
def test_five_hundred_characters_are_accepted(basis: str) -> None:
    assert check_file(SPLIT_FILE, FileReview("no_sensitive_content", basis), file_no=0) == []


def test_a_review_that_contradicts_the_classification() -> None:
    """Scenario: 審查不完整或矛盾 (it says columns are protected, and none is)."""
    for declared in (FileClassification(public=("text",)), FileClassification()):
        assert _found(check_file(declared, REVIEW, file_no=0)) == [
            (("files", 0, "review", "outcome"), "review_contradicts_classification")
        ]


@pytest.mark.parametrize(
    ("indexes", "count", "expected"),
    [
        ((0, None, 1), 2, []),
        ((None,), 0, []),
        ((1,), 1, [("files", 0, "review", "evidenceIndex"), ("evidence", 0)]),
        ((-1,), 1, [("files", 0, "review", "evidenceIndex"), ("evidence", 0)]),
        ((0, 0), 1, [("files", 1, "review", "evidenceIndex")]),
        ((0, None), 2, [("evidence", 1)]),
    ],
    ids=["matched", "none", "past-the-end", "negative", "shared", "left-over"],
)
def test_each_evidence_file_belongs_to_one_review(
    indexes: tuple[int | None, ...], count: int, expected: list[tuple[str | int, ...]]
) -> None:
    """Scenario: 審查不完整或矛盾 (the supporting documents)."""
    problems = check_evidence(indexes, count)

    assert _found(problems) == [(path, "evidence_mismatch") for path in expected]


# --- splitting a record ----------------------------------------------------------------


def test_each_kind_goes_to_its_own_place() -> None:
    """[05-03-S49] Scenario: 四個選項各自存到對的位置."""
    parts = _one(
        SPLIT_FILE,
        {"text": "t", "label": "pos", "split": "test", "member_name": "m", "id": 7},
    )

    assert json.loads(parts.public) == {"text": "t", "id": 7}
    assert parts.answer is not None and json.loads(parts.answer) == {"label": "pos"}
    assert parts.split == "test"
    assert parts.other is not None and json.loads(parts.other) == {"member_name": "m"}


def test_a_name_that_sounds_protected_stays_public() -> None:
    """[05-03-S11] Scenario: 不得用欄名猜受保護欄位."""
    names = ("gold_label", "answer", "split", "password")

    parts = _one(FileClassification(public=names), dict.fromkeys(names, "x"))

    assert json.loads(parts.public) == dict.fromkeys(names, "x")
    assert (parts.answer, parts.split, parts.other) == (None, None, None)


def test_the_public_part_is_exactly_the_public_columns() -> None:
    """[05-03-S12] Scenario: 公開的部分只有允許清單."""
    declared = FileClassification(
        public=("text", "draft_label", "id"), answer=("a",), split=("s",), other=("o",)
    )
    protected = {"a": "CANARY-A", "s": "train", "o": "CANARY-O"}

    full = _one(declared, {"text": "t", "draft_label": "d", "id": 1, **protected})
    partial = _one(declared, {"text": None, **protected})

    assert json.loads(full.public) == {"text": "t", "draft_label": "d", "id": 1}
    assert partial.public == '{"text": null}'


def test_answers_and_other_protected_values_do_not_mix() -> None:
    """[05-03-S21] Scenario: 受保護非答案的位置不得存答案."""
    parts = _one(FileClassification(answer=("a",), other=("b",)), {"a": 1, "b": 2})

    assert (parts.public, parts.answer, parts.other) == ("{}", '{"a": 1}', '{"b": 2}')


def test_the_key_is_the_name_from_the_classification() -> None:
    """[05-03-S26] Scenario: 受保護非答案的鍵名取自分類清單."""
    name = "會員 姓名/備註"

    parts = _one(FileClassification(other=(name,)), {name: "x"})

    assert parts.other is not None and list(json.loads(parts.other)) == [name]


def test_an_unclassified_column_is_stored_nowhere() -> None:
    parts = _one(FileClassification(public=("text",)), {"text": "t", "CANARY": "CANARY"})

    assert (parts.public, parts.answer, parts.split, parts.other) == (
        '{"text": "t"}',
        None,
        None,
        None,
    )


@pytest.mark.parametrize(
    ("written", "stored"),
    [
        ("訓練", "train"),
        ("驗證", "validation"),
        ("測試", "test"),
        ("train", "train"),
        ("validation", "validation"),
        ("test", "test"),
        ("", None),
        ("  ", None),
        (None, None),
        ([], None),
    ],
)
def test_the_accepted_splits(written: object, stored: str | None) -> None:
    assert _one(FileClassification(split=("s",)), {"s": written}).split == stored


@pytest.mark.parametrize("written", ["holdout", "Train", " test", "dev", 1, 0, False, ["test"]])
def test_any_other_split_is_a_problem_without_its_value(written: object) -> None:
    content = json.dumps([{"s": "test"}, {"s": written}])

    [first, second] = _parts(FileClassification(split=("s",)), content)

    assert isinstance(first, ItemParts)
    assert second == DatasetProblem(("sources", 0, "records", 2), "unknown_split")


def test_a_required_column_without_a_value_is_one_problem_per_record() -> None:
    needs = ColumnNeeds(filled=frozenset({"text", "context"}))
    declared = FileClassification(public=("text", "context"))
    content = '[{"text":"t","context":0},{"text":"","context":null},{"text":"t"}]'

    found = _parts(declared, content, needs)

    assert isinstance(found[0], ItemParts)
    assert found[1:] == [
        DatasetProblem(("sources", 0, "records", row), "missing_value") for row in (2, 3)
    ]


TWO_ANSWERS = FileClassification(answer=("a", "b"), split=("s",))


@pytest.mark.parametrize(
    ("declared", "record", "answer", "missing"),
    [
        (TWO_ANSWERS, {"a": "", "b": None, "s": "test"}, None, True),
        (TWO_ANSWERS, {"s": "test"}, None, True),
        (TWO_ANSWERS, {"a": "", "b": 0, "s": "test"}, '{"a": "","b": 0}', False),
        (TWO_ANSWERS, {"a": "", "s": "train"}, None, False),
        (TWO_ANSWERS, {"a": ""}, None, False),
        (FileClassification(split=("s",)), {"s": "test"}, None, True),
        (FileClassification(answer=("a",)), {"a": ""}, None, False),
        (TWO_ANSWERS, {"a": [], "b": None, "s": "test"}, '{"a": [],"b": null}', False),
        (TWO_ANSWERS, {"a": {}, "s": "test"}, None, True),
        (TWO_ANSWERS, {"a": " \u3000", "s": "test"}, None, True),
        (TWO_ANSWERS, {"b": [], "s": "train"}, '{"b": []}', False),
        (TWO_ANSWERS, {"a": 1, "s": []}, '{"a": 1}', False),
    ],
    ids=[
        "every-answer-missing",
        "no-answer-key",
        "one-answer-given",
        "not-in-the-test-set",
        "no-split-declared",
        "a-split-column-but-no-answer-column",
        "no-split-column",
        "one-empty-list-is-an-answer",
        "an-empty-object-is-none",
        "blanks-are-none",
        "an-empty-list-outside-the-test-set-is-stored-too",
        "an-empty-list-as-the-split-is-still-missing",
    ],
)
def test_when_a_test_record_has_no_answer(
    declared: FileClassification, record: dict[str, object], answer: str | None, missing: bool
) -> None:
    """Clarification Q6: several answer columns must all be missing; an empty list is an answer
    (spec 05-03 Q30)."""
    parts = _one(declared, record)

    assert (parts.answer, parts.missing_answer) == (answer, missing)


def test_columns_may_change_place_and_number_between_records() -> None:
    declared = FileClassification(public=("p",), answer=("a",), other=("o",))
    content = '[{"p":1,"a":2,"o":3},{"o":4,"p":5},{"a":6},{},{"p":7,"a":8,"o":9}]'

    parts = [item for item in _parts(declared, content) if isinstance(item, ItemParts)]

    assert [(p.public, p.answer, p.other) for p in parts] == [
        ('{"p":1}', '{"a":2}', '{"o":3}'),
        ('{"p":5}', None, '{"o":4}'),
        ("{}", '{"a":6}', None),
        ("{}", None, None),
        ('{"p":7}', '{"a":8}', '{"o":9}'),
    ]


def test_the_parts_print_nothing_but_their_row() -> None:
    parts = _one(SPLIT_FILE, dict.fromkeys(COLUMNS, "test"))

    assert repr(parts) == "ItemParts(row_no=1)"


def test_nothing_of_the_task_module_is_used() -> None:
    """Hard Rule 5: the rules see columns and needs, never a task or an output type."""
    package = Path(module.__file__).parent
    imported = {
        name
        for path in package.glob("*.py")
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8")))
        if isinstance(node, ast.Import | ast.ImportFrom)
        for name in ([node.module or ""] if isinstance(node, ast.ImportFrom) else [])
        + [alias.name for alias in node.names]
    }

    assert not {name for name in imported if name.startswith("app.modules.task")}
