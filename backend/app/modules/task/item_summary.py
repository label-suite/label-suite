"""How an item is named, summed up and found in a list of a stage.

The label is spec 04-01 §標記員視圖的清單 第 1、31 條 (Q45), the summary §文本摘要怎麼來
第 26–29、34、36 條, the text it is found by §篩選與搜尋 第 17–21 條. Pure functions;
``service/item_texts.py`` reads what they need. They look at the shape of a value and never at a
task, an output type or the name of a column (Hard Rule 5).

What an item is found by is stored. Whoever changes how a value becomes a text here empties
``task_item_search_text`` and fills it again with ``app.scripts.fill_search_texts``.
"""

import re
import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from typing import Literal, NamedTuple

from app.modules.task.item_fields import thread_value
from app.modules.task.task_settings_rules import StoredSettings
from app.modules.task.value_text import is_number, readable, scalar_text

__all__ = [
    "ID_COLUMN",
    "SAMPLE_LABEL_MAX_LENGTH",
    "SEARCH_SEPARATOR",
    "SUMMARY_MAX_LENGTH",
    "CountWords",
    "ItemSummary",
    "PickedText",
    "RunItem",
    "SearchEntry",
    "Turn",
    "count_words",
    "pick_text",
    "sample_label",
    "search_columns",
    "search_entry",
    "searchable",
    "numbers_searched",
    "numbers_shown",
    "summarise",
    "summary_columns",
]

ID_COLUMN = "id"
"""The public column whose value names an item when every record of the dataset has one."""

SAMPLE_LABEL_MAX_LENGTH = 200
"""The most code points of a label before it is cut."""

SUMMARY_MAX_LENGTH = 1_000
"""The most code points of a summary before it is cut."""

SEARCH_SEPARATOR = "\x1e"
"""Stands between two texts of an item, so that no word is found across them."""

_NOT_STORABLE = re.compile("[\x00\ud800-\udfff]")


def _cut(text: str, length: int) -> str:
    """Return at most ``length`` code points, then "…"; every character can be sent."""
    return readable(text[:length] + "…" if len(text) > length else text)


@dataclass(frozen=True, slots=True)
class RunItem:
    """An item of a run.

    Attributes:
        item_id: The dataset item.
        position: Its place in the run's list, from 1.
    """

    item_id: uuid.UUID
    position: int


def _whole_label(values: Mapping[str, object]) -> str:
    """Return the ``id`` of an item in a list where every record has one, uncut.

    Raises:
        LookupError: It has no usable one; the message does not repeat the value.
    """
    text = scalar_text(values.get(ID_COLUMN))
    if not text:
        raise LookupError("an item has no usable label although every one should")
    return text


def sample_label(item: RunItem, values: Mapping[str, object] | None) -> str:
    """Return the text an item is shown by.

    Args:
        item: The item.
        values: Its public values with the ``id``, when the dataset's records are named by it;
            ``None`` when every item of the list is named by its position.

    Returns:
        The position, or the ``id`` as the file has it: at most ``SAMPLE_LABEL_MAX_LENGTH`` code
        points, then "…". Half a surrogate pair, which no response can carry, is replaced.

    Raises:
        LookupError: The item has no usable ``id`` although all of them should. The position is
            never used instead: one list has one kind of label.
    """
    if values is None:
        return str(item.position)
    return _cut(_whole_label(values), SAMPLE_LABEL_MAX_LENGTH)


@dataclass(frozen=True, slots=True)
class Turn:
    """One turn of a thread: who spoke, ``None`` when nobody is named, and the whole text."""

    speaker: str | None = field(repr=False)
    text: str = field(repr=False)


@dataclass(frozen=True, slots=True)
class PickedText:
    """What one value gives, whole and in no language; exactly one kind is filled.

    Attributes:
        column: The column it comes from.
        text: The value itself, when it is a text, a number or a boolean.
        turns: The turns of a thread, all of which have a text of their own.
        items: How many entries any other list has.
        fields: How many members an object has.
    """

    column: str = field(repr=False)
    text: str | None = field(default=None, repr=False)
    turns: tuple[Turn, ...] = field(default=(), repr=False)
    items: int | None = None
    fields: int | None = None


@dataclass(frozen=True, slots=True)
class ItemSummary:
    """The summary of an item in one language.

    Attributes:
        text: At most ``SUMMARY_MAX_LENGTH`` code points, then "…"; ``None`` without any text.
        turn_count: How many turns the thread has; ``None`` when the text is not from one.
        speaker_count: How many people speak in it; ``None`` when none is named.
    """

    text: str | None = field(repr=False)
    turn_count: int | None
    speaker_count: int | None


def summary_columns(config: StoredSettings, *, allow_id: bool) -> tuple[str, ...]:
    """Return the columns a summary may come from, in the order they are tried.

    The title comes first when it is an input, a reference or an ``id`` that is not an output;
    any other title counts as none and is not named here, so it is never read. Then come the
    inputs as declared.

    Args:
        config: The frozen settings.
        allow_id: Whether the item may be shown by its ``id``. Without it the ``id`` is not
            named, and there is no summary at all when the title is the ``id`` (spec 04-02 Q62).
    """
    roles, title = config.field_roles, config.list_title
    inputs = [name for name, role in roles.items() if role == "input"]
    if not allow_id:
        if title == ID_COLUMN:
            return ()
        inputs = [name for name in inputs if name != ID_COLUMN]
    if title is None:
        return tuple(inputs)
    role = roles.get(title)
    if role not in ("input", "evidence") and (title != ID_COLUMN or role == "output"):
        return tuple(inputs)
    return (title, *(name for name in inputs if name != title))


def _thread_turns(
    thread: Mapping[str, str | None], shown: Sequence[Mapping[str, object]]
) -> tuple[Turn, ...] | None:
    """Return the turns, or ``None`` when one of them has no text of its own."""
    text_name, speaker_name = thread["text"], thread["speaker"]
    turns: list[Turn] = []
    for each in shown:
        text = each.get(text_name) if text_name is not None else None
        if not isinstance(text, str) or is_number(text):
            return None
        speaker = None if speaker_name is None else scalar_text(each.get(speaker_name))
        turns.append(Turn(speaker if speaker and speaker.strip() else None, text))
    return tuple(turns)


def _taken(
    column: str, value: object, thread: Mapping[str, str | None] | None
) -> PickedText | None:
    """Return everything one value gives, blank texts too, or ``None`` without one.

    The only place where a value becomes a text, for the summary and for the search. ``thread``
    is ``None`` unless the column holds the thread.
    """
    if thread is not None:
        value = thread_value(thread, value)
    text = scalar_text(value)
    if text is not None:
        return PickedText(column, text=text)
    if isinstance(value, list) and value:
        turns = None if thread is None else _thread_turns(thread, value)
        if turns is None:
            return PickedText(column, items=len(value))
        return PickedText(column, turns=turns)
    if isinstance(value, dict) and value:
        return PickedText(column, fields=len(value))
    return None


def _thread_in(
    column: str, thread: Mapping[str, str | None] | None
) -> Mapping[str, str | None] | None:
    return thread if thread is not None and thread["column"] == column else None


def _sums_up(taken: PickedText | None) -> bool:
    """Return whether it is something to show: a count, or a first text that is not blank."""
    if taken is None:
        return False
    first = taken.turns[0].text if taken.turns else taken.text
    return first is None or bool(first.strip())


def pick_text(
    config: StoredSettings, values: Mapping[str, object], *, allow_id: bool
) -> PickedText | None:
    """Choose the column an item is summed up by and take its text (§文本摘要怎麼來).

    The part of the rule that does not depend on the language and cuts nothing; ``summarise``
    makes the summary from it.

    Args:
        config: The frozen settings.
        values: The item's public values, at least those of ``summary_columns``.
        allow_id: As in ``summary_columns``.

    Returns:
        ``None`` when no column gives a text.
    """
    thread = config.thread_field_map
    for column in summary_columns(config, allow_id=allow_id):
        taken = _taken(column, values.get(column), _thread_in(column, thread))
        if _sums_up(taken):
            return taken
    return None


def _is_a_number_itself(value: object, thread: Mapping[str, str | None] | None) -> bool:
    """Return whether a decoded value has a ``float`` as its text or as who speaks in it."""
    if thread is None or not isinstance(value, list):
        return isinstance(value, float)
    speaker = thread["speaker"]
    return any(isinstance(turn, dict) and isinstance(turn.get(speaker), float) for turn in value)


def numbers_shown(
    config: StoredSettings, values: Mapping[str, object], *, allow_id: bool
) -> set[str]:
    """Return the columns whose number a summary may show itself, as its text or as who speaks.

    Only they need the spelling of their numbers; a list or an object of numbers is counted.
    What comes after the column that sums the item up is not looked at.

    Args:
        config: The frozen settings.
        values: The item's public values with every number as a ``float``.
        allow_id: As in ``summary_columns``.
    """
    thread = config.thread_field_map
    shown: set[str] = set()
    for column in summary_columns(config, allow_id=allow_id):
        value, own = values.get(column), _thread_in(column, thread)
        if _is_a_number_itself(value, own):
            shown.add(column)
        if isinstance(value, float) or _sums_up(_taken(column, value, own)):
            break
    return shown


class CountWords(NamedTuple):
    """What comes after the number of a summary that is a count, the blank included."""

    one_item: str
    items: str
    one_field: str
    fields: str


_COUNT_WORDS: Mapping[str, CountWords] = {
    "zh-TW": CountWords(" 筆資料", " 筆資料", " 個欄位", " 個欄位"),
    "en": CountWords(" item", " items", " field", " fields"),
}


def count_words(locale: str) -> CountWords:
    """Return the words of a count, for the summary and for the search that finds it.

    Raises:
        KeyError: ``locale`` is not a supported locale.
    """
    return _COUNT_WORDS[locale]


def _wording(picked: PickedText, locale: str) -> str:
    if picked.text is not None:
        return picked.text
    if picked.turns:
        first = picked.turns[0]
        colon = "：" if locale == "zh-TW" else ": "
        return first.text if first.speaker is None else f"{first.speaker}{colon}{first.text}"
    words = count_words(locale)
    if picked.items is not None:
        return f"{picked.items}{words.one_item if picked.items == 1 else words.items}"
    return f"{picked.fields}{words.one_field if picked.fields == 1 else words.fields}"


def summarise(
    config: StoredSettings, values: Mapping[str, object], locale: str, *, allow_id: bool
) -> ItemSummary:
    """Return the summary of an item, the same rule for every list and every role.

    Args:
        config: The frozen settings.
        values: The item's public values, at least those of ``summary_columns``.
        locale: The language of the request, for the counts and the colon.
        allow_id: As in ``summary_columns``.
    """
    picked = pick_text(config, values, allow_id=allow_id)
    if picked is None:
        return ItemSummary(text=None, turn_count=None, speaker_count=None)
    speakers = {turn.speaker for turn in picked.turns if turn.speaker is not None}
    return ItemSummary(
        text=_cut(_wording(picked, locale), SUMMARY_MAX_LENGTH),
        turn_count=len(picked.turns) or None,
        speaker_count=len(speakers) or None,
    )


@dataclass(frozen=True, slots=True)
class SearchEntry:
    """What an item is found by, the same for everybody and in no language.

    Attributes:
        item_id: The dataset item.
        text: Its texts as ``searchable`` writes them, ``SEARCH_SEPARATOR`` between two.
        named: Whether a list shows the version's items by their ``id``.
        count: The number of its summary when that is "N items" or "K fields", else ``None``.
        count_kind: Which of the two it is; given together with ``count``.
    """

    item_id: uuid.UUID
    text: str = field(repr=False)
    named: bool
    count: int | None = None
    count_kind: Literal["items", "fields"] | None = None


def searchable(text: str) -> str:
    """Write a text the way it is compared, both what is stored and what somebody typed.

    A to Z lose their case here, so that the result depends on no database's idea of a letter.
    NUL, the separator and each half of a surrogate pair become U+FFFD.
    """
    return _lowered(text.replace(SEARCH_SEPARATOR, "\ufffd"))


def _lowered(text: str) -> str:
    # ``bytes.lower`` changes A to Z alone.
    return _NOT_STORABLE.sub("\ufffd", text).encode().lower().decode()


def search_columns(config: StoredSettings, *, named: bool) -> tuple[str, ...]:
    """Return the columns an item is found by; no other one is ever read for it.

    They are the inputs and the title when a summary may come from it, and the ``id`` exactly
    when the list shows it.

    Args:
        config: The frozen settings.
        named: Whether the list names its items by their ``id``.
    """
    columns = (name for name in summary_columns(config, allow_id=True) if name != ID_COLUMN)
    return (ID_COLUMN, *columns) if named else tuple(columns)


def search_entry(
    config: StoredSettings, item_id: uuid.UUID, values: Mapping[str, object], *, named: bool
) -> SearchEntry:
    """Return what an item is found by, from the same rule as ``summarise``.

    Every input counts, not only the one that sums the item up, and every turn of a thread. A
    turn is who speaks and the text with nothing between them (§篩選與搜尋 第 21 條).

    Args:
        config: The frozen settings.
        item_id: The item.
        values: Its public values, at least those of ``search_columns``.
        named: As in ``search_columns``.

    Raises:
        LookupError: The list names its items by their ``id`` and this one has none.
    """
    texts = [_whole_label(values)] if named else []
    thread = config.thread_field_map
    summary: PickedText | None = None
    for column in summary_columns(config, allow_id=True):
        if column == ID_COLUMN and not named:
            continue
        taken = _taken(column, values.get(column), _thread_in(column, thread))
        if summary is None and _sums_up(taken):
            summary = taken
        if taken is None or column == ID_COLUMN:
            continue
        said = [f"{turn.speaker or ''}{turn.text}" for turn in taken.turns]
        texts += [text for text in (taken.text or "", *said) if text.strip()]
    entry = _lowered(
        SEARCH_SEPARATOR.join(text.replace(SEARCH_SEPARATOR, "\ufffd") for text in texts)
    )
    if summary is not None and summary.items is not None:
        return SearchEntry(item_id, entry, named, summary.items, "items")
    if summary is not None and summary.fields is not None:
        return SearchEntry(item_id, entry, named, summary.fields, "fields")
    return SearchEntry(item_id, entry, named)


def numbers_searched(config: StoredSettings, values: Mapping[str, object]) -> set[str]:
    """Return the columns in which an item is found by a number itself, as a text or as who speaks.

    Args:
        config: The frozen settings.
        values: The item's values of ``search_columns``, with every number as a ``float``.
    """
    thread = config.thread_field_map
    return {
        column
        for column, value in values.items()
        if _is_a_number_itself(value, _thread_in(column, thread))
    }
