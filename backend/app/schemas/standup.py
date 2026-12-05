"""Structured standup data. The AI returns these shapes, never free-form paragraphs."""
from __future__ import annotations

from enum import Enum
from typing import Literal

from pydantic import BaseModel, Field

ClaimedStatus = Literal["done", "in_review", "in_progress"]


class ConversationState(str, Enum):
    WAITING_FOR_PARTICIPANT = "WAITING_FOR_PARTICIPANT"
    ASK_YESTERDAY_UPDATE = "ASK_YESTERDAY_UPDATE"
    ASK_TODAY_PLAN = "ASK_TODAY_PLAN"
    ASK_BLOCKERS = "ASK_BLOCKERS"
    CONFIRM_UNCLEAR_DETAILS = "CONFIRM_UNCLEAR_DETAILS"
    NEXT_PARTICIPANT = "NEXT_PARTICIPANT"
    SESSION_COMPLETE = "SESSION_COMPLETE"


class VerificationState(str, Enum):
    REPORTED = "reported"  # what the developer said; nothing in Jira to compare against
    VERIFIED = "verified"  # consistent with what Jira currently shows
    NEEDS_CONFIRMATION = "needs_confirmation"  # missing or conflicting information
    CONFIRMED = "confirmed"  # a conflict the participant has explicitly confirmed


class YesterdayItem(BaseModel):
    issue_key: str | None = None
    reported_update: str
    claimed_status: ClaimedStatus | None = None
    verification: VerificationState = VerificationState.REPORTED
    jira_status: str | None = None
    jira_summary: str | None = None
    needs_confirmation: bool = False
    note: str | None = None


class TodayItem(BaseModel):
    issue_key: str | None = None
    reported_plan: str
    verification: VerificationState = VerificationState.REPORTED
    jira_status: str | None = None
    jira_summary: str | None = None
    needs_confirmation: bool = False
    note: str | None = None


class BlockerItem(BaseModel):
    description: str
    related_team: str | None = None


class SuggestedJiraUpdate(BaseModel):
    """Jira is read-only in v1: these are suggestions an organiser can act on later."""

    issue_key: str
    current_status: str | None = None
    suggested_status: str
    reason: str


class ParticipantUpdate(BaseModel):
    jira_checks: list[str] = Field(default_factory=list)  # tickets still to be fixed in Jira
    participant: str
    notes: list[str] = Field(default_factory=list)  # their own words, saved here and never sent to the AI model
    yesterday: list[YesterdayItem] = Field(default_factory=list)
    today: list[TodayItem] = Field(default_factory=list)
    blockers: list[BlockerItem] = Field(default_factory=list)
    suggested_jira_updates: list[SuggestedJiraUpdate] = Field(default_factory=list)
    skipped: bool = False
    completed: bool = False


class ParticipantRef(BaseModel):
    display_name: str
    jira_account_id: str | None = None


class AgentTurn(BaseModel):
    say: str | None = None
    state: ConversationState
    current_speaker: str | None = None
    ignored: bool = False
    complete: bool = False
