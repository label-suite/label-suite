"""Unit tests for the task-settings checks (task-settings-edit design D4, D6; system-design
§基本資料的內容與檢查, §標記設定的內容與檢查; api-contract §updateTaskBasicInfo,
§updateTaskLabelConfig).

``revision_of`` and ``updated_at_of`` round-trip the task's ``updated_at`` and refuse
anything else. ``check_basic_info`` runs the creation rules on the columns of the task's files,
and no problem has a column name in its path.
``check_label_config`` checks a whole configuration against the stored choice, and
``check_config_file_name`` keeps only the last path segment of a file name.
"""

import copy
from dataclasses import replace
from datetime import UTC, datetime, timedelta, timezone

import pytest

from app.modules.task.schemas import FieldRole, TaskThreadFields
from app.modules.task.task_create_rules import CreateProblem
from app.modules.task.task_settings_rules import (
    SettingsSelection,
    check_basic_info,
    check_composed_config,
    check_config,
    check_config_file_name,
    check_label_config,
    config_file_name_of,
    input_columns_changed,
    revision_of,
    updated_at_of,
)
from tests.support.frozen_settings import settings_of
from tests.support.task_create import config_for
from tests.support.task_settings import RULES, stored_settings

COLUMNS = ("text", "title", "label", "skip", "id")
"""What is public in every file of the task."""

Problems = list[tuple[tuple[str | int, ...], str]]

STORED = stored_settings(
    fieldRoles={"text": "input", "title": "evidence", "label": "output", "skip": "unused"},
    listTitle="title",
)
SELECTION = SettingsSelection(("classification",), "single_item", ("single_label",))


def test_a_revision_is_utc_microseconds_ending_in_z() -> None:
    moment = datetime(2026, 12, 17, 11, 15, 42, 123456, tzinfo=timezone(timedelta(hours=8)))

    assert revision_of(moment) == "2026-12-17T03:15:42.123456Z"
    assert revision_of(datetime(2026, 12, 17, 3, 0, tzinfo=UTC)) == "2026-12-17T03:00:00.000000Z"


def test_a_revision_round_trips_to_the_same_instant() -> None:
    moment = datetime(2026, 12, 17, 3, 15, 42, 123456, tzinfo=UTC)

    parsed = updated_at_of(revision_of(moment))

    assert parsed == moment
    assert parsed is not None and parsed.tzinfo is not None


@pytest.mark.parametrize(
    "revision",
    [
        "abc",
        "",
        "2026-12-17T03:15:42Z",
        "2026-12-17T03:15:42.123456",
        "2026-12-17T03:15:42.123456+00:00",
        "2026-02-30T03:15:42.123456Z",
        " 2026-12-17T03:15:42.123456Z",
        "２０２６-12-17T03:15:42.123456Z",
    ],
)
def test_a_malformed_revision_is_none(revision: str) -> None:
    assert updated_at_of(revision) is None


def _basic(
    *,
    name: str = "Sentiment review",
    selection: SettingsSelection = SELECTION,
    roles: dict[str, FieldRole] | None = None,
    list_title: str | None = "title",
    thread: TaskThreadFields | None = None,
) -> Problems:
    field_roles: dict[str, FieldRole] = roles or {
        "text": "input",
        "title": "evidence",
        "label": "output",
    }
    problems = check_basic_info(
        name, selection, field_roles, list_title, thread, RULES, columns=COLUMNS
    )
    return [(p.path, p.code) for p in problems]


def test_the_stored_basic_info_has_no_problem() -> None:
    assert _basic() == []


def test_a_column_outside_the_files_is_not_a_column_without_its_name() -> None:
    problems = _basic(
        roles={"text": "input", "title": "evidence", "label": "output", "new": "evidence"}
    )

    assert problems == [(("fieldRoles", 3), "not_a_column")]


def test_a_column_without_a_role_can_come_back() -> None:
    assert _basic(roles={"text": "unused", "title": "evidence", "skip": "input"}) == []


def test_the_places_start_where_the_section_is() -> None:
    problems = check_basic_info(
        " ", SELECTION, {"gone": "input"}, "x", None, RULES, columns=COLUMNS, path=("payload",)
    )

    assert [(p.path, p.code) for p in problems] == [
        (("payload", "name"), "blank"),
        (("payload", "fieldRoles", 0), "not_a_column"),
        (("payload", "listTitle"), "not_a_column"),
    ]


@pytest.mark.parametrize(
    ("after", "changed"),
    [
        ({"b": "input", "a": "input", "c": "output"}, False),
        ({"a": "input", "b": "evidence"}, True),
        ({"a": "input", "c": "input"}, True),
    ],
)
def test_other_input_columns_are_a_change_and_another_order_is_not(
    after: dict[str, FieldRole], changed: bool
) -> None:
    assert input_columns_changed({"a": "input", "b": "input"}, after) is changed


@pytest.mark.parametrize(
    ("role", "code"), [("output", "role_not_allowed"), ("unused", "list_title_column")]
)
def test_the_list_title_sent_is_checked_with_the_roles_sent(role: str, code: str) -> None:
    problems = _basic(roles={"text": "input", "title": role, "label": "output"})

    assert problems == [(("listTitle",), code)]
    assert _basic(list_title="text") == []
    assert _basic(list_title="id") == []
    assert _basic(list_title=None, roles={"text": "input", "title": role}) == []


def test_the_stored_columns_follow_the_stored_order() -> None:
    roles = {"1": "input", "2": "evidence", "note": "unused"}
    stored = stored_settings(fieldRoles=roles)

    def read(**changes: object) -> list[str]:
        payload = {key: value for key, value in stored.payload.items() if key != "field_order"}
        changed = replace(stored, payload={**payload, **changes})
        assert changed.field_roles == {"1": "input", "2": "evidence"}
        return list(changed.field_roles)

    assert list(stored.field_roles) == ["1", "2"]
    assert read(field_order=["2", "1"]) == ["2", "1"]
    assert read() == ["1", "2"]


def test_the_input_count_follows_the_new_input_type() -> None:
    pair = SettingsSelection(("classification",), "item_pair", ("single_label",))

    assert _basic(selection=pair) == [(("fieldRoles",), "input_count_mismatch")]


@pytest.mark.parametrize("column", ["label", "skip", "nope"])
def test_only_the_thread_column_itself_must_be_a_used_column(column: str) -> None:
    thread = TaskThreadFields.model_validate(
        {"column": column, "text": "words", "speaker": "who", "turnId": "n", "replyTo": "up"}
    )

    expected: Problems = [] if column == "label" else [(("threadFields", "column"), "not_a_column")]
    assert _basic(thread=thread) == expected


def test_the_name_and_first_step_are_checked_from_the_body_root() -> None:
    wrong = SettingsSelection(("classification",), "single_item", ("free_text",))

    problems = _basic(name=" ", selection=wrong)

    assert problems == [(("name",), "blank"), (("outputTypes", 0), "output_outside_category")]


def _label(config: object, file_name: str | None = None) -> Problems:
    return [(p.path, p.code) for p in check_label_config(config, file_name, STORED, RULES)]


def test_a_label_config_of_the_stored_choice_passes() -> None:
    assert _label(config_for("single_item", ["single_label"]), "labels.yaml") == []


def test_a_label_config_is_checked_against_the_stored_choice() -> None:
    missing = {"input_type": "single_item", "outputs": []}

    assert _label(missing) == [(("config", "outputs"), "selection_mismatch")]
    assert (("config",), "wrong_type") in _label("not an object")


def test_only_problems_of_settings_carried_over_unchanged_are_left_out() -> None:
    chosen = ["single_dimension"]
    config = config_for("single_item", chosen)
    config["outputs"][0]["config"]["step"] = 7
    old = stored_settings(categories=["regression"], outputTypes=chosen, config=config)
    step = CreateProblem(("config", "outputs", 0, "config", "step"), "step_exceeds_range")
    high = CreateProblem(("config", "outputs", 0, "config", "max"), "wrong_type")
    names = CreateProblem(("config", "item_names"), "item_names_invalid")

    assert check_config(config, old.selection, RULES) == [step]
    assert check_composed_config(config, old.selection, old, RULES) == []

    changed = copy.deepcopy(config)
    changed["outputs"][0]["config"]["max"] = "6"
    assert check_composed_config(changed, old.selection, old, RULES) == [high]
    renamed = {**config, "item_names": ["A", "B"]}
    assert check_composed_config(renamed, old.selection, old, RULES) == [names]

    more = [*chosen, "free_text"]
    wider = config_for("single_item", more)
    wider["outputs"][0]["config"]["step"] = 7
    selection = replace(old.selection, output_types=tuple(more))
    assert check_composed_config(wider, selection, old, RULES) == [step]


def test_a_label_config_reports_the_file_name_after_the_config() -> None:
    missing = {"input_type": "single_item", "outputs": []}

    assert _label(missing, "  ") == [
        (("config", "outputs"), "selection_mismatch"),
        (("configFileName",), "blank"),
    ]


@pytest.mark.parametrize(
    ("sent", "kept"),
    [
        ("labels.yaml", "labels.yaml"),
        ("configs/labels.yaml", "labels.yaml"),
        ("C:\\Users\\me\\labels.yaml", "labels.yaml"),
        ("a/b\\c/標籤.json", "標籤.json"),
    ],
)
def test_only_the_last_path_segment_is_kept(sent: str, kept: str) -> None:
    assert config_file_name_of(sent) == kept
    assert check_config_file_name(sent) == []


@pytest.mark.parametrize(
    ("sent", "code"),
    [
        ("", "blank"),
        ("   ", "blank"),
        ("configs/", "blank"),
        ("bad\x00name.yaml", "invalid_characters"),
        ("tab\there.yaml", "invalid_characters"),
        ("dir\x7f/labels.yaml", "invalid_characters"),
        ("x" * 256, "too_long"),
        ("dir/" + "x" * 256, "too_long"),
    ],
)
def test_a_bad_file_name_is_reported_without_echoing_it(sent: str, code: str) -> None:
    problems = check_config_file_name(sent)

    assert [(p.path, p.code) for p in problems] == [(("configFileName",), code)]
    assert sent.strip() == "" or sent not in repr(problems)


def test_a_file_name_of_255_characters_passes() -> None:
    assert check_config_file_name("dir/" + "x" * 255) == []


@pytest.mark.parametrize(
    ("order", "columns"),
    [
        (["2", "1", "review_text", "ref"], ["2", "1", "review_text", "ref"]),
        (None, ["1", "2", "ref", "review_text"]),
        (["ref"], ["ref", "1", "2", "review_text"]),
        (["gone", "2"], ["2", "1", "ref", "review_text"]),
    ],
    ids=["declared", "older settings", "incomplete", "unknown column"],
)
def test_the_columns_follow_the_declared_order(order: list[str] | None, columns: list[str]) -> None:
    """Scenario: 欄位的順序 (#1279); a column is never lost over the order."""
    stored = settings_of(
        {"1": "input", "2": "input", "ref": "evidence", "review_text": "input"}, order=order
    )

    assert list(stored.field_roles) == columns
    assert stored.field_roles["ref"] == "evidence"
