"""The standup conversation as an explicit state machine (not one giant prompt).

States: WAITING_FOR_PARTICIPANT -> ASK_YESTERDAY_UPDATE -> ASK_TODAY_PLAN -> ASK_BLOCKERS
        -> (CONFIRM_UNCLEAR_DETAILS when Jira conflicts) -> NEXT_PARTICIPANT -> SESSION_COMPLETE

Jira is read-only: when a report conflicts with Jira the agent asks for confirmation and records a
*suggested* update for the organiser; it never changes a ticket.

Raw utterances are processed in memory and dropped. Only structured updates are retained.
"""
from __future__ import annotations

import re
from typing import Any, Callable

from app.agents import question_generator as qg
from app.agents.response_extractor import ResponseExtractor
from app.integrations.jira_client import JiraError, JiraIssue, JiraSource, status_matches
from app.schemas.standup import (
    AgentTurn,
    ConversationState,
    ParticipantRef,
    ParticipantUpdate,
    SuggestedJiraUpdate,
    TodayItem,
    VerificationState,
    YesterdayItem,
)

S = ConversationState
_SKIP_RE = re.compile(r"^\W*(skip|pass|absent|not here|not available|on leave)\b", re.I)
_YES_RE = re.compile(r"\b(yes|yeah|yep|yup|correct|right|sure|ok|okay|confirmed?|it is|it was|please)\b", re.I)
_NO_RE = re.compile(r"\b(no|nope|nah|not|isn'?t|wasn'?t|don'?t)\b", re.I)

EventCallback = Callable[[str, dict[str, Any]], None]


def parse_yes_no(text: str) -> bool | None:
    yes, no = bool(_YES_RE.search(text)), bool(_NO_RE.search(text))
    if yes and not no:
        return True
    if no and not yes:
        return False
    return None


def _norm(value: str) -> str:
    return " ".join(value.lower().split())


class StandupAgent:
    def __init__(
        self,
        participants: list[ParticipantRef],
        jira: JiraSource | None,
        extractor: ResponseExtractor,
        on_event: EventCallback | None = None,
    ) -> None:
        self.participants = participants
        self._jira = jira
        self._extractor = extractor
        self._on_event = on_event
        self.updates: dict[str, ParticipantUpdate] = {p.display_name: ParticipantUpdate(participant=p.display_name) for p in participants}
        self.state = S.WAITING_FOR_PARTICIPANT
        self.index = 0
        self.jira_available = True
        self._issues: dict[str, list[JiraIssue]] = {}
        self._cache: dict[str, JiraIssue | None] = {}
        self._pending: list[tuple[str, YesterdayItem | TodayItem]] = []
        self._return_state: ConversationState | None = None
        self._reasked = False

    # ------------------------------------------------------------------ public API
    @property
    def current(self) -> ParticipantRef | None:
        return self.participants[self.index] if 0 <= self.index < len(self.participants) else None

    def progress(self) -> dict[str, Any]:
        total = len(self.participants)
        done = sum(1 for u in self.updates.values() if u.completed or u.skipped)
        return {"completed": done, "total": total, "current_index": self.index}

    def snapshot(self) -> dict[str, Any]:
        cur = self.current
        return {
            "state": self.state.value,
            "current_speaker": cur.display_name if cur and self.state != S.SESSION_COMPLETE else None,
            "progress": self.progress(),
            "jira_available": self.jira_available,
            "participants": [
                {
                    "name": p.display_name,
                    "status": "skipped" if self.updates[p.display_name].skipped
                    else "done" if self.updates[p.display_name].completed
                    else "active" if i == self.index and self.state not in (S.WAITING_FOR_PARTICIPANT, S.SESSION_COMPLETE)
                    else "waiting",
                }
                for i, p in enumerate(self.participants)
            ],
        }

    def begin(self) -> AgentTurn:
        if not self.participants:
            self.state = S.SESSION_COMPLETE
            self._emit_state()
            return self._turn(qg.no_participants())
        self._load_jira_context()
        self.index = 0
        return self._enter_participant(first=True)

    def _resolve_speaker(self, speaker: str) -> str | None:
        """Map a Teams display name to a participant: exact match, else a *unique* first-name match."""
        said = _norm(speaker)
        names = [p.display_name for p in self.participants]
        for name in names:
            if _norm(name) == said:
                return name
        matches = [n for n in names if _norm(n).split()[0] == said]
        return matches[0] if len(matches) == 1 and " " not in said else None

    def handle_utterance(self, speaker: str | None, text: str) -> AgentTurn:
        text = (text or "").strip()
        cur = self.current
        if self.state in (S.WAITING_FOR_PARTICIPANT, S.SESSION_COMPLETE) or cur is None or not text:
            return self._turn(None, ignored=True)
        if speaker and self._resolve_speaker(speaker) != cur.display_name:
            return self._turn(None, ignored=True)  # someone else (or an unknown person) is talking
        if _SKIP_RE.match(text):
            return self._skip_current()

        if self.state == S.ASK_YESTERDAY_UPDATE:
            return self._on_yesterday(cur, text)
        if self.state == S.ASK_TODAY_PLAN:
            return self._on_today(cur, text)
        if self.state == S.ASK_BLOCKERS:
            return self._on_blockers(cur, text)
        if self.state == S.CONFIRM_UNCLEAR_DETAILS:
            return self._on_confirmation(cur, text)
        return self._turn(None, ignored=True)

    # ------------------------------------------------------------------ Jira helpers
    def _load_jira_context(self) -> None:
        if self._jira is None:
            self.jira_available = False
            return
        for p in self.participants:
            if not p.jira_account_id:
                continue
            try:
                issues = self._jira.get_user_issues(p.jira_account_id)
            except JiraError:
                self.jira_available = False
                continue
            self._issues[p.display_name] = issues
            for issue in issues:
                self._cache[issue.key] = issue

    def _known_keys(self, name: str) -> list[str]:
        return [i.key for i in self._issues.get(name, [])]

    def _lookup(self, key: str) -> JiraIssue | None:
        if key in self._cache:
            return self._cache[key]
        issue: JiraIssue | None = None
        if self._jira is not None:
            try:
                issue = self._jira.get_issue(key)
            except JiraError:
                issue = None
        self._cache[key] = issue
        return issue

    # ------------------------------------------------------------------ answer handlers
    def _on_yesterday(self, cur: ParticipantRef, text: str) -> AgentTurn:
        update = self.updates[cur.display_name]
        update.yesterday = self._extractor.extract_yesterday(text, self._known_keys(cur.display_name))
        for item in update.yesterday:
            self._verify_yesterday(item)
            if item.needs_confirmation:
                self._pending.append(("yesterday", item))
        self._emit_update(cur.display_name)
        return self._after_answer(S.ASK_TODAY_PLAN)

    def _on_today(self, cur: ParticipantRef, text: str) -> AgentTurn:
        update = self.updates[cur.display_name]
        update.today = self._extractor.extract_today(text, self._known_keys(cur.display_name))
        for item in update.today:
            self._verify_today(item)
            if item.needs_confirmation:
                self._pending.append(("today", item))
        self._emit_update(cur.display_name)
        return self._after_answer(S.ASK_BLOCKERS)

    def _on_blockers(self, cur: ParticipantRef, text: str) -> AgentTurn:
        self.updates[cur.display_name].blockers = self._extractor.extract_blockers(text)
        self._emit_update(cur.display_name)
        return self._after_answer(S.NEXT_PARTICIPANT)

    def _on_confirmation(self, cur: ParticipantRef, text: str) -> AgentTurn:
        answer = parse_yes_no(text)
        if answer is None and not self._reasked:
            self._reasked = True
            return self._turn(qg.repeat_confirmation())
        self._reasked = False
        section, item = self._pending.pop(0)
        if answer is not None:
            self._resolve(cur.display_name, section, item, answer)
        self._emit_update(cur.display_name)
        if self._pending:
            return self._ask_pending()
        target = self._return_state or S.NEXT_PARTICIPANT
        self._return_state = None
        turn = self._go(target)
        return turn.model_copy(update={"say": f"{qg.acknowledge()} {turn.say}".strip() if turn.say else turn.say})

    # ------------------------------------------------------------------ verification
    def _verify_yesterday(self, item: YesterdayItem) -> None:
        if not item.issue_key:
            item.verification, item.note = VerificationState.REPORTED, "No Jira ticket mentioned."
            return
        issue = self._lookup(item.issue_key)
        if issue is None:
            item.verification = VerificationState.REPORTED
            item.note = f"{item.issue_key} could not be checked in Jira."
            return
        item.jira_status, item.jira_summary = issue.status, issue.summary
        if item.claimed_status and not status_matches(item.claimed_status, issue):
            item.verification, item.needs_confirmation = VerificationState.NEEDS_CONFIRMATION, True
        else:
            item.verification = VerificationState.VERIFIED

    def _verify_today(self, item: TodayItem) -> None:
        if not item.issue_key:
            item.verification, item.note = VerificationState.REPORTED, "No Jira ticket mentioned."
            return
        issue = self._lookup(item.issue_key)
        if issue is None:
            item.verification = VerificationState.REPORTED
            item.note = f"{item.issue_key} could not be checked in Jira."
            return
        item.jira_status, item.jira_summary = issue.status, issue.summary
        if issue.status_category == "done":
            item.verification, item.needs_confirmation = VerificationState.NEEDS_CONFIRMATION, True
        else:
            item.verification = VerificationState.VERIFIED

    def _resolve(self, name: str, section: str, item: YesterdayItem | TodayItem, answer: bool) -> None:
        update = self.updates[name]
        item.needs_confirmation = False
        if section == "yesterday" and isinstance(item, YesterdayItem):
            if answer:
                item.verification = VerificationState.CONFIRMED
                item.note = "Participant confirmed the Jira status is out of date."
                update.suggested_jira_updates.append(
                    SuggestedJiraUpdate(
                        issue_key=item.issue_key or "",
                        current_status=item.jira_status,
                        suggested_status=qg.CLAIM_TARGET_STATUS.get(item.claimed_status or "", "Review"),
                        reason=f"{name} reported it as {qg.CLAIM_LABEL.get(item.claimed_status or '', 'updated')}.",
                    )
                )
            else:
                item.verification = VerificationState.REPORTED
                item.claimed_status = None
                item.note = "Participant withdrew the status claim."
        elif isinstance(item, TodayItem):
            if answer:
                item.verification = VerificationState.CONFIRMED
                item.note = "Participant confirmed they are reopening this ticket."
                update.suggested_jira_updates.append(
                    SuggestedJiraUpdate(
                        issue_key=item.issue_key or "",
                        current_status=item.jira_status,
                        suggested_status="In Progress",
                        reason=f"{name} plans to work on a ticket that Jira shows as {item.jira_status}.",
                    )
                )
            else:
                item.verification = VerificationState.REPORTED
                item.note = "Participant said this ticket is not being worked on."

    # ------------------------------------------------------------------ transitions
    def _after_answer(self, next_state: ConversationState) -> AgentTurn:
        if self._pending:
            self._return_state = next_state
            return self._ask_pending()
        return self._go(next_state)

    def _ask_pending(self) -> AgentTurn:
        section, item = self._pending[0]
        self.state = S.CONFIRM_UNCLEAR_DETAILS
        self._emit_state()
        question = qg.confirm_yesterday(item) if isinstance(item, YesterdayItem) else qg.confirm_today(item)  # type: ignore[arg-type]
        return self._turn(question)

    def _go(self, state: ConversationState) -> AgentTurn:
        if state == S.ASK_TODAY_PLAN:
            self.state = state
            self._emit_state()
            return self._turn(qg.ask_today())
        if state == S.ASK_BLOCKERS:
            self.state = state
            self._emit_state()
            return self._turn(qg.ask_blockers())
        return self._finish_participant()

    def _enter_participant(self, first: bool) -> AgentTurn:
        cur = self.current
        assert cur is not None
        self.state = S.ASK_YESTERDAY_UPDATE
        self._pending.clear()
        self._return_state, self._reasked = None, False
        first_name = cur.display_name.split()[0]
        greeting = qg.opening(first_name) if first else qg.next_participant(first_name)
        self._emit_state()
        return self._turn(f"{greeting} {qg.ask_yesterday(self._issues.get(cur.display_name, []))}")

    def _finish_participant(self) -> AgentTurn:
        cur = self.current
        assert cur is not None
        self.state = S.NEXT_PARTICIPANT
        self.updates[cur.display_name].completed = True
        self._emit_update(cur.display_name)
        return self._advance()

    def _skip_current(self) -> AgentTurn:
        cur = self.current
        assert cur is not None
        self.updates[cur.display_name].skipped = True
        self._emit_update(cur.display_name)
        return self._advance()

    def _advance(self) -> AgentTurn:
        self.index += 1
        if self.index >= len(self.participants):
            self.state = S.SESSION_COMPLETE
            self._emit_state()
            skipped = sum(1 for u in self.updates.values() if u.skipped)
            return self._turn(qg.closing(skipped), complete=True)
        return self._enter_participant(first=False)

    # ------------------------------------------------------------------ events
    def _turn(self, say: str | None, ignored: bool = False, complete: bool = False) -> AgentTurn:
        cur = self.current
        speaker = cur.display_name if cur and self.state != S.SESSION_COMPLETE else None
        return AgentTurn(say=say, state=self.state, current_speaker=speaker, ignored=ignored, complete=complete)

    def _emit_state(self) -> None:
        if self._on_event:
            self._on_event("state", self.snapshot())

    def _emit_update(self, name: str) -> None:
        if self._on_event:
            u = self.updates[name]
            # Counts only: no utterance text is ever pushed to the dashboard.
            self._on_event(
                "update",
                {
                    "participant": name,
                    "yesterday": len(u.yesterday),
                    "today": len(u.today),
                    "blockers": len(u.blockers),
                    "needs_confirmation": sum(1 for i in [*u.yesterday, *u.today] if i.needs_confirmation),
                    "completed": u.completed,
                    "skipped": u.skipped,
                },
            )
