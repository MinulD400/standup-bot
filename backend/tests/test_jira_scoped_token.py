import httpx
import pytest

from app.integrations.jira_client import JiraClient, JiraNotFound


def client(gateway_status: int) -> JiraClient:
    def handle(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/_edge/tenant_info":
            return httpx.Response(200, json={"cloudId": "c1"})
        if request.url.host == "api.atlassian.com":
            return httpx.Response(gateway_status, json={"key": "AB-1", "fields": {"status": {"name": "To Do"}}})
        return httpx.Response(404)  # what the site says to a token it does not recognise

    return JiraClient("https://x.atlassian.net", "a@example.com", "t", transport=httpx.MockTransport(handle))


def test_scoped_token_is_read_through_the_api_gateway():
    assert client(200).get_issue("AB-1").status == "To Do"


def test_real_not_found_is_kept_when_the_gateway_rejects_the_token():
    with pytest.raises(JiraNotFound):
        client(401).get_issue("AB-1")


def test_first_search_is_not_left_empty_by_a_scoped_token():
    def handle(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/_edge/tenant_info":
            return httpx.Response(200, json={"cloudId": "c1"})
        gateway = request.url.host == "api.atlassian.com"
        if request.url.path.endswith("/user/search"):  # the site answers "nobody" instead of failing
            user = {"accountId": "a1", "displayName": "Ann Lee", "active": True, "accountType": "atlassian"}
            return httpx.Response(200, json=[user] if gateway else [])
        return httpx.Response(200 if gateway else 401, json={})

    jira = JiraClient("https://x.atlassian.net", "a@example.com", "t", transport=httpx.MockTransport(handle))
    assert jira.find_account_id("Ann Lee") == "a1"
