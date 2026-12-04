import threading
from concurrent.futures import ThreadPoolExecutor

import httpx
from fastapi.testclient import TestClient

from app.agents.team_agent import TeamAgent
from app.api.room import PIECE_CHARS, pieces
from app.integrations.stt import Transcriber
from app.integrations.tts_groq import Voice
from app.main import create_app
from app.schemas.standup import ParticipantRef
from tests.conftest import make_container


class FakeModel:
    def chat_json(self, messages):
        return {"say": "Thanks for that. What will you do today?", "end": False}


def _join(client, name, room=""):
    person = client.post("/api/participants", json={"display_name": name}).json()
    token = client.post("/api/room/join", json={"participant_id": person["id"], "room": room}).json()["token"]
    return {"X-Room-Token": token}


def test_rooms_are_separate_and_each_has_its_own_host():
    container = make_container()
    container.writer = FakeModel()
    with TestClient(create_app(container)) as client:
        ann, bob = _join(client, "Ann"), _join(client, "Bob", "team-b")
        for headers, name in ((ann, "Ann"), (bob, "Bob")):
            view = client.post("/api/room/start", headers=headers).json()
            assert view["speaker"] == name and view["you"]["host"]
            assert [m["name"] for m in view["members"]] == [name]
        assert client.post("/api/room/join", json={"participant_id": 1, "room": "Bad Name"}).status_code == 422


def test_retry_while_the_answer_is_being_worked_on_waits_for_it():
    release, started, asked = threading.Event(), threading.Event(), []

    def slow(request):
        asked.append(request)
        started.set()
        release.wait(5)
        return httpx.Response(200, json={"text": "I fixed the login page."})

    container = make_container()
    container.writer = FakeModel()
    container.transcriber = Transcriber("key", "http://stt.invalid/v1", "whisper", transport=httpx.MockTransport(slow))
    with TestClient(create_app(container)) as client:
        ann = _join(client, "Ann")
        client.post("/api/room/start", headers=ann)
        headers = {**ann, "Content-Type": "audio/webm", "X-Clip-Id": "clip-1"}
        with ThreadPoolExecutor(max_workers=2) as pool:
            first = pool.submit(client.post, "/api/room/listen", content=b"a", headers=headers)
            assert started.wait(5)
            second = pool.submit(client.post, "/api/room/listen", content=b"a", headers=headers)
            threading.Timer(0.3, release.set).start()
            results = [first.result(), second.result()]
        assert [r.status_code for r in results] == [200, 200]
        assert all(r.json()["heard"] and "room" in r.json() for r in results)
        assert len(asked) == 1


def test_voice_is_made_once_for_everyone():
    asked = []

    def speak(request):
        asked.append(request)
        return httpx.Response(200, content=b"RIFF")

    container = make_container()
    container.writer = FakeModel()
    container.voice = Voice("key", "http://tts.invalid/v1", "model", "voice", transport=httpx.MockTransport(speak))
    with TestClient(create_app(container)) as client:
        ann, bob = _join(client, "Ann"), _join(client, "Bob")
        parts = client.post("/api/room/start", headers=ann).json()["parts"]
        for headers in (ann, bob):
            for part in parts:
                res = client.post("/api/room/speak", json={"text": part}, headers=headers)
                assert res.status_code == 200 and res.content == b"RIFF"
        assert len(asked) == len(parts)


def test_pieces_start_with_a_short_sentence_and_keep_every_word():
    line = "Thanks for the update. Version 3.5 is out. " + "word " * 90 + "Done?"
    parts = pieces(line)
    assert parts[0] == "Thanks for the update. Version 3.5 is out."[: len(parts[0])] and len(parts[0]) < 50
    assert all(len(p) <= PIECE_CHARS for p in parts)
    assert " ".join(parts) == " ".join(line.split())


def test_next_persons_tickets_are_read_before_their_turn():
    searched = []
    bob_read = threading.Event()

    class Jira:
        def get_user_issues(self, account_id):
            searched.append(account_id)
            if account_id == "bob":
                bob_read.set()
            return []

    people = [ParticipantRef(display_name=n, jira_account_id=n.lower()) for n in ("Ann", "Bob")]
    agent = TeamAgent(people, Jira(), FakeModel())
    agent.begin()
    assert bob_read.wait(5)  # while Ann still has the turn
    agent.skip()
    assert searched == ["ann", "bob"]  # not read a second time at the handover
