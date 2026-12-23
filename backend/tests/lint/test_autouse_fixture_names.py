"""No fixture below ``tests/`` takes the name of an autouse fixture of ``tests/conftest.py``.

pytest looks an autouse fixture up by its name, so a fixture of the same name in a test module
or in a deeper ``conftest.py`` silently replaces it there. A worker whose first test was in such
a module never had its PostgreSQL database created, and only then: any other first test hid it.
"""

import ast
from pathlib import Path

import pytest

TESTS = Path(__file__).resolve().parents[1]
ROOT = TESTS / "conftest.py"


def fixtures_of(source: str) -> dict[str, bool]:
    """Return the name of every fixture ``source`` defines, and whether it is autouse."""
    found: dict[str, bool] = {}
    for node in ast.walk(ast.parse(source)):
        if not isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
            continue
        for decorator in node.decorator_list:
            called = decorator.func if isinstance(decorator, ast.Call) else decorator
            if ast.unparse(called).split(".")[-1] != "fixture":
                continue
            options = {
                keyword.arg: keyword.value.value
                for keyword in (decorator.keywords if isinstance(decorator, ast.Call) else [])
                if isinstance(keyword.value, ast.Constant)
            }
            found[str(options.get("name", node.name))] = options.get("autouse") is True
    return found


def test_no_fixture_replaces_an_autouse_fixture_of_the_root_conftest() -> None:
    root = fixtures_of(ROOT.read_text(encoding="utf-8"))
    autouse = {name for name, always in root.items() if always}
    assert "own_postgres_database" in autouse

    replaced = {
        f"{path.relative_to(TESTS)}: {name}"
        for path in TESTS.rglob("*.py")
        if path != ROOT
        for name in autouse & fixtures_of(path.read_text(encoding="utf-8")).keys()
    }

    assert replaced == set()


@pytest.mark.parametrize(
    ("source", "expected"),
    [
        ("@pytest.fixture\ndef a(): ...", {"a": False}),
        ("@pytest.fixture(scope='session', autouse=True)\ndef a(): ...", {"a": True}),
        ("@pytest_asyncio.fixture(name='b')\nasync def a(): ...", {"b": False}),
        ("@fixture()\ndef a(): ...", {"a": False}),
        ("@pytest.mark.lint\ndef a(): ...", {}),
    ],
)
def test_the_reader_finds_every_form_of_a_fixture(source: str, expected: dict[str, bool]) -> None:
    assert fixtures_of(source) == expected
