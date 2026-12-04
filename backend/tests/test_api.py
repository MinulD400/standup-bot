from __future__ import annotations

import httpx

from app.integrations.teams_client import TeamsAdapterClient
from tests.conftest import make_container
from fastapi.testclient import TestClient
from app.main import create_app


def _setup_meeting(client, **meeting):
    client.post("/api/participants", json={"display_name": "Dev A", "jira_account_id": "acc-1"})
    client.post("/api/participants", json={"display_name": "Dev B"})
    participants = client.get("/api/participants").json()
    body = {"title": "Daily Standup", "participant_ids": [p["id"] for p in participants], **meeting}
    return client.post("/api/meetings", json=body).json()


def test_health_reports_safe_defaults(client):
    health = client.get("/api/health").json()
    assert health["jira_read_only"] is True and health["persist_reports"] is False and health["ai"] == "rule-based"


def test_participants_crud(client):
    assert client.post("/api/participants", json={"display_name": "Dev A"}).status_code == 201
    assert client.post("/api/participants", json={"display_name": "Dev A"}).status_code == 409
    pid = client.get("/api/participants").json()[0]["id"]
    assert client.delete(f"/api/participants/{pid}").status_code == 204
    assert client.get("/api/participants").json() == []
    assert client.delete("/api/participants/999").status_code == 404


def test_jira_endpoints_with_unconfigured_jira(client):
    client.app.state.container.jira = __import__("app.integrations.jira_client", fromlist=["JiraClient"]).JiraClient("", "", "")
    assert client.get("/api/jira/status").json() == {"configured": False, "read_only": True}
    assert client.get("/api/jira/issues/PROJ-1").status_code == 503


def test_jira_endpoints_with_fake_jira(client):
    assert client.get("/api/jira/issues/PROJ-124").json()["status"] == "In Progress"
    assert client.get("/api/jira/issues/NOPE-1").status_code == 404
    assert [i["key"] for i in client.get("/api/jira/users/acc-1/issues").json()] == ["PROJ-124", "PROJ-130"]


def test_end_to_end_standup_review_and_approval(client, container):
    meeting = _setup_meeting(client)
    mid = meeting["id"]
    assert client.post(f"/api/meetings/{mid}/simulate", json={"speaker": "Dev A", "text": "hi"}).status_code == 409  # not started

    start = client.post(f"/api/meetings/{mid}/start").json()
    assert start["state"] == "ASK_YESTERDAY_UPDATE" and "PROJ-124" in start["say"]

    def say(speaker, text):
        r = client.post(f"/api/meetings/{mid}/simulate", json={"speaker": speaker, "text": text})
        assert r.status_code == 200, r.text
        return r.json()

    say("Dev A", "I completed the authentication changes for PROJ-124.")
    say("Dev A", "Yes")
    say("Dev A", "Continue dashboard work on PROJ-130.")
    turn = say("Dev A", "I need the API format from the backend team.")
    assert turn["current_speaker"] == "Dev B"
    say("Dev B", "skip")

    meeting_now = client.get(f"/api/meetings/{mid}").json()
    assert meeting_now["status"] == "completed" and meeting_now["session"]["state"] == "SESSION_COMPLETE"

    updates = {u["participant"]: u for u in client.get(f"/api/meetings/{mid}/updates").json()}
    assert updates["Dev A"]["yesterday"][0]["verification"] == "confirmed" and updates["Dev B"]["skipped"]

    corrected = {**updates["Dev A"], "blockers": []}
    assert client.put(f"/api/meetings/{mid}/updates/Dev A", json=corrected).json()["blockers"] == []
    assert client.put(f"/api/meetings/{mid}/updates/Nobody", json=corrected).status_code == 404

    report = client.post(f"/api/meetings/{mid}/approve", json={"approved_by": "Organiser", "organiser_notes": "ok"}).json()
    assert report["participants"][0]["verified"] and report["participants"][0]["suggested_jira_updates"]
    assert report["participants"][1]["status"] == "skipped" and report["persisted"] is False

    assert client.get(f"/api/reports/{report['id']}").json()["approved_by"] == "Organiser"
    assert client.get("/api/reports").json()[0]["id"] == report["id"]
    assert client.get(f"/api/meetings/{mid}").json()["status"] == "approved"
    assert client.get(f"/api/meetings/{mid}/updates").status_code == 404  # session data purged after approval
    assert client.post(f"/api/meetings/{mid}/approve", json={"approved_by": "x"}).status_code == 409

    # Compliance-safe default: nothing derived from the meeting was written to the database.
    from app.models.models import Report

    with container.session_factory() as db:
        assert db.query(Report).count() == 0


def test_reports_are_persisted_only_when_enabled():
    container = make_container(persist_reports=True)
    with TestClient(create_app(container)) as client:
        mid = _setup_meeting(client)["id"]
        client.post(f"/api/meetings/{mid}/start")
        report = client.post(f"/api/meetings/{mid}/approve", json={"approved_by": "Org"}).json()
        assert report["persisted"] is True
        container.memory_reports.clear()
        assert client.get(f"/api/reports/{report['id']}").status_code == 200  # served from the database


def test_adapter_endpoints_require_the_shared_secret():
    container = make_container(adapter_shared_secret="s3cret")
    with TestClient(create_app(container)) as client:
        mid = _setup_meeting(client)["id"]
        client.post(f"/api/meetings/{mid}/start")
        body = {"speaker": "Dev A", "text": "Completed PROJ-124."}
        assert client.post(f"/api/meetings/{mid}/utterances", json=body).status_code == 401
        assert client.post(f"/api/meetings/{mid}/utterances", json=body, headers={"X-Adapter-Key": "wrong"}).status_code == 401
        ok = client.post(f"/api/meetings/{mid}/utterances", json=body, headers={"X-Adapter-Key": "s3cret"})
        assert ok.status_code == 200 and ok.json()["state"] == "CONFIRM_UNCLEAR_DETAILS"


def test_simulation_can_be_disabled():
    with TestClient(create_app(make_container(enable_simulation=False))) as client:
        mid = _setup_meeting(client)["id"]
        client.post(f"/api/meetings/{mid}/start")
        assert client.post(f"/api/meetings/{mid}/simulate", json={"text": "hi"}).status_code == 403


def test_join_requires_url_and_adapter(client):
    no_url = _setup_meeting(client)["id"]
    assert client.post(f"/api/meetings/{no_url}/join").status_code == 409
    with_url = _setup_meeting(client, join_url="https://teams.microsoft.com/l/meetup-join/x")["id"]
    assert client.post(f"/api/meetings/{with_url}/join").status_code == 503  # adapter not configured


def test_join_via_adapter_and_spoken_prompts(container):
    calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((request.url.path, request.read()))
        return httpx.Response(200, json={"callId": "call-1"})

    container.adapter = TeamsAdapterClient("http://adapter.invalid", "k", transport=httpx.MockTransport(handler))
    with TestClient(create_app(container)) as client:
        mid = _setup_meeting(client, join_url="https://teams.microsoft.com/l/meetup-join/x")["id"]
        joined = client.post(f"/api/meetings/{mid}/join").json()
        assert joined["status"] == "joining" and joined["adapter_call_id"] == "call-1"
        client.post(f"/api/meetings/{mid}/adapter-events", json={"type": "joined", "call_id": "call-1"})
        client.post(f"/api/meetings/{mid}/start")
        assert any(path == "/api/calls/call-1/say" for path, _ in calls)  # first prompt spoken in the meeting


def test_websocket_streams_state_without_speech(client):
    mid = _setup_meeting(client)["id"]
    with client.websocket_connect(f"/ws/meetings/{mid}") as ws:
        assert ws.receive_json()["type"] == "connected"
        client.post(f"/api/meetings/{mid}/start")
        seen = [ws.receive_json() for _ in range(2)]
        assert {e["type"] for e in seen} <= {"state", "meeting_status"}
        client.post(f"/api/meetings/{mid}/simulate", json={"speaker": "Dev A", "text": "Completed PROJ-124 secret-word"})
        later = [ws.receive_json() for _ in range(2)]
        assert {e["type"] for e in later} == {"update", "state"}
        assert "secret-word" not in str(later)
