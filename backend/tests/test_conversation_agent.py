from app.agents.conversation_agent import ConversationAgent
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
        {"say": "Let me look.", "check_keys": ["PROJ-999"]},
        {"say": "Jira still shows PROJ-124 in progress.", "notes": notes},
        {"say": "Bye Sam."},
    )
    agent = ConversationAgent(ParticipantRef(display_name="Sam", jira_account_id="acc-1"), FakeJira(), model)

    agent.begin()
    assert "PROJ-124 | In Progress | assigned to them" in model.prompts[0]

    agent.handle_utterance(None, "I finished the sign-in work and the other ticket")
    assert "PROJ-999: DOES NOT EXIST" in model.prompts[-1]
    item = agent.updates["Sam"].yesterday[0]
    assert item.verification == VerificationState.NEEDS_CONFIRMATION
    assert agent.updates["Sam"].suggested_jira_updates[0].suggested_status == "Done"

    turn = agent.handle_utterance(None, "Okay, goodbye.")
    assert turn.complete and turn.state == ConversationState.SESSION_COMPLETE
    assert agent.updates["Sam"].yesterday  # notes survive the end
