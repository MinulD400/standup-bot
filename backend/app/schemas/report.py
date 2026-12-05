from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.standup import BlockerItem, SuggestedJiraUpdate


class ParticipantSummary(BaseModel):
    participant: str
    status: str  # "reported" | "skipped" | "incomplete"
    notes: list[str] = Field(default_factory=list)  # their own words; kept out of the AI summary
    reported: list[str] = Field(default_factory=list)
    verified: list[str] = Field(default_factory=list)
    needs_confirmation: list[str] = Field(default_factory=list)
    today_plan: list[str] = Field(default_factory=list)
    blockers: list[BlockerItem] = Field(default_factory=list)
    suggested_jira_updates: list[SuggestedJiraUpdate] = Field(default_factory=list)


class ReportBlocker(BaseModel):
    participant: str
    description: str
    related_team: str | None = None


class ApprovedReport(BaseModel):
    id: str
    meeting_id: str
    title: str
    date: str
    approved_by: str
    approved_at: datetime
    executive_summary: str
    participants: list[ParticipantSummary]
    blockers: list[ReportBlocker]
    action_items: list[str]
    organiser_notes: str | None = None
    persisted: bool = False
    summary_document: str | None = None  # Markdown written by the AI model, when configured
