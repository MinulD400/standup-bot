import httpx

from app.agents.llm_writer import LLMWriter
from app.agents.response_extractor import RuleBasedExtractor
from app.agents.standup_agent import StandupAgent
from app.integrations.jira_client import JiraIssue
from app.schemas.standup import ParticipantRef
from tests.conftest import FakeJira


def _writer(content: str | None = None, status: int = 200) -> LLMWriter:
    def handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(status, json={"choices": [{"message": {"content": content}}]})

    return LLMWriter("key", "model", "http://llm.invalid/v1", transport=httpx.MockTransport(handler))


def test_say_uses_model_wording_when_ticket_keys_are_kept():
    assert _writer("Nice. Is PROJ-124 still open?").say("Is PROJ-124 open?") == "Nice. Is PROJ-124 still open?"


def test_say_keeps_script_when_model_changes_a_ticket_key():
    assert _writer("Is PROJ-999 open?").say("Is PROJ-124 open?") == "Is PROJ-124 open?"


def test_model_failure_falls_back():
    writer = _writer(status=500)
    assert writer.say("Are you blocked?") == "Are you blocked?"
    assert writer.summarise({"participants": []}) is None


def test_status_is_read_from_jira_when_the_ticket_is_mentioned():
    jira = FakeJira()
    agent = StandupAgent([ParticipantRef(display_name="Sam", jira_account_id="acc-1")], jira, RuleBasedExtractor())
    agent.begin()
    # The ticket moves to Done after the standup has started.
    jira.issues["PROJ-124"] = JiraIssue("PROJ-124", "Authentication changes", "Done", "done")
    agent.handle_utterance("Sam", "I finished PROJ-124.")
    item = agent.updates["Sam"].yesterday[0]
    assert (item.jira_status, item.needs_confirmation) == ("Done", False)
