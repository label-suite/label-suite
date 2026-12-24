"""How an item is named and summed up in a list of a stage.

The label is spec 04-01 §標記員視圖的清單 第 1、31 條 (Q45), the summary §文本摘要怎麼來
第 26–29、34、36 條. Pure functions; ``service/item_texts.py`` reads what they need. They look at
the shape of a value and never at a task, an output type or the name of a column (Hard Rule 5).
"""

import uuid
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from app.modules.task.item_fields import thread_value
from app.modules.task.task_settings_rules import StoredSettings
from app.modules.task.value_text import is_number, readable, scalar_text

__all__ = [
    "ID_COLUMN",
    "SAMPLE_LABEL_MAX_LENGTH",
    "SUMMARY_MAX_LENGTH",
    "ItemSummary",
    "PickedText",
    "RunItem",
    "Turn",
    "pick_text",
    "sample_label",
    "shows_a_number",
    "summarise",
    "summary_columns",
]

ID_COLUMN = "id"
"""The public column whose value names an item when every record of the dataset has one."""

SAMPLE_LABEL_MAX_LENGTH = 200
"""The most code points of a label before it is cut."""

SUMMARY_MAX_LENGTH = 1_000
"""The most code points of a summary before it is cut."""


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
    text = scalar_text(values.get(ID_COLUMN))
    if not text:
        raise LookupError("an item has no usable label although every one should")
    return _cut(text, SAMPLE_LABEL_MAX_LENGTH)


@dataclass(frozen=True, slots=True)
class Turn:
    """One turn of a thread: who spoke, ``None`` when nobody is named, and the whole text."""

    speaker: str | None = field(repr=False)
    text: str = field(repr=False)


@dataclass(frozen=True, slots=True)
class PickedText:
    """What an item is summed up by, whole and in no language; exactly one kind is filled.

    Attributes:
        column: The column it comes from.
        text: The value itself, when it is a text, a number or a boolean.
        turns: The turns of a thread whose first one has a text.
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


def _picked(
    column: str, value: object, thread: Mapping[str, str | None] | None
) -> PickedText | None:
    """Return what one value gives, or ``None`` when it gives no text."""
    if thread is not None:
        value = thread_value(thread, value)
    text = scalar_text(value)
    if text is not None:
        return PickedText(column, text=text) if text.strip() else None
    if isinstance(value, list) and value:
        turns = None if thread is None else _thread_turns(thread, value)
        if turns is None:
            return PickedText(column, items=len(value))
        return PickedText(column, turns=turns) if turns[0].text.strip() else None
    if isinstance(value, dict) and value:
        return PickedText(column, fields=len(value))
    return None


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
        is_thread = thread is not None and column == thread["column"]
        picked = _picked(column, values.get(column), thread if is_thread else None)
        if picked is not None:
            return picked
    return None


def shows_a_number(config: StoredSettings, values: Mapping[str, object], *, allow_id: bool) -> bool:
    """Return whether a summary would show a number itself, as its text or as who speaks.

    Only then does it need the number's spelling; a list or an object of numbers is counted.

    Args:
        config: The frozen settings.
        values: The item's public values with every number as a ``float``.
        allow_id: As in ``summary_columns``.
    """
    thread = config.thread_field_map
    for column in summary_columns(config, allow_id=allow_id):
        value = values.get(column)
        is_thread = thread is not None and column == thread["column"]
        if isinstance(value, float):
            return True
        if thread is not None and is_thread and isinstance(value, list):
            speaker = thread["speaker"]
            turns = (turn for turn in value if isinstance(turn, dict))
            if any(isinstance(turn.get(speaker), float) for turn in turns):
                return True
        if _picked(column, value, thread if is_thread else None) is not None:
            return False
    return False


def _in_words(count: int, locale: str, chinese: str, english: str) -> str:
    if locale == "zh-TW":
        return f"{count} {chinese}"
    return f"{count} {english}" if count == 1 else f"{count} {english}s"


def _wording(picked: PickedText, locale: str) -> str:
    if picked.text is not None:
        return picked.text
    if picked.turns:
        first = picked.turns[0]
        colon = "：" if locale == "zh-TW" else ": "
        return first.text if first.speaker is None else f"{first.speaker}{colon}{first.text}"
    if picked.items is not None:
        return _in_words(picked.items, locale, "筆資料", "item")
    return _in_words(picked.fields or 0, locale, "個欄位", "field")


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
