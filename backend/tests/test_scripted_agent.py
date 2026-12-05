from app.agents.scripted_agent import _NOTHING, ScriptedAgent
from app.integrations.jira_client import JiraIssue
from app.schemas.standup import ParticipantRef
from tests.conftest import FakeJira


class Model:
    def chat_json(self, messages):
        return {"blocker": "Waiting for access."}


def make():
    agent = ScriptedAgent(ParticipantRef(display_name="Sam", jira_account_id="acc-1"), FakeJira(), Model())
    assert "finished in the previous sprint" in agent.begin().say
    return agent


def test_asks_done_then_current_then_blockers_and_ends():
    agent = make()
    say = lambda words: agent.handle_utterance(None, words)
    assert say("I finished PROJ-124").say == "Shall I check PROJ-124? Is that the right ticket?"
    after = say("yes").say
    assert "not Done" in after and "'agent' label" in after and after.endswith("which ticket are you working on now?")
    assert say("124").say.startswith("Shall I check PROJ-124?")
    assert say("yes").say.endswith("is anything blocking you?")
    end = say("I need access to the server")
    assert end.complete
    update = agent.updates["Sam"]
    assert update.blockers[0].description == "Waiting for access."
    assert len(update.jira_checks) == 2 and update.jira_checks[1].endswith("all good")


def test_current_work_must_be_in_progress():
    agent = make()
    say = lambda words: agent.handle_utterance(None, words)
    say("skip")
    say("99")
    again = say("yes").say
    assert "cannot be your current work" in again and again.endswith("Which ticket are you working on now?")
    say("130")
    after = say("yes").say  # asked once more only
    assert "move it to Dev In Progress" in after and after.endswith("is anything blocking you?")


def test_dev_inprogress_counts_as_in_progress():
    agent = make()
    agent._jira.issues["PROJ-7"] = JiraIssue("PROJ-7", "s", "Dev Inprogress", "indeterminate")
    say = lambda words: agent.handle_utterance(None, words)
    say("skip")
    say("7")
    assert "that is fine" in say("yes").say


def test_any_label_containing_agent_counts():
    done = dict(key="A-1", summary="s", status="Done", status_category="done")
    assert "'agent' label" not in JiraIssue(**done, labels=("agent-planned",)).missing()
    assert "'agent' label" in JiraIssue(**done, labels=("model-claude-sonnet-5-5",)).missing()


def test_wrong_number_off_topic_and_hang_up():
    agent = make()
    say = lambda words: agent.handle_utterance(None, words)
    assert "did not catch that" in say("Did you see the match?").say
    say("999")
    assert "cannot find PROJ-999" in say("yes").say
    assert say("hang up the call").complete


def test_unclear_answers_are_asked_again():
    agent = make()
    say = lambda words: agent.handle_utterance(None, words)
    assert "did not catch that" in say(".").say
    assert say("DEL124").say.startswith("Shall I check PROJ-124?")  # wrong prefix, right number
    assert say("PAL-124").say.startswith("Shall I check PROJ-124?")
    assert "yes or a no" in say("Hmm.").say
    assert "For PROJ-124" in say("I assure you can check on that.").say


def test_a_step_is_left_after_two_clarifications():
    agent = make()
    say = lambda words: agent.handle_utterance(None, words)
    assert "did not catch that" in say("mumble").say
    assert "or say skip" in say("mumble").say
    assert "leave that one" in say("mumble").say


def test_a_blocker_that_starts_with_no_is_not_lost():
    for words in ("No.", "No blockers, thank you.", "Nothing is blocking me right now", "All good"):
        assert _NOTHING.search(words), words
    for words in ("No, I still need access", "Nothing works on the server", "Not really, but the build fails"):
        assert not _NOTHING.search(words), words
