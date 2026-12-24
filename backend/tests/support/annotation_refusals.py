"""Every refusal of a write that does not depend on what the answer says (#1317, #1318)."""

import json
import uuid
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.task.schemas import ANNOTATION_REQUEST_MAX_BYTES
from tests.support.annotation_list import ok_data, set_task
from tests.support.annotation_workspace import QUEUE, part_path
from tests.support.annotation_world import World
from tests.support.annotation_writes import (
    ACTIONS,
    NOBODYS,
    put,
    send_write,
    write_body,
    write_path,
)
from tests.support.browser import Browser
from tests.support.task_list import set_task_cell

__all__ = ["refused_writes"]


async def refused_writes(
    world: World, engine: AsyncEngine, person: str, item: str, answers: list[dict[str, Any]]
) -> list[tuple[str, httpx.Response]]:
    """Come to every such refusal of both writes, and leave the task as it was.

    Args:
        world: The task.
        engine: The engine of the test, to take the right away and give it back.
        person: Who writes; an annotator of the task.
        item: One of his items.
        answers: Answers the item would take.

    Returns:
        What was tried and the response, in order. While the round is over the question is read
        as well, because its revision is the only one that gets that far.
    """
    browser, task_id = world.people[person], world.task_id
    good = write_body(answers)
    told: list[tuple[str, httpx.Response]] = []
    for action in ACTIONS:
        path = write_path(task_id, item, action)
        nowhere = write_path(task_id, uuid.UUID(int=1317), action)
        elsewhere = write_path(uuid.UUID(int=1317), item, action)
        large = b" " * (ANNOTATION_REQUEST_MAX_BYTES + 1)
        sent = json.dumps(good)
        told += [
            (f"{action}: forged", await put(browser, path, b"{}", csrf=False)),
            (f"{action}: too large", await put(browser, path, large)),
            (f"{action}: unreadable", await put(browser, path, b"{")),
            (f"{action}: one key more", await put(browser, path, json.dumps({**good, "x": 1}))),
            (f"{action}: no answers", await put(browser, path, b"{}")),
            (f"{action}: nowhere", await put(browser, nowhere, sent)),
            (f"{action}: another task", await put(browser, elsewhere, sent)),
            (f"{action}: a reviewer", await put(world.people["reviewer"], path, sent)),
            (f"{action}: nobody", await put(Browser(world.http), path, sent)),
        ]

    async def both(what: str, revision: str = NOBODYS) -> None:
        for action in ACTIONS:
            body = write_body(answers, revision)
            told.append(
                (f"{action}: {what}", await send_write(browser, task_id, item, action, body))
            )

    await set_task(world.db, task_id, status="waiting_iaa_confirmation")
    question = await browser.request(
        "GET", part_path(task_id, f"{QUEUE}/{item}"), params={"runType": "dry_run"}
    )
    told.append(("the round is over", question))
    await both("the round is over", ok_data(question)["answer"]["revision"])
    await set_task(world.db, task_id, status="dry_run_in_progress")
    await set_task_cell(engine, "annotator", "annotation.annotate", False)
    await both("the cell is off")
    await set_task_cell(engine, "annotator", "annotation.annotate", True)
    return told
