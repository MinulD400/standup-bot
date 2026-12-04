from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents.progress import step
from app.models.models import Meeting, Report
from app.schemas.api import ReportListItem
from app.schemas.report import ApprovedReport, ParticipantSummary, ReportBlocker
from app.schemas.standup import ParticipantUpdate, VerificationState
from app.services.container import Container
from app.services.errors import ConflictError, NotFoundError


def _line(key: str | None, text: str) -> str:
    return f"{key or 'General'}: {text}"


def summarise_participant(update: ParticipantUpdate) -> ParticipantSummary:
    summary = ParticipantSummary(participant=update.participant, status="incomplete")
    if update.skipped:
        summary.status = "skipped"
        return summary
    if update.completed:
        summary.status = "reported"
    for item in update.yesterday:
        if not item.reported_update.strip(" ."):
            continue
        line = _line(item.issue_key, item.reported_update)
        if item.verification in (VerificationState.VERIFIED, VerificationState.CONFIRMED):
            summary.verified.append(line)
        elif item.verification == VerificationState.NEEDS_CONFIRMATION:
            summary.needs_confirmation.append(f"{line} (Jira shows {item.jira_status})")
        else:
            summary.reported.append(line)
    for item in update.today:
        if not item.reported_plan.strip(" ."):
            continue
        line = _line(item.issue_key, item.reported_plan)
        summary.today_plan.append(line)
        if item.verification == VerificationState.NEEDS_CONFIRMATION:
            summary.needs_confirmation.append(f"{line} (Jira shows {item.jira_status})")
    for check in update.jira_checks:
        if check.endswith(("all fields filled", "all good")):
            summary.verified.append(f"Jira OK - {check}")
        else:
            summary.needs_confirmation.append(f"Jira to fix - {check}")
    summary.blockers = list(update.blockers)
    summary.suggested_jira_updates = list(update.suggested_jira_updates)
    return summary


def build_report(meeting: Meeting, updates: list[ParticipantUpdate], approved_by: str, notes: str | None) -> ApprovedReport:
    participants = [summarise_participant(u) for u in updates]
    blockers = [
        ReportBlocker(participant=p.participant, description=b.description, related_team=b.related_team)
        for p in participants
        for b in p.blockers
    ]
    actions = [
        f"Unblock {b.participant}: {b.description}" + (f" (needs input from {b.related_team})" if b.related_team else "")
        for b in blockers
    ]
    reported = sum(1 for p in participants if p.status == "reported")
    open_items = sum(len(p.needs_confirmation) for p in participants)
    when = meeting.started_at or meeting.created_at
    return ApprovedReport(
        id=uuid.uuid4().hex,
        meeting_id=meeting.id,
        title=meeting.title,
        date=when.date().isoformat(),
        approved_by=approved_by,
        approved_at=datetime.now(timezone.utc),
        executive_summary=(
            f"{reported} of {len(participants)} participants gave an update; "
            f"{len(blockers)} blocker(s) raised; {open_items} item(s) still need confirmation against Jira."
        ),
        participants=participants,
        blockers=blockers,
        action_items=actions,
        organiser_notes=notes,
    )


DRAFT = "nobody yet (automatic draft)"


def _drop_drafts(container: Container, meeting_id: str) -> None:
    for report_id, report in list(container.memory_reports.items()):
        if report.meeting_id == meeting_id and report.approved_by == DRAFT:
            del container.memory_reports[report_id]


def save_draft(container: Container, meeting: Meeting) -> None:
    """Show the organiser a report as soon as the call ends. Kept in memory only until it is approved."""
    session = container.sessions.get(meeting.id)
    if session is None:
        return
    report = build_report(meeting, list(session.agent.updates.values()), DRAFT, None)
    report.title = f"DRAFT: {report.title}"
    _drop_drafts(container, meeting.id)
    container.memory_reports[report.id] = report


def approve(container: Container, db: Session, meeting: Meeting, approved_by: str, notes: str | None) -> ApprovedReport:
    if meeting.status == "approved":
        raise ConflictError("This meeting has already been approved.")
    session = container.sessions.get(meeting.id)
    if session is None:
        raise ConflictError("There is no standup data to approve (the session has not run, or it expired).")
    report = build_report(meeting, list(session.agent.updates.values()), approved_by, notes)
    _drop_drafts(container, meeting.id)
    if container.writer is not None:
        step("Writing the team summary")
        report.summary_document = container.writer.summarise(
            report.model_dump(mode="json", include={"title", "date", "participants", "blockers", "action_items"})
        )
    if container.settings.persist_reports:
        report.persisted = True
        db.add(Report(id=report.id, meeting_id=meeting.id, approved_by=approved_by, approved_at=report.approved_at,
                      content=report.model_dump(mode="json")))
    else:
        container.memory_reports[report.id] = report
    meeting.status = "approved"
    db.commit()
    container.sessions.remove(meeting.id)  # drop the in-memory structured updates once approved
    container.hub.publish(meeting.id, {"type": "meeting_status", "status": meeting.status, "report_id": report.id})
    return report


def get_report(container: Container, db: Session, report_id: str) -> ApprovedReport:
    if report_id in container.memory_reports:
        return container.memory_reports[report_id]
    row = db.get(Report, report_id)
    if row is None:
        raise NotFoundError("Report not found.")
    return ApprovedReport(**row.content)


def list_reports(container: Container, db: Session) -> list[ReportListItem]:
    reports: list[ApprovedReport] = list(container.memory_reports.values())
    reports += [ApprovedReport(**r.content) for r in db.scalars(select(Report))]
    reports.sort(key=lambda r: r.approved_at, reverse=True)
    return [
        ReportListItem(id=r.id, meeting_id=r.meeting_id, title=r.title, date=r.date, approved_by=r.approved_by, approved_at=r.approved_at)
        for r in reports
    ]
