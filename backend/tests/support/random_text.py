"""Taking the random parts out of a text before a short number is looked for in it.

An identifier holds any three or four digits now and then, and a time holds ``1.5`` once in a
minute or so. A test that wants to know whether a number of its own got out would fail by chance.
"""

import re

__all__ = ["without_random"]

_RANDOM = re.compile(
    r"[0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12}"
    r"|\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?",
    re.IGNORECASE,
)


def without_random(text: str) -> str:
    """Return the text with ``-`` for every UUID, trace ID and ISO time in it."""
    return _RANDOM.sub("-", text)
