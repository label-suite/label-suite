"""Finding many names in a text in one walk (annotation-review-unit).

One automaton holds all names (Aho-Corasick): a character moves it to the longest beginning of a
name that ends there, and from it a link leads to each shorter name that ends there as well. So
the walk costs what the text is long, whatever the names have in common. A name that was found
often enough is taken out of the links, or names within names would be told at every character
once for each of them.

Building it costs what all names together are long, in time and in memory, once per search.
"""

from collections.abc import Iterable, Iterator, Sequence
from itertools import count, repeat

__all__ = ["NameSearch"]

type Places = dict[str, list[tuple[int, int]]]

_CHARACTERS = 0x110000
"""How many characters there are; a step is looked up by its state and its character in one."""


class NameSearch:
    """An automaton that finds every one of some names.

    Args:
        names: What to look for; an empty one is nowhere.
    """

    def __init__(self, names: Iterable[str]) -> None:
        self._steps: dict[int, int] = {}
        self._names: list[str | None] = [None]
        self._fails = [0]
        for name in names:
            if name:
                self._add(name)
        self._links = [0] * len(self._names)
        self._connect()

    def _add(self, name: str) -> None:
        steps, state = self._steps, 0
        for character in name:
            step = state * _CHARACTERS + ord(character)
            following = steps.get(step)
            if following is None:
                following = steps[step] = len(self._names)
                self._names.append(None)
                self._fails.append(0)
            state = following
        self._names[state] = name

    def _connect(self) -> None:
        """Give each state its fallback, the longest proper ending that is a state as well.

        A state comes after those that are shorter: its fallback is one of them.
        """
        for step, state in self._by_length():
            before, character = divmod(step, _CHARACTERS)
            if before:
                self._fails[state] = self._next(self._fails[before], character)
            named = self._names[state] is not None
            self._links[state] = state if named else self._links[self._fails[state]]

    def _by_length(self) -> Iterator[tuple[int, int]]:
        """Yield every step with the state it leads to, those of the shortest beginnings first."""
        lengths = [0] * len(self._names)
        # A state is made after the one it is reached from, so its length is known in this order.
        for step, state in self._steps.items():
            lengths[state] = lengths[step // _CHARACTERS] + 1
        yield from sorted(self._steps.items(), key=lambda each: lengths[each[1]])

    def _next(self, state: int, character: int) -> int:
        """Return where a character leads from a state."""
        steps = self._steps
        while (following := steps.get(state * _CHARACTERS + character)) is None:
            if not state:
                return 0
            state = self._fails[state]
        return following

    def places(
        self, texts: Sequence[str], many: int, taken: Sequence[bytes | bytearray] | None = None
    ) -> Places:
        """Return where each name begins, in order: the index of the text and the character.

        Args:
            texts: The texts, which are looked through one after the other.
            many: After how many places a name is not looked for any more.
            taken: For each text, which characters no name may have. Without it they are all free.
        """
        found: Places = {}
        links = _Links(self._links, self._fails)
        for index, text in enumerate(texts):
            closed: Iterable[int] = repeat(0) if taken is None else taken[index]
            state = 0
            for end, character, is_taken in zip(count(1), text, closed, strict=False):
                if is_taken:
                    state = 0
                    continue
                state = self._next(state, ord(character))
                named = links.first(state)
                while named:
                    name = self._names[named] or ""
                    known = found.setdefault(name, [])
                    known.append((index, end - len(name)))
                    if len(known) == many:
                        links.leave_out(named)
                    named = links.first(self._fails[named])
        return found


class _Links:
    """From each state to the longest name that ends there and is still looked for; 0 for none."""

    def __init__(self, links: Sequence[int], fails: Sequence[int]) -> None:
        self._links = list(links)
        self._fails = fails

    def first(self, state: int) -> int:
        """Return the name of a state, and let every state on the way lead to it directly."""
        links = self._links
        name = state
        while links[name] != name:
            name = links[name]
        while links[state] != name:
            links[state], state = name, links[state]
        return name

    def leave_out(self, name: int) -> None:
        """Stop looking for a name: what led to it leads to the next shorter one."""
        self._links[name] = self._links[self._fails[name]]
