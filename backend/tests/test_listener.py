import threading

from fastapi.testclient import TestClient

from app.listener import TurnBuffer, create_listener

TOKEN = "t" * 32


def _event(text: str, name: str = "Sam", kind: str = "transcript.data") -> dict:
    words = [{"text": w} for w in text.split()]
    return {"event": kind, "data": {"data": {"words": words, "participant": {"name": name}}}}


def _setup():
    turns, done = [], threading.Event()

    def forward(meeting_id, speaker, text):
        turns.append((meeting_id, speaker, text))
        done.set()

    client = TestClient(create_listener(TOKEN, TurnBuffer(forward, pause=0.1)))
    return client, turns, done


def test_pieces_of_speech_are_forwarded_as_one_turn():
    client, turns, done = _setup()
    client.post(f"/recall/{TOKEN}/abc123", json=_event("I finished"))
    client.post(f"/recall/{TOKEN}/abc123", json=_event("the login page"))
    assert done.wait(2)
    assert turns == [("abc123", "Sam", "I finished the login page")]


def test_wrong_token_and_the_bots_own_voice_are_ignored():
    client, turns, done = _setup()
    assert client.post(f"/recall/{'x' * 32}/abc123", json=_event("hello")).status_code == 404
    client.post(f"/recall/{TOKEN}/abc123", json=_event("hello", name="DSA (AI assistant)"))
    assert not done.wait(0.4)
    assert turns == []
