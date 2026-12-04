from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.standup import ConversationState


class ParticipantIn(BaseModel):
    display_name: str = Field(min_length=1, max_length=120)
    email: str | None = None
    jira_account_id: str | None = None


class ParticipantOut(ParticipantIn):
    model_config = ConfigDict(from_attributes=True)
    id: int
    active: bool = True


class MeetingCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    join_url: str | None = None
    participant_ids: list[int] = Field(default_factory=list)


class MeetingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    title: str
    join_url: str | None = None
    status: str
    participant_ids: list[int] = Field(default_factory=list)
    adapter_call_id: str | None = None
    created_at: datetime
    started_at: datetime | None = None
    ended_at: datetime | None = None
    session: dict[str, Any] | None = None


class UtteranceIn(BaseModel):
    """Text produced by speech recognition. It is processed in memory and never stored."""

    speaker: str | None = None
    text: str


class UtteranceOut(BaseModel):
    say: str | None = None
    state: ConversationState
    current_speaker: str | None = None
    ignored: bool = False
    complete: bool = False


class AdapterEventIn(BaseModel):
    type: str  # joined | left | error
    call_id: str | None = None
    detail: str | None = None


class ApproveIn(BaseModel):
    approved_by: str = Field(min_length=1, max_length=200)
    organiser_notes: str | None = None


class ReportListItem(BaseModel):
    id: str
    meeting_id: str
    title: str
    date: str
    approved_by: str
    approved_at: datetime
