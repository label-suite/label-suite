"""Unit tests for the checks before a task is created (spec task-creation "建立前在平台端再檢查
一次", "建立前再驗一次整份設定"; api-contract §TaskCreateFields, §附件).

``check_task_create`` is a pure function over the shipped creation options: each problem
is a path from the form part and a rule code, in the contract's field order, then the
attachments by group and index. It never echoes a submitted value and never changes its
input.
"""

import copy
from typing import Any

import pytest

from app.modules.task.creation_options import TASK_CREATION_OPTIONS
from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG
from app.modules.task.output_types import OUTPUT_TYPE_CATALOG
from app.modules.task.schemas import (
    FieldRole,
    TaskCreateAttachment,
    TaskCreateFields,
    TaskThreadFields,
)
from app.modules.task.task_create_rules import (
    CreateProblem,
    TaskCreateRules,
    check_columns,
    check_first_step,
    check_list_title,
    check_task_create,
    check_task_name,
)
from tests.support.task_create import MARKDOWN, attachment, config_for, payload

RULES = TaskCreateRules.from_configuration(
    TASK_CREATION_OPTIONS, OUTPUT_SETTINGS_CATALOG, OUTPUT_TYPE_CATALOG
)

Path = tuple[str | int, ...]


def _check(
    attachments: tuple[TaskCreateAttachment, ...] = (), **fields: Any
) -> list[tuple[Path, str]]:
    problems = check_task_create(
        TaskCreateFields.model_validate(payload(**fields)), attachments, RULES
    )
    return [(problem.path, problem.code) for problem in problems]


def _codes(**fields: Any) -> list[str]:
    return [code for _, code in _check(**fields)]


def test_the_contract_example_has_no_problem() -> None:
    assert _check() == []


@pytest.mark.parametrize(
    ("fields", "expected"),
    [
        ({"name": "   "}, [(("payload", "name"), "blank")]),
        ({"name": "x" * 101}, [(("payload", "name"), "too_long")]),
        ({"categories": []}, [(("payload", "categories"), "blank")]),
        ({"outputTypes": []}, [(("payload", "outputTypes"), "blank")]),
    ],
)
def test_blank_and_too_long_fields(fields: dict[str, Any], expected: list[Any]) -> None:
    problems = _check(**fields)

    for item in expected:
        assert item in problems


def test_a_name_is_measured_in_code_points() -> None:
    assert _codes(name="😀" * 100) == []
    assert _codes(name="😀" * 101) == ["too_long"]


def test_unknown_options_name_their_index() -> None:
    problems = _check(
        categories=["classification", "nope"],
        inputType="nope",
        outputTypes=["single_label", "nope"],
        config=config_for("single_item", ["single_label"]),
    )

    assert (("payload", "categories", 1), "unknown_option") in problems
    assert (("payload", "inputType"), "unknown_option") in problems
    assert (("payload", "outputTypes", 1), "unknown_option") in problems


def test_a_repeated_category_or_output_type_is_a_duplicate() -> None:
    problems = _check(
        categories=["classification", "classification"],
        outputTypes=["single_label", "single_label"],
    )

    assert (("payload", "categories", 1), "duplicate") in problems
    assert (("payload", "outputTypes", 1), "duplicate") in problems


def test_the_first_step_choice_is_checked_like_the_page() -> None:
    """Scenario: 平台端擋下不合規則的第一步選擇."""
    exceeded = _check(
        outputTypes=["single_label", "multi_label"],
        config=config_for("single_item", ["single_label", "multi_label"]),
    )
    outside = _check(
        outputTypes=["single_label", "free_text"],
        config=config_for("single_item", ["single_label", "free_text"]),
    )
    mismatch = _check(
        inputType="item_pair",
        config=config_for("item_pair", ["single_label"]),
    )

    assert exceeded == [(("payload", "outputTypes"), "single_selection_exceeded")]
    assert outside == [(("payload", "outputTypes", 1), "output_outside_category")]
    assert mismatch == [(("payload", "fieldRoles"), "input_count_mismatch")]


def test_a_valid_multiple_choice_has_no_problem() -> None:
    chosen = ["entity_recognition", "relation_identification", "free_text"]

    assert (
        _check(
            categories=["sequence", "generation"],
            outputTypes=chosen,
            config=config_for("single_item", chosen),
        )
        == []
    )


def test_field_roles_keys_must_be_named_and_bounded() -> None:
    blank = _check(fieldRoles={"text": "input", " ": "unused"})
    long = _check(fieldRoles={"text": "input", "x" * 1001: "unused"})
    exact = _check(fieldRoles={"text": "input", "x" * 1000: "unused"})

    assert blank == [(("payload", "fieldRoles"), "blank")]
    assert long == [(("payload", "fieldRoles"), "too_long")]
    assert exact == []


def test_the_list_title_must_be_a_column_that_is_not_an_output() -> None:
    assert _check(listTitle="text") == []
    assert _check(listTitle="missing") == [(("payload", "listTitle"), "not_a_column")]
    assert _check(listTitle="label") == [(("payload", "listTitle"), "role_not_allowed")]
    unused = {"text": "input", "id": "unused", "note": "unused"}
    assert _check(fieldRoles=unused, listTitle="id") == []
    assert _check(fieldRoles=unused, listTitle="note") == [
        (("payload", "listTitle"), "list_title_column")
    ]


def test_only_the_thread_column_itself_must_be_a_column() -> None:
    """The four sub-fields live inside each turn, so they are never first-level columns."""
    thread = {
        "column": "text",
        "text": "utterance",
        "speaker": "who",
        "turnId": "turn_id",
        "replyTo": "parent",
    }

    assert _check(threadFields=thread) == []
    assert _check(threadFields={**thread, "column": "missing"}) == [
        (("payload", "threadFields", "column"), "not_a_column"),
    ]


def test_too_few_records() -> None:
    assert _check(datasetRecordCount=1, samplingValue=1) == [
        (("payload", "datasetRecordCount"), "too_few_records"),
        (("payload", "samplingValue"), "out_of_range"),
    ]
    assert _check(datasetRecordCount=2, samplingValue=1) == []


@pytest.mark.parametrize("value", [100, 0, -3, 101])
def test_a_sample_outside_one_to_records_minus_one_is_out_of_range(value: int) -> None:
    """[03-02-S185] (platform half) Scenario: 平台端擋下不在範圍內的抽樣筆數."""
    assert _check(datasetRecordCount=100, samplingValue=value) == [
        (("payload", "samplingValue"), "out_of_range")
    ]


@pytest.mark.parametrize("value", [1, 99])
def test_a_sample_from_one_to_records_minus_one_passes(value: int) -> None:
    assert _check(datasetRecordCount=100, samplingValue=value) == []


def test_guideline_texts_are_bounded_in_code_points() -> None:
    assert _check(annotatorGuidelineText="字" * 10_000, reviewerGuidelineText="") == []
    assert _check(reviewerGuidelineText="字" * 10_001) == [
        (("payload", "reviewerGuidelineText"), "too_long")
    ]
    assert _check(annotatorGuidelineText="a" * 10_001) == [
        (("payload", "annotatorGuidelineText"), "too_long")
    ]


def test_attachments_are_checked_by_extension_size_and_count() -> None:
    """Scenario: 平台端擋下不合規則的附件 (the checks before storage)."""
    files = (
        attachment("annotatorAttachments", 0, "guide.pdf"),
        attachment("annotatorAttachments", 1, "animation.gif"),
        attachment("annotatorAttachments", 2, "empty.md", b""),
        attachment("annotatorAttachments", 3, "large.PNG", byte_size=20_971_521),
        attachment("reviewerAttachments", 0, "notes.docx"),
        attachment("reviewerAttachments", 1, "notes.MD", MARKDOWN),
        attachment("reviewerAttachments", 2, "limit.png", byte_size=20_971_520),
    )

    assert _check(files) == [
        (("annotatorAttachments", 1), "unsupported_format"),
        (("annotatorAttachments", 2), "unsupported_format"),
        (("annotatorAttachments", 3), "too_large"),
        (("reviewerAttachments", 0), "unsupported_format"),
    ]


def test_more_than_ten_attachments_in_a_group_is_too_many() -> None:
    eleven = tuple(attachment("annotatorAttachments", i, f"g{i}.pdf") for i in range(11))
    ten = tuple(attachment("reviewerAttachments", i, f"g{i}.pdf") for i in range(10))

    assert _check(eleven + ten) == [(("annotatorAttachments",), "too_many_attachments")]


def test_problems_follow_the_contract_order_and_echo_no_value() -> None:
    """Scenario: 錯誤不回送來的值 (the rule half)."""
    name = "CANARY-NAME-4417" + "x" * 85
    files = (attachment("annotatorAttachments", 0, "gold-answers-8830.gif"),)

    problems = check_task_create(
        TaskCreateFields.model_validate(
            payload(name=name, datasetRecordCount=5000, samplingValue=73519)
        ),
        files,
        RULES,
    )

    assert problems == [
        CreateProblem(("payload", "name"), "too_long"),
        CreateProblem(("payload", "samplingValue"), "out_of_range"),
        CreateProblem(("annotatorAttachments", 0), "unsupported_format"),
    ]
    text = repr(problems)
    for word in ("CANARY-NAME-4417", "gold-answers-8830", "73519"):
        assert word not in text


def test_a_branch_colour_in_the_tree_is_found_under_config() -> None:
    """Scenario: 建立前再驗一次整份設定."""
    config = config_for("single_item", ["multi_label"])
    config["outputs"][0]["config"]["label_options"] = [
        {"id": "a", "name": "A", "color": "#10B981", "children": [{"id": "b", "name": "B"}]}
    ]

    problems = _check(outputTypes=["multi_label"], config=config)

    assert (
        ("payload", "config", "outputs", 0, "config", "label_options", 0, "color"),
        "branch_color",
    ) in problems


def test_an_entity_source_without_its_source_chosen_is_a_mismatch() -> None:
    """Scenario: 實體來源記錄與選擇不一致時建立被擋下."""
    config = config_for("single_item", ["relation_identification"])
    config["outputs"][0]["config"]["source_output"] = "entity_recognition"

    problems = _check(
        categories=["sequence"], outputTypes=["relation_identification"], config=config
    )

    assert (
        ("payload", "config", "outputs", 0, "config", "source_output"),
        "source_mismatch",
    ) in problems


def test_a_configuration_of_other_output_types_is_a_selection_mismatch() -> None:
    """Scenario: 設定與第一步的選擇不符時建立被擋下."""
    problems = _check(config=config_for("single_item", ["multi_label"]))

    assert any(
        path[:2] == ("payload", "config") and code == "selection_mismatch"
        for path, code in problems
    )


def test_the_check_does_not_change_its_input() -> None:
    fields = TaskCreateFields.model_validate(
        payload(name="  ", samplingValue=0, config=config_for("single_item", ["multi_label"]))
    )
    before = copy.deepcopy(fields.model_dump())
    files = (attachment("annotatorAttachments", 0, "guide.pdf"),)

    check_task_create(fields, files, RULES)

    assert fields.model_dump() == before
    assert files[0].stream.tell() == 0


# The three public checks the task settings share with task creation (task-settings-edit
# design D6): each takes the path prefix its problems start from.


@pytest.mark.parametrize("prefix", [("payload",), ()])
def test_the_name_check_reports_under_the_given_prefix(prefix: Path) -> None:
    assert check_task_name("  ", prefix) == [CreateProblem((*prefix, "name"), "blank")]
    assert check_task_name("x" * 101, prefix) == [CreateProblem((*prefix, "name"), "too_long")]
    assert check_task_name("x" * 100, prefix) == []


@pytest.mark.parametrize("prefix", [("payload",), ()])
def test_the_first_step_check_reports_under_the_given_prefix(prefix: Path) -> None:
    problems = check_first_step(
        ["classification", "nope"], "nope", ["single_label", "free_text"], RULES, prefix
    )

    assert [(p.path, p.code) for p in problems] == [
        ((*prefix, "categories", 1), "unknown_option"),
        ((*prefix, "inputType"), "unknown_option"),
        ((*prefix, "outputTypes", 1), "output_outside_category"),
    ]
    assert check_first_step(["classification"], "single_item", ["single_label"], RULES, ()) == []


def _thread(**values: str | None) -> TaskThreadFields:
    base: dict[str, str | None] = {
        "column": "turns",
        "text": "text",
        "speaker": None,
        "turnId": None,
        "replyTo": None,
    }
    base.update(values)
    return TaskThreadFields.model_validate(base)


def test_the_column_check_of_a_new_task() -> None:
    roles = {"text": "input", "label": "output", "extra": "unused"}

    problems = check_columns(roles, "single_item", "label", None, RULES, ("payload",))

    assert problems == [CreateProblem(("payload", "listTitle"), "role_not_allowed")]
    assert check_columns(roles, "single_item", "missing", None, RULES, ()) == [
        CreateProblem(("listTitle",), "not_a_column")
    ]


def test_not_a_column_appears_only_when_the_columns_are_known() -> None:
    roles = {"gone": "unused", "text": "input", "label": "output", "new": "evidence"}

    assert check_columns(roles, "single_item", None, None, RULES, ()) == []
    problems = check_columns(
        roles, "single_item", None, None, RULES, (), is_new=False, columns={"text", "label"}
    )

    assert problems == [CreateProblem(("fieldRoles", 3), "not_a_column")]
    assert "new" not in repr(problems)


@pytest.mark.parametrize(
    ("title", "role", "code"),
    [
        ("title", "input", None),
        ("title", "evidence", None),
        ("title", "output", "role_not_allowed"),
        ("title", "unused", "list_title_column"),
        ("id", "unused", None),
        ("id", "output", "role_not_allowed"),
        ("ID", "unused", "list_title_column"),
    ],
)
@pytest.mark.parametrize("columns", [None, {"title", "id", "ID"}], ids=["unknown", "known"])
def test_the_list_title_has_a_role_or_is_called_id(
    title: str, role: FieldRole, code: str | None, columns: set[str] | None
) -> None:
    problems = check_list_title({"text": "input", title: role}, title, ("payload",), columns)

    assert [(p.path, p.code) for p in problems] == (
        [] if code is None else [(("payload", "listTitle"), code)]
    )


def test_a_list_title_outside_the_known_columns_is_not_a_column() -> None:
    for title in ("id", "missing"):
        [problem] = check_list_title({"text": "input"}, title, (), {"text"})
        assert (problem.path, problem.code) == (("listTitle",), "not_a_column")
    assert check_list_title({"text": "input"}, "id", (), None) == []
    [problem] = check_list_title({"text": "input"}, "note", (), None)
    assert problem.code == "list_title_column"


@pytest.mark.parametrize("role", ["input", "output", "unused"])
def test_a_column_that_is_not_there_is_that_before_anything_else(role: FieldRole) -> None:
    """A protected column must not differ from none in any place it is named (Hard Rule 6)."""
    roles: dict[str, FieldRole] = {"text": "input", "gone": role}
    thread = _thread(column="gone")

    problems = check_columns(
        roles, "single_item", "gone", thread, RULES, (), is_new=False, columns={"text"}
    )

    found = [(p.path, p.code) for p in problems if p.code != "input_count_mismatch"]
    places = [("listTitle",), ("threadFields", "column")]
    used = [] if role == "unused" else [("fieldRoles", 1)]
    assert found == [(path, "not_a_column") for path in [*used, *places]]


@pytest.mark.parametrize("columns", [None, {"a", "b", "turns"}], ids=["unknown", "known"])
def test_for_a_stored_task_the_input_count_and_the_thread_column_are_checked(
    columns: set[str] | None,
) -> None:
    roles = {"a": "input", "b": "input", "turns": "unused"}

    problems = check_columns(
        roles, "single_item", None, _thread(), RULES, (), is_new=False, columns=columns
    )

    assert problems == [
        CreateProblem(("fieldRoles",), "input_count_mismatch"),
        CreateProblem(("threadFields", "column"), "not_a_column"),
    ]
