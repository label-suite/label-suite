"""What the answers of a question start with (spec annotation-prefill, change 3.4).

Every file goes through the real import and every read through the real routes. Which column
fits which output type is in ``tests/unit/task/test_prefill_source_cases.py``, and that nothing
tells the test set in ``test_workspace_prefill_isolation.py``.
"""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.support.annotation_prefills import (
    EMPTY,
    ENTITIES,
    LABEL,
    MARK,
    PLACE,
    RELATIONS,
    SPAN,
    TAGGING,
    TRIPLE,
    bind_uncounted,
    prefilled,
    records_file,
    rows,
    told_by,
)

pytestmark = pytest.mark.integration

ROLES = {"text": "input", "y": "output"}


# --- 預填只來自建立者選來輸出的欄位 -------------------------------------------------------

SHAPES: dict[str, tuple[object, dict[str, Any]]] = {
    LABEL: ("positive", {"shape": "label", "value": "positive"}),
    "free_text": ("a text", {"shape": "label", "value": "a text"}),
    "single_dimension": (3.4, {"shape": "number", "value": 3.4}),
    "multi_dimension": (
        {"fluency": 9, "2": 1.5},
        {
            "shape": "number_map",
            "value": [{"name": "fluency", "value": 9}, {"name": "2", "value": 1.5}],
        },
    ),
    "multi_label": ([["a", "b"], ["c"]], {"shape": "label_paths", "value": [["a", "b"], ["c"]]}),
    TAGGING: (
        [{**SPAN, "segment": 1}, {**SPAN, "start": 9, "end": 4}],
        {"shape": "spans", "value": [{**MARK, "segment": 1}, {**MARK, "start": 9, "end": 4}]},
    ),
    ENTITIES: ([SPAN], {"shape": "spans", "value": [MARK]}),
    RELATIONS: (
        [TRIPLE],
        {
            "shape": "triples",
            "value": [
                {
                    "first": {"text": "a", "position": PLACE, "utterance": None},
                    "relation": {"text": "r", "position": None, "utterance": None},
                    "second": {
                        "text": "b",
                        "position": {**PLACE, "start": 2, "end": 3},
                        "utterance": None,
                    },
                    "relationType": "treats",
                }
            ],
        },
    ),
}
"""One value per output type, and what is told of it."""


@pytest.mark.parametrize("output_type", SHAPES)
async def test_each_shape_gets_in_as_the_dataset_has_it(
    client: httpx.AsyncClient, account_db: AsyncSession, output_type: str
) -> None:
    """Scenarios: 八種形狀都帶得進; 預填的非級距小數照樣接受."""
    value, wanted = SHAPES[output_type]
    mine = await prefilled(client, account_db, rows(value, value), [output_type], ROLES)

    assert await told_by(mine) == [{output_type: wanted}] * 2


async def test_labels_of_one_level_and_the_order_of_the_task(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    records = [{"text": "t", "a": 2, "b": ["x", "y"]}] * 2
    roles = {"text": "input", "a": "output", "b": "output"}
    chosen = ["multi_label", "single_dimension"]
    mine = await prefilled(client, account_db, records, chosen, roles)

    question = await mine.question(mine.task.items[0])

    assert question["prefills"] == [
        {"outputType": "multi_label", "value": {"shape": "label_list", "value": ["x", "y"]}},
        {"outputType": "single_dimension", "value": {"shape": "number", "value": 2}},
    ]
    assert [each["name"] for each in question["fields"]] == ["text"]


async def test_without_an_output_column_nothing_is_prefilled(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 沒有預填就全部空白."""
    mine = await prefilled(
        client, account_db, rows("positive", "negative"), [LABEL], {"text": "input"}
    )

    assert await told_by(mine) == [{}, {}]


@pytest.mark.parametrize(
    ("records", "outputs", "roles"),
    [
        (rows([SPAN], [SPAN]), [TAGGING, ENTITIES], ROLES),
        (
            [{"text": "t", "a": "x", "b": "y"}] * 2,
            [LABEL],
            {"text": "input", "a": "output", "b": "output"},
        ),
        (rows("x", 1), [LABEL, "single_dimension"], ROLES),
    ],
    ids=["one column, two types", "two columns, one type", "two shapes"],
)
async def test_what_fits_in_more_than_one_way_is_not_prefilled(
    client: httpx.AsyncClient,
    account_db: AsyncSession,
    records: list[dict[str, Any]],
    outputs: list[str],
    roles: dict[str, str],
) -> None:
    """Scenario: 對不準就不帶入."""
    assert await told_by(await prefilled(client, account_db, records, outputs, roles)) == [{}, {}]


# --- 少一筆就整欄不帶入 -------------------------------------------------------------------

DECLARED = {"text": "input", "marks": "evidence"}


@pytest.mark.parametrize(
    ("last", "comes"), [(..., False), (None, False), ("", False), ([], True)], ids=repr
)
async def test_one_record_without_a_value_leaves_the_column_out(
    client: httpx.AsyncClient, account_db: AsyncSession, last: object, comes: bool
) -> None:
    """[04-02-S385] The other file has it, and no item of it is the annotator's."""
    files = [records_file(rows("a", "b")), records_file(rows("c", last))]
    marks = [
        records_file(rows([SPAN], [SPAN], column="marks")),
        records_file(rows([SPAN], [] if last == [] else None, column="marks")),
    ]
    one = await prefilled(client, account_db, files, [LABEL], ROLES)
    other = await prefilled(
        client,
        account_db,
        marks,
        [RELATIONS, ENTITIES],
        DECLARED,
        email="other@example.com",
        prefill_fields={ENTITIES: "marks"},
    )

    labels, entities = await told_by(one), await told_by(other)

    if not comes:
        assert labels == entities == [{}] * 4
        return
    assert [each[LABEL]["value"] for each in labels] == ["a", "b", "c", []]
    assert [set(each) for each in entities] == [{ENTITIES}] * 4
    assert entities[0][ENTITIES] == {"shape": "spans", "value": [MARK]}


async def test_an_empty_list_is_a_value_with_nothing_in_it(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    """Scenario: 空清單怎樣算."""
    some = await prefilled(client, account_db, rows([SPAN], [], []), [TAGGING], ROLES)
    never = await prefilled(
        client, account_db, rows([], []), [TAGGING], ROLES, email="never@example.com"
    )
    with_null = await prefilled(
        client, account_db, rows([SPAN], [], None), [TAGGING], ROLES, email="null@example.com"
    )
    texts = await prefilled(
        client, account_db, rows("positive", []), [LABEL], ROLES, email="texts@example.com"
    )
    declared = await prefilled(
        client,
        account_db,
        rows([SPAN], [], column="marks"),
        [ENTITIES],
        DECLARED,
        email="declared@example.com",
        prefill_fields={ENTITIES: "marks"},
    )

    marks = {"shape": "spans", "value": [MARK]}
    assert await told_by(some) == [{TAGGING: marks}, {TAGGING: EMPTY}, {TAGGING: EMPTY}]
    assert await told_by(never) == [{}, {}]
    assert await told_by(with_null) == [{}, {}, {}]
    assert await told_by(texts) == [
        {LABEL: {"shape": "label", "value": "positive"}},
        {LABEL: EMPTY},
    ]
    assert await told_by(declared) == [{ENTITIES: marks}, {ENTITIES: EMPTY}]


@pytest.mark.parametrize("new_files", [0, 1])
async def test_a_file_from_before_the_facts_prefills_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession, new_files: int
) -> None:
    """Scenarios: 以前匯入的資料集; 舊檔案和新檔案在同一個版本. It is no error."""
    file = records_file(rows("a", "b"))
    mine = await prefilled(client, account_db, [file], [LABEL], ROLES)
    assert all(await told_by(mine))

    await bind_uncounted(account_db, mine, [file] * (1 + new_files))

    queue = (await mine.queue())["items"]
    assert len(queue) == 2 * (1 + new_files)
    for row in queue:
        assert (await mine.question(row["datasetItemId"]))["prefills"] == []


async def test_a_file_without_records_changes_nothing(
    client: httpx.AsyncClient, account_db: AsyncSession
) -> None:
    empty = records_file([], other=[])
    mine = await prefilled(
        client, account_db, [empty, records_file(rows("a", "b"))], [LABEL], ROLES
    )

    assert [each[LABEL]["value"] for each in await told_by(mine)] == ["a", "b"]
