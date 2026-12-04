"""All wording the assistant speaks. Kept separate so tone and Jira-aware follow-ups are easy to tune."""
from __future__ import annotations

from app.integrations.jira_client import JiraIssue
from app.schemas.standup import TodayItem, YesterdayItem

CLAIM_LABEL = {"done": "completed", "in_review": "ready for review", "in_progress": "in progress"}
CLAIM_TARGET_STATUS = {"done": "Done", "in_review": "In Review", "in_progress": "In Progress"}


def opening(first_name: str) -> str:
    return (
        "Good morning. I'm the DSA, an AI standup assistant. I'll ask each person for their update, "
        "check it against Jira, and the organiser will review the notes afterwards. "
        f"Let's start with {first_name}."
    )


def next_participant(first_name: str) -> str:
    return f"Thanks. Next up is {first_name}."


def _issue_context(issues: list[JiraIssue]) -> str:
    if not issues:
        return ""
    parts = [f"{i.key} ({i.summary}) is {i.status}" for i in issues[:3]]
    return " In Jira I can see that " + "; ".join(parts) + "."


def ask_yesterday(issues: list[JiraIssue]) -> str:
    return f"{_issue_context(issues)} What did you work on yesterday?".strip()


def ask_today() -> str:
    return "What are you planning to work on today?"


def ask_blockers() -> str:
    return "Are you blocked by anything?"


def confirm_yesterday(item: YesterdayItem) -> str:
    claim = CLAIM_LABEL.get(item.claimed_status or "", "updated")
    title = f" ({item.jira_summary})" if item.jira_summary else ""
    return (
        f"You mentioned {item.issue_key}{title} is {claim}, but Jira currently shows {item.jira_status}. "
        "Is the Jira status out of date?"
    )


def confirm_today(item: TodayItem) -> str:
    title = f" ({item.jira_summary})" if item.jira_summary else ""
    return f"{item.issue_key}{title} is already {item.jira_status} in Jira. Are you reopening it?"


def repeat_confirmation() -> str:
    return "Sorry, I didn't catch that. Please answer yes or no."


def acknowledge() -> str:
    return "Thanks, noted."


def closing(skipped: int) -> str:
    extra = f" {skipped} participant{'s were' if skipped != 1 else ' was'} skipped." if skipped else ""
    return "That's everyone, thank you." + extra + " The organiser will now review and approve the summary."


def no_participants() -> str:
    return "There are no participants selected for this standup."
