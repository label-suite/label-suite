"""Unit tests for ``GoogleChangeMailComposer`` (google-account-change task 4.1, design D8).

Spec ``google-account-link`` "更換 Google 帳號寄出通知信" at the composer layer: the
subject is one line, Chinese then English; both bodies say when the change happened in
UTC+8 to the minute and which Google account is linked now, masked like the profile's
Email, then the reminder, Chinese first; there is no link and no address in the clear,
and the HTML body escapes the inserted values (Hard Rule 9).
"""

from datetime import UTC, datetime

import pytest

from app.mail import MailMessage
from app.modules.account.service.google_change_mail import (
    MAIL_KIND,
    GoogleChangeMailComposer,
    format_change_time,
)

CHANGED_AT = datetime(2026, 12, 7, 6, 32, 41, tzinfo=UTC)
SUBJECT = (
    "你的 Label Suite 帳號已更換連結的 Google 帳號 / "
    "The Google account linked to your Label Suite account was changed"
)
PARAGRAPHS = (
    "你的 Label Suite 帳號在 2026-12-07 14:32（UTC+8）更換了連結的 Google 帳號，"
    "現在連結的是 new***@gmail.com。",
    "如果不是你本人操作，請立即重設密碼並聯絡系統管理員。",
    "The Google account linked to your Label Suite account was changed at "
    "2026-12-07 14:32 (UTC+8). It is now new***@gmail.com.",
    "If this wasn't you, reset your password right away and contact your system administrator.",
)


def _mail(new_google_email: str = "new.name@gmail.com") -> MailMessage:
    return GoogleChangeMailComposer().notice("amy@example.com", new_google_email, CHANGED_AT)


def _in_order(text: str, parts: tuple[str, ...]) -> bool:
    positions = [text.find(part) for part in parts]
    return all(p >= 0 for p in positions) and positions == sorted(positions)


def test_01_04_s151_the_notice_has_the_subject_kind_and_recipient() -> None:
    """[01-04-S151] One subject line, Chinese then English; sent to the sign-in Email."""
    mail = _mail()

    assert (mail.to, mail.subject, mail.kind) == ("amy@example.com", SUBJECT, MAIL_KIND)
    assert "\n" not in mail.subject


def test_01_04_s151_both_bodies_hold_the_four_paragraphs_in_order() -> None:
    """[01-04-S151] Time in UTC+8 to the minute, masked new Email, reminder; Chinese first."""
    mail = _mail()

    assert mail.html is not None
    assert _in_order(mail.text, PARAGRAPHS)
    assert _in_order(mail.html.replace("&#x27;", "'"), PARAGRAPHS)


def test_01_04_s151_the_notice_holds_no_link_and_no_clear_google_email() -> None:
    """[01-04-S151] No address or link anywhere, and the new Google Email only masked."""
    mail = _mail()

    assert mail.html is not None
    for part in (mail.subject, mail.text, mail.html):
        assert "http" not in part
        assert "<a " not in part
        assert "new.name@gmail.com" not in part


def test_the_html_body_escapes_the_inserted_email() -> None:
    mail = _mail('<b>"x"@example.com')

    assert mail.html is not None
    assert "<b>" not in mail.html
    assert "&lt;b&gt;" in mail.html


@pytest.mark.parametrize(
    ("changed_at", "shown"),
    [
        (datetime(2026, 12, 7, 6, 32, 41, tzinfo=UTC), "2026-12-07 14:32"),
        (datetime(2026, 12, 7, 6, 32, 59, 999_999, tzinfo=UTC), "2026-12-07 14:32"),
        (datetime(2026, 12, 7, 16, 0, 0, tzinfo=UTC), "2026-12-08 00:00"),
    ],
    ids=["seconds-dropped", "never-rounded-up", "next-day"],
)
def test_the_change_time_is_utc_plus_eight_to_the_minute(changed_at: datetime, shown: str) -> None:
    assert format_change_time(changed_at) == shown
