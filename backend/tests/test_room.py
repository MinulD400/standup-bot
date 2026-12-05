import httpx
from fastapi.testclient import TestClient

from app.api.room import _is_ticket_noise, _stt_hint
from app.integrations.stt import Transcriber
from app.integrations.tts_groq import Voice
from app.main import create_app
from tests.conftest import make_container


class FakeModel:
    def summarise(self, notes):
        return None

    def chat_json(self, messages):
        name = messages[0]["content"].split("check-in with ")[1].split(".")[0]
        bye = "goodbye" in messages[-1]["content"]
        return {"say": f"Bye {name}." if bye else f"Hello {name}.", "end": bye}


def test_one_room_only_host_starts_and_people_take_turns():
    container = make_container()
    container.writer = FakeModel()
    container.transcriber = Transcriber(
        "key", "http://stt.invalid/v1", "whisper",
        transport=httpx.MockTransport(lambda _: httpx.Response(200, json={"text": "That is all, goodbye."})),
    )
    with TestClient(create_app(container)) as client:
        tokens = []
        for name in ("Ann", "Bob"):
            person = client.post("/api/participants", json={"display_name": name}).json()
            joined = client.post("/api/room/join", json={"participant_id": person["id"]}).json()
            tokens.append({"X-Room-Token": joined["token"]})
        host, guest = tokens

        taken = client.post("/api/room/join", json={"participant_id": person["id"]})
        assert taken.status_code == 409  # Bob is active, so nobody else can take the name

        assert [m["name"] for m in client.get("/api/room", headers=guest).json()["members"]] == ["Ann", "Bob"]
        assert client.post("/api/room/start", headers=guest).status_code == 403
        assert client.post("/api/room/start", headers=host).json()["speaker"] == "Ann"

        with client.websocket_connect("/ws/room") as live:
            live.send_json({"token": guest["X-Room-Token"]})
            assert live.receive_json()["room"]["speaker"] == "Ann"
            live.send_json({"type": "talking"})
            members = live.receive_json()["room"]["members"]
            assert members[1]["talking"] is True

            live.send_json({"type": "muted", "muted": True})
            members = live.receive_json()["room"]["members"]
            assert members[1]["muted"] is True and members[1]["talking"] is False

            live.send_json({"type": "muted", "muted": False})
            members = live.receive_json()["room"]["members"]
            assert members[1]["muted"] is False

            with client.websocket_connect("/ws/room") as other:  # voice is passed to the others
                other.send_json({"token": host["X-Room-Token"]})
                assert other.receive_json()["type"] == "room"
                other.send_bytes(b"x" * 5000)  # too big: dropped
                other.send_bytes(b"sound")
                message = live.receive()
                while message.get("bytes") is None:
                    message = live.receive()
                assert message["bytes"] == members[0]["id"].encode() + b"sound"

        audio = {"Content-Type": "audio/webm"}
        assert client.post("/api/room/listen", content=b"a", headers={**guest, **audio}).status_code == 409
        first = {**host, **audio, "X-Clip-Id": "clip-1"}
        client.post("/api/room/listen", content=b"a", headers=first)
        assert client.post("/api/room/listen", content=b"a", headers=first).status_code == 200  # retry, counted once
        view = client.get("/api/room", headers=guest).json()
        assert view["speaker"] == "Bob" and "Hi Bob," in view["line"]

        client.post("/api/room/listen", content=b"a", headers={**guest, **audio})
        assert client.get("/api/room", headers=host).json()["phase"] == "done"


def test_repeated_join_from_one_tab_keeps_the_same_session():
    with TestClient(create_app(make_container())) as client:
        person = client.post("/api/participants", json={"display_name": "Ann"}).json()
        body = {"participant_id": person["id"], "client_id": "tab-1"}
        first = client.post("/api/room/join", json=body).json()["token"]
        # A slow first try that arrives after its retry must not put the tab out of the room.
        assert client.post("/api/room/join", json=body).json()["token"] == first
        assert client.get("/api/room", headers={"X-Room-Token": first}).status_code == 200


def test_refused_natural_voice_is_asked_once_and_is_not_an_error():
    asked = []

    def refuse(request):
        asked.append(request)
        return httpx.Response(400, json={"error": "terms"})

    container = make_container()
    container.voice = Voice("key", "http://tts.invalid/v1", "model", "voice", transport=httpx.MockTransport(refuse))
    app = create_app(container)
    with TestClient(app) as client:
        person = client.post("/api/participants", json={"display_name": "Ann"}).json()
        token = client.post("/api/room/join", json={"participant_id": person["id"]}).json()["token"]
        app.state.rooms["main"].line = "Hello Ann."
        for _ in range(3):
            res = client.post("/api/room/speak", json={"text": "Hello Ann."}, headers={"X-Room-Token": token})
            assert res.status_code == 204
        assert len(asked) == 1


def test_room_shows_each_step_of_a_reply():
    container = make_container()
    container.writer = FakeModel()
    container.transcriber = Transcriber(
        "key", "http://stt.invalid/v1", "whisper",
        transport=httpx.MockTransport(lambda _: httpx.Response(200, json={"text": "Nothing to report."})),
    )
    with TestClient(create_app(container)) as client:
        person = client.post("/api/participants", json={"display_name": "Ann"}).json()
        token = client.post("/api/room/join", json={"participant_id": person["id"]}).json()["token"]
        headers = {"X-Room-Token": token}
        client.post("/api/room/start", headers=headers)
        client.post("/api/room/listen", content=b"a", headers={**headers, "Content-Type": "audio/webm"})
        view = client.get("/api/room", headers=headers).json()
        assert "Converting Ann's speech to text" in [s["text"] for s in view["steps"]]
        assert all(s["seconds"] is not None for s in view["steps"])  # nothing is left spinning


def test_recited_ticket_lists_are_rejected_and_the_hint_names_only_the_project():
    assert _stt_hint(["TAL-1", "TAL-188"]) == "Daily standup about TAL Jira tickets."
    assert _stt_hint([]) == "Daily standup."
    assert _is_ticket_noise("TAL-364, L-300, TAL-188, TAL-1000, TAL-218, TAL-129, TAL-118, TAL-135, TAL-179, TAL18,")
    assert not _is_ticket_noise("I worked on TAL-300 yesterday and today I will pick up TAL-321.")
    assert not _is_ticket_noise("TAL-300")


def test_words_guessed_over_silence_are_dropped():
    def reply(probability):
        body = {"text": "Thank you.", "segments": [{"no_speech_prob": probability}]}
        transport = httpx.MockTransport(lambda _: httpx.Response(200, json=body))
        return Transcriber("key", "http://stt.invalid/v1", "whisper", transport=transport).transcribe(b"a", "audio/webm")

    assert reply(0.9) == ""
    assert reply(0.05) == "Thank you."


def test_a_draft_report_is_ready_when_the_call_ends_and_approval_replaces_it():
    container = make_container()
    container.writer = FakeModel()
    container.transcriber = Transcriber(
        "key", "http://stt.invalid/v1", "whisper",
        transport=httpx.MockTransport(lambda _: httpx.Response(200, json={"text": "Hang up the call."})),
    )
    with TestClient(create_app(container)) as client:
        person = client.post("/api/participants", json={"display_name": "Ann"}).json()
        joined = client.post("/api/room/join", json={"participant_id": person["id"]}).json()
        headers = {"X-Room-Token": joined["token"]}
        client.post("/api/room/start", headers=headers)
        client.post("/api/room/listen", content=b"a", headers={**headers, "Content-Type": "audio/webm"})
        assert client.get("/api/room", headers=headers).json()["phase"] == "done"
        [draft] = client.get("/api/reports").json()
        assert draft["title"].startswith("DRAFT")
        approved = client.post(f"/api/meetings/{draft['meeting_id']}/approve", json={"approved_by": "Boss"})
        assert approved.status_code < 300, approved.text
        [final] = client.get("/api/reports").json()
        assert final["approved_by"] == "Boss"


def test_text_reply_works_without_mic_or_transcriber():
    container = make_container()
    container.writer = FakeModel()
    container.transcriber = None  # no STT configured; typed replies must still work
    with TestClient(create_app(container)) as client:
        tokens = []
        for name in ("Ann", "Bob"):
            person = client.post("/api/participants", json={"display_name": name}).json()
            joined = client.post("/api/room/join", json={"participant_id": person["id"]}).json()
            tokens.append({"X-Room-Token": joined["token"]})
        host, guest = tokens

        client.post("/api/room/start", headers=host)
        assert client.post("/api/room/text", json={"text": "Hi"}, headers=guest).status_code == 409
        assert client.post("/api/room/text", json={"text": "   "}, headers=host).status_code == 400

        first_headers = {**host, "X-Clip-Id": "msg-1"}
        res = client.post("/api/room/text", json={"text": "That is all, goodbye."}, headers=first_headers)
        assert res.status_code == 200
        assert res.json()["heard"] is True
        assert any(c == {"who": "Ann", "text": "That is all, goodbye."} for c in res.json()["room"]["captions"])
        assert res.json()["room"]["speaker"] == "Bob"

        # Retrying the same clip id does not advance Bob's turn.
        retry = client.post("/api/room/text", json={"text": "That is all, goodbye."}, headers=first_headers)
        assert retry.status_code == 200
        assert retry.json()["room"]["speaker"] == "Bob"

        done = client.post("/api/room/text", json={"text": "All good, goodbye."}, headers=guest)
        assert done.status_code == 200
        assert done.json()["room"]["phase"] == "done"
