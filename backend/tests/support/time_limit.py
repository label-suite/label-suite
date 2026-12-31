"""Hooks that make a test over its time limit say which one it is (issue #1553).

The limit is pytest's own: ``faulthandler_timeout`` with ``faulthandler_exit_on_timeout`` in
``pyproject.toml`` prints the stacks of all threads and ends the process, even when the interpreter
is stuck in C code. Two things are missing there, and these hooks add them. They work with and
without ``pytest -n``: what they write goes where the stacks go, past any capturing.

- The stacks of an async test hold only the event loop, never the test. So a moment before the
  limit the test's name is written, with where each asyncio task waits.
- pytest drops the limit once a test has failed, so a teardown that then hangs would run on until
  the CI job is cancelled. The limit starts again there. Ending the process skips pytest's
  summary, so the reason of the failure is written with the name.
"""

import asyncio
import faulthandler
import gc
import io
import os
import threading
from collections.abc import Generator
from typing import Any

import pytest
from _pytest.faulthandler import fault_handler_stderr_fd_key

_AHEAD_SECONDS = 5.0
"""How long before the limit the name is written; at most half of the limit."""


_failures_key = pytest.StashKey[list[str]]()
"""Why a test has failed so far, until its name is written; no key means it has been."""


def _limit(config: pytest.Config) -> float:
    return float(config.getini("faulthandler_timeout") or 0)


def _tell(item: pytest.Item, limit: float) -> None:
    said = io.StringIO()
    said.write(f"\nTest over its time limit of {limit:g} s: {item.nodeid}\n")
    failures = item.stash[_failures_key]
    said.write("".join(failures))
    # From here on a failure is written when it happens.
    del item.stash[_failures_key]
    # Every loop of the process; asyncio.all_tasks only knows the loop it is asked about.
    for task in [each for each in gc.get_objects() if isinstance(each, asyncio.Task)]:
        if not task.done():
            task.print_stack(file=said)
    os.write(item.config.stash[fault_handler_stderr_fd_key], said.getvalue().encode())


@pytest.hookimpl(wrapper=True)
def pytest_runtest_protocol(item: pytest.Item) -> Generator[None, Any, Any]:
    """Write the name of ``item`` when it is about to reach the limit, in any of its phases."""
    limit = _limit(item.config)
    if limit <= 0:
        return (yield)
    item.stash[_failures_key] = []
    timer = threading.Timer(limit - min(_AHEAD_SECONDS, limit / 2), _tell, (item, limit))
    timer.daemon = True
    timer.start()
    try:
        return (yield)
    finally:
        timer.cancel()


@pytest.hookimpl(trylast=True)
def pytest_exception_interact(
    node: pytest.Item | pytest.Collector, call: pytest.CallInfo[Any]
) -> None:
    """Start the limit again after a failure, for the teardown; ``--pdb`` waits for a person."""
    limit = _limit(node.config)
    if limit > 0 and isinstance(node, pytest.Item) and not node.config.getoption("usepdb"):
        stderr = node.config.stash[fault_handler_stderr_fd_key]
        faulthandler.dump_traceback_later(
            limit,
            file=stderr,
            exit=bool(node.config.getini("faulthandler_exit_on_timeout")),
        )
        if call.excinfo is None:
            return
        crash = call.excinfo.traceback[-1]
        failure = (
            f"It had failed in {call.when} at {crash.path}:{crash.lineno + 1}: "
            f"{call.excinfo.exconly(tryshort=True)}\n"
        )
        if _failures_key in node.stash:
            node.stash[_failures_key].append(failure)
        else:
            os.write(stderr, failure.encode())
