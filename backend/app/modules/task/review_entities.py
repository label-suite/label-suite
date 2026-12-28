"""The entities a correction can connect when the task marks none itself (annotation-review-unit).

Spec 04-02 §修正控制項的初始值要從哪裡來 第 3–8 條, §對話串資料的整合預覽 第 13 條.

They come from three places: what the annotator saw, the ends of the relations he submitted, and
the column the settings declare. Whether that column may be read at all is decided by
``prefill_sources``; here nothing knows where a name comes from, and none of it changes the
relations under review. Pure functions that look at the shape of a value and never at an output
type (Hard Rule 5).

A place that is known stays. A name without one is looked for in the text, and in a dialogue only
taken when it is there exactly once: which turn is meant is never guessed.
"""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from app.modules.task.answer_check import AnsweredItem
from app.modules.task.answer_diff import Mark
from app.modules.task.value_text import is_number, readable

__all__ = ["Named", "declared_names", "relation_ends", "selectable_entities", "shown_ends"]

_HEAD = 3
"""How many characters of a name are looked up first."""

_KNOWN = 16
"""How many places of a name in one text are remembered. The first ones can be taken by others, and
looking through the rest of the text again for each such name takes many seconds in a long one."""


@dataclass(frozen=True, slots=True)
class Named:
    """An entity without a place: its words and, when known, its type."""

    text: str = field(repr=False)
    label: str | None = field(default=None, repr=False)

    def mark(self, **place: int) -> Mark:
        """Return it as a mark, at ``place`` when it has one; a type nobody knows is left out."""
        label = {} if self.label is None else {"label": self.label}
        return {"text": self.text, **label, **place}


def relation_ends(value: Mapping[str, Any] | None) -> list[Mark]:
    """Return the subject and the object of every submitted relation, in order."""
    triples = [] if value is None else value["triples"]
    return [each[end] for each in triples for end in ("subject", "object")]


def _markable(item: AnsweredItem) -> Sequence[str]:
    """Return the texts a place can be in: without a pair or a dialogue it is the first input."""
    if item.places == "none":
        return ()
    return item.texts[:1] if item.places == "text" else item.texts


def _where(item: AnsweredItem, index: int) -> dict[str, int]:
    """Return the key that names one of the item's texts."""
    if item.places == "segment":
        return {"segment": index}
    return {"utterance": index + 1} if item.places == "utterance" else {}


def _whole(value: object) -> int | None:
    """Return a whole number, also one in its spelling, else ``None``."""
    if isinstance(value, bool) or not (isinstance(value, int | float) or is_number(value)):
        return None
    number = float(str(value))
    return int(number) if number.is_integer() else None


def _range(
    item: AnsweredItem, index: int | None, start: object, end: object
) -> tuple[int, int, int] | None:
    """Return a place with the index of its text, or ``None`` when the item does not have it."""
    first, last = _whole(start), _whole(end)
    if index is None or first is None or last is None or item.places == "none":
        return None
    is_there = 0 <= index < len(item.texts) and 0 <= first < last <= len(item.texts[index])
    return (index, first, last) if is_there else None


def _index(item: AnsweredItem, segment: object, utterance: int | None) -> int | None:
    """Return the index of the text a place names, or ``None`` when it names none."""
    if item.places == "text":
        return 0
    if item.places == "segment":
        return _whole(segment)
    return None if utterance is None else utterance - 1


def _shown_part(part: Mapping[str, Any], item: AnsweredItem) -> Mark | None:
    """Return a part of a prefilled relation as the page takes it; ``None`` when it does not."""
    position, turn = part["position"], part["utterance"]
    if position is None:
        is_there = item.places == "utterance" and turn is not None and turn <= len(item.texts)
        named = {"utterance": turn} if is_there else {}
        return {"text": part["text"], **named} if part["text"] else None
    place = _range(
        item, _index(item, position["segment"], turn), position["start"], position["end"]
    )
    if place is None:
        return None
    index, start, end = place
    words = item.texts[index][start:end]
    return {"text": words, "start": start, "end": end, **_where(item, index)}


def shown_ends(triples: Iterable[Mapping[str, Any]], item: AnsweredItem) -> list[Mark]:
    """Return the ends of the prefilled relations the annotator saw, in order.

    The page leaves a relation out when one of its places is not in the item or a part has no
    words; then the annotator did not see its ends either.

    Args:
        triples: The prefill, in the form the annotator gets it.
        item: The item.
    """
    ends: list[Mark] = []
    for each in triples:
        parts = [_shown_part(each[name], item) for name in ("first", "relation", "second")]
        first, relation, second = parts
        if first is not None and relation is not None and second is not None:
            ends += [first, second]
    return ends


def _words_at(entry: Mapping[str, Any], item: AnsweredItem, turns: Mapping[str, int]) -> str:
    """Return the words where an entry says it is; empty when that is nowhere."""
    written = entry.get("utterance")
    turn = turns.get(str(written)) if isinstance(written, str) else None
    index = _index(item, entry.get("segment"), turn)
    place = _range(item, index, entry.get("start"), entry.get("end"))
    return "" if place is None else item.texts[place[0]][place[1] : place[2]]


def declared_names(value: object, item: AnsweredItem, turns: Mapping[str, int]) -> list[Named]:
    """Return the entities a declared column names, in order.

    An entry is a text, or an object with a ``text`` and maybe a ``label``. One that has only
    offsets gives the words that are there. The offsets are not used for anything else, and an
    entry of any other form is passed over.

    Args:
        value: The value of the column as ``public_values`` gives it.
        item: The item.
        turns: The place, from 1, of each number only one turn has (``item_turns.turn_places``).
    """
    names: list[Named] = []
    for entry in value if isinstance(value, list) else ():
        label = None
        words: object = entry
        if isinstance(entry, dict):
            given = entry.get("label")
            label = readable(given) if type(given) is str and given else None
            words = entry["text"] if "text" in entry else _words_at(entry, item, turns)
        # A number is a text of its own type and no name.
        if type(words) is str and words:
            names.append(Named(readable(words), label))
    return names


type _Places = Mapping[str, Sequence[tuple[int, int]]]
"""Where names begin: the index of the text and the character."""


def _first_places(texts: Sequence[str], names: Iterable[str], *, is_dialogue: bool) -> _Places:
    """Return where each name begins, in order: ``_KNOWN`` in each text, or two in a whole dialogue.

    All names are looked for in one walk: one walk for each takes many seconds in a long text.
    """
    heads: dict[str, dict[int, set[str]]] = {}
    for name in names:
        heads.setdefault(name[:_HEAD], {}).setdefault(len(name), set()).add(name)
    if not heads:
        return {}
    sizes = {len(head) for head in heads}
    found: dict[str, list[tuple[int, int]]] = {}
    for index, text in enumerate(texts):
        for start in range(len(text)):
            for size in sizes:
                for length, alike in heads.get(text[start : start + size], {}).items():
                    name = text[start : start + length]
                    if name not in alike:
                        continue
                    known = found.setdefault(name, [])
                    many = 2 if is_dialogue else _KNOWN
                    if len(known) < many or (not is_dialogue and known[-many][0] != index):
                        known.append((index, start))
    return found


class _Entities:
    """The list as it grows; every text remembers its names and the characters that are taken."""

    def __init__(self, item: AnsweredItem) -> None:
        self._item = item
        self._texts = _markable(item)
        self._taken = [bytearray(len(text)) for text in self._texts]
        self._named: list[set[str]] = [set() for _ in self._texts]
        self._places: set[tuple[int, int, int]] = set()
        self._unplaced: set[tuple[str, int | None]] = set()
        self._words: set[str] = set()
        self.found: list[Mark] = []

    def _add(self, mark: Mark) -> None:
        self.found.append(mark)
        self._words.add(mark["text"])

    def add_placed(self, mark: Mark) -> None:
        """Add an entity that knows its place, once for each place."""
        index = mark["utterance"] - 1 if "utterance" in mark else mark.get("segment", 0)
        place = (index, mark["start"], mark["end"])
        if place in self._places:
            return
        self._places.add(place)
        if index < len(self._texts):
            self._taken[index][place[1] : place[2]] = b"\x01" * (place[2] - place[1])
            self._named[index].add(mark["text"])
        self._add(mark)

    def keep(self, mark: Mark) -> None:
        """Add an entity that has no place, once for the same words."""
        turn = mark.get("utterance")
        key = (mark["text"], turn)
        known = self._words if turn is None else self._named[turn - 1]
        if key in self._unplaced or mark["text"] in known:
            return
        self._unplaced.add(key)
        self._add(mark)

    def _place(self, named: Named, index: int, start: int) -> None:
        end = start + len(named.text)
        self.add_placed(named.mark(start=start, end=end, **_where(self._item, index)))

    def _is_free(self, index: int, start: int, length: int) -> bool:
        return self._taken[index].find(1, start, start + length) < 0

    def _free_after(self, name: str, index: int, start: int) -> int:
        """Return the next free place of a name after ``start``, or -1."""
        text = self._texts[index]
        while (start := text.find(name, start + 1)) >= 0:
            if self._is_free(index, start, len(name)):
                return start
        return -1

    def place_in_each(self, named: Named, firsts: Sequence[tuple[int, int]]) -> None:
        """Place the name in each text that has it but no entity of these words."""
        for index in range(len(self._texts)):
            if named.text in self._named[index]:
                continue
            starts = [at for place, at in firsts if place == index]
            start = next((at for at in starts if self._is_free(index, at, len(named.text))), -1)
            if start < 0 and len(starts) == _KNOWN:
                start = self._free_after(named.text, index, starts[-1])
            if start >= 0:
                self._place(named, index, start)

    def place_once(self, named: Named, firsts: Sequence[tuple[int, int]], turn: int | None) -> None:
        """Place the name where it is, when that is one place in all turns and in ``turn``."""
        if len(firsts) != 1 or named.text in self._words:
            return
        [(index, start)] = firsts
        if turn in (None, index + 1) and self._is_free(index, start, len(named.text)):
            self._place(named, index, start)


def selectable_entities(
    shown: Sequence[Mark], submitted: Sequence[Mark], declared: Sequence[Named], item: AnsweredItem
) -> tuple[Mark, ...]:
    """Return every entity to choose from, each once.

    Args:
        shown: What the annotator saw (``shown_ends``).
        submitted: The ends of the submitted relations (``relation_ends``); not changed.
        declared: What the declared column names (``declared_names``).
        item: The item as an answer is compared with it.

    Returns:
        First those with a place, in the order they came, then the names that were looked for.
        One that is nowhere has its words and no place.
    """
    entities = _Entities(item)
    unplaced: list[Mark] = []
    for mark in (*shown, *submitted):
        if "start" in mark:
            entities.add_placed(mark)
        else:
            unplaced.append(mark)
    names: list[tuple[Mark | None, Named]] = [
        *((mark, Named(mark["text"], mark.get("label"))) for mark in unplaced),
        *((None, named) for named in declared),
    ]
    is_dialogue = item.places == "utterance"
    wanted = {named.text for _, named in names}
    places = _first_places(_markable(item), wanted, is_dialogue=is_dialogue)
    for own, named in names:
        firsts = places.get(named.text, ())
        if is_dialogue:
            entities.place_once(named, firsts, None if own is None else own.get("utterance"))
        else:
            entities.place_in_each(named, firsts)
        entities.keep(named.mark() if own is None else own)
    return tuple(entities.found)
