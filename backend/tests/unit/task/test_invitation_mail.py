"""The task invitation mail (spec task-invitations "寄出邀請只帶任務名稱、角色與連結"; design D9;
ui-design §文案「邀請信」).

The mail is bilingual in one message. It carries only the task name, the role and the link
to the sign-in page with the invitation code; the task name is escaped in the HTML body.
Nothing of the task's settings or guideline is an argument, so nothing of it can be in it.
"""

import inspect

from app.modules.task.service.invitation_mail import MAIL_KIND, TaskInvitationMailComposer

BASE = "https://labels.example.org/suite"
NAME = '<b>Spam & "eggs"</b>'
COMPOSER = TaskInvitationMailComposer(BASE)


def test_the_subject_names_the_task_in_both_languages() -> None:
    mail = COMPOSER.invitation(
        to="invitee@example.com",
        task_name="Sentiment",
        task_role="annotator",
        link=COMPOSER.link_for("t"),
    )

    assert mail.subject == (
        '邀請你加入任務「Sentiment」 / You\'re invited to join the task "Sentiment"'
    )
    assert mail.kind == MAIL_KIND == "task_invitation"
    assert mail.to == "invitee@example.com"


def test_the_bodies_carry_the_role_and_the_sign_in_link() -> None:
    mail = COMPOSER.invitation(
        to="invitee@example.com",
        task_name="Sentiment",
        task_role="reviewer",
        link=COMPOSER.link_for("tok-123"),
    )
    link = f"{BASE}/account/login?taskInvitation=tok-123"

    assert "你被邀請以「審核員」加入任務「Sentiment」。" in mail.text
    assert 'You have been invited to join the task "Sentiment" as reviewer.' in mail.text
    assert link in mail.text
    assert mail.html is not None
    assert f'href="{link}"' in mail.html
    assert "接受邀請" in mail.html and "Accept the invitation" in mail.html


def test_the_annotator_role_reads_as_annotator() -> None:
    mail = COMPOSER.invitation(
        to="invitee@example.com", task_name="T", task_role="annotator", link=COMPOSER.link_for("t")
    )

    assert "「標記員」" in mail.text and " as annotator." in mail.text


def test_both_bodies_say_in_both_languages_how_long_the_link_is_valid() -> None:
    """Scenario: 邀請信的內容."""
    mail = COMPOSER.invitation(
        to="invitee@example.com", task_name="T", task_role="reviewer", link=COMPOSER.link_for("t")
    )

    for body in (mail.text, mail.html):
        assert body is not None
        assert body.count("這個連結 7 天內有效。") == 1
        assert body.count("This link is valid for 7 days.") == 1


def test_the_task_name_is_escaped_in_the_html_body() -> None:
    mail = COMPOSER.invitation(
        to="invitee@example.com", task_name=NAME, task_role="reviewer", link=COMPOSER.link_for("t")
    )

    assert mail.html is not None
    assert "<b>Spam" not in mail.html
    assert "&lt;b&gt;Spam &amp; &quot;eggs&quot;&lt;/b&gt;" in mail.html


def test_the_composer_takes_nothing_but_the_name_role_link_and_recipient() -> None:
    parameters = set(inspect.signature(TaskInvitationMailComposer.invitation).parameters)

    assert parameters == {"self", "to", "task_name", "task_role", "link"}
    assert COMPOSER.link_for("abc") == f"{BASE}/account/login?taskInvitation=abc"
