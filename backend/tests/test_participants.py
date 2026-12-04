def test_member_can_be_edited_removed_and_added_again(client):
    first = client.post("/api/participants", json={"display_name": "Sam"}).json()
    url = f"/api/participants/{first['id']}"
    assert client.put(url, json={"display_name": "Sam Lee", "email": "s@example.com"}).json()["display_name"] == "Sam Lee"

    assert client.delete(url).status_code == 204
    again = client.post("/api/participants", json={"display_name": "Sam Lee"})
    assert again.status_code == 201
    assert [p["display_name"] for p in client.get("/api/participants").json()] == ["Sam Lee"]
    assert client.post("/api/participants", json={"display_name": "Sam Lee"}).status_code == 409
