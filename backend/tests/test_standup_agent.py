from __future__ import annotations

import json

import httpx

from app.agents.response_extractor import LLMResponseExtractor, RuleBasedExtractor, detect_status, find_issue_keys
from app.agents.standup_agent import StandupAgent, parse_yes_no
from app.schemas.standup import ConversationState as S
from app.schemas.standup import ParticipantRef, VerificationState
from tests.conftest import FakeJira


def make_agent(names=("Dev A",), events=None):
    people = [ParticipantRef(display_name=n, jira_account_id="acc-1" if i == 0 else None) for i, n in enumerate(names)]
    cb = (lambda kind, payload: events.append((kind, payload))) if events is not None else None
    return StandupAgent(people, FakeJira(), RuleBasedExtractor(), on_event=cb)


def test_issue_key_detection():
    assert find_issue_keys("did PROJ-124 and proj-9", []) == ["PROJ-124"]  # lower-case needs to be a known key
    assert find_issue_keys("proj 124 is done", ["PROJ-124"]) == ["PROJ-124"]
    assert find_issue_keys("the covid-19 thing", []) == []


def test_status_detection():
    assert detect_status("I created a pull request") == "in_review"
    assert detect_status("completed the login page") == "done"
    assert detect_status("still working on it") == "in_progress"
    assert detect_status("had some meetings") is None


def test_yes_no_parsing():
    assert parse_yes_no("Yes, it is") is True
    assert parse_yes_no("No, it's still in progress") is False
    assert parse_yes_no("mmm maybe") is None
    assert parse_yes_no("yes but not merged") is None


def test_blocker_extraction():
    ex = RuleBasedExtractor()
    assert ex.extract_blockers("No, nothing blocking me") == []
    blocker = ex.extract_blockers("I need the API response format from the backend team.")[0]
    assert blocker.related_team == "backend"


def test_full_standup_flow_matches_the_design_example():
    events: list = []
    agent = make_agent(events=events)

    turn = agent.begin()
    assert turn.state == S.ASK_YESTERDAY_UPDATE
    assert "PROJ-124" in turn.say and "What did you work on yesterday" in turn.say

    turn = agent.handle_utterance("Dev A", "I completed the authentication changes for PROJ-124 and started the dashboard work.")
    assert turn.state == S.CONFIRM_UNCLEAR_DETAILS
    assert "Jira currently shows In Progress" in turn.say
    item = agent.updates["Dev A"].yesterday[0]
    assert item.verification == VerificationState.NEEDS_CONFIRMATION  # reported "done", Jira says In Progress

    turn = agent.handle_utterance("Dev A", "Yes, I created a pull request")
    assert turn.state == S.ASK_TODAY_PLAN
    assert item.verification == VerificationState.CONFIRMED
    suggestion = agent.updates["Dev A"].suggested_jira_updates[0]
    assert (suggestion.issue_key, suggestion.current_status, suggestion.suggested_status) == ("PROJ-124", "In Progress", "Done")

    turn = agent.handle_utterance("Dev A", "I'll continue the dashboard task, PROJ-130.")
    assert turn.state == S.ASK_BLOCKERS
    assert agent.updates["Dev A"].today[0].verification == VerificationState.VERIFIED

    turn = agent.handle_utterance("Dev A", "I need the API response format from the backend team.")
    assert turn.state == S.SESSION_COMPLETE and turn.complete
    update = agent.updates["Dev A"]
    assert update.completed and update.blockers[0].related_team == "backend"

    # Dashboard events carry state/progress/counts, never speech.
    assert {kind for kind, _ in events} == {"state", "update"}
    assert "completed the authentication" not in json.dumps(events)


def test_participant_can_withdraw_a_status_claim():
    agent = make_agent()
    agent.begin()
    agent.handle_utterance(None, "Finished PROJ-124.")
    agent.handle_utterance(None, "No, it's still in progress")
    item = agent.updates["Dev A"].yesterday[0]
    assert item.claimed_status is None and item.verification == VerificationState.REPORTED
    assert agent.updates["Dev A"].suggested_jira_updates == []


def test_planning_work_on_a_done_ticket_asks_to_confirm():
    agent = make_agent()
    agent.begin()
    agent.handle_utterance(None, "Worked on PROJ-130.")  # matches To Do? no claim words -> verified
    assert agent.state == S.ASK_TODAY_PLAN
    turn = agent.handle_utterance(None, "Going to look at PROJ-99.")
    assert turn.state == S.CONFIRM_UNCLEAR_DETAILS and "already Done" in turn.say
    turn = agent.handle_utterance(None, "Yes")
    assert turn.state == S.ASK_BLOCKERS
    assert agent.updates["Dev A"].suggested_jira_updates[0].suggested_status == "In Progress"


def test_unknown_ticket_is_reported_not_blocked():
    agent = make_agent()
    agent.begin()
    agent.handle_utterance(None, "Completed NOPE-1.")
    item = agent.updates["Dev A"].yesterday[0]
    assert item.verification == VerificationState.REPORTED and "could not be checked" in item.note
    assert agent.state == S.ASK_TODAY_PLAN  # no confirmation question for something Jira cannot answer


def test_unclear_confirmation_is_asked_once_then_left_unresolved():
    agent = make_agent()
    agent.begin()
    agent.handle_utterance(None, "Completed PROJ-124.")
    turn = agent.handle_utterance(None, "mmm")
    assert turn.state == S.CONFIRM_UNCLEAR_DETAILS and "yes or no" in turn.say
    turn = agent.handle_utterance(None, "dunno")
    assert turn.state == S.ASK_TODAY_PLAN
    assert agent.updates["Dev A"].yesterday[0].verification == VerificationState.NEEDS_CONFIRMATION


def test_turn_taking_ignores_other_speakers_and_supports_skip():
    agent = make_agent(("Dev A", "Dev B"))
    agent.begin()
    assert agent.handle_utterance("Dev B", "Hello there").ignored  # not their turn
    turn = agent.handle_utterance("Dev A", "skip")
    assert turn.state == S.ASK_YESTERDAY_UPDATE and turn.current_speaker == "Dev B"
    assert "Next up is Dev" in turn.say and agent.updates["Dev A"].skipped
    turn = agent.handle_utterance("Dev B", "skip")
    assert turn.complete and "2 participants were skipped" in turn.say


def test_speaker_matching_is_strict():
    agent = make_agent(("Priya Nair", "Priya Shah", "Sam Lee"))
    agent.begin()
    assert agent.handle_utterance("Sam Lee", "hello").ignored  # wrong person
    assert agent.handle_utterance("Priya", "hello").ignored  # ambiguous first name is not trusted
    assert agent.handle_utterance("Guest User", "hello").ignored  # unknown Teams display name
    assert not agent.handle_utterance("priya  nair", "Completed PROJ-124.").ignored  # case/whitespace-insensitive exact match
    solo = make_agent(("Sam Lee", "Priya Shah"))
    solo.begin()
    assert not solo.handle_utterance("Sam", "Completed PROJ-124.").ignored  # unique first name is accepted


def test_no_participants_and_jira_outage():
    agent = StandupAgent([], FakeJira(), RuleBasedExtractor())
    assert agent.begin().state == S.SESSION_COMPLETE

    class Down:
        def get_user_issues(self, *a, **k):
            from app.integrations.jira_client import JiraError

            raise JiraError("down")

        get_issue = get_user_issues

    down = StandupAgent([ParticipantRef(display_name="Dev A", jira_account_id="acc-1")], Down(), RuleBasedExtractor())
    assert down.begin().state == S.ASK_YESTERDAY_UPDATE and down.jira_available is False
    down.handle_utterance(None, "Completed PROJ-124.")
    assert down.state == S.ASK_TODAY_PLAN  # degrades gracefully instead of crashing


def test_llm_extractor_parses_json_and_falls_back_on_failure():
    def ok(request: httpx.Request) -> httpx.Response:
        content = json.dumps({"items": [{"issue_key": "PROJ-1", "reported_update": "did it", "claimed_status": "done"}]})
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})

    good = LLMResponseExtractor("k", "m", "http://llm.invalid/v1", transport=httpx.MockTransport(ok))
    assert good.extract_yesterday("anything", [])[0].claimed_status == "done"

    bad = LLMResponseExtractor("k", "m", "http://llm.invalid/v1", transport=httpx.MockTransport(lambda r: httpx.Response(500)))
    assert bad.extract_yesterday("Completed PROJ-5.", [])[0].issue_key == "PROJ-5"  # rule-based fallback
    assert bad.extract_blockers("none") == []
