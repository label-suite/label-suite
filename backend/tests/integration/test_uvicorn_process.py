"""Integration tests for the uvicorn subprocess helpers (pytest-xdist design D7).

``free_port`` only probes a port that was free a moment ago; under ``pytest -n`` another
worker can take it before uvicorn binds. ``start_healthy_uvicorn`` therefore starts again on a
new port when uvicorn exits with "address already in use", and only then. A taken port is
simulated by a listening socket the test holds open.
"""

import socket
import subprocess
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import httpx
import pytest

from tests.conftest import ALLOWED_ORIGIN
from tests.integration import uvicorn_process
from tests.integration.uvicorn_process import (
    BIND_ATTEMPTS,
    HEALTH_PATH,
    running_uvicorn,
    scrubbed_env,
    start_healthy_uvicorn,
)

pytestmark = pytest.mark.integration

TARGET = "app.main:create_app"


@contextmanager
def _taken_port() -> Iterator[int]:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as holder:
        holder.bind(("127.0.0.1", 0))
        holder.listen()
        port: int = holder.getsockname()[1]
        yield port


def test_running_uvicorn_moves_to_another_port_when_its_port_is_taken(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_free_port = uvicorn_process.free_port
    with _taken_port() as taken:
        offered = [taken]
        monkeypatch.setattr(
            uvicorn_process, "free_port", lambda: offered.pop() if offered else real_free_port()
        )

        with running_uvicorn(TARGET, scrubbed_env(tmp_path, ALLOWED_ORIGIN)) as base_url:
            response = httpx.get(f"{base_url}{HEALTH_PATH}", timeout=5)

    assert offered == []
    assert base_url != f"http://127.0.0.1:{taken}"
    assert response.status_code == 200


def test_start_healthy_uvicorn_keeps_only_the_last_attempts_output(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_free_port = uvicorn_process.free_port
    with _taken_port() as taken, (tmp_path / "out.log").open("w+", encoding="utf-8") as output:
        offered = [taken]
        monkeypatch.setattr(
            uvicorn_process, "free_port", lambda: offered.pop() if offered else real_free_port()
        )
        server, base_url = start_healthy_uvicorn(
            TARGET, scrubbed_env(tmp_path, ALLOWED_ORIGIN), output
        )
        try:
            assert base_url != f"http://127.0.0.1:{taken}"
        finally:
            server.terminate()
            server.wait(timeout=30)
        output.seek(0)
        text = output.read()

    assert "address already in use" not in text.lower()
    assert text.count("Application startup complete") == 1


def test_running_uvicorn_gives_up_after_a_bounded_number_of_taken_ports(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    attempts: list[int] = []
    with _taken_port() as taken:

        def always_taken() -> int:
            attempts.append(taken)
            return taken

        monkeypatch.setattr(uvicorn_process, "free_port", always_taken)

        with pytest.raises(AssertionError, match="(?i)address already in use"):
            with running_uvicorn(TARGET, scrubbed_env(tmp_path, ALLOWED_ORIGIN)):
                pass

    assert len(attempts) == BIND_ATTEMPTS


def test_running_uvicorn_does_not_retry_a_start_up_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    real_free_port = uvicorn_process.free_port
    attempts: list[int] = []

    def counted() -> int:
        port = real_free_port()
        attempts.append(port)
        return port

    monkeypatch.setattr(uvicorn_process, "free_port", counted)
    env = scrubbed_env(tmp_path, ALLOWED_ORIGIN, FORWARDED_ALLOW_IPS="*")

    with pytest.raises(AssertionError, match="FORWARDED_ALLOW_IPS"):
        with running_uvicorn(TARGET, env):
            pass

    assert len(attempts) == 1


def test_start_healthy_uvicorn_leaves_no_process_behind_when_it_gives_up(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    started: list[subprocess.Popen[str]] = []
    real_start = uvicorn_process.start_uvicorn

    def recorded(*args: object, **kwargs: object) -> subprocess.Popen[str]:
        server = real_start(*args, **kwargs)  # type: ignore[arg-type]
        started.append(server)
        return server

    monkeypatch.setattr(uvicorn_process, "start_uvicorn", recorded)
    with _taken_port() as taken, (tmp_path / "out.log").open("w+", encoding="utf-8") as output:
        monkeypatch.setattr(uvicorn_process, "free_port", lambda: taken)
        with pytest.raises(AssertionError):
            start_healthy_uvicorn(TARGET, scrubbed_env(tmp_path, ALLOWED_ORIGIN), output)

    assert len(started) == BIND_ATTEMPTS
    assert all(server.poll() is not None for server in started)
