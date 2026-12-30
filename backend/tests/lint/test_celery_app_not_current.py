"""No Celery app a test makes becomes the current one of the process (#1350).

``Celery("name")`` does unless it is told not to, and stays it: whatever later asks the process for
its app gets that one, in a test that only fails behind the other.
"""

import ast
from pathlib import Path

import pytest

TESTS = Path(__file__).resolve().parents[1]


def taking_over(source: str) -> list[int]:
    """Return the lines that make a ``Celery`` app without ``set_as_current=False``."""
    return [
        node.lineno
        for node in ast.walk(ast.parse(source))
        if isinstance(node, ast.Call)
        and ast.unparse(node.func).split(".")[-1] == "Celery"
        and "set_as_current=False" not in map(ast.unparse, node.keywords)
    ]


def test_no_test_replaces_the_current_celery_app() -> None:
    assert [
        f"{path.relative_to(TESTS)}:{line}"
        for path in sorted(TESTS.rglob("*.py"))
        for line in taking_over(path.read_text(encoding="utf-8"))
    ] == []


@pytest.mark.parametrize(
    ("source", "lines"),
    [
        ('Celery("probe")', [1]),
        ('app = celery.Celery("probe", set_as_current=True)', [1]),
        ('app = Celery("probe", set_as_current=False)', []),
        ("app = create_celery_app(settings)", []),
    ],
)
def test_the_check_tells_them_apart(source: str, lines: list[int]) -> None:
    assert taking_over(source) == lines
