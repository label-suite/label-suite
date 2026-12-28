"""The two licence statements the table of strokes needs (#1370, D7).

Without the first one word for word, its licence says that nobody was ever given the data.
"""

import hashlib
from collections.abc import Callable
from pathlib import Path

import pytest

BACKEND = Path(__file__).parents[2]
DATA = BACKEND / "app/core/data"
CNS = (
    "數位發展部 2026 CNS11643中文標準交換碼全字庫 {version}",
    "此開放資料依政府資料開放授權條款 (Open Government Data License) 進行公眾釋出，"
    "使用者於遵守本條款各項規定之前提下，得利用之。",
    "政府資料開放授權條款：https://data.gov.tw/license",
)
"""The statement of the licence's own exhibit, with the agency, year, name and version filled in."""
UNIHAN = (
    "Unihan Database, version {version}",
    "Copyright © 1991-2026 Unicode, Inc.",
    "Licensed under the Unicode License v3.",
    "https://www.unicode.org/license.txt",
)
LICENSE = "UNICODE LICENSE V3"
LICENSE_SHA_256 = "ff07a96ff2f6c7ab9cc0eff6ced21a63f4923f95cb7d3f40ddf01d59aa2699fc"
"""Of https://www.unicode.org/license.txt on 2026-12-24, each run of white space as one space."""


def _one_line(text: str) -> str:
    return " ".join(text.split())


def problems(notice: str, beside: str, table: str) -> list[str]:
    """Return what is wrong with the statements in the two places, given the table's own head."""
    head = [line for line in table.splitlines() if line.startswith("# source: ")]
    versions = [line.split(", version ")[1].split(",")[0] for line in head]
    found = []
    for place, text in (("NOTICE", notice), ("HAN_STROKES_LICENSES.txt", beside)):
        for name, statement, version in zip(
            ("CNS11643", "Unihan"), (CNS, UNIHAN), versions, strict=True
        ):
            for line in statement:
                wanted = line.format(version=version)
                if wanted not in _one_line(text):
                    found.append(f"{place}, {name}: {wanted}")
    _, title, rest = beside.partition(LICENSE)
    if hashlib.sha256(_one_line(title + rest).encode()).hexdigest() != LICENSE_SHA_256:
        found.append(f"HAN_STROKES_LICENSES.txt, {LICENSE}")
    return found


def _texts() -> list[str]:
    places = (
        BACKEND.parent / "NOTICE",
        DATA / "HAN_STROKES_LICENSES.txt",
        DATA / "han_strokes.tsv",
    )
    return [place.read_text("utf-8") for place in places]


def test_both_statements_are_in_both_places_with_the_version_of_the_table() -> None:
    """Scenario: 聲明與資料的版本一致."""
    assert problems(*_texts()) == []


def _without_first(text: str) -> str:
    start = text.index("CNS11643 stroke counts")
    return text[:start] + text[text.index("Unihan stroke counts") :]


BROKEN: dict[str, tuple[int, Callable[[str], str], str]] = {
    "no first statement": (0, _without_first, "NOTICE, CNS11643"),
    "no license text": (
        1,
        lambda text: text[: text.index(LICENSE)],
        f"HAN_STROKES_LICENSES.txt, {LICENSE}",
    ),
    "one word less in the license": (
        1,
        lambda text: text.replace("WITHOUT WARRANTY OF ANY", "WITHOUT WARRANTY OF"),
        f"HAN_STROKES_LICENSES.txt, {LICENSE}",
    ),
    "another version in one place": (
        1,
        lambda text: text.replace("20261028", "20250101"),
        "HAN_STROKES_LICENSES.txt, CNS11643",
    ),
    "another version of Unihan": (
        0,
        lambda text: text.replace("17.0.0", "16.0.0"),
        "NOTICE, Unihan",
    ),
    "another agency": (
        0,
        lambda text: text.replace("數位發展部", "國家發展委員會"),
        "NOTICE, CNS11643",
    ),
    "a newer table": (
        2,
        lambda text: text.replace("20261028", "20271028"),
        "NOTICE, CNS11643",
    ),
}


@pytest.mark.parametrize(("which", "change", "named"), BROKEN.values(), ids=BROKEN.keys())
def test_a_statement_that_is_gone_or_changed_is_named(
    which: int, change: Callable[[str], str], named: str
) -> None:
    """Scenario: 拿掉聲明時測試失敗."""
    texts = _texts()
    texts[which] = change(texts[which])

    found = problems(*texts)

    assert found
    assert found[0].startswith(named)
    assert which == 2 or all(each.startswith(named) for each in found)
