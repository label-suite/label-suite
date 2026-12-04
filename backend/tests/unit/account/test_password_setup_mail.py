"""Unit tests for ``PasswordSetupMailComposer`` and ``PasswordSetupPolicy`` (task 4.1, D15).

Spec ``user-management`` "設定密碼信的寫法" at the composer layer: the subject, the plain
text and the HTML carry the approved ML-01 to ML-07 in both languages, Traditional
Chinese first; the link has the reset page's form ``/account/reset-password#token=…``
(built by the same function as the reset mail); the mail names no account status, role
or password; ``kind`` is ``password_setup``. The policy gives a link 24 hours.
"""

import re
from datetime import UTC, datetime, timedelta

import pytest

from app.mail import MailMessage
from app.modules.account.service import (
    PasswordResetMailComposer,
    PasswordSetupMailComposer,
    PasswordSetupPolicy,
)

BASE = "https://labels.example.test"
RAW = "q3Zt0b6m2y8Hc1kX4pV9aR7sLwE5uJdN0fGiTxYoBQc"
URL = re.compile(r"https?://[^\s<>\"']+")

ZH = (
    "王小明，你好：",
    "系統管理員已為你建立 Label Suite 帳號，之後用收到這封信的信箱登入。"
    "請開啟下方連結設定你的密碼。",
    "這個連結在 24 小時內有效，只能使用一次。過期的話，可以在登入頁點「忘記密碼？」"
    "重新申請，或請系統管理員重發。",
    "如果你沒有預期收到這封信，可以忽略它。",
)
"""ML-02, ML-03, ML-06 and ML-07 in Traditional Chinese."""

EN = (
    "Hi 王小明,",
    "A system administrator has created a Label Suite account for you. You will sign in"
    " with this email address. Open the link below to set your password.",
    "This link works for 24 hours and can be used only once. If it has expired, choose"
    " “Forgot password?” on the sign-in page to request a new one, or ask a system"
    " administrator to resend it.",
    "If you were not expecting this email, you can ignore it.",
)
"""The same four in English."""

FORBIDDEN = ("super_admin", "系統角色", "啟用", "停用", "inactive", "active account", "password:")


def _mail(name: str = "王小明", base: str | None = BASE) -> MailMessage:
    composer = PasswordSetupMailComposer(base)
    return composer.setup("ann@example.com", name, composer.link_for(RAW))


def _flat(text: str) -> str:
    return " ".join(text.split())


def test_the_link_has_the_reset_pages_form_built_by_the_shared_function() -> None:
    link = PasswordSetupMailComposer(f"{BASE}/").link_for(RAW)

    assert link == f"{BASE}/account/reset-password#token={RAW}"
    assert link == PasswordResetMailComposer(BASE).link_for(RAW)
    assert PasswordSetupMailComposer(None).link_for(RAW) == f"/account/reset-password#token={RAW}"


def test_the_subject_is_ml01_in_both_languages_chinese_first() -> None:
    mail = _mail()

    assert mail.subject == "設定你的 Label Suite 密碼 / Set up your Label Suite password"
    assert (mail.to, mail.kind) == ("ann@example.com", "password_setup")


def test_the_plain_text_holds_every_sentence_chinese_first_and_the_link() -> None:
    text = _flat(_mail().text)

    for sentence in (*ZH, *EN):
        assert _flat(sentence) in text, sentence
    assert text.index(ZH[-1]) < text.index(EN[0])
    assert URL.findall(text) == [f"{BASE}/account/reset-password#token={RAW}"] * 2


def test_the_html_holds_every_sentence_the_buttons_and_the_fallback_line() -> None:
    mail = _mail()
    assert mail.html is not None
    html = _flat(mail.html)

    for sentence in (*ZH, *EN):
        assert _flat(sentence) in html, sentence
    link = f"{BASE}/account/reset-password#token={RAW}"
    assert f'<a href="{link}">設定密碼</a>' in html
    assert f'<a href="{link}">Set your password</a>' in html
    assert f"如果按鈕無法開啟，請複製這個網址到瀏覽器：<br>{link}" in html
    assert f"If the button does not open, copy this address into your browser:<br>{link}" in html
    assert html.index("設定密碼</a>") < html.index("Set your password</a>")


def test_the_name_is_escaped_in_the_html() -> None:
    mail = _mail(name='<b>Ann</b> & "Co"')

    assert mail.html is not None
    assert "&lt;b&gt;Ann&lt;/b&gt; &amp; &quot;Co&quot;，你好：" in mail.html
    assert "<b>Ann</b>" not in mail.html


@pytest.mark.parametrize("part", ["subject", "text", "html"])
def test_the_mail_names_no_status_role_or_password(part: str) -> None:
    value = getattr(_mail(), part)

    for word in FORBIDDEN:
        assert word not in value


def test_the_policy_gives_a_link_24_hours() -> None:
    now = datetime(2026, 12, 4, 3, 0, tzinfo=UTC)

    assert PasswordSetupPolicy().link_ttl == timedelta(hours=24)
    assert PasswordSetupPolicy().expires_at(now) == now + timedelta(hours=24)
    with pytest.raises(ValueError, match="link_ttl"):
        PasswordSetupPolicy(link_ttl=timedelta(0))
