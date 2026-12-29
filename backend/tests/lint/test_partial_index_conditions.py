"""The condition of a partial index is written into the statement (#1478).

PostgreSQL may keep one plan for all values of a prepared statement. That plan cannot use an index
whose condition depends on a parameter, so a statement that sends the word reads the whole table
instead, for every row that is looked up: a search took 17 minutes. Such a word goes through
``app.core.db.constant``.

The conditions are taken from the models, so a new index is checked without a change here. A
comparison counts when it says the condition or something it follows from: ``status = 'submitted'``
says that a record is not abandoned.

It reads the source and sees a column it can recognise that is compared with a string directly. A
variable, a word inside a call such as ``literal(...)`` and a column many tables have when it is
taken from ``__table__.c`` are not seen (``test_what_it_does_not_see``). That no kept plan goes
through a run for each row is measured in the tests of the volumes.
"""

import ast
import re
from collections.abc import Iterator, Mapping
from dataclasses import dataclass
from functools import cache
from pathlib import Path

import pytest

import app.main  # noqa: F401 - loads every model
from app.core.db import Base

APP = Path(__file__).resolve().parents[2] / "app"
_CONDITION = re.compile(r"(\w+) (=|<>) '(\w+)'")
_WITHOUT_A_WORD = re.compile(r"\w+(?: IS (?:NOT )?NULL)?(?: AND \w+ IS (?:NOT )?NULL)*")


@dataclass(frozen=True)
class Condition:
    """What the rows of an index have in common: a column that is, or is not, one word."""

    model: str
    column: str
    is_equal: bool
    word: str

    def follows_from(self, *, is_equal: bool, word: str) -> bool:
        """Whether a comparison with ``word`` says that the row is in the index."""
        if is_equal:
            return (word == self.word) == self.is_equal
        return not self.is_equal and word == self.word


@cache
def conditions() -> dict[str, Condition]:
    """Return the condition of each partial index that names a word, by the index."""
    found = {}
    models = {mapper.persist_selectable: mapper.class_.__name__ for mapper in Base.registry.mappers}
    for table in Base.metadata.sorted_tables:
        for index in table.indexes:
            where = index.dialect_options["postgresql"].get("where")
            if where is None:
                continue
            said = _CONDITION.fullmatch(str(where))
            if said is None:
                assert _WITHOUT_A_WORD.fullmatch(str(where)), f"{index.name}: {where} is new here"
                continue
            column, sign, word = said.groups()
            found[str(index.name)] = Condition(models[table], column, sign == "=", word)
    return found


@cache
def _on_one_table_only() -> frozenset[str]:
    """Return the columns whose name alone tells the model."""
    names = [column.name for table in Base.metadata.sorted_tables for column in table.columns]
    return frozenset(each.column for each in conditions().values() if names.count(each.column) == 1)


def _model_of(node: ast.AST) -> str | None:
    """Return the class an expression stands for: a name, or ``aliased`` of one."""
    if isinstance(node, ast.Call) and node.args and isinstance(node.func, ast.Name):
        return _model_of(node.args[0]) if node.func.id == "aliased" else None
    return node.id if isinstance(node, ast.Name) else None


def _short_names(tree: ast.AST) -> dict[str, str]:
    """Return what the names of a file stand for that a class was given to, as pairs too."""
    found: dict[str, str] = {}
    for node in ast.walk(tree):
        if not isinstance(node, ast.Assign):
            continue
        [target], value = node.targets[:1], node.value
        pairs = [(target, value)]
        if isinstance(target, ast.Tuple) and isinstance(value, ast.Tuple):
            pairs = [*zip(target.elts, value.elts, strict=False)]
        for name, given in pairs:
            if isinstance(name, ast.Name) and (model := _model_of(given)):
                found[name.id] = model
    return found


def _comparisons(tree: ast.AST) -> Iterator[tuple[int, ast.Attribute, bool, list[ast.expr]]]:
    """Yield each comparison of an attribute: its line, the attribute, whether it is ``=``."""
    for node in ast.walk(tree):
        if isinstance(node, ast.Compare) and isinstance(node.ops[0], ast.Eq | ast.NotEq):
            sides = [node.left, node.comparators[0]]
            for one, other in (sides, sides[::-1]):
                if isinstance(one, ast.Attribute):
                    yield node.lineno, one, isinstance(node.ops[0], ast.Eq), [other]
        elif (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and node.func.attr in ("in_", "not_in")
            and isinstance(node.func.value, ast.Attribute)
            and node.args
            and isinstance(node.args[0], ast.Tuple | ast.List | ast.Set)
        ):
            yield node.lineno, node.func.value, node.func.attr == "in_", node.args[0].elts


def sent_as_parameters(source: str, *, builds_statements: bool = True) -> list[int]:
    """Return the lines where a word of a partial index's condition is sent as a parameter.

    Args:
        source: The source.
        builds_statements: Whether the file is a repository, where a column of only one table
            counts whatever it is called on; elsewhere that may be a row that was read.
    """
    tree = ast.parse(source)
    names = _short_names(tree)
    found = set()
    for line, attribute, is_equal, others in _comparisons(tree):
        owner = _model_of(attribute.value)
        model = names.get(owner, owner) if owner else None
        words = [each.value for each in others if isinstance(each, ast.Constant)]
        for each in conditions().values():
            is_it = each.column == attribute.attr and (
                model == each.model or (builds_statements and each.column in _on_one_table_only())
            )
            if is_it and any(
                each.follows_from(is_equal=is_equal, word=word)
                for word in words
                if isinstance(word, str)
            ):
                found.add(line)
    return sorted(found)


def _all_found(files: Mapping[str, str]) -> list[str]:
    return [
        f"{path}:{line}"
        for path, source in sorted(files.items())
        for line in sent_as_parameters(source, builds_statements="/repository/" in path)
    ]


def test_no_statement_sends_the_condition_of_a_partial_index() -> None:
    files = {
        path.relative_to(APP).as_posix(): path.read_text("utf-8") for path in APP.rglob("*.py")
    }

    assert _all_found(files) == [], "write the word with app.core.db.constant"


def test_the_conditions_come_from_the_models() -> None:
    """The check is worth something: these are the ones there are, with their words."""
    assert {
        (each.model, each.column, each.is_equal, each.word) for each in conditions().values()
    } == {
        ("AnnotationRecord", "status", False, "abandoned"),
        ("DatasetVersion", "state", True, "draft"),
        ("TaskMembership", "membership_status", False, "removed"),
        ("TaskRun", "run_type", True, "official_run"),
    }


@pytest.mark.parametrize(
    "line",
    [
        'query.where(AnnotationRecord.status != "abandoned")',
        'query.where(AnnotationRecord.status == "submitted")',
        'query.where("submitted" == AnnotationRecord.status)',
        'query.where(AnnotationRecord.status.in_(("saved", "submitted")))',
        'record = AnnotationRecord\nquery.where(record.status == "submitted")',
        'slot, record = TaskAnnotationAssignment, AnnotationRecord\nrecord.status == "saved"',
        'record = aliased(AnnotationRecord)\nquery.where(record.status == "submitted")',
        'query.where(DatasetVersion.state == "draft")',
        'query.where(TaskMembership.membership_status == "active")',
        'query.where(members.c.membership_status != "removed")',
    ],
)
def test_a_word_that_is_sent_is_found(line: str) -> None:
    assert sent_as_parameters(line) == [line.count("\n") + 1]


@pytest.mark.parametrize(
    "line",
    [
        'query.where(AnnotationRecord.status != constant("abandoned"))',
        'query.where(AnnotationRecord.status.in_((constant("saved"), constant("submitted"))))',
        # Neither says that the row is in the index.
        'query.where(AnnotationRecord.status == "abandoned")',
        'query.where(AnnotationRecord.status != "saved")',
        'query.where(DatasetVersion.state == "sealed")',
        # Another table has a column of that name.
        'query.where(Task.status == "draft")',
        "query.where(AnnotationRecord.status == before.status)",
    ],
)
def test_nothing_else_is_refused(line: str) -> None:
    assert sent_as_parameters(line) == []


@pytest.mark.parametrize(
    "line",
    [
        "query.where(AnnotationRecord.status == wanted)",
        'query.where(AnnotationRecord.status == literal("submitted"))',
        'query.where(AnnotationRecord.__table__.c.status == "submitted")',
    ],
    ids=["a variable", "inside a call", "from the table"],
)
def test_what_it_does_not_see(line: str) -> None:
    """The limits rule B5 names. Whoever makes one of these visible changes the rule as well."""
    assert sent_as_parameters(line) == []
