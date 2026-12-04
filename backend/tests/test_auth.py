from fastapi.testclient import TestClient

from app.main import create_app
from tests.conftest import make_container


def test_dashboard_needs_the_organiser_password_and_the_room_needs_each_users_own():
    container = make_container(admin_password="org-pass", user_passwords="Ann Lee=ann-pass;Bob=bob-pass", host_user="Bob")
    with TestClient(create_app(container)) as client:
        assert client.get("/api/participants").status_code == 401
        assert client.get("/api/reports").status_code == 401
        assert client.post("/api/auth/login", json={"password": "wrong"}).status_code == 401
        assert client.post("/api/auth/login", json={"password": "org-pass"}).status_code == 204
        ann = client.post("/api/participants", json={"display_name": "Ann Lee"}).json()
        bob = client.post("/api/participants", json={"display_name": "Bob"}).json()
        client.cookies.clear()

        assert client.get("/api/room/config").json()["password_required"] is True
        join = lambda who, password: client.post("/api/room/join", json={"participant_id": who["id"], "password": password})
        assert join(ann, "bob-pass").status_code == 403
        first = join(ann, "ann-pass").json()["token"]
        second = join(bob, "bob-pass").json()["token"]
        view = client.get("/api/room", headers={"X-Room-Token": second}).json()
        assert view["you"]["host"] is True  # the named host, although Ann joined first
        assert client.get("/api/room", headers={"X-Room-Token": first}).json()["you"]["host"] is False


def test_one_code_for_everyone():
    with TestClient(create_app(make_container(room_code="135790"))) as client:
        who = client.post("/api/participants", json={"display_name": "Ann"}).json()
        assert client.post("/api/room/join", json={"participant_id": who["id"], "password": ""}).status_code == 403
        assert client.post("/api/room/join", json={"participant_id": who["id"], "password": "135790"}).status_code == 200
