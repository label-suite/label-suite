"""The names of stored labels (spec review-unit-list; task-progress-results §答案)."""

import pytest

from app.modules.task.answer_names import LabelNames

TREE = [
    {
        "id": "a",
        "name": "情緒",
        "children": [
            {"id": "a1", "name": "正面", "children": []},
            {"id": "a2", "name": "負面", "children": [{"id": "x", "name": "生氣"}]},
        ],
    },
    {"id": "b", "name": "服務", "children": [{"id": "b1", "name": "正面", "children": None}]},
]


def test_a_node_of_a_tree_has_the_name_of_every_level() -> None:
    names = LabelNames("label_tree", TREE)

    assert names.path(["a", "a2", "x"]) == ("情緒", "負面", "生氣")
    assert names.path(["a"]) == ("情緒",)


def test_two_nodes_of_one_name_are_two_labels() -> None:
    names = LabelNames("label_tree", TREE)

    assert names.path(["a", "a1"]) != names.path(["b", "b1"])
    assert names.place(["a", "a1"]) < names.place(["b", "b1"])


def test_a_tree_is_in_order_with_a_parent_before_its_children() -> None:
    names = LabelNames("label_tree", TREE)
    paths = [["a"], ["a", "a1"], ["a", "a2"], ["a", "a2", "x"], ["b"], ["b", "b1"]]

    assert [names.place(path) for path in paths] == list(range(6))


@pytest.mark.parametrize(
    ("kind", "value"),
    [
        ("label_list", [{"name": "正面", "color": "#fff"}, {"name": "負面", "color": "#000"}]),
        ("tag_list", ["正面", "負面"]),
    ],
)
def test_a_plain_label_is_stored_by_its_name(kind: str, value: object) -> None:
    names = LabelNames(kind, value)

    assert names.path(["負面"]) == ("負面",)
    assert [names.place([each]) for each in ("正面", "負面")] == [0, 1]


@pytest.mark.parametrize("path", [["c"], ["a", "x"], ["情緒"], []])
def test_a_label_the_settings_do_not_have_is_a_fault_that_does_not_name_it(
    path: list[str],
) -> None:
    names = LabelNames("label_tree", TREE)

    for look_up in (names.path, names.place):
        with pytest.raises(LookupError) as raised:
            look_up(path)
        assert not any(each in str(raised.value) for each in path if len(each) > 1)


@pytest.mark.parametrize(
    ("kind", "value"),
    [
        ("label_list", None),
        ("label_list", ["正面", {"color": "#fff"}, {"name": 7}]),
        ("tag_list", {"a": 1}),
        ("label_tree", [None, {"name": "no id"}, {"id": "bare"}]),
        (None, None),
    ],
)
def test_what_an_old_version_of_the_settings_wrote_differently_is_no_label(
    kind: str | None, value: object
) -> None:
    with pytest.raises(LookupError):
        LabelNames(kind, value).path(["bare"])


def test_only_a_field_that_holds_labels_has_names() -> None:
    with pytest.raises(KeyError):
        LabelNames("number", 3)
