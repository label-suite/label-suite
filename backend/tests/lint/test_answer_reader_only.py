"""What counts answers only counts (reviewer-list-rows D4).

Covers "審核清單讀作答只有一個出口" of the spec backend-code-boundaries.

``answer_statistics.py`` and ``answer_names.py`` are used by two pages, each of which decides for
itself who may see a number. They must not be able to read an answer, to ask who is looking or to
write a response, so they may not import a service, a repository, a schema, a model or the database,
and neither may anything they import from the task module.
"""

import pytest

from tests.support.reader_reach import names_in, parsed, program, reachable

COUNTS = ("answer_names.py", "answer_statistics.py")
"""What computes. #1258 adds ``answer_bands.py``."""

LAYERS = ("models/", "repository/", "router/", "schemas/", "service/")
DATABASE = frozenset({"sqlalchemy", "fastapi", "db"})


def reached_too_far(files: dict[str, str]) -> list[str]:
    """Return each layer or package one of these files comes to, with the file that imports it."""
    reached = reachable(files, COUNTS, {})
    found = [
        f"{path}: {layer}" for path in sorted(reached) for layer in LAYERS if path.startswith(layer)
    ]
    for path in sorted(reached):
        imported = {
            name
            for node in parsed(files[path]).body
            if type(node).__name__.startswith("Import")
            for name in names_in(node)
        }
        found += [f"{path}: {name}" for name in sorted(imported & DATABASE)]
    return found


def test_what_counts_answers_imports_no_layer_and_no_database() -> None:
    files = program()

    assert set(COUNTS) <= set(files)
    assert reached_too_far(files) == []


@pytest.mark.parametrize("counts", COUNTS)
@pytest.mark.parametrize(
    ("line", "found"),
    [
        ("from app.modules.task.repository.review_units import review_units", "repository/"),
        ("from app.modules.task.service.answer_access import AnswerReader", "service/"),
        ("from app.modules.task.schemas import TaskItem", "schemas/"),
        ("from app.modules.task.models import AnnotationRecord", "models/"),
        ("from sqlalchemy import select", "sqlalchemy"),
        ("from app.core.db import get_db", "db"),
    ],
)
def test_every_layer_is_found_directly_and_behind_a_neutral_name(
    counts: str, line: str, found: str
) -> None:
    """Scenario: 審核清單的越界都被擋下, for the computation."""
    files = program()
    # The names do not have to exist: imports are read and never run.
    files["service/answer_access.py"] = "AnswerReader = None\n"
    direct = files | {counts: f"{files[counts]}\n{line}\n"}
    behind = files | {
        counts: f"{files[counts]}\nfrom app.modules.task.handy import anything\n",
        "handy.py": f"{line}\n",
    }

    for changed in (direct, behind):
        assert any(each.endswith(f": {found}") for each in reached_too_far(changed))
