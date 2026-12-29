"""The script that makes the table of strokes, run on three very small sources (#1370, D7, D8)."""

import hashlib
import importlib.util
import zipfile
from collections.abc import Callable, Mapping
from pathlib import Path
from types import ModuleType
from typing import Any

import pytest

SCRIPT = Path(__file__).parents[3] / "scripts/build-han-strokes.py"


def _load() -> ModuleType:
    spec = importlib.util.spec_from_file_location("build_han_strokes", SCRIPT)
    assert spec is not None
    assert spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# 1-1 is 陳, 1-2 is 丁, 1-3 the full stop, 1-4 a private character, 1-5 a radical, 1-6 〇,
# 1-7 is 王, 1-8 the full-width 1, 1-9 a compatibility ideograph, 1-10 is 二.
STROKES = "".join(
    f"1-{number}\t{strokes}\n"
    for number, strokes in enumerate((11, 2, 1, 5, 1, 1, 4, 1, 7, 2), start=1)
)
BMP = "\n".join(
    f"1-{number}\t{code}"
    for number, code in enumerate(
        ("9673", "4E01", "3002", "E000", "2F00", "3007", "738B", "FF11", "F900", "4E8C"), start=1
    )
)
UNIHAN = """# Unicode Version 9.9.9
U+4E01\tkRSUnicode\t1.1
U+4E01\tkTotalStrokes\t2
U+4E8C\tkTotalStrokes\t2
U+738B\tkTotalStrokes\t4
U+9673\tkTotalStrokes\t10
U+9FFD\tkTotalStrokes\t11
U+20000\tkTotalStrokes\t3
U+F900\tkTotalStrokes\t7
"""
EXPECTED = """\
# Strokes of Han characters, made by scripts/build-han-strokes.py; do not edit.
# source: CNS11643中文標準交換碼全字庫, version 20261028, 2026-10-28
# source: Unihan Database kTotalStrokes, version 17.0.0, 2025-07-24
1\t〇
2\t丁二
3\t\U00020000
4\t王
11\t陳鿽
"""

type Files = Mapping[str, Mapping[str, str]]
FILES: Files = {
    "Properties.zip": {"CNS_stroke.txt": STROKES, "CNS_radical.txt": "1-1\t170\n"},
    "MapingTables.zip": {
        "Unicode/CNS2UNICODE_Unicode BMP.txt": BMP,
        "Unicode/CNS2UNICODE_Unicode 2.txt": "3-1\t20001",
        "Big5/CNS2BIG5.txt": "1-1\tB3AF",
    },
    "Unihan.zip": {"Unihan_IRGSources.txt": UNIHAN},
}


class Workshop:
    """A folder with the three sources, and the script to run on them."""

    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self.script = _load()
        self.output = folder / "han_strokes.tsv"

    def write(self, files: Files = FILES) -> dict[str, str]:
        """Write the sources and return their hashes."""
        hashes = {}
        for name, members in files.items():
            with zipfile.ZipFile(self.folder / name, "w") as archive:
                for member, text in members.items():
                    archive.writestr(member, text)
            hashes[name] = hashlib.sha256((self.folder / name).read_bytes()).hexdigest()
        return hashes

    def run(self, hashes: Mapping[str, str], *more: str) -> int:
        """Run the script as from the command line."""
        sources = [str(self.folder / name) for name in FILES]
        code: Any = self.script.main([*sources, "--output", str(self.output), *more], hashes=hashes)
        assert isinstance(code, int)
        return code


@pytest.fixture
def workshop(tmp_path: Path) -> Workshop:
    return Workshop(tmp_path)


def test_the_whole_table_is_the_one_expected(workshop: Workshop) -> None:
    """The first source decides, the second fills in, and only Han characters are kept."""
    assert workshop.run(workshop.write()) == 0

    assert workshop.output.read_bytes().decode() == EXPECTED


def test_a_second_run_gives_the_same_bytes(workshop: Workshop) -> None:
    hashes = workshop.write()
    workshop.run(hashes)
    first = workshop.output.read_bytes()

    assert workshop.run(hashes) == 0
    assert workshop.output.read_bytes() == first


def test_checking_compares_and_writes_nothing(
    workshop: Workshop, capsys: pytest.CaptureFixture[str]
) -> None:
    hashes = workshop.write()

    assert workshop.run(hashes, "--check") == 1
    assert not workshop.output.exists()
    workshop.output.write_text(EXPECTED.replace("丁二", "二丁"))
    assert workshop.run(hashes, "--check") == 1
    assert "han_strokes.tsv" in capsys.readouterr().err
    assert "二丁" in workshop.output.read_text()
    workshop.output.write_text(EXPECTED)
    assert workshop.run(hashes, "--check") == 0


def _changed(file: str, member: str, change: Callable[[str], str]) -> Files:
    return {
        name: {key: change(text) if (name, key) == (file, member) else text for key, text in each}
        for name, each in ((name, members.items()) for name, members in FILES.items())
    }


BAD: dict[str, tuple[str, Files]] = {
    "strokes that are no number": (
        "CNS_stroke.txt",
        _changed("Properties.zip", "CNS_stroke.txt", lambda text: text + "1-11\tx\n"),
    ),
    "a line without a tab": (
        "CNS_stroke.txt",
        _changed("Properties.zip", "CNS_stroke.txt", lambda text: text + "1-11\n"),
    ),
    "a code that is none": (
        "CNS2UNICODE_Unicode BMP.txt",
        _changed("MapingTables.zip", "Unicode/CNS2UNICODE_Unicode BMP.txt", lambda _: "1-1\tzz"),
    ),
    "no strokes at all": (
        "CNS_stroke.txt",
        _changed("Properties.zip", "CNS_stroke.txt", lambda _: ""),
    ),
    "two numbers of strokes for one character": (
        "CNS_stroke.txt",
        _changed(
            "MapingTables.zip",
            "Unicode/CNS2UNICODE_Unicode 2.txt",
            lambda _: "1-2\t9673",
        ),
    ),
    "strokes in Unihan that are no number": (
        "Unihan_IRGSources.txt",
        _changed("Unihan.zip", "Unihan_IRGSources.txt", lambda _: "U+4E01\tkTotalStrokes\ttwo\n"),
    ),
    "no file of strokes": ("CNS_stroke.txt", {**FILES, "Properties.zip": {"other.txt": ""}}),
    "no table of codes": ("CNS2UNICODE", {**FILES, "MapingTables.zip": {"other.txt": ""}}),
}


@pytest.mark.parametrize(("named", "files"), BAD.values(), ids=BAD.keys())
def test_a_source_in_another_form_stops_it(
    workshop: Workshop, capsys: pytest.CaptureFixture[str], named: str, files: Files
) -> None:
    assert workshop.run(workshop.write(files)) == 1

    assert named in capsys.readouterr().err
    assert not workshop.output.exists()


@pytest.mark.parametrize("name", list(FILES))
def test_a_file_of_another_version_or_none_stops_it(
    workshop: Workshop, capsys: pytest.CaptureFixture[str], name: str
) -> None:
    hashes = workshop.write()

    assert workshop.run({**hashes, name: "0" * 64}) == 1
    assert name in capsys.readouterr().err
    (workshop.folder / name).unlink()
    assert workshop.run(hashes) == 1
    assert name in capsys.readouterr().err
    assert not workshop.output.exists()


def test_the_real_hashes_are_the_ones_of_the_design() -> None:
    assert _load().HASHES == {
        "Properties.zip": "dd5275cbb7a75a4f3211623f47c2e5f90c0bc9f312d0513711a8cc00bdfc62bb",
        "MapingTables.zip": "605cadc2074cb5399bf03a268ab1f66a52384f08acb27021178c13d041cb87d2",
        "Unihan.zip": "f7a48b2b545acfaa77b2d607ae28747404ce02baefee16396c5d2d7a8ef34b5e",
    }
