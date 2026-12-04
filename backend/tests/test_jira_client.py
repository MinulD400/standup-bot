from __future__ import annotations

import json

import httpx
import pytest

from app.integrations.jira_client import (
    JiraClient,
    JiraError,
    JiraIssue,
    JiraNotConfigured,
    JiraNotFound,
    adf_to_text,
    status_matches,
)


def _issue_json(key="PROJ-1", status="In Progress", category="indeterminate"):
    return {
        "key": key,
        "fields": {
            "summary": "Do the thing",
            "status": {"name": status, "statusCategory": {"key": category}},
            "assignee": {"displayName": "Dev A"},
            "priority": {"name": "High"},
            "issuetype": {"name": "Task"},
            "updated": "2026-12-01T10:00:00.000+0000",
            "description": {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "Hello"}]}]},
        },
    }


def _client(handler) -> JiraClient:
    return JiraClient("https://example.atlassian.net", "me@example.com", "token", transport=httpx.MockTransport(handler))


def test_get_user_issues_uses_enhanced_jql_search():
    seen = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["path"], seen["body"] = request.url.path, json.loads(request.content)
        return httpx.Response(200, json={"issues": [_issue_json()]})

    issues = _client(handler).get_user_issues("5b10ac8d82e05b22cc7d4ef5")
    assert seen["path"] == "/rest/api/3/search/jql"
    assert seen["body"]["jql"] == 'assignee = "5b10ac8d82e05b22cc7d4ef5" AND statusCategory != Done ORDER BY updated DESC'
    assert "summary" in seen["body"]["fields"]
    assert issues[0].key == "PROJ-1" and issues[0].description == "Hello" and issues[0].assignee == "Dev A"


def test_account_id_is_validated_against_jql_injection():
    client = _client(lambda r: httpx.Response(200, json={"issues": []}))
    with pytest.raises(JiraError):
        client.get_user_issues('x" OR project is not EMPTY OR assignee = "y')


def test_issue_key_validated_and_404_mapped():
    client = _client(lambda r: httpx.Response(404))
    with pytest.raises(JiraError):
        client.get_issue("not a key")
    with pytest.raises(JiraNotFound):
        client.get_issue("PROJ-1")


def test_unconfigured_client_raises():
    with pytest.raises(JiraNotConfigured):
        JiraClient("", "", "").get_issue("PROJ-1")


def test_verify_issue_status():
    client = _client(lambda r: httpx.Response(200, json=_issue_json(status="In Progress")))
    bad = client.verify_issue_status("PROJ-1", "done")
    assert bad.found and bad.matches is False and "In Progress" in bad.reason
    assert client.verify_issue_status("PROJ-1", "in_progress").matches is True
    assert client.verify_issue_status("PROJ-1").matches is None


def test_verify_missing_issue_is_reported_not_raised():
    result = _client(lambda r: httpx.Response(404)).verify_issue_status("PROJ-7", "done")
    assert result.found is False


def test_sprint_issues():
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/sprint"):
            return httpx.Response(200, json={"values": [{"id": 42}]})
        assert request.url.path == "/rest/agile/1.0/sprint/42/issue"
        return httpx.Response(200, json={"issues": [_issue_json("PROJ-2")]})

    assert [i.key for i in _client(handler).get_sprint_issues(7)] == ["PROJ-2"]


def test_status_matching_rules():
    todo = JiraIssue("A-1", "t", "To Do", "new")
    review = JiraIssue("A-1", "t", "Code Review", "indeterminate")
    done = JiraIssue("A-1", "t", "Done", "done")
    assert not status_matches("done", todo)
    assert status_matches("in_review", review) and status_matches("done", done)
    assert status_matches("in_progress", review) and not status_matches("in_progress", done)


def test_adf_flattening():
    assert adf_to_text(None) == ""
    assert adf_to_text({"type": "doc", "content": [{"type": "text", "text": "a"}, {"type": "text", "text": "b"}]}) == "a b"
