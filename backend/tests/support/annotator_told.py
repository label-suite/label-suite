"""Everything one annotator is told about an item he has submitted, to compare two tasks (#1319).

``visit`` submits an item, lets something happen to its unit, and then reads and tries whatever
there is to read and try in both languages. What two annotators were told is compared without
identifiers and times, and is never sorted (Hard Rule 6).
"""

import json
import re
import uuid
from collections.abc import Awaitable, Callable
from typing import Any

import httpx

from tests.support.annotation_list import TASKS, acting_path, ok_data
from tests.support.annotation_workspace import FRAME, QUEUE
from tests.support.annotation_writes import ACTIONS, label
from tests.support.leak_scan import said
from tests.support.review_floor import Floor

__all__ = ["LOCALES", "Change", "Told", "read_everything", "rewritten", "visit"]

LOCALES = ("zh-TW", "en")
_RANDOM = re.compile(r"[0-9a-f]{8}-?(?:[0-9a-f]{4}-?){3}[0-9a-f]{12}")
_TIME = re.compile(r"\d{4}-\d\d-\d\dT[\d:.]+Z")

type Change = Callable[[Floor, uuid.UUID], Awaitable[None]]
"""What happens to the unit of a submitted slot."""


class Told:
    """Everything one annotator was told, whole and as it is compared."""

    def __init__(self) -> None:
        self.whole: list[str] = []

    def keep(self, response: httpx.Response) -> httpx.Response:
        """Keep a response and return it."""
        self.whole.append(said(response))
        return response

    def alike(self) -> list[str]:
        """Return the answers without identifiers and times."""
        return [_TIME.sub("@", _RANDOM.sub("-", each)) for each in self.whole]


async def read_everything(floor: Floor, slot: uuid.UUID, told: Told, locale: str) -> None:
    """Open the item and everything else in which its state could show."""
    told.keep(await floor.question(slot, locale=locale))
    browser, task_id = floor.holders[slot].browser, floor.ready.id
    headers = {"Accept-Language": locale}
    for part in (FRAME, QUEUE, "annotation-items", "annotation-task"):
        path = acting_path(task_id, "annotator", part)
        params = {"runType": floor.kind}
        told.keep(await browser.request("GET", path, params=params, headers=headers))
    told.keep(await browser.request("GET", TASKS, headers=headers))


async def visit(
    floor: Floor,
    slot: uuid.UUID,
    change: Change,
    answer: Callable[[str], dict[str, Any]] = label,
) -> Told:
    """Do everything there is to do with a submitted item once ``change`` was made to its unit.

    Args:
        floor: The task; nobody has written anything to the slot.
        slot: The slot, as whoever holds it.
        change: What happens to its unit after it was submitted.
        answer: Makes an answer of one of the words that are sent.
    """
    told = Told()
    told.keep(await floor.question(slot))
    told.keep(await floor.write(slot, answer("positive"), action="draft"))
    ok_data(told.keep(await floor.write(slot, answer("positive"))))
    await change(floor, slot)
    for locale, word in zip(LOCALES, ("neutral", "negative"), strict=True):
        await read_everything(floor, slot, told, locale)
        for action in ACTIONS:
            told.keep(await floor.write(slot, answer(word), action=action, locale=locale))
        told.keep(await floor.write(slot, answer("positive"), locale=locale))
        await read_everything(floor, slot, told, locale)
    return told


def rewritten(response: httpx.Response, change: Callable[[dict[str, Any]], None]) -> None:
    """Let a response that was read say something else, to show that a comparison notices."""
    body = response.json()
    change(body)
    response._content = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode()
