"""Make the table of strokes that Chinese names are sorted by (issue #1370, design D7).

The strokes are the ones counted in Taiwan, from the CNS11643 character set; a character that is
not in there gets the ones of the Unihan database. This script downloads nothing. Get the three
files first:

    https://data.cns11643.gov.tw/opendata/Properties.zip
    https://data.cns11643.gov.tw/opendata/MapingTables.zip
    https://www.unicode.org/Public/17.0.0/ucd/Unihan.zip

and then, from the root of the repository, with Python 3.12 or newer and nothing else:

    python3 scripts/build-han-strokes.py Properties.zip MapingTables.zip Unihan.zip

``--check`` compares the table in the repository with the sources and writes nothing.

A file whose hash is not the one below is refused. To take a newer version, change ``HASHES``,
``SOURCES`` and the two licence statements (``NOTICE`` and ``HAN_STROKES_LICENSES.txt``) together;
it changes the order of lists, so it needs an issue of its own.

Exit codes: 0 done, or the table is the same; 1 a source is not as expected, or the table differs;
2 wrong arguments.
"""

import argparse
import hashlib
import io
import sys
import unicodedata
import zipfile
from collections import defaultdict
from collections.abc import Iterator, Mapping, Sequence
from pathlib import Path

HASHES: Mapping[str, str] = {
    "Properties.zip": "dd5275cbb7a75a4f3211623f47c2e5f90c0bc9f312d0513711a8cc00bdfc62bb",
    "MapingTables.zip": "605cadc2074cb5399bf03a268ab1f66a52384f08acb27021178c13d041cb87d2",
    "Unihan.zip": "f7a48b2b545acfaa77b2d607ae28747404ce02baefee16396c5d2d7a8ef34b5e",
}
SOURCES = (
    "CNS11643中文標準交換碼全字庫, version 20261028, 2026-10-28",
    "Unihan Database kTotalStrokes, version 17.0.0, 2025-07-24",
)
OUTPUT = Path(__file__).parents[1] / "backend/app/core/data/han_strokes.tsv"
ZERO = "〇"
"""The one character that is written as a Han character but is not in Unihan."""


class SourceError(Exception):
    """A source file is missing, of another version, or not in the form it had."""


def _open(path: Path, name: str, hashes: Mapping[str, str]) -> zipfile.ZipFile:
    """Return the archive after its hash was compared."""
    try:
        content = path.read_bytes()
    except OSError as error:
        raise SourceError(f"{name}: cannot read {path}: {error.strerror}") from error
    found = hashlib.sha256(content).hexdigest()
    if found != hashes[name]:
        raise SourceError(f"{name}: SHA-256 is {found}, expected {hashes[name]}")
    return zipfile.ZipFile(io.BytesIO(content))


def _rows(archive: zipfile.ZipFile, member: str, width: int) -> Iterator[list[str]]:
    """Yield the rows of a file of tab-separated values, without comments and empty lines."""
    try:
        text = archive.read(member).decode("utf-8-sig")
    except (KeyError, UnicodeDecodeError) as error:
        raise SourceError(f"{member}: not in the archive or not UTF-8") from error
    for number, line in enumerate(text.splitlines(), start=1):
        if not line or line.startswith("#"):
            continue
        row = line.split("\t")
        if len(row) != width:
            raise SourceError(f"{member}: line {number} has {len(row)} columns, not {width}")
        yield row


def _number(text: str, member: str, base: int = 10) -> int:
    try:
        number = int(text, base)
    except ValueError as error:
        raise SourceError(f"{member}: {text!r} is not a number") from error
    if not 0 < number <= sys.maxunicode:
        raise SourceError(f"{member}: {text!r} is out of range")
    return number


def read_unihan(archive: zipfile.ZipFile) -> tuple[set[str], dict[str, int]]:
    """Return every Han character Unicode knows, and the strokes of those that have them."""
    member = "Unihan_IRGSources.txt"
    known, strokes = {ZERO}, {}
    for code, field, value in _rows(archive, member, 3):
        character = chr(_number(code.removeprefix("U+"), member, 16))
        known.add(character)
        if field == "kTotalStrokes":
            strokes[character] = _number(value, member)
    return known, strokes


def read_cns(properties: zipfile.ZipFile, mapping: zipfile.ZipFile) -> dict[str, int]:
    """Return the strokes of every character of CNS11643 that Unicode has a code for."""
    member = "CNS_stroke.txt"
    by_cns = {cns: _number(strokes, member) for cns, strokes in _rows(properties, member, 2)}
    if not by_cns:
        raise SourceError(f"{member}: holds no strokes")
    tables = [name for name in mapping.namelist() if name.startswith("Unicode/CNS2UNICODE_")]
    if not tables:
        raise SourceError("MapingTables.zip: no table CNS2UNICODE_* in it")
    strokes: dict[str, int] = {}
    for table in tables:
        for cns, code in _rows(mapping, table, 2):
            character = chr(_number(code, table, 16))
            if cns not in by_cns:
                continue
            if strokes.setdefault(character, by_cns[cns]) != by_cns[cns]:
                raise SourceError(f"{member}: two numbers of strokes for U+{ord(character):04X}")
    return strokes


def build(known: set[str], cns: Mapping[str, int], unihan: Mapping[str, int]) -> str:
    """Return the table: one line per number of strokes, its characters by their code.

    Only a Han character is kept, for CNS11643 counts the strokes of punctuation, full-width
    digits, radicals and private characters as well. One that normalising turns into another
    is left out, because a name is normalised before its characters are looked up.
    """
    by_strokes = defaultdict(list)
    for character, strokes in {**unihan, **cns}.items():
        if character in known and unicodedata.normalize("NFKC", character) == character:
            by_strokes[strokes].append(character)
    lines = ["# Strokes of Han characters, made by scripts/build-han-strokes.py; do not edit."]
    lines += [f"# source: {source}" for source in SOURCES]
    lines += [f"{count}\t{''.join(sorted(by_strokes[count]))}" for count in sorted(by_strokes)]
    return "\n".join(lines) + "\n"


def _table(paths: Mapping[str, Path], hashes: Mapping[str, str]) -> tuple[str, str]:
    """Return the table and a line that says where its characters come from."""
    archives = {name: _open(path, name, hashes) for name, path in paths.items()}
    known, unihan = read_unihan(archives["Unihan.zip"])
    cns = read_cns(archives["Properties.zip"], archives["MapingTables.zip"])
    table = build(known, cns, unihan)
    kept = [each for line in table.splitlines() if line[0] != "#" for each in line.split("\t")[1]]
    first = sum(character in cns for character in kept)
    return table, f"{len(kept)} characters: {first} of CNS11643, {len(kept) - first} of Unihan"


def main(arguments: Sequence[str] | None = None, *, hashes: Mapping[str, str] = HASHES) -> int:
    """Write or check the table and return the exit code."""
    parser = argparse.ArgumentParser(description="Make the table of strokes for sorting.")
    for name in HASHES:
        parser.add_argument(name, type=Path)
    parser.add_argument("--output", type=Path, default=OUTPUT, help="the table to write or check")
    parser.add_argument("--check", action="store_true", help="only compare, write nothing")
    options = parser.parse_args(arguments)
    try:
        table, summary = _table({name: getattr(options, name) for name in HASHES}, hashes)
    except (SourceError, zipfile.BadZipFile) as error:
        print(f"build-han-strokes: {error}", file=sys.stderr)
        return 1
    content = table.encode()
    if options.check:
        if not options.output.exists() or options.output.read_bytes() != content:
            print(f"build-han-strokes: {options.output} differs", file=sys.stderr)
            return 1
    else:
        options.output.parent.mkdir(parents=True, exist_ok=True)
        options.output.write_bytes(content)
    digest = hashlib.sha256(content).hexdigest()
    print(f"{'the same' if options.check else 'written'}: {summary}; SHA-256 {digest}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
