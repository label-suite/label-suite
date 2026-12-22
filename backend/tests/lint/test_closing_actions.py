"""Only ``ClosingActionRunner`` makes a ``LockedRun``.

A repository method that stores a closing result takes a ``LockedRun``, which stands for "the task
is locked and this run is in progress". Anybody who could make one could store a result without
the lock, and two people finishing the last two pieces would leave the round open for ever. The
check reads the task module with ``ast``: outside the runner the name may only be imported and
used in an annotation. It cannot see a method that does not ask for a ``LockedRun`` at all; the
shared race test and the review are for that.
"""

import ast
from pathlib import Path

import pytest

NAME = "LockedRun"
MODULE = Path(__file__).resolve().parents[2] / "app" / "modules" / "task"
RUNNER = MODULE / "service" / "closing_actions.py"
DEFINITION = MODULE / "closing.py"


def _names_of(tree: ast.Module) -> set[str]:
    """Return what the file calls ``LockedRun``: its own name and every alias."""
    names = {NAME}
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom):
            names |= {alias.asname for alias in node.names if alias.name == NAME and alias.asname}
    return names


def _in_types(tree: ast.Module) -> set[int]:
    """Return the ids of every node in an annotation or between ``[]``, as in ``Callable[...]``."""
    typed: list[ast.expr] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.arg) and node.annotation is not None:
            typed.append(node.annotation)
        elif isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef) and node.returns is not None:
            typed.append(node.returns)
        elif isinstance(node, ast.AnnAssign):
            typed.append(node.annotation)
        elif isinstance(node, ast.Subscript):
            typed.append(node.slice)
    return {id(inner) for each in typed for inner in ast.walk(each)}


def made_at(source: str) -> list[int]:
    """Return the lines where ``source`` uses ``LockedRun`` as a value: calls it or hands it on."""
    tree = ast.parse(source)
    names, typed = _names_of(tree), _in_types(tree)
    return [
        node.lineno
        for node in ast.walk(tree)
        if id(node) not in typed
        and (
            (isinstance(node, ast.Name) and node.id in names)
            or (isinstance(node, ast.Attribute) and node.attr == NAME)
        )
    ]


def test_only_the_runner_makes_a_locked_run() -> None:
    found = {
        str(path.relative_to(MODULE)): lines
        for path in sorted(MODULE.rglob("*.py"))
        if path not in (RUNNER, DEFINITION) and (lines := made_at(path.read_text("utf-8")))
    }

    assert found == {}, "only ClosingActionRunner.run may make a LockedRun; give it your write"
    assert len(made_at(RUNNER.read_text("utf-8"))) == 1


@pytest.mark.parametrize(
    "line",
    [
        "locked = LockedRun(task_id, run_id, 'dry_run', membership_id, now)",
        "locked = closing.LockedRun(task_id, run_id, 'dry_run', membership_id, now)",
        "locked = Held(task_id, run_id, 'dry_run', membership_id, now)",
        "make = partial(LockedRun, task_id, run_id)",
    ],
)
def test_every_way_of_making_one_is_found(line: str) -> None:
    source = f"from app.modules.task.closing import LockedRun, LockedRun as Held\n{line}\n"

    assert made_at(source) == [2]


def test_naming_the_type_is_allowed() -> None:
    source = """\
from collections.abc import Awaitable, Callable

from app.modules.task.closing import LockedRun

Write = Callable[[LockedRun], Awaitable[None]]


async def submit(locked: LockedRun, write: Write) -> LockedRun:
    held: LockedRun = locked
    return held
"""

    assert made_at(source) == []
