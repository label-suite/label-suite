"""The item of a review unit is written in one place, from its slot (clarification Q11).

No constraint holds the two together, so the only statement that adds a unit copies the item from
the slot itself, and nothing changes it afterwards. That the values agree is checked where units
are really added: ``test_review_assignment_submit.py`` and ``test_review_unit_migration.py``.
"""

import ast
from pathlib import Path

import pytest

APP = Path(__file__).resolve().parents[2] / "app"
WRITER = "modules/task/repository/review_hand_out.py"
MODEL = "AnnotationReviewUnit"


def _writes(source: str) -> list[int]:
    """Return the lines that make a unit, insert one, or set the item of some."""
    found = []
    for node in ast.walk(ast.parse(source)):
        if not isinstance(node, ast.Call):
            continue
        name = node.func.id if isinstance(node.func, ast.Name) else ""
        first = node.args[0] if node.args else None
        inserts = name == "insert" and isinstance(first, ast.Name) and first.id == MODEL
        said = ast.unparse(node)
        sets = (
            isinstance(node.func, ast.Attribute)
            and node.func.attr == "values"
            and any(each.arg == "dataset_item_id" for each in node.keywords)
            and (f"update({MODEL})" in said or "update(unit)" in said)
        )
        if name == MODEL or inserts or sets:
            found.append(node.lineno)
    return sorted(found)


def test_one_statement_of_the_application_adds_a_unit() -> None:
    found = {
        path.relative_to(APP).as_posix(): lines
        for path in sorted(APP.rglob("*.py"))
        if (lines := _writes(path.read_text("utf-8")))
    }

    assert list(found) == [WRITER], "add a unit with ReviewHandOutRepository.add"
    assert len(found[WRITER]) == 1


@pytest.mark.parametrize(
    "line",
    [
        "db.add(AnnotationReviewUnit(assignment_id=slot))",
        "db.execute(insert(AnnotationReviewUnit).values(assignment_id=slot))",
        "db.execute(update(AnnotationReviewUnit).where(own).values(dataset_item_id=item))",
    ],
)
def test_another_way_is_found(line: str) -> None:
    assert set(_writes(f"import os\n{line}\n")) == {2}
