"""The turns of a dialogue as an annotator reads them (spec 04-02 §對話串資料的整合預覽; D1, D12).

This is the one place that says how many turns there are, what each is called and which one it
answers; the page and the check of an answer both use what it returns. It gives four values of a
turn and has no place for anything else, so a member the settings do not point at never gets out,
nor that there is one (Hard Rule 6). The left column has a rule of its own (``item_summary``).
"""

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field

from app.modules.task.value_text import readable, scalar_text

__all__ = ["BLANKS", "ItemTurn", "item_turns", "turn_places"]

BLANKS = "\t\n\u000b\u000c\r                  　﻿"
"""What JavaScript's ``trim()`` removes; ``str.strip()`` without it removes another set. The
dataset module has the same list, which this module may not import; a test compares them."""


@dataclass(frozen=True, slots=True)
class ItemTurn:
    """One turn.

    Attributes:
        text: The whole text; empty without one.
        speaker: Who speaks, or ``None`` when nobody is named.
        number: What it is called: the number the data gives it, else its place from 1. Two
            turns can have the same one, so it never tells which turn is meant.
        reply_to: The number of another turn it answers, or ``None``.
    """

    text: str = field(repr=False)
    speaker: str | None = field(repr=False)
    number: str = field(repr=False)
    reply_to: str | None = field(repr=False)


def _member(turn: object, name: str | None) -> str | None:
    """Return a named member as text; ``None`` when there is none, whatever the reason."""
    if name is None or not isinstance(turn, dict):
        return None
    text = scalar_text(turn.get(name))
    return None if text is None else readable(text)


def _named(turn: object, name: str | None) -> str | None:
    """Return a named member, or ``None`` when it is blank."""
    text = _member(turn, name)
    return text if text is not None and text.strip(BLANKS) else None


def item_turns(thread: Mapping[str, str | None], value: object) -> tuple[ItemTurn, ...] | None:
    """Return the turns of a dialogue, every element of the list in its order.

    Args:
        thread: The stored thread columns.
        value: The value of the thread column.

    Returns:
        One turn per element, also for one that has no text or is no object, as soon as any of
        them has a text; blanks are a text. No turn at all when none has, whatever is in the
        list: there is nothing to mark then, and half a million empty turns stop a browser.
        ``None`` when the value is no list or an empty one.
    """
    if not isinstance(value, list) or not value:
        return None
    text_name, speaker_name = thread["text"], thread["speaker"]
    if not any(_member(turn, text_name) for turn in value):
        return ()
    number_name, reply_name = thread["turn_id"], thread["reply_to"]
    numbers = [_named(turn, number_name) or str(place) for place, turn in enumerate(value, start=1)]
    known = frozenset(numbers)
    turns: list[ItemTurn] = []
    for turn, number in zip(value, numbers, strict=True):
        reply_to = _named(turn, reply_name)
        is_reply = reply_to != number and reply_to in known
        turns.append(
            ItemTurn(
                _member(turn, text_name) or "",
                _named(turn, speaker_name),
                number,
                reply_to if is_reply else None,
            )
        )
    return tuple(turns)


def turn_places(turns: Sequence[ItemTurn]) -> Mapping[str, int]:
    """Return the place, from 1, of every number that only one turn has."""
    times = Counter(turn.number for turn in turns)
    return {
        turn.number: place for place, turn in enumerate(turns, start=1) if times[turn.number] == 1
    }
