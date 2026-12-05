import pytest
from fastapi.testclient import TestClient

from app.agents.scripted_agent import _NOTHING, ScriptedAgent
from app.integrations.jira_client import JiraIssue
from app.main import create_app
from app.schemas.standup import ParticipantRef
from app.services import meeting_service, report_service
from tests.conftest import FakeJira, make_container


class Model:
    def chat_json(self, messages):
        return {"blocker": "Waiting for access."}


def make():
    agent = ScriptedAgent(ParticipantRef(display_name="Sam", jira_account_id="acc-1"), FakeJira(), Model())
    assert "finished last sprint" in agent.begin().say
    return agent


def current(key, status="Dev Inprogress", **fields):
    """A current ticket of Sam's with nothing wrong, unless told otherwise."""
    fields = {"start_date": "2026-12-01", "assignee": "Sam", "capex_code": "016/11/26", **fields}
    return JiraIssue(key, "s", status, "indeterminate", **fields)


def test_asks_done_then_current_then_blockers_and_ends():
    agent = make()
    say = lambda words: agent.handle_utterance(None, words)
    assert say("I finished PROJ-124").say == "PROJ-124, right?"
    after = say("yes").say
    assert "not Done" in after and "'agent' label" in after and "Will you fix it?" in after
    assert say("yes I will").say.endswith("What did you do on it?")
    assert say("Wrote the API").say.endswith("Which ticket are you working on now?")
    agent._jira.issues["PROJ-7"] = current("PROJ-7")
    assert say("7").say == "PROJ-7, right?"
    assert say("yes").say.endswith("What are you doing on it?")
    assert say("Building the login page").say == "When will you finish it?"
    assert say("today").say.endswith("Any other ticket you are currently working on?")
    assert say("no").say.endswith("Do you have any blockers?")
    assert say("I need access to the server").say.endswith("Is there anything else you want to add?")
    end = say("I am on leave on Friday")
    assert end.complete
    update = agent.updates["Sam"]
    assert update.notes == ["PROJ-124: Wrote the API", "PROJ-7: Building the login page",
                            "PROJ-7 expected finish: today", "Other: I am on leave on Friday"]
    assert update.blockers[0].description == "Waiting for access."
    assert len(update.jira_checks) == 2 and update.jira_checks[0].endswith("(will fix)")
    assert update.jira_checks[1].endswith("all good")


def test_several_current_tickets_and_a_fix_checked_again():
    agent = make()
    say = lambda words: agent.handle_utterance(None, words)
    for key in ("PROJ-7", "PROJ-8"):
        agent._jira.issues[key] = current(key)
    say("skip")
    say("7")
    assert "doing on it" in say("yes").say
    say("tests")
    assert "Any other ticket" in say("Friday").say
    say("also 8")
    say("yes")
    say("skip")
    assert "Any other ticket" in say("skip").say
    say("124")
    assert "Will you fix it?" in say("yes").say
    assert say("done").say.startswith("Not fixed yet.")
    agent._jira.issues["PROJ-124"] = current("PROJ-124")
    assert "is fixed" in say("I have updated it").say
    say("reviewing")
    say("Monday")
    assert say("No, that's all.").say.endswith("Do you have any blockers?")
    assert [i.issue_key for i in agent.updates["Sam"].today] == ["PROJ-7", "PROJ-8", "PROJ-124"]


def test_a_fix_that_is_not_confirmed_is_asked_once_more():
    agent = make()
    say = lambda words: agent.handle_utterance(None, words)
    say("skip")
    say("124")
    say("yes")
    assert "still needs fixing" in say("no").say
    assert "not confirmed" in say("no").say


def test_current_work_must_be_in_progress():
    agent = make()
    agent._jira.issues["PROJ-99"] = JiraIssue("PROJ-99", "Old task", "Done", "done", assignee="Sam")
    say = lambda words: agent.handle_utterance(None, words)
    say("skip")
    say("99")
    again = say("yes").say
    assert "already Done" in again and again.endswith("Which ticket are you working on now?")
    say("130")
    after = say("yes").say
    assert "move it to Dev In Progress" in after and "Will you fix it?" in after
    assert say("okay").say.endswith("What are you doing on it?")


def test_plain_in_progress_must_be_corrected():
    agent = make()
    say = lambda words: agent.handle_utterance(None, words)
    say("skip")
    say("124")
    assert "In Progress is the wrong status, move it to Dev In Progress" in say("yes").say


def test_dev_inprogress_counts_as_in_progress():
    agent = make()
    agent._jira.issues["PROJ-7"] = current("PROJ-7")
    say = lambda words: agent.handle_utterance(None, words)
    say("skip")
    say("7")
    assert "status is correct" in say("yes").say


def test_missing_capex_code_and_time_on_a_story():
    agent = make()
    agent._jira.issues["PROJ-7"] = current("PROJ-7", capex_code=None, issue_type="Story", time_spent=3600)
    say = lambda words: agent.handle_utterance(None, words)
    say("skip")
    say("7")
    said = say("yes").say
    assert "assigned to you and the status is correct. Please fix:" in said
    assert "There is no CapEx code, ask Rusiru aiya for it." in said
    assert "move it to its tasks or sub-tasks" in said and "work log" not in said


def test_someone_elses_ticket_is_refused_before_anything_else():
    agent = make()
    agent._jira.issues["PROJ-50"] = JiraIssue("PROJ-50", "s", "To Do", "new", assignee="Alex Doe", assignee_id="acc-2")
    say = lambda words: agent.handle_utterance(None, words)
    say("50")
    assert say("yes").say == "PROJ-50 is assigned to Alex Doe, not you. Your ticket number?"


def test_with_a_project_key_only_named_tickets_are_read(monkeypatch):
    monkeypatch.setenv("JIRA_PROJECT_KEY", "proj")
    jira = FakeJira()
    jira.get_user_issues = lambda *args, **kwargs: pytest.fail("their ticket list was searched")
    jira.issues["PROJ-7"] = current("PROJ-7", assignee=None, assignee_id="acc-1")
    agent = ScriptedAgent(ParticipantRef(display_name="Sam", jira_account_id="acc-1"), jira, Model())
    agent.prepare()
    agent.begin()
    assert agent.known_keys() == ["PROJ-0"]
    agent.handle_utterance(None, "skip")
    assert agent.handle_utterance(None, "proj 7").say == "PROJ-7, right?"
    assert "status is correct" in agent.handle_utterance(None, "yes").say


def test_any_label_containing_agent_counts():
    done = dict(key="A-1", summary="s", status="Done", status_category="done")
    assert "'agent' label" not in JiraIssue(**done, labels=("agentic",)).missing()
    assert "'agent' label" in JiraIssue(**done, labels=("model-claude-sonnet-5-5",)).missing()


def test_wrong_number_off_topic_and_hang_up():
    agent = make()
    say = lambda words: agent.handle_utterance(None, words)
    assert "which ticket number" in say("Did you see the match?").say
    say("999")
    assert "can't find PROJ-999" in say("yes").say
    assert say("hang up the call").complete


def test_unclear_answers_are_asked_again():
    agent = make()
    say = lambda words: agent.handle_utterance(None, words)
    assert "which ticket number" in say(".").say
    assert say("DEL124").say == "PROJ-124, right?"  # wrong prefix, right number
    assert say("PAL-124").say == "PROJ-124, right?"
    assert "Yes or no" in say("Hmm.").say
    assert "PROJ-124 is assigned to you" in say("I assure you can check on that.").say


def test_a_step_is_left_after_two_clarifications():
    agent = make()
    say = lambda words: agent.handle_utterance(None, words)
    assert "which ticket number" in say("mumble").say
    assert "or say skip" in say("mumble").say
    assert "skipping" in say("mumble").say


def test_a_blocker_that_starts_with_no_is_not_lost():
    for words in ("No.", "No blockers, thank you.", "Nothing is blocking me right now", "No blockers from my side.", "All good"):
        assert _NOTHING.search(words), words
    for words in ("No, I still need access", "Nothing works on the server", "Not really, but the build fails"):
        assert not _NOTHING.search(words), words


def test_each_meeting_is_saved_once_with_notes_kept_from_the_ai():
    container = make_container(persist_reports=True)
    sent = []

    class Writer(Model):
        def summarise(self, facts):
            sent.append(facts)
            return "Summary"

    container.writer = Writer()
    with TestClient(create_app(container)) as client:
        person = client.post("/api/participants", json={"display_name": "Sam", "jira_account_id": "acc-1"}).json()
        for title in ("Monday", "Tuesday"):
            meeting = client.post("/api/meetings", json={"title": title, "participant_ids": [person["id"]]}).json()["id"]
            with container.session_factory() as db:
                row = meeting_service.get_meeting(db, meeting)
                meeting_service.start_session(container, db, row)
                for words in ("skip", "skip", "No blockers.", "My private note"):
                    meeting_service.handle_utterance(container, db, row, "Sam", words)
        reports = client.get("/api/reports").json()
        assert sorted(r["title"] for r in reports) == ["Monday", "Tuesday"]
        saved = client.get(f"/api/reports/{reports[0]['id']}").json()
        assert saved["persisted"] and saved["participants"][0]["notes"] == ["Other: My private note"]
        with container.session_factory() as db:
            report_service.approve(container, db, meeting_service.get_meeting(db, meeting), "Lead", None)
        assert len(client.get("/api/reports").json()) == 2
        assert sent and "My private note" not in str(sent)
