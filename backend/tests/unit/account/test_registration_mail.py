"""Unit tests for ``RegistrationMailComposer`` (self-register task 3.2, design D10).

Spec ``self-registration`` "兩種信的內容" at the composer layer: both mails are bilingual
with Traditional Chinese first, have a plain-text and an HTML body, carry
``kind="registration"``, and leave out the link lifetime, account state and internal
identifiers; the verification mail holds the escaped name and one link, the
existing-account mail holds only the forgot-password link. Spec ``runtime-config``
"結尾斜線去掉後組成連結" for ``link_for``.
"""

import re
from urllib.parse import urlsplit

import pytest

from app.mail import MailMessage
from app.modules.account.service import RegistrationMailComposer

BASE = "https://labels.example.test"
RAW = "q3Zt0b6m2y8Hc1kX4pV9aR7sLwE5uJdN0fGiTxYoBQc"
FORBIDDEN = ("30 分鐘", "30 minutes", "分鐘", "minutes", "停用", "disabled", "Google")
URL = re.compile(r"https?://[^\s<>\"']+")


def _composer(base: str = BASE) -> RegistrationMailComposer:
    return RegistrationMailComposer(base)


def _verification(name: str = "王小明") -> MailMessage:
    composer = _composer()
    return composer.verification("user@example.com", name, composer.link_for(RAW))


def _existing() -> MailMessage:
    return _composer().existing_account("user@example.com")


def _parts(message: MailMessage) -> tuple[str, str, str]:
    assert message.html is not None
    return message.subject, message.text, message.html


def _chinese_before_english(text: str, chinese: str, english: str) -> bool:
    # HTML collapses whitespace, so a phrase may wrap across source lines.
    flat = " ".join(text.split())
    return 0 <= flat.index(chinese) < flat.index(english)


def test_link_for_puts_the_token_in_the_fragment_of_the_verify_page() -> None:
    link = _composer().link_for(RAW)

    assert link == f"{BASE}/account/verify-email#token={RAW}"
    parts = urlsplit(link)
    assert (parts.query, parts.fragment) == ("", f"token={RAW}")


def test_link_for_drops_the_trailing_slash_of_a_path_prefix() -> None:
    link = _composer("https://labels.example.test/suite/").link_for(RAW)

    assert link.startswith("https://labels.example.test/suite/account/verify-email#token=")
    assert "//" not in link.removeprefix("https://")


@pytest.mark.parametrize("build", [_verification, _existing])
def test_both_mails_are_registration_mails_with_text_and_html(build: object) -> None:
    assert callable(build)
    message = build()

    assert isinstance(message, MailMessage)
    assert message.kind == "registration"
    assert message.to == "user@example.com"
    assert message.text != ""
    assert message.html is not None and message.html.startswith("<!DOCTYPE html>")


def test_the_verification_mail_is_chinese_first_then_english() -> None:
    subject, text, html = _parts(_verification())

    assert subject == "完成你的 Label Suite 註冊 / Complete your Label Suite registration"
    assert _chinese_before_english(text, "王小明", "Hi")
    assert _chinese_before_english(text, "完成註冊", "complete your registration")
    assert _chinese_before_english(html, "完成註冊", "complete your registration")


def test_the_verification_mail_holds_the_name_and_exactly_the_one_link() -> None:
    subject, text, html = _parts(_verification())

    link = f"{BASE}/account/verify-email#token={RAW}"
    assert URL.findall(text) == [link, link]
    assert set(URL.findall(html)) == {link}
    assert "王小明" in text and "王小明" in html
    assert "王小明" not in subject


def test_the_verification_mail_says_the_account_is_created_on_click_and_to_ignore_it() -> None:
    _, text, _ = _parts(_verification())

    assert "帳號會在你點下連結時才建立" in text
    assert "your account is created only when you open the link" in text
    assert "如果你沒有申請" in text
    assert "If you did not sign up" in text


def test_the_existing_account_mail_is_chinese_first_with_no_name() -> None:
    subject, text, html = _parts(_existing())

    assert subject == "你的 Label Suite 帳號 / Your Label Suite account"
    assert _chinese_before_english(text, "已經有帳號", "already has an account")
    assert _chinese_before_english(html, "已經有帳號", "already has an account")
    for part in (subject, text, html):
        assert "王小明" not in part
    assert "http" not in subject


def test_the_existing_account_mail_holds_exactly_the_one_forgot_password_link() -> None:
    _, text, html = _parts(_existing())

    link = f"{BASE}/account/forgot-password"
    assert URL.findall(text) == [link]
    assert URL.findall(html) == [link]
    assert html.count("href=") == 1 and f'href="{link}"' in html
    for part in (text, html):
        parts = urlsplit(URL.findall(part)[0])
        assert (parts.query, parts.fragment) == ("", "")
        assert "verify-email" not in part and "token" not in part


def test_the_forgot_password_link_sits_next_to_the_reset_sentence() -> None:
    _, text, html = _parts(_existing())

    for part in (text, html):
        assert 0 < part.index(f"{BASE}/account/forgot-password") - part.index("忘記密碼的話") < 120


def test_the_forgot_password_link_keeps_the_path_prefix_and_is_html_escaped() -> None:
    message = RegistrationMailComposer('https://x.test/suite"&/').existing_account("a@example.com")

    assert message.html is not None
    assert 'href="https://x.test/suite&quot;&amp;/account/forgot-password"' in message.html
    assert 'https://x.test/suite"&/account/forgot-password' in message.text


def test_the_existing_account_mail_points_to_sign_in_and_password_reset() -> None:
    _, text, _ = _parts(_existing())

    assert "直接登入" in text and "sign in" in text
    assert "重設密碼" in text and "reset your password" in text
    assert "如果你沒有申請" in text and "If you did not sign up" in text


@pytest.mark.parametrize("build", [_verification, _existing])
def test_neither_mail_states_a_lifetime_an_account_state_or_an_identifier(build: object) -> None:
    assert callable(build)
    message = build()

    for part in _parts(message):
        without_link = URL.sub("", part)
        for word in FORBIDDEN:
            assert word not in without_link
        assert re.search(r"[0-9a-f]{8}-[0-9a-f]{4}-", without_link) is None


def test_the_name_is_escaped_in_the_html_body() -> None:
    _, text, html = _parts(_verification("<script>alert(1)</script>"))

    assert "&lt;script&gt;alert(1)&lt;/script&gt;" in html
    assert "<script>" not in html
    assert "<script>alert(1)</script>" in text


def test_a_quote_in_the_link_cannot_break_out_of_the_href() -> None:
    composer = _composer()
    message = composer.verification("user@example.com", "王小明", 'https://x.test/"><b>')

    assert message.html is not None
    assert 'href="https://x.test/&quot;&gt;&lt;b&gt;"' in message.html
    assert "<b>" not in message.html
