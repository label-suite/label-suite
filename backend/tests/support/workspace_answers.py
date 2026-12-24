"""Everything the annotation workspace answers a person, to compare two tasks byte by byte.

Nothing here sorts: an order that tells the test set has to show (Hard Rule 6).
"""

import re
import uuid
from typing import Any

import httpx

from tests.support.annotation_workspace import FRAME, QUEUE, part_path
from tests.support.annotation_world import RECORDS, STAGES, World
from tests.support.leak_scan import said

__all__ = [
    "CHANGEABLE",
    "PAGE",
    "UNKNOWN",
    "Answers",
    "plain",
    "without_other_roles",
    "workspace_answers",
]

LOCALES = ("zh-TW", "en")
PAGE = 5
UNKNOWN = uuid.UUID(int=1279)
"""An item that does not exist."""

type Answers = dict[str, str]

_LENGTH = re.compile(r"\('content-length', '\d+'\), ")
_GUIDELINE = re.compile(r'"guidelineId":"[0-9a-f-]{36}"')
_REVISION = re.compile(r'"revision":"[0-9a-f]{32}:[0-9a-f-]+:\d+"')


def plain(response: httpx.Response, task_id: uuid.UUID) -> str:
    """Return all a response says, with the task, the time and the trace made the same.

    So are the revision of an answer, which names the slot and the record, and the guideline's
    version: they are random.
    """
    body = response.json()
    text = said(response)
    for value in (str(task_id), body["timestamp"], body["traceId"]):
        text = text.replace(value, "-")
    text = _GUIDELINE.sub('"guidelineId":"-"', text)
    return _REVISION.sub('"revision":"-"', text)


CHANGEABLE = {can: f'"changeableAfterSubmission":{str(can).lower()}' for can in (True, False)}
"""How a question says whether its answer can change after it is submitted."""


def without_other_roles(told: Answers) -> Answers:
    """Return the answers as somebody gets them who has no other role in the task.

    Whether an answer can change once it is submitted is the one thing another role shows in,
    and with it the length of the response.
    """
    return {
        name: _LENGTH.sub("", text.replace(CHANGEABLE[False], CHANGEABLE[True]))
        for name, text in told.items()
    }


async def workspace_answers(world: World, person: str) -> Answers:
    """Return everything the workspace answers a person, by what was asked, refusals too."""
    items = await world.drawn()
    asked: list[tuple[str, dict[str, Any]]] = []
    for stage in STAGES:
        asked.append((FRAME, {"runType": stage}))
        asked += [(FRAME, {"runType": stage, "datasetItemId": item}) for item in items]
        asked += [
            (QUEUE, {"runType": stage, "limit": PAGE, "offset": offset})
            for offset in range(0, RECORDS + PAGE, PAGE)
        ]
        asked += [(f"{QUEUE}/{item}", {"runType": stage}) for item in [*items, str(UNKNOWN)]]
    asked += [(FRAME, {}), (QUEUE, {"runType": "dry_run", "limit": 0}), (f"{QUEUE}/{items[0]}", {})]
    told = {}
    for locale in LOCALES:
        for part, params in asked:
            response = await world.people[person].request(
                "GET",
                part_path(world.task_id, part),
                params=params,
                headers={"Accept-Language": locale},
            )
            told[f"{locale} {part} {params}"] = plain(response, world.task_id)
    return told
