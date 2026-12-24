"""Downloads that wait for a place to be verified, held by the test (export-files 6.7).

``half_way`` lets something happen once a client has received the first block of a file.

The test takes the places of ``app.state.export_verification_limiter`` itself and leaves the
limiter as it is, so what waits is what the production code lets wait.
"""

import asyncio
from collections.abc import AsyncIterator, Callable, Coroutine
from contextlib import asynccontextmanager
from typing import Any

import httpx
from anyio import CapacityLimiter
from fastapi import FastAPI
from starlette.types import ASGIApp, Message, Receive, Scope, Send

__all__ = ["WAIT_SECONDS", "half_way", "held_places", "queued", "until_waiting"]

WAIT_SECONDS = 20.0


async def until_waiting(limiter: CapacityLimiter, number: int) -> None:
    """Return once this many downloads wait for a place."""
    for _ in range(int(WAIT_SECONDS / 0.01)):
        if limiter.statistics().tasks_waiting == number:
            return
        await asyncio.sleep(0.01)
    raise TimeoutError(f"{limiter.statistics().tasks_waiting} downloads wait, not {number}")


@asynccontextmanager
async def held_places(app: FastAPI) -> AsyncIterator[CapacityLimiter]:
    """Hold every place of the app; they are free again at the end."""
    limiter: CapacityLimiter = app.state.export_verification_limiter
    borrowers = [object() for _ in range(int(limiter.total_tokens))]
    for borrower in borrowers:
        await limiter.acquire_on_behalf_of(borrower)
    try:
        yield limiter
    finally:
        for borrower in borrowers:
            limiter.release_on_behalf_of(borrower)


@asynccontextmanager
async def queued(
    app: FastAPI, *downloads: Callable[[], Coroutine[Any, Any, httpx.Response]]
) -> AsyncIterator[list[asyncio.Task[httpx.Response]]]:
    """Let the downloads wait while the body runs; they are done at the end, in their order."""
    running: list[asyncio.Task[httpx.Response]] = []
    async with held_places(app) as limiter:
        for number, download in enumerate(downloads, start=1):
            running.append(asyncio.create_task(download()))
            await until_waiting(limiter, number)
        yield running
        assert not any(task.done() for task in running)
    async with asyncio.timeout(WAIT_SECONDS):
        await asyncio.gather(*running)


def half_way(app: ASGIApp, act: Callable[[], Coroutine[Any, Any, None]]) -> ASGIApp:
    """Return the app with ``act`` run after the first block of each body was sent."""

    async def slowed(scope: Scope, receive: Receive, send: Send) -> None:
        blocks: list[int] = []

        async def watched(message: Message) -> None:
            await send(message)
            if message["type"] == "http.response.body":
                blocks.append(len(message["body"]))
                if len(blocks) == 1:
                    await act()

        await app(scope, receive, watched)

    return slowed
