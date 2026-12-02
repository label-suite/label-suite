"""Unit tests for the three registration errors (self-register task 3.1, design D5).

Each error's status, code and message key follow ``api-contract.md`` §錯誤; the message
texts in both languages are pinned in ``test_i18n.py``.
"""

import pytest

from app.core.errors import AppError
from app.modules.account.service import (
    LinkUnusableError,
    RegistrationQueueUnavailableError,
    RegistrationUnavailableError,
)


@pytest.mark.parametrize(
    ("error", "status", "code", "key"),
    [
        (
            RegistrationUnavailableError(),
            409,
            "ACCOUNT_REGISTRATION_UNAVAILABLE",
            "account.registration_unavailable",
        ),
        (
            RegistrationQueueUnavailableError(),
            503,
            "ACCOUNT_REGISTRATION_QUEUE_UNAVAILABLE",
            "account.registration_queue_unavailable",
        ),
        (LinkUnusableError(), 400, "ACCOUNT_LINK_UNUSABLE", "account.link_unusable"),
    ],
)
def test_each_registration_error_has_the_contract_status_code_and_key(
    error: AppError, status: int, code: str, key: str
) -> None:
    assert isinstance(error, AppError)
    assert (error.status_code, error.code, error.message_key) == (status, code, key)
    assert error.params == {}
