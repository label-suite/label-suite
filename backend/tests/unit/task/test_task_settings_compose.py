"""Unit tests for ``compose_config``, the whole configuration a basic-info save stores
(task-settings-edit design D6; system-design §基本資料的內容與檢查; clarification Q3).

An output type still chosen keeps its stored fragment, one no longer chosen is dropped and
a new one gets its declared default in the request's language; ``outputs`` follow the
request's order; the entity-source key follows whether its source is chosen; a new input
type resets the item names. The output types come from the shipped declarations, never
from a name written here (Hard Rule 5), and every composed configuration passes
``validate_task_config``.
"""

import itertools
from typing import Any

import pytest

from app.modules.task.output_settings import OUTPUT_SETTINGS_CATALOG, default_settings
from app.modules.task.task_config_rules import TaskSelection, validate_task_config
from app.modules.task.task_settings_rules import SettingsSelection, StoredSettings, compose_config
from tests.support.task_create import fragment
from tests.support.task_settings import (
    RULES,
    category_of,
    declared_keys,
    entity_source_pair,
    fragments,
    stored_settings,
)

CATALOG = RULES.config
NAMED = next(iter(CATALOG.item_name_counts))
"""An input type with item names."""
PLAIN = next(i.key for i in RULES.options.input_types() if i.key not in CATALOG.item_name_counts)
"""An input type without item names."""


def _fragment(key: str) -> dict[str, Any]:
    """A stored fragment: the test fixture when there is one, else the zh-TW default."""
    try:
        return fragment(key)
    except KeyError:
        return default_settings(OUTPUT_SETTINGS_CATALOG.declaration(key), CATALOG.common, "zh-TW")


def _document(input_type: str, outputs: tuple[str, ...]) -> dict[str, Any]:
    items: list[dict[str, Any]] = []
    for key in outputs:
        config = _fragment(key)
        source = OUTPUT_SETTINGS_CATALOG.declaration(key).entity_source
        if source is not None and source.output_type in outputs:
            config[source.key] = source.output_type
        items.append({"type": key, "config": config})
    document: dict[str, Any] = {"input_type": input_type, "outputs": items}
    if input_type in CATALOG.item_name_counts:
        document["item_names"] = [f"Item {i}" for i in range(CATALOG.item_name_counts[input_type])]
    return document


def _categories(outputs: tuple[str, ...]) -> tuple[str, ...]:
    return tuple(sorted({category_of(key) for key in outputs}))


def _stored(input_type: str, outputs: tuple[str, ...]) -> StoredSettings:
    count = next(i.input_field_count for i in RULES.options.input_types() if i.key == input_type)
    return stored_settings(
        categories=list(_categories(outputs)),
        inputType=input_type,
        outputTypes=list(outputs),
        config=_document(input_type, outputs),
        fieldRoles={f"c{i}": "input" for i in range(count)},
    )


def _selection(input_type: str, outputs: tuple[str, ...]) -> SettingsSelection:
    return SettingsSelection(_categories(outputs), input_type, outputs)


def test_other_items_lose_their_names_with_the_same_input_type() -> None:
    kept = declared_keys()[0]
    stored, selection = _stored(NAMED, (kept,)), _selection(NAMED, (kept,))

    named = compose_config(stored, selection, CATALOG, "en")
    reset = compose_config(stored, selection, CATALOG, "en", reset_item_names=True)
    plain = _stored(PLAIN, (kept,)), _selection(PLAIN, (kept,))

    assert named["item_names"] == ["Item 0", "Item 1"]
    assert reset == {**named, "item_names": ["", ""]}
    assert "item_names" not in compose_config(*plain, CATALOG, "en", reset_item_names=True)


def _valid(document: dict[str, Any], selection: SettingsSelection) -> None:
    chosen = TaskSelection(selection.input_type, selection.output_types)
    assert validate_task_config(document, chosen, CATALOG) == []


def _pairs() -> list[tuple[str, str]]:
    """Every two declared output types of different categories."""
    keys = declared_keys()
    return [(a, b) for a, b in itertools.permutations(keys, 2) if category_of(a) != category_of(b)]


@pytest.mark.parametrize(("kept", "added"), _pairs())
def test_a_kept_output_keeps_its_fragment_and_a_new_one_gets_the_default(
    kept: str, added: str
) -> None:
    stored = _stored(PLAIN, (kept,))
    selection = _selection(PLAIN, (kept, added))

    composed = compose_config(stored, selection, CATALOG, "en")

    entry = OUTPUT_SETTINGS_CATALOG.declaration(added)
    assert [item["type"] for item in composed["outputs"]] == [kept, added]
    assert fragments(composed)[kept] == fragments(stored.config())[kept]
    expected = default_settings(entry, CATALOG.common, "en")
    if entry.entity_source is not None and entry.entity_source.output_type == kept:
        expected[entry.entity_source.key] = kept
    assert fragments(composed)[added] == expected
    _valid(composed, selection)


@pytest.mark.parametrize(("dropped", "kept"), _pairs())
def test_an_output_no_longer_chosen_is_dropped(dropped: str, kept: str) -> None:
    stored = _stored(PLAIN, (dropped, kept))
    selection = _selection(PLAIN, (kept,))

    composed = compose_config(stored, selection, CATALOG, "en")

    assert list(fragments(composed)) == [kept]
    _valid(composed, selection)


def test_outputs_follow_the_request_order() -> None:
    first, second = _pairs()[0]
    stored = _stored(PLAIN, (first, second))
    selection = _selection(PLAIN, (second, first))

    composed = compose_config(stored, selection, CATALOG, "en")

    assert [item["type"] for item in composed["outputs"]] == [second, first]


def test_a_new_output_takes_text_defaults_in_the_request_language() -> None:
    added = next(
        key
        for key in declared_keys()
        if any(f.kind == "text" for f in OUTPUT_SETTINGS_CATALOG.declaration(key).fields)
    )
    base = next(key for key in declared_keys() if category_of(key) != category_of(added))
    stored = _stored(PLAIN, (base,))
    selection = _selection(PLAIN, (base, added))
    entry = OUTPUT_SETTINGS_CATALOG.declaration(added)

    english = fragments(compose_config(stored, selection, CATALOG, "en"))[added]
    chinese = fragments(compose_config(stored, selection, CATALOG, "zh-TW"))[added]

    assert english == default_settings(entry, CATALOG.common, "en")
    assert chinese == default_settings(entry, CATALOG.common, "zh-TW")
    assert english != chinese


def test_the_entity_source_key_follows_whether_its_source_is_chosen() -> None:
    output, source, key = entity_source_pair()
    base = next(k for k in declared_keys() if category_of(k) not in {category_of(output)})
    stored = _stored(PLAIN, (base,))
    with_source = _selection(PLAIN, (base, output, source))
    without = _selection(PLAIN, (base, output))

    added = compose_config(stored, with_source, CATALOG, "en")
    alone = compose_config(stored, without, CATALOG, "en")

    assert fragments(added)[output][key] == source
    assert key not in fragments(alone)[output]
    _valid(added, with_source)
    _valid(alone, without)


def test_a_kept_output_loses_its_entity_source_when_the_source_is_dropped() -> None:
    output, source, key = entity_source_pair()
    stored = _stored(PLAIN, (output, source))
    selection = _selection(PLAIN, (output,))

    composed = compose_config(stored, selection, CATALOG, "en")

    assert fragments(stored.config())[output][key] == source
    assert key not in fragments(composed)[output]
    _valid(composed, selection)


def test_a_new_input_type_resets_the_item_names() -> None:
    kept = declared_keys()[0]

    to_named = compose_config(_stored(PLAIN, (kept,)), _selection(NAMED, (kept,)), CATALOG, "en")
    to_plain = compose_config(_stored(NAMED, (kept,)), _selection(PLAIN, (kept,)), CATALOG, "en")

    assert to_named["input_type"] == NAMED
    assert to_named["item_names"] == [""] * CATALOG.item_name_counts[NAMED]
    assert to_plain["input_type"] == PLAIN
    assert "item_names" not in to_plain
    _valid(to_named, _selection(NAMED, (kept,)))
    _valid(to_plain, _selection(PLAIN, (kept,)))


def test_an_unchanged_input_type_keeps_the_stored_item_names() -> None:
    kept = declared_keys()[0]
    stored = _stored(NAMED, (kept,))

    composed = compose_config(stored, _selection(NAMED, (kept,)), CATALOG, "en")

    assert composed["item_names"] == _document(NAMED, (kept,))["item_names"]


def test_composing_does_not_change_the_stored_settings() -> None:
    first, second = _pairs()[0]
    stored = _stored(PLAIN, (first,))
    before = stored.config()

    composed = compose_config(stored, _selection(PLAIN, (first, second)), CATALOG, "en")
    fragments(composed)[first]["changed"] = True

    assert stored.config() == before
