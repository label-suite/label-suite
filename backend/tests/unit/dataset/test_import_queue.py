"""At most two imports read their files at the same time (dataset-import acceptance).

Spec ``dataset-ingestion`` "接近上限的匯入在請求裡做完". Reading is pure CPU, so a third import has
to wait without failing and without stopping the event loop that answers everyone else.
"""

import asyncio
import dataclasses
import io
import threading
import time
from pathlib import Path

from app.modules.dataset.prepared_import import PreparedImport
from app.modules.dataset.service.importing import DatasetImportService
from tests.factories.datasets import import_service, source_file, upload

CONTENT = b'[{"text":"a"},{"text":"b"}]'


class _Readers:
    """Counts the files that are being read; a reader goes on once ``released`` is set."""

    def __init__(self) -> None:
        self.started = 0
        self.released = threading.Event()
        self._lock = threading.Lock()

    def arrive(self) -> None:
        with self._lock:
            self.started += 1
        assert self.released.wait(30), "nobody released the readers"


class _HeldFile(io.BytesIO):
    """A source file whose first read waits for the test."""

    def __init__(self, readers: _Readers) -> None:
        super().__init__(CONTENT)
        self._readers: _Readers | None = readers

    def _wait(self) -> None:
        readers, self._readers = self._readers, None
        if readers is not None:
            readers.arrive()

    def read(self, size: int | None = -1, /) -> bytes:
        self._wait()
        return super().read(size)

    def readinto(self, buffer: bytearray, /) -> int:  # type: ignore[override]
        self._wait()
        return super().readinto(buffer)


async def _prepare(service: DatasetImportService, readers: _Readers) -> PreparedImport:
    sent = upload([source_file(CONTENT, public=["text"])])
    held = [dataclasses.replace(sent.files[0], stream=_HeldFile(readers))]
    return await service.prepare(held, sent.plan)


async def _until(readers: _Readers, started: int) -> None:
    deadline = time.monotonic() + 30
    while readers.started < started:
        assert time.monotonic() < deadline, f"{readers.started} of {started} started"
        await asyncio.sleep(0.01)


async def test_the_third_import_waits_and_then_succeeds(tmp_path: Path) -> None:
    """Scenario: 第三個匯入排隊."""
    service, readers = import_service(tmp_path / "uploads"), _Readers()
    imports = [asyncio.create_task(_prepare(service, readers)) for _ in range(3)]
    try:
        await _until(readers, 2)
        # The loop stays free while two files are being read, and the third is not begun.
        await asyncio.sleep(0.2)
        assert readers.started == 2
        assert not any(task.done() for task in imports)
    finally:
        readers.released.set()

    prepared = await asyncio.gather(*imports)

    assert readers.started == 3
    assert [each.item_count for each in prepared] == [2, 2, 2]
    for each in prepared:
        each.close()
