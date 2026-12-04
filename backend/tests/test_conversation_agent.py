from app.agents.conversation_agent import ConversationAgent
from app.integrations.jira_client import JiraIssue
from app.schemas.standup import ConversationState, ParticipantRef, VerificationState
from tests.conftest import FakeJira


class FakeModel:
    def __init__(self, *replies):
        self.replies = list(replies)
        self.prompts = []

    def chat_json(self, messages):
        self.prompts.append(messages[0]["content"])
        return self.replies.pop(0)


def test_reads_tickets_checks_status_and_ends_on_goodbye():
    notes = {"yesterday": [{"issue_key": "PROJ-124", "reported_update": "Finished sign-in.", "claimed_status": "done"}]}
    model = FakeModel(
        {"say": "Hi Sam."},
        {"say": "Jira still shows PROJ-124 in progress.", "notes": notes},
        {"say": "Bye Sam."},
    )
    agent = ConversationAgent(ParticipantRef(display_name="Sam", jira_account_id="acc-1"), FakeJira(), model)

    agent.begin()
    assert "PROJ-124 | Ticket | In Progress | assigned to them" in model.prompts[0]

    agent.handle_utterance(None, "I finished the sign-in work and the other ticket")
    item = agent.updates["Sam"].yesterday[0]
    assert item.verification == VerificationState.NEEDS_CONFIRMATION
    assert agent.updates["Sam"].suggested_jira_updates[0].suggested_status == "Done"

    turn = agent.handle_utterance(None, "Okay, goodbye.")
    assert turn.complete and turn.state == ConversationState.SESSION_COMPLETE
    assert agent.updates["Sam"].yesterday  # notes survive the end


def test_stories_take_no_work_log_and_gaps_are_listed():
    started = {"key": "A-1", "summary": "s", "status": "In Progress", "status_category": "indeterminate"}
    assert JiraIssue(**started, issue_type="Sub-task").missing() == ["start date"]
    done = {**started, "status": "Done", "status_category": "done"}
    assert JiraIssue(**done, issue_type="Sub-task").missing() == ["'agentic' label", "start date", "end date", "work log"]
    assert "work log" not in JiraIssue(**done, issue_type="Story").missing()
    assert JiraIssue(**{**started, "status_category": "new"}).missing() == []


def test_a_wrong_id_is_pointed_out_and_repeated_failures_end_the_check_in():
    class Flaky(FakeModel):
        def chat_json(self, messages):
            if not self.replies:
                raise RuntimeError("down")
            return self.replies.pop(0)

    agent = ConversationAgent(ParticipantRef(display_name="Sam", jira_account_id="acc-1"), FakeJira(),
                              Flaky({"say": "Hi Sam."}, {"say": "What next?"}))
    agent.begin()
    agent.handle_utterance(None, "I worked on PROJ-999")
    assert agent.handle_utterance(None, "yes").say.startswith("I cannot find PROJ-999")
    turns = [agent.handle_utterance(None, "more work") for _ in range(3)]
    assert [t.complete for t in turns] == [False, False, True]


def test_asking_to_hang_up_ends_the_check_in():
    for words in ("Okay, hang up.", "Stop this call please", "You can end the call now.", "goodbye"):
        agent = ConversationAgent(ParticipantRef(display_name="Sam", jira_account_id="acc-1"), FakeJira(),
                                  FakeModel({"say": "Hi."}, {"say": "Bye."}))
        agent.begin()
        assert agent.handle_utterance(None, words).complete, words


def test_a_named_ticket_is_read_out_and_code_review_counts_as_current_work():
    review = JiraIssue("A-1", "s", "Ready for Human Review", "new", issue_type="Task", labels=("web",), time_spent=7200)
    assert review.started
    assert review.spoken_facts() == (
        "Jira shows A-1 as Ready for Human Review. It has labels web, 2 hours logged. Missing: start date, end date.")

    agent = ConversationAgent(ParticipantRef(display_name="Sam", jira_account_id="acc-1"), FakeJira(),
                              FakeModel({"say": "Hi."}, {"say": "Anything else?"}, {"say": "Okay."}))
    agent.begin()
    agent.handle_utterance(None, "I am working on PROJ124")
    assert agent.handle_utterance(None, "yes").say.startswith("Jira shows PROJ-124 as In Progress.")
    assert agent.handle_utterance(None, "Still PROJ-124").say == "Okay."  # not read out twice
    assert any(c.startswith("PROJ-124 (In Progress): missing ") for c in agent._jira_checks())


def test_a_ticket_is_confirmed_before_it_is_looked_up_and_only_it_is_reported():
    looked_up = []

    class Counting(FakeJira):
        def get_issue(self, key):
            looked_up.append(key)
            return super().get_issue(key)

    agent = ConversationAgent(ParticipantRef(display_name="Sam", jira_account_id="acc-1"), Counting(),
                              FakeModel({"say": "Hi."}, {"say": "What now?"}, {"say": "Okay."}))
    agent.begin()
    assert agent.handle_utterance(None, "I did PROJ-999").say == "Shall I check PROJ-999? Is that the right ticket?"
    assert looked_up == []
    assert "correct ticket number" in agent.handle_utterance(None, "No, that is wrong").say
    agent.handle_utterance(None, "PROJ-998")
    assert agent.handle_utterance(None, "Yes").say.startswith("I cannot find PROJ-998")
    assert looked_up == ["PROJ-998"]
    agent.handle_utterance(None, "hang up")
    assert agent.updates["Sam"].jira_checks == ["PROJ-998: not found in Jira"]
