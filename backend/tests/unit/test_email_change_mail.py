"""Unit tests for ``EmailChangeMailComposer`` (email-change system-design D13, §驗證信).

[01-04-S91] The verification mail goes to the new Email only, bilingual with Traditional
Chinese first in the subject and both bodies, with exactly one link per body in the form
``{PUBLIC_BASE_URL}/account/verify-email-change#token=<token>``; it states neither the
link lifetime nor an account state, and the name is escaped in the HTML body.
"""

import re

import pytest

from app.modules.account.service.email_change_mail import (
    MAIL_KIND,
    VERIFY_EMAIL_CHANGE_PATH,
    EmailChangeMailComposer,
)

BASE = "https://labels.example.test"
LINK_VALUE = "AbC-123_xyz"
NEW_EMAIL = "new@example.com"
LINK_PATTERN = re.compile(r"https?://[^\s\"<>]+")


@pytest.fixture
def composer() -> EmailChangeMailComposer:
    return EmailChangeMailComposer(BASE)


def test_the_link_carries_the_token_in_the_fragment(composer: EmailChangeMailComposer) -> None:
    assert VERIFY_EMAIL_CHANGE_PATH == "/account/verify-email-change"
    assert composer.link_for(LINK_VALUE) == f"{BASE}/account/verify-email-change#token={LINK_VALUE}"


def test_a_trailing_slash_of_the_base_url_does_not_double(
    composer: EmailChangeMailComposer,
) -> None:
    assert EmailChangeMailComposer(f"{BASE}/").link_for(LINK_VALUE) == composer.link_for(LINK_VALUE)


def test_01_04_s91_the_mail_goes_to_the_new_email_only(
    composer: EmailChangeMailComposer,
) -> None:
    """[01-04-S91] One recipient, the new Email; the kind is ``email_change``."""
    message = composer.verification(NEW_EMAIL, "王小明", composer.link_for(LINK_VALUE))

    assert message.to == NEW_EMAIL
    assert message.kind == MAIL_KIND == "email_change"
    assert message.html is not None


def test_01_04_s91_chinese_comes_first_in_the_subject_and_both_bodies(
    composer: EmailChangeMailComposer,
) -> None:
    """[01-04-S91] Traditional Chinese before English everywhere."""
    message = composer.verification(NEW_EMAIL, "王小明", composer.link_for(LINK_VALUE))
    assert message.html is not None

    assert message.subject == "確認你的 Label Suite 新 Email / Confirm your new Label Suite email"
    for body in (message.text, message.html):
        assert body.index("你要求把 Label Suite 帳號的登入 Email 改成這個地址") < body.index(
            "You asked to change the sign-in email"
        )


def test_01_04_s91_each_body_holds_exactly_one_fragment_link(
    composer: EmailChangeMailComposer,
) -> None:
    """[01-04-S91] One distinct link per body, the verification link with the token."""
    link = composer.link_for(LINK_VALUE)
    message = composer.verification(NEW_EMAIL, "王小明", link)
    assert message.html is not None

    for body in (message.text, message.html):
        assert set(LINK_PATTERN.findall(body)) == {link}
        assert "/account/verify-email-change#token=" in body
        assert NEW_EMAIL not in body


@pytest.mark.parametrize("word", ["分鐘", "minute", "30", "停用", "匿名化", "inactive", "anonym"])
def test_01_04_s91_the_mail_states_no_lifetime_and_no_account_state(
    composer: EmailChangeMailComposer, word: str
) -> None:
    """[01-04-S91] Neither the lifetime nor an account state is written."""
    message = composer.verification(NEW_EMAIL, "王小明", composer.link_for(LINK_VALUE))
    assert message.html is not None

    for part in (message.subject, message.text, message.html):
        assert word not in part


def test_01_04_s91_the_name_is_escaped_in_the_html_body(
    composer: EmailChangeMailComposer,
) -> None:
    """[01-04-S91] A name with markup cannot inject HTML."""
    name = '<script>alert("x")</script>&'
    message = composer.verification(NEW_EMAIL, name, composer.link_for(LINK_VALUE))
    assert message.html is not None

    assert name not in message.html
    assert "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;" in message.html
    assert message.text.startswith(f"{name}，你好：")
