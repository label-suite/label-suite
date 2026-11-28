"""Unit tests for ``PasswordResetMailComposer`` (reset-password task 2.3, design D9).

Spec ``password-reset`` "重設密碼信的內容" at the composer layer: the mail is bilingual
with Traditional Chinese first in the subject and in both bodies, has a plain-text and
an HTML body, carries ``kind="password_reset"`` and exactly one link of the form
``{PUBLIC_BASE_URL}/account/reset-password#token=<value>`` with no query and no
``purpose``; it leaves out the link lifetime, account states, names and identifiers,
and two mails differ only in the link value. ``link_for`` returns only the path and
fragment when ``PUBLIC_BASE_URL`` is unset (design D9, clarification D4).
"""

import re
from urllib.parse import urlsplit

import pytest

from app.mail import MailMessage
from app.modules.account.service import PasswordResetMailComposer

BASE = "https://labels.example.test"
RAW = "q3Zt0b6m2y8Hc1kX4pV9aR7sLwE5uJdN0fGiTxYoBQc"
OTHER_RAW = "Zz9yXw8vUt7sRq6pOn5mLk4jIh3gFe2dCb1aZy0xWvU"
FORBIDDEN = ("30 分鐘", "30 minutes", "分鐘", "minutes", "停用", "disabled", "Google")
URL = re.compile(r"https?://[^\s<>\"']+")


def _mail(raw: str = RAW, base: str | None = BASE, to: str = "owner@example.com") -> MailMessage:
    composer = PasswordResetMailComposer(base)
    return composer.reset(to, composer.link_for(raw))


def _parts(message: MailMessage) -> tuple[str, str, str]:
    assert message.html is not None
    return message.subject, message.text, message.html


def _chinese_first(text: str, chinese: str, english: str) -> bool:
    return 0 <= text.index(chinese) < text.index(english)


def test_link_for_puts_the_value_in_the_fragment_of_the_reset_page() -> None:
    link = PasswordResetMailComposer(BASE).link_for(RAW)

    assert link == f"{BASE}/account/reset-password#token={RAW}"


def test_link_for_drops_a_trailing_slash_of_the_public_address() -> None:
    link = PasswordResetMailComposer(f"{BASE}/suite/").link_for(RAW)

    assert link == f"{BASE}/suite/account/reset-password#token={RAW}"


@pytest.mark.parametrize("base", [None, ""])
def test_link_for_without_a_public_address_is_only_the_path_and_fragment(
    base: str | None,
) -> None:
    assert PasswordResetMailComposer(base).link_for(RAW) == f"/account/reset-password#token={RAW}"


def test_the_mail_is_bilingual_with_chinese_first() -> None:
    subject, text, html = _parts(_mail())

    assert subject == "重設你的 Label Suite 密碼 / Reset your Label Suite password"
    assert _chinese_first(subject, "重設", "Reset")
    assert _chinese_first(text, "設定新密碼", "set a new password")
    assert _chinese_first(html, "設定新密碼", "set a new password")
    assert _chinese_first(text, "所有裝置", "all devices")
    assert _chinese_first(text, "可以忽略這封信", "ignore this email")


E1_SENTENCES = (
    "我們收到重設這個帳號密碼的申請。",
    "如果不是你申請的，可以忽略這封信，你的密碼不會改變。",
    "We received a request to reset the password for this account.",
    "If you did not request this, you can ignore this email; your password will not change.",
)
"""The sentences of the approved draft E1 the mail keeps (its lifetime sentence is left out)."""


def test_the_mail_follows_the_approved_draft() -> None:
    _, text, html = _parts(_mail())

    for body in (text, html):
        for sentence in E1_SENTENCES:
            assert sentence in body
        assert "所有裝置" in body and "all devices" in body
    assert ">設定新密碼</a>" in html
    assert "<body>\n<p><strong>Label Suite</strong></p>" in html
    assert text.startswith("Label Suite\n")
    assert "你好" not in text and "Hello" not in text


def test_the_mail_kind_and_recipient() -> None:
    message = _mail(to="owner@example.com")

    assert (message.kind, message.to) == ("password_reset", "owner@example.com")


def test_the_mail_holds_exactly_one_link_without_query_or_purpose() -> None:
    _, text, html = _parts(_mail())

    for body in (text, html):
        links = set(URL.findall(body))
        assert len(links) == 1
        parts = urlsplit(links.pop())
        assert f"{parts.scheme}://{parts.netloc}" == BASE
        assert (parts.path, parts.query) == ("/account/reset-password", "")
        assert parts.fragment == f"token={RAW}"
        assert "purpose" not in parts.fragment


def test_the_link_is_escaped_in_the_html() -> None:
    composer = PasswordResetMailComposer("https://labels.example.test/a&b")
    message = composer.reset("owner@example.com", composer.link_for('x"><script>'))

    assert message.html is not None
    assert "<script>" not in message.html
    assert "&amp;" in message.html and "&quot;" in message.html


def test_the_mail_states_no_lifetime_account_state_or_identifier() -> None:
    for part in _parts(_mail()):
        outside = part.replace(RAW, "")
        for word in FORBIDDEN:
            assert word not in outside
        assert "owner@example.com" not in outside


def test_two_mails_differ_only_in_the_link_value() -> None:
    first = [p.replace(RAW, "-") for p in _parts(_mail(RAW))]
    second = [p.replace(OTHER_RAW, "-") for p in _parts(_mail(OTHER_RAW))]

    assert first == second


def test_without_a_public_address_the_mail_holds_the_path_link() -> None:
    _, text, _ = _parts(_mail(base=None))

    assert f"/account/reset-password#token={RAW}" in text
    assert "http" not in text
